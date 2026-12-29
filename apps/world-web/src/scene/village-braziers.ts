import {
  automaticBraziers,
  type VillageState,
  type TravelCell,
  type TravelRoute,
  type InfrastructurePlan,
  subCellKey,
} from '@arbestra/contracts';
import type { Scene } from '@babylonjs/core/scene';
import { BrazierMeshIndex } from './brazier-mesh-index';
import { freezeStaticHierarchy, refreshStaticHierarchy } from './static-transforms';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { ClusteredLightContainer } from '@babylonjs/core/Lights/Clustered/clusteredLightContainer';
import '@babylonjs/core/Lights/Clustered/clusteredLightingSceneComponent';
// Register before rendering: a missing shader falls back to an HTTP file lookup,
// which the SPA dev server answers with HTML instead of GLSL.
import '@babylonjs/core/Shaders/lightProxy.vertex';
import '@babylonjs/core/Shaders/lightProxy.fragment';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
import { CustomParticleEmitter } from '@babylonjs/core/Particles/EmitterTypes/customParticleEmitter';
import '@babylonjs/core/Particles/particleSystemComponent';
import '@babylonjs/core/Shaders/particles.vertex';
import '@babylonjs/core/Shaders/particles.fragment';
import { roadEdges, roadInnerCorners } from './road-profile';
import { delta, type WorldSpace } from './world-space';

export interface BrazierPoint {
  x: number;
  y: number;
  z: number;
  seed: number;
  id?: string;
  renderKey?: string;
}

/** A fire the village still holds while its ground is not published: once
 * built, it keeps its masonry and light, hidden, until the ground returns.
 * Only a fire known by its `id` or `renderKey`, without a parent, can sleep. */
export interface SleepingBrazier {
  id?: string;
  renderKey?: string;
  seed: number;
  asleep: true;
}
export type BrazierEntry = BrazierPoint | SleepingBrazier;

/** Field by field, so that a new ground saying the same fires serializes nothing. */
function sameEntries(a: readonly BrazierEntry[], b: readonly BrazierEntry[]): boolean {
  return (
    a.length === b.length &&
    a.every((p, i) => {
      const q = b[i]!;
      if (p.id !== q.id || p.renderKey !== q.renderKey || p.seed !== q.seed) return false;
      if ('asleep' in p) return 'asleep' in q;
      return !('asleep' in q) && p.x === q.x && p.y === q.y && p.z === q.z;
    })
  );
}

interface Fire {
  key: string;
  point: BrazierPoint;
  meshes: AbstractMesh[];
  light: PointLight;
  phase: number;
  tempo: number;
  /** With a parent: the point in its local frame (see #parent). */
  local: Vector3 | null;
  /** Its ground is not published: hidden, out of the cluster, without flames. */
  asleep: boolean;
}

// Road, campus and building fires share one material light slot and one GPU mask.
// Separate containers can exceed the receiver's light budget (sky + sun + fires).
// Owners still control their own intensities and must not switch off other fires.
interface BrazierCluster {
  light: ClusteredLightContainer;
  /** Fire groups and occasional effects (the market beacon): the last one leaving disposes it. */
  owners: Set<object>;
  /** Fire groups lit tonight: the cluster is enabled while one is. */
  active: Set<VillageBraziers>;
}
const sceneClusters = new WeakMap<Scene, BrazierCluster>();
const FIRE_RANGE = 5;

/** The scene's shared fire cluster, created disabled on first use; null when the engine cannot cluster `probe`. */
function joinCluster(scene: Scene, owner: object, probe: PointLight): BrazierCluster | null {
  if (!ClusteredLightContainer.IsLightSupported(probe)) return null;
  let cluster = sceneClusters.get(scene);
  if (!cluster) {
    const container = new ClusteredLightContainer('village-brazier-cluster', [], scene);
    container.maxRange = FIRE_RANGE;
    container.setEnabled(false);
    cluster = { light: container, owners: new Set(), active: new Set() };
    sceneClusters.set(scene, cluster);
  }
  cluster.owners.add(owner);
  return cluster;
}
function leaveCluster(scene: Scene, owner: object, cluster: BrazierCluster): void {
  cluster.owners.delete(owner);
  if (cluster.owners.size === 0) {
    cluster.light.dispose(false, true);
    sceneClusters.delete(scene);
  }
}

/**
 * Drawn by the cluster alone. Babylon's light constructor resyncs every mesh twice
 * (empty include and exclude lists), which also makes each mesh a direct receiver
 * of the light: ≈250 fires × 10 000 meshes, and fires lit twice at night.
 */
class ClusteredPointLight extends PointLight {}
(ClusteredPointLight.prototype as unknown as { _resyncMeshes(): void })._resyncMeshes = () => {};

/**
 * Takes a light out of the fire cluster before disposing it. Babylon's
 * `removeLight` hands the light back to the scene (`scene.addLight`), which
 * adds it to every mesh's light sources; `dispose` then walks every mesh again
 * and marks their materials dirty: ≈40 ms per fire on Bressuire (browser,
 * 30 October), 257 ms for six. The light is about to be disposed: it never
 * rejoins the scene.
 */
export function detachClusteredLight(container: ClusteredLightContainer, light: PointLight): void {
  const scene = light.getScene(),
    add = scene.addLight;
  scene.addLight = () => {};
  try {
    container.removeLight(light);
  } finally {
    scene.addLight = add;
  }
}

function brazierLight(clustered: boolean, name: string, position: Vector3, scene: Scene): PointLight {
  const light = clustered
    ? new ClusteredPointLight(name, position, scene, true)
    : new PointLight(name, position, scene, true);
  light.diffuse = new Color3(1, 0.51, 0.16);
  light.specular = Color3.Black();
  light.range = FIRE_RANGE;
  light.intensity = 0;
  return light;
}

/**
 * A point light drawn by the shared fire cluster, prepared once by an
 * occasional effect (the market beacon). It never joins the scene nor toggles:
 * only its intensity moves, and it shows while the cluster is lit, at village
 * night. Null when the engine cannot cluster lights: no fallback light, since
 * registering or toggling one walks every mesh and recompiles their materials.
 */
export function clusteredEffectLight(scene: Scene, owner: object, name: string, range: number): PointLight | null {
  const light = new ClusteredPointLight(name, Vector3.Zero(), scene, true);
  light.specular = Color3.Black();
  light.range = range;
  light.intensity = 0;
  const cluster = joinCluster(scene, owner, light);
  if (!cluster) {
    light.dispose();
    return null;
  }
  // The container clamps every range; the fires keep their own.
  if (cluster.light.maxRange < range) cluster.light.maxRange = range;
  cluster.light.addLight(light);
  return light;
}
export function releaseClusteredEffectLight(scene: Scene, owner: object, light: PointLight): void {
  const cluster = sceneClusters.get(scene);
  if (cluster) {
    detachClusteredLight(cluster.light, light);
    leaveCluster(scene, owner, cluster);
  }
  light.dispose();
}
const sceneNights = new WeakMap<Scene, boolean>();
/** The village scene publishes its night for building fires. */
export function setSceneNight(scene: Scene, night: boolean): void {
  sceneNights.set(scene, night);
}
/**
 * Building fires follow the village night: a fire lit by day keeps the shared
 * light cluster, and its lighting cost, on for every material. A workshop scene
 * without a solar clock shows them lit for the recipe.
 */
export function sceneNight(scene: Scene): boolean {
  return sceneNights.get(scene) ?? true;
}

/** Full canonical topology, not the currently streamed subset. */
export function roadCorners(routes: readonly TravelRoute[], width: number, height: number): TravelCell[] {
  const nodes = new Map<string, { cell: TravelCell; directions: Set<string> }>();
  for (const edge of roadEdges(routes))
    for (const [a, b] of [
      [edge.from, edge.to],
      [edge.to, edge.from],
    ]) {
      const key = `${a!.cellX}:${a!.cellY}`;
      let node = nodes.get(key);
      if (!node) {
        node = { cell: a!, directions: new Set() };
        nodes.set(key, node);
      }
      node.directions.add(
        `${Math.sign(delta(b!.cellX, a!.cellX, width))}:${Math.sign(delta(b!.cellY, a!.cellY, height))}`,
      );
    }
  return [...nodes.values()]
    .filter(
      (n) =>
        n.directions.size >= 3 ||
        (n.directions.size === 2 &&
          !(n.directions.has('1:0') && n.directions.has('-1:0')) &&
          !(n.directions.has('0:1') && n.directions.has('0:-1'))),
    )
    .map((n) => n.cell);
}

/** Four 3×1×1 blocks in a pinwheel; the upper course reverses its handedness. */
export function brazierBlocks() {
  return [0, 1].flatMap((layer) =>
    [0, 1, 2, 3].map((i) => {
      const angle = (i * Math.PI) / 2,
        sign = layer ? -1 : 1;
      return {
        x: (-0.5 * Math.cos(angle) + 1.5 * Math.sin(angle)) * sign,
        z: -0.5 * Math.sin(angle) - 1.5 * Math.cos(angle),
        y: layer + 0.5,
        angle: -angle,
      };
    }),
  );
}

/** The brazier's stone pinwheel as one merged mesh, origin at its base. */
export function brazierMasonry(scene: Scene, material: Material, name: string): Mesh {
  const meshes: Mesh[] = [];
  const scale = 0.085;
  for (const [blockIndex, block] of brazierBlocks().entries()) {
    const mesh = MeshBuilder.CreateBox(
      'brazier-block',
      { width: 3.25 * scale, height: 0.65 * scale, depth: 0.75 * scale },
      scene,
    );
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
    // Identical corner coordinates get identical offsets on adjoining faces.
    for (let v = 0; v < positions.length; v += 3) {
      const corner = (positions[v]! > 0 ? 1 : 0) + (positions[v + 1]! > 0 ? 2 : 0) + (positions[v + 2]! > 0 ? 4 : 0);
      for (let axis = 0; axis < 3; axis++) {
        const n = Math.sin((blockIndex * 8 + corner) * 127.1 + axis * 311.7) * 43758.5453;
        positions[v + axis]! += (n - Math.floor(n) - 0.5) * scale * 0.12;
      }
    }
    mesh.setVerticesData(VertexBuffer.PositionKind, positions);
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, mesh.getIndices()!, normals);
    mesh.setVerticesData(VertexBuffer.NormalKind, normals);
    mesh.scaling.setAll(0.98);
    const rim = (n: number) => Math.sign(n) * (Math.abs(n) < 1 ? 0.375 : 1.625) * scale;
    mesh.position.set(rim(block.x), block.y * 0.65 * scale, rim(block.z));
    mesh.rotation.y = block.angle;
    mesh.material = material;
    mesh.isPickable = false;
    meshes.push(mesh);
  }
  const merged = Mesh.MergeMeshes(meshes, true, false)!;
  merged.name = name;
  merged.isPickable = false;
  return merged;
}

/** Only called for the bounded, enabled lights. Preserve Babylon's bindings when unchanged. */
export function bindBrazierLights(lights: readonly PointLight[], meshes: readonly AbstractMesh[]): void {
  const targets = lights.map(() => new Set<AbstractMesh>());
  for (const mesh of meshes) {
    if (!mesh.isEnabled() || !mesh.isVisible) continue;
    const center = mesh.getBoundingInfo().boundingSphere.centerWorld;
    let first = -1,
      second = -1,
      firstDistance = 25,
      secondDistance = 25;
    for (let i = 0; i < lights.length; i++) {
      const d = Vector3.DistanceSquared(center, lights[i]!.position);
      if (d < firstDistance) {
        second = first;
        secondDistance = firstDistance;
        first = i;
        firstDistance = d;
      } else if (d < secondDistance) {
        second = i;
        secondDistance = d;
      }
    }
    for (const i of [first, second]) {
      if (i < 0) continue;
      targets[i]!.add(mesh);
      if (mesh instanceof InstancedMesh) {
        targets[i]!.add(mesh.sourceMesh);
        // Six bounded road lights plus the two global lights, attenuated per instance.
        if (mesh.material instanceof StandardMaterial) mesh.material.maxSimultaneousLights = 8;
      }
    }
    if (first >= 0) {
      if (mesh.material?.isFrozen) mesh.material.unfreeze();
      for (const sub of mesh.subMeshes ?? []) {
        const material = sub.getMaterial();
        if (material?.isFrozen) material.unfreeze();
      }
    }
  }
  lights.forEach((light, i) => {
    const next = [...targets[i]!];
    // An empty inclusion list means "all meshes" in Babylon: disable instead.
    if (light.isEnabled() !== next.length > 0) light.setEnabled(next.length > 0);
    if (
      next.length &&
      (next.length !== light.includedOnlyMeshes.length ||
        next.some((mesh, index) => mesh !== light.includedOnlyMeshes[index]))
    ) {
      light.includedOnlyMeshes = next;
    }
  });
}

/** Particles per fire, as each fire had its own system before (rendering P2). */
const FLAME_PARTICLES = 24;
/** Flame emitter of one fire, relative to its brazier point (unchanged since 30 October). */
const FLAME_LIFT = 0.1;

/** What burns: every fire of a group is alike. */
export interface FireKind {
  hearth: (scene: Scene, stone: Material) => Mesh;
  /** Light intensity, and its height above the ground. */
  light: number;
  lightHeight: number;
  /** Size of the flames, 1 for a brazier. */
  flame: number;
}
const BRAZIER: FireKind = {
  hearth: (scene, stone) => brazierMasonry(scene, stone, 'brazier-masonry-template'),
  light: 0.9,
  lightHeight: 0.16,
  flame: 1,
};

export class VillageBraziers {
  /** Every fire built, awake or asleep. */
  #items: Fire[] = [];
  /** The fires that burn: the only ones `animate` and the flames walk. */
  #awake: Fire[] = [];
  /** The building that carries these fires (stonemason, market niches), if any.
   * Its masonry is parented; flames and lights follow its world matrix, which a
   * floating-origin shift, a raised base or streamed ground move after the
   * fires were placed (« braseros fantômes », 11 November). */
  #parent: Mesh | null = null;
  #parentFlag = -1;
  readonly #born = new Vector3();
  /** Every flame of these braziers in one particle system, one draw call
   * (audit of rendering in motion, 11 November: one system per fire cost a
   * draw call and a CPU update each, 117 at night on Bressuire). Each birth
   * goes to the next fire in turn; the total rate is the sum of the fires'. */
  #flames: ParticleSystem | null = null;
  #burning = false;
  #turn = 0;
  /** Copy of the last entries applied. */
  #seen: readonly BrazierEntry[] | null = null;
  /** Inputs of the last `update`, compared by identity: they are replaced, never mutated. */
  #inputs: { refs: readonly unknown[]; extra: readonly BrazierPoint[] } | null = null;
  /** Fires created and disposed by `updatePoints` since construction (tests, browser checks);
   * falling asleep and waking count for neither. */
  readonly stats = { created: 0, removed: 0 };
  #nextBind = 0;
  #lighting = false;
  #cluster: BrazierCluster | null = null;
  #clusterChecked = false;
  #meshIndex: BrazierMeshIndex | null = null;
  #masonry: Mesh | null = null;
  readonly #stone: StandardMaterial;
  readonly #fire: DynamicTexture;
  constructor(
    private readonly scene: Scene,
    private readonly kind: FireKind = BRAZIER,
  ) {
    this.#stone = new StandardMaterial('brazier-limestone', scene);
    this.#stone.diffuseColor = Color3.FromHexString('#c4c7cb');
    this.#stone.specularColor = Color3.Black();
    this.#fire = new DynamicTexture('brazier-flame', { width: 32, height: 64 }, scene, false);
    this.#fire.hasAlpha = true;
    const ctx = this.#fire.getContext(),
      pixels = new ImageData(32, 64);
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 32; x++) {
        const t = y / 63,
          center = 16 + Math.sin(t * 8) * 2,
          width = 1 + 10 * Math.sin(t * Math.PI * 0.9);
        const edge = Math.max(0, 1 - Math.abs(x - center) / width),
          i = (y * 32 + x) * 4;
        pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255;
        pixels.data[i + 3] = Math.round(255 * edge * edge * Math.sin(t * Math.PI));
      }
    ctx.putImageData(pixels, 0, 0);
    this.#fire.update();
  }
  /**
   * The fires of the village. With `groundIdentity`, a string that changes whenever `ground` can
   * answer otherwise, a call whose inputs have not changed reads nothing.
   */
  update(
    routes: readonly TravelRoute[],
    space: WorldSpace,
    ground: (cell: TravelCell) => { code: number; height: number } | null,
    occupied: Set<string>,
    extraPoints: readonly BrazierPoint[] = [],
    plan?: InfrastructurePlan,
    snapshot?: VillageState,
    automatic?: ReturnType<typeof automaticBraziers>,
    groundIdentity?: string,
  ): void {
    const refs = [routes, space, space.version, occupied, plan, snapshot, automatic, groundIdentity],
      previous = this.#inputs;
    if (
      groundIdentity !== undefined &&
      previous &&
      refs.every((value, i) => value === previous.refs[i]) &&
      sameEntries(extraPoints, previous.extra)
    )
      return;
    const points = snapshot
      ? (automatic ?? automaticBraziers(snapshot)).map((e): BrazierEntry => {
          const seed = ((e.position.x * 13 + e.position.y * 7) % 97) / 97,
            g = ground(e);
          if (!g) return { id: e.id, seed, asleep: true };
          const p = space.project({ cellX: e.position.x / 8, cellY: e.position.y / 8 });
          return { x: p.x, y: g.height + 0.02, z: p.z, seed, id: e.id };
        })
      : roadInnerCorners(routes, space.width, space.height).flatMap(({ cell, sx, sz }): BrazierEntry[] => {
          const id = `auto:${cell.cellX}:${cell.cellY}:${sx}:${sz}`;
          if (plan?.manualLighting.includes(`${cell.cellX}:${cell.cellY}`) || plan?.suppressedBraziers.includes(id))
            return [];
          if (occupied.has(`${cell.cellX}:${cell.cellY}`)) return [];
          const hash = Math.sin(cell.cellX * 127.1 + cell.cellY * 311.7 + sx * 19.1 + sz * 47.3) * 43758.5453;
          const seed = hash - Math.floor(hash);
          const g = ground(cell);
          if (!g) return [{ id, seed, asleep: true }];
          if (g.code !== 1) return [];
          const p = space.project(cell);
          return [{ x: p.x + sx * 0.8, y: g.height + 0.02, z: p.z + sz * 0.8, seed, id }];
        });
    const manual =
      plan?.equipment.map((e): BrazierEntry => {
        const key = subCellKey(e, { widthCells: space.width, heightCells: space.height }).split(':').map(Number),
          seed = ((e.x * 13 + e.y * 7) % 97) / 97,
          g = ground({ cellX: key[0]!, cellY: key[1]! });
        if (!g) return { id: e.id, seed, asleep: true };
        const p = space.project({ cellX: e.x / 8, cellY: e.y / 8 });
        return { x: p.x, y: g.height + 0.02, z: p.z, seed, id: e.id };
      }) ?? [];
    // Extra fires stand on the same ground, and sleep without it: a village left behind is not
    // updated at every origin shift, and a fire left awake would stay where it was.
    const extra = extraPoints.map((p): BrazierEntry => {
      const cell = space.inverse(p.x, p.z);
      return ground({
        cellX: Math.round(cell.cellX) % space.width,
        cellY: Math.round(cell.cellY) % space.height,
      })
        ? p
        : { ...p, asleep: true };
    });
    this.#apply([...points, ...manual, ...extra]);
    // Kept only for a caller that can be answered from them.
    this.#inputs = groundIdentity === undefined ? null : { refs, extra: extraPoints.map((p) => ({ ...p })) };
  }
  /** Explicit decorative positions, without creating roads or resource entities.
   * A fire absent from `entries` is destroyed; a sleeping one is kept, hidden. */
  updatePoints(entries: readonly BrazierEntry[], parent?: Mesh): void {
    // The inputs `update` last saw no longer describe the fires.
    this.#inputs = null;
    this.#apply(entries, parent);
  }
  #apply(entries: readonly BrazierEntry[], parent?: Mesh): void {
    if (this.#seen && sameEntries(entries, this.#seen)) return;
    this.#seen = entries.map((p) => ({ ...p }));
    this.#nextBind = 0;
    this.#parent = parent ?? null;
    this.#parentFlag = -1;
    const toLocal = parent ? parent.computeWorldMatrix(true).clone().invert() : null;
    const previous = new Map(this.#items.map((item) => [item.key, item]));
    // A floating-origin change moves every fire by the same shift: the live
    // flames follow it; any other move only affects flames of under 0.45 s.
    let commonShift: Vector3 | null | undefined;
    this.#items = [];
    for (const [index, p] of entries.entries()) {
      // A streamed height or floating-origin change moves the same equipment.
      // Preserve its geometry, light and live particles instead of recreating them.
      const key =
          (p.id || p.renderKey) && !parent
            ? JSON.stringify([p.id ?? null, p.renderKey ?? null, p.seed])
            : JSON.stringify(p),
        existing = previous.get(key);
      if ('asleep' in p) {
        // Only a fire already built sleeps: an unpublished ground builds none.
        if (existing) {
          this.#sleep(existing);
          this.#items.push(existing);
          previous.delete(key);
        }
        continue;
      }
      if (existing) {
        const shift = new Vector3(p.x - existing.point.x, p.y - existing.point.y, p.z - existing.point.z);
        if (shift.lengthSquared() > 0) {
          for (const mesh of existing.meshes) {
            mesh.position.addInPlace(shift);
            refreshStaticHierarchy(mesh);
          }
          existing.light.position.addInPlace(shift);
        }
        // A waking fire has no live flame, and its shift spans its whole sleep.
        if (existing.asleep) this.#wake(existing);
        else
          commonShift =
            commonShift === undefined
              ? shift
              : commonShift && commonShift.equalsWithEpsilon(shift)
                ? commonShift
                : null;
        existing.point = { ...p };
        existing.local = toLocal ? Vector3.TransformCoordinates(new Vector3(p.x, p.y, p.z), toLocal) : null;
        this.#items.push(existing);
        previous.delete(key);
        continue;
      }
      // Every brazier has the same masonry: a native instance of one template.
      // Cloning copied each mesh's properties by reflection (~1 ms per brazier).
      this.stats.created++;
      const template = this.#masonryTemplate(),
        masonry = template.createInstance('brazier-masonry');
      masonry.position.set(p.x, p.y, p.z);
      masonry.isPickable = Boolean(p.id);
      masonry.metadata = p.id ? { equipmentId: p.id } : null;
      if (parent) masonry.setParent(parent);
      else freezeStaticHierarchy(masonry);
      const meshes: AbstractMesh[] = [masonry];
      // Born outside the scene: registering a light, or toggling it, walks every
      // mesh (≈250 fires × 10 000 meshes). The cluster ignores a light's enabled
      // state, so only the bounded fallback joins the scene and starts disabled.
      const name = `brazier-light-${index}`,
        at = new Vector3(p.x, p.y + this.kind.lightHeight, p.z);
      // Until a fire learns that the cluster is unsupported, lights are built for it.
      let light = brazierLight(!this.#clusterChecked || this.#cluster !== null, name, at, this.scene);
      if (!this.#clusterChecked) {
        this.#clusterChecked = true;
        this.#cluster = joinCluster(this.scene, this, light);
        // Existing frozen materials must compile the new light type once.
        if (this.#cluster) for (const material of this.scene.materials) if (material.isFrozen) material.unfreeze();
        const canvas = this.scene.getEngine().getRenderingCanvas();
        if (import.meta.env.DEV && canvas) canvas.dataset.brazierLighting = this.#cluster ? 'clustered' : 'bounded';
      }
      if (this.#cluster) this.#cluster.light.addLight(light);
      else {
        if (light instanceof ClusteredPointLight) {
          light.dispose();
          light = brazierLight(false, name, at, this.scene);
        }
        this.scene.addLight(light);
        light.setEnabled(false);
        // Babylon lights an instance through its source.
        light.includedOnlyMeshes = [...meshes, template];
      }
      this.#items.push({
        key,
        point: { ...p },
        meshes,
        light,
        phase: p.seed * Math.PI * 2,
        tempo: 0.8 + p.seed * 0.4,
        local: toLocal ? Vector3.TransformCoordinates(new Vector3(p.x, p.y, p.z), toLocal) : null,
        asleep: false,
      });
    }
    this.#awake = this.#items.filter((item) => !item.asleep);
    if (commonShift && this.#flames)
      for (const particle of this.#flames.particles) particle.position.addInPlace(commonShift);
    this.#sizeFlames();
    // With no fire left awake, the flames still in the air would hang over hidden braziers.
    if (!this.#awake.length) this.#burn(false);
    for (const item of previous.values()) {
      this.stats.removed++;
      if (this.#cluster) detachClusteredLight(this.#cluster.light, item.light);
      item.light.dispose();
      for (const mesh of item.meshes) mesh.dispose(false, false);
    }
  }
  /** Hidden, unlit and without flames, with nothing disposed: disposing a light
   * walks every mesh of the scene, for each fire of a village left behind. */
  #sleep(item: Fire): void {
    if (item.asleep) return;
    item.asleep = true;
    item.light.intensity = 0;
    for (const mesh of item.meshes) mesh.setEnabled(false);
    // The cluster draws its lights whatever their enabled state, and at any distance: out of it.
    if (this.#cluster) detachClusteredLight(this.#cluster.light, item.light);
    else if (item.light.isEnabled()) item.light.setEnabled(false);
  }
  #wake(item: Fire): void {
    item.asleep = false;
    for (const mesh of item.meshes) mesh.setEnabled(true);
    this.#cluster?.light.addLight(item.light);
  }
  /** One equipment's masonry, for a transient tint; never called per frame. */
  meshesOf(id: string): readonly AbstractMesh[] {
    // Legacy equipment by id, anchor fires by render key (demolition tint).
    return this.#awake.find((item) => item.point.id === id || item.point.renderKey === id)?.meshes ?? [];
  }
  animate(now: number, night: boolean, alpha: number): void {
    const lighting = night && alpha > 0;
    if (lighting !== this.#lighting) {
      this.#lighting = lighting;
      this.#nextBind = 0;
    }
    if (this.#cluster) {
      if (lighting && this.#awake.length) this.#cluster.active.add(this);
      else this.#cluster.active.delete(this);
      const enabled = this.#cluster.active.size > 0;
      if (this.#cluster.light.isEnabled() !== enabled) this.#cluster.light.setEnabled(enabled);
    }
    if (!this.#cluster && !lighting)
      for (const item of this.#awake) if (item.light.isEnabled()) item.light.setEnabled(false);
    if (alpha <= 0) {
      for (const item of this.#awake) {
        item.light.intensity = 0;
        for (const mesh of item.meshes) mesh.setEnabled(false);
      }
      this.#burn(false);
      this.#nextBind = 0;
      return;
    }
    if (this.#masonry && this.#masonry.visibility !== alpha) this.#masonry.visibility = alpha;
    if (!this.#cluster && lighting && this.#awake.length && now >= this.#nextBind) {
      this.#nextBind = now + 1000;
      const eye = this.scene.activeCamera?.globalPosition ?? Vector3.Zero();
      const active = this.#awake
        .slice()
        .sort((a, b) => Vector3.DistanceSquared(a.light.position, eye) - Vector3.DistanceSquared(b.light.position, eye))
        .slice(0, 6);
      const selected = new Set(active);
      for (const item of this.#awake) if (!selected.has(item) && item.light.isEnabled()) item.light.setEnabled(false);
      const lights = active.map((item) => item.light);
      this.#meshIndex ??= new BrazierMeshIndex(this.scene);
      bindBrazierLights(lights, this.#meshIndex.nearby(lights));
    }
    // A building's fires: their lights follow it when its world matrix changed
    // (O(fires) then, O(1) otherwise); their flames follow it at birth.
    const parent = this.#parent;
    if (parent && !parent.isDisposed()) {
      const world = parent.getWorldMatrix();
      if (world.updateFlag !== this.#parentFlag) {
        this.#parentFlag = world.updateFlag;
        for (const item of this.#items)
          if (item.local) {
            Vector3.TransformCoordinatesToRef(item.local, world, item.light.position);
            item.light.position.y += this.kind.lightHeight;
          }
      }
    }
    let rate = 0;
    for (const item of this.#awake) {
      const t = now * item.tempo,
        phase = item.phase;
      const flicker = 1 + 0.12 * Math.sin(t * 0.011 + phase) + 0.07 * Math.sin(t * 0.027 + phase * 2.3);
      for (const mesh of item.meshes) mesh.setEnabled(alpha > 0);
      rate += (29 + 9 * Math.sin(t * 0.0047 + phase)) * alpha;
      item.light.intensity = night ? this.kind.light * flicker * alpha : 0;
    }
    if (this.#flames) this.#flames.emitRate = rate;
    this.#burn(night && this.#awake.length > 0);
  }
  /** Starts or stops every flame at once. */
  #burn(burning: boolean): void {
    if (burning === this.#burning || !this.#flames) return;
    this.#burning = burning;
    if (burning) this.#flames.start();
    else {
      this.#flames.stop();
      this.#flames.reset();
    }
  }
  /** The shared flame system, with room for 24 particles per fire. Rebuilt
   * only when the number of fires outgrows it, never per frame; sleeping fires
   * keep their room, so that waking rebuilds nothing. */
  #sizeFlames(): void {
    if (!this.#items.length) {
      this.#flames?.dispose(false);
      this.#flames = null;
      this.#burning = false;
      return;
    }
    const needed = Math.max(64, Math.ceil((this.#items.length * FLAME_PARTICLES) / 64) * 64);
    if (this.#flames && this.#flames.getCapacity() >= needed) return;
    const burning = this.#burning;
    this.#flames?.dispose(false);
    this.#burning = false;
    const flames = new ParticleSystem('brazier-fires', needed, this.scene),
      emitter = new CustomParticleEmitter();
    emitter.particlePositionGenerator = (_index, _particle, out) => {
      const items = this.#awake;
      if (!items.length) return void out.set(0, -1000, 0);
      const item = items[this.#turn++ % items.length]!,
        parent = this.#parent;
      // A building's fire is born where its building is now, not where it was built.
      const p =
        item.local && parent && !parent.isDisposed()
          ? Vector3.TransformCoordinatesToRef(item.local, parent.getWorldMatrix(), this.#born)
          : item.point;
      out.set(
        p.x + (Math.random() - 0.5) * 0.012,
        p.y + FLAME_LIFT + Math.random() * 0.005,
        p.z + (Math.random() - 0.5) * 0.012,
      );
    };
    emitter.particleDirectionGenerator = (_index, _particle, out) => {
      out.set((Math.random() - 0.5) * 0.023, 0.107 + Math.random() * 0.076, (Math.random() - 0.5) * 0.023);
    };
    flames.particleEmitterType = emitter;
    flames.emitter = Vector3.Zero();
    flames.particleTexture = this.#fire;
    flames.minEmitPower = flames.maxEmitPower = this.kind.flame;
    flames.emitRate = 0;
    flames.minLifeTime = 0.22;
    flames.maxLifeTime = 0.45;
    flames.updateSpeed = 1 / 60;
    flames.minSize = 0.03 * this.kind.flame;
    flames.maxSize = 0.053 * this.kind.flame;
    flames.minScaleX = 0.275;
    flames.maxScaleX = 0.4;
    flames.minScaleY = 1.1;
    flames.maxScaleY = 1.6;
    flames.addSizeGradient(0, 0.5);
    flames.addSizeGradient(0.3, 1);
    flames.addSizeGradient(1, 0);
    flames.addColorGradient(0, new Color4(1, 0.8, 0.28, 0.65));
    flames.addColorGradient(0.35, new Color4(1, 0.38, 0.045, 0.5));
    flames.addColorGradient(1, new Color4(0.6, 0.08, 0.01, 0));
    flames.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.#flames = flames;
    this.#burn(burning);
  }
  #masonryTemplate(): Mesh {
    if (this.#masonry) return this.#masonry;
    this.#masonry = this.kind.hearth(this.scene, this.#stone);
    // Instances share their source's visibility; the template itself is never drawn.
    this.#masonry.isVisible = false;
    return this.#masonry;
  }
  #clear(): void {
    for (const item of this.#items) {
      if (this.#cluster) detachClusteredLight(this.#cluster.light, item.light);
      item.light.dispose();
      for (const mesh of item.meshes) mesh.dispose(false, false);
    }
    this.#items = [];
    this.#awake = [];
    this.#seen = null;
    this.#inputs = null;
    this.#flames?.dispose(false);
    this.#flames = null;
    this.#burning = false;
  }
  dispose(): void {
    this.#clear();
    this.#meshIndex?.dispose();
    this.#meshIndex = null;
    if (this.#cluster) {
      this.#cluster.active.delete(this);
      leaveCluster(this.scene, this, this.#cluster);
      const lit = this.#cluster.active.size > 0;
      // Even an unchanged toggle walks every mesh: the beacon may remain the only owner.
      if (this.#cluster.owners.size > 0 && this.#cluster.light.isEnabled() !== lit) this.#cluster.light.setEnabled(lit);
      this.#cluster = null;
    }
    this.#masonry?.dispose(false, false);
    this.#masonry = null;
    this.#stone.dispose();
    this.#fire.dispose();
  }
}

import '@babylonjs/core/Meshes/thinInstanceMesh';
import { wrapCoordinate, type RoadAccessoryKind, type RoadAccessoryView } from '@arbestra/contracts';
import type { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { brazierMasonry, VillageBraziers, type BrazierEntry } from './village-braziers';
import type { WorldSpace } from './world-space';

/** Height of the ground at a continuous cell position, null where not yet published. */
export type AccessoryGround = (x: number, y: number) => number | null;

/** Fires of the infrastructure plan within this many eighths hide a brazier (one visible fire). */
const LEGACY_OVERLAP = 2;

/**
 * Braziers beside the roads (docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md §5), drawn by the fire
 * service (instanced masonry, bounded particles and clustered lights). Only the fires that changed
 * are created or disposed; a ground or origin change moves the others, and a fire whose ground is
 * retired sleeps until it returns.
 */
export class RoadAccessoryBraziers {
  readonly fires: VillageBraziers;
  #all: readonly RoadAccessoryView[] | null = null;
  #legacy: ReadonlySet<string> | undefined = undefined;
  #ground: string | undefined = undefined;
  #views: RoadAccessoryView[] = [];
  /** Braziers hidden because a fire of the plan stands there (browser check). */
  hiddenByLegacy = 0;
  constructor(scene: Scene) {
    this.fires = new VillageBraziers(scene);
  }
  /** Returns the number of fires created or disposed (0 when nothing changed). */
  update(
    all: readonly RoadAccessoryView[],
    space: WorldSpace,
    ground: AccessoryGround,
    legacy: ReadonlySet<string> | undefined,
    groundIdentity: string | undefined,
  ): number {
    const same = all === this.#all && legacy === this.#legacy,
      placement = `${groundIdentity}|${space.version}|${space.width}:${space.height}`;
    if (same && placement === this.#ground) return 0;
    if (!same) {
      const shape = { widthCells: space.width, heightCells: space.height },
        views = all.filter((v) => v.kind === 'brazier');
      this.#views = legacy?.size ? views.filter((v) => !nearLegacy(v, legacy, shape)) : views;
      this.hiddenByLegacy = views.length - this.#views.length;
      this.#all = all;
      this.#legacy = legacy;
    }
    this.#ground = placement;
    const points: BrazierEntry[] = [];
    for (const v of this.#views) {
      const height = ground(v.cellX, v.cellY),
        seed = ((v.cellX * 52 + v.cellY * 28 + 97) % 97) / 97,
        // Not an equipment id: these fires are not picked by the tools of the plan.
        renderKey = `accessory:${v.id}`;
      if (height === null) {
        points.push({ renderKey, seed, asleep: true });
        continue;
      }
      const p = space.project(v);
      // Above the road tiles, laid 2 cm over the highest sampled ground point.
      points.push({ x: p.x, y: height + 0.03, z: p.z, seed, renderKey });
    }
    const before = this.fires.stats.created + this.fires.stats.removed;
    this.fires.updatePoints(points);
    return this.fires.stats.created + this.fires.stats.removed - before;
  }
  animate(now: number, night: boolean, alpha: number) {
    this.fires.animate(now, night, alpha);
  }
  dispose() {
    this.fires.dispose();
  }
}

function nearLegacy(
  v: RoadAccessoryView,
  legacy: ReadonlySet<string>,
  world: { widthCells: number; heightCells: number },
): boolean {
  const p = { x: Math.round(v.cellX * 8), y: Math.round(v.cellY * 8) };
  for (let dy = -LEGACY_OVERLAP; dy <= LEGACY_OVERLAP; dy++)
    for (let dx = -LEGACY_OVERLAP; dx <= LEGACY_OVERLAP; dx++)
      if (
        legacy.has(
          `${wrapCoordinate(p.x + dx, world.widthCells * 8)}:${wrapCoordinate(p.y + dy, world.heightCells * 8)}`,
        )
      )
        return true;
  return false;
}

/**
 * Free places around the pointer of the tool: one thin instance each, the whole (bounded) set
 * rewritten when the pointer reaches another quarter. In the local plane; `shift` follows a rebase.
 */
export class RoadAccessoryMarkers {
  readonly #mesh: Mesh;
  readonly #material: StandardMaterial;
  constructor(scene: Scene) {
    this.#material = new StandardMaterial('road-accessory-markers', scene);
    this.#material.specularColor = Color3.Black();
    this.#material.disableLighting = true;
    this.#material.emissiveColor = Color3.FromHexString('#5aa8e6');
    this.#material.alpha = 0.55;
    this.#mesh = MeshBuilder.CreateBox('road-accessory-markers', { size: 1 }, scene);
    this.#mesh.material = this.#material;
    this.#mesh.isPickable = false;
    this.#mesh.setEnabled(false);
  }
  get count() {
    return this.#mesh.thinInstanceCount;
  }
  /** Replaces the markers (x, y, z in the local plane); bounded by the caller. */
  set(points: ReadonlyArray<{ x: number; y: number; z: number }>, size: number) {
    const buffer = new Float32Array(points.length * 16),
      m = new Matrix(),
      at = new Vector3(),
      scale = new Vector3(size, 0.02, size),
      { x, z } = this.#mesh.position;
    points.forEach((p, i) => {
      Matrix.ComposeToRef(scale, Quaternion.Identity(), at.set(p.x - x, p.y, p.z - z), m);
      m.copyToArray(buffer, i * 16);
    });
    this.#mesh.thinInstanceSetBuffer('matrix', buffer, 16, false);
    this.#mesh.setEnabled(points.length > 0);
  }
  clear() {
    if (!this.#mesh.thinInstanceCount) return;
    this.#mesh.thinInstanceCount = 0;
    this.#mesh.setEnabled(false);
  }
  visible(value: boolean) {
    this.#mesh.setEnabled(value && this.#mesh.thinInstanceCount > 0);
  }
  shift(x: number, z: number) {
    this.#mesh.position.x -= x;
    this.#mesh.position.z -= z;
  }
  dispose() {
    this.#mesh.dispose();
    this.#material.dispose();
  }
}

/** What the ghost shows: an accessory, and how to make its shape (null while its model loads). */
export interface GhostAccessory {
  kind: RoadAccessoryKind;
  rotation: number;
  shape: () => Mesh | null;
}
/**
 * Translucent accessory following the pointer of the tool: faint where it
 * floats, clearer once it snaps to a free place. One mesh
 * moved per pointer sample; a shape is made once per kind.
 */
export class RoadAccessoryGhost {
  readonly #shapes = new Map<RoadAccessoryKind, Mesh>();
  readonly #material: StandardMaterial;
  #mesh: Mesh;
  constructor(scene: Scene) {
    this.#material = new StandardMaterial('road-accessory-ghost', scene);
    this.#material.specularColor = Color3.Black();
    this.#material.disableLighting = true;
    this.#material.emissiveColor = Color3.FromHexString('#bfe6ff');
    this.#mesh = brazierMasonry(scene, this.#material, 'road-accessory-ghost');
    this.#mesh.setEnabled(false);
    this.#shapes.set('brazier', this.#mesh);
  }
  get shown() {
    return this.#mesh.isEnabled();
  }
  get position() {
    return this.#mesh.position;
  }
  /** Shows the ghost at `point` (local plane), or hides it with null. */
  set(point: { x: number; y: number; z: number } | null, snapped: boolean, accessory?: GhostAccessory) {
    const mesh = point && this.#shape(accessory);
    if (mesh !== this.#mesh) this.#mesh.setEnabled(false);
    if (!mesh) return;
    this.#mesh = mesh;
    this.#material.alpha = snapped ? 0.6 : 0.25;
    mesh.position.set(point.x, point.y, point.z);
    mesh.rotation.y = accessory?.rotation ?? 0;
    mesh.setEnabled(true);
  }
  #shape(accessory: GhostAccessory | undefined): Mesh | null {
    const kind = accessory?.kind ?? 'brazier',
      known = this.#shapes.get(kind);
    if (known) return known;
    const made = accessory!.shape();
    if (!made) return null;
    made.material = this.#material;
    made.isPickable = false;
    this.#shapes.set(kind, made);
    return made;
  }
  shift(x: number, z: number) {
    this.#mesh.position.x -= x;
    this.#mesh.position.z -= z;
  }
  dispose() {
    for (const mesh of this.#shapes.values()) mesh.dispose();
    this.#material.dispose();
  }
}

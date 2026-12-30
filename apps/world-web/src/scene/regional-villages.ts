import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/Builders/boxBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Observer } from '@babylonjs/core/Misc/observable';
import type { Scene } from '@babylonjs/core/scene';
import type { TerrainVillageOverview, TravelCell } from '@arbestra/contracts';
import { RegionalBuildingModels } from './regional-building-models';
import { freezeStaticHierarchy, refreshStaticHierarchy } from './static-transforms';
import { regionChunkCells } from './village-ground';
import { CELL_UNITS, normalize, type WorldSpace } from './world-space';

/** Bake colored volumes into one draw mesh, without per-building nodes. */
export function volumeMesh(
  scene: Scene,
  name: string,
  blocks: Array<{
    x: number;
    z: number;
    y: number;
    width: number;
    depth: number;
    height: number;
    color: number[];
  }>,
  material: StandardMaterial,
): Mesh {
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = [],
    colors: number[] = [];
  for (const block of blocks) {
    const box = VertexData.CreateBox({ width: block.width, depth: block.depth, height: block.height });
    const base = positions.length / 3;
    for (let i = 0; i < box.positions!.length; i += 3) {
      positions.push(box.positions![i]! + block.x, box.positions![i + 1]! + block.y, box.positions![i + 2]! + block.z);
      colors.push(...block.color, 1);
    }
    normals.push(...box.normals!);
    indices.push(...Array.from(box.indices!, (i) => i + base));
  }
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  data.colors = colors;
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}

type Village = TerrainVillageOverview['villages'][number];
type Block = Village['blocks'][number];
type Ground = (x: number, y: number) => number | null;

/**
 * Height kept above the ground of each block in a neighbouring village's bounding
 * sphere: the overview carries no heights, and silhouettes rise to 2.5 units.
 * Generous on purpose, a larger sphere only culls a little later.
 */
const VILLAGE_BUILDING_HEIGHT = 40;
/** Added to that sphere: models overhanging their footprint, and a safety edge against popping at the screen border. */
const VILLAGE_FRUSTUM_MARGIN = 10;

/** A unit drawn moves the sheet up to a block around it: cells watched around a village's blocks. */
const VILLAGE_SURFACE_MARGIN = 16;
/** Villages laid again per frame when the surface moves, and the least time between two layings of one. */
export const VILLAGE_LAYS_PER_FRAME = 2,
  VILLAGE_LAY_MS = 250;
/** Where the height of a block is read: its middle and its corners, in half footprints. */
const SAMPLES = [
  [0, 0],
  [-1, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
] as const;

/** The surface the villages stand on (RegionalOverview): when it last changed, everywhere and over a chunk. */
export type RegionalSurface = {
  readonly surfaceStamp: number;
  surfaceStampAt(cellX: number, cellY: number): number;
};

/** A neighbouring village: what to lay it from, and the world sphere tested against the camera frustum. */
type VillageView = {
  root: Mesh;
  village: Village;
  bodies: Array<{ body: Mesh; block: Block }>;
  /** The chunks its blocks stand over, and the newest of their surface stamps it was laid or marked at. */
  chunks: TravelCell[];
  stamp: number;
  stale: boolean;
  laidAt: number;
  /** Centre of the sphere, from the root and in the world. */
  offset: Vector3;
  centre: Vector3;
  radius: number;
  inView: boolean;
};

/** The chunks under a village's blocks, with the margin the sheet moves by around a drawn unit. */
function surfaceChunks(village: Village, world: TerrainVillageOverview['world']): TravelCell[] {
  if (!village.blocks.length) return [];
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const block of village.blocks) {
    const dx = (block.width - 1) / 2,
      dy = (block.depth - 1) / 2;
    left = Math.min(left, block.x - dx);
    top = Math.min(top, block.y - dy);
    right = Math.max(right, block.x + dx);
    bottom = Math.max(bottom, block.y + dy);
  }
  const originCellX = Math.floor(village.anchorCellX + left),
    originCellY = Math.floor(village.anchorCellY + top);
  return regionChunkCells(
    {
      originCellX,
      originCellY,
      width: Math.ceil(village.anchorCellX + right) - originCellX + 1,
      height: Math.ceil(village.anchorCellY + bottom) - originCellY + 1,
    },
    world,
    VILLAGE_SURFACE_MARGIN,
  );
}

/** The newest surface stamp of these chunks: it moves when one of them does, the counter being global. */
function newestStamp(chunks: readonly TravelCell[], surface: RegionalSurface): number {
  let newest = 0;
  for (const { cellX, cellY } of chunks) newest = Math.max(newest, surface.surfaceStampAt(cellX, cellY));
  return newest;
}

/** Roofed fallback for legacy reports and while a real exterior is loading. */
function silhouette(scene: Scene, name: string, block: Block, material: StandardMaterial): Mesh {
  const width = block.width * CELL_UNITS * 0.88,
    depth = block.depth * CELL_UNITS * 0.88;
  const garden = block.garden || block.exterior?.model === 'garden';
  const height = garden ? 0.12 : 1.5;
  const walls = volumeMesh(
    scene,
    name,
    [{ x: 0, z: 0, y: height / 2, width, depth, height, color: garden ? [0.28, 0.35, 0.14] : [0.65, 0.59, 0.46] }],
    material,
  );
  if (!garden) {
    const data = VertexData.ExtractFromMesh(walls),
      roof = new VertexData();
    roof.positions = [
      -width / 2,
      height,
      -depth / 2,
      width / 2,
      height,
      -depth / 2,
      0,
      height + 1,
      -depth / 2,
      -width / 2,
      height,
      depth / 2,
      width / 2,
      height,
      depth / 2,
      0,
      height + 1,
      depth / 2,
    ];
    roof.indices = [0, 2, 1, 3, 4, 5, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 4, 0, 1, 4, 0, 4, 3];
    roof.normals = [];
    VertexData.ComputeNormals(roof.positions, roof.indices, roof.normals);
    roof.colors = Array.from({ length: 6 }, () => [0.48, 0.29, 0.16, 1]).flat();
    data.merge(roof, true).applyToMesh(walls);
  }
  return walls;
}

export class RegionalVillages {
  readonly meshes = new Map<string, Mesh>();
  readonly #material: StandardMaterial;
  readonly #models: RegionalBuildingModels;
  readonly #signatures = new Map<string, string>();
  #queue: Array<{ parent: Mesh; placeholder: Mesh; block: Block }> = [];
  #active = 0;
  #data: TerrainVillageOverview | null = null;
  #version = -1;
  #ownVillage = '';
  #dirty = false;
  #visible = true;
  /** One per neighbouring village (32 at most, the server's limit); read by #cull on every frame. */
  #views: VillageView[] = [];
  /** The surface stamp the villages were compared with, how many wait to be laid, and whose turn it is. */
  #stamp = NaN;
  #stale = 0;
  #turn = 0;
  readonly #cullObserver: Observer<Scene>;
  /** Sphere-frustum tests run so far: one per village and per evaluated frame at most. */
  frustumTests = 0;
  constructor(
    private readonly scene: Scene,
    private readonly ground: Ground = () => 0,
  ) {
    this.#material = new StandardMaterial('regional-villages-material', scene);
    this.#material.diffuseColor = Color3.White();
    this.#material.specularColor = Color3.Black();
    this.#models = new RegionalBuildingModels(scene);
    // After the camera's update and the frustum planes of this frame, before
    // Babylon gathers its candidates: no frame of lag, so no village pops in.
    this.#cullObserver = scene.onBeforeActiveMeshesEvaluationObservable.add(() => this.#cull());
  }
  set(data: TerrainVillageOverview): void {
    this.#data = data;
    this.#dirty = true;
  }
  visible(enabled: boolean): void {
    this.#visible = enabled;
    // Every root has its view as soon as it is made. A village last seen out of
    // frame stays disabled; the next evaluation tests it again before drawing.
    for (const view of this.#views) this.#apply(view);
  }

  /**
   * Villages that arrive are laid at once. After that, one is laid again only when the surface under
   * it changes: two a frame at most, each at most every 250 ms. An origin shift moves the roots and
   * the spheres without a ground sample. O(1) while nothing changes and nothing waits.
   */
  update(space: WorldSpace, ownVillage: string, surface?: RegionalSurface, now = 0): void {
    const changed = this.#dirty || this.#ownVillage !== ownVillage;
    if (this.#data && changed) {
      const keep = new Set<string>();
      for (const village of this.#data.villages) {
        if (village.id === ownVillage) continue;
        const key = village.id ?? `silhouette-${village.anchorCellX}:${village.anchorCellY}`;
        keep.add(key);
        const signature = JSON.stringify(village);
        if (this.#signatures.get(key) === signature) continue;
        this.#remove(key);
        const root = new Mesh(`regional-village-${key}`, this.scene);
        root.isPickable = false;
        root.setEnabled(this.#visible);
        this.meshes.set(key, root);
        this.#signatures.set(key, signature);
        const view: VillageView = {
          root,
          village,
          bodies: [],
          chunks: surfaceChunks(village, this.#data.world),
          stamp: NaN,
          stale: false,
          laidAt: -Infinity,
          offset: new Vector3(),
          centre: new Vector3(),
          radius: VILLAGE_FRUSTUM_MARGIN,
          inView: true,
        };
        this.#views.push(view);
        for (const [index, block] of village.blocks.entries()) {
          const body = new Mesh(`${root.name}-building-${index}`, this.scene);
          body.parent = root;
          body.isPickable = false;
          body.position.set(block.x * CELL_UNITS, 0, block.y * CELL_UNITS);
          view.bodies.push({ body, block });
          const placeholder = silhouette(this.scene, `${body.name}-silhouette`, block, this.#material);
          placeholder.parent = body;
          if (block.exterior && block.exterior.model !== 'garden') {
            const model = new Mesh(`${body.name}-exterior`, this.scene);
            model.parent = body;
            model.isPickable = false;
            const e = block.exterior;
            body.rotation.y = (e.quarterTurns * Math.PI) / 2;
            placeholder.rotation.y = -body.rotation.y;
            model.position.x = e.offset?.[0] ?? 0;
            model.position.z = e.offset?.[1] ?? 0;
            // Canonical assets face -X for halls and -Z for houses. Flip the
            // visible facade without rotating a rectangular footprint sideways.
            if (e.model === 'town-hall' && e.entranceFace === '+x') model.rotation.y = Math.PI;
            else if (e.model.startsWith('dwelling') && e.entranceFace)
              model.rotation.y = ({ '-z': 0, '+x': -1, '+z': 2, '-x': 1 }[e.entranceFace] * Math.PI) / 2;
            this.#queue.push({ parent: model, placeholder, block });
          }
        }
      }
      for (const key of this.meshes.keys()) if (!keep.has(key)) this.#remove(key);
      this.#queue = this.#queue.filter((item) => !item.parent.isDisposed());
    }
    if (this.#data && (changed || this.#version !== space.version)) {
      for (const view of this.#views) this.#locate(view, space);
      this.#dirty = false;
      this.#version = space.version;
      this.#ownVillage = ownVillage;
    }
    if (changed) for (const view of this.#views) if (view.laidAt === -Infinity) this.#lay(view, space, now, surface);
    if (surface) this.#follow(space, surface, now);
    // Bound concurrent decoding/instantiation and start at most two models per
    // frame. Unchanged samples and camera rebases never rebuild the geometry.
    for (let started = 0; started < 2 && this.#active < 2 && this.#queue.length; started++) {
      const next = this.#queue.shift()!;
      if (next.parent.isDisposed()) continue;
      this.#active++;
      void this.#models
        .attach(next.parent, next.block.exterior!)
        .then(() => {
          if (!next.parent.isDisposed()) {
            next.placeholder.dispose();
            const village = next.parent.parent?.parent;
            if (village instanceof Mesh) refreshStaticHierarchy(village);
          }
        })
        .catch((error) => {
          if (!next.parent.isDisposed()) {
            next.parent.metadata = { exteriorError: true };
            console.warn('Regional exterior unavailable; keeping silhouette', error);
          }
        })
        .finally(() => this.#active--);
    }
  }
  /** Puts the root where the origin places it, its sphere with it. No ground sample. */
  #locate(view: VillageView, space: WorldSpace): void {
    const { root, village } = view,
      point = space.project({ cellX: village.anchorCellX, cellY: village.anchorCellY });
    if (root.position.x !== point.x || root.position.z !== point.z) {
      root.position.set(point.x, 0, point.z);
      refreshStaticHierarchy(root);
    }
    root.position.addToRef(view.offset, view.centre);
  }
  /** Stands each block on the highest of its five samples: 320 reads for 64 blocks. */
  #lay(view: VillageView, space: WorldSpace, now: number, surface?: RegionalSurface): void {
    const { village, root } = view;
    // Root-local extents of the village: [minX, minY, minZ, maxX, maxY, maxZ].
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const { body, block } of view.bodies) {
      // Ground follows streamed terrain, including later publication.
      const cx = village.anchorCellX + block.x,
        cy = village.anchorCellY + block.y,
        dx = (block.width - 1) / 2,
        dy = (block.depth - 1) / 2;
      let highest = -Infinity;
      for (const [x, y] of SAMPLES) {
        const height = this.ground(normalize(cx + x * dx, space.width), normalize(cy + y * dy, space.height));
        if (height !== null && Number.isFinite(height)) highest = Math.max(highest, height);
      }
      body.position.y = highest === -Infinity ? 0.02 : highest + 0.02;
      // Any quarter turn and the exterior offset stay inside this square.
      const half =
        (Math.max(block.width, block.depth) * CELL_UNITS) / 2 +
        Math.hypot(block.exterior?.offset?.[0] ?? 0, block.exterior?.offset?.[1] ?? 0);
      box[0] = Math.min(box[0]!, body.position.x - half);
      box[1] = Math.min(box[1]!, body.position.y);
      box[2] = Math.min(box[2]!, body.position.z - half);
      box[3] = Math.max(box[3]!, body.position.x + half);
      box[4] = Math.max(box[4]!, body.position.y + VILLAGE_BUILDING_HEIGHT);
      box[5] = Math.max(box[5]!, body.position.z + half);
    }
    freezeStaticHierarchy(root);
    if (view.bodies.length) {
      view.offset.set((box[0]! + box[3]!) / 2, (box[1]! + box[4]!) / 2, (box[2]! + box[5]!) / 2);
      view.radius = Math.hypot(box[3]! - box[0]!, box[4]! - box[1]!, box[5]! - box[2]!) / 2 + VILLAGE_FRUSTUM_MARGIN;
    }
    root.position.addToRef(view.offset, view.centre);
    view.laidAt = now;
    if (surface) view.stamp = newestStamp(view.chunks, surface);
  }
  /**
   * Lays again what the surface moved under. Read at each change of its stamp, one stamp per village;
   * the villages waiting take turns.
   */
  #follow(space: WorldSpace, surface: RegionalSurface, now: number): void {
    if (surface.surfaceStamp !== this.#stamp) {
      this.#stamp = surface.surfaceStamp;
      for (const view of this.#views) {
        const stamp = newestStamp(view.chunks, surface);
        if (stamp === view.stamp) continue;
        view.stamp = stamp;
        if (view.stale) continue;
        view.stale = true;
        this.#stale++;
      }
    }
    if (!this.#stale) return;
    const count = this.#views.length,
      first = this.#turn;
    for (let k = 0, laid = 0; k < count && laid < VILLAGE_LAYS_PER_FRAME; k++) {
      const index = (first + k) % count,
        view = this.#views[index]!;
      if (!view.stale || now - view.laidAt < VILLAGE_LAY_MS) continue;
      view.stale = false;
      this.#stale--;
      this.#lay(view, space, now, surface);
      this.#turn = index + 1;
      laid++;
    }
  }
  /**
   * A village whose sphere lies outside the frustum is drawn by nobody: disabled,
   * selectEnabledCandidates (enabled-candidates.ts) no longer hands its meshes to
   * Babylon. O(villages) per frame, no walk over blocks or meshes, no allocation,
   * setEnabled only on a change (docs/SPEC-RENDU-P5-OBJETS-TRIES-2026-12-10.md §3.2).
   */
  #cull(): void {
    const planes = this.scene.frustumPlanes;
    if (!this.#visible || !planes) return;
    for (let i = 0; i < this.#views.length; i++) {
      const view = this.#views[i]!;
      this.frustumTests++;
      let inside = true;
      for (let p = 0; p < planes.length && inside; p++) inside = planes[p]!.dotCoordinate(view.centre) > -view.radius;
      view.inView = inside;
      this.#apply(view);
    }
  }
  #apply(view: VillageView): void {
    const enabled = this.#visible && view.inView;
    if (!view.root.isDisposed() && view.root.isEnabled(false) !== enabled) view.root.setEnabled(enabled);
  }
  #remove(key: string): void {
    const root = this.meshes.get(key);
    if (root) {
      const index = this.#views.findIndex((view) => view.root === root);
      if (this.#views[index]!.stale) this.#stale--;
      this.#views.splice(index, 1);
      root.dispose(false, false);
    }
    this.meshes.delete(key);
    this.#signatures.delete(key);
  }
  clear(): void {
    for (const key of this.meshes.keys()) this.#remove(key);
    this.#queue = [];
    this.#views = [];
    this.#data = null;
    this.#stamp = NaN;
    this.#stale = this.#turn = 0;
  }
  dispose(): void {
    this.clear();
    this.scene.onBeforeActiveMeshesEvaluationObservable.remove(this.#cullObserver);
    this.#models.dispose();
    this.#material.dispose();
  }
}

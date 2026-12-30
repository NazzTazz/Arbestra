import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { NaturalFeature, TerrainChunk, TravelCell, TravelRoute } from '@arbestra/contracts';
import { pavedProfiles } from './road-profile';
import { infrastructurePlanSurface, type InfrastructurePlan, type RoadPixel } from '@arbestra/contracts';
import { buildTerrainUnit, RENDER_UNIT_CELLS as UNIT } from './terrain-unit';
import { rc1VertexUnitSignature } from './rc1-terrain';
import { type ChunkDemand, WorldSpace, normalize, delta } from './world-space';
import type { TerrainStore } from './terrain-store';
import { TERRAIN_STREAMING } from './terrain-settings';
import { freezeStaticHierarchy, refreshStaticHierarchy } from './static-transforms';
import { woodlandSignature } from './grove-trees';

interface Unit {
  signature: string;
  meshes: Mesh[];
  ground: boolean;
}
interface Resident {
  chunk: Pick<TerrainChunk, 'originCellX' | 'originCellY'>;
  root: TransformNode;
  units: Map<string, Unit>;
  /** groundVersionAt: 0 until a ground unit is published. */
  groundStamp: number;
  /** store.featureVersion at the last whole read of the chunk; null: read it whole again. */
  read: number | null;
  /** Mask blocks ("x:y") whose units are all built or queued since that read. */
  blocks: Set<string>;
  /** Its ground draws roads (no RC1 patch): a road change makes its read stale. */
  paved: boolean;
  /** The origin moved while it was hidden: its meshes are placed again when it shows (#show). */
  moved: boolean;
  /** Whether onGround was told its ground units are drawn: false while hidden. */
  drawn: boolean;
}
interface Job {
  chunkKey: string;
  key: string;
  /** The mask block of this unit and its centre, which orders the loading. */
  block: string;
  x: number;
  y: number;
  signature: string;
  ground: boolean;
  priority: number;
  distance: number;
  /** The chunk copy build() reads, shared by the jobs of a chunk (none for a live edit). */
  chunk?: TerrainChunk;
  build: () => Mesh[];
}
export class TerrainRenderer {
  readonly residents = new Map<string, Resident>();
  #jobs = new Map<string, Job>();
  #visible = new Set<string>();
  #masks = new Map<string, Set<string>>();
  #ordered: Array<[string, Job]> = [];
  #orderDirty = true;
  #shown = true;
  // Decoded once per road change: every streamed unit used to split every key.
  #roadCells: Array<[key: string, value: number, cellX: number, cellY: number]> = [];
  #routes: readonly TravelRoute[] | null = null;
  #roadSignature = '';
  #infrastructure: Map<string, RoadPixel> = new Map();
  #infrastructureRevision = -1;
  setInfrastructure(plan: InfrastructurePlan) {
    if (plan.revision === this.#infrastructureRevision) return;
    this.#infrastructureRevision = plan.revision;
    this.#infrastructure = infrastructurePlanSurface(plan, {
      widthCells: this.space.width,
      heightCells: this.space.height,
    });
    for (const p of [...this.#infrastructure.values()])
      this.#infrastructure.set(
        `cell:${Math.floor((p.x + 8) / 16) % this.space.width}:${Math.floor((p.y + 8) / 16) % this.space.height}`,
        p,
      );
    this.#roadSignature = '';
    this.#repave();
  }
  /** Roads or infrastructure moved: every chunk drawing them is read whole again,
   * the visible ones now, the others when they come back into view. */
  #repave(): void {
    for (const resident of this.residents.values()) if (resident.paved) resident.read = null;
    for (const key of this.#visible) {
      const chunk = this.store.chunk(key);
      if (chunk && !chunk.rc1) this.#queue(key, chunk);
    }
  }
  setRoads(routes: readonly TravelRoute[]): void {
    if (routes === this.#routes) return;
    this.#routes = routes;
    const next = pavedProfiles(routes, this.space.width, this.space.height);
    const signature = JSON.stringify([...next].sort(([a], [b]) => a.localeCompare(b)));
    if (signature === this.#roadSignature) return;
    this.#roadSignature = signature;
    this.#roadCells = [...next].map(([key, value]) => {
      const [cellX, cellY] = key.split(':').map(Number);
      return [key, value, cellX!, cellY!];
    });
    this.#repave();
  }
  #cost = new Map<string, number>();
  version = 0;
  /** Moves whenever a unit mesh is added or disposed: meshes() and per-mesh
   * settings of the scene are recomputed only then, never per frame. */
  meshVersion = 0;
  #meshList: { version: number; meshes: Mesh[] } | null = null;
  // Published ground availability, independent of the camera's demand/culling mask.
  groundVersion = 0;
  /** Source of the per-chunk ground versions: never gives a number twice. */
  #groundStamps = 0;
  /** Meshes of evicted chunks, hidden at once and disposed over the next frames:
   * one list per chunk, its root first, taken from the end so that every mesh
   * goes before the root (disposing a root disposes its children at once). */
  #retired: TransformNode[][] = [];
  /** Nodes of evicted chunks still holding their resources. */
  get pendingDisposals(): number {
    return this.#retired.reduce((count, nodes) => count + nodes.length, 0);
  }
  peakGraphicChunks = 0;
  slowestUnit: { kind: string; ms: number } = { kind: '', ms: 0 };
  readonly integrationMs: number[] = [];
  readonly activeIntegrationMs: number[] = [];
  /**
   * A grove whose meshes are current (same trees, same places) arrives again,
   * maybe with other tree states: the scene redraws only the trees that
   * changed (docs/SPEC-BOIS-ARBRE-UNITE.md Â§2), the unit is not rebuilt.
   */
  onWoodlandUnchanged: ((feature: NaturalFeature) => void) | null = null;
  /**
   * A ground unit starts or stops being drawn (published, its chunk hidden,
   * shown or evicted), by its lowest cell. The regional sheet sinks under the
   * ground on screen, not under data still waiting for its meshes.
   */
  onGround: ((cellX: number, cellY: number, drawn: boolean) => void) | null = null;
  constructor(
    private readonly scene: Scene,
    private readonly store: TerrainStore,
    private readonly space: WorldSpace,
    private readonly groundMaterial: StandardMaterial,
    private readonly waterMaterial: StandardMaterial,
    private readonly feature: (f: NaturalFeature) => Mesh[],
    private readonly decor: (c: TerrainChunk, x: number, y: number) => Mesh[],
    private readonly woodland: (features: NaturalFeature[]) => Mesh[],
    private readonly focus: () => TravelCell = () => space.origin,
    private readonly now: () => number = () => performance.now(),
  ) {}
  get queued(): number {
    return this.#jobs.size;
  }
  get groundProgress(): { completed: number; total: number } {
    let completed = 0,
      total = 0;
    for (const [key, mask] of this.#masks)
      for (const unit of mask) {
        total++;
        if (
          !this.store.changed.has(key) &&
          !this.#jobs.has(`${key}/ground:${unit}`) &&
          this.residents.get(key)?.units.has(`ground:${unit}`)
        )
          completed++;
      }
    return { completed, total };
  }
  get missingVisible(): boolean {
    return [...this.#masks].some(([key, mask]) =>
      [...mask].some((unit) => !this.residents.get(key)?.units.has(`ground:${unit}`)),
    );
  }
  meshes(): Mesh[] {
    if (this.#meshList?.version !== this.meshVersion)
      this.#meshList = {
        version: this.meshVersion,
        meshes: [...this.residents.values()].flatMap((r) => [...r.units.values()].flatMap((u) => u.meshes)),
      };
    return this.#meshList.meshes;
  }
  setVisible(shown: boolean): void {
    if (shown === this.#shown) return;
    this.#shown = shown;
    this.version++;
    this.groundVersion++;
    for (const [key, resident] of this.residents) this.#show(resident, shown && this.#visible.has(key));
  }
  /**
   * A hidden chunk is not placed again at each origin shift: every one of its hundreds of meshes
   * would be given its matrix and its bounds for nobody to see, 7 ms a chunk border and up to 28
   * (ticket 35). It is when it shows.
   */
  #show(resident: Resident, shown: boolean): void {
    resident.root.setEnabled(shown);
    if (shown) this.#place(resident);
    this.#setDrawn(resident, shown);
  }
  /** Tells onGround of every ground unit of a chunk, only when it changes. */
  #setDrawn(resident: Resident, drawn: boolean): void {
    if (resident.drawn === drawn) return;
    resident.drawn = drawn;
    for (const key of resident.units.keys()) if (key.startsWith('ground:')) this.#tellGround(resident, key, drawn);
  }
  #tellGround(resident: Resident, key: string, drawn: boolean): void {
    if (!this.onGround) return;
    const [, x, y] = key.split(':'),
      { widthCells: w, heightCells: h } = this.store.world;
    this.onGround(
      normalize(resident.chunk.originCellX + Number(x), w),
      normalize(resident.chunk.originCellY + Number(y), h),
      drawn,
    );
  }
  #place(resident: Resident): void {
    if (!resident.moved) return;
    resident.moved = false;
    refreshStaticHierarchy(resident.root);
  }
  #remove(key: string): void {
    const r = this.residents.get(key);
    if (!r) return;
    // Gone for every reader and no longer drawn now; destroyed by #destroyRetired.
    this.residents.delete(key);
    r.root.setEnabled(false);
    this.#setDrawn(r, false);
    const nodes: TransformNode[] = [r.root];
    for (const u of r.units.values()) for (const m of u.meshes) nodes.push(m);
    this.#retired.push(nodes);
    while (this.#retired.length > TERRAIN_STREAMING.retiredChunks)
      for (const node of this.#retired.shift()!.reverse()) node.dispose(false, false);
    this.meshVersion++;
    for (const [id, job] of this.#jobs) if (job.chunkKey === key) this.#jobs.delete(id);
    this.version++;
    this.groundVersion++;
  }
  /** Disposes retired nodes, oldest chunk first: at most `count`, stopping once
   * `budgetMs` is spent, one at least so the queue always empties. */
  #destroyRetired(count: number, budgetMs: number): void {
    if (!this.#retired.length) return;
    const started = this.now();
    for (let done = 0; done < count && this.#retired.length; done++) {
      if (done && this.now() - started >= budgetMs) break;
      const nodes = this.#retired[0]!;
      nodes.pop()!.dispose(false, false);
      if (!nodes.length) this.#retired.shift();
    }
  }
  /** A job dropped before it was built: its block must be signed again. */
  #drop(id: string, job: Job): void {
    this.#jobs.delete(id);
    this.residents.get(job.chunkKey)?.blocks.delete(job.block);
  }
  /** Cells from the focus to a block centre: what orders the loading. */
  #distance(x: number, y: number, focus: TravelCell): number {
    return Math.max(
      Math.abs(delta(x, focus.cellX, this.space.width)),
      Math.abs(delta(y, focus.cellY, this.space.height)),
    );
  }
  /** The ground of the block under the focus comes before any other. */
  #groundPriority(x: number, y: number, focus: TravelCell): number {
    const left = x - (UNIT - 1) / 2,
      top = y - (UNIT - 1) / 2;
    return focus.cellX >= left && focus.cellX < left + UNIT && focus.cellY >= top && focus.cellY < top + UNIT ? -2 : 0;
  }
  demand(
    demand: readonly ChunkDemand[],
    intersectsUnit: (x: number, y: number, size: number) => boolean = () => true,
  ): void {
    const previousVisible = this.#visible;
    const visible = new Set(demand.filter((d) => d.visible).map((d) => d.key));
    if ([...visible].join('|') !== [...this.#visible].join('|')) {
      this.#orderDirty = true;
      this.version++;
    }
    this.#visible = new Set(demand.filter((d) => d.visible).map((d) => d.key));
    const wanted = new Set(demand.map((d) => d.key));
    const previousMasks = this.#masks;
    this.#masks = new Map();
    for (const d of demand)
      if (d.visible) {
        const mask = new Set<string>(),
          size = this.store.world.chunkSize;
        for (let y = 0; y < size; y += UNIT)
          for (let x = 0; x < size; x += UNIT)
            if (intersectsUnit(d.chunkX * size + x, d.chunkY * size + y, Math.min(UNIT, size - x, size - y)))
              mask.add(`${x}:${y}`);
        this.#masks.set(d.key, mask);
        if ([...mask].join('|') !== [...(previousMasks.get(d.key) ?? [])].join('|')) this.version++;
      }
    // Outside the demand, old terrain survives a network failure within the hard cap.
    for (const [id, job] of this.#jobs) if (!this.#visible.has(job.chunkKey)) this.#drop(id, job);
    while (
      this.residents.size + demand.filter((d) => d.visible && !this.residents.has(d.key)).length >
      TERRAIN_STREAMING.graphicChunks - 1
    ) {
      const victim = [...this.residents]
        .filter(([key]) => !visible.has(key))
        .sort((a, b) => {
          const pa = this.space.project({ cellX: a[1].chunk.originCellX, cellY: a[1].chunk.originCellY });
          const pb = this.space.project({ cellX: b[1].chunk.originCellX, cellY: b[1].chunk.originCellY });
          return Math.hypot(pb.x, pb.z) - Math.hypot(pa.x, pa.z);
        })[0];
      if (!victim) break;
      this.#remove(victim[0]);
    }
    for (const [key, r] of this.residents) {
      if (wanted.has(key)) {
        const p = this.space.project({ cellX: r.chunk.originCellX, cellY: r.chunk.originCellY });
        if (r.root.position.x !== p.x || r.root.position.z !== p.z) {
          r.root.position.set(p.x, 0, p.z);
          r.moved = true;
        }
      }
      this.#show(r, this.#shown && this.#visible.has(key));
    }
    // Resident chunks the store has not changed: only their mask moved.
    const followed = new Map<string, Resident>();
    for (const d of demand)
      if (
        d.visible &&
        (this.store.changed.has(d.key) ||
          !this.residents.has(d.key) ||
          !previousVisible.has(d.key) ||
          [...this.#masks.get(d.key)!].join('|') !== [...(previousMasks.get(d.key) ?? [])].join('|'))
      ) {
        const resident = this.residents.get(d.key);
        // A prediction changes a chunk without marking it changed: compare its version too.
        if (!this.store.changed.has(d.key) && resident && resident.read === this.store.featureVersion?.(d.key)) {
          followed.set(d.key, resident);
          continue;
        }
        const chunk = this.store.chunk(d.key);
        if (!chunk) continue;
        this.#queue(d.key, chunk);
        this.store.changed.delete(d.key);
      }
    if (followed.size) this.#follow(followed);
  }
  /**
   * A mask that moved over chunks read and unchanged: the jobs of the blocks that
   * left it are dropped, the others take their new distance, and only the blocks
   * with nothing built or queued are signed. Built units are not looked at: a
   * whole read recopied the chunk and re-signed them all for one block more.
   */
  #follow(followed: ReadonlyMap<string, Resident>): void {
    this.#orderDirty = true;
    const focus = this.focus(),
      copies = new Map<string, TerrainChunk>();
    for (const [id, job] of this.#jobs) {
      if (!followed.has(job.chunkKey)) continue;
      if (!this.#masks.get(job.chunkKey)!.has(job.block)) {
        this.#drop(id, job);
        continue;
      }
      if (job.chunk) copies.set(job.chunkKey, job.chunk);
      if (job.priority === TerrainRenderer.EDIT_PRIORITY) continue;
      job.distance = this.#distance(job.x, job.y, focus);
      if (job.ground) job.priority = this.#groundPriority(job.x, job.y, focus);
    }
    for (const [chunkKey, resident] of followed) {
      const entered = new Set([...this.#masks.get(chunkKey)!].filter((block) => !resident.blocks.has(block)));
      if (!entered.size) continue;
      // The copy the waiting jobs hold has the same content: no second one.
      const chunk = copies.get(chunkKey) ?? this.store.chunk(chunkKey);
      if (chunk) this.#sign(chunkKey, resident, chunk, entered);
    }
  }
  /** Reads a chunk whole, new or changed: signs every block of its mask, and
   * drops what left the mask or the chunk. */
  #queue(chunkKey: string, chunk: TerrainChunk): void {
    let resident = this.residents.get(chunkKey);
    if (!resident) {
      const root = new TransformNode(`terrain-chunk-${chunkKey}`, this.scene);
      const p = this.space.project({ cellX: chunk.originCellX, cellY: chunk.originCellY });
      root.position.set(p.x, 0, p.z);
      freezeStaticHierarchy(root);
      resident = {
        chunk: { originCellX: chunk.originCellX, originCellY: chunk.originCellY },
        root,
        units: new Map(),
        groundStamp: 0,
        read: null,
        blocks: new Set(),
        paved: false,
        moved: false,
        drawn: this.#shown,
      };
      this.residents.set(chunkKey, resident);
    }
    resident.read = this.store.featureVersion?.(chunkKey) ?? null;
    resident.paved = !chunk.rc1;
    resident.blocks.clear();
    const keys = this.#sign(chunkKey, resident, chunk, this.#masks.get(chunkKey)!);
    const featureKeys = new Set(
      chunk.features.map(
        (f) =>
          `${f.type === 'woodland' ? 'woodland' : 'feature'}:${f.id}${f.type === 'leveling-site' ? `:${f.cellX}:${f.cellY}` : ''}`,
      ),
    );
    // Camera masks control new work, not the lifetime of already built tiles.
    // Whole residents are still evicted under the same hard chunk cap.
    for (const [key, u] of resident.units)
      if ((key.startsWith('feature:') || key.startsWith('woodland:')) && !featureKeys.has(key)) {
        for (const m of u.meshes) m.dispose(false, false);
        resident.units.delete(key);
        this.version++;
        this.meshVersion++;
      }
    for (const [id, j] of this.#jobs) if (j.chunkKey === chunkKey && !keys.has(j.key)) this.#jobs.delete(id);
  }
  /** Queues the units of these mask blocks that differ from what is built, and
   * returns the keys of every unit they hold. */
  #sign(chunkKey: string, resident: Resident, chunk: TerrainChunk, blocks: ReadonlySet<string>): Set<string> {
    this.#orderDirty = true;
    const keys = new Set<string>();
    const add = (
      key: string,
      signature: string,
      ground: boolean,
      priority: number,
      x: number,
      y: number,
      build: () => Mesh[],
      unchanged?: () => void,
    ) => {
      keys.add(key);
      const id = `${chunkKey}/${key}`;
      if (resident.units.get(key)?.signature === signature) {
        this.#jobs.delete(id);
        unchanged?.();
        return;
      }
      const half = (UNIT - 1) / 2,
        block = `${x - half - chunk.originCellX}:${y - half - chunk.originCellY}`;
      const distance = this.#distance(x, y, focus);
      this.#jobs.set(id, { chunkKey, key, block, x, y, signature, ground, priority, distance, chunk, build });
    };
    const size = this.store.world.chunkSize;
    const focus = this.focus();
    // Units are disjoint UNIT-aligned spans of the chunk: each road cell has one.
    const unitRoads = new Map<string, Map<string, number>>();
    for (const [key, value, cellX, cellY] of this.#roadCells) {
      const dx = cellX - chunk.originCellX,
        dy = cellY - chunk.originCellY;
      if (dx < 0 || dy < 0) continue;
      const ux = Math.floor(dx / UNIT) * UNIT,
        uy = Math.floor(dy / UNIT) * UNIT;
      if (ux >= size || uy >= size) continue;
      let roads = unitRoads.get(`${ux}:${uy}`);
      if (!roads) unitRoads.set(`${ux}:${uy}`, (roads = new Map()));
      roads.set(key, value);
    }
    const wantedFeature = (f: NaturalFeature) =>
      blocks.has(
        `${Math.floor((f.cellX - chunk.originCellX) / UNIT) * UNIT}:${Math.floor((f.cellY - chunk.originCellY) / UNIT) * UNIT}`,
      );
    for (let y = 0; y < size; y += UNIT)
      for (let x = 0; x < size; x += UNIT) {
        if (!blocks.has(`${x}:${y}`)) continue;
        const inside = (c: { cellX: number; cellY: number }) =>
          c.cellX >= chunk.originCellX + x &&
          c.cellX < chunk.originCellX + x + UNIT &&
          c.cellY >= chunk.originCellY + y &&
          c.cellY < chunk.originCellY + y + UNIT;
        const signature = JSON.stringify([
          chunk.occupiedCells.filter(inside),
          chunk.features.filter(inside).map((f) => [f.id, f.deposit?.state]),
        ]);
        const cx = chunk.originCellX + x + (UNIT - 1) / 2,
          cy = chunk.originCellY + y + (UNIT - 1) / 2;
        const roads = unitRoads.get(`${x}:${y}`) ?? new Map<string, number>();
        const groundSignature = this.#groundSignature(chunk, x, y, roads);
        add(`ground:${x}:${y}`, groundSignature, true, this.#groundPriority(cx, cy, focus), cx, cy, () =>
          buildTerrainUnit(
            this.scene,
            chunk,
            x,
            y,
            this.space,
            this.groundMaterial,
            this.waterMaterial,
            roads,
            this.#infrastructure,
          ),
        );
        add(`decor:${x}:${y}`, signature, false, 2, cx, cy, () => this.decor(chunk, x, y));
      }
    const featureCenter = (f: NaturalFeature) => ({
      x: chunk.originCellX + Math.floor((f.cellX - chunk.originCellX) / UNIT) * UNIT + (UNIT - 1) / 2,
      y: chunk.originCellY + Math.floor((f.cellY - chunk.originCellY) / UNIT) * UNIT + (UNIT - 1) / 2,
    });
    for (const f of chunk.features.filter((f) => f.type !== 'woodland' && wantedFeature(f))) {
      const { x, y } = featureCenter(f);
      add(
        `feature:${f.id}${f.type === 'leveling-site' ? `:${f.cellX}:${f.cellY}` : ''}`,
        JSON.stringify(f),
        false,
        1,
        x,
        y,
        () => this.feature(f),
      );
    }
    const woods = chunk.features
      .filter((f) => f.type === 'woodland' && wantedFeature(f))
      .sort((a, b) => a.cellY - b.cellY || a.cellX - b.cellX || a.id.localeCompare(b.id));
    for (let i = 0; i < woods.length; i++) {
      const batch = woods.slice(i, i + 1);
      const { x, y } = featureCenter(batch[0]!);
      // Geometry only: a tree felled, cut or removed redraws its own instances.
      add(
        `woodland:${batch[0]!.id}`,
        woodlandSignature(batch[0]!),
        false,
        1,
        x,
        y,
        () => this.woodland(batch),
        () => this.onWoodlandUnchanged?.(batch[0]!),
      );
    }
    for (const block of blocks) resident.blocks.add(block);
    return keys;
  }
  /** RC1 ground reads its immutable patch and terraces, never road decorations;
   * a shared-vertex unit, only its own vertices (rc1VertexUnitSignature). */
  #groundSignature(chunk: TerrainChunk, x: number, y: number, roads: ReadonlyMap<string, number>): string {
    return JSON.stringify(
      chunk.rc1
        ? [
            chunk.rc1.model,
            chunk.rc1.terraces,
            ...(chunk.rc1.model === 'vertices' ? [rc1VertexUnitSignature(chunk.rc1, x, y, UNIT)] : []),
          ]
        : [null, this.#infrastructureRevision, [...roads].sort(([a], [b]) => a.localeCompare(b))],
    );
  }
  /** Ground units a live terraforming stroke changed, rebuilt before anything else. */
  static readonly EDIT_PRIORITY = -3;
  /**
   * Queues the ground units whose vertices a terraforming prediction changed
   * (TerrainStore.groundEdits, docs/SPEC-TERRAFORMATION-OUTIL.md §7.9), ahead
   * of other work. Called every frame: O(1) without edit, otherwise
   * O(edited vertices) plus one signature per touched unit; it never reads the
   * chunk's other units, its decor or its features. A chunk the full pass
   * must see anyway (store.changed) is left to it; one not resident yet falls
   * back to it.
   */
  queueGroundEdits(): void {
    const edits = this.store.groundEdits;
    if (!edits.size) return;
    const focus = this.focus();
    for (const [chunkKey, vertices] of edits) {
      if (this.store.changed.has(chunkKey) || !this.#visible.has(chunkKey)) continue;
      const resident = this.residents.get(chunkKey),
        mask = this.#masks.get(chunkKey),
        chunk = this.store.chunk(chunkKey);
      if (!resident || !mask || chunk?.rc1?.model !== 'vertices') {
        this.store.changed.add(chunkKey);
        continue;
      }
      const stride = chunk.rc1.stride,
        size = this.store.world.chunkSize,
        units = new Set<string>();
      // A vertex on a unit border is read by the units on both sides.
      const spans = (d: number) =>
        [Math.floor(d / UNIT) * UNIT, d % UNIT === 0 && d > 0 ? d - UNIT : -1].filter((u) => u >= 0 && u < size);
      for (const index of vertices)
        for (const uy of spans(Math.floor(index / stride)))
          for (const ux of spans(index % stride)) units.add(`${ux}:${uy}`);
      for (const unit of units) {
        if (!mask.has(unit)) continue;
        const [x, y] = unit.split(':').map(Number) as [number, number];
        const key = `ground:${unit}`,
          id = `${chunkKey}/${key}`,
          signature = this.#groundSignature(chunk, x, y, new Map());
        if (resident.units.get(key)?.signature === signature) {
          this.#jobs.delete(id);
          continue;
        }
        const cx = chunk.originCellX + x + (UNIT - 1) / 2,
          cy = chunk.originCellY + y + (UNIT - 1) / 2;
        this.#jobs.set(id, {
          chunkKey,
          key,
          block: unit,
          x: cx,
          y: cy,
          signature,
          ground: true,
          priority: TerrainRenderer.EDIT_PRIORITY,
          distance: this.#distance(cx, cy, focus),
          build: () => buildTerrainUnit(this.scene, chunk, x, y, this.space, this.groundMaterial, this.waterMaterial),
        });
        this.#orderDirty = true;
      }
    }
    edits.clear();
  }
  tick(budgetMs: number = TERRAIN_STREAMING.admissionMs): void {
    const started = this.now();
    // One bounded unit at a time. Admission reserves one allocation beyond residents.
    const demandOrder = new Map(this.store.demand.map((d, i) => [d.key, i]));
    if (this.#orderDirty)
      this.#ordered = [...this.#jobs].sort((a, b) => {
        const va = this.#visible.has(a[1].chunkKey),
          vb = this.#visible.has(b[1].chunkKey);
        return (
          Number(vb) - Number(va) ||
          Number(b[1].priority === TerrainRenderer.EDIT_PRIORITY) -
            Number(a[1].priority === TerrainRenderer.EDIT_PRIORITY) ||
          Number(b[1].priority < 0) - Number(a[1].priority < 0) ||
          Math.floor(a[1].distance / UNIT) - Math.floor(b[1].distance / UNIT) ||
          a[1].priority - b[1].priority ||
          (demandOrder.get(a[1].chunkKey) ?? 999) - (demandOrder.get(b[1].chunkKey) ?? 999)
        );
      });
    this.#orderDirty = false;
    const hadJobs = this.#jobs.size > 0;
    let published = 0;
    while (this.#ordered.length) {
      if (this.now() - started >= budgetMs) break;
      const [id, job] = this.#ordered[0]!;
      if (this.#jobs.get(id) !== job) {
        this.#ordered.shift();
        continue;
      }
      const kind = job.key.split(':')[0]!;
      if (published && this.now() - started + (this.#cost.get(kind) ?? 1) > budgetMs) break;
      this.#ordered.shift();
      const resident = this.residents.get(job.chunkKey);
      this.#jobs.delete(id);
      if (!resident) continue;
      this.peakGraphicChunks = Math.max(this.peakGraphicChunks, this.residents.size + 1);
      const buildStarted = this.now(),
        meshes = job.build();
      this.#place(resident);
      for (const mesh of meshes) {
        mesh.unfreezeWorldMatrix();
        mesh.parent = resident.root;
        mesh.position.x -= resident.root.position.x;
        mesh.position.z -= resident.root.position.z;
        freezeStaticHierarchy(mesh);
      }
      for (const m of resident.units.get(job.key)?.meshes ?? []) m.dispose(false, false);
      resident.units.set(job.key, { signature: job.signature, meshes, ground: job.ground });
      this.meshVersion++;
      const cost = this.now() - buildStarted;
      this.#cost.set(kind, cost);
      published++;
      if (cost > this.slowestUnit.ms) this.slowestUnit = { kind, ms: cost };
      if (job.ground) {
        resident.groundStamp = ++this.#groundStamps;
        this.version++;
        this.groundVersion++;
        if (resident.drawn) this.#tellGround(resident, job.key, true);
      }
    }
    // Outside the admission budget: eviction never delays the ground coming in.
    this.#destroyRetired(TERRAIN_STREAMING.disposalsPerFrame, TERRAIN_STREAMING.disposalMs);
    const elapsed = this.now() - started;
    this.integrationMs.push(elapsed);
    if (this.integrationMs.length > 3600) this.integrationMs.shift();
    if (hadJobs) {
      this.activeIntegrationMs.push(elapsed);
      if (this.activeIntegrationMs.length > 3600) this.activeIntegrationMs.shift();
    }
  }
  /**
   * Version of the ground published in the chunk holding this cell: 0 without any
   * (or with the terrain hidden), else a number that changes with every ground
   * unit published or replaced there and is never reused. O(1): tells whether the
   * ground under a village changed, which the global groundVersion cannot.
   */
  groundVersionAt(cellX: number, cellY: number): number {
    if (!this.#shown) return 0;
    const { widthCells: w, heightCells: h } = this.store.world;
    const key = this.store.key(normalize(Math.round(cellX), w), normalize(Math.round(cellY), h));
    return this.residents.get(key)?.groundStamp ?? 0;
  }
  /** Published tiles outlive the camera mask; Babylon culls their retained geometry. */
  hasGround(x: number, y: number): boolean {
    const { widthCells: w, heightCells: h, chunkSize: s } = this.store.world;
    x = normalize(Math.round(x), w);
    y = normalize(Math.round(y), h);
    const resident = this.residents.get(this.store.key(x, y));
    return Boolean(
      this.#shown &&
        resident?.units.has(`ground:${Math.floor((x % s) / UNIT) * UNIT}:${Math.floor((y % s) / UNIT) * UNIT}`),
    );
  }
  rendered(x: number, y: number): boolean {
    const { widthCells: w, heightCells: h, chunkSize: s } = this.store.world;
    x = normalize(Math.round(x), w);
    y = normalize(Math.round(y), h);
    const resident = this.residents.get(this.store.key(x, y));
    const unit = `${Math.floor((x % s) / UNIT) * UNIT}:${Math.floor((y % s) / UNIT) * UNIT}`;
    return Boolean(
      resident?.root.isEnabled() &&
        this.#masks.get(this.store.key(x, y))?.has(unit) &&
        resident.units.has(`ground:${unit}`),
    );
  }
  shift(x: number, z: number): void {
    for (const r of this.residents.values()) {
      r.root.position.x -= x;
      r.root.position.z -= z;
      r.moved = true;
      if (r.root.isEnabled()) this.#place(r);
    }
    this.version++;
  }
  dispose(): void {
    for (const key of [...this.residents.keys()]) this.#remove(key);
    this.#destroyRetired(Infinity, Infinity);
    this.#jobs.clear();
    this.#ordered.length = 0;
  }
}

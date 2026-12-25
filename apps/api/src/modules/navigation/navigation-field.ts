import {
  canWalkSpawnSegment,
  createSpawnTerrainField,
  editedRc1Field,
  GroundGrid,
  infrastructurePlanSurface,
  ROAD_STEP_COST,
  roadLookup,
  RouteCell,
  spawnDelta,
  woodlandPassage,
  type GeneratedLandscape,
  type GridRouteField,
  type RouteQuery,
  type SpawnAccessField,
  type WoodlandTree,
} from '@arbestra/contracts';
import type { NavigationData } from './context.js';
import { nextGroundState, type GroundState } from './ground-state.js';
import { standingGroveTrees } from './rc1-network-ground.js';

/** The signed geography and its terrain, parsed once per worker. */
export interface NavigationSource {
  data: GeneratedLandscape;
  field: ReturnType<typeof createSpawnTerrainField>;
}
const wrap = (x: number, n: number) => ((x % n) + n) % n;
type GroundData = Pick<NavigationData, 'width' | 'height' | 'legacy' | 'treeEdits' | 'terraces' | 'vertices'>;

/** Water, slopes, rocks and trunks of a world; nothing that its players built. */
function terrainField(data: GroundData, source: NavigationSource | undefined): SpawnAccessField {
  const { width, height } = data;
  if (data.legacy) {
    const chunks = new Map(data.legacy.chunks.map((c) => [c.chunkX + ':' + c.chunkY, c])),
      size = data.legacy.chunkSize;
    return {
      width,
      height,
      sample(x, y) {
        const cx = wrap(Math.floor(x + 0.5), width),
          cy = wrap(Math.floor(y + 0.5), height),
          code = chunks.get(Math.floor(cx / size) + ':' + Math.floor(cy / size))?.terrainCodes[
            (cy % size) * size + (cx % size)
          ];
        if (typeof code !== 'number') throw Error('Terrain incomplet');
        return { elevation: 1, dry: code !== 2, blocked: false };
      },
    };
  }
  if (!source) throw Error('Source indisponible');
  const absent = new Set(data.treeEdits.flatMap((e) => e.removed));
  const trees: WoodlandTree[] = (source.data.forest?.trees ?? []).flatMap((t, i) =>
    absent.has(i) ? [] : [{ x: t.x, y: t.y, scale: t.crown * t.size, heightScale: t.size, rotation: 0 }],
  );
  for (const e of data.treeEdits)
    if (e.grove)
      trees.push(
        ...standingGroveTrees({
          cellX: e.cellX,
          cellY: e.cellY,
          variantSeed: e.variantSeed,
          initialAmount: e.initialAmount,
          ...(e.removedTrees ? { removedTrees: e.removedTrees } : {}),
        }),
      );
  const field = editedRc1Field(source.data, source.field, data.terraces, [...absent], data.vertices),
    trunks = woodlandPassage(trees, { widthCells: width, heightCells: height });
  return {
    width,
    height,
    sample(x, y) {
      const s = field.physicalSample(x, y);
      return {
        elevation: s.elevation,
        dry: s.elevation > Math.max(0, s.surface) + 1e-6,
        blocked: field.intersectsRock({ x, y, halfWidth: 0, halfHeight: 0 }) || trunks.blocked(x, y),
      };
    },
  };
}

/** The RC1 ground before any edit: the one the shipped grid certifies. */
export function bareGround(data: GeneratedLandscape): SpawnAccessField {
  return terrainField(
    { width: data.width, height: data.height, treeEdits: [], terraces: [], vertices: [] },
    { data, field: createSpawnTerrainField(data) },
  );
}

/**
 * Everything a journey between villages needs, for one state of its world. Buildings, plots and
 * accessories are read anew each time; only the ground is kept from one state to the next.
 */
export function navigationField(
  data: NavigationData,
  source: NavigationSource | undefined,
  previous?: GroundState,
): { ground: GroundState; forGoals: (goals: RouteQuery['goals']) => GridRouteField } {
  const { width, height } = data,
    world = { widthCells: width, heightCells: height },
    cellOf = (x: number, y: number) => wrap(Math.floor(y + 0.5), height) * width + wrap(Math.floor(x + 0.5), width);
  const ground = nextGroundState(data, source?.data, () => terrainField(data, source), previous),
    { terrain } = ground,
    cells = new Uint8Array(width * height),
    owners = new Map<number, string | null>();
  for (const c of data.occupancies) {
    cells[cellOf(c.cellX, c.cellY)]! |= RouteCell.closed;
    owners.set(cellOf(c.cellX, c.cellY), c.buildingId);
  }
  for (const c of data.gardens) cells[cellOf(c.cellX, c.cellY)]! |= RouteCell.garden;
  const surface = new Map(data.plans.flatMap((p) => [...infrastructurePlanSurface(p, world)]));
  let paved = false;
  for (const p of surface.values())
    if (p.manual) {
      paved = true;
      cells[cellOf(p.x / 16, p.y / 16)]! |= RouteCell.road;
    }
  // Accessories by cell (±1/8 footprint): a sample checks only its own bin.
  const accessories = new Map<number, Array<{ x: number; y: number }>>(),
    bin = (x: number, y: number) => wrap(Math.floor(y), height) * width + wrap(Math.floor(x), width);
  for (const e of data.plans.flatMap((p) => p.equipment)) {
    const point = { x: e.x / 8, y: e.y / 8 };
    for (const key of new Set(
      [-0.125, 0.125].flatMap((dy) => [-0.125, 0.125].map((dx) => bin(point.x + dx, point.y + dy))),
    ))
      accessories.set(key, [...(accessories.get(key) ?? []), point]);
    // A step is swept ±1/16 around its line.
    for (const dy of [-0.1875, 0.1875])
      for (const dx of [-0.1875, 0.1875]) cells[cellOf(point.x + dx, point.y + dy)]! |= RouteCell.accessory;
  }
  const equipped = (x: number, y: number) =>
    accessories
      .get(bin(x, y))
      ?.some((e) => Math.abs(spawnDelta(e.x, x, width)) < 0.125 && Math.abs(spawnDelta(e.y, y, height)) < 0.125) ??
    false;
  const sample = (x: number, y: number, exempt?: string | ReadonlySet<number>) => {
    const s = terrain.sample(x, y),
      cell = cellOf(x, y),
      closed =
        (cells[cell]! & RouteCell.closed) !== 0 &&
        !(typeof exempt === 'string' ? owners.get(cell) === exempt : exempt?.has(cell));
    return { ...s, blocked: s.blocked || closed || equipped(x, y) };
  };
  const line = (field: SpawnAccessField, a: { cellX: number; cellY: number }, b: { cellX: number; cellY: number }) =>
    canWalkSpawnSegment(field, { x: a.cellX, y: a.cellY }, { x: b.cellX, y: b.cellY });
  const unobstructed: SpawnAccessField = {
    width,
    height,
    sample: (x, y) => ({ elevation: 0, dry: true, blocked: equipped(x, y) }),
  };
  const field: GridRouteField = {
    worldId: data.worldId,
    contextId: data.contextId,
    traversalConstraintsId: data.traversalConstraintsId,
    width,
    height,
    ground: new GroundGrid(terrain, ground.cells),
    cells,
    accesses: data.accesses,
    minimumCost: paved ? ROAD_STEP_COST : 1,
    ...(paved ? { roads: roadLookup(surface) } : {}),
    sample: (x, y) => sample(x, y),
    clear: (a, b) => line(unobstructed, a, b),
    connector(access) {
      const actual = data.accesses.find((a) => a.id === access.id);
      if (!actual) return false;
      const doorway = { width, height, sample: (x: number, y: number) => sample(x, y, actual.buildingId) };
      return actual.path.every((p, i) => !i || line(doorway, actual.path[i - 1]!, p));
    },
  };
  return {
    ground,
    forGoals(goals) {
      if (!data.legacy) return field;
      // Historical science allows an occupied target cell; RC1 requires a target one can stand on.
      const exempt = new Set(goals.flatMap((g) => (g.kind === 'point' ? [cellOf(g.cellX, g.cellY)] : [])));
      return { ...field, occupiedGoals: true, sample: (x, y) => sample(x, y, exempt) };
    },
  };
}

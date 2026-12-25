import { expect, it } from 'vitest';
import type { TravelCell } from './travel-paths.js';
import { villageWalker, type VillageWalkState, type VillageWalkStats } from './village-walks.js';

const SIZE = 24;
const c = (cellX: number, cellY: number) => ({ cellX, cellY });
const k = (cell: TravelCell) => `${cell.cellX}:${cell.cellY}`;
interface Options {
  origin?: TravelCell;
  hall?: TravelCell | null;
  houses?: TravelCell[];
  walls?: TravelCell[];
  water?: TravelCell[];
  gardens?: TravelCell[];
  roads?: TravelCell[];
  stones?: TravelCell[];
}
const WORLD = { id: 'w', widthCells: 512, heightCells: 256 };
/** A flat village of 24 × 24 cells; every door opens to the north (-y). */
function village(o: Options = {}): VillageWalkState {
  const origin = o.origin ?? c(100, 100),
    hall = o.hall === undefined ? c(110, 110) : o.hall,
    terrainCodes = Array<number>(SIZE * SIZE).fill(1),
    cells: unknown[] = [];
  for (const w of o.water ?? []) terrainCodes[(w.cellY - origin.cellY) * SIZE + w.cellX - origin.cellX] = 0;
  const put = (at: TravelCell, type: string, plots?: TravelCell[]) => {
    const id = `${type}-${k(at)}`;
    cells.push({
      ...at,
      footprint: { buildingId: id, buildingType: type, role: 'anchor', state: 'active' },
      building: { id, type, status: 'completed', quarterTurns: 0, garden: plots ? { plots } : null },
    });
  };
  if (hall) put(hall, 'town-hall');
  for (const at of o.houses ?? []) put(at, 'dwelling');
  for (const at of o.walls ?? []) put(at, 'sawmill');
  for (const at of o.gardens ?? []) put(at, 'garden', [at]);
  return {
    world: WORLD,
    village: {
      anchorCellX: hall?.cellX ?? 110,
      anchorCellY: hall?.cellY ?? 110,
      extractions: [],
      ...(hall ? { townHallBuildingId: `town-hall-${k(hall)}` } : {}),
    },
    region: {
      originCellX: origin.cellX,
      originCellY: origin.cellY,
      width: SIZE,
      height: SIZE,
      terrainCodes,
      features: (o.stones ?? []).map((at) => ({
        id: `stone-${k(at)}`,
        type: 'stone_outcrop',
        ...at,
        deposit: { blocksCell: true, cleared: false, state: 'available' },
      })),
    },
    cells,
    roadCells: o.roads ?? [],
    travelRoutes: [],
  } as unknown as VillageWalkState;
}
const stats = (): VillageWalkStats => ({ trees: 0, reads: 0 });
const apart = (a: number, b: number, size: number) => Math.min(Math.abs(a - b), size - Math.abs(a - b));
/** Every step goes to a neighbour, and a diagonal one cuts no corner of `closed`. */
function walkable(cells: readonly TravelCell[], closed: readonly TravelCell[]) {
  const shut = new Set(closed.map(k));
  for (let i = 1; i < cells.length; i++) {
    const a = cells[i - 1]!,
      b = cells[i]!;
    expect(apart(a.cellX, b.cellX, 512)).toBeLessThanOrEqual(1);
    expect(apart(a.cellY, b.cellY, 256)).toBeLessThanOrEqual(1);
    if (a.cellX !== b.cellX && a.cellY !== b.cellY) {
      expect(shut.has(`${a.cellX}:${b.cellY}`)).toBe(false);
      expect(shut.has(`${b.cellX}:${a.cellY}`)).toBe(false);
    }
  }
}

it('walks from behind the hall door to the target around the buildings, never through a corner', () => {
  const walls = [c(113, 106), c(113, 107), c(113, 108), c(113, 109), c(113, 110)],
    walks = villageWalker()(village({ walls })),
    way = walks.fromHall(c(118, 109));
  expect(way.gap).toBe(false);
  expect(way.cells[0]).toEqual(c(110, 110));
  expect(way.cells[1]).toEqual(c(110, 109));
  expect(way.cells.at(-1)).toEqual(c(118, 109));
  expect(way.cells.some((cell) => walls.some((w) => k(w) === k(cell)))).toBe(false);
  walkable(way.cells.slice(1), [...walls, c(110, 110)]);
  // Longer than the crow flies: only the display knows.
  expect(way.length).toBeGreaterThan(9);
});

it('stops beside a stone, then steps onto its cell', () => {
  const way = villageWalker()(village({ stones: [c(116, 104)] })).fromHall(c(116, 104)),
    [side, stone] = way.cells.slice(-2);
  expect(stone).toEqual(c(116, 104));
  expect(Math.abs(side!.cellX - 116) + Math.abs(side!.cellY - 104)).toBe(1);
  expect(way.gap).toBe(false);
});

it('makes a detour along the road of the player when it is worth it', () => {
  // Straight on: 10 cells of grass. The road: one row further, 0.7 a cell.
  const roads = Array.from({ length: 13 }, (_, i) => c(110 + i, 108)),
    along = villageWalker()(village({ roads })).fromHall(c(121, 109)),
    without = villageWalker()(village()).fromHall(c(121, 109));
  const onRoad = (cells: readonly TravelCell[]) => cells.filter((cell) => cell.cellY === 108).length;
  expect(onRoad(along.cells)).toBeGreaterThan(8);
  expect(onRoad(without.cells)).toBe(0);
});

it('goes as near as the hall leads behind a moat, and says that the rest is not walked', () => {
  const water: TravelCell[] = [];
  for (let x = 114; x <= 120; x++)
    for (let y = 102; y <= 108; y++) if (x === 114 || x === 120 || y === 102 || y === 108) water.push(c(x, y));
  const way = villageWalker()(village({ water })).fromHall(c(117, 105)),
    [shore, target] = way.cells.slice(-2);
  expect(way.gap).toBe(true);
  expect(target).toEqual(c(117, 105));
  expect(water.map(k)).not.toContain(k(shore!));
  expect(Math.max(Math.abs(shore!.cellX - 117), Math.abs(shore!.cellY - 105))).toBe(4);
});

it('leaves a house by its door and joins the way of the target without a detour by the hall', () => {
  const house = c(118, 116),
    walks = villageWalker()(village({ houses: [house] })),
    target = c(121, 117),
    way = walks.fromHome('dwelling-118:116', target)!;
  expect(way.cells[0]).toEqual(house);
  expect(way.cells[1]).toEqual(c(118, 115));
  expect(way.cells.at(-1)).toEqual(target);
  expect(way.cells.map(k)).not.toContain('110:109');
  walkable(way.cells.slice(1), [house, c(110, 110)]);
  // Up to the door of the hall and back down, it would be more than twice as long.
  expect(way.length).toBeLessThan(walks.fromHall(house).length + walks.fromHall(target).length - 6);
  expect(walks.fromHome('no-such-house', target)).toBeNull();
});

it('goes straight to a plot that touches, and around what stands between two others', () => {
  const walls = [c(106, 117), c(106, 118), c(106, 119)],
    walks = villageWalker()(village({ walls, gardens: [c(105, 118), c(107, 118), c(105, 119)] }));
  expect(walks.between(c(105, 118), c(105, 119)).cells).toEqual([c(105, 118), c(105, 119)]);
  const around = walks.between(c(105, 118), c(107, 118));
  expect(around.cells[0]).toEqual(c(105, 118));
  expect(around.cells.at(-1)).toEqual(c(107, 118));
  expect(around.cells.length).toBeGreaterThan(4);
  walkable(around.cells, walls);
});

it('walks across the seam of the torus', () => {
  const way = villageWalker()(village({ origin: c(500, 100), hall: c(508, 110) })).fromHall(c(3, 109));
  expect(way.cells.at(-1)).toEqual(c(3, 109));
  expect(way.cells.length).toBe(9);
  expect(way.length).toBeCloseTo(8, 6);
  walkable(way.cells, []);
});

it('draws a straight line without a hall', () => {
  const walks = villageWalker()(village({ hall: null }));
  expect(walks.fromHall(c(115, 110))).toEqual({ cells: [c(110, 110), c(115, 110)], length: 5, gap: false });
  expect(walks.fromHome('dwelling-1:1', c(115, 110))).toBeNull();
});

it('searches once per change of the village, not before a team leaves, and gives every viewer the same ways', () => {
  const count = stats(),
    walker = villageWalker(count),
    state = village({ houses: [c(118, 116)], walls: [c(113, 109)] }),
    walks = walker(state);
  expect(count).toEqual({ trees: 0, reads: 0 });
  const target = c(119, 104),
    way = walks.fromHall(target);
  for (let i = 0; i < 20; i++) walks.fromHome('dwelling-118:116', c(105 + (i % 9), 103));
  expect(count).toEqual({ trees: 1, reads: 21 });
  // A new state with the same layout (stocks, clocks): the same object, no other search.
  const later = { ...state, village: { ...state.village } };
  expect(walker(later)).toBe(walks);
  expect(count.trees).toBe(1);
  // A building raised: other ways, searched when the next one is read.
  const built = walker(village({ houses: [c(118, 116)], walls: [c(113, 109), c(114, 107)] }));
  expect(built).not.toBe(walks);
  expect(count.trees).toBe(1);
  built.fromHall(target);
  expect(count.trees).toBe(2);
  // The order of the cells changes nothing.
  const mixed = villageWalker()({ ...state, cells: [...state.cells].reverse() });
  expect(mixed.fromHall(target)).toEqual(way);
  expect(mixed.fromHome('dwelling-118:116', target)).toEqual(walks.fromHome('dwelling-118:116', target));
});

import { describe, expect, it } from 'vitest';
import { GroundGrid, GROUND_CERTIFIED, planGridRoute, RouteCell, type GridRouteField } from './grid-route.js';
import { ROUTE_POLICY_VERSION, type RouteEndpoint, type RouteQuery, type RouteResult } from './route-planner.js';
import { canWalkSpawnSegment, type SpawnAccessField } from './spawn-access.js';
import { travelDuration, type RoadLookup, type TravelCell } from './travel-paths.js';

type Scene = {
  width?: number;
  height?: number;
  /** Physical obstacle of the ground, at any point. */
  rock?: (x: number, y: number) => boolean;
  closed?: Array<[number, number]>;
  gardens?: Array<[number, number]>;
  /** Paved cells, whole. */
  roads?: Array<[number, number]>;
  /** Accessories, ±1/8 around a point. */
  accessories?: Array<[number, number]>;
  accesses?: GridRouteField['accesses'];
  connector?: GridRouteField['connector'];
};
const wrap = (value: number, size: number) => ((value % size) + size) % size;
function scene(s: Scene = {}) {
  const width = s.width ?? 64,
    height = s.height ?? 64,
    cells = new Uint8Array(width * height),
    cellOf = (x: number, y: number) => wrap(Math.floor(y + 0.5), height) * width + wrap(Math.floor(x + 0.5), width);
  for (const [x, y] of s.closed ?? []) cells[cellOf(x, y)]! |= RouteCell.closed;
  for (const [x, y] of s.gardens ?? []) cells[cellOf(x, y)]! |= RouteCell.garden;
  for (const [x, y] of s.roads ?? []) cells[cellOf(x, y)]! |= RouteCell.road;
  for (const [x, y] of s.accessories ?? [])
    for (const dx of [-0.19, 0.19])
      for (const dy of [-0.19, 0.19]) cells[cellOf(x + dx, y + dy)]! |= RouteCell.accessory;
  const equipped = (x: number, y: number) =>
    (s.accessories ?? []).some(([ax, ay]) => Math.abs(ax - x) < 0.125 && Math.abs(ay - y) < 0.125);
  const counts = { ground: 0, ends: 0 };
  const ground: SpawnAccessField = {
    width,
    height,
    sample(x, y) {
      counts.ground++;
      return { elevation: 1, dry: true, blocked: s.rock?.(x, y) ?? false };
    },
  };
  const roads: RoadLookup | undefined = s.roads?.length
    ? (x, y) => (cells[cellOf(x / 16, y / 16)]! & RouteCell.road) !== 0
    : undefined;
  const field: GridRouteField = {
    worldId: 'world',
    contextId: 'revision',
    traversalConstraintsId: 'none',
    width,
    height,
    ground: new GroundGrid(ground),
    cells,
    accesses: s.accesses ?? [],
    connector: s.connector ?? (() => true),
    minimumCost: roads ? 0.7 : 1,
    ...(roads ? { roads } : {}),
    sample(x, y) {
      counts.ends++;
      return {
        elevation: 1,
        dry: true,
        blocked: (s.rock?.(x, y) ?? false) || (cells[cellOf(x, y)]! & RouteCell.closed) !== 0 || equipped(x, y),
      };
    },
    clear: (a, b) =>
      canWalkSpawnSegment(
        { width, height, sample: (x, y) => ({ elevation: 0, dry: true, blocked: equipped(x, y) }) },
        { x: a.cellX, y: a.cellY },
        { x: b.cellX, y: b.cellY },
      ),
  };
  return { field, counts, world: { widthCells: width, heightCells: height } };
}
const point = (cellX: number, cellY: number): RouteEndpoint => ({ kind: 'point', cellX, cellY });
const query = (starts: RouteEndpoint[], goals: RouteEndpoint[], limits = {}): RouteQuery => ({
  worldId: 'world',
  contextId: 'revision',
  policyVersion: ROUTE_POLICY_VERSION,
  movementProfileId: 'pedestrian-v1',
  traversalConstraintsId: 'none',
  starts,
  goals,
  limits: { maxNodes: 262144, maxDurationMs: 30000, ...limits },
});
/** The route, every step of which is certified again on the complete field. */
function found(field: GridRouteField, result: RouteResult) {
  if (result.kind !== 'found') throw Error('Expected a route, got ' + JSON.stringify(result));
  for (let i = 1; i < result.path.length; i++) {
    const a = result.path[i - 1]!,
      b = result.path[i]!;
    expect(canWalkSpawnSegment(field, { x: a.cellX, y: a.cellY }, { x: b.cellX, y: b.cellY })).toBe(true);
  }
  return result;
}
const has = (path: TravelCell[], x: number, y: number) => path.some((p) => p.cellX === x && p.cellY === y);
const ring = (x: number, y: number): Array<[number, number]> =>
  [-1, 0, 1].flatMap((dy) => [-1, 0, 1].flatMap((dx) => (dx || dy ? [[x + dx, y + dy] as [number, number]] : [])));

describe('journeys on the ground grid', () => {
  it('walks in 8 directions, from centre to centre', () => {
    const { field } = scene(),
      route = found(field, planGridRoute(field, query([point(2, 2)], [point(8, 5)])));
    expect(route.length).toBeCloseTo(3 * Math.SQRT2 + 3);
    expect(route.path[0]).toEqual({ cellX: 2, cellY: 2 });
    expect(route.path.at(-1)).toEqual({ cellX: 8, cellY: 5 });
    expect(route.path.every((p) => Number.isInteger(p.cellX) && Number.isInteger(p.cellY))).toBe(true);
  });

  it('crosses both seams of the torus when it is shorter', () => {
    const { field } = scene(),
      route = found(field, planGridRoute(field, query([point(62, 1)], [point(2, 61)])));
    expect(route.length).toBeCloseTo(4 * Math.SQRT2);
  });

  it('never passes between two corners, nor against one', () => {
    const one = scene({ closed: [[11, 10]] }),
      around = found(one.field, planGridRoute(one.field, query([point(10, 10)], [point(11, 11)])));
    expect(around.path).toEqual([
      { cellX: 10, cellY: 10 },
      { cellX: 10, cellY: 11 },
      { cellX: 11, cellY: 11 },
    ]);
    const { field } = scene({ closed: ring(10, 10).filter(([x, y]) => x === 10 || y === 10) });
    expect(planGridRoute(field, query([point(10, 10)], [point(20, 10)]))).toMatchObject({
      kind: 'unreachable',
      reason: 'no-path',
    });
  });

  it('crosses a garden only as a last resort (decision 30)', () => {
    const goal = [point(20, 10)],
      open = scene({ gardens: ring(10, 10).filter(([x, y]) => x !== 9 || y !== 10) }),
      detour = found(open.field, planGridRoute(open.field, query([point(10, 10)], goal)));
    expect(has(detour.path, 9, 10)).toBe(true);
    const shut = scene({ gardens: ring(10, 10) }),
      crossing = found(shut.field, planGridRoute(shut.field, query([point(10, 10)], goal)));
    const crossed = crossing.path.filter((p) => (shut.field.cells[p.cellY * 64 + p.cellX]! & RouteCell.garden) !== 0);
    expect(crossed).toEqual([{ cellX: 11, cellY: 10 }]);
    // The price is for the choice of the path: its duration stays its length.
    expect(crossing.length).toBeCloseTo(10);
    expect(crossing.cost).toBeGreaterThan(30);
    expect(travelDuration(crossing.path, shut.world)).toBe(10_000);
  });

  it('follows a road when it saves time, at the price of travelDuration', () => {
    const roads = Array.from({ length: 29 }, (_, i): [number, number] => [5 + i, 12]),
      { field, world } = scene({ roads }),
      route = found(field, planGridRoute(field, query([point(5, 10)], [point(33, 10)])));
    expect(route.path.filter((p) => p.cellY === 12).length).toBeGreaterThan(20);
    expect(travelDuration(route.path, world, field.roads)).toBe(Math.round(route.cost * 1000));
    expect(route.cost).toBeLessThan(28);
  });

  it('steps aside of a road accessory', () => {
    const straight = [point(10, 10)],
      goal = [point(12, 10)],
      { field } = scene({ accessories: [[11, 10]] }),
      route = found(field, planGridRoute(field, query(straight, goal)));
    expect(has(route.path, 11, 10)).toBe(false);
    expect(route.length).toBeCloseTo(2 * Math.SQRT2);
  });

  it('threads a passage finer than a cell near its ends only', () => {
    // A wall across the world at x = 20.5, open at y = 30.25 ± .15; a second one closes the torus.
    const rock = (x: number, y: number) =>
      (Math.abs(x - 20.5) < 0.2 && Math.abs(y - 30.25) > 0.15) || Math.abs(x - 50) < 0.2;
    const near = scene({ rock }),
      route = found(near.field, planGridRoute(near.field, query([point(19, 30)], [point(30, 30)])));
    expect(route.length).toBeLessThan(11.5);
    expect(planGridRoute(near.field, query([point(8, 30)], [point(40, 30)]))).toMatchObject({
      kind: 'unreachable',
      reason: 'no-path',
    });
  });

  it('leaves by the best door, and ignores a door that is not certified', () => {
    const accesses = [
        {
          id: 'west',
          path: [
            { cellX: 9.6, cellY: 10 },
            { cellX: 8.9, cellY: 10 },
          ],
        },
        {
          id: 'east',
          path: [
            { cellX: 10.4, cellY: 10 },
            { cellX: 11.1, cellY: 10 },
          ],
        },
      ],
      doors: RouteEndpoint[] = accesses.map((a) => ({ kind: 'access', accessId: a.id })),
      both = scene({ closed: [[10, 10]], accesses }),
      east = found(
        // The doorway itself crosses the building: only its outer part is certified here.
        { ...both.field, sample: both.field.ground['field'].sample },
        planGridRoute(both.field, query(doors, [point(20, 10)])),
      );
    expect(east.path.slice(0, 2)).toEqual(accesses[1]!.path);
    const one = scene({ closed: [[10, 10]], accesses, connector: (a) => a.id === 'west' }),
      west = planGridRoute(one.field, query(doors, [point(20, 10)]));
    expect(west.kind === 'found' && west.path.slice(0, 2)).toEqual(accesses[0]!.path);
    const none = scene({ closed: [[10, 10]], accesses, connector: () => false });
    // The village is the one walled in: said so, the destination is not to blame.
    expect(planGridRoute(none.field, query(doors, [point(20, 10)]))).toMatchObject({
      reason: 'endpoints',
      missing: 'starts',
    });
  });

  it('refuses an occupied target, except in a historical world', () => {
    const { field } = scene({ closed: [[20, 10]], gardens: [[20, 20]] });
    for (const goal of [point(20, 10), point(20, 20)])
      expect(planGridRoute(field, query([point(10, 10)], [goal]))).toMatchObject({
        kind: 'unreachable',
        reason: 'endpoints',
        missing: 'goals',
      });
    const free = field.ground['field'].sample,
      historical = { ...field, occupiedGoals: true, sample: free };
    expect(planGridRoute(historical, query([point(10, 10)], [point(20, 10)]))).toMatchObject({ kind: 'found' });
  });

  it('never tests the ground during a search, whatever the distance, once it is certified', () => {
    const { field, counts } = scene({ width: 512, height: 256, gardens: ring(300, 100), closed: ring(200, 90) });
    for (let cell = 0; cell < field.cells.length; cell++) field.ground.passages(cell);
    const cost = (x: number) => {
      counts.ground = counts.ends = 0;
      const route = planGridRoute(field, query([point(20, 100)], [point(x, 100)]));
      expect(route.kind).toBe('found');
      return { ...counts };
    };
    const near = cost(30),
      far = cost(275);
    expect(near.ground).toBe(0);
    expect(far.ground).toBe(0);
    // The ends alone are checked, by a bounded number of samples.
    expect(far.ends).toBe(near.ends);
    expect(far.ends).toBeLessThan(1000);
  });

  it('certifies each forgotten cell once, and gives the same path again', () => {
    const { field } = scene();
    for (let cell = 0; cell < field.cells.length; cell++) field.ground.passages(cell);
    const checks = field.ground.checks,
      forgotten = [10 * 64 + 12, 10 * 64 + 13, 11 * 64 + 12];
    for (const cell of forgotten) field.ground.cells[cell] = 0;
    const first = planGridRoute(field, query([point(5, 10)], [point(25, 14)]));
    expect(field.ground.checks - checks).toBeLessThanOrEqual(forgotten.length);
    const again = planGridRoute(field, query([point(5, 10)], [point(25, 14)]));
    expect(again).toEqual(first);
    expect(field.ground.checks - checks).toBeLessThanOrEqual(forgotten.length);
    expect(field.ground.cells.every((value) => value & GROUND_CERTIFIED)).toBe(true);
  });

  it('keeps a technical stop apart from a refusal', () => {
    const { field } = scene();
    expect(planGridRoute(field, query([point(5, 10)], [point(25, 14)], { maxNodes: 3 }))).toMatchObject({
      kind: 'budget-exceeded',
    });
    expect(planGridRoute(field, query([point(5, 10)], [point(25, 14)], { maxDurationMs: 0 })).kind).toBe(
      'budget-exceeded',
    );
    expect(planGridRoute({ ...field, contextId: 'other' }, query([point(5, 10)], [point(6, 10)])).kind).toBe(
      'context-unavailable',
    );
  });
});

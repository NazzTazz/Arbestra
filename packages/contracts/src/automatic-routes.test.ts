import { readFileSync } from 'node:fs';
import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import { automaticRouteDrawer, type AutomaticRouteStats } from './automatic-routes.js';
import type { TravelCell, TravelRoute } from './travel-paths.js';
import { applyVillageFrame, reconcileVillageSnapshot, villageFrame, villageSnapshotIsValid } from './village-sync.js';
import { VillageStateSchema, type VillageState } from './villages.js';

type XY = readonly [number, number];
/** A village in coordinates local to its region. The town hall door faces `-y` at quarter turn 0,
 * `-x` at 1, `+y` at 2 and `+x` at 3; a dwelling door does the same. */
interface Plan {
  world?: readonly [number, number];
  origin?: XY;
  width: number;
  height: number;
  water?: XY[];
  hall?: { at: XY; turns?: number } | null;
  houses?: Array<{ id: string; at: XY; turns?: number }>;
  /** The first plot holds the garden; `building` leaves it under construction, without plots. */
  gardens?: Array<{ id: string; plots: XY[]; building?: boolean }>;
  /** Footprints without a building: obstacles that are no goal. */
  walls?: XY[];
  stones?: Array<{ id: string; at: XY; depleted?: boolean }>;
  groves?: Array<{ id: string; at: XY; blocksCell?: boolean; cleared?: boolean }>;
  roads?: XY[];
  /** Wood under way, one entry per extraction (`featureId` names a grove). */
  wood?: Array<{ id: string; featureId: string }>;
  stoneWork?: Array<{ id: string; featureId: string }>;
  heights?: (x: number, y: number) => number;
}

const wrap = (value: number, size: number) => ((value % size) + size) % size;
const worldOf = (plan: Plan) => plan.world ?? ([64, 64] as const);
const originOf = (plan: Plan) => plan.origin ?? ([10, 10] as const);
/** Canonical (wrapped) cell of a local position of the plan. */
function cellOf(plan: Plan, [x, y]: XY): TravelCell {
  const [w, h] = worldOf(plan),
    [ox, oy] = originOf(plan);
  return { cellX: wrap(ox + x, w), cellY: wrap(oy + y, h) };
}
const key = (c: TravelCell) => `${c.cellX}:${c.cellY}`;

/** A new state at every call, like a publication of the server: no object is shared. */
function village(plan: Plan): VillageState {
  const [widthCells, heightCells] = worldOf(plan),
    [originCellX, originCellY] = originOf(plan),
    hall = plan.hall === undefined ? { at: [1, 1] as XY } : plan.hall;
  const cells: unknown[] = [];
  const put = (at: XY, footprint: object, building: object | null) => {
    const c = cellOf(plan, at);
    cells.push({
      id: key(c),
      ...c,
      x: 0,
      z: 0,
      footprint: { role: 'anchor', ...footprint },
      building,
      canBuild: false,
    });
  };
  const building = (id: string, type: string, turns: number, extra: object = {}) => ({
    id,
    type,
    level: 1,
    status: 'completed',
    quarterTurns: turns,
    garden: null,
    ...extra,
  });
  if (hall)
    put(
      hall.at,
      { buildingId: 'hall', buildingType: 'town-hall', state: 'active' },
      building('hall', 'town-hall', hall.turns ?? 0),
    );
  for (const h of plan.houses ?? [])
    put(
      h.at,
      { buildingId: h.id, buildingType: 'dwelling', state: 'active' },
      building(h.id, 'dwelling', h.turns ?? 0),
    );
  for (const g of plan.gardens ?? []) {
    const plots = g.building ? [] : g.plots.map((p) => ({ ...cellOf(plan, p), storedCarrots: 0 }));
    g.plots.forEach((p, i) =>
      put(
        p,
        { buildingId: g.id, buildingType: 'garden', state: g.building ? 'reserved' : 'active' },
        i === 0 ? building(g.id, 'garden', 0, { garden: { plots } }) : null,
      ),
    );
  }
  for (const w of plan.walls ?? []) put(w, { buildingId: 'wall', buildingType: 'dwelling', state: 'active' }, null);

  const terrainCodes: number[] = Array(plan.width * plan.height).fill(1);
  for (const [x, y] of plan.water ?? []) terrainCodes[y * plan.width + x] = 2;
  const feature = (id: string, type: string, at: XY, deposit: object) => ({
    id,
    type,
    ...cellOf(plan, at),
    variantSeed: 1,
    deposit,
  });
  const features = [
    ...(plan.stones ?? []).map((s) =>
      feature(s.id, 'stone_outcrop', s.at, { state: s.depleted ? 'depleted' : 'available' }),
    ),
    ...(plan.groves ?? []).map((g) =>
      feature(g.id, 'woodland', g.at, {
        state: 'available',
        blocksCell: g.blocksCell ?? true,
        cleared: g.cleared ?? false,
      }),
    ),
  ];
  const work = (resourceCode: 'wood' | 'stone', entries: NonNullable<Plan['wood']>) =>
    entries.map(({ id, featureId }) => {
      const target = features.find((f) => f.id === featureId)!;
      return { id, featureId, resourceCode, cellX: target.cellX, cellY: target.cellY };
    });
  let vertexHeights: number[] | undefined;
  if (plan.heights) {
    vertexHeights = [];
    for (let y = 0; y <= plan.height; y++) for (let x = 0; x <= plan.width; x++) vertexHeights.push(plan.heights(x, y));
  }
  return {
    serverTime: '2026-12-24T12:00:00.000Z',
    world: { id: 'world', widthCells, heightCells },
    village: {
      id: 'village',
      townHallBuildingId: 'hall',
      resources: [],
      population: { total: 0 },
      extractions: [...work('wood', plan.wood ?? []), ...work('stone', plan.stoneWork ?? [])],
    },
    roadCells: (plan.roads ?? []).map((r) => {
      const c = cellOf(plan, r);
      return { id: `${c.cellX},${c.cellY}`, ...c };
    }),
    region: {
      originCellX,
      originCellY,
      width: plan.width,
      height: plan.height,
      terrainCodes,
      elevations: Array(plan.width * plan.height).fill(0),
      ...(vertexHeights ? { vertexHeights } : {}),
      features,
    },
    travelRoutes: [],
    cells,
  } as unknown as VillageState;
}

const draw = (state: VillageState, stats?: AutomaticRouteStats) => automaticRouteDrawer(stats)(state);
const named = (routes: TravelRoute[]) => routes.map((r) => `${r.kind}:${r.id}`);
const routeOf = (routes: TravelRoute[], id: string, kind: TravelRoute['kind'] = 'building') => {
  const found = routes.find((r) => r.id === id && r.kind === kind);
  if (!found) throw Error(`No ${kind} route ${id} in ${named(routes).join(' ')}`);
  return found;
};
/** The cells of a route as local positions of the plan. */
const localCells = (plan: Plan, route: TravelRoute) => {
  const [w, h] = worldOf(plan),
    [ox, oy] = originOf(plan);
  return route.cells.map((c) => `${wrap(c.cellX - ox, w)},${wrap(c.cellY - oy, h)}`);
};
const rect = (x0: number, x1: number, y0: number, y1: number): XY[] => {
  const cells: XY[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.push([x, y]);
  return cells;
};

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(list: readonly T[], next: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** 26 houses, 4 gardens of two plots, 8 outcrops, groves (three under way), ponds and a road. */
function rich(seed: number): Plan {
  const next = random(seed),
    size = 32,
    reserved = new Set<string>(),
    reserve = ([x, y]: XY) => reserved.add(`${x},${y}`),
    slots: XY[] = [];
  for (let y = 2; y < size; y += 4) for (let x = 2; x < size; x += 4) slots.push([x, y]);
  const places = shuffled(slots, next);
  const hall = { at: [16, 16] as XY };
  reserve(hall.at);
  reserve([16, 15]);
  const door = [
    [0, -1],
    [-1, 0],
    [0, 1],
    [1, 0],
  ] as const;
  const houses = places.splice(0, 26).map((at, i) => {
    const turns = Math.floor(next() * 4);
    reserve(at);
    reserve([at[0] + door[turns]![0], at[1] + door[turns]![1]]);
    return { id: `house-${i}`, at, turns };
  });
  const gardens = places.splice(0, 4).map((at, i) => {
    const plots: XY[] = [at, [at[0] + 1, at[1]]];
    plots.forEach(reserve);
    return { id: `garden-${i}`, plots };
  });
  const stones = places.splice(0, 8).map((at, i) => {
    reserve(at);
    return { id: `stone-${i}`, at };
  });
  const free = shuffled(
    rect(0, size - 1, 0, size - 1).filter(([x, y]) => !reserved.has(`${x},${y}`)),
    next,
  );
  const water = free.splice(0, 40),
    groves = free.splice(0, 90).map((at, i) => ({ id: `grove-${i}`, at })),
    roads = free.splice(0, 30);
  return {
    width: size,
    height: size,
    hall,
    houses,
    gardens,
    stones,
    water,
    groves,
    roads,
    wood: [0, 1, 2].map((i) => ({ id: `lot-${i}`, featureId: `grove-${i * 7}` })),
  };
}

/** Every route leaves the hall through its door, one cardinal step at a time on the torus. */
function expectWalks(plan: Plan, routes: TravelRoute[], hallCell: XY, doorCell: XY) {
  const [w, h] = worldOf(plan);
  const step = (a: number, b: number, size: number) => Math.min(wrap(a - b, size), wrap(b - a, size));
  for (const route of routes) {
    expect(route.cells.slice(0, 2), route.id).toEqual([cellOf(plan, hallCell), cellOf(plan, doorCell)]);
    for (let i = 1; i < route.cells.length; i++) {
      const a = route.cells[i - 1]!,
        b = route.cells[i]!;
      expect(step(a.cellX, b.cellX, w) + step(a.cellY, b.cellY, h), `${route.id} step ${i}`).toBe(1);
    }
    expect(new Set(route.cells.map(key)).size, `${route.id} passes a cell twice`).toBe(route.cells.length);
  }
}
/** Cells reached from more than one previous cell over the whole set of routes. */
function forks(routes: TravelRoute[]) {
  const before = new Map<string, Set<string>>();
  for (const route of routes)
    for (let i = 1; i < route.cells.length; i++) {
      const to = key(route.cells[i]!),
        from = before.get(to) ?? new Set<string>();
      before.set(to, from.add(key(route.cells[i - 1]!)));
    }
  return [...before].filter(([, from]) => from.size > 1).map(([to, from]) => `${to} from ${[...from].join(' and ')}`);
}

const SEEDS = [1, 2, 3, 4, 5];

describe('the same village draws the same roads', () => {
  it.each(SEEDS)('whatever the order of its cells, features, roads and extractions (seed %i)', (seed) => {
    const plan = rich(seed),
      reference = draw(village(plan));
    expect(reference.length).toBeGreaterThan(30);
    expect(new Set(reference.map((r) => r.kind))).toEqual(new Set(['building', 'garden', 'stone', 'wood']));
    for (const order of [11, 12, 13]) {
      const state = village(plan),
        next = random(seed * 100 + order);
      state.cells = shuffled(state.cells, next);
      state.region.features = shuffled(state.region.features, next);
      state.roadCells = shuffled(state.roadCells!, next);
      state.village.extractions = shuffled(state.village.extractions, next);
      expect(draw(state), `order ${order}`).toEqual(reference);
    }
  });

  it.each([
    ['x = 0', [48, 10]],
    ['y = 0', [10, 52]],
    ['both axes', [48, 52]],
  ] as const)('across the seam of the torus (%s), translated', (_, origin) => {
    const plan = rich(1),
      moved: Plan = { ...plan, origin };
    const reference = draw(village(plan)),
      routes = draw(village(moved));
    const [ox, oy] = originOf(plan);
    const translate = (c: TravelCell) => cellOf(moved, [c.cellX - ox, c.cellY - oy]);
    // The region does straddle the seam: some road cell lies on the other side of it.
    const crosses = routes.some((r) => r.cells.some((c, i) => i > 0 && Math.abs(c.cellX - r.cells[i - 1]!.cellX) > 1));
    const crossesY = routes.some((r) => r.cells.some((c, i) => i > 0 && Math.abs(c.cellY - r.cells[i - 1]!.cellY) > 1));
    expect(crosses).toBe(origin[0] === 48);
    expect(crossesY).toBe(origin[1] === 52);
    // A plot road is named after its canonical cell, so its name and its rank in the list move too.
    const byName = (list: TravelRoute[]) =>
      [...list].sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
    expect(byName(routes)).toEqual(
      byName(
        reference.map((r) => {
          const destination = translate(r.destination),
            id = r.kind === 'garden' ? `${r.id.split(':')[0]}:${destination.cellX}:${destination.cellY}` : r.id;
          return { ...r, id, destination, cells: r.cells.map(translate) };
        }),
      ),
    );
  });
});

const base: Plan = {
  width: 24,
  height: 16,
  hall: { at: [3, 8] },
  houses: [{ id: 'house', at: [12, 4] }],
  gardens: [{ id: 'garden', plots: [[8, 12]] }],
  stones: [{ id: 'rock', at: [18, 8] }],
  groves: [
    { id: 'grove', at: [6, 3] },
    { id: 'other-grove', at: [20, 12] },
  ],
};

describe('one network per change of the village, none otherwise', () => {
  it('returns the same array while nothing a road depends on changes', () => {
    const stats = { networks: 0, visited: 0 },
      drawRoutes = automaticRouteDrawer(stats),
      first = village(base),
      routes = drawRoutes(first);
    expect(routes.length).toBeGreaterThan(0);
    expect(stats.networks).toBe(1);
    const visited = stats.visited;
    expect(visited).toBeGreaterThan(0);

    // New cell objects, as each publication builds them.
    const republished = village(base);
    republished.region = first.region;
    republished.serverTime = '2026-12-24T12:05:00.000Z';
    republished.village.wood = 999;
    republished.village.resources = [{ code: 'wood', amount: 999 }] as never;
    republished.village.population = { total: 40, cohorts: [{ id: 'c', memberCount: 4 }] } as never;
    for (const c of republished.cells) for (const plot of c.building?.garden?.plots ?? []) plot.storedCarrots = 17;
    expect(drawRoutes(republished)).toBe(routes);
    // An extraction of stone is no goal of its own.
    const mining = village({ ...base, stoneWork: [{ id: 'lot', featureId: 'rock' }] });
    mining.region = first.region;
    expect(drawRoutes(mining)).toBe(routes);
    // The same region as a new object, deposits amounts moved.
    const reread = village(base);
    for (const f of reread.region.features) Object.assign(f.deposit!, { remainingAmount: 3 });
    expect(drawRoutes(reread)).toBe(routes);
    expect(drawRoutes(village(base))).toBe(routes);
    expect(stats).toEqual({ networks: 1, visited });
  });

  it('draws exactly one network for each real change, and keeps its identity through reconciliation', () => {
    const stats = { networks: 0, visited: 0 },
      drawRoutes = automaticRouteDrawer(stats);
    let previous: VillageState | null = null,
      drawn = 0;
    const publish = (plan: Plan) => {
      const next = village(plan),
        travelRoutes = drawRoutes(next);
      previous = reconcileVillageSnapshot(previous, { ...next, travelRoutes });
      return { travelRoutes, shown: previous.travelRoutes };
    };
    /** A change draws one network; publishing the same village again draws nothing. */
    const changes = (label: string, plan: Plan) => {
      const changed = publish(plan);
      expect(stats.networks, label).toBe(++drawn);
      expect(changed.shown, label).toEqual(changed.travelRoutes);
      const visited = stats.visited,
        again = publish(plan);
      expect(again.travelRoutes, label).toBe(changed.travelRoutes);
      expect(again.shown, label).toBe(changed.shown);
      expect(stats, label).toEqual({ networks: drawn, visited });
      return changed.travelRoutes;
    };

    const gardens = [...base.gardens!, { id: 'works', plots: [[15, 12] as XY], building: true }],
      start: Plan = { ...base, gardens };
    changes('first publication', start);

    const built: Plan = { ...start, houses: [...base.houses!, { id: 'new', at: [16, 4] }] };
    expect(named(changes('building placed', built))).toContain('building:new');

    const turned: Plan = { ...built, houses: [...base.houses!, { id: 'new', at: [16, 4], turns: 2 }] };
    const turnedRoutes = changes('building turned', turned);
    expect(localCells(turned, routeOf(turnedRoutes, 'new')).slice(-2)).toEqual(['16,5', '16,4']);

    const active: Plan = { ...turned, gardens: [...base.gardens!, { id: 'works', plots: [[15, 12]] }] };
    expect(named(changes('plot turned active', active))).toContain('garden:works:25:22');

    const mined: Plan = { ...active, stones: [{ id: 'rock', at: [18, 8], depleted: true }] };
    expect(named(changes('stone depleted', mined))).not.toContain('stone:rock');

    changes('road cell placed', { ...mined, roads: [[5, 5]] });

    const cut: Plan = { ...mined, roads: [[5, 5]], wood: [{ id: 'lot-1', featureId: 'grove' }] };
    expect(named(changes('wood cut started', cut))).toContain('wood:grove');
    expect(named(changes('wood cut finished', { ...cut, wood: [] }))).not.toContain('wood:grove');
  });
});

describe('a goal the hall cannot reach', () => {
  const open: Plan = {
    width: 24,
    height: 16,
    hall: { at: [3, 8] },
    houses: [
      { id: 'a', at: [10, 4] },
      { id: 'b', at: [20, 12] },
    ],
  };
  // The door of the enclosed house is free ground, inside a ring two cells away.
  const ring = rect(13, 17, 3, 7).filter(([x, y]) => x === 13 || x === 17 || y === 3 || y === 7);
  it.each([
    ['water', { water: ring }],
    ['footprints', { walls: ring }],
  ] as const)('has no route behind %s, costs no visit and is not tried again', (_, enclosure) => {
    const closed: Plan = { ...open, ...enclosure, houses: [...open.houses!, { id: 'x', at: [15, 5] }] };
    // Same footprints, but nothing to reach at the place of the enclosed house.
    const without: Plan = { ...open, ...enclosure, walls: [...(closed.walls ?? []), [15, 5]] };
    const stats = { networks: 0, visited: 0 },
      expected = { networks: 0, visited: 0 },
      drawRoutes = automaticRouteDrawer(stats);
    const routes = drawRoutes(village(closed));
    expect(routes).toEqual(draw(village(without), expected));
    expect(named(routes)).toEqual(['building:a', 'building:b']);
    expect(stats).toEqual(expected);
    for (let i = 0; i < 5; i++) expect(drawRoutes(village(closed))).toBe(routes);
    expect(stats).toEqual(expected);
  });
});

describe('the routes form one tree from the hall', () => {
  it.each(SEEDS)('walks cell by cell from the door, each cell entered from one side only (seed %i)', (seed) => {
    const plan = rich(seed),
      routes = draw(village(plan));
    expect(routes.filter((r) => r.kind === 'building').length).toBeGreaterThanOrEqual(25);
    expectWalks(plan, routes, [16, 16], [16, 15]);
    expect(forks(routes)).toEqual([]);
  });

  it.each(SEEDS)('never goes through a footprint, water or a standing outcrop between its ends (seed %i)', (seed) => {
    const plan = rich(seed),
      routes = draw(village(plan));
    const blocked = new Set(
      [plan.hall!.at, ...plan.houses!.map((h) => h.at), ...plan.water!, ...plan.stones!.map((s) => s.at)].map((at) =>
        key(cellOf(plan, at)),
      ),
    );
    // The first cell is the hall, the last one may be the building or outcrop reached.
    for (const route of routes)
      expect(
        route.cells.slice(1, -1).filter((c) => blocked.has(key(c))),
        route.id,
      ).toEqual([]);
  });
});

/** The hall door at (1,3) faces east, the house door at (10,3) faces west: the straight row is 3. */
const corridor = (rows: number[], extra: Partial<Plan> = {}): Plan => ({
  width: 12,
  height: 7,
  hall: { at: [0, 3], turns: 3 },
  houses: [{ id: 'house', at: [11, 3], turns: 1 }],
  water: rect(0, 11, 0, 6).filter(([x, y]) => !rows.includes(y) && !(y === 3 && (x === 0 || x === 11))),
  ...extra,
});
const straight = Array.from({ length: 12 }, (_, x) => `${x},3`);

describe('gardens', () => {
  const plot: Partial<Plan> = { gardens: [{ id: 'garden', plots: [[5, 3]] }] };
  it('goes around the garden of someone else when a passage exists', () => {
    const plan = corridor([2, 3, 4], plot),
      cells = localCells(plan, routeOf(draw(village(plan)), 'house'));
    expect(cells).not.toContain('5,3');
    expect(cells.at(-1)).toBe('11,3');
  });
  it('crosses it when it is the only way', () => {
    const plan = corridor([3], plot),
      routes = draw(village(plan));
    expect(localCells(plan, routeOf(routes, 'house'))).toEqual(straight);
    expect(localCells(plan, routeOf(routes, 'garden:15:13', 'garden')).at(-1)).toBe('5,3');
    expect(forks(routes)).toEqual([]);
  });
  it('still serves a garden enclosed by other gardens, through one of their plots', () => {
    const around: XY[] = [
      [5, 3],
      [7, 3],
      [6, 2],
      [6, 4],
    ];
    const plan = corridor([0, 1, 2, 3, 4, 5, 6], {
      houses: [],
      gardens: [{ id: 'inner', plots: [[6, 3]] }, ...around.map((at, i) => ({ id: `ring-${i}`, plots: [at] }))],
    });
    const route = routeOf(draw(village(plan)), 'inner:16:13', 'garden'),
      cells = localCells(plan, route);
    expect(cells.at(-1)).toBe('6,3');
    expect(cells.filter((c) => around.some(([x, y]) => c === `${x},${y}`))).toHaveLength(1);
  });
});

describe('standing groves', () => {
  const grove = (extra: object = {}) => ({ groves: [{ id: 'grove', at: [5, 3] as XY, ...extra }] });
  it('goes around a grove when the detour is short', () => {
    const plan = corridor([2, 3, 4], grove()),
      cells = localCells(plan, routeOf(draw(village(plan)), 'house'));
    expect(cells).not.toContain('5,3');
    expect(cells.at(-1)).toBe('11,3');
  });
  it('crosses it when the detour is long', () => {
    // The only other way climbs three rows and comes back.
    const loop: XY[] = [...rect(3, 3, 0, 2), ...rect(3, 7, 0, 0), ...rect(7, 7, 0, 2)];
    const open = corridor([3], grove());
    const plan: Plan = { ...open, water: open.water!.filter(([x, y]) => !loop.some(([a, b]) => a === x && b === y)) };
    expect(localCells(plan, routeOf(draw(village(plan)), 'house'))).toEqual(straight);
  });
  it.each([
    ['cleared', { cleared: true }],
    ['no longer blocking its cell', { blocksCell: false }],
  ])('is ordinary ground once %s', (_, extra) => {
    const plan = corridor([2, 3, 4], grove(extra));
    expect(localCells(plan, routeOf(draw(village(plan)), 'house'))).toEqual(straight);
  });
});

describe('slopes', () => {
  /** A ridge one unit high along the vertices x = 6, over every row but the last. */
  const ridge = (x: number, y: number) => (x === 6 && y <= 5 ? 1 : 0);
  const all = [0, 1, 2, 3, 4, 5, 6];
  it('goes around a step too steep for a pedestrian', () => {
    const plan = corridor(all, { heights: ridge }),
      cells = localCells(plan, routeOf(draw(village(plan)), 'house'));
    expect(cells).toContain('5,6');
    expect(cells).toContain('6,6');
    expect(cells.at(-1)).toBe('11,3');
  });
  it.each([
    ['a gentle ramp', (x: number) => 0.2 * x],
    ['a low ridge', (x: number, y: number) => 0.2 * ridge(x, y)],
  ])('walks straight over %s', (_, heights) => {
    const plan = corridor(all, { heights });
    expect(localCells(plan, routeOf(draw(village(plan)), 'house'))).toEqual(straight);
  });
  it('tests no slope without the heights of the cell corners', () => {
    const state = village(corridor(all));
    state.region.elevations = state.region.elevations.map((_, i) => (i % 12 === 6 ? 9 : 0));
    expect(localCells(corridor(all), routeOf(draw(state), 'house'))).toEqual(straight);
  });
});

describe('wood under way', () => {
  it('adds one dirt route per grove, without moving any permanent road', () => {
    const plan = rich(2),
      before = draw(village({ ...plan, wood: [] })),
      routes = draw(
        village({
          ...plan,
          wood: [
            { id: 'first', featureId: 'grove-3' },
            { id: 'second', featureId: 'grove-3' },
          ],
        }),
      );
    const wood = routes.filter((r) => r.kind === 'wood'),
      grove = plan.groves!.find((g) => g.id === 'grove-3')!;
    expect(wood.map((r) => r.id)).toEqual(['grove-3']);
    expect(wood[0]!.destination).toEqual(cellOf(plan, grove.at));
    expect(wood[0]!.cells.at(-1)).toEqual(cellOf(plan, grove.at));
    expect(routes.filter((r) => r.kind !== 'wood')).toEqual(before);
  });

  it('ends at a grove standing on the town hall door, without passing it twice', () => {
    const plan: Plan = {
      width: 8,
      height: 9,
      hall: { at: [3, 4], turns: 2 },
      groves: [{ id: 'grove', at: [3, 5] }],
      wood: [{ id: 'lot', featureId: 'grove' }],
    };
    const routes = draw(village(plan));
    expect(named(routes)).toEqual(['wood:grove']);
    expectWalks(plan, routes, [3, 4], [3, 5]);
  });

  it('keeps one way into a grove a permanent road already crosses', () => {
    // The road of the house crosses `near` from the west; `near` and `far` are both being cut.
    const plan: Plan = {
      width: 8,
      height: 8,
      hall: { at: [1, 6] },
      houses: [{ id: 'house', at: [5, 2] }],
      water: [
        [3, 0],
        [3, 2],
        [1, 3],
        [2, 4],
        [2, 5],
        [2, 7],
      ],
      groves: [
        { id: 'near', at: [2, 1] },
        { id: 'standing', at: [4, 2] },
        { id: 'far', at: [3, 7] },
      ],
      wood: [
        { id: 'first', featureId: 'near' },
        { id: 'second', featureId: 'far' },
      ],
    };
    const routes = draw(village(plan));
    expect(named(routes)).toEqual(['building:house', 'wood:far', 'wood:near']);
    expect(localCells(plan, routeOf(routes, 'house'))).toContain('2,1');
    expectWalks(plan, routes, [1, 6], [1, 5]);
    expect(forks(routes)).toEqual([]);
  });

  it('never opens a shortcut that a permanent road would then follow', () => {
    // The grove stands behind the house `far`: its way back could cross the trunk and shorten it.
    const plan: Plan = {
      width: 13,
      height: 17,
      hall: { at: [2, 14] },
      houses: [
        { id: 'far', at: [2, 5] },
        { id: 'middle', at: [7, 8] },
        { id: 'turned', at: [9, 8], turns: 2 },
      ],
      groves: [{ id: 'grove', at: [2, 6] }],
    };
    const before = draw(village(plan)),
      routes = draw(village({ ...plan, wood: [{ id: 'lot', featureId: 'grove' }] }));
    expect(named(routes)).toContain('wood:grove');
    expect(routes.filter((r) => r.kind !== 'wood')).toEqual(before);
    expect(forks(routes)).toEqual([]);
  });

  it('reaches a grove standing behind a plot that has its own road', () => {
    const plan: Plan = {
      width: 8,
      height: 11,
      hall: { at: [2, 7] },
      houses: [{ id: 'house', at: [1, 10] }],
      gardens: [{ id: 'garden', plots: [[0, 9]] }],
      groves: [{ id: 'grove', at: [0, 10] }],
      wood: [{ id: 'lot', featureId: 'grove' }],
    };
    const routes = draw(village(plan));
    expect(localCells(plan, routeOf(routes, 'grove', 'wood')).slice(-2)).toEqual(['0,9', '0,10']);
    expect(forks(routes)).toEqual([]);
  });
});

describe('kinds and identifiers', () => {
  const plan: Plan = {
    width: 24,
    height: 16,
    hall: { at: [3, 8] },
    houses: [{ id: 'house', at: [12, 4] }],
    gardens: [
      {
        id: 'garden',
        plots: [
          [8, 12],
          [9, 12],
        ],
      },
    ],
    stones: [
      { id: 'rock', at: [18, 8] },
      { id: 'spent', at: [18, 12], depleted: true },
    ],
    groves: [{ id: 'grove', at: [6, 3] }],
  };
  it('names a road per building, plot and available outcrop, in the shape of the village state', () => {
    const routes = draw(village(plan));
    expect(named(routes)).toEqual([
      'building:garden',
      'building:house',
      'garden:garden:18:22',
      'garden:garden:19:22',
      'stone:rock',
    ]);
    expect(routeOf(routes, 'house').destination).toEqual(cellOf(plan, [12, 4]));
    expect(routeOf(routes, 'garden').destination).toEqual(cellOf(plan, [8, 12]));
    expect(routeOf(routes, 'garden:19:22', 'garden').destination).toEqual(cellOf(plan, [9, 12]));
    expect(routeOf(routes, 'rock', 'stone').cells.at(-1)).toEqual(cellOf(plan, [18, 8]));
    expect(Value.Check(VillageStateSchema.properties.travelRoutes, routes)).toBe(true);
  });
  it('serves a garden under construction from beside it, without a plot road', () => {
    const routes = draw(village({ ...plan, gardens: [{ id: 'garden', plots: [[8, 12]], building: true }] }));
    expect(named(routes)).toEqual(['building:garden', 'building:house', 'stone:rock']);
    expect(routeOf(routes, 'garden').cells.at(-1)).toEqual(cellOf(plan, [8, 12]));
  });
  it('finds the town hall by its type when the village does not name it', () => {
    const state = village(plan);
    delete state.village.townHallBuildingId;
    expect(draw(state)).toEqual(draw(village(plan)));
  });
  it.each([
    ['without a town hall', { hall: null }],
    ['with a town hall door on water', { water: [[3, 7] as XY] }],
    ['with a town hall door walled up', { walls: [[3, 7] as XY] }],
  ])('draws nothing %s', (_, extra) => {
    const stats = { networks: 0, visited: 0 },
      drawRoutes = automaticRouteDrawer(stats),
      routes = drawRoutes(village({ ...plan, ...extra }));
    expect(routes).toEqual([]);
    expect(drawRoutes(village({ ...plan, ...extra }))).toBe(routes);
    expect(stats).toEqual({ networks: 0, visited: 0 });
  });
});

describe('a large village (hot path)', () => {
  const size = 160;
  /** About 700 dwellings in a lattice and 2,500 groves, around a hall in the middle of the region. */
  function large(columns: number, rows: number, spacing: number, from: XY): Plan {
    const taken = new Set<string>(['80,80', '80,79']),
      houses: NonNullable<Plan['houses']> = [];
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const at: XY = [from[0] + column * spacing, from[1] + row * spacing];
        if (taken.has(`${at[0]},${at[1]}`)) continue;
        houses.push({ id: `house-${row}-${column}`, at });
        taken.add(`${at[0]},${at[1]}`).add(`${at[0]},${at[1] - 1}`);
      }
    const groves = shuffled(
      rect(0, size - 1, 0, size - 1).filter(([x, y]) => !taken.has(`${x},${y}`)),
      random(7),
    )
      .slice(0, 2500)
      .map((at, i) => ({ id: `grove-${i}`, at }));
    return { world: [512, 256], origin: [100, 50], width: size, height: size, hall: { at: [80, 80] }, houses, groves };
  }
  // The searches follow the spread of the village: a compact one stays far under the cells of its
  // region, one filling the region goes past their number (25,600) and is bounded at twice it.
  it.each([
    ['a compact village', large(27, 26, 3, [41, 41]), 10_000],
    ['a village spread over the whole region', large(27, 26, 6, [1, 3]), 2 * size * size],
  ])('searches a bounded number of cells once, and none on republication: %s', (_, plan, bound) => {
    const stats = { networks: 0, visited: 0 },
      drawRoutes = automaticRouteDrawer(stats),
      first = village(plan),
      routes = drawRoutes(first);
    expect(plan.houses!.length).toBeGreaterThanOrEqual(700);
    expect(routes).toHaveLength(plan.houses!.length);
    expect(stats.networks).toBe(1);
    expect(stats.visited).toBeGreaterThan(routes.length);
    expect(stats.visited).toBeLessThan(bound);
    const visited = stats.visited;
    for (let i = 0; i < 100; i++) {
      // Every cell is a new object; one publication in ten also rebuilds the region.
      const state: VillageState = {
        ...first,
        cells: first.cells.map((c) => ({ ...c })),
        region: i % 10 ? first.region : { ...first.region },
        village: { ...first.village, wood: i },
      };
      expect(drawRoutes(state)).toBe(routes);
    }
    expect(stats).toEqual({ networks: 1, visited });
  });
});

/** The NOC keeps the state of the server as received and only displays the drawn routes
 * (ObservationEntry): its next frame applies to the received one. */
describe('observation frames', () => {
  const received = () => {
    const state = JSON.parse(
      readFileSync(new URL('../../../tests/fixtures/village-sync-state.json', import.meta.url), 'utf8'),
    ) as VillageState;
    state.travelRoutes = [];
    state.region = {
      originCellX: 56,
      originCellY: 56,
      width: 16,
      height: 16,
      terrainCodes: Array(256).fill(1),
      elevations: Array(256).fill(0),
      features: [],
    };
    return state;
  };
  it('apply to the received state after its routes were displayed, and redraw only for a real change', () => {
    const stats = { networks: 0, visited: 0 },
      drawRoutes = automaticRouteDrawer(stats);
    let kept = received();
    expect(villageSnapshotIsValid(kept)).toBe(true);
    const routes = drawRoutes(kept);
    expect(routes.length).toBeGreaterThan(0);
    expect(villageSnapshotIsValid({ ...kept, travelRoutes: routes })).toBe(true);
    expect(kept.travelRoutes).toEqual([]);
    const frameTo = (change: (state: VillageState) => void) => {
      const server = structuredClone(kept);
      server.syncRevision = kept.syncRevision! + 1;
      change(server);
      const result = applyVillageFrame(kept, villageFrame(kept, server));
      expect(result.kind).toBe('applied');
      if (result.kind !== 'applied') throw Error('Frame not applied');
      kept = result.state;
      return drawRoutes(kept);
    };
    expect(frameTo((s) => (s.village.wood += 5))).toBe(routes);
    expect(frameTo((s) => (s.serverTime = '2026-12-24T12:00:00.000Z'))).toBe(routes);
    expect(stats.networks).toBe(1);
    const moved = frameTo((s) => (s.cells[1]!.building!.quarterTurns = 2));
    expect(moved).not.toBe(routes);
    expect(stats.networks).toBe(2);
    expect(kept.travelRoutes).toEqual([]);
  });
});

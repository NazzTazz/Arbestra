import { expect, it, vi } from 'vitest';
import {
  alongRoute,
  buildYard,
  CARRIER_GAP,
  carrierAt,
  carrierDuring,
  carrierRest,
  rectGap,
  sharedSides,
  stockRect,
  type CarrierPose,
  type StockKind,
  type Yard,
  type YardInput,
} from './construction-yard';

const APRON = { x0: -1.66, x1: 1.66, z0: -1.66, z1: 1.66 };
// Near the ladders, in front and behind.
const GATES = [
  { x: -0.63, z: -1.85 },
  { x: 0.63, z: -1.85 },
  { x: -0.63, z: 1.85 },
  { x: 0.63, z: 1.85 },
];
const AROUND = ['-1:-1', '0:-1', '1:-1', '-1:0', '1:0', '-1:1', '0:1', '1:1'];
const cell = (v: number) => Math.round(v / 2.5);
const cellOf = (p: { x: number; z: number }) => `${cell(p.x)}:${cell(p.z)}`;

/** A village of 2.5 m cells around the works; the scene's test of five points. */
function village(open: readonly string[], more: Partial<YardInput> = {}): YardInput {
  const cells = new Set(['0:0', ...open]);
  return {
    apron: APRON,
    gates: GATES,
    stone: true,
    wood: true,
    free: (x, z, r) =>
      [
        [0, 0],
        [-r, -r],
        [r, r],
        [-r, r],
        [r, -r],
      ].every(([dx, dz]) => cells.has(cellOf({ x: x + dx!, z: z + dz! }))),
    path: () => false,
    height: () => 0,
    ...more,
  };
}
const corners = (kind: StockKind, yard: Yard) => {
  const rect = stockRect(kind, yard[kind]!);
  return [
    { x: rect.x0, z: rect.z0 },
    { x: rect.x1, z: rect.z0 },
    { x: rect.x0, z: rect.z1 },
    { x: rect.x1, z: rect.z1 },
  ];
};
const walked = (route: { points: unknown[]; at: number[]; length: number }) => {
  const points: Array<{ x: number; z: number }> = [],
    at = { x: 0, z: 0, face: 0 };
  for (let d = 0; d <= route.length + 0.05; d += 0.05) {
    alongRoute(route as Parameters<typeof alongRoute>[0], d, at);
    points.push({ x: at.x, z: at.z });
  }
  return points;
};

/** What every yard owes the village, whatever its shape. */
function expectSound(input: YardInput, yard: Yard) {
  const stocks = (['stone', 'wood'] as const).filter((kind) => yard[kind]).map((kind) => stockRect(kind, yard[kind]!));
  for (const kind of ['stone', 'wood'] as const) {
    if (!yard[kind]) continue;
    for (const p of corners(kind, yard)) {
      expect(input.free(p.x, p.z, 0.05)).toBe(true);
      expect(rectGap(p.x, p.z, input.apron)).toBeGreaterThan(0);
    }
    for (const carrier of yard.carriers[kind])
      for (const p of walked(carrier.route)) {
        expect(rectGap(p.x, p.z, input.apron)).toBeGreaterThan(-1e-9);
        for (const rect of stocks) expect(rectGap(p.x, p.z, rect)).toBeGreaterThan(0.05);
      }
    const post = yard.mason[kind];
    if (!post) continue;
    for (const carrier of yard.carriers[kind])
      for (const p of walked(carrier.route))
        expect(Math.hypot(p.x - post.x, p.z - post.z)).toBeGreaterThan(CARRIER_GAP - 0.1);
  }
  if (stocks.length === 2) {
    const [a, b] = stocks as [(typeof stocks)[number], (typeof stocks)[number]];
    expect(a.x0 >= b.x1 || a.x1 <= b.x0 || a.z0 >= b.z1 || a.z1 <= b.z0).toBe(true);
  }
  for (const { walk } of yard.turns)
    if (walk)
      for (const p of walked(walk)) {
        expect(rectGap(p.x, p.z, input.apron)).toBeGreaterThan(-1e-9);
        for (const rect of stocks) expect(rectGap(p.x, p.z, rect)).toBeGreaterThan(0.05);
      }
  for (const phase of ['stone', 'wood'] as const) {
    const [a, b] = yard.carriers[phase];
    if (!a || !b) continue;
    const p: CarrierPose = { x: 0, z: 0, face: 0, moving: false, loaded: false },
      q = { ...p };
    expect(a.period).toBe(b.period);
    for (let t = 0; t < a.period * 3; t += 0.07) {
      carrierAt(a, t, p);
      carrierAt(b, t, q);
      expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(CARRIER_GAP - 0.05);
    }
  }
}

it('places both stocks, two carriers and the mason around an open house', () => {
  const free = vi.fn(village(AROUND).free),
    input = village(AROUND, { free }),
    yard = buildYard(input);
  expect(free.mock.calls.length).toBeLessThanOrEqual(51 * 51);
  expectSound(input, yard);
  expect(yard.stone).not.toBeNull();
  expect(yard.wood).not.toBeNull();
  expect(yard.carriers.stone).toHaveLength(2);
  expect(yard.carriers.wood).toHaveLength(2);
  // Two different delivery points.
  const [a, b] = yard.carriers.wood.map((c) => c.route.points.at(-1)!);
  expect(a).not.toEqual(b);
  expect(yard.mason.stone).not.toBeNull();
  expect(yard.mason.wood).not.toBeNull();
  expect(yard.mason.walk).not.toBeNull();
  // Beside the works, not two cells away.
  for (const kind of ['stone', 'wood'] as const) expect(rectGap(yard[kind]!.x, yard[kind]!.z, APRON)).toBeLessThan(1.5);
});

it('gives the same yard for the same village', () => {
  expect(buildYard(village(AROUND))).toEqual(buildYard(village(AROUND)));
});

it('keeps off a road in front when anything else is free, and uses it when nothing is', () => {
  const road = (x: number, z: number) => cell(z) === -1,
    open = village(AROUND, { path: road }),
    yard = buildYard(open);
  expectSound(open, yard);
  for (const kind of ['stone', 'wood'] as const)
    for (const p of [yard[kind]!, ...corners(kind, yard)]) expect(road(p.x, p.z)).toBe(false);
  const only = village(['-1:-1', '0:-1', '1:-1'], { path: road }),
    squeezed = buildYard(only);
  expectSound(only, squeezed);
  expect(squeezed.stone && road(squeezed.stone.x, squeezed.stone.z)).toBe(true);
  expect(squeezed.wood && road(squeezed.wood.x, squeezed.wood.z)).toBe(true);
});

it.each([
  ['behind', '0:1'],
  ['beside', '1:0'],
  ['cornerwise', '1:1'],
])('uses the only free cell, %s', (_, only) => {
  const input = village([only]),
    yard = buildYard(input);
  expectSound(input, yard);
  expect(yard.stone && cellOf(yard.stone)).toBe(only);
  expect(yard.wood && cellOf(yard.wood)).toBe(only);
  expect(yard.mason.stone ?? yard.mason.wood).not.toBeNull();
  // Carriers need a delivery point they can walk to: the ladders are front and back.
  if (only === '0:1') expect(yard.carriers.wood.length).toBeGreaterThan(0);
  else expect(yard.carriers.wood).toHaveLength(0);
});

it('leaves the builders alone when nothing is free', () => {
  const yard = buildYard(village([]));
  expect(yard).toEqual({
    stone: null,
    wood: null,
    carriers: { stone: [], wood: [] },
    turns: [],
    mason: { stone: null, wood: null, walk: null, leave: 0 },
  });
});

it('keeps one stock when the other has no place', () => {
  // Room for the pallet and a worker, not for the long timber.
  const input = village([], {
      free: (x, z, r) => x - r >= -0.5 && x + r <= 0.75 && z - r >= 1.75 && z + r <= 2.75,
    }),
    yard = buildYard(input);
  expect(yard.stone).not.toBeNull();
  expect(yard.wood).toBeNull();
  expect(yard.carriers.wood).toHaveLength(0);
  expect(yard.mason.wood).toBeNull();
});

it('prefers level ground and refuses ground that is not loaded', () => {
  const slope = (x: number) => (x > 0 ? x * 0.4 : 0),
    input = village(AROUND, { height: (x) => slope(x) }),
    yard = buildYard(input);
  expectSound(input, yard);
  for (const kind of ['stone', 'wood'] as const)
    for (const p of corners(kind, yard)) expect(slope(p.x)).toBeLessThan(0.1);
  const unloaded = buildYard(village(AROUND, { height: () => null }));
  expect(unloaded.stone).toBeNull();
  expect(unloaded.wood).toBeNull();
});

it('walks out with a load, hands it over and comes back empty', () => {
  const [carrier] = buildYard(village(AROUND)).carriers.wood,
    { route, period, offset } = carrier!,
    out: CarrierPose = { x: 0, z: 0, face: 0, moving: false, loaded: false },
    at = (u: number) => ({ ...carrierAt(carrier!, u - offset + period, out) });
  const start = route.points[0]!,
    gate = route.points.at(-1)!;
  expect(at(0.01)).toMatchObject({ moving: true, loaded: true });
  expect(Math.hypot(at(0.01).x - start.x, at(0.01).z - start.z)).toBeLessThan(0.05);
  expect(at(route.length + 0.1)).toMatchObject({ x: gate.x, z: gate.z, moving: false, loaded: true });
  expect(at(route.length + 0.5)).toMatchObject({ moving: false, loaded: false });
  expect(at(route.length + 1)).toMatchObject({ moving: true, loaded: false });
  expect(at(period - 0.1)).toMatchObject({ x: start.x, z: start.z, moving: false, loaded: true });
});

it.each([
  ['an open house', AROUND],
  ['a street in front', ['-1:-1', '0:-1', '1:-1']],
  ['the back alone', ['0:1']],
])('takes both carriers from stone to timber on foot, apart from each other and the mason: %s', (_, open) => {
  const yard = buildYard(village(open)),
    crew = [0, 1].map(() => ({ x: 0, z: 0, face: 0, moving: false, loaded: false })),
    mason = { x: 0, z: 0, face: 0 },
    step = 0.05;
  expect(yard.carriers.stone.length).toBeGreaterThan(0);
  expect(yard.turns.every((turn) => turn.walk)).toBe(true);
  let before: Array<{ x: number; z: number }> = [];
  const seen: string[][] = yard.turns.map(() => []);
  for (let t = -30; t < 60; t += step) {
    yard.turns.forEach((_, k) => {
      const pose = crew[k]!,
        stock = carrierDuring(yard, k, t, pose),
        doing = `${stock}${pose.loaded ? ' loaded' : ''}`;
      expect(stock).not.toBeNull();
      if (seen[k]!.at(-1) !== doing) seen[k]!.push(doing);
      if (before[k]) expect(Math.hypot(pose.x - before[k].x, pose.z - before[k].z)).toBeLessThan(step + 1e-6);
      if (yard.mason.walk) {
        alongRoute(yard.mason.walk, t - yard.mason.leave, mason);
        expect(Math.hypot(pose.x - mason.x, pose.z - mason.z)).toBeGreaterThan(CARRIER_GAP - 0.1);
      }
    });
    if (yard.turns.length > 1)
      expect(Math.hypot(crew[0]!.x - crew[1]!.x, crew[0]!.z - crew[1]!.z)).toBeGreaterThan(CARRIER_GAP - 0.1);
    before = crew.map(({ x, z }) => ({ x, z }));
  }
  // Never timber in hand before the walk, nor stone after it.
  for (const doings of seen) {
    const turned = doings.indexOf('wood');
    expect(turned).toBeGreaterThan(0);
    expect(doings.slice(0, turned).every((doing) => doing.startsWith('stone'))).toBe(true);
    expect(doings.slice(turned).every((doing) => doing.startsWith('wood'))).toBe(true);
  }
});

it('stops a carrier by its stock, empty-handed, at the end of its round', () => {
  const yard = buildYard(village(AROUND)),
    pose = { x: 0, z: 0, face: 0, moving: false, loaded: false };
  for (const k of [0, 1])
    for (let until = 20; until < 40; until += 0.37) {
      const rest = carrierRest(yard, k, until);
      expect(rest).toBeGreaterThanOrEqual(until);
      expect(rest).toBeLessThanOrEqual(until + yard.carriers.wood[k]!.period);
      expect(carrierDuring(yard, k, rest, pose)).toBe('wood');
      expect([pose.moving, pose.loaded]).toEqual([false, false]);
      const [start] = yard.carriers.wood[k]!.route.points;
      expect([pose.x, pose.z]).toEqual([start!.x, start!.z]);
    }
});

it('carries timber from the start where there is no stone', () => {
  const yard = buildYard(village(AROUND, { stone: false })),
    pose: CarrierPose = { x: 0, z: 0, face: 0, moving: false, loaded: false };
  expect(yard.carriers.wood).toHaveLength(2);
  for (const k of [0, 1]) expect(carrierDuring(yard, k, 0.01, pose)).toBe('wood');
});

it('still finds grass for the house in the middle of a row', () => {
  // Works on both sides, a building behind, and a neighbour's timber against the only open side.
  const open = village(['-1:-1', '0:-1', '1:-1', '-1:-2', '0:-2', '1:-2']),
    taken = [
      { x0: -4.16, x1: -0.84, z0: -1.66, z1: 1.66 },
      { x0: 0.84, x1: 4.16, z0: -1.66, z1: 1.66 },
      { x0: -0.8, x1: 0.8, z0: -2.3, z1: -1.7 },
    ],
    input = village([], {
      free: (x, z, r) => open.free(x, z, r) && taken.every((rect) => rectGap(x, z, rect) >= r),
    }),
    yard = buildYard(input);
  expect(yard.stone).not.toBeNull();
  expect(yard.wood).not.toBeNull();
  expectSound(input, yard);
});

it('keeps one builder out of a passage shared with an older works next door', () => {
  const at = (x: number, z: number) => ({ x0: APRON.x0 + x, x1: APRON.x1 + x, z0: APRON.z0 + z, z1: APRON.z1 + z });
  expect(sharedSides(APRON, [at(2.5, 0)])).toEqual([false, true]);
  expect(sharedSides(APRON, [at(-2.5, 0)])).toEqual([true, false]);
  expect(sharedSides(APRON, [at(2.5, 0), at(-2.5, 0)])).toEqual([true, true]);
  // In front, cornerwise or two cells away, nothing is shared.
  expect(sharedSides(APRON, [at(0, 2.5), at(2.5, 2.5), at(5, 0)])).toEqual([false, false]);
});

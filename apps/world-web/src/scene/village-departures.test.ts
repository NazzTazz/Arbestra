import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { villageTripMs, villageWalker, type TravelCell, type VillageState } from '@arbestra/contracts';
import { expect, it } from 'vitest';
import { VillageWorkers } from './village-workers';
import { gapAround, sampleWorkerPath, type WorkerPoint } from './worker-motion';

// Village trips drawn by the browser (docs/SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md §4.3, decision 29):
// the teams come from the houses, work at the server's hours and go home to the hall.
const epoch = Date.parse('2026-12-24T12:00:00Z');
const WORLD = { id: 'world', widthCells: 512, heightCells: 256 };
const HALL = { cellX: 20, cellY: 20 };
const HOUSES = [
  { cellX: 16, cellY: 14 },
  { cellX: 24, cellY: 14 },
  { cellX: 28, cellY: 18 },
  { cellX: 14, cellY: 22 },
];
const SIZE = 40;
interface Mission {
  id?: string;
  target?: TravelCell;
  count?: number;
  resource?: 'wood' | 'stone';
  delivered?: number;
  houses?: readonly TravelCell[];
  raised?: readonly TravelCell[];
  water?: (x: number, y: number) => boolean;
  /** No worksite: only the village. */
  idle?: boolean;
  tour?: readonly TravelCell[];
}
function village(o: Mission = {}): VillageState {
  const target = o.target ?? { cellX: 22, cellY: 6 },
    transportMs = villageTripMs(HALL, target, WORLD),
    id = o.id ?? 'lot-1',
    cells: unknown[] = [],
    put = (at: TravelCell, type: string, garden: unknown = null) => {
      const building = `${type}-${at.cellX}:${at.cellY}`;
      cells.push({
        ...at,
        footprint: { buildingId: building, buildingType: type, role: 'anchor', state: 'active' },
        building: { id: building, type, status: 'completed', quarterTurns: 0, garden },
      });
    };
  put(HALL, 'town-hall');
  for (const at of o.houses ?? HOUSES) put(at, 'dwelling');
  for (const at of o.raised ?? []) put(at, 'sawmill');
  if (o.tour) {
    let from: TravelCell = HALL,
      elapsed = 0;
    const stops = o.tour.map((plot) => {
      const arrivesAfterMs = elapsed + villageTripMs(from, plot, WORLD);
      elapsed = arrivesAfterMs + 60_000;
      from = plot;
      return { ...plot, path: [], arrivesAfterMs, workEndsAfterMs: elapsed, reservedCarrots: 10 };
    });
    const harvest = {
      id,
      startedAt: new Date(epoch).toISOString(),
      completesAt: new Date(epoch + elapsed + villageTripMs(from, HALL, WORLD)).toISOString(),
      transportMs: stops[0]!.arrivesAfterMs,
      path: [],
      stops,
      returnPath: [],
    };
    for (const plot of o.tour) put(plot, 'garden', { plots: [{ ...plot, harvest }] });
  }
  const terrainCodes = Array.from({ length: SIZE * SIZE }, (_, i) =>
    o.water?.(i % SIZE, Math.floor(i / SIZE)) ? 0 : 1,
  );
  return {
    world: WORLD,
    village: {
      id: 'village',
      anchorCellX: HALL.cellX,
      anchorCellY: HALL.cellY,
      townHallBuildingId: `town-hall-${HALL.cellX}:${HALL.cellY}`,
      worksites:
        o.idle || o.tour ? [] : [{ id: `site-${id}`, deliveredAmount: o.delivered ?? 0, activeExtraction: { id } }],
      extractions:
        o.idle || o.tour
          ? []
          : [
              {
                id,
                resourceCode: o.resource ?? 'stone',
                workerCount: o.count ?? 2,
                featureId: 'deposit',
                ...target,
                path: [],
                startedAt: new Date(epoch).toISOString(),
                completesAt: new Date(epoch + 2 * transportMs + 60_000).toISOString(),
                transportMs,
              },
            ],
    },
    region: {
      originCellX: 0,
      originCellY: 0,
      width: SIZE,
      height: SIZE,
      terrainCodes,
      features: [],
    },
    cells,
    roadCells: [],
    travelRoutes: [],
  } as unknown as VillageState;
}
/** One unit per cell; each house records the ways that leave it. */
function scene() {
  const engine = new NullEngine(),
    babylon = new Scene(engine),
    material = new StandardMaterial('shared', babylon),
    walkerStats = { trees: 0, reads: 0 },
    walker = villageWalker(walkerStats),
    homes: string[] = [],
    calls = { path: 0, localPath: 0, homePath: 0, walks: 0 };
  let state!: VillageState;
  const flat = (cells: readonly TravelCell[]) => cells.map((c) => new Vector3(c.cellX, 0, c.cellY));
  const view = new VillageWorkers(
    babylon,
    {
      skin: [material, material, material],
      clothes: Array(5).fill(material),
      hair: Array(3).fill(material),
      pants: material,
      white: material,
      timber: material,
      stone: material,
    },
    {
      path: (p) => (calls.path++, flat(p)),
      localPath: (p) => (calls.localPath++, flat(p)),
      walks: () => (calls.walks++, walker(state)),
      homePath: (id, p) => (calls.homePath++, homes.push(id), flat(p)),
      project: (p) => ({ x: p.cellX, z: p.cellY }),
      ground: () => 0,
      leisurePath: (_id, p) => flat(p),
      free: () => true,
      key: (p) => `${p.x}:${p.z}`,
      detailed: () => true,
    },
  );
  return {
    view,
    homes,
    calls,
    walkerStats,
    sync: (next: VillageState, now: number) => view.sync((state = next), now),
    play: (from: number, to: number, seen?: (t: number) => void) => {
      for (let t = from; t <= to; t += 33) {
        view.animate(epoch + t, true);
        seen?.(t);
      }
    },
    at: (id: string) => view.representativePose(id)?.position ?? null,
    phases: () => view.metrics.layouts[0]?.phases ?? [],
    dispose: () => {
      view.dispose();
      babylon.dispose();
      engine.dispose();
    },
  };
}
const from = (position: Vector3 | null, cell: TravelCell) =>
  position ? Math.hypot(position.x - cell.cellX, position.z - cell.cellY) : Infinity;
const nearest = (position: Vector3 | null, cells: readonly TravelCell[]) =>
  Math.min(...cells.map((cell) => from(position, cell)));

it('sends each pair of a team from its own house, to work at the hour of the server', () => {
  const s = scene();
  try {
    s.sync(village({ count: 6 }), epoch);
    s.view.animate(epoch, true);
    expect(new Set(s.homes).size).toBe(3);
    for (let i = 0; i < 6; i++) {
      expect(nearest(s.at(`lot-1:${i}`), HOUSES)).toBeLessThan(0.5);
      expect(from(s.at(`lot-1:${i}`), HALL)).toBeGreaterThan(3);
    }
    s.play(0, 14_828 + 6_000);
    expect(s.phases()).not.toContain('outbound');
  } finally {
    s.dispose();
  }
});

it('finds the same house and the same place after a reload, for every viewer', () => {
  const first = scene(),
    second = scene();
  try {
    const state = village({ id: 'lot-reload' });
    first.sync(state, epoch);
    first.play(0, 7_000);
    second.sync(village({ id: 'lot-reload' }), epoch + 7_000);
    second.view.animate(epoch + 7_000, true);
    expect(new Set(second.homes)).toEqual(new Set(first.homes));
    const a = first.at('lot-reload:0')!,
      b = second.at('lot-reload:0')!;
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(1);
  } finally {
    first.dispose();
    second.dispose();
  }
});

it('spreads the missions of a village over its houses', () => {
  const s = scene();
  try {
    const used = new Set<string>();
    for (let i = 0; i < 24; i++) {
      s.homes.length = 0;
      s.sync(village({ id: `mission-${i}` }), epoch);
      s.view.animate(epoch, true);
      for (const id of s.homes) used.add(id);
      s.sync(village({ idle: true }), epoch);
      s.view.animate(epoch, true);
    }
    expect(used.size).toBe(HOUSES.length);
  } finally {
    s.dispose();
  }
});

it.each([
  ['without a finished house', { houses: [] }],
  ['for the next lot of a worksite', { delivered: 100 }],
  ['when every house is too far to arrive on time', { houses: [{ cellX: 36, cellY: 37 }] }],
] as const)('leaves from the hall %s', (_case, options) => {
  const s = scene();
  try {
    s.sync(village(options), epoch);
    s.view.animate(epoch, true);
    expect(s.homes).toEqual([]);
    expect(from(s.at('lot-1:0'), HALL)).toBeLessThan(0.5);
  } finally {
    s.dispose();
  }
});

it('always brings the load to the hall, wherever the team came from', () => {
  const s = scene();
  try {
    const state = village(),
      end = Date.parse(state.village.extractions[0]!.completesAt) - epoch;
    s.sync(state, epoch);
    expect(s.homes.length).toBeGreaterThan(0);
    let last = Infinity;
    s.play(0, end + 4_000, () => {
      const position = s.at('lot-1:0');
      if (position) last = from(position, HALL);
    });
    expect(last).toBeLessThan(1);
  } finally {
    s.dispose();
  }
});

it('takes a gardener of a house round its plots, then to the hall', () => {
  const s = scene();
  try {
    const plots = [
        { cellX: 26, cellY: 24 },
        { cellX: 26, cellY: 25 },
      ],
      state = village({ tour: plots, id: 'tour' });
    s.sync(state, epoch);
    s.view.animate(epoch, true);
    expect(s.homes).toHaveLength(1);
    expect(nearest(s.at('tour:0'), HOUSES)).toBeLessThan(0.5);
    const first = villageTripMs(HALL, plots[0]!, WORLD);
    s.play(0, first + 30_000);
    expect(from(s.at('tour:0'), plots[0]!)).toBeLessThan(1);
    s.play(first + 30_000, first + 61_000 + 30_000);
    expect(from(s.at('tour:0'), plots[1]!)).toBeLessThan(1);
    let last = Infinity;
    s.play(first + 91_000, first + 121_000 + 12_000, () => {
      const position = s.at('tour:0');
      if (position) last = from(position, HALL);
    });
    expect(last).toBeLessThan(1);
  } finally {
    s.dispose();
  }
});

it('shows a team on site at the hour of the server when its way is far too long to walk', () => {
  // A wall of water with one ford at the far end: 5 cells as the crow flies, more than 30 on foot.
  const s = scene();
  try {
    const target = { cellX: 20, cellY: 12 };
    s.sync(village({ target, houses: [], water: (x, y) => y === 15 && x !== 38 }), epoch);
    s.play(0, 7_500);
    expect(s.phases()).toEqual(['outbound', 'outbound']);
    // Never faster than an inhabitant walks: 1.75 cells a second.
    let before = s.at('lot-1:0')!;
    s.view.animate(epoch + 7_600, true);
    const after = s.at('lot-1:0')!;
    expect(Math.hypot(after.x - before.x, after.z - before.z) / 0.1).toBeLessThan(2.4);
    before = after;
    s.play(8_000, 8_300);
    expect(s.phases()).toEqual(['work', 'work']);
    expect(from(s.at('lot-1:0'), target)).toBeLessThan(3);
    expect(from(before, target)).toBeGreaterThan(6);
  } finally {
    s.dispose();
  }
});

it('reads no way at all frame after frame, only as a team leaves and as it goes home', () => {
  // Hot path (AGENTS.md, Performance).
  const s = scene();
  try {
    const state = village({ count: 6 });
    s.sync(state, epoch);
    s.view.animate(epoch, true);
    expect(s.walkerStats.trees).toBe(1);
    // The hall's way, and at most four houses tried for each of the three pairs.
    expect(s.walkerStats.reads).toBeLessThanOrEqual(13);
    const reads = s.walkerStats.reads,
      calls = { ...s.calls };
    s.play(33, 14_000);
    expect(s.walkerStats).toEqual({ trees: 1, reads });
    expect(s.calls).toEqual(calls);
    // A state with other stocks: nothing to read again.
    s.sync({ ...state, village: { ...state.village } }, epoch + 14_000);
    s.play(14_000, 60_000);
    expect(s.walkerStats).toEqual({ trees: 1, reads });
    // The whole return: the ways are those already read.
    s.play(60_000, 92_000);
    expect(s.walkerStats).toEqual({ trees: 1, reads });
    expect(s.calls.path + s.calls.homePath + s.calls.localPath).toBeLessThan(120);
  } finally {
    s.dispose();
  }
});

it('hides a walker where a building was raised across its way, and keeps its trip', () => {
  const s = scene();
  try {
    const target = { cellX: 20, cellY: 4 },
      state = village({ target, houses: [], delivered: 100 });
    s.sync(state, epoch);
    s.play(0, 3_000);
    const walked = s.at('lot-1:0')!;
    expect(walked.z).toBeGreaterThan(14);
    s.sync(village({ target, houses: [], delivered: 100, raised: [{ cellX: 20, cellY: 11 }] }), epoch + 3_000);
    let inside = 0,
      shownInside = 0,
      beyond = false;
    s.play(3_033, 18_000, () => {
      const figure = s.view.figures[0]!,
        position = s.at('lot-1:0');
      if (!position) return;
      const covered = Math.abs(position.x - 20) < 0.35 && Math.abs(position.z - 11) < 0.35;
      if (covered) inside++;
      if (covered && figure.root.isEnabled()) shownInside++;
      if (figure.root.isEnabled() && position.z < 9) beyond = true;
    });
    expect(inside).toBeGreaterThan(5);
    expect(shownInside).toBe(0);
    expect(beyond).toBe(true);
  } finally {
    s.dispose();
  }
});

it('marks the stretch of a path under a square, without moving the path or its length', () => {
  const path: WorkerPoint[] = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
    ],
    crossed = gapAround(path, { x: 5, z: 0.2 }, 0.5, 7);
  expect(crossed.map((p) => p.x)).toEqual([0, 4.5, 5.5, 10]);
  expect(sampleWorkerPath(crossed, 5)).toMatchObject({ x: 5, z: 0, gap: 7 });
  expect(sampleWorkerPath(crossed, 4).gap).toBeUndefined();
  expect(sampleWorkerPath(crossed, 6).gap).toBeUndefined();
  expect(gapAround(path, { x: 5, z: 2 }, 0.5, 8)).toBe(path);
});

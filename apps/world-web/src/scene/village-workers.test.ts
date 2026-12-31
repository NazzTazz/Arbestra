import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import {
  desireRoutes,
  type TravelCell,
  type VillageState,
  type VillageWalk,
  type VillageWalks,
} from '@arbestra/contracts';
import { expect, it, vi } from 'vitest';
import { VillageWorkers, type PathPoint, type WorkerHooks } from './village-workers';
import {
  gardenHarvestPoint,
  sampleWorkerPath,
  type DoorLane,
  type TrafficActor,
  type WorkerPoint,
  WorkerTraffic,
} from './worker-motion';
import { gardenStride } from './worker-gestures';
import { buildingPlan, doorConnector, HALL_DOUBLE_DOOR_WIDTH, HALL_PORCH_DEPTH, HALL_RECIPE } from './building-plan';
import { ProjectedCells } from './projected-cells';

const epoch = Date.parse('2026-10-02T12:00:00Z');
function gardenSnapshot(): VillageState {
  const harvest = {
    id: 'tour',
    startedAt: new Date(epoch).toISOString(),
    completesAt: new Date(epoch + 128000).toISOString(),
    transportMs: 2000,
    path: [
      { cellX: 0, cellY: 0 },
      { cellX: 0, cellY: 2 },
    ],
    stops: [
      {
        cellX: 0,
        cellY: 2,
        path: [
          { cellX: 0, cellY: 0 },
          { cellX: 0, cellY: 2 },
        ],
        arrivesAfterMs: 2000,
        workEndsAfterMs: 62000,
        reservedCarrots: 10,
      },
      {
        cellX: 0,
        cellY: 5,
        path: [
          { cellX: 0, cellY: 2 },
          { cellX: 0, cellY: 5 },
        ],
        arrivesAfterMs: 65000,
        workEndsAfterMs: 125000,
        reservedCarrots: 20,
      },
    ],
    returnPath: [
      { cellX: 0, cellY: 5 },
      { cellX: 0, cellY: 0 },
    ],
  };
  return {
    world: { id: 'world' },
    village: { id: 'village', worksites: [], extractions: [] },
    cells: [{ building: { garden: { plots: harvest.stops.map((s) => ({ ...s, harvest })) } } }],
  } as unknown as VillageState;
}
function snapshot(id = 'lot-1', start = epoch, count = 10): VillageState {
  return {
    world: { id: 'world' },
    village: {
      id: 'village',
      worksites: [{ id: 'site', activeExtraction: { id } }],
      extractions: [
        {
          id,
          resourceCode: 'stone',
          workerCount: count,
          featureId: 'deposit',
          cellX: 0,
          cellY: 8,
          path: [
            { cellX: 0, cellY: 0 },
            { cellX: 0, cellY: 1 },
            { cellX: 0, cellY: 3 },
            { cellX: 0, cellY: 5 },
            { cellX: 0, cellY: 8 },
          ],
          startedAt: new Date(start).toISOString(),
          completesAt: new Date(start + 80_000).toISOString(),
          transportMs: 8000,
        },
      ],
    },
    cells: [],
  } as unknown as VillageState;
}
function fixture(free: WorkerHooks['free'] = () => true, extra: Partial<WorkerHooks> = {}) {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  let shift = 0,
    ground: number | null = 0;
  const view = new VillageWorkers(
    scene,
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
      path: (p) => p.map((c) => new Vector3(c.cellX - shift, 0, c.cellY)),
      project: (p) => ({ x: p.cellX - shift, z: p.cellY }),
      ground: () => ground,
      leisurePath: (_id, p) => p.map((c) => new Vector3(c.cellX - shift, 0, c.cellY)),
      free,
      key: (p) => `${p.x + shift}:${p.z}`,
      detailed: () => true,
      ...extra,
    },
  );
  return {
    scene,
    material,
    view,
    setGround: (value: number | null) => {
      ground = value;
    },
    rebase: (x: number) => {
      shift = x;
      view.shift(x, 0);
    },
    dispose: () => {
      view.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}

it('shows every trade porter on both legs after reload and removes them at the authoritative return', () => {
  const f = fixture();
  try {
    const state = {
      world: { id: 'world' },
      village: {
        id: 'village',
        worksites: [],
        extractions: [],
        market: {
          journeys: [
            {
              id: 'trade',
              villageId: 'village',
              destinationVillageId: 'other',
              workerCount: 2,
              path: [
                { cellX: 0, cellY: 0 },
                { cellX: 0, cellY: 10 },
              ],
              startedAt: new Date(epoch).toISOString(),
              arrivesAt: new Date(epoch + 10000).toISOString(),
              returnsAt: new Date(epoch + 20000).toISOString(),
            },
          ],
        },
      },
      cells: [],
    } as unknown as VillageState;
    f.view.sync(state, epoch + 4000);
    f.view.animate(epoch + 4000, true);
    f.view.animate(epoch + 4016, true);
    expect(f.view.figures).toHaveLength(2);
    expect(f.view.figures.every((p) => p.root.isEnabled())).toBe(true);
    expect(f.view.figures[0]!.root.position.z).toBeGreaterThan(f.view.figures[1]!.root.position.z);
    expect(f.view.figures[0]!.root.position.z).toBeCloseTo(4, 0);
    // A porter is not a scout: the sheet names the convoy, never raw route coordinates.
    const porter = () => f.view.representativeInfo('trade:0');
    expect(porter()).toMatchObject({ mode: 'Convoi du marché', destination: 'Village voisin' });
    f.view.dispose();
    f.view.sync(state, epoch + 14000);
    f.view.animate(epoch + 14000, true);
    f.view.animate(epoch + 14016, true);
    expect(f.view.metrics.layouts[0]?.phases).toEqual(['inbound', 'inbound']);
    expect(porter()).toMatchObject({ mode: 'Convoi du marché', destination: 'Hôtel de ville' });
    expect(f.view.figures[0]!.root.position.z).toBeCloseTo(6, 0);
    for (let t = 14032; t <= 20100; t += 32) f.view.animate(epoch + t, true);
    expect(f.view.figures).toHaveLength(0);
  } finally {
    f.dispose();
  }
});

it('keeps the inspected representative moving while its authoritative information stays attached', () => {
  const f = fixture();
  try {
    const state = snapshot('pair', epoch, 2);
    state.village.population = {
      total: 2,
      housingCapacity: 30,
      available: 0,
      working: 2,
      resting: 0,
      energyCounts: [],
      cohorts: [
        {
          id: 'cohort',
          memberCount: 2,
          activity: 'working',
          restBuildingId: null,
          restingSince: null,
          energy: 8,
          assignmentId: 'pair',
          cartographer: true,
        },
      ],
    };
    f.view.sync(state, epoch);
    for (let t = 0; t < 2000; t += 16) f.view.animate(epoch + t, true);
    const id = 'pair:0',
      before = f.view.representativePose(id)!;
    expect(before).not.toBeNull();
    const info = f.view.representativeInfo(id)!;
    expect(info.energy).toBe(8);
    expect(info.qualifications).toEqual(['Cartographe']);
    expect(info.cohortSize).toBe(2);
    f.view.selectRepresentative(id);
    const other = f.view.representativePose('pair:1')!.position.clone();
    for (let t = 2000; t < 5000; t += 16) f.view.animate(epoch + t, true);
    expect(f.view.representativePose(id)!.position.equals(before.position)).toBe(false);
    expect(f.view.representativePose('pair:1')!.position.equals(other)).toBe(false);
    f.view.sync(state, epoch + 5000);
    expect(f.view.representativeInfo(id)!.name).toBe(info.name);
    f.view.selectRepresentative(null);
    f.view.animate(epoch + 5016, true);
    expect(f.view.representativePose(id)!.position.equals(before.position)).toBe(false);
    expect(state.village.extractions[0]!.completesAt).toBe(new Date(epoch + 80_000).toISOString());
  } finally {
    f.dispose();
  }
});

it('reconstructs current work after reload and keeps all ten roles through snapshot and LOD changes', () => {
  const f = fixture();
  try {
    f.view.sync(snapshot(), epoch + 20_000);
    f.view.animate(epoch + 20_000, true);
    const figures = f.view.figures;
    expect(figures).toHaveLength(10);
    expect(f.view.metrics.layouts[0]?.roles).toEqual([
      'pick',
      'pick',
      'pick',
      'pick',
      'pick',
      'break',
      'break',
      'break',
      'carry',
      'carry',
    ]);
    expect(f.view.metrics.layouts[0]?.phases.every((p) => p === 'work')).toBe(true);
    f.view.sync(snapshot(), epoch + 21_000);
    expect(f.view.figures).toEqual(figures);
    f.view.animate(epoch + 21_000, false);
    expect(figures.every((p) => !p.root.isEnabled())).toBe(true);
    f.view.animate(epoch + 22_000, true);
    expect(f.view.figures).toEqual(figures);
    expect(f.view.metrics.layouts[0]?.phases.every((p) => p === 'work')).toBe(true);
  } finally {
    f.dispose();
  }
});

it('deploys an actual snapshot team into a pair after leaving the doorway', () => {
  const f = fixture();
  try {
    f.view.sync(snapshot('pair', epoch, 2), epoch);
    f.view.animate(epoch, true);
    let spread = 0;
    for (let t = 0; t < 7000; t += 16) {
      f.view.animate(epoch + t, true);
      const [a, b] = f.view.figures;
      if (a?.root.isEnabled() && b?.root.isEnabled())
        spread = Math.max(spread, Math.abs(a.root.position.x - b.root.position.x));
    }
    expect(spread).toBeGreaterThan(0.3);
  } finally {
    f.dispose();
  }
});

it('keeps ten participants with rotating compact posts rather than stacking five miners', () => {
  const f = fixture(
    (p) =>
      Math.abs(p.x) > 2.5 ||
      p.z - 8 < -1.5 ||
      p.z - 8 >= 1.1 ||
      (p.z - 8 <= -0.4 && Math.abs(p.x) < 0.75) ||
      (p.x >= 1.2 && p.z - 8 >= 0.2 && p.z - 8 <= 0.6),
  );
  try {
    f.view.sync(snapshot(), epoch + 20_000);
    f.view.animate(epoch + 20_000, true);
    expect(f.view.metrics.layouts[0]?.variant).toBe('compact');
    let miningSeen = false,
      min = Infinity;
    for (let time = 20_000; time < 38_000; time += 33) {
      f.view.animate(epoch + time, true);
      expect(f.view.figures).toHaveLength(10);
      const figures = f.view.figures;
      for (let i = 0; i < figures.length; i++)
        for (let j = i + 1; j < figures.length; j++)
          min = Math.min(
            min,
            Math.hypot(
              figures[i]!.root.position.x - figures[j]!.root.position.x,
              figures[i]!.root.position.z - figures[j]!.root.position.z,
            ),
          );
      miningSeen ||= figures.slice(0, 5).some((p) => Math.abs(p.root.position.z - 7.1) < 0.05);
    }
    expect(min).toBeGreaterThan(0.43);
    expect(miningSeen).toBe(true);
  } finally {
    f.dispose();
  }
});

it('retains a returning team before admitting the next lot and ignores stale snapshots after completion', () => {
  const f = fixture();
  try {
    f.view.sync(snapshot(), epoch + 75_000);
    f.view.animate(epoch + 75_000, true);
    f.view.sync(snapshot('lot-2', epoch + 80_000), epoch + 80_000);
    expect(f.view.figures).toHaveLength(10);
    expect(f.view.metrics.pending).toBe(1);
    for (let t = 80_000; t < 92_000; t += 33) f.view.animate(epoch + t, true);
    expect(f.view.figures).toHaveLength(10);
    expect(f.view.metrics.layouts[0]?.id).toBe('lot-2');
    f.view.animate(epoch + 170_000, true);
    expect(f.view.figures).toHaveLength(0);
    f.view.sync(snapshot('lot-2', epoch + 80_000), epoch + 171_000);
    expect(f.view.figures).toHaveLength(0);
  } finally {
    f.dispose();
  }
});

it('releases meshes and nodes over repeated lots while retaining shared materials', () => {
  const f = fixture();
  try {
    for (let i = 0; i < 12; i++) {
      const t = epoch + i * 100_000;
      f.view.sync(snapshot(`lot-${i}`, t), t + 20_000);
      f.view.animate(t + 20_000, true);
      expect(f.scene.meshes.length).toBeLessThan(150);
      f.view.animate(t + 90_000, true);
      expect(f.scene.meshes.filter((m) => m.isEnabled())).toHaveLength(0);
      // The box source and one shared source per figurine piece used so far.
      const sources = f.scene.meshes.filter((m) => m.name.startsWith('worker-piece-'));
      expect(sources.length).toBeLessThanOrEqual(20);
      expect(f.scene.meshes).toHaveLength(1 + sources.length);
      expect(f.scene.transformNodes).toHaveLength(0);
      expect(f.scene.materials).toEqual([f.material]);
    }
  } finally {
    f.dispose();
  }
});

it('cleans old incarnations and queues on changing world', () => {
  const f = fixture();
  try {
    f.view.sync(snapshot(), epoch + 20_000);
    const old = f.view.figures;
    const next = snapshot();
    next.world.id = 'other-world';
    f.view.sync(next, epoch + 20_000);
    expect(old.every((p) => p.root.isDisposed())).toBe(true);
    expect(f.view.figures).toHaveLength(10);
    expect(f.view.figures.every((p) => !old.includes(p))).toBe(true);
    expect(f.view.metrics.pending).toBe(0);
    expect(f.scene.materials).toEqual([f.material]);
  } finally {
    f.dispose();
  }
});

it('rebases once without moving workers relative to their posts', () => {
  const f = fixture(),
    reference = fixture();
  try {
    for (const v of [f.view, reference.view]) {
      v.sync(snapshot(), epoch + 20_000);
      v.animate(epoch + 20_000, true);
    }
    f.rebase(100);
    for (const time of [20_033, 20_066, 20_099]) {
      f.view.reproject();
      f.view.animate(epoch + time, true);
      reference.view.animate(epoch + time, true);
      for (let i = 0; i < 10; i++)
        expect(f.view.figures[i]!.root.position.x + 100).toBeCloseTo(reference.view.figures[i]!.root.position.x, 8);
    }
  } finally {
    f.dispose();
    reference.dispose();
  }
});

it('animates one gardener across two plots without returning home between them', () => {
  const f = fixture();
  try {
    f.view.sync(gardenSnapshot(), epoch);
    f.view.animate(epoch, true);
    const gardener = f.view.figures[0]!;
    for (let t = 0; t < 68000; t += 33) f.view.animate(epoch + t, true);
    expect(f.view.figures).toEqual([gardener]);
    expect(f.view.metrics.layouts[0]?.phases).toEqual(['work']);
    expect(gardener.root.position.z).toBeGreaterThan(4);
    for (let t = 68000; t < 132000; t += 33) f.view.animate(epoch + t, true);
    expect(f.view.figures).toHaveLength(0);
  } finally {
    f.dispose();
  }
});
it('reconstructs a tour at its second plot and final return after reload or LOD changes', () => {
  const f = fixture();
  try {
    f.view.sync(gardenSnapshot(), epoch + 70000);
    f.view.animate(epoch + 70000, true);
    expect(f.view.figures).toHaveLength(1);
    expect(f.view.figures[0]!.root.position.z).toBeGreaterThan(4);
    expect(f.view.metrics.layouts[0]?.phases).toEqual(['work']);
    f.view.animate(epoch + 125000, false);
    f.view.animate(epoch + 126000, true);
    f.view.animate(epoch + 126034, true);
    expect(f.view.figures).toHaveLength(1);
    expect(f.view.metrics.layouts[0]?.phases).toEqual(['inbound']);
    expect(f.view.figures[0]!.root.position.z).toBeLessThan(5);
    expect(f.view.figures[0]!.root.position.z).toBeGreaterThan(0);
  } finally {
    f.dispose();
  }
});

it('restores initial crop progress and preserves the row through short suspension and rebasing', () => {
  const f = fixture();
  try {
    const now = epoch + 35000;
    f.view.sync(gardenSnapshot(), now);
    f.view.animate(now, true);
    const expected = gardenHarvestPoint({ x: 0, z: 2 }, gardenStride(33 / 60, 60)),
      gardener = f.view.figures[0]!;
    expect(gardener.root.position.x).toBeCloseTo(expected.x, 8);
    expect(gardener.root.position.z).toBeCloseTo(expected.z, 8);
    f.view.animate(now + 10, false);
    f.view.animate(now + 1000, true);
    const resumed = gardener.root.position.clone();
    expect(Math.hypot(resumed.x - expected.x, resumed.z - expected.z)).toBeLessThan(0.05);
    f.rebase(100);
    f.view.reproject();
    f.view.animate(now + 1034, true);
    expect(Math.hypot(gardener.root.position.x + 100 - resumed.x, gardener.root.position.z - resumed.z)).toBeLessThan(
      0.05,
    );
    expect(f.view.metrics.layouts[0]?.phases).toEqual(['work']);
    expect(f.view.figures).toEqual([gardener]);
  } finally {
    f.dispose();
  }
});

function idleSnapshot(available = 120): VillageState {
  const state = snapshot();
  state.village.extractions = [];
  state.village.worksites = [];
  state.village.population = {
    total: 120,
    housingCapacity: 130,
    available,
    working: 120 - available,
    resting: 0,
    energyCounts: [],
    cohorts: [
      { id: 'idle-cohort', memberCount: available, activity: 'idle', restBuildingId: null, restingSince: null },
    ],
  };
  state.cells = [
    { cellX: 0, cellY: 0, building: { id: 'hall', type: 'town-hall', status: 'completed' } },
    { cellX: 0, cellY: 4, building: { id: 'house', type: 'dwelling', status: 'completed' } },
  ] as unknown as VillageState['cells'];
  state.travelRoutes = [
    {
      id: 'house',
      kind: 'building',
      destination: { cellX: 0, cellY: 4 },
      cells: [
        { cellX: 0, cellY: 0 },
        { cellX: 0, cellY: 1 },
        { cellX: 0, cellY: 4 },
      ],
    },
  ];
  return state;
}
it('bounds idle representatives, lets them enter houses and withdraws them when no residents remain available', () => {
  const f = fixture();
  try {
    f.view.sync(idleSnapshot(), epoch);
    f.view.animate(epoch, true);
    expect(f.view.figures).toHaveLength(8);
    let inside = false,
      walking = false;
    for (let t = 0; t < 60000; t += 33) {
      f.view.animate(epoch + t, true);
      inside ||= f.view.metrics.layouts.some((g) => g.phases.includes('inside'));
      walking ||= f.view.figures.some((p) => p.root.isEnabled());
    }
    expect(inside && walking).toBe(true);
    const old = f.view.figures;
    f.view.sync(idleSnapshot(0), epoch + 60000);
    expect(f.view.figures).toHaveLength(0);
    expect(old.every((p) => p.root.isDisposed())).toBe(true);
  } finally {
    f.dispose();
  }
});
it('preserves idle representatives through LOD and recentring and still renders the whole observed working team', () => {
  const f = fixture();
  try {
    const state = idleSnapshot();
    state.village.extractions = snapshot().village.extractions;
    f.view.sync(state, epoch + 20000);
    f.view.animate(epoch + 20000, true);
    expect(f.view.figures).toHaveLength(18);
    const figures = f.view.figures;
    f.view.animate(epoch + 21000, false);
    f.rebase(100);
    f.view.reproject();
    f.view.animate(epoch + 22000, true);
    expect(f.view.figures).toEqual(figures);
    expect(f.view.figures.every((p) => p.root.position.x < 10)).toBe(true);
    expect(f.view.metrics.layouts.find((g) => g.id === 'lot-1')?.roles).toHaveLength(10);
    f.view.sync(state, epoch + 23000);
    expect(f.view.figures).toEqual(figures);
  } finally {
    f.dispose();
  }
});

const actorOf = (figure: VillageWorkers['figures'][number]) =>
  (figure as VillageWorkers['figures'][number] & { actor: TrafficActor }).actor;
it('deploys a compact wood team from the doorway through empty waiting places and starts the shared work posts', () => {
  const physical = (p: { x: number; z: number }, r: number) =>
    [
      [0, 0],
      [-r, -r],
      [r, r],
      [-r, r],
      [r, -r],
    ].every(([dx, dz]) => {
      const x = p.x + dx!,
        z = p.z + dz!;
      return (Math.abs(x) <= 1.15 && Math.abs(z) <= 1.15) || (x >= 0.8 && Math.abs(z) <= 1.2);
    }) && Math.hypot(p.x, p.z) >= 0.42 + r * 0.3;
  const f = fixture((p, r, _feature, allowRoads) => allowRoads === true && physical(p, r));
  try {
    const state = snapshot('narrow-wood', epoch, 10),
      e = state.village.extractions[0]!;
    e.resourceCode = 'wood';
    e.cellX = 0;
    e.cellY = 0;
    e.transportMs = 2802;
    e.path = [
      { cellX: 3.75, cellY: 1.38 },
      { cellX: 3.75, cellY: 0.9375 },
      { cellX: 3.4375, cellY: 0.9375 },
      { cellX: 2.5, cellY: 0.9375 },
      { cellX: 2.5, cellY: 0 },
      { cellX: 2.5, cellY: 0.9375 },
      { cellX: 0.9375, cellY: 0.9375 },
      { cellX: 0.625, cellY: 0.9375 },
      { cellX: 0.3125, cellY: 0.9375 },
      { cellX: 0, cellY: 0.9375 },
      { cellX: 0, cellY: 0.625 },
      { cellX: 0, cellY: 0.3125 },
      { cellX: 0, cellY: 0 },
    ];
    f.view.sync(state, epoch);
    let saw = false,
      chopping = false;
    for (let t = 0; t < 50000; t += 33) {
      f.view.animate(epoch + t, true);
      saw ||= f.scene.meshes.some((m) => m.name.startsWith('saw-') && m.isEnabled());
      chopping ||= f.view.figures
        .slice(6)
        .some((p) =>
          p.root
            .getChildTransformNodes()
            .some(
              (n) =>
                n.name.endsWith('-tool') && n.isEnabled() && Math.hypot(p.root.position.x, p.root.position.z) < 1.5,
            ),
        );
    }
    expect(f.view.metrics.layouts[0]?.variant).toBe('compact');
    expect(
      saw,
      JSON.stringify(
        f.view.figures.map((p) => ({
          p: actorOf(p).position,
          path: actorOf(p).path,
          waiting: actorOf(p).waitingSince,
        })),
      ),
    ).toBe(true);
    expect(chopping).toBe(true);
    expect(f.view.figures).toHaveLength(10);
  } finally {
    f.dispose();
  }
});
it.each([false, true])(
  'uses physically free road posts only when traffic reservations prevent the wood layout (physical clearance: %s)',
  (physical) => {
    const f = fixture((_point, _radius, _feature, allowRoads) => physical && allowRoads === true);
    try {
      const state = snapshot('wood-road', epoch, 10);
      state.village.extractions[0]!.resourceCode = 'wood';
      f.view.sync(state, epoch + 20000);
      f.view.animate(epoch + 20000, true);
      expect(f.view.metrics.layouts[0]?.variant === 'blocked').toBe(!physical);
      expect(f.view.figures).toHaveLength(10);
      expect(f.scene.meshes.some((m) => m.name.startsWith('saw-') && m.isEnabled())).toBe(physical);
    } finally {
      f.dispose();
    }
  },
);
it('gets a ten-person wood team past a retraced access spur and into chopping work without changing the server route', () => {
  const f = fixture();
  try {
    const state = snapshot('wood-spur', epoch, 10),
      mission = state.village.extractions[0]!;
    mission.resourceCode = 'wood';
    mission.transportMs = 2802;
    mission.path = [
      { cellX: 0, cellY: 0 },
      { cellX: 0, cellY: -0.4425 },
      { cellX: -0.3125, cellY: -0.4425 },
      { cellX: -1.25, cellY: -0.4425 },
      { cellX: -1.25, cellY: -1.38 },
      { cellX: -1.25, cellY: -0.4425 },
      { cellX: -2.8125, cellY: -0.4425 },
      { cellX: -3.125, cellY: -0.4425 },
      { cellX: -3.4375, cellY: -0.4425 },
      { cellX: -3.75, cellY: -0.4425 },
      { cellX: -3.75, cellY: -0.755 },
      { cellX: -3.75, cellY: -1.0675 },
      { cellX: -3.75, cellY: -1.38 },
    ];
    mission.cellX = -3.75;
    mission.cellY = -1.38;
    const before = JSON.stringify(mission);
    f.view.sync(state, epoch);
    let separation = Infinity;
    for (let t = 0; t < 40000; t += 33) {
      f.view.animate(epoch + t, true);
      const visible = f.view.figures.filter((p) => p.root.isEnabled());
      for (let i = 0; i < visible.length; i++)
        for (let j = i + 1; j < visible.length; j++)
          separation = Math.min(
            separation,
            Math.hypot(
              visible[i]!.root.position.x - visible[j]!.root.position.x,
              visible[i]!.root.position.z - visible[j]!.root.position.z,
            ),
          );
    }
    expect(f.view.figures).toHaveLength(10);
    expect(
      f.view.metrics.layouts[0]?.phases.every((p) => p === 'work'),
      JSON.stringify({
        layout: f.view.metrics.layouts[0],
        actors: f.view.figures.map((p) => ({
          distance: actorOf(p).distance,
          position: actorOf(p).position,
          done: actorOf(p).done,
        })),
      }),
    ).toBe(true);
    expect(f.view.figures.every((p) => Math.hypot(p.root.position.x, p.root.position.z) > 1)).toBe(true);
    expect(f.scene.meshes.some((m) => m.name.startsWith('saw-') && m.isEnabled())).toBe(true);
    expect(separation).toBeGreaterThan(0.43);
    expect(JSON.stringify(mission)).toBe(before);
  } finally {
    f.dispose();
  }
});
it('keeps a valid actor and pose through ordinary sync, terrain reprojection and a two second frame stall', () => {
  const f = fixture();
  try {
    f.view.sync(snapshot('one', epoch, 1), epoch);
    for (let t = 0; t < 2000; t += 16) f.view.animate(epoch + t, true);
    const figure = f.view.figures[0]!,
      a = actorOf(figure),
      position = figure.root.position.clone(),
      distance = a.distance;
    f.view.sync(snapshot('one', epoch, 1), epoch + 2000);
    f.view.reproject();
    expect(f.view.figures[0]).toBe(figure);
    expect(a.distance).toBe(distance);
    expect(figure.root.position.equals(position)).toBe(true);
    f.view.animate(epoch + 4000, true);
    expect(figure.root.isEnabled()).toBe(true);
    expect(figure.root.position.subtract(position).length()).toBeLessThan(0.2);
  } finally {
    f.dispose();
  }
});
it('does not reconstruct an active waiting member or its moving colleague after eight seconds', () => {
  const f = fixture();
  try {
    f.view.sync(snapshot('pair', epoch, 2), epoch);
    for (let t = 0; t < 1500; t += 16) f.view.animate(epoch + t, true);
    const figures = f.view.figures,
      a = actorOf(figures[1]!);
    a.speed = 0;
    a.waitingSince = epoch - 9000;
    const distance = a.distance;
    for (let t = 1500; t < 2500; t += 16) f.view.animate(epoch + t, true);
    expect(a.distance).toBe(distance);
    expect(figures[1]!.root.isEnabled()).toBe(true);
    expect(figures[1]!.root.getChildMeshes()[0]!.visibility).toBeGreaterThan(0.95);
    expect(actorOf(figures[0]!).distance).toBeGreaterThan(distance);
  } finally {
    f.dispose();
  }
});
it('leaves the actually reached door after a delayed idle arrival and keeps its info indoors', () => {
  const f = fixture();
  try {
    const key = 'world:village:idle:idle-cohort:0',
      state = idleSnapshot(1);
    // Find an initial walking phase without coupling the assertion to the seed.
    let now = epoch;
    for (; now < epoch + 120000; now += 1000) {
      f.view.sync(state, now);
      f.view.animate(now, true);
      if (f.view.metrics.layouts[0]?.phases[0] === 'outbound') break;
      f.view.dispose();
    }
    const figure = f.view.figures[0]!,
      a = actorOf(figure);
    a.speed = 0;
    for (let t = 33; t < 15000; t += 33) f.view.animate(now + t, true);
    a.distance = a.path.reduce(
      (n, p, i) => (i ? n + Math.hypot(p.x - a.path[i - 1]!.x, p.z - a.path[i - 1]!.z) : 0),
      0,
    );
    a.position = { ...a.path.at(-1)! };
    a.done = true;
    f.view.animate(now + 15033, true);
    expect(f.view.metrics.layouts[0]?.phases[0]).toBe('inside');
    expect(f.view.representativeInfo(key + ':0')).not.toBeNull();
    const door = { ...a.position };
    for (let t = 15066; t < 55000; t += 33) {
      f.view.animate(now + t, true);
      if (f.view.metrics.layouts[0]?.phases[0] === 'outbound') {
        expect(Math.hypot(a.position.x - door.x, a.position.z - door.z)).toBeLessThan(0.05);
        return;
      }
    }
    throw new Error('No departure after the indoor dwell');
  } finally {
    f.dispose();
  }
});

it('holds an unavailable ground position and resumes there when height data returns', () => {
  const f = fixture();
  try {
    f.view.sync(snapshot('one', epoch, 1), epoch);
    for (let t = 0; t < 2000; t += 16) f.view.animate(epoch + t, true);
    const figure = f.view.figures[0]!,
      a = actorOf(figure),
      position = { ...a.position },
      distance = a.distance;
    f.view.selectRepresentative('one:0');
    f.setGround(null);
    for (let t = 2000; t < 5000; t += 16) f.view.animate(epoch + t, true);
    expect(figure.root.isEnabled()).toBe(false);
    expect(a.distance).toBe(distance);
    expect(a.position).toEqual(position);
    expect(f.view.representativeInfo('one:0')?.presence).toBe('ground-unavailable');
    expect(f.view.selectedRepresentative).toBe('one:0');
    f.setGround(2);
    f.view.reproject();
    f.view.animate(epoch + 5016, true);
    expect(figure.root.isEnabled()).toBe(true);
    expect(figure.root.position.y).toBeCloseTo(2.215);
    expect(Math.hypot(a.position.x - position.x, a.position.z - position.z)).toBeLessThan(0.05);
  } finally {
    f.dispose();
  }
});
it('invalidates cohort replacement without silently selecting the equivalent visual index', () => {
  const f = fixture();
  try {
    const state = idleSnapshot(1);
    f.view.sync(state, epoch);
    f.view.animate(epoch, true);
    const id = 'world:village:idle:idle-cohort:0:0';
    f.view.selectRepresentative(id);
    expect(f.view.selectedRepresentative).toBe(id);
    const next = idleSnapshot(1);
    next.village.population!.cohorts![0]!.id = 'split-cohort';
    f.view.sync(next, epoch + 100);
    expect(f.view.selectedRepresentative).toBeNull();
    expect(f.view.representativeInfo(id)).toBeNull();
    expect(f.view.representativeInfo('world:village:idle:split-cohort:0:0')?.cohortId).toBe('split-cohort');
  } finally {
    f.dispose();
  }
});
it('cancels an obsolete-tail fade if the lot is current again and bounds a necessary retirement', () => {
  for (const cancel of [true, false]) {
    const f = fixture();
    try {
      const now = epoch + 87000;
      f.view.sync(snapshot('old', epoch, 2), now);
      f.view.animate(now, true);
      const figures = f.view.figures;
      for (const figure of figures) {
        const a = actorOf(figure);
        a.speed = 0;
        a.distance = 2;
        a.position = sampleWorkerPath(a.path, 2);
        a.visible = true;
      }
      f.view.sync(snapshot('next', epoch + 80000, 2), now);
      for (let t = 33; t <= 1200; t += 33) f.view.animate(now + t, true);
      if (cancel) f.view.sync(snapshot('old', epoch, 2), now + 1200);
      for (let t = 1233; t < 1600; t += 33) f.view.animate(now + t, true);
      if (cancel) {
        expect(f.view.figures).toEqual(figures);
        expect(figures[0]!.root.isEnabled()).toBe(true);
        expect(figures[0]!.root.getChildMeshes()[0]!.visibility).toBeGreaterThan(0.95);
      } else {
        expect(figures.every((p) => p.root.isDisposed())).toBe(true);
        expect(f.view.metrics.layouts[0]?.id).toBe('next');
        expect(f.view.figures).toHaveLength(2);
      }
    } finally {
      f.dispose();
    }
  }
});
it('defers a changed leisure itinerary until the reached door without moving on sync', () => {
  const f = fixture();
  try {
    const state = idleSnapshot(1);
    f.view.sync(state, epoch);
    f.view.animate(epoch, true);
    const figure = f.view.figures[0]!,
      a = actorOf(figure),
      position = { ...a.position },
      path = a.path;
    const next = idleSnapshot(1);
    next.travelRoutes[0]!.cells = [
      { cellX: 0, cellY: 0 },
      { cellX: 0, cellY: 1 },
      { cellX: 2, cellY: 1 },
      { cellX: 2, cellY: 4 },
    ];
    next.cells[1]!.cellX = 2;
    next.travelRoutes[0]!.destination.cellX = 2;
    f.view.sync(next, epoch + 100);
    expect(f.view.figures[0]).toBe(figure);
    expect(a.position).toEqual(position);
    expect(a.path).toBe(path);
  } finally {
    f.dispose();
  }
});

// Recette of 29 December 2026: the walkers of a village share the points of their walks. Moved once
// per walker at each origin shift, the next door of eight walkers stood 560 m away: each looked for a
// way there every second, tens of thousands of room tests a frame.
it.each(['the walks they walk', 'the walks of a later publication'])(
  'moves the walks leisure walkers share once per origin shift: %s',
  (walks) => {
    const free = vi.fn(() => true);
    let geometry = 'ground-1';
    const f = fixture(free, { leisureVersion: () => geometry });
    try {
      f.view.sync(idleSnapshot(), epoch);
      f.view.animate(epoch, true);
      expect(f.view.figures).toHaveLength(8);
      if (walks === 'the walks of a later publication') {
        geometry = 'ground-2';
        f.view.sync(idleSnapshot(), epoch + 500);
      }
      f.view.animate(epoch + 1000, true);
      f.rebase(80);
      free.mockClear();
      let left = 0,
        furthest = 0;
      const outside = f.view.figures.map((figure) => actorOf(figure).visible);
      // Long enough for every walker to walk a leg, stay indoors and leave by the next one.
      for (let t = 1033; t < 90_000; t += 33) {
        f.view.animate(epoch + t, true);
        f.view.figures.forEach((figure, i) => {
          const a = actorOf(figure);
          if (!a.visible) return;
          if (!outside[i]) left++;
          furthest = Math.max(furthest, Math.abs(a.position.x + 80), Math.abs(a.position.z - 2) - 2);
        });
        f.view.figures.forEach((figure, i) => (outside[i] = actorOf(figure).visible));
      }
      // Every walker left a door after the shift, and none of them left the village street.
      expect(left).toBeGreaterThanOrEqual(8);
      expect(furthest).toBeLessThan(1.5);
      expect(free.mock.calls.length).toBeLessThan(50);
    } finally {
      f.dispose();
    }
  },
);
it('reads the legs of the walks by their ends when the origin moves, not point by point for each walker', () => {
  // Hot path (AGENTS.md, ticket 35): each walker holds a leg to every home, made of the points of
  // two visits. Read point by point, eight walkers cost 50 000 points for 9 000 to move at each
  // chunk border of a village of 700 (browser, 29 December 2026).
  const f = fixture();
  try {
    const state = idleSnapshot(),
      homes = Array.from({ length: 40 }, (_, i) => ({ cellX: i % 2 ? 3 : -3, cellY: 4 + i * 2 }));
    state.cells = [
      state.cells[0]!,
      ...homes.map((c, i) => ({ ...c, building: { id: `house-${i}`, type: 'dwelling', status: 'completed' } })),
    ] as unknown as VillageState['cells'];
    state.travelRoutes = homes.map((c, i) => ({
      id: `house-${i}`,
      kind: 'building',
      destination: c,
      cells: [...Array.from({ length: c.cellY + 1 }, (_, cellY) => ({ cellX: 0, cellY })), c],
    })) as unknown as VillageState['travelRoutes'];
    f.view.sync(state, epoch);
    f.view.animate(epoch, true);
    expect(f.view.figures).toHaveLength(8);
    const before = f.view.figures.map((figure) => ({ ...actorOf(figure).position }));
    const add = vi.spyOn(Set.prototype, 'add'),
      reads = new Map<unknown, number>();
    f.view.shift(80, 0);
    for (const set of add.mock.contexts) reads.set(set, (reads.get(set) ?? 0) + 1);
    add.mockRestore();
    const [moved, read] = [...reads].sort((a, b) => b[1] - a[1])[0] as [Set<unknown>, number];
    expect(moved.size, 'the points of forty spokes, out and back').toBeGreaterThan(1500);
    expect(read, `${read} points read for ${moved.size} moved`).toBeLessThan(moved.size * 1.5);
    f.view.figures.forEach((figure, i) => expect(actorOf(figure).position.x).toBeCloseTo(before[i]!.x - 80, 6));
  } finally {
    f.dispose();
  }
});
it('leaves by a door it finds no way to at once, and never looks for that way again', () => {
  // The street between the door reached and the changed door is closed: no connector crosses it.
  const free = vi.fn((p: WorkerPoint) => !(p.x > 0.5 && p.x < 1.5));
  const f = fixture(free);
  try {
    const state = idleSnapshot(1);
    let now = epoch;
    for (; now < epoch + 120000; now += 1000) {
      f.view.sync(state, now);
      f.view.animate(now, true);
      if (f.view.metrics.layouts[0]?.phases[0] === 'outbound') break;
      f.view.dispose();
    }
    const a = actorOf(f.view.figures[0]!),
      reached = a.path.at(-1)!;
    a.distance = a.path.reduce(
      (n, p, i) => (i ? n + Math.hypot(p.x - a.path[i - 1]!.x, p.z - a.path[i - 1]!.z) : 0),
      0,
    );
    a.position = { x: reached.x, z: reached.z };
    a.done = true;
    f.view.animate(now + 33, true);
    expect(f.view.metrics.layouts[0]?.phases[0]).toBe('inside');
    // Both doors move two cells east while the walker is indoors.
    const next = idleSnapshot(1);
    for (const cell of next.cells) cell.cellX = 2;
    next.travelRoutes[0]!.destination.cellX = 2;
    next.travelRoutes[0]!.cells = next.travelRoutes[0]!.cells.map((c) => ({ ...c, cellX: 2 }));
    f.view.sync(next, now + 66);
    free.mockClear();
    let leftAt: number | null = null,
      searched = 0;
    for (let t = 99; t < 120_000; t += 33) {
      f.view.animate(now + t, true);
      if (leftAt === null && f.view.metrics.layouts[0]?.phases[0] === 'outbound') {
        leftAt = t;
        searched = free.mock.calls.length;
        expect(Math.abs(a.position.x - 2)).toBeLessThan(0.5);
      }
    }
    // It left as soon as its stay indoors ended (30 s at most), after one bounded search.
    expect(leftAt).not.toBeNull();
    expect(leftAt!).toBeLessThan(31_000);
    expect(searched).toBeGreaterThan(0);
    expect(searched).toBeLessThan(400);
    expect(free.mock.calls.length).toBeLessThan(searched + 400);
  } finally {
    f.dispose();
  }
});

it('reconnects a changed survey route from the current actor through a shared road junction', () => {
  const f = fixture();
  try {
    const state = snapshot();
    state.village.extractions = [];
    state.village.worksites = [];
    state.world.widthCells = 2048;
    state.world.heightCells = 1024;
    const path = [
      { cellX: 0, cellY: 0 },
      { cellX: 0, cellY: 1 },
      { cellX: 0, cellY: 3 },
      { cellX: 0, cellY: 8 },
    ];
    state.science = {
      activities: [
        {
          id: 'survey',
          villageId: 'village',
          kind: 'survey',
          path: [...path, ...path.slice().reverse()],
          startedAt: new Date(epoch).toISOString(),
          completesAt: new Date(epoch + 80000).toISOString(),
        },
      ],
    } as unknown as NonNullable<VillageState['science']>;
    f.view.sync(state, epoch);
    for (let t = 0; t < 2000; t += 16) f.view.animate(epoch + t, true);
    const figure = f.view.figures[0]!,
      a = actorOf(figure),
      position = { ...a.position };
    const next = structuredClone(state),
      changed = [
        { cellX: 0, cellY: 0 },
        { cellX: 0, cellY: 1 },
        { cellX: 0, cellY: 3 },
        { cellX: 4, cellY: 3 },
      ];
    next.science!.activities[0]!.path = [...changed, ...changed.slice().reverse()];
    f.view.sync(next, epoch + 2000);
    expect(a.position).toEqual(position);
    expect(a.path[0]).toEqual(position);
    expect(a.path).toContainEqual(expect.objectContaining({ x: 0, z: 3 }));
    expect(a.path.at(-1)).toEqual(expect.objectContaining({ x: 4, z: 3 }));
    let before = figure.root.position.clone();
    for (let t = 2000; t < 14000; t += 16) {
      f.view.animate(epoch + t, true);
      expect(figure.root.position.subtract(before).length()).toBeLessThan(0.1);
      before = figure.root.position.clone();
    }
    expect(f.view.metrics.layouts[0]?.phases).toEqual(['work']);
  } finally {
    f.dispose();
  }
});

it('installs both actual teammates without a working post blocking the shared route endpoint', () => {
  const f = fixture();
  try {
    f.view.sync(snapshot('pair', epoch, 2), epoch);
    for (let t = 0; t < 20000; t += 16) f.view.animate(epoch + t, true);
    expect(f.view.metrics.layouts[0]?.phases).toEqual(['work', 'work']);
    const [a, b] = f.view.figures;
    expect(a!.root.isEnabled() && b!.root.isEnabled()).toBe(true);
    expect(a!.root.position.subtract(b!.root.position).length()).toBeGreaterThan(0.43);
  } finally {
    f.dispose();
  }
});

it('keeps a gardener on its row across missing ground instead of advancing its absolute work clock', () => {
  const f = fixture();
  try {
    f.view.sync(gardenSnapshot(), epoch + 35000);
    f.view.animate(epoch + 35000, true);
    const figure = f.view.figures[0]!,
      a = actorOf(figure),
      position = { ...a.position };
    f.setGround(null);
    for (let t = 33; t < 10000; t += 33) f.view.animate(epoch + 35000 + t, true);
    expect(a.position).toEqual(position);
    f.setGround(0);
    f.view.animate(epoch + 45000, true);
    expect(Math.hypot(a.position.x - position.x, a.position.z - position.z)).toBeLessThan(0.05);
  } finally {
    f.dispose();
  }
});

it('starts figures created behind a long loading screen at their current phase', () => {
  for (const [shownAfter, phase] of [
    [18_000, 'outbound'],
    [38_000, 'work'],
  ] as const) {
    const f = fixture();
    try {
      f.view.sync(snapshot('lot-1', epoch, 1), epoch + 2000);
      f.view.animate(epoch + 2000 + shownAfter, true);
      expect(f.view.metrics.layouts[0]?.phases).toEqual([phase]);
    } finally {
      f.dispose();
    }
  }
});

it('reaches both work posts after the actual corner even if the leader occupies the end gate first', () => {
  const f = fixture();
  try {
    const state = snapshot('pair', epoch, 2),
      m = state.village.extractions[0]!;
    m.cellX = 3;
    m.cellY = 6;
    m.path = [
      { cellX: 0, cellY: 0 },
      { cellX: 1, cellY: 0 },
      { cellX: 3, cellY: 0 },
      { cellX: 3, cellY: 6 },
    ];
    m.transportMs = 14000;
    f.view.sync(state, epoch);
    for (let t = 0; t < 25000; t += 16) f.view.animate(epoch + t, true);
    expect(f.view.metrics.layouts[0]?.phases).toEqual(['work', 'work']);
    expect(f.view.figures.every((f) => f.root.isEnabled())).toBe(true);
  } finally {
    f.dispose();
  }
});
it('recomputes a home itinerary only when its cell, the routes or the scene geometry change', () => {
  let geometry = 'g1';
  const leisurePath = vi.fn((_id: string, p: TravelCell[], lane?: DoorLane) => {
    void lane;
    return p.map((c) => new Vector3(c.cellX, 0, c.cellY));
  });
  const f = fixture(() => true, { leisurePath, leisureVersion: () => geometry });
  try {
    const state = idleSnapshot();
    f.view.sync(state, epoch);
    // Each home costs two spokes: walked out of the hall and walked back in.
    expect(leisurePath).toHaveBeenCalledTimes(4);
    expect(leisurePath.mock.calls.map((c) => c[2])).toEqual(['out', 'in', 'out', 'in']);
    // A harvest or any unrelated update keeps the home cells and the routes.
    f.view.sync({ ...state, village: { ...state.village } }, epoch + 1000);
    expect(leisurePath).toHaveBeenCalledTimes(4);
    const house = { ...state.cells[1]!, building: { ...state.cells[1]!.building! } };
    f.view.sync({ ...state, cells: [state.cells[0]!, house] }, epoch + 2000);
    expect(leisurePath).toHaveBeenCalledTimes(6);
    expect(leisurePath.mock.calls.slice(4).map((c) => c[0])).toEqual(['house', 'house']);
    geometry = 'g2';
    f.view.sync({ ...state, cells: [state.cells[0]!, house] }, epoch + 3000);
    expect(leisurePath).toHaveBeenCalledTimes(10);
    f.view.sync({ ...state, cells: [state.cells[0]!, house], travelRoutes: [...state.travelRoutes] }, epoch + 4000);
    expect(leisurePath).toHaveBeenCalledTimes(14);
  } finally {
    f.dispose();
  }
});
it('keeps home itineraries through the scene projection of each published state', () => {
  // The scene hands the workers its own copies of the cells, projected into
  // its local frame at every state update. Copying every cell each time
  // defeated the cache above: every V2 publication recomputed both spokes of
  // every home (Bressuire, 30 October: 59 homes, 118 calls, 60 to 320 ms).
  const leisurePath = vi.fn((_id: string, p: TravelCell[], lane?: DoorLane) => {
    void lane;
    return p.map((c) => new Vector3(c.cellX, 0, c.cellY));
  });
  const f = fixture(() => true, { leisurePath, leisureVersion: () => 'ground-1' });
  const projection = new ProjectedCells<VillageState['cells'][number]>();
  const project = (state: VillageState, frame = 'frame-1', shift = 0) => ({
    ...state,
    cells: projection.project(state.cells, frame, (cell) => ({ x: (cell.cellX - shift) * 2.5, z: cell.cellY * 2.5 })),
  });
  try {
    const state = idleSnapshot();
    f.view.sync(project(state), epoch);
    expect(leisurePath).toHaveBeenCalledTimes(4);
    // Publications that keep the home cells (a road cell, a stock change):
    // the reconciled state keeps their objects, the projection its copies.
    for (let i = 1; i <= 5; i++) f.view.sync(project({ ...state, village: { ...state.village } }), epoch + i * 1000);
    expect(leisurePath).toHaveBeenCalledTimes(4);
    // A changed home recomputes its own spokes only.
    const house = { ...state.cells[1]!, building: { ...state.cells[1]!.building! } };
    const changed = { ...state, cells: [state.cells[0]!, house] };
    f.view.sync(project(changed), epoch + 6000);
    expect(leisurePath).toHaveBeenCalledTimes(6);
    expect(leisurePath.mock.calls.slice(4).map((c) => c[0])).toEqual(['house', 'house']);
    // A rebased local frame moves every copy.
    const rebased = project(changed, 'frame-2', 8);
    expect(rebased.cells.map((c) => c.x)).toEqual([-20, -20]);
    expect(project(changed, 'frame-2', 8).cells).toEqual(rebased.cells);
    expect(project(changed, 'frame-2', 8).cells[1]).toBe(rebased.cells[1]);
  } finally {
    f.dispose();
  }
});

// Desire paths (T3c, docs/SPEC-REFONTE-TRAJETS-2026-11-10.md §17): the hall at (0, 0), the house at (0, 4),
// four edges south along column 0 when the house is connected.
function desireIdleSnapshot(connected = true): VillageState {
  const state = idleSnapshot();
  state.world = { id: 'world', widthCells: 64, heightCells: 64 } as VillageState['world'];
  state.pathSource = 'desire';
  state.travelRoutes = connected
    ? desireRoutes(
        Array.from({ length: 4 }, (_, cellY) => ({ cellX: 0, cellY, east: false, south: true })),
        state.world,
      )
    : [];
  return state;
}
const cellsOf = (path: TravelCell[]) => path.map((c) => `${c.cellX}:${c.cellY}`);
it('walks the leisure of a village over its desire paths, and no hook of the walk runs again frame after frame', () => {
  // Hot path (AGENTS.md, Performance): every hook the walk uses is bounded per frame. After the
  // state is synced, nothing derives a path, a width or a leisure walk again over 60 s of frames.
  const calls = { leisure: 0, width: 0, path: 0, localPath: 0, free: 0 };
  const walked: string[][] = [];
  const f = fixture(() => (calls.free++, true), {
    leisurePath: (_id, p) => (calls.leisure++, walked.push(cellsOf(p)), p.map((c) => new Vector3(c.cellX, 0, c.cellY))),
    width: () => (calls.width++, 0.8),
    path: (p) => (calls.path++, p.map((c) => new Vector3(c.cellX, 0, c.cellY))),
    localPath: (p) => (calls.localPath++, p.map((c) => new Vector3(c.cellX, 0, c.cellY))),
    leisureVersion: () => 'ground-1',
  });
  try {
    f.view.sync(desireIdleSnapshot(), epoch);
    f.view.animate(epoch, true);
    // Each home costs two spokes: the hall's, and the house's along the four edges.
    expect(calls.leisure).toBe(4);
    expect(walked).toContainEqual(['0:0', '0:1', '0:2', '0:3', '0:4']);
    expect(f.view.figures).toHaveLength(8);
    const afterSync = { ...calls };
    let inside = false,
      walking = false;
    for (let t = 33; t < 60_000; t += 33) {
      f.view.animate(epoch + t, true);
      inside ||= f.view.metrics.layouts.some((g) => g.phases.includes('inside'));
      walking ||= f.view.figures.some((p) => p.root.isEnabled());
    }
    expect(inside && walking).toBe(true);
    expect(calls).toEqual(afterSync);
  } finally {
    f.dispose();
  }
});
it('rebuilds the traffic graph of leisure walkers from the leg they walk, not from their whole tour', () => {
  // Hot path (AGENTS.md): the graph is rebuilt at each door a walker reaches. With every leg of
  // every tour, a rebuild grew with the number of homes (15 November, desire paths on Bressuire).
  const rebuild = vi.spyOn(WorkerTraffic.prototype, 'rebuild');
  const f = fixture(() => true, {
    leisurePath: (_id, p) => p.map((c) => new Vector3(c.cellX, 0, c.cellY)),
    leisureVersion: () => 'ground-1',
  });
  try {
    f.view.sync(desireIdleSnapshot(), epoch);
    for (let t = 0; t < 60_000; t += 33) f.view.animate(epoch + t, true);
    const walkers = f.view.metrics.layouts.length;
    expect(walkers).toBeGreaterThan(0);
    expect(rebuild).toHaveBeenCalled();
    // One leg per walker; a tour of this village has two.
    for (const [paths] of rebuild.mock.calls) expect(paths.length).toBeLessThanOrEqual(walkers);
  } finally {
    rebuild.mockRestore();
    f.dispose();
  }
});
it('steps no traffic while the villagers are not animated (behind the loading cover)', () => {
  // Hot path (AGENTS.md): about 300 ms between loading frames made every frame catch up four
  // traffic steps of walkers no one saw (15 November, desire paths on Bressuire).
  const step = vi.spyOn(WorkerTraffic.prototype, 'step');
  const f = fixture(() => true, {
    leisurePath: (_id, p) => p.map((c) => new Vector3(c.cellX, 0, c.cellY)),
    leisureVersion: () => 'ground-1',
  });
  try {
    f.view.sync(desireIdleSnapshot(), epoch);
    for (let t = 0; t < 15_000; t += 300) f.view.animate(epoch + t, false);
    expect(step).not.toHaveBeenCalled();
    // The first visible frame starts them; then one step per 33 ms frame.
    for (let t = 15_000; t < 16_000; t += 33) f.view.animate(epoch + t, true);
    expect(f.view.metrics.layouts.length).toBeGreaterThan(0);
    expect(step.mock.calls.length).toBeGreaterThan(0);
    expect(step.mock.calls.length).toBeLessThanOrEqual(31);
  } finally {
    step.mockRestore();
    f.dispose();
  }
});
it('stops catching up traffic steps on a slow frame once its simulation budget is spent', () => {
  // Hot path (AGENTS.md): frames 300 ms apart caught up four steps each (15 November).
  const run = (stepBudgetMs?: number) => {
    const step = vi.spyOn(WorkerTraffic.prototype, 'step');
    let tick = 0;
    const f = fixture(() => true, {
      leisurePath: (_id, p) => p.map((c) => new Vector3(c.cellX, 0, c.cellY)),
      leisureVersion: () => 'ground-1',
      // Every step "costs" 2 ms on this clock.
      clock: () => (tick += 2),
      ...(stepBudgetMs === undefined ? {} : { stepBudgetMs }),
    });
    try {
      f.view.sync(desireIdleSnapshot(), epoch);
      for (let t = 0; t <= 3_000; t += 300) f.view.animate(epoch + t, true);
      return step.mock.calls.length;
    } finally {
      step.mockRestore();
      f.dispose();
    }
  };
  // Ten slow frames after the first one: four steps each without a budget, one with it.
  expect(run()).toBeGreaterThanOrEqual(36);
  expect(run(1.5)).toBe(10);
});
it('makes no leisure walk to a home no path leads to', () => {
  const leisurePath = vi.fn((_id: string, p: TravelCell[], lane?: DoorLane) => {
    void lane;
    return p.map((c) => new Vector3(c.cellX, 0, c.cellY));
  });
  const f = fixture(() => true, { leisurePath, leisureVersion: () => 'ground-1' });
  try {
    f.view.sync(desireIdleSnapshot(false), epoch);
    // The hall's own spokes, and nothing for the house.
    expect(leisurePath.mock.calls.map((c) => c[0])).toEqual(['hall', 'hall']);
    // A path laid later reaches it: the next state gives it its walk.
    f.view.sync(desireIdleSnapshot(), epoch + 1000);
    expect(leisurePath.mock.calls.map((c) => c[0])).toEqual(['hall', 'hall', 'hall', 'hall', 'house', 'house']);
  } finally {
    f.dispose();
  }
});
it('walks the diagonal desire paths (R2b), and derives nothing again frame after frame', () => {
  const calls = { leisure: 0, width: 0, path: 0, localPath: 0, free: 0 };
  const walked: string[][] = [];
  const f = fixture(() => (calls.free++, true), {
    leisurePath: (_id, p) => (calls.leisure++, walked.push(cellsOf(p)), p.map((c) => new Vector3(c.cellX, 0, c.cellY))),
    width: () => (calls.width++, 0.8),
    path: (p) => (calls.path++, p.map((c) => new Vector3(c.cellX, 0, c.cellY))),
    localPath: (p) => (calls.localPath++, p.map((c) => new Vector3(c.cellX, 0, c.cellY))),
    leisureVersion: () => 'ground-1',
  });
  // The house at (0, 4) reached only by diagonals: from the hall (0, 0) south-east, then back
  // south-west, twice.
  const zigzag = desireIdleSnapshot(false);
  zigzag.travelRoutes = desireRoutes(
    [
      { cellX: 0, cellY: 0, east: false, south: false, southEast: true },
      { cellX: 1, cellY: 1, east: false, south: false, southWest: true },
      { cellX: 0, cellY: 2, east: false, south: false, southEast: true },
      { cellX: 1, cellY: 3, east: false, south: false, southWest: true },
    ],
    zigzag.world,
  );
  expect(zigzag.travelRoutes.every((r) => /:south-(east|west)$/.test(r.id))).toBe(true);
  try {
    f.view.sync(zigzag, epoch);
    f.view.animate(epoch, true);
    expect(walked).toContainEqual(['0:0', '1:1', '0:2', '1:3', '0:4']);
    const afterSync = { ...calls };
    for (let t = 33; t < 60_000; t += 33) f.view.animate(epoch + t, true);
    // Hot path (AGENTS.md, Performance): no leisure search, path, width or free test per frame.
    expect(calls).toEqual(afterSync);
  } finally {
    f.dispose();
  }
});
it('searches its desire paths again only when the paths, the road cells or the layout of the buildings change', () => {
  const leisurePath = vi.fn((_id: string, p: TravelCell[], lane?: DoorLane) => {
    void lane;
    return p.map((c) => new Vector3(c.cellX, 0, c.cellY));
  });
  const f = fixture(() => true, { leisurePath, leisureVersion: () => 'ground-1' });
  try {
    const state = desireIdleSnapshot();
    f.view.sync(state, epoch);
    expect(leisurePath).toHaveBeenCalledTimes(4);
    // A stock or a clock moves: the village object, not what the walks follow.
    for (let i = 1; i <= 5; i++) f.view.sync({ ...state, village: { ...state.village } }, epoch + i * 1000);
    expect(leisurePath).toHaveBeenCalledTimes(4);
    // A road cell laid: the graph changes, every walk is made again.
    const roadCells = [{ id: '9,9', cellX: 9, cellY: 9 }] as unknown as NonNullable<VillageState['roadCells']>;
    f.view.sync({ ...state, roadCells }, epoch + 6000);
    expect(leisurePath).toHaveBeenCalledTimes(8);
    f.view.sync({ ...state, roadCells }, epoch + 7000);
    expect(leisurePath).toHaveBeenCalledTimes(8);
    // A desire delta: another list of segments.
    const travelRoutes = [...state.travelRoutes];
    f.view.sync({ ...state, roadCells, travelRoutes }, epoch + 8000);
    expect(leisurePath).toHaveBeenCalledTimes(12);
    // The same buildings in the same places (a new copy of a cell): its own spokes only.
    const copy = { ...state.cells[1]!, building: { ...state.cells[1]!.building! } };
    f.view.sync({ ...state, roadCells, travelRoutes, cells: [state.cells[0]!, copy] }, epoch + 9000);
    expect(leisurePath).toHaveBeenCalledTimes(14);
    expect(leisurePath.mock.calls.slice(12).map((c) => c[0])).toEqual(['house', 'house']);
    // A house moved: the layout changed, the graph is searched again and every walk made again.
    const moved = { ...copy, cellY: 5 };
    f.view.sync({ ...state, roadCells, travelRoutes, cells: [state.cells[0]!, moved] }, epoch + 10_000);
    expect(leisurePath).toHaveBeenCalledTimes(18);
  } finally {
    f.dispose();
  }
});
it('keeps the leisure walks of the network, unchanged, while the paths come from the server', () => {
  // The default (flag 1): the route of the network to the house is the walk, desire cells or not.
  const walked: string[][] = [];
  const leisurePath = vi.fn((_id: string, p: TravelCell[], lane?: DoorLane) => {
    void lane;
    walked.push(cellsOf(p));
    return p.map((c) => new Vector3(c.cellX, 0, c.cellY));
  });
  for (const source of [undefined, 'routes' as const]) {
    walked.length = 0;
    const f = fixture(() => true, { leisurePath, leisureVersion: () => 'ground-1' });
    try {
      const state = idleSnapshot();
      if (source) state.pathSource = source;
      f.view.sync(state, epoch);
      expect(walked).toContainEqual(['0:0', '0:1', '0:4']);
    } finally {
      f.dispose();
    }
  }
});
/**
 * A narrow forest track ending at a tree, with small waiting pockets on both
 * sides of the road before the trunk: only the compact layout fits, the road
 * itself is free to walk, and the work posts sit around the trunk.
 */
function gladeTeam(completesAfterMs: number) {
  const inside = (x: number, z: number, roads: boolean) =>
    (x >= -1.7 && x <= 1.4 && Math.abs(z) <= 1.3) ||
    (x >= 1.2 && x <= 4.4 && Math.abs(z) >= 0.6 && Math.abs(z) <= 2.8) ||
    (roads && x >= 0.8 && Math.abs(z) <= 0.6);
  const f = fixture(
    (p, r, _feature, allowRoads) =>
      [
        [0, 0],
        [-r, -r],
        [r, r],
        [-r, r],
        [r, -r],
      ].every(([dx, dz]) => inside(p.x + dx!, p.z + dz!, allowRoads === true)) &&
      Math.hypot(p.x, p.z) >= 0.42 + r * 0.3,
  );
  const state = snapshot('glade-wood', epoch, 10),
    e = state.village.extractions[0]!;
  e.resourceCode = 'wood';
  e.cellX = 0;
  e.cellY = 0;
  e.transportMs = 17302;
  e.completesAt = new Date(epoch + completesAfterMs).toISOString();
  e.path = [
    { cellX: 14, cellY: 0 },
    { cellX: 3.75, cellY: 0 },
    { cellX: 1.5, cellY: 0 },
    { cellX: 0, cellY: 0 },
  ];
  return {
    f,
    state,
    transportMs: e.transportMs,
    returnAt: completesAfterMs - e.transportMs,
    completesAt: completesAfterMs,
  };
}
/** Walk the clock and record, per person, what the mission showed. */
function observeTeam(f: ReturnType<typeof fixture>, untilMs: number, returnAt: number) {
  const seenAt: number[] = [],
    workedAt: number[] = [],
    lateWork: number[] = [],
    loadedWithoutWork: number[] = [],
    outboundAfterReturn: number[] = [];
  let variant: string | undefined,
    allDone = -1;
  for (let t = 0; t <= untilMs; t += 33) {
    f.view.animate(epoch + t, true);
    const layout = f.view.metrics.layouts[0];
    variant ??= layout?.variant;
    if (!layout) {
      allDone = allDone < 0 ? t : allDone;
      break;
    }
    f.view.figures.forEach((p, i) => {
      const phase = layout.phases[i];
      if (seenAt[i] === undefined && p.root.isEnabled()) seenAt[i] = t;
      if (phase === 'work') {
        if (workedAt[i] === undefined) {
          workedAt[i] = t;
          if (t >= returnAt) lateWork.push(i);
        }
      }
      const loaded = p.root.getChildTransformNodes().some((n) => n.name.endsWith('-cargo') && n.isEnabled());
      if (loaded && (workedAt[i] === undefined || workedAt[i]! >= returnAt) && !loadedWithoutWork.includes(i))
        loadedWithoutWork.push(i);
      if (phase === 'outbound' && t >= returnAt + 100 && !outboundAfterReturn.includes(i)) outboundAfterReturn.push(i);
    });
  }
  return { variant, seenAt, workedAt, lateWork, loadedWithoutWork, outboundAfterReturn, allDone };
}
it('sends a ten-person compact wood team down a long road in convoy, keeps everyone and brings them all home', () => {
  const { f, state, transportMs, returnAt, completesAt } = gladeTeam(94_000);
  try {
    f.view.sync(state, epoch);
    const o = observeTeam(f, completesAt + 40_000, returnAt);
    expect(o.variant).toBe('compact');
    // The whole team leaves the door within seconds instead of one per road trip.
    expect(o.seenAt).toHaveLength(10);
    expect(Math.max(...o.seenAt)).toBeLessThan(10_000);
    // Everyone reaches a post or a waiting place well inside the work window.
    expect(o.workedAt.filter((t) => t !== undefined)).toHaveLength(10);
    expect(Math.max(...o.workedAt)).toBeLessThan(transportMs + 30_000);
    expect(o.lateWork).toEqual([]);
    expect(o.loadedWithoutWork).toEqual([]);
    expect(o.outboundAfterReturn).toEqual([]);
    // The exit never jams: the team is home before the stale-mission cleanup.
    expect(o.allDone).toBeGreaterThan(completesAt);
    expect(o.allDone).toBeLessThan(completesAt + 25_000);
  } finally {
    f.dispose();
  }
});
it('turns compact latecomers back empty-handed when the team leaves before they reach a post', () => {
  const { f, state, transportMs, returnAt, completesAt } = gladeTeam(2 * 17302 + 15_000);
  try {
    f.view.sync(state, epoch);
    const o = observeTeam(f, completesAt + 40_000, returnAt);
    expect(o.variant).toBe('compact');
    expect(o.seenAt).toHaveLength(10);
    const stragglers = Array.from({ length: 10 }, (_, i) => i).filter(
      (i) => o.workedAt[i] === undefined || o.workedAt[i]! >= returnAt,
    );
    expect(stragglers.length).toBeGreaterThan(0);
    expect(stragglers.length).toBeLessThan(10);
    expect(o.loadedWithoutWork).toEqual([]);
    expect(o.outboundAfterReturn).toEqual([]);
    expect(o.allDone).toBeGreaterThan(returnAt + transportMs / 2);
    expect(o.allDone).toBeLessThan(completesAt + 25_000);
  } finally {
    f.dispose();
  }
});
/** Walk the clock and record, per person of one lot, the return as shown. */
function observeReturn(f: ReturnType<typeof fixture>, id: string, untilMs: number, onTick?: (t: number) => void) {
  const inboundAt: number[] = [],
    roadAt: number[] = [],
    doneAt: number[] = [],
    stall: number[] = [],
    lastMove: number[] = [],
    lastPos: string[] = [],
    hidden: number[] = [],
    unloaded: number[] = [],
    faded: number[] = [];
  let gone = -1,
    count = 0;
  for (let t = 0; t <= untilMs; t += 33) {
    onTick?.(t);
    f.view.animate(epoch + t, true);
    const people = f.view.figures.filter((p) => p.root.name.startsWith(`worker-${id}-`));
    if (!people.length) {
      // The lot is disposed in the step that finishes its last person.
      gone = t;
      for (let i = 0; i < count; i++) doneAt[i] ??= t;
      break;
    }
    count = people.length;
    people.forEach((p, i) => {
      const a = actorOf(p),
        person = p as unknown as { exit: number; phase: string };
      if (person.phase === 'inbound' && inboundAt[i] === undefined) inboundAt[i] = t;
      if (person.phase === 'inbound' && person.exit === 0 && roadAt[i] === undefined) roadAt[i] = t;
      if (person.phase === 'done' && doneAt[i] === undefined) doneAt[i] = t;
      if (person.phase !== 'inbound') return;
      const pos = `${a.position.x.toFixed(3)}:${a.position.z.toFixed(3)}`;
      if (pos !== lastPos[i]) {
        lastPos[i] = pos;
        lastMove[i] = t;
      } else stall[i] = Math.max(stall[i] ?? 0, t - (lastMove[i] ?? t));
      if (!p.root.isEnabled() && !hidden.includes(i)) hidden.push(i);
      const loaded = p.root.getChildTransformNodes().some((n) => n.name.endsWith('-cargo') && n.isEnabled());
      if (p.root.isEnabled() && !loaded && !unloaded.includes(i)) unloaded.push(i);
      if (t - inboundAt[i]! > 1000 && p.root.getChildMeshes()[0]!.visibility < 0.9 && !faded.includes(i)) faded.push(i);
    });
  }
  return { count, inboundAt, roadAt, doneAt, stall, hidden, unloaded, faded, gone };
}
/** A wood lot at the end of the straight default road: posts around the tree, open layout. */
function openTeam(id: string, completesAfterMs: number, start = epoch) {
  const state = snapshot(id, start, 10),
    e = state.village.extractions[0]!;
  e.resourceCode = 'wood';
  e.transportMs = 17302;
  e.completesAt = new Date(start + completesAfterMs).toISOString();
  return state;
}
const expectHomeInConvoy = (o: ReturnType<typeof observeReturn>, completesAt: number, lateMs: number) => {
  const detail = JSON.stringify(o);
  expect(o.count, detail).toBe(10);
  // Everyone leaves loaded and in sight, reaches the road and walks it home.
  expect(
    o.inboundAt.filter((t) => t !== undefined),
    detail,
  ).toHaveLength(10);
  expect(
    o.roadAt.filter((t) => t !== undefined),
    detail,
  ).toHaveLength(10);
  expect(
    o.doneAt.filter((t) => t !== undefined),
    detail,
  ).toHaveLength(10);
  expect(o.hidden, detail).toEqual([]);
  expect(o.unloaded, detail).toEqual([]);
  expect(o.faded, detail).toEqual([]);
  expect(Math.max(...o.doneAt), detail).toBeLessThan(completesAt + lateMs);
  expect(o.gone, detail).toBeLessThan(completesAt + lateMs);
  // Nobody stands frozen on an exit: every exit either proceeds or steps back.
  expect(Math.max(...o.stall), detail).toBeLessThan(2000);
};
it('brings a ten-person open-layout wood team home loaded, in convoy, without a frozen exit', () => {
  const f = fixture();
  try {
    f.view.sync(openTeam('open-wood', 94_000), epoch);
    f.view.animate(epoch, true);
    expect(f.view.metrics.layouts[0]?.variant).toBe('front');
    expectHomeInConvoy(observeReturn(f, 'open-wood', 140_000), 94_000, 6_000);
  } finally {
    f.dispose();
  }
});
it('brings an open-layout team home when the next lot starts exactly at its completion', () => {
  const f = fixture();
  try {
    f.view.sync(openTeam('open-wood', 94_000), epoch);
    const o = observeReturn(f, 'open-wood', 140_000, (t) => {
      if (t === 94_017) f.view.sync(openTeam('open-next', 94_000, epoch + 94_000), epoch + t);
    });
    expectHomeInConvoy(o, 94_000, 6_000);
    f.view.animate(epoch + o.gone + 33, true);
    expect(f.view.metrics.layouts[0]?.id).toBe('open-next');
  } finally {
    f.dispose();
  }
});
it('brings a compact team home when the next lot starts exactly at its completion', () => {
  const { f, state, completesAt } = gladeTeam(94_000);
  try {
    f.view.sync(state, epoch);
    const o = observeReturn(f, 'glade-wood', 140_000, (t) => {
      if (t !== 94_017) return;
      const next = structuredClone(state),
        e = next.village.extractions[0]!;
      e.id = 'glade-next';
      next.village.worksites[0]!.activeExtraction = { id: 'glade-next' } as never;
      e.startedAt = new Date(epoch + completesAt).toISOString();
      e.completesAt = new Date(epoch + completesAt * 2).toISOString();
      f.view.sync(next, epoch + t);
    });
    expectHomeInConvoy(o, completesAt, 12_000);
  } finally {
    f.dispose();
  }
});
const woodTeam = (id: string, count: number, reserved = 100) => {
  const state = snapshot(id, epoch, count);
  const lot = state.village.extractions[0]!;
  lot.resourceCode = 'wood';
  (lot as { reservedAmount: number }).reservedAmount = reserved;
  return state;
};
/** The grove tree the scene hands to a lot: one cell from the grove target, standing or lying. */
const groveTree = (lying = 0) => {
  const felled: string[] = [],
    released: string[] = [];
  const hooks: Partial<WorkerHooks> = {
    fellTree: (_feature, _near, lot) => {
      felled.push(lot);
      return { x: 0.6, z: 7.2, variant: 'sapin-a', scale: 1, heightScale: 1, yaw: 0.3, lying, share: 100 };
    },
    releaseTree: (lot) => released.push(lot),
  };
  return { hooks, felled, released };
};
const tilt = (f: ReturnType<typeof fixture>, id: string) =>
  f.scene.getTransformNodeByName(`wood-tree-tilt-${id}`)?.rotation.x ?? NaN;
const trunk = (f: ReturnType<typeof fixture>, id: string) => f.scene.getMeshByName(`wood-tree-trunk-${id}`);
const logs = (f: ReturnType<typeof fixture>, id: string) =>
  f.scene.meshes.filter((m) => m.name.startsWith(`wood-pile-${id}-`) && m.isEnabled()).length;

it.each([1, 4])(
  'wood site: fells the grove tree live, empties the trunk and fills the pile by W1 (%i woodcutters)',
  (count) => {
    const grove = groveTree(),
      f = fixture(() => true, grove.hooks);
    try {
      // Window: 8 s to 72 s, so the planned fall is 7.68 s after W0.
      f.view.sync(woodTeam(`felling-${count}`, count), epoch);
      let standing = 0,
        falling = false,
        lying = 0,
        pileAtEnd = 0;
      for (let t = 0; t <= 73_000; t += 33) {
        f.view.animate(epoch + t, true);
        const angle = tilt(f, `felling-${count}`);
        if (t > 9_000 && t < 15_000 && Math.abs(angle) < 0.06) standing++;
        if (angle > 0.2 && angle < 1.3) falling = true;
        if (t > 40_000 && t < 70_000 && angle > 1.4) lying++;
        if (t === 71_973) pileAtEnd = logs(f, `felling-${count}`);
      }
      expect(grove.felled).toEqual([`felling-${count}`]);
      expect(standing, 'the tree waits for its feller at the post').toBeGreaterThan(0);
      expect(falling, 'the fall is played, not skipped').toBe(true);
      expect(lying).toBeGreaterThan(0);
      expect(pileAtEnd).toBeGreaterThanOrEqual(8);
      // Its whole share cut, nothing of it stays drawn once the work ends.
      expect(trunk(f, `felling-${count}`)?.isEnabled(true) ?? false).toBe(false);
    } finally {
      f.dispose();
    }
  },
);

it('wood site: a lone woodcutter strikes the grove tree itself and makes it shake', () => {
  const grove = groveTree(),
    f = fixture(() => true, grove.hooks);
  try {
    f.view.sync(woodTeam('lone-axe', 1), epoch);
    let shook = false;
    // The axe reaches its post after W0 (8 s); the tree falls at 15.7 s.
    for (let t = 0; t <= 15_000; t += 33) {
      f.view.animate(epoch + t, true);
      const angle = tilt(f, 'lone-axe');
      if (Math.abs(angle) > 0.02 && Math.abs(angle) < 0.06) shook = true;
    }
    const axe = f.view.figures[0]!;
    // In front of the trunk (0.6, 7.2), not at the template post.
    expect(Math.hypot(axe.root.position.x - 0.6, axe.root.position.z - 7.2)).toBeLessThan(0.75);
    expect(shook, 'each strike shakes the standing tree').toBe(true);
  } finally {
    f.dispose();
  }
});

it.each([1, 4])(
  'wood site: restores a lot discovered just after W0 at the real tree before felling it (%i woodcutters)',
  (count) => {
    const grove = groveTree(),
      f = fixture(() => true, grove.hooks),
      id = `late-discovery-${count}`;
    try {
      // W0 is 8 s. Discover the ongoing lot one second later, before the
      // planned fall at 15.68 s: the reconstructed workers must use the real
      // tree's posts, not the original worksite template's positions.
      f.view.sync(woodTeam(id, count), epoch + 9_000);
      let shook = false;
      for (let t = 9_000; t <= 15_000; t += 33) {
        f.view.animate(epoch + t, true);
        const angle = tilt(f, id);
        if (Math.abs(angle) > 0.02 && Math.abs(angle) < 0.06) shook = true;
      }
      const feller = f.view.figures[0]!;
      expect(Math.hypot(feller.root.position.x - 0.6, feller.root.position.z - 7.2)).toBeLessThan(0.75);
      expect(f.view.woodPlans[0]!.fellerAt, 'the reconstructed feller is recognized at its post').not.toBeNull();
      expect(shook, 'visible work shakes the tree before its planned fall').toBe(true);
    } finally {
      f.dispose();
    }
  },
);

it('wood site: saw pair 0 fells the grove tree at its foot, then cuts the lying trunk towards its foot', () => {
  const grove = groveTree(),
    f = fixture(() => true, grove.hooks);
  try {
    // Four woodcutters: saw pair 0 and two choppers.
    f.view.sync(woodTeam('team', 4), epoch);
    const sawyers = () => f.view.figures.slice(0, 2).map((p) => p.root.position.clone());
    let atFoot = false;
    const along: number[] = [];
    for (let t = 0; t <= 71_000; t += 33) {
      f.view.animate(epoch + t, true);
      const [a, b] = sawyers();
      const mid = { x: (a!.x + b!.x) / 2, z: (a!.z + b!.z) / 2 };
      const foot = Math.hypot(mid.x - 0.6, mid.z - 7.2);
      if (t > 10_000 && t < 15_000 && foot < 0.1 && Math.abs(Math.hypot(a!.x - b!.x, a!.z - b!.z) - 0.98) < 0.05)
        atFoot = true;
      if (t > 20_000 && t % 5_000 < 33) along.push(foot);
    }
    expect(atFoot, 'both sawyers across the foot of the real tree before it falls').toBe(true);
    // Cutting from the end towards the foot: never moving away, and closer at the end.
    for (let i = 1; i < along.length; i++) expect(along[i]!).toBeLessThanOrEqual(along[i - 1]! + 1e-6);
    expect(along.at(-1)!).toBeLessThan(along[0]!);
    expect(f.scene.getMeshByName('work-trunk-team-0'), 'no sawhorse trunk for pair 0').toBeNull();
  } finally {
    f.dispose();
  }
});

// Staging, 31 December: every saw of the site moved as soon as one sawyer was at work.
it('wood site: a saw waits for its own sawyers, and moves once both are there', () => {
  const grove = groveTree(),
    f = fixture(() => true, grove.hooks);
  try {
    f.view.sync(woodTeam('ten', 10), epoch);
    const last = new Map<string, { x: number; z: number }>();
    let moved = 0;
    for (let t = 0; t <= 60_000; t += 33) {
      f.view.animate(epoch + t, true);
      for (const saw of f.scene.meshes.filter((m) => /^saw-ten-\d+$/.test(m.name))) {
        const at = saw.computeWorldMatrix(true).getTranslation(),
          before = last.get(saw.name);
        last.set(saw.name, { x: at.x, z: at.z });
        if (!saw.isEnabled()) continue;
        const beside = f.view.figures.filter(
          (p) => p.root.isEnabled() && Math.hypot(p.root.position.x - at.x, p.root.position.z - at.z) < 0.7,
        ).length;
        expect(beside, `${saw.name} shown at ${t} ms`).toBeGreaterThanOrEqual(1);
        if (!before || Math.hypot(at.x - before.x, at.z - before.z) < 1e-4) continue;
        moved++;
        expect(beside, `${saw.name} moving at ${t} ms`).toBeGreaterThanOrEqual(2);
      }
    }
    expect(moved).toBeGreaterThan(100);
  } finally {
    f.dispose();
  }
});

const lean = (figure: VillageWorkers['figures'][number]) =>
  (figure as typeof figure & { waist: { rotation: { x: number } } }).waist.rotation.x;
// Staging, 31 December: along the lying trunk the blade went against the arms.
it('wood site: the blade follows the arms of its sawyers, before the fall and along the trunk', () => {
  const grove = groveTree(),
    f = fixture(() => true, grove.hooks);
  try {
    f.view.sync(woodTeam('arms', 4), epoch);
    const saw = f.scene.getMeshByName('saw-arms-0')!,
      push = { standing: 0, lying: 0 };
    for (let t = 0; t <= 65_000; t += 33) {
      f.view.animate(epoch + t, true);
      const [a, b] = f.view.figures.slice(0, 2),
        dx = b!.root.position.x - a!.root.position.x,
        dz = b!.root.position.z - a!.root.position.z,
        apart = Math.hypot(dx, dz),
        at = saw.computeWorldMatrix(true).getTranslation();
      // Both at their posts, the blade between them.
      if (!saw.isEnabled() || Math.abs(apart - 0.98) > 0.02) continue;
      const stroke =
        ((at.x - (a!.root.position.x + b!.root.position.x) / 2) * dx +
          (at.z - (a!.root.position.z + b!.root.position.z) / 2) * dz) /
        apart;
      // The one who pushes leans further than the one who pulls.
      push[tilt(f, 'arms') > 1.5 ? 'lying' : 'standing'] += stroke * (lean(a!) - lean(b!));
    }
    expect(push.standing).toBeGreaterThan(0.01);
    expect(push.lying).toBeGreaterThan(0.01);
  } finally {
    f.dispose();
  }
});

// Alpha, 28 October: in a dense forest the ordinary posts test refused every
// place around the real tree, so pair 0 kept sawing its sawhorse trunk.
it('wood site: places pair 0 at the real tree in a dense forest, from the felling layout test', () => {
  const grove = groveTree(),
    // The ordinary test refuses the grove's surroundings, as its exclusion did.
    f = fixture((p) => Math.hypot(p.x - 0.6, p.z - 7.2) > 1.2, { ...grove.hooks, stageFree: () => true });
  try {
    f.view.sync(woodTeam('dense', 4), epoch);
    f.view.animate(epoch, true);
    expect(f.view.metrics.woodPlans).toEqual([expect.objectContaining({ id: 'dense', kind: 'binome' })]);
    expect(f.scene.getMeshByName('work-trunk-dense-0')).toBeNull();
    // The whole team reaches its posts, not only those the ordinary test lets through.
    let working = 0;
    for (let t = 33; t <= 30_000; t += 33) {
      f.view.animate(epoch + t, true);
      working = Math.max(working, f.view.metrics.layouts[0]!.phases.filter((phase) => phase === 'work').length);
    }
    expect(working).toBe(4);
  } finally {
    f.dispose();
  }
});

// Dev village, 28 October: in a dense grove the connectors to the posts kept
// failing their A* search and retried it every 1.5 s, and every ground update
// rebuilt the whole team; one frame ran 16,930 room tests (77 s). Fluidity
// first (AGENTS.md, performance budgets): the work stays bounded per frame and
// the team reaches its posts, in a straight line if no aisle exists.
it('wood site: bounds the room tests per frame in a dense grove and still gets the team to work', () => {
  const trunks: WorkerPoint[] = [];
  for (let i = -4; i <= 4; i++)
    for (let j = -4; j <= 4; j++) if (i || j) trunks.push({ x: 0.6 + i * 1.1, z: 7.2 + j * 1.1 });
  let calls = 0;
  const grove = groveTree(),
    f = fixture((p, r) => (calls++, trunks.every((t) => Math.hypot(p.x - t.x, p.z - t.z) >= 0.3 + r)), {
      ...grove.hooks,
      stageFree: (p, r) => (calls++, trunks.every((t) => Math.hypot(p.x - t.x, p.z - t.z) >= 0.3 + r)),
    });
  try {
    f.view.sync(woodTeam('dense-budget', 10), epoch);
    let peak = 0,
      total = 0,
      working = 0;
    for (let t = 0; t <= 30_000; t += 33) {
      calls = 0;
      // The scene reprojects on every published ground change while streaming.
      if (t % 495 === 0) f.view.reproject();
      f.view.animate(epoch + t, true);
      peak = Math.max(peak, calls);
      total += calls;
      working = Math.max(working, f.view.metrics.layouts[0]!.phases.filter((phase) => phase === 'work').length);
    }
    // Measured 28 October: 443 and 7,028 before, 127 and 2,024 after.
    expect(peak, 'room tests in the worst frame').toBeLessThanOrEqual(300);
    expect(total, 'room tests over 30 s').toBeLessThanOrEqual(4_000);
    expect(working, 'woodcutters at work').toBe(10);
  } finally {
    f.dispose();
  }
});

// Dev village, 28 October: with no room at all for the ordinary test the site
// was laid out on the road with no pair; the team idled there.
it('wood site: lays out a site the ordinary test found no room for around the real tree', () => {
  const grove = groveTree(),
    f = fixture(() => false, { ...grove.hooks, stageFree: () => true });
  try {
    f.view.sync(woodTeam('no-room', 4), epoch);
    f.view.animate(epoch, true);
    expect(f.view.metrics.woodPlans).toEqual([expect.objectContaining({ id: 'no-room', kind: 'binome' })]);
    let working = 0;
    for (let t = 33; t <= 30_000; t += 33) {
      f.view.animate(epoch + t, true);
      working = Math.max(working, f.view.metrics.layouts[0]!.phases.filter((phase) => phase === 'work').length);
    }
    expect(working).toBe(4);
  } finally {
    f.dispose();
  }
});

// Dev village, 28 October: the grove hid the tree from the lot's start while
// the site drew it only once someone worked, so it vanished during the walk.
it('wood site: draws the felled grove tree standing while the woodcutters walk there', () => {
  const grove = groveTree(),
    f = fixture(() => true, grove.hooks);
  try {
    f.view.sync(woodTeam('walking', 4), epoch);
    f.view.animate(epoch + 2_000, true);
    expect(f.view.metrics.layouts[0]!.phases.every((phase) => phase === 'outbound')).toBe(true);
    expect(trunk(f, 'walking')?.isEnabled(true)).toBe(true);
    expect(tilt(f, 'walking')).toBe(0);
  } finally {
    f.dispose();
  }
});

it('wood site: cuts up a trunk already lying without a fall and only by the lot share', () => {
  const grove = groveTree(0.8),
    f = fixture(() => true, grove.hooks);
  try {
    // 40 of a 100 share: the lying 0.8 ends at 0.4, left lying in the grove.
    f.view.sync(woodTeam('lying', 4, 40), epoch);
    let tilted = Infinity;
    for (let t = 0; t <= 72_100; t += 33) {
      f.view.animate(epoch + t, true);
      if (trunk(f, 'lying')?.isEnabled(true)) tilted = Math.min(tilted, tilt(f, 'lying'));
    }
    expect(tilted).toBeCloseTo(Math.PI / 2);
    expect(trunk(f, 'lying')!.scaling.y).toBeCloseTo(0.4, 1);
  } finally {
    f.dispose();
  }
});

// Staging, 31 December: a team more than 10 s away stood the trunk up again, then let it fall.
it('wood site: a trunk already lying stays down and whole during a long walk', () => {
  const grove = groveTree(0.8),
    f = fixture(() => true, grove.hooks),
    state = woodTeam('far', 4, 40);
  Object.assign(state.village.extractions[0]!, {
    transportMs: 40_000,
    completesAt: new Date(epoch + 144_000).toISOString(),
  });
  try {
    f.view.sync(state, epoch);
    for (let t = 0; t < 40_000; t += 500) {
      f.view.animate(epoch + t, true);
      expect(trunk(f, 'far')?.isEnabled(true)).toBe(true);
      expect(tilt(f, 'far'), `${t} ms`).toBeCloseTo(Math.PI / 2);
      expect(trunk(f, 'far')!.scaling.y).toBeCloseTo(0.8);
    }
  } finally {
    f.dispose();
  }
});

it('wood site: shows the tree already down after a reload past its fall, and releases it after the lot', () => {
  const grove = groveTree(),
    f = fixture(() => true, grove.hooks);
  try {
    f.view.sync(woodTeam('reloaded', 4), epoch + 40_000);
    f.view.animate(epoch + 40_000, true);
    expect(tilt(f, 'reloaded')).toBeCloseTo(Math.PI / 2);
    expect(logs(f, 'reloaded')).toBeGreaterThan(0);
    for (let t = 40_033; t <= 73_000; t += 33) f.view.animate(epoch + t, true);
    expect(logs(f, 'reloaded')).toBe(0);
    for (let t = 73_033; t <= 130_000; t += 100) f.view.animate(epoch + t, true);
    expect(grove.released).toEqual(['reloaded']);
  } finally {
    f.dispose();
  }
});

/**
 * The market hall as the scene plans it, facing +x with its double door, in
 * the plan's own metres: mission paths start inside the body, reach the road
 * in front of the door (2.5, 0) and go on. The wood road runs north; garden
 * plots sit on both sides of a westward road branching off it, one junction
 * each, so gardeners and woodcutters share the hall door and its road only.
 */
const MARKET_HALL = buildingPlan({
  id: 'hall',
  anchor: { cellX: 0, cellY: 0 },
  cells: [
    { cellX: 0, cellY: 0 },
    { cellX: 0, cellY: 1 },
  ],
  world: { widthCells: 32, heightCells: 32 },
  recipe: {
    ...HALL_RECIPE,
    entrance: { ...HALL_RECIPE.entrance, face: '+x', width: HALL_DOUBLE_DOOR_WIDTH, recess: HALL_PORCH_DEPTH },
  },
});
/** The scene's doorstep route: one lane of the double door, or the single connector when `lanes` is off. */
function hallPath(lanes: boolean): WorkerHooks['path'] {
  return (path, lane) => {
    const points = path.map((c) => ({ x: c.cellX, y: 0, z: c.cellY }));
    const toVector = (p: { x: number; z: number }) => new Vector3(p.x, 0, p.z);
    const door = doorConnector(MARKET_HALL, points, lanes ? lane : undefined);
    if (!door) return points.map(toVector);
    const route: PathPoint[] = door.route.map((p) =>
      Object.assign(toVector(p), { ...(p.lane ? { lane: p.lane } : {}), ...(p.width ? { width: p.width } : {}) }),
    );
    return [...route, ...points.slice(door.resume).map(toVector)];
  };
}
const HALL_ROAD: TravelCell[] = [
  { cellX: 0, cellY: 0 },
  { cellX: 2.5, cellY: 0 },
  { cellX: 2.5, cellY: 2.5 },
];
function marketPlots(branchAt: number): TravelCell[][] {
  const junctions = Array.from({ length: 9 }, (_, i) => ({ cellX: -1.5 - i * 2.5, cellY: branchAt }));
  return junctions.flatMap((junction, i) =>
    [1, -1].map((side) => [
      ...HALL_ROAD,
      { cellX: 2.5, cellY: branchAt },
      ...junctions.slice(0, i),
      junction,
      { cellX: junction.cellX, cellY: branchAt + side * 3.4 },
    ]),
  );
}
/**
 * A wood lot of ten leaving the hall at `epoch` while `gardeners` harvests,
 * started long before, walk back in through the same door from `firstBackMs`
 * on, one every `everyMs`, at one metre per second. The garden road branches
 * off the wood road at `branchAt`, north of the hall's road merge (2.5, 2.5).
 */
function marketTraffic(gardeners: number, branchAt: number, firstBackMs = 2000, everyMs = 1500) {
  const state = openTeam('open-wood', 94_000),
    e = state.village.extractions[0]!;
  e.cellX = 2.5;
  e.cellY = 16;
  e.path = [...HALL_ROAD, { cellX: 2.5, cellY: 5 }, { cellX: 2.5, cellY: 9 }, { cellX: 2.5, cellY: 16 }];
  const plots = marketPlots(branchAt);
  expect(plots.length).toBeGreaterThanOrEqual(gardeners);
  state.cells = plots.slice(0, gardeners).map((path, i) => {
    let length = 0;
    for (let k = 1; k < path.length; k++)
      length += Math.hypot(path[k]!.cellX - path[k - 1]!.cellX, path[k]!.cellY - path[k - 1]!.cellY);
    const walkMs = Math.round(length * 1000),
      backAt = epoch + firstBackMs + i * everyMs - walkMs,
      startedAt = epoch - 120_000 + i * 1500;
    const plot = path[path.length - 1]!;
    const harvest = {
      id: `garden-${i}`,
      startedAt: new Date(startedAt).toISOString(),
      completesAt: new Date(backAt + walkMs).toISOString(),
      transportMs: walkMs,
      path,
      stops: [{ ...plot, path, arrivesAfterMs: walkMs, workEndsAfterMs: backAt - startedAt, reservedCarrots: 10 }],
      returnPath: [...path].reverse(),
    };
    return { building: { garden: { plots: [{ ...plot, harvest }] } } };
  }) as unknown as VillageState['cells'];
  return state;
}
/** Within the opening and the porch: from the indoor point to the lanes' end, before the road merge. */
const atDoor = (p: { x: number; z: number }) => p.x < 2.1 && Math.abs(p.z) < 1.2;
/**
 * Walk the clock; record when each woodcutter works, how late each gardener
 * gets home after its authoritative completion, the longest wait of anyone
 * in sight, the longest wait at the door, and the mean animation cost.
 */
function observeMarketDoor(f: ReturnType<typeof fixture>, state: VillageState, id: string, untilMs: number) {
  const workedAt: number[] = [],
    waits = new Map<string, { since: number; longest: number; doorSince: number; doorLongest: number }>(),
    completesAt = new Map<string, number>(),
    goneAt = new Map<string, number>(),
    seen = new Set<string>(),
    lanes = new Set<DoorLane>();
  for (const cell of state.cells)
    for (const plot of cell.building?.garden?.plots ?? [])
      if (plot.harvest) completesAt.set(plot.harvest.id, Date.parse(plot.harvest.completesAt) - epoch);
  let frames = 0,
    cost = 0;
  for (let t = 0; t <= untilMs; t += 33) {
    const started = performance.now();
    f.view.animate(epoch + t, true);
    cost += performance.now() - started;
    frames++;
    const layouts = f.view.metrics.layouts;
    layouts
      .find((l) => l.id === id)
      ?.phases.forEach((phase, i) => {
        if (phase === 'work' && workedAt[i] === undefined) workedAt[i] = t;
      });
    for (const l of layouts) if (l.resource === 'garden') seen.add(l.id);
    for (const gardenId of seen)
      if (!goneAt.has(gardenId) && !layouts.some((l) => l.id === gardenId)) goneAt.set(gardenId, t);
    for (const p of f.view.figures) {
      const a = actorOf(p);
      if (a.visible && atDoor(a.position)) {
        const here = sampleWorkerPath(a.path, a.distance);
        // Every walker at the door is on the lane of its own direction.
        const segment = a.path.find((q) => Math.hypot(q.x - here.x, q.z - here.z) < 0.9);
        if (segment?.lane) {
          lanes.add(segment.lane);
          expect(segment.lane, `${a.id} ${JSON.stringify(a.position)}`).toBe(a.direction === 1 ? 'out' : 'in');
        }
      }
      const w = waits.get(a.id) ?? { since: -1, longest: 0, doorSince: -1, doorLongest: 0 };
      if (a.waitingSince === null || !a.visible) w.since = w.doorSince = -1;
      else {
        if (w.since < 0) w.since = t;
        w.longest = Math.max(w.longest, t - w.since);
        if (atDoor(a.position)) {
          if (w.doorSince < 0) w.doorSince = t;
          w.doorLongest = Math.max(w.doorLongest, t - w.doorSince);
        } else w.doorSince = -1;
      }
      waits.set(a.id, w);
    }
  }
  const homeLate = [...completesAt].map(([gardenId, at]) => (goneAt.get(gardenId) ?? Infinity) - at);
  return {
    workedAt,
    longestWait: Math.max(0, ...[...waits.values()].map((w) => w.longest)),
    doorWait: Math.max(0, ...[...waits.values()].map((w) => w.doorLongest)),
    homeLate,
    lanes: [...lanes].sort(),
    updateMs: cost / frames,
  };
}
function expectDoorFlows(o: ReturnType<typeof observeMarketDoor>) {
  const detail = JSON.stringify(o);
  expect(o.lanes, detail).toEqual(['in', 'out']);
  // The team's road trip is 17.3 s: everyone has a post well before the
  // 76.7 s return, instead of half the team held at the door until then.
  expect(
    o.workedAt.filter((t) => t !== undefined),
    detail,
  ).toHaveLength(10);
  expect(Math.max(...o.workedAt), detail).toBeLessThan(35_000);
  // Every gardener gets home before its 30 s cleanup; waits happen on the
  // road at the merge, never for more than two seconds at the door.
  expect(Math.max(...o.homeLate), detail).toBeLessThan(28_000);
  expect(o.doorWait, detail).toBeLessThan(2000);
  expect(o.longestWait, detail).toBeLessThan(20_000);
}
it('takes ten woodcutters out through the exit lane while twelve gardeners come in through the entry lane, nobody held at the door', () => {
  const f = fixture(() => true, { path: hallPath(true) });
  try {
    const state = marketTraffic(12, 11);
    f.view.sync(state, epoch);
    f.view.animate(epoch, true);
    expect(f.view.metrics.layouts.find((l) => l.id === 'open-wood')?.variant).toBe('front');
    expectDoorFlows(observeMarketDoor(f, state, 'open-wood', 110_000));
  } finally {
    f.dispose();
  }
});
/**
 * The garden road branching three metres up the road from the hall's merge:
 * with the merge a plain road point (each lane joins at a shallow angle on its
 * own side), no file stops inside a passage's hold zone there, so the junction
 * does not lock against the door's flows.
 */
it('takes both flows through a garden junction three metres past the road merge', () => {
  const f = fixture(() => true, { path: hallPath(true) });
  try {
    const state = marketTraffic(12, 5.5);
    f.view.sync(state, epoch);
    expectDoorFlows(observeMarketDoor(f, state, 'open-wood', 110_000));
  } finally {
    f.dispose();
  }
});
it('costs no more per frame with the double door than with the single door it replaces', () => {
  const measure = (lanes: boolean) => {
    const f = fixture(() => true, { path: hallPath(lanes) });
    try {
      const state = marketTraffic(12, 11);
      f.view.sync(state, epoch);
      return observeMarketDoor(f, state, 'open-wood', 60_000).updateMs;
    } finally {
      f.dispose();
    }
  };
  // Warm up the JIT on the first variant, then compare the same scenario.
  measure(false);
  const single = measure(false),
    double = measure(true);
  console.log(`hall door animate cost: single door ${single.toFixed(3)} ms, double door ${double.toFixed(3)} ms`);
  // Reported in the handoff; the bound only guards against a regression of the order of the passage chain.
  expect(double, `single door ${single.toFixed(3)} ms, double door ${double.toFixed(3)} ms`).toBeLessThan(
    single * 1.5 + 0.2,
  );
});

it('keeps a wood team at its felled tree when the scene origin moves and the site is laid out again', () => {
  // Recette of 23 November 2026: after a rebase of one chunk, a rebuilt layout stood around the
  // tree's former scene position, 32 cells away, and the sawyers walked there, into the lake.
  let narrowed = false;
  const grove = groveTree(),
    f = fixture((p) => !narrowed || Math.hypot(p.x - 0, p.z - 8) > 0.9 || p.z < 8, grove.hooks);
  try {
    f.view.sync(woodTeam('rebased-wood', 4), epoch);
    for (let t = 0; t <= 20_000; t += 33) f.view.animate(epoch + t, true);
    const tree = () => f.scene.getTransformNodeByName('wood-tree-rebased-wood')!.position;
    expect(tree().x).toBeCloseTo(0.6, 3);
    f.rebase(100);
    narrowed = true;
    f.view.reproject();
    for (let t = 20_000; t <= 40_000; t += 33) f.view.animate(epoch + t, true);
    expect(grove.felled, 'the tree is not felled a second time').toEqual(['rebased-wood']);
    expect(tree().x).toBeCloseTo(0.6 - 100, 3);
    expect(tree().z).toBeCloseTo(7.2, 3);
    for (const p of f.view.figures)
      expect(Math.hypot(p.root.position.x - (0.6 - 100), p.root.position.z - 7.2)).toBeLessThan(3);
  } finally {
    f.dispose();
  }
});

it('moves a walker once with the origin, also where its way starts at the very point it stands on', () => {
  // A way found from where a walker stands starts at that point itself: moved as a point of the way,
  // then as a position, a walker who had not stepped since stood two origin shifts away (ticket 35).
  const f = fixture();
  try {
    f.view.sync(woodTeam('carried', 10), epoch);
    let aliased = 0;
    for (let t = 0; t <= 40_000; t += 33) {
      f.view.animate(epoch + t, true);
      const actors = f.view.figures.map(actorOf),
        standing = actors.filter((a) => a.path[0] === a.position).length;
      // At each second, and whenever a walker stands on the first point of its way.
      if (t % 990 && !standing) continue;
      aliased += standing;
      const before = actors.map((a) => ({ ...a.position }));
      f.view.shift(100, 0);
      actors.forEach((a, i) => {
        expect(a.position.x, `walker ${i} at ${t} ms`).toBeCloseTo(before[i]!.x - 100, 6);
        expect(a.position.z).toBeCloseTo(before[i]!.z, 6);
      });
      f.view.shift(-100, 0);
    }
    expect(aliased, 'some walkers stood on the first point of their way').toBeGreaterThan(0);
  } finally {
    f.dispose();
  }
});

it('stops a camping cartographer where it stands, unseen, then takes the same walk again', () => {
  const f = fixture();
  try {
    const state = snapshot();
    state.village.extractions = [];
    state.village.worksites = [];
    state.world.widthCells = 2048;
    state.world.heightCells = 1024;
    const path = [0, 1, 4, 12].map((cellY) => ({ cellX: 0, cellY })),
      at = (ms: number) => new Date(epoch + ms).toISOString();
    state.science = {
      activities: [
        {
          id: 'survey',
          villageId: 'village',
          kind: 'exploration',
          path: [...path, ...path.slice().reverse()],
          startedAt: at(0),
          transportMs: 12_000,
          // 12 s out, 6 s of survey, 12 s back, and a camp of 20 s on the way out.
          completesAt: at(50_000),
          camp: { arrivesAt: at(3000), leavesAt: at(23_000) },
        },
      ],
    } as unknown as NonNullable<VillageState['science']>;
    f.view.sync(state, epoch);
    for (let t = 0; t < 3000; t += 16) f.view.animate(epoch + t, true);
    const figure = f.view.figures[0]!,
      camped = { ...actorOf(figure).position };
    expect(figure.root.isEnabled()).toBe(true);
    expect(camped.z).toBeGreaterThan(1);
    for (let t = 3000; t < 23_000; t += 16) {
      f.view.animate(epoch + t, true);
      expect(figure.root.isEnabled()).toBe(false);
    }
    expect(actorOf(figure).position).toEqual(camped);
    let before: typeof figure.root.position | null = null;
    for (let t = 23_008; t < 34_000; t += 16) {
      f.view.animate(epoch + t, true);
      if (before) expect(figure.root.position.subtract(before).length()).toBeLessThan(0.1);
      before = figure.root.position.clone();
    }
    expect(figure.root.isEnabled()).toBe(true);
    expect(f.view.metrics.layouts[0]?.phases).toEqual(['work']);
  } finally {
    f.dispose();
  }
});

/** A wood team leaving a house, projected as the scene does: cells 2.5 units apart, counted from an
 * origin that moves by whole chunks, so that the posts and the doorsteps fall between round numbers. */
function chunkedVillage() {
  let origin = 0;
  /** Which way a later projection really moves, if any. */
  const nudge = { way: null as 'back' | 'home' | null };
  const at = (c: TravelCell) => ({ x: (c.cellX - origin) * 2.5, z: (c.cellY - origin) * 2.5 }),
    points = (cells: TravelCell[], nudged = false) =>
      cells.map((c, i) => new Vector3(at(c).x + (nudged && i === 1 ? 0.3 : 0), 0, at(c).z));
  const house = { cellX: 3, cellY: 1 },
    lot = { cellX: 3, cellY: 7 },
    walk = (cells: TravelCell[]): VillageWalk => ({ cells, length: 8, gap: false }),
    walks: VillageWalks = {
      fromHall: (to) => walk([{ cellX: 0, cellY: 0 }, { cellX: 0, cellY: 2 }, { cellX: 1, cellY: 4 }, to]),
      fromHome: (_id, to) => walk([house, { cellX: 2, cellY: 4 }, to]),
      between: (a, b) => walk([a, b]),
    };
  const f = fixture(() => true, {
    project: at,
    path: (cells, lane) => points(cells, lane === 'in' && nudge.way === 'back'),
    homePath: (_id, cells) => points(cells, nudge.way === 'home'),
    walks: () => walks,
    key: (p) => `${(p.x / 2.5 + origin).toFixed(3)}:${(p.z / 2.5 + origin).toFixed(3)}`,
    fellTree: () => ({
      x: at(lot).x + 0.6,
      z: at(lot).z - 0.3,
      variant: 'sapin-a',
      scale: 1,
      heightScale: 1,
      yaw: 0.3,
      lying: 0,
      share: 100,
    }),
  });
  const state = woodTeam('chunked', 6);
  state.world.widthCells = 2048;
  state.world.heightCells = 1024;
  state.travelRoutes = [];
  state.cells = [
    { ...house, building: { id: 'house', type: 'dwelling', status: 'completed' } },
  ] as unknown as VillageState['cells'];
  Object.assign(state.village.extractions[0]!, lot);
  f.view.sync(state, epoch);
  return {
    ...f,
    nudge,
    /** As the scene does when the camera crosses a chunk border. */
    cross: (cells: number) => {
      origin += cells;
      f.view.shift(cells * 2.5, cells * 2.5);
    },
  };
}
const drawnMeshes = (f: ReturnType<typeof fixture>) => f.scene.meshes.filter((m) => /^(saw|work|wood)-/.test(m.name));
const passagesOf = (traffic: unknown) => [...(traffic as WorkerTraffic).passages.values()];

it('keeps a worksite standing, its walkers on their way and the plan when the origin moves by a chunk', () => {
  // Hot path (AGENTS.md, ticket 35): at a chunk border the ways are translated, then projected again.
  // (a + d) - s is not always (a - s) + d: compared exactly, each border took every worksite down,
  // turned every walker back onto the same way and planned the passages again.
  const rebuild = vi.spyOn(WorkerTraffic.prototype, 'rebuild');
  const f = chunkedVillage(),
    still = chunkedVillage();
  try {
    let t = 0;
    for (; t <= 3000; t += 33) for (const v of [f, still]) v.view.animate(epoch + t, true);
    expect(f.view.metrics.layouts[0]!.phases).toContain('outbound');
    const meshes = drawnMeshes(f),
      walked = f.view.figures.map((p) => actorOf(p).path),
      [mine, theirs] = [...new Set(rebuild.mock.contexts)],
      planned = passagesOf(mine);
    expect(meshes.length).toBeGreaterThan(10);
    expect(planned.length).toBeGreaterThan(0);
    f.cross(32);
    f.view.reproject();
    expect(drawnMeshes(f)).toHaveLength(meshes.length);
    drawnMeshes(f).forEach((mesh, i) => expect(mesh, mesh.name).toBe(meshes[i]));
    f.view.figures.forEach((p, i) => expect(actorOf(p).path, `walker ${i}`).toBe(walked[i]));
    // The same walk as in a village whose origin never moved, 80 units away.
    const step = () => {
      for (const v of [f, still]) v.view.animate(epoch + t, true);
      f.view.figures.forEach((p, i) => {
        expect(p.root.position.x + 80).toBeCloseTo(still.view.figures[i]!.root.position.x, 6);
        expect(p.root.position.z + 80).toBeCloseTo(still.view.figures[i]!.root.position.z, 6);
      });
    };
    step();
    // The next frame walks on the same passages, moved with the origin.
    expect(passagesOf(mine)).toHaveLength(planned.length);
    passagesOf(mine).forEach((passage, i) => {
      expect(passage).toBe(planned[i]);
      passage.points.forEach((q, j) => {
        expect(q.x + 80).toBeCloseTo(passagesOf(theirs)[i]!.points[j]!.x, 6);
        expect(q.z + 80).toBeCloseTo(passagesOf(theirs)[i]!.points[j]!.z, 6);
      });
    });
    for (t += 33; t <= 9000; t += 33) step();
  } finally {
    rebuild.mockRestore();
    f.dispose();
    still.dispose();
  }
});

it('reprojects a village nothing moved in without laying out a site, turning a walker or planning again', () => {
  // Hot path: the scene reprojects at each piece of ground published while the view travels.
  const rebuild = vi.spyOn(WorkerTraffic.prototype, 'rebuild');
  const f = chunkedVillage();
  try {
    let t = 0;
    for (; t <= 3000; t += 33) f.view.animate(epoch + t, true);
    const meshes = [...f.scene.meshes],
      walked = f.view.figures.map((p) => actorOf(p).path);
    expect(rebuild).toHaveBeenCalled();
    rebuild.mockClear();
    for (let i = 0; i < 40; i++) f.view.reproject();
    f.view.animate(epoch + t, true);
    expect(rebuild, 'the plan of the passages is not asked again').not.toHaveBeenCalled();
    expect(f.scene.meshes).toHaveLength(meshes.length);
    f.scene.meshes.forEach((mesh, i) => expect(mesh, mesh.name).toBe(meshes[i]));
    f.view.figures.forEach((p, i) => expect(actorOf(p).path, `walker ${i}`).toBe(walked[i]));
  } finally {
    rebuild.mockRestore();
    f.dispose();
  }
});

it.each(['back', 'home'] as const)(
  'plans the passages again when a reprojection really moves a way (%s) the current leg does not show',
  (way) => {
    const rebuild = vi.spyOn(WorkerTraffic.prototype, 'rebuild');
    const f = chunkedVillage();
    try {
      let t = 0;
      for (; t <= 3000; t += 33) f.view.animate(epoch + t, true);
      const planned = passagesOf(rebuild.mock.contexts[0]);
      rebuild.mockClear();
      f.nudge.way = way;
      f.view.reproject();
      f.view.animate(epoch + t, true);
      expect(rebuild).toHaveBeenCalled();
      expect(passagesOf(rebuild.mock.contexts[0])[0]).not.toBe(planned[0]);
    } finally {
      rebuild.mockRestore();
      f.dispose();
    }
  },
);

it('stump removal: the villager works at the stump itself, without a chopping block or a pile', () => {
  const stump = { x: 1.9, z: 8.6 },
    asked: string[] = [],
    f = fixture(() => true, {
      fellTree: () => {
        throw new Error('a removal fells nothing');
      },
      removalSpot: (_feature, lot) => {
        asked.push(lot);
        return stump;
      },
    });
  try {
    f.view.sync(woodTeam('stump', 1, 0), epoch);
    const away: number[] = [];
    for (let t = 0; t <= 60_000; t += 33) {
      f.view.animate(epoch + t, true);
      const { x, z } = f.view.figures[0]!.root.position;
      if (t > 30_000) away.push(Math.hypot(x - stump.x, z - stump.z));
    }
    expect(Math.max(...away)).toBeLessThan(0.75);
    expect(new Set(asked)).toEqual(new Set(['stump']));
    expect(f.scene.meshes.filter((m) => /^(work-block|wood-pile|wood-tree)-stump/.test(m.name))).toEqual([]);
  } finally {
    f.dispose();
  }
});

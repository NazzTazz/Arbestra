import { describe, expect, it, vi } from 'vitest';
import {
  WorkerTraffic,
  workerRoles,
  workerAppearance,
  sweptWorkerDistance,
  WORKER_STEP,
  WORKER_CLEARANCE,
  gardenHarvestPoint,
  workerPassagePath,
  costProfile,
  distanceAtCost,
  profileCost,
  type TrafficActor,
  type WalkFactor,
  type WorkerPoint,
} from './worker-motion';
import { worksiteLayout, worksiteConnector } from './worksite-layout';

it('keeps ten compact wood representatives in a narrow bay with a longer physically free waiting lane', () => {
  const free = (p: WorkerPoint, r: number) =>
    [
      [0, 0],
      [-r, -r],
      [r, r],
      [-r, r],
      [r, -r],
    ].every(([dx, dz]) => {
      const x = p.x + dx!,
        z = p.z + dz!;
      return (Math.abs(x) <= 1.15 && Math.abs(z) <= 1.15) || (x >= 0.8 && Math.abs(z) <= 0.95);
    }) && Math.hypot(p.x, p.z) >= 0.42 + r * 0.3;
  const layout = worksiteLayout('wood', 10, { x: 0, z: 0 }, { x: 0, z: 0.3125 }, free);
  expect(layout.variant).toBe('compact');
  expect(layout.stations).toHaveLength(10);
  for (const p of layout.stations) {
    expect(free(p, 0.27)).toBe(true);
    expect(free(p.workAt!, 0.4)).toBe(true);
  }
  expect(Math.max(...layout.stations.map((p) => p.x))).toBeGreaterThan(4);
});

it('reaches an inner saw post through the free aisles without crossing another occupied post', () => {
  const target = { x: -3.75, z: -1.38 },
    layout = worksiteLayout('wood', 10, target, { x: -3.75, z: -1.0675 }, () => true);
  const destination = layout.stations[3]!,
    posts = layout.stations.filter((_, i) => i !== 3);
  const free = (p: WorkerPoint) => posts.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= 0.44);
  const path = worksiteConnector({ x: -2.8412259100642343, z: -0.4425 }, destination, target, free, posts);
  expect(path).not.toBeNull();
  expect(path!.at(-1)).toMatchObject({ x: destination.x, z: destination.z });
  for (let i = 1; i < path!.length; i++) {
    const a = path![i - 1]!,
      b = path![i]!;
    for (let n = 0; n <= 100; n++)
      expect(
        posts.every((p) => Math.hypot(a.x + ((b.x - a.x) * n) / 100 - p.x, a.z + ((b.z - a.z) * n) / 100 - p.z) > 0.43),
      ).toBe(true);
  }
});

it('removes only closed visual detours without inventing a shortcut or mutating committed geometry', () => {
  const path = [
    { x: 0, z: 0 },
    { x: 1, z: 0 },
    { x: 1, z: 1 },
    { x: 1, z: 0 },
    { x: 2, z: 0 },
    { x: 3, z: 0 },
  ];
  const before = JSON.stringify(path),
    passage = workerPassagePath(path);
  expect(passage).toEqual([path[0], path[1], path[4], path[5]]);
  for (let i = 1; i < passage.length; i++)
    expect(
      path.some((p, j) => p.x === passage[i - 1]!.x && p.z === passage[i - 1]!.z && path[j + 1] === passage[i]),
    ).toBe(true);
  expect(JSON.stringify(path)).toBe(before);
  expect(
    workerPassagePath([
      { x: 0, z: 0 },
      { x: 16, z: 0 },
      { x: 32, z: 0 },
    ]),
  ).toHaveLength(3);
});

it('removes a partial collinear retrace while preserving the committed corridor and endpoints', () => {
  const path = [
    { x: 0, z: 0 },
    { x: 1, z: 0 },
    { x: 1, z: -0.125 },
    { x: 1, z: 1 },
    { x: 1, z: 3 },
  ];
  const before = JSON.stringify(path),
    passage = workerPassagePath(path);
  expect(passage).toEqual([path[0], path[1], path[3], path[4]]);
  expect(JSON.stringify(path)).toBe(before);
  for (let i = 1; i < passage.length; i++)
    for (let n = 0; n <= 100; n++) {
      const a = passage[i - 1]!,
        b = passage[i]!,
        p = { x: a.x + ((b.x - a.x) * n) / 100, z: a.z + ((b.z - a.z) * n) / 100 };
      expect(
        path.slice(1).some((q, j) => {
          const r = path[j]!,
            dx = q.x - r.x,
            dz = q.z - r.z;
          const t = ((p.x - r.x) * dx + (p.z - r.z) * dz) / (dx * dx + dz * dz);
          return t >= -1e-9 && t <= 1 + 1e-9 && Math.hypot(p.x - r.x - dx * t, p.z - r.z - dz * t) < 1e-9;
        }),
      ).toBe(true);
    }
});

it('sweeps three crop rows in alternating directions and stays inside the plot', () => {
  const centre = { x: 17, z: -9 },
    rows = [-0.64, 0, 0.64],
    directions: number[][] = [[], [], []];
  let previous = gardenHarvestPoint(centre, 0);
  for (let i = 1; i <= 1000; i++) {
    const p = gardenHarvestPoint(centre, i / 1000);
    expect(Math.abs(p.x - centre.x)).toBeLessThanOrEqual(1.021);
    expect(Math.abs(p.z - centre.z)).toBeLessThanOrEqual(0.641);
    rows.forEach((z, row) => {
      if (
        Math.abs(p.z - centre.z - z) < 1e-6 &&
        Math.abs(previous.z - centre.z - z) < 1e-6 &&
        Math.abs(p.x - centre.x) < 0.65
      )
        directions[row]!.push(Math.sign(p.x - previous.x));
    });
    expect(Math.hypot(p.x - previous.x, p.z - previous.z)).toBeLessThan(0.01);
    previous = p;
  }
  expect(directions.map((d) => [...new Set(d)])).toEqual([[1], [-1], [1]]);
  expect(gardenHarvestPoint(centre, 0)).toEqual(centre);
  expect(gardenHarvestPoint(centre, 1).x).toBeCloseTo(centre.x, 10);
  expect(gardenHarvestPoint(centre, 1).z).toBeCloseTo(centre.z, 10);
});

const actor = (id: string, path: WorkerPoint[], extras: Partial<TrafficActor> = {}): TrafficActor => ({
  id,
  mission: id,
  rank: 0,
  direction: 1,
  path,
  distance: 0,
  speed: 1.5,
  position: { ...path[0]! },
  visible: false,
  waitingSince: null,
  startAt: 0,
  done: false,
  ...extras,
});
function simulate(traffic: WorkerTraffic, actors: TrafficActor[], seconds: number) {
  let min = Infinity;
  for (let n = 0; n < seconds / WORKER_STEP; n++) {
    const before = actors.map((a) => ({ ...a.position }));
    traffic.step(actors, n * WORKER_STEP * 1000);
    for (let i = 0; i < actors.length; i++)
      for (let j = i + 1; j < actors.length; j++)
        if (actors[i]!.visible && actors[j]!.visible && !actors[i]!.done && !actors[j]!.done)
          min = Math.min(min, sweptWorkerDistance(before[i]!, before[j]!, actors[i]!.position, actors[j]!.position));
  }
  return min;
}
describe('local village circulation', () => {
  it('never makes a door lane or its road merge a passage, so opposite lanes flow side by side', () => {
    // The hall's exit lane (z = -0.42) and entry lane (z = +0.42) in metres
    // from the door, each merging onto the northbound road at (2.5, 2.5) on
    // its own side; the road itself bends at (2.5, 8).
    const out: WorkerPoint[] = [
      { x: 1.04, z: -0.42, width: 0.5, lane: 'out' },
      { x: 1.12, z: -0.42, width: 0.5, lane: 'out' },
      { x: 1.98, z: -0.42, width: 0.5, lane: 'out' },
      { x: 2.72, z: -0.42, width: 0.8, lane: 'out' },
      { x: 2.5, z: 2.5 },
      { x: 2.5, z: 8 },
      { x: 5, z: 8 },
    ];
    const back: WorkerPoint[] = [
      { x: 5, z: 8 },
      { x: 2.5, z: 8 },
      { x: 2.5, z: 2.5 },
      { x: 2.28, z: 0.42, width: 0.8, lane: 'in' },
      { x: 1.98, z: 0.42, width: 0.5, lane: 'in' },
      { x: 1.12, z: 0.42, width: 0.5, lane: 'in' },
      { x: 1.04, z: 0.42, width: 0.5, lane: 'in' },
    ];
    const t = new WorkerTraffic();
    t.rebuild([out, back]);
    const points = [...t.passages.values()].flatMap((p) => p.points);
    // No passage in the lanes nor at the merge: only the road bend and the far ends.
    expect(points.some((p) => p.z < 3 && p.x < 4)).toBe(false);
    expect(points.some((p) => Math.hypot(p.x - 2.5, p.z - 8) < 0.1)).toBe(true);
    const people = [
      ...Array.from({ length: 10 }, (_, i) => actor(`out-${i}`, out, { mission: 'wood', rank: i, startAt: i * 520 })),
      ...Array.from({ length: 12 }, (_, i) =>
        actor(`in-${i}`, back, { mission: `garden-${i}`, direction: -1, startAt: 1000 + i * 1500 }),
      ),
    ];
    expect(simulate(t, people, 60)).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
    expect(people.every((p) => p.done)).toBe(true);
  });
  it('keeps a following file apart instead of overlapping the leader', () => {
    const path = [
        { x: 0, z: 0, width: 0.5 },
        { x: 0, z: 8, width: 0.5 },
      ],
      t = new WorkerTraffic();
    t.rebuild([path]);
    const people = Array.from({ length: 5 }, (_, i) =>
      actor(`${i}`, path, { mission: 'crew', rank: i, startAt: i * 230 }),
    );
    expect(simulate(t, people, 18)).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
    expect(people.every((p) => p.done)).toBe(true);
  });
  it('lets opposite files cross on the right without passing through each other', () => {
    const path = [
        { x: 0, z: 0, width: 0.94 },
        { x: 0, z: 8, width: 0.94 },
      ],
      t = new WorkerTraffic();
    t.rebuild([path, [...path].reverse()]);
    const people = [actor('out', path), actor('back', [...path].reverse(), { direction: -1 })];
    expect(simulate(t, people, 12)).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
    expect(people.every((p) => p.done)).toBe(true);
  });
  // Staging, 31 December: a team kept behind an idle stroller was late at its worksite.
  it('lets a team go by a slower stroller, side by side on the road', () => {
    const path = [
        { x: 0, z: 0, width: 0.94 },
        { x: 0, z: 30, width: 0.94 },
      ],
      t = new WorkerTraffic();
    t.rebuild([path]);
    const stroller = actor('idle', path, { speed: 0.75, stroller: true, distance: 6 }),
      team = Array.from({ length: 4 }, (_, i) =>
        actor(`team-${i}`, path, { mission: 'wood', rank: Math.floor(i / 2), member: i % 2, startAt: 1000 + i * 230 }),
      );
    const min = simulate(t, [stroller, ...team], 24);
    expect(team.every((p) => p.done)).toBe(true);
    expect(min).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
    simulate(t, [stroller], 16);
    expect(stroller.done).toBe(true);
  });
  it('never makes a team wait for a stroller, in a narrow passage or stopped on the way', () => {
    const path = [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 0, z: 6, width: 0.5 },
        { x: 0, z: 8, width: 0.5 },
        { x: 0, z: 14 },
      ],
      back = [...path].reverse(),
      arrival = (strollers: TrafficActor[]) => {
        const t = new WorkerTraffic(),
          worker = actor('wood', path);
        t.rebuild([path, back]);
        for (let n = 0; n < 40 / WORKER_STEP; n++) {
          t.step([...strollers, worker], n * WORKER_STEP * 1000);
          if (worker.done) return n * WORKER_STEP;
        }
        return Infinity;
      },
      alone = arrival([]);
    expect(
      arrival([
        actor('stopped', path, { speed: 0, distance: 7, stroller: true }),
        actor('facing', back, { speed: 0, distance: 6.5, direction: -1, stroller: true }),
        actor('slow', path, { speed: 0.75, distance: 2, stroller: true }),
      ]),
    ).toBeLessThan(alone + 0.5);
  });
  it('serializes crossing paths and releases the intersection for the waiting mission', () => {
    const h = [
        { x: -4, z: 0 },
        { x: 0, z: 0 },
        { x: 4, z: 0 },
      ],
      v = [
        { x: 0, z: -4 },
        { x: 0, z: 0 },
        { x: 0, z: 4 },
      ];
    const t = new WorkerTraffic();
    t.rebuild([h, v]);
    const people = [actor('a', h), actor('b', v)];
    expect(simulate(t, people, 18)).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
    expect(people.every((p) => p.done)).toBe(true);
  });
  it('admits only one opposing flow into a narrow corridor and then lets the other enter', () => {
    const path = [
        { x: 0, z: 0, width: 0.5 },
        { x: 0, z: 6, width: 0.5 },
      ],
      t = new WorkerTraffic();
    t.rebuild([path, [...path].reverse()]);
    const people = [actor('first', path), actor('second', [...path].reverse(), { direction: -1 })];
    expect(simulate(t, people, 20)).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
    expect(people.every((p) => p.done)).toBe(true);
  });
  it('forms a pair after the doorway and keeps both figures separated', () => {
    const path = [
      { x: 0, z: 0, width: 0.5 },
      { x: 0, z: 1, width: 0.8 },
      { x: 0, z: 8, width: 0.8 },
    ];
    const t = new WorkerTraffic();
    t.rebuild([path]);
    const people = [actor('a', path, { mission: 'pair', member: 0 }), actor('b', path, { mission: 'pair', member: 1 })];
    let peak = 0,
      min = Infinity;
    for (let n = 0; n < 360; n++) {
      t.step(people, n * WORKER_STEP * 1000);
      peak = Math.max(peak, ...people.map((p) => p.formation ?? 0));
      if (people.every((p) => p.visible && !p.done))
        min = Math.min(
          min,
          Math.hypot(people[0]!.position.x - people[1]!.position.x, people[0]!.position.z - people[1]!.position.z),
        );
    }
    expect(min).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
    expect(people.every((p) => p.done)).toBe(true);
    expect(peak).toBeGreaterThan(0.5);
  });
  it('detects a collision between frames even when endpoints do not overlap', () => {
    expect(sweptWorkerDistance({ x: -1, z: 0 }, { x: 1, z: 0 }, { x: 1, z: 0 }, { x: -1, z: 0 })).toBe(0);
  });
  it('merges nearby conflict nodes with no intermediate waiting capacity', () => {
    const t = new WorkerTraffic();
    t.rebuild([
      [
        { x: -1, z: 0 },
        { x: 0, z: 0 },
        { x: 0, z: 0.5 },
        { x: 1, z: 0.5 },
      ],
    ]);
    expect([...t.passages.values()].some((p) => p.points.length >= 2)).toBe(true);
  });
  it('drains opposing queues without starving either direction', () => {
    const path = [
        { x: 0, z: 0, width: 0.5 },
        { x: 0, z: 4, width: 0.5 },
      ],
      t = new WorkerTraffic();
    t.rebuild([path]);
    const people = Array.from({ length: 8 }, (_, i) =>
      actor(`${i}`, i < 4 ? path : [...path].reverse(), { direction: i < 4 ? 1 : -1, startAt: (i % 4) * 230 }),
    );
    expect(simulate(t, people, 40)).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
    expect(people.every((p) => p.done)).toBe(true);
  });
  it('keeps deterministic priorities after rebasing canonical conflict points', () => {
    const path = [
        { x: 0, z: 0, key: '0:0' },
        { x: 0, z: 3, key: '0:3' },
        { x: 3, z: 3, key: '3:3' },
      ],
      t = new WorkerTraffic();
    t.rebuild([path]);
    const people = [actor('out', path), actor('return', [...path].reverse(), { direction: -1 })];
    for (let i = 0; i < 30; i++) t.step(people, i * WORKER_STEP * 1000);
    const before = people.map((p) => p.waitingSince),
      keys = [...t.passages.keys()];
    for (const point of path) {
      point.x -= 1024;
      point.z -= 512;
    }
    for (const person of people) {
      person.position.x -= 1024;
      person.position.z -= 512;
    }
    t.rebuild([path]);
    expect([...t.passages.keys()]).toEqual(keys);
    expect(people.map((p) => p.waitingSince)).toEqual(before);
    expect(simulate(t, people, 15)).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
    expect(people.every((p) => p.done)).toBe(true);
  });
  it('preserves a narrow passage lease through rebase and addition of the reverse route', () => {
    const path = [
        { x: 0, z: 0, width: 0.5, key: '0:0' },
        { x: 0, z: 5, width: 0.5, key: '0:5' },
      ],
      t = new WorkerTraffic();
    t.rebuild([path]);
    const person = actor('engaged', path);
    t.step([person], 0);
    const keys = [...t.passages.keys()],
      owners = [...t.passages.values()].map((p) => [...p.owners]);
    expect(owners.flat()).toContain('engaged');
    for (const p of path) {
      p.x -= 1024;
      p.z -= 512;
    }
    person.position.x -= 1024;
    person.position.z -= 512;
    t.rebuild([path, [...path].reverse()]);
    expect([...t.passages.keys()]).toEqual(keys);
    expect([...t.passages.values()].map((p) => [...p.owners])).toEqual(owners);
  });
  it('drains a populated loop without overlapping its neighboring conflict gates', () => {
    const corners = [
      { x: 0, z: 0 },
      { x: 0, z: 2 },
      { x: 2, z: 2 },
      { x: 2, z: 0 },
    ];
    const paths = corners.map((_, i) => Array.from({ length: 5 }, (_, n) => corners[(i + n) % 4]!));
    const t = new WorkerTraffic();
    t.rebuild(paths);
    const people = paths.map((p, i) => actor(`${i}`, p, { visible: true }));
    expect(simulate(t, people, 30)).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
    expect(people.every((p) => p.done)).toBe(true);
  });
});
describe('worksite representation', () => {
  it('preserves validated roles and ten distinct stable appearances', () => {
    expect(workerRoles('wood', 4)).toEqual(['saw', 'saw', 'wood-chop', 'wood-chop']);
    expect(workerRoles('wood', 10).filter((r) => r === 'saw')).toHaveLength(6);
    expect(workerRoles('stone', 10)).toEqual([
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
    const looks = Array.from({ length: 10 }, (_, i) => workerAppearance('world:village:site', i));
    expect(new Set(looks.map((l) => JSON.stringify(l))).size).toBe(10);
    expect(workerAppearance('world:village:site', 3)).toEqual(looks[3]);
  });
  it('places all ten workers without overlap and rejects obstacles rather than penetrating them', () => {
    for (const resource of ['wood', 'stone'] as const) {
      const layout = worksiteLayout(resource, 10, { x: 0, z: 0 }, { x: 0, z: -3 }, () => true);
      expect(layout.variant).not.toBe('blocked');
      expect(layout.stations).toHaveLength(10);
      for (const [i, s] of layout.stations.entries())
        for (const q of layout.stations.slice(i + 1))
          expect(Math.hypot(s.x - q.x, s.z - q.z)).toBeGreaterThanOrEqual(0.44);
    }
    expect(worksiteLayout('stone', 10, { x: 0, z: 0 }, { x: 0, z: -3 }, () => false).variant).toBe('blocked');
  });
  it('uses shared compact posts and distinct waiting places when the front cannot fit ten workers', () => {
    const layout = worksiteLayout(
      'stone',
      10,
      { x: 0, z: 0 },
      { x: 0, z: -3 },
      (p) => p.z >= 1.1 || (p.z <= -0.4 && Math.abs(p.x) < 0.75) || (p.x >= 1.2 && p.z >= 0.2 && p.z <= 0.6),
    );
    expect(layout.variant).toBe('compact');
    expect(layout.stations.filter((p) => p.role === 'pick')).toHaveLength(5);
    expect(new Set(layout.stations.filter((p) => p.role === 'pick').map((p) => p.slot)).size).toBe(2);
    for (const [i, s] of layout.stations.entries())
      for (const q of layout.stations.slice(i + 1))
        expect(Math.hypot(s.x - q.x, s.z - q.z)).toBeGreaterThanOrEqual(0.44);
  });
  it('routes installation outside a resource volume and refuses an enclosed station', () => {
    const path = worksiteConnector({ x: 0, z: -1 }, { x: 0, z: 1 }, { x: 0, z: 0 }, (p) => Math.hypot(p.x, p.z) > 0.55);
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(2);
    expect(worksiteConnector({ x: 0, z: -1 }, { x: 0, z: 1 }, { x: 0, z: 0 }, () => false)).toBeNull();
  });
  it('waits at an occupied destination without exploring every aisle on each retry', () => {
    const destination = { x: 4, z: 0 },
      posts = Array.from({ length: 8 }, (_, i) => ({ x: i * 0.6, z: 1 + i * 0.3 }));
    let checks = 0;
    const free = (p: WorkerPoint) => {
      checks++;
      return Math.hypot(p.x - destination.x, p.z - destination.z) > 0.3;
    };
    expect(worksiteConnector({ x: 0, z: 0 }, destination, { x: 2, z: 0 }, free, posts)).toBeNull();
    expect(checks).toBe(1);
    // The next retry must see a newly freed destination, without a stale failure cache.
    expect(worksiteConnector({ x: 0, z: 0 }, destination, { x: 2, z: 0 }, () => true, posts)).toEqual([
      { x: 0, z: 0 },
      destination,
    ]);
  });
});

it('takes both members around the reported right angle all the way to the doorway', () => {
  const path = [
      { x: 0, z: 0, width: 0.5 },
      { x: 1, z: 0, width: 0.5 },
      { x: 3, z: 0, width: 0.8 },
      { x: 3, z: 5.05, width: 0.8 },
    ],
    t = new WorkerTraffic();
  t.rebuild([path]);
  const people = [0, 1].map((member) =>
    actor('pair-' + member, path, { mission: 'pair', member, formation: 0, speed: 0.8 }),
  );
  expect(simulate(t, people, 20)).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
  expect(people.every((p) => p.done)).toBe(true);
  for (const p of people) {
    expect(p.position.x).toBeCloseTo(3);
    expect(p.position.z).toBeCloseTo(5.05);
  }
});
it('crosses two opposing pairs after changing to files without permanent waits', () => {
  const path = [
      { x: 0, z: 0, width: 0.5 },
      { x: 0, z: 1, width: 0.8 },
      { x: 0, z: 9, width: 0.8 },
      { x: 0, z: 10, width: 0.5 },
    ],
    t = new WorkerTraffic();
  t.rebuild([path, [...path].reverse()]);
  const people = [0, 1, 2, 3].map((i) =>
    actor('pair-' + i, i < 2 ? path : [...path].reverse(), {
      mission: i < 2 ? 'out' : 'back',
      member: i % 2,
      formation: 0,
      speed: 0.8,
      direction: i < 2 ? 1 : -1,
    }),
  );
  expect(simulate(t, people, 40)).toBeGreaterThanOrEqual(WORKER_CLEARANCE - 0.006);
  expect(people.every((p) => p.done)).toBe(true);
});

describe('walking at the cost of roads (navigation T1, decision 8)', () => {
  // A straight 25-unit path (10 cells); its middle 10 units (4 cells) are a road.
  const path: WorkerPoint[] = [
    { x: 0, z: 0 },
    { x: 25, z: 0 },
  ];
  const road: WalkFactor = (p) => (p.x > 7.5 && p.x <= 17.5 ? 0.7 : 1);

  it('measures the walking cost once per path and factor, then reads it in O(log n)', () => {
    let calls = 0;
    const counted: WalkFactor = (p) => (calls++, road(p));
    const profile = costProfile(path, counted);
    // One sample per eighth of a cell: 10 cells, 80 samples.
    expect(calls).toBe(80);
    expect(profileCost(profile)).toBeCloseTo(15 + 10 * 0.7, 9);
    expect(costProfile(path, counted)).toBe(profile);
    expect(calls, 'cached: no factor call on reuse').toBe(80);
    expect(distanceAtCost(profile, 7.5)).toBeCloseTo(7.5, 9);
    expect(distanceAtCost(profile, 7.5 + 7)).toBeCloseTo(17.5, 9);
    expect(distanceAtCost(profile, 1e9)).toBe(25);
  });

  it('arrives at the deadline and crosses the road faster, with one factor call per walker and step', () => {
    const traffic = new WorkerTraffic(),
      profile = costProfile(path, road),
      seconds = 10,
      walker = actor('w', path, { speed: profileCost(profile) / seconds, visible: true });
    let calls = 0;
    traffic.factor = (p) => (calls++, road(p));
    traffic.rebuild([path]);
    const crossed: number[] = [];
    let steps = 0;
    for (; steps < (seconds * 1.1) / WORKER_STEP && !walker.done; steps++) {
      traffic.step([walker], steps * WORKER_STEP * 1000);
      if (walker.distance > 7.5 && !crossed.length) crossed.push(steps);
      if (walker.distance > 17.5 && crossed.length === 1) crossed.push(steps);
    }
    expect(calls).toBeLessThanOrEqual(steps);
    // Arrival within two steps of the deadline.
    expect(Math.abs(steps * WORKER_STEP - seconds)).toBeLessThan(2 * WORKER_STEP + 1e-9);
    // 10 road units take 7/22 of the time instead of 10/25.
    const share = ((crossed[1]! - crossed[0]!) * WORKER_STEP) / seconds;
    expect(share).toBeGreaterThan(0.3);
    expect(share).toBeLessThan(0.34);
  });
});

describe('the plan of the passages of long ways', () => {
  /** Zigzags crossing each other: many bends, some within reach of another way. */
  const way = (seed: number, length: number): WorkerPoint[] => {
    let x = seed * 3,
      z = seed,
      state = seed * 7919 + 17;
    return Array.from({ length }, () => {
      state = (state * 48271) % 2147483647;
      x += [0, 0.7, 2.5][state % 3]!;
      z += [-2.5, 0, 0.9, 2.5][(state >> 3) % 4]!;
      return { x, z, width: state % 11 ? 0.8 : 0.5, key: `${x.toFixed(3)}:${z.toFixed(3)}` };
    });
  };

  it('puts together the points within reach of one another, and no others', () => {
    const t = new WorkerTraffic();
    t.rebuild([1, 2, 3, 4].map((seed) => way(seed, 60)));
    const passages = [...t.passages.values()];
    expect(passages.length).toBeGreaterThan(10);
    expect(passages.some((p) => p.points.length > 3)).toBe(true);
    const apart = (a: WorkerPoint, b: WorkerPoint) => Math.hypot(a.x - b.x, a.z - b.z);
    let touching = 0;
    passages.forEach((passage, i) => {
      const reached = new Set([passage.points[0]!]);
      for (const from of reached) for (const p of passage.points) if (apart(from, p) < 1.1) reached.add(p);
      expect(reached.size).toBe(new Set(passage.points).size);
      for (const other of passages.slice(i + 1))
        for (const p of passage.points) for (const q of other.points) if (apart(p, q) < 1.1) touching++;
    });
    expect(touching).toBe(0);
  });

  it('compares a point with its surroundings only, and does not plan the same ways twice', () => {
    const t = new WorkerTraffic(),
      ways = () => [1, 2, 3].map((seed) => way(seed, 800)),
      distances = vi.spyOn(Math, 'hypot');
    try {
      t.rebuild(ways());
      expect(distances.mock.calls.length).toBeLessThan(2400 * 40);
      const planned = [...t.passages.values()];
      distances.mockClear();
      t.rebuild(ways());
      expect(distances).not.toHaveBeenCalled();
      [...t.passages.values()].forEach((p, i) => expect(p).toBe(planned[i]));
    } finally {
      distances.mockRestore();
    }
    // The plan moved with the origin but the ways given did not: planned again.
    const before = [...t.passages.values()][0]!;
    t.shift(5, 0);
    t.rebuild(ways());
    expect([...t.passages.values()][0]).not.toBe(before);
  });

  it('keeps the plan when the origin carries the passages and the ways together', () => {
    // At a chunk border the ways are translated, or projected again from the new origin: a point then
    // differs from the translated one in its last digits, which is not another way.
    const t = new WorkerTraffic(),
      given = () => [1, 2, 3].map((seed) => way(seed, 60)),
      ways = given();
    t.rebuild(ways);
    const planned = [...t.passages.values()],
      drawn = planned.map((p) => p.points.map(({ x, z }) => ({ x, z })));
    expect(planned.length).toBeGreaterThan(10);
    const kept = () => {
      expect(t.passages.size).toBe(planned.length);
      [...t.passages.values()].forEach((p, i) => expect(p).toBe(planned[i]));
    };
    t.shift(80, 80);
    // The plan owns its points: the caller moves its own ways, once.
    expect(ways).toEqual(given());
    const moved = () => given().map((path) => path.map((p) => ({ ...p, x: p.x - 80 + 1e-12, z: p.z - 80 - 1e-12 })));
    t.rebuild(moved());
    kept();
    planned.forEach((passage, i) =>
      passage.points.forEach((q, j) => {
        expect(q.x).toBeCloseTo(drawn[i]![j]!.x - 80, 9);
        expect(q.z).toBeCloseTo(drawn[i]![j]!.z - 80, 9);
      }),
    );
    // A way that really differs, by its place or by what it says of a point, is planned again.
    for (const change of [{ x: moved()[1]![10]!.x + 0.01 }, { width: 0.3 }, { key: 'elsewhere' }]) {
      t.rebuild(moved());
      const before = [...t.passages.values()][0]!,
        changed = moved();
      Object.assign(changed[1]![10]!, change);
      t.rebuild(changed);
      expect([...t.passages.values()][0], JSON.stringify(change)).not.toBe(before);
    }
  });
});

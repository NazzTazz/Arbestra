import { expect, it } from 'vitest';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { desireRoutes, type TravelRoute } from '@arbestra/contracts';
import { roadEdges, VillageRoads } from './village-roads';
import { roadCellSpurs } from './road-cell-links';
import { automaticRoadStrokes, infrastructureSurface, emptyInfrastructure } from '@arbestra/contracts';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { WorldSpace } from './world-space';
import { InfrastructureRenderer } from './infrastructure-renderer';
import { pavedProfiles, roadTileBorders, roadTileRects } from './road-profile';

it('shares excavation across the toric seam and closes every grass-facing edge of bends and junctions', () => {
  const a = { cellX: 63, cellY: 2 },
    b = { cellX: 0, cellY: 2 },
    c = { cellX: 0, cellY: 3 };
  const profiles = pavedProfiles([{ id: 'a', kind: 'building', cells: [a, b, c], destination: c }], 64, 64);
  expect(profiles.get('63:2')).toBe(1);
  expect(profiles.get('0:2')).toBe(6);
  for (const mask of [3, 5, 6, 7, 15]) {
    const rectangles = roadTileRects(mask),
      borders = roadTileBorders(mask);
    for (const e of borders) {
      const x = (e.x0 + e.x1) / 2,
        z = (e.z0 + e.z1) / 2;
      const at = (px: number, pz: number) =>
        rectangles.find((r) => px > r.x0 && px < r.x1 && pz > r.z0 && pz < r.z1)?.dug;
      expect(at(x - e.nx * 0.001, z - e.nz * 0.001)).toBe(true);
      expect(at(x + e.nx * 0.001, z + e.nz * 0.001)).toBe(false);
    }
    expect(borders.length).toBeGreaterThan(0);
  }
});

it('classifies shared building and resource edges without changing route kinds or order', () => {
  const a = { cellX: 63, cellY: 3 },
    b = { cellX: 0, cellY: 3 },
    c = { cellX: 0, cellY: 4 };
  const routes: TravelRoute[] = [
    { id: 'house', kind: 'building', cells: [a, b], destination: b },
    { id: 'stone', kind: 'stone', cells: [a, b, c], destination: c },
    { id: 'garden', kind: 'garden', cells: [c, b], destination: b },
  ];
  const before = JSON.stringify(routes);
  const edges = roadEdges(routes);
  expect(edges).toHaveLength(2);
  expect(edges.filter((e) => e.kind === 'paved')).toHaveLength(1);
  expect(edges.find((e) => e.kind === 'earth')).toEqual({ from: b, to: c, kind: 'earth' });
  expect(roadEdges([...routes].reverse()).sort((x, y) => x.kind.localeCompare(y.kind))).toEqual(
    edges.sort((x, y) => x.kind.localeCompare(y.kind)),
  );
  expect(JSON.stringify(routes)).toBe(before);
});

it('keeps the approved raised stone sidewalks and correctly oriented top faces', () => {
  const routes: TravelRoute[] = [
      {
        id: 'wood',
        kind: 'wood',
        cells: [
          { cellX: 10, cellY: 10 },
          { cellX: 11, cellY: 10 },
        ],
        destination: { cellX: 11, cellY: 10 },
      },
    ],
    world = { widthCells: 512, heightCells: 256 };
  const before = JSON.stringify(routes),
    roads = automaticRoadStrokes(routes, world).map((r) => ({ ...r, material: 'stone-1' as const, border: true }));
  expect(roads.every((r) => r.width === 4 && r.material === 'stone-1' && r.border)).toBe(true);
  const surface = infrastructureSurface(roads, world);
  expect([...surface.values()].filter((p) => p.x === 168)).toHaveLength(8); // 8 sixteenths = 4 subdivisions.
  const engine = new NullEngine(),
    scene = new Scene(engine),
    renderer = new InfrastructureRenderer(scene);
  try {
    renderer.update(
      { ...emptyInfrastructure(), roads },
      new WorldSpace(512, 256, { cellX: 10, cellY: 10 }),
      () => 0,
      false,
      0,
      undefined,
      false,
      [],
      { followTerrain: true },
    );
    const pavement = scene.meshes.find((m) => m.name === 'infrastructure-stone-1')!,
      curbs = scene.meshes.find((m) => m.name === 'infrastructure-border')!;
    expect(pavement.material!.name).toBe('infrastructure-stone-1');
    expect(curbs.material!.name).toBe('infrastructure-border');
    const z = pavement.getVerticesData('position')!.filter((_, i) => i % 3 === 2);
    expect(Math.max(...z) - Math.min(...z)).toBeCloseTo(1.25 - 0.008);
    const edges = curbs.getVerticesData('position')!.filter((_, i) => i % 3 === 2);
    expect(Math.max(...edges) - Math.min(...edges)).toBeGreaterThan(2.45);
    expect(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(2.5);
    const roadY = pavement.getVerticesData('position')!.filter((_, i) => i % 3 === 1),
      curbY = curbs.getVerticesData('position')!.filter((_, i) => i % 3 === 1);
    expect(Math.max(...roadY)).toBeCloseTo(0.003);
    expect(Math.min(...curbY)).toBeCloseTo(0.004);
    expect(Math.max(...curbY) - Math.max(...roadY)).toBeCloseTo(0.061);
    const positions = curbs.getVerticesData('position')!,
      normals = curbs.getVerticesData('normal')!;
    const topNormals = Array.from(positions).flatMap((y, i) =>
      i % 3 === 1 && Math.abs(y - 0.064) < 1e-6 && Math.abs(normals[i]!) > 0.5 ? [normals[i]!] : [],
    );
    expect(topNormals.length).toBeGreaterThan(0);
    expect(topNormals.every((y) => y > 0.99)).toBe(true);
    expect(curbs.getVerticesData('uv')).toHaveLength((positions.length / 3) * 2);
    expect(JSON.stringify(routes)).toBe(before);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('renders automatic earth paths four subdivisions wide without sidewalks', () => {
  const routes: TravelRoute[] = [
      {
        id: 'wood',
        kind: 'wood',
        cells: [
          { cellX: 10, cellY: 10 },
          { cellX: 11, cellY: 10 },
        ],
        destination: { cellX: 11, cellY: 10 },
      },
    ],
    world = { widthCells: 512, heightCells: 256 };
  const before = JSON.stringify(routes),
    roads = automaticRoadStrokes(routes, world);
  expect(roads.every((r) => r.width === 4 && r.material === 'earth' && !r.border)).toBe(true);
  const engine = new NullEngine(),
    scene = new Scene(engine),
    renderer = new VillageRoads(scene);
  try {
    renderer.update(
      'earth',
      routes,
      new WorldSpace(512, 256, { cellX: 10, cellY: 10 }),
      () => ({ code: 1, height: 0 }),
      true,
    );
    const road = scene.meshes.find((m) => m.material?.name === 'infrastructure-earth')!;
    expect(road).toBeDefined();
    expect(scene.meshes.some((m) => m.material?.name === 'infrastructure-border')).toBe(false);
    const y = road.getVerticesData('position')!.filter((_, i) => i % 3 === 1);
    expect(Math.max(...y)).toBeCloseTo(0.015);
    expect(Math.min(...y)).toBeLessThan(0);
    const z = road.getVerticesData('position')!.filter((_, i) => i % 3 === 2);
    expect(Math.max(...z) - Math.min(...z)).toBeCloseTo(1.25);
    expect(JSON.stringify(routes)).toBe(before);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('draws the diagonal desire paths (R2b), across the seam, and the spur of a diagonal junction with a road cell', () => {
  const world = { widthCells: 64, heightCells: 64 },
    space = () => new WorldSpace(64, 64, { cellX: 10, cellY: 10 });
  const diagonals = desireRoutes(
      [
        { cellX: 10, cellY: 10, east: false, south: false, southEast: true },
        { cellX: 12, cellY: 10, east: false, south: false, southWest: true },
        { cellX: 63, cellY: 63, east: false, south: false, southEast: true },
      ],
      world,
    ),
    cardinal = desireRoutes(
      [
        { cellX: 10, cellY: 10, east: true, south: false },
        { cellX: 11, cellY: 10, east: false, south: true },
      ],
      world,
    );
  expect(diagonals).toHaveLength(3);
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const vertices = (routes: TravelRoute[], stubs: TravelRoute[] = []) => {
    const renderer = new VillageRoads(scene);
    try {
      renderer.update('earth', routes, space(), () => ({ code: 1, height: 0 }), true, undefined, undefined, stubs);
      return scene.meshes
        .filter((m) => m.material?.name === 'infrastructure-earth')
        .flatMap((m) => [...(m.getVerticesData('position') ?? [])]);
    } finally {
      renderer.dispose();
    }
  };
  try {
    const alone = vertices(diagonals),
      plain = vertices(cardinal);
    expect(alone.length).toBeGreaterThan(0);
    expect(plain.length).toBeGreaterThan(0);
    expect(vertices([...cardinal, ...diagonals]).length).toBeGreaterThan(plain.length);
    // A diagonal stub (road cell at 11:11): the arm of 10:10 to the corner, and its spur into the
    // road cell's corner, nothing more.
    const stub = { ...diagonals[0]!, id: 'link' };
    expect(vertices([], [stub]).length).toBeGreaterThan(0);
    const spur = roadCellSpurs([stub], world);
    expect(spur.map((s) => s.points)).toEqual([
      [
        { x: 87, y: 87 },
        { x: 84, y: 84 },
      ],
    ]);
    // The spur stays in the corner of the road cell, short of its centre band's corner (±2/8).
    const surface = infrastructureSurface(spur, world);
    for (const p of surface.values()) {
      expect(p.x).toBeGreaterThanOrEqual(168 - 4);
      expect(p.y).toBeGreaterThanOrEqual(168 - 4);
      expect(p.x + p.y).toBeLessThan(2 * 176 - 2);
    }
    expect(roadCellSpurs(cardinal, world)).toEqual([]);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('lets go of the route lists and ground closures that later updates replaced', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const engine = new NullEngine(),
    scene = new Scene(engine),
    paths = new VillageRoads(scene),
    space = new WorldSpace(64, 64, { cellX: 10, cellY: 10 });
  try {
    // Built in a function of its own, so that the test keeps none of what it hands over.
    const update = (i: number) => {
      // The paths change one time in two: the other time, the same cells come in new arrays.
      const end = { cellX: 12 + (Math.floor(i / 2) % 5), cellY: 10 },
        cells = [{ cellX: 10, cellY: 10 }, end],
        route = (id: string): TravelRoute => ({ id, kind: 'building', cells, destination: end }),
        routes = [route('path')],
        stubs: TravelRoute[] = [
          {
            ...route('stub'),
            cells: [
              { cellX: 10, cellY: 10 },
              { cellX: 11, cellY: 11 },
            ],
          },
        ],
        ground = () => ({ code: 1, height: 0 });
      paths.update('earth', routes, space, ground, true, 'publication-' + i, undefined, stubs);
      return [routes, routes[0]!, cells, stubs, ground].map((held) => new WeakRef<object>(held));
    };
    const replaced = Array.from({ length: 40 }, (_, i) => update(i));
    // References made in the current turn of the event loop are kept until it ends.
    await new Promise((resolve) => setImmediate(resolve));
    collect();
    expect(scene.meshes.length).toBeGreaterThan(0);
    expect(replaced.slice(0, -1).flatMap((refs) => refs.filter((ref) => ref.deref()))).toHaveLength(0);
    // The last list is the one the paths are drawn from: kept.
    expect(replaced.at(-1)![0]!.deref()).toBeDefined();
  } finally {
    paths.dispose();
    scene.dispose();
    engine.dispose();
  }
});

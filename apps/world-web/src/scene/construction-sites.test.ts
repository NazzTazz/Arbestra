import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { AssetContainer } from '@babylonjs/core/assetContainer';
import { Scene } from '@babylonjs/core/scene';
import type { VillageCell, VillageState } from '@arbestra/contracts';
import { encodeBuildingAsset } from './building-asset-format';
import { buildingAssets } from './building-assets';
import {
  CONSTRUCTION_VERSION,
  decodeTrack,
  encodeTrack,
  Gesture,
  NEVER,
  sampleTrack,
  type BuilderTrack,
  type ConstructionSiteData,
} from './construction-format';
import { CONSTRUCTION_CLOCK } from './construction-shader';
import { ConstructionGround, ConstructionSites, type SiteHooks } from './construction-sites';
import { buildYard, rectGap } from './construction-yard';
import { DemolitionTint } from './demolition-tint';
import { Held } from './crew-figures';

const KEY = 'test-1-chantier',
  SECONDS = 100,
  APRON = { x0: -1.66, x1: 1.66, z0: -1.66, z1: 1.66 },
  START = Date.parse('2026-12-23T10:00:00.000Z'),
  /** Ten times longer than nominal. */
  DURATION = 1_000_000;

/** A builder that walks, climbs, lays, hammers, then waits. */
function track(side: number) {
  const samples = SECONDS * 20 + 1,
    data: BuilderTrack = {
      samples,
      x: new Float32Array(samples),
      y: new Float32Array(samples),
      z: new Float32Array(samples),
      tx: new Float32Array(samples),
      ty: new Float32Array(samples),
      tz: new Float32Array(samples),
      gesture: new Uint8Array(samples),
    };
  for (let i = 0; i < samples; i++) {
    const s = i / 20,
      gesture =
        s < 20 ? Gesture.Walk : s < 30 ? Gesture.Climb : s < 60 ? Gesture.Lay : s < 90 ? Gesture.Hammer : Gesture.Idle;
    data.x[i] = side * 1.3;
    data.z[i] = s < 20 ? -1.4 + s / 10 : 0.6;
    data.y[i] = s < 20 ? 0 : s < 30 ? (s - 20) / 8 : 1.25;
    data.tx[i] = 0;
    data.ty[i] = data.y[i]! + 0.5;
    data.tz[i] = data.z[i]!;
    data.gesture[i] = gesture;
  }
  return encodeTrack(data);
}
const builders: [ReturnType<typeof track>, ReturnType<typeof track>] = [track(-1), track(1)];
/** What a test adds to the works of the model. */
let more: Partial<ConstructionSiteData> = {};

function model(scene: Scene) {
  const container = new AssetContainer(scene),
    root = new Mesh('template', scene),
    material = new StandardMaterial('stone', scene);
  root.metadata = {
    constructionSite: {
      version: CONSTRUCTION_VERSION,
      seconds: SECONDS,
      apron: APRON,
      gates: [
        { x: -0.63, z: -1.85 },
        { x: 0.63, z: -1.85 },
        { x: -0.63, z: 1.85 },
        { x: 0.63, z: 1.85 },
      ],
      phases: [],
      woodFrom: 50,
      builders,
      ...more,
    },
  };
  container.meshes.push(root);
  for (const role of ['building', 'scaffold', 'stone-stock', 'wood-stock'] as const) {
    const mesh = MeshBuilder.CreateBox(role, {}, scene);
    mesh.parent = root;
    mesh.material = material;
    mesh.metadata = { construction: { role, pieces: [24, -NEVER, NEVER, 0, 0, 0, 0, 1, 1] } };
    container.meshes.push(mesh);
  }
  container.materials.push(material);
  container.removeAllFromScene();
  return container;
}

let engine: NullEngine, scene: Scene, hooks: SiteHooks & { free: ReturnType<typeof vi.fn> };
let heightCalls = 0;

beforeEach(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
  scene.activeCamera = new ArcRotateCamera('camera', 0, 1, 20, Vector3.Zero(), scene);
  buildingAssets[KEY] = { url: 'test', bytes: 0 };
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(encodeBuildingAsset({ meshes: [] }).slice().buffer, { headers: { 'content-encoding': 'gzip' } }),
    ),
  );
  vi.spyOn(SceneLoader, 'LoadAssetContainerAsync').mockImplementation(async () => model(scene));
  // Time stands still: a yard is placed within its frame, unless a test lets the clock run.
  vi.spyOn(performance, 'now').mockReturnValue(0);
  heightCalls = 0;
  hooks = {
    free: vi.fn(() => true),
    path: () => false,
    height: () => {
      heightCalls++;
      return 0;
    },
    surroundings: () => 'same',
  };
});
afterEach(() => {
  scene.dispose();
  engine.dispose();
  delete buildingAssets[KEY];
  more = {};
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const materials = () => {
  const material = (name: string) => new StandardMaterial(name, scene);
  return {
    skin: [0, 1, 2].map((i) => material(`skin-${i}`)),
    clothes: [0, 1, 2, 3, 4].map((i) => material(`clothes-${i}`)),
    hair: [0, 1, 2].map((i) => material(`hair-${i}`)),
    pants: material('pants'),
    white: material('white'),
    stone: material('load-stone'),
    timber: material('load-timber'),
  };
};
const works = (id: string, started = START): VillageCell =>
  ({
    building: {
      id,
      status: 'under-construction',
      constructionStartedAt: new Date(started).toISOString(),
      constructionCompletesAt: new Date(started + DURATION).toISOString(),
    },
  }) as unknown as VillageCell;
const ORIGIN = { x: 0, z: 0 };
async function open(cells: VillageCell[], places: Array<[number, number, number?]>, sites = newSites()) {
  sites.publish(cells);
  const roots = cells.map((cell, i) => {
    const root = new Mesh(`factory-${cell.building!.id}`, scene),
      [x, z, turns = 0] = places[i]!;
    root.position.set(x, 0, z);
    root.rotation.y = (turns * Math.PI) / 2;
    root.metadata = { siteId: cell.building!.id };
    sites.add(root, KEY, cell.building!.id);
    return root;
  });
  await vi.waitFor(() => expect(roots.every((r) => r.metadata.assetState === 'ready')).toBe(true));
  return { sites, roots };
}
function newSites() {
  return new ConstructionSites(scene, materials(), hooks);
}
/** Frames a sixtieth apart from `at` nominal seconds of works started at `START`, once every yard
 * is placed. */
function run(sites: ConstructionSites, at: number, frames: number, view = ORIGIN) {
  for (let frame = 0; frame < 60; frame++) sites.animate(START + at * 10_000, true, 1, view);
  for (let frame = 0; frame < frames; frame++) sites.animate(START + at * 10_000 + frame * 16, true, 1, view);
}
const part = (root: Mesh, name: string) =>
  root.getChildMeshes().find((m) => m.name.endsWith(name)) as unknown as InstancedMesh;
const stock = (id: string, kind: 'stone' | 'wood') =>
  scene
    .getTransformNodeByName(`construction-${id}`)!
    .getChildMeshes(true, (n) => n.name.endsWith(`-${kind}-stock`))[0]!;
const figures = (id: string) =>
  scene.getTransformNodeByName(`construction-${id}-crew`)!.getChildren((n) => n.isEnabled(), true);
/** The builders drawn in the last frame: where, and what they hold. */
function drawn() {
  const mesh = scene.getMeshByName('construction-crews') as Mesh | null;
  if (!mesh?.isEnabled()) return [];
  const inner = mesh as unknown as {
      _userThinInstanceBuffersStorage: { data: { crewLook: Float32Array } };
      _thinInstanceDataStorage: { matrixData: Float32Array };
    },
    at = inner._thinInstanceDataStorage.matrixData,
    look = inner._userThinInstanceBuffersStorage.data.crewLook;
  return Array.from({ length: mesh.thinInstanceCount }, (_, k) => ({
    x: at[16 * k + 12]!,
    z: at[16 * k + 14]!,
    held: look[4 * k + 3]!,
  }));
}
const holding = (held: Held) => drawn().filter((builder) => builder.held === held).length;
const figure = (id: string, index: number) => scene.getTransformNodeByName(`construction-${id}-figure-${index}`)!;

it('sets each works to its own time from the server dates, and stops at the finished house', async () => {
  const { sites, roots } = await open(
    [works('a'), works('b', START - 300_000)],
    [
      [-5, 0],
      [5, 0],
    ],
  );
  run(sites, 40, 2);
  const clock = (root: Mesh) => part(root, '-building').instancedBuffers[CONSTRUCTION_CLOCK] as number;
  expect(clock(roots[0]!)).toBeCloseTo(41, 2);
  expect(clock(roots[1]!)).toBeCloseTo(71, 2);
  // The same model, hence the same source: two clocks all the same.
  expect(part(roots[0]!, '-building').sourceMesh).toBe(part(roots[1]!, '-building').sourceMesh);
  expect(stock('a', 'stone').isEnabled()).toBe(true);
  expect((stock('a', 'wood') as InstancedMesh).instancedBuffers[CONSTRUCTION_CLOCK]).toBeCloseTo(41, 2);
  run(sites, 500, 2);
  expect(clock(roots[0]!)).toBe(SECONDS + 1);
  expect(scene.getTransformNodeByName('construction-a-crew')!.isEnabled()).toBe(false);
});

it('shows a reloaded page the same works, at the same point', async () => {
  const first = await open([works('a')], [[0, 0]]);
  run(first.sites, 25, 120);
  const seen = () =>
    [0, 1, 2, 3, 4].map((i) =>
      figure('a', i)
        ?.position.asArray()
        .map((v) => v.toFixed(2)),
    );
  const before = seen();
  first.sites.dispose();
  first.roots[0]!.dispose(false, false);
  const second = await open([works('a')], [[0, 0]]);
  run(second.sites, 25, 120);
  expect(seen()).toEqual(before);
  second.sites.dispose();
});

it('walks, lays, hammers and carries: builders on their tracks, loads between stock and works', async () => {
  const { sites } = await open([works('a')], [[0, 0]]);
  run(sites, 10, 2);
  expect(figures('a')).toHaveLength(5);
  expect(figure('a', 0).position.x).toBeCloseTo(-1.3, 3);
  expect(figure('a', 0).position.y).toBeCloseTo(0.215, 3);
  // The mason alone strikes.
  expect(holding(Held.Mallet)).toBe(1);
  run(sites, 45, 2);
  expect(figure('a', 1).position.y).toBeCloseTo(1.25 + 0.215, 3);
  run(sites, 70, 2);
  expect(holding(Held.Mallet)).toBeGreaterThan(1);
  // Carriers take stone, then timber, and never carry both.
  const loads = new Set<string>();
  for (const at of [20, 70]) {
    for (let k = 0; k < 40; k++) {
      sites.animate(START + at * 10_000 + k * 500, true, 1, ORIGIN);
      if (holding(Held.Block)) loads.add(`${at}:stone`);
      if (holding(Held.Plank)) loads.add(`${at}:timber`);
    }
  }
  expect([...loads].sort()).toEqual(['20:stone', '70:timber']);
  sites.dispose();
});

it('lets a rebel in for a while, once everybody has stopped', async () => {
  const own = decodeTrack(track(0));
  for (let i = 0; i < own.samples; i++) {
    own.z[i] = 2.3;
    own.y[i] = 0.56;
    own.tz[i] = 2;
    own.gesture[i] = i / 20 < 85 || i / 20 > 95 ? Gesture.Away : Gesture.Paint;
  }
  more = { rebel: encodeTrack(own), rest: 75 };
  const { sites } = await open([works('a')], [[0, 0]]);
  run(sites, 74, 2);
  expect(figures('a')).toHaveLength(5);
  expect(holding(Held.Brush)).toBe(0);
  heightCalls = 0;
  run(sites, 90, 1);
  expect(figures('a')).toHaveLength(6);
  expect(heightCalls).toBeLessThanOrEqual(61 * 6);
  expect(holding(Held.Brush)).toBe(1);
  expect(figure('a', 5).position.y).toBeCloseTo(0.56 + 0.215, 3);
  // The carriers wait by their stock and the mason has put the mallet down.
  const carriers = () => [2, 3].map((k) => figure('a', k).position.asArray().join());
  const before = carriers();
  for (let k = 0; k < 40; k++) {
    sites.animate(START + 900_000 + k * 500, true, 1, ORIGIN);
    expect([holding(Held.Block), holding(Held.Plank), holding(Held.Mallet)]).toEqual([0, 0, 0]);
  }
  expect(carriers()).toEqual(before);
  run(sites, 97, 2);
  expect(figures('a')).toHaveLength(5);
  sites.dispose();
});

it('puts three crews at work on ground of their own, without asking the village for any', async () => {
  const yard = buildYard({
    apron: APRON,
    gates: [
      { x: -0.63, z: -1.85 },
      { x: 0.63, z: -1.85 },
    ],
    stone: true,
    wood: true,
    free: () => true,
    path: () => false,
    height: () => 0,
  });
  more = { crews: [-3, 3, -5, 5].map(track), yard };
  const { sites } = await open([works('a')], [[0, 0]]);
  run(sites, 40, 2);
  expect(hooks.free).not.toHaveBeenCalled();
  for (const kind of ['stone', 'wood'] as const) {
    const { x, z } = stock('a', kind).position;
    expect([x, z]).toEqual([yard[kind]!.x, yard[kind]!.z]);
  }
  // Six builders, two carriers and a mason: one look at the ground each at most.
  expect(figures('a')).toHaveLength(9);
  expect(drawn()).toHaveLength(9);
  heightCalls = 0;
  run(sites, 40, 100);
  expect(heightCalls).toBeLessThanOrEqual(160 * 9);
  expect([6, 7, 8, 9].map((k) => figure('a', k).position.x)).toEqual(
    [-3.9, 3.9, -6.5, 6.5].map((x) => expect.closeTo(x, 2)),
  );
  // The village changed around: the yard stays where it is.
  hooks.surroundings = () => 'changed';
  sites.refresh();
  run(sites, 41, 2);
  expect(hooks.free).not.toHaveBeenCalled();
  sites.dispose();
});

it('reads a track kept at one sample out of two as the whole one', () => {
  const whole = decodeTrack(track(1)),
    half = decodeTrack(encodeTrack(whole, 2)),
    point = () => ({ x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, gesture: Gesture.Idle });
  expect(half.samples).toBe(Math.ceil(whole.samples / 2));
  for (const at of [3.05, 19, 24.3, 61, 99]) {
    const a = sampleTrack(whole, at, point()),
      b = sampleTrack(half, at, point());
    expect(b.gesture).toBe(a.gesture);
    for (const axis of ['x', 'y', 'z', 'tz'] as const) expect(b[axis]).toBeCloseTo(a[axis], 2);
  }
});

it('spreads the placing of a yard over the frames', async () => {
  const { sites } = await open([works('a')], [[0, 0]]);
  // Each look at the clock is a millisecond later: two or three short steps a frame.
  let clock = 0;
  vi.mocked(performance.now).mockImplementation(() => clock++);
  let most = 0,
    placed = 0;
  for (let frame = 1; !placed && frame < 2000; frame++) {
    const asked = hooks.free.mock.calls.length;
    sites.animate(START + 400_000, true, 1, ORIGIN);
    most = Math.max(most, hooks.free.mock.calls.length - asked);
    if (stock('a', 'wood').isEnabled()) placed = frame;
  }
  expect(placed).toBeGreaterThan(50);
  expect(most).toBeLessThanOrEqual(3 * 16);
  run(sites, 40, 2);
  expect(figures('a')).toHaveLength(5);
  sites.dispose();
});

it('keeps a turned house and its stocks on free ground', async () => {
  // Only the east of the house is free, whatever way it faces.
  hooks.free.mockImplementation((x: number, _: number, r: number) => x - r > 1.7);
  const { sites } = await open([works('a')], [[0, 0, 1]]);
  run(sites, 40, 2);
  for (const kind of ['stone', 'wood'] as const) {
    const mesh = stock('a', kind);
    expect(mesh.isEnabled()).toBe(true);
    mesh.computeWorldMatrix(true);
    expect(mesh.getAbsolutePosition().x).toBeGreaterThan(1.9);
  }
  sites.dispose();
});

it('leaves two builders alone when nothing is free', async () => {
  hooks.free.mockReturnValue(false);
  const { sites } = await open([works('a')], [[0, 0]]);
  run(sites, 40, 2);
  expect(figures('a').map((f) => f.name)).toEqual(['construction-a-figure-0', 'construction-a-figure-1']);
  expect(stock('a', 'stone').isEnabled()).toBe(false);
  expect(stock('a', 'wood').isEnabled()).toBe(false);
  sites.dispose();
});

it('gives the passage between two works to the older one, and keeps their stocks apart', async () => {
  const { sites } = await open(
    [works('young', START), works('old', START - 100_000)],
    [
      [0, 0],
      [2.5, 0],
    ],
  );
  run(sites, 40, 4);
  const names = (id: string) => figures(id).map((f) => f.name.split('-').at(-1));
  expect(names('old')).toContain('1');
  expect(names('old')).toContain('0');
  // The younger works on the west keeps its +x builder out of the shared passage.
  expect(names('young')).toContain('0');
  expect(names('young')).not.toContain('1');
  for (const mine of ['stone', 'wood'] as const)
    for (const other of ['stone', 'wood'] as const) {
      const a = stock('young', mine),
        b = stock('old', other);
      a.computeWorldMatrix(true);
      b.computeWorldMatrix(true);
      const bounds = b.getBoundingInfo().boundingBox,
        p = a.getAbsolutePosition();
      expect(
        rectGap(p.x, p.z, {
          x0: bounds.minimumWorld.x,
          x1: bounds.maximumWorld.x,
          z0: bounds.minimumWorld.z,
          z1: bounds.maximumWorld.z,
        }),
      ).toBeGreaterThan(0);
    }
  sites.dispose();
});

it('shares that passage whichever way the two houses face', async () => {
  // Turned by a quarter, the younger house has its +x side to the south, against the older one.
  const { sites } = await open(
    [works('young', START), works('old', START - 100_000)],
    [
      [0, 0, 1],
      [0, -2.5],
    ],
  );
  run(sites, 40, 4);
  expect(figures('young').map((f) => f.name)).toContain('construction-young-figure-0');
  expect(figures('young').map((f) => f.name)).not.toContain('construction-young-figure-1');
  expect(figures('old').map((f) => f.name)).toContain('construction-old-figure-1');
  sites.dispose();
});

it('animates six teams at most, the nearest, at a bounded cost a frame', async () => {
  const cells = Array.from({ length: 10 }, (_, i) => works(`w${i}`, START + i)),
    { sites, roots } = await open(
      cells,
      cells.map((_, i) => [i * 20, 0]),
    );
  run(sites, 40, 10);
  const placed = hooks.free.mock.calls.length;
  expect(placed).toBeGreaterThan(0);
  for (let frame = 0; frame < 200; frame++) {
    // A publication a second: nothing moved, nothing is placed again.
    if (frame % 60 === 0) sites.publish(cells);
    heightCalls = 0;
    sites.animate(START + 40 * 10_000 + frame * 16, true, 1, { x: 180, z: 0 });
    const shown = roots.flatMap((_, i) =>
      scene.getTransformNodeByName(`construction-w${i}-crew`)!.isEnabled() ? [{ i, team: figures(`w${i}`) }] : [],
    );
    expect(shown.map((s) => s.i)).toEqual([4, 5, 6, 7, 8, 9]);
    expect(heightCalls).toBeLessThanOrEqual(shown.reduce((n, s) => n + s.team.length, 0));
  }
  expect(hooks.free.mock.calls.length).toBe(placed);
  sites.dispose();
});

it('draws every crew in one mesh, each builder where its figure is', async () => {
  const { sites, roots } = await open(
    [works('a'), works('b')],
    [
      [-10, 0],
      [10, 0, 1],
    ],
  );
  run(sites, 40, 2);
  expect([figures('a').length, figures('b').length]).toEqual([5, 5]);
  // However many crews, one mesh to sort and one draw.
  expect(scene.meshes.filter((m) => /crew|figure/.test(m.name))).toHaveLength(1);
  const at = (p: { x: number; z: number }) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`,
    figuresAt = ['a', 'b'].flatMap((id) => [0, 1, 2, 3, 4].map((k) => at(figure(id, k).getAbsolutePosition())));
  expect(new Set(figuresAt).size).toBe(10);
  expect(drawn().map(at).sort()).toEqual(figuresAt.sort());
  // Nothing is left behind once the works are gone.
  for (const root of roots) root.dispose(false, false);
  sites.animate(START + 400_100, true, 1, ORIGIN);
  expect(drawn()).toHaveLength(0);
  sites.dispose();
});

it('animates no crew out of the picture', async () => {
  const { sites } = await open(
    [works('seen'), works('behind')],
    [
      [0, 0],
      [-40, 0],
    ],
  );
  // One plane: only what lies east of x = -10 is in the picture.
  vi.spyOn(scene, 'frustumPlanes', 'get').mockReturnValue([new Plane(1, 0, 0, 10)]);
  run(sites, 40, 2);
  expect(figures('seen')).toHaveLength(5);
  expect(scene.getTransformNodeByName('construction-behind-crew')!.isEnabled()).toBe(false);
  heightCalls = 0;
  sites.animate(START + 400_100, true, 1, { x: -40, z: 0 });
  expect(heightCalls).toBeLessThanOrEqual(5);
  // Its works go on: only the crew is off.
  expect(stock('behind', 'wood').isEnabled()).toBe(true);
  // At the edge of the picture, only the figures that are in it.
  vi.spyOn(scene, 'frustumPlanes', 'get').mockReturnValue([new Plane(1, 0, 0, 0)]);
  run(sites, 40, 2);
  expect(drawn().every(({ x }) => x > -0.9)).toBe(true);
  const [west, east] = [figure('seen', 0), figure('seen', 1)];
  expect([west.position.x, east.position.x]).toEqual([expect.closeTo(-1.3), expect.closeTo(1.3)]);
  expect([west.isEnabled(), east.isEnabled()]).toEqual([false, true]);
  sites.dispose();
});

it('hides every team when villagers are still, and fades them with the zoom', async () => {
  const { sites } = await open([works('a')], [[0, 0]]);
  run(sites, 40, 2);
  const crews = scene.getMeshByName('construction-crews')!;
  expect([crews.visibility, drawn().length]).toEqual([1, 5]);
  sites.animate(START + 400_100, true, 0.5, ORIGIN);
  expect(crews.visibility).toBe(0.5);
  sites.animate(START + 400_200, false, 0.5, ORIGIN);
  expect(drawn()).toHaveLength(0);
  expect(scene.getTransformNodeByName('construction-a-crew')!.isEnabled()).toBe(false);
  sites.dispose();
});

it('follows a rebase of the local frame without placing again', async () => {
  const { sites, roots } = await open([works('a')], [[10, 0]]);
  run(sites, 40, 2);
  const mesh = stock('a', 'wood'),
    before = mesh.computeWorldMatrix(true).getTranslation().clone(),
    calls = hooks.free.mock.calls.length;
  roots[0]!.position.x -= 7.5;
  sites.refresh();
  run(sites, 40, 2);
  expect(mesh.computeWorldMatrix(true).getTranslation().x).toBeCloseTo(before.x - 7.5, 5);
  expect(hooks.free.mock.calls.length).toBe(calls);
  sites.dispose();
});

it('draws the same crew in the frame that rebases the local frame', async () => {
  const { sites, roots } = await open(
    [works('a'), works('behind')],
    [
      [0, 0],
      [0, 300],
    ],
  );
  run(sites, 40, 2);
  scene.render();
  const camera = scene.activeCamera as ArcRotateCamera,
    frame = (at: number) => {
      sites.animate(START + 400_000 + at, true, 1, camera.target);
      return drawn().length;
    };
  expect(frame(16)).toBe(5);
  // As the scene does: everything moves by a chunk, and the next render is still to come.
  camera.target.x -= 80;
  camera.position.x -= 80;
  for (const root of roots) root.position.x -= 80;
  sites.shift(80, 0);
  expect(frame(32)).toBe(5);
  expect(figures('a')).toHaveLength(5);
  scene.render();
  expect(frame(48)).toBe(5);
  sites.dispose();
});

it('walks every figure from the stone to the timber, without a jump', async () => {
  const { sites } = await open([works('a')], [[0, 0]]);
  run(sites, 48, 2);
  const at = () => [2, 3, 4].map((k) => figure('a', k).position.clone());
  let last = at(),
    furthest = 0;
  for (let ms = 32; ms < 60_000; ms += 40) {
    sites.animate(START + 480_000 + ms, true, 1, ORIGIN);
    expect(figures('a')).toHaveLength(5);
    const now = at();
    now.forEach((p, k) => (furthest = Math.max(furthest, Vector3.Distance(p, last[k]!))));
    last = now;
  }
  // A metre a second.
  expect(furthest).toBeLessThan(0.06);
  sites.dispose();
});

it('dresses the demolition red in the same moment of the works', async () => {
  const { sites, roots } = await open([works('a')], [[0, 0]]);
  run(sites, 40, 2);
  const tint = new DemolitionTint(scene);
  tint.tint('building:a', roots);
  sites.follow(roots[0]!);
  const copy = part(roots[0]!, '-building').getChildMeshes()[0] as InstancedMesh;
  expect(copy.instancedBuffers[CONSTRUCTION_CLOCK]).toBeCloseTo(41, 2);
  run(sites, 60, 1);
  expect(copy.instancedBuffers[CONSTRUCTION_CLOCK]).toBeCloseTo(61, 6);
  tint.dispose();
  run(sites, 70, 1);
  sites.dispose();
});

it('leaves nothing behind a works that ends, is cancelled or is demolished', async () => {
  const { sites, roots } = await open(
    [works('a'), works('b')],
    [
      [0, 0],
      [20, 0],
    ],
  );
  run(sites, 40, 4);
  const left = () => [
    ...scene.meshes.filter((m) => m instanceof InstancedMesh),
    ...scene.transformNodes.filter((n) => n.name.startsWith('construction-')),
  ];
  expect(left().length).toBeGreaterThan(0);
  roots[0]!.dispose(false, false);
  expect(left().some((n) => n.name.startsWith('construction-a'))).toBe(false);
  run(sites, 41, 2);
  sites.dispose();
  roots[1]!.dispose(false, false);
  expect(left()).toEqual([]);
  expect(scene.meshes.filter((m) => m.name.startsWith('construction-'))).toEqual([]);
});

it('ignores a model that arrives after its works are gone', async () => {
  const sites = newSites();
  sites.publish([works('a')]);
  const root = new Mesh('factory-a', scene);
  sites.add(root, KEY, 'a');
  root.dispose(false, false);
  await vi.waitFor(() => expect(SceneLoader.LoadAssetContainerAsync).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(scene.meshes.filter((m) => m instanceof InstancedMesh)).toEqual([]);
  expect(scene.getTransformNodeByName('construction-a')).toBeNull();
  sites.animate(START, true, 1, ORIGIN);
  sites.dispose();
});

it('reads paths and neighbours from a publication, round the torus', () => {
  const state = {
      world: { widthCells: 10, heightCells: 10 },
      cells: [{ cellX: 9, cellY: 0, building: { id: 'house' }, footprint: null }],
      region: {
        features: [
          { id: 'rock', type: 'stone', cellX: 1, cellY: 1, deposit: { cleared: false } },
          { id: 'grove', type: 'woodland', cellX: 2, cellY: 0, deposit: null },
          { id: 'gone', type: 'stone', cellX: 0, cellY: 2, deposit: { cleared: true } },
        ],
      },
      roadCells: [{ cellX: 0, cellY: 9 }],
    } as unknown as VillageState,
    ground = (equipment: Array<{ x: number; y: number }> = []) =>
      new ConstructionGround(state, [{ cells: [{ cellX: 2, cellY: 2 }] }] as never, equipment),
    revision = () => 1;
  expect(ground().path(10, -1)).toBe(true);
  expect(ground().path(2.2, 1.8)).toBe(true);
  expect(ground().path(5, 5)).toBe(false);
  expect([ground().rock(11, 1), ground().rock(2, 0), ground().rock(0, 2)]).toEqual([true, false, false]);
  const around = ground().signature(0, 0, revision);
  expect(around).toContain('house');
  expect(around).toContain('rock');
  expect(ground().signature(0, 0, revision)).toBe(around);
  expect(ground([{ x: 8, y: 8 }]).signature(0, 0, revision)).not.toBe(around);
  expect(ground().signature(0, 0, (x) => (x === 8 ? 2 : 1))).not.toBe(around);
  expect(ground().signature(5, 5, revision)).not.toContain('house');
});

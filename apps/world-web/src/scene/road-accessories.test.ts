import { readFileSync } from 'node:fs';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { PLAZA_JOINED_SHAPES, type RoadAccessoryView } from '@arbestra/contracts';
import { readGlb } from './glb';
import { ROAD_ACCESSORIES_URL, RoadAccessories, unpacked } from './road-accessories';
import { WorldSpace } from './world-space';

const download = readFileSync(new URL(`../../public${ROAD_ACCESSORIES_URL}`, import.meta.url)),
  file = gunzipSync(download);
const bytes = () => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const view = (column: number, kind: RoadAccessoryView['kind'], quarterTurns = 0): RoadAccessoryView => ({
  id: `${column}:4`,
  cellX: column,
  cellY: 4,
  kind,
  quarterTurns,
});

async function village(run: (accessories: RoadAccessories, scene: Scene, fetched: () => number) => Promise<void>) {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'data:,', revokeObjectURL: () => {} }));
  const engine = new NullEngine(),
    scene = new Scene(engine),
    models = vi.fn(async () => bytes()),
    accessories = new RoadAccessories(scene, models);
  try {
    await run(accessories, scene, () => models.mock.calls.length);
  } finally {
    accessories.dispose();
    scene.dispose();
    engine.dispose();
  }
}
const loaded = () => new Promise((done) => setTimeout(done));

it('stays a small download', () => {
  expect(download.byteLength).toBeLessThan(400_000);
});

it('unpacks the file, or takes it as it is when the browser already did', async () => {
  const packed = new Uint8Array(download).buffer;
  expect(Buffer.from(await unpacked(packed)).equals(file)).toBe(true);
  expect(Buffer.from(await unpacked(bytes())).equals(file)).toBe(true);
});

it('holds every shape of the hedges and planters, a far one for each model but the bench', () => {
  const { nodes, images } = readGlb(bytes());
  expect([...nodes.keys()].sort()).toEqual(
    ['hedge', 'planter-high', 'planter-low']
      .flatMap((family) => Object.keys(PLAZA_JOINED_SHAPES).map((shape) => `${family}-${shape}`))
      .concat('bush-round')
      .flatMap((kind) => [kind, `${kind}-far`])
      .concat('bench')
      .sort(),
  );
  expect([...images.keys()].sort()).toEqual(['feuillage', 'rameaux']);
  // The bench is centred on its place: a quarter of a cell deep, half a cell long (2.5 units a cell).
  const { positions } = nodes.get('bench')![0]!,
    reach = (axis: number) => Math.max(...positions.filter((_, i) => i % 3 === axis).map(Math.abs));
  expect(reach(0)).toBeLessThan(2.5 / 8);
  expect(reach(2)).toBeLessThan(2.5 / 4);
});

it('loads nothing for braziers, then one instance per accessory, and touches the changed ones only', () =>
  village(async (accessories, scene, fetched) => {
    const space = new WorldSpace(64, 64, { cellX: 0, cellY: 0 }),
      ground = vi.fn(() => 1);
    accessories.update([view(1, 'brazier')], space, ground, 'a');
    expect(fetched()).toBe(0);
    const views = [view(1, 'bush-cube'), view(2, 'bench', 1), view(3, 'planter-low')];
    // Asked for before the models are there: placed when they come.
    expect(accessories.update(views, space, ground, 'a')).toBe(0);
    await loaded();
    expect(fetched()).toBe(1);
    expect(accessories.count).toBe(3);
    const hedge = accessories.meshesOf('1:4');
    expect(hedge).toHaveLength(2);
    // The same state costs nothing, not even a reading of the ground.
    ground.mockClear();
    expect(accessories.update(views, space, ground, 'a')).toBe(0);
    expect(ground).not.toHaveBeenCalled();
    const before = scene.meshes.length;
    // The turned bench is replaced (two), the planter goes (one).
    expect(accessories.update([views[0]!, view(2, 'bench', 2)], space, ground, 'a')).toBe(3);
    expect(accessories.meshesOf('1:4')).toEqual(hedge);
    expect(accessories.meshesOf('2:4')[0]!.rotation.y).toBeCloseTo(-2 * Math.PI);
    expect(scene.meshes.length).toBe(before - 1);
    expect(accessories.update([], space, ground, 'a')).toBe(2);
    expect(accessories.count).toBe(0);
  }));

it('hides what stands on an unpublished ground, and everything outside the village', () =>
  village(async (accessories) => {
    const space = new WorldSpace(64, 64, { cellX: 0, cellY: 0 }),
      views = [view(1, 'bush-round')];
    let height: number | null = null;
    const ground = () => height;
    accessories.update(views, space, ground, 'a');
    await loaded();
    expect(accessories.count).toBe(0);
    height = 2;
    accessories.update(views, space, ground, 'b');
    const [leaves] = accessories.meshesOf('1:4');
    expect(leaves!.isEnabled()).toBe(true);
    expect(leaves!.position.y).toBeCloseTo(2.03);
    height = null;
    accessories.update(views, space, ground, 'c');
    expect(leaves!.isEnabled()).toBe(false);
    height = 2;
    accessories.update(views, space, ground, 'd');
    accessories.visible(false);
    expect(leaves!.isEnabled()).toBe(false);
    accessories.visible(true);
    expect(leaves!.isEnabled()).toBe(true);
  }));

it('lets go of what forty edits replaced', () =>
  village(async (accessories, scene) => {
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void,
      space = new WorldSpace(64, 64, { cellX: 0, cellY: 0 }),
      kinds = ['bush-cube', 'planter-low', 'bench', 'bush-round'] as const,
      replaced: WeakRef<object>[] = [];
    // Two hundred accessories, one of them changed each time: built here so that the test keeps none of them.
    const edit = (i: number) => {
      const views = Array.from({ length: 200 }, (_, k) => view(k, kinds[(k === i ? k + 1 : k) % 4]!));
      accessories.update(views, space, () => 1, 'a');
      if (accessories.count) replaced.push(new WeakRef(views), new WeakRef(accessories.meshesOf(`${i}:4`)[0]!));
    };
    edit(0);
    await loaded();
    edit(0);
    const meshes = scene.meshes.length;
    for (let i = 1; i <= 40; i++) edit(i);
    // References made in the current turn of the event loop are kept until it ends; disposed meshes
    // need a second pass.
    for (let pass = 0; pass < 2; pass++) {
      await new Promise((resolve) => setImmediate(resolve));
      collect();
    }
    expect(scene.meshes.length).toBe(meshes);
    // Of some eighty replaced lists and meshes, the engine may still hold the last one it touched.
    expect(replaced.length).toBeGreaterThan(80);
    expect(replaced.slice(0, -2).filter((ref) => ref.deref()).length).toBeLessThan(3);
  }));

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { ClusteredLightContainer } from '@babylonjs/core/Lights/Clustered/clusteredLightContainer';
import type { RoadAccessoryView } from '@arbestra/contracts';
import { RoadAccessoryBraziers, RoadAccessoryGhost, RoadAccessoryMarkers } from './road-accessory-braziers';
import { WorldSpace } from './world-space';

beforeEach(() => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { putImageData() {} };
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const world = { widthCells: 128, heightCells: 128 };
const cell = (cellX: number, cellY: number) => ({ cellX, cellY });
const brazier = (x: number, y: number): RoadAccessoryView => ({
  id: `${x}:${y}`,
  cellX: (x - 1.5) / 4,
  cellY: (y - 1.5) / 4,
  kind: 'brazier',
  quarterTurns: 0,
});
/** `count` braziers in a row, one quarter out of four. */
const row = (count: number) => Array.from({ length: count }, (_, i) => brazier(i * 4 + 4, 40));

it('creates or disposes only the fires a command changed', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    braziers = new RoadAccessoryBraziers(scene),
    space = new WorldSpace(world.widthCells, world.heightCells, cell(0, 0));
  const flat = () => 1;
  try {
    const views = row(30);
    expect(braziers.update(views, space, flat, undefined, 'g1')).toBe(30);
    // Same inputs: nothing to do.
    expect(braziers.update(views, space, flat, undefined, 'g1')).toBe(0);
    // One more, one less, and what is no brazier: one fire each, whatever the village size.
    expect(braziers.update([...views, brazier(4, 43)], space, flat, undefined, 'g1')).toBe(1);
    expect(braziers.update([...views, { ...brazier(4, 43), kind: 'bench' }], space, flat, undefined, 'g1')).toBe(1);
    expect(braziers.update([...views], space, flat, undefined, 'g1')).toBe(0);
    expect(braziers.fires.stats).toEqual({ created: 31, removed: 1 });
    // New ground heights move the existing fires; none is rebuilt.
    expect(braziers.update(views, space, () => 2, undefined, 'g2')).toBe(0);
    expect(braziers.fires.stats).toEqual({ created: 31, removed: 1 });
    // Unknown ground: not drawn yet, drawn once published.
    const fresh = new RoadAccessoryBraziers(scene);
    expect(fresh.update(views, space, () => null, undefined, 'g0')).toBe(0);
    expect(fresh.update(views, space, flat, undefined, 'g1')).toBe(30);
    fresh.dispose();
  } finally {
    braziers.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('does not draw a brazier where a fire of the infrastructure plan stands', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    braziers = new RoadAccessoryBraziers(scene),
    space = new WorldSpace(world.widthCells, world.heightCells, cell(0, 0));
  try {
    // The first one stands at (5, 77) in eighths of a cell; one eighth off is the same visible place.
    expect(braziers.update(row(4), space, () => 0, new Set(['6:77']), 'g')).toBe(3);
    expect(braziers.hiddenByLegacy).toBe(1);
  } finally {
    braziers.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('rewrites the bounded marker set', () => {
  const engine = new NullEngine();
  // NullEngine reports no instanced arrays, which disables thin instances.
  (engine.getCaps() as { instancedArrays: boolean }).instancedArrays = true;
  const scene = new Scene(engine),
    markers = new RoadAccessoryMarkers(scene);
  try {
    const points = Array.from({ length: 12 }, (_, i) => ({ x: i, y: 0, z: 0 }));
    markers.set(points, 0.5);
    const mesh = scene.getMeshByName('road-accessory-markers') as Mesh;
    expect([markers.count, mesh.isEnabled()]).toEqual([12, true]);
    expect(mesh.thinInstanceGetWorldMatrices()[0]!.m[0]).toBeCloseTo(0.5);
    markers.set(points.slice(0, 2), 0.5);
    expect(markers.count).toBe(2);
    markers.clear();
    expect([markers.count, mesh.isEnabled()]).toEqual([0, false]);
  } finally {
    markers.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('takes a removed fire out of the light cluster without handing its light back to the scene', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  // A clustering engine, as in the browser (village-braziers.test).
  Object.assign(engine.getCaps(), {
    texelFetch: true,
    colorBufferFloat: true,
    blendFloat: true,
    shaderFloatPrecision: 23,
  });
  Object.defineProperty(engine, 'version', { value: 2 });
  const receivers = Array.from({ length: 50 }, (_, i) => MeshBuilder.CreateBox(`receiver-${i}`, {}, scene));
  const braziers = new RoadAccessoryBraziers(scene),
    space = new WorldSpace(world.widthCells, world.heightCells, cell(0, 0));
  try {
    const views = row(6);
    expect(braziers.update(views, space, () => 0, undefined, 'g')).toBe(6);
    const cluster = scene.lights.find((light) => light instanceof ClusteredLightContainer) as ClusteredLightContainer;
    expect(cluster.lights).toHaveLength(6);
    const add = vi.spyOn(scene, 'addLight');
    const sources = vi.spyOn(receivers[0]!, '_removeLightSource');
    expect(braziers.update(views.slice(1), space, () => 0, undefined, 'g')).toBe(1);
    expect(add).not.toHaveBeenCalled();
    expect(cluster.lights).toHaveLength(5);
    // The disposed light never became a light source of the meshes.
    expect(receivers.every((mesh) => mesh.lightSources.every((light) => !(light instanceof PointLight)))).toBe(true);
    expect(sources).toHaveBeenCalledTimes(1);
  } finally {
    braziers.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('moves one translucent brazier ghost, clearer once snapped', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    ghost = new RoadAccessoryGhost(scene);
  try {
    const meshes = scene.meshes.length;
    ghost.set({ x: 1, y: 0.5, z: 2 }, false);
    expect(ghost.shown).toBe(true);
    const material = scene.getMaterialByName('road-accessory-ghost')!;
    const floating = material.alpha;
    ghost.set({ x: 3, y: 0.5, z: 4 }, true);
    expect(material.alpha).toBeGreaterThan(floating);
    expect([ghost.position.x, ghost.position.z]).toEqual([3, 4]);
    // Following the pointer never creates meshes.
    expect(scene.meshes.length).toBe(meshes);
    ghost.set(null, false);
    expect(ghost.shown).toBe(false);
  } finally {
    ghost.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('puts the fires to sleep while their ground is unpublished and wakes them without creating any (ticket 35)', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  Object.assign(engine.getCaps(), {
    texelFetch: true,
    colorBufferFloat: true,
    blendFloat: true,
    shaderFloatPrecision: 23,
  });
  Object.defineProperty(engine, 'version', { value: 2 });
  const braziers = new RoadAccessoryBraziers(scene),
    space = new WorldSpace(world.widthCells, world.heightCells, cell(0, 0));
  try {
    const views = row(6);
    expect(braziers.update(views, space, () => 1, undefined, 'g1')).toBe(6);
    braziers.animate(1000, true, 1);
    const masonry = scene.meshes.filter((mesh) => mesh.name === 'brazier-masonry'),
      cluster = scene.lights.find((light) => light instanceof ClusteredLightContainer) as ClusteredLightContainer,
      lights = [...cluster.lights],
      stop = vi.spyOn(scene.particleSystems[0]!, 'stop'),
      start = vi.spyOn(scene.particleSystems[0]!, 'start');
    expect(masonry).toHaveLength(6);

    expect(braziers.update(views, space, () => null, undefined, 'g2')).toBe(0);
    braziers.animate(2000, true, 1);
    expect(braziers.fires.stats).toEqual({ created: 6, removed: 0 });
    expect(masonry.map((mesh) => [mesh.isDisposed(), mesh.isEnabled()])).toEqual(Array(6).fill([false, false]));
    expect(cluster.lights).toHaveLength(0);
    expect(lights.map((light) => light.intensity)).toEqual(Array(6).fill(0));
    expect(stop).toHaveBeenCalledTimes(1);
    expect(braziers.fires.meshesOf('accessory:4:40')).toEqual([]);

    // A command removes one of the sleeping fires: that one alone is destroyed.
    const left = views.slice(1);
    expect(braziers.update(left, space, () => null, undefined, 'g2')).toBe(1);
    expect(masonry.filter((mesh) => mesh.isDisposed())).toHaveLength(1);
    expect(lights.filter((light) => light.isDisposed())).toHaveLength(1);

    // The ground returns, higher: the same five meshes and lights.
    expect(braziers.update(left, space, () => 2, undefined, 'g3')).toBe(0);
    braziers.animate(3000, true, 1);
    const kept = masonry.filter((mesh) => !mesh.isDisposed());
    expect(scene.meshes.filter((mesh) => mesh.name === 'brazier-masonry')).toEqual(kept);
    expect(kept.map((mesh) => [mesh.isEnabled(), mesh.position.y])).toEqual(Array(5).fill([true, 2.03]));
    expect(new Set(cluster.lights)).toEqual(new Set(lights.filter((light) => !light.isDisposed())));
    expect(start).toHaveBeenCalledTimes(1);
    expect(braziers.fires.stats).toEqual({ created: 6, removed: 1 });
    braziers.dispose();
    expect(masonry.every((mesh) => mesh.isDisposed())).toBe(true);
  } finally {
    braziers.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('reads the ground only when it changes and serializes nothing for the same heights', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    braziers = new RoadAccessoryBraziers(scene),
    space = new WorldSpace(world.widthCells, world.heightCells, cell(0, 0));
  try {
    const views = row(6),
      ground = vi.fn(() => 1);
    braziers.update(views, space, ground, undefined, 'g1');
    const serialized = vi.spyOn(JSON, 'stringify');
    for (let i = 0; i < 40; i++) braziers.update(views, space, ground, undefined, 'g1');
    expect(ground).toHaveBeenCalledTimes(6);
    // A unit published elsewhere: heights are read again, the same fires are not serialized.
    expect(braziers.update(views, space, ground, undefined, 'g2')).toBe(0);
    expect(ground).toHaveBeenCalledTimes(12);
    expect(serialized).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    braziers.dispose();
    scene.dispose();
    engine.dispose();
  }
});

/** Full collections, once the turns that hold the objects have ended: a WeakRef keeps its target until then, and
 * Babylon tells of new meshes and lights in a timer. Two: V8 may keep, at the first, what it was still compiling on. */
async function collectGarbage() {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  for (let turn = 0; turn < 2; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    collect();
  }
}

it('lets go of the accessories and legacy fires that later updates replaced', async () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    braziers = new RoadAccessoryBraziers(scene),
    space = new WorldSpace(world.widthCells, world.heightCells, cell(0, 0));
  try {
    // Built in a function of its own, so that the test keeps none of what it hands over.
    const update = (i: number) => {
      // A brazier is placed or removed each time.
      const views = row(i % 2 ? 7 : 6),
        legacy = new Set([`${i}:900`]),
        ground = () => 1;
      expect(braziers.update(views, space, ground, legacy, 'ground-' + i)).toBeGreaterThan(0);
      return {
        kept: [views, legacy].map((held) => new WeakRef<object>(held)),
        dropped: new WeakRef<object>(ground),
      };
    };
    const updates = Array.from({ length: 40 }, (_, i) => update(i));
    await collectGarbage();
    // What the next update is compared with: the last ones alone, and never a ground closure.
    expect(updates.map(({ kept }) => kept.filter((ref) => ref.deref()).length)).toEqual([...Array(39).fill(0), 2]);
    expect(updates.filter(({ dropped }) => dropped.deref())).toHaveLength(0);
    expect(scene.meshes.filter((mesh) => mesh.name === 'brazier-masonry')).toHaveLength(7);
  } finally {
    braziers.dispose();
    scene.dispose();
    engine.dispose();
  }
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { paintedKit } from './painted-boards';
import { TimberThatch } from './timber-thatch';
import { buildCommonHouse } from './town-hall-common-house';

let engine: NullEngine, scene: Scene, kit: TimberThatch;
beforeEach(() => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        const nothing = () => {};
        return {
          fillRect: nothing,
          beginPath: nothing,
          moveTo: nothing,
          lineTo: nothing,
          stroke: nothing,
          bezierCurveTo: nothing,
          ellipse: nothing,
          clearRect: nothing,
          drawImage: nothing,
          canvas: this,
        };
      }
    },
  );
  engine = new NullEngine();
  scene = new Scene(engine);
  kit = new TimberThatch(scene);
  kit.lod = 2;
});
afterEach(() => {
  scene.dispose();
  engine.dispose();
  vi.unstubAllGlobals();
});

it('paints the boards of the town hall alone, with one shared paint', () => {
  const bare = kit.boards;
  const painted = paintedKit(kit);
  expect(painted.boards).not.toBe(bare);
  expect(painted.wood).toBe(kit.wood);
  expect(paintedKit(kit).boards).toBe(painted.boards);
  expect(kit.boards).toBe(bare);
});

it.each([
  [1, 2, 3.2],
  [2, 3.8, 5],
] as const)('stands level %i on its lot, under painted roofs only', (level, low, high) => {
  const root = buildCommonHouse(new Mesh('hall', scene), kit, level),
    meshes = root.getChildMeshes().filter((mesh) => mesh.getTotalVertices() > 0),
    { min, max } = root.getHierarchyBoundingVectors(true);
  expect(meshes.some((mesh) => mesh.material === kit.boards)).toBe(false);
  expect(meshes.some((mesh) => mesh.material?.name === 'hall-painted-boards')).toBe(true);
  expect(max.y).toBeGreaterThan(low);
  expect(max.y).toBeLessThan(high);
  // One cell by two; only the eaves may lean over the edge.
  expect(Math.max(-min.x, max.x)).toBeLessThan(1.25 + 0.35);
  expect(Math.max(-min.z, max.z)).toBeLessThan(2.5 + 0.35);
});

it('stops the clock of level 2 with the building', async () => {
  const observers = async () => {
    // Babylon drops a removed observer on the next turn.
    await new Promise((resolve) => setTimeout(resolve, 10));
    return scene.onBeforeRenderObservable.observers.length;
  };
  // The first windows leave one observer for the whole scene: their shared glass.
  buildCommonHouse(new Mesh('hall', scene), kit, 2).dispose(false, false);
  const idle = await observers(),
    root = buildCommonHouse(new Mesh('hall', scene), kit, 2);
  expect(await observers()).toBe(idle + 1);
  root.dispose(false, false);
  expect(await observers()).toBe(idle);
});

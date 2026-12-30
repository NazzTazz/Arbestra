import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { HALL_PAINTS, paintedKit, type HallPaint } from './painted-boards';
import { TimberThatch } from './timber-thatch';
import { buildTownHallBelfry } from './town-hall-belfry';

// NullEngine cannot create the storefront's raw cube texture; a box stands in for it.
vi.mock('./town-hall-storefront', async () => {
  const { MeshBuilder } = await import('@babylonjs/core/Meshes/meshBuilder');
  return {
    buildTownHallStorefront: (parent: Mesh) => {
      MeshBuilder.CreateBox('market-storefront', {}, parent.getScene()).parent = parent;
    },
  };
});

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

it('paints the boards of the town hall alone, once per paint', () => {
  const bare = kit.boards;
  for (const paint of Object.keys(HALL_PAINTS) as HallPaint[]) {
    const painted = paintedKit(kit, paint);
    expect(painted.boards).not.toBe(bare);
    expect(painted.wood).toBe(kit.wood);
    expect(paintedKit(kit, paint).boards).toBe(painted.boards);
  }
  expect(kit.boards).toBe(bare);
});

it.each([
  [1, 5.5, 6.5],
  [2, 8.5, 9.5],
] as const)('stands level %i on its lot, under painted roofs only', (level, low, high) => {
  const root = buildTownHallBelfry(new Mesh('hall', scene), kit, level, 'slate'),
    meshes = root.getChildMeshes().filter((mesh) => mesh.getTotalVertices() > 0),
    { min, max } = root.getHierarchyBoundingVectors(true);
  expect(meshes.some((mesh) => mesh.material === kit.boards)).toBe(false);
  expect(meshes.some((mesh) => mesh.material?.name === 'hall-painted-boards-slate')).toBe(true);
  expect(max.y).toBeGreaterThan(low);
  expect(max.y).toBeLessThan(high);
  // One cell by two; only the eaves may lean over the edge.
  expect(Math.max(-min.x, max.x)).toBeLessThan(1.25 + 0.35);
  expect(Math.max(-min.z, max.z)).toBeLessThan(2.5 + 0.35);
});

it('moves the clock of level 2 into the belfry, and stops it with the building', async () => {
  const observers = async () => {
    // Babylon drops a removed observer on the next turn.
    await new Promise((resolve) => setTimeout(resolve, 10));
    return scene.onBeforeRenderObservable.observers.length;
  };
  // The first windows leave one observer for the whole scene: their shared glass.
  buildTownHallBelfry(new Mesh('hall', scene), kit, 2, 'slate').dispose(false, false);
  const idle = await observers();
  const root = buildTownHallBelfry(new Mesh('hall', scene), kit, 2, 'slate'),
    names = root.getChildMeshes().map((mesh) => mesh.name);
  expect(names.filter((name) => name === 'hall-belfry-clock')).toHaveLength(4);
  expect(names.some((name) => name.startsWith('hall-market-wooden-clock'))).toBe(false);
  expect(await observers()).toBeGreaterThan(idle);
  root.dispose(false, false);
  expect(await observers()).toBe(idle);
});

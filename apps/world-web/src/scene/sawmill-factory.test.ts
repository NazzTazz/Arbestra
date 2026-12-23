import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { buildingAssets } from './building-assets';
import { TimberThatch } from './timber-thatch';
import { buildSawmill } from './sawmill-factory';

beforeAll(() =>
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return new Proxy({}, { get: () => () => undefined, set: () => true });
      }
    },
  ),
);
afterAll(() => vi.unstubAllGlobals());

it.each([1, 2, 3])('keeps level %i inside one cell, in few draw calls and lighter from afar', (level) => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    kit = new TimberThatch(scene),
    shared = scene.materials.length;
  try {
    for (const phase of ['finished', 'works'] as const) {
      const triangles = ([0, 1, 2] as const).map((lod) => {
        kit.lod = lod;
        const root = new Mesh('sawmill', scene);
        buildSawmill(root, kit, level, phase);
        const meshes = root.getChildMeshes();
        expect(meshes.length).toBeLessThanOrEqual(4);
        for (const mesh of meshes) {
          const where = `${phase} lod${lod} ${mesh.name}`;
          expect(mesh.getVerticesData('position')!.every(Number.isFinite), where).toBe(true);
          const { minimum, maximum } = mesh.getBoundingInfo();
          for (const axis of ['x', 'z'] as const) {
            expect(minimum[axis], `${where} ${axis}`).toBeGreaterThanOrEqual(-1.25);
            expect(maximum[axis], `${where} ${axis}`).toBeLessThanOrEqual(1.25);
          }
          expect(minimum.y, where).toBeGreaterThanOrEqual(-0.05);
        }
        const count = meshes.reduce((n, m) => n + m.getTotalIndices() / 3, 0);
        root.dispose(false, false);
        expect(scene.materials).toHaveLength(shared);
        return count;
      });
      // A two-storey stone house, the usual neighbour, has 11,652 triangles.
      expect(triangles[0]).toBeLessThan(8_000);
      expect(triangles[1]).toBeLessThan(triangles[0]! * 0.6);
      expect(triangles[2]).toBeLessThan(triangles[1]!);
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('has a compiled model for each level, phase and distance: the game does not build them itself', () => {
  for (const level of [1, 2, 3])
    for (const phase of ['finished', 'works'])
      for (const variant of ['', '-lod1', '-lod2'])
        expect(buildingAssets, `sawmill-${level}-${phase}${variant}`).toHaveProperty(
          `sawmill-${level}-${phase}${variant}`,
        );
});

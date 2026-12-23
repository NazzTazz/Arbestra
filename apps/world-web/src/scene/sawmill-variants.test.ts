import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { TimberThatch } from './timber-thatch';
import { SAWMILL_VARIANTS, buildSawmillVariant, type SawmillVariant } from './sawmill-variants';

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

it.each(Object.keys(SAWMILL_VARIANTS) as SawmillVariant[])(
  'keeps the three levels of family %s inside one cell, above the ground and in few draw calls',
  (family) => {
    const engine = new NullEngine(),
      scene = new Scene(engine),
      kit = new TimberThatch(scene),
      shared = scene.materials.length;
    try {
      for (const level of [1, 2, 3] as const) {
        const root = new Mesh('sawmill', scene);
        buildSawmillVariant(root, kit, family, level);
        const meshes = root.getChildMeshes();
        expect(meshes.length).toBeLessThanOrEqual(6);
        for (const mesh of meshes) {
          const positions = mesh.getVerticesData('position')!;
          expect(positions.every(Number.isFinite)).toBe(true);
          const { minimum, maximum } = mesh.getBoundingInfo();
          const where = `${family}${level} ${mesh.name}`;
          for (const axis of ['x', 'z'] as const) {
            expect(minimum[axis], `${where} ${axis}`).toBeGreaterThanOrEqual(-1.25);
            expect(maximum[axis], `${where} ${axis}`).toBeLessThanOrEqual(1.25);
          }
          expect(minimum.y, where).toBeGreaterThanOrEqual(-0.05);
        }
        // A two-storey stone house, the usual neighbour, has 11,652 triangles.
        expect(meshes.reduce((n, m) => n + m.getTotalIndices() / 3, 0)).toBeLessThan(12_000);
        root.dispose(false, false);
        expect(scene.materials).toHaveLength(shared);
      }
    } finally {
      scene.dispose();
      engine.dispose();
    }
  },
);

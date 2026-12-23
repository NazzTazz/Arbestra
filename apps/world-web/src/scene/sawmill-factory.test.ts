import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { buildingAssets } from './building-assets';
import { TimberThatch } from './timber-thatch';
import { buildSawmill, SAIL_HUB } from './sawmill-factory';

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
    const triangles = ([0, 1, 2] as const).map((lod) => {
      kit.lod = lod;
      const root = new Mesh('sawmill', scene);
      buildSawmill(root, kit, level);
      const meshes = root.getChildMeshes();
      // The sails turn: one draw of their own.
      expect(meshes.filter((mesh) => mesh.metadata?.buildingAttachment === 'sails')).toHaveLength(level === 3 ? 1 : 0);
      expect(meshes.length).toBeLessThanOrEqual(level === 3 ? 5 : 4);
      for (const mesh of meshes) {
        const where = `lod${lod} ${mesh.name}`;
        expect(mesh.getVerticesData('position')!.every(Number.isFinite), where).toBe(true);
        mesh.computeWorldMatrix(true);
        const { minimumWorld: minimum, maximumWorld: maximum } = mesh.getBoundingInfo().boundingBox;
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
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('turns its sails clear of the roof below, of the tower behind and of the neighbours, whatever their angle', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    kit = new TimberThatch(scene),
    root = new Mesh('sawmill', scene);
  try {
    buildSawmill(root, kit, 3);
    const [sails] = root.getChildMeshes(false, (n) => (n as Mesh).metadata?.buildingAttachment === 'sails') as Mesh[];
    const at = sails!.getVerticesData('position')!;
    let reach = 0,
      front = Infinity,
      back = -Infinity;
    for (let i = 0; i < at.length; i += 3) {
      reach = Math.max(reach, Math.hypot(at[i]!, at[i + 1]!));
      front = Math.min(front, at[i + 2]! + SAIL_HUB[2]);
      back = Math.max(back, at[i + 2]! + SAIL_HUB[2]);
    }
    expect(reach).toBeLessThan(1.25);
    // Nearest to the hub of what stands in the slab the sails sweep, other than the shaft that carries them.
    let nearest = Infinity;
    for (const mesh of root.getChildMeshes() as Mesh[]) {
      if (mesh === sails) continue;
      const p = mesh.getVerticesData('position')!,
        indices = mesh.getIndices()!;
      for (let i = 0; i < indices.length; i++) {
        const a = indices[i]! * 3,
          b = indices[i % 3 === 2 ? i - 2 : i + 1]! * 3;
        for (let share = 0; share <= 1; share += 0.02) {
          const [x, y, z] = [0, 1, 2].map((axis) => p[a + axis]! + (p[b + axis]! - p[a + axis]!) * share);
          const away = Math.hypot(x!, y! - SAIL_HUB[1]);
          if (z! >= front && z! <= back && away > 0.08) nearest = Math.min(nearest, away);
        }
      }
    }
    expect(nearest).toBeGreaterThan(reach);
    expect(nearest).toBeLessThan(reach + 0.5);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('has a compiled model for each level and distance, and its works: the game does not build them itself', () => {
  for (const level of [1, 2, 3]) {
    for (const variant of ['', '-lod1', '-lod2'])
      expect(buildingAssets).toHaveProperty(`sawmill-${level}-finished${variant}`);
    expect(buildingAssets).toHaveProperty(`sawmill-${level}-chantier`);
  }
});

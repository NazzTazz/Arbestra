import { expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { TimberThatch } from './timber-thatch';
import { buildUniversity } from './university-factory';
import { batchDistantBuilding, simplifyMasonry } from './building-lod-geometry';
import type { Stone } from './building-plan';
import { buildingPlan, HOUSE_RECIPE, LOG_HOUSE_RECIPE, BEAM_HOUSE_RECIPE, HALL_RECIPE } from './building-plan';

it('fills only mortar joints and preserves openings, shade and input stones', () => {
  const stone: Stone = { x: 0, y: 0.5, z: 0, length: 0.997, height: 0.997, thickness: 0.2, axis: 'x', shade: 0.96 };
  const input = [stone, { ...stone, x: 1, shade: 1 }, { ...stone, x: 3 }, { ...stone, z: 2 }];
  const merged = simplifyMasonry(input, 0.003);
  expect(merged).toHaveLength(3);
  expect(merged[0]!.length).toBeCloseTo(1.997);
  expect(merged[0]!.shade).toBeCloseTo(0.98);
  expect(stone.length).toBe(0.997);
  expect(merged.some((s) => s.x - s.length / 2 < 2 && s.x + s.length / 2 > 2)).toBe(false);
  expect(simplifyMasonry([stone, { ...stone, y: 1.5 }], 0.003)[0]!.height).toBeCloseTo(1.997);
});

it('leaves no gap as thin as a mortar joint in a distant wall: courses touch, stones of a course too', () => {
  for (const recipe of [HOUSE_RECIPE, HALL_RECIPE]) {
    const cells =
      recipe === HALL_RECIPE
        ? [
            { cellX: 0, cellY: 0 },
            { cellX: 0, cellY: 1 },
          ]
        : [{ cellX: 0, cellY: 0 }];
    const plan = buildingPlan({
        id: 'test',
        anchor: cells[0]!,
        cells,
        world: { widthCells: 32, heightCells: 32 },
        recipe: { ...recipe, levels: recipe === HALL_RECIPE ? 1 : 2 },
        phase: 'finished',
      }),
      joint = plan.recipe.module.joint,
      merged = simplifyMasonry(plan.stones, joint);
    expect(merged.length).toBeGreaterThan(20);
    // The widest gap a sorted run of extents leaves that an opening does not explain.
    const thinGap = (extents: [number, number][]) => {
      let end = -Infinity,
        widest = 0;
      for (const [low, high] of extents.sort((a, b) => a[0] - b[0])) {
        if (low - end > 1e-6 && low - end < joint * 2) widest = Math.max(widest, low - end);
        end = Math.max(end, high);
      }
      return widest;
    };
    const walls = new Map<string, Stone[]>();
    for (const stone of merged) {
      const key = `${stone.axis}:${(stone.axis === 'x' ? stone.z : stone.x).toFixed(5)}`;
      walls.set(key, [...(walls.get(key) ?? []), stone]);
    }
    expect(walls.size).toBeGreaterThanOrEqual(4);
    for (const stones of walls.values()) {
      // Between courses: the wall is one unbroken height.
      expect(thinGap(stones.map((s) => [s.y - s.height / 2, s.y + s.height / 2]))).toBe(0);
      // Along a course: neighbours touch, or an opening parts them.
      const courses = new Map<string, Stone[]>();
      for (const stone of stones) courses.set(stone.y.toFixed(5), [...(courses.get(stone.y.toFixed(5)) ?? []), stone]);
      for (const course of courses.values())
        expect(
          thinGap(course.map((s) => [s[s.axis] - s.length / 2, s[s.axis] + s.length / 2] as [number, number])),
        ).toBe(0);
    }
    // At a corner: the wall that stops meets the face of the one that runs through.
    const faces = merged.map((s) => (s.axis === 'x' ? s.z : s.x)),
      outer = Math.max(...faces.map(Math.abs));
    for (const stone of merged) {
      const reach = Math.max(
        Math.abs(stone[stone.axis] - stone.length / 2),
        Math.abs(stone[stone.axis] + stone.length / 2),
      );
      const inner = outer - stone.thickness / 2;
      if (reach < inner + joint * 2 && reach > inner - joint * 2) expect(Math.abs(reach - inner)).toBeLessThan(1e-6);
    }
  }
});

it('reduces all house materials at both levels without changing openings, glass or the useful envelope', () => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return {
          fillRect() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          stroke() {},
          bezierCurveTo() {},
          ellipse() {},
        };
      }
    },
  );
  const engine = new NullEngine(),
    scene = new Scene(engine),
    kit = new TimberThatch(scene);
  try {
    for (const recipe of [HOUSE_RECIPE, LOG_HOUSE_RECIPE, BEAM_HOUSE_RECIPE, HALL_RECIPE])
      for (const phase of ['finished', 'works'] as const) {
        const cells =
          recipe === HALL_RECIPE
            ? [
                { cellX: 0, cellY: 0 },
                { cellX: 0, cellY: 1 },
              ]
            : [{ cellX: 0, cellY: 0 }];
        const plan = buildingPlan({
          id: 'test',
          anchor: cells[0]!,
          cells,
          world: { widthCells: 32, heightCells: 32 },
          recipe,
          phase,
        });
        const roots = [0, 1, 2].map((lod) => {
          kit.lod = lod as 0 | 1 | 2;
          const root = new Mesh(`lod-${lod}`, scene);
          kit.build(root, plan);
          return root;
        });
        const counts = roots.map((root) => root.getChildMeshes().reduce((sum, m) => sum + m.getTotalVertices(), 0));
        expect(counts[1]).toBeLessThan(counts[0]!);
        expect(counts[2]).toBeLessThan(counts[1]!);
        const near = roots[0]!.getHierarchyBoundingVectors(true);
        const glass = (root: Mesh) =>
          root
            .getChildMeshes()
            .filter((m) => m.metadata?.buildingAttachment === 'glass')
            .reduce((sum, m) => sum + m.getTotalVertices(), 0);
        for (const root of roots.slice(1)) {
          const bounds = root.getHierarchyBoundingVectors(true);
          for (const axis of ['x', 'y', 'z'] as const) {
            expect(Math.abs(bounds.min[axis] - near.min[axis])).toBeLessThan(0.04);
            expect(Math.abs(bounds.max[axis] - near.max[axis])).toBeLessThan(0.04);
          }
          expect(glass(root)).toBe(glass(roots[0]!));
        }
        for (const root of roots) root.dispose(false, false);
      }
  } finally {
    scene.dispose();
    engine.dispose();
    vi.unstubAllGlobals();
  }
});

it('reduces every campus recipe while retaining its bounds, glass, material identities and construction state', () => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return {
          fillRect() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          stroke() {},
          bezierCurveTo() {},
          ellipse() {},
        };
      }
    },
  );
  const engine = new NullEngine(),
    scene = new Scene(engine),
    kit = new TimberThatch(scene);
  const describe = (root: Mesh) => {
    root.computeWorldMatrix(true);
    for (const m of root.getChildMeshes()) m.computeWorldMatrix(true);
    const meshes = root.getChildMeshes().filter((m) => m.getTotalVertices());
    return {
      meshes,
      bounds: root.getHierarchyBoundingVectors(),
      vertices: meshes.reduce((sum, m) => sum + m.getTotalVertices(), 0),
      glass: meshes
        .filter((m) => m.metadata?.buildingAttachment === 'glass')
        .reduce((sum, m) => sum + m.getTotalVertices(), 0),
      materials: [...new Set(meshes.map((m) => m.material?.name))].sort(),
    };
  };
  try {
    for (const phase of ['works', 'finished'] as const)
      for (const level of [1, 2, 3]) {
        const near = new Mesh('near', scene),
          far = new Mesh('far', scene);
        kit.distantMasonry = false;
        buildUniversity(near, kit, level, phase, level - 1, { mathematics: false, astronomy: false });
        kit.distantMasonry = true;
        buildUniversity(far, kit, level, phase, level - 1, { mathematics: false, astronomy: false });
        batchDistantBuilding(far);
        const a = describe(near),
          b = describe(far);
        expect(b.meshes.length).toBeLessThanOrEqual(8);
        expect(b.vertices).toBeLessThan(a.vertices * 0.7);
        expect(b.materials).toEqual(a.materials);
        expect(b.glass).toBe(a.glass);
        for (const axis of ['x', 'y', 'z'] as const) {
          expect(b.bounds.min[axis]).toBeCloseTo(a.bounds.min[axis], 5);
          expect(b.bounds.max[axis]).toBeCloseTo(a.bounds.max[axis], 5);
        }
        expect(b.meshes.every((m) => m.subMeshes.length === 1 && scene.materials.includes(m.material!))).toBe(true);
        near.dispose(false, false);
        far.dispose(false, false);
      }
  } finally {
    scene.dispose();
    engine.dispose();
    vi.unstubAllGlobals();
  }
});

it('keeps a live material on a batch whose factory frees its own when its sub-mesh is disposed', () => {
  // The market roof, clock and display free their materials with their
  // sub-mesh (town-hall-market-roof.ts): batching disposed that sub-mesh and
  // baked the medium and distant town hall 2 in Babylon's white default.
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    const root = new Mesh('building', scene),
      roof = new Mesh('market-roof', scene),
      slats = MeshBuilder.CreateBox('slats', { size: 1 }, scene),
      owned = new StandardMaterial('market-dark-wood-slats', scene);
    roof.parent = root;
    slats.parent = roof;
    slats.material = owned;
    // The factory's grain is a canvas texture: a clone of it starts empty (black).
    const grain = new Texture(null, scene);
    owned.diffuseTexture = grain;
    roof.onDisposeObservable.addOnce(() => owned.dispose());
    batchDistantBuilding(root);
    const batch = root.getChildMeshes().find((mesh) => mesh.name === 'distant-market-dark-wood-slats')!;
    expect(owned.getScene().materials.includes(owned)).toBe(false); // the factory freed its own
    expect(batch.material?.name).toBe('market-dark-wood-slats');
    expect(scene.materials.includes(batch.material!)).toBe(true);
    // The batch shares the factory's texture, never an empty clone of it.
    expect((batch.material as StandardMaterial).diffuseTexture).toBe(grain);
    root.dispose();
    expect(scene.materials.some((m) => m.name === 'market-dark-wood-slats')).toBe(false);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('leaves the sails of a mill out of its batches, about their own hub', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    const root = new Mesh('mill', scene),
      wood = new StandardMaterial('wood', scene);
    const [tower, roof, sails] = ['tower', 'roof', 'sails'].map((name) => {
      const mesh = MeshBuilder.CreateBox(name, { size: 1 }, scene);
      mesh.parent = root;
      mesh.material = wood;
      return mesh;
    });
    sails!.position.set(0, 2.5, -0.5);
    sails!.metadata = { buildingAttachment: 'sails' };
    batchDistantBuilding(root);
    expect([tower!.isDisposed(), roof!.isDisposed(), sails!.isDisposed()]).toEqual([true, true, false]);
    expect(sails!.position.asArray()).toEqual([0, 2.5, -0.5]);
    expect(root.getChildMeshes()).toHaveLength(2);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

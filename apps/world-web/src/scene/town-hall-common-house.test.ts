import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Ray } from '@babylonjs/core/Culling/ray';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { bakedTurn } from './building-assets';
import { buildingPlan, doorConnector, recipeFor, transformPoint } from './building-plan';
import { WORKER_RADIUS } from './worker-motion';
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

it.each([1, 2] as const)('opens the main roof of level %i behind its gable', (level) => {
  kit.lod = 0;
  const root = buildCommonHouse(new Mesh('hall', scene), kit, level),
    body = root.getChildMeshes(true).find((mesh) => /^common-house-(body|floor)$/.test(mesh.name))!,
    boards = body.getChildMeshes(true).find((mesh) => mesh.material?.name === 'hall-painted-boards')!,
    positions = boards.getVerticesData('position')!,
    indices = boards.getIndices()!;
  let front = 0,
    beside = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const at = (axis: number) => [0, 1, 2].reduce((sum, k) => sum + positions[indices[i + k]! * 3 + axis]! / 3, 0);
    // The strip that crossed the foot of the gable, and the same strip along the wall.
    if (at(0) > -0.7) continue;
    if (Math.abs(at(2)) < 0.5) front++;
    else if (Math.abs(at(2)) > 1.2) beside++;
  }
  expect(front).toBe(0);
  // And the gable stops at the main roof, short of its ridge.
  const gable = root.getChildMeshes(true).find((mesh) => mesh.name === 'common-house-gable')!;
  expect(gable.getHierarchyBoundingVectors(true).max.x).toBeLessThan(body.position.x);
  expect(beside).toBeGreaterThan(0);
});

it('rests the floor of level 2 on its ground floor', () => {
  const root = buildCommonHouse(new Mesh('hall', scene), kit, 2),
    stones = (name: string) =>
      root
        .getChildMeshes(true)
        .find((mesh) => mesh.name === name)!
        .getChildMeshes(true)
        .find((mesh) => mesh.material === kit.stone)!
        .getBoundingInfo().boundingBox;
  root.computeWorldMatrix(true);
  for (const mesh of root.getChildMeshes()) mesh.computeWorldMatrix(true);
  const gap = stones('common-house-floor').minimumWorld.y - stones('common-house-ground-floor').maximumWorld.y;
  expect(Math.abs(gap)).toBeLessThan(0.005);
});

it.each([1, 2] as const)('leaves the way to the door of level %i free of posts and benches', (level) => {
  const visualLayout = {
    recipe: 'town-hall' as const,
    version: 1 as const,
    quarterTurns: 0 as const,
    entranceFace: '-x' as const,
    offset: [0, 0] as [number, number],
  };
  const plan = buildingPlan({
      id: 'hall',
      anchor: { cellX: 0, cellY: 0 },
      cells: [
        { cellX: 0, cellY: 0 },
        { cellX: 0, cellY: 1 },
      ],
      world: { widthCells: 32, heightCells: 32 },
      ...recipeFor({ visualLayout, status: 'completed', targetLevel: null, level })!,
    }),
    root = buildCommonHouse(new Mesh('hall', scene), kit, level);
  for (const mesh of root.getChildMeshes()) {
    mesh.computeWorldMatrix(true);
    mesh.isPickable = true;
  }
  /** What a body wide as an inhabitant touches between two points, at the knee, the waist and the head. */
  const touched = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    const way = new Vector3(b.x - a.x, 0, b.z - a.z),
      length = way.length(),
      along = way.normalize(),
      hits: string[] = [];
    for (const y of [0.2, 0.5, 0.9])
      for (const side of [-WORKER_RADIUS, 0, WORKER_RADIUS]) {
        const from = new Vector3(a.x - along.z * side, y, a.z + along.x * side),
          hit = scene.pickWithRay(new Ray(from, along, length));
        if (hit?.hit) hits.push(`${hit.pickedMesh!.parent?.name}/${hit.pickedMesh!.name}`);
      }
    return hits;
  };
  const { threshold } = plan.entry;
  for (const lane of ['in', 'out'] as const)
    for (const turn of [-1, 1]) {
      const points = [
          { x: 0, y: 0, z: 0 },
          { x: -2.5, y: 0, z: 0 },
          { x: -2.5, y: 0, z: turn * 2.5 },
        ],
        { route } = doorConnector(plan, points, lane)!,
        // As far as the leaf of the door, which an inhabitant passes through.
        way = route.map((p) => ({ x: Math.min(p.x, threshold.x - 0.12), z: p.z }));
      for (let i = 1; i < way.length; i++)
        if (Math.hypot(way[i]!.x - way[i - 1]!.x, way[i]!.z - way[i - 1]!.z) > 0.01)
          expect(touched(way[i - 1]!, way[i]!), `${lane} ${turn}`).toEqual([]);
    }
  // The same probe finds the bench beside the door.
  expect(touched({ x: -2.5, z: 1.2 }, { x: threshold.x, z: 1.2 })).not.toEqual([]);
});

it.each(
  ([1, 2] as const).flatMap((level) =>
    ([0, 1, 2, 3] as const).flatMap((turn) => (['-x', '+x'] as const).map((face) => [level, turn, face] as const)),
  ),
)('leads into level %i through its porch, %i quarter turns, door on %s', (level, quarterTurns, entranceFace) => {
  const visualLayout = {
      recipe: 'town-hall' as const,
      version: 1 as const,
      quarterTurns,
      entranceFace,
      offset: [0, 0] as [number, number],
    },
    plan = buildingPlan({
      id: 'hall',
      anchor: { cellX: 0, cellY: 0 },
      cells: [{ cellX: 0, cellY: 0 }, quarterTurns % 2 ? { cellX: 1, cellY: 0 } : { cellX: 0, cellY: 1 }],
      world: { widthCells: 32, heightCells: 32 },
      quarterTurns,
      ...recipeFor({ visualLayout, status: 'completed', targetLevel: null, level })!,
    }),
    // As the scene places it (#createFactoryBuilding, #createTownHallModel).
    body = new Mesh('body', scene);
  body.position.set(plan.origin.x, 0, plan.origin.z);
  body.rotation.y = plan.rotation + bakedTurn(plan);
  const root = buildCommonHouse(body, kit, level);
  body.computeWorldMatrix(true);
  for (const mesh of body.getChildMeshes()) {
    mesh.computeWorldMatrix(true);
    mesh.isPickable = true;
  }
  expect(root.getChildMeshes().some((mesh) => mesh.material?.name === 'hall-painted-boards')).toBe(true);
  const { threshold, normal } = plan.entry,
    world = (p: { x: number; z: number }) => transformPoint(plan, { ...p, y: 0 }),
    probe = (a: { x: number; z: number }, b: { x: number; z: number }) => {
      const from = world(a),
        to = world(b),
        way = new Vector3(to.x - from.x, 0, to.z - from.z),
        length = way.length();
      return [0.2, 0.5, 0.9].filter(
        (y) => scene.pickWithRay(new Ray(new Vector3(from.x, y, from.z), way.normalize(), length))?.hit,
      );
    };
  const { route } = doorConnector(
      plan,
      [
        { x: 0, y: 0, z: 0 },
        { x: normal.x * 2.5, y: 0, z: 0 },
        { x: normal.x * 2.5, y: 0, z: 2.5 },
      ],
      'in',
    )!,
    // As far as the leaf of the door, which an inhabitant passes through.
    way = route.map((p) => ({ x: normal.x * Math.max(normal.x * p.x, normal.x * threshold.x + 0.12), z: p.z }));
  for (let i = 1; i < way.length; i++)
    if (Math.hypot(way[i]!.x - way[i - 1]!.x, way[i]!.z - way[i - 1]!.z) > 0.01)
      expect(probe(way[i - 1]!, way[i]!)).toEqual([]);
  // The opposite side is a wall: the porch does stand before the door.
  expect(probe({ x: -normal.x * 2.5, z: 0.3 }, { x: 0, z: 0.3 })).not.toEqual([]);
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

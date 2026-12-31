import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { expect, it, vi } from 'vitest';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import {
  ADULT_AGE_MS,
  emptyInfrastructure,
  SAPLING_AGE_MS,
  SHRUB_AGE_MS,
  type NaturalFeature,
  type StoneDeposit,
  type TerrainChunk,
  type TerrainResponse,
  type TerrainUpdatesResponse,
  type VillageState,
} from '@arbestra/contracts';
import { GroveStages, STAGES_PER_FRAME } from './grove-stages';
import { groveSlots, nextStageAt } from './grove-trees';
import { TerrainRenderer } from './terrain-renderer';
import { rc1VertexUnitSignature } from './rc1-terrain';
import { pavedProfiles } from './road-profile';
import { TerrainStore } from './terrain-store';
import { WorldSpace, type ChunkDemand } from './world-space';
import { TERRAIN_STREAMING } from './terrain-settings';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';

it('counts prepared visible ground only after mesh admission, including replacement terraces', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('ground', scene);
  const chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(36).fill(1),
    elevations: Array(36).fill(0),
    features: [],
    occupiedCells: [],
    rc1: { stride: 9, heights: Array(81).fill(1), water: Array(81).fill(0), terraces: [] },
  };
  let received = false;
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 128, heightCells: 128, chunkSize: 4 },
    changed: new Set<string>(),
    demand,
    chunk: () => (received ? chunk : undefined),
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(128, 128, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    () => [],
  );
  try {
    expect(renderer.groundProgress).toEqual({ completed: 0, total: 0 });
    renderer.demand(demand);
    expect(renderer.groundProgress).toEqual({ completed: 0, total: 1 });
    received = true;
    store.changed.add('0:0');
    renderer.demand(demand);
    expect(renderer.groundProgress.completed).toBe(0); // Downloaded is not rendered.
    for (let i = 0; renderer.queued && i < 100; i++) renderer.tick();
    expect(renderer.groundProgress).toEqual({ completed: 1, total: 1 });
    chunk.rc1!.terraces = [{ cellX: 1, cellY: 1, height: 2 }];
    store.changed.add('0:0');
    expect(renderer.groundProgress.completed).toBe(0); // Receipt precedes requeue.
    renderer.demand(demand);
    expect(renderer.groundProgress.completed).toBe(0);
    for (let i = 0; renderer.queued && i < 100; i++) renderer.tick();
    expect(renderer.groundProgress.completed).toBe(1);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('refreezes published ground and its picking bounds after origin shifts and toric reprojection', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('ground', scene);
  const space = new WorldSpace(128, 128, { cellX: 0, cellY: 0 });
  const chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(36).fill(1),
    elevations: Array(36).fill(0),
    features: [],
    occupiedCells: [],
  };
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 128, heightCells: 128, chunkSize: 4 },
    changed: new Set<string>(),
    demand,
    chunk: () => chunk,
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    space,
    material,
    material,
    () => [],
    () => [],
    () => [],
  );
  try {
    renderer.demand(demand);
    for (let i = 0; renderer.queued && i < 50; i++) renderer.tick();
    const ground = renderer.meshes()[0]!;
    ground.isPickable = true;
    expect(ground.isWorldMatrixFrozen).toBe(true);
    const initial = ground.getBoundingInfo().boundingSphere.centerWorld.clone();
    renderer.shift(80, -40);
    expect(ground.getBoundingInfo().boundingSphere.centerWorld.x).toBeCloseTo(initial.x - 80);
    expect(ground.getBoundingInfo().boundingSphere.centerWorld.z).toBeCloseTo(initial.z + 40);
    // demand reprojects a retained resident from its canonical origin.
    renderer.demand(demand);
    const centre = ground.getBoundingInfo().boundingSphere.centerWorld;
    expect(centre.equalsWithEpsilon(initial)).toBe(true);
    expect(renderer.meshes()[0]).toBe(ground);
    expect(
      scene.pickWithRay(new Ray(new Vector3(centre.x, 100, centre.z), Vector3.Down()), (m) => m === ground)?.hit,
    ).toBe(true);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('places a hidden chunk again when it shows, not at each origin shift (ticket 35)', () => {
  // Hot path (AGENTS.md): a chunk border moves the origin; sixteen resident chunks hold thousands of
  // meshes, and half of them are behind the view.
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('ground', scene);
  const space = new WorldSpace(128, 128, { cellX: 0, cellY: 0 });
  const chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(36).fill(1),
    elevations: Array(36).fill(0),
    features: [],
    occupiedCells: [],
  };
  const shown = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }],
    hidden = [{ ...shown[0]!, visible: false }];
  const store = {
    world: { widthCells: 128, heightCells: 128, chunkSize: 4 },
    changed: new Set<string>(),
    demand: shown,
    chunk: () => chunk,
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    space,
    material,
    material,
    () => [],
    () => [],
    () => [],
  );
  try {
    renderer.demand(shown);
    for (let i = 0; renderer.queued && i < 50; i++) renderer.tick();
    const ground = renderer.meshes()[0]!,
      initial = ground.getBoundingInfo().boundingSphere.centerWorld.clone(),
      placed = vi.spyOn(ground, 'freezeWorldMatrix');
    renderer.demand(hidden);
    expect(ground.isEnabled()).toBe(false);
    // Two chunk borders while it is out of view: nothing of it is placed.
    for (const cellX of [4, 8]) {
      const shift = space.rebase({ cellX, cellY: 0 }, 4)!;
      renderer.shift(shift.x, shift.z);
      renderer.demand(hidden);
    }
    expect(placed).not.toHaveBeenCalled();
    // It shows: placed once, where the two shifts carried it.
    renderer.demand(shown);
    expect(ground.isEnabled()).toBe(true);
    expect(placed).toHaveBeenCalledTimes(1);
    const centre = ground.getBoundingInfo().boundingSphere.centerWorld;
    expect(centre.x).toBeCloseTo(initial.x - 8 * 2.5, 6);
    expect(centre.z).toBeCloseTo(initial.z, 6);
    // In view, a shift places it at once, as before.
    const shift = space.rebase({ cellX: 12, cellY: 0 }, 4)!;
    renderer.shift(shift.x, shift.z);
    expect(placed).toHaveBeenCalledTimes(2);
    expect(ground.getBoundingInfo().boundingSphere.centerWorld.x).toBeCloseTo(initial.x - 12 * 2.5, 6);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('publishes nearby trees after their ground without waiting for all ground and pebbles', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(34 ** 2).fill(1),
    elevations: Array(34 ** 2).fill(0),
    occupiedCells: [],
    features: [{ id: 'nearby-tree', type: 'woodland', cellX: 2, cellY: 2, variantSeed: 0, deposit: null }],
  };
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 1024, heightCells: 1024, chunkSize: 32 },
    changed: new Set<string>(),
    demand,
    chunk: () => chunk,
    key: (x: number, y: number) => `${Math.floor(x / 32)}:${Math.floor(y / 32)}`,
  };
  let clock = 0,
    trees = 0;
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(1024, 1024, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    () => {
      expect(renderer.rendered(2, 2)).toBe(true);
      trees++;
      return [];
    },
    () => ({ cellX: 2, cellY: 2 }),
    () => (clock += 0.6),
  );
  try {
    renderer.demand(demand);
    for (let frame = 0; frame < 8; frame++) renderer.tick();
    expect(trees).toBe(1);
    expect(renderer.queued).toBeGreaterThan(0);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('reuses resident geometry when rotation hides a tile and then reveals it again', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(34 ** 2).fill(1),
    elevations: Array(34 ** 2).fill(0),
    occupiedCells: [],
    features: [{ id: 'retained-tree', type: 'woodland', cellX: 1, cellY: 1, variantSeed: 0, deposit: null }],
  };
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 1024, heightCells: 1024, chunkSize: 32 },
    changed: new Set<string>(),
    demand,
    chunk: () => chunk,
    key: (x: number, y: number) => `${Math.floor(x / 32)}:${Math.floor(y / 32)}`,
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(1024, 1024, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    () => [MeshBuilder.CreateBox('retained-tree', {}, scene)],
  );
  try {
    renderer.demand(demand, (x, y) => x === 0 && y === 0);
    for (let frame = 0; renderer.queued && frame < 50; frame++) renderer.tick();
    const first = renderer.meshes()[0]!;
    const tree = renderer.meshes().find((m) => m.name === 'retained-tree')!;
    renderer.setVisible(false);
    renderer.demand(demand, (x, y) => x === 0 && y === 0);
    expect(first.isEnabled()).toBe(false);
    expect(first.isDisposed()).toBe(false);
    renderer.setVisible(true);
    expect(first.isEnabled()).toBe(true);
    renderer.demand(demand, (x, y) => x === 4 && y === 0);
    for (let frame = 0; renderer.queued && frame < 50; frame++) renderer.tick();
    expect(first.isDisposed()).toBe(false);
    expect(tree.isDisposed()).toBe(false);
    expect(renderer.rendered(0, 0)).toBe(false);
    renderer.demand(demand, (x, y) => x === 0 && y === 0);
    expect(renderer.queued).toBe(0);
    expect(renderer.meshes()).toContain(first);
    expect(renderer.rendered(0, 0)).toBe(true);
    // Retention must not make a feature immortal after a complete server scope removes it.
    chunk.features = [];
    store.changed.add('0:0');
    renderer.demand(demand, (x, y) => x === 0 && y === 0);
    expect(tree.isDisposed()).toBe(true);
    expect(first.isDisposed()).toBe(false);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('evicts graphics even when old chunks remain in the data prefetch ring, and releases Babylon resources', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const chunks = new Map<string, TerrainChunk>();
  const store = {
    world: { widthCells: 1024, heightCells: 1024, chunkSize: 4 },
    changed: new Set<string>(),
    demand: [] as ChunkDemand[],
    chunk: (key: string) => chunks.get(key),
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(1024, 1024, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => {
      const mesh = MeshBuilder.CreateBox('decor', {}, scene);
      mesh.material = material;
      return [mesh];
    },
    () => [],
  );
  let previous: ChunkDemand[] = [];
  try {
    for (let step = 0; step < 30; step++) {
      const visible = Array.from({ length: TERRAIN_STREAMING.graphicChunks - 1 }, (_, i) => {
        const x = step * 4 + (i % 4),
          y = Math.floor(i / 4),
          key = `${x}:${y}`;
        chunks.set(key, {
          chunkX: x,
          chunkY: y,
          originCellX: x * 4,
          originCellY: y * 4,
          terrainCodes: Array(36).fill(1),
          elevations: Array(36).fill(0),
          features: [],
          occupiedCells: [],
        });
        return { key, chunkX: x, chunkY: y, visible: true, distance: i };
      });
      store.demand = [...visible, ...previous.map((d) => ({ ...d, visible: false }))];
      renderer.demand(store.demand);
      expect(renderer.residents.size).toBeLessThanOrEqual(TERRAIN_STREAMING.graphicChunks - 1);
      for (let frame = 0; renderer.queued && frame < 500; frame++) renderer.tick();
      expect(renderer.queued).toBe(0);
      for (let frame = 0; renderer.pendingDisposals && frame < 500; frame++) renderer.tick();
      expect(renderer.pendingDisposals).toBe(0);
      expect(scene.meshes.length).toBe(visible.length * 2);
      expect(scene.geometries.length).toBe(visible.length * 2);
      expect(scene.transformNodes.length).toBe(visible.length);
      previous = visible;
    }
    expect(renderer.peakGraphicChunks).toBeLessThanOrEqual(TERRAIN_STREAMING.graphicChunks);
    renderer.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.geometries).toHaveLength(0);
    expect(scene.transformNodes).toHaveLength(0);
    expect(scene.materials).toContain(material);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('keeps RC1 ground after road and revision edits but rebuilds a changed terrace', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(34 ** 2).fill(1),
    elevations: Array(34 ** 2).fill(0),
    occupiedCells: [],
    features: [],
    rc1: { stride: 65, heights: Array(65 ** 2).fill(1), water: Array(65 ** 2).fill(0), terraces: [] },
  };
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 512, heightCells: 256, chunkSize: 32 },
    changed: new Set<string>(),
    demand,
    chunk: () => chunk,
    key: (x: number, y: number) => `${Math.floor(x / 32)}:${Math.floor(y / 32)}`,
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(512, 256, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    () => [],
  );
  const drain = () => {
    for (let frame = 0; renderer.queued && frame < 2000; frame++) renderer.tick();
    expect(renderer.queued).toBe(0);
  };
  try {
    const plan = emptyInfrastructure();
    renderer.setInfrastructure(plan);
    renderer.setRoads([]);
    renderer.demand(demand);
    drain();
    const initial = [...renderer.meshes()],
      version = renderer.version;
    plan.roads.push({
      id: 'road',
      operation: 'paint',
      material: 'stone-1',
      width: 4,
      border: true,
      points: [
        { x: 16, y: 16 },
        { x: 32, y: 16 },
      ],
    });
    plan.revision++;
    const routes = [
      {
        id: 'automatic',
        kind: 'building' as const,
        destination: { cellX: 3, cellY: 2 },
        cells: [
          { cellX: 1, cellY: 2 },
          { cellX: 3, cellY: 2 },
        ],
      },
    ];
    renderer.setInfrastructure(plan);
    renderer.setRoads(routes);
    expect(renderer.queued).toBe(0);
    expect(renderer.version).toBe(version);
    expect(renderer.meshes()).toEqual(initial);
    expect(initial.every((mesh) => !mesh.isDisposed())).toBe(true);
    plan.revision++;
    renderer.setInfrastructure(plan);
    renderer.setRoads(routes);
    expect(renderer.queued).toBe(0);
    expect(renderer.version).toBe(version);
    expect(renderer.meshes()).toEqual(initial);
    // A complete chunk refresh must retain this rule, rather than smuggling the road revision into its signature.
    store.changed.add('0:0');
    renderer.demand(demand);
    expect(renderer.queued).toBe(0);
    expect(renderer.meshes()).toEqual(initial);
    chunk.rc1!.terraces = [{ cellX: 2, cellY: 2, height: 1.25 }];
    store.changed.add('0:0');
    renderer.demand(demand);
    expect(renderer.queued).toBeGreaterThan(0);
    drain();
    expect(renderer.version).toBeGreaterThan(version);
    expect(initial.some((mesh) => mesh.isDisposed())).toBe(true);
    const ground = renderer.residents.get('0:0')!.units.get('ground:0:0')!.meshes[0]!;
    expect(Math.max(...ground.getVerticesData('position')!.filter((_, i) => i % 3 === 1))).toBeCloseTo(3.125);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('rebuilds only the ground units whose shared vertices changed, never the whole chunk', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const patch = () => ({
    model: 'vertices' as const,
    stride: 33,
    heights: Array(33 ** 2).fill(1),
    water: Array(33 ** 2).fill(0),
    terraces: [],
  });
  let chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(34 ** 2).fill(1),
    elevations: Array(34 ** 2).fill(0),
    occupiedCells: [],
    features: [],
    rc1: patch(),
  };
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 512, heightCells: 256, chunkSize: 32 },
    changed: new Set<string>(),
    demand,
    chunk: () => chunk,
    key: (x: number, y: number) => `${Math.floor(x / 32)}:${Math.floor(y / 32)}`,
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(512, 256, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    () => [],
  );
  const drain = () => {
    for (let frame = 0; renderer.queued && frame < 2000; frame++) renderer.tick();
    expect(renderer.queued).toBe(0);
  };
  const edit = (vertices: Array<[number, number]>) => {
    const rc1 = patch();
    for (const [x, y] of vertices) rc1.heights[y * 33 + x] = 2;
    chunk = { ...chunk, rc1 };
    store.changed.add('0:0');
    renderer.demand(demand);
    return renderer.queued;
  };
  try {
    renderer.demand(demand);
    drain();
    // 4-cell units: vertex (10,10) is read by the unit 8:8 only.
    expect(edit([[10, 10]])).toBe(1);
    drain();
    // A brush's four corners around the vertex (12,12), on a unit corner: the four units sharing it.
    expect(
      edit([
        [10, 10],
        [12, 12],
      ]),
    ).toBe(4);
    drain();
    // The same heights again: nothing.
    expect(
      edit([
        [10, 10],
        [12, 12],
      ]),
    ).toBe(0);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('bounds a live terraforming stroke to one ground unit per frame, without ever requeuing the chunk', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const heights = Array(33 ** 2).fill(1);
  const patch = () => ({
    model: 'vertices' as const,
    stride: 33,
    heights: [...heights],
    water: Array(33 ** 2).fill(0),
    terraces: [],
  });
  // A forest chunk: the full pass reads its features; the live path must not.
  let featureReads = 0;
  const trees = Array.from({ length: 200 }, (_, i) => ({
    id: `tree-${i}`,
    type: 'tree' as const,
    cellX: i % 32,
    cellY: 20 + Math.floor(i / 32),
    variantSeed: i,
  }));
  const withFeatures = (rc1: ReturnType<typeof patch>): TerrainChunk =>
    Object.defineProperty(
      {
        chunkX: 0,
        chunkY: 0,
        originCellX: 0,
        originCellY: 0,
        terrainCodes: Array(34 ** 2).fill(1),
        elevations: Array(34 ** 2).fill(0),
        occupiedCells: [],
        rc1,
      },
      'features',
      {
        get: () => {
          featureReads++;
          return trees;
        },
        enumerable: true,
      },
    ) as unknown as TerrainChunk;
  let chunk = withFeatures(patch());
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 512, heightCells: 256, chunkSize: 32 },
    changed: new Set<string>(),
    groundEdits: new Map<string, Set<number>>(),
    demand,
    chunk: () => chunk,
    key: (x: number, y: number) => `${Math.floor(x / 32)}:${Math.floor(y / 32)}`,
  };
  // Every clock reading advances 0.3 ms: one unit's admission fills the 1 ms budget.
  let clock = 0;
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(512, 256, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    () => [],
    undefined,
    () => (clock += 0.3),
  );
  try {
    renderer.demand(demand);
    for (let frame = 0; renderer.queued && frame < 2000; frame++) renderer.tick(TERRAIN_STREAMING.admissionMs);
    // A fast stroke: two cells per frame along a row, 30 frames, as TerrainStore.predict publishes them.
    featureReads = 0;
    let maxBuilt = 0;
    for (let frame = 0; frame < 30; frame++) {
      const edits = new Set<number>();
      for (const cellX of [frame, frame + 1])
        for (const [dx, dy] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const index = (5 + dy!) * 33 + cellX + dx!;
          heights[index] = 2 + frame * 0.25;
          edits.add(index);
        }
      chunk = withFeatures(patch());
      store.groundEdits.set('0:0', edits);
      renderer.queueGroundEdits();
      const before = renderer.groundVersion;
      renderer.tick(TERRAIN_STREAMING.admissionMs);
      maxBuilt = Math.max(maxBuilt, renderer.groundVersion - before);
    }
    expect(maxBuilt).toBe(1);
    expect(featureReads).toBe(0);
    expect(store.changed.size).toBe(0);
    // After the stroke, the units catch up one per frame; then a full pass finds nothing to rebuild.
    for (let frame = 0; renderer.queued && frame < 200; frame++) {
      const before = renderer.groundVersion;
      renderer.tick(TERRAIN_STREAMING.admissionMs);
      expect(renderer.groundVersion - before).toBeLessThanOrEqual(1);
    }
    store.changed.add('0:0');
    renderer.demand(demand);
    expect([...renderer['residents'].get('0:0')!.units.keys()].length).toBeGreaterThan(0);
    expect(renderer.queued).toBe(0);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('hands each ground unit exactly its road cells, including a partial unit at the chunk edge', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('ground', scene);
  // Six cells per chunk and four per unit: the second unit spans cells 4..7 of the chunk.
  const chunk: TerrainChunk = {
    chunkX: 1,
    chunkY: 0,
    originCellX: 6,
    originCellY: 0,
    terrainCodes: Array(36).fill(1),
    elevations: Array(36).fill(0),
    features: [],
    occupiedCells: [],
  };
  const demand = [{ key: '1:0', chunkX: 1, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 64, heightCells: 64, chunkSize: 6 },
    changed: new Set<string>(),
    demand,
    chunk: () => chunk,
    key: (x: number, y: number) => `${Math.floor(x / 6)}:${Math.floor(y / 6)}`,
  };
  const space = new WorldSpace(64, 64, { cellX: 0, cellY: 0 });
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    space,
    material,
    material,
    () => [],
    () => [],
    () => [],
  );
  try {
    const routes = [
      {
        id: 'automatic',
        kind: 'building' as const,
        destination: { cellX: 16, cellY: 1 },
        cells: Array.from({ length: 14 }, (_, i) => ({ cellX: 3 + i, cellY: 1 })),
      },
    ];
    renderer.setInfrastructure(emptyInfrastructure());
    renderer.setRoads(routes);
    renderer.demand(demand);
    for (let frame = 0; renderer.queued && frame < 2000; frame++) renderer.tick();
    const paved = [...pavedProfiles(routes, 64, 64)];
    for (const x of [0, 4]) {
      const expected = paved
        .filter(([key]) => {
          const [cellX, cellY] = key.split(':').map(Number);
          return cellX! >= 6 + x && cellX! < 10 + x && cellY! >= 0 && cellY! < 4;
        })
        .sort(([a], [b]) => a.localeCompare(b));
      const signature = renderer.residents.get('1:0')!.units.get(`ground:${x}:0`)!.signature;
      expect(expected.length).toBeGreaterThan(0);
      expect(JSON.parse(signature)[2]).toEqual(expected);
    }
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('rebuilds its mesh list only when a unit mesh is added or disposed (audit of 11 November)', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('ground', scene);
  const chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(36).fill(1),
    elevations: Array(36).fill(0),
    features: [],
    occupiedCells: [],
    rc1: { stride: 9, heights: Array(81).fill(1), water: Array(81).fill(0), terraces: [] },
  };
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 128, heightCells: 128, chunkSize: 4 },
    changed: new Set<string>(['0:0']),
    demand,
    chunk: () => chunk,
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(128, 128, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    () => [],
  );
  try {
    renderer.demand(demand);
    for (let i = 0; renderer.queued && i < 100; i++) renderer.tick();
    const first = renderer.meshes();
    expect(first.length).toBeGreaterThan(0);
    // Read every frame by the scene: the same list while nothing changed.
    renderer.demand(demand);
    expect(renderer.meshes()).toBe(first);
    const version = renderer.meshVersion;
    chunk.rc1!.terraces = [{ cellX: 1, cellY: 1, height: 2 }];
    store.changed.add('0:0');
    renderer.demand(demand);
    for (let i = 0; renderer.queued && i < 100; i++) renderer.tick();
    expect(renderer.meshVersion).toBeGreaterThan(version);
    const second = renderer.meshes();
    expect(second).not.toBe(first);
    expect(second.every((mesh) => !mesh.isDisposed())).toBe(true);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

/** A row of chunks of one block each, with their ground and twenty decor meshes. */
function streamedRow(now: () => number) {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const chunks = new Map<string, TerrainChunk>();
  const store = {
    world: { widthCells: 1024, heightCells: 1024, chunkSize: 4 },
    changed: new Set<string>(),
    demand: [] as ChunkDemand[],
    chunk: (key: string) => chunks.get(key),
    key: (x: number, y: number) => `${Math.floor(x / 4)}:${Math.floor(y / 4)}`,
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(1024, 1024, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => Array.from({ length: 20 }, () => MeshBuilder.CreateBox('decor', { size: 0.1 }, scene)),
    () => [],
    undefined,
    now,
  );
  /** Looks at `count` chunks from `from`; without data they only push the others out. */
  const look = (from: number, count: number, data = true) => {
    store.demand = Array.from({ length: count }, (_, i) => {
      const x = from + i,
        key = `${x}:0`;
      if (data)
        chunks.set(key, {
          chunkX: x,
          chunkY: 0,
          originCellX: x * 4,
          originCellY: 0,
          terrainCodes: Array(36).fill(1),
          elevations: Array(36).fill(0),
          features: [],
          occupiedCells: [],
        });
      return { key, chunkX: x, chunkY: 0, visible: true, distance: i };
    });
    renderer.demand(store.demand);
  };
  const close = () => {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  };
  return { scene, renderer, look, close };
}

it('hides evicted chunks at once and disposes their meshes a few per frame (ticket 35)', () => {
  const { scene, renderer, look, close } = streamedRow(() => 0);
  try {
    look(0, TERRAIN_STREAMING.graphicChunks - 1);
    renderer.tick();
    expect(renderer.queued).toBe(0);
    const perChunk = scene.meshes.length / 16,
      meshVersion = renderer.meshVersion,
      built = new Map([...renderer.residents].map(([key, r]) => [key, [...r.units.values()].flatMap((u) => u.meshes)]));
    // Chunks 11 to 15 stay in view; six of the eleven behind must go.
    look(11, 11, false);
    const evicted = [...built.keys()].filter((key) => !renderer.residents.has(key));
    expect(evicted).toHaveLength(6);
    // Nothing destroyed in the call, yet those chunks are gone for every reader and no longer drawn.
    expect(scene.meshes).toHaveLength(16 * perChunk);
    expect(renderer.meshes()).toHaveLength(10 * perChunk);
    expect(renderer.meshVersion).toBeGreaterThan(meshVersion);
    for (const [key, meshes] of built) {
      const gone = evicted.includes(key);
      expect(renderer.hasGround(Number(key.split(':')[0]) * 4, 0)).toBe(!gone);
      if (gone) expect(meshes.some((mesh) => mesh.isEnabled() || mesh.isDisposed())).toBe(false);
    }
    // Each chunk: its meshes and its root.
    expect(renderer.pendingDisposals).toBe(6 * (perChunk + 1));
    for (let frame = 0; renderer.pendingDisposals && frame < 100; frame++) {
      const before = renderer.pendingDisposals;
      renderer.tick();
      expect(before - renderer.pendingDisposals).toBe(Math.min(before, TERRAIN_STREAMING.disposalsPerFrame));
    }
    expect(renderer.pendingDisposals).toBe(0);
    expect(scene.meshes).toHaveLength(10 * perChunk);
    expect(scene.geometries).toHaveLength(10 * perChunk);
    expect(scene.transformNodes).toHaveLength(10);
  } finally {
    close();
  }
});

it('stops disposing when the frame time for it is spent, but always disposes one', () => {
  let step = 0,
    clock = 0;
  const { renderer, look, close } = streamedRow(() => (clock += step));
  try {
    look(0, TERRAIN_STREAMING.graphicChunks - 1);
    renderer.tick();
    look(100, 5, false);
    for (const [ms, disposed] of [
      [TERRAIN_STREAMING.disposalMs * 0.4, 3],
      [TERRAIN_STREAMING.disposalMs * 3, 1],
    ] as const) {
      step = ms;
      const before = renderer.pendingDisposals;
      renderer.tick();
      expect(before - renderer.pendingDisposals).toBe(disposed);
    }
  } finally {
    step = 0;
    close();
  }
});

it('bounds the evicted chunks awaiting disposal, all disposed with the renderer', () => {
  const { scene, renderer, look, close } = streamedRow(() => 0);
  try {
    look(0, TERRAIN_STREAMING.graphicChunks - 1);
    renderer.tick();
    const perChunk = scene.meshes.length / 16;
    look(100, 16);
    renderer.tick();
    // Sixteen more while the first sixteen still wait: the oldest go at once.
    look(200, 16);
    expect(renderer.pendingDisposals).toBeGreaterThan(0);
    expect(renderer.pendingDisposals).toBeLessThanOrEqual(TERRAIN_STREAMING.retiredChunks * (perChunk + 1));
    expect(scene.meshes.length).toBeLessThanOrEqual(TERRAIN_STREAMING.retiredChunks * perChunk);
    renderer.dispose();
    expect(renderer.pendingDisposals).toBe(0);
    expect(scene.meshes).toHaveLength(0);
    expect(scene.geometries).toHaveLength(0);
    expect(scene.transformNodes).toHaveLength(0);
  } finally {
    close();
  }
});

it('versions the published ground chunk by chunk, never reusing a number', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const chunkAt = (x: number): TerrainChunk => ({
    chunkX: x,
    chunkY: 0,
    originCellX: x * 8,
    originCellY: 0,
    terrainCodes: Array(100).fill(1),
    elevations: Array(100).fill(0),
    features: [],
    occupiedCells: [],
    rc1: { stride: 9, heights: Array(81).fill(1), water: Array(81).fill(0), terraces: [] },
  });
  const chunks = new Map([['0:0', chunkAt(0)]]);
  const entry = (x: number) => ({ key: `${x}:0`, chunkX: x, chunkY: 0, visible: true, distance: x });
  const store = {
    world: { widthCells: 128, heightCells: 128, chunkSize: 8 },
    changed: new Set<string>(),
    demand: [] as ChunkDemand[],
    chunk: (key: string) => chunks.get(key),
    key: (x: number, y: number) => `${Math.floor(x / 8)}:${Math.floor(y / 8)}`,
  };
  // Every clock reading advances 0.6 ms: one unit a frame.
  let clock = 0;
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(128, 128, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    () => [],
    undefined,
    () => (clock += 0.6),
  );
  const first = () => renderer.groundVersionAt(3, 2),
    second = () => renderer.groundVersionAt(11, 5);
  const seen = new Set<number>([0]);
  /** Frames until nothing waits, collecting every version the first chunk takes. */
  const drain = () => {
    const versions: number[] = [];
    for (let frame = 0, last = first(); renderer.queued && frame < 200; frame++) {
      renderer.tick();
      if (first() !== last) versions.push((last = first()));
    }
    expect(renderer.queued).toBe(0);
    return versions;
  };
  const look = (...xs: number[]) => {
    store.demand = xs.map(entry);
    renderer.demand(store.demand);
  };
  try {
    expect(first()).toBe(0);
    look(0);
    expect(first()).toBe(0); // Queued, nothing published yet.
    const published = drain();
    expect(published).toHaveLength(4); // One per ground unit of the chunk.
    expect(new Set(published).size).toBe(4);
    published.forEach((v) => seen.add(v));
    const settled = first();
    expect(second()).toBe(0);
    chunks.set('1:0', chunkAt(1));
    look(0, 1);
    expect(drain()).toEqual([]); // The other chunk's ground leaves this one alone.
    const other = second();
    expect(other).toBeGreaterThan(0);
    expect(seen.has(other)).toBe(false);
    seen.add(other);
    // A unit replaced by a new terrace.
    chunks.get('0:0')!.rc1!.terraces = [{ cellX: 1, cellY: 1, height: 2 }];
    store.changed.add('0:0');
    look(0, 1);
    drain();
    const replaced = first();
    expect(replaced).not.toBe(settled);
    expect(seen.has(replaced)).toBe(false);
    seen.add(replaced);
    expect(second()).toBe(other);
    expect(renderer.groundVersionAt(3 - 128, 2 + 128)).toBe(replaced); // Any cell of the torus.
    renderer.setVisible(false);
    expect([first(), second()]).toEqual([0, 0]);
    renderer.setVisible(true);
    expect([first(), second()]).toEqual([replaced, other]);
    // Fifteen chunks without data push the first one out, the second stays in view.
    look(1, ...Array.from({ length: 15 }, (_, i) => i + 2));
    expect([first(), second()]).toEqual([0, other]);
    look(0, 1);
    drain();
    expect(first()).toBeGreaterThan(0);
    expect(seen.has(first())).toBe(false);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('tells which ground units are drawn: published, hidden, shown again and evicted', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const chunk: TerrainChunk = {
    chunkX: 1,
    chunkY: 0,
    originCellX: 8,
    originCellY: 0,
    terrainCodes: Array(100).fill(1),
    elevations: Array(100).fill(0),
    features: [],
    occupiedCells: [],
  };
  const store = {
    world: { widthCells: 512, heightCells: 512, chunkSize: 8 },
    changed: new Set<string>(),
    demand: [] as ChunkDemand[],
    chunk: (key: string) => (key === '1:0' ? chunk : undefined),
    key: (x: number, y: number) => `${Math.floor(x / 8)}:${Math.floor(y / 8)}`,
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(512, 512, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    () => [],
    undefined,
    () => 0,
  );
  const told: [number, number, boolean][] = [];
  renderer.onGround = (x, y, drawn) => told.push([x, y, drawn]);
  const take = () => told.splice(0).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const all = (drawn: boolean) => [
    [8, 0, drawn],
    [12, 0, drawn],
    [8, 4, drawn],
    [12, 4, drawn],
  ];
  const look = (visible: boolean, others = 0) => {
    store.demand = [
      { key: '1:0', chunkX: 1, chunkY: 0, visible, distance: 0 },
      // Chunks without data, which only push the others out.
      ...Array.from({ length: others }, (_, i) => ({
        key: `${i + 2}:0`,
        chunkX: i + 2,
        chunkY: 0,
        visible: true,
        distance: i + 1,
      })),
    ];
    renderer.demand(store.demand);
  };
  try {
    look(true);
    expect(take()).toEqual([]); // Queued: the data is there, nothing is drawn.
    renderer.tick();
    expect(take()).toEqual(all(true));
    renderer.setVisible(false);
    expect(take()).toEqual(all(false));
    renderer.setVisible(true);
    expect(take()).toEqual(all(true));
    // Outside the camera's demand the chunk is hidden, though its ground is kept.
    look(false);
    expect(take()).toEqual(all(false));
    look(false);
    expect(take()).toEqual([]);
    look(true);
    expect(take()).toEqual(all(true));
    store.demand = store.demand.slice(1);
    look(false, 16);
    expect(renderer.residents.has('1:0')).toBe(false);
    expect(take()).toEqual(all(false));
    renderer.dispose();
    expect(take()).toEqual([]);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

/** A woodland chunk of 32 cells and a mask of its northern blocks, by number. */
const northern =
  (...blocks: number[]) =>
  (x: number, y: number) =>
    y === 0 && blocks.includes(x / 4);

it('signs only the blocks a moved mask brings in on a chunk the store has not changed (ticket 35)', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const grove = (id: string, cellX: number): NaturalFeature => ({
    id,
    type: 'woodland',
    cellX,
    cellY: 1,
    variantSeed: 1,
    deposit: null,
  });
  const chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(34 ** 2).fill(1),
    elevations: Array(34 ** 2).fill(0),
    occupiedCells: [],
    features: [grove('west', 1), grove('middle', 5), grove('east', 9)],
  };
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const read = vi.fn(() => chunk);
  const store = {
    world: { widthCells: 512, heightCells: 256, chunkSize: 32 },
    changed: new Set<string>(),
    demand,
    chunk: read,
    key: () => '0:0',
    featureVersion: () => 1,
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(512, 256, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    (features) => [MeshBuilder.CreateBox(features[0]!.id, {}, scene)],
  );
  const redrawn = vi.fn();
  renderer.onWoodlandUnchanged = redrawn;
  const drain = () => {
    for (let frame = 0; renderer.queued && frame < 200; frame++) renderer.tick();
    expect(renderer.queued).toBe(0);
  };
  /** Moves the mask and counts what it cost: signatures computed and chunk copies taken. */
  const move = (...blocks: number[]) => {
    read.mockClear();
    const stringify = vi.spyOn(JSON, 'stringify');
    renderer.demand(demand, northern(...blocks));
    const cost = { signatures: stringify.mock.calls.length, reads: read.mock.calls.length };
    stringify.mockRestore();
    return cost;
  };
  try {
    move(0, 1);
    drain();
    // One block more: its ground, its decor and its grove, nothing of the two others.
    expect(move(0, 1, 2)).toEqual({ signatures: 3, reads: 1 });
    expect(renderer.queued).toBe(3);
    // Another while these still wait: signed alone, from the copy they already hold.
    expect(move(0, 1, 2, 3)).toEqual({ signatures: 2, reads: 0 });
    expect(renderer.queued).toBe(5);
    drain();
    // Blocks already built cost nothing: a narrower mask, a wider one, or the chunk back into view.
    expect(move(0)).toEqual({ signatures: 0, reads: 0 });
    expect(move(0, 1, 2, 3)).toEqual({ signatures: 0, reads: 0 });
    renderer.demand([{ ...demand[0]!, visible: false }], northern());
    expect(move(0, 1, 2, 3)).toEqual({ signatures: 0, reads: 0 });
    expect(renderer.queued).toBe(0);
    expect(redrawn).not.toHaveBeenCalled();
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('reads a chunk again for what the store changed while a block was out of view', async () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const initial = {
    world: { id: 'mask-world', generationVersion: 2, widthCells: 512, heightCells: 256, chunkSize: 32 },
    region: { originCellX: 0, originCellY: 0, width: 1, height: 1, terrainCodes: [1], elevations: [0], features: [] },
    cells: [],
    village: { extractions: [] },
  } as unknown as VillageState;
  let respond!: (response: TerrainResponse | TerrainUpdatesResponse) => void;
  let now = 0;
  const store = new TerrainStore(
    initial,
    () => new Promise((resolve) => (respond = resolve)),
    () => now,
  );
  const deposit: StoneDeposit = {
    featureId: 'grove',
    resourceCode: 'wood',
    cellX: 9,
    cellY: 1,
    initialAmount: 2000,
    remainingAmount: 2000,
    reservedAmount: 0,
    availableAmount: 2000,
    state: 'available',
    revision: 1,
    updatedAt: '2026-12-29T00:00:00.000Z',
  };
  const felled = (revision: number, ...trees: number[]): StoneDeposit => ({
    ...deposit,
    revision,
    trees: trees.map((treeIndex) => ({
      treeIndex,
      remainingAmount: 500,
      reservedAmount: 0,
      felledAt: deposit.updatedAt,
      stumpRemoved: false,
      workedAt: deposit.updatedAt,
      generation: 0,
    })),
  });
  const ground = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(34 ** 2).fill(1),
    elevations: Array(34 ** 2).fill(0),
    occupiedCells: [],
  };
  const renderer = new TerrainRenderer(
    scene,
    store,
    new WorldSpace(512, 256, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    (features) => [MeshBuilder.CreateBox(features[0]!.id, {}, scene)],
  );
  const redrawn = vi.fn<(feature: NaturalFeature) => void>();
  renderer.onWoodlandUnchanged = redrawn;
  renderer.serverNow = () => Date.parse(deposit.updatedAt);
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const look = (...blocks: number[]) => renderer.demand(demand, northern(...blocks));
  const drain = () => {
    for (let frame = 0; renderer.queued && frame < 200; frame++) renderer.tick();
    expect(renderer.queued).toBe(0);
  };
  const answer = async (chunk: unknown) => {
    respond({ world: initial.world, chunks: [chunk] } as TerrainResponse);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const grove = () => scene.meshes.find((mesh) => mesh.name === 'grove');
  try {
    store.demandChunks(demand);
    now = 1000;
    store.tick();
    await answer({
      ...ground,
      features: [{ id: 'grove', type: 'woodland', cellX: 9, cellY: 1, variantSeed: 1, deposit }],
    });
    look(0, 2);
    drain();
    const untouched = grove();
    // The first felled tree adds a stump: the grove is rebuilt when its block comes back.
    look(0);
    store.deposit(felled(2, 0));
    look(0);
    expect(renderer.queued).toBe(0);
    look(0, 2);
    drain();
    expect(untouched!.isDisposed()).toBe(true);
    // The next one only redraws it: the scene is told when the block comes back.
    look(0);
    store.deposit(felled(3, 0, 1));
    look(0);
    redrawn.mockClear();
    look(0, 2);
    expect(redrawn.mock.calls.map(([f]) => f.deposit?.revision)).toEqual([3]);
    // The same when the whole chunk was out of view.
    renderer.demand([{ ...demand[0]!, visible: false }], northern());
    store.deposit(felled(4, 0, 1, 2));
    look(0);
    redrawn.mockClear();
    look(0, 2);
    expect(redrawn.mock.calls.map(([f]) => f.deposit?.revision)).toEqual([4]);
    // A resource the server no longer sends disappears, its block out of view or not.
    look(0);
    store.invalidate('0:0');
    now = 20_000;
    store.tick();
    await answer({ ...ground, features: [] });
    look(0);
    expect(grove()).toBeUndefined();
    look(0, 2);
    drain();
    expect(grove()).toBeUndefined();
  } finally {
    store.dispose();
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('redraws the groves whose trees changed stage with time alone, a few per frame, without reading a chunk', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const worked = Date.parse('2026-12-29T00:00:00.000Z');
  const grove = (i: number, revision = 1): NaturalFeature => ({
    id: `grove-${i}`,
    type: 'woodland',
    cellX: i % 8,
    cellY: Math.floor(i / 8),
    variantSeed: i,
    deposit: {
      featureId: `grove-${i}`,
      resourceCode: 'wood',
      cellX: i % 8,
      cellY: Math.floor(i / 8),
      initialAmount: 1000,
      remainingAmount: 500,
      reservedAmount: 0,
      availableAmount: 500,
      state: 'available',
      revision,
      updatedAt: new Date(worked).toISOString(),
      trees: [
        {
          treeIndex: 1,
          remainingAmount: 0,
          reservedAmount: 0,
          felledAt: new Date(worked).toISOString(),
          stumpRemoved: false,
          workedAt: new Date(worked).toISOString(),
          generation: 0,
        },
      ],
    },
  });
  const chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(100).fill(1),
    elevations: Array(100).fill(0),
    features: Array.from({ length: 30 }, (_, i) => grove(i)),
    occupiedCells: [],
  };
  let reads = 0,
    clock = worked;
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 128, heightCells: 128, chunkSize: 8 },
    changed: new Set<string>(),
    demand,
    key: () => '0:0',
    featureVersion: () => 1,
    ground: () => ({ code: 1, height: 0 }),
    chunk: () => {
      reads++;
      return chunk;
    },
  };
  // Wired as BabylonVillageScene: a grove built or redrawn sets its next stage, one disposed leaves.
  const stages = new GroveStages(),
    groves = new Map<string, { feature: NaturalFeature }>(),
    built: string[] = [],
    redrawn: string[] = [];
  const follow = (feature: NaturalFeature, at: number) => stages.set(feature.id, nextStageAt(groveSlots(feature, at)));
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(128, 128, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    ([feature], at) => {
      const mesh = MeshBuilder.CreateBox(feature!.id, {}, scene),
        entry = { feature: feature! };
      built.push(feature!.id);
      groves.set(feature!.id, entry);
      follow(feature!, at);
      mesh.onDisposeObservable.addOnce(() => {
        if (groves.get(feature!.id) !== entry) return;
        groves.delete(feature!.id);
        stages.delete(feature!.id);
      });
      return [mesh];
    },
  );
  renderer.serverNow = () => clock;
  renderer.onWoodlandUnchanged = (feature, at) => {
    redrawn.push(feature.id);
    follow(feature, at);
  };
  /** One frame: what it redrew or queued. */
  const frame = () => {
    const due = stages.take(clock);
    for (const id of due) renderer.refreshWoodland(groves.get(id)!.feature);
    renderer.tick();
    return due.length;
  };
  const settle = () => {
    let most = 0;
    for (let i = 0; i < 200 && (i === 0 || renderer.queued || stages.waiting); i++) most = Math.max(most, frame());
    expect(renderer.queued).toBe(0);
    built.sort();
    redrawn.sort();
    return most;
  };
  const clear = () => {
    reads = built.length = redrawn.length = 0;
  };
  const all = chunk.features.map((f) => f.id).sort();
  try {
    renderer.demand(demand);
    settle();
    expect(built).toEqual(all);
    expect(stages.size).toBe(30);
    clear();
    // At rest: nothing asked of the renderer.
    for (let i = 0; i < 100; i++) expect(frame()).toBe(0);
    // Every stump becomes a sapling at once: new meshes, a bounded number of groves per frame.
    clock = worked + SAPLING_AGE_MS;
    expect(settle()).toBe(STAGES_PER_FRAME);
    expect([built, redrawn, reads]).toEqual([all, [], 0]);
    expect(scene.meshes.filter((mesh) => mesh.name.startsWith('grove-'))).toHaveLength(30);
    clear();
    // Then a shrub: the trees alone are redrawn.
    clock = worked + SHRUB_AGE_MS;
    expect(settle()).toBe(STAGES_PER_FRAME);
    expect([built, redrawn, reads]).toEqual([[], all, 0]);
    clear();
    // A newer deposit waits to be built (tree 0 felled): the stage due meanwhile does not undo it.
    chunk.features = chunk.features.map((f, i) => {
      if (i) return f;
      const deposit = grove(0, 2).deposit!,
        [tree] = deposit.trees!;
      return {
        ...f,
        deposit: { ...deposit, trees: [{ ...tree!, treeIndex: 0, workedAt: new Date(clock).toISOString() }, tree!] },
      };
    });
    store.changed.add('0:0');
    renderer.demand(demand);
    clock = worked + ADULT_AGE_MS;
    renderer.refreshWoodland(groves.get('grove-0')!.feature);
    settle();
    expect(new Set(built)).toEqual(new Set(all));
    expect(groves.get('grove-0')!.feature.deposit?.revision).toBe(2);
    // The chunk evicted, its groves leave the stages with their meshes.
    renderer.dispose();
    expect([groves.size, stages.size, stages.waiting]).toEqual([0, 0, 0]);
    renderer.refreshWoodland(chunk.features[0]!);
    expect(renderer.queued).toBe(0);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it.each([
  ['its chunk hidden and its data evicted', { hidden: true, evicted: true }],
  ['its chunk hidden, its data kept', { hidden: true, evicted: false }],
  ['its chunk in view, its data asked for again', { hidden: false, evicted: true }],
])('draws again a grove whose stage passed with %s', (_, { hidden, evicted }) => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const worked = Date.parse('2026-12-29T00:00:00.000Z'),
    felledAt = new Date(worked).toISOString();
  const grove: NaturalFeature = {
    id: 'grove',
    type: 'woodland',
    cellX: 1,
    cellY: 1,
    variantSeed: 1,
    deposit: {
      featureId: 'grove',
      resourceCode: 'wood',
      cellX: 1,
      cellY: 1,
      initialAmount: 1000,
      remainingAmount: 500,
      reservedAmount: 0,
      availableAmount: 500,
      state: 'available',
      revision: 1,
      updatedAt: felledAt,
      trees: [
        {
          treeIndex: 1,
          remainingAmount: 0,
          reservedAmount: 0,
          felledAt,
          stumpRemoved: false,
          workedAt: felledAt,
          generation: 0,
        },
      ],
    },
  };
  const chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(100).fill(1),
    elevations: Array(100).fill(0),
    features: [grove],
    occupiedCells: [],
  };
  let version = 1,
    held = true,
    clock = worked;
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 128, heightCells: 128, chunkSize: 8 },
    changed: new Set<string>(),
    demand,
    key: () => '0:0',
    featureVersion: () => (held ? version : -1),
    chunk: () => (held ? chunk : undefined),
    ground: () => (held ? { code: 1, height: 0 } : null),
  };
  const drawn = vi.fn<(at: number) => void>();
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(128, 128, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    // As BabylonVillageScene: nothing to stand on, nothing drawn.
    ([feature], at) => {
      if (!store.ground()) return [];
      drawn(at);
      return [MeshBuilder.CreateBox(feature!.id, {}, scene)];
    },
  );
  renderer.serverNow = () => clock;
  const drain = () => {
    for (let i = 0; renderer.queued && i < 200; i++) renderer.tick();
    expect(renderer.queued).toBe(0);
  };
  const shown = () => scene.meshes.filter((mesh) => mesh.name === 'grove' && mesh.isEnabled()).length;
  try {
    renderer.demand(demand);
    drain();
    expect(shown()).toBe(1);
    drawn.mockClear();
    // The stump becomes a sapling meanwhile: nothing is built where nobody looks or nothing holds it.
    if (hidden) renderer.demand([{ ...demand[0]!, visible: false }]);
    if (evicted) held = false;
    clock = worked + SAPLING_AGE_MS;
    renderer.refreshWoodland(grove);
    drain();
    expect(drawn).not.toHaveBeenCalled();
    expect(scene.meshes.filter((mesh) => mesh.name === 'grove')).toHaveLength(1);
    if (evicted) {
      held = true;
      version++;
      store.changed.add('0:0');
    }
    renderer.demand(demand);
    drain();
    expect(shown()).toBe(1);
    expect(drawn.mock.calls).toEqual([[clock]]);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('queues again the work a block lost before it was built, nearest the moved focus first', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const chunk: TerrainChunk = {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(34 ** 2).fill(1),
    elevations: Array(34 ** 2).fill(0),
    occupiedCells: [],
    features: [],
  };
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 512, heightCells: 256, chunkSize: 32 },
    changed: new Set<string>(),
    demand,
    chunk: () => chunk,
    key: () => '0:0',
    featureVersion: () => 1,
  };
  let clock = 0,
    focus = { cellX: 1, cellY: 1 };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(512, 256, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [],
    () => [],
    () => focus,
    () => (clock += 0.6),
  );
  const look = (...blocks: number[]) => renderer.demand(demand, northern(...blocks));
  try {
    look(0, 4);
    expect(renderer.queued).toBe(4);
    look(0);
    expect(renderer.queued).toBe(2);
    look(0, 4);
    expect(renderer.queued).toBe(4);
    // Turned away with nothing built, back on another block first.
    renderer.demand([{ ...demand[0]!, visible: false }], northern());
    expect(renderer.queued).toBe(0);
    look(1);
    look(0, 1, 4);
    expect(renderer.queued).toBe(6);
    // The focus moves with the mask: the units already waiting follow it.
    focus = { cellX: 17, cellY: 1 };
    look(0, 1, 4, 5);
    renderer.tick();
    expect(renderer.hasGround(17, 1)).toBe(true);
    expect(renderer.hasGround(1, 1)).toBe(false);
    for (let frame = 0; renderer.queued && frame < 200; frame++) renderer.tick();
    expect(renderer.missingVisible).toBe(false);
  } finally {
    renderer.dispose();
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

it('lets go of the chunk copies once their jobs are built or dropped', async () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  // As the store, a new copy at every read, with one more occupied cell so that there is something to build.
  const copies: WeakRef<TerrainChunk>[] = [];
  let edits = 0;
  const read = (): TerrainChunk => {
    const copy = {
      chunkX: 0,
      chunkY: 0,
      originCellX: 0,
      originCellY: 0,
      terrainCodes: Array(100).fill(1),
      elevations: Array(100).fill(0),
      features: [],
      occupiedCells: [{ cellX: edits % 8, cellY: 1 }],
    };
    copies.push(new WeakRef(copy));
    return copy;
  };
  const demand = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }],
    hidden = [{ ...demand[0]!, visible: false }];
  const store = {
    world: { widthCells: 128, heightCells: 128, chunkSize: 8 },
    changed: new Set<string>(),
    demand,
    chunk: read,
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(128, 128, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    () => [MeshBuilder.CreateBox('decor', { size: 0.1 }, scene)],
    () => [],
    undefined,
    () => 0,
  );
  const alive = () => copies.filter((copy) => copy.deref()).length;
  /** An edit of the chunk: its jobs wait, holding the new copy. */
  const edit = (blocks?: (x: number, y: number) => boolean) => {
    edits++;
    store.changed.add('0:0');
    renderer.demand(demand, blocks);
    expect(renderer.queued).toBeGreaterThan(0);
  };
  try {
    edit();
    await collectGarbage();
    expect(alive()).toBe(1);
    renderer.tick();
    await collectGarbage();
    expect(alive()).toBe(0);
    // Forty edits: built, dropped as the chunk leaves the view, or as their blocks leave the mask.
    for (let i = 0; i < 40; i++) {
      edit();
      if (i % 4 === 1) renderer.demand(hidden);
      if (i % 4 === 3) renderer.demand(demand, () => false);
      renderer.tick();
      expect(renderer.queued).toBe(0);
    }
    expect(copies.length).toBeGreaterThan(40);
    await collectGarbage();
    expect(alive()).toBe(0);
  } finally {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('lets go of the meshes of evicted chunks once they are disposed', async () => {
  const { scene, renderer, look, close } = streamedRow(() => 0);
  try {
    const built = new Map<string, WeakRef<object>[]>();
    // In a function of its own: the frame of the test would keep the chunk it held when V8 optimised the loop.
    const jump = (from: number, count: number) => {
      look(from, count);
      for (let frame = 0; (renderer.queued || renderer.pendingDisposals) && frame < 100; frame++) renderer.tick();
      // The scene reads the list again whenever meshVersion has moved.
      renderer.meshes();
      for (const [key, resident] of renderer.residents)
        if (!built.has(key))
          built.set(key, [
            new WeakRef(resident.root),
            ...[...resident.units.values()].flatMap((unit) => unit.meshes.map((mesh) => new WeakRef(mesh))),
          ]);
    };
    // Forty jumps, disposed over the frames; one in four pushes out more chunks than may wait, and the oldest go at
    // once.
    let from = 0;
    for (let i = 0; i < 40; i++) {
      const count = i % 4 === 3 ? TERRAIN_STREAMING.retiredChunks + 4 : 5;
      jump(from, count);
      from += count;
    }
    expect(renderer.queued + renderer.pendingDisposals).toBe(0);
    expect(built.size).toBe(from);
    expect(renderer.residents.size).toBeLessThan(TERRAIN_STREAMING.graphicChunks);
    expect(scene.transformNodes).toHaveLength(renderer.residents.size);
    expect(scene.geometries).toHaveLength(scene.meshes.length);
    await collectGarbage();
    const kept = [...built].filter(([, held]) => held.some((ref) => ref.deref())).map(([key]) => key);
    expect(kept.sort()).toEqual([...renderer.residents.keys()].sort());
  } finally {
    close();
  }
});

/** A renderer over one chunk of 32 cells (64 blocks), in view whole, its focus in the block 16:8. */
function arrivingChunk(
  read: () => TerrainChunk,
  now: () => number,
  decor: (chunk: TerrainChunk, x: number, y: number) => void = () => {},
) {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    material = new StandardMaterial('shared', scene);
  const demand: ChunkDemand[] = [{ key: '0:0', chunkX: 0, chunkY: 0, visible: true, distance: 0 }];
  const store = {
    world: { widthCells: 512, heightCells: 256, chunkSize: 32 },
    changed: new Set<string>(),
    groundEdits: new Map<string, Set<number>>(),
    demand,
    chunk: read,
    key: (x: number, y: number) => `${Math.floor(x / 32)}:${Math.floor(y / 32)}`,
  };
  const renderer = new TerrainRenderer(
    scene,
    store as unknown as TerrainStore,
    new WorldSpace(512, 256, { cellX: 0, cellY: 0 }),
    material,
    material,
    () => [],
    (chunk, x, y) => {
      decor(chunk, x, y);
      return [];
    },
    () => [],
    () => ({ cellX: 17, cellY: 9 }),
    now,
  );
  /** Ground units in the order they are published, by their lowest cell. */
  const published: string[] = [];
  renderer.onGround = (x, y, drawn) => drawn && published.push(`${x}:${y}`);
  const drain = () => {
    for (let frame = 0; renderer.queued && frame < 2000; frame++) renderer.tick();
    expect(renderer.queued).toBe(0);
  };
  const close = () => {
    renderer.dispose();
    scene.dispose();
    engine.dispose();
  };
  return { renderer, store, demand, published, drain, close };
}

/** Groves, rocks, a site over two cells and occupied cells, spread over a chunk of 32 cells. */
function busyChunk(): TerrainChunk {
  const at = (i: number) => ({ cellX: (i * 7) % 32, cellY: (i * 13 + Math.floor(i / 32)) % 32 });
  const feature = (id: string, type: string, cell: { cellX: number; cellY: number }) =>
    ({ id, type, ...cell, variantSeed: 1, deposit: null }) as NaturalFeature;
  return {
    chunkX: 0,
    chunkY: 0,
    originCellX: 0,
    originCellY: 0,
    terrainCodes: Array(34 ** 2).fill(1),
    elevations: Array(34 ** 2).fill(0),
    features: [
      ...Array.from({ length: 40 }, (_, i) => feature(`grove-${i}`, 'woodland', at(i))),
      ...Array.from({ length: 5 }, (_, i) => feature(`rock-${i}`, 'rock', at(i + 50))),
      feature('site', 'leveling-site', { cellX: 3, cellY: 3 }),
      feature('site', 'leveling-site', { cellX: 4, cellY: 3 }),
    ],
    occupiedCells: Array.from({ length: 40 }, (_, i) => at(i + 70)),
    rc1: {
      model: 'vertices',
      stride: 33,
      heights: Array.from({ length: 33 ** 2 }, (_, i) => 1 + (i % 7) * 0.05),
      water: Array(33 ** 2).fill(0),
      terraces: [{ cellX: 9, cellY: 9, height: 1.25 }],
    },
  };
}

it('walks each list of an arriving chunk a few times, not once per block', () => {
  // Hot path (AGENTS.md): chunks arrive while the view travels; 64 filters of both lists each cost a frame.
  const visits = { features: 0, occupiedCells: 0 };
  const chunk = busyChunk();
  for (const name of ['features', 'occupiedCells'] as const)
    Object.assign(chunk, {
      [name]: new Proxy(chunk[name] as object[], {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) visits[name]++;
          return Reflect.get(target, key, receiver) as unknown;
        },
      }),
    });
  const { renderer, demand, close } = arrivingChunk(
    () => chunk,
    () => 0,
  );
  try {
    renderer.demand(demand);
    // Every block signed: ground and decor, and each of the 47 features.
    expect(renderer.queued).toBe(64 * 2 + 47);
    expect(visits.features).toBeLessThanOrEqual(3 * 47);
    expect(visits.occupiedCells).toBeLessThanOrEqual(2 * 40);
  } finally {
    close();
  }
});

it('signs a chunk block by block as a read of the whole chunk did, and nothing again at the next read', () => {
  const chunk = busyChunk();
  const { renderer, store, demand, drain, close } = arrivingChunk(
    () => chunk,
    () => 0,
  );
  try {
    renderer.demand(demand);
    drain();
    const units = renderer.residents.get('0:0')!.units;
    for (let y = 0; y < 32; y += 4)
      for (let x = 0; x < 32; x += 4) {
        const inside = (c: { cellX: number; cellY: number }) =>
          c.cellX >= x && c.cellX < x + 4 && c.cellY >= y && c.cellY < y + 4;
        expect(units.get(`ground:${x}:${y}`)!.signature).toBe(
          JSON.stringify(['vertices', chunk.rc1!.terraces, rc1VertexUnitSignature(chunk.rc1!, x, y, 4)]),
        );
        expect(units.get(`decor:${x}:${y}`)!.signature).toBe(
          JSON.stringify([
            chunk.occupiedCells.filter(inside),
            chunk.features.filter(inside).map((f) => [f.id, f.deposit?.state]),
          ]),
        );
      }
    expect(units.size).toBe(64 * 2 + 47);
    store.changed.add('0:0');
    renderer.demand(demand);
    expect(renderer.queued).toBe(0);
  } finally {
    close();
  }
});

it('signs an arriving chunk over several calls, the ground under the view at once, built in the same order', () => {
  // Hot path: a clock that moves 0.6 ms a reading lets a call sign its share and no more.
  const run = (step: number) => {
    let clock = 0;
    return arrivingChunk(
      () => busyChunk(),
      () => (clock += step),
    );
  };
  const whole = run(0),
    spread = run(0.6);
  try {
    whole.renderer.demand(whole.demand);
    whole.drain();
    const signed = () => spread.renderer.residents.get('0:0')!.blocks;
    spread.renderer.demand(spread.demand);
    expect(signed().size).toBeLessThanOrEqual(8);
    expect(signed().has('16:8')).toBe(true);
    let calls = 1;
    for (; signed().size < 64 && calls < 100; calls++) {
      const before = signed().size;
      spread.renderer.tick();
      expect(signed().size - before).toBeLessThanOrEqual(8);
    }
    expect(signed().size).toBe(64);
    expect(calls).toBeLessThanOrEqual(20);
    spread.drain();
    expect(spread.published).toHaveLength(64);
    expect(spread.published).toEqual(whole.published);
  } finally {
    whole.close();
    spread.close();
  }
});

it('puts the blocks signed between two demands in their place without sorting the queue again', () => {
  let clock = 0;
  const { renderer, demand, close } = arrivingChunk(
    () => busyChunk(),
    () => (clock += 0.6),
  );
  try {
    renderer.demand(demand);
    renderer.tick();
    const signed = renderer.residents.get('0:0')!.blocks,
      before = signed.size;
    const sort = vi.spyOn(Array.prototype, 'sort');
    for (let frame = 0; frame < 5; frame++) renderer.tick();
    const sorted = sort.mock.contexts.map((list) => (list as unknown[]).length).filter((length) => length > 8);
    sort.mockRestore();
    expect(signed.size).toBeGreaterThan(before);
    expect(sorted).toEqual([]);
  } finally {
    close();
  }
});

it('builds a terraformed block that was still waiting before any other, from the edited ground', () => {
  let chunk = busyChunk(),
    clock = 0,
    step = 0.6;
  const index = 30 * 33 + 30,
    decorFrom: number[] = [];
  const { renderer, store, demand, published, drain, close } = arrivingChunk(
    () => chunk,
    () => (clock += step),
    (read, x, y) => x === 28 && y === 28 && decorFrom.push(read.rc1!.heights[index]!),
  );
  try {
    renderer.demand(demand);
    expect(renderer.residents.get('0:0')!.blocks.has('28:28')).toBe(false);
    const heights = [...chunk.rc1!.heights];
    heights[index] = 3;
    chunk = { ...chunk, rc1: { ...chunk.rc1!, heights } };
    store.groundEdits.set('0:0', new Set([index]));
    renderer.queueGroundEdits();
    // Everything still waiting is signed before anything is built: the edit keeps its turn.
    step = 0;
    renderer.demand(demand);
    renderer.tick();
    drain();
    expect(published[0]).toBe('28:28');
    expect(published.filter((unit) => unit === '28:28')).toHaveLength(1);
    expect(decorFrom).toEqual([3]);
    const ground = renderer.residents.get('0:0')!.units.get('ground:28:28')!.meshes[0]!;
    expect(Math.max(...ground.getVerticesData('position')!.filter((_, i) => i % 3 === 1))).toBeCloseTo(7.5);
  } finally {
    close();
  }
});

it('lets go of the copy of a chunk whose blocks wait: replaced, signed, out of view or evicted', async () => {
  const copies: WeakRef<TerrainChunk>[] = [];
  let edits = 0,
    clock = 0;
  const { renderer, store, demand, drain, close } = arrivingChunk(
    () => {
      const copy = { ...busyChunk(), occupiedCells: [{ cellX: edits % 32, cellY: 1 }] };
      copies.push(new WeakRef(copy));
      return copy;
    },
    () => (clock += 0.6),
  );
  const alive = () => copies.filter((copy) => copy.deref()).length;
  const edit = () => {
    edits++;
    store.changed.add('0:0');
    renderer.demand(demand);
    // The order of the queue is renewed: nothing of the copy before stays in it.
    renderer.tick();
    expect(renderer.residents.get('0:0')!.blocks.size).toBeLessThan(64);
  };
  try {
    // Forty edits while blocks still wait, the view leaving now and then: one copy at most, the last.
    for (let i = 0; i < 40; i++) {
      if (i % 4 === 3) renderer.demand([{ ...demand[0]!, visible: false }]);
      edit();
    }
    expect(copies.length).toBeGreaterThanOrEqual(40);
    await collectGarbage();
    expect(alive()).toBe(1);
    drain();
    await collectGarbage();
    expect(alive()).toBe(0);
    for (const leave of [
      () => renderer.demand([{ ...demand[0]!, visible: false }]),
      // Sixteen chunks without data push it out.
      () => {
        store.chunk = () => undefined as unknown as TerrainChunk;
        renderer.demand(
          Array.from({ length: 16 }, (_, i) => ({
            key: `${i + 1}:0`,
            chunkX: i + 1,
            chunkY: 0,
            visible: true,
            distance: i,
          })),
        );
      },
    ]) {
      renderer.dispose();
      clock = 0;
      edit();
      leave();
      renderer.tick();
      await collectGarbage();
      expect(renderer.queued).toBe(0);
      expect(alive()).toBe(0);
    }
  } finally {
    close();
  }
});

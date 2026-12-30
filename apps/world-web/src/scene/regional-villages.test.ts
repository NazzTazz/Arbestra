import { expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { RegionalVillages } from './regional-villages';
import { RegionalOverview } from './terrain-overview-view';
import { WorldSpace } from './world-space';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import { AssetContainer } from '@babylonjs/core/assetContainer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { encodeBuildingAsset } from './building-asset-format';
import { selectEnabledCandidates } from './enabled-candidates';
import type { TerrainOverview, TerrainVillageOverview } from '@arbestra/contracts';

it('retains foreign geometry across unchanged samples and rebases, and releases removed villages', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    view = new RegionalVillages(scene);
  const world = { id: 'test', widthCells: 2048, heightCells: 1024, chunkSize: 32, generationVersion: 1 };
  const space = new WorldSpace(2048, 1024, { cellX: 2047, cellY: 1023 });
  try {
    for (let iteration = 0; iteration < 8; iteration++) {
      const previous = [...view.meshes.values()];
      view.set({
        world,
        sampledAt: new Date().toISOString(),
        truncated: false,
        villages: [
          {
            id: 'own',
            anchorCellX: 0,
            anchorCellY: 0,
            blocks: Array.from({ length: 64 }, (_, x) => ({ x, y: 0, width: 1, depth: 1, garden: x % 2 === 0 })),
          },
          {
            id: 'neighbor',
            anchorCellX: 2047,
            anchorCellY: 1023,
            blocks: [{ x: 0, y: 0, width: 2, depth: 2, garden: false }],
          },
        ],
      });
      view.update(space, 'own');
      expect(scene.meshes).toHaveLength(3);
      expect(scene.materials).toHaveLength(1);
      expect(previous.every((mesh) => !mesh.isDisposed())).toBe(true);
      expect(view.meshes.has('own')).toBe(false);
      expect(
        view.meshes
          .get('neighbor')!
          .getChildMeshes()
          .reduce((n, m) => n + m.getTotalVertices(), 0),
      ).toBeGreaterThan(24);
      expect(view.meshes.get('neighbor')!.visibility).toBe(1);
      space.rebase({ cellX: iteration * 32, cellY: 0 }, 32);
    }
    view.clear();
    expect(scene.meshes).toHaveLength(0);
    view.dispose();
    expect(scene.materials).toHaveLength(0);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

/** A surface that changes everywhere at once, when the test says so. */
function uniformSurface() {
  return {
    surfaceStamp: 1,
    surfaceStampAt() {
      return this.surfaceStamp;
    },
  };
}

it('grounds roofed legacy exteriors on published terrain without rebuilding after rebase', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    surface = uniformSurface();
  let height = 7;
  const view = new RegionalVillages(scene, () => height),
    space = new WorldSpace(512, 256, { cellX: 511, cellY: 255 });
  try {
    view.set({
      world: { id: 'test', widthCells: 512, heightCells: 256, chunkSize: 32, generationVersion: 3 },
      sampledAt: 'now',
      truncated: false,
      villages: [{ anchorCellX: 0, anchorCellY: 0, blocks: [{ x: 0, y: 0, width: 2, depth: 1 }] }],
    });
    view.update(space, 'own', surface, 0);
    const root = [...view.meshes.values()][0]!,
      body = root.getChildMeshes().find((m) => m.name.endsWith('building-0'))!;
    expect(root.position.x).toBe(2.5);
    expect(root.position.z).toBe(2.5);
    expect(body.position.y).toBeCloseTo(7.02);
    const shape = body.getChildMeshes()[0]!;
    expect(shape.getBoundingInfo().boundingBox.maximum.y).toBe(2.5);
    height = 9;
    surface.surfaceStamp = 2;
    space.rebase({ cellX: 0, cellY: 0 }, 32);
    view.update(space, 'own', surface, 1000);
    expect(root.position.x).toBe(0);
    expect(body.position.y).toBeCloseTo(9.02);
    expect(shape.isDisposed()).toBe(false);
  } finally {
    view.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('loads shared distant building models progressively and retains them across repeated samples', async () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    view = new RegionalVillages(scene);
  const space = new WorldSpace(512, 256, { cellX: 0, cellY: 0 });
  const fetcher = vi.fn(async (url: string) => {
    expect(url).toContain('lod2');
    return new Response(encodeBuildingAsset({ meshes: [] }).slice().buffer, {
      headers: { 'content-encoding': 'gzip' },
    });
  });
  vi.stubGlobal('fetch', fetcher);
  vi.spyOn(SceneLoader, 'LoadAssetContainerAsync').mockImplementation(async () => {
    const template = new AssetContainer(scene),
      root = new Mesh('template', scene),
      roof = MeshBuilder.CreateBox('actual-lod-roof', {}, scene);
    roof.parent = root;
    template.meshes.push(root, roof);
    template.removeAllFromScene();
    return template;
  });
  const data: TerrainVillageOverview = {
    world: { id: 'test', widthCells: 512, heightCells: 256, chunkSize: 32, generationVersion: 3 },
    sampledAt: 'first',
    truncated: false,
    villages: [
      {
        anchorCellX: 0,
        anchorCellY: 0,
        blocks: Array.from({ length: 4 }, (_, x) => ({
          x: x * 2,
          y: 0,
          width: 1,
          depth: 1,
          exterior: { model: 'dwelling-logs', level: 2, phase: 'finished', quarterTurns: 1 },
        })),
      },
    ],
  };
  try {
    view.set(data);
    view.update(space, 'own');
    await vi.waitFor(() =>
      expect(scene.meshes.filter((m) => m.name.includes('actual-lod-roof') && m.isVisible)).toHaveLength(2),
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]?.[0])).toContain('dwelling-logs-2-finished-lod2');
    view.update(space, 'own');
    await vi.waitFor(() =>
      expect(scene.meshes.filter((m) => m.name.includes('actual-lod-roof') && m.isVisible)).toHaveLength(4),
    );
    const root = [...view.meshes.values()][0]!,
      models = root.getChildMeshes().filter((m) => m.getTotalVertices());
    expect(models).toHaveLength(4);
    expect(models.every((m) => !m.isPickable)).toBe(true);
    view.set({ ...data, sampledAt: 'later' });
    space.rebase({ cellX: 32, cellY: 0 }, 32);
    view.update(space, 'own');
    expect([...view.meshes.values()][0]).toBe(root);
    expect(models.every((m) => !m.isDisposed())).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    view.clear();
    expect(models.every((m) => m.isDisposed())).toBe(true);
  } finally {
    view.dispose();
    scene.dispose();
    engine.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it('renders distinct anonymous volumes without picking or hiding them with the own village', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    view = new RegionalVillages(scene);
  try {
    const block = { x: 0, y: 0, width: 2, depth: 1 };
    view.set({
      world: {
        id: '10000000-0000-4000-8000-000000000001',
        generationVersion: 1,
        widthCells: 2048,
        heightCells: 1024,
        chunkSize: 32,
      },
      sampledAt: new Date().toISOString(),
      truncated: false,
      villages: [
        { id: 'own', anchorCellX: 0, anchorCellY: 0, blocks: [block] },
        { anchorCellX: 1, anchorCellY: 0, blocks: [block] },
        { anchorCellX: 2047, anchorCellY: 0, blocks: [block] },
      ],
    });
    view.update(new WorldSpace(2048, 1024, { cellX: 0, cellY: 0 }), 'own');
    expect(view.meshes.size).toBe(2);
    expect(view.meshes.has('own')).toBe(false);
    const anonymous = [...view.meshes].filter(([key]) => key !== 'own').map(([, mesh]) => mesh);
    expect(
      anonymous.every(
        (mesh) => mesh.isEnabled() && !mesh.isPickable && mesh.getChildMeshes().some((m) => m.getTotalVertices() > 24),
      ),
    ).toBe(true);
    expect(anonymous[0]!.position.x).toBeGreaterThan(0);
    expect(anonymous[1]!.position.x).toBeLessThan(0);
  } finally {
    view.dispose();
    scene.dispose();
    engine.dispose();
  }
});

/** A camera looking at the origin, one village in frame and one 500 units to its left. */
function framedNeighbours() {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    camera = new FreeCamera('camera', new Vector3(0, 30, -60), scene);
  camera.setTarget(Vector3.Zero());
  selectEnabledCandidates(scene);
  const view = new RegionalVillages(scene),
    space = new WorldSpace(2048, 1024, { cellX: 0, cellY: 0 });
  const blocks = Array.from({ length: 6 }, (_, x) => ({ x: x * 2, y: 0, width: 2, depth: 1 }));
  view.set({
    world: { id: 'test', widthCells: 2048, heightCells: 1024, chunkSize: 32, generationVersion: 3 },
    sampledAt: 'now',
    truncated: false,
    villages: [
      { id: 'own', anchorCellX: 0, anchorCellY: 8, blocks },
      { id: 'framed', anchorCellX: 0, anchorCellY: 0, blocks },
      { id: 'aside', anchorCellX: 2048 - 200, anchorCellY: 0, blocks },
    ],
  });
  view.update(space, 'own');
  const candidates = () => {
    const c = scene.getActiveMeshCandidates();
    return new Set(Array.from({ length: c.length }, (_, i) => c.data[i]!.name.split('-')[2]));
  };
  const dispose = () => {
    view.dispose();
    scene.dispose();
    engine.dispose();
  };
  return { scene, camera, view, space, candidates, dispose };
}

it('disables neighbouring villages outside the camera frustum, and the world view wins over the frustum (P5 §3.2)', () => {
  const { scene, camera, view, candidates, dispose } = framedNeighbours();
  try {
    const framed = view.meshes.get('framed')!,
      aside = view.meshes.get('aside')!;
    expect(aside.position.x).toBe(-500);
    scene.render();
    expect(framed.isEnabled()).toBe(true);
    expect(aside.isEnabled(false)).toBe(false);
    expect(candidates()).toEqual(new Set(['framed']));
    // Babylon itself draws the framed village: its silhouettes are active meshes.
    expect(scene.getActiveMeshes().length).toBeGreaterThan(0);
    // Turned towards it, the village, its buildings and their silhouettes are candidates again.
    camera.setTarget(new Vector3(-500, 0, 0));
    scene.render();
    expect(candidates()).toEqual(new Set(['aside']));
    const c = scene.getActiveMeshCandidates(),
      names = Array.from({ length: c.length }, (_, i) => c.data[i]!.name);
    expect(names).toEqual(expect.arrayContaining([aside.name, ...aside.getChildMeshes().map((m) => m.name)]));
    expect(names).toHaveLength(1 + aside.getChildMeshes().length);
    // The world view disables them all, even inside the frustum.
    view.visible(false);
    scene.render();
    expect(aside.isEnabled()).toBe(false);
    expect(candidates().size).toBe(0);
    // Back from the world view, only what the frustum admits is enabled, before any frame.
    view.visible(true);
    expect(aside.isEnabled()).toBe(true);
    expect(framed.isEnabled(false)).toBe(false);
    scene.render();
    expect(candidates()).toEqual(new Set(['aside']));
  } finally {
    dispose();
  }
});

it('tests each neighbouring village once per frame and toggles nothing while camera and data stay put (P5 §5.3)', () => {
  const { scene, view, space, dispose } = framedNeighbours();
  try {
    scene.render();
    const roots = [...view.meshes.values()],
      toggles = roots.map((root) => vi.spyOn(root, 'setEnabled')),
      walks = roots.map((root) => vi.spyOn(root, 'getChildMeshes')),
      tests = view.frustumTests;
    for (let frame = 0; frame < 30; frame++) {
      view.update(space, 'own');
      scene.render();
    }
    expect(toggles.every((spy) => spy.mock.calls.length === 0)).toBe(true);
    expect(walks.every((spy) => spy.mock.calls.length === 0)).toBe(true);
    expect(view.frustumTests - tests).toBe(30 * roots.length);
    expect(roots.map((root) => root.isEnabled(false))).toEqual([true, false]);
  } finally {
    vi.restoreAllMocks();
    dispose();
  }
});

const RC1 = { id: 'test', widthCells: 512, heightCells: 256, chunkSize: 32, generationVersion: 3 };

/** Flat regional means (elevation 20: 0.22 units) and both sheets laid around the middle of the world. */
function laidOverview(scene: Scene) {
  const overview = new RegionalOverview(scene),
    space = new WorldSpace(512, 256, { cellX: 256, cellY: 128 });
  overview.set({
    world: RC1,
    gridWidth: 64,
    gridHeight: 32,
    meanElevations: new Array(64 * 32).fill(20),
    waterCoverage: new Array(64 * 32).fill(0),
    rockCoverage: new Array(64 * 32).fill(0),
  } as unknown as TerrainOverview);
  overview.update(space, { cellX: 256, cellY: 128 });
  return { overview, space };
}

it('stands on the sheet until its ground is drawn, then on the ground (ticket 161)', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    { overview, space } = laidOverview(scene);
  // The store holds the ground 5 units up, seconds before any of it is drawn.
  const view = new RegionalVillages(scene, (x, y) => overview.surfaceAt(x, y, 5));
  try {
    view.set({
      world: RC1,
      sampledAt: 'now',
      truncated: false,
      villages: [{ anchorCellX: 298, anchorCellY: 130, blocks: [{ x: 0, y: 0, width: 1, depth: 1 }] }],
    });
    view.update(space, 'own', overview, 0);
    const body = [...view.meshes.values()][0]!.getChildMeshes().find((mesh) => mesh.name.endsWith('building-0'))!;
    expect(body.position.y).toBeCloseTo(20 * 0.025 - 0.28 + 0.02);
    overview.groundUnit(296, 128, true);
    view.update(space, 'own', overview, 1000);
    expect(body.position.y).toBeCloseTo(5.02);
    overview.groundUnit(296, 128, false);
    view.update(space, 'own', overview, 2000);
    expect(body.position.y).toBeCloseTo(20 * 0.025 - 0.28 + 0.02);
  } finally {
    view.dispose();
    overview.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('reads nothing for ground published away from every village (ticket 161)', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    { overview, space } = laidOverview(scene);
  let reads = 0;
  const view = new RegionalVillages(scene, (x, y) => (reads++, overview.surfaceAt(x, y, 5)));
  try {
    view.set({
      world: RC1,
      sampledAt: 'now',
      truncated: false,
      villages: [{ anchorCellX: 298, anchorCellY: 130, blocks: [{ x: 0, y: 0, width: 1, depth: 1 }] }],
    });
    view.update(space, 'own', overview, 0);
    reads = 0;
    // A view that travels publishes a unit at almost every frame, mostly far from the village.
    for (let frame = 0; frame < 60; frame++) {
      overview.groundUnit(96 + 4 * (frame % 8), 32 + 4 * Math.floor(frame / 8), true);
      view.update(space, 'own', overview, 1000 + frame * 16);
    }
    expect(reads).toBe(0);
    // Within the margin of its box, the sheet under it may move: read again.
    overview.groundUnit(312, 132, true);
    view.update(space, 'own', overview, 4000);
    expect(reads).toBe(5);
  } finally {
    view.dispose();
    overview.dispose();
    scene.dispose();
    engine.dispose();
  }
});

/** 32 villages of 64 blocks, the most the server sends, 16 cells apart along the world. */
function crowd() {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    space = new WorldSpace(512, 256, { cellX: 0, cellY: 0 }),
    surface = uniformSurface(),
    reads = new Map<number, number>();
  const view = new RegionalVillages(scene, (x) => {
    const village = Math.floor(x / 16);
    reads.set(village, (reads.get(village) ?? 0) + 1);
    return 1;
  });
  const villages = (count: number) =>
    view.set({
      world: RC1,
      sampledAt: 'now',
      truncated: false,
      villages: Array.from({ length: count }, (_, i) => ({
        anchorCellX: i * 16 + 2,
        anchorCellY: 8,
        blocks: Array.from({ length: 64 }, (_, b) => ({ x: b % 8, y: Math.floor(b / 8), width: 1, depth: 1 })),
      })),
    });
  const total = () => [...reads.values()].reduce((sum, count) => sum + count, 0);
  const dispose = () => {
    view.dispose();
    scene.dispose();
    engine.dispose();
  };
  return { scene, space, surface, view, villages, reads, total, dispose };
}

it('lays at most two villages a frame, and each at most every 250 ms (ticket 161)', () => {
  const f = crowd();
  try {
    f.villages(32);
    f.view.update(f.space, 'own', f.surface, 0);
    // Laid at once when they arrive: nothing stands at height zero meanwhile.
    expect(f.total()).toBe(32 * 64 * 5);
    f.reads.clear();
    f.surface.surfaceStamp++;
    for (let frame = 0; frame < 16; frame++) {
      const before = f.total();
      f.view.update(f.space, 'own', f.surface, 1000 + frame * 16);
      expect(f.total() - before).toBe(2 * 64 * 5);
    }
    expect([...f.reads.values()]).toEqual(new Array(32).fill(64 * 5));
    // The surface moves at every frame for two seconds: never more than 640 reads a frame, every
    // village still laid in turn, none twice within 250 ms.
    f.reads.clear();
    const laid = new Map<number, number[]>();
    for (let frame = 0; frame < 120; frame++) {
      const now = 10_000 + frame * 16,
        before = new Map(f.reads);
      f.surface.surfaceStamp++;
      f.view.update(f.space, 'own', f.surface, now);
      let read = 0;
      for (const [village, count] of f.reads) {
        const delta = count - (before.get(village) ?? 0);
        read += delta;
        if (delta) laid.set(village, [...(laid.get(village) ?? []), now]);
      }
      expect(read).toBeLessThanOrEqual(640);
    }
    expect(laid.size).toBe(32);
    for (const times of laid.values()) {
      expect(times.length).toBeGreaterThanOrEqual(6);
      for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(250);
    }
    // Nothing changed, nothing left to lay: nothing read.
    for (let frame = 0; frame < 40; frame++) f.view.update(f.space, 'own', f.surface, 20_000 + frame * 16);
    const settled = f.total(),
      asked = vi.spyOn(f.surface, 'surfaceStampAt');
    for (let frame = 0; frame < 40; frame++) f.view.update(f.space, 'own', f.surface, 30_000 + frame * 16);
    expect(f.total()).toBe(settled);
    // O(1) a frame while the surface holds: no chunk looked up either.
    expect(asked).not.toHaveBeenCalled();
  } finally {
    f.dispose();
  }
});

it('lets go of a village that left: nothing laid for it any more (ticket 161)', () => {
  const f = crowd();
  try {
    f.villages(32);
    f.view.update(f.space, 'own', f.surface, 0);
    const gone = [...f.view.meshes.values()].slice(2);
    for (let edit = 0; edit < 40; edit++) {
      f.villages(edit % 2 ? 2 : 3);
      f.view.update(f.space, 'own', f.surface, edit);
    }
    expect(f.view.meshes.size).toBe(2);
    expect(gone.every((root) => root.isDisposed())).toBe(true);
    expect(f.scene.meshes.filter((mesh) => mesh.name.startsWith('regional-village-'))).toHaveLength(2 * (1 + 64 * 2));
    f.reads.clear();
    f.surface.surfaceStamp++;
    for (let frame = 0; frame < 16; frame++) f.view.update(f.space, 'own', f.surface, 1000 + frame * 16);
    expect([...f.reads.entries()]).toEqual([
      [0, 64 * 5],
      [1, 64 * 5],
    ]);
  } finally {
    f.dispose();
  }
});

it('moves the villages at an origin shift without reading the ground (ticket 161)', () => {
  const { scene, view, space, dispose } = framedNeighbours(),
    surface = uniformSurface();
  try {
    view.update(space, 'own', surface, 500);
    let reads = 0;
    const ground = view as unknown as { ground: (x: number, y: number) => number };
    const read = ground.ground;
    ground.ground = (x, y) => (reads++, read(x, y));
    scene.render();
    const framed = view.meshes.get('framed')!,
      aside = view.meshes.get('aside')!,
      body = aside.getChildMeshes()[0]!;
    expect([framed.isEnabled(false), aside.isEnabled(false)]).toEqual([true, false]);
    space.rebase({ cellX: 2048 - 192, cellY: 0 }, 32);
    view.update(space, 'own', surface, 1000);
    expect(reads).toBe(0);
    expect(aside.position.x).toBe(-20);
    expect(framed.position.x).toBe(480);
    scene.render();
    // The spheres moved with the roots: the frustum now admits the other village.
    expect([framed.isEnabled(false), aside.isEnabled(false)]).toEqual([false, true]);
    expect(body.getAbsolutePosition().x).toBeCloseTo(-20, 5);
  } finally {
    dispose();
  }
});

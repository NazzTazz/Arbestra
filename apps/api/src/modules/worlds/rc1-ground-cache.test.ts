import { readFileSync } from 'node:fs';
import { type Kysely } from 'kysely';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSpawnTerrainField,
  editedRc1Field,
  type GeneratedLandscape,
  type SpawnTerrace,
} from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { readRc1Source } from './rc1-source.js';
import { rc1FeatureGeometry, readRc1Ground } from './rc1-ground.js';
import { rc1GroundVersion } from './rc1-ground-version.js';
import * as networkGround from '../navigation/rc1-network-ground.js';
vi.mock('./rc1-source.js', () => ({ readRc1Source: vi.fn() }));
vi.mock('../navigation/rc1-network-ground.js', { spy: true });
vi.mock('./rc1-ground-version.js', () => ({ rc1GroundVersion: vi.fn() }));
const source = vi.mocked(readRc1Source);
const artifact = JSON.parse(
  readFileSync(new URL('../../../../world-web/public/studies/t1-alpha512-rc1.json', import.meta.url), 'utf8'),
) as GeneratedLandscape;
type Edit = {
  treeIndices: number[];
  removedIndices: number[];
  cleared: boolean;
  remainingAmount: string | null;
  initialAmount: string | null;
  cellX: number | null;
  cellY: number | null;
  variantSeed: number | null;
  stumps?: number[] | null;
};
function smallForest() {
  const data = structuredClone(artifact);
  delete data.geography!.geology;
  data.geography!.study = { id: 't1', base: 0.75, chains: [], hollows: [] };
  data.stoneSites = [];
  data.forest!.trees = data.forest!.trees.slice(0, 2);
  return data;
}
function fixture(data = smallForest()) {
  const world = {
      terrainModel: 'terraces' as const,
      widthCells: 512,
      heightCells: 256,
      chunkSize: 32,
      seed: String(data.seed),
    },
    field = createSpawnTerrainField(data);
  source.mockResolvedValue({ world, data, field });
  const rows = { terraces: [] as SpawnTerrace[], edits: [] as Edit[], reads: [] as string[] };
  const adapter = {};
  const db = {
    getExecutor: () => ({ adapter }),
    selectFrom(table: string) {
      rows.reads.push(table);
      const q = {
        select() {
          return q;
        },
        leftJoinLateral() {
          return q;
        },
        where() {
          return q;
        },
        orderBy() {
          return q;
        },
        async execute() {
          return structuredClone(table === 'worldSpawnTerraces' ? rows.terraces : rows.edits);
        },
      };
      return q;
    },
  } as unknown as Kysely<Database>;
  vi.mocked(rc1GroundVersion).mockImplementation(async () => ({
    version: JSON.stringify([rows.terraces, rows.edits]),
    rows: JSON.stringify([rows.terraces, rows.edits]),
  }));
  return { db, rows, data, field };
}
afterEach(() => vi.clearAllMocks());
describe('RC1 ground geometry cache without database', () => {
  it('samples shared-vertex physics exactly without resampling the procedural interior', () => {
    const data = smallForest(),
      base = createSpawnTerrainField(data);
    const vertices = [
      { vertexX: 0, vertexY: 0, height: 2 },
      { vertexX: 511, vertexY: 255, height: 1 },
    ];
    const field = editedRc1Field(data, base, [], [], vertices);
    const points = Array.from({ length: 64 }, (_, i) => ({ x: 511 + (i % 8) / 8, y: 255 + Math.floor(i / 8) / 8 }));
    const expected = points.map((p) => {
      const s = field.sample(p.x, p.y);
      return { elevation: s.elevation, surface: s.surface };
    });
    const sample = vi.spyOn(base, 'sample');
    expect(points.map((p) => field.physicalSample(p.x, p.y))).toEqual(expected);
    expect(points.map((p) => field.physicalSample(p.x - 512, p.y - 256))).toEqual(expected);
    expect(sample).not.toHaveBeenCalled();
    const terraces = editedRc1Field(data, base, [{ cellX: 10, cellY: 10, height: 2 }], []);
    expect(terraces.physicalSample(10, 10)).toMatchObject({ elevation: 2 });
    expect(terraces.physicalSample(11, 11)).toEqual(terraces.sample(11, 11));
  });
  it('grounds each tree on the shared corners without sampling the climate under it', async () => {
    const f = fixture(),
      field = editedRc1Field(f.data, f.field, [], [], [{ vertexX: 0, vertexY: 0, height: 2 }]),
      expected = f.data.forest!.trees.map((t) => field.sample(t.x, t.y).elevation);
    f.rows.edits = [{ featureId: 'grove', sourceKey: 'wood:0:0', treeIndices: [0, 1], removedIndices: [] } as never];
    const sample = vi.spyOn(f.field, 'sample');
    const geometry = await rc1FeatureGeometry(f.db, 'world', f.data, ['grove'], field);
    expect(geometry.get('grove')!.trees.map((t) => t.elevation)).toEqual(expected);
    expect(sample).not.toHaveBeenCalled();
  });
  it('does not memoize intermediate geometry when semantic edits return to their original version during a load', async () => {
    const f = fixture(),
      tree = f.data.forest!.trees[0]!,
      surface = { x: tree.x, y: tree.y, halfWidth: 0, halfHeight: 0 };
    f.rows.edits = [
      {
        treeIndices: [0],
        removedIndices: [],
        cleared: true,
        remainingAmount: '50',
        initialAmount: '500',
        cellX: null,
        cellY: null,
        variantSeed: null,
      },
    ];
    vi.mocked(rc1GroundVersion)
      .mockResolvedValue({ version: 'semantic-A', rows: 'tuple-C' })
      .mockResolvedValueOnce({ version: 'semantic-A', rows: 'tuple-A' });
    expect((await readRc1Ground(f.db, 'read-committed-intermediate')).field.intersectsTree(surface)).toBe(false);
    f.rows.edits[0]!.cleared = false;
    f.rows.edits[0]!.remainingAmount = '500';
    expect((await readRc1Ground(f.db, 'read-committed-intermediate')).field.intersectsTree(surface)).toBe(true);
  });
  it('reuses geometry after version checks and invalidates terraces, tree removals, clearing and added groves, never stock', async () => {
    const f = fixture(),
      tree = f.data.forest!.trees[0]!,
      surface = { x: tree.x, y: tree.y, halfWidth: 0, halfHeight: 0 };
    f.rows.edits = [
      {
        treeIndices: [0],
        removedIndices: [],
        cleared: false,
        remainingAmount: '500',
        initialAmount: '500',
        cellX: null,
        cellY: null,
        variantSeed: null,
      },
    ];
    const first = await readRc1Ground(f.db, 'cache-pure-main'),
      same = await readRc1Ground(f.db, 'cache-pure-main');
    expect(same.field).toBe(first.field);
    expect(same.navigation).toBe(first.navigation);
    const cell = first.cell(1, 1),
      expected = { ...cell };
    cell.elevation = 999;
    expect(first.cell(513, 257)).toEqual(expected);
    expect(source).toHaveBeenCalledTimes(2);
    expect(f.rows.reads).toEqual(['worldSpawnTerraces', 'worldRc1Resources']);
    f.rows.edits[0]!.remainingAmount = '300';
    expect((await readRc1Ground(f.db, 'cache-pure-main')).field).toBe(first.field);
    expect(first.field.intersectsTree(surface)).toBe(true);
    expect(first.navigation.sample(tree.x, tree.y).blocked).toBe(true);
    // No 10 % threshold: a case without wood keeps its stumps until cleared.
    f.rows.edits[0]!.remainingAmount = '0';
    const threshold = await readRc1Ground(f.db, 'cache-pure-main');
    expect(threshold.field).toBe(first.field);
    expect(threshold.field.intersectsTree(surface)).toBe(true);
    expect(threshold.navigation.sample(tree.x, tree.y).blocked).toBe(true);
    f.rows.edits[0]!.removedIndices = [0];
    const removed = await readRc1Ground(f.db, 'cache-pure-main');
    expect(removed.navigation.sample(tree.x, tree.y).blocked).toBe(false);
    expect(removed.navigation.revision).not.toBe(threshold.navigation.revision);
    f.rows.edits[0]!.removedIndices = [];
    f.rows.edits[0]!.cleared = true;
    const cleared = await readRc1Ground(f.db, 'cache-pure-main');
    expect(cleared.navigation.sample(tree.x, tree.y).blocked).toBe(false);
    const height = first.field.sample(140, 20).elevation + 0.25;
    f.rows.terraces = [{ cellX: 140, cellY: 20, height }];
    const terraced = await readRc1Ground(f.db, 'cache-pure-main');
    expect(terraced.field.sample(140, 20).elevation).toBe(height);
    expect(terraced.navigation.revision).not.toBe(cleared.navigation.revision);
    expect(terraced.patch(128, 0, 32).terraces).toEqual(f.rows.terraces);
    f.rows.edits.push({
      treeIndices: [],
      removedIndices: [],
      cleared: false,
      remainingAmount: '1400',
      initialAmount: '1500',
      cellX: 140,
      cellY: 20,
      variantSeed: 2,
    });
    const grove = await readRc1Ground(f.db, 'cache-pure-main');
    expect(grove.navigation.revision).not.toBe(terraced.navigation.revision);
    f.rows.edits[1]!.remainingAmount = '500';
    f.rows.edits[1]!.initialAmount = '3000';
    expect((await readRc1Ground(f.db, 'cache-pure-main')).navigation).toBe(grove.navigation);
    f.rows.edits[1]!.variantSeed = 3;
    expect((await readRc1Ground(f.db, 'cache-pure-main')).navigation.revision).not.toBe(grove.navigation.revision);
    const other = await readRc1Ground(f.db, 'cache-pure-other');
    expect(other.field).not.toBe(grove.field);
    const replacement = structuredClone(f.data);
    source.mockResolvedValue({
      world: {
        terrainModel: 'terraces',
        widthCells: 512,
        heightCells: 256,
        chunkSize: 32,
        seed: String(replacement.seed),
      },
      data: replacement,
      field: createSpawnTerrainField(replacement),
    });
    expect((await readRc1Ground(f.db, 'cache-pure-other')).field).not.toBe(other.field);
    const rejection = Error('changed artifact rejected by source');
    source.mockRejectedValueOnce(rejection);
    await expect(readRc1Ground(f.db, 'cache-pure-other')).rejects.toBe(rejection);
  });
  it('removes the trunk of a removed stump only, before its case is cleared, and of a starter tree by position', async () => {
    const f = fixture(),
      [one, two] = f.data.forest!.trees;
    f.rows.edits = [
      {
        treeIndices: [0, 1],
        removedIndices: [],
        cleared: false,
        remainingAmount: '500',
        initialAmount: '1000',
        cellX: null,
        cellY: null,
        variantSeed: null,
      },
    ];
    const standing = await readRc1Ground(f.db, 'cache-pure-stumps');
    expect(standing.navigation.sample(one!.x, one!.y).blocked).toBe(true);
    // Stump 0 removed; index 5 is no tree of this case and is ignored.
    f.rows.edits[0]!.stumps = [0, 5];
    const removed = await readRc1Ground(f.db, 'cache-pure-stumps');
    expect(removed.navigationEdits.absent).toEqual([0]);
    expect(removed.navigation.sample(one!.x, one!.y).blocked).toBe(false);
    expect(removed.navigation.sample(two!.x, two!.y).blocked).toBe(true);
    expect(removed.field.intersectsTree({ x: one!.x, y: one!.y, halfWidth: 0, halfHeight: 0 })).toBe(false);
    expect(removed.navigation.revision).not.toBe(standing.navigation.revision);
    // A starter supplement keeps its drawn trees but the removed ones.
    f.rows.edits.push({
      treeIndices: [],
      removedIndices: [],
      cleared: false,
      remainingAmount: '1500',
      initialAmount: '1500',
      cellX: 140,
      cellY: 20,
      variantSeed: 2,
      stumps: null,
    });
    const grove = await readRc1Ground(f.db, 'cache-pure-stumps');
    expect(grove.navigationEdits.groves).toEqual([{ cellX: 140, cellY: 20, variantSeed: 2, initialAmount: 1500 }]);
    f.rows.edits[1]!.stumps = [1];
    const thinned = await readRc1Ground(f.db, 'cache-pure-stumps');
    expect(thinned.navigationEdits.groves).toEqual([
      { cellX: 140, cellY: 20, variantSeed: 2, initialAmount: 1500, removedTrees: [1] },
    ]);
    expect(thinned.navigation.revision).not.toBe(grove.navigation.revision);
  });
  it('builds the navigation ground at its first read only, once per geometry', async () => {
    const f = fixture(),
      build = vi.mocked(networkGround.rc1NetworkGround);
    const ground = await readRc1Ground(f.db, 'cache-pure-lazy');
    ground.cell(1, 1);
    expect(build).not.toHaveBeenCalled();
    const navigation = ground.navigation;
    expect(ground.navigation).toBe(navigation);
    expect((await readRc1Ground(f.db, 'cache-pure-lazy')).navigation).toBe(navigation);
    expect(build).toHaveBeenCalledTimes(1);
  });
  it('bounds retained contexts and navigation samples while preserving their answers', async () => {
    const f = fixture(),
      sample = vi.spyOn(f.field, 'sample'),
      first = await readRc1Ground(f.db, 'cache-pure-bound-0');
    const answer = first.navigation.sample(1, 1);
    sample.mockClear();
    first.navigation.sample(1, 1);
    expect(sample).not.toHaveBeenCalled();
    for (let i = 0; i < 32_768; i++) first.navigation.sample(2 + i / 64, 2);
    sample.mockClear();
    expect(first.navigation.sample(1, 1)).toEqual(answer);
    expect(sample).toHaveBeenCalledTimes(1);
    for (let i = 1; i <= 4; i++) await readRc1Ground(f.db, 'cache-pure-bound-' + i);
    expect((await readRc1Ground(f.db, 'cache-pure-bound-0')).field).not.toBe(first.field);
  });
  it('measures cold and reused geometry on the approved RC1 forest after checking current versions', async () => {
    const f = fixture(structuredClone(artifact)),
      start = performance.now(),
      first = await readRc1Ground(f.db, 'cache-pure-measure'),
      coldMs = performance.now() - start;
    const warmStart = performance.now(),
      warm = await readRc1Ground(f.db, 'cache-pure-measure'),
      warmMs = performance.now() - warmStart;
    f.rows.terraces = [{ cellX: 140, cellY: 20, height: 0.5 }];
    const editStart = performance.now(),
      edited = await readRc1Ground(f.db, 'cache-pure-measure'),
      editMs = performance.now() - editStart;
    expect(warm.field).toBe(first.field);
    expect(edited.field).not.toBe(first.field);
    expect(edited.field.sample(140, 20).elevation).toBe(0.5);
    expect(f.rows.reads).toHaveLength(4);
    expect(source).toHaveBeenCalledTimes(3);
    console.info(
      JSON.stringify({
        kind: 'pure RC1 geometry; no DB, no network, no command',
        trees: f.data.forest!.trees.length,
        coldMs,
        warmMs,
        terraceInvalidationMs: editMs,
      }),
    );
  });
});

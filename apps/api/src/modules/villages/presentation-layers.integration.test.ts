import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { CamelCasePlugin, Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { spawnDelta, type GeneratedLandscape } from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { testDatabaseUrl } from '../../database/test-environment.js';
import { RC1_CANONICAL_CHECKSUM } from '../onboarding/spawn-compute-protocol.js';
import { rc1CellIsFree, readRc1Ground } from '../worlds/rc1-ground.js';
import { readRc1Source } from '../worlds/rc1-source.js';
import { warmRc1Sources } from '../worlds/rc1-warmup.js';
import { readRc1WindowGround } from '../worlds/rc1-window-ground.js';
import { VillagePresentationReader, villagePresentation } from './presentation.js';
import { state, withVillageProjection } from './service.js';

// Ticket 48: the presentation reads its own layers instead of building the whole village state. The
// reference is that state, on a shared-vertex world whose window crosses the edge of the torus.
const url = testDatabaseUrl(),
  target = new URL(url);
if (target.hostname !== '127.0.0.1' || !/^\/arbestra(_\d+)?_test$/.test(target.pathname))
  throw Error('Unexpected presentation layers test database');
const queries: string[] = [];
const db = new Kysely<Database>({
  dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url, max: 4 }) }),
  plugins: [new CamelCasePlugin()],
  log: (event) => {
    if (event.level === 'query') queries.push(event.query.sql);
  },
});
const accountId = randomUUID(),
  worldId = randomUUID(),
  villageId = randomUUID(),
  slug = 'layers-' + worldId,
  anchor = { x: 140, y: 20 };
const artifact = JSON.parse(
  readFileSync(new URL('../../../../world-web/public/studies/t1-alpha512-rc1.json', import.meta.url), 'utf8'),
) as GeneratedLandscape;
const trees = artifact.forest!.trees;
const distance = (tree: { x: number; y: number }) =>
  Math.max(Math.abs(spawnDelta(tree.x, anchor.x, 512)), Math.abs(spawnDelta(tree.y, anchor.y, 256)));
/** The cell a tree holds: cells are centred on whole coordinates. */
const treeCell = (tree: { x: number; y: number }) => [Math.round(tree.x), Math.round(tree.y)] as const;
// The grove closest to the village: its trees stand on several cells around its deposit, none on the
// edge between two cells.
const nearest = trees
  .map((tree, index) => ({ index, tree, away: distance(tree) }))
  .filter(({ tree, away }) => away > 3 && [tree.x, tree.y].every((at) => Math.abs(at - Math.round(at)) < 0.4))
  .sort((a, b) => a.away - b.away)
  .slice(0, 4);
const near = { featureId: randomUUID(), cellX: treeCell(nearest[0]!.tree)[0], cellY: treeCell(nearest[0]!.tree)[1] },
  far = { featureId: randomUUID(), cellX: 400, cellY: 150 };
const grove = nearest.map(({ index }) => index);

const place = async (buildingType: 'town-hall' | 'dwelling', cellX: number, cellY: number) => {
  const id = randomUUID();
  await db
    .insertInto('buildings')
    .values({
      id,
      worldId,
      villageId,
      buildingType,
      level: 1,
      targetLevel: null,
      status: 'completed',
      constructionStartedAt: null,
      constructionCompletesAt: null,
      completedAt: new Date(),
    })
    .execute();
  await db
    .insertInto('worldCellOccupancies')
    .values({ worldId, buildingId: id, cellX, cellY, featureId: null, role: 'anchor' })
    .execute();
  return id;
};
const setVertex = (vertexX: number, vertexY: number, height: number) =>
  db
    .insertInto('worldTerrainVertices')
    .values({ worldId, vertexX, vertexY, height })
    .onConflict((oc) => oc.columns(['worldId', 'vertexX', 'vertexY']).doUpdateSet({ height }))
    .execute();
const setDeposit = (featureId: string, values: { cleared?: boolean; remainingAmount?: number }) =>
  db
    .updateTable('woodlandDeposits')
    .set({ ...values, revision: sql`revision+1`, updatedAt: new Date() })
    .where('worldId', '=', worldId)
    .where('featureId', '=', featureId)
    .execute();

beforeAll(async () => {
  await db
    .insertInto('accounts')
    .values({ id: accountId, email: accountId + '@layers.test', passwordHash: 'fixture' })
    .execute();
  await db
    .insertInto('worlds')
    .values({
      id: worldId,
      slug,
      name: 'Presentation layers',
      topology: 'torus',
      widthCells: 512,
      heightCells: 256,
      chunkSize: 32,
      seed: 4109,
      generationVersion: 3,
      terrainModel: 'vertices',
      generationStatus: 'ready',
      isOpen: true,
      generatedAt: new Date(),
    })
    .execute();
  await db
    .insertInto('worldGenerationCandidates')
    .values({
      worldId,
      commandId: randomUUID(),
      ownerAccountId: accountId,
      parameters: artifact.geography!.parameters,
      status: 'ready',
      checksum: RC1_CANONICAL_CHECKSUM,
      artifact,
    })
    .execute();
  await db.insertInto('worldMemberships').values({ worldId, accountId, playerName: 'Calques' }).execute();
  await db
    .insertInto('villages')
    .values({
      id: villageId,
      worldId,
      ownerAccountId: accountId,
      name: 'Calques',
      anchorCellX: anchor.x,
      anchorCellY: anchor.y,
      economyActivatedAt: new Date(),
    })
    .execute();
  for (const resourceCode of ['wood', 'carrot', 'stone'])
    await db.insertInto('villageResources').values({ worldId, villageId, resourceCode, amount: 2000 }).execute();
  await db
    .insertInto('villageResourceFlows')
    .values({
      worldId,
      villageId,
      resourceCode: 'wood',
      baseRatePerHour: 0,
      remainder: 0,
      productionUpdatedAt: new Date(),
    })
    .execute();
  await place('town-hall', anchor.x, anchor.y);
  // Within building reach of the grove: its trees decide which cells are offered.
  await place('dwelling', near.cellX - 3, near.cellY + 4);
  for (const [feature, treeIndices] of [
    [near, grove],
    [far, [trees.length - 1]],
  ] as const) {
    await db
      .insertInto('worldFeatures')
      .values({ id: feature.featureId, worldId, featureTypeCode: 'woodland', state: 'available', variantSeed: 1 })
      .execute();
    await db
      .insertInto('woodlandDeposits')
      .values({
        worldId,
        featureId: feature.featureId,
        cellX: feature.cellX,
        cellY: feature.cellY,
        initialAmount: 1000,
        remainingAmount: 1000,
        reservedAmount: 0,
        revision: 1,
        updatedAt: new Date(),
        regrowthUpdatedAt: new Date(),
      })
      .execute();
    await db
      .insertInto('worldRc1Resources')
      .values({
        worldId,
        featureId: feature.featureId,
        sourceKey: 'wood:' + feature.featureId,
        treeIndices: sql`${JSON.stringify(treeIndices)}::jsonb`,
        removedIndices: sql`'[]'::jsonb`,
      })
      .execute();
  }
}, 120000);
afterAll(async () => {
  await db.deleteFrom('woodlandDeposits').where('worldId', '=', worldId).execute();
  await db.deleteFrom('worlds').where('id', '=', worldId).execute();
  await db.deleteFrom('accounts').where('id', '=', accountId).execute();
  await db.destroy();
}, 60000);

/** The same presentation taken from the whole village state: what the reader built before the layers. */
const reference = async () =>
  villagePresentation(
    await withVillageProjection(db, accountId, slug, villageId, (tx, economy, village) =>
      state(tx, accountId, slug, economy, false, true, 'none', village),
    ),
  );
const content = (presentation: Awaited<ReturnType<typeof reference>>) => ({ ...presentation, observedAt: undefined });
const cellAt = (presentation: Awaited<ReturnType<typeof reference>>, x: number, y: number) =>
  presentation.cells.find((cell) => cell.cellX === x && cell.cellY === y);

it('prepares the geography before the first request, which no longer reads the artifact', async () => {
  const statements: string[] = [];
  const query = pg.Client.prototype.query as (...args: unknown[]) => unknown;
  const spy = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (this: unknown, ...args: unknown[]) {
    statements.push(typeof args[0] === 'string' ? args[0] : (args[0] as { text: string }).text);
    return query.apply(this, args);
  } as never);
  const artifactReads = () => statements.filter((text) => text.includes('artifact::text')).length;
  try {
    expect(await warmRc1Sources(db)).toBeGreaterThan(0);
    expect(artifactReads()).toBeGreaterThan(0);
    statements.length = 0;
    await readRc1Source(db, worldId);
    expect(statements.length).toBeGreaterThan(0);
    expect(artifactReads()).toBe(0);
  } finally {
    spy.mockRestore();
  }
});

it('gives what the whole village state gives, whatever moved near or far since its last read', async () => {
  const reader = new VillagePresentationReader(db);
  const read = () => reader.read(accountId, slug, villageId);
  const versions = new Set<string>();
  const check = async (step: string) => {
    const [kept, fresh, expected] = [
      await read(),
      await new VillagePresentationReader(db).read(accountId, slug, villageId),
      await reference(),
    ];
    expect(content(fresh), step).toEqual(content(expected));
    expect(content(kept), step + ', from the previous capture').toEqual(content(expected));
    // The window read alone answers as the world's own ground, cell by cell.
    const { originCellX, originCellY, width, height } = kept.region;
    const world = await readRc1Ground(db, worldId),
      window = await readRc1WindowGround(db, worldId, await readRc1Source(db, worldId), kept.region);
    let free = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const cell = [originCellX + x, originCellY + y] as const,
          expectedFree = world.cell(...cell).code === 1 && rc1CellIsFree(world.field, ...cell);
        if (window.buildable(...cell) !== expectedFree) throw Error(`${step}: ${cell.join(':')} differs`);
        free += Number(expectedFree);
      }
    expect(free, step).toBeGreaterThan(0);
    versions.add(kept.version);
    return kept;
  };
  const first = await check('initial');
  // The fixture means something only if the window crosses the edge and holds trees within reach.
  expect(first.region.originCellY).toBeGreaterThan(200);
  expect(first.region.vertexHeights).toHaveLength((first.region.width + 1) * (first.region.height + 1));
  expect(first.region.features.map((feature) => feature.id)).toEqual([near.featureId]);
  const open = first.cells.find((cell) => cell.canBuild && Math.abs(cell.cellX - anchor.x) > 3)!;

  await setVertex(open.cellX, open.cellY, -5);
  expect(cellAt(await check('a drowned corner'), open.cellX, open.cellY)).toBeUndefined();
  await setVertex(open.cellX, open.cellY, 12);
  expect(cellAt(await check('a raised corner'), open.cellX, open.cellY)?.canBuild).toBe(true);
  await setVertex(
    (first.region.originCellX + first.region.width) % 512,
    (first.region.originCellY + first.region.height) % 256,
    9,
  );
  await check('the far corner of the last cell');
  await setVertex(first.region.originCellX, first.region.originCellY, 7);
  await check('the first corner, across the edge');
  await setVertex(400, 150, 6);
  await setDeposit(far.featureId, { cleared: true });
  await check('edits at the other end of the world');
  await setDeposit(near.featureId, { remainingAmount: 640 });
  const cut = await check('a cut in the grove');
  for (const index of grove) expect(cellAt(cut, ...treeCell(trees[index]!))).toBeUndefined();
  expect(cut.region.features[0]!.deposit!.remainingAmount).toBe(640);
  await db
    .updateTable('worldRc1Resources')
    .set({ removedIndices: sql`${JSON.stringify([grove[1]])}::jsonb` })
    .where('worldId', '=', worldId)
    .where('featureId', '=', near.featureId)
    .execute();
  expect(cellAt(await check('a tree taken away'), ...treeCell(trees[grove[1]!]!))?.canBuild).toBe(true);
  await db
    .insertInto('woodlandTrees')
    .values({
      worldId,
      featureId: near.featureId,
      treeIndex: grove[2]!,
      remainingAmount: 0,
      reservedAmount: 0,
      felledAt: new Date(),
      stumpRemovedAt: new Date(),
    })
    .execute();
  expect(cellAt(await check('a stump taken away'), ...treeCell(trees[grove[2]!]!))?.canBuild).toBe(true);
  await setDeposit(near.featureId, { cleared: true });
  const cleared = await check('a cleared grove');
  expect(cellAt(cleared, near.cellX, near.cellY)?.canBuild).toBe(true);
  await place('dwelling', anchor.x + 3, anchor.y);
  const larger = await check('a new house');
  expect(larger.cells.length).toBeGreaterThan(cleared.cells.length);
  // Each of these but the edits at the other end of the world shows in the presentation.
  expect(versions.size).toBe(10);
  // Windows across the other edge, and as large as the world.
  const world = await readRc1Ground(db, worldId),
    source = await readRc1Source(db, worldId);
  for (const window of [
    { originCellX: 490, originCellY: 230, width: 60, height: 50 },
    { originCellX: 0, originCellY: 0, width: 512, height: 256 },
  ]) {
    const ground = await readRc1WindowGround(db, worldId, source, window);
    const differing: string[] = [];
    for (let y = 0; y < window.height; y++)
      for (let x = 0; x < window.width; x++) {
        const cell = [(window.originCellX + x) % 512, (window.originCellY + y) % 256] as const,
          { code, elevation } = world.cell(...cell),
          at = y * window.width + x;
        if (
          ground.terrainCodes[at] !== code ||
          ground.elevations[at] !== elevation ||
          ground.buildable(...cell) !== (code === 1 && rc1CellIsFree(world.field, ...cell))
        )
          differing.push(cell.join(':'));
      }
    expect(differing).toEqual([]);
  }
  // A world on terraces keeps the historical ground reader.
  await db.updateTable('worlds').set({ terrainModel: 'terraces' }).where('id', '=', worldId).execute();
  try {
    await db
      .insertInto('worldSpawnTerraces')
      .values({ worldId, villageId, cellX: open.cellX, cellY: open.cellY, height: 8 })
      .execute();
    const terraced = await new VillagePresentationReader(db).read(accountId, slug, villageId);
    expect(content(terraced)).toEqual(content(await reference()));
    expect(terraced.region.vertexHeights).toBeUndefined();
  } finally {
    await db.deleteFrom('worldSpawnTerraces').where('worldId', '=', worldId).execute();
    await db.updateTable('worlds').set({ terrainModel: 'vertices' }).where('id', '=', worldId).execute();
  }
}, 180000);

it('reads again only the layers that may have changed, and never the whole village or world', async () => {
  let clock = Date.now();
  const reader = new VillagePresentationReader(db, { freshMs: 60_000, now: () => clock });
  const read = async () => {
    queries.length = 0;
    const presentation = await reader.read(accountId, slug, villageId),
      all = [...queries],
      count = (text: string) => all.filter((query) => query.includes(text)).length;
    // Neither the village's private state nor the fingerprint of the world's ground.
    for (const absent of [
      'population_cohorts',
      'garden_plots',
      'market_exchanges',
      'science_places',
      'village_infrastructure',
      'string_agg',
    ])
      expect(count(absent), absent).toBe(0);
    return { presentation, all, ground: count('"world_terrain_vertices"'), resources: count('projected_deposits') };
  };
  const first = await read();
  expect(first).toMatchObject({ ground: 1, resources: 1 });
  expect(first.all.length).toBeLessThanOrEqual(20);
  const again = await read();
  expect(again.presentation).toBe(first.presentation);
  expect(again.all.length).toBeLessThanOrEqual(2);
  // An edit at the other end of the world touches none of the window's chunks.
  await setVertex(410, 160, 6.5);
  await setDeposit(far.featureId, { remainingAmount: 500 });
  expect((await read()).presentation).toBe(first.presentation);
  // The village's private stream moves at every gesture: its window is not read again.
  const spend = () =>
    db
      .updateTable('villageResources')
      .set({ amount: sql`amount-1` })
      .where('worldId', '=', worldId)
      .where('villageId', '=', villageId)
      .where('resourceCode', '=', 'wood')
      .execute();
  await spend();
  clock += 30_000;
  const gesture = await read();
  expect(gesture).toMatchObject({ ground: 0, resources: 0 });
  expect(gesture.all.length).toBeLessThanOrEqual(14);
  expect(gesture.presentation.version).toBe(first.presentation.version);
  // A cut moves the resources; the ground is compared, not built again.
  await setDeposit(near.featureId, { remainingAmount: 320 });
  const cut = await read();
  expect(cut).toMatchObject({ ground: 1, resources: 1 });
  expect(cut.presentation.regionVersion).not.toBe(gesture.presentation.regionVersion);
  expect(cut.presentation.region.vertexHeights).toBe(gesture.presentation.region.vertexHeights);
  // A wood lot falls due without a write: the bound counts from the read of the resources.
  await spend();
  clock += 59_000;
  expect(await read()).toMatchObject({ ground: 0, resources: 0 });
  clock += 1_000;
  expect(await read()).toMatchObject({ ground: 1, resources: 1 });
}, 120000);

it('lets go of a window ground once another replaces it', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const source = await readRc1Source(db, worldId);
  const replaced: WeakRef<object>[] = [];
  let ground: Awaited<ReturnType<typeof readRc1WindowGround>> | undefined;
  // Another window changes the inputs, like an edit of the land: each ground is built from the one before.
  for (let i = 0; i < 6; i++) {
    if (ground) replaced.push(new WeakRef(ground));
    ground = await readRc1WindowGround(
      db,
      worldId,
      source,
      { originCellX: 100 + (i % 2), originCellY: 10, width: 40, height: 30 },
      ground,
    );
    ground.buildable(110, 20);
  }
  // References read in the current turn of the event loop are kept until it ends.
  await new Promise((resolve) => setImmediate(resolve));
  collect();
  expect(replaced.map((ref) => ref.deref() !== undefined)).toEqual(replaced.map(() => false));
  expect(ground!.terrainCodes).toHaveLength(1200);
}, 120000);

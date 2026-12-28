/**
 * Counter-review of 4 November (docs/VERROUS-2026-11-04.md §10): a trip to a
 * deposit recognized by science leaves the village region. Since decision 27
 * (docs/SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md) it has no path to protect, and
 * since §12 no zone at all: the row of the deposit protects its wood or stone.
 * Every interleaving is forced with bounded
 * barriers, waits are observed in PostgreSQL, and every transaction is
 * released and awaited, even on failure.
 */
import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import type { TravelCell } from '@arbestra/contracts';
import { createDatabase } from '../../database/connection.js';
import { migrateToLatest } from '../../database/migrate.js';
import { testDatabaseUrl } from '../../database/test-environment.js';
import { stoneExtractionTestHooks } from '../deposits/stone-extractions.js';
import { placeBuilding } from './construction.js';
import { beginVillageEconomy } from './reconcile-economy.js';
import { startVillageExploitation } from './service.js';

const url = testDatabaseUrl(),
  target = new URL(url);
if (target.hostname !== '127.0.0.1' || !/^\/arbestra(_\w+)?_test$/.test(target.pathname))
  throw Error('Unexpected spatial lock test database');
const db = createDatabase(url),
  worldId = randomUUID(),
  slug = 'spatial-remote-' + worldId;
/** Astra's scenario: A at (10,10), its recognized deposit at (120,10), B builds at (80,10): on the
 * straight line, in a zone of 32 cells that holds neither A's region nor the deposit. */
const A = { account: randomUUID(), village: randomUUID(), hall: { cellX: 10, cellY: 10 } },
  B = { account: randomUUID(), village: randomUUID(), hall: { cellX: 80, cellY: 16 } },
  deposit = randomUUID(),
  depositCell = { cellX: 120, cellY: 10 },
  onPath = { cellX: 80, cellY: 10 },
  /** In B's reach, recognized by A: a case freed before the tree as harvest unit, which has no occupancy. */
  grove = randomUUID(),
  groveCell = { cellX: 84, cellY: 10 };

beforeAll(async () => {
  await migrateToLatest(url);
  for (const who of [A, B])
    await db
      .insertInto('accounts')
      .values({ id: who.account, email: who.account + '@spatial-remote.test', passwordHash: 'fixture' })
      .execute();
  await db
    .insertInto('worlds')
    .values({
      id: worldId,
      slug,
      name: 'Accès distants',
      topology: 'torus',
      widthCells: 512,
      heightCells: 256,
      chunkSize: 32,
      seed: 4110,
      generationVersion: 1,
      generationStatus: 'ready',
      isOpen: false,
      generatedAt: new Date(),
    })
    .execute();
  await db
    .insertInto('worldChunks')
    .values(
      Array.from({ length: 128 }, (_, i) => ({
        worldId,
        chunkX: i % 16,
        chunkY: Math.floor(i / 16),
        generationVersion: 1,
        terrainCodes: Array(1024).fill(1),
        elevations: Array(1024).fill(0),
      })),
    )
    .execute();
  const now = new Date();
  for (const [key, who] of [
    ['a', A],
    ['b', B],
  ] as const) {
    await db.insertInto('worldMemberships').values({ worldId, accountId: who.account, playerName: key }).execute();
    await db
      .insertInto('villages')
      .values({
        id: who.village,
        worldId,
        ownerAccountId: who.account,
        name: 'Village ' + key,
        anchorCellX: who.hall.cellX,
        anchorCellY: who.hall.cellY,
        economyActivatedAt: now,
      })
      .execute();
    const hallId = randomUUID();
    await db
      .insertInto('buildings')
      .values({
        id: hallId,
        worldId,
        villageId: who.village,
        buildingType: 'town-hall',
        level: 2,
        status: 'completed',
        completedAt: now,
        constructionStartedAt: null,
        constructionCompletesAt: null,
      })
      .execute();
    await db
      .insertInto('worldCellOccupancies')
      .values({ worldId, ...who.hall, buildingId: hallId, featureId: null, pendingExpansionId: null, role: 'anchor' })
      .execute();
    await db
      .insertInto('villageResources')
      .values(
        ['wood', 'stone', 'timber', 'cut-stone', 'carrot'].map((resourceCode) => ({
          worldId,
          villageId: who.village,
          resourceCode,
          amount: 100000,
        })),
      )
      .onConflict((c) => c.columns(['worldId', 'villageId', 'resourceCode']).doUpdateSet({ amount: 100000 }))
      .execute();
    await db
      .insertInto('villageResourceFlows')
      .values({
        worldId,
        villageId: who.village,
        resourceCode: 'wood',
        baseRatePerHour: 0,
        remainder: 0,
        productionUpdatedAt: now,
      })
      .execute();
    await db
      .insertInto('populationCohorts')
      .values({
        worldId,
        villageId: who.village,
        originVillageId: who.village,
        memberCount: 10,
        activity: 'idle',
        energy: 10,
        energyProgress: 0,
        energyUpdatedAt: now,
        restingSince: null,
        foodUsedSinceRest: 0,
        harvestId: null,
        extractionId: null,
      })
      .execute();
  }
  await db
    .insertInto('worldFeatures')
    .values({ id: deposit, worldId, featureTypeCode: 'stone_outcrop', state: 'available', variantSeed: 7 })
    .execute();
  await db
    .insertInto('worldCellOccupancies')
    .values({ worldId, ...depositCell, featureId: deposit, buildingId: null, pendingExpansionId: null, role: 'body' })
    .execute();
  await db
    .insertInto('stoneDeposits')
    .values({
      worldId,
      featureId: deposit,
      ...depositCell,
      initialAmount: 1000,
      remainingAmount: 1000,
      reservedAmount: 0,
      revision: 1,
      updatedAt: now,
    })
    .execute();
  // A's geography recognizes the deposit, surveyed by a journey of A along y=10.
  await db
    .insertInto('playerScience')
    .values({ worldId, accountId: A.account, observationsSince: null, solarReport: null })
    .execute();
  await db
    .insertInto('sciencePrograms')
    .values({
      worldId,
      accountId: A.account,
      code: 'geography-1',
      discipline: 'geography',
      level: 1,
      workDoneMs: 9999999,
      paused: false,
      acquiredAt: now,
      createdAt: now,
      workerCap: 1,
    })
    .execute();
  const journey: TravelCell[] = Array.from({ length: 111 }, (_, i) => ({ cellX: 10 + i, cellY: 10 }));
  const survey = await db
    .insertInto('scienceActivities')
    .values({
      worldId,
      villageId: A.village,
      accountId: A.account,
      buildingId: null,
      programCode: null,
      kind: 'survey',
      status: 'completed',
      workerCount: 1,
      workMs: 0,
      startedAt: now,
      completesAt: now,
      completedAt: now,
      pathCells: sql`${JSON.stringify(journey)}::jsonb` as never,
      surveyCells: sql`'[]'::jsonb` as never,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('sciencePlaces')
    .values(
      [depositCell, groveCell].map((cell) => ({
        worldId,
        accountId: A.account,
        ...cell,
        terrainCode: 1,
        elevation: 0,
        observedAt: now,
        surveyed: true,
        sourceActivityId: survey.id,
      })),
    )
    .execute();
  await db
    .insertInto('worldFeatures')
    .values({ id: grove, worldId, featureTypeCode: 'woodland', state: 'available', variantSeed: 4 })
    .execute();
  await db
    .insertInto('woodlandDeposits')
    .values({
      worldId,
      featureId: grove,
      ...groveCell,
      initialAmount: 1000,
      remainingAmount: 1000,
      reservedAmount: 0,
      revision: 1,
      updatedAt: now,
      regrowthUpdatedAt: now,
    })
    .execute();
}, 180000);

afterAll(async () => {
  await reset();
  await db.deleteFrom('stoneDeposits').where('worldId', '=', worldId).execute();
  await db.deleteFrom('woodlandDeposits').where('worldId', '=', worldId).execute();
  await db.deleteFrom('populationCohorts').where('worldId', '=', worldId).execute();
  await db.deleteFrom('worlds').where('id', '=', worldId).execute();
  await db.deleteFrom('accounts').where('id', 'in', [A.account, B.account]).execute();
  await db.destroy();
}, 60000);

// The spatial guard as in production: no test-only strictness for these commands.
const vitest = process.env.VITEST;
beforeEach(() => {
  delete process.env.VITEST;
});
afterEach(async () => {
  process.env.VITEST = vitest;
  delete stoneExtractionTestHooks.beforeRecord;
  await reset();
});

/** A bounded barrier: the holder waits until released, at most 20 s. */
function barrier() {
  let release!: () => void, arrive!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  return {
    arrived: Promise.race([
      arrived,
      new Promise<never>((_, reject) => setTimeout(() => reject(Error('barrier not reached')), 30000)),
    ]),
    release,
    wait: async () => {
      arrive();
      await Promise.race([gate, new Promise((_, reject) => setTimeout(() => reject(Error('barrier timeout')), 20000))]);
    },
  };
}
/** Bounded wait until a session of this database waits on one of the given lock kinds. */
async function waiting(events: string[]) {
  for (let i = 0; i < 150; i++) {
    const row = await sql<{ n: number }>`select count(*)::int as n from pg_stat_activity
      where datname=current_database() and wait_event_type='Lock' and wait_event = any(${events}::text[])`.execute(db);
    if (row.rows[0]!.n > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error('No session waited for ' + events.join('/'));
}
async function within<T>(promise: Promise<T>, ms: number): Promise<T | 'blocked'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<'blocked'>((resolve) => (timer = setTimeout(() => resolve('blocked'), ms))),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
const exploit = (targets: { wood?: string[]; stone?: string[] } = { stone: [deposit] }) =>
  startVillageExploitation(db, A.account, slug, A.village, {
    commandId: randomUUID(),
    workerCap: 5,
    durationMs: null,
    cohortId: null,
    woodMode: 'cut',
    gardens: [],
    wood: targets.wood ?? [],
    stone: targets.stone ?? [],
  }).catch((error: unknown) => error);
const buildOnPath = (cell = onPath, afterWrites?: () => Promise<void>) =>
  placeBuilding(
    db,
    B.account,
    slug,
    B.village,
    { buildingType: 'garden', anchor: cell, cells: [cell], commandId: randomUUID() },
    60000,
    afterWrites,
  ).catch((error: { code?: string }) => error.code ?? error);
const extractions = () =>
  db
    .selectFrom('depositExtractions')
    .select(['pathCells', 'transportMs', 'reservedAmount', 'status'])
    .where('worldId', '=', worldId)
    .where('villageId', '=', A.village)
    .execute();
const reserved = async () =>
  Number(
    (
      await db
        .selectFrom('stoneDeposits')
        .select('reservedAmount')
        .where('worldId', '=', worldId)
        .where('featureId', '=', deposit)
        .executeTakeFirstOrThrow()
    ).reservedAmount,
  );
/** Back to the initial state: no building of B on the path, no work of A. */
async function reset() {
  const ids = (
    await db
      .selectFrom('buildings')
      .select('id')
      .where('worldId', '=', worldId)
      .where('buildingType', '<>', 'town-hall')
      .execute()
  ).map((b) => b.id);
  await db.deleteFrom('scheduledTasks').where('worldId', '=', worldId).execute();
  if (ids.length) {
    await db.deleteFrom('gardenPlots').where('worldId', '=', worldId).where('buildingId', 'in', ids).execute();
    await db.deleteFrom('buildings').where('worldId', '=', worldId).where('id', 'in', ids).execute();
  }
  await db
    .updateTable('populationCohorts')
    .set({ extractionId: null, activity: 'idle' })
    .where('worldId', '=', worldId)
    .execute();
  await db.deleteFrom('depositExtractions').where('worldId', '=', worldId).execute();
  await db.deleteFrom('extractionWorksites').where('worldId', '=', worldId).execute();
  await db.deleteFrom('exploitationOrders').where('worldId', '=', worldId).execute();
  await db
    .updateTable('stoneDeposits')
    .set({ reservedAmount: 0 })
    .where('worldId', '=', worldId)
    .where('featureId', '=', deposit)
    .execute();
  await db.deleteFrom('woodlandTrees').where('worldId', '=', worldId).execute();
  await db
    .updateTable('woodlandDeposits')
    .set({ reservedAmount: 0, remainingAmount: 1000, cleared: false })
    .where('worldId', '=', worldId)
    .execute();
}
const groveState = () =>
  db
    .selectFrom('woodlandDeposits')
    .select(['remainingAmount', 'reservedAmount', 'cleared'])
    .where('worldId', '=', worldId)
    .where('featureId', '=', grove)
    .executeTakeFirstOrThrow();

it('a neighbour builds across a remote trip while it is being recorded: neither waits, neither is refused', async () => {
  const gate = barrier();
  let once = false;
  stoneExtractionTestHooks.beforeRecord = async () => {
    if (once) return;
    once = true;
    await gate.wait();
  };
  const a = exploit();
  let b: Promise<unknown> | undefined;
  try {
    await gate.arrived;
    // Between A's hall and its deposit, on the straight line.
    b = buildOnPath();
    expect(await within(b, 10000), 'construction of B').toMatchObject({ kind: 'construction' });
  } finally {
    gate.release();
    await a;
    await b;
  }
  expect(await a).toMatchObject({ worldId, villageId: A.village });
  // 110 cells as the crow flies, whatever stands there (decision 27).
  expect(await extractions()).toMatchObject([{ pathCells: [], transportMs: 110_000, status: 'in-progress' }]);
  expect(await reserved()).toBe(100);
}, 90000);

it('no deadlock between a remote trip and a writer that prelocks the same deposit', async () => {
  // A holds its deposit (by UUID, after its village) and is about to record its trip;
  // B holds the zone of (80,10) exclusive and then waits for that deposit.
  const gate = barrier();
  let once = false;
  stoneExtractionTestHooks.beforeRecord = async () => {
    if (once) return;
    once = true;
    await gate.wait();
  };
  const a = exploit();
  let b: Promise<unknown> | undefined;
  try {
    await gate.arrived;
    b = db
      .transaction()
      .execute(async (tx) => {
        await beginVillageEconomy(tx, worldId, B.village, deposit, [], [], { write: [onPath] });
        return 'b-applied';
      })
      .catch((error: unknown) => error);
    await waiting(['transactionid', 'tuple']);
  } finally {
    gate.release();
    await a;
    await b;
  }
  const deadlocked = (r: unknown) => (r as { code?: string } | undefined)?.code === '40P01';
  expect(deadlocked(await a), 'A was not chosen as a deadlock victim').toBe(false);
  expect(deadlocked(await b), 'B was not chosen as a deadlock victim').toBe(false);
  expect(await b).toBe('b-applied');
  expect(await a).toMatchObject({ worldId, villageId: A.village });
}, 90000);

it('a cut under way, then a neighbour builds on the same grove: the building waits and leaves the lot its wood', async () => {
  const gate = barrier();
  let once = false;
  stoneExtractionTestHooks.beforeRecord = async () => {
    if (once) return;
    once = true;
    await gate.wait();
  };
  const cut = exploit({ wood: [grove] });
  let built: Promise<unknown> | undefined;
  try {
    await gate.arrived;
    built = buildOnPath(groveCell);
    // On the row of the grove: no zone is involved.
    await waiting(['transactionid', 'tuple']);
    expect(await within(built, 300)).toBe('blocked');
  } finally {
    gate.release();
    await cut;
    await built;
  }
  expect(await cut).toMatchObject({ worldId, villageId: A.village });
  expect(await built).toMatchObject({ kind: 'construction' });
  expect(await extractions()).toMatchObject([{ reservedAmount: '100', status: 'in-progress' }]);
  // The reserved lot remains to be debited; nothing else can be cut there.
  expect(await groveState()).toEqual({ remainingAmount: '100', reservedAmount: '100', cleared: true });
}, 90000);

it('a building under way on a grove, then a neighbour cuts there: the cut waits, then nobody leaves', async () => {
  const gate = barrier();
  const built = buildOnPath(groveCell, gate.wait);
  let cut: Promise<unknown> | undefined;
  try {
    await gate.arrived;
    cut = exploit({ wood: [grove] });
    await waiting(['transactionid', 'tuple']);
    expect(await within(cut, 300)).toBe('blocked');
  } finally {
    gate.release();
    await built;
    await cut;
  }
  expect(await built).toMatchObject({ kind: 'construction' });
  expect(await cut).toMatchObject({ code: 'EXPLOITATION_SELECTION_CHANGED' });
  expect(await extractions()).toEqual([]);
  expect(await groveState()).toEqual({ remainingAmount: '0', reservedAmount: '0', cleared: true });
}, 90000);

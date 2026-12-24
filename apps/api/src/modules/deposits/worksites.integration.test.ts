import { randomUUID } from 'node:crypto';
import { villageCommandConfirmationV2IsValid } from '@arbestra/contracts';
import { sql, type Transaction } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../database/schema.js';
import { createDatabase } from '../../database/connection.js';
import { testDatabaseUrl } from '../../database/test-environment.js';
import { migrateToLatest } from '../../database/migrate.js';
import { resetE2eState } from '../../database/reset-e2e.js';
import { DEVELOPMENT_IDS } from '../../database/seed.js';
import { completeStoneExtractionAt } from './stone-extractions.js';
import { admitWorksites, changeWorksite, createWorksite } from './worksites.js';
import { ownedVillage, prepareWorksiteSelection } from '../villages/service.js';
import { startVillageWorksite } from '../villages/legacy-commands.fixture.js';
import { wakeExtractionWorksite } from '../villages/complete-construction.js';
import { buildApp } from '../../app.js';
import { takeFixtureZones } from '../worlds/spatial-locks.js';

// This file admits trips directly, in transactions that hold no spatial lock.
takeFixtureZones();

const url = testDatabaseUrl(),
  db = createDatabase(url);
const worldId = DEVELOPMENT_IDS.world,
  villageId = DEVELOPMENT_IDS.village;
const abort = new Error('worksite fixture rollback');
beforeAll(async () => {
  await migrateToLatest(url);
  await resetE2eState(url);
}, 60000);
afterAll(() => db.destroy(), 60000);

async function fixture(run: (tx: Transaction<Database>, featureId: string, t: Date) => Promise<void>) {
  try {
    await db.transaction().execute(async (tx) => {
      await tx
        .selectFrom('villages')
        .select('id')
        .where('worldId', '=', worldId)
        .where('id', '=', villageId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      // These route fixtures use a 2048x1024 torus centered on (1024,512).
      // resetE2eState preserves village placement, so do not inherit an
      // anchor moved by an earlier scenario or a separate local test run.
      await tx
        .updateTable('villages')
        .set({ anchorCellX: 1024, anchorCellY: 512 })
        .where('worldId', '=', worldId)
        .where('id', '=', villageId)
        .execute();
      const t = (await tx.selectNoFrom(sql<Date>`statement_timestamp()`.as('t')).executeTakeFirstOrThrow()).t;
      const featureId = randomUUID();
      await tx
        .insertInto('worldFeatures')
        .values({ id: featureId, worldId, featureTypeCode: 'woodland', state: 'available', variantSeed: 1 })
        .execute();
      await tx
        .insertInto('woodlandDeposits')
        .values({
          worldId,
          featureId,
          cellX: 1023,
          cellY: 514,
          // One tree of 500 (docs/SPEC-BOIS-ARBRE-UNITE.md).
          initialAmount: 500,
          remainingAmount: 500,
          reservedAmount: 0,
          revision: 1,
          updatedAt: t,
          regrowthUpdatedAt: t,
        })
        .execute();
      await tx
        .insertInto('worldCellOccupancies')
        .values({ worldId, featureId, cellX: 1023, cellY: 514, buildingId: null, role: 'body' })
        .execute();
      await tx
        .insertInto('populationCohorts')
        .values({
          worldId,
          villageId,
          originVillageId: villageId,
          memberCount: 10,
          activity: 'idle',
          energy: 10,
          energyProgress: 0,
          energyUpdatedAt: t,
          restingSince: null,
          foodUsedSinceRest: 0,
          harvestId: null,
          extractionId: null,
        })
        .execute();
      await run(tx, featureId, t);
      throw abort;
    });
  } catch (error) {
    if (error !== abort) throw error;
  }
}

const village = { widthCells: 2048, heightCells: 1024, anchorCellX: 1024, anchorCellY: 512 };
const current = (tx: Transaction<Database>, worksiteId: string) =>
  tx
    .selectFrom('depositExtractions')
    .selectAll()
    .where('worksiteId', '=', worksiteId)
    .where('status', '=', 'in-progress')
    .executeTakeFirst();

/** The case's single tree cut down to `remaining`, its trunk on the ground. */
async function cutTo(tx: Transaction<Database>, featureId: string, remaining: number, t: Date) {
  await tx
    .insertInto('woodlandTrees')
    .values({ worldId, featureId, treeIndex: 0, remainingAmount: remaining, felledAt: t })
    .onConflict((c) => c.columns(['worldId', 'featureId', 'treeIndex']).doUpdateSet({ remainingAmount: remaining }))
    .execute();
  await tx
    .updateTable('woodlandDeposits')
    .set({ remainingAmount: remaining, cutAmount: 500 - remaining })
    .where('worldId', '=', worldId)
    .where('featureId', '=', featureId)
    .execute();
}

async function addTarget(tx: Transaction<Database>, t: Date, cellX: number, cellY: number) {
  const id = randomUUID();
  await tx
    .insertInto('worldFeatures')
    .values({ id, worldId, featureTypeCode: 'woodland', state: 'available', variantSeed: 3 })
    .execute();
  await tx
    .insertInto('woodlandDeposits')
    .values({
      worldId,
      featureId: id,
      cellX,
      cellY,
      initialAmount: 500,
      remainingAmount: 500,
      reservedAmount: 0,
      revision: 1,
      updatedAt: t,
      regrowthUpdatedAt: t,
    })
    .execute();
  await tx
    .insertInto('worldCellOccupancies')
    .values({ worldId, featureId: id, cellX, cellY, buildingId: null, role: 'body' })
    .execute();
  await cutTo(tx, id, 100, t);
  return id;
}

it('shares spatial eligibility reads across a selection without computing unused staffing quotes', async () => {
  await fixture(async (tx, first, through) => {
    const second = await addTarget(tx, through, 1022, 515),
      third = await addTarget(tx, through, 1024, 515);
    const owned = await ownedVillage(tx, DEVELOPMENT_IDS.account, 'aube', villageId);
    const reads = new Map<string, number>();
    const source = tx.withPlugin({
      transformQuery({ node }) {
        if (node.kind === 'SelectQueryNode') {
          const query = JSON.stringify(node);
          for (const table of ['population_cohorts', 'world_cell_occupancies', 'world_clearings'])
            if (query.includes('"name":"' + table + '"')) reads.set(table, (reads.get(table) ?? 0) + 1);
        }
        return node;
      },
      async transformResult({ result }) {
        return result;
      },
    });
    const selected = await prepareWorksiteSelection(
      source,
      owned,
      { worldId, villageId, through },
      { commandId: randomUUID(), mode: 'cut', workerCap: 2, featureIds: [first, second, third, first] },
    );
    expect(selected.included.map((d) => d.featureId)).toEqual([first, second, third]);
    expect(selected.excluded).toEqual([{ featureId: first, reason: 'duplicate' }]);
    expect(reads.get('population_cohorts') ?? 0).toBe(0);
    expect(reads.get('world_cell_occupancies')).toBe(1);
    expect(reads.get('world_clearings')).toBe(1);
  });
});

it('advances from the last harvested target, not from the hall', async () => {
  await fixture(async (tx, first, t) => {
    const nearPrevious = await addTarget(tx, t, 1022, 515),
      nearHall = await addTarget(tx, t, 1027, 512);
    await cutTo(tx, first, 100, t);
    const economy = { worldId, villageId, through: t };
    const id = await createWorksite(tx, economy, {
      commandId: randomUUID(),
      mode: 'cut',
      workerCap: 2,
      featureIds: [nearHall, nearPrevious, first],
    });
    await admitWorksites(tx, economy, village);
    const lot = (await current(tx, id))!;
    expect(lot.featureId).toBe(first);
    await completeStoneExtractionAt(tx, worldId, villageId, lot.id, lot.completesAt);
    await changeWorksite(tx, { ...economy, through: lot.completesAt }, id, {
      commandId: randomUUID(),
      action: 'pause',
    });
    await changeWorksite(tx, { ...economy, through: lot.completesAt }, id, {
      commandId: randomUUID(),
      action: 'resume',
    });
    await admitWorksites(tx, { ...economy, through: lot.completesAt }, village);
    expect((await current(tx, id))?.featureId).toBe(nearPrevious);
  });
});

it('ranks the first target across the toric seam', async () => {
  await fixture(async (tx, _first, t) => {
    await tx.updateTable('villages').set({ anchorCellX: 2047, anchorCellY: 514 }).where('id', '=', villageId).execute();
    await tx
      .updateTable('worldCellOccupancies')
      .set({ cellX: 2047, cellY: 514 })
      .where('worldId', '=', worldId)
      .where('buildingId', '=', DEVELOPMENT_IDS.townHall)
      .execute();
    const across = await addTarget(tx, t, 0, 514),
      direct = await addTarget(tx, t, 2044, 514);
    const economy = { worldId, villageId, through: t };
    const id = await createWorksite(tx, economy, {
      commandId: randomUUID(),
      mode: 'cut',
      workerCap: 2,
      featureIds: [direct, across],
    });
    await admitWorksites(tx, economy, { ...village, anchorCellX: 2047, anchorCellY: 514 });
    // One cell away through the seam, not 2047.
    expect(await current(tx, id)).toMatchObject({ featureId: across, transportMs: 1000 });
  });
});

it('waits for reserved stock without removing the target', async () => {
  await fixture(async (tx, first, t) => {
    // Another lot holds the whole tree.
    await tx
      .insertInto('woodlandTrees')
      .values({ worldId, featureId: first, treeIndex: 0, remainingAmount: 500, reservedAmount: 500, felledAt: t })
      .execute();
    await tx.updateTable('woodlandDeposits').set({ reservedAmount: 500 }).where('featureId', '=', first).execute();
    const economy = { worldId, villageId, through: t };
    const id = await createWorksite(tx, economy, {
      commandId: randomUUID(),
      mode: 'cut',
      workerCap: 2,
      featureIds: [first],
    });
    await admitWorksites(tx, economy, village);
    expect(await current(tx, id)).toBeUndefined();
    expect(
      await tx
        .selectFrom('extractionWorksites')
        .select(['status', 'waitReason'])
        .where('id', '=', id)
        .executeTakeFirst(),
    ).toEqual({ status: 'running', waitReason: 'stock-reserved' });
    expect(
      (
        await tx
          .selectFrom('extractionWorksiteTargets')
          .select('status')
          .where('worksiteId', '=', id)
          .executeTakeFirst()
      )?.status,
    ).toBe('pending');
  });
});

it('times every lot as the crow flies, in whole milliseconds, and keeps no path (decision 27)', async () => {
  await fixture(async (tx, featureId, t) => {
    // Two rows and one column away: 1 + √2 cells.
    const economy = { worldId, villageId, through: t };
    const id = await createWorksite(tx, economy, {
      commandId: randomUUID(),
      mode: 'cut',
      workerCap: 2,
      featureIds: [featureId],
    });
    await admitWorksites(tx, economy, village);
    const first = (await current(tx, id))!;
    expect(first.transportMs).toBe(2414);
    expect(first.pathCells).toEqual([]);
    expect(first.completesAt.getTime() - t.getTime()).toBe(300_000 + 2 * 2414);
    await completeStoneExtractionAt(tx, worldId, villageId, first.id, first.completesAt);
    await completeStoneExtractionAt(tx, worldId, villageId, first.id, first.completesAt);
    await admitWorksites(tx, { ...economy, through: first.completesAt }, village);
    const next = (await current(tx, id))!;
    expect(next.id).not.toBe(first.id);
    expect(next.transportMs).toBe(2414);
    const site = await tx
      .selectFrom('extractionWorksites')
      .select('deliveredAmount')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    expect(site.deliveredAmount).toBe('100');
  });
});

it('keeps sending lots until the tree is cut to nothing, without clearing its stump', async () => {
  await fixture(async (tx, featureId, t) => {
    const economy = { worldId, villageId, through: t };
    const worksiteId = await createWorksite(tx, economy, {
      commandId: randomUUID(),
      mode: 'cut',
      workerCap: 2,
      featureIds: [featureId],
    });
    await admitWorksites(tx, economy, village);
    for (let i = 0; i < 5; i++) {
      const lot = await current(tx, worksiteId);
      expect(lot).toBeDefined();
      await completeStoneExtractionAt(tx, worldId, villageId, lot!.id, lot!.completesAt);
      await admitWorksites(tx, { ...economy, through: lot!.completesAt }, village);
    }
    expect(await current(tx, worksiteId)).toBeUndefined();
    const site = await tx
      .selectFrom('extractionWorksites')
      .selectAll()
      .where('id', '=', worksiteId)
      .executeTakeFirstOrThrow();
    expect(site.status).toBe('completed');
    expect(Number(site.deliveredAmount)).toBe(500);
    const wood = await tx
      .selectFrom('woodlandDeposits')
      .selectAll()
      .where('featureId', '=', featureId)
      .executeTakeFirstOrThrow();
    expect(wood.cleared).toBe(false);
    expect(Number(wood.remainingAmount)).toBe(0);
  });
});

it('honors a pause before relaunch while delivering its committed lot', async () => {
  await fixture(async (tx, featureId, t) => {
    const economy = { worldId, villageId, through: t };
    const id = await createWorksite(tx, economy, {
      commandId: randomUUID(),
      mode: 'cut',
      workerCap: 2,
      featureIds: [featureId],
    });
    await admitWorksites(tx, economy, village);
    const first = await current(tx, id);
    expect(first).toBeDefined();
    await changeWorksite(tx, economy, id, { commandId: randomUUID(), action: 'pause' });
    await completeStoneExtractionAt(tx, worldId, villageId, first!.id, first!.completesAt);
    await admitWorksites(tx, { ...economy, through: first!.completesAt }, village);
    expect(await current(tx, id)).toBeUndefined();
    expect(
      await tx
        .selectFrom('extractionWorksites')
        .select(['status', 'deliveredAmount'])
        .where('id', '=', id)
        .executeTakeFirstOrThrow(),
    ).toMatchObject({ status: 'paused', deliveredAmount: '100' });
  });
});

it('delivers the lot of a stopped clearing but removes no stump after it', async () => {
  await fixture(async (tx, featureId, t) => {
    await cutTo(tx, featureId, 100, t);
    const economy = { worldId, villageId, through: t };
    const id = await createWorksite(tx, economy, {
      commandId: randomUUID(),
      mode: 'clear',
      workerCap: 2,
      featureIds: [featureId],
    });
    await admitWorksites(tx, economy, village);
    const lot = await current(tx, id);
    await changeWorksite(tx, economy, id, { commandId: randomUUID(), action: 'stop' });
    await completeStoneExtractionAt(tx, worldId, villageId, lot!.id, lot!.completesAt);
    await admitWorksites(tx, { ...economy, through: lot!.completesAt }, village);
    expect(await current(tx, id)).toBeUndefined();
    const wood = await tx
      .selectFrom('woodlandDeposits')
      .select(['cleared', 'remainingAmount'])
      .where('featureId', '=', featureId)
      .executeTakeFirstOrThrow();
    // The stump stands: the case stays occupied until a clearing removes it.
    expect(wood).toEqual({ cleared: false, remainingAmount: '0' });
    expect(
      await tx.selectFrom('worldCellOccupancies').select('featureId').where('featureId', '=', featureId).execute(),
    ).toHaveLength(1);
    expect(
      (await tx.selectFrom('extractionWorksites').select('status').where('id', '=', id).executeTakeFirstOrThrow())
        .status,
    ).toBe('stopped');
  });
});

it('previews exclusions and starts only valid targets with an idempotent command', async () => {
  await fixture(async (tx, featureId, t) => {
    const source = {
      transaction: () => ({ execute: <T>(run: (transaction: Transaction<Database>) => Promise<T>) => run(tx) }),
    } as unknown as typeof db;
    const missing = randomUUID();
    const order = { commandId: randomUUID(), mode: 'cut' as const, workerCap: 2, featureIds: [featureId, missing] };
    const preview = await prepareWorksiteSelection(
      tx,
      await ownedVillage(tx, DEVELOPMENT_IDS.account, 'aube', villageId),
      { worldId, villageId, through: t },
      order,
    );
    expect(preview.included.map((item) => item.featureId)).toEqual([featureId]);
    expect(preview.excluded).toEqual([{ featureId: missing, reason: 'not-found' }]);
    const first = await startVillageWorksite(source, DEVELOPMENT_IDS.account, 'aube', villageId, order);
    expect(first.worksite.targets.map((target) => target.featureId)).toEqual([featureId]);
    expect(first.worksite.activeExtraction?.workerCount).toBe(2);
    await changeWorksite(tx, { worldId, villageId, through: t }, first.worksite.id, {
      commandId: randomUUID(),
      action: 'set-cap',
      workerCap: 3,
    });
    const repeat = await startVillageWorksite(source, DEVELOPMENT_IDS.account, 'aube', villageId, order);
    expect(repeat.worksite.id).toBe(first.worksite.id);
    expect(repeat.worksite.workerCap).toBe(3);
  });
});

it('finishes a stone deposit with a shorter final lot and no extra reservation', async () => {
  await fixture(async (tx, _woodId, t) => {
    const featureId = randomUUID();
    await tx
      .insertInto('worldFeatures')
      .values({ id: featureId, worldId, featureTypeCode: 'stone_outcrop', state: 'available', variantSeed: 2 })
      .execute();
    await tx
      .insertInto('stoneDeposits')
      .values({
        worldId,
        featureId,
        cellX: 1025,
        cellY: 514,
        initialAmount: 150,
        remainingAmount: 150,
        reservedAmount: 0,
        revision: 1,
        updatedAt: t,
      })
      .execute();
    await tx
      .insertInto('worldCellOccupancies')
      .values({ worldId, featureId, cellX: 1025, cellY: 514, buildingId: null, role: 'body' })
      .execute();
    const economy = { worldId, villageId, through: t };
    const id = await createWorksite(tx, economy, {
      commandId: randomUUID(),
      mode: 'extract',
      workerCap: 2,
      featureIds: [featureId],
    });
    await admitWorksites(tx, economy, village);
    const first = (await current(tx, id))!;
    expect(Number(first.reservedAmount)).toBe(100);
    await completeStoneExtractionAt(tx, worldId, villageId, first.id, first.completesAt);
    await admitWorksites(tx, { ...economy, through: first.completesAt }, village);
    const second = (await current(tx, id))!;
    expect(Number(second.reservedAmount)).toBe(50);
    expect(second.completesAt.getTime() - second.startedAt.getTime()).toBe(150_000 + 2 * second.transportMs);
    await completeStoneExtractionAt(tx, worldId, villageId, second.id, second.completesAt);
    await admitWorksites(tx, { ...economy, through: second.completesAt }, village);
    expect(await current(tx, id)).toBeUndefined();
    expect(
      await tx
        .selectFrom('extractionWorksites')
        .select(['status', 'deliveredAmount'])
        .where('id', '=', id)
        .executeTakeFirstOrThrow(),
    ).toMatchObject({ status: 'completed', deliveredAmount: '150' });
  });
});

it('wakes a waiting site on a durable task without a browser and ignores an obsolete wake', async () => {
  await fixture(async (tx, featureId, t) => {
    await tx
      .updateTable('populationCohorts')
      .set({ activity: 'resting', energy: 0, energyProgress: 0, restingSince: t })
      .where('worldId', '=', worldId)
      .where('villageId', '=', villageId)
      .execute();
    const economy = { worldId, villageId, through: t };
    const id = await createWorksite(tx, economy, {
      commandId: randomUUID(),
      mode: 'cut',
      workerCap: 2,
      featureIds: [featureId],
    });
    await admitWorksites(tx, economy, village);
    const obsolete = await tx
      .selectFrom('scheduledTasks')
      .selectAll()
      .where('taskType', '=', 'deposit.worksite.wake')
      .orderBy('createdAt', 'desc')
      .executeTakeFirstOrThrow();
    expect(
      (await tx.selectFrom('extractionWorksites').select('waitReason').where('id', '=', id).executeTakeFirstOrThrow())
        .waitReason,
    ).toBe('workers-resting');
    await changeWorksite(tx, economy, id, { commandId: randomUUID(), action: 'pause' });
    await wakeExtractionWorksite(tx, obsolete);
    expect(await current(tx, id)).toBeUndefined();
    await changeWorksite(tx, economy, id, { commandId: randomUUID(), action: 'resume' });
    await admitWorksites(tx, economy, village);
    const wake = await tx
      .selectFrom('scheduledTasks')
      .selectAll()
      .where('taskType', '=', 'deposit.worksite.wake')
      .where('id', '!=', obsolete.id)
      .orderBy('createdAt', 'desc')
      .executeTakeFirstOrThrow();
    await tx
      .updateTable('populationCohorts')
      .set({ activity: 'idle', energy: 10, energyProgress: 0, restingSince: null, restBuildingId: null })
      .where('worldId', '=', worldId)
      .where('villageId', '=', villageId)
      .execute();
    await wakeExtractionWorksite(tx, wake);
    expect(await current(tx, id)).toBeDefined();
  });
});

it('rests only the returning exhausted team and sends an available relief team', async () => {
  await fixture(async (tx, featureId, t) => {
    const firstCohort = await tx
      .selectFrom('populationCohorts')
      .select('id')
      .where('worldId', '=', worldId)
      .where('villageId', '=', villageId)
      .orderBy('id')
      .executeTakeFirstOrThrow();
    await tx
      .updateTable('populationCohorts')
      .set({ memberCount: 1, energy: 0, energyProgress: 20_000_000 })
      .where('id', '=', firstCohort.id)
      .execute();
    const reliefId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    await tx
      .insertInto('populationCohorts')
      .values({
        id: reliefId,
        worldId,
        villageId,
        originVillageId: villageId,
        memberCount: 1,
        activity: 'idle',
        energy: 10,
        energyProgress: 0,
        energyUpdatedAt: t,
        restingSince: null,
        foodUsedSinceRest: 0,
        harvestId: null,
        extractionId: null,
      })
      .execute();
    const economy = { worldId, villageId, through: t };
    const id = await createWorksite(tx, economy, {
      commandId: randomUUID(),
      mode: 'cut',
      workerCap: 1,
      featureIds: [featureId],
    });
    await admitWorksites(tx, economy, village);
    const first = (await current(tx, id))!;
    expect(
      (
        await tx
          .selectFrom('populationCohorts')
          .select('extractionId')
          .where('id', '=', firstCohort.id)
          .executeTakeFirstOrThrow()
      ).extractionId,
    ).toBe(first.id);
    await completeStoneExtractionAt(tx, worldId, villageId, first.id, first.completesAt);
    expect(
      (
        await tx
          .selectFrom('populationCohorts')
          .select('activity')
          .where('id', '=', firstCohort.id)
          .executeTakeFirstOrThrow()
      ).activity,
    ).toBe('resting');
    // The relief may have joined another idle cohort with the same energy
    // point (cohort merge): an available inhabitant with energy remains.
    expect(
      await tx
        .selectFrom('populationCohorts')
        .select('id')
        .where('worldId', '=', worldId)
        .where('villageId', '=', villageId)
        .where('activity', '=', 'idle')
        .where('energy', '>', 0)
        .where('extractionId', 'is', null)
        .execute(),
    ).not.toHaveLength(0);
    await admitWorksites(tx, { ...economy, through: first.completesAt }, village);
    const second = (await current(tx, id))!;
    const relief = await tx
      .selectFrom('populationCohorts')
      .select('id')
      .where('worldId', '=', worldId)
      .where('villageId', '=', villageId)
      .where('extractionId', '=', second.id)
      .execute();
    expect(relief.length).toBeGreaterThan(0);
    expect(relief.every((cohort) => cohort.id !== firstCohort.id)).toBe(true);
  });
});

it('concentrates a woodland crew on the nearest bosquet before starting the next', async () => {
  await fixture(async (tx, nearId, t) => {
    const farId = randomUUID();
    await tx
      .insertInto('worldFeatures')
      .values({ id: farId, worldId, featureTypeCode: 'woodland', state: 'available', variantSeed: 3 })
      .execute();
    await tx
      .insertInto('woodlandDeposits')
      .values({
        worldId,
        featureId: farId,
        cellX: 1026,
        cellY: 514,
        initialAmount: 500,
        remainingAmount: 500,
        reservedAmount: 0,
        revision: 1,
        updatedAt: t,
        regrowthUpdatedAt: t,
      })
      .execute();
    await tx
      .insertInto('worldCellOccupancies')
      .values({ worldId, featureId: farId, cellX: 1026, cellY: 514, buildingId: null, role: 'body' })
      .execute();
    const economy = { worldId, villageId, through: t };
    const id = await createWorksite(tx, economy, {
      commandId: randomUUID(),
      mode: 'cut',
      workerCap: 2,
      featureIds: [farId, nearId],
    });
    await admitWorksites(tx, economy, village);
    // The nearest tree goes down in five lots before the crew moves on.
    for (let i = 0; i < 5; i++) {
      const lot = (await current(tx, id))!;
      expect(lot.featureId).toBe(nearId);
      await completeStoneExtractionAt(tx, worldId, villageId, lot.id, lot.completesAt);
      await admitWorksites(tx, { ...economy, through: lot.completesAt }, village);
    }
    expect((await current(tx, id))?.featureId).toBe(farId);
  });
});

describe('HTTP worksite contract', () => {
  const featureId = randomUUID();
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  // Boot/cleanup have their own hook deadlines. The command sequence below
  // keeps its existing 40 s limit, even with persistent CPU workers at startup.
  beforeAll(async () => {
    const t = new Date();
    await db
      .insertInto('worldFeatures')
      .values({ id: featureId, worldId, featureTypeCode: 'woodland', state: 'available', variantSeed: 4 })
      .execute();
    await db
      .insertInto('woodlandDeposits')
      .values({
        worldId,
        featureId,
        cellX: 1023,
        cellY: 514,
        initialAmount: 500,
        remainingAmount: 500,
        reservedAmount: 0,
        revision: 1,
        updatedAt: t,
        regrowthUpdatedAt: t,
      })
      .execute();
    await db
      .insertInto('worldCellOccupancies')
      .values({ worldId, featureId, cellX: 1023, cellY: 514, buildingId: null, role: 'body' })
      .execute();
    app = await buildApp(
      {
        databaseUrl: url,
        host: '127.0.0.1',
        port: 0,
        isProduction: false,
        cookieName: 'test_session',
        sessionTtlDays: 1,
        constructionDurationOverrideMs: 0,
        scheduledTaskPollIntervalMs: 250,
      },
      db,
    );
  }, 60000);
  afterAll(async () => {
    await app?.close();
    await resetE2eState(url);
    await db.transaction().execute(async (tx) => {
      await tx
        .deleteFrom('worldCellOccupancies')
        .where('worldId', '=', worldId)
        .where('featureId', '=', featureId)
        .execute();
      await tx
        .deleteFrom('woodlandDeposits')
        .where('worldId', '=', worldId)
        .where('featureId', '=', featureId)
        .execute();
      await tx.deleteFrom('worldFeatures').where('worldId', '=', worldId).where('id', '=', featureId).execute();
    });
  }, 60000);
  it('serves the worksite change command through the JSON contract', async () => {
    if (!app) throw Error('HTTP fixture did not start');
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'player@arbestra.local', password: 'arbestra' },
    });
    expect(login.statusCode).toBe(200);
    const cookies = { test_session: login.cookies[0]!.value };
    const base = `/api/worlds/aube/villages/${villageId}/worksites`;
    // Worksites start through exploitation orders; this fixture creates one directly.
    const order = { commandId: randomUUID(), mode: 'cut' as const, workerCap: 2, featureIds: [featureId] };
    const started = await startVillageWorksite(db, DEVELOPMENT_IDS.account, 'aube', villageId, order);
    const siteId = started.worksite.id;
    const v2 = { 'x-arbestra-protocol': '2', 'x-arbestra-generation': '1' };
    const status = async () =>
      (await db.selectFrom('extractionWorksites').select('status').where('id', '=', siteId).executeTakeFirstOrThrow())
        .status;
    // A request without the protocol header is told to reload; nothing changes.
    const refused = await app.inject({
      method: 'POST',
      url: `${base}/${siteId}`,
      cookies,
      payload: { commandId: randomUUID(), action: 'pause' },
    });
    expect(refused.statusCode, refused.body).toBe(426);
    expect(await status()).not.toBe('paused');
    // The V2 answer is the confirmation and its effects, not a village state.
    const paused = await app.inject({
      method: 'POST',
      url: `${base}/${siteId}`,
      cookies,
      headers: v2,
      payload: { commandId: randomUUID(), action: 'pause' },
    });
    expect(paused.statusCode, paused.body).toBe(200);
    expect(villageCommandConfirmationV2IsValid(paused.json())).toBe(true);
    expect(await status()).toBe('paused');
    const commandId = randomUUID();
    const resumed = await app.inject({
      method: 'POST',
      url: `${base}/${siteId}`,
      cookies,
      headers: v2,
      payload: { commandId, action: 'resume' },
    });
    expect(resumed.statusCode, resumed.body).toBe(200);
    const confirmation = resumed.json();
    expect(villageCommandConfirmationV2IsValid(confirmation)).toBe(true);
    expect(confirmation).toMatchObject({ commandId, status: 'applied' });
    expect(JSON.stringify(confirmation.effects)).toContain(siteId);
    expect(
      (await db.selectFrom('extractionWorksites').select('status').where('id', '=', siteId).executeTakeFirstOrThrow())
        .status,
    ).not.toBe('paused');
  }, 40000);
});

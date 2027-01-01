import { fileURLToPath } from 'node:url';

import { sql } from 'kysely';

import { latestReleaseId } from '@arbestra/contracts';

import { createDatabase } from './connection.js';
import { DEVELOPMENT_CELLS, DEVELOPMENT_IDS, seedDevelopmentData } from './seed.js';
import { testDatabaseUrl } from './test-environment.js';

export async function resetE2eState(databaseUrl = testDatabaseUrl()): Promise<void> {
  testDatabaseUrl({ TEST_DATABASE_URL: databaseUrl });
  const db = createDatabase(databaseUrl);
  try {
    // The release notes dialog (081) must not cover the e2e pages: the seeded player has seen the latest version.
    await db
      .updateTable('accounts')
      .set({ lastSeenRelease: latestReleaseId() })
      .where('id', '=', DEVELOPMENT_IDS.account)
      .execute();
    const generatedWorld = await db
      .selectFrom('worlds')
      .select('id')
      .where('id', '=', DEVELOPMENT_IDS.world)
      .where('generationStatus', '=', 'ready')
      .executeTakeFirst();
    if (!generatedWorld) {
      await db.transaction().execute(async (transaction) => {
        await transaction.deleteFrom('sessions').execute();
        await transaction.deleteFrom('scheduledTasks').execute();
        await transaction.deleteFrom('worlds').execute();
      });
      await seedDevelopmentData(databaseUrl);
      return;
    }

    // Terrain, clearings and generated features are immutable fixtures. Keeping
    // them makes each integration-test reset cheap instead of regenerating the
    // full 2048 × 1024 world.
    await db.transaction().execute(async (transaction) => {
      await transaction.deleteFrom('sessions').execute();
      await transaction.deleteFrom('scheduledTasks').execute();
      // Desire lines (085) belong to the ground, not to a village: a test world starts without any.
      await transaction.deleteFrom('worldDesireEdges').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('worldDesireMissions').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('worldDesireState').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('villageEconomyCatchups').execute();
      // Receipts of the intent workflows reach every snapshot of the village (079).
      await transaction.deleteFrom('harvestSubmissions').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('expeditionSubmissions').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('infrastructureReceipts').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('villageInfrastructure').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('roadCellReceipts').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('roadAccessoryReceipts').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('roadAccessories').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('roadCells').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('worldFactorySettings').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('populationCommandReceipts').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('hudWorkforceReceipts').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('villageAccomplishments').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('populationCohorts').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('tradeOffers').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('tradeReceipts').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction
        .updateTable('villagePopulations')
        .set({ nextArrivalAt: null, growthStartedAt: sql`statement_timestamp()` })
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .execute();
      await transaction.deleteFrom('processingOrders').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('marketExchanges').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('processingCommandReceipts').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction
        .updateTable('villages')
        .set({ economyActivatedAt: sql`statement_timestamp()` })
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .execute();
      await transaction
        .updateTable('villageResources')
        .set({ amount: 0 })
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .where('resourceCode', 'in', ['timber', 'cut-stone', 'rings'])
        .execute();
      await transaction.deleteFrom('sciencePlaces').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('scienceActivities').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('playerScience').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('gardenHarvests').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('depositExtractions').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      // Felled trees stand again, and their cases hold all their wood.
      await transaction.deleteFrom('woodlandTrees').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction
        .updateTable('woodlandDeposits')
        .set({
          remainingAmount: sql.ref('initialAmount'),
          reservedAmount: 0,
          cutAmount: 0,
          revision: sql`revision + 1`,
          updatedAt: sql`transaction_timestamp()`,
        })
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .where(sql<boolean>`remaining_amount <> initial_amount or reserved_amount <> 0 or cut_amount <> 0`)
        .execute();
      await transaction.deleteFrom('extractionWorksites').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('extractionPools').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('woodDroppedRequests').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('exploitationOrders').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('buildingCommandReceipts').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction.deleteFrom('buildingHiddenSupplies').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
      await transaction
        .deleteFrom('buildings')
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .where('id', '!=', DEVELOPMENT_IDS.townHall)
        .execute();
      await transaction
        .updateTable('buildings')
        .set({
          level: 1,
          targetLevel: null,
          status: 'completed',
          constructionStartedAt: null,
          visualLayout: null,
          quarterTurns: 0,
          constructionCompletesAt: null,
          completedAt: sql`transaction_timestamp()`,
        })
        .where('id', '=', DEVELOPMENT_IDS.townHall)
        .execute();
      await transaction
        .deleteFrom('worldCellOccupancies')
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .where('buildingId', '=', DEVELOPMENT_IDS.townHall)
        .execute();
      await transaction
        .insertInto('worldCellOccupancies')
        .values({
          worldId: DEVELOPMENT_IDS.world,
          ...DEVELOPMENT_CELLS.townHall,
          buildingId: DEVELOPMENT_IDS.townHall,
          featureId: null,
          role: 'anchor',
        })
        .execute();
      await transaction
        .updateTable('villageResources')
        .set({ amount: 2000 })
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .where('villageId', '=', DEVELOPMENT_IDS.village)
        .where('resourceCode', '=', 'wood')
        .execute();
      await transaction
        .updateTable('villageResources')
        .set({ amount: 50 })
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .where('villageId', '=', DEVELOPMENT_IDS.village)
        .where('resourceCode', '=', 'carrot')
        .execute();
      await transaction
        .insertInto('villageResources')
        .values({
          worldId: DEVELOPMENT_IDS.world,
          villageId: DEVELOPMENT_IDS.village,
          resourceCode: 'stone',
          amount: 0,
        })
        .onConflict((conflict) => conflict.columns(['worldId', 'villageId', 'resourceCode']).doUpdateSet({ amount: 0 }))
        .execute();
      // Only rows a test changed: each rewritten row is republished to its
      // spatial scope, and this fixture world spans about 1900 of them.
      await transaction
        .updateTable('stoneDeposits')
        .set({
          remainingAmount: sql.ref('initialAmount'),
          reservedAmount: 0,
          revision: 1,
          updatedAt: sql`transaction_timestamp()`,
        })
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .where(sql<boolean>`remaining_amount <> initial_amount or reserved_amount <> 0 or revision <> 1`)
        .execute();
      await transaction
        .updateTable('worldFeatures')
        .set({ state: 'available', updatedAt: sql`transaction_timestamp()` })
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .where('featureTypeCode', '=', 'stone_outcrop')
        .where('state', '<>', 'available')
        .execute();
      const deposits = await transaction
        .selectFrom('stoneDeposits')
        .select(['featureId', 'cellX', 'cellY'])
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .execute();
      if (deposits.length > 0)
        await transaction
          .insertInto('worldCellOccupancies')
          .values(
            deposits.map((deposit) => ({
              worldId: DEVELOPMENT_IDS.world,
              cellX: deposit.cellX,
              cellY: deposit.cellY,
              buildingId: null,
              featureId: deposit.featureId,
              role: 'body',
              pendingExpansionId: null,
            })),
          )
          .onConflict((conflict) => conflict.columns(['worldId', 'cellX', 'cellY']).doNothing())
          .execute();
      await transaction
        .updateTable('villageResourceFlows')
        .set({
          baseRatePerHour: 0,
          remainder: 0,
          productionUpdatedAt: sql`transaction_timestamp()`,
        })
        .where('worldId', '=', DEVELOPMENT_IDS.world)
        .where('villageId', '=', DEVELOPMENT_IDS.village)
        .where('resourceCode', '=', 'wood')
        .execute();
      await transaction
        .insertInto('populationCohorts')
        .values({
          worldId: DEVELOPMENT_IDS.world,
          villageId: DEVELOPMENT_IDS.village,
          originVillageId: DEVELOPMENT_IDS.village,
          memberCount: 15,
          activity: 'idle',
          energy: 10,
          energyProgress: 0,
          energyUpdatedAt: sql`transaction_timestamp()`,
          restingSince: null,
          foodUsedSinceRest: 0,
          harvestId: null,
          extractionId: null,
        })
        .execute();
      await transaction
        .insertInto('buildingHiddenSupplies')
        .values({
          worldId: DEVELOPMENT_IDS.world,
          villageId: DEVELOPMENT_IDS.village,
          buildingId: DEVELOPMENT_IDS.townHall,
          resourceCode: 'carrot',
          amount: 2000,
          claimedAt: null,
        })
        .execute();
      // Public streams exist from world creation (055/057) but are only
      // touched by later writes; restore them if a suite removed them.
      await sql`insert into game_sync_streams(world_id,stream_kind,scope_key) values
        (${DEVELOPMENT_IDS.world},'manifest',${DEVELOPMENT_IDS.world}),(${DEVELOPMENT_IDS.world},'offers','all'),
        (${DEVELOPMENT_IDS.world},'traffic',${DEVELOPMENT_IDS.world}) on conflict do nothing`.execute(transaction);
      // The desire chunks (086) are created with the world, like the traffic stream.
      await sql`insert into game_sync_streams(world_id,stream_kind,scope_key)
        select w.id,'desire',x::text||','||y::text from worlds w
          cross join lateral generate_series(0,(w.width_cells-1)/w.chunk_size) x
          cross join lateral generate_series(0,(w.height_cells-1)/w.chunk_size) y
        where w.id=${DEVELOPMENT_IDS.world} order by 3 on conflict do nothing`.execute(transaction);
    });
  } finally {
    await db.destroy();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await resetE2eState();
  console.info('E2E state reset.');
}

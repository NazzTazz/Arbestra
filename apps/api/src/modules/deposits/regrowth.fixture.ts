import { randomUUID } from 'node:crypto';
import { caseWood, WOOD_PER_TREE, type QueueDesignation, type WoodMode } from '@arbestra/contracts';
import { sql, type Kysely, type Transaction } from 'kysely';
import { expect } from 'vitest';
import type { Database } from '../../database/schema.js';
import { DEVELOPMENT_IDS } from '../../database/seed.js';
import { beginVillageEconomy } from '../villages/reconcile-economy.js';
import { readStoneDeposit } from './stone-extractions.js';
import { readWoodlandTrees } from './woodland.js';
import { admitWorksites, createWorksite } from './worksites.js';

/** Shared by the tests of rot and regrowth (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md
 * §9): groves beside the development village of the test world, at a chosen instant. */
type Tx = Transaction<Database>;
export const worldId = DEVELOPMENT_IDS.world,
  villageId = DEVELOPMENT_IDS.village;
export const HOUR = 3_600_000;
export const later = (t: Date, ms: number) => new Date(t.getTime() + ms);
/** Two cells from the town hall (1024, 512). */
export const cell = { cellX: 1024, cellY: 514 };
export const space = { widthCells: 2048, heightCells: 1024, anchorCellX: 1024, anchorCellY: 512 };

/** A tree already touched: its trunk, and when its last lot ended. */
export interface TouchedTree {
  left: number;
  workedAt: Date;
  generation?: number;
}
/** A case of `trees` trees, some touched; its stored wood is the sum of its trees. */
export async function grove(
  tx: Tx,
  t: Date,
  trees: number,
  touched: Record<number, TouchedTree> = {},
  at: { cellX: number; cellY: number } = cell,
) {
  const id = randomUUID(),
    rows = Object.entries(touched);
  const remainingAmount = rows.reduce((sum, [, tree]) => sum + tree.left, 0) + WOOD_PER_TREE * (trees - rows.length);
  await tx
    .insertInto('worldFeatures')
    .values({ id, worldId, featureTypeCode: 'woodland', state: 'available', variantSeed: 4 })
    .execute();
  await tx
    .insertInto('woodlandDeposits')
    .values({
      worldId,
      featureId: id,
      ...at,
      initialAmount: WOOD_PER_TREE * trees,
      remainingAmount,
      reservedAmount: 0,
      cutAmount: WOOD_PER_TREE * trees - remainingAmount,
      revision: 1,
      updatedAt: t,
      regrowthUpdatedAt: t,
    })
    .execute();
  if (rows.length)
    await tx
      .insertInto('woodlandTrees')
      .values(
        rows.map(([treeIndex, tree]) => ({
          worldId,
          featureId: id,
          treeIndex: Number(treeIndex),
          remainingAmount: tree.left,
          felledAt: tree.workedAt,
          workedAt: tree.workedAt,
          updatedAt: tree.workedAt,
          generation: tree.generation ?? 0,
        })),
      )
      .execute();
  await tx
    .insertInto('worldCellOccupancies')
    .values({ worldId, ...at, featureId: id, buildingId: null, role: 'body' })
    .execute();
  return id;
}
/** Removes a committed grove. */
export async function dropGrove(db: Kysely<Database>, id: string) {
  await db.deleteFrom('woodDroppedRequests').where('featureId', '=', id).execute();
  await db.deleteFrom('depositExtractions').where('featureId', '=', id).execute();
  await db.deleteFrom('worldCellOccupancies').where('featureId', '=', id).execute();
  await db.deleteFrom('woodlandDeposits').where('featureId', '=', id).execute();
  await db.deleteFrom('worldFeatures').where('id', '=', id).execute();
}

export const team = (tx: Tx, village: string, t: Date, memberCount = 10) =>
  tx
    .insertInto('populationCohorts')
    .values({
      worldId,
      villageId: village,
      originVillageId: village,
      memberCount,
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

/** Another village of the same world, its town hall beside the first one's. */
export async function neighbour(tx: Tx, t: Date, cellX = 1025) {
  const account = randomUUID(),
    id = randomUUID();
  await tx
    .insertInto('accounts')
    .values({ id: account, email: `${account}@regrowth.test`, passwordHash: 'unused' })
    .execute();
  await tx.insertInto('worldMemberships').values({ worldId, accountId: account, playerName: 'Regrowth' }).execute();
  await tx
    .insertInto('villages')
    .values({
      id,
      worldId,
      ownerAccountId: account,
      name: 'Regrowth',
      anchorCellX: cellX,
      anchorCellY: 512,
      economyActivatedAt: t,
    })
    .execute();
  await tx.insertInto('villageResources').values({ worldId, villageId: id, resourceCode: 'wood', amount: 0 }).execute();
  const hall = await tx
    .insertInto('buildings')
    .values({
      worldId,
      villageId: id,
      buildingType: 'town-hall',
      level: 1,
      targetLevel: null,
      status: 'completed',
      constructionStartedAt: null,
      constructionCompletesAt: null,
      completedAt: t,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await tx
    .insertInto('worldCellOccupancies')
    .values({ worldId, cellX, cellY: 512, buildingId: hall.id, featureId: null, role: 'anchor' })
    .execute();
  await team(tx, id, t);
  return { account, id };
}

/** The economy of a village at `at`: its due lots debited, its bound set. */
export const economyAt = (tx: Tx, village: string, at: Date, featureId?: string) =>
  beginVillageEconomy(tx, worldId, village, featureId, [], [], false, [village], at);
/** A wake of the village at `at`: its due lots, then its departures. */
export async function wake(tx: Tx, village: string, at: Date) {
  const economy = await economyAt(tx, village, at);
  await admitWorksites(tx, economy, space);
}

export const stock = async (tx: Tx | Kysely<Database>, village: string = villageId) =>
  Number(
    (
      await tx
        .selectFrom('villageResources')
        .select('amount')
        .where('worldId', '=', worldId)
        .where('villageId', '=', village)
        .where('resourceCode', '=', 'wood')
        .executeTakeFirstOrThrow()
    ).amount,
  );
export const tree = (tx: Tx | Kysely<Database>, featureId: string, treeIndex: number) =>
  tx
    .selectFrom('woodlandTrees')
    .selectAll()
    .where('worldId', '=', worldId)
    .where('featureId', '=', featureId)
    .where('treeIndex', '=', treeIndex)
    .executeTakeFirst();
/** The lots under way on a case, of one village or of all. */
export async function underWay(tx: Tx | Kysely<Database>, featureId: string, village?: string) {
  let query = tx
    .selectFrom('depositExtractions')
    .selectAll()
    .where('featureId', '=', featureId)
    .where('status', '=', 'in-progress');
  if (village) query = query.where('villageId', '=', village);
  return query.orderBy('completesAt').execute();
}
export const target = (tx: Tx | Kysely<Database>, worksiteId: string) =>
  tx
    .selectFrom('extractionWorksiteTargets')
    .select(['status', 'reason', 'treeIndices', 'clearTreeIndices', 'designations'])
    .where('worksiteId', '=', worksiteId)
    .executeTakeFirstOrThrow();
export const drops = (tx: Tx | Kysely<Database>, featureId: string) =>
  tx
    .selectFrom('woodDroppedRequests')
    .select(['villageId', 'treeIndices', 'gesture', 'reason', 'commandId', 'droppedAt'])
    .where('worldId', '=', worldId)
    .where('featureId', '=', featureId)
    .orderBy('gesture')
    .orderBy('reason')
    .orderBy('treeIndices')
    .execute();

/** A worksite on one case, its order given at `at`. */
export const order = (tx: Tx, village: string, at: Date, mode: WoodMode, featureId: string, treeIndices?: number[]) =>
  createWorksite(
    tx,
    { worldId, villageId: village, through: at },
    {
      commandId: randomUUID(),
      mode,
      workerCap: 10,
      featureIds: [featureId],
      ...(treeIndices ? { woodTrees: [{ featureId, treeIndices }] } : {}),
    },
  );
/** Rewrites the shares of an order, as another version of the code left them. */
export const rewriteShares = (tx: Tx, worksiteId: string, shares: QueueDesignation[] | null) =>
  tx
    .updateTable('extractionWorksiteTargets')
    .set({ designations: shares && JSON.stringify(shares) })
    .where('worksiteId', '=', worksiteId)
    .execute();

/** The invariant of every step: the stored case is the sum of its stored trees,
 * and what readers see at `at` is what the shared function gives, never negative.
 * Returns the case as they see it. */
export async function balanced(tx: Tx, featureId: string, at: Date) {
  await sql`select set_config('arbestra.economy_through', ${at.toISOString()}, true)`.execute(tx);
  const deposit = await tx
      .selectFrom('woodlandDeposits')
      .selectAll()
      .where('featureId', '=', featureId)
      .executeTakeFirstOrThrow(),
    rows = await tx
      .selectFrom('woodlandTrees')
      .select(['remainingAmount', 'reservedAmount'])
      .where('featureId', '=', featureId)
      .execute(),
    { all, records } = await readWoodlandTrees(tx, worldId, featureId, null, at);
  expect({ remaining: Number(deposit.remainingAmount), reserved: Number(deposit.reservedAmount) }).toEqual({
    remaining: rows.reduce((sum, row) => sum + row.remainingAmount, 0) + WOOD_PER_TREE * (all.length - rows.length),
    reserved: rows.reduce((sum, row) => sum + row.reservedAmount, 0),
  });
  const read = await readStoneDeposit(tx, worldId, featureId);
  expect({
    remaining: read.remainingAmount,
    reserved: read.reservedAmount,
    available: read.availableAmount,
  }).toEqual(
    caseWood(
      { initialAmount: Number(deposit.initialAmount), cleared: deposit.cleared, trees: [...records.values()] },
      at.getTime(),
    ),
  );
  return read;
}

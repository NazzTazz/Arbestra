import { sql, type Expression, type SqlBool, type Transaction } from 'kysely';

import type { Database } from '../../database/schema.js';
import type { ScheduledTask } from '../../jobs/scheduled-tasks.js';
import { beginVillageEconomy } from './reconcile-economy.js';

/**
 * A command or another notification of the village often settles a completion
 * before its own notification is taken: one reconciliation applies everything
 * due. Such a notification is acknowledged on this reading alone, without the
 * village lock. It is safe outside the lock: a settled completion never comes
 * back, one still being settled reads as due and waits for the village, and a
 * later deadline has its own notification.
 */
const dueNow = (pending: Expression<SqlBool>, deadline: Expression<Date | null>) =>
  sql<boolean>`${pending} and coalesce(${deadline}<=statement_timestamp(),false)`.as('due');

export async function wakeTrade(transaction: Transaction<Database>, task: ScheduledTask): Promise<void> {
  const offer = await transaction
    .selectFrom('tradeOffers')
    .select((eb) => [
      'villageId',
      dueNow(eb.and([eb('status', '=', 'open'), eb('oracleEligible', '=', true)]), eb.ref('oracleAt')),
    ])
    .where('worldId', '=', task.worldId)
    .where('id', '=', task.subjectId)
    .executeTakeFirst();
  const delivery = offer
    ? undefined
    : await transaction
        .selectFrom('tradeDeliveries')
        .select((eb) => ['villageId', dueNow(eb('completedAt', 'is', null), eb.ref('dueAt'))])
        .where('worldId', '=', task.worldId)
        .where('id', '=', task.subjectId)
        .executeTakeFirst();
  const subject = offer ?? delivery;
  if (subject?.due) await beginVillageEconomy(transaction, task.worldId, subject.villageId);
}
import { COMPLETE_GARDEN_HARVEST_TASK } from '../population/garden-harvest.js';
import { COMPLETE_STONE_EXTRACTION_TASK } from '../deposits/stone-extractions.js';
import { WAKE_EXTRACTION_WORKSITE_TASK } from '../deposits/worksites.js';
import { admitVillageWorksites } from './worksite-admission.js';
import { admitScience } from '../science/service.js';
import { POPULATION_ENERGY_TASK, cohortRestEnded, reconcileRestHousing } from '../population/work.js';

export const COMPLETE_CONSTRUCTION_TASK = 'building.complete';
export async function arrivePopulation(transaction: Transaction<Database>, task: ScheduledTask): Promise<void> {
  const village = await transaction
    .selectFrom('villagePopulations')
    .select((eb) => ['villageId', dueNow(eb('nextArrivalAt', 'is not', null), eb.ref('nextArrivalAt'))])
    .where('worldId', '=', task.worldId)
    .where('villageId', '=', task.subjectId)
    .executeTakeFirst();
  if (village?.due) await beginVillageEconomy(transaction, task.worldId, village.villageId);
}
export const COMPLETE_EXPANSION_TASK = 'building-expansion.complete';
export async function deliverMarket(transaction: Transaction<Database>, task: ScheduledTask): Promise<void> {
  const exchange = await transaction
    .selectFrom('marketExchanges')
    .select((eb) => ['villageId', dueNow(eb('completedAt', 'is', null), eb.ref('completesAt'))])
    .where('worldId', '=', task.worldId)
    .where('id', '=', task.subjectId)
    .executeTakeFirst();
  if (exchange?.due) await beginVillageEconomy(transaction, task.worldId, exchange.villageId);
}
export async function completeProcessing(transaction: Transaction<Database>, task: ScheduledTask): Promise<void> {
  const lot = await transaction
    .selectFrom('processingLots')
    .select((eb) => ['villageId', dueNow(eb('completedAt', 'is', null), eb.ref('completesAt'))])
    .where('worldId', '=', task.worldId)
    .where('id', '=', task.subjectId)
    .executeTakeFirst();
  if (lot?.due) await beginVillageEconomy(transaction, task.worldId, lot.villageId);
}
export { COMPLETE_GARDEN_HARVEST_TASK };
export { COMPLETE_STONE_EXTRACTION_TASK };
export { WAKE_EXTRACTION_WORKSITE_TASK };

export async function completeConstruction(transaction: Transaction<Database>, task: ScheduledTask): Promise<void> {
  // A finished building only matters to science for a university, or when the
  // village already contributes to a programme.
  const building = await transaction
    .selectFrom('buildings')
    .select((eb) => [
      'villageId',
      dueNow(eb('status', '=', 'under-construction'), eb.ref('constructionCompletesAt')),
      eb
        .or([
          eb('buildingType', '=', 'university'),
          eb.exists(
            eb
              .selectFrom('scienceContributions')
              .select('programCode')
              .whereRef('scienceContributions.worldId', '=', 'buildings.worldId')
              .whereRef('scienceContributions.villageId', '=', 'buildings.villageId'),
          ),
        ])
        .as('science'),
    ])
    .where('worldId', '=', task.worldId)
    .where('id', '=', task.subjectId)
    .executeTakeFirst();
  if (!building || (!building.due && !building.science)) return;
  const economy = await beginVillageEconomy(transaction, task.worldId, building.villageId);
  if (building.science) await admitScience(transaction, economy);
}

export async function completeExpansion(transaction: Transaction<Database>, task: ScheduledTask): Promise<void> {
  const expansion = await transaction
    .selectFrom('buildingExpansions')
    .select((eb) => ['villageId', dueNow(eb('status', '=', 'under-construction'), eb.ref('completesAt'))])
    .where('worldId', '=', task.worldId)
    .where('id', '=', task.subjectId)
    .executeTakeFirst();
  if (expansion?.due) await beginVillageEconomy(transaction, task.worldId, expansion.villageId);
}

export async function completeGardenHarvest(transaction: Transaction<Database>, task: ScheduledTask): Promise<void> {
  const harvest = await transaction
    .selectFrom('gardenHarvests')
    .select('villageId')
    .where('worldId', '=', task.worldId)
    .where('id', '=', task.subjectId)
    .executeTakeFirst();
  if (harvest) {
    const economy = await beginVillageEconomy(transaction, task.worldId, harvest.villageId);
    await admitVillageWorksites(transaction, economy);
  }
}

export async function completeStoneExtraction(transaction: Transaction<Database>, task: ScheduledTask): Promise<void> {
  const extraction = await transaction
    .selectFrom('depositExtractions')
    .select('villageId')
    .where('worldId', '=', task.worldId)
    .where('id', '=', task.subjectId)
    .executeTakeFirst();
  if (extraction) {
    const economy = await beginVillageEconomy(transaction, task.worldId, extraction.villageId);
    await admitVillageWorksites(transaction, economy);
  }
}

export async function wakeExtractionWorksite(transaction: Transaction<Database>, task: ScheduledTask): Promise<void> {
  if (typeof task.payload.exploitationOrderId === 'string') {
    const order = await transaction
      .selectFrom('exploitationOrders')
      .select('villageId')
      .where('worldId', '=', task.worldId)
      .where('id', '=', task.payload.exploitationOrderId)
      .executeTakeFirst();
    if (order)
      await admitVillageWorksites(transaction, await beginVillageEconomy(transaction, task.worldId, order.villageId));
    return;
  }
  const worksiteId = task.payload.worksiteId;
  const version = task.payload.version;
  if (typeof worksiteId !== 'string' || typeof version !== 'number') return;
  const site = await transaction
    .selectFrom('extractionWorksites')
    .select(['villageId', 'wakeVersion', 'status'])
    .where('worldId', '=', task.worldId)
    .where('id', '=', worksiteId)
    .executeTakeFirst();
  if (!site || site.status !== 'running' || site.wakeVersion !== version) return;
  const economy = await beginVillageEconomy(transaction, task.worldId, site.villageId);
  await admitVillageWorksites(transaction, economy);
}

export { POPULATION_ENERGY_TASK };
/** An inhabitant without work tires or wakes at a time no completion notifies.
 * The deadline runs what a client read used to trigger for it, with no client:
 * economy at H, admissions when a rest ended (inhabitants available again; an
 * exhaustion frees nobody and other admissions keep their own wakes), then the
 * activities and beds at H. Village first, then the economic locks; the
 * successor is scheduled before the scheduler acknowledges this notification,
 * and no other notification is read for update, modified or acknowledged. */
export async function wakePopulationEnergy(transaction: Transaction<Database>, task: ScheduledTask): Promise<void> {
  const village = await transaction
    .selectFrom('villages')
    .select('id')
    .where('worldId', '=', task.worldId)
    .where('id', '=', task.subjectId)
    .executeTakeFirst();
  if (!village) return;
  const economy = await beginVillageEconomy(transaction, task.worldId, village.id);
  if (await cohortRestEnded(transaction, task.worldId, village.id, economy.through)) {
    await admitVillageWorksites(transaction, economy);
    await admitScience(transaction, economy);
  }
  await reconcileRestHousing(transaction, task.worldId, village.id, economy.through, task.id);
}

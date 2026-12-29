import { devTime } from '../operations/dev-timing.js';
import { prepared } from '../../database/prepared.js';
import { advancePopulationGrowth } from '../population/growth.js';
import { reconcileRestHousing } from '../population/work.js';
import { sql, type Transaction } from 'kysely';

import type { Database } from '../../database/schema.js';
import { materializeBuildingBuffer, materializeVillageResource } from './economy.js';
import { completeGardenHarvestAt } from '../population/garden-harvest.js';
import { completeStoneExtractionAt } from '../deposits/stone-extractions.js';
import {
  arriveScienceVisitAt,
  completeScienceAt,
  leaveScienceVisitAt,
  reachScienceStageAt,
} from '../science/service.js';
import { completeProcessingAt } from './processing.js';
import { deliverMarketAt } from './market.js';
import { completeTradeAt } from './trade-economy.js';
import type { ProcessingCommand } from '@arbestra/contracts';
import { isDeepStrictEqual } from 'node:util';
import { HttpError } from '../../errors.js';
import {
  allZones,
  cellZones,
  lockSpatial,
  spatialGrid,
  SPATIAL_WRITE_HALO,
  type SpatialCell,
} from '../worlds/spatial-locks.js';

export interface VillageEconomy {
  worldId: string;
  villageId: string;
  through: Date;
}

export interface ReconciliationBudget {
  maxTransitions: number;
  maxWorkMs: number;
}
export interface ReconciliationProgress {
  complete: boolean;
  transitions: number;
  lastTransitionAt: Date | null;
}
export const COMMAND_CATCHUP_BUDGET: Readonly<ReconciliationBudget> = { maxTransitions: 64, maxWorkMs: 200 };

type DueTransition =
  | { id: string; through: Date; type: 'construction' }
  | { id: string; through: Date; type: 'expansion' }
  | { id: string; through: Date; type: 'harvest' }
  | { id: string; through: Date; type: 'extraction' }
  | { id: string; through: Date; type: 'science' }
  | { id: string; through: Date; type: 'science-visit' }
  | { id: string; through: Date; type: 'science-stage' }
  | { id: string; through: Date; type: 'science-departure' }
  | { id: string; through: Date; type: 'processing' }
  | { id: string; through: Date; type: 'market' }
  | { id: string; through: Date; type: 'trade-offer' }
  | { id: string; through: Date; type: 'trade-delivery' };

/** Workshop commands have no route/terrain decision. Discover due economic
 * predecessors under the village lock before deciding whether their shared
 * spatial/deposit preparation is necessary. No business mutation precedes
 * that decision. The slow closure retains the established lock order and H. */
export async function beginProcessingCommand(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  command: ProcessingCommand,
  budget?: ReconciliationBudget,
): Promise<{ economy: VillageEconomy; reconciled: boolean; replay?: boolean; catchingUp?: boolean }> {
  const village = await tx
    .selectFrom('villages')
    .select(['id', 'economyActivatedAt'])
    .where('worldId', '=', worldId)
    .where('id', '=', villageId)
    .forNoKeyUpdate()
    .executeTakeFirstOrThrow();
  const { through, request } = (
    await sql<{ through: Date; request: unknown | null }>`select statement_timestamp() as through,
    (select request from processing_command_receipts where world_id=${worldId} and village_id=${villageId}
      and command_id=${command.commandId}) as request`.execute(tx)
  ).rows[0]!;
  const economy = { worldId, villageId, through };
  // A concurrent identical request can commit while this command waits for
  // the village. Recheck before any catch-up, not merely before the lock.
  if (request) {
    if (!isDeepStrictEqual(request, command))
      throw new HttpError(409, 'COMMAND_REUSED', 'Identifiant de commande déjà utilisé.');
    return { economy, reconciled: false, replay: true };
  }
  if (command.action === 'pause' || command.action === 'cancel') {
    const due = await tx
      .selectFrom('processingLots')
      .select('id')
      .where('worldId', '=', worldId)
      .where('villageId', '=', villageId)
      .where('orderId', '=', command.orderId)
      .where('completedAt', 'is', null)
      .where('completesAt', '<=', through)
      .executeTakeFirst();
    if (!due) return { economy, reconciled: false };
  } else if (village.economyActivatedAt && !(await readDueVillageTransitions(tx, economy, 1)).length) {
    // Growth can supply eligible workers even without any discrete completion.
    // Materialization/eligibility of existing cohorts remains in startLot.
    await sql`select set_config('arbestra.economy_through',${through.toISOString()},true)`.execute(tx);
    await advancePopulationGrowth(tx, worldId, villageId, through);
    return { economy, reconciled: false };
  }
  const prepared = await beginVillageEconomy(
    tx,
    worldId,
    villageId,
    undefined,
    [],
    [],
    false,
    [villageId],
    undefined,
    budget,
  );
  return { economy: prepared, reconciled: true, ...(prepared.catchup?.complete === false ? { catchingUp: true } : {}) };
}

const byDeadline = (a: DueTransition, b: DueTransition) =>
  a.through.getTime() - b.through.getTime() || a.id.localeCompare(b.id) || a.type.localeCompare(b.type);

/** A single round trip for all due kinds. Keep sorting at JS date precision,
 * exactly like successor insertion below; category order is never event order. */
export async function readDueVillageTransitions(
  transaction: Transaction<Database>,
  economy: VillageEconomy,
  limit?: number,
): Promise<DueTransition[]> {
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > 65))
    throw Error('Invalid transition limit');
  const { worldId, villageId, through } = economy;
  const result = await sql<DueTransition>`select ${prepared('due-transitions')} * from (
    select id, construction_completes_at as through, 'construction'::text as type from buildings
      where world_id=${worldId} and village_id=${villageId} and status='under-construction' and construction_completes_at<=${through}
    union all select id, completes_at, 'expansion' from building_expansions
      where world_id=${worldId} and village_id=${villageId} and status='under-construction' and completes_at<=${through}
    union all select id, completes_at, 'harvest' from garden_harvests
      where world_id=${worldId} and village_id=${villageId} and status='in-progress' and completes_at<=${through}
    union all select id, completes_at, 'extraction' from deposit_extractions
      where world_id=${worldId} and village_id=${villageId} and status='in-progress' and completes_at<=${through}
    union all select id, completes_at, 'science' from science_activities
      where world_id=${worldId} and village_id=${villageId} and status='in-progress' and completes_at<=${through}
    union all select id, stage_at, 'science-stage' from science_activities
      where world_id=${worldId} and village_id=${villageId} and status='in-progress' and stage_at<=${through}
    union all select id, arrives_at, 'science-visit' from science_visits
      where world_id=${worldId} and village_id=${villageId} and status='planned' and arrives_at<=${through}
    union all select id, leaves_at, 'science-departure' from science_visits
      where world_id=${worldId} and village_id=${villageId} and status='arrived' and settled_at is null
        and leaves_at<=${through}
    union all select id, completes_at, 'processing' from processing_lots
      where world_id=${worldId} and village_id=${villageId} and completed_at is null and completes_at<=${through}
    union all select id, completes_at, 'market' from market_exchanges
      where world_id=${worldId} and village_id=${villageId} and completed_at is null and completes_at<=${through}
    union all select id, oracle_at, 'trade-offer' from trade_offers
      where world_id=${worldId} and village_id=${villageId} and status='open' and oracle_eligible=true and oracle_at<=${through}
    union all select id, due_at, 'trade-delivery' from trade_deliveries
      where world_id=${worldId} and village_id=${villageId} and completed_at is null and due_at<=${through}
    ) due ${limit === undefined ? sql`` : sql`order by date_trunc('milliseconds',through),id,type limit ${limit}`}
  `.execute(transaction);
  return result.rows.sort(byDeadline);
}

/** What a transaction does with the shared space (docs/VERROUS-2026-11-04.md).
 * An ordinary economic transaction does nothing with it. */
export interface SpatialAccess {
  /** Cells this command may change: footprints, cells around changed vertices, road cells. */
  write?: readonly SpatialCell[];
  /** Buildings whose footprint this command changes, read after the village lock. */
  writeBuildings?: readonly string[];
  /** Cells of a known route this command admits. */
  read?: readonly SpatialCell[];
  /** A trip to an arbitrary target, computed under the lock: every zone, shared. */
  readWorld?: boolean;
}

/**
 * Zones of one transaction, in one acquisition, after its village rows and
 * before any deposit: exclusive for the written cells ± `SPATIAL_WRITE_HALO`,
 * shared for the route of a convoy or an expedition. An ordinary economic
 * transaction takes none (§12 of docs/VERROUS-2026-11-04.md): its trips have no
 * route on the server, and the rows of its deposits protect what it shares.
 * `true` is the conservative legacy form: every zone, exclusive.
 */
export async function lockVillageSpace(
  tx: Transaction<Database>,
  worldId: string,
  access: boolean | SpatialAccess = false,
): Promise<void> {
  if (!access) return;
  const grid = await spatialGrid(tx, worldId);
  const spec: SpatialAccess = typeof access === 'object' ? access : {};
  const shared = spec.readWorld ? allZones(grid) : cellZones(grid, spec.read ?? [], 1);
  const cells = [...(spec.write ?? [])];
  if (spec.writeBuildings?.length)
    cells.push(
      ...(await tx
        .selectFrom('worldCellOccupancies')
        .select(['cellX', 'cellY'])
        .where('worldId', '=', worldId)
        .where('buildingId', 'in', [...spec.writeBuildings])
        .execute()),
    );
  const exclusive = access === true ? allZones(grid) : cellZones(grid, cells, SPATIAL_WRITE_HALO);
  await lockSpatial(tx, grid, { shared, exclusive });
}

/** The village row serializes all economic mutations for that village. `NO KEY`:
 * a mere reference to the village (a foreign key of the journey journal) does
 * not wait for them, and two economic transactions still exclude each other. */
export async function beginVillageEconomy(
  transaction: Transaction<Database>,
  worldId: string,
  villageId: string,
  depositFeatureId?: string,
  woodCells: Array<{ cellX: number; cellY: number }> = [],
  targetFeatureIds: string[] = [],
  navigationWrite: boolean | SpatialAccess = false,
  lockedPeers: string[] = [villageId],
  sharedThrough?: Date,
  reconciliationBudget?: ReconciliationBudget,
): Promise<VillageEconomy & { catchup?: ReconciliationProgress }> {
  return devTime('economy', async () => {
    const village = await devTime('village_lock', () =>
      transaction
        .selectFrom('villages')
        .select(['id', 'economyActivatedAt'])
        .where('worldId', '=', worldId)
        .where('id', '=', villageId)
        .forNoKeyUpdate()
        .executeTakeFirstOrThrow(),
    );
    // Writers and known routes only, before any deposit.
    await lockVillageSpace(transaction, worldId, navigationWrite);
    // Targets that a worksite of these villages may admit in this transaction:
    // read under the village rows, to lock their deposits below.
    const worksiteTargets = await transaction
      .selectFrom('extractionWorksiteTargets')
      .innerJoin('extractionWorksites', 'extractionWorksites.id', 'extractionWorksiteTargets.worksiteId')
      .modifyFront(prepared('prelocked-targets'))
      .select('extractionWorksiteTargets.featureId')
      .where('extractionWorksiteTargets.worldId', '=', worldId)
      .where('extractionWorksiteTargets.villageId', 'in', lockedPeers)
      // A literal state: a shared plan can then use the partial index.
      .where('extractionWorksiteTargets.status', '=', sql.lit('pending'))
      // A resume command can admit a new lot in this same transaction. Prelock
      // paused targets before that command, in the same order as running ones.
      .where((eb) =>
        eb.or([
          eb('extractionWorksites.status', 'in', ['running', 'paused']),
          eb('extractionWorksites.poolResource', 'is not', null),
        ]),
      )
      .execute();
    // H is read after waiting for the village lock: transaction_timestamp may
    // be stale. The same statement keeps it for every resource read of the
    // command/snapshot, and reads the deposits of the lots due at H. H has the
    // precision of a JS date, so the setting and the returned date are equal.
    const { through, dueDeposits } = (
      await sql<{ through: Date; dueDeposits: string[] }>`
        with h as materialized (
          select date_trunc('milliseconds',coalesce(${sharedThrough ?? null}::timestamptz,statement_timestamp())) as at
        ) select h.at as through,
          set_config('arbestra.economy_through',to_char(h.at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),true),
          array(select e.feature_id::text from deposit_extractions e
            where e.world_id=${worldId} and e.village_id=any(${lockedPeers}::uuid[])
              and e.status='in-progress' and e.completes_at<=h.at) as due_deposits
        from h`.execute(transaction)
    ).rows[0]!;
    const economy = { worldId, villageId, through };
    const depositIds = [
      ...new Set([
        ...dueDeposits,
        ...worksiteTargets.map((row) => row.featureId),
        ...targetFeatureIds.map((id) => id.toLowerCase()),
        ...(depositFeatureId ? [depositFeatureId.toLowerCase()] : []),
      ]),
    ].sort(); // Canonical UUID strings have the same order as PostgreSQL UUID bytes.
    // Several villages may complete work on the same deposits. Acquiring the
    // shared rows in one global order prevents village X/Y lock inversions.
    if (depositIds.length)
      await transaction
        .selectFrom('stoneDeposits')
        .select('featureId')
        .where('worldId', '=', worldId)
        .where('featureId', 'in', depositIds)
        .orderBy('featureId')
        .forUpdate()
        .execute();
    // Wood cases by UUID: only those with a lot due, the targets this command or
    // a worksite may admit, and cells a construction may claim. A read writes
    // nothing on wood; each village debits its own lots at their deadlines and
    // takes trees only under a case it holds (docs/SPEC-BOIS-ARBRE-UNITE.md).
    if (depositIds.length || woodCells.length)
      await transaction
        .selectFrom('woodlandDeposits')
        .select('featureId')
        .where('worldId', '=', worldId)
        .where((eb) =>
          eb.or([
            ...(depositIds.length ? [eb('featureId', 'in', depositIds)] : []),
            ...woodCells.map((c) => eb.and([eb('cellX', '=', c.cellX), eb('cellY', '=', c.cellY)])),
          ]),
        )
        .orderBy('featureId')
        .forUpdate()
        .execute();
    const catchup = await reconcileVillageEconomy(transaction, economy, reconciliationBudget);
    if (!catchup.complete) return { ...economy, catchup };
    if (!village.economyActivatedAt) {
      // Old rates remain in the catalogue exclusively for this historical settlement.
      await materializeVillageResource(transaction, worldId, villageId, 'wood', through);
      await transaction
        .updateTable('villageResourceFlows')
        .set({ baseRatePerHour: 0 })
        .where('worldId', '=', worldId)
        .where('villageId', '=', villageId)
        .where('resourceCode', '=', 'wood')
        .execute();
      await transaction
        .updateTable('villages')
        .set({ economyActivatedAt: through })
        .where('worldId', '=', worldId)
        .where('id', '=', villageId)
        .execute();
    }
    return reconciliationBudget ? { ...economy, catchup } : economy;
  });
}

/** Requires the village lock and a context retained within this same transaction. */
export async function reconcileVillageEconomy(
  transaction: Transaction<Database>,
  economy: VillageEconomy,
  budget?: ReconciliationBudget,
): Promise<ReconciliationProgress> {
  if (
    budget &&
    (!Number.isInteger(budget.maxTransitions) ||
      budget.maxTransitions < 1 ||
      budget.maxTransitions > 64 ||
      !Number.isFinite(budget.maxWorkMs) ||
      budget.maxWorkMs <= 0 ||
      budget.maxWorkMs > 200)
  )
    throw Error('Invalid reconciliation budget');
  return devTime('reconcile', async () => {
    const started = performance.now();
    const due = await readDueVillageTransitions(transaction, economy, budget ? budget.maxTransitions + 1 : undefined);
    let transitions = 0,
      through: Date | null = null;
    while (due.length) {
      // Guarantee progress even when loading the bounded prefix consumed the
      // time allowance. Check time between transitions, never midway through
      // the first one; statement/lock timeouts bound an individual SQL call.
      if (
        budget &&
        (transitions >= budget.maxTransitions || (transitions > 0 && performance.now() - started >= budget.maxWorkMs))
      )
        return { complete: false, transitions, lastTransitionAt: through };
      const transition = due.shift()!;
      await advancePopulationGrowth(transaction, economy.worldId, economy.villageId, transition.through);
      if (transition.type === 'construction')
        await completeConstructionAt(transaction, economy, transition.id, transition.through);
      else if (transition.type === 'expansion')
        await completeExpansionAt(transaction, economy, transition.id, transition.through);
      else if (transition.type === 'harvest')
        await completeGardenHarvestAt(
          transaction,
          economy.worldId,
          economy.villageId,
          transition.id,
          transition.through,
        );
      else if (transition.type === 'science')
        await completeScienceAt(transaction, economy, transition.id, transition.through);
      else if (
        transition.type === 'science-visit' ||
        transition.type === 'science-stage' ||
        transition.type === 'science-departure'
      ) {
        // A camp or a rest moves what follows, which may be due already after a long
        // outage. A former deadline left in the list no longer matches: it does nothing.
        const reach =
            transition.type === 'science-visit'
              ? arriveScienceVisitAt
              : transition.type === 'science-stage'
                ? reachScienceStageAt
                : leaveScienceVisitAt,
          next = await reach(transaction, economy, transition.id, transition.through);
        due.push(...next.filter((deadline) => deadline.through <= economy.through));
        due.sort(byDeadline);
      } else if (transition.type === 'market')
        await deliverMarketAt(transaction, economy, transition.id, transition.through);
      else if (transition.type === 'trade-offer' || transition.type === 'trade-delivery')
        await completeTradeAt(
          transaction,
          economy,
          transition.id,
          transition.through,
          transition.type === 'trade-offer' ? 'offer' : 'delivery',
        );
      else if (transition.type === 'processing') {
        await completeProcessingAt(transaction, economy, transition.id, transition.through);
        // A newly admitted successor must compete with every already-due event.
        const successors = await transaction
          .selectFrom('processingLots')
          .select(['id', 'completesAt'])
          .where('worldId', '=', economy.worldId)
          .where('villageId', '=', economy.villageId)
          .where('completedAt', 'is', null)
          .where('completesAt', '<=', economy.through)
          .$if(!!budget, (q) =>
            q
              .orderBy(sql`date_trunc('milliseconds',completes_at)`)
              .orderBy('id')
              .limit(budget!.maxTransitions + 1),
          )
          .execute();
        for (const lot of successors)
          if (!due.some((event) => event.type === 'processing' && event.id === lot.id))
            due.push({ id: lot.id, through: lot.completesAt, type: 'processing' });
        due.sort(byDeadline);
      } else if (transition.type === 'extraction')
        await completeStoneExtractionAt(
          transaction,
          economy.worldId,
          economy.villageId,
          transition.id,
          transition.through,
        );
      else {
        // A kind added to the SQL of readDueVillageTransitions or to DueTransition
        // without its branch here: fail instead of completing it as an extraction.
        const unknown: never = transition;
        throw Error(`Unknown due transition: ${(unknown as { type: string }).type}`);
      }
      transitions++;
      through = transition.through;
    }
    await advancePopulationGrowth(transaction, economy.worldId, economy.villageId, economy.through);
    // Completions release teams to rest or idleness: house them at H and keep
    // the next energy notification, as reads and commands did, so that a
    // worker task alone leaves the population reconciled. Only once every
    // transition up to H has been applied (never after a partial catch-up).
    if (transitions) await reconcileRestHousing(transaction, economy.worldId, economy.villageId, economy.through);
    return { complete: true, transitions, lastTransitionAt: through };
  });
}

async function completeConstructionAt(
  transaction: Transaction<Database>,
  economy: VillageEconomy,
  buildingId: string,
  through: Date,
): Promise<void> {
  const building = await transaction
    .selectFrom('buildings')
    .select(['id', 'status', 'buildingType', 'constructionCompletesAt'])
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('id', '=', buildingId)
    .forUpdate()
    .executeTakeFirst();
  if (
    !building ||
    building.status !== 'under-construction' ||
    !building.constructionCompletesAt ||
    building.constructionCompletesAt.getTime() !== through.getTime() ||
    building.constructionCompletesAt > economy.through
  )
    return;
  const directResources = await transaction
    .selectFrom('villageResourceFlows')
    .select('resourceCode')
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .orderBy('resourceCode')
    .execute();
  for (const resource of directResources)
    await materializeVillageResource(transaction, economy.worldId, economy.villageId, resource.resourceCode, through);
  const buffers =
    building.buildingType === 'garden'
      ? []
      : await transaction
          .selectFrom('buildingResourceBuffers')
          .select('resourceCode')
          .where('worldId', '=', economy.worldId)
          .where('buildingId', '=', building.id)
          .orderBy('resourceCode')
          .execute();
  for (const buffer of buffers)
    await materializeBuildingBuffer(transaction, economy.worldId, building.id, buffer.resourceCode, through);
  await transaction
    .updateTable('buildings')
    .set({
      level: sql`coalesce(target_level, level)`,
      targetLevel: null,
      status: 'completed',
      completedAt: sql.ref('constructionCompletesAt'),
    })
    .where('id', '=', building.id)
    .where('status', '=', 'under-construction')
    .executeTakeFirstOrThrow();
  if (building.buildingType === 'dwelling' || building.buildingType === 'town-hall')
    await advancePopulationGrowth(transaction, economy.worldId, economy.villageId, through, true);
  if (building.buildingType === 'garden') {
    const cells = await transaction
      .selectFrom('worldCellOccupancies')
      .select(['cellX', 'cellY'])
      .where('worldId', '=', economy.worldId)
      .where('buildingId', '=', building.id)
      .where('pendingExpansionId', 'is', null)
      .orderBy('cellX')
      .orderBy('cellY')
      .execute();
    if (cells.length)
      await transaction
        .insertInto('gardenPlots')
        .values(
          cells.map((cell) => ({
            worldId: economy.worldId,
            villageId: economy.villageId,
            buildingId: building.id,
            cellX: cell.cellX,
            cellY: cell.cellY,
            storedAmount: 0,
            remainder: 0,
            productionUpdatedAt: through,
          })),
        )
        .onConflict((conflict) => conflict.columns(['worldId', 'cellX', 'cellY']).doNothing())
        .execute();
  }
}

async function completeExpansionAt(
  transaction: Transaction<Database>,
  economy: VillageEconomy,
  expansionId: string,
  through: Date,
): Promise<void> {
  const expansion = await transaction
    .selectFrom('buildingExpansions')
    .selectAll()
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('id', '=', expansionId)
    .forUpdate()
    .executeTakeFirst();
  if (
    !expansion ||
    expansion.status !== 'under-construction' ||
    expansion.completesAt.getTime() !== through.getTime() ||
    expansion.completesAt > economy.through
  )
    return;
  // Garden buffers are historical after 015; existing plots keep their own
  // cursor and only the new plots start producing at this deadline.
  await transaction
    .updateTable('worldCellOccupancies')
    .set({ pendingExpansionId: null })
    .where('worldId', '=', economy.worldId)
    .where('pendingExpansionId', '=', expansion.id)
    .execute();
  await transaction
    .updateTable('buildingExpansions')
    .set({ status: 'completed', completedAt: through })
    .where('worldId', '=', economy.worldId)
    .where('id', '=', expansion.id)
    .where('status', '=', 'under-construction')
    .execute();
  const cells = await transaction
    .selectFrom('worldCellOccupancies')
    .select(['cellX', 'cellY'])
    .where('worldId', '=', economy.worldId)
    .where('buildingId', '=', expansion.buildingId)
    .where('pendingExpansionId', 'is', null)
    .execute();
  if (cells.length)
    await transaction
      .insertInto('gardenPlots')
      .values(
        cells.map((cell) => ({
          worldId: economy.worldId,
          villageId: economy.villageId,
          buildingId: expansion.buildingId,
          cellX: cell.cellX,
          cellY: cell.cellY,
          storedAmount: 0,
          remainder: 0,
          productionUpdatedAt: through,
        })),
      )
      .onConflict((conflict) => conflict.columns(['worldId', 'cellX', 'cellY']).doNothing())
      .execute();
}

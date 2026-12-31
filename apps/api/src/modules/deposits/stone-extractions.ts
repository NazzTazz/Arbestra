import { planQueue, targetDesignations, withinBuildReach, withinDepositRange } from '@arbestra/contracts';
import { prepared } from '../../database/prepared.js';
import { sql, type Transaction, type Selectable } from 'kysely';
import type { DepositDetails, Extraction, StoneDeposit } from '@arbestra/contracts';

import type { Database } from '../../database/schema.js';
import { HttpError } from '../../errors.js';
import {
  assignWorkers,
  eligibleWorkers,
  isAwaited,
  materializeCohorts,
  projectCohorts,
  releaseWorkers,
  clearWorksiteRotation,
} from '../population/work.js';
import { beginRest, canWorkFor } from '../population/energy.js';
import { normalizeCell, toroidalChebyshev } from '../worlds/coordinates.js';
import type { VillageEconomy } from '../villages/reconcile-economy.js';
import { debitWoodLot, nextWoodWork, readWoodlandTreeStates, readWoodlandTrees, reserveWoodLot } from './woodland.js';
import { hasRecognizedDepositAccess } from '../science/deposit-access.js';

export const COMPLETE_STONE_EXTRACTION_TASK = 'deposit.extraction.complete';
export const STONE_EXTRACTION_LOT = 100;
export const STONE_EXTRACTION_MAX_WORKERS = 10;
const STONE_EXTRACTION_BASE_MS = 600_000;

export interface ExtractionVillage {
  worldId: string;
  villageId: string;
  widthCells: number;
  heightCells: number;
}

export function stoneExtractionDuration(workerCount: number, amount = STONE_EXTRACTION_LOT): number {
  return Math.ceil((STONE_EXTRACTION_BASE_MS * amount) / (STONE_EXTRACTION_LOT * workerCount));
}

/** Removing a stump yields no wood: one inhabitant, one minute of work per
 * stump, plus the round trip (Tristan, 1 November 2026; it was the 10 minutes
 * of a lot of 100). docs/SPEC-BOIS-ARBRE-UNITE.md §7. */
export const STUMP_REMOVAL_WORKERS = 1;
export const STUMP_REMOVAL_MS = 60_000;

/** The buildings standing, upgrades included: the range depends on where they are, not on their level. */
async function readRangeFootprints(tx: Transaction<Database>, village: ExtractionVillage) {
  return tx
    .selectFrom('worldCellOccupancies')
    .innerJoin('buildings', (join) =>
      join
        .onRef('buildings.worldId', '=', 'worldCellOccupancies.worldId')
        .onRef('buildings.id', '=', 'worldCellOccupancies.buildingId'),
    )
    .select(['worldCellOccupancies.cellX', 'worldCellOccupancies.cellY'])
    .where('worldCellOccupancies.worldId', '=', village.worldId)
    .where('buildings.villageId', '=', village.villageId)
    .where((eb) => eb.or([eb('buildings.status', '=', 'completed'), eb('buildings.targetLevel', 'is not', null)]))
    .where('worldCellOccupancies.pendingExpansionId', 'is', null)
    .execute();
}

async function isOnStoneBoundary(
  tx: Transaction<Database>,
  village: ExtractionVillage,
  cellX: number,
  cellY: number,
): Promise<boolean> {
  const neighbours = [
    [cellX - 1, cellY],
    [cellX + 1, cellY],
    [cellX, cellY - 1],
    [cellX, cellY + 1],
  ].map(([x, y]) => ({ cellX: normalizeCell(x!, village.widthCells), cellY: normalizeCell(y!, village.heightCells) }));
  const occupied = await tx
    .selectFrom('stoneDeposits')
    .select(['cellX', 'cellY', 'remainingAmount'])
    .where('worldId', '=', village.worldId)
    .where((eb) =>
      eb.or(neighbours.map((cell) => eb.and([eb('cellX', '=', cell.cellX), eb('cellY', '=', cell.cellY)]))),
    )
    .execute();
  return neighbours.some(
    (cell) =>
      !occupied.some(
        (stone) => stone.cellX === cell.cellX && stone.cellY === cell.cellY && Number(stone.remainingAmount) > 0,
      ),
  );
}

async function readProtectedClearings(tx: Transaction<Database>, village: ExtractionVillage) {
  return tx
    .selectFrom('worldClearings')
    .select(['centerCellX', 'centerCellY', 'innerRadius', 'status'])
    .where('worldId', '=', village.worldId)
    .where('status', '=', 'protected')
    .execute();
}

/** Reuse only within one selection, before any geometry/economic mutation. */
export async function readDepositAccessContext(
  tx: Transaction<Database>,
  village: ExtractionVillage,
): Promise<DepositAccessContext> {
  const [footprints, clearings] = await Promise.all([
    readRangeFootprints(tx, village),
    readProtectedClearings(tx, village),
  ]);
  return { footprints, clearings };
}
export interface DepositAccessContext {
  footprints: Awaited<ReturnType<typeof readRangeFootprints>>;
  clearings: Awaited<ReturnType<typeof readProtectedClearings>>;
}

export function safeAmount(value: string | number): number {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Unsafe economic integer');
  return amount;
}

export async function readStoneDeposit(
  tx: Transaction<Database>,
  worldId: string,
  featureId: string,
): Promise<StoneDeposit> {
  const row = await tx
    .selectFrom('resourceDeposits')
    .modifyFront(prepared('deposit'))
    .select([
      'resourceCode',
      'blocksCell',
      'cellX',
      'cellY',
      'initialAmount',
      'remainingAmount',
      'reservedAmount',
      'cleared',
      'cutAmount',
      'revision',
      'updatedAt',
    ])
    .where('worldId', '=', worldId)
    .where('featureId', '=', featureId)
    .executeTakeFirst();
  if (!row) throw new HttpError(404, 'DEPOSIT_NOT_FOUND', 'Gisement introuvable.');
  const remainingAmount = safeAmount(row.remainingAmount),
    reservedAmount = safeAmount(row.reservedAmount);
  const wood =
    row.resourceCode === 'wood'
      ? await tx
          .selectFrom('woodlandDeposits')
          .selectAll()
          .where('worldId', '=', worldId)
          .where('featureId', '=', featureId)
          .executeTakeFirstOrThrow()
      : null;
  return {
    featureId,
    resourceCode: row.resourceCode,
    blocksCell: row.blocksCell,
    cellX: row.cellX,
    cellY: row.cellY,
    initialAmount: safeAmount(row.initialAmount),
    remainingAmount,
    reservedAmount,
    availableAmount: remainingAmount - reservedAmount,
    // A wood case stays until its last stump is removed, even without wood.
    state: (wood ? row.cleared : remainingAmount === 0) ? 'depleted' : 'available',
    ...(wood ? { cleared: wood.cleared, cutAmount: safeAmount(row.cutAmount) } : {}),
    revision: safeAmount(row.revision),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function readExtraction(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  id: string,
): Promise<Extraction> {
  const row = await tx
    .selectFrom('depositExtractions')
    .selectAll()
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  const deposit = await readStoneDeposit(tx, worldId, row.featureId);
  return extractionProjection(row, deposit);
}

function extractionProjection(
  row: Selectable<Database['depositExtractions']>,
  deposit: { cellX: number; cellY: number },
): Extraction {
  return {
    id: row.id,
    resourceCode: row.resourceCode,
    featureId: row.featureId,
    ...(row.resourceCode === 'wood' ? { treeIndex: row.treeIndex } : {}),
    cellX: deposit.cellX,
    cellY: deposit.cellY,
    workerCount: row.workerCount,
    reservedAmount: safeAmount(row.reservedAmount),
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    completesAt: row.completesAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    transportMs: row.transportMs,
    path: row.pathCells ?? [],
  };
}
/** Batch projection only: no materialization, locks or cached economic data. */
export async function readExtractions(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  worksiteIds?: readonly string[],
  extractionIds?: readonly string[],
): Promise<Array<{ worksiteId: string | null; extraction: Extraction }>> {
  if (extractionIds && !extractionIds.length) return [];
  if (extractionIds && extractionIds.length > 4096) throw new RangeError('Too many extraction ids');
  if (worksiteIds && !worksiteIds.length) return [];
  let query = tx
    .selectFrom('depositExtractions')
    .innerJoin('resourceDeposits', (j) =>
      j
        .onRef('resourceDeposits.worldId', '=', 'depositExtractions.worldId')
        .onRef('resourceDeposits.featureId', '=', 'depositExtractions.featureId'),
    )
    .selectAll('depositExtractions')
    .select(['resourceDeposits.cellX', 'resourceDeposits.cellY'])
    .where('depositExtractions.worldId', '=', worldId)
    .where('depositExtractions.villageId', '=', villageId)
    .where('depositExtractions.status', '=', 'in-progress');
  if (worksiteIds) query = query.where('depositExtractions.worksiteId', 'in', worksiteIds);
  if (extractionIds) query = query.where('depositExtractions.id', 'in', extractionIds);
  return (await query.execute()).map((row) => ({
    worksiteId: row.worksiteId,
    extraction: extractionProjection(row, row),
  }));
}

export async function depositAccess(
  tx: Transaction<Database>,
  village: ExtractionVillage,
  deposit: StoneDeposit,
  context?: DepositAccessContext,
) {
  const { footprints, clearings } = context ?? (await readDepositAccessContext(tx, village));
  return {
    /** Where the village may remove a tree for good: its building reach,
     * measured from the case (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md §2.8). */
    inBuildReach: withinBuildReach(deposit, footprints, village),
    inRange:
      withinDepositRange(footprints, deposit, village) ||
      (await hasRecognizedDepositAccess(tx, village.worldId, village.villageId, deposit)),
    protected: clearings.some(
      (c) =>
        toroidalChebyshev(
          deposit.cellX,
          deposit.cellY,
          c.centerCellX,
          c.centerCellY,
          village.widthCells,
          village.heightCells,
        ) <= c.innerRadius,
    ),
    onBoundary: deposit.resourceCode === 'wood' || (await isOnStoneBoundary(tx, village, deposit.cellX, deposit.cellY)),
  };
}

/** Spatial selection needs access and stock identity, not ten staffing quotes. */
export async function readDepositAccess(
  tx: Transaction<Database>,
  village: ExtractionVillage,
  featureId: string,
  context?: DepositAccessContext,
) {
  const deposit = await readStoneDeposit(tx, village.worldId, featureId);
  return { deposit, eligibility: await depositAccess(tx, village, deposit, context) };
}

function refusal(
  deposit: StoneDeposit,
  eligibility: Awaited<ReturnType<typeof depositAccess>>,
  stump = false,
): string | null {
  if (deposit.state === 'depleted' || (!stump && deposit.remainingAmount === 0)) return 'DEPOSIT_DEPLETED';
  if (!eligibility.inRange) return 'DEPOSIT_OUT_OF_RANGE';
  if (eligibility.protected) return 'DEPOSIT_PROTECTED';
  if (!eligibility.onBoundary) return 'DEPOSIT_INTERIOR';
  return !stump && deposit.availableAmount === 0 ? 'DEPOSIT_FULLY_COMMITTED' : null;
}

/** Eligibility projection only; departures revalidate under village/target locks. */
export async function stoneDepositDetails(
  tx: Transaction<Database>,
  village: ExtractionVillage,
  economy: VillageEconomy,
  featureId: string,
  transportMs = 0,
): Promise<DepositDetails> {
  const { deposit, eligibility } = await readDepositAccess(tx, village, featureId);
  const reason = refusal(deposit, eligibility);
  const activeWood =
    deposit.resourceCode === 'wood' &&
    (await tx
      .selectFrom('depositExtractions')
      .select('id')
      .where('worldId', '=', village.worldId)
      .where('villageId', '=', village.villageId)
      .where('featureId', '=', featureId)
      .where('status', '=', 'in-progress')
      .executeTakeFirst());
  const cohorts = await projectCohorts(tx, village.worldId, village.villageId, economy.through);
  const workerOptions = Array.from({ length: STONE_EXTRACTION_MAX_WORKERS }, (_, i) => {
    const workerCount = i + 1,
      durationMs = stoneExtractionDuration(workerCount) + transportMs * 2;
    const availableWorkers = eligibleWorkers(cohorts, durationMs).reduce((sum, row) => sum + row.memberCount, 0);
    const reasonCode =
      reason ??
      (activeWood ? 'WOODLAND_MISSION_IN_PROGRESS' : availableWorkers < workerCount ? 'WORKERS_UNAVAILABLE' : null);
    return { workerCount, durationMs, availableWorkers, canStart: reasonCode === null, reasonCode };
  });
  return {
    serverTime: economy.through.toISOString(),
    // The grove's sheet shows each tree touched.
    deposit:
      deposit.resourceCode === 'wood' && !deposit.cleared
        ? { ...deposit, ...(await readWoodlandTreeStates(tx, village.worldId, featureId)) }
        : deposit,
    transportMs,
    eligibility: { ...eligibility, lotAmount: Math.min(STONE_EXTRACTION_LOT, deposit.availableAmount), workerOptions },
  };
}

/** Test seam: runs just before the lot is recorded. */
export const stoneExtractionTestHooks: {
  beforeRecord?: (tx: Transaction<Database>, target: { cellX: number; cellY: number }) => Promise<void>;
} = {};

export async function startStoneExtraction(
  tx: Transaction<Database>,
  village: ExtractionVillage,
  economy: VillageEconomy,
  featureId: string,
  commandId: string,
  workerCount: number,
  /** One way, from `villageTripMs`: no route is searched or kept (decision 27). */
  transportMs = 0,
  worksite?: {
    id: string;
    amount: number;
    treeIndex?: number;
    preferredCohortId?: string;
    /** A removal ordered before the regrowth keeps the range of the cut. */
    legacyRemoval?: boolean;
  },
): Promise<string> {
  if (!Number.isInteger(workerCount) || workerCount < 1 || workerCount > STONE_EXTRACTION_MAX_WORKERS)
    throw new HttpError(400, 'EXTRACTION_WORKER_COUNT_INVALID', 'Effectif d’extraction invalide.');
  const repeated = await tx
    .selectFrom('depositExtractions')
    .selectAll()
    .where('worldId', '=', village.worldId)
    .where('villageId', '=', village.villageId)
    .where('commandId', '=', commandId)
    .executeTakeFirst();
  if (repeated) {
    if (repeated.featureId !== featureId.toLowerCase() || repeated.workerCount !== workerCount)
      throw new HttpError(409, 'COMMAND_ID_CONFLICT', 'Cette intention a déjà été utilisée différemment.');
    return repeated.id;
  }
  const deposit = await readStoneDeposit(tx, village.worldId, featureId);
  if (
    deposit.resourceCode === 'wood' &&
    (await tx
      .selectFrom('depositExtractions')
      .select('id')
      .where('worldId', '=', village.worldId)
      .where('villageId', '=', village.villageId)
      .where('featureId', '=', featureId)
      .where('status', '=', 'in-progress')
      .executeTakeFirst())
  )
    throw new HttpError(
      409,
      'WOODLAND_MISSION_IN_PROGRESS',
      'Une coupe est déjà en cours sur ce bosquet pour votre village.',
    );
  // A wood lot takes one tree: the worksite's choice, or the first tree with
  // wood in the default designation (docs/SPEC-BOIS-ARBRE-UNITE.md).
  let tree: { treeIndex: number; amount: number } | null = null;
  if (deposit.resourceCode === 'wood') {
    if (worksite?.treeIndex !== undefined) tree = { treeIndex: worksite.treeIndex, amount: worksite.amount };
    else {
      const trees = await readWoodlandTrees(tx, village.worldId, featureId, null, economy.through);
      const work = nextWoodWork(trees, { cut: trees.all, remove: [] }, economy.through, deposit.availableAmount);
      if (work.kind === 'lot') tree = { treeIndex: work.treeIndex, amount: work.amount };
    }
  }
  const stump = tree?.amount === 0;
  const eligibility = await depositAccess(tx, village, deposit);
  const reason = refusal(deposit, eligibility, stump);
  if (reason) throw new HttpError(409, reason, 'Ce gisement ne peut pas être exploité actuellement.');
  if (stump && !eligibility.inBuildReach && !worksite?.legacyRemoval)
    throw new HttpError(409, 'TREE_REMOVAL_OUT_OF_REACH', 'Ce bosquet est trop loin du village pour être défriché.');
  if (deposit.resourceCode === 'wood' && !tree)
    throw new HttpError(409, 'DEPOSIT_FULLY_COMMITTED', 'Lot indisponible.');
  if (stump && workerCount !== STUMP_REMOVAL_WORKERS)
    throw new HttpError(400, 'EXTRACTION_WORKER_COUNT_INVALID', 'Effectif d’extraction invalide.');
  const available = deposit.availableAmount;
  const amount = tree?.amount ?? worksite?.amount ?? Math.min(STONE_EXTRACTION_LOT, available);
  if (!stump && (amount < 1 || amount > STONE_EXTRACTION_LOT || amount > available))
    throw new HttpError(409, 'DEPOSIT_FULLY_COMMITTED', 'Lot indisponible.');
  const durationMs =
    (stump
      ? STUMP_REMOVAL_MS
      : stoneExtractionDuration(workerCount, worksite || tree ? amount : STONE_EXTRACTION_LOT)) +
    transportMs * 2;
  const cohorts = await materializeCohorts(tx, village.worldId, village.villageId, economy.through);
  const candidates = eligibleWorkers(cohorts, durationMs).filter(
    (c) =>
      (!worksite?.preferredCohortId || c.id === worksite.preferredCohortId) &&
      (!worksite || c.avoidWorksiteId !== worksite.id),
  );
  if (candidates.reduce((total, cohort) => total + cohort.memberCount, 0) < workerCount)
    throw new HttpError(409, 'WORKERS_UNAVAILABLE', 'Habitants disponibles et reposés insuffisants.');
  await stoneExtractionTestHooks.beforeRecord?.(tx, deposit);
  // Before the lot is recorded: a removal under way is one of another lot.
  if (tree) await reserveWoodLot(tx, village.worldId, featureId, tree, economy.through);
  const extraction = await tx
    .insertInto('depositExtractions')
    .values({
      worldId: village.worldId,
      villageId: village.villageId,
      featureId,
      resourceCode: deposit.resourceCode,
      commandId,
      worksiteId: worksite?.id ?? null,
      status: 'in-progress',
      startedAt: economy.through,
      completesAt: new Date(economy.through.getTime() + durationMs),
      completedAt: null,
      workerCount,
      reservedAmount: amount,
      treeIndex: tree?.treeIndex ?? null,
      transportMs,
      pathCells: sql`'[]'::jsonb`,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await assignWorkers(tx, candidates, workerCount, { harvestId: null, extractionId: extraction.id });
  if (worksite) await clearWorksiteRotation(tx, village.worldId, village.villageId, worksite.id);
  if (!tree) {
    const reserved = await tx
      .updateTable('stoneDeposits')
      .set({
        reservedAmount: sql`reserved_amount + ${amount}::bigint`,
        revision: sql`revision + 1`,
        updatedAt: sql`statement_timestamp()`,
      })
      .where('worldId', '=', village.worldId)
      .where('featureId', '=', featureId)
      .where(sql<boolean>`remaining_amount - reserved_amount >= ${amount}::bigint`)
      .executeTakeFirst();
    if (Number(reserved.numUpdatedRows) !== 1) throw new Error('Stone deposit reservation invariant failed');
  }
  const dueAt = new Date(economy.through.getTime() + durationMs);
  await tx
    .insertInto('scheduledTasks')
    .values({
      worldId: village.worldId,
      taskType: COMPLETE_STONE_EXTRACTION_TASK,
      subjectId: extraction.id,
      payload: {},
      dueAt,
      availableAt: dueAt,
      lastError: null,
      completedAt: null,
    })
    .execute();
  return extraction.id;
}

export async function completeStoneExtractionAt(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  extractionId: string,
  through: Date,
): Promise<void> {
  const extraction = await tx
    .selectFrom('depositExtractions')
    .selectAll()
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .where('id', '=', extractionId)
    .forUpdate()
    .executeTakeFirst();
  if (!extraction || extraction.status !== 'in-progress' || extraction.completesAt.getTime() !== through.getTime())
    return;
  // Only the owner debits its lot, at its deadline (docs/SPEC-BOIS-ARBRE-UNITE.md).
  if (extraction.resourceCode === 'wood') await debitWoodLot(tx, extraction, through);
  const deposit = await tx
    .selectFrom(extraction.resourceCode === 'wood' ? 'woodlandDeposits' : 'stoneDeposits')
    .selectAll()
    .where('worldId', '=', worldId)
    .where('featureId', '=', extraction.featureId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const cohorts = await materializeCohorts(tx, worldId, villageId, through);
  const workers = cohorts.filter((cohort) => cohort.extractionId === extraction.id);
  if (workers.reduce((total, cohort) => total + cohort.memberCount, 0) !== extraction.workerCount)
    throw new Error('Stone extraction workforce invariant failed');
  const amount = Number(extraction.reservedAmount);
  if (
    extraction.resourceCode === 'stone' &&
    (Number(deposit.reservedAmount) < amount || Number(deposit.remainingAmount) < amount)
  )
    throw new Error('Stone extraction material invariant failed');
  const debited =
    extraction.resourceCode === 'wood'
      ? null
      : await tx
          .updateTable('stoneDeposits')
          .set({
            remainingAmount: sql`remaining_amount - ${amount}::bigint`,
            reservedAmount: sql`reserved_amount - ${amount}::bigint`,
            revision: sql`revision + 1`,
            updatedAt: sql`statement_timestamp()`,
          })
          .where('worldId', '=', worldId)
          .where('featureId', '=', extraction.featureId)
          .where('remainingAmount', '>=', String(amount))
          .where('reservedAmount', '>=', String(amount))
          .executeTakeFirstOrThrow();
  if (debited && Number(debited.numUpdatedRows) !== 1) throw new Error('Stone extraction material invariant failed');
  const credited = await tx
    .updateTable('villageResources')
    .set({ amount: sql`amount + ${amount}::bigint` })
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .where('resourceCode', '=', extraction.resourceCode)
    .where('amount', '<=', String(Number.MAX_SAFE_INTEGER - amount))
    .executeTakeFirstOrThrow();
  if (Number(credited.numUpdatedRows) !== 1) throw new Error('Stone extraction credit invariant failed');
  await releaseWorkers(tx, workers, extraction.workerCount, through);
  if (extraction.worksiteId) {
    const site = await tx
      .selectFrom('extractionWorksites')
      .select(['status', 'workerCap', 'mode'])
      .where('id', '=', extraction.worksiteId)
      .executeTakeFirstOrThrow();
    const target = await tx
      .selectFrom('extractionWorksiteTargets')
      .select(['status', 'treeIndices', 'clearTreeIndices', 'designations'])
      .where('worksiteId', '=', extraction.worksiteId)
      .where('featureId', '=', extraction.featureId)
      .executeTakeFirstOrThrow();
    const afterDeposit = await readStoneDeposit(tx, worldId, extraction.featureId);
    // Wood: every tree of its queue cut to nothing (cutting) or removed
    // (clearing), or the case cleared. An order that lost its object is left to
    // the next admission, which tells the player and completes the target.
    const woodFinished = async () => {
      const trees = await readWoodlandTrees(tx, worldId, extraction.featureId, null, through),
        plan = planQueue(targetDesignations(target, site.mode), trees.all, trees.records, through.getTime());
      return !plan.dropped.length && nextWoodWork(trees, plan, through).kind === 'done';
    };
    const finished =
      extraction.resourceCode === 'wood'
        ? afterDeposit.cleared || (await woodFinished())
        : afterDeposit.remainingAmount <= 0;
    if (target.status === 'pending' && finished) {
      await tx
        .updateTable('extractionWorksiteTargets')
        .set({ status: 'completed', completedAt: through, reason: 'goal-reached' })
        .where('worksiteId', '=', extraction.worksiteId)
        .where('featureId', '=', extraction.featureId)
        .execute();
      if (site.status === 'paused') {
        const remainingTarget = await tx
          .selectFrom('extractionWorksiteTargets')
          .select('featureId')
          .where('worksiteId', '=', extraction.worksiteId)
          .where('status', '=', 'pending')
          .executeTakeFirst();
        if (!remainingTarget)
          await tx
            .updateTable('extractionWorksites')
            .set({ status: 'completed', updatedAt: through.toISOString() })
            .where('id', '=', extraction.worksiteId)
            .execute();
      }
    }
    if (site.status === 'running' && !finished) {
      const nextAmount = Math.min(STONE_EXTRACTION_LOT, Math.max(1, afterDeposit.availableAmount));
      const nextDuration =
        stoneExtractionDuration(Math.min(site.workerCap, extraction.workerCount), nextAmount) +
        2 * extraction.transportMs;
      for (const worker of workers) {
        if (
          worker.pendingRelease !== null ||
          worker.activity === 'resting' ||
          isAwaited(worker) ||
          canWorkFor(
            {
              energy: worker.energy,
              progress: worker.energyProgress,
              activity: 'idle',
              restingSince: null,
              foodUsedSinceRest: worker.foodUsedSinceRest,
              updatedAt: through,
            },
            nextDuration,
          )
        )
          continue;
        const rest = beginRest({
          energy: worker.energy,
          progress: worker.energyProgress,
          activity: 'idle',
          restingSince: null,
          foodUsedSinceRest: worker.foodUsedSinceRest,
          updatedAt: through,
        });
        if (rest)
          await tx
            .updateTable('populationCohorts')
            .set({ activity: rest.activity, restingSince: rest.restingSince })
            .where('worldId', '=', worldId)
            .where('id', '=', worker.id)
            .execute();
      }
    }
  }
  await tx
    .updateTable('depositExtractions')
    .set({ status: 'completed', completedAt: through })
    .where('id', '=', extraction.id)
    .executeTakeFirstOrThrow();
  if (extraction.worksiteId) {
    await tx
      .updateTable('extractionWorksites')
      .set({ deliveredAmount: sql`delivered_amount + ${amount}::bigint`, updatedAt: through.toISOString() })
      .where('worldId', '=', worldId)
      .where('villageId', '=', villageId)
      .where('id', '=', extraction.worksiteId)
      .executeTakeFirstOrThrow();
  }
  if (extraction.resourceCode === 'wood') {
    await tx
      .insertInto('villageAccomplishments')
      .values({ worldId, villageId, code: 'first-woodcut', completedAt: through })
      .onConflict((oc) => oc.columns(['worldId', 'villageId', 'code']).doNothing())
      .execute();
    return;
  }
  const after = await tx
    .selectFrom('stoneDeposits')
    .select('remainingAmount')
    .where('worldId', '=', worldId)
    .where('featureId', '=', extraction.featureId)
    .executeTakeFirstOrThrow();
  if (Number(after.remainingAmount) === 0) {
    await tx
      .updateTable('worldFeatures')
      .set({ state: 'depleted', updatedAt: sql`transaction_timestamp()` })
      .where('worldId', '=', worldId)
      .where('id', '=', extraction.featureId)
      .execute();
    await tx
      .deleteFrom('worldCellOccupancies')
      .where('worldId', '=', worldId)
      .where('featureId', '=', extraction.featureId)
      .execute();
  }
}

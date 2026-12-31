import { spatialTransaction } from '../worlds/spatial-locks.js';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { sql, type Kysely, type Transaction, type Selectable } from 'kysely';
import {
  ROUTE_POLICY_VERSION,
  spawnDelta,
  type ExpeditionIntent,
  type ExpeditionReceipt,
  type RouteResult,
  type RouteQuery,
  type TravelCell,
} from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { HttpError } from '../../errors.js';
import { ownedVillage } from '../villages/service.js';
import { beginVillageEconomy } from '../villages/reconcile-economy.js';
import { reconcileRestHousing } from '../population/work.js';
import { levelsFor, lockScience, scienceCommand } from './service.js';
import { SMOKE_BUDGET_SECONDS, SMOKE_REACH, loseSmoke, smokeOf, type SmokeSource } from './smoke.js';
import { luggageOf } from './visits.js';
import { NavigationCompute, type NavigationExecutor } from '../navigation/compute.js';
import { loadNavigationContext, navigationRevision, type NavigationData } from '../navigation/context.js';
import {
  certificateValid,
  navigationVersions,
  routeDependencies,
  type NavigationVersions,
  type RouteCertificate,
} from '../navigation/route-cache.js';
import type { WorkBell } from '../villages/sync-v2-wakeups.js';
import { normalizeCell } from '../worlds/coordinates.js';
type Submission = Selectable<Database['expeditionSubmissions']>;
const isPending = (row: Submission) => row.receipt.status === 'pending';
/** Waits for a cartographer: neither prepared nor expired meanwhile. */
const isWaiting = sql<boolean>`receipt->>'waiting' is not null`;
const base = (r: Submission) => ({
  kind: 'expedition-receipt' as const,
  commandId: r.commandId,
  worldId: r.worldId,
  villageId: r.villageId,
  version: r.receipt.version + 1,
  receivedAt: r.receipt.receivedAt,
  requestedTarget: r.request.target,
});
const terminal = (r: Submission, status: 'failed' | 'rejected', code: string, message: string): ExpeditionReceipt => ({
  ...base(r),
  status,
  code,
  message,
  answeredAt: new Date().toISOString(),
});
async function store(tx: Transaction<Database>, row: Submission, receipt: ExpeditionReceipt) {
  await tx
    .updateTable('expeditionSubmissions')
    .set({ receipt: JSON.stringify(receipt), leaseUntil: null, attemptToken: null })
    .where('worldId', '=', row.worldId)
    .where('villageId', '=', row.villageId)
    .where('commandId', '=', row.commandId)
    .execute();
}
export async function receiveExpedition(
  db: Kysely<Database>,
  accountId: string,
  slug: string,
  villageId: string,
  input: ExpeditionIntent,
): Promise<ExpeditionReceipt> {
  const offering = luggageOf(input);
  const request: ExpeditionIntent = {
    commandId: input.commandId.toLowerCase(),
    action: input.action,
    target: { cellX: input.target.cellX, cellY: input.target.cellY },
    // A smoke has no budget of the player's: a short one would turn back early, and the place where
    // the neighbour lives was told all the same (smoke.ts).
    budgetSeconds: input.followSmoke ? SMOKE_BUDGET_SECONDS : input.budgetSeconds,
    // Only when asked: the stored orders of older clients keep comparing equal.
    ...(input.stopAtNeighbours ? { stopAtNeighbours: true } : {}),
    ...(offering ? { offering } : {}),
    ...(input.restOnTheWay ? { restOnTheWay: true } : {}),
    ...(input.provisions ? { provisions: input.provisions } : {}),
    ...(input.followSmoke ? { followSmoke: true } : {}),
  };
  const duplicate = (row: Submission) => {
    if (row.accountId !== accountId || !isDeepStrictEqual(row.request, request))
      throw new HttpError(409, 'COMMAND_ID_CONFLICT', 'Cette demande existe avec un autre ordre.');
    return row.receipt;
  };
  // A retry reads its receipt and current ownership in one statement, without
  // a transaction or admission latch. New orders are rechecked under the latch.
  const prior = await db
    .selectFrom('expeditionSubmissions as s')
    .innerJoin('villages as v', (j) => j.onRef('v.worldId', '=', 's.worldId').onRef('v.id', '=', 's.villageId'))
    .innerJoin('worlds as w', 'w.id', 's.worldId')
    .innerJoin('worldMemberships as m', (j) => j.onRef('m.worldId', '=', 's.worldId').on('m.accountId', '=', accountId))
    .selectAll('s')
    .select(['w.widthCells', 'w.heightCells'])
    .where('w.slug', '=', slug)
    .where('v.ownerAccountId', '=', accountId)
    .where('s.villageId', '=', villageId)
    .where('s.commandId', '=', request.commandId)
    .executeTakeFirst();
  if (prior) {
    if (request.target.cellX >= prior.widthCells || request.target.cellY >= prior.heightCells)
      throw new HttpError(400, 'INVALID_SURVEY_TARGET', 'Objectif hors des coordonnées canoniques.');
    return duplicate(prior);
  }
  // A player command: the queue lock and the V2 publication at COMMIT are
  // waits bounded like any command (503 ECONOMY_BUSY, R3).
  return spatialTransaction(db, async (tx) => {
    const v = await ownedVillage(tx, accountId, slug, villageId);
    if (request.target.cellX >= v.widthCells || request.target.cellY >= v.heightCells)
      throw new HttpError(400, 'INVALID_SURVEY_TARGET', 'Objectif hors des coordonnées canoniques.');
    const existing = () =>
      tx
        .selectFrom('expeditionSubmissions')
        .selectAll()
        .where('worldId', '=', v.worldId)
        .where('villageId', '=', villageId)
        .where('commandId', '=', request.commandId)
        .executeTakeFirst();
    // Retries are reads and do not join the serialised admission queue.
    const previous = await existing();
    if (previous) return duplicate(previous);
    // Refused here: without a target of its own, a refusal after the route would tell where it leads.
    if (request.followSmoke) {
      if (request.action !== 'explore')
        throw new HttpError(400, 'INVALID_SURVEY_TARGET', 'Une fumée se suit, elle ne se relève pas.');
      if ((await levelsFor(tx, v.worldId, accountId)).geography < 2)
        throw new HttpError(409, 'GEOGRAPHY_REQUIRED', 'Maîtrise géographique insuffisante.');
    }
    // Serialise only new submissions, then recheck a concurrent identical insert.
    // This also makes the global quota atomic across API instances.
    await sql`select pg_advisory_xact_lock(hashtextextended('expedition-submissions',0))`.execute(tx);
    const concurrent = await existing();
    if (concurrent) return duplicate(concurrent);
    const counts = await sql<{
      total: string;
      local: string;
    }>`select count(*) filter(where not (${isWaiting}))::text total,count(*) filter(where village_id=${villageId} and world_id=${v.worldId})::text local from expedition_submissions where receipt->>'status'='pending'`.execute(
      tx,
    );
    if (Number(counts.rows[0]!.total) >= 64 || Number(counts.rows[0]!.local) >= 4)
      throw new HttpError(429, 'EXPEDITION_QUEUE_FULL', 'La préparation est occupée. Réessayez.');
    const at = (await tx.selectNoFrom(sql<Date>`statement_timestamp()`.as('at')).executeTakeFirstOrThrow()).at;
    const receipt: ExpeditionReceipt = {
      kind: 'expedition-receipt',
      commandId: request.commandId,
      worldId: v.worldId,
      villageId,
      version: 1,
      receivedAt: at.toISOString(),
      status: 'pending',
      requestedTarget: request.target,
    };
    await tx
      .insertInto('expeditionSubmissions')
      .values({
        worldId: v.worldId,
        villageId,
        accountId,
        commandId: request.commandId,
        request: JSON.stringify(request),
        receipt: JSON.stringify(receipt),
      })
      .execute();
    return receipt;
  });
}
/** Withdraws an order that has not left; one that has is told as it is. The row alone is locked: a
 * preparation takes it before the village. */
export async function cancelExpedition(
  db: Kysely<Database>,
  accountId: string,
  slug: string,
  villageId: string,
  commandId: string,
): Promise<ExpeditionReceipt> {
  return spatialTransaction(db, async (tx) => {
    const village = await ownedVillage(tx, accountId, slug, villageId),
      row = await tx
        .selectFrom('expeditionSubmissions')
        .selectAll()
        .where('worldId', '=', village.worldId)
        .where('villageId', '=', villageId)
        .where('accountId', '=', accountId)
        .where('commandId', '=', commandId)
        .forUpdate()
        .executeTakeFirst();
    if (!row) throw new HttpError(404, 'EXPEDITION_NOT_FOUND', 'Départ introuvable.');
    if (!isPending(row)) return row.receipt;
    const receipt = terminal(row, 'rejected', 'EXPEDITION_CANCELLED', 'Départ annulé.');
    await store(tx, row, receipt);
    return receipt;
  });
}
/** Hands over the oldest waiting order of each village where a cartographer is awake and free. It is
 * prepared as a new one: the world may have changed since it was received. */
export async function resumeExpeditions(db: Kysely<Database>): Promise<number> {
  const { rows: ready } = await sql<{ worldId: string; villageId: string; commandId: string }>`
    select distinct on (s.world_id, s.village_id) s.world_id as "worldId", s.village_id as "villageId",
      s.command_id as "commandId"
    from expedition_submissions s
    where s.receipt->>'status'='pending' and s.receipt->>'waiting' is not null
      and not exists(select 1 from expedition_submissions p where p.world_id=s.world_id and p.village_id=s.village_id
        and p.receipt->>'status'='pending' and p.receipt->>'waiting' is null)
      and exists(select 1 from population_cohorts c where c.world_id=s.world_id and c.village_id=s.village_id
        and c.cartographer and c.activity='idle' and c.harvest_id is null and c.extraction_id is null
        and c.science_activity_id is null and c.processing_lot_id is null and c.trade_journey_id is null)
    order by s.world_id, s.village_id, s.received_order`.execute(db);
  for (const { worldId, villageId, commandId } of ready)
    await db.transaction().execute(async (tx) => {
      const row = await tx
        .selectFrom('expeditionSubmissions')
        .selectAll()
        .where('worldId', '=', worldId)
        .where('villageId', '=', villageId)
        .where('commandId', '=', commandId)
        .where(isWaiting)
        .forUpdate()
        .skipLocked()
        .executeTakeFirst();
      if (!row || !isPending(row)) return;
      await tx
        .updateTable('expeditionSubmissions')
        .set({
          receipt: JSON.stringify({ ...base(row), status: 'pending' }),
          attempt: 0,
          // A new preparation, and its answer stays as long in the player's snapshot.
          createdAt: sql`statement_timestamp()`,
          expiresAt: sql`statement_timestamp()+interval '30 seconds'`,
        })
        .where('worldId', '=', worldId)
        .where('villageId', '=', villageId)
        .where('commandId', '=', commandId)
        .execute();
    });
  return ready.length;
}
export async function acquireExpedition(db: Kysely<Database>): Promise<Submission | undefined> {
  return db.transaction().execute(async (tx) => {
    const row = await tx
      .selectFrom('expeditionSubmissions as s')
      .selectAll('s')
      .where(sql<boolean>`s.receipt->>'status'='pending' and s.receipt->>'waiting' is null`)
      .where('s.expiresAt', '>', sql<Date>`statement_timestamp()`)
      .where((eb) =>
        eb.or([eb('s.leaseUntil', 'is', null), eb('s.leaseUntil', '<=', sql<Date>`statement_timestamp()`)]),
      )
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('expeditionSubmissions as prior')
              .select('prior.commandId')
              .whereRef('prior.worldId', '=', 's.worldId')
              .whereRef('prior.villageId', '=', 's.villageId')
              .whereRef('prior.receivedOrder', '<', 's.receivedOrder')
              .where(sql<boolean>`prior.receipt->>'status'='pending' and prior.receipt->>'waiting' is null`),
          ),
        ),
      )
      .orderBy('s.receivedOrder')
      .limit(1)
      .forUpdate('s')
      .skipLocked()
      .executeTakeFirst();
    if (!row) return;
    if (row.attempt >= 3) {
      await store(
        tx,
        row,
        terminal(
          row,
          'failed',
          'EXPEDITION_RETRIES_EXHAUSTED',
          'La préparation a été interrompue plusieurs fois. Réessayez.',
        ),
      );
      return;
    }
    return tx
      .updateTable('expeditionSubmissions')
      .set({
        attempt: row.attempt + 1,
        attemptToken: randomUUID(),
        leaseUntil: sql`statement_timestamp()+interval '10 seconds'`,
      })
      .where('worldId', '=', row.worldId)
      .where('villageId', '=', row.villageId)
      .where('commandId', '=', row.commandId)
      .returningAll()
      .executeTakeFirstOrThrow();
  });
}
/** Only the live attempt may renew, and never beyond the order's deadline. */
export async function renewExpeditionLease(db: Kysely<Database>, claim: Submission) {
  const changed = await db
    .updateTable('expeditionSubmissions')
    .set({ leaseUntil: sql`least(expires_at,statement_timestamp()+interval '10 seconds')` })
    .where('worldId', '=', claim.worldId)
    .where('villageId', '=', claim.villageId)
    .where('commandId', '=', claim.commandId)
    .where('attemptToken', '=', claim.attemptToken)
    .where(sql<boolean>`receipt->>'status'='pending'`)
    .where('leaseUntil', '>', sql<Date>`statement_timestamp()`)
    .where('expiresAt', '>', sql<Date>`statement_timestamp()`)
    .executeTakeFirst();
  return Number(changed.numUpdatedRows) === 1;
}
export async function expireExpeditions(db: Kysely<Database>) {
  await db.transaction().execute(async (tx) => {
    const rows = await tx
      .selectFrom('expeditionSubmissions')
      .selectAll()
      .where(sql<boolean>`receipt->>'status'='pending' and receipt->>'waiting' is null`)
      .where('expiresAt', '<=', sql<Date>`statement_timestamp()`)
      .orderBy('receivedOrder')
      .limit(64)
      .forUpdate()
      .skipLocked()
      .execute();
    for (const row of rows)
      await store(
        tx,
        row,
        terminal(row, 'failed', 'EXPEDITION_EXPIRED', 'La préparation a dépassé son délai. Réessayez.'),
      );
  });
}
/** How far from a touched building its nearest free cell is looked for, in cells. The follower of a
 * smoke ends within it: what `reachedSmoke` reads at its return. */
const BESIDE_REACH = SMOKE_REACH;
/** Where an exploration may end: the place itself, or the free cells nearest to it when it holds a
 * building (Tristan, 29 December). Several at the same distance: the route takes the handiest.
 * Water and what else cannot be walked is discarded by the route itself. */
export async function explorationGoals(
  db: Kysely<Database>,
  worldId: string,
  target: TravelCell,
): Promise<TravelCell[]> {
  const { free, taken } = await freeCellsAround(db, worldId, target);
  if (!taken) return [target];
  const nearest = Math.min(...free.map((c) => c.distance));
  return free.length ? free.filter((c) => c.distance === nearest).map((c) => c.cell) : [target];
}
/** A search that settled fewer cells before running out of ground never left the village it started
 * from, walled in by its own buildings: 64 cells by 64, far more than a village holds. */
const LEFT_HOME_CELLS = 4096;
/** How far from a neighbour's town hall the follower of its smoke stops, in cells. */
const SMOKE_DISTANCE = 6;
/** Around the neighbour, one free cell on each side: a wall or a lake must not hide it. */
export async function smokeGoals(db: Kysely<Database>, worldId: string, hall: TravelCell): Promise<TravelCell[]> {
  const { free } = await freeCellsAround(db, worldId, hall),
    sides = new Map<number, (typeof free)[number]>(),
    off = (distance: number) => Math.abs(Math.sqrt(distance) - SMOKE_DISTANCE);
  for (const cell of free) {
    const side = (Math.round(Math.atan2(cell.dy, cell.dx) / (Math.PI / 4)) + 8) % 8,
      best = sides.get(side);
    if (!best || off(cell.distance) < off(best.distance)) sides.set(side, cell);
  }
  return sides.size ? [...sides.values()].map((c) => c.cell) : [hall];
}
/** Cells without a building within `BESIDE_REACH`, and whether the place itself holds one. */
async function freeCellsAround(db: Kysely<Database>, worldId: string, target: TravelCell) {
  const world = await db
    .selectFrom('worlds')
    .select(['widthCells', 'heightCells'])
    .where('id', '=', worldId)
    .executeTakeFirstOrThrow();
  const near = (['widthCells', 'heightCells'] as const).map((size, axis) => {
    const at = axis ? target.cellY : target.cellX;
    return [
      ...new Set(
        Array.from({ length: 2 * BESIDE_REACH + 1 }, (_, i) => normalizeCell(at + i - BESIDE_REACH, world[size])),
      ),
    ];
  }) as [number[], number[]];
  const built = await db
    .selectFrom('worldCellOccupancies')
    .select(['cellX', 'cellY'])
    .where('worldId', '=', worldId)
    .where('buildingId', 'is not', null)
    .where('cellX', 'in', near[0])
    .where('cellY', 'in', near[1])
    .execute();
  const taken = new Set(built.map((c) => `${c.cellX}:${c.cellY}`));
  const free = near[0]
    .flatMap((cellX) => near[1].map((cellY) => ({ cellX, cellY })))
    .filter((c) => !taken.has(`${c.cellX}:${c.cellY}`))
    .map((cell) => {
      const dx = spawnDelta(cell.cellX, target.cellX, world.widthCells),
        dy = spawnDelta(cell.cellY, target.cellY, world.heightCells);
      return { cell, dx, dy, distance: dx ** 2 + dy ** 2 };
    });
  return { free, taken: taken.has(`${target.cellX}:${target.cellY}`) };
}
export interface PreparedExpedition {
  query: RouteQuery;
  revision: string;
  result: RouteResult;
  /** Chunks a found route depends on; without it, any change of the world discards the route. */
  certificate?: RouteCertificate;
  /** The smoke this route follows. */
  smoke?: SmokeSource;
}
export async function finaliseExpedition(
  db: Kysely<Database>,
  claim: Submission,
  prepared: PreparedExpedition,
  afterAdmission?: (tx: Transaction<Database>, activityId: string) => Promise<void>,
) {
  return spatialTransaction(db, async (tx) => {
    await sql`set local lock_timeout='500ms'`.execute(tx);
    await sql`set local statement_timeout='2s'`.execute(tx);
    // PostgreSQL 17 bounds the whole transaction, including successive statements.
    await sql`set local transaction_timeout='2s'`.execute(tx);
    const row = await tx
      .selectFrom('expeditionSubmissions')
      .selectAll()
      .where('worldId', '=', claim.worldId)
      .where('villageId', '=', claim.villageId)
      .where('commandId', '=', claim.commandId)
      .forUpdate()
      .executeTakeFirst();
    if (!row || !isPending(row) || row.attemptToken !== claim.attemptToken) return;
    const now = () => tx.selectNoFrom(sql<Date>`statement_timestamp()`.as('at')).executeTakeFirstOrThrow();
    if (row.expiresAt <= (await now()).at || !row.leaseUntil || row.leaseUntil <= (await now()).at) return;
    const economy = await beginVillageEconomy(tx, row.worldId, row.villageId, undefined, [], [], {
      // An admission, not a write: the prepared route's zones, shared (docs/VERROUS-2026-11-04.md).
      read: prepared.result.kind === 'found' ? prepared.result.path : [],
    });
    const village = await tx
      .selectFrom('villages')
      .innerJoin('worlds', 'worlds.id', 'villages.worldId')
      .select(['ownerAccountId', 'slug', 'widthCells', 'heightCells'])
      .where('villages.worldId', '=', row.worldId)
      .where('villages.id', '=', row.villageId)
      .executeTakeFirstOrThrow();
    if (village.ownerAccountId !== row.accountId) {
      await store(tx, row, terminal(row, 'rejected', 'VILLAGE_OWNER_CHANGED', 'Ce village ne vous appartient plus.'));
      return;
    }
    if (!row.leaseUntil || row.leaseUntil <= (await now()).at) return;
    // A found route holds as long as its own chunks do; a refusal has none, any change reopens it.
    const current =
      prepared.certificate && prepared.result.kind === 'found'
        ? certificateValid(await navigationVersions(tx, row.worldId), prepared.certificate)
        : (await navigationRevision(tx, row.worldId)) === prepared.revision;
    if (!current) {
      await tx
        .updateTable('expeditionSubmissions')
        .set({ leaseUntil: null, attemptToken: null })
        .where('worldId', '=', row.worldId)
        .where('villageId', '=', row.villageId)
        .where('commandId', '=', row.commandId)
        .execute();
      return;
    }
    if (row.expiresAt <= (await now()).at) {
      await store(tx, row, terminal(row, 'failed', 'EXPEDITION_EXPIRED', 'La préparation a dépassé son délai.'));
      return;
    }
    if (
      prepared.query.worldId !== row.worldId ||
      !prepared.query.contextId.startsWith(row.worldId + ':' + prepared.revision + ':')
    )
      throw Error('Contexte de navigation incohérent');
    if (prepared.result.kind === 'context-unavailable') {
      await store(
        tx,
        row,
        terminal(row, 'failed', 'EXPEDITION_CONTEXT_UNAVAILABLE', 'Le contexte de trajet est indisponible. Réessayez.'),
      );
      return;
    }
    if (row.request.followSmoke) {
      // Under the player's latch: two villages may follow the same smoke.
      const { accountId } = await lockScience(tx, economy),
        smoke = await smokeOf(tx, economy, economy.through);
      if (!smoke || smoke.underway) {
        await store(tx, row, noSmoke(row, smoke));
        return;
      }
      if (smoke.villageId !== prepared.smoke?.villageId) {
        // Another neighbour since the route was computed: prepared again.
        await tx
          .updateTable('expeditionSubmissions')
          .set({ leaseUntil: null, attemptToken: null })
          .where('worldId', '=', row.worldId)
          .where('villageId', '=', row.villageId)
          .where('commandId', '=', row.commandId)
          .execute();
        return;
      }
      // Lost only when the neighbour is the one out of reach. A village whose own doors or yard
      // are walled in is not: its search ends at once, or within its walls. Nor is a search that
      // ran out of time or of nodes, which a busy server, a cold context or a larger world does.
      // The smoke then stays, and the order ends below as any other that found no way.
      const result = prepared.result,
        noWay =
          result.kind === 'unreachable' &&
          (result.reason === 'endpoints' ? result.missing === 'goals' : result.visited >= LEFT_HOME_CELLS);
      if (noWay && prepared.query.starts.length) {
        await loseSmoke(tx, economy, accountId, smoke.villageId);
        await store(
          tx,
          row,
          terminal(row, 'failed', 'SMOKE_LOST', 'La fumée s’est dissipée avant le départ. Le cartographe reste ici.'),
        );
        return;
      }
    }
    if (prepared.result.kind !== 'found') {
      await store(
        tx,
        row,
        terminal(
          row,
          prepared.result.kind === 'unreachable' ? 'rejected' : 'failed',
          prepared.result.kind === 'unreachable' ? 'DESTINATION_UNREACHABLE' : 'ROUTE_BUDGET_EXCEEDED',
          prepared.result.kind === 'unreachable'
            ? prepared.result.reason === 'no-path'
              ? 'Aucun chemin praticable ne mène à ce lieu.'
              : 'Aucun chemin ne mène là-bas. Choisissez un autre endroit.'
            : 'La recherche n’a pas pu établir de trajet dans son budget.',
        ),
      );
      return;
    }
    const result = prepared.result;
    const validPath = result.path.every(
      (p) =>
        Number.isFinite(p.cellX) &&
        Number.isFinite(p.cellY) &&
        p.cellX >= 0 &&
        p.cellX < village.widthCells &&
        p.cellY >= 0 &&
        p.cellY < village.heightCells,
    );
    if (!validPath) throw Error('Chemin de navigation incohérent');
    if (
      result.contextId !== prepared.query.contextId ||
      result.policyVersion !== ROUTE_POLICY_VERSION ||
      result.movementProfileId !== 'pedestrian-v1' ||
      result.traversalConstraintsId !== prepared.query.traversalConstraintsId ||
      !result.path.length ||
      result.path.length > 8192 ||
      !prepared.query.goals.some(
        (g) => g.kind === 'point' && g.cellX === result.path.at(-1)!.cellX && g.cellY === result.path.at(-1)!.cellY,
      )
    )
      throw Error('Résultat de navigation incohérent');
    await sql`savepoint expedition_admission`.execute(tx);
    try {
      const { cellX, cellY } = result.path.at(-1)!,
        beside = cellX !== row.request.target.cellX || cellY !== row.request.target.cellY;
      const activityId = await scienceCommand(
        tx,
        economy,
        {
          ...row.request,
          target: { cellX, cellY },
          // Also for an order received before the budget of a smoke was set at its reception.
          ...(row.request.followSmoke ? { budgetSeconds: SMOKE_BUDGET_SECONDS } : {}),
        },
        result.path,
        prepared.smoke?.villageId,
      );
      if (typeof activityId !== 'string') throw Error('Admission sans activité');
      await afterAdmission?.(tx, activityId);
      const activity = await tx
        .selectFrom('scienceActivities')
        .select(['startedAt', 'completesAt', 'surveyCells'])
        .where('worldId', '=', row.worldId)
        .where('villageId', '=', row.villageId)
        .where('id', '=', activityId)
        .executeTakeFirstOrThrow();
      if (row.expiresAt <= (await now()).at)
        throw new HttpError(503, 'EXPEDITION_EXPIRED', 'La préparation a dépassé son délai.');
      await store(tx, row, {
        ...base(row),
        status: 'admitted',
        activityId,
        startedAt: activity.startedAt.toISOString(),
        completesAt: activity.completesAt.toISOString(),
        effectiveTarget: activity.surveyCells[0]!,
        ...(beside && activity.surveyCells[0]!.cellX === cellX && activity.surveyCells[0]!.cellY === cellY
          ? { besideTarget: true as const }
          : {}),
      });
      await sql`release savepoint expedition_admission`.execute(tx);
    } catch (error) {
      await sql`rollback to savepoint expedition_admission`.execute(tx);
      await sql`release savepoint expedition_admission`.execute(tx);
      if (!(error instanceof HttpError) || error.statusCode >= 500) throw error;
      if (
        error.code === 'CARTOGRAPHERS_UNAVAILABLE' &&
        row.request.restOnTheWay &&
        // Written here: an order must not resume on a sleeper the table still shows awake. Its waking is due.
        (await reconcileRestHousing(tx, row.worldId, row.villageId, economy.through)).some((c) => c.cartographer)
      ) {
        await store(tx, row, { ...base(row), status: 'pending', waiting: true });
        return;
      }
      await store(tx, row, terminal(row, 'rejected', error.code, error.message));
    }
  });
}
const noSmoke = (row: Submission, smoke: SmokeSource | null) =>
  smoke
    ? terminal(row, 'rejected', 'SMOKE_FOLLOWED', 'Un cartographe suit déjà cette fumée.')
    : terminal(row, 'rejected', 'NO_SMOKE', 'Il n’y a plus de fumée à l’horizon.');
/** Between two rings, one look in case a ring was lost. */
const EXPEDITION_SAFETY_MS = 5_000;
/** While a submission is being prepared (expiry, lease to take over, compute
 * pool held by a read), or when nothing can ring. */
const EXPEDITION_LOOK_MS = 250;

export class ExpeditionCoordinator {
  private rung = false;
  private unlisten: (() => void) | undefined;
  private ticking = false;
  private stopped = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private flights = new Set<Promise<void>>();
  private manifests = new Map<string, NavigationData['accesses']>();
  constructor(
    private db: Kysely<Database>,
    private compute: NavigationExecutor = new NavigationCompute(),
    private onError: (e: unknown) => void = () => {},
    private bell?: WorkBell,
  ) {}
  private lastTickAt: string | null = null;
  private lastErrorAt: string | null = null;
  get observation() {
    return {
      stopped: this.stopped,
      active: this.flights.size,
      lastTickAt: this.lastTickAt,
      lastErrorAt: this.lastErrorAt,
    };
  }
  start() {
    this.stopped = false;
    this.unlisten ??= this.bell?.listen(() => {
      this.rung = true;
      if (!this.ticking) this.schedule(0);
    });
    void this.tick();
    return () => this.close();
  }
  private schedule(delayMs: number) {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), delayMs);
  }
  private async tick() {
    if (this.stopped || this.ticking) return;
    this.ticking = true;
    // Cleared before the look: a ring during it brings another one.
    this.rung = false;
    let pending = true;
    try {
      // One look for both: idle, the coordinator asks nothing else.
      const { rows } = await sql<{ live: boolean; waiting: boolean }>`
        select expires_at > statement_timestamp() and not (${isWaiting}) as live, ${isWaiting} as waiting
        from expedition_submissions where receipt->>'status'='pending'
        group by 1, 2`.execute(this.db);
      const resumed = rows.some((row) => row.waiting) ? await resumeExpeditions(this.db) : 0;
      pending = resumed > 0 || rows.some((row) => !row.waiting);
      if (this.compute instanceof NavigationCompute)
        this.compute.setExpeditionDemand(this.compute.observing && (resumed > 0 || rows.some((row) => row.live)));
      if (pending) await expireExpeditions(this.db);
      while (pending && this.compute.available && this.flights.size < 2) {
        const claim = await acquireExpedition(this.db);
        if (!claim) break;
        const flight = this.process(claim)
          .catch(this.onError)
          .finally(() => {
            this.flights.delete(flight);
            this.schedule(0);
          });
        this.flights.add(flight);
      }
      this.lastTickAt = new Date().toISOString();
    } catch (error) {
      this.lastErrorAt = new Date().toISOString();
      this.onError(error);
    }
    this.ticking = false;
    this.schedule(this.rung ? 0 : pending || !this.bell?.connected ? EXPEDITION_LOOK_MS : EXPEDITION_SAFETY_MS);
  }
  async process(claim: Submission) {
    let prepared: PreparedExpedition | undefined,
      manifest: NavigationVersions | undefined,
      renewing: Promise<unknown> | undefined;
    const heartbeat = setInterval(() => {
      if (!renewing)
        renewing = renewExpeditionLease(this.db, claim)
          .catch(this.onError)
          .finally(() => {
            renewing = undefined;
          });
    }, 3000);
    heartbeat.unref();
    try {
      let smoke: SmokeSource | null = null;
      if (claim.request.followSmoke) {
        smoke = await smokeOf(this.db, claim, new Date());
        if (!smoke || smoke.underway) {
          const refusal = noSmoke(claim, smoke);
          await this.db.transaction().execute(async (tx) => {
            const current = await tx
              .selectFrom('expeditionSubmissions')
              .selectAll()
              .where('worldId', '=', claim.worldId)
              .where('villageId', '=', claim.villageId)
              .where('commandId', '=', claim.commandId)
              .forUpdate()
              .executeTakeFirst();
            if (current && isPending(current) && current.attemptToken === claim.attemptToken)
              await store(tx, current, refusal);
          });
          return;
        }
      }
      const result = await this.compute.run(async (known) => {
        const context = await loadNavigationContext(
          this.db,
          claim.worldId,
          known.sources,
          new Set([...known.contexts].filter((id) => this.manifests.has(id))),
        );
        if (context.data) {
          this.manifests.set(context.contextId, context.data.accesses);
          while (this.manifests.size > 4) this.manifests.delete(this.manifests.keys().next().value!);
        }
        const hall = await this.db
          .selectFrom('buildings')
          .select('id')
          .where('worldId', '=', claim.worldId)
          .where('villageId', '=', claim.villageId)
          .where('buildingType', '=', 'town-hall')
          .executeTakeFirst();
        manifest = context.manifest;
        const starts = (this.manifests.get(context.contextId) ?? [])
          .filter((a) => a.buildingId === hall?.id)
          .map((a) => ({ kind: 'access' as const, accessId: a.id }));
        // A survey keeps its place: that one is known, and is a resource.
        const goals = smoke
          ? await smokeGoals(this.db, claim.worldId, smoke.cell)
          : claim.request.action === 'explore'
            ? await explorationGoals(this.db, claim.worldId, claim.request.target)
            : [claim.request.target];
        const query: RouteQuery = {
          worldId: claim.worldId,
          contextId: context.contextId,
          policyVersion: ROUTE_POLICY_VERSION,
          movementProfileId: 'pedestrian-v1',
          traversalConstraintsId: 'none',
          starts,
          goals: goals.map((cell) => ({ kind: 'point', ...cell })),
          limits: { maxNodes: 262144, maxDurationMs: 5000 },
        };
        prepared = { query, revision: context.revision, result: { kind: 'context-unavailable', visited: 0 } };
        return { query, ...(context.data ? { data: context.data } : {}) };
      });
      if (prepared && manifest)
        await finaliseExpedition(this.db, claim, {
          ...prepared,
          result,
          ...(smoke ? { smoke } : {}),
          ...(result.kind === 'found'
            ? { certificate: { namespace: manifest.namespace, dependencies: routeDependencies(manifest, result.path) } }
            : {}),
        });
    } catch (error) {
      await this.db.transaction().execute(async (tx) => {
        const current = await tx
          .selectFrom('expeditionSubmissions')
          .selectAll()
          .where('worldId', '=', claim.worldId)
          .where('villageId', '=', claim.villageId)
          .where('commandId', '=', claim.commandId)
          .forUpdate()
          .executeTakeFirst();
        if (!current || !isPending(current) || current.attemptToken !== claim.attemptToken) return;
        if (current.attempt >= 3)
          await store(
            tx,
            current,
            terminal(current, 'failed', 'EXPEDITION_COMPUTE_FAILED', 'La préparation a été interrompue. Réessayez.'),
          );
        else
          await tx
            .updateTable('expeditionSubmissions')
            .set({ attemptToken: null, leaseUntil: null })
            .where('worldId', '=', claim.worldId)
            .where('villageId', '=', claim.villageId)
            .where('commandId', '=', claim.commandId)
            .execute();
      });
      this.onError(error);
    } finally {
      clearInterval(heartbeat);
      await renewing;
    }
  }
  async close() {
    this.stopped = true;
    this.unlisten?.();
    this.unlisten = undefined;
    if (this.timer) clearTimeout(this.timer);
    await this.compute.close();
    await Promise.allSettled([...this.flights]);
  }
}

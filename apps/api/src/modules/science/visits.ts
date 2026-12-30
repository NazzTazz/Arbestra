import { sql, type Transaction } from 'kysely';
import { OFFERING_MAX_AMOUNT, segmentCost, spawnDelta, type Offering, type TravelCell } from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { HttpError } from '../../errors.js';
import type { VillageEconomy } from '../villages/reconcile-economy.js';
import { tradeCredit, tradeDebit } from '../villages/trade-economy.js';
import { materializeCohorts } from '../population/work.js';
import { planFatigue, type Rest } from './stages.js';
import { normalizeCell } from '../worlds/coordinates.js';

/** A traveller stops when the way out passes this close to a neighbour's building. */
export const VISIT_RADIUS = 16;
export const CAMP_MS = 48 * 60 * 60 * 1000;
export const VISITORS_PER_VILLAGE = 3;
/** What a host's meal gives back, as two ordinary meals. */
const MEAL_ENERGY = 2;
export const VISIT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

type World = { widthCells: number; heightCells: number };
export type HostCell = TravelCell & { villageId: string };
export interface Camp {
  hostVillageId: string;
  cell: TravelCell;
  /** Share of the way out already walked at the camp, 0 to 1. */
  progress: number;
}

const bucketsOf = (size: number) => Math.ceil(size / VISIT_RADIUS);
const bucket = (cell: TravelCell, world: World) =>
  Math.floor(cell.cellX / VISIT_RADIUS) * bucketsOf(world.heightCells) + Math.floor(cell.cellY / VISIT_RADIUS);
/** The cell's bucket and its neighbours on the torus: everything within the radius. */
function around(cell: TravelCell, world: World): number[] {
  const columns = bucketsOf(world.widthCells),
    rows = bucketsOf(world.heightCells),
    x = Math.floor(cell.cellX / VISIT_RADIUS),
    y = Math.floor(cell.cellY / VISIT_RADIUS),
    // A world that is no multiple of the radius ends on a shorter bucket: look one further.
    reachX = world.widthCells % VISIT_RADIUS ? 2 : 1,
    reachY = world.heightCells % VISIT_RADIUS ? 2 : 1,
    result = new Set<number>();
  for (let dx = -reachX; dx <= reachX; dx++)
    for (let dy = -reachY; dy <= reachY; dy++)
      result.add(((((x + dx) % columns) + columns) % columns) * rows + ((((y + dy) % rows) + rows) % rows));
  return [...result];
}
const distance = (a: TravelCell, b: TravelCell, world: World) =>
  Math.hypot(spawnDelta(a.cellX, b.cellX, world.widthCells), spawnDelta(a.cellY, b.cellY, world.heightCells));

/** Cells crossed on the way out, at most one cell apart, with the share walked.
 * Spread by length, as a recall and the client spread the engaged duration. */
export function outwardCells(
  outward: readonly TravelCell[],
  world: World,
): Array<{ cell: TravelCell; progress: number }> {
  const round = (x: number, y: number) => ({
    cellX: normalizeCell(Math.round(x), world.widthCells),
    cellY: normalizeCell(Math.round(y), world.heightCells),
  });
  const samples = [{ cell: round(outward[0]!.cellX, outward[0]!.cellY), walked: 0 }];
  let walked = 0;
  for (let i = 1; i < outward.length; i++) {
    const a = outward[i - 1]!,
      b = outward[i]!,
      length = segmentCost(a, b, world),
      steps = Math.ceil(length);
    for (let step = 1; step <= steps; step++)
      samples.push({
        cell: round(
          a.cellX + (spawnDelta(b.cellX, a.cellX, world.widthCells) * step) / steps,
          a.cellY + (spawnDelta(b.cellY, a.cellY, world.heightCells) * step) / steps,
        ),
        walked: walked + (length * step) / steps,
      });
    walked += length;
  }
  return samples.map((s) => ({ cell: s.cell, progress: walked ? s.walked / walked : 0 }));
}

/** The first village crossed, and the cell of the way out closest to its buildings. */
export function chooseCamp(outward: readonly TravelCell[], world: World, hosts: readonly HostCell[]): Camp | null {
  const cells = new Map<number, HostCell[]>();
  for (const cell of hosts) {
    const key = bucket(cell, world),
      list = cells.get(key);
    if (list) list.push(cell);
    else cells.set(key, [cell]);
  }
  let best: (Camp & { distance: number }) | null = null;
  for (const { cell, progress } of outwardCells(outward, world)) {
    // The first cell in reach settles the host; the next ones only bring the camp closer to it.
    const chosen: string | undefined = best?.hostVillageId;
    for (const key of around(cell, world))
      for (const host of cells.get(key) ?? []) {
        if (chosen !== undefined && host.villageId !== chosen) continue;
        const d = distance(cell, host, world);
        if (d > VISIT_RADIUS) continue;
        if (!best || d < best.distance || (!chosen && d === best.distance && host.villageId < best.hostVillageId))
          best = { hostVillageId: host.villageId, cell, progress, distance: d };
      }
  }
  return best && { hostVillageId: best.hostVillageId, cell: best.cell, progress: best.progress };
}

/** Chosen once at the departure, the way being known. Other villages are read,
 * never locked: the arrival checks again. */
export async function planVisit(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  accountId: string,
  world: World,
  trip: {
    activityId: string;
    outward: readonly TravelCell[];
    transportMs: number;
    /** Following a smoke: no other village stops the traveller. */
    hostVillageId?: string | undefined;
  },
) {
  const near = [...new Set(outwardCells(trip.outward, world).flatMap(({ cell }) => around(cell, world)))];
  const { rows } = await sql<HostCell>`
    select o.cell_x, o.cell_y, b.village_id from villages v
      join buildings b on b.world_id = v.world_id and b.village_id = v.id
      join world_cell_occupancies o on o.world_id = b.world_id and o.building_id = b.id
    where v.world_id = ${economy.worldId} and v.owner_account_id <> ${accountId}
      and v.id = coalesce(${trip.hostVillageId ?? null}::uuid, v.id)
      and (o.cell_x / ${VISIT_RADIUS}::integer) * ${bucketsOf(world.heightCells)}::integer
        + o.cell_y / ${VISIT_RADIUS}::integer = any(${near}::integer[])`.execute(tx);
  const camp = chooseCamp(trip.outward, world, rows);
  if (!camp) return;
  const arrivesAt = new Date(economy.through.getTime() + Math.round(trip.transportMs * camp.progress));
  await tx
    .insertInto('scienceVisits')
    .values({
      worldId: economy.worldId,
      villageId: economy.villageId,
      accountId,
      activityId: trip.activityId,
      hostVillageId: camp.hostVillageId,
      campCellX: camp.cell.cellX,
      campCellY: camp.cell.cellY,
      arrivesAt,
      leavesAt: null,
    })
    .execute();
  return arrivesAt;
}

/** Held until the end of the transaction: the host may be answering. */
export function visitOf(tx: Transaction<Database>, worldId: string, activityId: string) {
  return tx
    .selectFrom('scienceVisits')
    .selectAll()
    .where('worldId', '=', worldId)
    .where('activityId', '=', activityId)
    .forUpdate()
    .executeTakeFirst();
}

/** The caller holds the traveller's village and science. The host is only read:
 * its village still stands near the camp, has room, and did not receive this
 * player in the last day. Otherwise the traveller walks on, on time. */
async function hostWelcomes(
  tx: Transaction<Database>,
  worldId: string,
  visit: { id: string; accountId: string; hostVillageId: string | null; campCellX: number; campCellY: number },
  at: Date,
) {
  if (!visit.hostVillageId) return false;
  // Arrivals of one world count the visitors one after the other. A leaf lock:
  // nothing below waits for another village.
  await sql`select pg_advisory_xact_lock(hashtextextended(${'science-visits:' + worldId}, 0))`.execute(tx);
  const { rows } = await sql<{ welcome: boolean }>`
    select exists (
      select 1 from villages v
        join worlds w on w.id = v.world_id
        join buildings b on b.world_id = v.world_id and b.village_id = v.id
        join world_cell_occupancies o on o.world_id = b.world_id and o.building_id = b.id
        cross join lateral (select abs(o.cell_x - ${visit.campCellX}::integer) as x, abs(o.cell_y - ${visit.campCellY}::integer) as y) d
      where v.world_id = ${worldId} and v.id = ${visit.hostVillageId} and v.owner_account_id <> ${visit.accountId}
        and power(least(d.x, w.width_cells - d.x), 2) + power(least(d.y, w.height_cells - d.y), 2)
          <= ${VISIT_RADIUS ** 2}::integer
    ) and (
      select count(*) filter (where s.leaves_at > ${at}) < ${VISITORS_PER_VILLAGE}
        and count(*) filter (where s.account_id = ${visit.accountId}
          and s.arrives_at > ${new Date(at.getTime() - VISIT_COOLDOWN_MS)}) = 0
      from science_visits s
      where s.world_id = ${worldId} and s.host_village_id = ${visit.hostVillageId} and s.status = 'arrived'
    ) as welcome`.execute(tx);
  return rows[0]!.welcome;
}

/** Called in chronological order with the village's other due transitions.
 * Returns the expedition when the traveller camps: its deadlines have moved. */
export async function arriveAt(tx: Transaction<Database>, economy: VillageEconomy, id: string, at: Date) {
  const visit = await tx
    .selectFrom('scienceVisits')
    .selectAll()
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (!visit || visit.status !== 'planned' || visit.arrivesAt.getTime() !== at.getTime()) return null;
  const settle = (values: { status: 'arrived' | 'passed'; leavesAt: Date | null }) =>
    tx
      .updateTable('scienceVisits')
      .set(values)
      .where('worldId', '=', economy.worldId)
      .where('id', '=', visit.id)
      .execute();
  if (!(await hostWelcomes(tx, economy.worldId, visit, at))) {
    await settle({ status: 'passed', leavesAt: null });
    return null;
  }
  const leavesAt = new Date(at.getTime() + CAMP_MS);
  await settle({ status: 'arrived', leavesAt });
  await materializeCohorts(tx, economy.worldId, economy.villageId, at);
  await setEnergyClock(tx, economy, visit.activityId, leavesAt);
  await tx
    .updateTable('scienceActivities')
    .set({
      completesAt: sql<Date>`completes_at + ${CAMP_MS}::integer * interval '1 millisecond'`,
      // Fatigue waits for the end of the camp too.
      stageAt: sql<Date | null>`stage_at + ${CAMP_MS}::integer * interval '1 millisecond'`,
    })
    .where('worldId', '=', economy.worldId)
    .where('id', '=', visit.activityId)
    .execute();
  return visit.activityId;
}

/** Camping does not tire: the energy of the cartographer stands still until its
 * clock, set at the end of the camp. */
export async function setEnergyClock(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  activityId: string,
  energyUpdatedAt: Date,
) {
  await tx
    .updateTable('populationCohorts')
    .set({ energyUpdatedAt })
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('scienceActivityId', '=', activityId)
    .execute();
}

/** Time really walked or surveyed `elapsed` after the departure: a camp does not count. */
export async function recallVisit(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  activity: { id: string; startedAt: Date },
  turnsBack: (travelledMs: number) => boolean,
): Promise<number> {
  const elapsed = economy.through.getTime() - activity.startedAt.getTime(),
    visit = await visitOf(tx, economy.worldId, activity.id);
  if (!visit || visit.status === 'passed' || visit.status === 'recalled') return elapsed;
  if (visit.status === 'planned') {
    if (turnsBack(elapsed))
      await tx
        .updateTable('scienceVisits')
        .set({ status: 'recalled' })
        .where('worldId', '=', economy.worldId)
        .where('id', '=', visit.id)
        .execute();
    return elapsed;
  }
  if (visit.settledAt) return elapsed - (visit.leavesAt!.getTime() - visit.arrivesAt.getTime());
  // Camping still, or sent on its way by the host a moment ago.
  await settleDeparture(tx, economy, visit, visit.answer ? visit.leavesAt! : economy.through);
  return visit.arrivesAt.getTime() - activity.startedAt.getTime();
}

/** The camp ends at `at`: what the host's welcome is worth, and a return sooner
 * by what is left of the 48 hours. Under the traveller's village lock. */
async function settleDeparture(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  visit: NonNullable<Awaited<ReturnType<typeof visitOf>>>,
  at: Date,
) {
  await tx
    .updateTable('scienceVisits')
    .set({ leavesAt: at, settledAt: at })
    .where('worldId', '=', economy.worldId)
    .where('id', '=', visit.id)
    .execute();
  const sooner = Math.max(0, visit.arrivesAt.getTime() + CAMP_MS - at.getTime()),
    activity = await tx
      .updateTable('scienceActivities')
      .set({
        completesAt: sql<Date>`completes_at - ${sooner}::integer * interval '1 millisecond'`,
        stageAt: sql<Date | null>`stage_at - ${sooner}::integer * interval '1 millisecond'`,
      })
      .where('worldId', '=', economy.worldId)
      .where('id', '=', visit.activityId)
      .returning(['id', 'completesAt', 'stageAt'])
      .executeTakeFirstOrThrow();
  await tx
    .updateTable('populationCohorts')
    .set({
      energyUpdatedAt: at,
      ...(visit.lodgedAt
        ? { energy: 10, energyProgress: 0, foodUsedSinceRest: 0 }
        : visit.answer === 'meal'
          ? {
              energyProgress: sql<number>`case when energy >= ${10 - MEAL_ENERGY} then 0 else energy_progress end`,
              energy: sql<number>`least(10, energy + ${MEAL_ENERGY}::integer)`,
            }
          : {}),
    })
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('scienceActivityId', '=', visit.activityId)
    .execute();
  if (activity.stageAt) await planFatigue(tx, economy, activity, at);
}

/** The visitor strikes its camp: after 48 hours, or once the host has answered.
 * Called in chronological order with the village's other due transitions. */
export async function leaveAt(tx: Transaction<Database>, economy: VillageEconomy, id: string, at: Date) {
  const visit = await tx
    .selectFrom('scienceVisits')
    .selectAll()
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (!visit || visit.status !== 'arrived' || visit.settledAt) return null;
  // Answered since the deadline was read: the new one is served next.
  if (visit.leavesAt!.getTime() === at.getTime()) await settleDeparture(tx, economy, visit, at);
  return visit.activityId;
}

/** The canonical form of an offering, or a clear refusal. */
export function offeringOf(input: Offering | undefined): Offering | null {
  if (!input?.length) return null;
  if (new Set(input.map((o) => o.resourceCode)).size !== input.length)
    throw new HttpError(400, 'OFFERING_DUPLICATE', 'Chaque ressource ne peut figurer qu’une fois dans l’offrande.');
  if (input.reduce((n, o) => n + o.amount, 0) > OFFERING_MAX_AMOUNT)
    throw new HttpError(400, 'OFFERING_TOO_HEAVY', `Une offrande pèse ${OFFERING_MAX_AMOUNT} unités au plus.`);
  return input
    .map((o) => ({ resourceCode: o.resourceCode, amount: o.amount }))
    .sort((a, b) => (a.resourceCode < b.resourceCode ? -1 : 1));
}

/** What the traveller takes along, or a clear refusal. */
export function luggageOf(input: {
  stopAtNeighbours?: boolean;
  offering?: Offering;
  restOnTheWay?: boolean;
  provisions?: number;
}): Offering | null {
  const offering = offeringOf(input.offering);
  if (offering && !input.stopAtNeighbours)
    throw new HttpError(400, 'OFFERING_WITHOUT_STOP', 'Une offrande suppose de s’arrêter chez les voisins.');
  if (input.provisions && !input.restOnTheWay)
    throw new HttpError(400, 'PROVISIONS_WITHOUT_STAGES', 'Les carottes de route supposent un voyage par étapes.');
  return offering;
}

/** The carrots asked for the way, or those the stock holds once the offering is taken: a village without
 * any still explores (Tristan, 30 December). */
export async function packedCarrots(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  asked: number | undefined,
  offering: Offering | null,
): Promise<number> {
  if (!asked) return 0;
  const row = await tx
      .selectFrom('villageResources')
      .select('amount')
      .where('worldId', '=', economy.worldId)
      .where('villageId', '=', economy.villageId)
      .where('resourceCode', '=', 'carrot')
      .executeTakeFirst(),
    offered = offering?.find((o) => o.resourceCode === 'carrot')?.amount ?? 0;
  return Math.max(0, Math.min(asked, Math.floor(Number(row?.amount ?? 0)) - offered));
}

/** Leaves the stock with the cartographer. */
export async function takeOffering(tx: Transaction<Database>, economy: VillageEconomy, offering: Offering) {
  const known = await tx
    .selectFrom('villageResources')
    .select('resourceCode')
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where(
      'resourceCode',
      'in',
      offering.map((o) => o.resourceCode),
    )
    .execute();
  if (known.length !== offering.length) throw new HttpError(409, 'TRADE_STOCK', 'Stock disponible insuffisant.');
  for (const { resourceCode, amount } of offering) await tradeDebit(tx, economy, resourceCode, amount);
}

/** Comes back with the cartographer: once, with the transition that ends the expedition. */
export async function returnOffering(tx: Transaction<Database>, economy: VillageEconomy, offering: Offering, at: Date) {
  for (const { resourceCode, amount } of offering)
    await tradeCredit(tx, { ...economy, through: at }, resourceCode, amount);
}

type Trip = { id: string; kind: string; offering: Offering | null; provisions: number; rests: Rest[] };
export const expeditionIds = (rows: readonly Trip[]) =>
  rows.filter((row) => row.kind === 'survey' || row.kind === 'exploration').map((row) => row.id);
/** Only present when there is something to tell: other activities keep their former shape. */
export function voyageView(row: Trip, camps: Awaited<ReturnType<typeof readCamps>>) {
  const camp = camps.get(row.id);
  return {
    ...(camp ? { camp } : {}),
    ...(row.offering ? { offering: row.offering } : {}),
    ...(row.provisions ? { provisions: row.provisions } : {}),
    ...(row.rests.length ? { rests: row.rests } : {}),
  };
}

/** What the traveller's player knows of the stop: that it happens, never where or at whom. */
export async function readCamps(tx: Transaction<Database>, worldId: string, activityIds: readonly string[]) {
  const camps = new Map<string, { arrivesAt: string; leavesAt: string }>();
  if (!activityIds.length) return camps;
  const rows = await tx
    .selectFrom('scienceVisits')
    .select(['activityId', 'arrivesAt', 'leavesAt'])
    .where('worldId', '=', worldId)
    .where('activityId', 'in', [...activityIds])
    .where('status', '=', 'arrived')
    .execute();
  for (const row of rows)
    camps.set(row.activityId, { arrivesAt: row.arrivesAt.toISOString(), leavesAt: row.leavesAt!.toISOString() });
  return camps;
}

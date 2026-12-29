import { sql, type Transaction } from 'kysely';
import { spawnDelta, type Rumour, type TravelCell, type Voyage } from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { outwardCells } from './visits.js';

/** What a traveller notices on each side of its way. */
const SIGHT = 16;
/** Nothing closer to the traveller's own villages is ever told: its origin stays secret. */
const SECRET_RADIUS = 32;
/** Closer than that, the host has the deposit under its nose. */
const WORTH_TELLING = 20;
const DIRECTIONS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'] as const;

/** Eight winds, and tens of cells: enough to go and look, not to know where. */
export function rumourFrom(camp: TravelCell, place: TravelCell, world: { widthCells: number; heightCells: number }) {
  const x = spawnDelta(place.cellX, camp.cellX, world.widthCells),
    y = spawnDelta(place.cellY, camp.cellY, world.heightCells);
  return {
    direction: DIRECTIONS[(Math.round(Math.atan2(y, x) / (Math.PI / 4)) + 8) % 8]!,
    distance: Math.max(10, Math.round(Math.hypot(x, y) / 10) * 10),
  };
}

/** The nearest rock seen before the camp. Read under the host's lock, nothing is written. */
export async function rumourOf(
  tx: Transaction<Database>,
  worldId: string,
  visit: { activityId: string; accountId: string; campCellX: number; campCellY: number },
): Promise<Rumour | null> {
  const { pathCells, target, ...world } = await tx
    .selectFrom('scienceActivities')
    .innerJoin('worlds', 'worlds.id', 'scienceActivities.worldId')
    .select(['pathCells', sql<TravelCell | null>`survey_cells -> 0`.as('target'), 'widthCells', 'heightCells'])
    .where('worldId', '=', worldId)
    .where('scienceActivities.id', '=', visit.activityId)
    .executeTakeFirstOrThrow();
  const camp = { cellX: visit.campCellX, cellY: visit.campCellY },
    // The way back repeats the way out: the first passage by the camp ends what was seen.
    crossed = pathCells.length ? outwardCells(pathCells, world).map(({ cell }) => cell) : [],
    end = crossed.findIndex((cell) => cell.cellX === camp.cellX && cell.cellY === camp.cellY),
    // One cell in eight is enough for a sight of sixteen.
    seen = (end < 0 ? [] : crossed.slice(0, end + 1)).filter((_, i) => i % 8 === 0);
  if (!seen.length || !target) return null;
  const apart = (ax: string, bx: string, ay: string, by: string) => sql`
    power(least(abs(${sql.ref(ax)} - ${sql.ref(bx)}), ${world.widthCells}::integer - abs(${sql.ref(ax)} - ${sql.ref(bx)})), 2)
    + power(least(abs(${sql.ref(ay)} - ${sql.ref(by)}), ${world.heightCells}::integer - abs(${sql.ref(ay)} - ${sql.ref(by)})), 2)`;
  const { rows } = await sql<TravelCell>`
    select d.cell_x, d.cell_y from stone_deposits d
      cross join (select ${camp.cellX}::integer as cell_x, ${camp.cellY}::integer as cell_y) camp
    where d.world_id = ${worldId} and d.remaining_amount > d.reserved_amount
      and exists (select 1 from unnest(${seen.map((c) => c.cellX)}::integer[], ${seen.map((c) => c.cellY)}::integer[])
        as s(cell_x, cell_y) where ${apart('d.cellX', 's.cellX', 'd.cellY', 's.cellY')} <= ${SIGHT ** 2}::integer)
      and not exists (select 1 from villages v where v.world_id = d.world_id and v.owner_account_id = ${visit.accountId}
        and ${apart('d.cellX', 'v.anchorCellX', 'd.cellY', 'v.anchorCellY')} < ${SECRET_RADIUS ** 2}::integer)
      and ${apart('d.cellX', 'camp.cellX', 'd.cellY', 'camp.cellY')} >= ${WORTH_TELLING ** 2}::integer
    order by ${apart('d.cellX', 'camp.cellX', 'd.cellY', 'camp.cellY')}, d.feature_id limit 1`.execute(tx);
  return rows[0] ? { resourceCode: 'stone', ...rumourFrom(camp, rows[0], world) } : null;
}

const VOYAGE_MEMORY_DAYS = 7;
/** Stops of the expeditions come home lately. One still on its way says nothing of its host. */
export async function readVoyages(
  tx: Transaction<Database>,
  worldId: string,
  accountId: string,
  through: Date,
): Promise<Voyage[]> {
  const rows = await tx
    .selectFrom('scienceVisits')
    .innerJoin('scienceActivities', 'scienceActivities.id', 'scienceVisits.activityId')
    .leftJoin('villages', 'villages.id', 'scienceVisits.hostVillageId')
    .select([
      'scienceVisits.activityId',
      'scienceVisits.villageId',
      'scienceVisits.lodgedAt',
      'scienceVisits.answer',
      'scienceVisits.offeringGivenAt',
      'scienceActivities.offering',
      'scienceActivities.completedAt',
      'villages.name',
    ])
    .where('scienceVisits.worldId', '=', worldId)
    .where('scienceVisits.accountId', '=', accountId)
    .where('scienceVisits.status', '=', 'arrived')
    .where('scienceVisits.settledAt', 'is not', null)
    .where('scienceActivities.status', '=', 'completed')
    .where('scienceActivities.completedAt', '>', new Date(through.getTime() - VOYAGE_MEMORY_DAYS * 86_400_000))
    .orderBy('scienceActivities.completedAt', 'desc')
    .orderBy('scienceVisits.activityId')
    .limit(20)
    .execute();
  return rows.map((row) => ({
    activityId: row.activityId,
    villageId: row.villageId,
    returnedAt: row.completedAt!.toISOString(),
    hostName: row.name,
    lodged: row.lodgedAt !== null,
    answer: row.answer,
    offering: row.offering ? (row.offeringGivenAt ? 'given' : 'returned') : null,
  }));
}

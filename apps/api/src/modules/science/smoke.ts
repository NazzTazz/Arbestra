import { sql, type Kysely, type Transaction } from 'kysely';
import { spawnDelta, type Smoke, type TravelCell } from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import type { VillageEconomy } from '../villages/reconcile-economy.js';

/** No way was found: this neighbour's smoke stays away that long, and the next one shows. */
export const LOST_SMOKE_MS = 7 * 24 * 60 * 60 * 1000;

/** A smoke is followed to its end: the longest budget an expedition may have, whatever the order says. */
export const SMOKE_BUDGET_SECONDS = 86_400;
/** How far from a neighbour's hall its follower ends, at most: where its goals are looked for, in cells. */
export const SMOKE_REACH = 8;
/** Whether the place a follower surveyed is the neighbour's: a way cut short meets nobody. */
export const reachedSmoke = (
  cell: TravelCell,
  hall: TravelCell,
  world: { widthCells: number; heightCells: number },
): boolean =>
  Math.abs(spawnDelta(cell.cellX, hall.cellX, world.widthCells)) <= SMOKE_REACH &&
  Math.abs(spawnDelta(cell.cellY, hall.cellY, world.heightCells)) <= SMOKE_REACH;

export interface SmokeSource {
  /** Never sent to the player: only `smokeView` is. */
  villageId: string;
  cell: TravelCell;
  direction: number;
  underway: boolean;
}

/** The nearest neighbour this player has never met, or the one a cartographer is on its way to. */
export async function smokeOf(
  db: Kysely<Database>,
  village: { worldId: string; villageId: string },
  through: Date,
): Promise<SmokeSource | null> {
  const { rows } = await sql<{
    id: string;
    x: number;
    y: number;
    fromX: number;
    fromY: number;
    width: number;
    height: number;
    underway: boolean;
  }>`
    select v.id, v.anchor_cell_x as x, v.anchor_cell_y as y, me.anchor_cell_x as from_x, me.anchor_cell_y as from_y,
      w.width_cells as width, w.height_cells as height, trip.smoke_village_id is not null as underway
    from villages me
      join worlds w on w.id = me.world_id
      left join player_science p on p.world_id = me.world_id and p.account_id = me.owner_account_id
      left join lateral (select a.smoke_village_id from science_activities a
        where a.world_id = me.world_id and a.account_id = me.owner_account_id
          and a.status = 'in-progress' and a.smoke_village_id is not null
        order by a.started_at, a.id limit 1) trip on true
      join villages v on v.world_id = me.world_id and v.owner_account_id <> me.owner_account_id
      cross join lateral (select abs(v.anchor_cell_x - me.anchor_cell_x) as x,
        abs(v.anchor_cell_y - me.anchor_cell_y) as y) d
    where me.world_id = ${village.worldId} and me.id = ${village.villageId}
      and case when trip.smoke_village_id is not null then v.id = trip.smoke_village_id
        else not exists (select 1 from science_village_reports r
            where r.world_id = me.world_id and r.account_id = me.owner_account_id and r.village_id = v.id)
          and coalesce((p.lost_smokes ->> v.id::text)::timestamptz, '-infinity')
            <= ${new Date(through.getTime() - LOST_SMOKE_MS)}::timestamptz
        end
    order by power(least(d.x, w.width_cells - d.x), 2) + power(least(d.y, w.height_cells - d.y), 2), v.id
    limit 1`.execute(db);
  const near = rows[0];
  if (!near) return null;
  const angle = Math.atan2(spawnDelta(near.y, near.fromY, near.height), spawnDelta(near.x, near.fromX, near.width));
  return {
    villageId: near.id,
    cell: { cellX: near.x, cellY: near.y },
    direction: (Math.round(angle / (Math.PI / 8)) + 16) % 16,
    underway: near.underway,
  };
}

/** All a player learns: roughly where to look. Neither who, nor how far. */
export const smokeView = (smoke: SmokeSource): Smoke => ({ direction: smoke.direction, underway: smoke.underway });

/** The player's science is locked. Publishes it: another smoke may show. */
export async function loseSmoke(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  accountId: string,
  villageId: string,
) {
  await tx
    .updateTable('playerScience')
    .set({
      lostSmokes: sql`lost_smokes || jsonb_build_object(${villageId}::text, ${economy.through.toISOString()}::text)`,
    })
    .where('worldId', '=', economy.worldId)
    .where('accountId', '=', accountId)
    .execute();
}

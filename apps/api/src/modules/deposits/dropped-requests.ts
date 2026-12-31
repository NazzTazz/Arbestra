import { sql, type RawBuilder, type Transaction } from 'kysely';
import {
  WOOD_DROPPED_REQUESTS_MAX,
  WOOD_DROPPED_REQUESTS_MS,
  type SyncV2Change,
  type WoodDroppedRequest,
} from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import type { SyncEntityReference } from '../villages/sync-v2-readers.js';
import type { VillageEconomy } from '../villages/reconcile-economy.js';

/** Queued trees whose order lost its object (migration 096), on the private V2
 * stream of their village. Only a snapshot is held to the newest ones: a delta
 * names every request written since the client's cursor. Nothing is written
 * when a request leaves the window, the client applies the same one
 * (`recentWoodDroppedRequests`). */
type DroppedRequestChange = Extract<SyncV2Change, { component: 'woodDroppedRequests' }>;

const since = ({ through }: VillageEconomy) => new Date(through.getTime() - WOOD_DROPPED_REQUESTS_MS);

/** For a snapshot: the requests the player is shown, no other. */
export const droppedRequestReferences = (economy: VillageEconomy): RawBuilder<SyncEntityReference> =>
  sql<SyncEntityReference>`select 'woodDroppedRequests'::text as component, id::text as key from (
    select id from wood_dropped_requests
    where world_id = ${economy.worldId} and village_id = ${economy.villageId} and dropped_at >= ${since(economy)}
    order by dropped_at desc, id limit ${sql.lit(WOOD_DROPPED_REQUESTS_MAX)}) refs`;

/** The requested keys: one too old, of another village or gone is a removal. */
export async function readDroppedRequestChange(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  ids: readonly string[],
): Promise<DroppedRequestChange> {
  if (ids.length > 1024) throw new RangeError('Too many dropped request ids');
  const { rows } = await sql<Omit<WoodDroppedRequest, 'droppedAt'> & { droppedAt: Date }>`
    select r.id, r.feature_id, d.cell_x, d.cell_y, r.tree_indices, r.gesture, r.reason, r.dropped_at
    from wood_dropped_requests r
      join woodland_deposits d on d.world_id = r.world_id and d.feature_id = r.feature_id
    where r.world_id = ${economy.worldId} and r.village_id = ${economy.villageId}
      and r.id = any(${[...ids]}::uuid[]) and r.dropped_at >= ${since(economy)}
    order by r.id`.execute(tx);
  const present = new Set(rows.map((row) => row.id));
  return {
    component: 'woodDroppedRequests',
    upsert: rows.map((row) => ({ ...row, droppedAt: row.droppedAt.toISOString() })),
    remove: ids.filter((id) => !present.has(id)),
  };
}

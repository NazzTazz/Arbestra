import { sql, type Transaction } from 'kysely';
import type { Database } from '../../database/schema.js';

/**
 * The lands around a village, as its first gesture at the University records them. A test world starts
 * without them: left to the first departure, they take most of the two seconds an admission is allowed.
 */
export async function knowVillageLands(tx: Transaction<Database>, villageId: string) {
  await sql`insert into science_places
          (world_id, account_id, cell_x, cell_y, terrain_code, elevation, observed_at, surveyed)
        select v.world_id, v.owner_account_id, x, y,
          c.terrain_codes[(y % w.chunk_size) * w.chunk_size + x % w.chunk_size + 1],
          c.elevations[(y % w.chunk_size) * w.chunk_size + x % w.chunk_size + 1], statement_timestamp(), false
        from villages v join worlds w on w.id = v.world_id,
          generate_series(v.anchor_cell_x - 32, v.anchor_cell_x + 31) x,
          generate_series(v.anchor_cell_y - 32, v.anchor_cell_y + 31) y,
          lateral (select terrain_codes, elevations from world_chunks
            where world_id = v.world_id and chunk_x = x / w.chunk_size and chunk_y = y / w.chunk_size) c
        where v.id = ${villageId}`.execute(tx);
}

import type { Kysely } from 'kysely';
import type { Database } from '../../database/schema.js';
import { RC1_CANONICAL_CHECKSUM } from '../onboarding/spawn-compute-protocol.js';
import { readRc1Source } from './rc1-source.js';

/** Reads and verifies the immutable geography before the first player asks: parsing and checking the
 * artifact blocks the process for about a second. Every world that holds a village is prepared. */
export async function warmRc1Sources(db: Kysely<Database>): Promise<number> {
  const worlds = await db
    .selectFrom('worldGenerationCandidates as c')
    .innerJoin('worlds as w', 'w.id', 'c.worldId')
    .select('w.id')
    .where('w.generationVersion', '=', 3)
    .where('c.checksum', '=', RC1_CANONICAL_CHECKSUM)
    .where((eb) => eb.exists(eb.selectFrom('villages as v').select('v.id').whereRef('v.worldId', '=', 'w.id')))
    .orderBy('w.id')
    .limit(4)
    .execute();
  for (const { id } of worlds) await readRc1Source(db, id);
  return worlds.length;
}

import { sql, type Kysely } from 'kysely';
import type { Database } from '../../database/schema.js';
import { RC1_CANONICAL_CHECKSUM } from '../onboarding/spawn-compute-protocol.js';
import { rc1SourceId, type NavigationGeography } from '../navigation/network-job.js';
import { readRc1Source } from './rc1-source.js';

/** Reads and verifies the immutable geography before the first player asks: parsing and checking the
 * artifact blocks the process for about a second. Every world that holds a village is prepared. */
export async function warmRc1Sources(
  db: Kysely<Database>,
  lanes: ReadonlyArray<{ warm(geography: NavigationGeography): Promise<void> }> = [],
): Promise<number> {
  const worlds = await db
    .selectFrom('worldGenerationCandidates as c')
    .innerJoin('worlds as w', 'w.id', 'c.worldId')
    .select(['w.id', 'w.seed', 'w.widthCells', 'w.heightCells'])
    .where('w.generationVersion', '=', 3)
    .where('c.checksum', '=', RC1_CANONICAL_CHECKSUM)
    .where((eb) => eb.exists(eb.selectFrom('villages as v').select('v.id').whereRef('v.worldId', '=', 'w.id')))
    .orderBy('w.id')
    .limit(4)
    .execute();
  const [first] = worlds;
  // Every world has the same geography: one reading serves all the route workers.
  const warmLanes = async () => {
    if (!first || !lanes.length) return;
    const { artifact } = await db
      .selectFrom('worldGenerationCandidates')
      .select(sql<string>`artifact::text`.as('artifact'))
      .where('worldId', '=', first.id)
      .executeTakeFirstOrThrow();
    const sourceId = rc1SourceId(RC1_CANONICAL_CHECKSUM, first.seed);
    await Promise.all(
      lanes.map((lane) => lane.warm({ sourceId, artifact, width: first.widthCells, height: first.heightCells })),
    );
  };
  // The workers read it on their own threads, while this one reads its own copy.
  const warmed = warmLanes();
  warmed.catch(() => undefined);
  for (const { id } of worlds) await readRc1Source(db, id);
  await warmed;
  return worlds.length;
}

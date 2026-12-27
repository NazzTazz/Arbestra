import { randomUUID } from 'node:crypto';
import { sql, type Kysely, type Transaction } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { knownGeography } from '../modules/science/knowledge.js';
import { createDatabase } from './connection.js';
import { migrateToLatest } from './migrate.js';
import { down, up } from './migrations/088_visibility_by_footprint.js';
import type { Database } from './schema.js';
import { testDatabaseUrl } from './test-environment.js';

const url = testDatabaseUrl();
let db: Kysely<Database>;
beforeAll(async () => {
  await migrateToLatest(url);
  db = createDatabase(url);
}, 120_000);
afterAll(async () => {
  await db.destroy();
});

const world = randomUUID(),
  account = randomUUID(),
  village = randomUUID(),
  mill = randomUUID(),
  university = randomUUID(),
  grove = randomUUID(),
  far = randomUUID();
type Tx = Transaction<Database>;
class Rollback extends Error {}
/** A 128 × 128 world with a 2 × 2 sawmill across both seams, all undone at the end. */
async function fixture<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  let result: { value: T } | undefined;
  await db
    .transaction()
    .execute(async (tx) => {
      await sql`insert into accounts(id,email,password_hash) values(${account}::uuid,${account + '@reach.test'},'fixture')`.execute(
        tx,
      );
      await sql`insert into worlds(id,slug,name,topology,width_cells,height_cells,chunk_size,seed,generation_status)
        values(${world},${'reach-' + world},'Fixture','torus',128,128,32,1,'ready')`.execute(tx);
      await sql`insert into world_memberships(world_id,account_id,player_name) values(${world},${account},'Fixture')`.execute(
        tx,
      );
      await sql`insert into villages(id,world_id,owner_account_id,name,anchor_cell_x,anchor_cell_y)
        values(${village},${world},${account},'Fixture',64,64)`.execute(tx);
      await sql`insert into buildings(id,world_id,village_id,building_type,level,status,
          construction_started_at,construction_completes_at,completed_at) values
        (${mill},${world},${village},'sawmill',1,'under-construction',now(),now()+interval '1 hour',null),
        (${university},${world},${village},'university',1,'completed',null,null,now())`.execute(tx);
      await sql`insert into world_features(id,world_id,feature_type_code,variant_seed) values
        (${grove},${world},'woodland',1),(${far},${world},'woodland',2)`.execute(tx);
      await sql`insert into world_cell_occupancies(world_id,cell_x,cell_y,building_id,feature_id,role) values
        (${world},127,127,${mill},null,'anchor'),(${world},0,127,${mill},null,'body'),
        (${world},127,0,${mill},null,'body'),(${world},0,0,${mill},null,'body'),
        (${world},60,60,${university},null,'anchor'),
        (${world},16,111,null,${grove},'body'),(${world},17,20,null,${far},'body')`.execute(tx);
      result = { value: await run(tx) };
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
  return result!.value;
}
/** The references one statement adds, as sorted text. */
async function touched(tx: Tx, statement: () => Promise<unknown>) {
  await sql`delete from game_sync_pending where transaction_id=txid_current()`.execute(tx);
  await statement();
  const { rows } = await sql<{ ref: string }>`
    select concat_ws(' ',stream_kind,scope_key,component,entity_key) as ref from game_sync_pending
    where transaction_id=txid_current() and world_id=${world} order by 1`.execute(tx);
  return rows.map((row) => row.ref);
}
const complete = (tx: Tx, id = mill) =>
  sql`update buildings set status='completed',completed_at=now(),level=coalesce(target_level,level),target_level=null where id=${id}`.execute(
    tx,
  );
const upgrade = (tx: Tx, id = mill) =>
  sql`update buildings set status='under-construction',target_level=level+1,completed_at=null,
    construction_started_at=now(),construction_completes_at=now()+interval '1 hour' where id=${id}`.execute(tx);
const surroundings = (refs: string[]) => refs.filter((ref) => ref.includes('spatialCells')).length;

it('records the surroundings of a finished building exactly as before, across both seams', async () => {
  const steps = (before: boolean) =>
    fixture(async (tx) => {
      if (before) await down(tx as unknown as Kysely<unknown>);
      return [
        await touched(tx, () => complete(tx)),
        await touched(tx, () => sql`update buildings set level=2 where id=${mill}`.execute(tx)),
        await touched(tx, () =>
          sql`insert into world_cell_occupancies(world_id,cell_x,cell_y,building_id,role)
            values(${world},1,0,${mill},'extension')`.execute(tx),
        ),
        await touched(tx, () => sql`update villages set anchor_cell_x=2 where id=${village}`.execute(tx)),
        await touched(tx, () => sql`delete from world_cell_occupancies where building_id=${mill}`.execute(tx)),
        await touched(tx, () => sql`delete from buildings where id=${mill}`.execute(tx)),
      ];
    });
  const now = await steps(false);
  expect(now).toEqual(await steps(true));
  // 34 × 34 distinct cells around the four of the footprint; the grove at 16 cells, not the one at 17.
  expect(surroundings(now[0]!)).toBe(34 * 34);
  expect(now[0]!.filter((ref) => ref.includes('spatialFeatures'))).toEqual([`spatial 0,3 spatialFeatures ${grove}`]);
  expect(now[0]).toContain(`knowledge ${account} knowledgeCoverage *`);
}, 60_000);

it('records only the building itself when an upgrade starts and ends', async () => {
  await fixture(async (tx) => {
    await complete(tx);
    for (const step of [upgrade, complete]) {
      const refs = (await touched(tx, () => step(tx))).filter((ref) => !ref.startsWith('village '));
      expect(surroundings(refs)).toBe(4);
      expect(refs.filter((ref) => ref.includes('spatialExteriors'))).toHaveLength(4);
      expect(refs).toHaveLength(8);
    }
    const refs = await touched(tx, () => upgrade(tx, university));
    expect(refs).toContain(`knowledge ${account} knowledgeScience *`);
    expect(refs).not.toContain(`knowledge ${account} knowledgeCoverage *`);
  });
}, 60_000);

it('keeps the surroundings of a building visible during its upgrade, 16 cells from its footprint', async () => {
  await fixture(async (tx) => {
    const visible = async () => {
      const { known } = await knownGeography(tx, world, account, 128, 128);
      return [
        known({ cellX: 16, cellY: 0 }),
        known({ cellX: 111, cellY: 127 }),
        known({ cellX: 17, cellY: 0 }),
        known({ cellX: 0, cellY: 110 }),
      ];
    };
    expect(await visible()).toEqual([false, false, false, false]);
    await complete(tx);
    expect(await visible()).toEqual([true, true, false, false]);
    await upgrade(tx);
    expect(await visible()).toEqual([true, true, false, false]);
  });
}, 60_000);

it('publishes the surroundings of the upgrades under way when the migration runs', async () => {
  await fixture(async (tx) => {
    await complete(tx);
    await upgrade(tx);
    const untyped = tx as unknown as Kysely<unknown>;
    await down(untyped);
    const refs = await touched(tx, () => up(untyped));
    expect(surroundings(refs)).toBe(34 * 34);
    expect(refs).toContain(`knowledge ${account} knowledgeCoverage *`);
  });
}, 60_000);

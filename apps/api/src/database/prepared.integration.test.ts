import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { authenticate } from '../modules/auth/service.js';
import { readStoneDeposit } from '../modules/deposits/stone-extractions.js';
import { admitWorksites } from '../modules/deposits/worksites.js';
import { beginVillageEconomy } from '../modules/villages/reconcile-economy.js';
import { createDatabase } from './connection.js';
import { migrateToLatest } from './migrate.js';
import { prepared, preparedName } from './prepared.js';
import { testDatabaseUrl } from './test-environment.js';

// Frequent statements sent by name (prepared.ts): planned once per connection.

const url = testDatabaseUrl();
const db = createDatabase(url, undefined, { max: 1 });
beforeAll(async () => {
  await migrateToLatest(url);
}, 120000);
afterEach(() => vi.restoreAllMocks());
afterAll(() => db.destroy());

const statements = async () =>
  (
    await sql<{ name: string; plans: string }>`select name, (generic_plans + custom_plans)::text as plans
      from pg_prepared_statements order by name`.execute(db)
  ).rows;

it('names a marked text only, and never gives one name to two texts', () => {
  const text = (n: number) => `select /* prepared:unit */ ${n}`;
  expect(preparedName('select 1')).toBeUndefined();
  expect(preparedName(text(1))).toMatch(/^unit-[0-9a-f]{12}$/);
  expect(preparedName(text(1))).toBe(preparedName(text(1)));
  expect(preparedName(text(1))).not.toBe(preparedName(text(2)));
  // A mark is code, never a value: only the head of the text is read.
  expect(preparedName(`select '${'x'.repeat(100)}/* prepared:unit */'`)).toBeUndefined();
  expect(() => prepared('a */ b')).toThrow(RangeError);
});

it('prepares a marked statement once per connection, with the values of each call', async () => {
  const read = async (value: number) =>
    (await sql<{ v: number }>`select ${prepared('test-value')} ${value}::int as v`.execute(db)).rows[0]!.v;
  for (const value of [1, 2, 3]) expect(await read(value)).toBe(value);
  const mine = (await statements()).filter((s) => s.name.startsWith('test-value-'));
  expect(mine).toHaveLength(1);
  expect(mine[0]!.plans).toBe('3');
  // An error in a named statement leaves the connection usable.
  const divide = (by: number) => sql`select ${prepared('test-division')} 1 / ${by}::int as v`.execute(db);
  await expect(divide(0)).rejects.toMatchObject({ code: '22012' });
  expect((await divide(1)).rows).toEqual([{ v: 1 }]);
});

it('sends the marked reads by name, the others as before', async () => {
  const query = vi.spyOn(pg.Client.prototype, 'query');
  const sent = () =>
    query.mock.calls.map(([q]) => (typeof q === 'string' ? undefined : (q as unknown as pg.QueryConfig).name));
  await expect(authenticate(db, 'unknown')).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
  expect(sent()).toEqual([expect.stringMatching(/^session-/)]);
  query.mockClear();
  await db.selectFrom('worlds').select('id').limit(1).execute();
  expect(sent()).toEqual([undefined]);
});

/** Every text of the code marked so far, by mark, as sent to PostgreSQL. */
async function markedTexts() {
  const query = vi.spyOn(pg.Client.prototype, 'query');
  const account = randomUUID(),
    economy = { worldId: randomUUID(), villageId: randomUUID(), through: new Date() },
    undo = Error('rollback');
  await expect(
    db.transaction().execute(async (tx) => {
      await sql`insert into accounts(id,email,password_hash) values(${account},${account + '@prepared.test'},'fixture')`.execute(
        tx,
      );
      await sql`insert into worlds(id,slug,name,topology,width_cells,height_cells,chunk_size,seed,generation_status)
        values(${economy.worldId},${'prepared-' + economy.worldId},'Prepared','torus',64,64,32,1,'ready')`.execute(tx);
      await sql`insert into world_memberships(world_id,account_id,player_name)
        values(${economy.worldId},${account},'Prepared')`.execute(tx);
      await sql`insert into villages(id,world_id,owner_account_id,name,anchor_cell_x,anchor_cell_y)
        values(${economy.villageId},${economy.worldId},${account},'Un',10,10)`.execute(tx);
      await sql`insert into extraction_pools(world_id, village_id, resource_code, site_count, worker_cap)
        values (${economy.worldId}, ${economy.villageId}, 'wood', 1, 5)`.execute(tx);
      await sql`insert into extraction_worksites(world_id,village_id,command_id,requested_feature_ids,requested_worker_cap,
          resource_code,mode,status,worker_cap,pool_resource,updated_at)
        values (${economy.worldId}, ${economy.villageId}, ${randomUUID()}, array[${randomUUID()}::uuid], 5,
          'wood','cut','running',5,'wood',now())`.execute(tx);
      const locked = await beginVillageEconomy(tx, economy.worldId, economy.villageId);
      await admitWorksites(tx, locked, { widthCells: 64, heightCells: 64, anchorCellX: 10, anchorCellY: 10 });
      await readStoneDeposit(tx, economy.worldId, randomUUID()).catch(() => undefined);
      throw undo;
    }),
  ).rejects.toBe(undo);
  const texts = new Map<string, string>();
  for (const [q] of query.mock.calls) {
    const { name, text } = q as unknown as pg.QueryConfig;
    if (name) texts.set(name.replace(/-[0-9a-f]{12}$/, ''), text);
  }
  query.mockRestore();
  return texts;
}

it('lists its columns: a migration cannot change what an open connection expects', async () => {
  const texts = await markedTexts();
  expect([...texts.keys()]).toEqual(
    expect.arrayContaining(['deposit', 'pool-workers', 'prelocked-targets', 'worksite-targets']),
  );
  // The due transitions select from an inner list of columns, written in full.
  for (const [name, text] of texts)
    if (name !== 'due-transitions') expect(text.replace(/count\(\*\)/g, ''), name).not.toMatch(/\*\s*(,|from)/);
  // What the rule avoids, on the same connection.
  const undo = Error('rollback');
  const run = (columns: string) =>
    db.transaction().execute(async (tx) => {
      await sql`create temp table plan_columns(a int) on commit drop`.execute(tx);
      const read = () =>
        sql`select ${prepared('test-columns')} ${sql.raw(columns)} from plan_columns where a=${1}`.execute(tx);
      await read();
      await sql`alter table plan_columns add column b int`.execute(tx);
      await read();
      throw undo;
    });
  await expect(run('*')).rejects.toMatchObject({ code: '0A000' });
  await expect(run('a')).rejects.toBe(undo);
});

it('reaches the partial indexes with a shared plan, on tables full of finished work', async () => {
  const texts = await markedTexts(),
    undo = Error('rollback');
  await expect(
    db.transaction().execute(async (tx) => {
      // Same columns and indexes as the real tables, without their foreign keys, seen first by the statements.
      await sql`create schema plan_probe`.execute(tx);
      await sql`set local search_path = plan_probe, public`.execute(tx);
      const [world, village] = [randomUUID(), randomUUID()];
      // 40 sites of one pool; 125 finished extractions and targets each, none under way.
      const site = `md5((n % 40)::text)::uuid`;
      for (const [table, columns, values, count] of [
        [
          'extraction_worksites',
          'id,world_id,village_id,status,pool_resource',
          `${site},'${world}','${village}','running','wood'`,
          40,
        ],
        [
          'deposit_extractions',
          'id,world_id,village_id,feature_id,worksite_id,status,worker_count',
          `gen_random_uuid(),'${world}','${village}',gen_random_uuid(),${site},'completed',1`,
          5000,
        ],
        [
          'extraction_worksite_targets',
          'worksite_id,world_id,village_id,feature_id,status,ordinal',
          `${site},'${world}','${village}',gen_random_uuid(),'completed',n`,
          5000,
        ],
      ] as const) {
        await sql.raw(`create table plan_probe.${table} (like public.${table} including indexes)`).execute(tx);
        const required = await sql<{ name: string }>`select attname as name from pg_attribute
          where attrelid=${`plan_probe.${table}`}::regclass and attnum>0 and attnotnull and not exists (
            select 1 from pg_index i where i.indrelid=attrelid and i.indisprimary and attnum=any(i.indkey))`.execute(
          tx,
        );
        for (const { name } of required.rows)
          await sql.raw(`alter table plan_probe.${table} alter column ${name} drop not null`).execute(tx);
        await sql
          .raw(`insert into plan_probe.${table}(${columns}) select ${values} from generate_series(1,${count}) n`)
          .execute(tx);
        await sql.raw(`analyze plan_probe.${table}`).execute(tx);
      }
      await sql`set local plan_cache_mode = force_generic_plan`.execute(tx);
      const read = async (text: string, values: string[]) => {
        await sql.raw(`prepare plan_probe as ${text}`).execute(tx);
        const { rows } = await sql
          .raw<
            Record<string, string>
          >(`explain (analyze, buffers) execute plan_probe(${values.map((v) => `'${v}'`).join(',')})`)
          .execute(tx);
        await sql`deallocate plan_probe`.execute(tx);
        // The first line of buffers is the whole execution; planning comes last.
        const buffers = /Buffers: shared(?: hit=(\d+))?(?: read=(\d+))?/.exec(
          rows.map((row) => Object.values(row)[0]).join('\n'),
        )!;
        return Number(buffers[1] ?? 0) + Number(buffers[2] ?? 0);
      };
      const workers = texts.get('pool-workers')!;
      expect(await read(workers, [world, village, 'wood'])).toBeLessThan(20);
      expect(await read(texts.get('prelocked-targets')!, [world, village, 'running', 'paused'])).toBeLessThan(20);
      expect(
        await read(texts.get('worksite-targets')!, [world, village, world, village, 'wood', world, village, '64']),
      ).toBeLessThan(20);
      // The measure sees the fault it is there for: the state as a value reads the finished work.
      expect(
        await read(workers.replace("'in-progress'", '$4'), [world, village, 'wood', 'in-progress']),
      ).toBeGreaterThan(50);
      throw undo;
    }),
  ).rejects.toBe(undo);
});

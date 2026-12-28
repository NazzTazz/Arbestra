import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { authenticate } from '../modules/auth/service.js';
import { poolAdmissionCap } from '../modules/deposits/extraction-pools.js';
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

it('keeps the states as literals: a shared plan can only then use the partial indexes', async () => {
  const query = vi.spyOn(pg.Client.prototype, 'query');
  const economy = { worldId: randomUUID(), villageId: randomUUID(), through: new Date() };
  const undo = Error('rollback');
  await expect(
    db.transaction().execute(async (tx) => {
      const account = randomUUID();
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
      expect(await poolAdmissionCap(tx, economy as never, 'wood', 3)).toBe(3);
      // The worst case measured (12 ms for 0.04): with the state as a value, a shared plan
      // cannot use the partial index, and reads every past extraction of the village.
      const { text, values } = query.mock.calls
        .map(([q]) => q as unknown as pg.QueryConfig)
        .find((q) => q.name?.startsWith('pool-workers-'))!;
      expect(text).toContain(`"e"."status" = 'in-progress'`);
      expect(values).toEqual([economy.worldId, economy.villageId, 'wood']);
      throw undo;
    }),
  ).rejects.toBe(undo);
});

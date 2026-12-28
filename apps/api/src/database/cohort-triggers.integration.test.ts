import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { testDatabaseUrl } from './test-environment.js';
import { migrateToLatest } from './migrate.js';

const url = testDatabaseUrl(),
  target = new URL(url);
if (target.hostname !== '127.0.0.1' || !/^\/arbestra(_\d+)?_test$/.test(target.pathname))
  throw Error('Unexpected cohort trigger database');
const pool = new pg.Pool({ connectionString: url, max: 1 });
beforeAll(async () => {
  await migrateToLatest(url);
}, 120000);
afterAll(async () => {
  await pool.end();
});

// The row triggers replaced by 090, as created by 053 and 054.
const historical = `
  drop trigger game_sync_cohorts_insert on population_cohorts;
  drop trigger game_sync_cohorts_delete on population_cohorts;
  drop trigger game_sync_cohorts_update on population_cohorts;
  create trigger game_sync_cohorts after insert or update or delete on population_cohorts
    for each row execute function game_sync_private_change('cohorts','id');
  create trigger game_sync_population_summary after insert or update or delete on population_cohorts
    for each row execute function game_sync_private_change('populationSummary','*');
  create trigger game_sync_rest_housing after insert or update or delete on population_cohorts
    for each row execute function game_sync_private_change('restHousing','?rest_building_id');
  create trigger game_sync_shared after insert or update or delete on population_cohorts
    for each row execute function game_sync_shared_change();`;

const id = {
  account: randomUUID(),
  world: randomUUID(),
  village: randomUUID(),
  other: randomUUID(),
  house: randomUUID(),
  second: randomUUID(),
};
const cohorts = Array.from({ length: 4 }, () => randomUUID());

const steps: Array<[string, string]> = [
  [
    'insert, one group of cartographers, one housed',
    `insert into population_cohorts(id,world_id,village_id,origin_village_id,member_count,activity,energy,energy_updated_at,cartographer,rest_building_id)
     values ('${cohorts[0]}','${id.world}','${id.village}','${id.village}',3,'idle',10,now(),false,null),
       ('${cohorts[1]}','${id.world}','${id.village}','${id.village}',2,'idle',10,now(),true,null),
       ('${cohorts[2]}','${id.world}','${id.village}','${id.village}',4,'resting',5,now(),false,'${id.house}')`,
  ],
  ['cursors only', `update population_cohorts set energy_progress=energy_progress+1 where world_id='${id.world}'`],
  ['same values', `update population_cohorts set energy=energy where world_id='${id.world}'`],
  [
    'one row really changed among all',
    `update population_cohorts set energy=case when id='${cohorts[0]}' then 9 else energy end where world_id='${id.world}'`,
  ],
  ['house changed', `update population_cohorts set rest_building_id='${id.second}' where id='${cohorts[2]}'`],
  ['size of every group', `update population_cohorts set member_count=member_count+1 where world_id='${id.world}'`],
  ['cartographers trained', `update population_cohorts set cartographer=true where id='${cohorts[0]}'`],
  ['village changed', `update population_cohorts set village_id='${id.other}' where id='${cohorts[1]}'`],
  ['no row', `update population_cohorts set energy=1 where id='${cohorts[3]}'`],
  ['delete', `delete from population_cohorts where id in ('${cohorts[0]}','${cohorts[2]}')`],
  ['delete nothing', `delete from population_cohorts where id='${cohorts[3]}'`],
];

/** Runs the steps in a rolled-back transaction: the references each statement
 * records, and whether it asks for the publication at COMMIT. */
async function scenario(variant: 'statement' | 'historical') {
  const client = await pool.connect();
  try {
    await client.query('begin');
    if (variant === 'historical') await client.query(historical);
    await client.query(`
      insert into accounts(id,email,password_hash) values('${id.account}','${id.account}@cohorts.test','fixture');
      insert into worlds(id,slug,name,topology,width_cells,height_cells,chunk_size,seed,generation_status)
        values('${id.world}','cohorts-${id.world}','Cohorts','torus',64,64,32,1,'ready');
      insert into world_memberships(world_id,account_id,player_name) values('${id.world}','${id.account}','Cohorts');
      insert into villages(id,world_id,owner_account_id,name,anchor_cell_x,anchor_cell_y)
        values('${id.village}','${id.world}','${id.account}','Un',10,10),('${id.other}','${id.world}','${id.account}','Deux',40,40);
      insert into buildings(id,world_id,village_id,building_type,level,status,completed_at)
        values('${id.house}','${id.world}','${id.village}','dwelling',1,'completed',now()),
          ('${id.second}','${id.world}','${id.village}','dwelling',1,'completed',now())`);
    const collected: Array<{ step: string; references: string[]; publishes: boolean }> = [];
    for (const [step, statement] of steps) {
      await client.query(`delete from game_sync_pending where transaction_id=txid_current();
        select set_config('arbestra.sync_auto_publish','no',true)`);
      await client.query(statement);
      const { rows } = await client.query<{ key: string }>(
        `select concat_ws('|',world_id,stream_kind,scope_key,component,entity_key) as key
         from game_sync_pending where transaction_id=txid_current() order by 1`,
      );
      const auto = await client.query<{ v: string }>(`select current_setting('arbestra.sync_auto_publish') as v`);
      collected.push({ step, references: rows.map((row) => row.key), publishes: auto.rows[0]!.v === 'yes' });
    }
    await client.query(`select set_config('arbestra.sync_published','yes',true)`);
    await expect(client.query(`update population_cohorts set energy=1 where world_id='${id.world}'`)).rejects.toThrow(
      'Business change after synchronization publication',
    );
    return collected;
  } finally {
    await client.query('rollback');
    client.release();
  }
}

it('records the references of the former row triggers, once per statement', async () => {
  const statement = await scenario('statement'),
    before = await scenario('historical');
  expect(statement).toEqual(before);
  const of = (step: string) => statement.find((s) => s.step === step)!;
  // The comparison covers real references: three cohorts, the summary, the house.
  expect(of('cursors only').references).toHaveLength(5);
  expect(of('one row really changed among all').references).toHaveLength(2);
  expect(of('house changed').references).toHaveLength(4);
  expect(of('cartographers trained').references.join()).toContain('knowledgeScience');
  for (const step of ['same values', 'no row', 'delete nothing'])
    expect(of(step)).toMatchObject({ references: [], publishes: false });
});

it('leaves no trigger of the first synchronization', async () => {
  const { rows } = await pool.query(
    `select tgname from pg_trigger where not tgisinternal and tgname like 'village_sync%'`,
  );
  expect(rows).toEqual([]);
});

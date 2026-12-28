import { randomUUID } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import pg from 'pg';
import { authenticate } from '../modules/auth/service.js';
import { poolAdmissionCap } from '../modules/deposits/extraction-pools.js';
import { readStoneDeposit } from '../modules/deposits/stone-extractions.js';
import { admitWorksites } from '../modules/deposits/worksites.js';
import { projectVillageResources } from '../modules/villages/economy.js';
import { beginVillageEconomy, readDueVillageTransitions } from '../modules/villages/reconcile-economy.js';
import { ownedVillage } from '../modules/villages/service.js';
import { readSubscribedJournal, type SyncScope } from '../modules/villages/sync-v2-journal.js';
import { createDatabase } from './connection.js';
import type { Database } from './schema.js';

// Compares the shared plan of every prepared statement (prepared.ts) with a plan
// made for its values, from the smallest village to the largest one.
//
//   PLAN_CHECK_DATABASE_URL=postgresql://…/copy_of_real_data pnpm --filter @arbestra/api db:check-plans
//
// The database must be a local COPY, migrated to the current version: villages
// are played to collect the statements, then rolled back. Exit code 1 when a
// shared plan loses, 2 when a statement was never seen or never returned a row
// (nothing is proven then).

const url = process.env.PLAN_CHECK_DATABASE_URL;
if (!url) throw Error('PLAN_CHECK_DATABASE_URL is required: a local copy of real data');
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw Error('Only a local copy');

const EXPECTED = [
  'deposit',
  'due-transitions',
  'journal-changes',
  'journal-streams',
  'owned-village',
  'pool-workers',
  'prelocked-targets',
  'session',
  'village-resources',
  'worksite-targets',
];
/** A shared plan loses when it costs more, planning included, by both margins. */
const LOSS = { ratio: 1.25, ms: 0.3 };

type Statement = { name: string; text: string; values: unknown[] };
type Village = { id: string; worldId: string; owner: string; slug: string; weight: number };
let seen: Statement[] = [];
const send = pg.Client.prototype.query as (...args: unknown[]) => unknown;
pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
  const query = args[0] as Partial<Statement> | string;
  if (typeof query === 'object' && query.name) seen.push(query as Statement);
  return send.apply(this, args);
} as typeof pg.Client.prototype.query;

const db = createDatabase(url);
const undo = Error('rollback');
/** Each step in its own rolled-back transaction: one that a village refuses hides no other. */
async function play(step: (tx: Transaction<Database>) => Promise<unknown>) {
  await db
    .transaction()
    .execute(async (tx) => {
      await step(tx);
      throw undo;
    })
    .catch((error: unknown) => {
      // A village may refuse a step; the statements sent before are kept.
      if (error !== undo) console.log('Step stopped:', (error as Error).message);
    });
}

async function collect(village: Village): Promise<Statement[]> {
  seen = [];
  const { id, worldId } = village;
  await play(async (tx) => {
    const economy = await beginVillageEconomy(tx, worldId, id);
    await readDueVillageTransitions(tx, economy, 65);
    await projectVillageResources(tx, worldId, id, economy.through, ['wood']);
    for (const resource of ['wood', 'stone'] as const)
      await poolAdmissionCap(tx, economy, resource, 50).catch(() => undefined);
  });
  await play((tx) => ownedVillage(tx, village.owner, village.slug, id));
  await play(async (tx) => {
    const target = await sql<{ featureId: string }>`select feature_id from extraction_worksite_targets
      where village_id=${id} limit 1`.execute(tx);
    await readStoneDeposit(tx, worldId, target.rows[0]?.featureId ?? randomUUID());
  });
  await play(async (tx) => {
    // Every site open, so that the choice of targets is reached.
    await sql`update extraction_worksites set status='running', next_wake_at=null where village_id=${id}`.execute(tx);
    const economy = await beginVillageEconomy(tx, worldId, id);
    const world = await tx
      .selectFrom('villages')
      .innerJoin('worlds', 'worlds.id', 'villages.worldId')
      .select(['widthCells', 'heightCells', 'anchorCellX', 'anchorCellY'])
      .where('villages.id', '=', id)
      .executeTakeFirstOrThrow();
    await admitWorksites(tx, economy, world);
  });
  await play(async (tx) => {
    const streams = await sql<{ kind: SyncScope['kind']; key: string; epoch: string; revision: string }>`
      select stream_kind as kind, scope_key as key, epoch::text, greatest(retained_from, revision - 3)::text as revision
      from game_sync_streams where world_id=${worldId} and scope_key like ${id + '%'}
        and revision > retained_from order by revision desc limit 8`.execute(tx);
    await readSubscribedJournal(
      tx,
      worldId,
      streams.rows.map(({ kind, key, epoch, revision }) => ({ scope: { kind, key }, base: { epoch, revision } })),
    );
  });
  await authenticate(db, randomUUID()).catch(() => undefined);
  const unique = new Map(seen.map((statement) => [statement.name, statement]));
  return [...unique.values()];
}

const literal = (value: unknown) =>
  value === null || value === undefined
    ? 'null'
    : pg.escapeLiteral(value instanceof Date ? value.toISOString() : String(value));
const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;

async function measure(mode: string, statement: Statement, runs: Array<{ village: Village; values: unknown[] }>) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('begin read only');
    await client.query(`set local jit=off; set local plan_cache_mode=${mode}`);
    await client.query(`prepare checked as ${statement.text}`);
    const results = [];
    for (const { village, values } of runs) {
      const totals: number[] = [];
      let rows = 0;
      for (let i = 0; i < 12; i++) {
        const args = values.length ? `(${values.map(literal).join(',')})` : '';
        const explained = await client.query(`explain (analyze, format json) execute checked${args}`);
        const plan = explained.rows[0]['QUERY PLAN'][0];
        rows = plan.Plan['Actual Rows'];
        // The first runs fill the caches.
        if (i >= 3) totals.push(plan['Planning Time'] + plan['Execution Time']);
      }
      results.push({ village, ms: median(totals), rows });
    }
    return results;
  } finally {
    await client.end();
  }
}

try {
  const villages = (
    await sql<Village>`select v.id, v.world_id, v.owner_account_id as owner, w.slug,
        (select count(*)::int from deposit_extractions e where e.world_id=v.world_id and e.village_id=v.id) as weight
      from villages v join worlds w on w.id=v.world_id order by weight, v.id`.execute(db)
  ).rows;
  // Smallest first: the shared plan is born on the villages least like the largest.
  const chosen = [...new Set([0, 0.5, 0.9, 1].map((at) => Math.round(at * (villages.length - 1))))].map(
    (index) => villages[index]!,
  );
  const statements = new Map<string, { statement: Statement; runs: Array<{ village: Village; values: unknown[] }> }>();
  for (const village of chosen)
    for (const statement of await collect(village)) {
      const entry = statements.get(statement.name) ?? { statement, runs: [] };
      entry.runs.push({ village, values: statement.values });
      statements.set(statement.name, entry);
    }
  let losses = 0;
  const proven = new Set<string>(),
    mark = (name: string) => name.replace(/-[0-9a-f]{12}$/, '');
  for (const [name, { statement, runs }] of [...statements].sort(([a], [b]) => a.localeCompare(b))) {
    const custom = await measure('force_custom_plan', statement, runs),
      shared = await measure('force_generic_plan', statement, runs);
    console.log(name);
    for (const [i, { village, ms, rows }] of custom.entries()) {
      const other = shared[i]!.ms,
        loses = other > ms * LOSS.ratio && other > ms + LOSS.ms;
      if (loses) losses++;
      if (rows) proven.add(mark(name));
      console.log(
        `  village of ${village.weight} extractions: own plan ${ms.toFixed(2)} ms, shared ${other.toFixed(2)} ms, ${rows} rows${loses ? '  <-- LOSES' : ''}`,
      );
    }
  }
  const found = new Set([...statements.keys()].map(mark)),
    missing = EXPECTED.filter((name) => !found.has(name)),
    empty = EXPECTED.filter((name) => found.has(name) && !proven.has(name)),
    unknown = [...found].filter((name) => !EXPECTED.includes(name));
  if (missing.length) console.log('Never seen, nothing proven:', missing.join(', '));
  if (empty.length) console.log('Never returned a row, weak proof:', empty.join(', '));
  if (unknown.length) console.log('Missing from the list of this script:', unknown.join(', '));
  process.exitCode = losses ? 1 : missing.length || empty.length || unknown.length ? 2 : 0;
} finally {
  await db.destroy();
}

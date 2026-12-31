import { randomUUID } from 'node:crypto';
import { sql, type Kysely, type Transaction } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  ADULT_AGE_MS,
  planQueue,
  targetDesignations,
  treeWood,
  TRUNK_GONE_MS,
  TRUNK_ROT_MS,
  WOOD_PER_TREE,
  type QueueDesignation,
  type TreeRecord,
} from '@arbestra/contracts';
import { createDatabase } from './connection.js';
import { migrateToLatest } from './migrate.js';
import { up as flatView } from './migrations/067_resource_deposits_flat_view.js';
import { up } from './migrations/096_wood_regrowth.js';
import type { Database } from './schema.js';
import { testDatabaseUrl } from './test-environment.js';

/** Migration 096 on rows written before it: the schema is taken back to 095 inside a transaction that
 * is always rolled back, so the database stays at its latest migration, even after a failure. */
const url = testDatabaseUrl(),
  target = new URL(url);
if (target.hostname !== '127.0.0.1' || !/^\/arbestra(_\d+)?_test$/.test(target.pathname))
  throw Error('Unexpected regrowth migration test database');
const db = createDatabase(url);
type Tx = Transaction<Database>;
class Rollback extends Error {}
const DAY = 86_400_000;

/** What 096 changes in the schema. */
const catalog = async (tx: Kysely<Database>) =>
  (
    await sql<{ entry: string }>`
      select concat_ws(' ',table_name,column_name,data_type,is_nullable,column_default) as entry
        from information_schema.columns where table_schema='public'
          and table_name in ('woodland_trees','wood_dropped_requests','resource_deposits')
      union all select concat_ws(' ',tgrelid::regclass::text,tgname) from pg_trigger
        where tgrelid in (to_regclass('woodland_trees'),to_regclass('wood_dropped_requests')) and not tgisinternal
      union all select concat_ws(' ',conrelid::regclass::text,pg_get_constraintdef(oid)) from pg_constraint
        where conrelid in (to_regclass('woodland_trees'),to_regclass('wood_dropped_requests'))
      union all select indexdef from pg_indexes where tablename in ('woodland_trees','wood_dropped_requests')
      union all select pg_get_viewdef('resource_deposits'::regclass)
      order by 1`.execute(tx)
  ).rows.map((row) => row.entry);
let latest: string[];
beforeAll(async () => {
  await migrateToLatest(url);
  latest = await catalog(db);
}, 120_000);
afterAll(() => db.destroy());

const migrate = (tx: Tx) => up(tx as unknown as Kysely<unknown>);
/** A small world as 095 left it, with one village. */
async function at095(run: (tx: Tx, fixture: { worldId: string; villageId: string; now: Date }) => Promise<void>) {
  let finished = false;
  await db
    .transaction()
    .execute(async (tx) => {
      await flatView(tx as unknown as Kysely<unknown>);
      await sql`drop table wood_dropped_requests;
        alter table woodland_trees drop column worked_at, drop column generation`.execute(tx);
      const worldId = randomUUID(),
        villageId = randomUUID();
      await sql`insert into accounts(id,email,password_hash)
        values(${villageId},${villageId + '@regrowth.test'},'fixture')`.execute(tx);
      await sql`insert into worlds(id,slug,name,topology,width_cells,height_cells,chunk_size,seed,generation_status)
        values(${worldId},${'regrowth-' + worldId},'Fixture','torus',128,128,32,1,'ready')`.execute(tx);
      await sql`insert into world_memberships(world_id,account_id,player_name)
        values(${worldId},${villageId},'Fixture')`.execute(tx);
      await sql`insert into villages(id,world_id,owner_account_id,name,anchor_cell_x,anchor_cell_y)
        values(${villageId},${worldId},${villageId},'Fixture',64,64)`.execute(tx);
      const { now } = (
        await sql<{ now: Date }>`select date_trunc('milliseconds',transaction_timestamp()) as now`.execute(tx)
      ).rows[0]!;
      await run(tx, { worldId, villageId, now });
      finished = true;
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
  expect(finished).toBe(true);
  expect(await catalog(db)).toEqual(latest);
}

const SIZE = 5;
/** The trees of every grove, as October left them: two stumps, an open trunk, a removed stump; one stands. */
const OCTOBER = [
  { treeIndex: 0, remaining: 0, removed: false },
  { treeIndex: 1, remaining: 300, removed: false },
  { treeIndex: 2, remaining: 0, removed: true },
  { treeIndex: 4, remaining: 0, removed: false },
];
async function groves(tx: Tx, worldId: string, now: Date, count: number) {
  const october = new Date(now.getTime() - 62 * DAY),
    ids = Array.from({ length: count }, () => randomUUID() as string);
  for (const [index, id] of ids.entries()) {
    await sql`insert into world_features(id,world_id,feature_type_code,variant_seed)
      values(${id},${worldId},'woodland',1)`.execute(tx);
    await sql`insert into woodland_deposits(world_id,feature_id,cell_x,cell_y,initial_amount,remaining_amount,cut_amount,
        updated_at,regrowth_updated_at)
      values(${worldId},${id},${index % 128}::integer,${Math.floor(index / 128)}::integer,${SIZE * WOOD_PER_TREE}::integer,
        800,1700,${october},${october})`.execute(tx);
    for (const tree of OCTOBER)
      await sql`insert into woodland_trees(world_id,feature_id,tree_index,remaining_amount,felled_at,stump_removed_at,
          updated_at) values(${worldId},${id},${tree.treeIndex}::integer,${tree.remaining}::integer,${october},
          ${tree.removed ? october : null}::timestamptz,${october})`.execute(tx);
  }
  return ids;
}
const treeRows = (tx: Tx, worldId: string) =>
  tx
    .selectFrom('woodlandTrees')
    .selectAll()
    .where('worldId', '=', worldId)
    .orderBy('featureId')
    .orderBy('treeIndex')
    .execute();
const recordOf = (row: Awaited<ReturnType<typeof treeRows>>[number]): TreeRecord => ({
  treeIndex: row.treeIndex,
  remainingAmount: Number(row.remainingAmount),
  reservedAmount: Number(row.reservedAmount),
  stumpRemoved: row.stumpRemovedAt !== null,
  workedAt: row.workedAt!.toISOString(),
  generation: row.generation,
});
/** Wood of every case as the view gives it at an instant. */
async function seen(tx: Tx, worldId: string, at: number) {
  await sql`select set_config('arbestra.economy_through',${new Date(at).toISOString()},true)`.execute(tx);
  return (
    await sql<{
      remaining: number;
      reserved: number;
      cut: number;
    }>`select feature_id,remaining_amount::integer as remaining,
        reserved_amount::integer as reserved,cut_amount::integer as cut
      from resource_deposits where world_id=${worldId} order by feature_id`.execute(tx)
  ).rows;
}

it('dates the trees of October from the delivery: none is adult at once, no open trunk has rotted', async () => {
  await at095(async (tx, { worldId, villageId, now }) => {
    const count = 60,
      time = now.getTime();
    const [busy] = await groves(tx, worldId, now, count);
    // A lot due but not debited, on the trunk of the first grove.
    await sql`update woodland_trees set reserved_amount=100 where feature_id=${busy} and tree_index=1`.execute(tx);
    await sql`update woodland_deposits set reserved_amount=100 where feature_id=${busy}`.execute(tx);
    await sql`insert into deposit_extractions(world_id,village_id,feature_id,command_id,status,started_at,completes_at,
        worker_count,reserved_amount,resource_code,tree_index)
      values(${worldId},${villageId},${busy},${randomUUID()},'in-progress',${new Date(time - 2 * DAY)},
        ${new Date(time - DAY)},1,100,'wood',1)`.execute(tx);
    const before = await seen(tx, worldId, time),
      rowsBefore = await sql<object>`select * from woodland_trees where world_id=${worldId}
        order by feature_id,tree_index`.execute(tx);
    expect(before.reduce((sum, row) => sum + row.remaining, 0)).toBe(count * 800 - 100);

    await sql`savepoint once`.execute(tx);
    await migrate(tx);
    const rows = await treeRows(tx, worldId);
    expect(rows).toHaveLength(count * OCTOBER.length);
    // The rows only gain their two columns.
    expect(rows).toEqual(rowsBefore.rows.map((row) => expect.objectContaining(row)));
    expect(Object.keys(rows[0]!)).toHaveLength(Object.keys(rowsBefore.rows[0]!).length + 2);
    expect(new Set(rows.map((row) => row.generation))).toEqual(new Set([0]));
    // Spread over three days, tree by tree, so that the forest does not change in one go.
    const offsets = rows.map((row) => row.workedAt!.getTime() - time);
    expect(Math.min(...offsets)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...offsets)).toBeLessThan(3 * DAY);
    expect(new Set(offsets).size).toBeGreaterThan(rows.length * 0.95);
    for (const day of [0, 1, 2])
      expect(offsets.filter((offset) => Math.floor(offset / DAY) === day).length).toBeGreaterThan(rows.length / 6);

    // No wood changes on the day, and every open trunk has at least its three days.
    expect(await seen(tx, worldId, time)).toEqual(before);
    for (const row of rows) {
      const { state } = treeWood(recordOf(row), time + TRUNK_ROT_MS - 1);
      if (row.stumpRemovedAt) expect(state).toBe('removed');
      else if (Number(row.remainingAmount) > 0) expect(state).toBe('felled');
      else expect(['stump', 'sapling']).toContain(state);
    }
    expect((await seen(tx, worldId, time + TRUNK_ROT_MS - 1)).map((row) => row.remaining)).toEqual(
      before.map((row) => row.remaining),
    );
    // Left alone, all but the removed trees are back; the undebited lot still holds its own.
    const grown = await seen(tx, worldId, time + 3 * DAY + TRUNK_GONE_MS + ADULT_AGE_MS);
    expect(grown.map((row) => row.remaining).sort()).toEqual(
      [...Array.from({ length: count - 1 }, () => 4 * WOOD_PER_TREE), 3 * WOOD_PER_TREE].sort(),
    );

    // The dates come from the place of the tree: migrating the same rows again gives the same.
    await sql`rollback to savepoint once`.execute(tx);
    await migrate(tx);
    expect(await treeRows(tx, worldId)).toEqual(rows);
    // The schema is the one of a database migrated in the ordinary way.
    expect(await catalog(tx)).toEqual(latest);
  });
}, 120_000);

it('dates the pending wood orders and marks them as earlier, with the trees that bore no wood', async () => {
  await at095(async (tx, { worldId, villageId, now }) => {
    const [first, second] = [randomUUID() as string, randomUUID() as string],
      at = now.toISOString(),
      dated = { at, legacy: true as const },
      stumps = (...trees: number[]) => trees.map((treeIndex) => ({ treeIndex, crop: 0, wood: false }));
    type Old = Pick<QueueDesignation, 'commandId' | 'mode' | 'treeIndices'>;
    interface Order {
      name: string;
      mode: 'cut' | 'clear';
      status?: 'completed' | 'external' | 'abandoned';
      trees: number[] | null;
      clear?: number[];
      shares: Old[] | null;
      expected: QueueDesignation[] | null;
      /** What the village still has to do on the day, by the shared rules. */
      plan?: { cut: number[]; remove: number[] };
    }
    const cutAll: Old = { commandId: first, mode: 'cut', treeIndices: null },
      orders: Order[] = [
        {
          name: 'cut without shares, whole case',
          mode: 'cut',
          trees: null,
          shares: null,
          expected: [{ commandId: null, mode: 'cut', treeIndices: null, ...dated, whole: true, seen: stumps(0, 4) }],
          plan: { cut: [1, 3], remove: [] },
        },
        {
          name: 'clearing without shares, whole case',
          mode: 'clear',
          trees: null,
          shares: null,
          expected: [{ commandId: null, mode: 'clear', treeIndices: null, ...dated, whole: true, seen: stumps(0, 4) }],
          plan: { cut: [1, 3], remove: [0, 1, 3, 4] },
        },
        {
          name: 'clearing without shares, named trees',
          mode: 'clear',
          trees: [4, 1],
          shares: null,
          expected: [{ commandId: null, mode: 'clear', treeIndices: [4, 1], ...dated, seen: stumps(4) }],
          plan: { cut: [1], remove: [4, 1] },
        },
        {
          name: 'cut without shares, some of its trees to clear',
          mode: 'cut',
          trees: [0, 1, 3],
          clear: [0, 1],
          shares: null,
          expected: [
            { commandId: null, mode: 'cut', treeIndices: [0, 1, 3], ...dated, seen: stumps(0) },
            { commandId: null, mode: 'clear', treeIndices: [0, 1], ...dated, seen: stumps(0) },
          ],
          // The stump leaves the cut, so it comes after the trees that stay in it.
          plan: { cut: [1, 3], remove: [1, 0] },
        },
        {
          name: 'cut without shares, an empty list to clear',
          mode: 'cut',
          trees: [1, 3],
          clear: [],
          shares: null,
          expected: [{ commandId: null, mode: 'cut', treeIndices: [1, 3], ...dated }],
          plan: { cut: [1, 3], remove: [] },
        },
        {
          name: 'the shares of two gestures',
          mode: 'cut',
          trees: [1, 3, 0, 2, 4],
          clear: [0, 2, 4],
          shares: [
            { commandId: first, mode: 'cut', treeIndices: [1, 3] },
            { commandId: second, mode: 'clear', treeIndices: [0, 2, 4] },
          ],
          expected: [
            { commandId: first, mode: 'cut', treeIndices: [1, 3], ...dated },
            // A stump already removed is not a young tree: nothing to tell of it.
            { commandId: second, mode: 'clear', treeIndices: [0, 2, 4], ...dated, seen: stumps(0, 4) },
          ],
          plan: { cut: [1, 3], remove: [0, 4] },
        },
        { name: 'no share left', mode: 'cut', trees: [], shares: [], expected: [] },
        { name: 'finished', mode: 'cut', status: 'completed', trees: null, shares: [cutAll], expected: [cutAll] },
        { name: 'taken over', mode: 'cut', status: 'external', trees: null, shares: [cutAll], expected: [cutAll] },
        {
          name: 'given up, without shares',
          mode: 'clear',
          status: 'abandoned',
          trees: null,
          shares: null,
          expected: null,
        },
      ];
    const ids = await groves(tx, worldId, now, orders.length);
    const site = async (resource: string, mode: string) =>
      (
        await sql<{ id: string }>`insert into extraction_worksites(world_id,village_id,command_id,resource_code,mode,
            worker_cap,requested_worker_cap,updated_at)
          values(${worldId},${villageId},${randomUUID()},${resource},${mode},1,1,${now}) returning id`.execute(tx)
      ).rows[0]!.id;
    const sites = { cut: await site('wood', 'cut'), clear: await site('wood', 'clear') };
    for (const [index, order] of orders.entries())
      await tx
        .insertInto('extractionWorksiteTargets')
        .values({
          worksiteId: sites[order.mode],
          worldId,
          villageId,
          featureId: ids[index]!,
          ordinal: index,
          status: order.status ?? 'pending',
          treeIndices: order.trees,
          clearTreeIndices: order.clear ?? null,
          designations: order.shares === null ? null : JSON.stringify(order.shares),
        })
        .execute();
    // A pending stone target has no shares, before as after.
    const rock = randomUUID();
    await sql`insert into world_features(id,world_id,feature_type_code,variant_seed)
      values(${rock},${worldId},'stone_outcrop',1)`.execute(tx);
    await tx
      .insertInto('extractionWorksiteTargets')
      .values({ worksiteId: await site('stone', 'extract'), worldId, villageId, featureId: rock, ordinal: 0 })
      .execute();

    await migrate(tx);

    const targets = new Map(
      (await tx.selectFrom('extractionWorksiteTargets').selectAll().where('worldId', '=', worldId).execute()).map(
        (row) => [row.featureId, row],
      ),
    );
    expect(targets.get(rock)!.designations).toBeNull();
    const trees = await treeRows(tx, worldId),
      all = Array.from({ length: SIZE }, (_, index) => index);
    for (const [index, order] of orders.entries()) {
      const row = targets.get(ids[index]!)!;
      expect({ name: order.name, shares: row.designations }).toEqual({ name: order.name, shares: order.expected });
      expect({ name: order.name, trees: row.treeIndices, clear: row.clearTreeIndices }).toEqual({
        name: order.name,
        trees: order.trees,
        clear: order.clear ?? null,
      });
      if (!order.plan) continue;
      const records = new Map(
        trees.filter((tree) => tree.featureId === row.featureId).map((tree) => [tree.treeIndex, recordOf(tree)]),
      );
      const plan = planQueue(targetDesignations(row, order.mode), all, records, now.getTime());
      // The removals ordered before the delivery all keep the range of the cut.
      expect({
        name: order.name,
        cut: plan.cut,
        remove: plan.remove,
        legacy: plan.legacy,
        dropped: plan.dropped,
      }).toEqual({
        name: order.name,
        ...order.plan,
        legacy: order.plan.remove,
        dropped: [],
      });
    }
  });
}, 120_000);

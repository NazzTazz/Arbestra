import { randomUUID } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  caseWood,
  nextCaseDeadline,
  treeWood,
  WOOD_PER_TREE,
  type TreeRecord,
  type TreeState,
} from '@arbestra/contracts';
import {
  readWoodlandTrees,
  woodlandTreesField,
  woodlandTreeStatesSql,
  type RawWoodlandTreeState,
} from '../modules/deposits/woodland.js';
import { createDatabase } from './connection.js';
import { migrateToLatest } from './migrate.js';
import type { Database } from './schema.js';
import { testDatabaseUrl } from './test-environment.js';

/** The `resource_deposits` view (migration 096) copies the stages of `treeWood` in SQL: both must give
 * the same wood just before, at and after every deadline, whatever the lots due and not yet debited, and
 * so must the trees the server reads and those it sends. */
const url = testDatabaseUrl(),
  target = new URL(url);
if (target.hostname !== '127.0.0.1' || !/^\/arbestra(_\d+)?_test$/.test(target.pathname))
  throw Error('Unexpected regrowth view test database');
const db = createDatabase(url);
beforeAll(() => migrateToLatest(url), 120_000);
afterAll(() => db.destroy());
class Rollback extends Error {}

const HOUR = 3_600_000;
/** The 792 hours of a trunk left to rot cross the change of clocks of 29 March in Paris. */
const START = Date.parse('2026-03-10T00:00:00.000Z');
const END = 3000;

/** Every date in hours from START. */
interface Tree {
  remaining: number;
  reserved?: number;
  /** Null: the row was written without it, `updated` counts. */
  worked?: number | null;
  updated?: number;
  removed?: true;
  generation?: number;
}
interface Lot {
  tree: number;
  /** 0: the removal of the tree. */
  amount: number;
  due: number;
  /** Already debited: the rows hold its outcome. */
  debited?: true;
}
interface Case {
  name: string;
  /** Trees of the case, those without a row included. */
  size: number;
  trees: Tree[];
  lots?: Lot[];
  cleared?: true;
  /** Computed by hand: from this hour on, the wood and its reserved part. */
  expected: Array<[hour: number, remaining: number, reserved: number]>;
}
const cases: Case[] = [
  { name: 'untouched', size: 2, trees: [], expected: [[0, 1000, 0]] },
  {
    name: 'a trunk rots, leaves its stump and grows back',
    size: 2,
    trees: [{ remaining: 300 }],
    expected: [
      [0, 800, 0],
      [72, 500, 0],
      [792, 1000, 0],
    ],
  },
  {
    name: 'a stump grows back',
    size: 2,
    trees: [{ remaining: 0, generation: 2 }],
    expected: [
      [0, 500, 0],
      [672, 1000, 0],
    ],
  },
  { name: 'a removed tree never does', size: 2, trees: [{ remaining: 0, removed: true }], expected: [[0, 500, 0]] },
  {
    name: 'a removal under way, then due, keeps a tree from being adult',
    size: 2,
    trees: [{ remaining: 0 }],
    lots: [{ tree: 0, amount: 0, due: 700 }],
    expected: [[0, 500, 0]],
  },
  {
    name: 'a removal already debited does not hold its neighbour',
    size: 2,
    trees: [{ remaining: 0, removed: true }, { remaining: 0 }],
    lots: [{ tree: 0, amount: 0, due: 10, debited: true }],
    expected: [
      [0, 0, 0],
      [672, 500, 0],
    ],
  },
  {
    name: 'a trunk with a due lot rots from its deadline, only its rest is lost',
    size: 2,
    trees: [{ remaining: 300, reserved: 100 }],
    lots: [{ tree: 0, amount: 100, due: 50 }],
    // Never adult until the village debits its lot.
    expected: [
      [0, 800, 100],
      [50, 700, 0],
      [122, 500, 0],
    ],
  },
  {
    name: 'a lot under way protects its trunk past three days',
    size: 2,
    trees: [{ remaining: 300, reserved: 100 }],
    lots: [{ tree: 0, amount: 100, due: 100 }],
    expected: [
      [0, 800, 100],
      [100, 700, 0],
      [172, 500, 0],
    ],
  },
  {
    name: 'a due lot empties the trunk',
    size: 2,
    trees: [{ remaining: 100, reserved: 100 }],
    lots: [{ tree: 0, amount: 100, due: 10 }],
    expected: [
      [0, 600, 100],
      [10, 500, 0],
    ],
  },
  {
    name: 'lots due out of order count from the latest',
    size: 2,
    trees: [{ remaining: 300, reserved: 200 }],
    lots: [
      { tree: 0, amount: 100, due: 60 },
      { tree: 0, amount: 100, due: 20 },
    ],
    expected: [
      [0, 800, 200],
      [20, 700, 100],
      [60, 600, 0],
      [132, 500, 0],
    ],
  },
  {
    name: 'a due lot is older than the last debit',
    size: 2,
    trees: [{ remaining: 300, reserved: 100, worked: 40, updated: 40 }],
    lots: [
      { tree: 0, amount: 100, due: 20 },
      { tree: 0, amount: 100, due: 40, debited: true },
    ],
    expected: [
      [0, 800, 100],
      [20, 700, 0],
      [112, 500, 0],
    ],
  },
  {
    name: 'one lot due, one under way',
    size: 2,
    trees: [{ remaining: 300, reserved: 200 }],
    lots: [
      { tree: 0, amount: 100, due: 20 },
      { tree: 0, amount: 100, due: 500 },
    ],
    expected: [
      [0, 800, 200],
      [20, 700, 100],
      [500, 600, 0],
      [572, 500, 0],
    ],
  },
  {
    name: 'without worked_at, updated_at dates the row',
    size: 3,
    trees: [
      { remaining: 0, worked: null, updated: 5 },
      { remaining: 200, worked: null, updated: 7 },
    ],
    expected: [
      [0, 700, 0],
      [79, 500, 0],
      [677, 1000, 0],
      [799, 1500, 0],
    ],
  },
  {
    name: 'worked_at prevails over a later updated_at',
    size: 1,
    trees: [{ remaining: 400, worked: 1, updated: 60 }],
    expected: [
      [0, 400, 0],
      [73, 0, 0],
      [793, 500, 0],
    ],
  },
  {
    name: 'a whole case of several generations comes back tree by tree',
    size: 3,
    trees: [
      { remaining: 0 },
      { remaining: 0, worked: 24, generation: 1 },
      { remaining: 500, worked: 48, generation: 3 },
    ],
    expected: [
      [0, 500, 0],
      [120, 0, 0],
      [672, 500, 0],
      [696, 1000, 0],
      [840, 1500, 0],
    ],
  },
  {
    name: 'a cleared case never grows back, its rows left as they were',
    size: 2,
    trees: [{ remaining: 0 }, { remaining: 200 }],
    cleared: true,
    expected: [[0, 0, 0]],
  },
];

/** What the server makes of the rows at `at`: the lots due and not yet debited are cut. */
function records({ trees, lots = [] }: Case, at: number): TreeRecord[] {
  return trees.map((tree, treeIndex) => {
    const own = lots.filter((lot) => lot.tree === treeIndex && !lot.debited),
      due = own.filter((lot) => lot.amount > 0 && START + lot.due * HOUR <= at),
      cut = due.reduce((sum, lot) => sum + lot.amount, 0),
      hold = own.some((lot) => lot.amount === 0) ? 'removal' : cut > 0 ? 'debit' : undefined;
    return {
      treeIndex,
      remainingAmount: tree.remaining - cut,
      reservedAmount: (tree.reserved ?? 0) - cut,
      stumpRemoved: tree.removed ?? false,
      workedAt: new Date(
        START +
          Math.max(tree.worked === null ? tree.updated! : (tree.worked ?? 0), ...due.map((lot) => lot.due)) * HOUR,
      ).toISOString(),
      generation: tree.generation ?? 0,
      ...(hold ? { hold } : {}),
    };
  });
}

/** Every instant a case changes at, by itself (`nextCaseDeadline`) or by a lot becoming due. */
function deadlines(row: Case): number[] {
  const found: number[] = [];
  for (let at = START; ; ) {
    const dates = (row.lots ?? []).map((lot) => START + lot.due * HOUR).filter((due) => due > at),
      stage = nextCaseDeadline(records(row, at), at);
    if (stage !== null) dates.push(stage);
    if (!dates.length) return found;
    at = Math.min(...dates);
    found.push(at);
  }
}

async function insert(
  tx: Transaction<Database>,
  worldId: string,
  /** A village has one lot under way per case: each of its lots comes from another. */
  villages: readonly string[],
  row: Case,
  cellX: number,
) {
  const featureId = randomUUID(),
    date = (hour: number) => new Date(START + hour * HOUR),
    missing = row.trees.reduce((sum, tree) => sum + WOOD_PER_TREE - tree.remaining, 0),
    remaining = row.cleared ? 0 : row.size * WOOD_PER_TREE - missing;
  await tx
    .insertInto('worldFeatures')
    .values({ id: featureId, worldId, featureTypeCode: 'woodland', state: 'available', variantSeed: 1 })
    .execute();
  await tx
    .insertInto('woodlandDeposits')
    .values({
      worldId,
      featureId,
      cellX,
      cellY: 0,
      initialAmount: row.size * WOOD_PER_TREE,
      remainingAmount: remaining,
      reservedAmount: row.trees.reduce((sum, tree) => sum + (tree.reserved ?? 0), 0),
      cutAmount: 1000,
      cleared: row.cleared ?? false,
      revision: 1,
      updatedAt: date(0),
      regrowthUpdatedAt: date(0),
    })
    .execute();
  for (const [treeIndex, tree] of row.trees.entries())
    await tx
      .insertInto('woodlandTrees')
      .values({
        worldId,
        featureId,
        treeIndex,
        remainingAmount: tree.remaining,
        reservedAmount: tree.reserved ?? 0,
        felledAt: date(-24),
        stumpRemovedAt: tree.removed ? date(0) : null,
        updatedAt: date(tree.updated ?? 0),
        workedAt: tree.worked === null ? null : date(tree.worked ?? 0),
        generation: tree.generation ?? 0,
      })
      .execute();
  for (const [index, lot] of (row.lots ?? []).entries())
    await tx
      .insertInto('depositExtractions')
      .values({
        worldId,
        villageId: villages[index]!,
        featureId,
        resourceCode: 'wood',
        commandId: randomUUID(),
        worksiteId: null,
        status: lot.debited ? 'completed' : 'in-progress',
        startedAt: date(-1),
        completesAt: date(lot.due),
        completedAt: lot.debited ? date(lot.due) : null,
        woodDebitedAt: lot.debited ? date(lot.due) : null,
        workerCount: 1,
        reservedAmount: lot.amount,
        treeIndex: lot.tree,
        transportMs: 0,
        pathCells: sql`'[]'::jsonb`,
      })
      .execute();
  return featureId;
}

it('gives the wood of the shared function around every deadline of every case', async () => {
  const states = new Set<TreeState | 'regrown'>();
  let instants = 0;
  await db
    .transaction()
    .execute(async (tx) => {
      // A day of `interval` would shift with the clocks: the stages are counted in hours.
      await sql`set local time zone 'Europe/Paris'`.execute(tx);
      const worldId = randomUUID(),
        villages = [randomUUID(), randomUUID()];
      await sql`insert into worlds(id,slug,name,topology,width_cells,height_cells,chunk_size,seed,generation_status)
        values(${worldId},${'regrowth-' + worldId},'Fixture','torus',128,128,32,1,'ready')`.execute(tx);
      for (const id of villages) {
        await sql`insert into accounts(id,email,password_hash) values(${id},${id + '@regrowth.test'},'fixture')`.execute(
          tx,
        );
        await sql`insert into world_memberships(world_id,account_id,player_name) values(${worldId},${id},${id})`.execute(
          tx,
        );
        await sql`insert into villages(id,world_id,owner_account_id,name,anchor_cell_x,anchor_cell_y)
          values(${id},${worldId},${id},'Fixture',${villages.indexOf(id)}::integer,64)`.execute(tx);
      }
      const features = new Map<string, Case>();
      for (const [index, row] of cases.entries()) features.set(await insert(tx, worldId, villages, row, index), row);

      const clocks = new Set([START, START + END * HOUR]);
      for (const row of cases)
        for (const at of [...deadlines(row), ...row.expected.slice(1).map(([hour]) => START + hour * HOUR)])
          for (const instant of [at - 1, at, at + 1]) clocks.add(instant);
      for (const at of [...clocks].sort((a, b) => a - b)) {
        await sql`select set_config('arbestra.economy_through',${new Date(at).toISOString()},true)`.execute(tx);
        const { rows } = await sql<{
          featureId: string;
          remaining: number;
          reserved: number;
          cut: number;
          sent: RawWoodlandTreeState[] | null;
        }>`
          select feature_id, remaining_amount::integer as remaining, reserved_amount::integer as reserved,
            cut_amount::integer as cut, ${woodlandTreeStatesSql(worldId, sql.ref('resource_deposits.feature_id'))} as sent
          from resource_deposits where world_id=${worldId}`.execute(tx);
        expect(rows).toHaveLength(cases.length);
        for (const { featureId, ...seen } of rows) {
          const row = features.get(featureId)!,
            trees = records(row, at),
            shared = caseWood({ initialAmount: row.size * WOOD_PER_TREE, cleared: row.cleared ?? false, trees }, at),
            [, remaining, reserved] = row.expected.findLast(([hour]) => START + hour * HOUR <= at)!,
            due = (row.lots ?? []).filter((lot) => !lot.debited && START + lot.due * HOUR <= at),
            label = `${row.name}, ${(at - START) / HOUR} h`;
          for (const tree of trees) {
            const wood = treeWood(tree, at);
            states.add(wood.regrown ? 'regrown' : wood.state);
          }
          expect({ label, remaining: seen.remaining, reserved: seen.reserved }).toEqual({ label, remaining, reserved });
          expect({ label, remaining: shared.remaining, reserved: shared.reserved }).toEqual({
            label,
            remaining,
            reserved,
          });
          // The client has the same trees, a due removal shown as done.
          const removed = (row.lots ?? []).filter((lot) => lot.amount === 0 && START + lot.due * HOUR <= at);
          expect({ label, trees: woodlandTreesField(seen.sent).trees ?? [] }).toEqual({
            label,
            trees: trees.map((tree) => ({
              ...tree,
              stumpRemoved: tree.stumpRemoved || removed.some((lot) => !lot.debited && lot.tree === tree.treeIndex),
              felledAt: new Date(START - 24 * HOUR).toISOString(),
            })),
          });
          // Rotten wood is nobody's: only the lots count as cut.
          expect({ label, cut: seen.cut }).toEqual({
            label,
            cut: 1000 + due.reduce((sum, lot) => sum + lot.amount, 0),
          });
        }
        instants++;
      }
      // The server reads its trees at the instant it is given, whatever the bound of the transaction (now END).
      for (const [featureId, row] of features)
        for (const at of [START, ...deadlines(row).flatMap((instant) => [instant - 1, instant, instant + 1])]) {
          const read = await readWoodlandTrees(tx, worldId, featureId, null, new Date(at));
          expect({ name: row.name, at, trees: [...read.records.values()] }).toEqual({
            name: row.name,
            at,
            trees: records(row, at),
          });
          expect(read.all).toHaveLength(row.size);
        }
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
  expect(instants).toBeGreaterThan(100);
  expect([...states].sort()).toEqual(['felled', 'regrown', 'removed', 'rotten', 'sapling', 'shrub', 'stump'].sort());
}, 120_000);

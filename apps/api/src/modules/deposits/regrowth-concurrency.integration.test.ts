import { ADULT_AGE_MS, TRUNK_ROT_MS, WOOD_LOT, type WoodMode } from '@arbestra/contracts';
import { sql, type Transaction } from 'kysely';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createDatabase } from '../../database/connection.js';
import { migrateToLatest } from '../../database/migrate.js';
import { resetE2eState } from '../../database/reset-e2e.js';
import type { Database } from '../../database/schema.js';
import { testDatabaseUrl } from '../../database/test-environment.js';
import {
  balanced,
  drops,
  dropGrove,
  economyAt,
  grove,
  later,
  neighbour,
  order,
  space,
  stock,
  target,
  tree,
  underWay,
  villageId,
  wake,
  worldId,
  type TouchedTree,
} from './regrowth.fixture.js';
import { startStoneExtraction } from './stone-extractions.js';
import { nextWoodWork, readWoodlandTrees, reserveWoodLot } from './woodland.js';

/** Two villages on a tree at the instant it changes stage
 * (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md §9): the first holds the case behind a
 * barrier, the second is seen waiting for it in PostgreSQL, then both finish.
 * Their bounds are chosen, on either side of the deadline. */
const url = testDatabaseUrl(),
  db = createDatabase(url);
type Tx = Transaction<Database>;
let t: Date, other: { account: string; id: string }, featureId: string | undefined;
beforeAll(async () => {
  await migrateToLatest(url);
});
beforeEach(async () => {
  await resetE2eState(url);
  await db.transaction().execute(async (tx) => {
    ({ t } = await tx
      .selectNoFrom(sql<Date>`date_trunc('milliseconds',statement_timestamp())`.as('t'))
      .executeTakeFirstOrThrow());
    other = await neighbour(tx, t);
  });
});
afterAll(async () => {
  await db.destroy();
});

/** Runs a test on a committed grove, then removes everything it left. */
async function onGrove(trees: number, touched: Record<number, TouchedTree>, run: (id: string) => Promise<void>) {
  try {
    featureId = await db.transaction().execute((tx) => grove(tx, t, trees, touched));
    await run(featureId);
  } finally {
    await resetE2eState(url);
    if (featureId) await dropGrove(db, featureId);
    featureId = undefined;
    await db.deleteFrom('accounts').where('id', '=', other.account).execute();
  }
}
const bounded = <T>(promise: Promise<T>, what: string) => {
  let timer!: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Regrowth concurrency timeout: ${what}`)), 10_000);
    }),
  ]).finally(() => clearTimeout(timer));
};
/** `first` writes, then waits at the barrier with its locks; `second` starts and
 * must be blocked by it; both then finish. */
async function race<A, B>(first: (tx: Tx) => Promise<A>, second: (tx: Tx) => Promise<B>): Promise<[A, B]> {
  let release!: () => void, ready!: () => void, started!: (pid: number) => void;
  const held = new Promise<void>((resolve) => (ready = resolve)),
    gate = new Promise<void>((resolve) => (release = resolve)),
    waiter = new Promise<number>((resolve) => (started = resolve));
  const backend = async (tx: Tx) =>
    (await tx.selectNoFrom(sql<number>`pg_backend_pid()`.as('pid')).executeTakeFirstOrThrow()).pid;
  let holder = 0;
  const running: Promise<unknown>[] = [];
  try {
    const a = db.transaction().execute(async (tx) => {
      holder = await backend(tx);
      const result = await first(tx);
      ready();
      await gate;
      return result;
    });
    running.push(a);
    // A failure of the first is reported as such, not as a timeout.
    await bounded(Promise.race([held, a]), 'the first village');
    const b = db.transaction().execute(async (tx) => {
      started(await backend(tx));
      return second(tx);
    });
    running.push(b);
    const pid = await bounded(waiter, 'the second village'),
      deadline = Date.now() + 5000;
    let waiting = false;
    while (!waiting && Date.now() < deadline) {
      ({ waiting } = (
        await sql<{ waiting: boolean }>`select coalesce(bool_or(wait_event_type='Lock'
            and ${holder}=any(pg_blocking_pids(pid))),false) as waiting
          from pg_stat_activity where pid=${pid}`.execute(db)
      ).rows[0]!);
      if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(waiting).toBe(true);
    release();
    return await bounded(Promise.all([a, b]), 'the end');
  } finally {
    release();
    await Promise.allSettled(running);
  }
}
/** The first free lot of the case, taken by a village at `at`. */
const cutAt = (village: string, at: Date, id: string) => async (tx: Tx) => {
  const economy = await economyAt(tx, village, at, id);
  const lot = await startStoneExtraction(tx, { ...space, worldId, villageId: village }, economy, id, randomUUID(), 1);
  return (await underWay(tx, id, village)).find((row) => row.id === lot)!;
};
/** A wake of a village at `at`: what its orders make leave on the case. */
const wakeAt = (village: string, at: Date, id: string) => async (tx: Tx) => {
  await wake(tx, village, at);
  return (await underWay(tx, id, village)).map((lot) => [lot.treeIndex, Number(lot.reservedAmount)]);
};
const ordered = (village: string, at: Date, mode: WoodMode, id: string, trees: number[]) =>
  db.transaction().execute((tx) => order(tx, village, at, mode, id, trees));
const check = (id: string, at: Date) => db.transaction().execute((tx) => balanced(tx, id, at));
const settle = (village: string, at: Date) => db.transaction().execute((tx) => economyAt(tx, village, at));

it('starts one generation only when two villages take a regrown tree at once', async () => {
  // A trunk of 200 that rotted, then grew back: the case still counts its rest.
  const workedAt = later(t, -(ADULT_AGE_MS + 120 * 3_600_000));
  await onGrove(2, { 0: { left: 200, workedAt } }, async (id) => {
    expect((await check(id, t)).remainingAmount).toBe(1000);
    const [mine, theirs] = await race(cutAt(villageId, t, id), cutAt(other.id, later(t, 5), id));
    for (const lot of [mine, theirs]) expect(lot).toMatchObject({ treeIndex: 0, reservedAmount: '100' });
    expect(await tree(db, id, 0)).toMatchObject({
      generation: 1,
      remainingAmount: 500,
      reservedAmount: 200,
      felledAt: t,
    });
    expect(await check(id, later(t, 5))).toMatchObject({ remainingAmount: 1000, availableAmount: 800 });
    await settle(other.id, theirs.completesAt);
    await settle(villageId, theirs.completesAt);
    expect(await tree(db, id, 0)).toMatchObject({
      generation: 1,
      remainingAmount: 300,
      reservedAmount: 0,
      workedAt: theirs.completesAt,
    });
    expect((await check(id, theirs.completesAt)).remainingAmount).toBe(800);
  });
}, 60_000);

it('gives an ordinary lot to a village whose bound is earlier than the write it waited for', async () => {
  await onGrove(1, { 0: { left: 0, workedAt: later(t, -ADULT_AGE_MS) } }, async (id) => {
    // The second read its bound first, then waited: the tree is felled in its future.
    const at = later(t, 1000);
    const [mine, theirs] = await race(cutAt(villageId, at, id), cutAt(other.id, t, id));
    expect(theirs).toMatchObject({ treeIndex: 0, reservedAmount: '100', startedAt: t });
    expect(await tree(db, id, 0)).toMatchObject({ generation: 1, reservedAmount: 200, felledAt: at, workedAt: at });
    await check(id, t);
    await check(id, at);
    // Debited in the order of the wakes, dated from the latest deadline.
    expect(mine.completesAt.getTime()).toBeGreaterThan(theirs.completesAt.getTime());
    await settle(villageId, mine.completesAt);
    await settle(other.id, mine.completesAt);
    expect(await tree(db, id, 0)).toMatchObject({ remainingAmount: 300, workedAt: mine.completesAt });
    expect((await check(id, mine.completesAt)).remainingAmount).toBe(300);
  });
}, 60_000);

it('finishes a removal started before the tree is adult, against the cut of another village after it', async () => {
  const adult = later(t, 5000);
  await onGrove(2, { 0: { left: 0, workedAt: later(adult, -ADULT_AGE_MS) } }, async (id) => {
    const siteId = await ordered(villageId, t, 'clear', id, [0]);
    const [removal, refused] = await race(wakeAt(villageId, t, id), async (tx) => {
      const economy = await economyAt(tx, other.id, adult, id);
      const { records } = await readWoodlandTrees(tx, worldId, id, null, adult);
      const work = nextWoodWork({ records }, { cut: [0], remove: [] }, adult);
      const refusal = await reserveWoodLot(tx, worldId, id, { treeIndex: 0, amount: WOOD_LOT }, economy.through).catch(
        (error: unknown) => error,
      );
      return { work, refusal, record: records.get(0) };
    });
    expect(removal).toEqual([[0, 0]]);
    expect(refused.record).toMatchObject({ hold: 'removal' });
    expect(refused.work).toEqual({ kind: 'done' });
    expect(refused.refusal).toMatchObject({ statusCode: 409, code: 'DEPOSIT_FULLY_COMMITTED' });
    expect(await tree(db, id, 0)).toMatchObject({ generation: 0, remainingAmount: 0, reservedAmount: 0 });
    expect((await check(id, adult)).remainingAmount).toBe(500);
    const [lot] = await underWay(db, id, villageId);
    expect(lot!.completesAt.getTime()).toBeGreaterThan(adult.getTime());
    await settle(villageId, lot!.completesAt);
    expect((await tree(db, id, 0))!.stumpRemovedAt).toEqual(lot!.completesAt);
    expect((await target(db, siteId)).status).toBe('completed');
    expect((await check(id, later(adult, ADULT_AGE_MS))).remainingAmount).toBe(500);
  });
}, 60_000);

it('leaves the tree to the village that cuts it first, although the removal has an earlier bound', async () => {
  await onGrove(2, { 0: { left: 0, workedAt: later(t, -ADULT_AGE_MS) } }, async (id) => {
    const before = later(t, -5000),
      siteId = await ordered(villageId, before, 'clear', id, [0]);
    const [lot, removals] = await race(cutAt(other.id, t, id), wakeAt(villageId, before, id));
    expect(lot).toMatchObject({ treeIndex: 0, reservedAmount: '100' });
    // The young tree it was to remove has been adult, then felled: the order falls.
    expect(removals).toEqual([]);
    expect(await target(db, siteId)).toMatchObject({ status: 'completed', designations: [] });
    expect(await drops(db, id)).toMatchObject([{ villageId, treeIndices: [0], gesture: 'clear', reason: 'grown' }]);
    expect(await tree(db, id, 0)).toMatchObject({ generation: 1, remainingAmount: 500, reservedAmount: 100 });
    await check(id, t);
  });
}, 60_000);

it('protects a trunk cut just before it rots from the removal that waited for it', async () => {
  const rots = later(t, 1000);
  await onGrove(2, { 0: { left: 200, workedAt: later(rots, -TRUNK_ROT_MS) } }, async (id) => {
    const siteId = await ordered(villageId, t, 'clear', id, [0]);
    // Without the other village, the trunk would be rotten at that bound: only to remove.
    expect((await check(id, rots)).remainingAmount).toBe(500);
    const [lot, left] = await race(cutAt(other.id, later(rots, -1), id), wakeAt(villageId, rots, id));
    expect(lot).toMatchObject({ treeIndex: 0, reservedAmount: '100' });
    // The trunk is wood again: the clearing cuts what is left, it removes nothing under the other lot.
    expect(left).toEqual([[0, 100]]);
    expect(await tree(db, id, 0)).toMatchObject({ remainingAmount: 200, reservedAmount: 200, stumpRemovedAt: null });
    expect((await check(id, rots)).remainingAmount).toBe(700);
    const mine = (await underWay(db, id, villageId))[0]!,
      end = new Date(Math.max(mine.completesAt.getTime(), lot.completesAt.getTime()));
    await settle(villageId, end);
    await settle(other.id, end);
    expect(await stock(db, other.id)).toBe(100);
    expect(await tree(db, id, 0)).toMatchObject({ remainingAmount: 0, reservedAmount: 0 });
    expect((await check(id, end)).remainingAmount).toBe(500);
    expect((await target(db, siteId)).status).toBe('pending');
  });
}, 60_000);

it('refuses the cut that waited for the removal of a trunk rotten since: its wood is credited to nobody', async () => {
  await onGrove(2, { 0: { left: 200, workedAt: later(t, -TRUNK_ROT_MS) } }, async (id) => {
    await ordered(villageId, t, 'clear', id, [0]);
    const before = later(t, -1),
      cutSite = await ordered(other.id, before, 'cut', id, [0]);
    expect((await check(id, before)).remainingAmount).toBe(700);
    const [removal, lots] = await race(wakeAt(villageId, t, id), wakeAt(other.id, before, id));
    expect(removal).toEqual([[0, 0]]);
    expect(lots).toEqual([]);
    expect((await target(db, cutSite)).status).toBe('completed');
    expect(await tree(db, id, 0)).toMatchObject({ remainingAmount: 0, reservedAmount: 0, workedAt: t });
    for (const at of [before, t]) expect((await check(id, at)).remainingAmount).toBe(500);
    const [lot] = await underWay(db, id);
    await settle(villageId, lot!.completesAt);
    expect((await tree(db, id, 0))!.stumpRemovedAt).toEqual(lot!.completesAt);
    expect(await stock(db, other.id)).toBe(0);
    expect((await check(id, lot!.completesAt)).cutAmount).toBe(300);
  });
}, 60_000);

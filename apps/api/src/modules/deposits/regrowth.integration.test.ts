import { randomUUID } from 'node:crypto';
import {
  ADULT_AGE_MS,
  SAPLING_AGE_MS,
  SHRUB_AGE_MS,
  TRUNK_GONE_MS,
  TRUNK_ROT_MS,
  WOOD_LOT,
  type QueueDesignation,
  type WoodMode,
} from '@arbestra/contracts';
import { sql, type Transaction } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase } from '../../database/connection.js';
import { migrateToLatest } from '../../database/migrate.js';
import { resetE2eState } from '../../database/reset-e2e.js';
import type { Database } from '../../database/schema.js';
import type { ScheduledTask } from '../../jobs/scheduled-tasks.js';
import { DEVELOPMENT_IDS } from '../../database/seed.js';
import { testDatabaseUrl } from '../../database/test-environment.js';
import { demolitionCommandV2 } from '../villages/demolition.js';
import { acceptHarvestIntent } from '../villages/harvest-intents.js';
import { HARVEST_SUBMISSION_TASK, processHarvestSubmission } from '../villages/harvest-submissions.js';
import { constructBuilding } from '../villages/legacy-commands.fixture.js';
import { ownedVillage, prepareWorksiteSelection, previewExploitation } from '../villages/service.js';
import {
  balanced,
  cell,
  drops,
  dropGrove,
  economyAt,
  grove,
  HOUR,
  later,
  neighbour,
  order,
  rewriteShares,
  space,
  stock,
  target,
  team,
  tree,
  underWay,
  villageId,
  wake,
  worldId,
  type TouchedTree,
} from './regrowth.fixture.js';
import { appendPoolTargets, changeExtractionPool } from './extraction-pools.js';
import { startStoneExtraction } from './stone-extractions.js';
import { clearWoodland, readWoodlandTrees, reserveWoodLot } from './woodland.js';
import { admitWorksites } from './worksites.js';

/** Trunks rot and trees grow back in place, without any write
 * (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md): the rules of the economy. */
const url = testDatabaseUrl(),
  db = createDatabase(url);
type Tx = Transaction<Database>;
beforeAll(async () => {
  await migrateToLatest(url);
  await resetE2eState(url);
});
afterAll(() => db.destroy());

const rollback = new Error('regrowth fixture rollback');
/** `t`: the instant of the test, in whole milliseconds like every bound. */
async function fixture(run: (tx: Tx, t: Date) => Promise<void>) {
  try {
    await db.transaction().execute(async (tx) => {
      const { t } = await tx
        .selectNoFrom(sql<Date>`date_trunc('milliseconds',statement_timestamp())`.as('t'))
        .executeTakeFirstOrThrow();
      await team(tx, villageId, t);
      await run(tx, t);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
}
/** A tree whose last lot ended `age` ago. */
const worked = (t: Date, age: number, left = 0, generation = 0): TouchedTree => ({
  left,
  workedAt: later(t, -age),
  generation,
});
const DAY = 24 * HOUR;
/** The commands of the player, inside the transaction of the test. */
const local = (tx: Tx) =>
  ({
    transaction: () => ({ execute: <T>(run: (tx: Tx) => Promise<T>) => run(tx) }),
  }) as unknown as typeof db;
const gesture = (
  tx: Tx,
  featureId: string,
  treeIndices: number[] | null,
  woodMode: WoodMode = 'cut',
  commandId: string = randomUUID(),
  gestureAt?: Date,
) =>
  acceptHarvestIntent(
    local(tx),
    DEVELOPMENT_IDS.account,
    'aube',
    villageId,
    {
      commandId,
      gardens: [],
      wood: [featureId],
      ...(treeIndices ? { woodTrees: [{ featureId, treeIndices }] } : {}),
      woodMode,
      stone: [],
    },
    gestureAt,
  );
const queued = (tx: Tx, featureId: string) =>
  tx
    .selectFrom('extractionWorksiteTargets as t')
    .innerJoin('extractionWorksites as s', 's.id', 't.worksiteId')
    .select(['t.treeIndices', 't.clearTreeIndices', 't.designations', 't.worksiteId'])
    .where('t.featureId', '=', featureId)
    .where('t.villageId', '=', villageId)
    .where('t.status', '=', 'pending')
    .where('s.poolResource', '=', 'wood')
    .executeTakeFirst();
/** What a gesture on the case would be answered at `at`. */
async function select(tx: Tx, at: Date, mode: WoodMode, featureId: string, treeIndices?: number[]) {
  const owned = await ownedVillage(tx, DEVELOPMENT_IDS.account, 'aube', villageId);
  await sql`select set_config('arbestra.economy_through', ${at.toISOString()}, true)`.execute(tx);
  const { included, excluded } = await prepareWorksiteSelection(
    tx,
    owned,
    { worldId, villageId, through: at },
    {
      commandId: randomUUID(),
      mode,
      workerCap: 10,
      featureIds: [featureId],
      ...(treeIndices ? { woodTrees: [{ featureId, treeIndices }] } : {}),
    },
  );
  return {
    included: included.map((item) => item.treeIndices ?? null),
    excluded: excluded.map(({ reason, treeIndex, adultAt }) => ({
      reason,
      ...(treeIndex === undefined ? {} : { treeIndex }),
      ...(adultAt === undefined ? {} : { adultAt }),
    })),
  };
}

/** Wakes the village at each deadline until nothing is under way nor pending on
 * the case; the case is checked against its trees after each wake. */
async function work(tx: Tx, featureId: string, from: Date, village = villageId) {
  const lots: Array<[number | null, number]> = [];
  let at = from;
  for (let step = 0; step < 200; step++) {
    await wake(tx, village, at);
    await balanced(tx, featureId, at);
    const [running] = await underWay(tx, featureId, village);
    if (running) {
      lots.push([running.treeIndex, Number(running.reservedAmount)]);
      at = running.completesAt;
      continue;
    }
    const pending = await tx
      .selectFrom('extractionWorksiteTargets')
      .select('featureId')
      .where('featureId', '=', featureId)
      .where('villageId', '=', village)
      .where('status', '=', 'pending')
      .executeTakeFirst();
    if (!pending) return { lots, at };
    at = later(at, HOUR); // The team rests, then leaves again.
  }
  throw new Error('The order never ends');
}
const five = (index: number) => Array.from({ length: 5 }, () => [index, WOOD_LOT]);

it('refuses to cut a stump, a sapling, a shrub and a rotten trunk, with the date they will be adult; takes a regrown tree', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 5, {
      0: worked(t, HOUR),
      1: worked(t, SAPLING_AGE_MS),
      2: worked(t, SHRUB_AGE_MS),
      3: worked(t, TRUNK_ROT_MS, 200),
      4: worked(t, ADULT_AGE_MS),
    });
    expect((await balanced(tx, id, t)).remainingAmount).toBe(500);
    const growing = (treeIndex: number, age: number) => ({
      reason: 'tree-growing',
      treeIndex,
      adultAt: later(t, ADULT_AGE_MS - age).toISOString(),
    });
    expect(await select(tx, t, 'cut', id, [0, 1, 2, 3])).toEqual({
      included: [],
      excluded: [
        growing(0, HOUR),
        growing(1, SAPLING_AGE_MS),
        growing(2, SHRUB_AGE_MS),
        { reason: 'tree-rotten', treeIndex: 3 },
      ],
    });
    // Beside a tree to cut, they are left out in silence.
    expect(await select(tx, t, 'cut', id, [0, 1, 2, 3, 4])).toEqual({ included: [[4]], excluded: [] });
    expect(await select(tx, t, 'cut', id)).toEqual({ included: [null], excluded: [] });
    // One instant before, nothing is left to cut on the whole case: the earliest date answers.
    const before = later(t, -1);
    expect(await select(tx, before, 'cut', id, [4])).toEqual({ included: [], excluded: [growing(4, ADULT_AGE_MS)] });
    expect(await select(tx, later(t, -HOUR), 'cut', id, [3])).toEqual({ included: [[3]], excluded: [] });
    // The departure itself decides again under the lock: refused, never a failure of the wake.
    for (const treeIndex of [0, 1, 2, 3])
      await expect(reserveWoodLot(tx, worldId, id, { treeIndex, amount: WOOD_LOT }, t)).rejects.toMatchObject({
        statusCode: 409,
        code: 'DEPOSIT_FULLY_COMMITTED',
      });
    await balanced(tx, id, t);
    const { lots } = await (await order(tx, villageId, t, 'cut', id, [4]), work(tx, id, t));
    expect(lots).toEqual(five(4));
    expect(await tree(tx, id, 4)).toMatchObject({ remainingAmount: 0, generation: 1, felledAt: t });
  });
}, 60_000);

it('answers a cut of a whole case without wood once, with the earliest date, and gives the date to the receipt', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 2, { 0: worked(t, HOUR), 1: worked(t, 10 * DAY) });
    expect(await select(tx, t, 'cut', id)).toEqual({
      included: [],
      excluded: [{ reason: 'tree-growing', adultAt: later(t, ADULT_AGE_MS - 10 * DAY).toISOString() }],
    });
    const { accepted, refused } = await gesture(tx, id, [0]);
    // The receipt carries the date too.
    expect(accepted).toEqual([]);
    expect(refused).toEqual([
      { key: id, reason: 'tree-growing', treeIndex: 0, adultAt: later(t, ADULT_AGE_MS - HOUR).toISOString() },
    ]);
    // And so does the preview of the exploitation.
    const owned = await ownedVillage(tx, DEVELOPMENT_IDS.account, 'aube', villageId),
      preview = await previewExploitation(tx, owned, await economyAt(tx, villageId, t), DEVELOPMENT_IDS.account, {
        commandId: randomUUID(),
        gardens: [],
        wood: [id],
        woodTrees: [{ featureId: id, treeIndices: [1] }],
        stone: [],
        woodMode: 'cut',
        workerCap: 5,
        durationMs: null,
        cohortId: null,
      });
    expect(preview.excluded).toEqual([
      { key: id, reason: 'tree-growing', treeIndex: 1, adultAt: later(t, ADULT_AGE_MS - 10 * DAY).toISOString() },
    ]);
    const rotten = await grove(tx, t, 1, { 0: worked(t, TRUNK_ROT_MS, 100) }, { cellX: 1023, cellY: 515 });
    expect(await select(tx, t, 'cut', rotten)).toEqual({ included: [], excluded: [{ reason: 'tree-rotten' }] });
  });
}, 60_000);

it('counts the wood of a trunk until it rots, three days after its last lot, without any write', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 2, { 0: { left: 300, workedAt: t } });
    const wood = async (age: number) => (await balanced(tx, id, later(t, age))).remainingAmount;
    expect(await wood(2 * DAY)).toBe(800);
    expect(await wood(TRUNK_ROT_MS - 1)).toBe(800);
    expect(await wood(TRUNK_ROT_MS)).toBe(500);
    expect(await wood(TRUNK_GONE_MS)).toBe(500);
    expect(await wood(TRUNK_GONE_MS + ADULT_AGE_MS - 1)).toBe(500);
    expect(await wood(TRUNK_GONE_MS + ADULT_AGE_MS)).toBe(1000);
    expect(await tree(tx, id, 0)).toMatchObject({ remainingAmount: 300, workedAt: t, revision: '1' });
  });
}, 60_000);

it('exhausts a whole case, lets it grow back and exhausts it again, over two generations', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 2),
      before = await stock(tx);
    let at = t;
    for (const generation of [0, 1, 2]) {
      await order(tx, villageId, at, 'cut', id);
      const done = await work(tx, id, at);
      expect(done.lots).toEqual([...five(0), ...five(1)]);
      expect(await balanced(tx, id, done.at)).toMatchObject({
        initialAmount: 1000,
        remainingAmount: 0,
        cutAmount: 1000 * (generation + 1),
        cleared: false,
      });
      for (const index of [0, 1]) expect(await tree(tx, id, index)).toMatchObject({ generation, remainingAmount: 0 });
      // The oldest first, then both, exactly at their dates.
      const last = (await tree(tx, id, 1))!.workedAt!;
      expect((await balanced(tx, id, later(last, ADULT_AGE_MS - 1))).remainingAmount).toBe(500);
      at = later(last, ADULT_AGE_MS);
      expect((await balanced(tx, id, at)).remainingAmount).toBe(1000);
    }
    expect(await stock(tx)).toBe(before + 3000);
  });
}, 120_000);

/** A lot of a village on tree 0, leaving at `at`. */
async function lotBy(tx: Tx, village: string, at: Date, featureId: string) {
  const economy = await economyAt(tx, village, at, featureId);
  const id = await startStoneExtraction(
    tx,
    { ...space, worldId, villageId: village },
    economy,
    featureId,
    randomUUID(),
    1,
  );
  await balanced(tx, featureId, at);
  return tx.selectFrom('depositExtractions').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
}

it('dates a tree from the latest of its lots, whatever the order its villages debit them in', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 2, { 0: { left: 300, workedAt: later(t, -HOUR) } }),
      others = [await neighbour(tx, t, 1025), await neighbour(tx, t, 1026)];
    const lots = [];
    for (const [i, village] of [villageId, others[0]!.id, others[1]!.id].entries())
      lots.push(await lotBy(tx, village, later(t, i * 60_000), id));
    expect(lots.map((lot) => [lot.treeIndex, lot.reservedAmount])).toEqual(Array(3).fill([0, '100']));
    const latest = lots[2]!.completesAt,
      after = later(latest, DAY);
    expect(latest.getTime()).toBeGreaterThan(lots[0]!.completesAt.getTime());
    // Due and not debited: cut for everyone, dated already, and held.
    const { records } = await readWoodlandTrees(tx, worldId, id, null, after);
    expect(records.get(0)).toMatchObject({ remainingAmount: 0, workedAt: latest.toISOString(), hold: 'debit' });
    expect((await balanced(tx, id, after)).remainingAmount).toBe(500);
    for (const i of [2, 0, 1]) {
      await economyAt(tx, lots[i]!.villageId, after);
      await balanced(tx, id, after);
      expect((await tree(tx, id, 0))!.workedAt).toEqual(latest);
    }
    expect(await tree(tx, id, 0)).toMatchObject({ remainingAmount: 0, reservedAmount: 0 });
    expect((await balanced(tx, id, later(latest, ADULT_AGE_MS - 1))).remainingAmount).toBe(500);
    expect((await balanced(tx, id, later(latest, ADULT_AGE_MS))).remainingAmount).toBe(1000);
  });
}, 60_000);

it('restarts the three days of a trunk at the end of a new lot, delivered whole even past the former deadline', async () => {
  await fixture(async (tx, t) => {
    const workedAt = later(t, -(TRUNK_ROT_MS - 60_000)),
      id = await grove(tx, t, 1, { 0: { left: 300, workedAt } }),
      before = await stock(tx);
    // It leaves one minute before the trunk rots, and ends after.
    const lot = await lotBy(tx, villageId, t, id);
    expect(lot.completesAt.getTime()).toBeGreaterThan(workedAt.getTime() + TRUNK_ROT_MS);
    const during = later(workedAt, TRUNK_ROT_MS + 1);
    expect(await balanced(tx, id, during)).toMatchObject({ remainingAmount: 300, availableAmount: 200 });
    await economyAt(tx, villageId, lot.completesAt);
    expect(await stock(tx)).toBe(before + 100);
    expect(await tree(tx, id, 0)).toMatchObject({ remainingAmount: 200, workedAt: lot.completesAt });
    expect((await balanced(tx, id, later(lot.completesAt, TRUNK_ROT_MS - 1))).remainingAmount).toBe(200);
    expect((await balanced(tx, id, later(lot.completesAt, TRUNK_ROT_MS))).remainingAmount).toBe(0);
  });
}, 60_000);

it('removes a rotten trunk: its wood leaves the case as the inhabitant leaves, and is credited to nobody', async () => {
  await fixture(async (tx, t) => {
    const gone = later(t, -(TRUNK_GONE_MS + DAY)),
      id = await grove(tx, t, 3, {
        0: worked(t, TRUNK_ROT_MS + HOUR, 200),
        1: { left: 50, workedAt: gone },
      }),
      before = await stock(tx),
      cutAmount = (await balanced(tx, id, t)).cutAmount;
    const siteId = await order(tx, villageId, t, 'clear', id, [0, 1]);
    await wake(tx, villageId, t);
    // A stump at once, dated from the departure; the case no longer counts the 200.
    expect(await tree(tx, id, 0)).toMatchObject({ remainingAmount: 0, reservedAmount: 0, workedAt: t, revision: '2' });
    expect(await balanced(tx, id, t)).toMatchObject({ remainingAmount: 500, cutAmount });
    expect((await readWoodlandTrees(tx, worldId, id, null, t)).records.get(0)).toMatchObject({ hold: 'removal' });
    const [removal] = await underWay(tx, id);
    expect(removal).toMatchObject({ treeIndex: 0, reservedAmount: '0', workerCount: 1 });
    await wake(tx, villageId, removal!.completesAt);
    // The next one had already become a stump: dated from its exhaustion, not from today.
    expect(await tree(tx, id, 1)).toMatchObject({ remainingAmount: 0, workedAt: later(gone, TRUNK_GONE_MS) });
    const { at } = await work(tx, id, removal!.completesAt);
    expect((await target(tx, siteId)).status).toBe('completed');
    for (const index of [0, 1]) expect((await tree(tx, id, index))!.stumpRemovedAt).not.toBeNull();
    expect(await stock(tx)).toBe(before);
    // Removed for good: only the untouched tree has wood, however long after.
    expect(await balanced(tx, id, later(at, 100 * DAY))).toMatchObject({ remainingAmount: 500, cutAmount });
  });
}, 60_000);

it('counts exactly a trunk that rotted, grew back and is cut again: only its lots are credited', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 1, { 0: worked(t, TRUNK_GONE_MS + ADULT_AGE_MS, 200) }),
      before = await stock(tx),
      cutAmount = (await balanced(tx, id, t)).cutAmount!;
    const lot = await lotBy(tx, villageId, t, id);
    expect(await tree(tx, id, 0)).toMatchObject({
      remainingAmount: 500,
      reservedAmount: 100,
      generation: 1,
      felledAt: t,
      workedAt: t,
    });
    expect(await balanced(tx, id, t)).toMatchObject({ remainingAmount: 500, availableAmount: 400, cutAmount });
    await economyAt(tx, villageId, lot.completesAt);
    expect(await balanced(tx, id, lot.completesAt)).toMatchObject({ remainingAmount: 400, cutAmount: cutAmount + 100 });
    expect(await stock(tx)).toBe(before + 100);
  });
}, 60_000);

it('waits to remove a tree until the lot of another village on it is debited', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 2, { 0: { left: 300, workedAt: later(t, -HOUR) } }),
      other = await neighbour(tx, t),
      lot = await lotBy(tx, other.id, t, id);
    // Long after, the other village has not come back: the trunk has rotted
    // around its due lot, and the case is still exact.
    const after = later(lot.completesAt, TRUNK_ROT_MS);
    expect((await balanced(tx, id, later(after, -1))).remainingAmount).toBe(700);
    expect((await balanced(tx, id, after)).remainingAmount).toBe(500);
    const siteId = await order(tx, villageId, after, 'clear', id, [0]);
    await wake(tx, villageId, after);
    expect(await underWay(tx, id, villageId)).toEqual([]);
    expect(await tree(tx, id, 0)).toMatchObject({ remainingAmount: 300, reservedAmount: 100 });
    expect(
      await tx
        .selectFrom('extractionWorksites')
        .select(['status', 'waitReason'])
        .where('id', '=', siteId)
        .executeTakeFirst(),
    ).toEqual({ status: 'running', waitReason: 'stock-reserved' });
    // Nor does it grow back while that lot is due.
    const adult = later(lot.completesAt, TRUNK_GONE_MS + ADULT_AGE_MS + DAY);
    expect((await balanced(tx, id, adult)).remainingAmount).toBe(500);
    await economyAt(tx, other.id, after);
    expect(await stock(tx, other.id)).toBe(100);
    expect(await tree(tx, id, 0)).toMatchObject({ remainingAmount: 200, reservedAmount: 0, workedAt: lot.completesAt });
    await balanced(tx, id, after);
    expect((await work(tx, id, after)).lots).toEqual([[0, 0]]);
    expect((await tree(tx, id, 0))!.stumpRemovedAt).not.toBeNull();
    expect((await target(tx, siteId)).status).toBe('completed');
  });
}, 60_000);

it('keeps a tree under removal without wood past its adult date, and never fails the wake that meets it', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 2, { 0: worked(t, ADULT_AGE_MS - 10_000) }),
      other = await neighbour(tx, t);
    await order(tx, villageId, t, 'clear', id, [0]);
    await wake(tx, villageId, t);
    const [removal] = await underWay(tx, id, villageId),
      adult = later(t, 10_000);
    expect(removal!.completesAt.getTime()).toBeGreaterThan(adult.getTime());
    expect((await balanced(tx, id, adult)).remainingAmount).toBe(500);
    // Held, so without a date.
    expect(await select(tx, adult, 'cut', id, [0])).toEqual({
      included: [],
      excluded: [{ reason: 'tree-growing', treeIndex: 0 }],
    });
    // The other village cuts the whole case: it takes the other tree only.
    await order(tx, other.id, adult, 'cut', id);
    await wake(tx, other.id, adult);
    expect((await underWay(tx, id, other.id)).map((lot) => lot.treeIndex)).toEqual([1]);
    await wake(tx, villageId, removal!.completesAt);
    expect((await tree(tx, id, 0))!.stumpRemovedAt).toEqual(removal!.completesAt);
    expect(await balanced(tx, id, later(adult, 60 * DAY))).toMatchObject({ cleared: false });
  });
}, 60_000);

it('grows nothing on a cleared case, even once built upon then demolished', async () => {
  await resetE2eState(url);
  const id = await db.transaction().execute(async (tx) => {
    const t = new Date(Date.now() - 1000);
    return grove(tx, t, 2, { 0: worked(t, 10 * DAY), 1: worked(t, 10 * DAY) });
  });
  try {
    await db.transaction().execute(async (tx) => {
      const { through } = await economyAt(tx, villageId, new Date(), id);
      await tx.updateTable('woodlandTrees').set({ stumpRemovedAt: through }).where('featureId', '=', id).execute();
      await clearWoodland(tx, worldId, id, through);
    });
    const account = DEVELOPMENT_IDS.account;
    await db
      .updateTable('villageResources')
      .set({ amount: 1000 })
      .where('villageId', '=', villageId)
      .where('resourceCode', 'in', ['wood', 'stone', 'timber', 'cut-stone'])
      .execute();
    await constructBuilding(db, account, 'aube', villageId, cell.cellX, cell.cellY, 'dwelling', 0);
    const building = await db
      .selectFrom('worldCellOccupancies')
      .select('buildingId')
      .where('worldId', '=', worldId)
      .where('cellX', '=', cell.cellX)
      .where('cellY', '=', cell.cellY)
      .executeTakeFirstOrThrow();
    await demolitionCommandV2(
      db,
      account,
      'aube',
      villageId,
      {
        commandId: randomUUID(),
        buildings: [{ id: building.buildingId! }],
        gardenCells: [],
        roadCells: [],
        accessories: [],
      },
      0,
    );
    expect(
      await db
        .selectFrom('worldCellOccupancies')
        .select('role')
        .where('worldId', '=', worldId)
        .where('cellX', '=', cell.cellX)
        .where('cellY', '=', cell.cellY)
        .execute(),
    ).toEqual([]);
    await fixture(async (tx, t) => {
      const after = later(t, 60 * DAY);
      expect(await balanced(tx, id, after)).toMatchObject({ cleared: true, blocksCell: false, remainingAmount: 0 });
      expect(await select(tx, after, 'cut', id)).toEqual({ included: [], excluded: [{ reason: 'depleted' }] });
      expect(await select(tx, after, 'clear', id, [0])).toEqual({ included: [], excluded: [{ reason: 'depleted' }] });
    });
  } finally {
    await resetE2eState(url);
    await dropGrove(db, id);
  }
}, 60_000);

it('clears within 8 cells of the village only, and still cuts at 16', async () => {
  await fixture(async (tx, t) => {
    const at = (distance: number) => ({ cellX: 1024 - distance, cellY: 512 });
    // The nearest building of the village gives the reach, whatever the fixture holds.
    const buildings = await tx
      .selectFrom('worldCellOccupancies as o')
      .innerJoin('buildings as b', 'b.id', 'o.buildingId')
      .select(['o.cellX', 'o.cellY'])
      .where('b.villageId', '=', villageId)
      .execute();
    const west = Math.min(...buildings.map((b) => b.cellX));
    expect(west).toBeGreaterThan(1000);
    const edge = 1024 - west;
    const near = await grove(tx, t, 2, { 0: worked(t, HOUR) }, at(edge + 8)),
      far = await grove(tx, t, 2, { 0: worked(t, HOUR) }, at(edge + 9)),
      last = await grove(tx, t, 2, {}, at(edge + 16)),
      beyond = await grove(tx, t, 2, {}, at(edge + 17)),
      growing = await grove(tx, t, 2, { 0: worked(t, 60 * HOUR), 1: worked(t, 60 * HOUR) }, at(edge + 18));
    expect(await select(tx, t, 'clear', near, [0])).toEqual({ included: [[0]], excluded: [] });
    for (const id of [far, last, beyond])
      expect(await select(tx, t, 'clear', id)).toEqual({ included: [], excluded: [{ reason: 'beyond-build-reach' }] });
    expect(await select(tx, t, 'cut', last)).toEqual({ included: [null], excluded: [] });
    // Trees that still grow change nothing to the distance: it is told first.
    for (const id of [beyond, growing])
      expect(await select(tx, t, 'cut', id)).toEqual({ included: [], excluded: [{ reason: 'out-of-range' }] });
    // An older client asks for it: refused by the same rule, nothing queued.
    expect(await gesture(tx, far, [0], 'clear')).toMatchObject({
      accepted: [],
      refused: [{ key: far, reason: 'beyond-build-reach' }],
    });
    expect(await queued(tx, far)).toBeUndefined();
    // Queued all the same: the wood is cut, the stumps wait for a right.
    const siteId = await order(tx, villageId, t, 'clear', far);
    let now = t;
    for (let lots = 0; lots < 5; ) {
      await wake(tx, villageId, now);
      await balanced(tx, far, now);
      const [lot] = await underWay(tx, far);
      now = lot ? lot.completesAt : later(now, HOUR);
      if (lot) lots++;
    }
    await wake(tx, villageId, now);
    expect(await tree(tx, far, 1)).toMatchObject({ remainingAmount: 0, stumpRemovedAt: null });
    expect(await underWay(tx, far)).toEqual([]);
    expect(
      await tx.selectFrom('extractionWorksites').select('waitReason').where('id', '=', siteId).executeTakeFirst(),
    ).toEqual({ waitReason: 'access' });
    // The departure checks it too.
    await expect(
      startStoneExtraction(
        tx,
        { ...space, worldId, villageId },
        { worldId, villageId, through: now },
        far,
        randomUUID(),
        1,
        0,
        { id: siteId, amount: 0, treeIndex: 0 },
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'TREE_REMOVAL_OUT_OF_REACH' });
  });
}, 60_000);

it('does not cut at each regrowth a tree it has no right to remove: the clearing ends', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 1, {}, { cellX: 1036, cellY: 512 }),
      before = await stock(tx),
      siteId = await order(tx, villageId, t, 'clear', id, [0]);
    let at = t;
    for (let lots = 0; lots < 5; ) {
      await wake(tx, villageId, at);
      const [lot] = await underWay(tx, id);
      at = lot ? lot.completesAt : later(at, HOUR);
      if (lot) lots++;
    }
    // The stump waits for a right while it grows.
    await wake(tx, villageId, at);
    const adult = later((await tree(tx, id, 0))!.workedAt!, ADULT_AGE_MS);
    await wake(tx, villageId, later(adult, -1));
    expect(await target(tx, siteId)).toMatchObject({ status: 'pending' });
    // Adult again, it is no longer part of the order.
    await wake(tx, villageId, adult);
    expect(await underWay(tx, id)).toEqual([]);
    expect(await target(tx, siteId)).toMatchObject({ status: 'completed', treeIndices: [], designations: [] });
    expect(await tree(tx, id, 0)).toMatchObject({ remainingAmount: 0, generation: 0, stumpRemovedAt: null });
    expect(await stock(tx)).toBe(before + 500);
    expect((await balanced(tx, id, adult)).remainingAmount).toBe(500);
    // Free for a new gesture.
    expect(await select(tx, adult, 'cut', id, [0])).toEqual({ included: [[0]], excluded: [] });
  });
}, 60_000);

it('finishes the clearings queued before the delivery, cut then removed, beyond 8 cells too', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 3, { 0: worked(t, HOUR) }, { cellX: 1036, cellY: 512 }),
      reach = await select(tx, t, 'clear', id);
    expect(reach.excluded).toEqual([{ reason: 'beyond-build-reach' }]);
    const siteId = await order(tx, villageId, t, 'clear', id, [0, 1]);
    // As migration 096 marks it.
    const legacy: QueueDesignation = {
      commandId: null,
      mode: 'clear',
      treeIndices: [0, 1],
      at: later(t, -HOUR).toISOString(),
      legacy: true,
      seen: [{ treeIndex: 0, crop: 0, wood: false }],
    };
    await rewriteShares(tx, siteId, [legacy]);
    const { lots } = await work(tx, id, t);
    expect(lots).toEqual([...five(1), [0, 0], [1, 0]]);
    expect(await target(tx, siteId)).toMatchObject({ status: 'completed', reason: 'goal-reached' });
    expect(await drops(tx, id)).toEqual([]);
  });
}, 60_000);

it('gives no old right to a share written without a date, and does not let one tree hide another', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 3, { 0: worked(t, HOUR), 1: worked(t, HOUR) }, { cellX: 1036, cellY: 512 });
    const siteId = await order(tx, villageId, t, 'clear', id, [0, 1]);
    await rewriteShares(tx, siteId, [
      { commandId: null, mode: 'clear', treeIndices: [0] },
      { commandId: null, mode: 'clear', treeIndices: [1], at: t.toISOString(), legacy: true },
    ]);
    await wake(tx, villageId, t);
    // Tree 0 comes first in the queue but is out of right: tree 1 leaves.
    const [removal] = await underWay(tx, id);
    expect(removal).toMatchObject({ treeIndex: 1, reservedAmount: '0' });
    await wake(tx, villageId, removal!.completesAt);
    expect(await underWay(tx, id)).toEqual([]);
    expect(await target(tx, siteId)).toMatchObject({ status: 'pending' });
    // A target without any share at all is read the same way.
    await rewriteShares(tx, siteId, null);
    await wake(tx, villageId, later(removal!.completesAt, 60_000));
    expect(await underWay(tx, id)).toEqual([]);
    await balanced(tx, id, removal!.completesAt);
  });
}, 60_000);

it('cuts then removes an adult ordered for clearing, though it rotted on the way', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 2, { 0: worked(t, ADULT_AGE_MS), 1: { left: 200, workedAt: t } });
    const site = await order(tx, villageId, t, 'clear', id, [0]);
    expect((await work(tx, id, t)).lots).toEqual([...five(0), [0, 0]]);
    expect(await tree(tx, id, 0)).toMatchObject({ generation: 1 });
    expect((await target(tx, site)).status).toBe('completed');
    // A trunk with wood at the order, rotten before the team is free: removed only.
    await order(tx, villageId, t, 'clear', id, [1]);
    expect((await work(tx, id, later(t, TRUNK_ROT_MS))).lots).toEqual([[1, 0]]);
    expect(await drops(tx, id)).toEqual([]);
    expect((await balanced(tx, id, later(t, 60 * DAY))).cleared).toBe(true);
  });
}, 60_000);

it('drops once the removal of a young tree become adult, and the cut of a rotted trunk, and tells the player', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 6, {
      0: worked(t, ADULT_AGE_MS - HOUR),
      1: worked(t, ADULT_AGE_MS - HOUR),
      2: { left: 200, workedAt: later(t, -(TRUNK_ROT_MS - HOUR)) },
      3: worked(t, HOUR),
    });
    const [clear, cut] = [randomUUID(), randomUUID()];
    // The gestures, in real time: their economy is the clock of the server.
    expect((await gesture(tx, id, [1, 0, 3], 'clear', clear)).accepted).toHaveLength(1);
    expect((await gesture(tx, id, [2], 'cut', cut)).accepted).toHaveLength(1);
    const after = later(t, 2 * HOUR);
    // A preview or a read at that instant writes nothing, though the plan has changed.
    const rows = async () => ({
      queue: await queued(tx, id),
      drops: await drops(tx, id),
      trees: await tx.selectFrom('woodlandTrees').selectAll().where('featureId', '=', id).execute(),
    });
    const before = await rows();
    expect(before.drops).toEqual([]);
    await select(tx, after, 'cut', id);
    const owned = await ownedVillage(tx, DEVELOPMENT_IDS.account, 'aube', villageId);
    await previewExploitation(tx, owned, { worldId, villageId, through: after }, DEVELOPMENT_IDS.account, {
      commandId: randomUUID(),
      gardens: [],
      wood: [id],
      stone: [],
      woodMode: 'cut',
      workerCap: 5,
      durationMs: null,
      cohortId: null,
    } as Parameters<typeof previewExploitation>[4]);
    expect(await rows()).toEqual(before);
    const expected = [
      { villageId, treeIndices: [0, 1], gesture: 'clear', reason: 'grown', commandId: clear, droppedAt: after },
      { villageId, treeIndices: [2], gesture: 'cut', reason: 'rotted', commandId: cut, droppedAt: after },
    ].sort((a, b) => (a.gesture < b.gesture ? 1 : -1));
    // The first admission drops them and removes the stump still ordered; the next ones say nothing more.
    await wake(tx, villageId, after);
    await balanced(tx, id, after);
    expect(await drops(tx, id)).toEqual(expect.arrayContaining(expected));
    expect(await drops(tx, id)).toHaveLength(2);
    expect(await queued(tx, id)).toMatchObject({ treeIndices: [3], clearTreeIndices: [3] });
    expect((await work(tx, id, after)).lots).toEqual([[3, 0]]);
    expect(await drops(tx, id)).toHaveLength(2);
    // The two adults stand, untouched.
    for (const index of [0, 1]) expect(await tree(tx, id, index)).toMatchObject({ generation: 0, revision: '1' });
    expect((await balanced(tx, id, after)).remainingAmount).toBe(2000);
  });
}, 60_000);

it('completes an order that has lost every tree, at the admission that records it', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 2, { 0: { left: 200, workedAt: later(t, -(TRUNK_ROT_MS - HOUR)) } });
    const siteId = await order(tx, villageId, t, 'cut', id, [0]),
      after = later(t, HOUR);
    await wake(tx, villageId, after);
    expect(await target(tx, siteId)).toEqual({
      status: 'completed',
      reason: 'goal-reached',
      treeIndices: [],
      clearTreeIndices: null,
      designations: [],
    });
    expect(await drops(tx, id)).toEqual([
      { villageId, treeIndices: [0], gesture: 'cut', reason: 'rotted', commandId: null, droppedAt: after },
    ]);
    await wake(tx, villageId, later(after, HOUR));
    expect(await drops(tx, id)).toHaveLength(1);
  });
}, 60_000);

it('leaves a drop found at the end of a lot to the next admission', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 2, {
      0: { left: 100, workedAt: later(t, -HOUR) },
      1: { left: 200, workedAt: later(t, -(TRUNK_ROT_MS - 1000)) },
    });
    const siteId = await order(tx, villageId, t, 'cut', id, [0, 1]);
    await wake(tx, villageId, t);
    const [lot] = await underWay(tx, id);
    expect(lot).toMatchObject({ treeIndex: 0 });
    await economyAt(tx, villageId, lot!.completesAt);
    // Nothing is left to cut, but the player has not been told yet.
    expect((await target(tx, siteId)).status).toBe('pending');
    expect(await drops(tx, id)).toEqual([]);
    await admitWorksites(tx, { worldId, villageId, through: lot!.completesAt }, space);
    expect((await target(tx, siteId)).status).toBe('completed');
    expect(await drops(tx, id)).toMatchObject([{ treeIndices: [1], reason: 'rotted' }]);
  });
}, 60_000);

it('does not cut again a tree that grew back during the order, until it is ordered again', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 3),
      first = randomUUID();
    // As if tree 0 had been exhausted under this order and had grown back; tree 1 is still to cut.
    await gesture(tx, id, [0, 1], 'cut', first);
    await sql`insert into woodland_trees(world_id,feature_id,tree_index,remaining_amount,felled_at,worked_at,updated_at)
      values(${worldId},${id},0,0,${later(t, -30 * DAY)},${later(t, -ADULT_AGE_MS)},${later(t, -ADULT_AGE_MS)})`.execute(
      tx,
    );
    await tx
      .updateTable('woodlandDeposits')
      .set({ remainingAmount: 1000, cutAmount: 500 })
      .where('featureId', '=', id)
      .execute();
    const now = later(t, HOUR);
    expect((await balanced(tx, id, now)).remainingAmount).toBe(1500);
    // Ordered again, in the case still queued: only what the queue no longer holds is added.
    const second = randomUUID();
    expect(await gesture(tx, id, [0, 1], 'cut', second)).toMatchObject({
      accepted: [{ key: id, treeIndices: [0], amount: 500 }],
    });
    expect(await queued(tx, id)).toMatchObject({
      treeIndices: [1, 0],
      designations: [
        { commandId: first, treeIndices: [1] },
        { commandId: second, treeIndices: [0], seen: [{ treeIndex: 0, crop: 1, wood: true }] },
      ],
    });
    expect((await gesture(tx, id, [0])).refused).toEqual([{ key: id, reason: 'already-assigned' }]);
    expect((await work(tx, id, now)).lots).toEqual([...five(1), ...five(0)]);
    expect(await drops(tx, id)).toEqual([]);
  });
}, 60_000);

it('ends a cut whose trees grew back meanwhile, in silence', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 1),
      siteId = await order(tx, villageId, t, 'cut', id);
    await sql`insert into woodland_trees(world_id,feature_id,tree_index,remaining_amount,felled_at,worked_at,updated_at)
      values(${worldId},${id},0,0,${t},${t},${t})`.execute(tx);
    await tx
      .updateTable('woodlandDeposits')
      .set({ remainingAmount: 0, cutAmount: 500 })
      .where('featureId', '=', id)
      .execute();
    await wake(tx, villageId, later(t, ADULT_AGE_MS));
    expect(await underWay(tx, id)).toEqual([]);
    // The tree has left the queue the player sees.
    expect(await target(tx, siteId)).toMatchObject({
      status: 'completed',
      reason: 'goal-reached',
      treeIndices: [],
      designations: [],
    });
    expect(await drops(tx, id)).toEqual([]);
    expect((await balanced(tx, id, later(t, ADULT_AGE_MS))).remainingAmount).toBe(500);
  });
}, 60_000);

it('holds a removal to the trees of the gesture, not to those the worker finds later', async () => {
  await fixture(async (tx, t) => {
    // Shrubs when the player pointed at them, adult when the worker comes, ten minutes later.
    const id = await grove(tx, t, 3, {
        0: worked(t, ADULT_AGE_MS + 5 * 60_000),
        1: worked(t, ADULT_AGE_MS + 5 * 60_000),
      }),
      g = randomUUID();
    // Tree 1 was written since: only its present state is known.
    await tx
      .updateTable('woodlandTrees')
      .set({ updatedAt: later(t, -60_000) })
      .where('featureId', '=', id)
      .where('treeIndex', '=', 1)
      .execute();
    const at = later(t, -10 * 60_000),
      dropped = [{ treeIndices: [0], gesture: 'clear', reason: 'grown', commandId: g }];
    // The receipt does not promise the wood of a tree that stays: it is dropped at once.
    expect(await gesture(tx, id, [0, 1], 'clear', g, at)).toMatchObject({
      accepted: [{ key: id, treeIndices: [1], amount: 500, woodMode: 'clear' }],
      refused: [],
    });
    expect(await drops(tx, id)).toMatchObject(dropped);
    expect((await queued(tx, id))!.designations).toEqual([
      {
        commandId: g,
        mode: 'clear',
        treeIndices: [1],
        at: at.toISOString(),
        seen: [{ treeIndex: 1, crop: 1, wood: true }],
      },
    ]);
    const now = later(t, HOUR);
    await wake(tx, villageId, now);
    expect(await drops(tx, id)).toMatchObject(dropped);
    expect(await drops(tx, id)).toHaveLength(1);
    expect((await underWay(tx, id)).map((lot) => lot.treeIndex)).toEqual([1]);
    // A clock ahead of the server never dates a gesture after its order.
    const last = randomUUID();
    await gesture(tx, id, [2], 'clear', last, later(t, 10 * DAY));
    const share = (await queued(tx, id))!.designations!.find((d) => d.commandId === last)!;
    expect(Date.parse(share.at!)).toBeLessThan(later(t, DAY).getTime());
  });
}, 60_000);

it('processes a gesture that waited with the date it was made: a tree adult since is told, neither promised nor cut', async () => {
  await fixture(async (tx, t) => {
    // Adult for half an hour, designated an hour ago.
    const id = await grove(tx, t, 2, { 0: worked(t, ADULT_AGE_MS + HOUR / 2) }),
      commandId = randomUUID();
    await tx
      .insertInto('harvestSubmissions')
      .values({
        worldId,
        villageId,
        accountId: DEVELOPMENT_IDS.account,
        commandId,
        request: JSON.stringify({
          commandId,
          gardens: [],
          wood: [id],
          woodTrees: [{ featureId: id, treeIndices: [0] }],
          woodMode: 'clear',
          stone: [],
        }),
        receipt: null,
        createdAt: sql`${later(t, -HOUR)}`,
      })
      .execute();
    await processHarvestSubmission(tx, {
      worldId,
      taskType: HARVEST_SUBMISSION_TASK,
      payload: { villageId, commandId },
      attempts: 0,
    } as unknown as ScheduledTask);
    const { receipt } = await tx
      .selectFrom('harvestSubmissions')
      .select('receipt')
      .where('commandId', '=', commandId)
      .executeTakeFirstOrThrow();
    expect(receipt).toEqual({ commandId, accepted: [], refused: [] });
    expect(await queued(tx, id)).toBeUndefined();
    await wake(tx, villageId, later(t, HOUR));
    expect(await underWay(tx, id)).toEqual([]);
    expect(await drops(tx, id)).toMatchObject([{ treeIndices: [0], gesture: 'clear', reason: 'grown', commandId }]);
    expect(await tree(tx, id, 0)).toMatchObject({ generation: 0, revision: '1' });
  });
}, 60_000);

it('hands the pruned shares to the site that takes a target over: a drop is told once', async () => {
  await fixture(async (tx, t) => {
    await team(tx, villageId, t);
    const near = await grove(tx, t, 2, {}, { cellX: 1024, cellY: 513 }),
      // Tree 0 adult in an hour, tree 1 a stump for long.
      id = await grove(tx, t, 3, { 0: worked(t, ADULT_AGE_MS - HOUR), 1: worked(t, HOUR) }),
      commandId = randomUUID(),
      start = await economyAt(tx, villageId, t);
    // Queued while the pool is stopped: its first site owns both cases.
    await appendPoolTargets(tx, start, 'wood', []);
    await changeExtractionPool(tx, start, { commandId: randomUUID(), resource: 'wood', action: 'sites-down' });
    await appendPoolTargets(tx, start, 'wood', [near]);
    await appendPoolTargets(tx, start, 'wood', [{ featureId: id, treeIndices: [0, 1] }], {
      commandId,
      mode: 'clear',
      at: t,
    });
    const owner = (await queued(tx, id))!.worksiteId,
      after = later(t, 2 * HOUR),
      economy = await economyAt(tx, villageId, after);
    for (let sites = 0; sites < 2; sites++)
      await changeExtractionPool(tx, economy, { commandId: randomUUID(), resource: 'wood', action: 'sites-up' });
    await admitWorksites(tx, economy, space);
    const moved = (await queued(tx, id))!;
    expect(moved.worksiteId).not.toBe(owner);
    expect(moved).toMatchObject({
      treeIndices: [1],
      clearTreeIndices: [1],
      designations: [{ commandId, treeIndices: [1] }],
    });
    expect((await underWay(tx, id)).map((lot) => [lot.worksiteId, lot.treeIndex])).toEqual([[moved.worksiteId, 1]]);
    await wake(tx, villageId, later(after, 1000));
    await wake(tx, villageId, later(after, HOUR));
    expect(await drops(tx, id)).toMatchObject([{ treeIndices: [0], gesture: 'clear', reason: 'grown', commandId }]);
    expect(await drops(tx, id)).toHaveLength(1);
  });
}, 60_000);

it('takes a whole case to its end, the trees grown since the gesture included, and holds what a cut of it would take', async () => {
  await fixture(async (tx, t) => {
    const id = await grove(tx, t, 3, { 0: worked(t, ADULT_AGE_MS - HOUR), 1: worked(t, HOUR) });
    // Cut whole: the growing trees are not part of it, so the queue becomes a list at the next admission.
    await gesture(tx, id, null);
    expect(await queued(tx, id)).toMatchObject({ treeIndices: null });
    expect((await gesture(tx, id, null)).refused).toEqual([{ key: id, reason: 'already-assigned' }]);
    await gesture(tx, id, [2], 'clear');
    // Cleared whole: only what is not cleared yet joins, but the order is on the case.
    const whole = randomUUID();
    expect((await gesture(tx, id, null, 'clear', whole)).accepted).toMatchObject([{ key: id, treeIndices: [0, 1] }]);
    expect((await queued(tx, id))!.designations).toContainEqual(
      expect.objectContaining({ commandId: whole, whole: true, treeIndices: [0, 1] }),
    );
    const { lots, at } = await work(tx, id, later(t, 2 * HOUR));
    // Tree 0, a shrub at the gesture, is adult: cut like the others, then all are removed.
    expect(lots.filter(([, amount]) => amount > 0).map(([index]) => index)).toEqual(
      expect.arrayContaining([...Array(5).fill(0), ...Array(5).fill(2)]),
    );
    expect(lots.filter(([, amount]) => amount === 0)).toHaveLength(3);
    expect(await drops(tx, id)).toEqual([]);
    expect(await balanced(tx, id, at)).toMatchObject({ cleared: true, remainingAmount: 0 });
  });
}, 60_000);

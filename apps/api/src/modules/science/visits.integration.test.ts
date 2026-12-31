import { randomUUID } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ROUTE_POLICY_VERSION,
  type ExpeditionIntent,
  type Offering,
  type RouteQuery,
  type RouteResult,
  type Visitor,
  type VisitorCommand,
} from '@arbestra/contracts';
import { createDatabase } from '../../database/connection.js';
import { migrateToLatest } from '../../database/migrate.js';
import type { Database } from '../../database/schema.js';
import { testDatabaseUrl } from '../../database/test-environment.js';
import { beginVillageEconomy, reconcileVillageEconomy } from '../villages/reconcile-economy.js';
import { navigationRevision } from '../navigation/context.js';
import { acquireExpedition, ExpeditionCoordinator, finaliseExpedition, receiveExpedition } from './expeditions.js';
import { LOST_SMOKE_MS, SMOKE_BUDGET_SECONDS, reachedSmoke, smokeOf } from './smoke.js';
import { admitScience, scienceCommand, scienceSnapshot } from './service.js';
import { worldActivePaths } from '../villages/infrastructure.js';
import { constructBuildingArea } from '../villages/legacy-commands.fixture.js';
import { readPrivateScopeSnapshot } from '../villages/sync-v2-readers.js';
import { visitorCommand } from './welcome.js';
import { rumourOf } from './tales.js';
import { CAMP_MS } from './visits.js';

const url = testDatabaseUrl(),
  target = new URL(url);
if (target.hostname !== '127.0.0.1' || !/^\/arbestra(_\d+)?_test$/.test(target.pathname))
  throw Error('Unexpected private visit test DB');
const db = createDatabase(url),
  world = randomUUID(),
  slug = 'visits-' + world,
  HOUR = 3_600_000,
  // The travellers' villages are far from each other's way; the host stands beside the first one's.
  traveller = { account: randomUUID(), village: randomUUID(), hall: randomUUID(), cohort: randomUUID(), y: 8 },
  other = { account: randomUUID(), village: randomUUID(), hall: randomUUID(), cohort: randomUUID(), y: 28 },
  host = { account: randomUUID(), village: randomUUID(), hall: randomUUID() };
type Traveller = typeof traveller;
const at = (date: Date, ms: number) => new Date(date.getTime() + ms);
/** Every village moves through time on its own; dates may be in the future. */
const economyAt = (tx: Transaction<Database>, who: Traveller, through?: Date) =>
  beginVillageEconomy(tx, world, who.village, undefined, [], [], { readWorld: true }, [who.village], through);
const reach = (who: Traveller, through: Date) => db.transaction().execute((tx) => economyAt(tx, who, through));
const way = (who: Traveller) => [
  { cellX: 8, cellY: who.y },
  { cellX: 20, cellY: who.y },
  { cellX: 56, cellY: who.y },
];
const depart = (
  who: Traveller,
  options: Partial<Omit<ExpeditionIntent, 'commandId' | 'action'>> = {},
  through?: Date,
) =>
  db.transaction().execute(async (tx) => {
    const id = await scienceCommand(
      tx,
      await economyAt(tx, who, through),
      { action: 'explore', target: { cellX: 56, cellY: who.y }, budgetSeconds: 3600, ...options },
      way(who),
    );
    return id!;
  });
const recall = (who: Traveller, activityId: string, through: Date) =>
  db
    .transaction()
    .execute(async (tx) => scienceCommand(tx, await economyAt(tx, who, through), { action: 'recall', activityId }));
const activityOf = (id: string) =>
  db.selectFrom('scienceActivities').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
const visitOf = (id: string) =>
  db.selectFrom('scienceVisits').selectAll().where('activityId', '=', id).executeTakeFirst();
/** Deadlines at which the worker will wake this expedition. */
const wakes = async (id: string) =>
  (
    await db
      .selectFrom('scheduledTasks')
      .select('dueAt')
      .where('worldId', '=', world)
      .where('subjectId', '=', id)
      .where('completedAt', 'is', null)
      .orderBy('dueAt')
      .execute()
  ).map((task) => task.dueAt);
const cohortOf = (who: Traveller) =>
  db.selectFrom('populationCohorts').selectAll().where('id', '=', who.cohort).executeTakeFirstOrThrow();
async function stock(who: Traveller) {
  const rows = await db
    .selectFrom('villageResources')
    .select(['resourceCode', 'amount'])
    .where('villageId', '=', who.village)
    .execute();
  return Object.fromEntries(rows.map((r) => [r.resourceCode, Number(r.amount)]));
}
const FULL = { wood: 2000, carrot: 2000, stone: 2000 };
const gift: Offering = [
  { resourceCode: 'wood', amount: 120 },
  { resourceCode: 'carrot', amount: 80 },
];
const GIVEN = { wood: 1880, carrot: 1920, stone: 2000 };
/** Free again, with its energy, and the whole offering back in stock. */
async function expectHome(who: Traveller, id: string) {
  expect(await activityOf(id)).toMatchObject({ status: 'completed' });
  expect(await cohortOf(who)).toMatchObject({ scienceActivityId: null, activity: 'idle' });
  expect(await stock(who)).toMatchObject(FULL);
}
/** A visitor of the host, camping until `leavesAt`, from an account of its own. */
async function occupy(who: Traveller, arrivesAt: Date, leavesAt: Date) {
  const { id } = await db
    .insertInto('scienceActivities')
    .values({
      worldId: world,
      villageId: who.village,
      accountId: who.account,
      buildingId: null,
      programCode: null,
      kind: 'exploration',
      workerCount: 1,
      workMs: 0,
      startedAt: arrivesAt,
      completesAt: at(leavesAt, 1000 * HOUR),
      completedAt: null,
      status: 'in-progress',
      pathCells: sql`'[]'::jsonb`,
      surveyCells: sql`'[]'::jsonb`,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('scienceVisits')
    .values({
      worldId: world,
      villageId: who.village,
      accountId: who.account,
      activityId: id,
      hostVillageId: host.village,
      campCellX: 32,
      campCellY: 8,
      status: 'arrived',
      arrivesAt,
      leavesAt,
    })
    .execute();
}
async function createVillage(who: { account: string; village: string; hall: string }, x: number, y: number) {
  await db
    .insertInto('villages')
    .values({
      id: who.village,
      worldId: world,
      ownerAccountId: who.account,
      name: 'Village ' + y,
      anchorCellX: x,
      anchorCellY: y,
      economyActivatedAt: new Date(),
    })
    .execute();
  await db
    .insertInto('buildings')
    .values({
      id: who.hall,
      worldId: world,
      villageId: who.village,
      buildingType: 'town-hall',
      level: 1,
      targetLevel: null,
      status: 'completed',
      constructionStartedAt: null,
      constructionCompletesAt: null,
      completedAt: new Date(),
    })
    .execute();
  await db
    .insertInto('worldCellOccupancies')
    .values({ worldId: world, buildingId: who.hall, featureId: null, role: 'anchor', cellX: x, cellY: y })
    .execute();
}

beforeAll(async () => {
  await migrateToLatest(url);
  await db
    .insertInto('worlds')
    .values({
      id: world,
      slug,
      name: 'Private visit fixture',
      topology: 'torus',
      widthCells: 128,
      heightCells: 128,
      chunkSize: 32,
      seed: 41,
      generationVersion: 1,
      generationStatus: 'ready',
      isOpen: true,
      generatedAt: new Date(),
    })
    .execute();
  for (let chunkX = 0; chunkX < 4; chunkX++)
    for (let chunkY = 0; chunkY < 4; chunkY++)
      await db
        .insertInto('worldChunks')
        .values({
          worldId: world,
          chunkX,
          chunkY,
          generationVersion: 1,
          terrainCodes: Array(1024).fill(1),
          elevations: Array(1024).fill(100),
        })
        .execute();
  for (const { account } of [traveller, other, host]) {
    await db
      .insertInto('accounts')
      .values({ id: account, email: account + '@visits.test', passwordHash: 'fixture' })
      .execute();
    await db
      .insertInto('worldMemberships')
      .values({ worldId: world, accountId: account, playerName: account })
      .execute();
  }
  for (const who of [traveller, other]) {
    await createVillage(who, 8, who.y);
    await db
      .insertInto('villageResources')
      .values(
        Object.keys(FULL).map((resourceCode) => ({ worldId: world, villageId: who.village, resourceCode, amount: 0 })),
      )
      .execute();
    await db
      .insertInto('villageResourceFlows')
      .values({
        worldId: world,
        villageId: who.village,
        resourceCode: 'wood',
        baseRatePerHour: 0,
        remainder: 0,
        productionUpdatedAt: new Date(),
      })
      .execute();
    await db
      .insertInto('playerScience')
      .values({ worldId: world, accountId: who.account, observationsSince: null, solarReport: null })
      .execute();
    for (const level of [1, 2])
      await db
        .insertInto('sciencePrograms')
        .values({
          worldId: world,
          accountId: who.account,
          code: 'geography-' + level,
          discipline: 'geography',
          level,
          workDoneMs: 9999999,
          paused: false,
          acquiredAt: new Date(),
          createdAt: new Date(),
          workerCap: 1,
        })
        .execute();
    await db
      .insertInto('populationCohorts')
      .values({
        id: who.cohort,
        worldId: world,
        villageId: who.village,
        originVillageId: who.village,
        memberCount: 1,
        activity: 'idle',
        energy: 10,
        energyProgress: 0,
        energyUpdatedAt: new Date(),
        restingSince: null,
        foodUsedSinceRest: 0,
        cartographer: true,
      })
      .execute();
  }
}, 120_000);
beforeEach(async () => {
  await db
    .updateTable('populationCohorts')
    .set({
      activity: 'idle',
      energy: 10,
      energyProgress: 0,
      energyUpdatedAt: new Date(),
      restingSince: null,
      restBuildingId: null,
      scienceActivityId: null,
    })
    .where('worldId', '=', world)
    .execute();
  await db.updateTable('villageResources').set({ amount: 2000 }).where('worldId', '=', world).execute();
  // The places seen stay: thousands of rows, that no test reads.
  await db.deleteFrom('scienceVisits').where('worldId', '=', world).execute();
  await db.deleteFrom('scienceVillageReports').where('worldId', '=', world).execute();
  await db.updateTable('playerScience').set({ lostSmokes: '{}' }).where('worldId', '=', world).execute();
  await db
    .updateTable('scienceActivities')
    .set({ status: 'completed', completedAt: new Date() })
    .where('worldId', '=', world)
    .where('status', '=', 'in-progress')
    .execute();
  for (const table of ['scheduledTasks', 'expeditionSubmissions'] as const)
    await db.deleteFrom(table).where('worldId', '=', world).execute();
  // Ten cells from the way of the first traveller, ten from the way of the other.
  const standing = await db
    .selectFrom('villages')
    .innerJoin('worldCellOccupancies as o', (j) => j.on('o.buildingId', '=', host.hall))
    .select(['ownerAccountId', 'o.cellY'])
    .where('villages.id', '=', host.village)
    .executeTakeFirst();
  if (!standing) await createVillage(host, 32, 18);
  else if (standing.cellY !== 18)
    await db.updateTable('worldCellOccupancies').set({ cellY: 18 }).where('buildingId', '=', host.hall).execute();
  if (standing && standing.ownerAccountId !== host.account)
    await db.updateTable('villages').set({ ownerAccountId: host.account }).where('id', '=', host.village).execute();
});
afterAll(async () => {
  await db.deleteFrom('populationCohorts').where('worldId', '=', world).execute();
  await db.deleteFrom('sciencePlaces').where('worldId', '=', world).execute();
  await db.deleteFrom('worlds').where('id', '=', world).execute();
  await db.deleteFrom('accounts').where('id', 'in', [traveller.account, other.account, host.account]).execute();
  await db.destroy();
}, 60_000);

describe.sequential('an expedition that stops at a neighbour', () => {
  it('leaves with the offering, camps 48 hours without tiring, and brings everything back once', async () => {
    const id = await depart(traveller, { stopAtNeighbours: true, offering: gift });
    const departure = await activityOf(id),
      planned = (await visitOf(id))!;
    expect(planned).toMatchObject({ status: 'planned', hostVillageId: host.village, campCellX: 32, campCellY: 8 });
    expect(planned.arrivesAt.getTime() - departure.startedAt.getTime()).toBe(
      Math.round((departure.transportMs! * 24) / 48),
    );
    // The deadline does not betray that somebody lives on the way.
    expect(departure.completesAt.getTime() - departure.startedAt.getTime()).toBe(departure.transportMs! * 2 + 60_000);
    expect(await stock(traveller)).toMatchObject(GIVEN);
    // Its worker is woken at the arrival, not only at the return.
    expect(await wakes(id)).toEqual([planned.arrivesAt, departure.completesAt]);

    await reach(traveller, at(planned.arrivesAt, -1));
    expect(await visitOf(id)).toMatchObject({ status: 'planned' });
    await reach(traveller, planned.arrivesAt);
    const leavesAt = at(planned.arrivesAt, CAMP_MS),
      completesAt = at(departure.completesAt, CAMP_MS);
    expect(await visitOf(id)).toMatchObject({ status: 'arrived', leavesAt });
    expect((await activityOf(id)).completesAt).toEqual(completesAt);
    expect(await wakes(id)).toEqual([planned.arrivesAt, departure.completesAt, leavesAt, completesAt]);
    const energy = await cohortOf(traveller);
    await reach(traveller, at(leavesAt, -1));
    const rested = await cohortOf(traveller);
    expect([rested.activity, rested.energy, rested.energyProgress]).toEqual([
      'working',
      energy.energy,
      energy.energyProgress,
    ]);

    await reach(traveller, at(completesAt, -1));
    expect(await activityOf(id)).toMatchObject({ status: 'in-progress' });
    expect(await stock(traveller)).toMatchObject(GIVEN);
    await reach(traveller, completesAt);
    await expectHome(traveller, id);
    // The whole trip cost the energy of the walk alone.
    expect((await cohortOf(traveller)).energy).toBe(9);
    await reach(traveller, at(completesAt, HOUR));
    expect(await stock(traveller)).toMatchObject(FULL);
  });

  it('answers the same when nobody lives on the way, and brings the offering back on time', async () => {
    await db.updateTable('worldCellOccupancies').set({ cellY: 60 }).where('buildingId', '=', host.hall).execute();
    const id = await depart(traveller, { stopAtNeighbours: true, offering: gift }),
      trip = await activityOf(id);
    expect(await visitOf(id)).toBeUndefined();
    expect(await stock(traveller)).toMatchObject(GIVEN);
    await reach(traveller, trip.completesAt);
    await expectHome(traveller, id);
  });

  it('never stops an expedition that did not ask, nor at another village of the same player', async () => {
    expect(await visitOf(await depart(traveller))).toBeUndefined();
    await db.updateTable('villages').set({ ownerAccountId: other.account }).where('id', '=', host.village).execute();
    expect(await visitOf(await depart(other, { stopAtNeighbours: true }))).toBeUndefined();
  });

  it.each([
    [
      'moved away',
      async () => {
        await db.updateTable('worldCellOccupancies').set({ cellY: 60 }).where('buildingId', '=', host.hall).execute();
      },
    ],
    [
      'disappeared',
      async () => {
        await db.deleteFrom('worldCellOccupancies').where('buildingId', '=', host.hall).execute();
        await db.deleteFrom('buildings').where('id', '=', host.hall).execute();
        await db.deleteFrom('villages').where('id', '=', host.village).execute();
      },
    ],
    [
      'is full',
      async (arrivesAt: Date) => {
        for (let i = 0; i < 3; i++) await occupy(other, at(arrivesAt, -HOUR), at(arrivesAt, 1));
      },
    ],
    [
      'received the same player within a day',
      async (arrivesAt: Date) => occupy(traveller, at(arrivesAt, -24 * HOUR + 1), at(arrivesAt, -HOUR)),
    ],
  ])('walks on without delay when the host %s', async (_, change) => {
    const id = await depart(traveller, { stopAtNeighbours: true, offering: gift }),
      trip = await activityOf(id),
      { arrivesAt } = (await visitOf(id))!;
    await change(arrivesAt);
    await reach(traveller, arrivesAt);
    expect(await visitOf(id)).toMatchObject({ status: 'passed', leavesAt: null });
    expect((await activityOf(id)).completesAt).toEqual(trip.completesAt);
    await reach(traveller, trip.completesAt);
    await expectHome(traveller, id);
  });

  it('camps when a place is free again and a day has passed', async () => {
    const id = await depart(traveller, { stopAtNeighbours: true }),
      { arrivesAt } = (await visitOf(id))!;
    for (let i = 0; i < 2; i++) await occupy(other, at(arrivesAt, -HOUR), at(arrivesAt, HOUR));
    await occupy(other, at(arrivesAt, -HOUR), arrivesAt);
    await occupy(traveller, at(arrivesAt, -24 * HOUR), at(arrivesAt, -HOUR));
    await reach(traveller, arrivesAt);
    expect(await visitOf(id)).toMatchObject({ status: 'arrived' });
  });

  it('comes home although the host disappears during the camp', async () => {
    const id = await depart(traveller, { stopAtNeighbours: true, offering: gift });
    await reach(traveller, (await visitOf(id))!.arrivesAt);
    await db.deleteFrom('worldCellOccupancies').where('buildingId', '=', host.hall).execute();
    await db.deleteFrom('buildings').where('id', '=', host.hall).execute();
    await db.deleteFrom('villages').where('id', '=', host.village).execute();
    expect(await visitOf(id)).toMatchObject({ status: 'arrived', hostVillageId: null });
    await reach(traveller, (await activityOf(id)).completesAt);
    await expectHome(traveller, id);
  });

  it('catches up the whole trip after a long outage, in one pass or by bounded steps', async () => {
    const late = 100 * HOUR,
      once = await depart(traveller, { stopAtNeighbours: true, offering: gift }),
      steps = await depart(other, { stopAtNeighbours: true, offering: gift });
    const end = at((await activityOf(once)).completesAt, CAMP_MS);
    await reach(traveller, at(end, late));
    expect((await activityOf(once)).completedAt).toEqual(end);
    expect(await stock(traveller)).toMatchObject(FULL);
    const expected = at((await activityOf(steps)).completesAt, CAMP_MS);
    let passes = 0;
    for (let complete = false; !complete && passes < 10; passes++)
      complete = await db.transaction().execute(async (tx) => {
        await tx.selectFrom('villages').select('id').where('id', '=', other.village).forNoKeyUpdate().execute();
        const economy = { worldId: world, villageId: other.village, through: at(end, late) };
        return (await reconcileVillageEconomy(tx, economy, { maxTransitions: 1, maxWorkMs: 200 })).complete;
      });
    expect(passes).toBeGreaterThan(1);
    expect((await activityOf(steps)).completedAt).toEqual(expected);
    expect(await stock(other)).toMatchObject(FULL);
  });

  it('is recalled before the camp', async () => {
    const id = await depart(traveller, { stopAtNeighbours: true, offering: gift }),
      { startedAt } = await activityOf(id),
      { arrivesAt } = (await visitOf(id))!,
      walked = 10_000;
    await recall(traveller, id, at(startedAt, walked));
    expect(await visitOf(id)).toMatchObject({ status: 'recalled', leavesAt: null });
    expect((await activityOf(id)).completesAt).toEqual(at(startedAt, 2 * walked));
    expect((await wakes(id))[0]).toEqual(at(startedAt, 2 * walked));
    // The arrival noted at the departure no longer means anything.
    await reach(traveller, arrivesAt);
    expect(await visitOf(id)).toMatchObject({ status: 'recalled' });
    await expectHome(traveller, id);
  });

  it('is recalled during the camp: strikes it at once and walks back the way it came', async () => {
    const id = await depart(traveller, { stopAtNeighbours: true, offering: gift }),
      { startedAt } = await activityOf(id),
      { arrivesAt } = (await visitOf(id))!,
      walked = arrivesAt.getTime() - startedAt.getTime(),
      recalledAt = at(arrivesAt, 20 * HOUR);
    await reach(traveller, arrivesAt);
    await recall(traveller, id, recalledAt);
    expect(await visitOf(id)).toMatchObject({ status: 'arrived', leavesAt: recalledAt });
    const back = await activityOf(id);
    expect(back.completesAt).toEqual(at(recalledAt, walked));
    expect(back.transportMs).toBe(walked);
    const turn = back.pathCells[Math.floor(back.pathCells.length / 2)]!;
    expect(turn.cellX).toBeCloseTo(32, 1);
    // Tires again from the recall, not from the planned end of the camp.
    expect((await cohortOf(traveller)).energyUpdatedAt).toEqual(recalledAt);
    await recall(traveller, id, at(recalledAt, 1000));
    expect((await activityOf(id)).completesAt).toEqual(back.completesAt);
    await reach(traveller, back.completesAt);
    await expectHome(traveller, id);
  });

  it('is recalled after the camp without counting it as a walk, then keeps its deadline once returning', async () => {
    const id = await depart(traveller, { stopAtNeighbours: true, offering: gift }),
      { startedAt } = await activityOf(id),
      { arrivesAt } = (await visitOf(id))!,
      walked = arrivesAt.getTime() - startedAt.getTime() + 5000;
    await reach(traveller, arrivesAt);
    const recalledAt = at(arrivesAt, CAMP_MS + 5000);
    await recall(traveller, id, recalledAt);
    expect(await visitOf(id)).toMatchObject({ leavesAt: at(arrivesAt, CAMP_MS) });
    expect((await activityOf(id)).completesAt).toEqual(at(recalledAt, walked));
    await reach(traveller, at(recalledAt, walked));
    await expectHome(traveller, id);

    const second = await depart(other, { stopAtNeighbours: true });
    await reach(other, (await visitOf(second))!.arrivesAt);
    const trip = await activityOf(second);
    await recall(other, second, at(trip.completesAt, -1000));
    expect(await activityOf(second)).toMatchObject({ completesAt: trip.completesAt, surveyCells: trip.surveyCells });
  });

  it('gives the last place to one of two travellers arriving together', async () => {
    const first = await depart(traveller, { stopAtNeighbours: true }),
      second = await depart(other, { stopAtNeighbours: true }),
      arrival = new Date(
        Math.max((await visitOf(first))!.arrivesAt.getTime(), (await visitOf(second))!.arrivesAt.getTime()),
      );
    for (let i = 0; i < 2; i++) await occupy(other, at(arrival, -30 * HOUR), at(arrival, 10 * HOUR));
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>((r) => (release = r)),
      inside = new Promise<void>((r) => (entered = r));
    const holder = db.transaction().execute(async (tx) => {
      await economyAt(tx, traveller, arrival);
      entered();
      await gate;
    });
    let waiter: Promise<unknown> = Promise.resolve();
    try {
      await Promise.race([inside, holder]);
      waiter = reach(other, arrival);
      waiter.catch(() => {});
      let waiting = false;
      for (let i = 0; i < 100 && !waiting; i++) {
        waiting = (
          await sql<{ waiting: boolean }>`select exists(select 1 from pg_stat_activity
            where datname=current_database() and wait_event_type='Lock' and wait_event='advisory') as waiting`.execute(
            db,
          )
        ).rows[0]!.waiting;
        if (!waiting) await new Promise((r) => setTimeout(r, 20));
      }
      expect(waiting).toBe(true);
    } finally {
      release();
      await Promise.allSettled([holder, waiter]);
    }
    await Promise.all([holder, waiter]);
    expect(await visitOf(first)).toMatchObject({ status: 'arrived' });
    expect(await visitOf(second)).toMatchObject({ status: 'passed' });
  });

  it('tells its player that it camps, neither where nor at whom', async () => {
    const id = await depart(traveller, { stopAtNeighbours: true, offering: gift }),
      { arrivesAt } = (await visitOf(id))!;
    const read = (through: Date) =>
      db.transaction().execute(async (tx) => scienceSnapshot(tx, await economyAt(tx, traveller, through)));
    const before = (await read(at(arrivesAt, -1))).activities.find((a) => a.id === id)!;
    expect(before.camp).toBeUndefined();
    expect(before.offering).toHaveLength(2);
    const state = await read(arrivesAt),
      camping = state.activities.find((a) => a.id === id)!;
    expect(camping.camp).toEqual({
      arrivesAt: arrivesAt.toISOString(),
      leavesAt: at(arrivesAt, CAMP_MS).toISOString(),
    });
    for (const secret of [host.village, host.account, host.hall]) expect(JSON.stringify(state)).not.toContain(secret);
  });
});

describe.sequential('an expedition that sleeps on the way', () => {
  const NIGHT = 5 * HOUR,
    LEFT = 10_000;
  /** Ten seconds of walk before exhaustion, less than the way to the host. */
  const tire = (who: Traveller, foodUsedSinceRest = 0) =>
    db
      .updateTable('populationCohorts')
      .set({ energy: 0, energyProgress: 22 * LEFT, energyUpdatedAt: new Date(), foodUsedSinceRest })
      .where('id', '=', who.cohort)
      .execute();
  /** The energy left at the departure, itself a moment after `tire`. */
  const tiresAt = async (id: string) => (await activityOf(id)).stageAt!;

  it('lets a tired cartographer leave only by stages', async () => {
    await tire(traveller);
    await expect(depart(traveller)).rejects.toMatchObject({ code: 'CARTOGRAPHERS_UNAVAILABLE' });
    expect((await activityOf(await depart(traveller, { restOnTheWay: true }))).stageAt).not.toBeNull();
  });

  it('sleeps five hours when exhausted, then reaches the neighbour and comes home that much later', async () => {
    await tire(traveller);
    const id = await depart(traveller, { restOnTheWay: true, stopAtNeighbours: true, offering: gift }),
      trip = await activityOf(id),
      planned = (await visitOf(id))!,
      asleep = await tiresAt(id);
    expect(asleep.getTime() - trip.startedAt.getTime()).toBeLessThanOrEqual(LEFT);
    expect((await wakes(id))[0]).toEqual(asleep);
    await reach(traveller, asleep);
    expect(await cohortOf(traveller)).toMatchObject({ activity: 'resting', energy: 0, scienceActivityId: id });
    expect((await activityOf(id)).rests).toEqual([
      { startsAt: asleep.toISOString(), endsAt: at(asleep, NIGHT).toISOString() },
    ]);
    const arrivesAt = at(planned.arrivesAt, NIGHT);
    expect(await visitOf(id)).toMatchObject({ status: 'planned', arrivesAt });
    expect(await wakes(id)).toEqual(expect.arrayContaining([at(asleep, NIGHT), arrivesAt]));
    await reach(traveller, at(asleep, NIGHT));
    expect(await cohortOf(traveller)).toMatchObject({ activity: 'working', energy: 10, foodUsedSinceRest: 0 });
    await reach(traveller, arrivesAt);
    expect(await visitOf(id)).toMatchObject({ status: 'arrived' });
    const end = at(trip.completesAt, NIGHT + CAMP_MS);
    expect((await activityOf(id)).completesAt).toEqual(end);
    await reach(traveller, end);
    await expectHome(traveller, id);
    expect((await activityOf(id)).rests).toHaveLength(1);
  });

  it('eats a carrot before sleeping, and brings back the others', async () => {
    await tire(traveller);
    const id = await depart(traveller, { restOnTheWay: true, provisions: 5 }),
      trip = await activityOf(id);
    expect(await stock(traveller)).toMatchObject({ carrot: 1995 });
    await reach(traveller, await tiresAt(id));
    expect(await cohortOf(traveller)).toMatchObject({ activity: 'working', energy: 1, foodUsedSinceRest: 1 });
    expect(await activityOf(id)).toMatchObject({ provisions: 4, rests: [], completesAt: trip.completesAt });
    await reach(traveller, trip.completesAt);
    expect(await activityOf(id)).toMatchObject({ status: 'completed' });
    expect(await stock(traveller)).toMatchObject({ ...FULL, carrot: 1999 });
  });

  it.each([
    ['the few carrots left', 7, undefined, 7],
    ['none at all', 0, undefined, 0],
    ['what a carrot offering leaves', 210, [{ resourceCode: 'carrot', amount: 200 }], 10],
  ])('leaves with %s when the stock is short', async (_, carrots, offering, packed) => {
    await db
      .updateTable('villageResources')
      .set({ amount: carrots })
      .where('villageId', '=', traveller.village)
      .where('resourceCode', '=', 'carrot')
      .execute();
    const id = await depart(traveller, {
      restOnTheWay: true,
      provisions: 20,
      ...(offering ? { stopAtNeighbours: true, offering } : {}),
    });
    expect(await activityOf(id)).toMatchObject({ provisions: packed });
    expect(await stock(traveller)).toMatchObject({ carrot: 0 });
  });

  it('sleeps with carrots left when two meals were already taken', async () => {
    await tire(traveller, 2);
    const id = await depart(traveller, { restOnTheWay: true, provisions: 5 });
    await reach(traveller, await tiresAt(id));
    expect(await activityOf(id)).toMatchObject({ provisions: 5, rests: [expect.anything()] });
    await reach(traveller, (await activityOf(id)).completesAt);
    await expectHome(traveller, id);
  });

  it('recalled asleep, finishes the night before walking back', async () => {
    await tire(traveller);
    const id = await depart(traveller, { restOnTheWay: true, stopAtNeighbours: true }),
      { startedAt } = await activityOf(id),
      asleep = await tiresAt(id),
      walked = asleep.getTime() - startedAt.getTime();
    await reach(traveller, asleep);
    await recall(traveller, id, at(asleep, HOUR));
    const back = await activityOf(id);
    expect(back).toMatchObject({ transportMs: walked, completesAt: at(asleep, NIGHT + walked) });
    expect(await visitOf(id)).toMatchObject({ status: 'recalled' });
    await reach(traveller, back.completesAt);
    await expectHome(traveller, id);
  });

  it('recalled after a night and during the camp, counts neither as a walk', async () => {
    await tire(traveller);
    const id = await depart(traveller, { restOnTheWay: true, stopAtNeighbours: true }),
      { startedAt } = await activityOf(id),
      walked = (await visitOf(id))!.arrivesAt.getTime() - startedAt.getTime(),
      recalledAt = at(startedAt, NIGHT + walked + HOUR);
    await recall(traveller, id, recalledAt);
    expect(await activityOf(id)).toMatchObject({ transportMs: walked, completesAt: at(recalledAt, walked) });
    await reach(traveller, at(recalledAt, walked));
    await expectHome(traveller, id);
  });

  it('catches up nights, camp and return one by one after an outage', async () => {
    await tire(traveller);
    const id = await depart(traveller, { restOnTheWay: true, stopAtNeighbours: true, offering: gift }),
      end = at((await activityOf(id)).completesAt, NIGHT + CAMP_MS);
    let passes = 0;
    for (let complete = false; !complete && passes < 12; passes++)
      complete = await db.transaction().execute(async (tx) => {
        await tx.selectFrom('villages').select('id').where('id', '=', traveller.village).forNoKeyUpdate().execute();
        const economy = { worldId: world, villageId: traveller.village, through: at(end, 100 * HOUR) };
        return (await reconcileVillageEconomy(tx, economy, { maxTransitions: 1, maxWorkMs: 200 })).complete;
      });
    expect((await activityOf(id)).completedAt).toEqual(end);
    expect(await stock(traveller)).toMatchObject(FULL);
  });

  it('forbids no work across its way, before its stop at a neighbour either (Tristan, 30 December)', async () => {
    const id = await depart(traveller, { stopAtNeighbours: true });
    expect((await visitOf(id))!.status).toBe('planned');
    // What roads, braziers and terrain edits read: the convoys of the world, no expedition.
    expect(await db.transaction().execute((tx) => worldActivePaths(tx, world))).toEqual([]);
    await constructBuildingArea(
      db,
      traveller.account,
      slug,
      traveller.village,
      'dwelling',
      { cellX: 10, cellY: 8 },
      [{ cellX: 10, cellY: 8 }],
      null,
    );
    // The journey goes on as admitted, across the house: camp, then home.
    await reach(traveller, (await visitOf(id))!.arrivesAt);
    expect((await visitOf(id))!.status).not.toBe('planned');
    for (let pass = 0; pass < 4 && (await activityOf(id)).status === 'in-progress'; pass++)
      await reach(traveller, (await activityOf(id)).completesAt);
    expect(await activityOf(id)).toMatchObject({ status: 'completed' });
    expect(await cohortOf(traveller)).toMatchObject({ scienceActivityId: null, activity: 'idle' });
  });
});

describe.sequential('a host and its visitor', () => {
  const house = randomUUID();
  const hostEconomy = (tx: Transaction<Database>, through: Date) =>
    beginVillageEconomy(tx, world, host.village, undefined, [], [], false, [host.village], through);
  const welcome = (action: VisitorCommand['action'], visitId: string, through: Date) =>
    db.transaction().execute(async (tx) => visitorCommand(tx, await hostEconomy(tx, through), { action, visitId }));
  const visitors = (through: Date) =>
    db.transaction().execute(async (tx) => {
      const changes = await readPrivateScopeSnapshot(tx, { worldId: world, villageId: host.village, through });
      return (changes.find((c) => c.component === 'visitors')?.upsert ?? []) as Visitor[];
    });
  async function camping(options: Parameters<typeof depart>[1] = {}) {
    const id = await depart(traveller, { stopAtNeighbours: true, offering: gift, ...options }),
      visit = (await visitOf(id))!,
      trip = await activityOf(id);
    await reach(traveller, visit.arrivesAt);
    return { id, visitId: visit.id, arrivesAt: visit.arrivesAt, completesAt: trip.completesAt };
  }
  const hostStock = () => stock({ ...traveller, village: host.village });

  beforeEach(async () => {
    await db
      .insertInto('villageResources')
      .values(
        Object.keys(FULL).map((resourceCode) => ({
          worldId: world,
          villageId: host.village,
          resourceCode,
          amount: 2000,
        })),
      )
      .onConflict((oc) => oc.columns(['worldId', 'villageId', 'resourceCode']).doUpdateSet({ amount: 2000 }))
      .execute();
    await db.deleteFrom('populationCohorts').where('villageId', '=', host.village).execute();
    await db.deleteFrom('worldCellOccupancies').where('buildingId', '=', house).execute();
    await db.deleteFrom('buildings').where('id', '=', house).execute();
    await db
      .insertInto('buildings')
      .values({
        id: house,
        worldId: world,
        villageId: host.village,
        buildingType: 'dwelling',
        level: 1,
        targetLevel: null,
        status: 'completed',
        constructionStartedAt: null,
        constructionCompletesAt: null,
        completedAt: new Date(),
      })
      .execute();
    await db
      .insertInto('worldCellOccupancies')
      .values({ worldId: world, buildingId: house, featureId: null, role: 'anchor', cellX: 34, cellY: 20 })
      .execute();
  });
  afterAll(async () => {
    await db.deleteFrom('populationCohorts').where('villageId', '=', host.village).execute();
    await db.deleteFrom('scienceVisits').where('worldId', '=', world).execute();
    await db.deleteFrom('worldCellOccupancies').where('buildingId', '=', house).execute();
    await db.deleteFrom('buildings').where('id', '=', house).execute();
    await db.deleteFrom('villageResources').where('villageId', '=', host.village).execute();
  });

  it('shows its host the visitor once arrived, and nothing of where it comes from', async () => {
    const id = await depart(traveller, { stopAtNeighbours: true, offering: gift }),
      visit = (await visitOf(id))!;
    expect(await visitors(at(visit.arrivesAt, -1))).toEqual([]);
    await reach(traveller, visit.arrivesAt);
    const seen = await visitors(visit.arrivesAt);
    expect(seen).toMatchObject([
      { id: visit.id, camp: { cellX: 32, cellY: 8 }, answer: null, offeringReceived: false, seenAt: null },
    ]);
    expect(seen[0]!.offering).toHaveLength(2);
    for (const secret of [traveller.village, traveller.account, traveller.hall, traveller.cohort, id])
      expect(JSON.stringify(seen)).not.toContain(secret);
  });

  it('publishes the visit to the host at the arrival, not at the departure', async () => {
    const id = await depart(traveller, { stopAtNeighbours: true }),
      visit = (await visitOf(id))!;
    const pending = (tx: Transaction<Database>) =>
      sql<{ scope: string }>`select t.*::text as scope from game_sync_pending t
        where t::text like ${'%visitors%' + visit.id + '%'}`.execute(tx);
    await db.transaction().execute(async (tx) => {
      await economyAt(tx, traveller, at(visit.arrivesAt, -1));
      expect((await pending(tx)).rows).toHaveLength(0);
    });
    await db.transaction().execute(async (tx) => {
      await economyAt(tx, traveller, visit.arrivesAt);
      const { rows } = await pending(tx);
      expect(rows).toHaveLength(1);
      expect(rows[0]!.scope).toContain(host.village);
    });
  });

  it('offers a meal: two carrots, the offering received once, and the visitor leaves with two points more', async () => {
    await db.updateTable('populationCohorts').set({ energy: 5 }).where('id', '=', traveller.cohort).execute();
    const { id, visitId, arrivesAt, completesAt } = await camping(),
      energy = (await cohortOf(traveller)).energy,
      now = at(arrivesAt, HOUR);
    await welcome('meal', visitId, now);
    await welcome('meal', visitId, at(now, 1000));
    expect(await hostStock()).toMatchObject({ wood: 2120, carrot: 2078 });
    await expect(welcome('dismiss', visitId, at(now, 1000))).rejects.toMatchObject({ code: 'VISITOR_GONE' });
    // Nothing is written in the traveller's village: its worker is woken.
    expect((await activityOf(id)).completesAt).toEqual(at(completesAt, CAMP_MS));
    expect(await wakes(id)).toContainEqual(now);
    await reach(traveller, now);
    expect((await activityOf(id)).completesAt).toEqual(at(completesAt, HOUR));
    expect((await cohortOf(traveller)).energy).toBe(energy + 2);
    await reach(traveller, at(completesAt, HOUR));
    expect(await activityOf(id)).toMatchObject({ status: 'completed' });
    expect(await cohortOf(traveller)).toMatchObject({ scienceActivityId: null });
    expect(await stock(traveller)).toMatchObject(GIVEN);
    expect(
      await db
        .selectFrom('scienceVillageReports')
        .select('villageId')
        .where('accountId', '=', traveller.account)
        .where('villageId', '=', host.village)
        .execute(),
    ).toHaveLength(1);
  });

  it('tells its player who received it, once home and not before', async () => {
    const { id, visitId, arrivesAt, completesAt } = await camping();
    const tales = (through: Date) =>
      db
        .transaction()
        .execute(async (tx) => (await scienceSnapshot(tx, await economyAt(tx, traveller, through))).voyages);
    await welcome('lodge', visitId, at(arrivesAt, HOUR));
    await welcome('meal', visitId, at(arrivesAt, 2 * HOUR));
    expect(await tales(at(completesAt, 2 * HOUR - 1000))).toBeUndefined();
    const { name } = await db
      .selectFrom('villages')
      .select('name')
      .where('id', '=', host.village)
      .executeTakeFirstOrThrow();
    const home = at(completesAt, 2 * HOUR);
    expect(await tales(home)).toEqual([
      {
        activityId: id,
        villageId: traveller.village,
        returnedAt: home.toISOString(),
        hostName: name,
        lodged: true,
        answer: 'meal',
        offering: 'given',
      },
    ]);
    expect(await tales(at(home, 8 * 24 * HOUR))).toBeUndefined();
  });

  it('tells of the nearest rock of its way, never of one close to its own village', async () => {
    const id = await depart(traveller);
    await db
      .updateTable('scienceActivities')
      .set({
        pathCells: sql`${JSON.stringify([8, 44, 80, 44, 8].map((cellX) => ({ cellX, cellY: 8 })))}::jsonb`,
      })
      .where('id', '=', id)
      .execute();
    const rocks: string[] = [];
    const rock = async (cellX: number, cellY: number) => {
      const featureId = randomUUID();
      rocks.push(featureId);
      await db
        .insertInto('worldFeatures')
        .values({ id: featureId, worldId: world, featureTypeCode: 'stone_outcrop', state: 'available', variantSeed: 1 })
        .execute();
      await db
        .insertInto('stoneDeposits')
        .values({
          worldId: world,
          featureId,
          cellX,
          cellY,
          initialAmount: 100,
          remainingAmount: 100,
          reservedAmount: 0,
          revision: 1,
          updatedAt: new Date(),
        })
        .execute();
    };
    const told = (campCellX: number) =>
      db
        .transaction()
        .execute((tx) =>
          rumourOf(tx, world, { activityId: id, accountId: traveller.account, campCellX, campCellY: 8 }),
        );
    try {
      // 28 cells from the traveller's town hall.
      await rock(36, 10);
      expect(await told(60)).toBeNull();
      await rock(48, 14);
      await rock(56, 14);
      expect(await told(80)).toEqual({ resourceCode: 'stone', direction: 'west', distance: 20 });
      // Not reached yet at the camp.
      await rock(100, 8);
      expect(await told(44)).toBeNull();
    } finally {
      await db.deleteFrom('stoneDeposits').where('featureId', 'in', rocks).execute();
      await db.deleteFrom('worldFeatures').where('id', 'in', rocks).execute();
    }
  });

  it('lets the visitor go with its offering', async () => {
    const { id, visitId, arrivesAt, completesAt } = await camping();
    await welcome('dismiss', visitId, at(arrivesAt, HOUR));
    await reach(traveller, at(completesAt, HOUR));
    await expectHome(traveller, id);
    expect(await hostStock()).toMatchObject(FULL);
  });

  it('comes home once, on time, when its village was already reconciled past the whole return', async () => {
    const { id, visitId, arrivesAt, completesAt } = await camping(),
      now = at(arrivesAt, HOUR),
      home = at(completesAt, HOUR),
      late = at(home, 3 * 60_000);
    // Its own village is read three minutes after the return it does not know of yet.
    await reach(traveller, late);
    expect(await activityOf(id)).toMatchObject({ status: 'in-progress', completesAt: at(completesAt, CAMP_MS) });
    await welcome('dismiss', visitId, now);
    await reach(traveller, at(late, 1000));
    expect(await activityOf(id)).toMatchObject({ status: 'completed', completesAt: home, completedAt: home });
    expect(await visitOf(id)).toMatchObject({ leavesAt: now, settledAt: now });
    expect(await cohortOf(traveller)).toMatchObject({ scienceActivityId: null });
    // The offering comes back, and only once.
    const back = await stock(traveller);
    expect(back).toMatchObject({ wood: GIVEN.wood + 120, carrot: GIVEN.carrot + 80 });
    await reach(traveller, at(late, 2000));
    expect(await stock(traveller)).toEqual(back);
  });

  it('lodges in a larger house what a small one refuses', async () => {
    const { visitId, arrivesAt } = await camping();
    await db
      .insertInto('populationCohorts')
      .values({
        worldId: world,
        villageId: host.village,
        originVillageId: host.village,
        memberCount: 5,
        activity: 'resting',
        energy: 0,
        energyProgress: 0,
        energyUpdatedAt: arrivesAt,
        restingSince: arrivesAt,
        foodUsedSinceRest: 0,
        restBuildingId: house,
      })
      .execute();
    await expect(welcome('lodge', visitId, arrivesAt)).rejects.toMatchObject({ code: 'VISITOR_NO_BED' });
    await db.updateTable('buildings').set({ level: 2 }).where('id', '=', house).execute();
    await welcome('lodge', visitId, arrivesAt);
    expect(await visitors(arrivesAt)).toMatchObject([{ lodgedBuildingId: house }]);
  });

  it('lodges the visitor, who stays, then leaves at full energy even if the house is gone', async () => {
    await db.updateTable('populationCohorts').set({ energy: 3 }).where('id', '=', traveller.cohort).execute();
    const { id, visitId, arrivesAt, completesAt } = await camping();
    await welcome('lodge', visitId, at(arrivesAt, HOUR));
    await welcome('lodge', visitId, at(arrivesAt, 2 * HOUR));
    expect(await visitors(at(arrivesAt, 2 * HOUR))).toMatchObject([
      { lodgedBuildingId: house, offeringReceived: true, answer: null },
    ]);
    expect(await hostStock()).toMatchObject({ wood: 2120, carrot: 2080 });
    await db.deleteFrom('worldCellOccupancies').where('buildingId', '=', house).execute();
    await db.deleteFrom('buildings').where('id', '=', house).execute();
    await reach(traveller, at(arrivesAt, CAMP_MS));
    expect(await cohortOf(traveller)).toMatchObject({ energy: 10, energyProgress: 0 });
    // A meal after the offering was received does not give it twice.
    await reach(traveller, at(completesAt, CAMP_MS));
    expect(await activityOf(id)).toMatchObject({ status: 'completed' });
    expect(await stock(traveller)).toMatchObject(GIVEN);
  });

  it('gives the offering once when a lodged visitor is also fed', async () => {
    const { visitId, arrivesAt } = await camping();
    await welcome('lodge', visitId, at(arrivesAt, HOUR));
    await welcome('meal', visitId, at(arrivesAt, 2 * HOUR));
    expect(await hostStock()).toMatchObject({ wood: 2120, carrot: 2078 });
  });

  it('refuses a bed when every house is full, and a meal without carrots, and keeps the visitor', async () => {
    const { visitId, arrivesAt } = await camping();
    await db
      .insertInto('populationCohorts')
      .values({
        worldId: world,
        villageId: host.village,
        originVillageId: host.village,
        memberCount: 5,
        activity: 'resting',
        energy: 0,
        energyProgress: 0,
        energyUpdatedAt: arrivesAt,
        restingSince: arrivesAt,
        foodUsedSinceRest: 0,
        restBuildingId: house,
      })
      .execute();
    await expect(welcome('lodge', visitId, arrivesAt)).rejects.toMatchObject({ code: 'VISITOR_NO_BED' });
    await db.updateTable('villageResources').set({ amount: 1 }).where('villageId', '=', host.village).execute();
    await expect(welcome('meal', visitId, arrivesAt)).rejects.toMatchObject({ statusCode: 409 });
    expect(await visitors(arrivesAt)).toMatchObject([{ answer: null, seenAt: null, offeringReceived: false }]);
    expect(await hostStock()).toMatchObject({ wood: 1, carrot: 1 });
  });

  it('remembers a visit the host missed, and forgets it after a week', async () => {
    const { visitId, arrivesAt } = await camping(),
      left = at(arrivesAt, CAMP_MS);
    await reach(traveller, left);
    await welcome('seen', visitId, at(left, HOUR));
    expect(await visitors(at(left, HOUR))).toMatchObject([{ id: visitId, seenAt: null, answer: null }]);
    await expect(welcome('meal', visitId, at(left, HOUR))).rejects.toMatchObject({ code: 'VISITOR_GONE' });
    expect(await visitors(at(left, 8 * 24 * HOUR))).toEqual([]);
  });

  it('notes that the host was there', async () => {
    const { visitId, arrivesAt } = await camping();
    await welcome('seen', visitId, at(arrivesAt, HOUR));
    expect(await visitors(at(arrivesAt, HOUR))).toMatchObject([{ seenAt: at(arrivesAt, HOUR).toISOString() }]);
  });

  it('answers nobody else than the host', async () => {
    const { visitId, arrivesAt } = await camping();
    await expect(
      db
        .transaction()
        .execute(async (tx) => visitorCommand(tx, await economyAt(tx, other, arrivesAt), { action: 'meal', visitId })),
    ).rejects.toMatchObject({ code: 'VISITOR_NOT_FOUND' });
  });

  /** `first` commits while `second` already waits for the row of the visit. */
  async function interleave(first: (tx: Transaction<Database>) => Promise<unknown>, second: () => Promise<unknown>) {
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>((r) => (release = r)),
      inside = new Promise<void>((r) => (entered = r));
    const holder = db.transaction().execute(async (tx) => {
      await first(tx);
      entered();
      await gate;
    });
    let waiter: Promise<unknown> = Promise.resolve(),
      waiting = false;
    try {
      await Promise.race([inside, holder]);
      waiter = second();
      waiter.catch(() => {});
      for (let i = 0; i < 100 && !waiting; i++) {
        waiting = (
          await sql<{ waiting: boolean }>`select exists(select 1 from pg_stat_activity
            where datname=current_database() and wait_event_type='Lock') as waiting`.execute(db)
        ).rows[0]!.waiting;
        if (!waiting) await new Promise((r) => setTimeout(r, 20));
      }
    } finally {
      release();
      await Promise.allSettled([holder, waiter]);
    }
    expect(waiting).toBe(true);
    await holder;
    return waiter;
  }

  it('a recall first: the host is told the visitor is gone, the offering goes home', async () => {
    const { id, visitId, arrivesAt } = await camping(),
      now = at(arrivesAt, HOUR);
    await expect(
      interleave(
        async (tx) => scienceCommand(tx, await economyAt(tx, traveller, now), { action: 'recall', activityId: id }),
        () => welcome('meal', visitId, now),
      ),
    ).rejects.toMatchObject({ code: 'VISITOR_GONE' });
    expect(await hostStock()).toMatchObject(FULL);
    await reach(traveller, (await activityOf(id)).completesAt);
    await expectHome(traveller, id);
  });

  it('a meal first: the recall still brings the cartographer back, without the offering', async () => {
    const { id, visitId, arrivesAt } = await camping(),
      now = at(arrivesAt, HOUR),
      walked = arrivesAt.getTime() - (await activityOf(id)).startedAt.getTime();
    await interleave(
      async (tx) => visitorCommand(tx, await hostEconomy(tx, now), { action: 'meal', visitId }),
      () => recall(traveller, id, now),
    );
    expect(await hostStock()).toMatchObject({ wood: 2120, carrot: 2078 });
    expect((await activityOf(id)).completesAt).toEqual(at(now, walked));
    await reach(traveller, at(now, walked));
    expect(await activityOf(id)).toMatchObject({ status: 'completed' });
    expect(await stock(traveller)).toMatchObject(GIVEN);
  });

  it('two answers at once: one is kept', async () => {
    const { visitId, arrivesAt } = await camping(),
      now = at(arrivesAt, HOUR);
    await expect(
      interleave(
        async (tx) => visitorCommand(tx, await hostEconomy(tx, now), { action: 'meal', visitId }),
        () => welcome('dismiss', visitId, now),
      ),
    ).rejects.toMatchObject({ code: 'VISITOR_GONE' });
    expect(await hostStock()).toMatchObject({ wood: 2120, carrot: 2078 });
  });
});

describe.sequential('the order of an expedition with an offering', () => {
  const order = (extra: Partial<ExpeditionIntent> = {}): ExpeditionIntent => ({
    commandId: randomUUID(),
    action: 'explore',
    target: { cellX: 56, cellY: 8 },
    budgetSeconds: 3600,
    ...extra,
  });
  const send = (intent: ExpeditionIntent) => receiveExpedition(db, traveller.account, slug, traveller.village, intent);
  async function admit(afterAdmission?: Parameters<typeof finaliseExpedition>[3]) {
    const claim = (await acquireExpedition(db))!,
      revision = await db.transaction().execute((tx) => navigationRevision(tx, world)),
      query: RouteQuery = {
        worldId: world,
        contextId: `${world}:${revision}:fixture`,
        policyVersion: ROUTE_POLICY_VERSION,
        movementProfileId: 'pedestrian-v1',
        traversalConstraintsId: 'none',
        starts: [],
        goals: [{ kind: 'point', cellX: 56, cellY: 8 }],
        limits: { maxNodes: 262144, maxDurationMs: 5000 },
      };
    await finaliseExpedition(
      db,
      claim,
      {
        query,
        revision,
        result: {
          kind: 'found',
          path: way(traveller),
          contextId: query.contextId,
          policyVersion: ROUTE_POLICY_VERSION,
          movementProfileId: 'pedestrian-v1',
          traversalConstraintsId: 'none',
        } as never,
      },
      afterAdmission,
    );
    return (
      await db
        .selectFrom('expeditionSubmissions')
        .select('receipt')
        .where('commandId', '=', claim.commandId)
        .executeTakeFirstOrThrow()
    ).receipt;
  }

  it('recognises a repeated order whatever the order of its resources, and debits once', async () => {
    const intent = order({ stopAtNeighbours: true, offering: gift });
    await send(intent);
    await send({ ...intent, offering: [...gift].reverse() });
    await expect(send({ ...intent, offering: [gift[0]!] })).rejects.toMatchObject({ code: 'COMMAND_ID_CONFLICT' });
    expect(await stock(traveller)).toMatchObject(FULL);
    expect(await admit()).toMatchObject({ status: 'admitted' });
    expect(await stock(traveller)).toMatchObject(GIVEN);
    expect(await send(intent)).toMatchObject({ status: 'admitted' });
    expect(await stock(traveller)).toMatchObject(GIVEN);
  });

  it('stores the order of an older client exactly as before', async () => {
    const intent = order();
    await send({ ...intent, stopAtNeighbours: false, offering: [] });
    const { request } = await db
      .selectFrom('expeditionSubmissions')
      .select('request')
      .where('commandId', '=', intent.commandId)
      .executeTakeFirstOrThrow();
    expect(request).toEqual(intent);
    expect(await send(intent)).toMatchObject({ status: 'pending' });
  });

  it('refuses more than one cartographer carries, a repeated resource, or an offering for nobody', async () => {
    const refused = (extra: Partial<ExpeditionIntent>, code: string) =>
      expect(send(order(extra))).rejects.toMatchObject({ statusCode: 400, code });
    await refused(
      { stopAtNeighbours: true, offering: [gift[0]!, { resourceCode: 'stone', amount: 81 }] },
      'OFFERING_TOO_HEAVY',
    );
    await refused({ stopAtNeighbours: true, offering: [gift[0]!, gift[0]!] }, 'OFFERING_DUPLICATE');
    await refused({ offering: gift }, 'OFFERING_WITHOUT_STOP');
    await refused({ provisions: 5 }, 'PROVISIONS_WITHOUT_STAGES');
  });

  it.each([
    ['too little', { resourceCode: 'stone', amount: 100 }],
    ['an unknown resource', { resourceCode: 'moon', amount: 1 }],
  ])('refuses the departure with %s in stock and takes nothing', async (_, missing) => {
    await db
      .updateTable('villageResources')
      .set({ amount: 99 })
      .where('villageId', '=', traveller.village)
      .where('resourceCode', '=', 'stone')
      .execute();
    await send(order({ stopAtNeighbours: true, offering: [{ resourceCode: 'wood', amount: 50 }, missing] }));
    expect(await admit()).toMatchObject({ status: 'rejected', code: 'TRADE_STOCK' });
    expect(await stock(traveller)).toMatchObject({ ...FULL, stone: 99 });
    expect(await cohortOf(traveller)).toMatchObject({ activity: 'idle', scienceActivityId: null });
    expect(
      await db
        .selectFrom('scienceActivities')
        .select('id')
        .where('worldId', '=', world)
        .where('status', '=', 'in-progress')
        .execute(),
    ).toEqual([]);
  });

  it('gives the offering back when the admission fails after the debit', async () => {
    await send(order({ stopAtNeighbours: true, offering: gift }));
    await expect(
      admit(async (tx, id) => {
        const rows = await tx
          .selectFrom('villageResources')
          .select('amount')
          .where('villageId', '=', traveller.village)
          .where('resourceCode', '=', 'wood')
          .execute();
        expect(Number(rows[0]!.amount)).toBe(1880);
        expect(
          await tx.selectFrom('scienceVisits').select('status').where('activityId', '=', id).execute(),
        ).toHaveLength(1);
        throw Error('injected after the debit');
      }),
    ).rejects.toThrow('injected after the debit');
    expect(await stock(traveller)).toMatchObject(FULL);
    expect(await db.selectFrom('scienceVisits').select('id').where('worldId', '=', world).execute()).toEqual([]);
  });
});

describe.sequential('the smoke of a neighbour never met', () => {
  const snapshot = async (who: Traveller, through?: Date) =>
    db.transaction().execute(async (tx) => scienceSnapshot(tx, await economyAt(tx, who, through), true));
  const smokeAt = (who: Traveller, through = new Date()) =>
    smokeOf(db, { worldId: world, villageId: who.village }, through);
  const meet = (who: Traveller, villageId: string) =>
    db
      .insertInto('scienceVillageReports')
      .values({
        worldId: world,
        accountId: who.account,
        villageId,
        name: 'Known',
        anchorCellX: 1,
        anchorCellY: 1,
        observedAt: new Date(),
        blocks: '[]',
      })
      .execute();
  const ask = (who: Traveller, options: Partial<ExpeditionIntent> = {}) =>
    receiveExpedition(db, who.account, slug, who.village, {
      commandId: randomUUID(),
      action: 'explore',
      target: { cellX: 8, cellY: who.y },
      budgetSeconds: 86_400,
      restOnTheWay: true,
      stopAtNeighbours: true,
      followSmoke: true,
      ...options,
    });
  const receiptOf = async (commandId: string) =>
    (
      await db
        .selectFrom('expeditionSubmissions')
        .select('receipt')
        .where('commandId', '=', commandId)
        .executeTakeFirstOrThrow()
    ).receipt;
  /** The real preparation, or one whose route search ends as told. */
  async function prepare(result?: Extract<RouteResult, { kind: 'unreachable' | 'budget-exceeded' }>) {
    const coordinator = result
      ? new ExpeditionCoordinator(db, {
          available: 1,
          run: async (build) => {
            await build({ contexts: new Set(), sources: new Set() });
            return result;
          },
          close: async () => {},
        })
      : new ExpeditionCoordinator(db, undefined, (error) => {
          throw error;
        });
    try {
      await coordinator.process((await acquireExpedition(db))!);
    } finally {
      await coordinator.close();
    }
  }

  // Its surroundings are known before any departure, as in the game: too long for an admission.
  beforeAll(() =>
    db.transaction().execute(async (tx) => {
      await admitScience(tx, await economyAt(tx, traveller));
    }),
  );

  it('tells a direction and nothing else, from the nearest neighbour never met', async () => {
    // The other traveller is twenty cells away, down the map; the host is further.
    const { smoke } = await snapshot(traveller);
    expect(smoke).toEqual({ direction: 4, underway: false });
    await meet(traveller, other.village);
    expect((await snapshot(traveller)).smoke).toEqual({ direction: 1, underway: false });
    await meet(traveller, host.village);
    expect(await snapshot(traveller)).not.toHaveProperty('smoke');
  });

  it('is followed to the neighbour, met at the return, and gives way to the next one', async () => {
    const { commandId } = await ask(traveller);
    await prepare();
    const receipt = await receiptOf(commandId);
    expect(receipt).toMatchObject({ status: 'admitted', requestedTarget: { cellX: 8, cellY: 8 } });
    expect(JSON.stringify(receipt)).not.toContain(other.village);
    const id = (receipt as { activityId: string }).activityId;
    expect(await visitOf(id)).toMatchObject({ status: 'planned', hostVillageId: other.village });
    const seen = await snapshot(traveller);
    expect(seen.smoke).toEqual({ direction: 4, underway: true });
    expect(JSON.stringify(seen)).not.toContain(other.village);
    // One cartographer per smoke.
    const again = await ask(traveller);
    await prepare();
    expect(await receiptOf(again.commandId)).toMatchObject({ status: 'rejected', code: 'SMOKE_FOLLOWED' });
    const { arrivesAt } = (await visitOf(id))!;
    await reach(traveller, arrivesAt);
    const home = (await activityOf(id)).completesAt;
    await reach(traveller, home);
    const back = await snapshot(traveller, at(home, 1000));
    expect(back.villageReports.map((report) => report.villageId)).toEqual([other.village]);
    expect(back.smoke).toEqual({ direction: 1, underway: false });
  });

  it('meets a neighbour even without stopping, but not when recalled on the way', async () => {
    const first = await ask(traveller, { stopAtNeighbours: false });
    await prepare();
    const recalled = ((await receiptOf(first.commandId)) as { activityId: string }).activityId;
    await recall(traveller, recalled, at((await activityOf(recalled)).startedAt, 2000));
    const early = (await activityOf(recalled)).completesAt;
    await reach(traveller, early);
    expect(await snapshot(traveller, early)).toMatchObject({
      villageReports: [],
      smoke: { direction: 4, underway: false },
    });
    await db.updateTable('populationCohorts').set({ energy: 10 }).where('id', '=', traveller.cohort).execute();
    const second = await ask(traveller, { stopAtNeighbours: false });
    // The village went ahead of the clock: the preparation starts from there.
    await prepare();
    const receipt = await receiptOf(second.commandId);
    expect(receipt).toMatchObject({ status: 'admitted' });
    const { completesAt } = await activityOf((receipt as { activityId: string }).activityId);
    await reach(traveller, completesAt);
    expect((await snapshot(traveller, completesAt)).villageReports).toHaveLength(1);
  });

  it('is lost for a week when no way leads there, and the next one shows', async () => {
    const { commandId } = await ask(traveller);
    // The search went through the land around before it gave up: the village is not the one walled in.
    await prepare({ kind: 'unreachable', reason: 'no-path', visited: 50_000 });
    expect(await receiptOf(commandId)).toMatchObject({ status: 'failed', code: 'SMOKE_LOST' });
    expect(await cohortOf(traveller)).toMatchObject({ scienceActivityId: null });
    expect(await smokeAt(traveller)).toMatchObject({ villageId: host.village });
    expect(await smokeAt(traveller, at(new Date(), LOST_SMOKE_MS + 60_000))).toMatchObject({
      villageId: other.village,
    });
  });

  const hallOf = async (who: Traveller) => {
    const { anchorCellX: cellX, anchorCellY: cellY } = await db
      .selectFrom('villages')
      .select(['anchorCellX', 'anchorCellY'])
      .where('id', '=', who.village)
      .executeTakeFirstOrThrow();
    return { cellX, cellY };
  };
  const lostSmokes = async () =>
    (
      await db.selectFrom('playerScience').select('lostSmokes').where('accountId', '=', traveller.account).execute()
    ).map((row) => row.lostSmokes);

  it('is followed to its end whatever budget the order carries: a short one met the neighbour from afar', async () => {
    // Seventy seconds: the survey and five of walk, the neighbour is more than fifteen away.
    const { commandId } = await ask(traveller, { stopAtNeighbours: false, budgetSeconds: 70 });
    const stored = await db
      .selectFrom('expeditionSubmissions')
      .select('request')
      .where('commandId', '=', commandId)
      .executeTakeFirstOrThrow();
    expect(stored.request.budgetSeconds).toBe(SMOKE_BUDGET_SECONDS);
    // The same order again is the same order, whatever budget it repeats.
    expect(
      await receiveExpedition(db, traveller.account, slug, traveller.village, { ...stored.request, budgetSeconds: 60 }),
    ).toMatchObject({ commandId, status: 'pending' });
    // An order received before that, with the budget of its sender: admitted as any other smoke.
    await db
      .updateTable('expeditionSubmissions')
      .set({ request: JSON.stringify({ ...stored.request, budgetSeconds: 70 }) })
      .where('commandId', '=', commandId)
      .execute();
    await prepare();
    const receipt = await receiptOf(commandId);
    expect(receipt).toMatchObject({ status: 'admitted' });
    const trip = await activityOf((receipt as { activityId: string }).activityId),
      size = { widthCells: 128, heightCells: 128 };
    expect(trip.completesAt.getTime() - trip.startedAt.getTime()).toBeGreaterThan(70_000);
    expect(reachedSmoke(trip.surveyCells[0]!, await hallOf(other), size)).toBe(true);
    expect(reachedSmoke(trip.surveyCells[0]!, await hallOf(traveller), size)).toBe(false);
  });

  it('meets nobody when it turned back before the neighbour, and the smoke stays', async () => {
    const { commandId } = await ask(traveller, { stopAtNeighbours: false });
    await prepare();
    const id = ((await receiptOf(commandId)) as { activityId: string }).activityId,
      { pathCells, completesAt } = await activityOf(id);
    // As an order cut short by its budget was admitted: its survey a few steps from home.
    const early = pathCells.find(
      (cell, index) => index >= 2 && Number.isInteger(cell.cellX) && Number.isInteger(cell.cellY),
    )!;
    expect(reachedSmoke(early, await hallOf(other), { widthCells: 128, heightCells: 128 })).toBe(false);
    await db
      .updateTable('scienceActivities')
      .set({ surveyCells: sql`${JSON.stringify([early])}::jsonb` })
      .where('id', '=', id)
      .execute();
    await reach(traveller, completesAt);
    expect(await snapshot(traveller, at(completesAt, 1000))).toMatchObject({
      villageReports: [],
      smoke: { direction: 4, underway: false },
    });
  });

  it('stays when the search ran out of time or of nodes, or when the village itself is walled in', async () => {
    for (const [result, code] of [
      // A busy server, a cold context.
      [{ kind: 'budget-exceeded', visited: 4096 }, 'ROUTE_BUDGET_EXCEEDED'],
      // A larger world: every node the search may visit is no proof either.
      [{ kind: 'budget-exceeded', visited: 262_144 }, 'ROUTE_BUDGET_EXCEEDED'],
      // A house before the door of the town hall: no start is practicable.
      [{ kind: 'unreachable', reason: 'endpoints', visited: 0, missing: 'starts' }, 'DESTINATION_UNREACHABLE'],
      // A yard closed further: the search ends within its walls.
      [{ kind: 'unreachable', reason: 'no-path', visited: 40 }, 'DESTINATION_UNREACHABLE'],
    ] as const) {
      const { commandId } = await ask(traveller);
      await prepare(result);
      expect(await receiptOf(commandId), JSON.stringify(result)).toMatchObject({ code });
      expect(await lostSmokes(), JSON.stringify(result)).toEqual([{}]);
      expect(await cohortOf(traveller)).toMatchObject({ scienceActivityId: null });
      expect(await smokeAt(traveller)).toMatchObject({ villageId: other.village, underway: false });
    }
    // No place to stand around the neighbour: that one is out of reach.
    const walled = await ask(traveller);
    await prepare({ kind: 'unreachable', reason: 'endpoints', visited: 0, missing: 'goals' });
    expect(await receiptOf(walled.commandId)).toMatchObject({ status: 'failed', code: 'SMOKE_LOST' });
    expect(await smokeAt(traveller)).toMatchObject({ villageId: host.village });
  });

  it('is only followed with Geography 2', async () => {
    const levels = db.updateTable('sciencePrograms').where('worldId', '=', world).where('code', '=', 'geography-2');
    await levels.set({ acquiredAt: null }).execute();
    try {
      await expect(ask(traveller)).rejects.toMatchObject({ code: 'GEOGRAPHY_REQUIRED' });
      expect((await snapshot(traveller)).smoke).toBeDefined();
    } finally {
      await levels.set({ acquiredAt: new Date() }).execute();
    }
  });
});

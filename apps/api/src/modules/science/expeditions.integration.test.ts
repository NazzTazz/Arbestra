import { recognizedDepositRoute } from './deposit-access.js';
import { assertNoInfrastructure } from '../villages/infrastructure.js';
import { canWalkSpawnSegment } from '@arbestra/contracts';
import { randomUUID } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import { cellZones, lockSpatial, spatialGrid } from '../worlds/spatial-locks.js';
import { beforeAll, beforeEach, afterAll, describe, it, expect } from 'vitest';
import { ROUTE_POLICY_VERSION, type ExpeditionIntent, type RouteQuery, type RouteResult } from '@arbestra/contracts';
import { createDatabase } from '../../database/connection.js';
import type { Database } from '../../database/schema.js';
import { testDatabaseUrl } from '../../database/test-environment.js';
import { migrateToLatest } from '../../database/migrate.js';
import {
  receiveExpedition,
  cancelExpedition,
  resumeExpeditions,
  acquireExpedition,
  finaliseExpedition,
  renewExpeditionLease,
  expireExpeditions,
  ExpeditionCoordinator,
  explorationGoals,
} from './expeditions.js';
import { eligibleWorkers, projectCohorts } from '../population/work.js';
import { scienceCommand, completeScienceAt } from './service.js';
import { beginVillageEconomy } from '../villages/reconcile-economy.js';
import { NavigationCompute } from '../navigation/compute.js';
import { loadNavigationContext, navigationRevision } from '../navigation/context.js';
import { navigationVersions, routeDependencies } from '../navigation/route-cache.js';
import { buildApp } from '../../app.js';
import { EXPEDITIONS_CHANNEL, SyncV2Wakeups } from '../villages/sync-v2-wakeups.js';
import { hashSessionToken } from '../../security/sessions.js';
import type { FastifyInstance } from 'fastify';
import { constructBuildingArea, readExpeditionReceipts } from '../villages/legacy-commands.fixture.js';
const url = testDatabaseUrl(),
  target = new URL(url);
if (target.hostname !== '127.0.0.1' || !/^\/arbestra(_\d+)?_test$/.test(target.pathname))
  throw Error('Unexpected private expedition test DB');
const db = createDatabase(url),
  world = randomUUID(),
  account = randomUUID(),
  village = randomUUID(),
  hall = randomUUID(),
  cohort = randomUUID(),
  slug = 'expedition-' + world,
  token = randomUUID();
const compute = new NavigationCompute();
let app: FastifyInstance;
const request = (x = 60): ExpeditionIntent => ({
  commandId: randomUUID(),
  action: 'explore',
  target: { cellX: x, cellY: 8 },
  budgetSeconds: 600,
});
/** As commandVillageScience: a survey, an exploration or a recall takes a route to an arbitrary target. */
const scienceEconomy = (tx: Transaction<Database>) =>
  beginVillageEconomy(tx, world, village, undefined, [], [], { readWorld: true });

const send = (r: ExpeditionIntent) => receiveExpedition(db, account, slug, village, r);
async function prepare(claim: NonNullable<Awaited<ReturnType<typeof acquireExpedition>>>) {
  let prepared!: { query: RouteQuery; revision: string; result: RouteResult };
  const result = await compute.run(async (known) => {
    const ctx = await loadNavigationContext(db, world, known.sources, new Set());
    const query: RouteQuery = {
      worldId: world,
      contextId: ctx.contextId,
      policyVersion: ROUTE_POLICY_VERSION,
      movementProfileId: 'pedestrian-v1',
      traversalConstraintsId: 'none',
      starts: ctx.data!.accesses.filter((a) => a.buildingId === hall).map((a) => ({ kind: 'access', accessId: a.id })),
      goals: [{ kind: 'point', ...claim.request.target }],
      limits: { maxNodes: 262144, maxDurationMs: 5000 },
    };
    prepared = { query, revision: ctx.revision, result: { kind: 'context-unavailable', visited: 0 } };
    return { query, data: ctx.data! };
  });
  return { ...prepared, result };
}
beforeAll(async () => {
  await migrateToLatest(url);
  await compute.start();
  await db
    .insertInto('accounts')
    .values({ id: account, email: account + '@expeditions.test', passwordHash: 'fixture' })
    .execute();
  await db.transaction().execute(async (tx) => {
    await tx
      .insertInto('worlds')
      .values({
        id: world,
        slug,
        name: 'Private expedition fixture',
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
    await tx
      .insertInto('worldMemberships')
      .values({ worldId: world, accountId: account, playerName: 'Expedition' })
      .execute();
    await tx
      .insertInto('villages')
      .values({
        id: village,
        worldId: world,
        ownerAccountId: account,
        name: 'Source',
        anchorCellX: 8,
        anchorCellY: 8,
        economyActivatedAt: new Date(),
      })
      .execute();
    for (let chunkX = 0; chunkX < 4; chunkX++)
      for (let chunkY = 0; chunkY < 4; chunkY++)
        await tx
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
    for (const code of ['wood', 'carrot', 'stone'])
      await tx
        .insertInto('villageResources')
        .values({ worldId: world, villageId: village, resourceCode: code, amount: 2000 })
        .execute();
    await tx
      .insertInto('villageResourceFlows')
      .values({
        worldId: world,
        villageId: village,
        resourceCode: 'wood',
        baseRatePerHour: 0,
        remainder: 0,
        productionUpdatedAt: new Date(),
      })
      .execute();
    await tx
      .insertInto('buildings')
      .values({
        id: hall,
        worldId: world,
        villageId: village,
        buildingType: 'town-hall',
        level: 1,
        targetLevel: null,
        status: 'completed',
        constructionStartedAt: null,
        constructionCompletesAt: null,
        completedAt: new Date(),
      })
      .execute();
    await tx
      .insertInto('worldCellOccupancies')
      .values({ worldId: world, buildingId: hall, featureId: null, role: 'anchor', cellX: 8, cellY: 8 })
      .execute();
    await tx
      .insertInto('playerScience')
      .values({ worldId: world, accountId: account, observationsSince: null, solarReport: null })
      .execute();
    for (const level of [1, 2])
      await tx
        .insertInto('sciencePrograms')
        .values({
          worldId: world,
          accountId: account,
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
    await tx
      .insertInto('populationCohorts')
      .values({
        id: cohort,
        worldId: world,
        villageId: village,
        originVillageId: village,
        memberCount: 1,
        activity: 'idle',
        energy: 10,
        energyProgress: 0,
        energyUpdatedAt: new Date(),
        restingSince: null,
        foodUsedSinceRest: 0,
        harvestId: null,
        extractionId: null,
        scienceActivityId: null,
        processingLotId: null,
        cartographer: true,
      })
      .execute();
  });
  await db
    .insertInto('sessions')
    .values({ accountId: account, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 3600000) })
    .execute();
  app = await buildApp(
    {
      databaseUrl: url,
      host: '127.0.0.1',
      port: 0,
      isProduction: false,
      cookieName: 'arbestra_session',
      sessionTtlDays: 30,
      constructionDurationOverrideMs: null,
      scheduledTaskPollIntervalMs: 250,
      expeditionWorkerEnabled: false,
    },
    db,
  );
}, 120000);
beforeEach(async () => {
  await db.updateTable('buildings').set({ visualLayout: null, quarterTurns: 0 }).where('id', '=', hall).execute();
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
  await db.deleteFrom('sciencePlaces').where('worldId', '=', world).execute();
  await db
    .insertInto('sciencePlaces')
    .values({
      worldId: world,
      accountId: account,
      cellX: 8,
      cellY: 8,
      terrainCode: 1,
      elevation: 100,
      observedAt: new Date(),
      surveyed: false,
      sourceActivityId: null,
    })
    .execute();
  await db.deleteFrom('scienceActivities').where('worldId', '=', world).execute();
  await db.deleteFrom('scheduledTasks').where('worldId', '=', world).execute();
  await db.deleteFrom('expeditionSubmissions').where('worldId', '=', world).execute();
});
afterAll(async () => {
  await compute.close();
  if (app) await app.close();
  await db.deleteFrom('populationCohorts').where('worldId', '=', world).execute();
  await db.deleteFrom('sciencePlaces').where('worldId', '=', world).execute();
  await db.deleteFrom('worlds').where('id', '=', world).execute();
  await db.deleteFrom('accounts').where('id', '=', account).execute();
  await db.destroy();
}, 60000);
describe.sequential('durable FIFO expedition admission on a private world', () => {
  it('records duplicate HTTP intentions once and never reserves a cartographer at receipt', async () => {
    const r = request();
    const { commandId: omitted, ...legacy } = r;
    void omitted;
    const outdated = await app.inject({
      method: 'POST',
      url: '/api/worlds/' + slug + '/villages/' + village + '/science',
      headers: { cookie: 'arbestra_session=' + token },
      payload: legacy,
    });
    expect(outdated.statusCode).toBe(400);
    expect(outdated.json()).toMatchObject({ code: 'SCIENCE_COMMAND_ID_REQUIRED' });
    const [a, b] = await Promise.all([send(r), send(r)]);
    expect(a).toEqual(b);
    expect(a.status).toBe('pending');
    expect(
      await db.selectFrom('expeditionSubmissions').select('commandId').where('worldId', '=', world).execute(),
    ).toHaveLength(1);
    expect(
      (await db.selectFrom('populationCohorts').select('activity').where('id', '=', cohort).executeTakeFirstOrThrow())
        .activity,
    ).toBe('idle');
    await expect(send({ ...r, target: { cellX: 59, cellY: 8 } })).rejects.toMatchObject({
      code: 'COMMAND_ID_CONFLICT',
    });
    const response = await app.inject({
      method: 'POST',
      url: '/api/worlds/' + slug + '/villages/' + village + '/science',
      headers: { cookie: 'arbestra_session=' + token },
      payload: r,
    });
    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual(a);
  });
  it('keeps the first leased request ahead of the second, then admits exactly once', async () => {
    const first = request(),
      second = request(61);
    await send(first);
    await send(second);
    const claim = (await acquireExpedition(db))!;
    expect(claim.commandId).toBe(first.commandId);
    expect(await acquireExpedition(db)).toBeUndefined();
    const prepared = await prepare(claim);
    expect(prepared.result.kind).toBe('found');
    await finaliseExpedition(db, claim, prepared);
    await finaliseExpedition(db, claim, prepared);
    const receipt = (await readExpeditionReceipts(db, account, slug, village, [first.commandId]))[0]!;
    expect(receipt.status).toBe('admitted');
    expect(await db.selectFrom('scienceActivities').select('id').where('worldId', '=', world).execute()).toHaveLength(
      1,
    );
    const later = (await acquireExpedition(db))!;
    expect(later.commandId).toBe(second.commandId);
    await finaliseExpedition(db, later, await prepare(later));
    expect((await readExpeditionReceipts(db, account, slug, village, [second.commandId]))[0]).toMatchObject({
      status: 'rejected',
      code: 'CARTOGRAPHERS_UNAVAILABLE',
    });
  });
  it('uses the persisted visual orientation for each door instead of the default building turn', async () => {
    for (const turn of [0, 1, 2, 3]) {
      await db
        .updateTable('buildings')
        .set({
          quarterTurns: 0,
          visualLayout: { recipe: 'town-hall', version: 1, quarterTurns: turn, entranceFace: '-z', offset: [0, 0] },
        })
        .where('id', '=', hall)
        .execute();
      const context = await loadNavigationContext(db, world, new Set(), new Set()),
        door = context.data!.accesses.find((a) => a.buildingId === hall)!;
      const expected = [
        { cellX: 8, cellY: 6.875 },
        { cellX: 6.875, cellY: 8 },
        { cellX: 8, cellY: 9.125 },
        { cellX: 9.125, cellY: 8 },
      ][turn];
      expect(door.path.at(-1)).toEqual(expected);
    }
  });
  it('preserves the historical exemption for an occupied legacy target cell', async () => {
    const house = randomUUID();
    await db
      .insertInto('buildings')
      .values({
        id: house,
        worldId: world,
        villageId: village,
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
      .values({ worldId: world, buildingId: house, featureId: null, role: 'anchor', cellX: 12, cellY: 8 })
      .execute();
    try {
      await send(request(12));
      const claim = (await acquireExpedition(db))!,
        prepared = await prepare(claim);
      expect(prepared.result.kind).toBe('found');
      await finaliseExpedition(db, claim, prepared);
      expect((await readExpeditionReceipts(db, account, slug, village))[0]!.status).toBe('admitted');
    } finally {
      await db
        .deleteFrom('worldCellOccupancies')
        .where('worldId', '=', world)
        .where('buildingId', '=', house)
        .execute();
      await db.deleteFrom('buildings').where('worldId', '=', world).where('id', '=', house).execute();
    }
  });
  it('rejects a candidate from another world or with noncanonical vertices without creating a mission', async () => {
    await send(request());
    const claim = (await acquireExpedition(db))!,
      prepared = await prepare(claim);
    expect(prepared.result.kind).toBe('found');
    if (prepared.result.kind !== 'found') throw Error('Expected certified fixture path');
    await expect(
      finaliseExpedition(db, claim, { ...prepared, query: { ...prepared.query, worldId: randomUUID() } }),
    ).rejects.toThrow('Contexte de navigation incohérent');
    const path = prepared.result.path.map((p, i) => (i ? { ...p } : { cellX: 128, cellY: p.cellY }));
    await expect(finaliseExpedition(db, claim, { ...prepared, result: { ...prepared.result, path } })).rejects.toThrow(
      'Chemin de navigation incohérent',
    );
    expect(await db.selectFrom('scienceActivities').select('id').where('worldId', '=', world).execute()).toEqual([]);
    expect(
      await db
        .selectFrom('populationCohorts')
        .select(['activity', 'scienceActivityId'])
        .where('id', '=', cohort)
        .executeTakeFirstOrThrow(),
    ).toEqual({ activity: 'idle', scienceActivityId: null });
  });
  it('lets another village depart while the first village computation is held, with two CPU lanes', async () => {
    const other = randomUUID(),
      otherHall = randomUUID(),
      otherCohort = randomUUID();
    await db.transaction().execute(async (tx) => {
      await tx
        .insertInto('villages')
        .values({
          id: other,
          worldId: world,
          ownerAccountId: account,
          name: 'Other',
          anchorCellX: 100,
          anchorCellY: 100,
          economyActivatedAt: new Date(),
        })
        .execute();
      await tx
        .insertInto('buildings')
        .values({
          id: otherHall,
          worldId: world,
          villageId: other,
          buildingType: 'town-hall',
          level: 1,
          targetLevel: null,
          status: 'completed',
          constructionStartedAt: null,
          constructionCompletesAt: null,
          completedAt: new Date(),
        })
        .execute();
      await tx
        .insertInto('worldCellOccupancies')
        .values({ worldId: world, buildingId: otherHall, featureId: null, role: 'anchor', cellX: 100, cellY: 100 })
        .execute();
      await tx
        .insertInto('populationCohorts')
        .values({
          id: otherCohort,
          worldId: world,
          villageId: other,
          originVillageId: other,
          memberCount: 1,
          activity: 'idle',
          energy: 10,
          energyProgress: 0,
          energyUpdatedAt: new Date(),
          restingSince: null,
          foodUsedSinceRest: 0,
          harvestId: null,
          extractionId: null,
          scienceActivityId: null,
          processingLotId: null,
          cartographer: true,
        })
        .execute();
      await tx
        .insertInto('sciencePlaces')
        .values({
          worldId: world,
          accountId: account,
          cellX: 100,
          cellY: 100,
          terrainCode: 1,
          elevation: 100,
          observedAt: new Date(),
          surveyed: false,
          sourceActivityId: null,
        })
        .execute();
    });
    const real = new NavigationCompute(2);
    await real.start();
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>((r) => {
        enter = r;
      }),
      gate = new Promise<void>((r) => {
        release = r;
      });
    const executor = {
      get available() {
        return real.available;
      },
      close: () => real.close(),
      run: (load: Parameters<NavigationCompute['run']>[0]) =>
        real.run(async (known) => {
          const job = await load(known);
          if (job.query.goals.some((g) => g.kind === 'point' && g.cellX === 60)) {
            enter();
            await gate;
          }
          return job;
        }),
    };
    const coordinator = new ExpeditionCoordinator(db, executor),
      first = request(),
      second = { ...request(), target: { cellX: 112, cellY: 100 } };
    await send(first);
    await receiveExpedition(db, account, slug, other, second);
    const a = (await acquireExpedition(db))!,
      b = (await acquireExpedition(db))!;
    expect(a.villageId).toBe(village);
    expect(b.villageId).toBe(other);
    const held = coordinator.process(a);
    try {
      await Promise.race([
        entered,
        new Promise((_, reject) => setTimeout(() => reject(Error('first-village compute barrier')), 5000)),
      ]);
      await coordinator.process(b);
      expect((await readExpeditionReceipts(db, account, slug, other, [second.commandId]))[0]!.status).toBe('admitted');
      expect((await readExpeditionReceipts(db, account, slug, village, [first.commandId]))[0]!.status).toBe('pending');
    } finally {
      release();
      await held;
      await coordinator.close();
    }
    expect((await readExpeditionReceipts(db, account, slug, village, [first.commandId]))[0]!.status).toBe('admitted');
  });
  it('checks current workforce at admission without locking a village during CPU work', async () => {
    await send(request());
    const claim = (await acquireExpedition(db))!,
      prepared = await prepare(claim);
    await db.transaction().execute(async (tx) => {
      await sql`set local lock_timeout='500ms'`.execute(tx);
      await tx.selectFrom('villages').select('id').where('id', '=', village).forUpdate().execute();
      await tx
        .updateTable('populationCohorts')
        .set({
          activity: 'resting',
          energy: 0,
          energyProgress: 0,
          energyUpdatedAt: new Date(),
          restingSince: new Date(),
        })
        .where('id', '=', cohort)
        .execute();
    });
    await finaliseExpedition(db, claim, prepared);
    expect((await readExpeditionReceipts(db, account, slug, village))[0]).toMatchObject({
      status: 'rejected',
      code: 'CARTOGRAPHERS_UNAVAILABLE',
    });
  });
  it('discards a physically stale candidate but ignores economic-only changes', async () => {
    const revision = await navigationRevision(db, world);
    await db
      .updateTable('villageResources')
      .set({ amount: 1999 })
      .where('worldId', '=', world)
      .where('resourceCode', '=', 'wood')
      .execute();
    expect(await navigationRevision(db, world)).toBe(revision);
    await send(request());
    const claim = (await acquireExpedition(db))!,
      prepared = await prepare(claim);
    await db.updateTable('buildings').set({ quarterTurns: 1 }).where('id', '=', hall).execute();
    expect(await navigationRevision(db, world)).not.toBe(revision);
    await finaliseExpedition(db, claim, prepared);
    expect((await readExpeditionReceipts(db, account, slug, village))[0]!.status).toBe('pending');
    expect(await db.selectFrom('scienceActivities').select('id').where('worldId', '=', world).execute()).toHaveLength(
      0,
    );
    const next = (await acquireExpedition(db))!;
    expect(next.attempt).toBe(2);
    await finaliseExpedition(db, next, await prepare(next));
    expect((await readExpeditionReceipts(db, account, slug, village))[0]!.status).toBe('admitted');
  });
  it('rolls back observed activity and assignment on the exact injected failure', async () => {
    await send(request());
    const claim = (await acquireExpedition(db))!,
      prepared = await prepare(claim),
      injected = Error('after observed expedition assignment');
    const before = await db.selectFrom('populationCohorts').selectAll().where('worldId', '=', world).execute();
    await expect(
      finaliseExpedition(db, claim, prepared, async (tx, id) => {
        expect(
          await tx.selectFrom('scienceActivities').select('id').where('id', '=', id).executeTakeFirst(),
        ).toBeDefined();
        expect(
          (
            await tx
              .selectFrom('populationCohorts')
              .select('scienceActivityId')
              .where('id', '=', cohort)
              .executeTakeFirstOrThrow()
          ).scienceActivityId,
        ).toBe(id);
        throw injected;
      }),
    ).rejects.toBe(injected);
    expect(await db.selectFrom('populationCohorts').selectAll().where('worldId', '=', world).execute()).toEqual(before);
    expect(await db.selectFrom('scienceActivities').select('id').where('worldId', '=', world).execute()).toHaveLength(
      0,
    );
    expect((await readExpeditionReceipts(db, account, slug, village))[0]!.status).toBe('pending');
  });
  it('reclaims expired leases, rejects a late old attempt, and bounds expiry', async () => {
    await send(request());
    const old = (await acquireExpedition(db))!,
      prepared = await prepare(old);
    await db
      .updateTable('expeditionSubmissions')
      .set({ leaseUntil: new Date(Date.now() - 1000) })
      .where('worldId', '=', world)
      .execute();
    const current = (await acquireExpedition(db))!;
    expect(current.attemptToken).not.toBe(old.attemptToken);
    expect(await renewExpeditionLease(db, old)).toBe(false);
    expect(await renewExpeditionLease(db, current)).toBe(true);
    await finaliseExpedition(db, old, prepared);
    expect((await readExpeditionReceipts(db, account, slug, village))[0]!.status).toBe('pending');
    await db
      .updateTable('expeditionSubmissions')
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where('worldId', '=', world)
      .execute();
    await expireExpeditions(db);
    await finaliseExpedition(db, current, prepared);
    expect((await readExpeditionReceipts(db, account, slug, village))[0]).toMatchObject({
      status: 'failed',
      code: 'EXPEDITION_EXPIRED',
    });
  });
  it('enforces an atomic per-village queue limit', async () => {
    const outcomes = await Promise.allSettled(Array.from({ length: 6 }, () => send(request())));
    expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(4);
    for (const r of outcomes) if (r.status === 'rejected') expect(r.reason).toMatchObject({ statusCode: 429 });
  });

  it('lets another command take the village while the computation phase is suspended', async () => {
    await send(request());
    const claim = (await acquireExpedition(db))!;
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>((r) => {
        enter = r;
      }),
      gate = new Promise<void>((r) => {
        release = r;
      }),
      real = new NavigationCompute();
    const executor = {
      available: 1,
      close: () => real.close(),
      run: (load: Parameters<NavigationCompute['run']>[0]) =>
        real.run(async (known) => {
          const job = await load(known);
          enter();
          await gate;
          return job;
        }),
    };
    const coordinator = new ExpeditionCoordinator(db, executor);
    const flight = coordinator.process(claim);
    try {
      await Promise.race([
        entered,
        new Promise((_, reject) => setTimeout(() => reject(Error('compute barrier timeout')), 10000)),
      ]);
      await db.transaction().execute(async (tx) => {
        await sql`set local lock_timeout='500ms'`.execute(tx);
        await tx.selectFrom('villages').select('id').where('id', '=', village).forUpdate().execute();
        await tx
          .updateTable('populationCohorts')
          .set({
            activity: 'resting',
            energy: 0,
            energyProgress: 0,
            energyUpdatedAt: new Date(),
            restingSince: new Date(),
          })
          .where('id', '=', cohort)
          .execute();
      });
    } finally {
      release();
      await flight;
      await coordinator.close();
    }
    expect((await readExpeditionReceipts(db, account, slug, village))[0]).toMatchObject({
      status: 'rejected',
      code: 'CARTOGRAPHERS_UNAVAILABLE',
    });
  });
  describe('an order given while no cartographer is awake', () => {
    const receiptOf = async (r: ExpeditionIntent) =>
      (await readExpeditionReceipts(db, account, slug, village, [r.commandId]))[0]!;
    const asleep = (since = Date.now()) =>
      db
        .updateTable('populationCohorts')
        .set({
          activity: 'resting',
          energy: 0,
          energyProgress: 0,
          energyUpdatedAt: new Date(since),
          restingSince: new Date(since),
        })
        .where('id', '=', cohort)
        .execute();
    const order = (x?: number): ExpeditionIntent => ({ ...request(x), restOnTheWay: true });
    /** One turn of the coordinator for this village. */
    const turn = async () => {
      await resumeExpeditions(db);
      const claim = await acquireExpedition(db);
      if (claim) await finaliseExpedition(db, claim, await prepare(claim));
      return claim?.commandId;
    };
    const idleCohort = () =>
      db.transaction().execute(async (tx) => {
        const cohorts = await projectCohorts(tx, world, village, new Date());
        return { work: eligibleWorkers(cohorts, 1000).length, expedition: eligibleWorkers(cohorts, 0, true).length };
      });

    it('waits without expiring, then leaves with the first one awake, the oldest order first', async () => {
      await asleep();
      const first = order(),
        second = order(50);
      await send(first);
      await send(second);
      expect([await turn(), await turn()]).toEqual([first.commandId, second.commandId]);
      for (const r of [first, second]) expect(await receiptOf(r)).toMatchObject({ status: 'pending', waiting: true });
      await db
        .updateTable('expeditionSubmissions')
        .set({ expiresAt: new Date(0) })
        .where('worldId', '=', world)
        .execute();
      await expireExpeditions(db);
      expect(await turn()).toBeUndefined();
      expect(await receiptOf(first)).toMatchObject({ status: 'pending', waiting: true });
      // Awake: the task of the village's energy writes it, here the test does.
      await db
        .updateTable('populationCohorts')
        .set({ activity: 'idle', energy: 10, energyUpdatedAt: new Date(), restingSince: null, restBuildingId: null })
        .where('id', '=', cohort)
        .execute();
      // Kept for the expedition: a worksite does not take it in between.
      expect(await idleCohort()).toEqual({ work: 0, expedition: 1 });
      expect(await turn()).toBe(first.commandId);
      expect(await receiptOf(first)).toMatchObject({ status: 'admitted' });
      expect(await turn()).toBeUndefined();
      expect(await receiptOf(second)).toMatchObject({ status: 'pending', waiting: true });
    });
    it('does not resume on a sleeper the table still shows awake, and makes sure its waking is told', async () => {
      await db
        .updateTable('populationCohorts')
        .set({ energy: 0, energyProgress: 1, energyUpdatedAt: new Date(Date.now() - 60_000) })
        .where('id', '=', cohort)
        .execute();
      const r = order();
      await send(r);
      expect(await turn()).toBe(r.commandId);
      expect(await receiptOf(r)).toMatchObject({ status: 'pending', waiting: true });
      expect(await turn()).toBeUndefined();
      const wake = await db
        .selectFrom('scheduledTasks')
        .select('dueAt')
        .where('worldId', '=', world)
        .where('taskType', '=', 'population.energy')
        .where('completedAt', 'is', null)
        .execute();
      expect(wake.some((t) => t.dueAt.getTime() - Date.now() > 4 * 3_600_000)).toBe(true);
    });
    it('is withdrawn once, by its player only, and frees the cartographer', async () => {
      await asleep();
      const r = order();
      await send(r);
      await turn();
      const command = { action: 'cancel', commandId: r.commandId },
        ask = (payload: object) =>
          app.inject({
            method: 'POST',
            url: '/api/worlds/' + slug + '/villages/' + village + '/science',
            headers: { cookie: 'arbestra_session=' + token },
            payload,
          });
      expect((await ask({ ...command, commandId: randomUUID() })).statusCode).toBe(404);
      await expect(cancelExpedition(db, randomUUID(), slug, village, r.commandId)).rejects.toMatchObject({
        statusCode: 404,
      });
      const answer = await ask(command);
      expect(answer.statusCode).toBe(200);
      expect(answer.json()).toMatchObject({ status: 'rejected', code: 'EXPEDITION_CANCELLED' });
      expect((await ask(command)).json()).toEqual(answer.json());
      await db
        .updateTable('populationCohorts')
        .set({ activity: 'idle', energy: 10, energyUpdatedAt: new Date(), restingSince: null, restBuildingId: null })
        .where('id', '=', cohort)
        .execute();
      expect(await turn()).toBeUndefined();
      expect(await idleCohort()).toEqual({ work: 1, expedition: 1 });
    });
    it('withdrawn during its preparation, does not leave; already gone, it says so', async () => {
      const r = order();
      await send(r);
      const claim = (await acquireExpedition(db))!,
        prepared = await prepare(claim);
      await cancelExpedition(db, account, slug, village, r.commandId);
      await finaliseExpedition(db, claim, prepared);
      expect(await receiptOf(r)).toMatchObject({ status: 'rejected', code: 'EXPEDITION_CANCELLED' });
      const gone = order();
      await send(gone);
      await turn();
      expect(await cancelExpedition(db, account, slug, village, gone.commandId)).toMatchObject({ status: 'admitted' });
    });
  });
  it('excludes a physical writer until final admission commits, with observed PostgreSQL waiting', async () => {
    await send(request());
    const claim = (await acquireExpedition(db))!,
      prepared = await prepare(claim);
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>((r) => {
        enter = r;
      }),
      gate = new Promise<void>((r) => {
        release = r;
      });
    const finalising = finaliseExpedition(db, claim, prepared, async () => {
      enter();
      await gate;
    });
    await entered;
    let writerFinished = false;
    const writer = db.transaction().execute(async (tx) => {
      await sql`set local application_name='expedition-writer-proof'`.execute(tx);
      // A spatial writer of the source village's zone (docs/VERROUS-2026-11-04.md).
      const grid = await spatialGrid(tx, world);
      await lockSpatial(tx, grid, { exclusive: cellZones(grid, [{ cellX: 8, cellY: 8 }]) });
      writerFinished = true;
    });
    try {
      let observed = false;
      const deadline = Date.now() + 700;
      while (!observed && Date.now() < deadline) {
        const rows = await sql<{
          wait: string;
        }>`select wait_event_type as wait from pg_stat_activity where application_name='expedition-writer-proof'`.execute(
          db,
        );
        observed = rows.rows.some((r) => r.wait === 'Lock');
        if (!observed) await new Promise((r) => setTimeout(r, 10));
      }
      expect(observed).toBe(true);
      expect(writerFinished).toBe(false);
    } finally {
      release();
      await Promise.allSettled([finalising, writer]);
    }
    await finalising;
    await writer;
    expect(writerFinished).toBe(true);
    expect((await readExpeditionReceipts(db, account, slug, village))[0]!.status).toBe('admitted');
  });
  it('expires a pending expedition into a durable refusal without changing the navigation revision', async () => {
    const r = request();
    await send(r);
    expect((await readExpeditionReceipts(db, account, slug, village, [r.commandId]))[0]!.status).toBe('pending');
    const revision = await navigationRevision(db, world);
    await db
      .updateTable('expeditionSubmissions')
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where('worldId', '=', world)
      .execute();
    await expireExpeditions(db);
    expect((await readExpeditionReceipts(db, account, slug, village, [r.commandId]))[0]).toMatchObject({
      status: 'failed',
      code: 'EXPEDITION_EXPIRED',
    });
    expect(await navigationRevision(db, world)).toBe(revision);
  });
  it('recalls a fractional journey from its real position and reports only its travelled prefix', async () => {
    const path = [
      { cellX: 8, cellY: 7.584 },
      { cellX: 8, cellY: 7.125 },
      { cellX: 9, cellY: 7.125 },
      { cellX: 9, cellY: 7 },
      { cellX: 20, cellY: 7 },
    ];
    const id = await db
      .transaction()
      .execute(async (tx) =>
        scienceCommand(
          tx,
          await scienceEconomy(tx),
          { action: 'explore', target: { cellX: 20, cellY: 7 }, budgetSeconds: 120 },
          path,
        ),
      );
    expect(id).toBeTypeOf('string');
    const before = await db.selectFrom('scienceActivities').selectAll().where('id', '=', id!).executeTakeFirstOrThrow();
    expect(
      await db
        .selectFrom('sciencePlaces')
        .selectAll()
        .where('worldId', '=', world)
        .where('sourceActivityId', '=', id!)
        .execute(),
    ).toEqual([]);
    const recallAt = new Date(before.startedAt.getTime() + 5200);
    await db.transaction().execute(async (tx) => {
      const economy = await scienceEconomy(tx);
      await scienceCommand(tx, { ...economy, through: recallAt }, { action: 'recall', activityId: id! });
    });
    const recalled = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', id!)
      .executeTakeFirstOrThrow();
    const turn = recalled.pathCells[Math.floor(recalled.pathCells.length / 2)]!;
    expect(turn.cellX).toBeCloseTo(12.616);
    expect(turn.cellY).toBe(7);
    expect(recalled.completesAt.getTime() - recallAt.getTime()).toBe(5200);
    expect(recalled.surveyCells).toEqual([]);
    await db.transaction().execute(async (tx) => {
      const economy = await scienceEconomy(tx);
      await completeScienceAt(tx, { ...economy, through: recalled.completesAt }, id!, recalled.completesAt);
    });
    const report = await db
      .selectFrom('sciencePlaces')
      .selectAll()
      .where('worldId', '=', world)
      .where('sourceActivityId', '=', id!)
      .orderBy('cellX')
      .execute();
    expect(report.map((p) => [p.cellX, p.cellY]).sort()).toEqual(
      [
        [8, 8],
        [8, 7],
        [9, 7],
        [10, 7],
        [11, 7],
        [12, 7],
        [13, 7],
      ].sort(),
    );
    expect(report.every((p) => p.elevation === 100 && !p.surveyed)).toBe(true);
  });
  it.each([
    ['its engaged duration', false],
    ['the dates of a trip admitted before 083', true],
  ])('recalls on %s, not on roads laid after the admission (navigation T1)', async (_, legacy) => {
    const path = [
      { cellX: 8, cellY: 7.584 },
      { cellX: 8, cellY: 7.125 },
      { cellX: 9, cellY: 7.125 },
      { cellX: 9, cellY: 7 },
      { cellX: 20, cellY: 7 },
    ];
    const id = await db
      .transaction()
      .execute(async (tx) =>
        scienceCommand(
          tx,
          await scienceEconomy(tx),
          { action: 'explore', target: { cellX: 20, cellY: 7 }, budgetSeconds: 120 },
          path,
        ),
      );
    const before = await db.selectFrom('scienceActivities').selectAll().where('id', '=', id!).executeTakeFirstOrThrow();
    // No road at the admission: the one-way duration is the length, 12.584 cells.
    expect(before.transportMs).toBe(12_584);
    if (legacy) await db.updateTable('scienceActivities').set({ transportMs: null }).where('id', '=', id!).execute();
    const roads = Array.from({ length: 10 }, (_, i) => ({
      worldId: world,
      villageId: village,
      cellX: 10 + i,
      cellY: 7,
      surface: 'earth' as const,
      sidewalks: false,
    }));
    await db.insertInto('roadCells').values(roads).execute();
    try {
      const recallAt = new Date(before.startedAt.getTime() + 5200);
      await db.transaction().execute(async (tx) => {
        const economy = await scienceEconomy(tx);
        await scienceCommand(tx, { ...economy, through: recallAt }, { action: 'recall', activityId: id! });
      });
      const recalled = await db
        .selectFrom('scienceActivities')
        .selectAll()
        .where('id', '=', id!)
        .executeTakeFirstOrThrow();
      // The same turning point and return as without roads: the trip was engaged before them.
      const turn = recalled.pathCells[Math.floor(recalled.pathCells.length / 2)]!;
      expect(turn.cellX).toBeCloseTo(12.616);
      expect(recalled.completesAt.getTime() - recallAt.getTime()).toBe(5200);
      expect(recalled.transportMs).toBe(5200);
    } finally {
      await db.deleteFrom('roadCells').where('worldId', '=', world).execute();
    }
  });
  it('cuts a certified fractional path by mission budget without claiming the requested destination', async () => {
    const id = await db.transaction().execute(async (tx) =>
      scienceCommand(
        tx,
        await scienceEconomy(tx),
        { action: 'explore', target: { cellX: 20, cellY: 7 }, budgetSeconds: 76 },
        [
          { cellX: 8, cellY: 7.584 },
          { cellX: 8, cellY: 7.125 },
          { cellX: 9, cellY: 7.125 },
          { cellX: 9, cellY: 7 },
          { cellX: 20, cellY: 7 },
        ],
      ),
    );
    const activity = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', id!)
      .executeTakeFirstOrThrow();
    expect(activity.surveyCells).toEqual([{ cellX: 9, cellY: 7 }]);
    expect(activity.completesAt.getTime() - activity.startedAt.getTime()).toBeLessThanOrEqual(76000);
  });
  it('keeps a surveyed deposit route after another returned compressed journey crosses its cell', async () => {
    const destination = { cellX: 10, cellY: 8 };
    const first = await db
      .transaction()
      .execute(async (tx) =>
        scienceCommand(tx, await scienceEconomy(tx), { action: 'explore', target: destination, budgetSeconds: 120 }, [
          { cellX: 8, cellY: 8 },
          { cellX: 9, cellY: 8 },
          destination,
        ]),
      );
    const original = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', first!)
      .executeTakeFirstOrThrow();
    await db
      .transaction()
      .execute(async (tx) => completeScienceAt(tx, await scienceEconomy(tx), first!, original.completesAt));
    const before = await db.transaction().execute((tx) => recognizedDepositRoute(tx, world, village, destination));
    expect(before).not.toBeNull();
    const second = await db.transaction().execute(async (tx) =>
      scienceCommand(
        tx,
        {
          ...(await scienceEconomy(tx)),
          through: new Date(original.completesAt.getTime() + 1000),
        },
        { action: 'explore', target: { cellX: 12, cellY: 8 }, budgetSeconds: 120 },
        [
          { cellX: 8, cellY: 8 },
          { cellX: 9, cellY: 8 },
          { cellX: 12, cellY: 8 },
        ],
      ),
    );
    const following = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', second!)
      .executeTakeFirstOrThrow();
    await db
      .transaction()
      .execute(async (tx) => completeScienceAt(tx, await scienceEconomy(tx), second!, following.completesAt));
    const place = await db
      .selectFrom('sciencePlaces')
      .select(['surveyed', 'sourceActivityId'])
      .where('worldId', '=', world)
      .where('cellX', '=', 10)
      .where('cellY', '=', 8)
      .executeTakeFirstOrThrow();
    expect(place.surveyed).toBe(true);
    expect(place.sourceActivityId).toBe(first);
    const after = await db.transaction().execute((tx) => recognizedDepositRoute(tx, world, village, destination));
    expect(after).not.toBeNull();
  });
  it('keeps a surveyed deposit route after another returned fractional journey crosses its cell', async () => {
    const destination = { cellX: 10, cellY: 7 };
    const first = await db
      .transaction()
      .execute(async (tx) =>
        scienceCommand(tx, await scienceEconomy(tx), { action: 'explore', target: destination, budgetSeconds: 120 }, [
          { cellX: 8, cellY: 8 },
          { cellX: 8, cellY: 7 },
          { cellX: 9, cellY: 7 },
          destination,
        ]),
      );
    const original = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', first!)
      .executeTakeFirstOrThrow();
    await db
      .transaction()
      .execute(async (tx) => completeScienceAt(tx, await scienceEconomy(tx), first!, original.completesAt));
    const before = await db.transaction().execute((tx) => recognizedDepositRoute(tx, world, village, destination));
    expect(before).not.toBeNull();
    const second = await db.transaction().execute(async (tx) =>
      scienceCommand(
        tx,
        {
          ...(await scienceEconomy(tx)),
          through: new Date(original.completesAt.getTime() + 1000),
        },
        { action: 'explore', target: { cellX: 12, cellY: 8 }, budgetSeconds: 120 },
        [
          { cellX: 8, cellY: 8 },
          { cellX: 8, cellY: 7.125 },
          { cellX: 12, cellY: 7.125 },
          { cellX: 12, cellY: 8 },
        ],
      ),
    );
    const following = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', second!)
      .executeTakeFirstOrThrow();
    await db
      .transaction()
      .execute(async (tx) => completeScienceAt(tx, await scienceEconomy(tx), second!, following.completesAt));
    const place = await db
      .selectFrom('sciencePlaces')
      .select(['surveyed', 'sourceActivityId'])
      .where('worldId', '=', world)
      .where('cellX', '=', 10)
      .where('cellY', '=', 7)
      .executeTakeFirstOrThrow();
    expect(place.surveyed).toBe(true);
    expect(place.sourceActivityId).toBe(first);
    const after = await db.transaction().execute((tx) => recognizedDepositRoute(tx, world, village, destination));
    expect(after).not.toBeNull();
  });

  it('lets a building footprint cut the swept width of an engaged fine route (Tristan, 30 December)', async () => {
    const path = [
      { cellX: 8, cellY: 7 },
      { cellX: 9.5, cellY: 7 },
      { cellX: 9.5, cellY: 10 },
      { cellX: 10, cellY: 10 },
    ];
    const id = await db
      .transaction()
      .execute(async (tx) =>
        scienceCommand(
          tx,
          await scienceEconomy(tx),
          { action: 'explore', target: { cellX: 10, cellY: 10 }, budgetSeconds: 120 },
          path,
        ),
      );
    expect(id).toBeTypeOf('string');
    const segment = [
      { x: 9.5, y: 7 },
      { x: 9.5, y: 10 },
    ] as const;
    const field = {
      width: 128,
      height: 128,
      sample: (x: number, y: number) => ({
        elevation: 1,
        dry: true,
        blocked: Math.floor(x + 0.5) === 10 && Math.floor(y + 0.5) === 8,
      }),
    };
    expect(
      canWalkSpawnSegment({ ...field, sample: () => ({ elevation: 1, dry: true, blocked: false }) }, ...segment),
    ).toBe(true);
    expect(canWalkSpawnSegment(field, ...segment)).toBe(false);
    const outcome = await db.transaction().execute(async (tx) => {
      try {
        // As a spatial writer does: the cell's zones, exclusive (docs/VERROUS-2026-11-04.md).
        const grid = await spatialGrid(tx, world);
        await lockSpatial(tx, grid, { exclusive: cellZones(grid, [{ cellX: 10, cellY: 8 }], 2) });
        await assertNoInfrastructure(tx, world, [{ cellX: 10, cellY: 8 }], { widthCells: 128, heightCells: 128 });
        return 'allowed';
      } catch (error) {
        return (error as { code: string }).code;
      }
    });
    // The way of an expedition forbids no work: neither a road or a terrain edit, nor a building.
    expect(outcome).toBe('allowed');
    const resources = await db
      .selectFrom('villageResources')
      .selectAll()
      .where('worldId', '=', world)
      .orderBy('resourceCode')
      .execute();
    // The way no longer comes first: this village only lacks the price of the house.
    await expect(
      constructBuildingArea(
        db,
        account,
        slug,
        village,
        'dwelling',
        { cellX: 10, cellY: 8 },
        [{ cellX: 10, cellY: 8 }],
        null,
      ),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_RESOURCES' });
    expect(
      await db
        .selectFrom('worldCellOccupancies')
        .selectAll()
        .where('worldId', '=', world)
        .where('cellX', '=', 10)
        .where('cellY', '=', 8)
        .execute(),
    ).toEqual([]);
    expect(
      await db
        .selectFrom('villageResources')
        .selectAll()
        .where('worldId', '=', world)
        .orderBy('resourceCode')
        .execute(),
    ).toEqual(resources);
  });
  it('keeps the original return deadline if recall is submitted again while returning', async () => {
    const path = [
      { cellX: 8, cellY: 7.584 },
      { cellX: 8, cellY: 7.125 },
      { cellX: 9, cellY: 7.125 },
      { cellX: 9, cellY: 7 },
      { cellX: 20, cellY: 7 },
    ];
    const id = await db
      .transaction()
      .execute(async (tx) =>
        scienceCommand(
          tx,
          await scienceEconomy(tx),
          { action: 'explore', target: { cellX: 20, cellY: 7 }, budgetSeconds: 120 },
          path,
        ),
      );
    const original = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', id!)
      .executeTakeFirstOrThrow();
    const recall = async (offset: number) =>
      db.transaction().execute(async (tx) =>
        scienceCommand(
          tx,
          {
            ...(await scienceEconomy(tx)),
            through: new Date(original.startedAt.getTime() + offset),
          },
          { action: 'recall', activityId: id! },
        ),
      );
    await recall(5200);
    const first = await db.selectFrom('scienceActivities').selectAll().where('id', '=', id!).executeTakeFirstOrThrow();
    expect(first.completesAt.getTime() - original.startedAt.getTime()).toBe(10400);
    await recall(7000);
    const repeated = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', id!)
      .executeTakeFirstOrThrow();
    expect(repeated).toEqual(first);
  });

  it('bounds knowledge reads and combines the returned report into one terrain batch', async () => {
    const queries: string[] = [];
    const instrumented = db.withPlugin({
      transformQuery({ node }) {
        queries.push(JSON.stringify(node).replaceAll('_', '').toLowerCase());
        return node;
      },
      async transformResult({ result }) {
        return result;
      },
    });
    let readsAtDeparture = 0;
    const id = await instrumented.transaction().execute(async (tx) => {
      const economy = await scienceEconomy(tx);
      queries.length = 0;
      const activity = await scienceCommand(
        tx,
        economy,
        { action: 'explore', target: { cellX: 12, cellY: 8 }, budgetSeconds: 120 },
        [
          { cellX: 8, cellY: 8 },
          { cellX: 12, cellY: 8 },
        ],
      );
      readsAtDeparture = queries.filter(
        (q) => q.includes('"kind":"selectquerynode"') && q.includes('"name":"scienceplaces"'),
      ).length;
      return activity;
    });
    const activity = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', id!)
      .executeTakeFirstOrThrow();
    let terrainReads = 0,
      placeWrites = 0;
    await instrumented.transaction().execute(async (tx) => {
      const economy = await scienceEconomy(tx);
      queries.length = 0;
      await completeScienceAt(tx, economy, id!, activity.completesAt);
      terrainReads = queries.filter(
        (q) => q.includes('"kind":"selectquerynode"') && q.includes('"name":"worldchunks"'),
      ).length;
      placeWrites = queries.filter(
        (q) => q.startsWith('{"kind":"insertquerynode"') && q.includes('"name":"scienceplaces"'),
      ).length;
    });
    const places = await db
      .selectFrom('sciencePlaces')
      .select(['cellX', 'cellY', 'surveyed', 'sourceActivityId'])
      .where('worldId', '=', world)
      .orderBy('cellX')
      .execute();
    expect(places).toHaveLength(5);
    expect(places.filter((p) => p.surveyed)).toEqual([{ cellX: 12, cellY: 8, surveyed: true, sourceActivityId: id }]);
    console.info(JSON.stringify({ expeditionSql: { readsAtDeparture, terrainReads, placeWrites } }));
    expect({ readsAtDeparture, terrainReads, placeWrites }).toEqual({
      readsAtDeparture: 1,
      terrainReads: 1,
      placeWrites: 1,
    });
  });

  it('rejects an unknown survey target and refreshes provenance only after a new actual survey returns', async () => {
    const target = { cellX: 10, cellY: 8 },
      path = [{ cellX: 8, cellY: 8 }, { cellX: 9, cellY: 8 }, target];
    await expect(
      db
        .transaction()
        .execute(async (tx) =>
          scienceCommand(tx, await scienceEconomy(tx), { action: 'survey', target, budgetSeconds: 120 }, path),
        ),
    ).rejects.toMatchObject({ code: 'SURVEY_UNKNOWN_TARGET' });
    const first = await db
      .transaction()
      .execute(async (tx) =>
        scienceCommand(tx, await scienceEconomy(tx), { action: 'explore', target, budgetSeconds: 120 }, path),
      );
    const original = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', first!)
      .executeTakeFirstOrThrow();
    await db
      .transaction()
      .execute(async (tx) => completeScienceAt(tx, await scienceEconomy(tx), first!, original.completesAt));
    const next = await db.transaction().execute(async (tx) =>
      scienceCommand(
        tx,
        {
          ...(await scienceEconomy(tx)),
          through: new Date(original.completesAt.getTime() + 1000),
        },
        { action: 'survey', target, budgetSeconds: 120 },
        path,
      ),
    );
    const readPlace = () =>
      db
        .selectFrom('sciencePlaces')
        .select(['surveyed', 'sourceActivityId', 'observedAt'])
        .where('worldId', '=', world)
        .where('cellX', '=', 10)
        .where('cellY', '=', 8)
        .executeTakeFirstOrThrow();
    expect((await readPlace()).sourceActivityId).toBe(first);
    const activity = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', next!)
      .executeTakeFirstOrThrow();
    await db
      .transaction()
      .execute(async (tx) => completeScienceAt(tx, await scienceEconomy(tx), next!, activity.completesAt));
    expect(await readPlace()).toEqual({ surveyed: true, sourceActivityId: next, observedAt: activity.completesAt });
    expect(await db.transaction().execute((tx) => recognizedDepositRoute(tx, world, village, target))).not.toBeNull();
  });
  it('keeps a natural return intact when recalled after its survey', async () => {
    const path = [
      { cellX: 8, cellY: 8 },
      { cellX: 10, cellY: 8 },
    ];
    const id = await db
      .transaction()
      .execute(async (tx) =>
        scienceCommand(
          tx,
          await scienceEconomy(tx),
          { action: 'explore', target: { cellX: 10, cellY: 8 }, budgetSeconds: 120 },
          path,
        ),
      );
    const original = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('id', '=', id!)
      .executeTakeFirstOrThrow();
    await db.transaction().execute(async (tx) =>
      scienceCommand(
        tx,
        {
          ...(await scienceEconomy(tx)),
          through: new Date(original.completesAt.getTime() - 1000),
        },
        { action: 'recall', activityId: id! },
      ),
    );
    expect(
      await db.selectFrom('scienceActivities').selectAll().where('id', '=', id!).executeTakeFirstOrThrow(),
    ).toEqual(original);
  });

  /** Plots of one garden all around the hall, two cells away: its door stays free. */
  async function gardenRing(status: 'completed' | 'under-construction') {
    const garden = randomUUID(),
      working = status === 'under-construction';
    await db
      .insertInto('buildings')
      .values({
        id: garden,
        worldId: world,
        villageId: village,
        buildingType: 'garden',
        level: 1,
        targetLevel: null,
        status,
        constructionStartedAt: working ? new Date() : null,
        constructionCompletesAt: working ? new Date(Date.now() + 3_600_000) : null,
        completedAt: working ? null : new Date(),
      })
      .execute();
    const side = [-2, -1, 0, 1, 2],
      cells = side
        .flatMap((y) => side.map((x) => ({ x, y })))
        .filter(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) === 2)
        .map(({ x, y }) => ({ x: 8 + x, y: 8 + y }));
    await db
      .insertInto('worldCellOccupancies')
      .values(
        cells.map((c, i) => ({
          worldId: world,
          buildingId: garden,
          featureId: null,
          role: i ? ('extension' as const) : ('anchor' as const),
          cellX: c.x,
          cellY: c.y,
        })),
      )
      .execute();
    return {
      garden,
      remove: async () => {
        await db.deleteFrom('worldCellOccupancies').where('buildingId', '=', garden).execute();
        await db.deleteFrom('buildings').where('id', '=', garden).execute();
      },
    };
  }
  /** One expedition through the real coordinator; its receipt. */
  async function depart(r: ExpeditionIntent) {
    await send(r);
    const coordinator = new ExpeditionCoordinator(db, {
      get available() {
        return compute.available;
      },
      run: (load, options) => compute.run(load, options),
      close: async () => {},
    });
    try {
      await coordinator.process((await acquireExpedition(db))!);
    } finally {
      await coordinator.close();
    }
    return (await readExpeditionReceipts(db, account, slug, village, [r.commandId]))[0]!;
  }
  it('leaves in diagonal (decision 31), turns back at its true distance and keeps its deposit reachable', async () => {
    const target = { cellX: 20, cellY: 18 },
      receipt = await depart({ ...request(), target });
    expect(receipt.status).toBe('admitted');
    const activity = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('worldId', '=', world)
      .where('status', '=', 'in-progress')
      .executeTakeFirstOrThrow();
    const outward = activity.pathCells.slice(0, (activity.pathCells.length + 1) / 2),
      lengths = outward.slice(1).map((p, i) => Math.hypot(p.cellX - outward[i]!.cellX, p.cellY - outward[i]!.cellY)),
      length = lengths.reduce((n, l) => n + l, 0);
    expect(outward.at(-1)).toEqual(target);
    expect(lengths.filter((l) => Math.abs(l - Math.SQRT2) < 1e-9).length).toBeGreaterThan(8);
    expect(activity.transportMs).toBe(Math.round(length * 1000));
    // Recalled after 9 s: it stands 9 cells along its way, wherever the diagonals are.
    const recallAt = new Date(activity.startedAt.getTime() + 9000);
    await db.transaction().execute(async (tx) => {
      const economy = await scienceEconomy(tx);
      await scienceCommand(tx, { ...economy, through: recallAt }, { action: 'recall', activityId: activity.id });
    });
    const recalled = await db
        .selectFrom('scienceActivities')
        .select(['pathCells', 'transportMs'])
        .where('id', '=', activity.id)
        .executeTakeFirstOrThrow(),
      walked = recalled.pathCells.slice(0, (recalled.pathCells.length + 1) / 2);
    expect(
      walked.slice(1).reduce((n, p, i) => n + Math.hypot(p.cellX - walked[i]!.cellX, p.cellY - walked[i]!.cellY), 0),
    ).toBeCloseTo(9);
    expect(recalled.transportMs).toBe(9000);
  });
  it('recognizes the diagonal way of a returned expedition as an access to its deposit', async () => {
    const target = { cellX: 14, cellY: 15 };
    expect((await depart({ ...request(), target })).status).toBe('admitted');
    const activity = await db
      .selectFrom('scienceActivities')
      .selectAll()
      .where('worldId', '=', world)
      .where('status', '=', 'in-progress')
      .executeTakeFirstOrThrow();
    await db
      .transaction()
      .execute(async (tx) => completeScienceAt(tx, await scienceEconomy(tx), activity.id, activity.completesAt));
    const route = await db.transaction().execute((tx) => recognizedDepositRoute(tx, world, village, target));
    expect(route?.at(-1)).toEqual(target);
  });
  it('leaves through its own gardens, but not through one being laid out, and sees the end of the work', async () => {
    const ring = await gardenRing('under-construction');
    try {
      const refused = await depart(request());
      expect(refused).toMatchObject({
        status: 'rejected',
        code: 'DESTINATION_UNREACHABLE',
        message: 'Aucun chemin praticable ne mène à ce lieu.',
      });
      // The end of the work marks no navigation change: the context itself must differ.
      const revision = await navigationRevision(db, world);
      await db
        .updateTable('buildings')
        .set({
          status: 'completed',
          constructionStartedAt: null,
          constructionCompletesAt: null,
          completedAt: new Date(),
        })
        .where('id', '=', ring.garden)
        .execute();
      expect(await navigationRevision(db, world)).toBe(revision);
      expect((await depart(request())).status).toBe('admitted');
    } finally {
      await ring.remove();
    }
  });
  it('keeps a found route when the world changes elsewhere, and discards it when its own ground does', async () => {
    const house = randomUUID();
    await db
      .insertInto('buildings')
      .values({
        id: house,
        worldId: world,
        villageId: village,
        buildingType: 'dwelling',
        level: 1,
        targetLevel: null,
        status: 'completed',
        constructionStartedAt: null,
        constructionCompletesAt: null,
        completedAt: new Date(),
      })
      .execute();
    const certified = async (claim: NonNullable<Awaited<ReturnType<typeof acquireExpedition>>>) => {
      const manifest = await navigationVersions(db, world),
        prepared = await prepare(claim);
      if (prepared.result.kind !== 'found') throw Error('Expected a route');
      return {
        ...prepared,
        certificate: {
          namespace: manifest.namespace,
          dependencies: routeDependencies(manifest, prepared.result.path),
        },
      };
    };
    const occupy = (cellX: number, cellY: number) =>
      db
        .insertInto('worldCellOccupancies')
        .values({ worldId: world, buildingId: house, featureId: null, role: 'anchor', cellX, cellY })
        .execute();
    try {
      for (const [cellX, cellY, status] of [
        [90, 40, 'admitted'],
        [20, 12, 'pending'],
      ] as const) {
        const r = request(24);
        await send(r);
        const claim = (await acquireExpedition(db))!,
          prepared = await certified(claim),
          revision = await navigationRevision(db, world);
        await occupy(cellX, cellY);
        expect(await navigationRevision(db, world)).not.toBe(revision);
        await finaliseExpedition(db, claim, prepared);
        expect((await readExpeditionReceipts(db, account, slug, village, [r.commandId]))[0]!.status).toBe(status);
        await db.deleteFrom('worldCellOccupancies').where('buildingId', '=', house).execute();
        await db
          .updateTable('populationCohorts')
          .set({ activity: 'idle', scienceActivityId: null })
          .where('worldId', '=', world)
          .execute();
        await db.deleteFrom('scienceActivities').where('worldId', '=', world).execute();
      }
    } finally {
      await db.deleteFrom('worldCellOccupancies').where('buildingId', '=', house).execute();
      await db.deleteFrom('buildings').where('id', '=', house).execute();
    }
  });
  it('goes to the nearest free cell when the place touched holds a building, across the edge of the world', async () => {
    const house = randomUUID();
    await db
      .insertInto('buildings')
      .values({
        id: house,
        worldId: world,
        villageId: village,
        buildingType: 'dwelling',
        level: 1,
        targetLevel: null,
        status: 'completed',
        constructionStartedAt: null,
        constructionCompletesAt: null,
        completedAt: new Date(),
      })
      .execute();
    try {
      // A row of three on the edge: the cells above and below its middle are the nearest.
      await db
        .insertInto('worldCellOccupancies')
        .values(
          [127, 0, 1].map((cellX, i) => ({
            worldId: world,
            buildingId: house,
            featureId: null,
            role: i ? ('extension' as const) : ('anchor' as const),
            cellX,
            cellY: 20,
          })),
        )
        .execute();
      const target = { cellX: 0, cellY: 20 };
      expect(await explorationGoals(db, world, target)).toEqual([
        { cellX: 0, cellY: 19 },
        { cellX: 0, cellY: 21 },
      ]);
      expect(await explorationGoals(db, world, { cellX: 1, cellY: 20 })).toHaveLength(3);
      expect(await explorationGoals(db, world, { cellX: 5, cellY: 20 })).toEqual([{ cellX: 5, cellY: 20 }]);
      const receipt = await depart({ ...request(), target });
      expect(receipt).toMatchObject({
        status: 'admitted',
        requestedTarget: target,
        effectiveTarget: { cellX: 0, cellY: 19 },
        besideTarget: true,
      });
    } finally {
      await db.deleteFrom('worldCellOccupancies').where('buildingId', '=', house).execute();
      await db.deleteFrom('buildings').where('id', '=', house).execute();
    }
  });
  it('sleeps on one look while nothing is pending, and leaves as soon as an expedition rings', async () => {
    let statements = 0;
    const counted = db.withPlugin({
        transformQuery: ({ node }) => {
          statements++;
          return node;
        },
        transformResult: async ({ result }) => result,
      }),
      hub = new SyncV2Wakeups(url),
      errors: unknown[] = [];
    await hub.start();
    expect(hub.observation.connected).toBe(true);
    const coordinator = new ExpeditionCoordinator(
      counted,
      {
        get available() {
          return compute.available;
        },
        run: (load, options) => compute.run(load, options),
        close: async () => {},
      },
      (error) => errors.push(error),
      hub.bell(EXPEDITIONS_CHANNEL),
    );
    try {
      coordinator.start();
      // Four looks per second would send dozens of statements.
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      expect(statements).toBe(1);
      const r = request(),
        sent = Date.now();
      await send(r);
      let status = 'pending';
      while (status === 'pending' && Date.now() - sent < 4_000) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        status = (await readExpeditionReceipts(db, account, slug, village, [r.commandId]))[0]!.status;
      }
      // Before the 5 s safety look: only the signal can have woken it.
      expect(status).toBe('admitted');
      expect(errors).toEqual([]);
    } finally {
      await coordinator.close();
      await hub.close();
    }
  });
  it('runs the warm real coordinator and returns the committed receipt', async () => {
    const r = request();
    await send(r);
    const claim = (await acquireExpedition(db))!;
    await prepare(claim);
    const coordinator = new ExpeditionCoordinator(db, compute);
    try {
      await coordinator.process(claim);
    } finally {
      await coordinator.close();
    }
    expect((await readExpeditionReceipts(db, account, slug, village, [r.commandId]))[0]!.status).toBe('admitted');
  });
});

import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  applySyncV2Batch,
  visibleSyncV2Scope,
  type RoadAccessoriesConfirmationV2,
  type RoadAccessoryKind,
} from '@arbestra/contracts';
import { createDatabase } from '../../database/connection.js';
import { testDatabaseUrl } from '../../database/test-environment.js';
import { migrateToLatest } from '../../database/migrate.js';
import { buildApp } from '../../app.js';
import { hashSessionToken } from '../../security/sessions.js';
import { captureSyncV2 } from './sync-v2-capture.js';
import { roadAccessoriesCommandV2, roadAccessoriesTestHooks } from './road-accessories.js';
import { moveRoadAnchors } from '../../database/migrations/098_road_accessories_edges.js';
import { roadCellsCommandV2, roadCellsTestHooks } from './road-cells.js';
import { readNavigationInfrastructure } from './infrastructure.js';

const url = testDatabaseUrl(),
  target = new URL(url);
if (target.hostname !== '127.0.0.1' || !/^\/arbestra(_\d+)?_test$/.test(target.pathname))
  throw Error('Unexpected road accessories test database');
const db = createDatabase(url);
const ids = {
    world: randomUUID(),
    village: randomUUID(),
    account: randomUUID(),
    neighbour: randomUUID(),
    neighbourAccount: randomUUID(),
  },
  slug = 'road-accessories-' + ids.world,
  token = randomUUID();
const root = `/api/worlds/${slug}/villages/${ids.village}`;
let app: FastifyInstance;

async function settle(villageId: string, anchorCellX: number, anchorCellY: number, accountId: string) {
  const now = new Date();
  await db.transaction().execute(async (tx) => {
    await tx
      .insertInto('worldMemberships')
      .values({ worldId: ids.world, accountId, playerName: accountId.slice(0, 8) })
      .execute();
    await tx
      .insertInto('villages')
      .values({
        id: villageId,
        worldId: ids.world,
        ownerAccountId: accountId,
        name: 'Anchors ' + villageId.slice(0, 4),
        anchorCellX,
        anchorCellY,
        economyActivatedAt: now,
      })
      .execute();
    const hall = await tx
      .insertInto('buildings')
      .values({
        worldId: ids.world,
        villageId,
        buildingType: 'town-hall',
        level: 1,
        status: 'completed',
        completedAt: now,
        constructionStartedAt: null,
        constructionCompletesAt: null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await tx
      .insertInto('worldCellOccupancies')
      .values({
        worldId: ids.world,
        cellX: anchorCellX,
        cellY: anchorCellY,
        buildingId: hall.id,
        featureId: null,
        role: 'anchor',
      })
      .execute();
    for (const resourceCode of ['wood', 'stone', 'timber', 'cut-stone', 'carrot'])
      await tx
        .insertInto('villageResources')
        .values({ worldId: ids.world, villageId, resourceCode, amount: 2000 })
        .onConflict((c) => c.columns(['worldId', 'villageId', 'resourceCode']).doUpdateSet({ amount: 2000 }))
        .execute();
    await tx
      .insertInto('villageResourceFlows')
      .values({
        worldId: ids.world,
        villageId,
        resourceCode: 'wood',
        baseRatePerHour: 0,
        remainder: 0,
        productionUpdatedAt: now,
      })
      .execute();
  });
}

beforeAll(async () => {
  await migrateToLatest(url);
  const now = new Date();
  for (const account of [ids.account, ids.neighbourAccount])
    await db
      .insertInto('accounts')
      .values({ id: account, email: account + '@anchors.test', passwordHash: 'fixture' })
      .execute();
  await db
    .insertInto('sessions')
    .values({ accountId: ids.account, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 3600000) })
    .execute();
  await db
    .insertInto('worlds')
    .values({
      id: ids.world,
      slug,
      name: 'Road accessories',
      topology: 'torus',
      widthCells: 128,
      heightCells: 128,
      chunkSize: 32,
      seed: 1,
      generationVersion: 1,
      generationStatus: 'ready',
      generatedAt: now,
      isOpen: false,
    })
    .execute();
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++)
      await db
        .insertInto('worldChunks')
        .values({
          worldId: ids.world,
          chunkX: x,
          chunkY: y,
          generationVersion: 1,
          terrainCodes: Array(1024).fill(1),
          elevations: Array(1024).fill(1),
        })
        .execute();
  await settle(ids.village, 64, 64, ids.account);
  await settle(ids.neighbour, 72, 64, ids.neighbourAccount);
  app = await buildApp(
    {
      databaseUrl: url,
      host: '127.0.0.1',
      port: 0,
      isProduction: false,
      cookieName: 'session',
      sessionTtlDays: 30,
      scheduledTaskPollIntervalMs: 60000,
      expeditionWorkerEnabled: false,
      constructionDurationOverrideMs: null,
    },
    db,
  );
}, 120000);
afterEach(() => {
  delete roadAccessoriesTestHooks.afterWrites;
  delete roadAccessoriesTestHooks.afterLock;
  delete roadCellsTestHooks.afterWrites;
});
afterAll(async () => {
  await app?.close();
  await db.deleteFrom('worlds').where('id', '=', ids.world).execute();
  await db.deleteFrom('accounts').where('id', 'in', [ids.account, ids.neighbourAccount]).execute();
  await db.destroy();
}, 30000);

const headers = { 'x-arbestra-protocol': '2', 'x-arbestra-generation': '4' };
const post = (path: string, payload: object) =>
  app.inject({ method: 'POST', url: root + path, cookies: { session: token }, headers, payload });
const cell = (cellX: number, cellY: number) => ({ cellX, cellY });
const quarter = (quarterX: number, quarterY: number) => ({ quarterX, quarterY });
const at = (quarterX: number, quarterY: number, quarterTurns = 0) => ({ quarterX, quarterY, quarterTurns });
const roads = async (villageId: string, accountId: string, action: 'place' | 'remove', cells: object[]) =>
  roadCellsCommandV2(
    db,
    accountId,
    slug,
    villageId,
    action === 'place'
      ? {
          commandId: randomUUID(),
          action,
          cells: cells as Array<{ cellX: number; cellY: number }>,
          style: { surface: 'earth', sidewalks: false },
          expectedQuote: { stone: 0 },
        }
      : { commandId: randomUUID(), action, cells: cells as Array<{ cellX: number; cellY: number }> },
    4,
  );
const resource = async (code: 'stone' | 'wood' | 'timber' | 'cut-stone', villageId = ids.village) =>
  Number(
    (
      await db
        .selectFrom('villageResources')
        .select('amount')
        .where('worldId', '=', ids.world)
        .where('villageId', '=', villageId)
        .where('resourceCode', '=', code)
        .executeTakeFirstOrThrow()
    ).amount,
  );
const accessories = async () =>
  (
    await db
      .selectFrom('roadAccessories')
      .select(['quarterX', 'quarterY', 'accessory', 'quarterTurns'])
      .where('worldId', '=', ids.world)
      .orderBy('quarterX')
      .orderBy('quarterY')
      .execute()
  ).map((a) => [a.accessory, a.quarterX, a.quarterY, a.quarterTurns]);
const streams = async () =>
  (
    await sql<{ kind: string; key: string; revision: string }>`select stream_kind as kind,scope_key as key,
      revision::text from game_sync_streams where world_id=${ids.world} order by stream_kind,scope_key`.execute(db)
  ).rows;
/** Everything a refused gesture must leave untouched. */
const state = async () => ({
  accessories: await accessories(),
  stone: await resource('stone'),
  wood: await resource('wood'),
  timber: await resource('timber'),
  cutStone: await resource('cut-stone'),
  receipts: (
    await db.selectFrom('roadAccessoryReceipts').select('commandId').where('worldId', '=', ids.world).execute()
  ).length,
  streams: await streams(),
});
const navigationEquipment = async () =>
  (
    await readNavigationInfrastructure(db, {
      worldId: ids.world,
      villageId: ids.village,
      anchorCellX: 64,
      anchorCellY: 64,
      widthCells: 128,
      heightCells: 128,
    })
  ).equipment
    .filter((e) => e.id.startsWith('accessory:'))
    .map((e) => [e.id, e.x, e.y]);
const lastJournal = async () =>
  (
    await sql<{ changes: Array<{ component: string; key: string }> }>`select changes from game_sync_changes
      where world_id=${ids.world} and stream_kind='village' and scope_key=${ids.village}
      order by revision desc limit 1`.execute(db)
  ).rows[0]!.changes.filter((c) => c.component === 'roadAccessories')
    .map((c) => c.key)
    .sort();
async function v2Base() {
  const initial = await captureSyncV2(db, ids.account, slug, ids.village, {
    protocol: 2,
    generation: 4,
    scopes: [],
    cursors: [],
  });
  const base = applySyncV2Batch(
    {
      worldId: ids.world,
      villageId: ids.village,
      generation: 4,
      scopes: new Map(),
      subscribedScopes: new Set(initial.groups.map((group) => `${group.stream.kind}:${group.stream.key}`)),
    },
    initial,
  );
  if (base.kind !== 'applied') throw Error('Expected an applied bootstrap');
  return { initial, state: base.state };
}

const place = (accessory: RoadAccessoryKind, places: ReturnType<typeof at>[], stone: number, wood: number) => ({
  commandId: randomUUID(),
  action: 'place' as const,
  accessory,
  places,
  expectedQuote: { stone, wood },
});
const command = async (payload: object) => {
  const response = await post('/road-accessories', payload);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<RoadAccessoriesConfirmationV2>();
};
/** A refused gesture answers `code` and writes nothing. */
const refused = async (payload: object, code: string, status = 409) => {
  const before = await state(),
    response = await post('/road-accessories', payload);
  expect([response.statusCode, response.json().code ?? response.json().error?.code], response.body).toEqual([
    status,
    code,
  ]);
  expect(await state(), code).toEqual(before);
};

it('places, replays, moves for free and removes, with V2 effects, snapshot and navigation', async () => {
  // A straight road: its grass is the rows 320 and 323, and the two ends (240 and 251).
  await roads(ids.village, ids.account, 'place', [cell(60, 80), cell(61, 80), cell(62, 80)]);
  expect(await navigationEquipment()).toEqual([]);
  const { state: base } = await v2Base(),
    // (244, 321) is on the road.
    gesture = place('bush-cube', [at(242, 320), at(243, 320), at(244, 321)], 0, 3),
    confirmation = await command(gesture);
  // The skipped place is not paid.
  expect(confirmation.result).toEqual({
    placed: 2,
    moved: 0,
    removed: 0,
    unchanged: 0,
    stone: 0,
    wood: 2,
    skipped: [{ ...quarter(244, 321), code: 'PLACE_MISSING' }],
  });
  expect([await resource('stone'), await resource('wood')]).toEqual([2000, 1998]);
  const applied = applySyncV2Batch(base, confirmation.effects),
    visible = visibleSyncV2Scope(applied.state.scopes.get(`village:${ids.village}`)!);
  expect(applied.kind).toBe('applied');
  expect(visible.get('roadAccessories:242,320')).toEqual({
    id: '242,320',
    quarterX: 242,
    quarterY: 320,
    accessory: 'bush-cube',
    quarterTurns: 0,
    revision: 1,
  });
  expect(visible.get('resources:wood')).toMatchObject({ amount: 1998 });
  expect(await lastJournal()).toEqual(['242,320', '243,320']);
  const { initial, state: placed } = await v2Base();
  expect(
    initial.groups
      .find((g) => g.stream.kind === 'village')!
      .changes.find((c) => c.component === 'roadAccessories')!
      .upsert.map((a) => (a as { id: string }).id),
  ).toEqual(['242,320', '243,320']);
  expect(await navigationEquipment()).toEqual([
    ['accessory:242:320', 2 * 242 - 3, 2 * 320 - 3],
    ['accessory:243:320', 2 * 243 - 3, 2 * 320 - 3],
  ]);

  // Exact replay: original result and instant, no effects, nothing written.
  const before = await state();
  expect(await command(gesture)).toEqual({ ...confirmation, effects: undefined });
  expect(await state()).toEqual(before);
  await refused({ ...gesture, places: [at(245, 320)] }, 'COMMAND_REUSED');

  // The hedge is moved, then its corner rounded: both free. A hedge never becomes a bench.
  const move = (from: ReturnType<typeof quarter>, accessory: RoadAccessoryKind, to: ReturnType<typeof at>) => ({
    commandId: randomUUID(),
    action: 'move',
    from,
    accessory,
    to,
  });
  const moved = await command(move(quarter(243, 320), 'bush-cube', at(240, 320)));
  expect(moved.result).toEqual({ placed: 0, moved: 1, removed: 0, unchanged: 0, stone: 0, wood: 0 });
  const afterMove = visibleSyncV2Scope(
    applySyncV2Batch(placed, moved.effects).state.scopes.get(`village:${ids.village}`)!,
  );
  expect([afterMove.has('roadAccessories:243,320'), afterMove.has('roadAccessories:240,320')]).toEqual([false, true]);
  await command(move(quarter(240, 320), 'bush-quarter', at(240, 320, 1)));
  expect(await accessories()).toEqual([
    ['bush-quarter', 240, 320, 1],
    ['bush-cube', 242, 320, 0],
  ]);
  expect(await resource('wood')).toBe(1998);
  await refused(move(quarter(240, 320), 'bench', at(240, 321)), 'ACCESSORY_CHANGED');
  await refused(move(quarter(250, 320), 'bush-cube', at(245, 320)), 'ACCESSORY_MISSING');
  await refused(move(quarter(240, 320), 'bush-quarter', at(242, 320)), 'PLACE_OCCUPIED');
  expect((await command(move(quarter(240, 320), 'bush-quarter', at(240, 320, 1)))).result).toMatchObject({
    moved: 0,
    unchanged: 1,
  });

  // Removed without refund; an empty quarter is unchanged.
  const gone = await command({
    commandId: randomUUID(),
    action: 'remove',
    quarters: [quarter(240, 320), quarter(242, 320), quarter(243, 320)],
  });
  expect(gone.result).toMatchObject({ removed: 2, unchanged: 1 });
  expect(await accessories()).toEqual([]);
  expect(await resource('wood')).toBe(1998);
}, 60000);

it('lays a bench on two quarters, facing the road or its back to it, never across', async () => {
  const benches = place('bench', [at(245, 320, 1), at(247, 320, 3)], 0, 0),
    price = { stone: 0, wood: 0, timber: 4, 'cut-stone': 2 };
  // The worked materials count in what the player agreed to.
  await refused(benches, 'QUOTE_CHANGED');
  await refused({ ...benches, expectedQuote: { ...price, timber: 3 } }, 'QUOTE_CHANGED');
  const before = await state(),
    gesture = { ...benches, expectedQuote: price },
    confirmation = await command(gesture);
  expect(confirmation.result).toEqual({ placed: 2, moved: 0, removed: 0, unchanged: 0, ...price });
  const paid = await state();
  expect([paid.stone, paid.wood, paid.timber, paid.cutStone]).toEqual([
    before.stone,
    before.wood,
    before.timber - 4,
    before.cutStone - 2,
  ]);
  const touched = confirmation
    .effects!.groups.flatMap((g) => g.changes)
    .flatMap((c) => (c.component === 'resources' ? c.upsert : []));
  expect(JSON.stringify(touched)).toContain('cut-stone');
  // Replayed, it is not paid again.
  await command(gesture);
  expect(await state()).toEqual(paid);
  expect((await navigationEquipment()).slice(0, 3)).toEqual([
    ['accessory:245:320', 487, 637],
    ['accessory:245:320:1', 488, 637],
    ['accessory:245:320:2', 489, 637],
  ]);
  await refused(place('bench', [at(249, 320, 0)], 0, 3), 'PLACE_MISSING');
  // Its second quarter counts, to occupy and to remove.
  await refused(place('bush-round', [at(246, 320)], 0, 1), 'PLACE_OCCUPIED');
  // It turns where it stands.
  await command({
    commandId: randomUUID(),
    action: 'move',
    from: quarter(246, 320),
    accessory: 'bench',
    to: at(245, 320, 3),
  });
  await command({ commandId: randomUUID(), action: 'remove', quarters: [quarter(248, 320)] });
  expect(await accessories()).toEqual([['bench', 245, 320, 3]]);
}, 60000);

it('leaves with its place: the road goes through it, or is removed', async () => {
  await command(place('planter-high', [at(249, 320), at(250, 323)], 8, 0));
  // A road comes down on (61, 80): the bench (245..246) is on it, the planters are not.
  const added = await roads(ids.village, ids.account, 'place', [cell(61, 79)]);
  expect(added.result.placed).toBe(1);
  expect(await accessories()).toEqual([
    ['planter-high', 249, 320, 0],
    ['planter-high', 250, 323, 0],
  ]);
  expect(await lastJournal()).toEqual(['245,320']);
  await roads(ids.village, ids.account, 'remove', [cell(60, 80), cell(61, 80), cell(62, 80), cell(61, 79)]);
  expect(await accessories()).toEqual([]);
}, 60000);

it('keeps doors clear and refuses to wall a building in', async () => {
  // A road all around the town hall (64, 64), whose door looks up (-y).
  const ring = [63, 64, 65]
    .flatMap((y) => [63, 64, 65].map((x) => cell(x, y)))
    .filter((c) => c.cellX !== 64 || c.cellY !== 64);
  await roads(ids.village, ids.account, 'place', ring);
  await refused(place('bush-cube', [at(257, 255), at(258, 255)], 0, 2), 'PLACE_MISSING');
  const wall = [];
  for (let i = 252; i <= 263; i++)
    for (let j = 252; j <= 263; j++) if ([252, 263].includes(i) || [252, 263].includes(j)) wall.push(at(i, j));
  expect(wall).toHaveLength(44);
  await refused(place('bush-cube', wall, 0, 44), 'BUILDING_SEALED');
  // One gap on a side is enough, and the piece that would close it is then refused.
  const open = wall.filter((p) => p.quarterX !== 252 || p.quarterY !== 257);
  expect((await command(place('bush-cube', open, 0, 43))).result.placed).toBe(43);
  await refused(place('bush-cube', [at(252, 257)], 0, 1), 'BUILDING_SEALED');
  // A gap in a corner lets nobody through: moving the corner piece to the gap is refused too.
  await refused(
    { commandId: randomUUID(), action: 'move', from: quarter(252, 252), accessory: 'bush-cube', to: at(252, 257) },
    'BUILDING_SEALED',
  );
  await roads(ids.village, ids.account, 'remove', ring);
  expect(await accessories()).toEqual([]);
}, 60000);

it('refuses without writing: no road, price, stock, coordinates, width, and the way of a convoy', async () => {
  await roads(ids.village, ids.account, 'place', [cell(60, 70), cell(61, 70)]);
  await roads(ids.neighbour, ids.neighbourAccount, 'place', [cell(68, 70)]);
  await refused(place('brazier', [at(100, 100)], 2, 1), 'PLACE_MISSING');
  // Beside the road of a neighbour.
  await refused(place('brazier', [at(272, 280)], 2, 1), 'PLACE_MISSING');
  await refused(place('brazier', [at(240, 280)], 1, 1), 'QUOTE_CHANGED');
  await refused(place('brazier', [at(240, 512)], 2, 1), 'INVALID_COORDINATES', 400);
  await refused(place('brazier', [at(0, 0), at(240, 0), at(272, 0)], 6, 3), 'GESTURE_TOO_WIDE', 400);
  const offer = await db
    .insertInto('tradeOffers')
    .values({
      worldId: ids.world,
      villageId: ids.neighbour,
      requestedResource: 'stone',
      requestedAmount: 1,
      offeredResource: 'wood',
      offeredAmount: 1,
      maxTravelSeconds: 3600,
      status: 'accepted',
      createdAt: new Date(),
      oracleAt: new Date(Date.now() + 86400000),
      oracleEligible: false,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  // Through the first corner of the road, at (59.625, 69.625).
  const across = JSON.stringify([cell(59, 69), cell(60, 70)]);
  await db
    .insertInto('tradeJourneys')
    .values({
      worldId: ids.world,
      villageId: ids.neighbour,
      destinationVillageId: ids.neighbour,
      offerId: offer.id,
      workerCount: 1,
      path: sql`${across}::jsonb`,
      startedAt: new Date(),
      arrivesAt: new Date(Date.now() + 43200000),
      returnsAt: new Date(Date.now() + 86400000),
    })
    .execute();
  try {
    await refused(place('brazier', [at(240, 280)], 2, 1), 'ENGAGED_PASSAGE');
    expect((await command(place('brazier', [at(240, 280), at(243, 280)], 4, 2))).result).toMatchObject({
      placed: 1,
      stone: 2,
      wood: 1,
      skipped: [{ ...quarter(240, 280), code: 'ENGAGED_PASSAGE' }],
    });
  } finally {
    await db.deleteFrom('tradeOffers').where('id', '=', offer.id).execute();
  }
  const stock = (amount: string) =>
    db
      .updateTable('villageResources')
      .set({ amount })
      .where('villageId', '=', ids.village)
      .where('resourceCode', '=', 'stone')
      .execute();
  await stock('1');
  try {
    await refused(place('brazier', [at(245, 280)], 2, 1), 'INSUFFICIENT_RESOURCES');
  } finally {
    await stock('2000');
  }
}, 60000);

it('rolls back accessories, debit and receipt when the transaction fails after writing them', async () => {
  await roads(ids.village, ids.account, 'place', [cell(60, 74)]);
  const before = await state();
  let inside: unknown;
  roadAccessoriesTestHooks.afterWrites = async (tx) => {
    const rows = await tx
        .selectFrom('roadAccessories')
        .select('quarterX')
        .where('worldId', '=', ids.world)
        .where('quarterY', '=', 296)
        .execute(),
      stone = await tx
        .selectFrom('villageResources')
        .select('amount')
        .where('villageId', '=', ids.village)
        .where('resourceCode', '=', 'stone')
        .executeTakeFirstOrThrow();
    inside = [rows.length, Number(stone.amount)];
    throw new Error('injected road accessories failure');
  };
  await expect(
    roadAccessoriesCommandV2(
      db,
      ids.account,
      slug,
      ids.village,
      place('brazier', [at(240, 296), at(241, 296)], 4, 2),
      4,
    ),
  ).rejects.toThrow('injected road accessories failure');
  // The writes did happen before the injected error, and none survives it.
  expect(inside).toEqual([2, before.stone - 4]);
  expect(await state()).toEqual(before);
}, 60000);

/** A bounded barrier: the holder waits until released, at most 15 s. */
function barrier() {
  let release!: () => void, arrive!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  return {
    arrived,
    release,
    wait: async () => {
      arrive();
      await Promise.race([gate, new Promise((_, reject) => setTimeout(() => reject(Error('barrier timeout')), 15000))]);
    },
  };
}
/** Bounded wait until a session of this database waits on a lock. */
async function lockWaiter() {
  for (let i = 0; i < 100; i++) {
    const waiting = (
      await sql<{ n: number }>`select count(*)::int as n from pg_stat_activity
        where datname=current_database() and wait_event_type='Lock'`.execute(db)
    ).rows[0]!.n;
    if (waiting > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error('No session waited for the lock');
}

it('serializes an accessory and the removal of its road: the accessory first, then it leaves with the road', async () => {
  await roads(ids.village, ids.account, 'place', [cell(56, 60)]);
  const gate = barrier();
  roadAccessoriesTestHooks.afterWrites = gate.wait;
  const settled = roadAccessoriesCommandV2(
    db,
    ids.account,
    slug,
    ids.village,
    place('brazier', [at(224, 240)], 2, 1),
    4,
  ).catch((error) => error);
  try {
    await gate.arrived;
    delete roadAccessoriesTestHooks.afterWrites;
    const removal = roads(ids.village, ids.account, 'remove', [cell(56, 60)]).catch((error) => error);
    await lockWaiter();
    gate.release();
    const [placed, removed] = await Promise.all([settled, removal]);
    expect(placed).toMatchObject({ status: 'applied', result: { placed: 1 } });
    expect(removed).toMatchObject({ status: 'applied', result: { removed: 1 } });
    expect((await accessories()).some((a) => a[1] === 224)).toBe(false);
  } finally {
    gate.release();
    await settled;
  }
}, 60000);

it('serializes the removal of a road and an accessory beside it: the removal first, the accessory refused', async () => {
  await roads(ids.village, ids.account, 'place', [cell(52, 60)]);
  const gate = barrier();
  roadCellsTestHooks.afterWrites = gate.wait;
  const settled = roads(ids.village, ids.account, 'remove', [cell(52, 60)]).catch((error) => error);
  try {
    await gate.arrived;
    delete roadCellsTestHooks.afterWrites;
    const { accessories: rows, stone, wood, receipts } = await state(),
      before = { accessories: rows, stone, wood, receipts };
    const placing = roadAccessoriesCommandV2(
      db,
      ids.account,
      slug,
      ids.village,
      place('brazier', [at(208, 240)], 2, 1),
      4,
    ).catch((error: { code?: string }) => error);
    await lockWaiter();
    gate.release();
    const [removed, placed] = await Promise.all([settled, placing]);
    expect(removed).toMatchObject({ status: 'applied', result: { removed: 1 } });
    expect(placed).toMatchObject({ code: 'PLACE_MISSING' });
    expect(await state()).toMatchObject(before);
  } finally {
    gate.release();
    await settled;
  }
}, 60000);

it('moves the accessories of the cell corners to the closest free places (migration 098)', async () => {
  await db.deleteFrom('roadAccessories').where('worldId', '=', ids.world).execute();
  await roads(ids.village, ids.account, 'place', [cell(40, 40), cell(41, 40), cell(42, 40)]);
  const corner = (vertexX: number, vertexY: number, accessory: 'brazier' | 'bench' | 'none', quarterTurns = 0) => ({
    worldId: ids.world,
    villageId: ids.village,
    vertexX,
    vertexY,
    accessory,
    quarterTurns,
  });
  await db
    .insertInto('roadAnchors')
    .values([
      corner(40, 40, 'brazier'),
      corner(41, 40, 'brazier'),
      corner(42, 41, 'bench', 3),
      corner(43, 40, 'none'),
      // No road of the village anywhere near.
      corner(10, 10, 'brazier'),
    ])
    .execute();
  const wood = await resource('wood');
  expect(await moveRoadAnchors(db as never, ids.world)).toEqual({ moved: 3, left: 1 });
  expect(await accessories()).toEqual([
    ['brazier', 160, 160, 0],
    ['brazier', 163, 160, 0],
    ['bench', 167, 163, 3],
  ]);
  expect(await resource('wood')).toBe(wood);
}, 60000);

it('keeps the doors clear when it moves the accessories of the cell corners (migration 098)', async () => {
  await db.deleteFrom('roadAccessories').where('worldId', '=', ids.world).execute();
  await db.deleteFrom('roadAnchors').where('worldId', '=', ids.world).execute();
  // The only road is the cell on which the door of the town hall opens, upwards.
  await roads(ids.village, ids.account, 'place', [cell(64, 63)]);
  const corner = (vertexX: number, vertexY: number) => ({
    worldId: ids.world,
    villageId: ids.village,
    vertexX,
    vertexY,
    accessory: 'brazier' as const,
    quarterTurns: 0,
  });
  await db
    .insertInto('roadAnchors')
    .values([corner(64, 64), corner(64, 65)])
    .execute();
  expect(await moveRoadAnchors(db as never, ids.world)).toEqual({ moved: 2, left: 0 });
  // The quarter next to the first one, (257, 255), is closer to the second: it is before the door.
  expect(await accessories()).toEqual([
    ['brazier', 256, 254, 0],
    ['brazier', 256, 255, 0],
  ]);
}, 60000);

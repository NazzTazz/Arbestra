import { randomUUID } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  applySyncV2Batch,
  recentWoodDroppedRequests,
  syncV2BatchIsValid,
  visibleSyncV2Scope,
  WOOD_DROPPED_REQUESTS_MAX,
  WOOD_DROPPED_REQUESTS_MS,
  type SyncV2Change,
  type SyncV2State,
  type WoodDroppedRequest,
} from '@arbestra/contracts';
import { createDatabase } from '../../database/connection.js';
import { migrateToLatest } from '../../database/migrate.js';
import { resetE2eState } from '../../database/reset-e2e.js';
import type { Database } from '../../database/schema.js';
import { DEVELOPMENT_IDS as ids } from '../../database/seed.js';
import { testDatabaseUrl } from '../../database/test-environment.js';
import { captureSyncV2 } from '../villages/sync-v2-capture.js';
import {
  readPrivateScopeSnapshot,
  readPrivateScopeSnapshotPage,
  readRegisteredPrivateChanges,
} from '../villages/sync-v2-readers.js';

const url = testDatabaseUrl(),
  target = new URL(url);
if (target.hostname !== '127.0.0.1' || !/^\/arbestra(_\d+)?_test$/.test(target.pathname))
  throw Error('Unexpected dropped request test database');
const db = createDatabase(url);
const neighbour = { account: randomUUID(), village: randomUUID() };
const through = new Date();
const context = { worldId: ids.world, villageId: ids.village, through };
let grove: { featureId: string; cellX: number; cellY: number };

beforeAll(async () => {
  await migrateToLatest(url);
  await resetE2eState(url);
  grove = await db
    .selectFrom('woodlandDeposits')
    .select(['featureId', 'cellX', 'cellY'])
    .where('worldId', '=', ids.world)
    .orderBy('featureId')
    .limit(1)
    .executeTakeFirstOrThrow();
  await db
    .insertInto('accounts')
    .values({ id: neighbour.account, email: neighbour.account + '@dropped.test', passwordHash: 'fixture' })
    .execute();
  await db
    .insertInto('worldMemberships')
    .values({ worldId: ids.world, accountId: neighbour.account, playerName: 'Neighbour' })
    .execute();
  await db
    .insertInto('villages')
    .values({
      id: neighbour.village,
      worldId: ids.world,
      ownerAccountId: neighbour.account,
      name: 'Neighbour',
      anchorCellX: 40,
      anchorCellY: 40,
    })
    .execute();
}, 180_000);
beforeEach(async () => {
  await db.deleteFrom('woodDroppedRequests').where('worldId', '=', ids.world).execute();
});
afterAll(async () => {
  await db.deleteFrom('woodDroppedRequests').where('worldId', '=', ids.world).execute();
  await db.deleteFrom('villages').where('id', '=', neighbour.village).execute();
  await db.deleteFrom('accounts').where('id', '=', neighbour.account).execute();
  await db.destroy();
}, 60_000);

/** One row per age, in one transaction, as an admission writes its own. */
async function drop(ages: readonly number[], values: { villageId?: string; featureId?: string } = {}) {
  const rows = ages.map((age) => ({
    id: randomUUID() as string,
    worldId: ids.world,
    villageId: ids.village,
    featureId: grove.featureId,
    treeIndices: [1, 4],
    gesture: 'clear' as const,
    reason: 'grown' as const,
    commandId: randomUUID() as string,
    droppedAt: new Date(through.getTime() - age),
    ...values,
  }));
  await db.insertInto('woodDroppedRequests').values(rows).execute();
  return rows.map((row) => row.id);
}
const read = <T>(run: (tx: Transaction<Database>) => Promise<T>) =>
  db
    .transaction()
    .setIsolationLevel('repeatable read')
    .execute(async (tx) => {
      await sql`set transaction read only`.execute(tx);
      return run(tx);
    });
const requests = (changes: readonly SyncV2Change[]) =>
  changes.find((change) => change.component === 'woodDroppedRequests') as Extract<
    SyncV2Change,
    { component: 'woodDroppedRequests' }
  >;
const byKeys = (keys: readonly string[]) =>
  read(async (tx) =>
    requests(
      await readRegisteredPrivateChanges(
        tx,
        context,
        keys.map((key) => ({ component: 'woodDroppedRequests', key })),
      ),
    ),
  );

it('sends the case, the trees, the gesture and the reason of a dropped request, and nothing else', async () => {
  const [id] = await drop([60_000]);
  expect(requests(await read((tx) => readPrivateScopeSnapshot(tx, context)))).toEqual({
    component: 'woodDroppedRequests',
    upsert: [
      {
        id,
        ...grove,
        treeIndices: [1, 4],
        gesture: 'clear',
        reason: 'grown',
        droppedAt: new Date(through.getTime() - 60_000).toISOString(),
      },
    ],
    remove: [],
  });
});

it('holds a snapshot to the newest requests of the last 30 days, the same as the client shows', async () => {
  const [last, tooOld] = await drop([WOOD_DROPPED_REQUESTS_MS, WOOD_DROPPED_REQUESTS_MS + 1]),
    foreign = await drop([0], { villageId: neighbour.village });
  const few = requests(await read((tx) => readPrivateScopeSnapshot(tx, context)));
  expect(few.upsert.map((request) => request.id)).toEqual([last]);

  // Five admissions of 20 requests, each at one instant: the oldest kept is cut inside one.
  const recent: string[] = [];
  for (let day = 1; day <= 5; day++) recent.push(...(await drop(Array.from({ length: 20 }, () => day * 86_400_000))));
  const all = (await byKeys([last!, tooOld!, ...recent])).upsert;
  expect(all).toHaveLength(101);
  const shown = recentWoodDroppedRequests(all, through.toISOString()).map((request) => request.id);
  expect(shown).toHaveLength(WOOD_DROPPED_REQUESTS_MAX);
  const whole = requests(await read((tx) => readPrivateScopeSnapshot(tx, context))),
    page = requests((await read((tx) => readPrivateScopeSnapshotPage(tx, context, null))).changes);
  expect(whole.upsert.map((request) => request.id).sort()).toEqual([...shown].sort());
  expect(page).toEqual(whole);
  expect(JSON.stringify([few, whole])).not.toContain(foreign[0]);
});

it('answers a removal for a key out of the window, of another village, or gone', async () => {
  const [kept, limit, tooOld] = await drop([0, WOOD_DROPPED_REQUESTS_MS, WOOD_DROPPED_REQUESTS_MS + 1]),
    [foreign] = await drop([0], { villageId: neighbour.village }),
    gone = randomUUID();
  const change = await byKeys([kept!, limit!, tooOld!, foreign!, gone]);
  expect(change.upsert.map((request) => request.id).sort()).toEqual([kept, limit].sort());
  expect([...change.remove].sort()).toEqual([tooOld, foreign, gone].sort());
  await expect(byKeys(Array.from({ length: 1025 }, () => randomUUID()))).rejects.toThrow(
    new RangeError('Too many dropped request ids'),
  );
});

it('carries every request written since the cursor in one delta, beyond the 64 shown', async () => {
  const scopes = [{ kind: 'village' as const, key: ids.village }],
    name = `village:${ids.village}`;
  let state: SyncV2State = {
    worldId: ids.world,
    villageId: ids.village,
    generation: 1,
    scopes: new Map(),
    subscribedScopes: new Set([name]),
  };
  const follow = async () => {
    const scope = state.scopes.get(name);
    const batch = await captureSyncV2(db, ids.account, 'aube', ids.village, {
      protocol: 2,
      generation: 1,
      scopes,
      cursors: scope ? [{ kind: 'village', key: ids.village, epoch: scope.epoch, revision: scope.revision }] : [],
    });
    expect(syncV2BatchIsValid(batch)).toBe(true);
    const applied = applySyncV2Batch(state, batch);
    if (applied.kind !== 'applied') throw Error('The batch was not applied: ' + applied.kind);
    state = applied.state;
    return batch;
  };
  const held = () =>
    [...visibleSyncV2Scope(state.scopes.get(name)!)]
      .filter(([key]) => key.startsWith('woodDroppedRequests:'))
      .map(([, entity]) => entity as WoodDroppedRequest);
  expect((await follow()).coverage).toBe('scope-snapshot');
  expect(held()).toEqual([]);

  const written = await drop(Array.from({ length: 1024 }, (_, index) => index * 1000));
  const delta = await follow();
  expect(delta.coverage).toBe('delta');
  expect(delta.groups[0]!.changes.map((change) => change.component)).toEqual(['woodDroppedRequests']);
  expect(requests(delta.groups[0]!.changes).upsert).toHaveLength(1024);
  expect(held()).toHaveLength(1024);
  expect(recentWoodDroppedRequests(held(), delta.observedAt).map((request) => request.id)).toEqual(
    written.slice(0, WOOD_DROPPED_REQUESTS_MAX),
  );

  await db.deleteFrom('woodDroppedRequests').where('id', 'in', written.slice(0, 100)).execute();
  const removal = requests((await follow()).groups[0]!.changes);
  expect(removal.upsert).toEqual([]);
  expect([...removal.remove].sort()).toEqual(written.slice(0, 100).sort());
  expect(held()).toHaveLength(924);
}, 120_000);

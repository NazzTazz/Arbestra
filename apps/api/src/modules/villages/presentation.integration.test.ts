import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  heldPresentation,
  PRESENTATION_LAYERS,
  villagePresentationIsValid,
  villagePresentationLayersIsValid,
  type PresentationVersions,
  type ResolvedVillagePresentation,
  type VillagePresentation,
  type VillagePresentationLayers,
} from '@arbestra/contracts';
import { createDatabase } from '../../database/connection.js';
import { testDatabaseUrl } from '../../database/test-environment.js';
import { resetE2eState } from '../../database/reset-e2e.js';
import { DEVELOPMENT_IDS as ids } from '../../database/seed.js';
import { hashSessionToken } from '../../security/sessions.js';
import { buildApp } from '../../app.js';
import { networkJob, networkState } from '../navigation/network-job.js';
import { commandTravelNetwork } from '../navigation/transaction-refinement.js';
import { readNavigationInfrastructure } from './infrastructure.js';
import { VillagePresentationReader, villagePresentation } from './presentation.js';
import { readVillageOccupancies, state } from './service.js';
import { constructBuilding, readVillageProjection, startVillageStoneExtraction } from './legacy-commands.fixture.js';

// Spies over the real functions: what a presentation read asks for.
vi.mock('../navigation/network-job.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../navigation/network-job.js')>();
  return { ...real, networkState: vi.fn(real.networkState), networkJob: vi.fn(real.networkJob) };
});
vi.mock('../navigation/transaction-refinement.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../navigation/transaction-refinement.js')>();
  return { ...real, commandTravelNetwork: vi.fn(real.commandTravelNetwork) };
});
vi.mock('./infrastructure.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./infrastructure.js')>();
  return { ...real, readNavigationInfrastructure: vi.fn(real.readNavigationInfrastructure) };
});
vi.mock('./service.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./service.js')>();
  return { ...real, state: vi.fn(real.state), readVillageOccupancies: vi.fn(real.readVillageOccupancies) };
});
const routing = [networkState, networkJob, commandTravelNetwork, readNavigationInfrastructure];
const routingCalls = () => routing.map((spy) => vi.mocked(spy).mock.calls.length);
const forgetRouting = () => routing.forEach((spy) => vi.mocked(spy).mockClear());

const url = testDatabaseUrl(),
  target = new URL(url);
if (target.hostname !== '127.0.0.1' || !/^\/arbestra(_\d+)?_test$/.test(target.pathname))
  throw Error('Unexpected presentation test database');
const db = createDatabase(url),
  token = randomUUID(),
  path = `/api/worlds/aube/villages/${ids.village}/presentation`;
let app: FastifyInstance;
beforeAll(async () => {
  // The global reset alone takes 26–31 s with the sync triggers active.
  await resetE2eState(url);
  await db
    .insertInto('sessions')
    .values({ accountId: ids.account, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 3600000) })
    .execute();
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
}, 180000);
afterAll(async () => {
  await app?.close();
  await db.deleteFrom('sessions').where('tokenHash', '=', hashSessionToken(token)).execute();
  await db.destroy();
}, 30000);

const read = (etag?: string) =>
  app.inject({
    method: 'GET',
    url: path,
    cookies: { session: token },
    headers: { 'x-arbestra-protocol': '2', ...(etag ? { 'if-none-match': etag } : {}) },
  });
// Everything a presentation read could touch if it woke the economy.
const durableState = async () => ({
  tasks: (
    await sql`select id,completed_at,available_at from scheduled_tasks where world_id=${ids.world} order by id`.execute(
      db,
    )
  ).rows,
  resources: await db
    .selectFrom('villageResources')
    .selectAll()
    .where('villageId', '=', ids.village)
    .orderBy('resourceCode')
    .execute(),
  cohorts: await db
    .selectFrom('populationCohorts')
    .selectAll()
    .where('villageId', '=', ids.village)
    .orderBy('id')
    .execute(),
  village: await db.selectFrom('villages').selectAll().where('id', '=', ids.village).executeTakeFirstOrThrow(),
});

it('matches the historical projection, revalidates by version and mutates nothing', async () => {
  const before = await durableState();
  const first = await read();
  expect(first.statusCode, first.body).toBe(200);
  const presentation = first.json<VillagePresentation>();
  expect(villagePresentationIsValid(presentation)).toBe(true);
  expect(presentation).toMatchObject({ protocol: 2, worldId: ids.world, villageId: ids.village });
  expect(presentation.cells.some((cell) => cell.canBuild)).toBe(true);
  expect(presentation.cells.some((cell) => cell.footprint?.buildingType === 'town-hall')).toBe(true);
  expect(presentation.travelRoutes).toEqual([]);
  expect(first.headers.etag).toBe(`"${presentation.version}"`);
  // Same rules as the inline historical reader, not a second implementation.
  const reference = villagePresentation(await readVillageProjection(db, ids.account, 'aube', ids.village));
  expect({ ...presentation, observedAt: undefined }).toEqual({ ...reference, observedAt: undefined });
  // A client holding this terrain window receives null in its place.
  const known = await app.inject({
    method: 'GET',
    url: `${path}?knownRegion=${presentation.regionVersion}`,
    cookies: { session: token },
    headers: { 'x-arbestra-protocol': '2' },
  });
  expect(known.statusCode, known.body).toBe(200);
  // Each read is a new capture: compare everything but its instant.
  expect({ ...known.json(), observedAt: undefined }).toEqual({ ...presentation, region: null, observedAt: undefined });
  expect(known.body.length).toBeLessThan(first.body.length / 1.5);
  const stale = await app.inject({
    method: 'GET',
    url: `${path}?knownRegion=${'0'.repeat(64)}`,
    cookies: { session: token },
    headers: { 'x-arbestra-protocol': '2' },
  });
  expect({ ...stale.json(), observedAt: undefined }).toEqual({ ...presentation, observedAt: undefined });
  const unchanged = await read(first.headers.etag as string);
  expect(unchanged.statusCode).toBe(304);
  expect(unchanged.body).toBe('');
  expect(await durableState()).toEqual(before);
  expect((await app.inject({ method: 'GET', url: path, cookies: { session: token } })).statusCode).toBe(400);
  expect((await app.inject({ method: 'GET', url: path, headers: { 'x-arbestra-protocol': '2' } })).statusCode).toBe(
    401,
  );
}, 120000);

it('sends by layers the same content, without those the client names', async () => {
  const layersOf = (query: Record<string, string> = {}, cookies: Record<string, string> = { session: token }) =>
    app.inject({
      method: 'GET',
      url: path + '/layers',
      query,
      cookies,
      headers: { 'x-arbestra-protocol': '2' },
    });
  const before = await durableState();
  const whole = (await read()).json<ResolvedVillagePresentation>(),
    first = await layersOf();
  expect(first.statusCode, first.body).toBe(200);
  expect(first.headers['cache-control']).toBe('no-store');
  const full = first.json<VillagePresentationLayers>();
  expect(villagePresentationLayersIsValid(full)).toBe(true);
  // Both forms are one capture: a client by layers holds what the other one receives.
  const held = heldPresentation(null, full)!;
  expect({ ...held.presentation, observedAt: undefined }).toEqual({
    ...whole,
    version: undefined,
    regionVersion: undefined,
    observedAt: undefined,
  });
  const known = held.versions as Required<PresentationVersions>;
  const unchanged = await layersOf(known);
  expect(unchanged.json()).toMatchObject({
    ground: { version: known.ground, data: null },
    resources: { version: known.resources, data: null },
    cells: { version: known.cells, data: null },
    market: full.market,
  });
  expect(unchanged.body.length).toBeLessThan(2_000);
  for (const name of PRESENTATION_LAYERS) {
    const others: PresentationVersions = { ...known };
    delete others[name];
    for (const query of [others, { ...known, [name]: '0'.repeat(64) }]) {
      const answer = (await layersOf(query)).json<VillagePresentationLayers>();
      for (const layer of PRESENTATION_LAYERS)
        expect(answer[layer], `${name} asked, ${layer}`).toEqual(
          layer === name ? full[layer] : { version: known[layer], data: null },
        );
    }
  }
  expect(await durableState()).toEqual(before);
  expect((await layersOf({ ground: 'v1' })).statusCode).toBe(400);
  expect((await layersOf({}, {})).statusCode).toBe(401);
  // Another account's session names a village it does not own.
  const stranger = randomUUID(),
    strangerToken = randomUUID();
  await db
    .insertInto('accounts')
    .values({ id: stranger, email: stranger + '@presentation.test', passwordHash: 'fixture' })
    .execute();
  try {
    await db
      .insertInto('sessions')
      .values({
        accountId: stranger,
        tokenHash: hashSessionToken(strangerToken),
        expiresAt: new Date(Date.now() + 3600000),
      })
      .execute();
    expect((await layersOf(known, { session: strangerToken })).statusCode).toBe(404);
  } finally {
    await db.deleteFrom('accounts').where('id', '=', stranger).execute();
  }
}, 120000);

it('keeps its version through an economic change and renews it for a new footprint', async () => {
  const initial = (await read()).json<VillagePresentation>();
  await db
    .updateTable('villageResources')
    .set({ amount: 1234 })
    .where('worldId', '=', ids.world)
    .where('villageId', '=', ids.village)
    .where('resourceCode', '=', 'carrot')
    .execute();
  expect((await read()).json<VillagePresentation>().version).toBe(initial.version);
  await db
    .updateTable('villageResources')
    .set({ amount: 100 })
    .where('worldId', '=', ids.world)
    .where('villageId', '=', ids.village)
    .where('resourceCode', '=', 'stone')
    .execute();
  const free = new Set(initial.cells.filter((cell) => cell.canBuild).map((cell) => `${cell.cellX}:${cell.cellY}`));
  const anchor = initial.cells
    .filter((cell) => [0, 1].every((dx) => [0, 1].every((dy) => free.has(`${cell.cellX + dx}:${cell.cellY + dy}`))))
    .sort((a, b) => Math.hypot(a.cellX - 1024, a.cellY - 512) - Math.hypot(b.cellX - 1024, b.cellY - 512))[0]!;
  await constructBuilding(db, ids.account, 'aube', ids.village, anchor.cellX, anchor.cellY, 'stonemason', 0);
  const renewed = await read(`"${initial.version}"`);
  expect(renewed.statusCode).toBe(200);
  const next = renewed.json<VillagePresentation>();
  expect(next.version).not.toBe(initial.version);
  const placed = next.cells.find((cell) => cell.cellX === anchor.cellX && cell.cellY === anchor.cellY)!;
  expect(placed).toMatchObject({
    canBuild: false,
    footprint: { buildingType: 'stonemason', role: 'anchor', state: 'reserved' },
  });
}, 120000);

// Decision 26: the browser draws the routes; a presentation read neither reads nor computes them.
it('sends no route, with a wood cut under way, and asks nothing of the travel computation', async () => {
  const before = (await read()).json<VillagePresentation>();
  const groves = before
    .region!.features.filter((feature) => feature.type === 'woodland' && feature.deposit)
    .sort((a, b) => Math.hypot(a.cellX - 1024, a.cellY - 512) - Math.hypot(b.cellX - 1024, b.cellY - 512));
  let grove: string | undefined;
  for (const candidate of groves.slice(0, 20)) {
    try {
      await startVillageStoneExtraction(db, ids.account, 'aube', ids.village, candidate.id, randomUUID(), 1);
      grove = candidate.id;
      break;
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode !== 409) throw error;
    }
  }
  expect(grove, 'no reachable grove around the fixture village').toBeDefined();
  const lot = await db
    .selectFrom('depositExtractions')
    .select(['resourceCode', 'status', 'pathCells'])
    .where('villageId', '=', ids.village)
    .where('featureId', '=', grove!)
    .executeTakeFirstOrThrow();
  expect(lot).toMatchObject({ resourceCode: 'wood', status: 'in-progress' });
  expect(lot.pathCells).toEqual([]);
  // Control: the historical reader computes routes, through the very functions spied on.
  forgetRouting();
  const historical = await readVillageProjection(db, ids.account, 'aube', ids.village);
  expect(historical.travelRoutes.length).toBeGreaterThan(0);
  expect(vi.mocked(commandTravelNetwork)).toHaveBeenCalled();
  expect(vi.mocked(readNavigationInfrastructure)).toHaveBeenCalled();

  await db.deleteFrom('villageTravelNetworks').where('villageId', '=', ids.village).execute();
  forgetRouting();
  const response = await read();
  expect(response.statusCode, response.body).toBe(200);
  const presentation = response.json<VillagePresentation>();
  expect(presentation.travelRoutes).toEqual([]);
  expect(villagePresentationIsValid(presentation)).toBe(true);
  expect(villagePresentation(historical).travelRoutes).toEqual([]);
  expect(routingCalls()).toEqual([0, 0, 0, 0]);
  expect(
    await db.selectFrom('villageTravelNetworks').select('villageId').where('villageId', '=', ids.village).execute(),
  ).toEqual([]);
}, 120000);

// Incident (Pinkystan, 659 buildings): every read queued for a CPU lane and
// recomputed the whole travel network, so a slow village never loaded.
it('reuses one capture while its journal streams stand still and shares a new one between concurrent readers', async () => {
  let clock = Date.now();
  const reader = new VillagePresentationReader(db, { freshMs: 60_000, now: () => clock });
  const read = () => reader.read(ids.account, 'aube', ids.village);
  vi.mocked(state).mockClear();
  vi.mocked(readVillageOccupancies).mockClear();
  forgetRouting();
  // Each capture reads the footprints once, and never builds the whole village state.
  const captures = () => vi.mocked(readVillageOccupancies).mock.calls.length;
  const first = await read();
  expect(captures()).toBe(1);
  expect(first.cells.some((cell) => cell.footprint?.buildingType === 'town-hall')).toBe(true);
  // Unchanged village inside the freshness bound: the very same capture.
  clock += 30_000;
  expect(await read()).toBe(first);
  expect(captures()).toBe(1);
  // An economic write moves the village stream: a new capture of the same content.
  await db
    .updateTable('villageResources')
    .set({ amount: 777 })
    .where('worldId', '=', ids.world)
    .where('villageId', '=', ids.village)
    .where('resourceCode', '=', 'carrot')
    .execute();
  const recaptured = await read();
  expect(recaptured).not.toBe(first);
  expect(recaptured.version).toBe(first.version);
  expect(Date.parse(recaptured.observedAt)).toBeGreaterThan(Date.parse(first.observedAt));
  expect(captures()).toBe(2);
  // Past the freshness bound, time-projected stocks are recaptured.
  clock += 60_000;
  const refreshed = await read();
  expect(refreshed).not.toBe(recaptured);
  expect(Date.parse(refreshed.observedAt)).toBeGreaterThan(Date.parse(recaptured.observedAt));
  expect(captures()).toBe(3);
  expect(await read()).toBe(refreshed);
  expect(vi.mocked(state)).not.toHaveBeenCalled();
  // Ownership is checked on every read, cached or not.
  await expect(reader.read(randomUUID(), 'aube', ids.village)).rejects.toMatchObject({ statusCode: 404 });
  expect(routingCalls()).toEqual([0, 0, 0, 0]);
  // A new footprint: one capture for both concurrent readers, held until released.
  const free = new Set(refreshed.cells.filter((cell) => cell.canBuild).map((cell) => `${cell.cellX}:${cell.cellY}`));
  const anchor = refreshed.cells
    .filter((cell) => [0, 1].every((dx) => [0, 1].every((dy) => free.has(`${cell.cellX + dx}:${cell.cellY + dy}`))))
    .sort((a, b) => Math.hypot(a.cellX - 1024, a.cellY - 512) - Math.hypot(b.cellX - 1024, b.cellY - 512))[0]!;
  await constructBuilding(db, ids.account, 'aube', ids.village, anchor.cellX, anchor.cellY, 'sawmill', 0);
  let release!: () => void, arrived!: () => void;
  const gate = new Promise<void>((resolve) => {
      release = resolve;
    }),
    entered = new Promise<void>((resolve) => {
      arrived = resolve;
    });
  const { readVillageOccupancies: footprints } = await vi.importActual<typeof import('./service.js')>('./service.js');
  // The fixture command computes routes for its own reply: count the reads only.
  forgetRouting();
  vi.mocked(readVillageOccupancies).mockClear();
  vi.mocked(readVillageOccupancies).mockImplementationOnce(async (...args) => {
    arrived();
    await gate;
    return footprints(...args);
  });
  const reads = [read(), read()] as const;
  try {
    await Promise.race([
      entered,
      new Promise((_, reject) => setTimeout(() => reject(Error('Capture never started')), 30_000)),
    ]);
  } finally {
    release();
  }
  const [a, b] = await Promise.all(reads);
  expect(b).toBe(a);
  expect(captures()).toBe(1);
  expect(a.version).not.toBe(refreshed.version);
  expect(a.travelRoutes).toEqual([]);
  expect(a.cells.find((cell) => cell.cellX === anchor.cellX && cell.cellY === anchor.cellY)).toMatchObject({
    canBuild: false,
    footprint: { buildingType: 'sawmill', role: 'anchor', state: 'reserved' },
  });
  expect(await read()).toBe(a);
  expect(captures()).toBe(1);
  expect(routingCalls()).toEqual([0, 0, 0, 0]);
}, 120000);

it('does not answer from a capture begun before the change its reader has just seen committed', async () => {
  const reader = new VillagePresentationReader(db);
  const read = () => reader.read(ids.account, 'aube', ids.village);
  const { readVillageOccupancies: footprints } = await vi.importActual<typeof import('./service.js')>('./service.js');
  const free = (await new VillagePresentationReader(db).read(ids.account, 'aube', ids.village)).cells.find(
    (cell) => cell.canBuild,
  )!;
  let release!: () => void, arrived!: () => void;
  const gate = new Promise<void>((resolve) => {
      release = resolve;
    }),
    entered = new Promise<void>((resolve) => {
      arrived = resolve;
    });
  vi.mocked(readVillageOccupancies).mockClear();
  // Its snapshot is taken: this read ends the capture without the change committed after it.
  vi.mocked(readVillageOccupancies).mockImplementationOnce(async (...args) => {
    const rows = await footprints(...args);
    arrived();
    await gate;
    return rows;
  });
  const early = read();
  let late: Promise<Awaited<typeof early>>;
  try {
    await Promise.race([
      entered,
      new Promise((_, reject) => setTimeout(() => reject(Error('Capture never started')), 30_000)),
    ]);
    const hall = await db
      .selectFrom('buildings')
      .select('id')
      .where('villageId', '=', ids.village)
      .where('buildingType', '=', 'town-hall')
      .executeTakeFirstOrThrow();
    await db
      .insertInto('worldCellOccupancies')
      .values({
        worldId: ids.world,
        buildingId: hall.id,
        cellX: free.cellX,
        cellY: free.cellY,
        featureId: null,
        role: 'extension',
      })
      .execute();
    late = read();
    // Both readers wait on the same capture before it is released.
    await new Promise((resolve) => setTimeout(resolve, 200));
  } finally {
    release();
  }
  const cell = (presentation: Awaited<typeof early>) =>
    presentation.cells.find((item) => item.cellX === free.cellX && item.cellY === free.cellY);
  try {
    expect(cell(await early)).toMatchObject({ canBuild: true });
    expect(cell(await late)).toMatchObject({ canBuild: false, footprint: { role: 'extension' } });
    // The capture joined, then a new one.
    expect(vi.mocked(readVillageOccupancies).mock.calls).toHaveLength(2);
  } finally {
    await db
      .deleteFrom('worldCellOccupancies')
      .where('worldId', '=', ids.world)
      .where('cellX', '=', free.cellX)
      .where('cellY', '=', free.cellY)
      .execute();
  }
}, 120000);

import { expect, it } from 'vitest';
import {
  applySyncV2Batch,
  desireScopeKeys,
  SYNC_V2_PRIVATE_COMPONENTS,
  type ExpeditionReceipt,
  type HarvestReceipt,
  type ProcessingOrder,
  type SyncV2Batch,
  type SyncV2State,
} from '@arbestra/contracts';
import {
  desireChunkWatch,
  desireOnlyBatch,
  desireRendersVillage,
  footprintsKnown,
  offerIndexRevision,
  offersOnlyBatch,
  presentationReadNeeded,
  presentationWithPlacement,
  processingCommandBuilding,
  processingOrdersV2,
  receiptsV2,
} from './processing-v2';
import type { HeldPresentation, PresentedVillage } from '@arbestra/contracts';

const worldId = '11111111-1111-4111-8111-111111111111',
  villageId = '22222222-2222-4222-8222-222222222222';
const epoch = '33333333-3333-4333-8333-333333333333',
  building = '44444444-4444-4444-8444-444444444444';
const order = (id: string, createdAt: string, status: ProcessingOrder['status']): ProcessingOrder => ({
  id,
  buildingId: building,
  status,
  blockedReason: null,
  requestedLots: 2,
  completedLots: 0,
  workerCount: 1,
  createdAt,
  finishedAt: null,
  currentLot: null,
});
const older = order('55555555-5555-4555-8555-555555555555', '2026-10-22T00:00:00.000Z', 'completed');
const newer = order('66666666-6666-4666-8666-666666666666', '2026-10-22T00:05:00.000Z', 'running');

it('projects visible workshop orders newest first, with acknowledged effects over the base', () => {
  const empty: SyncV2State = { worldId, villageId, generation: 1, scopes: new Map() };
  const snapshot = applySyncV2Batch(empty, {
    protocol: 2,
    worldId,
    villageId,
    generation: 1,
    observedAt: '2026-10-22T00:06:00Z',
    coverage: 'scope-snapshot',
    groups: [
      {
        stream: { kind: 'village', key: villageId, epoch },
        fromRevision: '0',
        toRevision: '3',
        changes: SYNC_V2_PRIVATE_COMPONENTS.map((component) => ({
          component,
          upsert: component === 'processingOrders' ? [older, newer] : [],
          remove: [],
        })),
      },
    ],
  } as never);
  expect(snapshot.kind).toBe('applied');
  expect(processingOrdersV2(snapshot.state)).toEqual([newer, older]);
  const paused = { ...newer, status: 'pause-requested' as const };
  const acknowledged = applySyncV2Batch(snapshot.state, {
    protocol: 2,
    worldId,
    villageId,
    generation: 1,
    observedAt: '2026-10-22T00:06:01Z',
    coverage: 'effects',
    groups: [
      {
        stream: { kind: 'village', key: villageId, epoch },
        fromRevision: '4',
        toRevision: '4',
        changes: [{ component: 'processingOrders', upsert: [paused], remove: [] }],
      },
    ],
  });
  expect(acknowledged.kind).toBe('applied');
  const orders = processingOrdersV2(acknowledged.state);
  expect(orders).toEqual([paused, older]);
  expect(orders[1]).toBe(processingOrdersV2(snapshot.state)[1]);
  expect(processingOrdersV2(empty)).toEqual([]);
});

it('locates the workshop of a command through its order', () => {
  expect(
    processingCommandBuilding(
      { commandId: epoch, action: 'start', buildingId: building, durationSeconds: 3600, workerCount: 1 },
      [],
    ),
  ).toBe(building);
  expect(processingCommandBuilding({ commandId: epoch, action: 'pause', orderId: newer.id }, [older, newer])).toBe(
    building,
  );
  expect(processingCommandBuilding({ commandId: epoch, action: 'pause', orderId: epoch }, [older])).toBeNull();
});

it('shows a confirmed placement with the server roles and leaves gardens and unknown cells to the presentation read', () => {
  const cell = (cellX: number, cellY: number) => ({
    cellX,
    cellY,
    canBuild: true,
    footprint: null,
    displaysBuilding: false,
  });
  const held = {
    presentation: { cells: [cell(1, 1), cell(2, 1), cell(3, 1)], region: { width: 3 } },
    versions: { ground: 'g', resources: 'r', cells: 'c' },
  } as unknown as HeldPresentation;
  const buildingId = '00000000-0000-4000-8000-000000000001';
  const { presentation: placed, versions } = presentationWithPlacement(held, {
    buildingId,
    buildingType: 'stonemason',
    anchor: { cellX: 1, cellY: 1 },
    cells: [
      { cellX: 1, cellY: 1 },
      { cellX: 2, cellY: 1 },
    ],
  })!;
  expect(placed.cells).toEqual([
    {
      cellX: 1,
      cellY: 1,
      canBuild: false,
      displaysBuilding: true,
      footprint: { buildingId, buildingType: 'stonemason', role: 'anchor', state: 'reserved' },
    },
    {
      cellX: 2,
      cellY: 1,
      canBuild: false,
      displaysBuilding: false,
      footprint: { buildingId, buildingType: 'stonemason', role: 'extension', state: 'reserved' },
    },
    cell(3, 1),
  ]);
  // The next read names the ground and the resources, and asks for the cells again.
  expect(versions).toEqual({ ground: 'g', resources: 'r' });
  expect(placed.region).toBe(held.presentation.region);
  expect(held.presentation.cells[0]).toEqual(cell(1, 1));
  expect(held.versions.cells).toBe('c');
  expect(
    presentationWithPlacement(held, {
      buildingId,
      buildingType: 'garden',
      anchor: { cellX: 1, cellY: 1 },
      cells: [{ cellX: 1, cellY: 1 }],
    }),
  ).toBeNull();
  expect(
    presentationWithPlacement(held, {
      buildingId,
      buildingType: 'dwelling',
      anchor: { cellX: 9, cellY: 9 },
      cells: [{ cellX: 9, cellY: 9 }],
    }),
  ).toBeNull();
});

it('rereads the presentation once per structural revision, not again for the stream echo of an acknowledged command', () => {
  const group = (component: string, toRevision: string) => ({
    stream: { kind: 'village', key: 'v', epoch: 'e' },
    fromRevision: toRevision,
    toRevision,
    changes: [{ component, upsert: [{ id: 'x' }], remove: [] }],
  });
  const batch = (coverage: string, ...groups: unknown[]) =>
    ({ coverage, groups }) as unknown as Parameters<typeof presentationReadNeeded>[0];
  // The ACK of a placement at revision 7 triggers a read covering 7.
  expect(presentationReadNeeded(batch('effects', group('buildings', '7')), null)).toEqual({
    needed: true,
    through: 7n,
    urgent: false,
    buildings: true,
  });
  // The same commit delivered by the stream needs no second read.
  expect(presentationReadNeeded(batch('delta', group('buildings', '7')), 7n)).toEqual({
    needed: false,
    through: null,
    urgent: false,
    buildings: false,
  });
  // A later structural change does; economic changes never do.
  expect(presentationReadNeeded(batch('delta', group('buildings', '8')), 7n)).toEqual({
    needed: true,
    through: 8n,
    urgent: false,
    buildings: true,
  });
  expect(presentationReadNeeded(batch('delta', group('resources', '9')), 7n)).toEqual({
    needed: false,
    through: null,
    urgent: false,
    buildings: false,
  });
  // Extractions alone need a read that may wait; with a building it may not.
  expect(presentationReadNeeded(batch('delta', group('extractions', '10')), 7n)).toEqual({
    needed: true,
    through: 10n,
    urgent: false,
    buildings: false,
  });
  // A building update waits unless its footprint is unknown (decided with the
  // state); a removal, or any other structural component, may not wait.
  expect(
    presentationReadNeeded(batch('delta', group('extractions', '11'), group('buildings', '11')), 7n),
  ).toMatchObject({ needed: true, urgent: false, buildings: true });
  const removal = { ...group('buildings', '12'), changes: [{ component: 'buildings', upsert: [], remove: ['x'] }] };
  expect(presentationReadNeeded(batch('delta', removal), 7n)).toMatchObject({ needed: true, urgent: true });
  expect(presentationReadNeeded(batch('delta', group('infrastructure', '13')), 7n)).toMatchObject({ urgent: true });
  // A scope snapshot always rereads and restarts the coverage.
  expect(presentationReadNeeded(batch('scope-snapshot'), 7n)).toEqual({
    needed: true,
    through: null,
    urgent: true,
    buildings: false,
  });
});

it('shows a state at once only when every building already has its footprint', () => {
  const village = '22222222-2222-4222-8222-222222222222',
    known = '00000000-0000-4000-8000-0000000000aa',
    fresh = '00000000-0000-4000-8000-0000000000bb';
  const state = (ids: string[]) =>
    ({
      scopes: new Map([
        [
          `village:${village}`,
          {
            epoch: 'e',
            revision: '1',
            base: new Map(ids.map((id) => [`buildings:${id}`, { id }])),
            effects: new Map(),
          },
        ],
      ]),
    }) as unknown as Parameters<typeof footprintsKnown>[0];
  const presentation = {
    cells: [
      {
        cellX: 1,
        cellY: 1,
        canBuild: false,
        displaysBuilding: true,
        footprint: { buildingId: known, buildingType: 'dwelling', role: 'anchor', state: 'active' },
      },
    ],
  } as unknown as PresentedVillage;
  // An upgrade of a placed building: shown before the reread.
  expect(footprintsKnown(state([known]), village, presentation)).toBe(true);
  // A new building without its footprint yet: wait for the presentation.
  expect(footprintsKnown(state([known, fresh]), village, presentation)).toBe(false);
});

const receiptEpoch = '77777777-7777-4777-8777-777777777777';
const expeditionReceipt = (commandId: string, receivedAt: string, status: 'pending' | 'failed'): ExpeditionReceipt => ({
  kind: 'expedition-receipt',
  commandId,
  worldId,
  villageId,
  version: status === 'pending' ? 1 : 2,
  receivedAt,
  requestedTarget: { cellX: 4, cellY: 9 },
  ...(status === 'pending' ? { status } : { status, code: 'EXPEDITION_EXPIRED', message: 'Délai dépassé.' }),
});
const privateBatch = (
  coverage: 'scope-snapshot' | 'delta',
  from: string,
  to: string,
  upserts: Record<string, unknown[]>,
): SyncV2Batch =>
  ({
    protocol: 2,
    worldId,
    villageId,
    generation: 1,
    observedAt: '2026-11-01T10:00:00.000Z',
    coverage,
    groups: [
      {
        stream: { kind: 'village', key: villageId, epoch: receiptEpoch },
        fromRevision: from,
        toRevision: to,
        changes:
          coverage === 'scope-snapshot'
            ? SYNC_V2_PRIVATE_COMPONENTS.map((component) => ({
                component,
                upsert: upserts[component] ?? [],
                remove: [],
              }))
            : Object.entries(upserts).map(([component, upsert]) => ({ component, upsert, remove: [] })),
      },
    ],
  }) as unknown as SyncV2Batch;

it('projects the receipts of the private stream, expeditions oldest first, and keeps what a batch did not touch', () => {
  const first = '81111111-1111-4111-8111-111111111111',
    second = '82222222-2222-4222-8222-222222222222',
    gesture = '83333333-3333-4333-8333-333333333333';
  const early = expeditionReceipt(second, '2026-11-01T09:00:00.000Z', 'failed'),
    late = expeditionReceipt(first, '2026-11-01T09:30:00.000Z', 'pending');
  const waiting: HarvestReceipt = { commandId: gesture, pending: true, accepted: [], refused: [] };
  const empty: SyncV2State = {
    worldId,
    villageId,
    generation: 1,
    scopes: new Map(),
    subscribedScopes: new Set([`village:${villageId}`]),
  };
  // No private stream yet: nothing to settle, which is not the same as no receipt.
  expect(receiptsV2(empty)).toBeNull();
  const snapshot = applySyncV2Batch(
    empty,
    privateBatch('scope-snapshot', '0', '5', {
      expeditionReceipts: [
        { id: first, receipt: late },
        { id: second, receipt: early },
      ],
      harvestReceipts: [{ id: gesture, receipt: waiting }],
    }),
  );
  if (snapshot.kind !== 'applied') throw Error('The snapshot was not applied');
  const loaded = receiptsV2(snapshot.state)!;
  expect(loaded.expeditions).toEqual([early, late]);
  expect(loaded.harvests).toEqual([waiting]);
  // The worker writes the outcomes: the next delta replaces the pending receipts.
  const failed = expeditionReceipt(first, '2026-11-01T09:30:00.000Z', 'failed');
  const done: HarvestReceipt = {
    commandId: gesture,
    accepted: [{ key: 'garden:3:4', cellX: 3, cellY: 4, resource: 'carrot', amount: 12 }],
    refused: [],
  };
  const delta = applySyncV2Batch(
    snapshot.state,
    privateBatch('delta', '5', '6', {
      expeditionReceipts: [{ id: first, receipt: failed }],
      harvestReceipts: [{ id: gesture, receipt: done }],
    }),
  );
  if (delta.kind !== 'applied') throw Error('The delta was not applied');
  const next = receiptsV2(delta.state)!;
  expect(next.expeditions).toEqual([early, failed]);
  expect(next.harvests).toEqual([done]);
  // An entity the delta did not touch is the very object the client already holds.
  expect(next.expeditions[0]).toBe(loaded.expeditions[0]);
});

// The offer index carries no offer (invalidate: 'offer-pages'): only its revision moves.
const offersBatch = (
  coverage: 'scope-snapshot' | 'delta',
  fromRevision: string,
  toRevision: string,
  stream = epoch,
): SyncV2Batch => ({
  protocol: 2,
  worldId,
  villageId,
  generation: 1,
  observedAt: '2026-11-02T10:00:00.000Z',
  coverage,
  groups: [
    {
      stream: { kind: 'offers', key: 'all', epoch: stream },
      fromRevision,
      toRevision,
      changes: [{ component: 'offerIndex', upsert: [{ id: '*', invalidate: 'offer-pages' }], remove: [] }],
    },
  ],
});
const subscribed = (): SyncV2State => ({
  worldId,
  villageId,
  generation: 1,
  scopes: new Map(),
  subscribedScopes: new Set(['offers:all']),
});

it('derives the offer index revision from the session state, and from nothing else', () => {
  expect(offerIndexRevision(subscribed())).toBeNull();
  const snapshot = applySyncV2Batch(subscribed(), offersBatch('scope-snapshot', '0', '3'));
  if (snapshot.kind !== 'applied') throw Error('The snapshot was not applied');
  expect(offerIndexRevision(snapshot.state)).toBe(`${epoch}:3`);
  // A change of the index moves the signal; the same revision again does not.
  const delta = applySyncV2Batch(snapshot.state, offersBatch('delta', '3', '4'));
  if (delta.kind !== 'applied') throw Error('The delta was not applied');
  expect(offerIndexRevision(delta.state)).toBe(`${epoch}:4`);
  expect(applySyncV2Batch(delta.state, offersBatch('delta', '3', '4')).kind).toBe('ignored');
  expect(offerIndexRevision(delta.state)).toBe(`${epoch}:4`);
  // The private stream moving leaves it alone.
  const privateSnapshot = applySyncV2Batch(delta.state, privateBatch('scope-snapshot', '0', '5', {}));
  if (privateSnapshot.kind !== 'applied') throw Error('The private snapshot was not applied');
  expect(privateSnapshot.state.scopes.has(`village:${villageId}`)).toBe(true);
  expect(offerIndexRevision(privateSnapshot.state)).toBe(`${epoch}:4`);
  // A replaced stream epoch is a change even when the revision repeats.
  const other = '77777777-7777-4777-8777-777777777777';
  const replaced = applySyncV2Batch(subscribed(), offersBatch('scope-snapshot', '0', '4', other));
  if (replaced.kind !== 'applied') throw Error('The snapshot was not applied');
  expect(offerIndexRevision(replaced.state)).toBe(`${other}:4`);
  expect(offerIndexRevision(replaced.state)).not.toBe(offerIndexRevision(delta.state));
});

it('recognizes a delta that changes nothing but the offer index, whatever the unchanged streams it lists', () => {
  expect(offersOnlyBatch(offersBatch('delta', '3', '4'))).toBe(true);
  // A stream batch lists every subscribed stream, the unchanged ones without change.
  const listed = offersBatch('delta', '3', '4');
  listed.groups.unshift({
    stream: { kind: 'village', key: villageId, epoch },
    fromRevision: '6',
    toRevision: '6',
    changes: [],
  });
  expect(offersOnlyBatch(listed)).toBe(true);
  // The village moving too: the village renders as usual.
  const mixed = offersBatch('delta', '3', '4');
  mixed.groups.unshift({
    stream: { kind: 'village', key: villageId, epoch },
    fromRevision: '6',
    toRevision: '7',
    changes: [{ component: 'resources', upsert: [], remove: ['wood'] }],
  });
  expect(offersOnlyBatch(mixed)).toBe(false);
  // Nothing changed at all is not an offers batch; a snapshot always rereads the presentation.
  expect(offersOnlyBatch({ ...offersBatch('delta', '3', '4'), groups: [] })).toBe(false);
  expect(offersOnlyBatch({ ...offersBatch('delta', '3', '4'), coverage: 'scope-snapshot', groups: [] })).toBe(false);
  expect(offersOnlyBatch(offersBatch('scope-snapshot', '0', '4'))).toBe(false);
});

it('renders nothing for a delta of desire path chunks alone, and renders as usual when anything else moves', () => {
  const desire = (key: string, upsert: unknown[], remove: string[] = []): SyncV2Batch['groups'][number] => ({
    stream: { kind: 'desire', key, epoch },
    fromRevision: '1',
    toRevision: '2',
    changes: [{ component: 'desirePaths', upsert, remove } as SyncV2Batch['groups'][number]['changes'][number]],
  });
  const cell = { id: '3,5', cellX: 3, cellY: 5, east: true, south: false };
  const batch = (...groups: SyncV2Batch['groups']): SyncV2Batch => ({
    ...offersBatch('delta', '3', '4'),
    groups,
  });
  expect(desireOnlyBatch(batch(desire('0,0', [cell])))).toBe(true);
  expect(desireOnlyBatch(batch(desire('0,0', [cell]), desire('1,0', [], ['40,5'])))).toBe(true);
  // Unchanged streams listed beside it do not count.
  expect(
    desireOnlyBatch(
      batch(
        { stream: { kind: 'village', key: villageId, epoch }, fromRevision: '6', toRevision: '6', changes: [] },
        desire('0,0', [cell]),
      ),
    ),
  ).toBe(true);
  // The offers moving too, or nothing at all, or a snapshot: not a desire-only batch.
  expect(desireOnlyBatch(batch(desire('0,0', [cell]), ...offersBatch('delta', '3', '4').groups))).toBe(false);
  expect(desireOnlyBatch(batch(desire('0,0', [])))).toBe(false);
  expect(desireOnlyBatch({ ...batch(desire('0,0', [cell])), coverage: 'scope-snapshot' })).toBe(false);
  expect(offersOnlyBatch(batch(desire('0,0', [cell])))).toBe(false);
});

it('reopens the session once per distinct set of desire chunks the window needs, and never loops', () => {
  const world = { widthCells: 4096, heightCells: 2048, chunkSize: 32 };
  const region = { originCellX: 4080, originCellY: 2040, width: 64, height: 48 };
  const grown = { ...region, width: 200 };
  const village = (r: typeof region, pathSource?: 'desire') => ({
    ...(pathSource ? { pathSource } : {}),
    region: r,
    world,
  });
  const session = (...keys: string[]) => ({
    subscribedScopes: new Set(['village:x', ...keys.map((k) => `desire:${k}`)]),
  });
  const held = (r: typeof region) => session(...desireScopeKeys(r, world));
  const watch = desireChunkWatch();
  // A village that draws the network, whatever it holds, never reopens for desire chunks.
  expect(watch(session(), village(region))).toBe(false);
  // The session holds what the window needs.
  expect(watch(held(region), village(region, 'desire'))).toBe(false);
  // The window grew (a building placed beyond its chunks): one reopening, asked once however many states come.
  expect(watch(held(region), village(grown, 'desire'))).toBe(true);
  for (let i = 0; i < 20; i++) expect(watch(held(region), village(grown, 'desire'))).toBe(false);
  // The new session holds them: nothing to do, and the memory is cleared.
  expect(watch(held(grown), village(grown, 'desire'))).toBe(false);
  // The server dropped a chunk it has no stream for: the same wish is not asked again, no loop.
  const dropped = session(...desireScopeKeys(grown, world).slice(1));
  expect(watch(dropped, village(grown, 'desire'))).toBe(true);
  for (let i = 0; i < 20; i++) expect(watch(dropped, village(grown, 'desire'))).toBe(false);
  // A window that shrinks back to an earlier set is served again.
  expect(watch(held(grown), village(region, 'desire'))).toBe(true);
  expect(watch(held(grown), village(region, 'desire'))).toBe(false);
  expect(watch(held(region), village(region, 'desire'))).toBe(false);
  expect(watch(held(grown), village(region, 'desire'))).toBe(true);
});

it('renders a delta of desire path chunks alone only for a village that draws them', () => {
  const presentation = (pathSource?: 'routes' | 'desire') => ({ ...(pathSource ? { pathSource } : {}) });
  // The default, the all-goals network: nothing shows the desire chunks, nothing renders.
  expect(desireRendersVillage(presentation())).toBe(false);
  expect(desireRendersVillage(presentation('routes'))).toBe(false);
  // TRAVEL_ROUTES_LEGACY=0: they are the village's routes, a new path shows at once.
  expect(desireRendersVillage(presentation('desire'))).toBe(true);
});

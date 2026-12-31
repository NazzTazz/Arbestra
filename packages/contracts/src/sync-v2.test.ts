import { expect, it } from 'vitest';
import {
  applySyncV2Batch,
  applySyncV2SnapshotPages,
  visibleSyncV2Scope,
  SYNC_V2_PRIVATE_COMPONENTS,
  type SyncV2Batch,
  type SyncV2State,
} from './sync-v2.js';
import { SYNC_V2_SPATIAL_COMPONENTS } from './sync-v2-spatial.js';

const worldId = '11111111-1111-4111-8111-111111111111',
  villageId = '22222222-2222-4222-8222-222222222222';
const epoch = '33333333-3333-4333-8333-333333333333';
const key = `village:${villageId}`;
const empty = (): SyncV2State => ({ worldId, villageId, generation: 1, scopes: new Map() });
const resource = (amount: number) => ({
  code: 'wood',
  displayName: 'Bois',
  iconKey: 'wood',
  amount,
  productionPerHour: 0,
  productionUpdatedAt: '2026-10-21T12:00:00.000Z',
});
function batch(coverage: SyncV2Batch['coverage'], from: string, to: string, amount = 100): SyncV2Batch {
  return {
    protocol: 2,
    worldId,
    villageId,
    generation: 1,
    observedAt: '2026-10-21T12:00:00.000Z',
    coverage,
    groups: [
      {
        stream: { kind: 'village', key: villageId, epoch },
        fromRevision: from,
        toRevision: to,
        changes: [
          { component: 'resources', upsert: [resource(amount)], remove: [] },
          ...(coverage === 'scope-snapshot'
            ? [
                { component: 'processingOrders' as const, upsert: [], remove: [] },
                { component: 'cohorts' as const, upsert: [], remove: [] },
                { component: 'populationSummary' as const, upsert: [], remove: [] },
                { component: 'restHousing' as const, upsert: [], remove: [] },
                { component: 'buildings' as const, upsert: [], remove: [] },
                { component: 'accomplishments' as const, upsert: [], remove: [] },
                { component: 'extractionPools' as const, upsert: [], remove: [] },
                { component: 'gardenPlots' as const, upsert: [], remove: [] },
                { component: 'gardenHarvests' as const, upsert: [], remove: [] },
                { component: 'buildingExpansions' as const, upsert: [], remove: [] },
                { component: 'extractions' as const, upsert: [], remove: [] },
                { component: 'worksites' as const, upsert: [], remove: [] },
                { component: 'exploitationOrders' as const, upsert: [], remove: [] },
                { component: 'marketExchanges' as const, upsert: [], remove: [] },
                { component: 'tradeOffers' as const, upsert: [], remove: [] },
                { component: 'tradeJourneys' as const, upsert: [], remove: [] },
                { component: 'scienceActivities' as const, upsert: [], remove: [] },
                { component: 'scienceContributions' as const, upsert: [], remove: [] },
                { component: 'identity' as const, upsert: [], remove: [] },
                { component: 'infrastructure' as const, upsert: [], remove: [] },
                { component: 'installation' as const, upsert: [], remove: [] },
                { component: 'roadCells' as const, upsert: [], remove: [] },
                { component: 'roadAccessories' as const, upsert: [], remove: [] },
                { component: 'expeditionReceipts' as const, upsert: [], remove: [] },
                { component: 'harvestReceipts' as const, upsert: [], remove: [] },
                { component: 'visitors' as const, upsert: [], remove: [] },
                { component: 'woodDroppedRequests' as const, upsert: [], remove: [] },
              ]
            : []),
        ],
      },
    ],
  };
}
function apply(state: SyncV2State, value: SyncV2Batch) {
  const result = applySyncV2Batch(state, value);
  expect(['applied', 'ignored']).toContain(result.kind);
  return result.state;
}
const initial = () => apply(empty(), batch('scope-snapshot', '0', '40'));
const amount = (state: SyncV2State) =>
  (visibleSyncV2Scope(state.scopes.get(key)!).get('resources:wood') as { amount: number }).amount;

it('keeps ACK effects above a complete base without skipping intervening deltas', () => {
  let state = initial();
  state = apply(state, batch('effects', '40', '43', 75));
  expect(state.scopes.get(key)!.revision).toBe('40');
  state = apply(state, batch('delta', '40', '42', 90));
  expect(amount(state)).toBe(75);
  expect(state.scopes.get(key)!.revision).toBe('42');
  state = apply(state, batch('delta', '42', '43', 75));
  expect(state.scopes.get(key)!.effects.size).toBe(0);
  expect(amount(state)).toBe(75);
});
it('ignores delayed ACKs after SSE and two inverted ACKs, including bigint revisions', () => {
  let state = apply(empty(), batch('scope-snapshot', '0', '9007199254740992'));
  state = apply(state, batch('effects', '9007199254740992', '9007199254740994', 50));
  state = apply(state, batch('effects', '9007199254740992', '9007199254740993', 75));
  expect(amount(state)).toBe(50);
  state = apply(state, batch('delta', '9007199254740992', '9007199254740994', 50));
  state = apply(state, batch('effects', '9007199254740992', '9007199254740993', 75));
  expect(amount(state)).toBe(50);
  expect(state.scopes.get(key)!.revision).toBe('9007199254740994');
});
it('rejects a hole, a new epoch without snapshot and a partial snapshot without changing anything', () => {
  const state = initial();
  for (const message of [
    batch('delta', '41', '42'),
    batch('effects', '40', '41'),
    batch('scope-snapshot', '0', '42'),
  ]) {
    if (message.coverage === 'effects') message.groups[0]!.stream.epoch = worldId;
    if (message.coverage === 'scope-snapshot') message.groups[0]!.changes.pop();
    expect(applySyncV2Batch(state, message)).toEqual({ kind: 'resync', state });
  }
  expect(amount(state)).toBe(100);
});
it('validates the entire batch before publication, including duplicated entity keys', () => {
  const state = initial(),
    message = batch('delta', '40', '41', 75);
  message.groups[0]!.changes.push({ component: 'resources', upsert: [], remove: ['wood'] });
  expect(applySyncV2Batch(state, message)).toEqual({ kind: 'resync', state });
  expect(amount(state)).toBe(100);
});
it('keeps deletion tombstones over an older delta and accepts reappearance', () => {
  let state = initial();
  const removed = batch('effects', '40', '42');
  removed.groups[0]!.changes = [{ component: 'resources', upsert: [], remove: ['wood'] }];
  state = apply(state, removed);
  state = apply(state, batch('delta', '40', '41', 80));
  expect(visibleSyncV2Scope(state.scopes.get(key)!).has('resources:wood')).toBe(false);
  state = apply(state, batch('delta', '41', '43', 20));
  expect(amount(state)).toBe(20);
});
it('ignores old subscription generations and other contexts', () => {
  const state = initial();
  expect(applySyncV2Batch(state, { ...batch('delta', '40', '41'), generation: 0 })).toEqual({ kind: 'ignored', state });
  expect(applySyncV2Batch(state, { ...batch('delta', '40', '41'), worldId: villageId })).toEqual({
    kind: 'ignored',
    state,
  });
});
it('rejects malformed covered data, out-of-range bigint and an unsolicited epoch replacement', () => {
  const state = initial();
  const duplicate = batch('delta', '38', '39');
  duplicate.groups[0]!.changes.push({ component: 'resources', upsert: [], remove: ['wood'] });
  const epochReplacement = batch('scope-snapshot', '0', '1');
  epochReplacement.groups[0]!.stream.epoch = worldId;
  for (const message of [duplicate, epochReplacement, batch('effects', '40', '9223372036854775808')])
    expect(applySyncV2Batch(state, message)).toEqual({ kind: 'resync', state });
});
it('applies private and subscribed spatial groups atomically, including a covered companion group', () => {
  const snapshot = batch('scope-snapshot', '0', '40');
  const spatial = {
    stream: { kind: 'spatial' as const, key: '0,0', epoch },
    fromRevision: '0',
    toRevision: '10',
    changes: SYNC_V2_SPATIAL_COMPONENTS.map((component) => ({ component, upsert: [], remove: [] })),
  };
  snapshot.groups.push(spatial);
  let state = apply({ ...empty(), subscribedScopes: new Set(['spatial:0,0']) }, snapshot);
  const delta = batch('delta', '40', '41', 75);
  delta.groups.push({
    ...spatial,
    fromRevision: '10',
    toRevision: '11',
    changes: [{ component: 'spatialCells', upsert: [{ id: '1,2', cellX: 1, cellY: 2, occupied: true }], remove: [] }],
  });
  state = apply(state, delta);
  expect(state.scopes.get('spatial:0,0')!.revision).toBe('11');
  expect(amount(state)).toBe(75);
  const covered = batch('delta', '40', '41', 75);
  covered.groups.push({
    ...delta.groups[1]!,
    fromRevision: '11',
    toRevision: '12',
    changes: [{ component: 'spatialCells', upsert: [], remove: ['1,2'] }],
  });
  state = apply(state, covered);
  expect(state.scopes.get(key)!.revision).toBe('41');
  expect(state.scopes.get('spatial:0,0')!.revision).toBe('12');
  expect(visibleSyncV2Scope(state.scopes.get('spatial:0,0')!).has('spatialCells:1,2')).toBe(false);
  const hole = batch('delta', '41', '42', 50);
  hole.groups.push({ ...delta.groups[1]!, fromRevision: '13', toRevision: '14' });
  expect(applySyncV2Batch(state, hole)).toEqual({ kind: 'resync', state });
  expect(amount(state)).toBe(75);
  const incompatible = batch('delta', '39', '40', 90);
  incompatible.groups.push({ ...delta.groups[1]!, fromRevision: '12', toRevision: '13' });
  expect(applySyncV2Batch(state, incompatible)).toEqual({ kind: 'resync', state });
});
it('rejects components in the wrong stream and spatial scopes outside the subscription', () => {
  const state = initial(),
    message = batch('delta', '40', '41');
  message.groups[0]!.changes = [{ component: 'spatialCells', upsert: [], remove: [] }];
  expect(applySyncV2Batch(state, message)).toEqual({ kind: 'resync', state });
  message.groups[0]!.stream = { kind: 'spatial', key: '0,0', epoch };
  expect(applySyncV2Batch(state, message)).toEqual({ kind: 'resync', state });
});

it('accepts a village with more than 1024 homes, up to the snapshot bound', () => {
  const homes = (count: number) => {
    const value = batch('scope-snapshot', '0', '40');
    const change = value.groups[0]!.changes.find((item) => item.component === 'restHousing')!;
    change.upsert = Array.from({ length: count }, (_, i) => ({
      buildingId: `44444444-4444-4444-8444-${String(i).padStart(12, '0')}`,
      capacity: 5,
      restingCount: 0,
    }));
    return value;
  };
  expect(applySyncV2Batch(empty(), homes(2000)).kind).toBe('applied');
  expect(applySyncV2Batch(empty(), homes(4097)).kind).toBe('resync');
});

const otherEpoch = '44444444-4444-4444-8444-444444444444';
const code = (index: number) => ({ code: `a${index}`, completedAt: '2026-10-21T12:00:00.000Z' });
/** Accomplishments `from`..`to` in one page; the first page lists the registry. */
function page(from: number, to: number, next: string | null, options: { revision?: string; epoch?: string } = {}) {
  const upsert = Array.from({ length: to - from + 1 }, (_, index) => code(from + index));
  const first = from === 0;
  return {
    protocol: 2,
    worldId,
    villageId,
    generation: 1,
    observedAt: '2026-10-21T12:00:00.000Z',
    coverage: 'scope-snapshot-page',
    next,
    groups: [
      {
        stream: { kind: 'village', key: villageId, epoch: options.epoch ?? epoch },
        fromRevision: '0',
        toRevision: options.revision ?? '5',
        changes: first
          ? SYNC_V2_PRIVATE_COMPONENTS.map((component) => ({
              component,
              upsert: component === 'accomplishments' ? upsert : [],
              remove: [],
            }))
          : [{ component: 'accomplishments', upsert, remove: [] }],
      },
    ],
  };
}
const catchUp = (from = '5', to = '7') => ({
  ...batch('delta', from, to, 42),
  groups: [
    {
      ...batch('delta', from, to, 42).groups[0]!,
      changes: [
        { component: 'resources' as const, upsert: [resource(42)], remove: [] },
        { component: 'accomplishments' as const, upsert: [], remove: ['a1'] },
      ],
    },
  ],
});

it('assembles snapshot pages at the first page revision, then brings them to one version by the delta', () => {
  // 128 accomplishments is the bound of one change: 200 need two pages.
  const pages = [page(0, 127, 'next'), page(128, 199, null, { revision: '6' })];
  const result = applySyncV2SnapshotPages(empty(), pages, catchUp());
  expect(result.kind).toBe('applied');
  const scope = result.state.scopes.get(key)!;
  expect(scope.revision).toBe('7');
  const values = visibleSyncV2Scope(scope);
  expect([...values.keys()].filter((entry) => entry.startsWith('accomplishments:'))).toHaveLength(199);
  expect(values.has('accomplishments:a1')).toBe(false);
  expect(values.get('resources:wood')).toMatchObject({ amount: 42 });
  // An idle catch-up keeps the first page revision.
  expect(applySyncV2SnapshotPages(empty(), pages, catchUp('5', '5')).state.scopes.get(key)?.revision).toBe('5');
});

it('restarts on pages that do not form one snapshot, and never alters the state', () => {
  const state = empty();
  const cases: Array<[string, unknown[], unknown]> = [
    ['later page in another epoch', [page(0, 9, 'next'), page(10, 19, null, { epoch: otherEpoch })], catchUp()],
    ['later page behind the anchor', [page(0, 9, 'next'), page(10, 19, null, { revision: '4' })], catchUp()],
    ['entity on two pages', [page(0, 9, 'next'), page(9, 19, null)], catchUp()],
    ['chain cut short', [page(0, 9, 'next')], catchUp()],
    ['chain past its end', [page(0, 9, null), page(10, 19, null)], catchUp()],
    ['first page without the registry', [page(10, 19, null)], catchUp()],
    ['delta from another revision', [page(0, 9, null)], catchUp('4', '7')],
    ['complete snapshot instead of a delta', [page(0, 9, null)], batch('scope-snapshot', '0', '7')],
    ['delta of another generation', [page(0, 9, null)], { ...catchUp(), generation: 2 }],
  ];
  const tombstone = page(10, 19, null);
  tombstone.groups[0]!.changes[0]!.remove = ['a3'] as never;
  cases.push(['tombstone in a page', [page(0, 9, 'next'), tombstone], catchUp()]);
  for (const [name, pages, delta] of cases) {
    const result = applySyncV2SnapshotPages(state, pages, delta);
    expect(result.kind, name).toBe('restart');
    expect(result.state, name).toBe(state);
  }
});

it('replaces the session state like a snapshot: same epoch only, newer confirmations kept', () => {
  const known = applySyncV2Batch(empty(), batch('scope-snapshot', '0', '3'));
  expect(known.kind).toBe('applied');
  const confirmed = applySyncV2Batch(known.state, { ...batch('effects', '9', '9', 77) });
  expect(confirmed.kind).toBe('applied');
  const pages = [page(0, 9, null)];
  const result = applySyncV2SnapshotPages(confirmed.state, pages, catchUp());
  expect(result.kind).toBe('applied');
  // The confirmation at 9 is newer than the paged state at 7: still overlaid.
  expect(visibleSyncV2Scope(result.state.scopes.get(key)!).get('resources:wood')).toMatchObject({ amount: 77 });
  // A replaced epoch needs a new subscription generation.
  const replaced = applySyncV2SnapshotPages(known.state, [page(0, 9, null, { epoch: otherEpoch })], {
    ...catchUp(),
    groups: [{ ...catchUp().groups[0]!, stream: { kind: 'village', key: villageId, epoch: otherEpoch } }],
  });
  expect(replaced.kind).toBe('resync');
});

it('carries the receipts of the player commands keyed by command, and refuses a malformed receipt', () => {
  const command = '91111111-1111-4111-8111-111111111111',
    gesture = '92222222-2222-4222-8222-222222222222';
  const receipt = {
    kind: 'expedition-receipt' as const,
    commandId: command,
    worldId,
    villageId,
    version: 2,
    receivedAt: '2026-11-01T10:00:00.000Z',
    requestedTarget: { cellX: 3, cellY: 4 },
    status: 'failed' as const,
    code: 'EXPEDITION_EXPIRED',
    message: 'La préparation a dépassé son délai.',
  };
  const harvest = { commandId: gesture, pending: true, accepted: [], refused: [] };
  const delta = (changes: unknown[]) =>
    ({
      protocol: 2,
      worldId,
      villageId,
      generation: 1,
      observedAt: '2026-11-01T10:00:00.000Z',
      coverage: 'delta',
      groups: [{ stream: { kind: 'village', key: villageId, epoch }, fromRevision: '1', toRevision: '2', changes }],
    }) as unknown as SyncV2Batch;
  const based = applySyncV2Batch(empty(), batch('scope-snapshot', '0', '1'));
  if (based.kind !== 'applied') throw Error('The snapshot was not applied');
  const applied = applySyncV2Batch(
    based.state,
    delta([
      { component: 'expeditionReceipts', upsert: [{ id: command, receipt }], remove: [] },
      { component: 'harvestReceipts', upsert: [{ id: gesture, receipt: harvest }], remove: [] },
    ]),
  );
  expect(applied.kind).toBe('applied');
  const visible = visibleSyncV2Scope(applied.state.scopes.get(key)!);
  expect(visible.get(`expeditionReceipts:${command}`)).toEqual({ id: command, receipt });
  expect(visible.get(`harvestReceipts:${gesture}`)).toEqual({ id: gesture, receipt: harvest });
  // A receipt without its kind, or an entity without its command key, is not a receipt.
  for (const upsert of [
    [{ id: command, receipt: { ...receipt, kind: 'other' } }],
    [{ id: 'not-a-command', receipt }],
    [{ receipt }],
  ])
    expect(applySyncV2Batch(based.state, delta([{ component: 'expeditionReceipts', upsert, remove: [] }])).kind).toBe(
      'resync',
    );
});

it('carries more dropped wood requests than the player is shown, and refuses a malformed one', () => {
  const request = (index: number, more: object = {}) => ({
    id: `93333333-3333-4333-8333-${String(index).padStart(12, '0')}`,
    featureId: '94444444-4444-4444-8444-444444444444',
    cellX: 12,
    cellY: 0,
    treeIndices: [0, 7],
    gesture: 'clear',
    reason: 'grown',
    droppedAt: '2026-12-30T10:00:00.000Z',
    ...more,
  });
  const delta = (upsert: unknown[], remove: string[] = []) => {
    const value = batch('delta', '40', '41');
    value.groups[0]!.changes = [{ component: 'woodDroppedRequests', upsert, remove } as never];
    return value;
  };
  const state = initial(),
    applied = applySyncV2Batch(state, delta(Array.from({ length: 1024 }, (_, index) => request(index))));
  expect(applied.kind).toBe('applied');
  const visible = visibleSyncV2Scope(applied.state.scopes.get(key)!);
  expect([...visible.keys()].filter((entry) => entry.startsWith('woodDroppedRequests:'))).toHaveLength(1024);
  expect(visible.get(`woodDroppedRequests:${request(3).id}`)).toEqual(request(3));
  expect(applySyncV2Batch(state, delta([], [request(3).id])).kind).toBe('applied');
  for (const upsert of [
    Array.from({ length: 1025 }, (_, index) => request(index)),
    [request(0, { treeIndices: [] })],
    [request(0, { cellX: undefined })],
    [request(0, { reason: 'other' })],
    [request(0, { gesture: 'burn' })],
    [request(0, { commandId: villageId })],
  ])
    expect(applySyncV2Batch(state, delta(upsert)).kind).toBe('resync');
});

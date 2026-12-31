import { expect, it } from 'vitest';
import { villageStateFromSyncV2 } from './sync-v2-village-state.js';
import type { SyncV2Scope, SyncV2State } from './sync-v2.js';
import type { ResolvedVillagePresentation } from './village-presentation.js';
import {
  WOOD_DROPPED_REQUESTS_MAX,
  WOOD_DROPPED_REQUESTS_MS,
  type WoodDroppedRequest,
} from './wood-dropped-requests.js';

const worldId = '11111111-1111-4111-8111-111111111111',
  villageId = '22222222-2222-4222-8222-222222222222';
const scope = (entries: Array<[string, unknown]>): SyncV2Scope => ({
  epoch: worldId,
  revision: '1',
  base: new Map(entries) as SyncV2Scope['base'],
  effects: new Map(),
});
const at = (minute: number) => new Date(Date.UTC(2026, 9, 22, 12, minute)).toISOString();
const worksite = (index: number) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  resourceCode: 'wood',
  mode: 'cut',
  status: 'completed',
  workerCap: 1,
  deliveredAmount: 0,
  waitReason: null,
  nextWakeAt: null,
  createdAt: at(index),
  targets: [],
  activeExtraction: null,
});

/** A village stream with `entries` beside what every state needs. */
function stateWith(entries: Array<[string, unknown]>, observedAt: string) {
  const sync: SyncV2State = {
    worldId,
    villageId,
    generation: 1,
    scopes: new Map([
      [
        `village:${villageId}`,
        scope([
          [`identity:${villageId}`, { id: villageId, name: 'Fixture', anchorCellX: 0, anchorCellY: 0 }],
          ['populationSummary:*', { id: '*', total: 0 }],
          ['resources:wood', { code: 'wood', amount: 0, productionPerHour: 0, productionUpdatedAt: at(0) }],
          ['resources:carrot', { code: 'carrot', amount: 0, productionPerHour: 0, productionUpdatedAt: null }],
          ...entries,
        ]),
      ],
      ['knowledge:account', scope([['knowledgeScience:*', { id: '*', state: {} }]])],
      [
        `manifest:${worldId}`,
        scope([
          [
            'gameManifest:*',
            { id: '*', world: { widthCells: 64, heightCells: 64 }, buildingTypes: [], factoryEnabled: false },
          ],
        ]),
      ],
    ]),
  };
  const presentation = {
    protocol: 2,
    worldId,
    villageId,
    version: '0'.repeat(64),
    observedAt,
    cells: [],
    travelRoutes: [],
    region: {},
    market: { unlocked: false, deliveryMs: 0, commissionPercent: 30, resources: [] },
  } as unknown as ResolvedVillagePresentation;
  return villageStateFromSyncV2(sync, presentation, observedAt)!;
}

it('shows the 32 most recent worksites, as the historical snapshot', () => {
  const { worksites } = stateWith(
    Array.from({ length: 33 }, (_, index) => [`worksites:${worksite(index).id}`, worksite(index)]),
    at(40),
  ).village;
  expect(worksites).toHaveLength(32);
  expect(worksites[0]!.createdAt).toBe(at(32));
  expect(worksites.some((row) => row.createdAt === at(0))).toBe(false);
});

const dropped = (index: number, droppedAt: string): [string, WoodDroppedRequest] => {
  const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
  return [
    `woodDroppedRequests:${id}`,
    { id, featureId: worldId, cellX: 3, cellY: 5, treeIndices: [index], gesture: 'cut', reason: 'rotted', droppedAt },
  ];
};

it('shows the 64 newest dropped wood requests of the last 30 days, whatever the stream still holds', () => {
  const observed = Date.parse(at(40)),
    shown = (rows: Array<[string, WoodDroppedRequest]>) =>
      stateWith(rows, at(40)).village.woodDroppedRequests?.map((request) => request.treeIndices[0]);
  expect(shown([])).toBeUndefined();
  // Oldest first in the stream; the same instant is told apart by the identifier.
  const rows = Array.from({ length: 70 }, (_, index) =>
    dropped(index, new Date(observed - (70 - index) * 60_000).toISOString()),
  );
  const newest = shown(rows)!;
  expect(newest).toHaveLength(WOOD_DROPPED_REQUESTS_MAX);
  expect(newest[0]).toBe(69);
  expect(newest.at(-1)).toBe(6);
  expect(shown([dropped(2, at(1)), dropped(1, at(1)), dropped(3, at(2))])).toEqual([3, 1, 2]);
  // Nothing is written when a request ages: it leaves by its date alone.
  const age = (ms: number) => new Date(observed - ms).toISOString();
  expect(shown([dropped(1, age(WOOD_DROPPED_REQUESTS_MS)), dropped(2, age(WOOD_DROPPED_REQUESTS_MS + 1))])).toEqual([
    1,
  ]);
  expect(shown([dropped(2, age(WOOD_DROPPED_REQUESTS_MS + 1))])).toBeUndefined();
});

it.each([
  ['closed at level 1', 1, null, 'completed', false],
  ['closed during the works', 1, 2, 'under-construction', false],
  ['open as soon as level 2 is there', 2, null, 'completed', true],
] as const)('keeps the market %s, whatever the last presentation read said', (_, level, targetLevel, status, open) => {
  const hallId = '33333333-3333-4333-8333-333333333333';
  const sync: SyncV2State = {
    worldId,
    villageId,
    generation: 1,
    scopes: new Map([
      [
        `village:${villageId}`,
        scope([
          [`identity:${villageId}`, { id: villageId, name: 'Fixture', anchorCellX: 0, anchorCellY: 0 }],
          ['populationSummary:*', { id: '*', total: 0 }],
          ['resources:wood', { code: 'wood', amount: 0, productionPerHour: 0, productionUpdatedAt: at(0) }],
          ['resources:carrot', { code: 'carrot', amount: 0, productionPerHour: 0, productionUpdatedAt: null }],
          [`buildings:${hallId}`, { id: hallId, type: 'town-hall', level, targetLevel, status }],
        ]),
      ],
      ['knowledge:account', scope([['knowledgeScience:*', { id: '*', state: {} }]])],
      [
        `manifest:${worldId}`,
        scope([
          [
            'gameManifest:*',
            { id: '*', world: { widthCells: 64, heightCells: 64 }, buildingTypes: [], factoryEnabled: false },
          ],
        ]),
      ],
    ]),
  };
  const presentation = {
    protocol: 2,
    worldId,
    villageId,
    version: '0'.repeat(64),
    observedAt: at(40),
    cells: [],
    travelRoutes: [],
    region: {},
    market: { unlocked: !open, deliveryMs: 0, commissionPercent: 30, resources: [] },
  } as unknown as ResolvedVillagePresentation;
  expect(villageStateFromSyncV2(sync, presentation, at(40))!.village.market!.unlocked).toBe(open);
});

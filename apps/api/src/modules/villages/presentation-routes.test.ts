import { expect, it } from 'vitest';
import { villagePresentationIsValid, type VillageState } from '@arbestra/contracts';
import { villagePresentation } from './presentation.js';

const state = (travelRoutes: VillageState['travelRoutes']) =>
  ({
    world: { id: '11111111-1111-4111-8111-111111111111' },
    village: {
      id: '22222222-2222-4222-8222-222222222222',
      market: { unlocked: false, deliveryMs: 1000, commissionPercent: 30, resources: [] },
    },
    serverTime: '2026-12-24T12:00:00.000Z',
    cells: [],
    travelRoutes,
    region: {
      originCellX: 0,
      originCellY: 0,
      width: 2,
      height: 1,
      terrainCodes: [1, 1],
      elevations: [0, 0],
      features: [],
    },
  }) as unknown as VillageState;

it('sends an empty travelRoutes, and a version that does not depend on the routes of the state', () => {
  const route = {
    id: 'b',
    kind: 'building' as const,
    destination: { cellX: 2, cellY: 1 },
    cells: [
      { cellX: 1, cellY: 1 },
      { cellX: 2, cellY: 1 },
    ],
  };
  const bare = villagePresentation(state([])),
    routed = villagePresentation(state([route]));
  // The field stays for the clients whose schema requires it.
  expect(routed.travelRoutes).toEqual([]);
  expect(routed).toEqual(bare);
  expect('pathSource' in routed).toBe(false);
  expect(villagePresentationIsValid(routed)).toBe(true);
});

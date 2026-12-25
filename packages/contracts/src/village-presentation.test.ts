import { expect, it } from 'vitest';
import {
  heldPresentation,
  villagePresentationLayersIsValid,
  type PresentationLayerName,
  type VillagePresentationLayers,
} from './village-presentation.js';

const version = (letter: string) => letter.repeat(64),
  region = { originCellX: 510, originCellY: 0, width: 2, height: 1, terrainCodes: [1, 1], elevations: [0, 0] };
const feature = (remainingAmount: number) =>
  ({ id: '33333333-3333-4333-8333-333333333333', deposit: { remainingAmount } }) as never;
const read = (layers: Partial<VillagePresentationLayers> = {}): VillagePresentationLayers => ({
  protocol: 2,
  worldId: '11111111-1111-4111-8111-111111111111',
  villageId: '22222222-2222-4222-8222-222222222222',
  observedAt: '2026-12-25T12:00:00.000Z',
  ground: { version: version('a'), data: region },
  resources: { version: version('b'), data: [feature(1000)] },
  cells: {
    version: version('c'),
    data: [{ cellX: 510, cellY: 0, canBuild: true, footprint: null, displaysBuilding: false }],
  },
  market: { unlocked: false, deliveryMs: 1000, commissionPercent: 30, resources: [] },
  ...layers,
});
/** The answer to a client that named these layers. */
const omitting = (full: VillagePresentationLayers, ...names: PresentationLayerName[]): VillagePresentationLayers => ({
  ...full,
  ...Object.fromEntries(names.map((name) => [name, { version: full[name].version, data: null }])),
});

it('builds the whole presentation, then changes only the layers received', () => {
  const full = read();
  const first = heldPresentation(null, full)!;
  expect(first.versions).toEqual({ ground: version('a'), resources: version('b'), cells: version('c') });
  expect(first.presentation).toMatchObject({
    region: { ...region, features: full.resources.data },
    cells: full.cells.data,
    market: full.market,
    travelRoutes: [],
  });
  // Nothing changed: the same objects, so nothing derived from them is computed again.
  const same = heldPresentation(first, {
    ...omitting(full, 'ground', 'resources', 'cells'),
    observedAt: '2026-12-25T12:01:00.000Z',
  })!;
  expect(same.presentation.observedAt).toBe('2026-12-25T12:01:00.000Z');
  expect(same.presentation.region).toBe(first.presentation.region);
  expect(same.presentation.cells).toBe(first.presentation.cells);
  expect(same.presentation.travelRoutes).toBe(first.presentation.travelRoutes);
  // A cut tree: the resources alone.
  const cut = heldPresentation(
    same,
    omitting(read({ resources: { version: version('d'), data: [feature(900)] } }), 'ground', 'cells'),
  )!;
  expect(cut.versions).toEqual({ ground: version('a'), resources: version('d'), cells: version('c') });
  expect(cut.presentation.region.features).toEqual([feature(900)]);
  expect(cut.presentation.region.terrainCodes).toBe(first.presentation.region.terrainCodes);
  expect(cut.presentation.cells).toBe(first.presentation.cells);
  expect(first.presentation.region.features).toEqual([feature(1000)]);
  // A shaped ground: the resources held stay in the new window object.
  const shaped = heldPresentation(
    cut,
    omitting(
      read({
        ground: { version: version('e'), data: { ...region, elevations: [2, 0] } },
        resources: { version: version('d'), data: null },
      }),
      'cells',
    ),
  )!;
  expect(shaped.presentation.region.elevations).toEqual([2, 0]);
  expect(shaped.presentation.region.features).toBe(cut.presentation.region.features);
});

it('keeps its own copy of a layer received again in the same version', () => {
  const first = heldPresentation(null, read())!,
    again = heldPresentation(first, structuredClone(read()))!;
  expect(again.presentation.region).toBe(first.presentation.region);
  expect(again.presentation.cells).toBe(first.presentation.cells);
});

it('refuses an answer that omits a layer the client does not hold in that version', () => {
  const full = read(),
    first = heldPresentation(null, full)!;
  for (const name of ['ground', 'resources', 'cells'] as const) {
    expect(heldPresentation(null, omitting(full, name)), name).toBeNull();
    // Changed by the client while the read was on its way, hence without a version.
    const versions = { ...first.versions };
    delete versions[name];
    expect(heldPresentation({ ...first, versions }, omitting(full, name)), name).toBeNull();
    expect(
      heldPresentation(first, { ...full, [name]: { version: version('f'), data: null } }),
      name + ' in another version',
    ).toBeNull();
  }
});

it('accepts a layer only with its version, whole or omitted', () => {
  const full = read({ resources: { version: version('b'), data: [] } });
  expect(villagePresentationLayersIsValid(full)).toBe(true);
  expect(villagePresentationLayersIsValid(omitting(full, 'ground', 'resources', 'cells'))).toBe(true);
  expect(villagePresentationLayersIsValid({ ...full, ground: null })).toBe(false);
  expect(villagePresentationLayersIsValid({ ...full, cells: { data: [] } })).toBe(false);
  expect(villagePresentationLayersIsValid({ ...full, cells: { version: 'v1', data: [] } })).toBe(false);
});

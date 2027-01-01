import { describe, expect, it } from 'vitest';
import type { PlazaElementKind } from './plazas.js';
import {
  PLAZA_ELEMENT_PRICES,
  plazaBill,
  ROAD_ACCESSORY_PRICES,
  roadAccessoriesPrice,
  RoadAccessorySlots,
  quarterKey,
  roadAccessoriesRequestIsValid,
  roadAccessoryCentre,
  roadAccessoryQuarters,
  roadAccessorySubPoints,
  roadAccessoryViews,
  type RoadAccessoryKind,
  type StandingAccessory,
} from './road-accessories.js';

const world = { widthCells: 32, heightCells: 32 };
const cells = (...list: Array<[number, number]>) => list.map(([cellX, cellY]) => ({ cellX, cellY }));
const none = new Set<string>();
const piece = (
  accessory: RoadAccessoryKind,
  quarterX: number,
  quarterY: number,
  quarterTurns = 0,
): StandingAccessory => ({
  accessory,
  quarterX,
  quarterY,
  quarterTurns,
});

describe('road accessories', () => {
  it('follows the grass on both sides of the road, in its own cells', () => {
    expect(new RoadAccessorySlots(cells([5, 5]), world).size).toBe(12);
    // Straight on: four per side and cell, and the two ends.
    expect(new RoadAccessorySlots(cells([5, 5], [6, 5]), world).size).toBe(2 * 8 + 2 * 2);
    // Across the seam of the world.
    expect(new RoadAccessorySlots(cells([0, 0], [31, 0]), world).size).toBe(20);
    // A crossing keeps its four corners; a block has no grass inside.
    expect(new RoadAccessorySlots(cells([5, 5], [4, 5], [6, 5], [5, 4], [5, 6]), world).size).toBe(4 + 4 * 10);
    expect(new RoadAccessorySlots(cells([5, 5], [6, 5], [5, 6], [6, 6]), world).size).toBe(4 * 7);
  });
  it('leaves the way open where a path joins the road, and before a door', () => {
    expect(new RoadAccessorySlots(cells([5, 5]), world, [], new Map([['5:5', 1]])).size).toBe(10);
    // A house below looks up, its door in the middle of the cell: two quarters out of four.
    const door = { outside: { cellX: 5, cellY: 5.375 }, normal: { x: 0, y: -1 } },
      slots = new RoadAccessorySlots(cells([5, 5]), world, [door]);
    expect(slots.size).toBe(10);
    expect([20, 21, 22, 23].map((x) => slots.stands(piece('brazier', x, 23)))).toEqual([true, false, false, true]);
  });
  it('stands beside the road, never on it nor on the next cell', () => {
    const slots = new RoadAccessorySlots(cells([5, 5]), world),
      place = slots.snap({ x: 41, y: 42 }, false, false, none)!;
    expect(roadAccessoryCentre({ ...place, accessory: 'brazier' }, world)).toEqual({ cellX: 5.125, cellY: 5.375 });
    expect(slots.snap({ x: 80, y: 80 }, false, false, none)).toBeNull();
    expect([slots.stands(piece('brazier', 21, 21)), slots.stands(piece('brazier', 24, 23))]).toEqual([false, false]);
  });
  it('lays a bench on two quarters, along the road, facing it or its back to it', () => {
    const slots = new RoadAccessorySlots(cells([4, 5], [5, 5], [6, 5]), world),
      place = slots.snap({ x: 40, y: 44 }, true, false, none)!,
      bench = { ...place, accessory: 'bench' as const };
    expect(place).toEqual({ quarterX: 21, quarterY: 23, quarterTurns: 3 });
    expect(roadAccessoryQuarters(bench, world).map(quarterKey)).toEqual(['21:23', '22:23']);
    expect(roadAccessoryCentre(bench, world)).toEqual({ cellX: 5, cellY: 5.375 });
    expect(roadAccessorySubPoints(bench, world)).toEqual([39, 40, 41].map((x) => ({ x, y: 43 })));
    expect(slots.snap({ x: 40, y: 44 }, true, true, none)!.quarterTurns).toBe(1);
    expect([0, 1, 2, 3].map((quarterTurns) => slots.stands({ ...bench, quarterTurns }))).toEqual([
      false,
      true,
      false,
      true,
    ]);
    // The next one follows on, over the edge of the cell.
    expect(slots.snap({ x: 43, y: 43 }, true, false, new Set(['21:23', '22:23']))!.quarterX).toBe(23);
    // Across the seam of the world.
    expect(roadAccessoryQuarters(piece('bench', 127, 3, 1), world).map(quarterKey)).toEqual(['127:3', '0:3']);
  });
  it('joins hedges, and planters of one profile, into one piece', () => {
    const row = [piece('planter-low', 20, 20), piece('planter-low', 21, 20), piece('planter-low', 22, 20)];
    expect(roadAccessoryViews([...row, piece('planter-high', 23, 20)], world).map((v) => v.model)).toEqual([
      'planter-low-cube-bout',
      'planter-low-cube-droit',
      'planter-low-cube-bout',
      'planter-high-cube-seul',
    ]);
    expect(roadAccessoryViews([piece('bush-round', 5, 5), piece('brazier', 6, 5)], world).map((v) => v.model)).toEqual([
      undefined,
      undefined,
    ]);
  });
  it('turns a round corner towards the pieces it joins', () => {
    const slots = new RoadAccessorySlots(cells([5, 5]), world),
      standing = [piece('bush-cube', 22, 23), piece('bush-cube', 23, 22)],
      turns = slots.quarterTurns({ quarterX: 23, quarterY: 23 }, 'bush-quarter', standing);
    expect(roadAccessoryViews([...standing, piece('bush-quarter', 23, 23, turns)], world)[2]!.model).toBe(
      'hedge-quart-raccorde',
    );
    // Alone in the corner of the grass, it already follows the bend.
    expect(slots.quarterTurns({ quarterX: 23, quarterY: 23 }, 'bush-quarter', [])).toBe(turns);
  });
  it('charges a round corner as the straight piece', () => {
    for (const kind of ['planter-low', 'planter-high'] as const)
      expect(ROAD_ACCESSORY_PRICES[`${kind}-quarter`]).toEqual(ROAD_ACCESSORY_PRICES[kind]);
    expect(ROAD_ACCESSORY_PRICES['bush-quarter']).toEqual(ROAD_ACCESSORY_PRICES['bush-cube']);
  });
  it('charges benches, wells and fountains in worked materials', () => {
    expect(roadAccessoriesPrice('bench', 3)).toEqual({ stone: 0, wood: 0, timber: 6, 'cut-stone': 3 });
    expect(PLAZA_ELEMENT_PRICES.well).toMatchObject({ timber: 4, 'cut-stone': 10 });
    expect(PLAZA_ELEMENT_PRICES.fountain).toEqual({ stone: 0, wood: 0, 'cut-stone': 50 });
    expect(PLAZA_ELEMENT_PRICES.oracle_statue).toEqual({ stone: 0, wood: 0, 'cut-stone': 1000 });
  });
  it('accepts bounded, closed requests only', () => {
    const commandId = '5b7e5b3c-3f0a-4a61-9f0e-0d3c1c1a2b3d',
      place = {
        commandId,
        action: 'place',
        accessory: 'bench',
        places: [{ quarterX: 1, quarterY: 2, quarterTurns: 3 }],
        expectedQuote: { stone: 0, wood: 0, timber: 2, 'cut-stone': 1 },
      };
    expect(roadAccessoriesRequestIsValid(place)).toBe(true);
    expect(roadAccessoriesRequestIsValid({ ...place, accessory: 'fountain' })).toBe(false);
    expect(roadAccessoriesRequestIsValid({ ...place, expectedQuote: { stone: 0, wood: 0, carrot: 1 } })).toBe(false);
    expect(roadAccessoriesRequestIsValid({ ...place, places: Array(257).fill(place.places[0]) })).toBe(false);
    expect(roadAccessoriesRequestIsValid({ ...place, villageId: commandId })).toBe(false);
    expect(roadAccessoriesRequestIsValid({ commandId, action: 'remove', quarters: [] })).toBe(false);
  });

  it('bills a square line by line', () => {
    const anchor = (kind: PlazaElementKind) => ({
        column: 0,
        row: 0,
        span: 1 as const,
        element: { kind, quarterTurns: 0 },
      }),
      { floor, elements, total } = plazaBill({
        // Five paved tiles of sixteen to a cell: rounded up, once. Grass, earth and rubble are free.
        floor: ['stone-1', 'stone-2', 'stone-1', 'stone-1', 'stone-1', 'grass', 'earth', 'rubble'],
        anchors: [anchor('bench'), anchor('brazier'), anchor('bench'), { column: 3, row: 3, span: 1 }],
      });
    expect(floor).toEqual({ stone: 2, wood: 0 });
    expect(elements.map(({ kind, count }) => [kind, count])).toEqual([
      ['bench', 2],
      ['brazier', 1],
    ]);
    expect(total).toEqual({ stone: 4, wood: 1, timber: 4, 'cut-stone': 2 });
  });
});

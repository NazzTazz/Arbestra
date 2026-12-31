import { expect, it } from 'vitest';
import type { VillageState } from '@arbestra/contracts';
import { WoodReach } from './wood-reach';

type Seen = Pick<VillageState, 'cells' | 'world' | 'science'>;
const world = { id: 'w', widthCells: 256, heightCells: 128 };
const village = (buildings: Array<[number, number, string?]>, surveyed?: Array<[number, number]>) =>
  ({
    world,
    cells: buildings.map(([cellX, cellY, state = 'active'], i) => ({
      cellX,
      cellY,
      building: null,
      footprint: { state, buildingId: String(i) },
    })),
    science: surveyed && { surveyed: surveyed.map(([cellX, cellY]) => ({ cellX, cellY })) },
  }) as unknown as Seen;
const at = (cellX: number, cellY = 10) => ({ cellX, cellY });

it('cuts up to 16 cells, clears up to 8, across the edge of the world too', () => {
  const reach = new WoodReach();
  reach.observe(village([[2, 10]]));
  expect([10, 11].map((x) => reach.tier(at(x), 'clear'))).toEqual(['in', 'out']);
  expect([18, 19].map((x) => reach.tier(at(x), 'cut'))).toEqual(['in', 'survey']);
  expect([250, 249].map((x) => reach.tier(at(x), 'clear'))).toEqual(['in', 'out']);
  expect([242, 241].map((x) => reach.tier(at(x), 'cut'))).toEqual(['in', 'survey']);
});

it('cuts a surveyed place at any distance, without any right to clear it', () => {
  const reach = new WoodReach();
  reach.observe(village([[2, 10]], [[60, 10]]));
  expect([reach.tier(at(60), 'cut'), reach.tier(at(60), 'clear')]).toEqual(['in', 'out']);
  expect(reach.tier(at(61), 'cut')).toBe('survey');
});

it('measures a grove once, and again only when buildings or surveyed places change (hot path)', () => {
  const reach = new WoodReach(),
    groves = Array.from({ length: 200 }, (_, i) => at(i)),
    offer = () => groves.forEach((g) => reach.tier(g, 'cut'));
  reach.observe(village([[2, 10]], []));
  offer();
  for (let i = 0; i < 40; i++) {
    // A synchronisation makes new objects that say the same thing.
    reach.observe(village([[2, 10]], []));
    offer();
  }
  expect(reach.measured).toBe(200);
  // A foundation gives no reach, and measures nothing again; a finished building does.
  reach.observe(
    village(
      [
        [2, 10],
        [100, 10, 'reserved'],
      ],
      [],
    ),
  );
  offer();
  expect([reach.measured, reach.tier(at(100), 'cut')]).toEqual([200, 'survey']);
  reach.observe(
    village(
      [
        [2, 10],
        [100, 10],
      ],
      [],
    ),
  );
  expect(reach.tier(at(100), 'cut')).toBe('in');
});

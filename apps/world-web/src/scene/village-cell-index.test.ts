import { expect, it } from 'vitest';
import type { VillageCell, VillageState } from '@arbestra/contracts';
import { planForSite, SitePlans } from './building-plan';
import { VillageCellIndex } from './village-cell-index';

const HOUSES = 60;
const house = (n: number, level = 1): VillageCell =>
  ({
    id: `cell-${n}`,
    cellX: n * 2,
    cellY: 5,
    footprint: { buildingId: `house-${n}` },
    building: {
      id: `house-${n}`,
      type: 'dwelling',
      level,
      targetLevel: null,
      status: 'completed',
      visualLayout: { version: 1, recipe: 'stone-house', entranceFace: '-z', quarterTurns: 0, offset: [0, 0] },
    },
  }) as unknown as VillageCell;
const village = (cells: VillageCell[]) =>
  ({ world: { widthCells: 512, heightCells: 256 }, cells }) as unknown as VillageState;
const ground = () => 1;

/** What an update asks: one index, then the plan of every building. */
function publish(plans: SitePlans, cells: VillageCell[], height: () => number = ground) {
  const state = village(cells),
    index = new VillageCellIndex(cells);
  const result = cells.map((c) => plans.get(state, c, index.footprint(c.building!.id), height));
  plans.retain((id) => index.anchor(id) !== undefined);
  return result;
}

it('sorts the cells by building in one pass', () => {
  let reads = 0;
  const cells = Array.from({ length: HOUSES }, (_, n) => house(n));
  const counted = new Proxy(cells, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    },
  });
  const index = new VillageCellIndex(counted);
  for (const cell of cells) {
    expect(index.footprint(cell.building!.id)).toEqual([cell]);
    expect(index.anchor(cell.building!.id)).toBe(cell);
    expect(index.occupied(cell.id)).toBe(cell);
  }
  expect(reads).toBe(HOUSES);
  expect(index.footprint('unknown')).toEqual([]);
});

it('computes again only the plan of the building that changed', () => {
  const plans = new SitePlans(),
    cells = Array.from({ length: HOUSES }, (_, n) => house(n));
  const first = publish(plans, cells);
  expect(plans.computed).toBe(HOUSES);
  expect(first).toEqual(cells.map((c) => planForSite(village(cells), c, ground)));
  // The scene replaces the walls of a plan it received: the kept plan must not see it.
  first[1]!.murets = [];
  for (let i = 1; i <= 40; i++) {
    cells[0] = house(0, (i % 2) + 1);
    publish(plans, [...cells]);
    expect(plans.computed).toBe(HOUSES + i);
    expect(plans.size).toBe(HOUSES);
  }
  expect(publish(plans, cells)[1]).toEqual(planForSite(village(cells), cells[1]!, ground));
});

it('follows the ground and forgets a demolished building', () => {
  const plans = new SitePlans(),
    cells = [house(0), house(1)];
  publish(plans, cells);
  expect(publish(plans, cells, () => 2)[0]!.base).toBeCloseTo(2.02);
  expect(plans.computed).toBe(4);
  publish(plans, [cells[0]!]);
  expect(plans.size).toBe(1);
});

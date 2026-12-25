import { expect, it } from 'vitest';
import { GARDEN_PLOT_WORK_MS, planVillageGardenTour, villageTripMs } from './village-trips.js';

const world = { widthCells: 512, heightCells: 256 };
const c = (cellX: number, cellY: number) => ({ cellX, cellY });

it('times a trip at one second per cell as the crow flies, √2 for a diagonal one, in whole milliseconds', () => {
  expect(villageTripMs(c(10, 10), c(10, 10), world)).toBe(0);
  expect(villageTripMs(c(10, 10), c(17, 10), world)).toBe(7_000);
  expect(villageTripMs(c(10, 10), c(13, 13), world)).toBe(4_243);
  expect(villageTripMs(c(10, 10), c(12, 15), world)).toBe(5_828);
  expect(villageTripMs(c(12, 15), c(10, 10), world)).toBe(5_828);
});

it('takes the short way round the torus', () => {
  expect(villageTripMs(c(511, 10), c(2, 10), world)).toBe(3_000);
  expect(villageTripMs(c(10, 1), c(10, 254), world)).toBe(3_000);
});

it('chains the plots of a tour in their order, with the work on each and the way home', () => {
  const plan = planVillageGardenTour(c(10, 10), [c(14, 10), c(14, 11)], world)!;
  expect(plan.stops).toEqual([
    { ...c(14, 10), path: [], arrivesAfterMs: 4_000, workEndsAfterMs: 4_000 + GARDEN_PLOT_WORK_MS },
    { ...c(14, 11), path: [], arrivesAfterMs: 65_000, workEndsAfterMs: 125_000 },
  ]);
  expect(plan.returnPath).toEqual([]);
  expect(plan.durationMs).toBe(125_000 + villageTripMs(c(14, 11), c(10, 10), world));
  expect(planVillageGardenTour(c(10, 10), [], world)).toBeNull();
});

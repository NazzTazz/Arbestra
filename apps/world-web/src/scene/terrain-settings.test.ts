import { expect, it } from 'vitest';
import { admissionBudget, TERRAIN_STREAMING } from './terrain-settings';

it('gives a frame more time for the terrain only while units of the view wait, and never beyond its ceiling', () => {
  // Hot path (AGENTS.md, ticket 35): read once a frame, O(1).
  expect(admissionBudget(0)).toBe(TERRAIN_STREAMING.admissionMs);
  // An edit, a turn of the view: a few units, almost the budget that never shows.
  expect(admissionBudget(4)).toBeLessThan(TERRAIN_STREAMING.admissionMs + 0.25);
  // A view that travels: hundreds wait, the ceiling holds.
  expect(admissionBudget(TERRAIN_STREAMING.admissionBacklogUnits)).toBe(TERRAIN_STREAMING.admissionBacklogMs);
  expect(admissionBudget(680)).toBe(TERRAIN_STREAMING.admissionBacklogMs);
  let before = admissionBudget(0);
  for (let queued = 1; queued <= 200; queued++) {
    const budget = admissionBudget(queued);
    expect(budget).toBeGreaterThanOrEqual(before);
    before = budget;
  }
  // Well under the frame budget of AGENTS.md (no frame over 100 ms), whatever waits.
  expect(TERRAIN_STREAMING.admissionBacklogMs).toBeLessThanOrEqual(8);
});

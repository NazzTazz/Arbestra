import { expect, it } from 'vitest';
import { allBuildingAccesses, buildingAccesses, type BuildingAccessState } from './building-access.js';

type Cell = BuildingAccessState['cells'][number];
const building = (id: string, type: string, quarterTurns: number) =>
  ({ id, type, quarterTurns, visualLayout: null }) as unknown as Cell['building'];

it('gives every building the accesses it has alone, across the seam and without a footprint', () => {
  const state: BuildingAccessState = {
    world: { widthCells: 512, heightCells: 256 },
    cells: [
      { cellX: 0, cellY: 10, building: null, footprint: { buildingId: 'campus' } },
      { cellX: 511, cellY: 10, building: building('campus', 'university', 1), footprint: { buildingId: 'campus' } },
      { cellX: 20, cellY: 30, building: building('house', 'dwelling', 2), footprint: null },
      { cellX: 21, cellY: 30, building: null, footprint: null },
    ],
  };
  const all = allBuildingAccesses(state);
  expect(all).toHaveLength(2);
  expect(all).toEqual([...buildingAccesses(state, 'campus'), ...buildingAccesses(state, 'house')]);
});

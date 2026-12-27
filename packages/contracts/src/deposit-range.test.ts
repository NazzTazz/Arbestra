import { describe, expect, it } from 'vitest';
import { depositRangeCells, withinDepositRange } from './deposit-range.js';

describe('deposit range', () => {
  it('marks exactly the cells the direct rule accepts, across both seams', () => {
    const world = { widthCells: 96, heightCells: 64 },
      footprints = [
        { cellX: 0, cellY: 0 },
        { cellX: 1, cellY: 0 },
        { cellX: 95, cellY: 40 },
        { cellX: 50, cellY: 63 },
      ],
      reached = depositRangeCells(footprints, world);
    const differing: string[] = [];
    let inside = 0;
    for (let cellY = 0; cellY < world.heightCells; cellY++)
      for (let cellX = 0; cellX < world.widthCells; cellX++) {
        const expected = withinDepositRange(footprints, { cellX, cellY }, world);
        if (expected) inside++;
        if ((reached[cellY * world.widthCells + cellX] === 1) !== expected) differing.push(`${cellX}:${cellY}`);
      }
    expect(differing).toEqual([]);
    expect(inside).toBeGreaterThan(1000);
    expect(inside).toBeLessThan(96 * 64);
    expect(depositRangeCells([], world).some(Boolean)).toBe(false);
  });
});

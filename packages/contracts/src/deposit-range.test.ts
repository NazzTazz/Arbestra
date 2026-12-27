import { describe, it, expect } from 'vitest';
import { depositRangeCells, withinDepositRange } from './deposit-range.js';
describe('shared exploitation reach', () => {
  for (const cell of [
    { cellX: 140, cellY: 20 },
    { cellX: 511, cellY: 255 },
    { cellX: 0, cellY: 0 },
  ])
    for (const [dx, dy] of [
      [16, 0],
      [0, 16],
      [16, 16],
      [-16, -16],
      [17, 0],
      [0, 17],
    ])
      it(JSON.stringify({ cell, dx, dy }), () => {
        expect(
          withinDepositRange(
            [cell],
            { cellX: (cell.cellX + dx! + 512) % 512, cellY: (cell.cellY + dy! + 256) % 256 },
            { widthCells: 512, heightCells: 256 },
          ),
        ).toBe(Math.max(Math.abs(dx!), Math.abs(dy!)) <= 16);
      });
});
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

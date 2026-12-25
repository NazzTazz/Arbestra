import { describe, expect, it } from 'vitest';
import { GARDEN_SIDE, gardenBlock, GROWTH_RADIUS, growthCandidates } from './growth-plan.js';

describe('growth of a bot village', () => {
  it('tries distinct cells from the town hall outwards, never on it, one cell apart', () => {
    const cells = growthCandidates();
    const rings = cells.map((c) => Math.max(Math.abs(c.x), Math.abs(c.y)));
    expect(new Set(cells.map((c) => `${c.x}:${c.y}`)).size).toBe(cells.length);
    expect(rings).toEqual([...rings].sort((a, b) => a - b));
    expect(rings[0]).toBe(2);
    expect(rings.at(-1)).toBeLessThanOrEqual(GROWTH_RADIUS);
    // Villages stand more than 50 cells apart: a garden block of one never meets the other's.
    expect(2 * (GROWTH_RADIUS + (GARDEN_SIDE - 1) / 2)).toBeLessThan(50);
    expect(cells.every((c) => c.x % 2 === 0 && c.y % 2 === 0)).toBe(true);
  });

  it('lays a garden as a square block, its centre first', () => {
    const block = gardenBlock({ x: 4, y: -6 });
    expect(block[0]).toEqual({ x: 4, y: -6 });
    expect(block).toHaveLength(GARDEN_SIDE ** 2);
    expect(new Set(block.map((c) => `${c.x}:${c.y}`)).size).toBe(block.length);
    expect(block.every((c) => Math.abs(c.x - 4) <= 1 && Math.abs(c.y + 6) <= 1)).toBe(true);
  });
});

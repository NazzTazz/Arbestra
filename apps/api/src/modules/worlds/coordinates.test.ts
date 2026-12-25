import { describe, expect, it } from 'vitest';

import { cellRanges, normalizeCell, toroidalChebyshev, toroidalManhattan, wrappedDelta } from './coordinates.js';

describe('toroidal world coordinates', () => {
  it('normalizes coordinates on both sides of the canonical interval', () => {
    expect(normalizeCell(-1, 2048)).toBe(2047);
    expect(normalizeCell(2048, 2048)).toBe(0);
  });

  it('uses the shortest delta across a seam', () => {
    expect(wrappedDelta(0, 2047, 2048)).toBe(1);
    expect(wrappedDelta(2047, 0, 2048)).toBe(-1);
  });

  it('computes Manhattan and Chebyshev distance across both seams', () => {
    expect(toroidalManhattan(0, 0, 2047, 1023, 2048, 1024)).toBe(2);
    expect(toroidalChebyshev(0, 0, 2047, 1023, 2048, 1024)).toBe(1);
  });

  it('splits a window at the edge of an axis, once at most', () => {
    expect(cellRanges(10, 4, 32)).toEqual([[10, 14]]);
    expect(cellRanges(28, 4, 32)).toEqual([[28, 32]]);
    expect(cellRanges(28, 6, 32)).toEqual([
      [28, 32],
      [0, 2],
    ]);
    expect(cellRanges(-3, 5, 32)).toEqual([
      [29, 32],
      [0, 2],
    ]);
    // A window as large as the world is the whole axis, never twice the same cell.
    expect(cellRanges(7, 32, 32)).toEqual([[0, 32]]);
    expect(cellRanges(7, 33, 32)).toEqual([[0, 32]]);
  });
});

import { describe, expect, it } from 'vitest';
import { chooseCamp, outwardCells } from './visits.js';

const world = { widthCells: 128, heightCells: 96 };
const cell = (cellX: number, cellY: number) => ({ cellX, cellY });
const host = (villageId: string, cellX: number, cellY: number) => ({ villageId, cellX, cellY });

describe('the stop of an expedition', () => {
  it('keeps the first village crossed and camps where the way comes closest to its buildings', () => {
    const outward = [cell(8, 8), cell(54, 8), cell(100, 8)];
    const camp = chooseCamp(outward, world, [host('b', 80, 9), host('a', 50, 18), host('a', 50, 30)]);
    expect(camp).toEqual({ hostVillageId: 'a', cell: cell(50, 8), progress: 42 / 92 });
  });
  it('counts sixteen cells, not one more', () => {
    const outward = [cell(8, 8), cell(54, 8), cell(100, 8)];
    expect(chooseCamp(outward, world, [host('a', 50, 24)])?.cell).toEqual(cell(50, 8));
    expect(chooseCamp(outward, world, [host('a', 50, 25)])).toBeNull();
    expect(chooseCamp(outward, world, [])).toBeNull();
  });
  it('sees a neighbour across the edge of the world', () => {
    const camp = chooseCamp([cell(120, 2), cell(10, 2)], world, [host('a', 4, 90)]);
    expect(camp).toEqual({ hostVillageId: 'a', cell: cell(4, 2), progress: 12 / 18 });
  });
  it('spreads a compressed and fractional way by its length', () => {
    const cells = outwardCells([cell(8, 7.5), cell(8, 7), cell(12, 7), cell(15, 10)], world);
    expect(cells[0]).toEqual({ cell: cell(8, 8), progress: 0 });
    expect(cells.at(-1)).toEqual({ cell: cell(15, 10), progress: 1 });
    for (let i = 1; i < cells.length; i++) expect(cells[i]!.progress).toBeGreaterThan(cells[i - 1]!.progress);
    expect(cells.find((c) => c.cell.cellX === 12)!.progress).toBeCloseTo(4.5 / (4.5 + Math.hypot(3, 3)));
  });
  it('stays at the door when nothing is walked', () => {
    expect(chooseCamp([cell(8, 8)], world, [host('a', 9, 9)])).toMatchObject({ progress: 0 });
  });
});

import { spawnDelta } from './spawn-map.js';
import { wrapClimate } from './world-climate.js';
export const DEPOSIT_EXPLOITATION_RANGE = 16;
/** Historical Chebyshev reach from completed footprint cell centres, not path length. */
export function withinDepositRange(
  cells: readonly { cellX: number; cellY: number }[],
  target: { cellX: number; cellY: number },
  world: { widthCells: number; heightCells: number },
): boolean {
  return cells.some(
    (c) =>
      Math.max(
        Math.abs(spawnDelta(target.cellX, c.cellX, world.widthCells)),
        Math.abs(spawnDelta(target.cellY, c.cellY, world.heightCells)),
      ) <= DEPOSIT_EXPLOITATION_RANGE,
  );
}
/** The same answer for many targets: every cell in reach is marked once, by its row-major index. */
export function depositRangeCells(
  cells: readonly { cellX: number; cellY: number }[],
  { widthCells, heightCells }: { widthCells: number; heightCells: number },
): Uint8Array {
  const reached = new Uint8Array(widthCells * heightCells),
    range = DEPOSIT_EXPLOITATION_RANGE;
  for (const { cellX, cellY } of cells)
    for (let dy = -range; dy <= range; dy++) {
      const row = wrapClimate(cellY + dy, heightCells) * widthCells;
      for (let dx = -range; dx <= range; dx++) reached[row + wrapClimate(cellX + dx, widthCells)] = 1;
    }
  return reached;
}

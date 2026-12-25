/** Where a bot village tries to grow (pure): cells around its town hall, ring
 * by ring. The game decides; a refused cell is skipped. */
export interface Offset {
  x: number;
  y: number;
}
/** Villages stand more than 50 cells apart: half of it, less the terrain halo. */
export const GROWTH_RADIUS = 23;
/** Side of a garden block, in cells. */
export const GARDEN_SIDE = 3;

/** Every second cell from the nearest ring outwards: a free cell remains
 * between two buildings, for the leveling of their surroundings. */
export function growthCandidates(radius = GROWTH_RADIUS): Offset[] {
  const cells: Offset[] = [];
  for (let y = -radius; y <= radius; y++)
    for (let x = -radius; x <= radius; x++)
      if (x % 2 === 0 && y % 2 === 0 && Math.max(Math.abs(x), Math.abs(y)) >= 2) cells.push({ x, y });
  const ring = (c: Offset) => Math.max(Math.abs(c.x), Math.abs(c.y));
  return cells.sort((a, b) => ring(a) - ring(b) || Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
}

/** A square of plots around the candidate cell, its centre first. */
export function gardenBlock(center: Offset): Offset[] {
  const half = (GARDEN_SIDE - 1) / 2,
    cells: Offset[] = [center];
  for (let y = -half; y <= half; y++)
    for (let x = -half; x <= half; x++) if (x || y) cells.push({ x: center.x + x, y: center.y + y });
  return cells;
}

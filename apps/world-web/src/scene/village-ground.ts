import type { TravelCell } from '@arbestra/contracts';

/**
 * One cell in each chunk the village region touches, a cell of margin around it: where its
 * buildings, inhabitants, roads and fires read their ground. The terrain streams in units of
 * 4 × 4 cells, about one a frame while the view travels: a key over the whole loaded world changed
 * at almost every frame and redid the village each time, however far the new ground was (ticket 35).
 * The region follows the buildings only: `beyond` adds the chunks of what the village draws or
 * walks further out (roads, routes).
 */
export function regionChunkCells(
  region: { originCellX: number; originCellY: number; width: number; height: number },
  world: { widthCells: number; heightCells: number; chunkSize: number },
  margin = 1,
  beyond: Iterable<TravelCell> = [],
): TravelCell[] {
  const size = world.chunkSize,
    axis = (origin: number, length: number, cells: number) => {
      const count = Math.max(1, Math.ceil(cells / size)),
        chunks = new Set<number>();
      for (
        let c = Math.floor((origin - margin) / size);
        c <= Math.floor((origin + length - 1 + margin) / size) && chunks.size < count;
        c++
      )
        chunks.add(((c % count) + count) % count);
      return [...chunks];
    };
  const columns = axis(region.originCellX, region.width, world.widthCells),
    rows = axis(region.originCellY, region.height, world.heightCells);
  const cells = rows.flatMap((row) => columns.map((column) => ({ cellX: column * size, cellY: row * size }))),
    across = Math.max(1, Math.ceil(world.widthCells / size)),
    down = Math.max(1, Math.ceil(world.heightCells / size)),
    wrap = (value: number, count: number) => ((Math.floor(value / size) % count) + count) % count,
    seen = new Set(cells.map((cell) => (cell.cellY / size) * across + cell.cellX / size));
  for (const cell of beyond) {
    const column = wrap(cell.cellX, across),
      row = wrap(cell.cellY, down);
    if (seen.has(row * across + column)) continue;
    seen.add(row * across + column);
    cells.push({ cellX: column * size, cellY: row * size });
  }
  return cells;
}

/** The revisions of these chunks, in order: it changes only when one of them does. O(chunks of the village). */
export function groundKey(cells: readonly TravelCell[], revision: (cellX: number, cellY: number) => number): string {
  let key = '';
  for (const cell of cells) key += `${revision(cell.cellX, cell.cellY)},`;
  return key;
}

import { expect, it } from 'vitest';
import { groundKey, regionChunkCells } from './village-ground';

const world = { widthCells: 512, heightCells: 256, chunkSize: 32 };
const chunks = (cells: ReturnType<typeof regionChunkCells>) => cells.map((c) => `${c.cellX / 32}:${c.cellY / 32}`);

it('lists the chunks a village region touches, a cell of margin around it', () => {
  // Cells 224 to 287 by 192 to 223: two chunks, and the margin reaches no other.
  expect(chunks(regionChunkCells({ originCellX: 225, originCellY: 193, width: 62, height: 30 }, world))).toEqual([
    '7:6',
    '8:6',
  ]);
  // A region flush with its chunk reads the vertices it shares with the neighbours.
  expect(chunks(regionChunkCells({ originCellX: 224, originCellY: 192, width: 32, height: 32 }, world))).toEqual([
    '6:5',
    '7:5',
    '8:5',
    '6:6',
    '7:6',
    '8:6',
    '6:7',
    '7:7',
    '8:7',
  ]);
});

it('follows a region across both seams of the torus, each chunk once', () => {
  expect(chunks(regionChunkCells({ originCellX: 500, originCellY: 250, width: 40, height: 20 }, world))).toEqual([
    '15:7',
    '0:7',
    '15:0',
    '0:0',
  ]);
  // A region as wide as the world: every column once, never twice.
  const all = regionChunkCells({ originCellX: 10, originCellY: 0, width: 512, height: 8 }, world);
  expect(new Set(chunks(all)).size).toBe(all.length);
  expect(all).toHaveLength(16 * 2);
});

it('adds the chunks of what the village draws beyond its region, each once', () => {
  const region = { originCellX: 225, originCellY: 193, width: 62, height: 30 };
  expect(
    chunks(
      regionChunkCells(region, world, 1, [
        { cellX: 230, cellY: 200 },
        { cellX: 300, cellY: 200 },
        { cellX: 319, cellY: 223 },
        { cellX: -1, cellY: 256 },
      ]),
    ),
  ).toEqual(['7:6', '8:6', '9:6', '15:0']);
});

it('keeps the village key through ground published anywhere else (ticket 35)', () => {
  const cells = regionChunkCells({ originCellX: 225, originCellY: 193, width: 62, height: 30 }, world),
    revisions = new Map<string, number>(),
    revision = (x: number, y: number) => revisions.get(`${x / 32}:${y / 32}`) ?? 0;
  let reads = 0;
  const key = () =>
    groundKey(cells, (x, y) => {
      reads++;
      return revision(x, y);
    });
  const before = key();
  // Forty chunks stream in far from the village, one unit of ground after the other.
  let changes = 0;
  for (let unit = 0; unit < 40 * 64; unit++) {
    const chunk = `${12 + (unit % 4)}:${1 + (Math.floor(unit / 4) % 3)}`;
    revisions.set(chunk, (revisions.get(chunk) ?? 0) + 1);
    if (key() !== before) changes++;
  }
  expect(changes).toBe(0);
  // Two reads a key, however much ground the world holds.
  expect(reads).toBe((40 * 64 + 1) * 2);
  revisions.set('8:6', 1);
  expect(key()).not.toBe(before);
});

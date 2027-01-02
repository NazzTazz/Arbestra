import type { PlazaElementKind } from '@arbestra/contracts';

/** The « place de l'Oracle », 3 x 3, drawn by Tristan in the trial on 1 January 2027: as they left it. Its floor
 * is small stone throughout. */
/** One letter per tile, row 0 first: 0 light, 1 natural. */
export const ORACLE_TINTS = [
  '000000000000',
  '000000000000',
  '001111111100',
  '001000000100',
  '001011110100',
  '001011110100',
  '001011110100',
  '001011110100',
  '001000000100',
  '001111111100',
  '000000000000',
  '000000000000',
];
/** Column, row, quarter turns, in the order they were put down. The benches were drawn on squares of two tiles:
 * `benchStrip` gives each the strip along its back. */
type Spot = [column: number, row: number, quarterTurns: number];
export const ORACLE: ReadonlyArray<readonly [PlazaElementKind, readonly Spot[]]> = [
  ['oracle_statue', [[5, 5, 3]]],
  [
    'bench',
    [
      [3, 1, 1],
      [7, 1, 1],
      [1, 3, 0],
      [1, 7, 0],
      [3, 9, 3],
      [7, 9, 3],
      [9, 7, 2],
      [9, 3, 2],
    ],
  ],
  [
    'brazier',
    [
      [9, 2, 3],
      [2, 2, 2],
      [2, 9, 1],
      [9, 9, 0],
    ],
  ],
  [
    'planter-low',
    [
      [1, 1, 2],
      [1, 10, 1],
      [10, 10, 0],
      [10, 1, 3],
    ],
  ],
];

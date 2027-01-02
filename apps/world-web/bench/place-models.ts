import {
  plazaAnchorDepth,
  plazaElementShape,
  plazaElementSpan,
  plazaFloor,
  plazaTints,
  PLAZA_SIZES,
  type PlazaAnchor,
  type PlazaElementKind,
  type PlazaRecipe,
  type PlazaSize,
  type PlazaSurface,
  type PlazaTint,
} from '@arbestra/contracts';
import { FRENCH_GARDEN } from './jardin-a-la-francaise';
import { MAZE } from './labyrinthe';
import { ORACLE, ORACLE_TINTS } from './place-de-l-oracle';
import { PARVIS, PARVIS_FLOOR } from './parvis';

/** The squares drawn by hand that the trial offers as models, and how their benches are read. No scene here:
 * the tests read them too. */

export const blank = (size: PlazaSize): PlazaRecipe => ({
  size,
  floor: plazaFloor(size, 'stone-1'),
  tints: plazaTints(size),
  anchors: [],
});
/** A bench drawn on a square of two tiles, as all were until 1 January 2027, takes the strip along its back.
 * It does not move: its model already stood there. */
export function benchStrip(anchor: PlazaAnchor): PlazaAnchor {
  const { column, row, element } = anchor;
  if (element?.kind !== 'bench' || anchor.span !== 2 || plazaAnchorDepth(anchor) !== 2) return anchor;
  const turns = element.quarterTurns;
  // Its back is on the side it turns away from: the far column when it faces −x, the far row when it faces −y.
  return {
    column: column + (turns === 2 ? 1 : 0),
    row: row + (turns === 3 ? 1 : 0),
    ...plazaElementShape('bench', turns),
    element,
  };
}
/** An element where a square of its size would start: a bench then keeps to the back of that square. */
export const standing = (kind: PlazaElementKind, column: number, row: number, quarterTurns = 0): PlazaAnchor =>
  benchStrip({ column, row, span: plazaElementSpan(kind), element: { kind, quarterTurns } });

type Drawn = ReadonlyArray<readonly [PlazaElementKind, ReadonlyArray<readonly [number, number, number]>]>;
const anchorsOf = (drawn: Drawn) =>
  drawn.flatMap(([kind, spots]) => spots.map(([column, row, turns]) => standing(kind, column, row, turns)));

/** The square drawn for the university (parvis.ts). */
export function parvis(): PlazaRecipe {
  const surfaces: Record<string, PlazaSurface> = { '1': 'stone-1', '2': 'stone-2', '.': 'grass' };
  return {
    ...blank(PLAZA_SIZES[6]),
    floor: PARVIS_FLOOR.flatMap((row) => [...row].map((letter) => surfaces[letter]!)),
    anchors: anchorsOf(PARVIS),
  };
}
/** The square of the Oracle (place-de-l-oracle.ts). */
export function oracleSquare(): PlazaRecipe {
  const tints: Record<string, PlazaTint> = { '0': 'light', '1': 'natural' };
  return {
    ...blank(PLAZA_SIZES[0]),
    tints: ORACLE_TINTS.flatMap((row) => [...row].map((letter) => tints[letter]!)),
    anchors: anchorsOf(ORACLE),
  };
}
/** The « jardin à la française » (jardin-a-la-francaise.ts). */
export const frenchGarden = (): PlazaRecipe => ({
  ...blank(PLAZA_SIZES[1]),
  anchors: FRENCH_GARDEN.map(([kind, column, row, turns]) => standing(kind, column, row, turns)),
});
/** The maze (labyrinthe.ts). */
export const maze = (): PlazaRecipe => ({
  ...blank(PLAZA_SIZES[4]),
  anchors: MAZE.map(([column, row, turns]) => standing('bush-cube', column, row, turns)),
});

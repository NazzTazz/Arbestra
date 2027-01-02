import type { PlazaJoinedFamily, PlazaJoinedShape } from '@arbestra/contracts';

/** Which model of the bench draws a piece of hedge or planter, once `plazaJoinedPieces` has said its shape. No
 * scene here: a test reads it against the files. */

const NAMES: Record<PlazaJoinedFamily, string> = {
  hedge: 'buisson',
  'planter-low': 'bac-bas',
  'planter-high': 'bac-haut',
};
/** A round piece that ends a row joins it by one flat side or by the other: two shapes, each the mirror image
 * of the other. The files of the bench hold one of them per family (`buissons.py` and `bacs.py` export what
 * their own trial squares used); the game's file holds both. */
const ROUND_END: Record<PlazaJoinedFamily, PlazaJoinedShape> = {
  hedge: 'quart-bout-a',
  'planter-low': 'quart-bout-b',
  'planter-high': 'quart-bout-b',
};
/** The node to copy, and whether to draw it mirrored across the diagonal that goes through its round corner. */
export function joinedModel(family: PlazaJoinedFamily, shape: PlazaJoinedShape): { node: string; mirrored: boolean } {
  const drawn = shape === 'quart-bout-a' || shape === 'quart-bout-b' ? ROUND_END[family] : shape;
  return { node: `${NAMES[family]}-${drawn}-pres`, mirrored: drawn !== shape };
}

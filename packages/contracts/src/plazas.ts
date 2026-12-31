import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { RoadCellSurfaceSchema } from './road-cells.js';

/** Recipe of a square (docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md §6): a size,
 * a surface and what stands on its anchors. Never a 3D file.
 *
 * Frame: the centre of the square is the origin, lengths are in cells, x and y
 * grow like the world's cells. Quarter turns go from +x towards +y.
 *
 * - `centre`: one large element;
 * - `band`: the planting band, one quarter of a cell wide inside the border,
 *   cut into quarters of a cell. `column` and `row` count them from the lowest
 *   x and y. The middle cell of each side has no slot: that is what keeps any
 *   square open to walkers, so no path is ever checked on a recipe;
 * - `inner`: one small element per corner, 3 × 3 only (corners 0 to 3 are
 *   (+,+), (−,+), (−,−) and (+,−)). */
export const PLAZA_SIZES = [2, 3] as const;
export type PlazaSize = (typeof PLAZA_SIZES)[number];
/** Slots per cell along the band. */
export const PLAZA_SLOTS_PER_CELL = 4;
/** Distance of an inner anchor to the centre, on both axes. */
const INNER_OFFSET = 15 / 16;

/** Width of each element, in cells: it alone decides which anchors take it. */
export const PLAZA_ELEMENT_WIDTHS = {
  fountain: 0.98,
  'bush-cube': 0.25,
  'bush-quarter': 0.25,
  'bush-round': 0.25,
  brazier: 0.25,
} as const;
export type PlazaElementKind = keyof typeof PLAZA_ELEMENT_WIDTHS;
export const PLAZA_ELEMENT_KINDS = Object.keys(PLAZA_ELEMENT_WIDTHS) as PlazaElementKind[];

const slot = Type.Integer({ minimum: 0, maximum: Math.max(...PLAZA_SIZES) * PLAZA_SLOTS_PER_CELL - 1 });
export const PlazaAnchorSchema = Type.Union([
  Type.Object({ at: Type.Literal('centre') }, { additionalProperties: false }),
  Type.Object({ at: Type.Literal('band'), column: slot, row: slot }, { additionalProperties: false }),
  Type.Object(
    { at: Type.Literal('inner'), corner: Type.Integer({ minimum: 0, maximum: 3 }) },
    { additionalProperties: false },
  ),
]);
export type PlazaAnchor = Static<typeof PlazaAnchorSchema>;
export const PlazaElementSchema = Type.Object(
  {
    kind: Type.Union(PLAZA_ELEMENT_KINDS.map((value) => Type.Literal(value))),
    anchor: PlazaAnchorSchema,
    quarterTurns: Type.Integer({ minimum: 0, maximum: 3 }),
  },
  { additionalProperties: false },
);
export type PlazaElement = Static<typeof PlazaElementSchema>;
export const PlazaRecipeSchema = Type.Object(
  {
    size: Type.Union(PLAZA_SIZES.map((value) => Type.Literal(value))),
    surface: RoadCellSurfaceSchema,
    /** At most every anchor of the largest square: 28 in the band, 4 inner, 1 centre. */
    elements: Type.Array(PlazaElementSchema, { maxItems: 33 }),
  },
  { additionalProperties: false },
);
export type PlazaRecipe = Static<typeof PlazaRecipeSchema>;

/** Widest element an anchor takes, or null where this size has no such anchor. */
export function plazaAnchorCapacity(size: PlazaSize, anchor: PlazaAnchor): number | null {
  if (anchor.at === 'centre') return size === 3 ? 1 : 0.5;
  if (anchor.at === 'inner') return size === 3 ? 0.25 : null;
  const last = size * PLAZA_SLOTS_PER_CELL - 1,
    { column, row } = anchor;
  if (column > last || row > last) return null;
  if (column !== 0 && column !== last && row !== 0 && row !== last) return null;
  // One cell stays free in the middle of each side; the rest belongs to a corner.
  const corner = (last + 1 - PLAZA_SLOTS_PER_CELL) / 2,
    entrance = (index: number) => index >= corner && index <= last - corner;
  return entrance(column) || entrance(row) ? null : 1 / PLAZA_SLOTS_PER_CELL;
}

/** Where an anchor stands, from the centre of the square. */
export function plazaAnchorPosition(size: PlazaSize, anchor: PlazaAnchor): { x: number; y: number } {
  if (anchor.at === 'centre') return { x: 0, y: 0 };
  if (anchor.at === 'inner')
    return {
      x: anchor.corner === 0 || anchor.corner === 3 ? INNER_OFFSET : -INNER_OFFSET,
      y: anchor.corner < 2 ? INNER_OFFSET : -INNER_OFFSET,
    };
  const along = (index: number) => (index + 0.5) / PLAZA_SLOTS_PER_CELL - size / 2;
  return { x: along(anchor.column), y: along(anchor.row) };
}

/** Every anchor of a square, centre first. */
export function plazaAnchors(size: PlazaSize): PlazaAnchor[] {
  const result: PlazaAnchor[] = [{ at: 'centre' }],
    side = size * PLAZA_SLOTS_PER_CELL;
  for (let corner = 0; corner < 4; corner++) result.push({ at: 'inner', corner });
  for (let row = 0; row < side; row++)
    for (let column = 0; column < side; column++) result.push({ at: 'band', column, row });
  return result.filter((anchor) => plazaAnchorCapacity(size, anchor) !== null);
}

const anchorKey = (anchor: PlazaAnchor) =>
  anchor.at === 'centre'
    ? 'centre'
    : anchor.at === 'inner'
      ? `inner:${anchor.corner}`
      : `band:${anchor.column}:${anchor.row}`;

export type PlazaRefusalCode = 'RECIPE_MALFORMED' | 'ANCHOR_MISSING' | 'ANCHOR_OCCUPIED' | 'ELEMENT_TOO_LARGE';
/** First reason to refuse a recipe, or null. The server decides with it; an editor only proposes what passes. */
export function plazaRecipeRefusal(value: unknown): PlazaRefusalCode | null {
  if (!Value.Check(PlazaRecipeSchema, value)) return 'RECIPE_MALFORMED';
  const taken = new Set<string>();
  for (const { kind, anchor } of value.elements) {
    const capacity = plazaAnchorCapacity(value.size, anchor),
      key = anchorKey(anchor);
    if (capacity === null) return 'ANCHOR_MISSING';
    if (PLAZA_ELEMENT_WIDTHS[kind] > capacity) return 'ELEMENT_TOO_LARGE';
    if (taken.has(key)) return 'ANCHOR_OCCUPIED';
    taken.add(key);
  }
  return null;
}

/** Shapes of a hedge, with the sides they join before any turn (0 +x, 1 +y, 2 −x, 3 −y).
 * Same table as `FORMES` in blender-elements/accessoires/buissons.py. */
export const HEDGE_SHAPES = {
  'cube-seul': [],
  'cube-bout': [0],
  'cube-droit': [0, 2],
  'cube-angle': [2, 3],
  'cube-t': [0, 1, 2],
  'cube-croix': [0, 1, 2, 3],
  'quart-seul': [],
  'quart-bout-a': [2],
  'quart-bout-b': [3],
  'quart-raccorde': [2, 3],
} as const satisfies Record<string, readonly number[]>;
export type HedgeShape = keyof typeof HEDGE_SHAPES;
export interface HedgePiece {
  shape: HedgeShape;
  anchor: Extract<PlazaAnchor, { at: 'band' }>;
  quarterTurns: number;
}
const STEPS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;

/** The shape of each cube and quarter bush of the band, inferred from its
 * neighbours like a road cell. The player only chooses the kind. */
export function plazaHedges(recipe: PlazaRecipe): HedgePiece[] {
  const bushes = new Map<string, PlazaElement>();
  for (const element of recipe.elements)
    if (element.anchor.at === 'band' && (element.kind === 'bush-cube' || element.kind === 'bush-quarter'))
      bushes.set(anchorKey(element.anchor), element);
  // A cube joins on every side; a quarter only on its two flat ones.
  const joins = (element: PlazaElement | undefined, side: number) =>
    !!element &&
    (element.kind === 'bush-cube' ||
      side === (2 + element.quarterTurns) % 4 ||
      side === (3 + element.quarterTurns) % 4);
  const pieces: HedgePiece[] = [];
  for (const element of bushes.values()) {
    if (element.anchor.at !== 'band') continue;
    const anchor = element.anchor,
      sides = STEPS.flatMap(([dx, dy], side) => {
        const neighbour = bushes.get(`band:${anchor.column + dx}:${anchor.row + dy}`);
        return joins(element, side) && joins(neighbour, (side + 2) % 4) ? [side] : [];
      }).join(),
      family = element.kind === 'bush-cube' ? 'cube' : 'quart',
      turns = element.kind === 'bush-cube' ? [0, 1, 2, 3] : [element.quarterTurns];
    find: for (const quarterTurns of turns)
      for (const [shape, base] of Object.entries(HEDGE_SHAPES) as Array<[HedgeShape, readonly number[]]>)
        if (
          shape.startsWith(family) &&
          base
            .map((side) => (side + quarterTurns) % 4)
            .sort()
            .join() === sides
        ) {
          pieces.push({ shape, anchor, quarterTurns });
          break find;
        }
  }
  return pieces;
}

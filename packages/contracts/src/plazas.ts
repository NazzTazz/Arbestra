import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { ROAD_CELL_SURFACES } from './road-cells.js';

/** Recipe of a square (docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md §6): a size,
 * a painted floor, anchors and what stands on them. Never a 3D file.
 *
 * Everything lies on tiles of a quarter of a cell. `column` and `row` count
 * them from the lowest x and y; both grow like the world's cells. Quarter turns
 * go from +x towards +y.
 *
 * The author puts anchors anywhere, except in the middle cell of each side, and
 * villagers must be able to walk from any entrance to any other. An anchor
 * counts as full even when empty: whoever takes a shared square may fill it
 * without ever closing it. */
export const PLAZA_SIZES = [2, 3] as const;
export type PlazaSize = (typeof PLAZA_SIZES)[number];
export const PLAZA_TILES_PER_CELL = 4;
/** Side of an anchor, in tiles: small, medium, large. */
export const PLAZA_ANCHOR_SPANS = [1, 2, 4] as const;
export type PlazaAnchorSpan = (typeof PLAZA_ANCHOR_SPANS)[number];

/** What a tile is made of: the surfaces of the roads, or the grass left as it is. */
export const PLAZA_SURFACES = ['grass', ...ROAD_CELL_SURFACES] as const;
export type PlazaSurface = (typeof PLAZA_SURFACES)[number];

/** Shades of a floor tile, whatever its surface. Light ones: the client mixes them into the surface. */
export const PLAZA_TINTS = ['natural', 'light', 'dark', 'ochre', 'brick', 'moss', 'slate', 'plum'] as const;
export type PlazaTint = (typeof PLAZA_TINTS)[number];

/** Width of each element, in cells: it alone decides which anchors take it. */
export const PLAZA_ELEMENT_WIDTHS = {
  fountain: 0.98,
  'bush-cube': 0.25,
  'bush-quarter': 0.25,
  'bush-round': 0.25,
  brazier: 0.25,
  bench: 0.3,
  well: 0.48,
  'planter-low': 0.25,
  'planter-low-quarter': 0.25,
  'planter-high': 0.25,
  'planter-high-quarter': 0.25,
} as const;
export type PlazaElementKind = keyof typeof PLAZA_ELEMENT_WIDTHS;
export const PLAZA_ELEMENT_KINDS = Object.keys(PLAZA_ELEMENT_WIDTHS) as PlazaElementKind[];
/** The smallest anchor that takes an element: the one made under it when it is put on bare floor. */
export const plazaElementSpan = (kind: PlazaElementKind): PlazaAnchorSpan =>
  PLAZA_ANCHOR_SPANS.find((span) => PLAZA_ELEMENT_WIDTHS[kind] <= span / PLAZA_TILES_PER_CELL)!;

export const plazaSide = (size: PlazaSize) => size * PLAZA_TILES_PER_CELL;
const LARGEST = plazaSide(3),
  SMALLEST = plazaSide(2),
  tile = Type.Integer({ minimum: 0, maximum: LARGEST - 1 });
export const PlazaElementSchema = Type.Object(
  {
    kind: Type.Union(PLAZA_ELEMENT_KINDS.map((value) => Type.Literal(value))),
    quarterTurns: Type.Integer({ minimum: 0, maximum: 3 }),
  },
  { additionalProperties: false },
);
export type PlazaElement = Static<typeof PlazaElementSchema>;
export const PlazaAnchorSchema = Type.Object(
  {
    column: tile,
    row: tile,
    span: Type.Union(PLAZA_ANCHOR_SPANS.map((value) => Type.Literal(value))),
    element: Type.Optional(PlazaElementSchema),
  },
  { additionalProperties: false },
);
export type PlazaAnchor = Static<typeof PlazaAnchorSchema>;
export const PlazaRecipeSchema = Type.Object(
  {
    size: Type.Union(PLAZA_SIZES.map((value) => Type.Literal(value))),
    /** One surface per tile, row after row. */
    floor: Type.Array(Type.Union(PLAZA_SURFACES.map((value) => Type.Literal(value))), {
      minItems: SMALLEST ** 2,
      maxItems: LARGEST ** 2,
    }),
    /** One tint per tile, in the same order. */
    tints: Type.Array(Type.Union(PLAZA_TINTS.map((value) => Type.Literal(value))), {
      minItems: SMALLEST ** 2,
      maxItems: LARGEST ** 2,
    }),
    /** In the order they were put down: the last one that closes the way is the one to move. */
    anchors: Type.Array(PlazaAnchorSchema, { maxItems: LARGEST ** 2 }),
  },
  { additionalProperties: false },
);
export type PlazaRecipe = Static<typeof PlazaRecipeSchema>;

export const plazaFloor = (size: PlazaSize, surface: PlazaSurface): PlazaSurface[] =>
  Array.from({ length: plazaSide(size) ** 2 }, () => surface);

export const plazaTints = (size: PlazaSize, tint: PlazaTint = 'natural'): PlazaTint[] =>
  Array.from({ length: plazaSide(size) ** 2 }, () => tint);

/** Centre of an anchor, in cells from the centre of the square. */
export function plazaAnchorPosition(size: PlazaSize, anchor: PlazaAnchor): { x: number; y: number } {
  const along = (index: number) => (index + anchor.span / 2) / PLAZA_TILES_PER_CELL - size / 2;
  return { x: along(anchor.column), y: along(anchor.row) };
}
/** The tiles an anchor covers, as indices of the floor. */
export function plazaAnchorTiles(size: PlazaSize, anchor: PlazaAnchor): number[] {
  const side = plazaSide(size),
    tiles: number[] = [];
  for (let row = anchor.row; row < anchor.row + anchor.span; row++)
    for (let column = anchor.column; column < anchor.column + anchor.span; column++) tiles.push(row * side + column);
  return tiles;
}
/** The four entrances, in the order −y, +x, +y, −x: the border tiles of the middle cell of each side. */
export function plazaEntrances(size: PlazaSize): number[][] {
  const side = plazaSide(size),
    first = (side - PLAZA_TILES_PER_CELL) / 2,
    along = Array.from({ length: PLAZA_TILES_PER_CELL }, (_, i) => first + i);
  return [
    along.map((column) => column),
    along.map((row) => row * side + side - 1),
    along.map((column) => (side - 1) * side + column),
    along.map((row) => row * side),
  ];
}
const STEPS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
/** Free tiles next to a tile, by their sides: a villager is narrower than one tile. */
export function plazaTileNeighbours(size: PlazaSize, index: number, blocked: ReadonlySet<number>): number[] {
  const side = plazaSide(size),
    column = index % side,
    row = Math.floor(index / side);
  return STEPS.flatMap(([dx, dy]) => {
    const [x, y] = [column + dx, row + dy],
      next = y * side + x;
    return x < 0 || y < 0 || x >= side || y >= side || blocked.has(next) ? [] : [next];
  });
}
function entrancesJoined(size: PlazaSize, blocked: ReadonlySet<number>): boolean {
  const [start, ...others] = plazaEntrances(size),
    seen = new Set([start![0]!]),
    queue = [start![0]!];
  for (let next = queue.pop(); next !== undefined; next = queue.pop())
    for (const neighbour of plazaTileNeighbours(size, next, blocked))
      if (!seen.has(neighbour)) {
        seen.add(neighbour);
        queue.push(neighbour);
      }
  return others.every((entrance) => seen.has(entrance[0]!));
}
/** Indices of the anchors that close the way between two entrances: put down in
 * order, each one that would cut the square is counted here and left out, so
 * that taking them all away opens it again. An editor shows them in red.
 * Expects anchors that stand inside the square and off its entrances. */
export function plazaBlockers(recipe: Pick<PlazaRecipe, 'size' | 'anchors'>): number[] {
  const all = new Set(recipe.anchors.flatMap((anchor) => plazaAnchorTiles(recipe.size, anchor)));
  if (entrancesJoined(recipe.size, all)) return [];
  const blocked = new Set<number>(),
    blockers: number[] = [];
  recipe.anchors.forEach((anchor, index) => {
    const tiles = plazaAnchorTiles(recipe.size, anchor);
    for (const each of tiles) blocked.add(each);
    if (entrancesJoined(recipe.size, blocked)) return;
    for (const each of tiles) blocked.delete(each);
    blockers.push(index);
  });
  return blockers;
}

export interface PlazaPoint {
  x: number;
  y: number;
}
/** Half a villager, and the room a route keeps from an obstacle when it can (cells). */
export const PLAZA_WALKER_RADIUS = 0.1;
const ROUTE_CLEARANCE = 0.34,
  ROUTE_PASSES = 160,
  ROUTE_LAST_PASSES = 12;
/** The low corners of the covered tiles, x then y: read thousands of times per route. */
function tileCorners(size: PlazaSize, blocked: ReadonlySet<number>): Float64Array {
  const side = plazaSide(size),
    corners = new Float64Array(blocked.size * 2);
  let at = 0;
  for (const index of blocked) {
    corners[at++] = (index % side) / PLAZA_TILES_PER_CELL - size / 2;
    corners[at++] = Math.floor(index / side) / PLAZA_TILES_PER_CELL - size / 2;
  }
  return corners;
}
/** The way from the nearest covered tile to a point, and its length (0 inside one). */
function awayFromTiles(point: PlazaPoint, corners: Float64Array) {
  const width = 1 / PLAZA_TILES_PER_CELL;
  let nearest = Infinity,
    x = 0,
    y = 0;
  for (let i = 0; i < corners.length; i += 2) {
    const left = corners[i]!,
      low = corners[i + 1]!,
      dx = point.x - Math.min(Math.max(point.x, left), left + width),
      dy = point.y - Math.min(Math.max(point.y, low), low + width),
      squared = dx * dx + dy * dy;
    if (squared >= nearest) continue;
    nearest = squared;
    x = dx;
    y = dy;
  }
  return { distance: Math.sqrt(nearest), x, y };
}
/** Distance from a point to the nearest covered tile, 0 inside one. */
export const plazaClearance = (size: PlazaSize, point: PlazaPoint, blocked: ReadonlySet<number>): number =>
  awayFromTiles(point, tileCorners(size, blocked)).distance;
/** A point turned around the centre, from +x towards +y. */
function turned({ x, y }: PlazaPoint, quarterTurns: number): PlazaPoint {
  for (let i = 0; i < quarterTurns % 4; i++) [x, y] = [-y || 0, x];
  return { x, y };
}
/** How villagers cross the square, in cells from its centre: towards +x, +y, −x, then −y;
 * then how they turn to the entrance on their right, in the same order. A turn is walked both ways.
 * Straight lines, bent only around the anchors in their way. Both sides of an obstacle
 * are often as short: everyone then keeps to their right. Each way is worked out as if it went
 * towards +x, so a symmetrical square gets symmetrical routes.
 * The anchors that close the way are left out: a route then runs into them. */
export function plazaRoutes(recipe: Pick<PlazaRecipe, 'size' | 'anchors'>): PlazaPoint[][] {
  const { size } = recipe,
    side = plazaSide(size),
    blockers = new Set(plazaBlockers(recipe)),
    covered = recipe.anchors.flatMap((anchor, index) => (blockers.has(index) ? [] : plazaAnchorTiles(size, anchor))),
    entrances = plazaEntrances(size),
    centre = (index: number): PlazaPoint => ({
      x: ((index % side) + 0.5) / PLAZA_TILES_PER_CELL - size / 2,
      y: (Math.floor(index / side) + 0.5) / PLAZA_TILES_PER_CELL - size / 2,
    }),
    tileOf = ({ x, y }: PlazaPoint) =>
      Math.floor((y + size / 2) * PLAZA_TILES_PER_CELL) * side + Math.floor((x + size / 2) * PLAZA_TILES_PER_CELL),
    start = { x: -size / 2, y: 0 };
  const across = (blocked: ReadonlySet<number>, turning: boolean): PlazaPoint[] => {
    const end = turning ? { x: 0, y: -size / 2 } : { x: size / 2, y: 0 },
      ends = new Set(entrances[turning ? 0 : 1]),
      /** How far a point stands to the left of the straight line, in cells. */
      aside = ({ x, y }: PlazaPoint) => (turning ? (x + y + size / 2) * Math.SQRT1_2 : y);
    const corners = tileCorners(size, blocked),
      clearance = (point: PlazaPoint) => awayFromTiles(point, corners).distance,
      between = (a: PlazaPoint, b: PlazaPoint, t: number) => ({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      }),
      steps = side * 2;
    if (
      Array.from({ length: steps }, (_, i) => between(start, end, i / steps)).every(
        (p) => clearance(p) >= PLAZA_WALKER_RADIUS,
      )
    )
      return [start, end];
    // Cheapest way over the tiles, which would rather not brush against an obstacle.
    // The left half costs a little more: too little for a detour, enough to choose between equals.
    const price = (index: number) => {
        const point = centre(index);
        return (
          (clearance(point) < 0.2 ? 1.6 : 1) +
          (aside(point) > 1e-9 ? 0.01 : 0) +
          // Every staircase to a turn is as long: the one along the line is the short one.
          (turning ? Math.abs(aside(point)) * 0.1 : 0)
        );
      },
      cost = new Map(entrances[3]!.map((index) => [index, price(index)])),
      before = new Map<number, number>(),
      open = new Set(cost.keys());
    let arrival = -1;
    while (open.size) {
      let next = -1;
      for (const index of open) if (next < 0 || cost.get(index)! < cost.get(next)!) next = index;
      open.delete(next);
      if (ends.has(next)) {
        arrival = next;
        break;
      }
      for (const neighbour of plazaTileNeighbours(size, next, blocked)) {
        const total = cost.get(next)! + price(neighbour);
        if (total >= (cost.get(neighbour) ?? Infinity)) continue;
        cost.set(neighbour, total);
        before.set(neighbour, next);
        open.add(neighbour);
      }
    }
    const tiles: number[] = [];
    for (let at: number | undefined = arrival; at !== undefined && at >= 0; at = before.get(at)) tiles.unshift(at);
    const bends = [start, ...tiles.map(centre), end];
    let points = bends.flatMap((point, i) => (i ? [between(bends[i - 1]!, point, 0.5), point] : [point]));
    // Then the staircase becomes a rubber band: pulled straight by its neighbours, pushed off by the obstacles.
    for (let pass = 0; pass < ROUTE_PASSES; pass++)
      points = points.map((point, i) => {
        if (!i || i === points.length - 1) return point;
        const eased = between(point, between(points[i - 1]!, points[i + 1]!, 0.5), 0.5),
          { distance, x, y } = awayFromTiles(point, corners),
          // The last passes only smooth: the push leaves small zigzags.
          push =
            pass < ROUTE_PASSES - ROUTE_LAST_PASSES && distance && distance < ROUTE_CLEARANCE
              ? ((ROUTE_CLEARANCE - distance) * 0.12) / distance
              : 0,
          moved = { x: eased.x + x * push, y: eased.y + y * push };
        return clearance(moved) >= Math.min(PLAZA_WALKER_RADIUS * 1.1, distance) ? moved : point;
      });
    return points;
  };
  return [false, true].flatMap((turning) =>
    [0, 1, 2, 3].map((heading) =>
      across(new Set(covered.map((index) => tileOf(turned(centre(index), 4 - heading)))), turning).map((point) =>
        turned(point, heading),
      ),
    ),
  );
}

export type PlazaRefusalCode =
  | 'RECIPE_MALFORMED'
  | 'ANCHOR_OUTSIDE'
  | 'ENTRANCE_BLOCKED'
  | 'ANCHOR_OVERLAP'
  | 'ELEMENT_TOO_LARGE'
  | 'PASSAGE_BLOCKED';
/** First reason to refuse a recipe, or null. The server decides with it. */
export function plazaRecipeRefusal(value: unknown): PlazaRefusalCode | null {
  if (!Value.Check(PlazaRecipeSchema, value)) return 'RECIPE_MALFORMED';
  const side = plazaSide(value.size),
    entrances = new Set(plazaEntrances(value.size).flat()),
    taken = new Set<number>();
  if (value.floor.length !== side ** 2 || value.tints.length !== side ** 2) return 'RECIPE_MALFORMED';
  for (const anchor of value.anchors) {
    if (anchor.column + anchor.span > side || anchor.row + anchor.span > side) return 'ANCHOR_OUTSIDE';
    const tiles = plazaAnchorTiles(value.size, anchor);
    if (tiles.some((each) => entrances.has(each))) return 'ENTRANCE_BLOCKED';
    if (tiles.some((each) => taken.has(each))) return 'ANCHOR_OVERLAP';
    if (anchor.element && PLAZA_ELEMENT_WIDTHS[anchor.element.kind] > anchor.span / PLAZA_TILES_PER_CELL)
      return 'ELEMENT_TOO_LARGE';
    for (const each of tiles) taken.add(each);
  }
  return plazaBlockers(value).length ? 'PASSAGE_BLOCKED' : null;
}

/** Shapes of a hedge or a planter, with the sides they join before any turn (0 +x, 1 +y, 2 −x, 3 −y).
 * Same table as `FORMES` in blender-elements/accessoires/buissons.py. */
export const PLAZA_JOINED_SHAPES = {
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
/** What joins its neighbours, always within its own family: a square piece on
 * every side, a quarter round only on its two flat ones. */
const JOINING: Partial<Record<PlazaElementKind, { family: PlazaJoinedFamily; quarter: boolean }>> = {
  'bush-cube': { family: 'hedge', quarter: false },
  'bush-quarter': { family: 'hedge', quarter: true },
  'planter-low': { family: 'planter-low', quarter: false },
  'planter-low-quarter': { family: 'planter-low', quarter: true },
  'planter-high': { family: 'planter-high', quarter: false },
  'planter-high-quarter': { family: 'planter-high', quarter: true },
};
export type PlazaJoinedFamily = 'hedge' | 'planter-low' | 'planter-high';
export type PlazaJoinedShape = keyof typeof PLAZA_JOINED_SHAPES;
export interface PlazaJoinedPiece {
  family: PlazaJoinedFamily;
  shape: PlazaJoinedShape;
  column: number;
  row: number;
  quarterTurns: number;
}

/** The shape of each piece of hedge or planter, inferred from its neighbours
 * like a road cell: planters in a row make one long one. The player only
 * chooses the kind. On a larger anchor, a piece stands alone. */
export function plazaJoinedPieces(recipe: Pick<PlazaRecipe, 'size' | 'anchors'>): PlazaJoinedPiece[] {
  const pieces = recipe.anchors.flatMap(({ column, row, span, element }) => {
      const joining = element && JOINING[element.kind];
      return joining ? [{ ...joining, column, row, span, turns: element.quarterTurns }] : [];
    }),
    small = new Map(pieces.filter(({ span }) => span === 1).map((piece) => [`${piece.column}:${piece.row}`, piece])),
    opens = (piece: (typeof pieces)[number], side: number) =>
      !piece.quarter || side === (2 + piece.turns) % 4 || side === (3 + piece.turns) % 4;
  return pieces.map((piece) => {
    const { family, quarter, column, row, span } = piece,
      sides = STEPS.flatMap(([dx, dy], side) => {
        const neighbour = span === 1 ? small.get(`${column + dx}:${row + dy}`) : undefined;
        return neighbour?.family === family && opens(piece, side) && opens(neighbour, (side + 2) % 4) ? [side] : [];
      }).join();
    for (const quarterTurns of quarter ? [piece.turns] : [0, 1, 2, 3])
      for (const [shape, base] of Object.entries(PLAZA_JOINED_SHAPES) as Array<[PlazaJoinedShape, readonly number[]]>)
        if (
          shape.startsWith(quarter ? 'quart' : 'cube') &&
          base
            .map((side) => (side + quarterTurns) % 4)
            .sort()
            .join() === sides
        )
          return { family, shape, column, row, quarterTurns };
    throw new Error(`No shape joins the sides ${sides}`);
  });
}

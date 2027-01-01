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
 * The author puts anchors anywhere. The middle cell of each side is an entrance,
 * closed by what stands in it; one at least stays open, and villagers must be
 * able to walk between all those that do. An anchor counts as full even when empty: whoever takes a shared square may fill it
 * without ever closing it. */
/** Cells along x and y. Odd sides only, so that each one has a middle cell for its entrance; the long side
 * lies along x, and the square is turned when it is put down. */
export const PLAZA_SIZES = [
  { width: 3, depth: 3 },
  { width: 5, depth: 3 },
  { width: 7, depth: 3 },
  { width: 9, depth: 3 },
  { width: 5, depth: 5 },
  { width: 7, depth: 5 },
  { width: 9, depth: 5 },
] as const;
export type PlazaSize = (typeof PLAZA_SIZES)[number];
/** Any rectangle: a size, or a size seen from another side. */
interface Extent {
  width: number;
  depth: number;
}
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
  /** 1 unit by 1.08, at 2.5 units a cell. */
  oracle_statue: 0.44,
} as const;
export type PlazaElementKind = keyof typeof PLAZA_ELEMENT_WIDTHS;
export const PLAZA_ELEMENT_KINDS = Object.keys(PLAZA_ELEMENT_WIDTHS) as PlazaElementKind[];
/** The smallest anchor that takes an element: the one made under it when it is put on bare floor. */
export const plazaElementSpan = (kind: PlazaElementKind): PlazaAnchorSpan =>
  PLAZA_ANCHOR_SPANS.find((span) => PLAZA_ELEMENT_WIDTHS[kind] <= span / PLAZA_TILES_PER_CELL)!;

export const plazaColumns = ({ width }: Extent) => width * PLAZA_TILES_PER_CELL;
export const plazaRows = ({ depth }: Extent) => depth * PLAZA_TILES_PER_CELL;
export const plazaTileCount = (size: Extent) => plazaColumns(size) * plazaRows(size);
const COUNTS = PLAZA_SIZES.map(plazaTileCount),
  perTile = { minItems: Math.min(...COUNTS), maxItems: Math.max(...COUNTS) },
  tile = (most: number) => Type.Integer({ minimum: 0, maximum: most - 1 });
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
    column: tile(Math.max(...PLAZA_SIZES.map(plazaColumns))),
    row: tile(Math.max(...PLAZA_SIZES.map(plazaRows))),
    span: Type.Union(PLAZA_ANCHOR_SPANS.map((value) => Type.Literal(value))),
    element: Type.Optional(PlazaElementSchema),
  },
  { additionalProperties: false },
);
export type PlazaAnchor = Static<typeof PlazaAnchorSchema>;
export const PlazaRecipeSchema = Type.Object(
  {
    size: Type.Union(
      PLAZA_SIZES.map(({ width, depth }) =>
        Type.Object({ width: Type.Literal(width), depth: Type.Literal(depth) }, { additionalProperties: false }),
      ),
    ),
    /** One surface per tile, row after row. */
    floor: Type.Array(Type.Union(PLAZA_SURFACES.map((value) => Type.Literal(value))), perTile),
    /** One tint per tile, in the same order. */
    tints: Type.Array(Type.Union(PLAZA_TINTS.map((value) => Type.Literal(value))), perTile),
    /** In the order they were put down: the last one that closes the way is the one to move. */
    anchors: Type.Array(PlazaAnchorSchema, { maxItems: perTile.maxItems }),
  },
  { additionalProperties: false },
);
export type PlazaRecipe = Omit<Static<typeof PlazaRecipeSchema>, 'size'> & { size: PlazaSize };

export const plazaFloor = (size: PlazaSize, surface: PlazaSurface): PlazaSurface[] =>
  Array.from({ length: plazaTileCount(size) }, () => surface);

export const plazaTints = (size: PlazaSize, tint: PlazaTint = 'natural'): PlazaTint[] =>
  Array.from({ length: plazaTileCount(size) }, () => tint);

/** Centre of an anchor, in cells from the centre of the square. */
export function plazaAnchorPosition(size: PlazaSize, anchor: PlazaAnchor): { x: number; y: number } {
  const along = (index: number, cells: number) => (index + anchor.span / 2) / PLAZA_TILES_PER_CELL - cells / 2;
  return { x: along(anchor.column, size.width), y: along(anchor.row, size.depth) };
}
/** The tiles an anchor covers, as indices of the floor. */
export function plazaAnchorTiles(size: PlazaSize, anchor: PlazaAnchor): number[] {
  const columns = plazaColumns(size),
    tiles: number[] = [];
  for (let row = anchor.row; row < anchor.row + anchor.span; row++)
    for (let column = anchor.column; column < anchor.column + anchor.span; column++) tiles.push(row * columns + column);
  return tiles;
}
/** The four entrances, open or not, in the order −y, +x, +y, −x: the border tiles of the middle cell of each side. */
export function plazaEntrances(size: Extent): number[][] {
  const columns = plazaColumns(size),
    rows = plazaRows(size),
    middle = (tiles: number) =>
      Array.from({ length: PLAZA_TILES_PER_CELL }, (_, i) => (tiles - PLAZA_TILES_PER_CELL) / 2 + i);
  return [
    middle(columns),
    middle(rows).map((row) => row * columns + columns - 1),
    middle(columns).map((column) => (rows - 1) * columns + column),
    middle(rows).map((row) => row * columns),
  ];
}
const STEPS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
/** The covered tiles of a rectangle: 1 under an anchor. */
interface Cover {
  size: Extent;
  columns: number;
  rows: number;
  tiles: Uint8Array;
}
function coverOf(size: Extent, covered: Iterable<number> = []): Cover {
  const tiles = new Uint8Array(plazaTileCount(size));
  for (const index of covered) tiles[index] = 1;
  return { size, columns: plazaColumns(size), rows: plazaRows(size), tiles };
}
/** Free tiles next to a tile, by their sides: a villager is narrower than one tile. */
function freeNeighbours({ columns, rows, tiles }: Cover, index: number): number[] {
  const column = index % columns,
    row = (index - column) / columns,
    free: number[] = [];
  for (const [dx, dy] of STEPS) {
    const x = column + dx,
      y = row + dy;
    if (x >= 0 && y >= 0 && x < columns && y < rows && !tiles[y * columns + x]) free.push(y * columns + x);
  }
  return free;
}
/** Every tile one can walk to from a free one. */
function reachedFrom(cover: Cover, start: number): Uint8Array {
  const seen = new Uint8Array(cover.tiles.length),
    queue = [start];
  seen[start] = 1;
  for (let next = queue.pop(); next !== undefined; next = queue.pop())
    for (const neighbour of freeNeighbours(cover, next))
      if (!seen[neighbour]) {
        seen[neighbour] = 1;
        queue.push(neighbour);
      }
  return seen;
}
/** The two tiles in the middle of an entrance: one goes in between them. */
const doorway = (entrance: readonly number[]) => entrance.slice(1, 3);
const openIn = (cover: Cover) =>
  plazaEntrances(cover.size).map((entrance) => doorway(entrance).every((each) => !cover.tiles[each]));
/** Which entrances are left open, in the order of `plazaEntrances`. Covering the middle of one closes it: a park
 * may keep a single one. */
export const plazaOpenEntrances = (recipe: Pick<PlazaRecipe, 'size' | 'anchors'>): boolean[] =>
  openIn(
    coverOf(
      recipe.size,
      recipe.anchors.flatMap((anchor) => plazaAnchorTiles(recipe.size, anchor)),
    ),
  );
/** One entrance at least, and a way between all those left open. */
function entrancesJoined(cover: Cover): boolean {
  const open = openIn(cover),
    [start, ...others] = plazaEntrances(cover.size).filter((_, side) => open[side]);
  if (!start) return false;
  const seen = reachedFrom(cover, start[1]!);
  return others.every((entrance) => seen[entrance[1]!]);
}
/** Indices of the anchors that close the way between two open entrances, or the last entrance: put down in
 * order, each one that would is counted here and left out, so that taking them
 * all away opens the square again. An editor shows them in red.
 * Expects anchors that stand inside the square. */
export function plazaBlockers(recipe: Pick<PlazaRecipe, 'size' | 'anchors'>): number[] {
  const all = recipe.anchors.flatMap((anchor) => plazaAnchorTiles(recipe.size, anchor));
  if (entrancesJoined(coverOf(recipe.size, all))) return [];
  const cover = coverOf(recipe.size),
    blockers: number[] = [];
  recipe.anchors.forEach((anchor, index) => {
    const tiles = plazaAnchorTiles(recipe.size, anchor);
    for (const each of tiles) cover.tiles[each] = 1;
    if (entrancesJoined(cover)) return;
    for (const each of tiles) cover.tiles[each] = 0;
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
/** The way from the nearest covered tile to a point, and its length: 0 inside one, `Infinity` past two tiles,
 * further than anyone asks. Read thousands of times per route: only the tiles around the point are. */
function awayFromTiles({ x, y }: PlazaPoint, { size, columns, rows, tiles }: Cover) {
  const width = 1 / PLAZA_TILES_PER_CELL,
    column = Math.floor((x + size.width / 2) * PLAZA_TILES_PER_CELL),
    row = Math.floor((y + size.depth / 2) * PLAZA_TILES_PER_CELL);
  let nearest = Infinity,
    awayX = 0,
    awayY = 0;
  for (let j = Math.max(0, row - 2); j <= Math.min(rows - 1, row + 2); j++)
    for (let i = Math.max(0, column - 2); i <= Math.min(columns - 1, column + 2); i++) {
      if (!tiles[j * columns + i]) continue;
      const left = i * width - size.width / 2,
        low = j * width - size.depth / 2,
        dx = x - Math.min(Math.max(x, left), left + width),
        dy = y - Math.min(Math.max(y, low), low + width),
        squared = dx * dx + dy * dy;
      if (squared >= nearest) continue;
      nearest = squared;
      awayX = dx;
      awayY = dy;
    }
  return { distance: Math.sqrt(nearest), x: awayX, y: awayY };
}
/** Distance from a point to the nearest covered tile: 0 inside one, `Infinity` past two tiles. */
export const plazaClearance = (size: PlazaSize, point: PlazaPoint, blocked: Iterable<number>): number =>
  awayFromTiles(point, coverOf(size, blocked)).distance;
/** A point turned around the centre, from +x towards +y. */
function turned({ x, y }: PlazaPoint, quarterTurns: number): PlazaPoint {
  for (let i = 0; i < quarterTurns % 4; i++) [x, y] = [-y || 0, x];
  return { x, y };
}
/** How villagers cross the square, in cells from its centre: towards +x, +y, −x, then −y;
 * then how they turn to the entrance on their right, in the same order. A turn is walked both ways.
 * A way from or to a closed entrance is empty.
 * Straight lines, bent only around the anchors in their way. Both sides of an obstacle
 * are often as short: everyone then keeps to their right. Each way is worked out as if it went
 * towards +x, so a symmetrical square gets symmetrical routes.
 * The anchors that close the way are left out: a route then runs into them. */
export function plazaRoutes(recipe: Pick<PlazaRecipe, 'size' | 'anchors'>): PlazaPoint[][] {
  const { size } = recipe,
    blockers = new Set(plazaBlockers(recipe)),
    covered = recipe.anchors.flatMap((anchor, index) => (blockers.has(index) ? [] : plazaAnchorTiles(size, anchor)));
  const centre = (index: number, { width, depth }: Extent): PlazaPoint => ({
      x: ((index % (width * PLAZA_TILES_PER_CELL)) + 0.5) / PLAZA_TILES_PER_CELL - width / 2,
      y: (Math.floor(index / (width * PLAZA_TILES_PER_CELL)) + 0.5) / PLAZA_TILES_PER_CELL - depth / 2,
    }),
    tileOf = ({ x, y }: PlazaPoint, { width, depth }: Extent) =>
      Math.floor((y + depth / 2) * PLAZA_TILES_PER_CELL) * width * PLAZA_TILES_PER_CELL +
      Math.floor((x + width / 2) * PLAZA_TILES_PER_CELL);
  const across = (cover: Cover, way: 'across' | 'turn'): PlazaPoint[] => {
    const { width, depth } = cover.size,
      start = { x: -width / 2, y: 0 },
      entrances = plazaEntrances(cover.size).map((entrance) => entrance.filter((each) => !cover.tiles[each])),
      ends = new Set(entrances[way === 'turn' ? 0 : 1]),
      end = way === 'turn' ? { x: 0, y: -depth / 2 } : { x: width / 2, y: 0 },
      [dx, dy] = [end.x - start.x, end.y - start.y],
      straight = Math.hypot(dx, dy),
      /** How far a point stands to the left of the straight line, in cells. */
      aside = ({ x, y }: PlazaPoint) => (dx * (y - start.y) - dy * (x - start.x)) / straight;
    const clearance = (point: PlazaPoint) => awayFromTiles(point, cover).distance,
      between = (a: PlazaPoint, b: PlazaPoint, t: number) => ({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      }),
      steps = (width + depth) * PLAZA_TILES_PER_CELL;
    if (
      Array.from({ length: steps }, (_, i) => between(start, end, i / steps)).every(
        (p) => clearance(p) >= PLAZA_WALKER_RADIUS,
      )
    )
      return [start, end];
    // Cheapest way over the tiles, which would rather not brush against an obstacle.
    // The left half costs a little more: too little for a detour, enough to choose between equals.
    const price = (index: number) => {
        const point = centre(index, cover.size);
        return (
          (clearance(point) < 0.2 ? 1.6 : 1) +
          (aside(point) > 1e-9 ? 0.01 : 0) +
          // Every staircase to a turn is as long: the one along the line is the short one.
          (way === 'across' ? 0 : Math.abs(aside(point)) * 0.1)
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
      for (const neighbour of freeNeighbours(cover, next)) {
        const total = cost.get(next)! + price(neighbour);
        if (total >= (cost.get(neighbour) ?? Infinity)) continue;
        cost.set(neighbour, total);
        before.set(neighbour, next);
        open.add(neighbour);
      }
    }
    const tiles: number[] = [];
    for (let at: number | undefined = arrival; at !== undefined && at >= 0; at = before.get(at)) tiles.unshift(at);
    const bends = [start, ...tiles.map((index) => centre(index, cover.size)), end];
    let points = bends.flatMap((point, i) => (i ? [between(bends[i - 1]!, point, 0.5), point] : [point]));
    // Then the staircase becomes a rubber band: pulled straight by its neighbours, pushed off by the obstacles.
    for (let pass = 0; pass < ROUTE_PASSES; pass++)
      points = points.map((point, i) => {
        if (!i || i === points.length - 1) return point;
        const eased = between(point, between(points[i - 1]!, points[i + 1]!, 0.5), 0.5),
          { distance, x, y } = awayFromTiles(point, cover),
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
  const open = openIn(coverOf(size, covered)),
    headed = (way: 'across' | 'turn', heading: number) => {
      // The rectangle as seen by someone who goes towards +x.
      const seen = heading % 2 ? { width: size.depth, depth: size.width } : size,
        cover = coverOf(
          seen,
          covered.map((index) => tileOf(turned(centre(index, size), 4 - heading), seen)),
        );
      return across(cover, way).map((point) => turned(point, heading));
    },
    sides = [0, 1, 2, 3],
    /** Where someone who goes that way comes from. */
    from = (heading: number) => (heading + 3) % 4;
  return [
    ...sides.map((h) => (open[from(h)] && open[(h + 1) % 4] ? headed('across', h) : [])),
    ...sides.map((h) => (open[from(h)] && open[h] ? headed('turn', h) : [])),
  ];
}

/** Where villagers walk in a square: every tile within reach of an open entrance, all anchors counted as full. */
export interface PlazaGround {
  size: PlazaSize;
  /** In the order of `plazaEntrances`. */
  open: boolean[];
  /** 1 on each tile within reach. */
  reached: Uint8Array;
  tileAt(point: PlazaPoint): number;
  /** As `plazaClearance`. */
  clearance(point: PlazaPoint): number;
}
export function plazaGround({ size, anchors }: Pick<PlazaRecipe, 'size' | 'anchors'>): PlazaGround {
  const cover = coverOf(
      size,
      anchors.flatMap((anchor) => plazaAnchorTiles(size, anchor)),
    ),
    open = openIn(cover),
    reached = new Uint8Array(cover.tiles.length);
  plazaEntrances(size).forEach((entrance, side) => {
    if (open[side] && !reached[entrance[1]!])
      reachedFrom(cover, entrance[1]!).forEach((each, index) => {
        if (each) reached[index] = 1;
      });
  });
  return {
    size,
    open,
    reached,
    tileAt: ({ x, y }) =>
      Math.floor((y + size.depth / 2) * PLAZA_TILES_PER_CELL) * cover.columns +
      Math.floor((x + size.width / 2) * PLAZA_TILES_PER_CELL),
    clearance: (point) => awayFromTiles(point, cover).distance,
  };
}

/** One place on a bench, in cells from the centre of the square. */
export interface PlazaSeat extends PlazaPoint {
  /** Where whoever sits there looks. */
  quarterTurns: number;
  /** Where they stand before they sit down, and where they come from, off the anchor. */
  stand: PlazaPoint;
  front: PlazaPoint;
}
/** Of a bench that faces +x, from the centre of its anchor: how far back one sits, how far the two are from its
 * middle, and where they stand first (`mobilier.py`, 2.5 units a cell). */
const SEAT_BACK = 0.17,
  SEAT_ASIDE = 0.076,
  SEAT_STAND = 0.03;
/** The seats one can reach: two per bench, none when its front is blocked. */
export function plazaSeats(
  recipe: Pick<PlazaRecipe, 'size' | 'anchors'>,
  ground: PlazaGround = plazaGround(recipe),
): PlazaSeat[] {
  return recipe.anchors.flatMap((anchor) => {
    const { element } = anchor;
    if (element?.kind !== 'bench') return [];
    const middle = plazaAnchorPosition(recipe.size, anchor),
      from = (x: number, y: number): PlazaPoint => {
        const point = turned({ x, y }, element.quarterTurns);
        return { x: middle.x + point.x, y: middle.y + point.y };
      },
      away = (anchor.span + 1) / 2 / PLAZA_TILES_PER_CELL;
    return [-SEAT_ASIDE, SEAT_ASIDE].flatMap((aside) => {
      const front = from(away, aside);
      if (
        Math.abs(front.x) >= recipe.size.width / 2 ||
        Math.abs(front.y) >= recipe.size.depth / 2 ||
        !ground.reached[ground.tileAt(front)] ||
        ground.clearance(front) < PLAZA_WALKER_RADIUS
      )
        return [];
      return [
        { ...from(-SEAT_BACK, aside), quarterTurns: element.quarterTurns, stand: from(SEAT_STAND, aside), front },
      ];
    });
  });
}

/** What a square offers to those who spend time in it: the input of the good mood to come (ticket 101), which alone
 * will say what it is worth. Read from the recipe, on the server too: never from who is seen sitting there. */
export interface PlazaAmenities {
  /** Seats one can reach. */
  seats: number;
  /** Cells one can walk on. */
  strollCells: number;
  elements: Partial<Record<PlazaElementKind, number>>;
}
export function plazaAmenities(recipe: Pick<PlazaRecipe, 'size' | 'anchors'>): PlazaAmenities {
  const ground = plazaGround(recipe),
    elements: PlazaAmenities['elements'] = {};
  for (const { element } of recipe.anchors) if (element) elements[element.kind] = (elements[element.kind] ?? 0) + 1;
  return {
    seats: plazaSeats(recipe, ground).length,
    strollCells: ground.reached.reduce((sum, each) => sum + each, 0) / PLAZA_TILES_PER_CELL ** 2,
    elements,
  };
}

export type PlazaRefusalCode =
  | 'RECIPE_MALFORMED'
  | 'ANCHOR_OUTSIDE'
  | 'ANCHOR_OVERLAP'
  | 'ELEMENT_TOO_LARGE'
  | 'PASSAGE_BLOCKED';
/** First reason to refuse a recipe, or null. The server decides with it. */
export function plazaRecipeRefusal(value: unknown): PlazaRefusalCode | null {
  if (!Value.Check(PlazaRecipeSchema, value)) return 'RECIPE_MALFORMED';
  const size = value.size as PlazaSize,
    count = plazaTileCount(size),
    taken = new Set<number>();
  if (value.floor.length !== count || value.tints.length !== count) return 'RECIPE_MALFORMED';
  for (const anchor of value.anchors) {
    if (anchor.column + anchor.span > plazaColumns(size) || anchor.row + anchor.span > plazaRows(size))
      return 'ANCHOR_OUTSIDE';
    const tiles = plazaAnchorTiles(size, anchor);
    if (tiles.some((each) => taken.has(each))) return 'ANCHOR_OVERLAP';
    if (anchor.element && PLAZA_ELEMENT_WIDTHS[anchor.element.kind] > anchor.span / PLAZA_TILES_PER_CELL)
      return 'ELEMENT_TOO_LARGE';
    for (const each of tiles) taken.add(each);
  }
  return plazaBlockers({ size, anchors: value.anchors }).length ? 'PASSAGE_BLOCKED' : null;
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
export function plazaJoinedPieces(recipe: Pick<PlazaRecipe, 'anchors'>): PlazaJoinedPiece[] {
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

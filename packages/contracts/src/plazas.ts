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
 * The author puts anchors anywhere. No entrance is set: one comes in by any tile of the border left free, and
 * what stands there closes it. The square one walks on is the piece of free floor, a cell or more, that
 * touches the border: there is one, and only one. A nook shut off behind what stands there is only closed, as
 * if it were full, and is never a way in. An anchor counts as full even when empty: whoever takes a shared
 * square may fill it without ever closing it. */
/** Cells along x and y. Odd sides only; the long side lies along x, and the square is turned when it is put
 * down. */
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
/** Depth, in cells, of what is not as deep as it is wide: a bench takes a strip, as it does beside a road, so
 * that two of them meet in a corner. Its model is 0.29 cell long and 0.11 deep. */
export const PLAZA_ELEMENT_DEPTHS: Partial<Record<PlazaElementKind, number>> = { bench: 0.25 };
const spanFor = (cells: number): PlazaAnchorSpan =>
  PLAZA_ANCHOR_SPANS.find((span) => cells <= span / PLAZA_TILES_PER_CELL)!;
/** The side of the smallest square anchor that takes an element, whichever way it is turned. */
export const plazaElementSpan = (kind: PlazaElementKind): PlazaAnchorSpan => spanFor(PLAZA_ELEMENT_WIDTHS[kind]);
/** The smallest anchor that takes an element turned that way: the one made under it when it is put on bare
 * floor. A square, or a strip for a bench: before any turn it faces +x, its long side along y. */
export function plazaElementShape(
  kind: PlazaElementKind,
  quarterTurns = 0,
): { span: PlazaAnchorSpan; depth?: PlazaAnchorSpan } {
  const long = plazaElementSpan(kind),
    deep = PLAZA_ELEMENT_DEPTHS[kind];
  if (deep === undefined) return { span: long };
  return quarterTurns % 2 ? { span: long, depth: spanFor(deep) } : { span: spanFor(deep), depth: long };
}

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
    /** Tiles along x, and along y too when `depth` is not given. */
    span: Type.Union(PLAZA_ANCHOR_SPANS.map((value) => Type.Literal(value))),
    /** Tiles along y of an anchor that is not square: only the strip of two tiles by one. */
    depth: Type.Optional(Type.Union(PLAZA_ANCHOR_SPANS.map((value) => Type.Literal(value)))),
    element: Type.Optional(PlazaElementSchema),
  },
  { additionalProperties: false },
);
export type PlazaAnchor = Static<typeof PlazaAnchorSchema>;
/** Tiles of an anchor along y. */
export const plazaAnchorDepth = ({ span, depth }: Pick<PlazaAnchor, 'span' | 'depth'>): PlazaAnchorSpan =>
  depth ?? span;
/** Whether an element turned that way holds on an anchor. */
export function plazaElementFits(
  anchor: Pick<PlazaAnchor, 'span' | 'depth'>,
  { kind, quarterTurns }: PlazaElement,
): boolean {
  const wide = PLAZA_ELEMENT_WIDTHS[kind],
    deep = PLAZA_ELEMENT_DEPTHS[kind] ?? wide,
    [alongX, alongY] = quarterTurns % 2 ? [wide, deep] : [deep, wide];
  return alongX <= anchor.span / PLAZA_TILES_PER_CELL && alongY <= plazaAnchorDepth(anchor) / PLAZA_TILES_PER_CELL;
}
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
  const along = (index: number, tiles: number, cells: number) => (index + tiles / 2) / PLAZA_TILES_PER_CELL - cells / 2;
  return {
    x: along(anchor.column, anchor.span, size.width),
    y: along(anchor.row, plazaAnchorDepth(anchor), size.depth),
  };
}
/** Tiles of an anchor along the way its element faces. */
const facingTiles = (anchor: PlazaAnchor, quarterTurns: number) =>
  quarterTurns % 2 ? plazaAnchorDepth(anchor) : anchor.span;
/** How far behind its own origin the back of a bench lies, in cells: its model was made for a square of half a
 * cell, its back along the edge (`mobilier.py`). */
const BENCH_BACK = 0.25;
/** Where the model of an element stands: the centre of its anchor. A bench on its strip keeps its back along
 * the edge too, so its origin lies half a tile in front of the strip; on a square it is where it always was. */
export function plazaElementOrigin(
  size: PlazaSize,
  anchor: PlazaAnchor,
  element: PlazaElement | undefined = anchor.element,
): PlazaPoint {
  const middle = plazaAnchorPosition(size, anchor);
  if (element?.kind !== 'bench') return middle;
  const forward = Math.max(0, BENCH_BACK - facingTiles(anchor, element.quarterTurns) / 2 / PLAZA_TILES_PER_CELL),
    step = turned({ x: forward, y: 0 }, element.quarterTurns);
  return { x: middle.x + step.x, y: middle.y + step.y };
}
/** The tiles an anchor covers, as indices of the floor. */
export function plazaAnchorTiles(size: PlazaSize, anchor: PlazaAnchor): number[] {
  const columns = plazaColumns(size),
    tiles: number[] = [];
  for (let row = anchor.row; row < anchor.row + plazaAnchorDepth(anchor); row++)
    for (let column = anchor.column; column < anchor.column + anchor.span; column++) tiles.push(row * columns + column);
  return tiles;
}
/** The tiles along each side, in the order −y, +x, +y, −x, each from its low columns or rows. A corner is on
 * two sides. */
export function plazaBorder(size: Extent): number[][] {
  const columns = plazaColumns(size),
    rows = plazaRows(size),
    along = (count: number, tile: (index: number) => number) => Array.from({ length: count }, (_, i) => tile(i));
  return [
    along(columns, (column) => column),
    along(rows, (row) => row * columns + columns - 1),
    along(columns, (column) => (rows - 1) * columns + column),
    along(rows, (row) => row * columns),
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
/** Every tile one can walk to from a free one, added to those already seen. */
function reachedFrom(cover: Cover, start: number, seen = new Uint8Array(cover.tiles.length)): Uint8Array {
  const queue = [start];
  seen[start] = 1;
  for (let next = queue.pop(); next !== undefined; next = queue.pop())
    for (const neighbour of freeNeighbours(cover, next))
      if (!seen[neighbour]) {
        seen[neighbour] = 1;
        queue.push(neighbour);
      }
  return seen;
}
const covering = ({ size, anchors }: Pick<PlazaRecipe, 'size' | 'anchors'>) =>
  coverOf(
    size,
    anchors.flatMap((anchor) => plazaAnchorTiles(size, anchor)),
  );
/** Tiles of free floor from which a piece that touches the border is a part of the square one walks on: one
 * cell. Anything smaller is a nook: closed, and never a way in. Set by Tristan's rule of 2 January 2027; the
 * figure is to be confirmed. */
export const PLAZA_NOOK_TILES = PLAZA_TILES_PER_CELL ** 2;
/** The pieces of free floor that touch the border, the largest first, then as they come along the border. */
function borderPieces(cover: Cover, border: readonly number[]): Array<{ tiles: Uint8Array; size: number }> {
  const seen = new Uint8Array(cover.tiles.length),
    pieces: Array<{ tiles: Uint8Array; size: number }> = [];
  for (const each of border) {
    if (cover.tiles[each] || seen[each]) continue;
    const tiles = reachedFrom(cover, each);
    let size = 0;
    for (let index = 0; index < tiles.length; index++)
      if (tiles[index]) {
        seen[index] = 1;
        size++;
      }
    pieces.push({ tiles, size });
  }
  // Stable: of two pieces as large, the first along the border.
  return pieces.sort((a, b) => b.size - a.size);
}
/** The square one walks on, and what is shut off from it along the border. Without a piece of a cell or more
 * there is no square: only nooks, and no way in. */
function floorOf(cover: Cover, border: readonly number[] = plazaBorder(cover.size).flat()) {
  const pieces = borderPieces(cover, border),
    open = pieces[0] && pieces[0].size >= PLAZA_NOOK_TILES ? pieces[0] : undefined;
  return { open, shut: open ? pieces.slice(1) : pieces };
}
/** A way in, and nothing shut off from the square but nooks: neither no square at all, nor two. */
function sound(cover: Cover, border: readonly number[]): boolean {
  const { open, shut } = floorOf(cover, border);
  return !!open && shut.every(({ size }) => size < PLAZA_NOOK_TILES);
}
/** The floor one walks on from the border. Nooks and shut-in lawns are no part of it. */
const openFloor = (cover: Cover): Uint8Array => floorOf(cover).open?.tiles ?? new Uint8Array(cover.tiles.length);
/** A cover where what is shut off along the border counts as full: for the entrances and the routes, it is
 * closed. */
function closedCover(size: Extent, covered: readonly number[]): { cover: Cover; covered: number[] } {
  const closed = [...covered];
  for (const { tiles } of floorOf(coverOf(size, covered)).shut)
    tiles.forEach((free, index) => free && closed.push(index));
  return { cover: coverOf(size, closed), covered: closed };
}
/** The border tiles by which one comes in, side by side as `plazaBorder`: those left free, but for the nooks. */
export function plazaFreeBorder(recipe: Pick<PlazaRecipe, 'size' | 'anchors'>): number[][] {
  const open = openFloor(covering(recipe));
  return plazaBorder(recipe.size).map((side) => side.filter((each) => open[each]));
}
/** Indices of the anchors that shut a whole part of the square off, a cell of floor or more, or close its last
 * way in: put down in order, each one that would is counted here and left out, so that taking them all away
 * opens the square again. An editor shows them in red. What only closes a nook is not counted. Expects
 * anchors that stand inside the square. */
export function plazaBlockers(recipe: Pick<PlazaRecipe, 'size' | 'anchors'>): number[] {
  const border = plazaBorder(recipe.size).flat();
  if (sound(covering(recipe), border)) return [];
  const cover = coverOf(recipe.size),
    blockers: number[] = [];
  recipe.anchors.forEach((anchor, index) => {
    const tiles = plazaAnchorTiles(recipe.size, anchor);
    for (const each of tiles) cover.tiles[each] = 1;
    if (sound(cover, border)) return;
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
 * further than anyone asks. */
interface Away {
  distance: number;
  x: number;
  y: number;
}
/** Read thousands of times per route: only the tiles around the point are, and nothing is made. */
function awayInto(away: Away, x: number, y: number, { size, columns, rows, tiles }: Cover): void {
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
  away.distance = Math.sqrt(nearest);
  away.x = awayX;
  away.y = awayY;
}
function awayFromTiles({ x, y }: PlazaPoint, cover: Cover): Away {
  const away = { distance: 0, x: 0, y: 0 };
  awayInto(away, x, y, cover);
  return away;
}
/** Distance from a point to the nearest covered tile: 0 inside one, `Infinity` past two tiles. */
export const plazaClearance = (size: PlazaSize, point: PlazaPoint, blocked: Iterable<number>): number =>
  awayFromTiles(point, coverOf(size, blocked)).distance;
/** A point turned around the centre, from +x towards +y. */
function turned({ x, y }: PlazaPoint, quarterTurns: number): PlazaPoint {
  for (let i = 0; i < quarterTurns % 4; i++) [x, y] = [-y || 0, x];
  return { x, y };
}
const tileCentre = (index: number, { width, depth }: Extent): PlazaPoint => ({
    x: ((index % (width * PLAZA_TILES_PER_CELL)) + 0.5) / PLAZA_TILES_PER_CELL - width / 2,
    y: (Math.floor(index / (width * PLAZA_TILES_PER_CELL)) + 0.5) / PLAZA_TILES_PER_CELL - depth / 2,
  }),
  tileUnder = ({ x, y }: PlazaPoint, { width, depth }: Extent) =>
    Math.floor((y + depth / 2) * PLAZA_TILES_PER_CELL) * width * PLAZA_TILES_PER_CELL +
    Math.floor((x + width / 2) * PLAZA_TILES_PER_CELL);

/** Where a road would reach a square, to try its ways out. Never part of a recipe: in the game, the roads
 * brought along the square say where one comes in. */
export interface PlazaArrival {
  /** In the order −y, +x, +y, −x. */
  side: number;
  /** Cells from the middle of that side, towards +x or +y. */
  offset: number;
}
/** As many as a trial takes: every way between them is worked out again at each change. */
export const PLAZA_ARRIVALS_MOST = 8;
/** One in the middle of each side. */
export const plazaDefaultArrivals = (): PlazaArrival[] => [0, 1, 2, 3].map((side) => ({ side, offset: 0 }));
/** An arrival as a point of the outline, in cells from the centre. */
export function plazaArrivalPoint({ width, depth }: Extent, { side, offset }: PlazaArrival): PlazaPoint {
  const most = (side % 2 ? depth : width) / 2,
    along = Math.min(most, Math.max(-most, offset));
  return side % 2
    ? { x: side === 1 ? width / 2 : -width / 2, y: along }
    : { x: along, y: side ? depth / 2 : -depth / 2 };
}
/** Room a door keeps on either side: about half a tile. */
const DOOR_ROOM = 0.12;
/** Where one comes in from an arrival: there when the border is free, else by the nearest free tile of its side,
 * the one to the right of whoever comes in when two are as near. Null along a side closed from end to end. */
function doorIn(cover: Cover, arrival: PlazaArrival): PlazaPoint | null {
  const point = plazaArrivalPoint(cover.size, arrival);
  if (awayFromTiles(point, cover).distance >= DOOR_ROOM) return point;
  const side = plazaBorder(cover.size)[arrival.side]!,
    rightwards = arrival.side < 2 ? 1 : -1;
  let best: number | null = null,
    gap = Infinity;
  side.forEach((tile, index) => {
    if (cover.tiles[tile]) return;
    const offset = (index + 0.5 - side.length / 2) / PLAZA_TILES_PER_CELL,
      apart = Math.abs(offset - arrival.offset);
    if (apart > gap + 1e-9 || (apart > gap - 1e-9 && (offset - best!) * rightwards < 0)) return;
    best = offset;
    gap = apart;
  });
  return best === null ? null : plazaArrivalPoint(cover.size, { side: arrival.side, offset: best });
}
/** Where one comes in from each arrival, or null by a closed side. Something put down on an arrival, or a nook
 * there, sends it to the next opening. */
export function plazaDoors(
  recipe: Pick<PlazaRecipe, 'size' | 'anchors'>,
  arrivals: readonly PlazaArrival[] = plazaDefaultArrivals(),
): Array<PlazaPoint | null> {
  const { size } = recipe,
    { cover } = closedCover(
      size,
      recipe.anchors.flatMap((anchor) => plazaAnchorTiles(size, anchor)),
    );
  return arrivals.map((arrival) => doorIn(cover, arrival));
}

/** A square as seen by someone who goes towards +x, with what every way that starts so shares. */
interface Frame {
  cover: Cover;
  /** Per tile, the covered tiles within two of it, as the x and y of their low corners: all that `awayInto`
   * would read from a point of that tile, in the same order. Listed when first asked. */
  around: Array<Float64Array | undefined>;
  /** Whether the centre of a tile brushes against an obstacle; −1 until asked. */
  brushing: Int8Array;
}
function frameOf(size: Extent, covered: readonly number[], heading: number): Frame {
  const seen = heading % 2 ? { width: size.depth, depth: size.width } : size,
    cover = coverOf(
      seen,
      covered.map((index) => tileUnder(turned(tileCentre(index, size), 4 - heading), seen)),
    ),
    { tiles } = cover;
  return { cover, around: [], brushing: new Int8Array(tiles.length).fill(-1) };
}
/** The free border tiles less than half a cell from a door, along its side: a way starts or ends on any of them. */
function tilesBy({ x, y }: PlazaPoint, { size, columns, rows, tiles }: Cover): number[] {
  const near = (value: number, cells: number, count: number) =>
      Array.from({ length: count }, (_, index) => index).filter(
        (index) => Math.abs((index + 0.5) / PLAZA_TILES_PER_CELL - cells / 2 - value) < 0.5 - 1e-9,
      ),
    found =
      Math.abs(x) === size.width / 2
        ? near(y, size.depth, rows).map((row) => row * columns + (x < 0 ? 0 : columns - 1))
        : near(x, size.width, columns).map((column) => (y < 0 ? 0 : rows - 1) * columns + column);
  return found.filter((each) => !tiles[each]);
}
/** One way, from a door of the side −x of a frame to a door of another side. A straight line, bent only around
 * what is in its way. Both sides of an obstacle are often as short: one then keeps to the right. */
function wayIn({ cover, around, brushing }: Frame, start: PlazaPoint, end: PlazaPoint): PlazaPoint[] {
  const { columns, rows, tiles } = cover,
    { width, depth } = cover.size,
    [dx, dy] = [end.x - start.x, end.y - start.y],
    straight = Math.hypot(dx, dy),
    away: Away = { distance: 0, x: 0, y: 0 },
    side = 1 / PLAZA_TILES_PER_CELL,
    /** As `awayInto`, read into `away` thousands of times per way: only what stands near the tile is looked at. */
    clearance = (x: number, y: number): number => {
      const column = Math.floor((x + width / 2) * PLAZA_TILES_PER_CELL),
        row = Math.floor((y + depth / 2) * PLAZA_TILES_PER_CELL);
      // On the far edges, or pushed out of the square.
      if (column < 0 || row < 0 || column >= columns || row >= rows) {
        awayInto(away, x, y, cover);
        return away.distance;
      }
      let near = around[row * columns + column];
      if (!near) {
        const corners: number[] = [];
        for (let j = Math.max(0, row - 2); j <= Math.min(rows - 1, row + 2); j++)
          for (let i = Math.max(0, column - 2); i <= Math.min(columns - 1, column + 2); i++)
            if (tiles[j * columns + i]) corners.push(i * side - width / 2, j * side - depth / 2);
        near = around[row * columns + column] = Float64Array.from(corners);
      }
      let nearest = Infinity,
        awayX = 0,
        awayY = 0;
      for (let k = 0; k < near.length; k += 2) {
        const left = near[k]!,
          low = near[k + 1]!,
          offX = x - Math.min(Math.max(x, left), left + side),
          offY = y - Math.min(Math.max(y, low), low + side),
          squared = offX * offX + offY * offY;
        if (squared >= nearest) continue;
        nearest = squared;
        awayX = offX;
        awayY = offY;
      }
      away.x = awayX;
      away.y = awayY;
      return (away.distance = Math.sqrt(nearest));
    },
    steps = (width + depth) * PLAZA_TILES_PER_CELL,
    slanted = Math.abs(dx) > 1e-9 && Math.abs(dy) > 1e-9;
  if (!straight) return [start, end];
  let free = true;
  for (let i = 0; i < steps && free; i++)
    free = clearance(start.x + dx * (i / steps), start.y + dy * (i / steps)) >= PLAZA_WALKER_RADIUS;
  if (free) return [start, end];
  // Cheapest way over the tiles, which would rather not brush against an obstacle.
  // The left half costs a little more: too little for a detour, enough to choose between equals.
  const price = (index: number) => {
      const x = ((index % columns) + 0.5) / PLAZA_TILES_PER_CELL - width / 2,
        y = (Math.floor(index / columns) + 0.5) / PLAZA_TILES_PER_CELL - depth / 2,
        /** How far the tile stands to the left of the straight line, in cells. */
        aside = (dx * (y - start.y) - dy * (x - start.x)) / straight;
      if (brushing[index]! < 0) brushing[index] = clearance(x, y) < 0.2 ? 1 : 0;
      return (
        (brushing[index] ? 1.6 : 1) +
        (aside > 1e-9 ? 0.01 : 0) +
        // Every staircase along a slanted line is as long: the one that follows it is the short one.
        (slanted ? Math.abs(aside) * 0.1 : 0)
      );
    },
    cost = new Float64Array(tiles.length).fill(Infinity),
    before = new Int32Array(tiles.length).fill(-1),
    open = new Set<number>(),
    ends = new Set(tilesBy(end, cover));
  for (const index of tilesBy(start, cover)) {
    cost[index] = price(index);
    open.add(index);
  }
  let arrival = -1;
  while (open.size) {
    let next = -1;
    for (const index of open) if (next < 0 || cost[index]! < cost[next]!) next = index;
    open.delete(next);
    if (ends.has(next)) {
      arrival = next;
      break;
    }
    for (const neighbour of freeNeighbours(cover, next)) {
      const total = cost[next]! + price(neighbour);
      if (total >= cost[neighbour]!) continue;
      cost[neighbour] = total;
      before[neighbour] = next;
      open.add(neighbour);
    }
  }
  const bends = [end];
  for (let at = arrival; at >= 0; at = before[at]!) bends.unshift(tileCentre(at, cover.size));
  bends.unshift(start);
  // One more point between two bends.
  const count = bends.length * 2 - 1,
    /** The points, and what was read where each one stands: how far the nearest obstacle is, and the way from it. */
    band = () => ({
      xs: new Float64Array(count),
      ys: new Float64Array(count),
      rooms: new Float64Array(count),
      awayXs: new Float64Array(count),
      awayYs: new Float64Array(count),
    });
  let now = band(),
    next = band();
  bends.forEach((bend, i) => {
    now.xs[i * 2] = bend.x;
    now.ys[i * 2] = bend.y;
    if (!i) return;
    const last = bends[i - 1]!;
    now.xs[i * 2 - 1] = last.x + (bend.x - last.x) * 0.5;
    now.ys[i * 2 - 1] = last.y + (bend.y - last.y) * 0.5;
  });
  for (let i = 1; i < count - 1; i++) {
    now.rooms[i] = clearance(now.xs[i]!, now.ys[i]!);
    now.awayXs[i] = away.x;
    now.awayYs[i] = away.y;
  }
  next.xs.set(now.xs);
  next.ys.set(now.ys);
  // Then the staircase becomes a rubber band: pulled straight by its neighbours, pushed off by the obstacles.
  for (let pass = 0; pass < ROUTE_PASSES; pass++) {
    const { xs, ys, rooms, awayXs, awayYs } = now;
    for (let i = 1; i < count - 1; i++) {
      const x = xs[i]!,
        y = ys[i]!,
        middleX = xs[i - 1]! + (xs[i + 1]! - xs[i - 1]!) * 0.5,
        middleY = ys[i - 1]! + (ys[i + 1]! - ys[i - 1]!) * 0.5,
        distance = rooms[i]!,
        // The last passes only smooth: the push leaves small zigzags.
        push =
          pass < ROUTE_PASSES - ROUTE_LAST_PASSES && distance && distance < ROUTE_CLEARANCE
            ? ((ROUTE_CLEARANCE - distance) * 0.12) / distance
            : 0,
        movedX = x + (middleX - x) * 0.5 + awayXs[i]! * push,
        movedY = y + (middleY - y) * 0.5 + awayYs[i]! * push,
        room = clearance(movedX, movedY),
        kept = room >= Math.min(PLAZA_WALKER_RADIUS * 1.1, distance);
      next.xs[i] = kept ? movedX : x;
      next.ys[i] = kept ? movedY : y;
      // A point that moved takes what was just read there: nothing is read twice.
      next.rooms[i] = kept ? room : distance;
      next.awayXs[i] = kept ? away.x : awayXs[i]!;
      next.awayYs[i] = kept ? away.y : awayYs[i]!;
    }
    [now, next] = [next, now];
  }
  return Array.from(now.xs, (x, i) => ({ x, y: now.ys[i]! }));
}

/** A way across a square, between two arrivals named by their place in the list. It is walked both ways, unless
 * the list holds the way back. */
export interface PlazaRoute {
  from: number;
  to: number;
  /** In cells from the centre of the square, from door to door. */
  points: PlazaPoint[];
}
/** How villagers cross a square between the arrivals given, the first `PLAZA_ARRIVALS_MOST` of them: by default
 * one in the middle of each side. None from an arrival whose side is closed, none between two arrivals of the
 * same side, where one keeps to the road.
 * Straight lines, bent only around the anchors in their way. Both sides of an obstacle are often as short:
 * everyone then keeps to their right, so a way to the opposite side and the way back part there. A way to the
 * next side is one line, walked both ways. Each way is worked out as if it went towards +x, so a symmetrical
 * square gets symmetrical routes.
 * The anchors that shut a part of the square off are left out: a route then runs into them. */
export const plazaRoutes = (
  recipe: Pick<PlazaRecipe, 'size' | 'anchors'>,
  arrivals: readonly PlazaArrival[] = plazaDefaultArrivals(),
): PlazaRoute[] => [...plazaRouteSteps(recipe, arrivals)];
/** The ways of `plazaRoutes`, each worked out when it is asked for: an editor spreads them over several images,
 * and drops the rest when the square changes first. */
export function* plazaRouteSteps(
  recipe: Pick<PlazaRecipe, 'size' | 'anchors'>,
  arrivals: readonly PlazaArrival[] = plazaDefaultArrivals(),
): Generator<PlazaRoute, void, void> {
  const { size } = recipe,
    blockers = new Set(plazaBlockers(recipe)),
    // The nooks count as full: nobody goes in or through.
    { cover: whole, covered } = closedCover(
      size,
      recipe.anchors.flatMap((anchor, index) => (blockers.has(index) ? [] : plazaAnchorTiles(size, anchor))),
    ),
    sides = arrivals.slice(0, PLAZA_ARRIVALS_MOST).map(({ side }) => side),
    doors = sides.map((_, index) => doorIn(whole, arrivals[index]!)),
    frames: Array<Frame | undefined> = [],
    way = (from: number, to: number): PlazaRoute => {
      // The square as seen by someone who comes in and goes towards +x.
      const heading = (sides[from]! + 1) % 4,
        frame = (frames[heading] ??= frameOf(size, covered, heading)),
        seen = (door: number) => turned(doors[door]!, 4 - heading);
      return { from, to, points: wayIn(frame, seen(from), seen(to)).map((point) => turned(point, heading)) };
    };
  for (let a = 0; a < sides.length; a++)
    for (let b = a + 1; b < sides.length; b++) {
      const quarters = (sides[b]! - sides[a]! + 4) % 4;
      if (!quarters || !doors[a] || !doors[b]) continue;
      if (quarters === 2) {
        const there = way(a, b);
        yield there;
        // Straight, the way back is the same line.
        if (there.points.length > 2) yield way(b, a);
      }
      // Worked out as the turn to the right.
      else yield quarters === 1 ? way(a, b) : way(b, a);
    }
}

/** Where villagers walk in a square: the largest piece of floor within reach of its border, all anchors counted
 * as full. Nobody walks in a nook shut off from it. */
export interface PlazaGround {
  size: PlazaSize;
  /** 1 on each tile within reach. */
  reached: Uint8Array;
  tileAt(point: PlazaPoint): number;
  /** As `plazaClearance`. */
  clearance(point: PlazaPoint): number;
}
export function plazaGround(recipe: Pick<PlazaRecipe, 'size' | 'anchors'>): PlazaGround {
  const { size } = recipe,
    cover = covering(recipe),
    reached = openFloor(cover);
  return {
    size,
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
/** Of a bench that faces +x, from its origin (`plazaElementOrigin`): how far back one sits, how far the two are
 * from its middle, and where they stand first (`mobilier.py`, 2.5 units a cell). */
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
    const origin = plazaElementOrigin(recipe.size, anchor),
      middle = plazaAnchorPosition(recipe.size, anchor),
      from = (x: number, y: number, base = origin): PlazaPoint => {
        const point = turned({ x, y }, element.quarterTurns);
        return { x: base.x + point.x, y: base.y + point.y };
      },
      // The middle of the tile in front of the anchor.
      away = (facingTiles(anchor, element.quarterTurns) + 1) / 2 / PLAZA_TILES_PER_CELL;
    return [-SEAT_ASIDE, SEAT_ASIDE].flatMap((aside) => {
      const front = from(away, aside, middle);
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
    const deep = plazaAnchorDepth(anchor);
    // A square, or the strip of two tiles by one.
    if (deep !== anchor.span && anchor.span * deep !== 2) return 'RECIPE_MALFORMED';
    if (anchor.column + anchor.span > plazaColumns(size) || anchor.row + deep > plazaRows(size))
      return 'ANCHOR_OUTSIDE';
    const tiles = plazaAnchorTiles(size, anchor);
    if (tiles.some((each) => taken.has(each))) return 'ANCHOR_OVERLAP';
    if (anchor.element && !plazaElementFits(anchor, anchor.element)) return 'ELEMENT_TOO_LARGE';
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

/** The shape and the turn that join given sides, one bit per side, worked out once: a square piece whichever
 * way it is turned, a round one as it is turned. A square full of hedges asks for hundreds at each change. */
const JOINED_BY_SIDES = (() => {
  const table = new Map<number, { shape: PlazaJoinedShape; quarterTurns: number }>();
  for (const quarter of [false, true])
    for (let quarterTurns = 0; quarterTurns < 4; quarterTurns++)
      for (const [shape, base] of Object.entries(PLAZA_JOINED_SHAPES) as Array<[PlazaJoinedShape, readonly number[]]>) {
        if (shape.startsWith('quart') !== quarter) continue;
        const sides = base.reduce((mask, side) => mask | (1 << (side + quarterTurns) % 4), 0),
          key = quarter ? 16 * (quarterTurns + 1) + sides : sides;
        // The first turn that fits: a straight piece is the same half a turn further.
        if (!table.has(key)) table.set(key, { shape, quarterTurns });
      }
  return table;
})();
/** The shape of each piece of hedge or planter, inferred from its neighbours
 * like a road cell: planters in a row make one long one. The player only
 * chooses the kind. On a larger anchor, a piece stands alone. */
export function plazaJoinedPieces(recipe: Pick<PlazaRecipe, 'anchors'>): PlazaJoinedPiece[] {
  const pieces = recipe.anchors.flatMap((anchor) => {
      const { column, row, element } = anchor,
        joining = element && JOINING[element.kind],
        // Its longest side: only a piece on a single tile joins its neighbours.
        span = Math.max(anchor.span, plazaAnchorDepth(anchor));
      return joining ? [{ ...joining, column, row, span, turns: element.quarterTurns }] : [];
    }),
    small = new Map(pieces.filter(({ span }) => span === 1).map((piece) => [`${piece.column}:${piece.row}`, piece])),
    opens = (piece: (typeof pieces)[number], side: number) =>
      !piece.quarter || side === (2 + piece.turns) % 4 || side === (3 + piece.turns) % 4;
  return pieces.map((piece) => {
    const { family, quarter, column, row, span } = piece;
    let sides = 0;
    if (span === 1)
      STEPS.forEach(([dx, dy], side) => {
        const neighbour = small.get(`${column + dx}:${row + dy}`);
        if (neighbour?.family === family && opens(piece, side) && opens(neighbour, (side + 2) % 4)) sides |= 1 << side;
      });
    const joined = JOINED_BY_SIDES.get(quarter ? 16 * ((piece.turns % 4) + 1) + sides : sides);
    if (!joined) throw new Error(`No shape joins the sides ${sides.toString(2)}`);
    return { family, shape: joined.shape, column, row, quarterTurns: joined.quarterTurns };
  });
}

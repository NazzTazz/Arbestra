import { describe, expect, it } from 'vitest';
import {
  PLAZA_ARRIVALS_MOST,
  PLAZA_NOOK_TILES,
  PLAZA_SIZES,
  PLAZA_WALKER_RADIUS,
  plazaAnchorPosition,
  plazaAnchorTiles,
  plazaBlockers,
  plazaBorder,
  plazaClearance,
  plazaDoors,
  plazaElementOrigin,
  plazaElementShape,
  plazaElementSpan,
  plazaFloor,
  plazaFreeBorder,
  plazaGround,
  plazaJoinedPieces,
  plazaAmenities,
  plazaSeats,
  plazaRecipeRefusal,
  plazaRoutes,
  plazaRouteSteps,
  plazaTints,
  type PlazaAnchor,
  type PlazaAnchorSpan,
  type PlazaArrival,
  type PlazaElementKind,
  type PlazaPoint,
  type PlazaRecipe,
  type PlazaRoute,
  type PlazaSize,
} from './plazas.js';

const SQUARE = PLAZA_SIZES[0],
  LONG = PLAZA_SIZES.find(({ width, depth }) => width === 9 && depth === 5)!;
const put = (kind: PlazaElementKind, column: number, row: number, quarterTurns = 0): PlazaAnchor => ({
  column,
  row,
  span: plazaElementSpan(kind),
  element: { kind, quarterTurns },
});
const empty = (column: number, row: number, span: PlazaAnchorSpan = 1): PlazaAnchor => ({ column, row, span });
const recipe = (size: PlazaSize, ...anchors: PlazaAnchor[]): PlazaRecipe => ({
  size,
  floor: plazaFloor(size, 'stone-1'),
  tints: plazaTints(size),
  anchors,
});
/** Arrivals in the middle of the sides −y, +x, +y, −x: called north, east, south and west here. */
const [NORTH, EAST, SOUTH, WEST] = [0, 1, 2, 3] as const;
const way = (routes: readonly PlazaRoute[], from: number, to: number): PlazaPoint[] => {
  const found = routes.find((route) => route.from === from && route.to === to);
  if (!found) throw new Error(`Trajet absent de ${from} vers ${to}`);
  return found.points;
};
const lengthOf = (route: readonly PlazaPoint[]) =>
  route.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - route[i]!.x, p.y - route[i]!.y), 0);

describe('squares', () => {
  it('takes the smallest anchor for an element, and centres it on the square', () => {
    expect([plazaElementSpan('fountain'), plazaElementSpan('bush-cube')]).toEqual([4, 1]);
    expect(plazaAnchorPosition(SQUARE, put('fountain', 4, 4))).toEqual({ x: 0, y: 0 });
    expect(plazaAnchorPosition(LONG, empty(17, 9, 2))).toEqual({ x: 0, y: 0 });
    expect(plazaAnchorPosition(LONG, empty(0, 19))).toEqual({ x: -4.375, y: 2.375 });
  });

  it('lets one in by any tile of the border left free', () => {
    expect(plazaBorder(SQUARE).map((side) => [side[0], side.at(-1), side.length])).toEqual([
      [0, 11, 12],
      [11, 143, 12],
      [132, 143, 12],
      [0, 132, 12],
    ]);
    expect(plazaBorder(LONG).map((side) => side.length)).toEqual([36, 20, 36, 20]);
    // A corner is on two sides: what stands there closes a tile of each.
    const free = plazaFreeBorder(recipe(SQUARE, put('bush-cube', 5, 0), put('bush-quarter', 0, 0, 2)));
    expect(free.map((side) => side.length)).toEqual([10, 12, 12, 11]);
    expect(free[0]).toEqual([1, 2, 3, 4, 6, 7, 8, 9, 10, 11]);
  });

  it('refuses what cannot stand where it is', () => {
    expect(plazaRecipeRefusal(recipe(SQUARE, put('fountain', 4, 4), put('bush-cube', 0, 0), empty(9, 9)))).toBeNull();
    expect(plazaRecipeRefusal(recipe(SQUARE, put('fountain', 9, 4)))).toBe('ANCHOR_OUTSIDE');
    expect(plazaRecipeRefusal(recipe(LONG, empty(35, 19)))).toBeNull();
    expect(plazaRecipeRefusal(recipe(LONG, empty(0, 19, 2)))).toBe('ANCHOR_OUTSIDE');
    expect(plazaRecipeRefusal(recipe(SQUARE, put('fountain', 4, 4), put('brazier', 5, 5)))).toBe('ANCHOR_OVERLAP');
    expect(
      plazaRecipeRefusal(recipe(SQUARE, { ...empty(0, 0, 2), element: { kind: 'fountain', quarterTurns: 0 } })),
    ).toBe('ELEMENT_TOO_LARGE');
    // Odd sides only, five cells by nine at most, the long side along x.
    for (const [width, depth] of [
      [2, 2],
      [4, 3],
      [3, 5],
      [7, 7],
      [11, 3],
      [3, 1],
    ])
      expect(plazaRecipeRefusal({ ...recipe(SQUARE), size: { width, depth } })).toBe('RECIPE_MALFORMED');
    for (const size of PLAZA_SIZES) expect(plazaRecipeRefusal(recipe(size))).toBeNull();
    expect(plazaRecipeRefusal({ ...recipe(SQUARE), floor: plazaFloor(LONG, 'earth') })).toBe('RECIPE_MALFORMED');
    expect(plazaRecipeRefusal({ ...recipe(SQUARE), tints: plazaTints(SQUARE, 'slate') })).toBeNull();
    expect(plazaRecipeRefusal({ ...recipe(SQUARE), tints: plazaTints(LONG) })).toBe('RECIPE_MALFORMED');
    expect(plazaRecipeRefusal({ ...recipe(SQUARE), tints: plazaTints(SQUARE).fill('#ff0000' as 'slate') })).toBe(
      'RECIPE_MALFORMED',
    );
    expect(plazaRecipeRefusal({ ...recipe(SQUARE), model: 'place.glb' })).toBe('RECIPE_MALFORMED');
  });

  it('only closes a nook shut off behind what stands there: no way in, nobody walks there', () => {
    // A hedge around four tiles of the side −y, one tile inside, closed by its last bush.
    const ring = [3, 4, 5, 6, 7, 8].map((column) => put('bush-cube', column, 1)),
      nook = recipe(SQUARE, ...ring, put('bush-cube', 3, 0), put('bush-cube', 8, 0)),
      shut = [4, 5, 6, 7];
    expect(plazaBlockers(nook)).toEqual([]);
    expect(plazaRecipeRefusal(nook)).toBeNull();
    // Its tiles of the border let nobody in, and are no part of the floor one walks on.
    expect(plazaFreeBorder(nook)[NORTH]).toEqual([0, 1, 2, 9, 10, 11]);
    const { reached } = plazaGround(nook);
    expect(shut.map((tile) => reached[tile])).toEqual([0, 0, 0, 0]);
    expect(reached.reduce((sum, each) => sum + each, 0)).toBe(144 - 8 - 4);
    expect(plazaAmenities(nook).strollCells).toBe((144 - 8 - 4) / 16);
    // The arrival in front of it comes in by the nearest tile that is open, to the right of whoever comes in.
    expect(plazaDoors(nook)[NORTH]).toEqual({ x: 0.875, y: -1.5 });
    // No route goes into it, or brushes past as if it were floor.
    const closed = new Set([...nook.anchors.flatMap((anchor) => plazaAnchorTiles(SQUARE, anchor)), ...shut]);
    for (const { points } of plazaRoutes(nook))
      for (const point of points) expect(plazaClearance(SQUARE, point, closed)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
    // An empty anchor closes a nook as a full one does.
    expect(plazaFreeBorder(recipe(SQUARE, ...ring, put('bush-cube', 3, 0), empty(8, 0)))[NORTH]).toEqual([
      0, 1, 2, 9, 10, 11,
    ]);
  });

  it('refuses a piece of a whole cell shut off from the rest, and names what closed it', () => {
    expect(PLAZA_NOOK_TILES).toBe(16);
    /** Bushes around the first tiles of the corner, along `columns` and `rows` of them. */
    const around = (columns: number, rows: number) => [
      ...Array.from({ length: columns }, (_, column) => put('bush-cube', column, rows)),
      ...Array.from({ length: rows }, (_, row) => put('bush-cube', columns, row)),
    ];
    // Five tiles by three: fifteen, one short of a cell. Tolerated, and closed.
    const fifteen = recipe(SQUARE, ...around(5, 3));
    expect(plazaBlockers(fifteen)).toEqual([]);
    expect(plazaRecipeRefusal(fifteen)).toBeNull();
    expect(plazaFreeBorder(fifteen).map((side) => side.length)).toEqual([6, 12, 12, 8]);
    expect(plazaGround(fifteen).reached.reduce((sum, each) => sum + each, 0)).toBe(144 - 8 - 15);
    // Four by four: a cell of floor. Refused, by the bush put down last.
    const sixteen = around(4, 4);
    expect(plazaBlockers(recipe(SQUARE, ...sixteen))).toEqual([7]);
    expect(plazaRecipeRefusal(recipe(SQUARE, ...sixteen))).toBe('PASSAGE_BLOCKED');
    // Wherever that one comes in the order, among things that have nothing to do with it.
    const [first, ...others] = sixteen,
      mixed = [put('well', 8, 8), ...others.slice(0, 4), put('brazier', 10, 2), ...others.slice(4), first!];
    expect(plazaBlockers(recipe(SQUARE, ...mixed, put('bush-round', 6, 9)))).toEqual([9]);
    expect(plazaBlockers(recipe(SQUARE, ...mixed.slice(0, 9)))).toEqual([]);
    // One tile of that piece filled, and it is a nook again.
    expect(plazaBlockers(recipe(SQUARE, ...sixteen, put('brazier', 1, 1)))).toEqual([]);
    // The larger piece is the square, whichever side of the hedge the arrivals are on.
    const large = around(9, 9);
    expect(plazaBlockers(recipe(SQUARE, ...large))).toEqual([17]);
    expect(plazaGround(recipe(SQUARE, ...large)).reached[0]).toBe(1);
    expect(plazaGround(recipe(SQUARE, ...large)).reached[143]).toBe(0);
  });

  it('never takes a nook for a way in: a square closed all around but for its corner tiles is refused', () => {
    // A hedge along the whole border but its four corner tiles: each of them free, alone, and leading nowhere.
    const hedge = [
        ...[0, 11].flatMap((row) => Array.from({ length: 10 }, (_, i) => put('bush-cube', i + 1, row))),
        ...[0, 11].flatMap((column) => Array.from({ length: 10 }, (_, i) => put('bush-cube', column, i + 1))),
      ],
      closed = recipe(SQUARE, ...hedge);
    expect(hedge).toHaveLength(40);
    // The bush that closed the last opening is the one named.
    expect(plazaBlockers(closed)).toEqual([39]);
    expect(plazaRecipeRefusal(closed)).toBe('PASSAGE_BLOCKED');
    expect(plazaFreeBorder(closed)).toEqual([[], [], [], []]);
    expect(plazaDoors(closed)).toEqual([null, null, null, null]);
    expect(plazaGround(closed).reached.every((each) => !each)).toBe(true);
    expect(plazaSeats(recipe(SQUARE, ...hedge, put('bench', 5, 5)))).toEqual([]);
    // One tile left open in the middle of a side: a park with a single way in, which no corner is.
    const gate = hedge.findIndex(({ column, row }) => column === 11 && row === 5),
      park = recipe(SQUARE, ...hedge.filter((_, index) => index !== gate));
    expect(plazaRecipeRefusal(park)).toBeNull();
    expect(plazaFreeBorder(park)).toEqual([[], [71], [], []]);
    expect(plazaDoors(park)).toEqual([null, { x: 1.5, y: -0.125 }, null, null]);
    expect(plazaGround(park).reached.reduce((sum, each) => sum + each, 0)).toBe(100 + 1);
    expect(plazaRoutes(park)).toEqual([]);
    // Open beside a corner instead, and that corner is part of the square again.
    expect(plazaFreeBorder(recipe(SQUARE, ...hedge.slice(0, 39)))).toEqual([[], [131, 143], [143], []]);
  });

  it('names the piece that parts the square in two, wherever it was put down', () => {
    const wall = Array.from({ length: 12 }, (_, column) => put('bush-cube', column, 5)),
      [first, ...others] = wall;
    expect(plazaBlockers(recipe(SQUARE, ...wall.slice(0, 11)))).toEqual([]);
    expect(plazaBlockers(recipe(SQUARE, ...wall))).toEqual([11]);
    // The one put down last, even in the middle of the wall; what came before it stays as it is.
    const middle = others.splice(5, 1)[0]!;
    expect(plazaBlockers(recipe(SQUARE, put('well', 2, 8), first!, ...others, put('brazier', 9, 9), middle))).toEqual([
      13,
    ]);
    // A lawn shut in the middle touches no border: nobody walks there, and nothing is wrong.
    const lawn = [4, 5, 6, 7].flatMap((i) => [
      put('bush-cube', i, 3),
      put('bush-cube', i, 8),
      put('bush-cube', 3, i),
      put('bush-cube', 8, i),
    ]);
    expect(plazaRecipeRefusal(recipe(SQUARE, ...lawn, put('bush-cube', 3, 3), put('bush-cube', 8, 8)))).toBeNull();
    expect(plazaGround(recipe(SQUARE, ...lawn)).reached[5 * 12 + 5]).toBe(0);
  });

  it('lets a park close its border down to a single tile, never the last one', () => {
    const around = plazaBorder(SQUARE)
        .flat()
        .filter((tile, index, all) => all.indexOf(tile) === index)
        .map((tile) => put('bush-cube', tile % 12, Math.floor(tile / 12))),
      gate = around.findIndex(({ column, row }) => column === 5 && row === 0),
      park = recipe(SQUARE, ...around.filter((_, index) => index !== gate));
    expect(around).toHaveLength(44);
    expect(plazaFreeBorder(park).map((side) => side.length)).toEqual([1, 0, 0, 0]);
    expect(plazaRecipeRefusal(park)).toBeNull();
    expect(plazaGround(park).reached.reduce((sum, each) => sum + each, 0)).toBe(144 - 43);
    // The piece that closes it is the one named, and the square is refused.
    const shut = recipe(SQUARE, ...park.anchors, around[gate]!);
    expect(plazaBlockers(shut)).toEqual([43]);
    expect(plazaRecipeRefusal(shut)).toBe('PASSAGE_BLOCKED');
    expect(plazaGround(shut).reached.every((each) => !each)).toBe(true);
  });

  it('comes in by the next opening when something stands on an arrival, and not at all by a closed side', () => {
    const size = SQUARE,
      anchors = [put('bush-cube', 5, 0), put('bush-cube', 6, 0)];
    expect(plazaDoors({ size, anchors: [] })).toEqual([
      { x: 0, y: -1.5 },
      { x: 1.5, y: 0 },
      { x: 0, y: 1.5 },
      { x: -1.5, y: 0 },
    ]);
    // Two tiles are as near: the one to the right of whoever comes in.
    expect(plazaDoors({ size, anchors })[NORTH]).toEqual({ x: 0.375, y: -1.5 });
    expect(plazaDoors({ size, anchors: [put('bush-cube', 11, 5), put('bush-cube', 11, 6)] })[EAST]).toEqual({
      x: 1.5,
      y: 0.375,
    });
    expect(plazaDoors({ size, anchors: [put('bush-cube', 5, 11), put('bush-cube', 6, 11)] })[SOUTH]).toEqual({
      x: -0.375,
      y: 1.5,
    });
    // One tile only narrows the way in: the door moves to the middle of the one left.
    expect(plazaDoors({ size, anchors: [put('bush-cube', 6, 0)] })[NORTH]).toEqual({ x: -0.125, y: -1.5 });
    // An arrival anywhere along a side, and one further than its end.
    const aside: PlazaArrival[] = [
      { side: WEST, offset: 1 },
      { side: WEST, offset: 9 },
    ];
    expect(plazaDoors({ size, anchors }, aside)).toEqual([
      { x: -1.5, y: 1 },
      { x: -1.5, y: 1.5 },
    ]);
    // The ways start from the door, and go round what closed the arrival.
    const covered = new Set(anchors.flatMap((anchor) => plazaAnchorTiles(size, anchor))),
      routes = plazaRoutes({ size, anchors });
    expect(routes.map(({ from, to }) => `${from}>${to}`)).toEqual(['0>1', '0>2', '2>0', '3>0', '1>2', '1>3', '2>3']);
    for (const { from, to, points } of routes) {
      if (from === NORTH) expect(points[0]).toEqual({ x: 0.375, y: -1.5 });
      if (to === NORTH) expect(points.at(-1)).toEqual({ x: 0.375, y: -1.5 });
      for (const point of points) expect(plazaClearance(size, point, covered)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
    }
    // A side closed from end to end has no door, and no way.
    const hedge = Array.from({ length: 12 }, (_, column) => put('bush-cube', column, 0)),
      closed = { size, anchors: hedge };
    expect(plazaDoors(closed)).toEqual([null, { x: 1.5, y: 0 }, { x: 0, y: 1.5 }, { x: -1.5, y: 0 }]);
    expect(plazaRoutes(closed).map(({ from, to }) => `${from}>${to}`)).toEqual(['1>2', '1>3', '2>3']);
    // One opening alone: nothing to cross.
    const park = [...hedge, ...Array.from({ length: 12 }, (_, column) => put('bush-cube', column, 11))];
    for (let row = 1; row < 11; row++) park.push(put('bush-cube', 0, row));
    expect(plazaDoors({ size, anchors: park })).toEqual([null, { x: 1.5, y: 0 }, null, null]);
    expect(plazaRoutes({ size, anchors: park })).toEqual([]);
  });

  it('works out a bounded number of ways, whatever the arrivals', () => {
    // Two arrivals per side on a crowded square, then four more that are not taken.
    const anchors = [put('fountain', 16, 8), put('fountain', 6, 4), put('bush-cube', 11, 6), put('well', 25, 12)],
      arrivals = [0, 1, 2, 3].flatMap((side) => [
        { side, offset: -1 },
        { side, offset: 1 },
      ]),
      routes = plazaRoutes(recipe(LONG, ...anchors), [...arrivals, ...arrivals.slice(0, 4)]);
    expect(arrivals).toHaveLength(PLAZA_ARRIVALS_MOST);
    // None along a side; one line per turn, two per crossing at most: 16 turns and 8 crossings here.
    expect(routes.length).toBeGreaterThanOrEqual(24);
    expect(routes.length).toBeLessThanOrEqual(32);
    const seen = new Set<string>();
    for (const { from, to, points } of routes) {
      expect(Math.max(from, to)).toBeLessThan(PLAZA_ARRIVALS_MOST);
      expect(arrivals[from]!.side).not.toBe(arrivals[to]!.side);
      expect(seen.has(`${from}>${to}`)).toBe(false);
      seen.add(`${from}>${to}`);
      // A way back is only given apart across the square.
      if (seen.has(`${to}>${from}`)) expect((arrivals[from]!.side + 2) % 4).toBe(arrivals[to]!.side);
      expect(points.length).toBeGreaterThan(1);
    }
    // One at a time, for an editor that spreads them over several images: the same ways, in the same order.
    const steps = plazaRouteSteps(recipe(LONG, ...anchors), arrivals),
      first = steps.next().value;
    expect(first).toEqual(routes[0]);
    expect([first, ...steps]).toEqual(routes);
  });

  it('counts the seats one can reach, and what else the square offers', () => {
    const bench = (column: number, row: number, quarterTurns: number): PlazaAnchor => ({
        column,
        row,
        span: 2,
        element: { kind: 'bench', quarterTurns },
      }),
      facingEast = bench(2, 5, 0);
    expect(plazaAmenities(recipe(SQUARE))).toEqual({ seats: 0, strollCells: 9, elements: {} });
    expect(plazaAmenities(recipe(SQUARE, facingEast, put('fountain', 5, 4)))).toEqual({
      seats: 2,
      strollCells: 9 - 4 / 16 - 1,
      elements: { bench: 1, fountain: 1 },
    });
    const [seat] = plazaSeats(recipe(SQUARE, facingEast));
    // One sits at the back of the anchor, looks east and comes from there.
    expect(seat!.x).toBeLessThan(seat!.stand.x);
    expect(seat!.stand.x).toBeLessThan(seat!.front.x);
    expect(plazaSeats(recipe(SQUARE, bench(2, 5, 1)))[0]!.front.y).toBeGreaterThan(0.25);
    // Turned to the hedge, to the edge of the square, or shut in: nobody sits there.
    expect(plazaSeats(recipe(SQUARE, facingEast, put('bush-cube', 4, 5), put('bush-cube', 4, 6)))).toEqual([]);
    expect(plazaSeats(recipe(SQUARE, bench(0, 2, 2)))).toEqual([]);
    const fence = [3, 4, 5, 6, 7, 8].flatMap((i) => [put('bush-cube', 7, i), put('bush-cube', 0, i)]),
      ends = [1, 2, 3, 4, 5, 6].flatMap((i) => [put('bush-cube', i, 3), put('bush-cube', i, 8)]);
    expect(plazaSeats(recipe(SQUARE, facingEast, ...fence, ...ends))).toEqual([]);
  });

  it('lets a bench take a strip of two tiles by one, so that two of them meet in a corner', () => {
    const strip = (column: number, row: number, quarterTurns: number): PlazaAnchor => ({
      column,
      row,
      ...plazaElementShape('bench', quarterTurns),
      element: { kind: 'bench', quarterTurns },
    });
    // Before any turn it faces +x, its long side along y; a fountain is as deep as it is wide.
    expect([0, 1, 2, 3].map((turns) => plazaElementShape('bench', turns))).toEqual([
      { span: 1, depth: 2 },
      { span: 2, depth: 1 },
      { span: 1, depth: 2 },
      { span: 2, depth: 1 },
    ]);
    expect(plazaElementShape('fountain', 1)).toEqual({ span: 4 });
    // One along the side −y that looks at +y, one along the side −x that looks at +x: they touch by a corner.
    const along = strip(1, 0, 1),
      up = strip(0, 1, 0);
    expect(plazaAnchorTiles(SQUARE, along)).toEqual([1, 2]);
    expect(plazaAnchorTiles(SQUARE, up)).toEqual([12, 24]);
    expect(plazaAnchorPosition(SQUARE, along)).toEqual({ x: -1, y: -1.375 });
    // On their squares of two tiles, the same two benches would share a tile.
    expect(plazaRecipeRefusal(recipe(SQUARE, put('bench', 1, 0, 1), put('bench', 0, 1, 0)))).toBe('ANCHOR_OVERLAP');
    // With the corner tile filled, the square is sound and all four seats can be reached.
    const filled = recipe(SQUARE, put('planter-low', 0, 0), along, up);
    expect(plazaRecipeRefusal(filled)).toBeNull();
    expect(plazaSeats(filled)).toHaveLength(4);
    // Left free, that tile is a nook: closed, and nothing is wrong. Both benches look at the square.
    const bare = recipe(SQUARE, along, up);
    expect(plazaBlockers(bare)).toEqual([]);
    expect(plazaRecipeRefusal(bare)).toBeNull();
    expect(plazaSeats(bare)).toHaveLength(4);
    expect(plazaGround(bare).reached[0]).toBe(0);
    expect(plazaFreeBorder(bare).map((side) => side.length)).toEqual([9, 12, 12, 9]);
    // Or one of the two takes the corner: then only the other one has room in front of it.
    const corner = recipe(SQUARE, strip(0, 0, 1), up);
    expect(plazaRecipeRefusal(corner)).toBeNull();
    expect(plazaSeats(corner).map(({ quarterTurns }) => quarterTurns)).toEqual([0, 0]);
    // Two benches on the same strip, or on one tile of it.
    expect(plazaRecipeRefusal(recipe(SQUARE, along, strip(1, 0, 3)))).toBe('ANCHOR_OVERLAP');
    expect(plazaRecipeRefusal(recipe(SQUARE, along, strip(2, 0, 1)))).toBe('ANCHOR_OVERLAP');
    expect(plazaRecipeRefusal(recipe(SQUARE, along, strip(3, 0, 1)))).toBeNull();
    // A strip stays in the square, and a bench lies along it, never across.
    expect(plazaRecipeRefusal(recipe(SQUARE, strip(11, 0, 1)))).toBe('ANCHOR_OUTSIDE');
    expect(plazaRecipeRefusal(recipe(SQUARE, strip(0, 11, 0)))).toBe('ANCHOR_OUTSIDE');
    expect(plazaRecipeRefusal(recipe(SQUARE, strip(10, 11, 1), strip(11, 9, 2)))).toBeNull();
    expect(plazaRecipeRefusal(recipe(SQUARE, { ...along, element: { kind: 'bench', quarterTurns: 0 } }))).toBe(
      'ELEMENT_TOO_LARGE',
    );
    // No other anchor is longer than it is deep; a square may still say its depth.
    expect(plazaRecipeRefusal(recipe(SQUARE, { column: 0, row: 0, span: 4, depth: 1 }))).toBe('RECIPE_MALFORMED');
    expect(plazaRecipeRefusal(recipe(SQUARE, { column: 0, row: 0, span: 1, depth: 4 }))).toBe('RECIPE_MALFORMED');
    expect(plazaRecipeRefusal(recipe(SQUARE, { column: 0, row: 0, span: 2, depth: 2 }))).toBeNull();
    // A strip closes the border like anything else, and its hedge never joins its neighbours.
    expect(plazaBlockers(recipe(SQUARE, ...Array.from({ length: 6 }, (_, i) => strip(i * 2, 5, 1))))).toEqual([5]);
    const hedge = { ...along, element: { kind: 'bush-cube' as const, quarterTurns: 0 } };
    expect(plazaJoinedPieces(recipe(SQUARE, hedge, put('bush-cube', 3, 0))).map((piece) => piece.shape)).toEqual([
      'cube-seul',
      'cube-seul',
    ]);
  });

  it('seats two on a strip whichever way it is turned, where they sat on a square', () => {
    for (const quarterTurns of [0, 1, 2, 3]) {
      // The strip along the back of the square of two tiles that starts on tile 5, 5.
      const square: PlazaAnchor = { column: 5, row: 5, span: 2, element: { kind: 'bench', quarterTurns } },
        strip: PlazaAnchor = {
          column: quarterTurns === 2 ? 6 : 5,
          row: quarterTurns === 3 ? 6 : 5,
          ...plazaElementShape('bench', quarterTurns),
          element: { kind: 'bench', quarterTurns },
        },
        tiles = plazaAnchorTiles(SQUARE, strip),
        ground = plazaGround(recipe(SQUARE, strip)),
        before = plazaSeats(recipe(SQUARE, square)),
        seats = plazaSeats(recipe(SQUARE, strip)),
        origin = plazaElementOrigin(SQUARE, strip),
        middle = plazaAnchorPosition(SQUARE, square);
      // The model does not move: its back was already along that edge.
      expect([origin.x, origin.y]).toEqual([middle.x, middle.y]);
      expect(plazaElementOrigin(SQUARE, square)).toEqual(middle);
      expect(seats).toHaveLength(2);
      seats.forEach((seat, index) => {
        const was = before[index]!;
        expect(seat.quarterTurns).toBe(quarterTurns);
        for (const [now, then] of [
          [seat, was],
          [seat.stand, was.stand],
        ] as const) {
          expect(now.x).toBeCloseTo(then.x, 12);
          expect(now.y).toBeCloseTo(then.y, 12);
        }
        // One sits on the strip, stands just off it, and comes from the tile in front: one tile nearer than
        // when the bench kept a whole square.
        expect(tiles).toContain(ground.tileAt(seat));
        expect(tiles).not.toContain(ground.tileAt(seat.stand));
        expect(tiles).not.toContain(ground.tileAt(seat.front));
        expect(Math.hypot(seat.front.x - was.front.x, seat.front.y - was.front.y)).toBeCloseTo(0.25, 12);
        expect(Math.hypot(seat.front.x - seat.x, seat.front.y - seat.y)).toBeCloseTo(0.125 + 0.17, 12);
      });
    }
    // Something on the tile in front of the strip, and nobody sits there.
    const blocked = recipe(
      SQUARE,
      { column: 5, row: 5, span: 1, depth: 2, element: { kind: 'bench', quarterTurns: 0 } },
      put('bush-cube', 6, 5),
      put('bush-cube', 6, 6),
    );
    expect(plazaSeats(blocked)).toEqual([]);
  });

  it('opens the square again once every blocker is taken away, whatever the filling', () => {
    let closed = 0;
    for (let seed = 1; seed <= 80; seed++) {
      let state = seed;
      const random = (n: number) => (state = (state * 16807) % 2147483647) % n,
        anchors = Array.from({ length: 144 }, (_, index) => index)
          .filter(() => random(10) < 4)
          .map((index) => put(random(2) ? 'bush-cube' : 'bush-quarter', index % 12, Math.floor(index / 12), random(4))),
        blockers = new Set(plazaBlockers(recipe(SQUARE, ...anchors)));
      if (blockers.size) closed++;
      expect(plazaRecipeRefusal(recipe(SQUARE, ...anchors.filter((_, index) => !blockers.has(index))))).toBeNull();
      // Every bush has a shape too.
      expect(plazaJoinedPieces(recipe(SQUARE, ...anchors))).toHaveLength(anchors.length);
    }
    expect(closed).toBeGreaterThan(10);
  });

  it('crosses straight, bends around what is in the way, and runs into what closes it', () => {
    expect(plazaRoutes(recipe(SQUARE, put('bush-cube', 0, 0)))).toEqual([
      // Each turn to the right, straight to the next side; a crossing once: the way back is the same line.
      {
        from: NORTH,
        to: EAST,
        points: [
          { x: 0, y: -1.5 },
          { x: 1.5, y: 0 },
        ],
      },
      {
        from: NORTH,
        to: SOUTH,
        points: [
          { x: 0, y: -1.5 },
          { x: 0, y: 1.5 },
        ],
      },
      {
        from: WEST,
        to: NORTH,
        points: [
          { x: -1.5, y: 0 },
          { x: 0, y: -1.5 },
        ],
      },
      {
        from: EAST,
        to: SOUTH,
        points: [
          { x: 1.5, y: 0 },
          { x: 0, y: 1.5 },
        ],
      },
      {
        from: EAST,
        to: WEST,
        points: [
          { x: 1.5, y: 0 },
          { x: -1.5, y: 0 },
        ],
      },
      {
        from: SOUTH,
        to: WEST,
        points: [
          { x: 0, y: 1.5 },
          { x: -1.5, y: 0 },
        ],
      },
    ]);
    const fountain = put('fountain', 4, 4),
      covered = new Set(plazaAnchorTiles(SQUARE, fountain)),
      all = plazaRoutes(recipe(SQUARE, fountain)),
      // Both ways across, each on its own side of the fountain.
      routes = [way(all, WEST, EAST), way(all, NORTH, SOUTH), way(all, EAST, WEST), way(all, SOUTH, NORTH)];
    expect(all).toHaveLength(8);
    for (const [route, end] of [
      [routes[0], { x: 1.5, y: 0 }],
      [routes[1], { x: 0, y: 1.5 }],
      [routes[2], { x: -1.5, y: 0 }],
      [routes[3], { x: 0, y: -1.5 }],
    ] as const) {
      if (!route) throw new Error('Trajet absent');
      expect(route.at(-1)).toEqual(end);
      expect(route.length).toBeGreaterThan(10);
      route.forEach((point, i) => {
        expect(plazaClearance(SQUARE, point, covered)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
        // Curved: no step turns sharply.
        const [a, b] = [route[i - 1], route[i + 1]];
        if (!a || !b) return;
        const turn = Math.atan2(b.y - point.y, b.x - point.x) - Math.atan2(point.y - a.y, point.x - a.x);
        expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(0.35);
      });
    }
    // Everyone keeps to their right, and a symmetrical square gets a symmetrical drawing.
    expect(routes[0]![Math.floor(routes[0]!.length / 2)]!.y).toBeLessThan(-0.5);
    const toLine = (p: { x: number; y: number }) =>
      Math.min(
        ...routes.flatMap((route) =>
          route.slice(1).map((b, i) => {
            const a = route[i]!,
              [dx, dy] = [b.x - a.x, b.y - a.y],
              t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
            return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
          }),
        ),
      );
    // Within the width of the line the workshop draws.
    for (const { x, y } of routes.flat())
      for (const mirrored of [
        { x: -x, y },
        { x, y: -y },
        { x: y, y: x },
      ])
        expect(toLine(mirrored)).toBeLessThan(0.028);
    // An obstacle on the right sends both ways past the same side.
    const aside = plazaRoutes(recipe(SQUARE, put('fountain', 4, 3)));
    for (const route of [way(aside, WEST, EAST), way(aside, EAST, WEST)])
      expect(route[Math.floor(route.length / 2)]!.y).toBeGreaterThan(0.2);
    // A wall across the square: the way is drawn through the bush that closed it.
    const wall = Array.from({ length: 12 }, (_, column) => put('bush-cube', column, 5)),
      through = way(plazaRoutes(recipe(SQUARE, ...wall)), NORTH, SOUTH),
      last = new Set(plazaAnchorTiles(SQUARE, wall[11]!));
    expect(through.at(-1)).toEqual({ x: 0, y: 1.5 });
    expect(through.some((point) => plazaClearance(SQUARE, point, last) === 0)).toBe(true);
  });

  it('keeps the ways symmetrical between arrivals put down symmetrically, off the middle of the sides', () => {
    const fountain = put('fountain', 4, 4),
      arrivals: PlazaArrival[] = [
        { side: WEST, offset: -0.75 },
        { side: WEST, offset: 0.75 },
        { side: EAST, offset: -0.75 },
        { side: EAST, offset: 0.75 },
      ],
      routes = plazaRoutes(recipe(SQUARE, fountain), arrivals).map(({ points }) => points);
    // Two straight lines along the fountain, and two ways around it, each with its way back.
    expect(routes.map((route) => route.length > 2)).toEqual([false, true, true, true, true, false]);
    const toLine = (p: PlazaPoint) =>
      Math.min(
        ...routes.flatMap((route) =>
          route.slice(1).map((b, i) => {
            const a = route[i]!,
              [dx, dy] = [b.x - a.x, b.y - a.y],
              t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
            return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
          }),
        ),
      );
    for (const { x, y } of routes.flat())
      for (const mirrored of [
        { x: -x, y },
        { x, y: -y },
      ])
        expect(toLine(mirrored)).toBeLessThan(0.028);
  });

  it('turns from a side to the next one around what stands in the corner', () => {
    const brazier = put('brazier', 2, 2),
      fountain = put('fountain', 4, 4),
      covered = new Set([brazier, fountain].flatMap((anchor) => plazaAnchorTiles(SQUARE, anchor))),
      turn = way(plazaRoutes(recipe(SQUARE, brazier, fountain)), WEST, NORTH);
    expect([turn[0], turn.at(-1)]).toEqual([
      { x: -1.5, y: 0 },
      { x: 0, y: -1.5 },
    ]);
    expect(turn.length).toBeGreaterThan(10);
    for (const point of turn) {
      expect(plazaClearance(SQUARE, point, covered)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
      expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThanOrEqual(1.5);
    }
    expect(lengthOf(turn)).toBeLessThan(1.5 * Math.SQRT2 * 1.25);
  });

  it('crosses and turns in a long square too, from each side to the right one', () => {
    const anchors = [put('fountain', 16, 8), put('fountain', 6, 4), put('bush-cube', 11, 6), put('well', 25, 12)],
      covered = new Set(anchors.flatMap((anchor) => plazaAnchorTiles(LONG, anchor))),
      [north, east, south, west] = [
        { x: 0, y: -2.5 },
        { x: 4.5, y: 0 },
        { x: 0, y: 2.5 },
        { x: -4.5, y: 0 },
      ] as const,
      routes = plazaRoutes(recipe(LONG, ...anchors));
    expect(routes.map(({ points }) => [points[0], points.at(-1)])).toEqual([
      [north, east],
      [north, south],
      [south, north],
      [west, north],
      [east, south],
      [east, west],
      [west, east],
      [south, west],
    ]);
    for (const { points } of routes) {
      for (const point of points) expect(plazaClearance(LONG, point, covered)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
      const straight = Math.hypot(points.at(-1)!.x - points[0]!.x, points.at(-1)!.y - points[0]!.y);
      expect(lengthOf(points)).toBeLessThan(straight * 1.25);
    }
  });

  it('joins the hedge of a corner, and leaves a brazier or a round bush out of it', () => {
    const corner = [put('bush-quarter', 0, 0, 2), put('bush-cube', 1, 0), put('bush-cube', 2, 0)];
    expect(plazaJoinedPieces(recipe(SQUARE, ...corner)).map((p) => [p.shape, p.quarterTurns])).toEqual([
      // Joined towards +x only: base side 2 turned twice.
      ['quart-bout-a', 2],
      ['cube-droit', 0],
      ['cube-bout', 2],
    ]);
    const broken = [put('bush-cube', 0, 0), put('brazier', 1, 0), put('bush-round', 0, 1)];
    expect(plazaJoinedPieces(recipe(SQUARE, ...broken)).map((p) => p.shape)).toEqual(['cube-seul']);
    // The round side of a quarter never joins.
    const turned = [put('bush-quarter', 0, 0, 0), put('bush-cube', 1, 0)];
    expect(plazaJoinedPieces(recipe(SQUARE, ...turned)).map((p) => p.shape)).toEqual(['quart-seul', 'cube-seul']);
  });

  it('ends a hedge with a round piece by either of its flat sides, and joins two round pieces', () => {
    const shapes = (...anchors: PlazaAnchor[]) =>
      plazaJoinedPieces(recipe(SQUARE, ...anchors)).map((p) => [p.shape, p.quarterTurns]);
    // The four ends of the beds of Tristan's « jardin à la française » (ticket 209): a hedge to the west or to
    // the east, nothing on the other flat side. Two of them join by their second flat side.
    expect(shapes(put('bush-cube', 5, 8), put('bush-quarter', 6, 8, 0))[1]).toEqual(['quart-bout-a', 0]);
    expect(shapes(put('bush-cube', 5, 3), put('bush-quarter', 6, 3, 3))[1]).toEqual(['quart-bout-b', 3]);
    expect(shapes(put('bush-cube', 7, 8), put('bush-quarter', 6, 8, 1))[1]).toEqual(['quart-bout-b', 1]);
    expect(shapes(put('bush-cube', 7, 3), put('bush-quarter', 6, 3, 2))[1]).toEqual(['quart-bout-a', 2]);
    // Whatever the turn: its first flat side, then the second one, a quarter turn further.
    for (const turns of [0, 1, 2, 3]) {
      const [dx, dy] = [
        [-1, 0],
        [0, -1],
        [1, 0],
        [0, 1],
      ][turns]!;
      for (const [cube, shape] of [
        [put('bush-cube', 5 + dx!, 5 + dy!), 'quart-bout-a'],
        [put('bush-cube', 5 - dy!, 5 + dx!), 'quart-bout-b'],
      ] as const)
        expect(shapes(cube, put('bush-quarter', 5, 5, turns))).toEqual([
          ['cube-bout', expect.any(Number)],
          [shape, turns],
        ]);
    }
    // Two round pieces side by side make a half round: one end of each kind.
    expect(shapes(put('bush-quarter', 9, 3, 2), put('bush-quarter', 10, 3, 3))).toEqual([
      ['quart-bout-a', 2],
      ['quart-bout-b', 3],
    ]);
    // Back to back by their round sides, they stand alone.
    expect(shapes(put('bush-quarter', 9, 3, 3), put('bush-quarter', 10, 3, 2)).map(([shape]) => shape)).toEqual([
      'quart-seul',
      'quart-seul',
    ]);
    // And the same for planters, each family on its own.
    expect(shapes(put('planter-low', 5, 8), put('planter-low-quarter', 6, 8, 0))[1]).toEqual(['quart-bout-a', 0]);
    expect(shapes(put('planter-high', 5, 3), put('planter-high-quarter', 6, 3, 3))[1]).toEqual(['quart-bout-b', 3]);
  });

  it('makes one long planter of a row, never joined to a hedge or to the other profile', () => {
    const shapes = (...anchors: PlazaAnchor[]) =>
      plazaJoinedPieces(recipe(SQUARE, ...anchors)).map((p) => [p.family, p.shape, p.quarterTurns]);
    expect([plazaElementSpan('bench'), plazaElementSpan('well'), plazaElementSpan('planter-low')]).toEqual([2, 2, 1]);
    // A right corner between two planters, then a round one.
    expect(shapes(put('planter-low', 1, 0), put('planter-low', 0, 0), put('planter-low', 0, 1))).toEqual([
      ['planter-low', 'cube-bout', 2],
      ['planter-low', 'cube-angle', 2],
      ['planter-low', 'cube-bout', 3],
    ]);
    expect(shapes(put('planter-high-quarter', 0, 0, 2), put('planter-high', 0, 1))).toEqual([
      ['planter-high', 'quart-bout-b', 2],
      ['planter-high', 'cube-bout', 3],
    ]);
    expect(shapes(put('planter-low', 0, 0), put('planter-high', 1, 0), put('bush-cube', 0, 1))).toEqual([
      ['planter-low', 'cube-seul', 0],
      ['planter-high', 'cube-seul', 0],
      ['hedge', 'cube-seul', 0],
    ]);
    // Alone in the middle of a larger anchor.
    const large = { ...empty(1, 0, 2), element: { kind: 'planter-low' as const, quarterTurns: 0 } };
    expect(shapes(put('planter-low', 0, 0), large).map(([, shape]) => shape)).toEqual(['cube-seul', 'cube-seul']);
  });
});

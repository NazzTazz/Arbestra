import { describe, expect, it } from 'vitest';
import {
  PLAZA_SIZES,
  PLAZA_WALKER_RADIUS,
  plazaAnchorPosition,
  plazaAnchorTiles,
  plazaBlockers,
  plazaClearance,
  plazaElementSpan,
  plazaEntrances,
  plazaFloor,
  plazaJoinedPieces,
  plazaAmenities,
  plazaOpenEntrances,
  plazaSeats,
  plazaRecipeRefusal,
  plazaRoutes,
  plazaTints,
  type PlazaAnchor,
  type PlazaAnchorSpan,
  type PlazaElementKind,
  type PlazaRecipe,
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

describe('squares', () => {
  it('takes the smallest anchor for an element, and centres it on the square', () => {
    expect([plazaElementSpan('fountain'), plazaElementSpan('bush-cube')]).toEqual([4, 1]);
    expect(plazaAnchorPosition(SQUARE, put('fountain', 4, 4))).toEqual({ x: 0, y: 0 });
    expect(plazaAnchorPosition(LONG, empty(17, 9, 2))).toEqual({ x: 0, y: 0 });
    expect(plazaAnchorPosition(LONG, empty(0, 19))).toEqual({ x: -4.375, y: 2.375 });
  });

  it('opens one cell in the middle of each side', () => {
    expect(plazaEntrances(LONG)).toEqual([
      [16, 17, 18, 19],
      [323, 359, 395, 431],
      [700, 701, 702, 703],
      [288, 324, 360, 396],
    ]);
    expect(plazaEntrances(SQUARE)[0]).toEqual([4, 5, 6, 7]);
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

  it('names the anchor that closes the way, empty or not, and nothing before it', () => {
    // A hedge around the entrance −y, one tile inside, closed by its last bush.
    const ring = [3, 4, 5, 6, 7, 8].map((column) => put('bush-cube', column, 1)),
      left = put('bush-cube', 3, 0),
      right = put('bush-cube', 8, 0);
    expect(plazaBlockers(recipe(SQUARE, ...ring, left))).toEqual([]);
    expect(plazaBlockers(recipe(SQUARE, ...ring, left, right))).toEqual([7]);
    // With both ends first, the last gap is closed before the corner is filled.
    expect(plazaBlockers(recipe(SQUARE, right, left, ...ring))).toEqual([6]);
    expect(plazaBlockers(recipe(SQUARE, ...ring, left, empty(8, 0)))).toEqual([7]);
    expect(plazaRecipeRefusal(recipe(SQUARE, ...ring, left, right))).toBe('PASSAGE_BLOCKED');
    // Two bushes touching by a corner leave no way between them.
    const diagonal = [...ring.slice(0, 5), left, put('bush-cube', 8, 0)];
    expect(plazaBlockers(recipe(SQUARE, ...diagonal))).toEqual([6]);
  });

  it('lets a park close its sides, down to a single entrance', () => {
    // One piece in the middle closes a side; on the edge of the entrance it only narrows it.
    const closeNorth = put('bush-cube', 5, 0),
      closeEast = put('bush-cube', 11, 6),
      closeSouth = put('bush-cube', 6, 11),
      closeWest = put('bush-cube', 0, 5);
    expect(plazaOpenEntrances(recipe(SQUARE, put('bush-cube', 4, 0)))).toEqual([true, true, true, true]);
    const park = recipe(SQUARE, closeNorth, closeEast, closeSouth);
    expect(plazaOpenEntrances(park)).toEqual([false, false, false, true]);
    expect(plazaRecipeRefusal(park)).toBeNull();
    // The last one stays open.
    expect(plazaBlockers(recipe(SQUARE, closeNorth, closeEast, closeSouth, closeWest))).toEqual([3]);
    expect(plazaRecipeRefusal(recipe(SQUARE, closeNorth, closeEast, closeSouth, closeWest))).toBe('PASSAGE_BLOCKED');
    // What would cut off an entrance no longer matters once it is closed.
    const ring = [3, 4, 5, 6, 7, 8].map((column) => put('bush-cube', column, 1));
    expect(plazaBlockers(recipe(SQUARE, ...ring, put('bush-cube', 3, 0), put('bush-cube', 8, 0), closeNorth))).toEqual(
      [],
    );
  });

  it('draws nothing towards a closed entrance', () => {
    const closed = [put('bush-cube', 5, 0), put('bush-cube', 6, 11)];
    // A crossing both ways between the two left; none at all in a park with one entrance.
    expect(plazaRoutes(recipe(SQUARE, ...closed)).map((route) => route.length > 0)).toEqual([
      true,
      false,
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(plazaRoutes(recipe(SQUARE, ...closed, put('bush-cube', 11, 6))).flat()).toEqual([]);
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
      [
        { x: -1.5, y: 0 },
        { x: 1.5, y: 0 },
      ],
      [
        { x: 0, y: -1.5 },
        { x: 0, y: 1.5 },
      ],
      [
        { x: 1.5, y: 0 },
        { x: -1.5, y: 0 },
      ],
      [
        { x: 0, y: 1.5 },
        { x: 0, y: -1.5 },
      ],
      // Then each turn to the right, straight to the next entrance.
      [
        { x: -1.5, y: 0 },
        { x: 0, y: -1.5 },
      ],
      [
        { x: 0, y: -1.5 },
        { x: 1.5, y: 0 },
      ],
      [
        { x: 1.5, y: 0 },
        { x: 0, y: 1.5 },
      ],
      [
        { x: 0, y: 1.5 },
        { x: -1.5, y: 0 },
      ],
    ]);
    const fountain = put('fountain', 4, 4),
      covered = new Set(plazaAnchorTiles(SQUARE, fountain)),
      routes = plazaRoutes(recipe(SQUARE, fountain)).slice(0, 4);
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
    for (const route of [aside[0]!, aside[2]!]) expect(route[Math.floor(route.length / 2)]!.y).toBeGreaterThan(0.2);
    // A wall across the square: the way is drawn through the bush that closed it.
    const wall = Array.from({ length: 12 }, (_, column) => put('bush-cube', column, 5)).filter(
      (anchor) => anchor.column !== 0 && anchor.column !== 11,
    );
    const closed = recipe(SQUARE, ...wall, put('bush-cube', 0, 3), put('bush-cube', 1, 4), put('bush-cube', 11, 3));
    expect(plazaRoutes(closed)[1]!.at(-1)).toEqual({ x: 0, y: 1.5 });
  });

  it('turns from an entrance to the next one around what stands in the corner', () => {
    const brazier = put('brazier', 2, 2),
      fountain = put('fountain', 4, 4),
      covered = new Set([brazier, fountain].flatMap((anchor) => plazaAnchorTiles(SQUARE, anchor))),
      turn = plazaRoutes(recipe(SQUARE, brazier, fountain))[4]!;
    expect([turn[0], turn.at(-1)]).toEqual([
      { x: -1.5, y: 0 },
      { x: 0, y: -1.5 },
    ]);
    expect(turn.length).toBeGreaterThan(10);
    for (const point of turn) {
      expect(plazaClearance(SQUARE, point, covered)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
      expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThanOrEqual(1.5);
    }
    const length = turn.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - turn[i]!.x, p.y - turn[i]!.y), 0);
    expect(length).toBeLessThan(1.5 * Math.SQRT2 * 1.25);
  });

  it('crosses and turns in a long square too, from each entrance to the right one', () => {
    const anchors = [put('fountain', 16, 8), put('fountain', 6, 4), put('bush-cube', 11, 6), put('well', 25, 12)],
      covered = new Set(anchors.flatMap((anchor) => plazaAnchorTiles(LONG, anchor))),
      [north, east, south, west] = [
        { x: 0, y: -2.5 },
        { x: 4.5, y: 0 },
        { x: 0, y: 2.5 },
        { x: -4.5, y: 0 },
      ] as const,
      routes = plazaRoutes(recipe(LONG, ...anchors));
    expect(routes.map((route) => [route[0], route.at(-1)])).toEqual([
      [west, east],
      [north, south],
      [east, west],
      [south, north],
      [west, north],
      [north, east],
      [east, south],
      [south, west],
    ]);
    for (const route of routes) {
      for (const point of route) expect(plazaClearance(LONG, point, covered)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
      const length = route.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - route[i]!.x, p.y - route[i]!.y), 0),
        straight = Math.hypot(route.at(-1)!.x - route[0]!.x, route.at(-1)!.y - route[0]!.y);
      expect(length).toBeLessThan(straight * 1.25);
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

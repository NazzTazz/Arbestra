import { describe, expect, it } from 'vitest';
import {
  PLAZA_WALKER_RADIUS,
  plazaAnchorPosition,
  plazaAnchorTiles,
  plazaBlockers,
  plazaClearance,
  plazaElementSpan,
  plazaEntrances,
  plazaFloor,
  plazaJoinedPieces,
  plazaRecipeRefusal,
  plazaRoutes,
  plazaTints,
  type PlazaAnchor,
  type PlazaAnchorSpan,
  type PlazaElementKind,
  type PlazaRecipe,
  type PlazaSize,
} from './plazas.js';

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
    expect(plazaAnchorPosition(3, put('fountain', 4, 4))).toEqual({ x: 0, y: 0 });
    expect(plazaAnchorPosition(2, empty(3, 3, 2))).toEqual({ x: 0, y: 0 });
    expect(plazaAnchorPosition(2, empty(0, 7))).toEqual({ x: -0.875, y: 0.875 });
  });

  it('opens one cell in the middle of each side', () => {
    expect(plazaEntrances(2)).toEqual([
      [2, 3, 4, 5],
      [23, 31, 39, 47],
      [58, 59, 60, 61],
      [16, 24, 32, 40],
    ]);
    expect(plazaEntrances(3)[0]).toEqual([4, 5, 6, 7]);
  });

  it('refuses what cannot stand where it is', () => {
    expect(plazaRecipeRefusal(recipe(3, put('fountain', 4, 4), put('bush-cube', 0, 0), empty(9, 9)))).toBeNull();
    expect(plazaRecipeRefusal(recipe(3, put('fountain', 9, 4)))).toBe('ANCHOR_OUTSIDE');
    expect(plazaRecipeRefusal(recipe(2, empty(8, 0)))).toBe('ANCHOR_OUTSIDE');
    expect(plazaRecipeRefusal(recipe(3, put('brazier', 5, 0)))).toBe('ENTRANCE_BLOCKED');
    expect(plazaRecipeRefusal(recipe(3, put('fountain', 4, 4), put('brazier', 5, 5)))).toBe('ANCHOR_OVERLAP');
    expect(plazaRecipeRefusal(recipe(3, { ...empty(0, 0, 2), element: { kind: 'fountain', quarterTurns: 0 } }))).toBe(
      'ELEMENT_TOO_LARGE',
    );
    // The fountain takes the whole way of the small square's middle, but not its edge.
    expect(plazaRecipeRefusal(recipe(2, put('fountain', 2, 2)))).toBeNull();
    expect(plazaRecipeRefusal({ ...recipe(3), floor: plazaFloor(2, 'earth') })).toBe('RECIPE_MALFORMED');
    expect(plazaRecipeRefusal({ ...recipe(3), tints: plazaTints(3, 'slate') })).toBeNull();
    expect(plazaRecipeRefusal({ ...recipe(3), tints: plazaTints(2) })).toBe('RECIPE_MALFORMED');
    expect(plazaRecipeRefusal({ ...recipe(3), tints: plazaTints(3).fill('#ff0000' as 'slate') })).toBe(
      'RECIPE_MALFORMED',
    );
    expect(plazaRecipeRefusal({ ...recipe(3), model: 'place.glb' })).toBe('RECIPE_MALFORMED');
  });

  it('names the anchor that closes the way, empty or not, and nothing before it', () => {
    // A hedge around the entrance −y, one tile inside, closed by its last bush.
    const ring = [3, 4, 5, 6, 7, 8].map((column) => put('bush-cube', column, 1)),
      left = put('bush-cube', 3, 0),
      right = put('bush-cube', 8, 0);
    expect(plazaBlockers(recipe(3, ...ring, left))).toEqual([]);
    expect(plazaBlockers(recipe(3, ...ring, left, right))).toEqual([7]);
    // With both ends first, the last gap is closed before the corner is filled.
    expect(plazaBlockers(recipe(3, right, left, ...ring))).toEqual([6]);
    expect(plazaBlockers(recipe(3, ...ring, left, empty(8, 0)))).toEqual([7]);
    expect(plazaRecipeRefusal(recipe(3, ...ring, left, right))).toBe('PASSAGE_BLOCKED');
    // Two bushes touching by a corner leave no way between them.
    const diagonal = [...ring.slice(0, 5), left, put('bush-cube', 8, 0)];
    expect(plazaBlockers(recipe(3, ...diagonal))).toEqual([6]);
  });

  it('opens the square again once every blocker is taken away, whatever the filling', () => {
    let closed = 0;
    for (let seed = 1; seed <= 80; seed++) {
      let state = seed;
      const random = (n: number) => (state = (state * 16807) % 2147483647) % n,
        entrances = new Set(plazaEntrances(3).flat()),
        anchors = Array.from({ length: 144 }, (_, index) => index)
          .filter((index) => !entrances.has(index) && random(10) < 4)
          .map((index) => put(random(2) ? 'bush-cube' : 'bush-quarter', index % 12, Math.floor(index / 12), random(4))),
        blockers = new Set(plazaBlockers(recipe(3, ...anchors)));
      if (blockers.size) closed++;
      expect(plazaRecipeRefusal(recipe(3, ...anchors.filter((_, index) => !blockers.has(index))))).toBeNull();
      // Every bush has a shape too.
      expect(plazaJoinedPieces(recipe(3, ...anchors))).toHaveLength(anchors.length);
    }
    expect(closed).toBeGreaterThan(10);
  });

  it('crosses straight, bends around what is in the way, and runs into what closes it', () => {
    expect(plazaRoutes(recipe(3, put('bush-cube', 0, 0)))).toEqual([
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
      covered = new Set(plazaAnchorTiles(3, fountain)),
      routes = plazaRoutes(recipe(3, fountain)).slice(0, 4);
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
        expect(plazaClearance(3, point, covered)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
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
    const aside = plazaRoutes(recipe(3, put('fountain', 4, 3)));
    for (const route of [aside[0]!, aside[2]!]) expect(route[Math.floor(route.length / 2)]!.y).toBeGreaterThan(0.2);
    // A wall across the square: the way is drawn through the bush that closed it.
    const wall = Array.from({ length: 12 }, (_, column) => put('bush-cube', column, 5)).filter(
      (anchor) => anchor.column !== 0 && anchor.column !== 11,
    );
    const closed = recipe(3, ...wall, put('bush-cube', 0, 3), put('bush-cube', 1, 4), put('bush-cube', 11, 3));
    expect(plazaRoutes(closed)[1]!.at(-1)).toEqual({ x: 0, y: 1.5 });
  });

  it('turns from an entrance to the next one around what stands in the corner', () => {
    const brazier = put('brazier', 2, 2),
      fountain = put('fountain', 4, 4),
      covered = new Set([brazier, fountain].flatMap((anchor) => plazaAnchorTiles(3, anchor))),
      turn = plazaRoutes(recipe(3, brazier, fountain))[4]!;
    expect([turn[0], turn.at(-1)]).toEqual([
      { x: -1.5, y: 0 },
      { x: 0, y: -1.5 },
    ]);
    expect(turn.length).toBeGreaterThan(10);
    for (const point of turn) {
      expect(plazaClearance(3, point, covered)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
      expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThanOrEqual(1.5);
    }
    const length = turn.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - turn[i]!.x, p.y - turn[i]!.y), 0);
    expect(length).toBeLessThan(1.5 * Math.SQRT2 * 1.25);
  });

  it('joins the hedge of a corner, and leaves a brazier or a round bush out of it', () => {
    const corner = [put('bush-quarter', 0, 0, 2), put('bush-cube', 1, 0), put('bush-cube', 2, 0)];
    expect(plazaJoinedPieces(recipe(3, ...corner)).map((p) => [p.shape, p.quarterTurns])).toEqual([
      // Joined towards +x only: base side 2 turned twice.
      ['quart-bout-a', 2],
      ['cube-droit', 0],
      ['cube-bout', 2],
    ]);
    const broken = [put('bush-cube', 0, 0), put('brazier', 1, 0), put('bush-round', 0, 1)];
    expect(plazaJoinedPieces(recipe(3, ...broken)).map((p) => p.shape)).toEqual(['cube-seul']);
    // The round side of a quarter never joins.
    const turned = [put('bush-quarter', 0, 0, 0), put('bush-cube', 1, 0)];
    expect(plazaJoinedPieces(recipe(3, ...turned)).map((p) => p.shape)).toEqual(['quart-seul', 'cube-seul']);
  });

  it('makes one long planter of a row, never joined to a hedge or to the other profile', () => {
    const shapes = (...anchors: PlazaAnchor[]) =>
      plazaJoinedPieces(recipe(3, ...anchors)).map((p) => [p.family, p.shape, p.quarterTurns]);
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

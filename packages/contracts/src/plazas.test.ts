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
  plazaHedges,
  plazaRecipeRefusal,
  plazaRoutes,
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
      expect(plazaHedges(recipe(3, ...anchors))).toHaveLength(anchors.length);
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
    ]);
    const fountain = put('fountain', 4, 4),
      covered = new Set(plazaAnchorTiles(3, fountain)),
      routes = plazaRoutes(recipe(3, fountain));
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
    for (const { x, y } of routes.flat())
      // Within the width of the line the workshop draws.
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

  it('joins the hedge of a corner, and leaves a brazier or a round bush out of it', () => {
    const corner = [put('bush-quarter', 0, 0, 2), put('bush-cube', 1, 0), put('bush-cube', 2, 0)];
    expect(plazaHedges(recipe(3, ...corner)).map((p) => [p.shape, p.quarterTurns])).toEqual([
      // Joined towards +x only: base side 2 turned twice.
      ['quart-bout-a', 2],
      ['cube-droit', 0],
      ['cube-bout', 2],
    ]);
    const broken = [put('bush-cube', 0, 0), put('brazier', 1, 0), put('bush-round', 0, 1)];
    expect(plazaHedges(recipe(3, ...broken)).map((p) => p.shape)).toEqual(['cube-seul']);
    // The round side of a quarter never joins.
    const turned = [put('bush-quarter', 0, 0, 0), put('bush-cube', 1, 0)];
    expect(plazaHedges(recipe(3, ...turned)).map((p) => p.shape)).toEqual(['quart-seul', 'cube-seul']);
  });
});

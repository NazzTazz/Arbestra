import { describe, expect, it } from 'vitest';
import {
  plazaAnchorPosition,
  plazaAnchors,
  plazaAnchorCapacity,
  plazaHedges,
  plazaRecipeRefusal,
  type PlazaAnchor,
  type PlazaElementKind,
  type PlazaRecipe,
  type PlazaSize,
} from './plazas.js';

const band = (column: number, row: number): PlazaAnchor => ({ at: 'band', column, row });
const put = (kind: PlazaElementKind, anchor: PlazaAnchor, quarterTurns = 0) => ({ kind, anchor, quarterTurns });
const recipe = (size: PlazaSize, ...elements: PlazaRecipe['elements']): PlazaRecipe => ({
  size,
  surface: 'stone-1',
  elements,
});

describe('squares', () => {
  it('counts the anchors of the spec: 28 + 4 + 1, and 12 + 1 for the small one', () => {
    const count = (size: PlazaSize, at: string) => plazaAnchors(size).filter((a) => a.at === at).length;
    expect([count(3, 'band'), count(3, 'inner'), count(3, 'centre')]).toEqual([28, 4, 1]);
    expect([count(2, 'band'), count(2, 'inner'), count(2, 'centre')]).toEqual([12, 0, 1]);
  });

  it.each([2, 3] as const)('keeps a %i × %i square open on its four sides with every anchor full', (size) => {
    const step = 1 / 32,
      half = size / 2,
      side = size / step,
      walker = 0.1;
    // The widest square footprint each anchor may hold, grown by half a villager.
    const blocks = plazaAnchors(size).map((a) => ({
      ...plazaAnchorPosition(size, a),
      reach: plazaAnchorCapacity(size, a)! / 2 + walker,
    }));
    const at = (index: number) => (index + 0.5) * step - half;
    const free = (i: number, j: number) =>
      i >= 0 &&
      j >= 0 &&
      i < side &&
      j < side &&
      blocks.every((b) => Math.abs(at(i) - b.x) >= b.reach || Math.abs(at(j) - b.y) >= b.reach);
    const middle = side / 2,
      seen = new Set([`${middle},0`]),
      queue: Array<[number, number]> = [[middle, 0]];
    expect(free(middle, 0)).toBe(true);
    for (let next = queue.pop(); next; next = queue.pop())
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const [i, j] = [next[0] + dx, next[1] + dy];
        if (seen.has(`${i},${j}`) || !free(i, j)) continue;
        seen.add(`${i},${j}`);
        queue.push([i, j]);
      }
    for (const exit of [`${middle},${side - 1}`, `0,${middle}`, `${side - 1},${middle}`])
      expect(seen.has(exit)).toBe(true);
  });

  it('refuses what an anchor cannot take', () => {
    expect(plazaRecipeRefusal(recipe(3, put('fountain', { at: 'centre' }), put('bush-cube', band(0, 0))))).toBeNull();
    expect(plazaRecipeRefusal(recipe(2, put('fountain', { at: 'centre' })))).toBe('ELEMENT_TOO_LARGE');
    expect(plazaRecipeRefusal(recipe(3, put('fountain', band(0, 0))))).toBe('ELEMENT_TOO_LARGE');
    // An entrance, the inside of the square, a slot of the larger square.
    expect(plazaRecipeRefusal(recipe(3, put('brazier', band(4, 0))))).toBe('ANCHOR_MISSING');
    expect(plazaRecipeRefusal(recipe(3, put('brazier', band(1, 1))))).toBe('ANCHOR_MISSING');
    expect(plazaRecipeRefusal(recipe(2, put('brazier', band(11, 0))))).toBe('ANCHOR_MISSING');
    expect(plazaRecipeRefusal(recipe(2, put('brazier', { at: 'inner', corner: 0 })))).toBe('ANCHOR_MISSING');
    expect(plazaRecipeRefusal(recipe(3, put('brazier', band(0, 0)), put('bush-cube', band(0, 0))))).toBe(
      'ANCHOR_OCCUPIED',
    );
    expect(plazaRecipeRefusal({ ...recipe(3), model: 'place.glb' })).toBe('RECIPE_MALFORMED');
  });

  it('joins the hedge of a corner, and leaves a brazier or a round bush out of it', () => {
    const corner = [put('bush-quarter', band(0, 0), 2), put('bush-cube', band(1, 0)), put('bush-cube', band(2, 0))];
    expect(plazaHedges(recipe(3, ...corner)).map((p) => [p.shape, p.quarterTurns])).toEqual([
      // Joined towards +x only: base side 2 turned twice.
      ['quart-bout-a', 2],
      ['cube-droit', 0],
      ['cube-bout', 2],
    ]);
    const broken = [put('bush-cube', band(0, 0)), put('brazier', band(1, 0)), put('bush-round', band(0, 1))];
    expect(plazaHedges(recipe(3, ...broken)).map((p) => p.shape)).toEqual(['cube-seul']);
    // The round side of a quarter never joins.
    const turned = [put('bush-quarter', band(0, 0), 0), put('bush-cube', band(1, 0))];
    expect(plazaHedges(recipe(3, ...turned)).map((p) => p.shape)).toEqual(['quart-seul', 'cube-seul']);
  });

  it('finds a shape for every bush, whatever the filling', () => {
    for (let seed = 1; seed <= 60; seed++) {
      let state = seed;
      const random = (n: number) => (state = (state * 16807) % 2147483647) % n;
      const elements = plazaAnchors(3)
        .filter((a) => a.at === 'band' && random(4))
        .map((a) => put(random(2) ? 'bush-cube' : 'bush-quarter', a, random(4)));
      expect(plazaHedges(recipe(3, ...elements))).toHaveLength(elements.length);
    }
  });
});

import {
  PLAZA_SIZES,
  PLAZA_WALKER_RADIUS,
  plazaRoutes,
  type PlazaAnchor,
  type PlazaElementKind,
  type PlazaRecipe,
} from '@arbestra/contracts';
import { describe, expect, it } from 'vitest';
import { plazaPath, plazaPlace, PlazaStroller, type PlazaPlace } from './plaza-stroll';

const SQUARE = PLAZA_SIZES[0];
const put = (kind: PlazaElementKind, column: number, row: number, span: 1 | 2 | 4 = 1, quarterTurns = 0) =>
  ({ column, row, span, element: { kind, quarterTurns } }) as PlazaAnchor;
const hedge = [
  ...Array.from({ length: 12 }, (_, i) => [put('bush-cube', i, 11), put('bush-cube', 11, i)]).flat(),
  ...Array.from({ length: 11 }, (_, i) => put('bush-cube', 0, i)),
];
/** A park open to the south (−y) alone: a well in the middle, a bench on either side. */
const park: Pick<PlazaRecipe, 'size' | 'anchors'> = {
  size: SQUARE,
  anchors: [...hedge, put('well', 5, 5, 2), put('bench', 1, 5, 2, 0), put('bench', 9, 5, 2, 2)],
};
const crowd = (place: PlazaPlace, count = 6) => {
  const all: PlazaStroller[] = [];
  for (let i = 0; i < count; i++) all.push(new PlazaStroller(place, all, i));
  return all;
};

describe('villagers in a square', () => {
  it('stroll, sit down and leave by the only entrance, and never walk through anything', () => {
    const place = plazaPlace(park),
      all = crowd(place),
      seen = new Set<string>(),
      gone = all.map(() => 0),
      last = all.map(() => ({ x: 0, y: 0 }));
    let furthest = 0,
      closest = Infinity,
      lowest = 1,
      shared = false;
    expect(place.seats).toHaveLength(4);
    for (let t = 0; t < 600; t += 1 / 30) {
      all.forEach((each, i) => {
        const was = each.visible;
        each.update(1 / 30);
        if (was && !each.visible) {
          gone[i]!++;
          expect(each.y).toBeCloseTo(-1.5, 3);
        }
        if (!each.visible) return;
        seen.add(each.phase);
        // No jump, standing up and sitting down included.
        if (was) furthest = Math.max(furthest, Math.hypot(each.x - last[i]!.x, each.y - last[i]!.y));
        last[i] = { x: each.x, y: each.y };
        // The bench is the one thing they walk up to.
        if (!each.seat && each.phase === 'look') closest = Math.min(closest, place.ground.clearance(each));
        if (each.phase === 'sit') lowest = Math.min(lowest, each.seated);
      });
      const taken = all.flatMap(({ seat }) => (seat ? [seat] : []));
      shared ||= new Set(taken).size !== taken.length;
    }
    expect(furthest).toBeLessThan(0.03);
    expect(closest).toBeGreaterThanOrEqual(PLAZA_WALKER_RADIUS);
    expect([lowest, shared]).toEqual([1, false]);
    expect([...seen].sort()).toEqual(['get-up', 'look', 'sit', 'sit-down', 'walk']);
    for (const times of gone) expect(times).toBeGreaterThan(1);
  });

  it('walk around what is in the way', () => {
    const { ground } = plazaPlace(park),
      path = plazaPath(ground, { x: 0, y: -1.4 }, { x: 0.1, y: 1.1 })!;
    expect(path.length).toBeGreaterThan(2);
    for (let i = 1; i < path.length; i++)
      for (let t = 0; t <= 1; t += 0.05)
        expect(
          ground.clearance({
            x: path[i - 1]!.x + (path[i]!.x - path[i - 1]!.x) * t,
            y: path[i - 1]!.y + (path[i]!.y - path[i - 1]!.y) * t,
          }),
        ).toBeGreaterThan(PLAZA_WALKER_RADIUS * 0.9);
    expect(plazaPath(ground, { x: 0, y: -1.4 }, { x: 0, y: 0 })).toBeNull();
  });

  it('read the ground when they set off, never on the way', () => {
    const place = plazaPlace(park),
      [one] = crowd(place, 1);
    let reads = 0;
    const { clearance } = place.ground;
    place.ground.clearance = (point) => {
      reads++;
      return clearance(point);
    };
    let busy = 0,
      most = 0;
    for (let i = 0; i < 18_000; i++) {
      const before = reads;
      one!.update(1 / 30);
      if (reads > before) busy++;
      most = Math.max(most, reads - before);
    }
    expect(busy).toBeGreaterThan(5);
    // Ten minutes: about one search every ten seconds, and a bounded one.
    expect(busy).toBeLessThan(120);
    expect(most).toBeLessThan(6000);
  });

  it('get up when their bench goes, and wait when the last entrance closes', () => {
    const all = crowd(plazaPlace(park));
    const sitting = () => all.find((each) => each.phase === 'sit');
    for (let i = 0; i < 20_000 && !sitting(); i++) for (const each of all) each.update(1 / 30);
    const one = sitting()!,
      bare = plazaPlace({ size: SQUARE, anchors: park.anchors.filter(({ element }) => element?.kind !== 'bench') });
    for (const each of all) each.settle(bare);
    expect([one.phase, one.seat]).toEqual(['walk', null]);
    const shut = plazaPlace({
      size: SQUARE,
      anchors: [...park.anchors, put('bush-cube', 5, 0), put('bush-cube', 6, 0)],
    });
    for (const each of all) each.settle(shut);
    for (let i = 0; i < 300; i++) for (const each of all) each.update(1 / 30);
    expect(all.filter(({ visible }) => visible).every(({ phase }) => phase === 'look')).toBe(true);
  });

  it('also cross a square with several entrances by its routes', () => {
    const bare = { size: SQUARE, anchors: [] },
      route = plazaRoutes(bare)[0]!,
      all = crowd(plazaPlace(bare, [{ from: 3, to: 1, route }]));
    let crossed = 0;
    for (let i = 0; i < 18_000; i++)
      for (const each of all) {
        const was = each.visible;
        each.update(1 / 30);
        if (was && !each.visible && each.x === route.at(-1)!.x && each.y === route.at(-1)!.y) crossed++;
      }
    expect(crossed).toBeGreaterThan(0);
  });
});

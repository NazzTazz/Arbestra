import {
  PLAZA_SIZES,
  PLAZA_WALKER_RADIUS,
  plazaAnchorTiles,
  plazaClearance,
  plazaDoors,
  plazaAnchorPosition,
  plazaBlockers,
  plazaElementOrigin,
  plazaFreeBorder,
  plazaGround,
  plazaJoinedPieces,
  plazaRecipeRefusal,
  plazaRouteSteps,
  plazaRoutes,
  plazaSeats,
  type PlazaAnchor,
  type PlazaElementKind,
  type PlazaPoint,
  type PlazaRecipe,
} from '@arbestra/contracts';
import { describe, expect, it } from 'vitest';
import { benchStrip, frenchGarden, maze, oracleSquare, parvis as parvisModel } from '../../bench/place-models';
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
  it('stroll, sit down and leave by the only open side, and never walk through anything', () => {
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
    expect(place.doors).toEqual([{ x: 0, y: -1.5 }, null, null, null]);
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

  it('come in and leave by the next opening when something stands on their arrival', () => {
    const narrowed = plazaPlace({
        size: SQUARE,
        anchors: [...park.anchors, put('bush-cube', 5, 0), put('bush-cube', 6, 0)],
      }),
      all = crowd(narrowed);
    let gone = 0;
    expect(narrowed.doors[0]).toEqual({ x: 0.375, y: -1.5 });
    for (let i = 0; i < 9000; i++)
      for (const each of all) {
        const was = each.visible;
        each.update(1 / 30);
        if (was === each.visible) continue;
        gone += was ? 1 : 0;
        expect([each.x, each.y].map((value) => Math.round(value * 1000) / 1000)).toEqual([0.375, -1.5]);
      }
    expect(gone).toBeGreaterThan(6);
  });

  it('get up when their bench goes, and are gone from floor that nothing reaches any more', () => {
    const all = crowd(plazaPlace(park));
    const sitting = () => all.find((each) => each.phase === 'sit');
    for (let i = 0; i < 20_000 && !sitting(); i++) for (const each of all) each.update(1 / 30);
    const one = sitting()!,
      bare = plazaPlace({ size: SQUARE, anchors: park.anchors.filter(({ element }) => element?.kind !== 'bench') });
    for (const each of all) each.settle(bare);
    expect([one.phase, one.seat]).toEqual(['walk', null]);
    const shut = plazaPlace({
      size: SQUARE,
      anchors: [...park.anchors, ...Array.from({ length: 10 }, (_, i) => put('bush-cube', i + 1, 0))],
    });
    expect(shut.doors).toEqual([null, null, null, null]);
    // Whoever was seated stays on their bench; nobody else is left standing in a square one cannot leave.
    const seated = all.filter(({ phase }) => phase === 'sit').length;
    for (const each of all) each.settle(shut);
    for (let i = 0; i < 300; i++) for (const each of all) each.update(1 / 30);
    expect(all.filter(({ visible }) => visible).length).toBeLessThanOrEqual(seated);
    expect(all.filter(({ visible }) => visible).every(({ seat }) => seat === null)).toBe(true);
  });

  it('are gone from a nook that closes on them, and keep strolling in the rest of the square', () => {
    const bare = { size: SQUARE, anchors: [] as PlazaAnchor[] },
      all = crowd(plazaPlace(bare));
    // Until one stands looking around in the corner of the first three tiles by three.
    const inCorner = () =>
      all.find((each) => each.visible && each.phase === 'look' && each.x < -0.75 && each.y < -0.75);
    for (let i = 0; i < 60_000 && !inCorner(); i++) for (const each of all) each.update(1 / 30);
    const one = inCorner()!,
      // Nine tiles of floor shut off by a hedge: a nook, and a sound square.
      nook = plazaPlace({
        size: SQUARE,
        anchors: [
          ...[0, 1, 2].map((column) => put('bush-cube', column, 3)),
          ...[0, 1, 2].map((row) => put('bush-cube', 3, row)),
        ],
      });
    expect(one).toBeDefined();
    expect(nook.ground.reached[nook.ground.tileAt(one)]).toBe(0);
    const elsewhere = all.filter((each) => each !== one && each.visible && each.phase === 'walk' && each.x > 0);
    for (const each of all) each.settle(nook);
    expect(one.visible).toBe(false);
    for (const each of elsewhere) expect(each.visible).toBe(true);
    // Back in by a door, never into the nook again.
    for (let i = 0; i < 9000; i++)
      for (const each of all) {
        each.update(1 / 30);
        if (each.visible && each.phase === 'look') expect(each.x > -0.75 || each.y > -0.75).toBe(true);
      }
  });

  it('also cross a square with several doors by its routes, both ways', () => {
    const bare = { size: SQUARE, anchors: [] },
      place = plazaPlace(bare, undefined, plazaRoutes(bare)),
      all = crowd(place),
      crossed = new Set<number>();
    // Six straight lines between four doors, each walked both ways.
    expect(place.crossings).toHaveLength(12);
    for (let i = 0; i < 18_000; i++)
      for (const each of all) {
        const was = each.visible;
        each.update(1 / 30);
        if (!was || each.visible) continue;
        // Whoever strolled leaves just inside a door; whoever crossed, at the very end of a route.
        const door = place.doors.findIndex((point) => point!.x === each.x && point!.y === each.y);
        if (door >= 0) crossed.add(door);
      }
    expect([...crossed].sort()).toEqual([0, 1, 2, 3]);
  });
});

describe('the square drawn for the university', () => {
  const parvis = parvisModel(),
    { size, anchors } = parvis;
  /** The one-tile gaps in the row of planters along each long side, by their column. */
  const GAPS = [3, 6, 9, 12, 15, 20, 23, 26, 29, 32];
  /** The columns where a way goes through the row of planters of the side −y. */
  const through = (route: readonly PlazaPoint[]) => [
    ...new Set(route.filter(({ y }) => y > -2.25 && y < -2).map(({ x }) => Math.floor((x + 4.5) * 4))),
  ];
  const clearOf = (recipe: PlazaRecipe) => {
    const covered = new Set(recipe.anchors.flatMap((anchor) => plazaAnchorTiles(size, anchor)));
    return (point: PlazaPoint) => plazaClearance(size, point, covered);
  };

  it('stands as it is: its whole border lets one in, and its ways go through its one-tile openings', () => {
    expect(plazaRecipeRefusal(parvis)).toBeNull();
    expect(plazaFreeBorder(parvis).map((side) => side.length)).toEqual([36, 20, 36, 20]);
    expect(plazaDoors(parvis)).toEqual([
      { x: 0, y: -2.5 },
      { x: 4.5, y: 0 },
      { x: 0, y: 2.5 },
      { x: -4.5, y: 0 },
    ]);
    const routes = plazaRoutes(parvis),
      clearance = clearOf(parvis);
    // Nothing is straight here: two ways across each pair of sides, and a line for each turn.
    expect(routes.map(({ from, to }) => `${from}>${to}`)).toEqual([
      '0>1',
      '0>2',
      '2>0',
      '3>0',
      '1>2',
      '1>3',
      '3>1',
      '2>3',
    ]);
    for (const { from, to, points } of routes) {
      for (const point of points) expect(clearance(point)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
      if (from !== 0 && to !== 0) continue;
      // In or out by the side −y: through one gap of its planters, never over them.
      const gaps = through(points);
      expect(gaps).toHaveLength(1);
      expect(GAPS).toContain(gaps[0]);
    }
  });

  it('sends a way through the next opening when something is put down on it', () => {
    const across = (recipe: PlazaRecipe) => plazaRoutes(recipe).find(({ from, to }) => from === 0 && to === 2)!.points,
      [gap] = through(across(parvis)),
      planter: PlazaAnchor = { column: gap!, row: 1, span: 1, element: { kind: 'planter-low', quarterTurns: 0 } },
      filled = { ...parvis, anchors: [...anchors, planter] },
      moved = across(filled),
      clearance = clearOf(filled);
    expect(plazaRecipeRefusal(filled)).toBeNull();
    expect(moved.at(-1)).toEqual({ x: 0, y: 2.5 });
    for (const point of moved) expect(clearance(point)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
    const [next] = through(moved);
    expect(next).not.toBe(gap);
    expect(GAPS).toContain(next);
    // Two planters on the arrival itself: the way starts from the free tile beside them.
    const onArrival = [17, 18].map(
        (column): PlazaAnchor => ({ column, row: 0, span: 1, element: { kind: 'planter-low', quarterTurns: 0 } }),
      ),
      shifted = { ...parvis, anchors: [...anchors, ...onArrival] };
    expect(plazaRecipeRefusal(shifted)).toBeNull();
    expect(across(shifted)[0]).toEqual({ x: 0.375, y: -2.5 });
  });
});

describe('the benches of the squares drawn before 1 January 2027', () => {
  const seatsOf = (recipe: PlazaRecipe) =>
    plazaSeats(recipe)
      .map(({ x, y, quarterTurns }) => [x, y, quarterTurns].map((value) => Math.round(value * 1e6) / 1e6).join())
      .sort();
  /** As it was drawn: each bench back on the square of two tiles its strip is the back of. */
  const onSquares = (recipe: PlazaRecipe): PlazaRecipe => ({
    ...recipe,
    anchors: recipe.anchors.map((anchor) => {
      if (anchor.element?.kind !== 'bench') return anchor;
      const turns = anchor.element.quarterTurns;
      return {
        column: anchor.column - (turns === 2 ? 1 : 0),
        row: anchor.row - (turns === 3 ? 1 : 0),
        span: 2,
        element: anchor.element,
      };
    }),
  });

  it('take the strip along their back, and stay where they were', () => {
    const bench = (column: number, row: number, quarterTurns: number): PlazaAnchor => ({
      column,
      row,
      span: 2,
      element: { kind: 'bench', quarterTurns },
    });
    expect([0, 1, 2, 3].map((turns) => benchStrip(bench(4, 6, turns)))).toEqual([
      { column: 4, row: 6, span: 1, depth: 2, element: { kind: 'bench', quarterTurns: 0 } },
      { column: 4, row: 6, span: 2, depth: 1, element: { kind: 'bench', quarterTurns: 1 } },
      { column: 5, row: 6, span: 1, depth: 2, element: { kind: 'bench', quarterTurns: 2 } },
      { column: 4, row: 7, span: 2, depth: 1, element: { kind: 'bench', quarterTurns: 3 } },
    ]);
    // Nothing else changes, a strip least of all.
    const well: PlazaAnchor = { column: 4, row: 6, span: 2, element: { kind: 'well', quarterTurns: 1 } };
    expect(benchStrip(well)).toBe(well);
    const strip = benchStrip(bench(4, 6, 3));
    expect(benchStrip(strip)).toBe(strip);
    for (const turns of [0, 1, 2, 3])
      expect(plazaElementOrigin(SQUARE, benchStrip(bench(4, 6, turns)))).toEqual(
        plazaAnchorPosition(SQUARE, bench(4, 6, turns)),
      );
  });

  it('leave the square of the Oracle sound, its eight benches around the statue', () => {
    const oracle = oracleSquare(),
      benches = oracle.anchors.filter(({ element }) => element?.kind === 'bench');
    expect(plazaRecipeRefusal(oracle)).toBeNull();
    expect(oracle.anchors.map(({ element }) => element!.kind)).toEqual([
      'oracle_statue',
      ...Array.from({ length: 8 }, () => 'bench'),
      ...Array.from({ length: 4 }, () => 'brazier'),
      ...Array.from({ length: 4 }, () => 'planter-low'),
    ]);
    // Two per side, each on the strip along its back: the outer row or column of the square it was drawn on.
    expect(benches.map(({ column, row, span, depth }) => [column, row, span, depth])).toEqual([
      [3, 1, 2, 1],
      [7, 1, 2, 1],
      [1, 3, 1, 2],
      [1, 7, 1, 2],
      [3, 10, 2, 1],
      [7, 10, 2, 1],
      [10, 7, 1, 2],
      [10, 3, 1, 2],
    ]);
    // Drawn on squares of two tiles, it gave the same sixteen seats.
    const drawnOnSquares = onSquares(oracle);
    expect(drawnOnSquares.anchors.slice(1, 9).map(({ column, row, span }) => [column, row, span])).toEqual([
      [3, 1, 2],
      [7, 1, 2],
      [1, 3, 2],
      [1, 7, 2],
      [3, 9, 2],
      [7, 9, 2],
      [9, 7, 2],
      [9, 3, 2],
    ]);
    expect(plazaRecipeRefusal(drawnOnSquares)).toBeNull();
    expect(plazaSeats(oracle)).toHaveLength(16);
    expect(seatsOf(oracle)).toEqual(seatsOf(drawnOnSquares));
    expect(plazaFreeBorder(oracle).map((side) => side.length)).toEqual([12, 12, 12, 12]);
    expect(plazaRoutes(oracle)).toHaveLength(8);
    // Its floor: small stone, a frame and a square in the natural tint on a light ground.
    expect(new Set(oracle.floor)).toEqual(new Set(['stone-1']));
    expect(oracle.tints.filter((tint) => tint === 'natural')).toHaveLength(28 + 16);
    expect([oracle.tints[0], oracle.tints[2 * 12 + 2], oracle.tints[5 * 12 + 5]]).toEqual([
      'light',
      'natural',
      'natural',
    ]);
  });

  it('keep the seats of the square of the university', () => {
    expect(plazaRecipeRefusal(parvisModel())).toBeNull();
    // Ten benches along each row of planters, their backs to it: one of them was once turned by mistake.
    const rows = (row: number) =>
      parvisModel()
        .anchors.filter((anchor) => anchor.element?.kind === 'bench' && anchor.row === row && anchor.depth === 1)
        .map((anchor) => anchor.element!.quarterTurns);
    expect(rows(2)).toEqual(Array.from({ length: 10 }, () => 1));
    expect(rows(17)).toEqual(Array.from({ length: 10 }, () => 3));
    const before = onSquares(parvisModel());
    expect(before.anchors.map(benchStrip)).toEqual(parvisModel().anchors);
    // Every seat there was is still there; a strip leaves the tile in front of a bench free, so more can be reached.
    const seats = seatsOf(parvisModel());
    for (const seat of seatsOf(before)) expect(seats).toContain(seat);
    expect(seats.length).toBeGreaterThanOrEqual(seatsOf(before).length);
  });
});

describe('the « jardin à la française »', () => {
  it('is sound: each corner tile, shut in behind the round of the hedge, is only a nook', () => {
    const garden = frenchGarden(),
      { reached } = plazaGround(garden);
    expect([garden.size.width, garden.size.depth, garden.anchors.length]).toEqual([5, 3, 93]);
    // The four refusals Tristan met on 2 January 2027, before a nook was only closed.
    expect(plazaBlockers(garden)).toEqual([]);
    expect(plazaRecipeRefusal(garden)).toBeNull();
    // One piece of floor, all but the four corner tiles; one comes in by the middle of each side.
    expect([0, 19, 220, 239].map((corner) => reached[corner])).toEqual([0, 0, 0, 0]);
    expect(reached.reduce((sum, each) => sum + each, 0)).toBe(240 - 92 - 4 - 4);
    expect(plazaFreeBorder(garden)).toEqual([
      [8, 9, 10, 11],
      [119, 139],
      [228, 229, 230, 231],
      [100, 120],
    ]);
    expect(plazaRoutes(garden)).toHaveLength(8);
  });

  it('is refused once its four ways in are closed: its corner tiles are no way in', () => {
    // As Tristan closed it on 2 January 2027: twelve bushes in the openings of its four sides.
    const garden = frenchGarden(),
      plugs = [
        [8, 11],
        [9, 11],
        [10, 11],
        [11, 11],
        [19, 6],
        [19, 5],
        [11, 0],
        [10, 0],
        [9, 0],
        [8, 0],
        [0, 5],
        [0, 6],
      ].map(
        ([column, row]): PlazaAnchor => ({
          column: column!,
          row: row!,
          span: 1,
          element: { kind: 'bush-cube', quarterTurns: 0 },
        }),
      ),
      closed = { ...garden, anchors: [...garden.anchors, ...plugs] };
    // The last of the twelve closed the last opening.
    expect(plazaBlockers(closed)).toEqual([93 + 11]);
    expect(plazaRecipeRefusal(closed)).toBe('PASSAGE_BLOCKED');
    expect(plazaFreeBorder(closed)).toEqual([[], [], [], []]);
    expect(plazaDoors(closed)).toEqual([null, null, null, null]);
    expect(plazaGround(closed).reached.every((each) => !each)).toBe(true);
    expect(plazaPlace(closed).seats).toEqual([]);
    // With the last bush left out, a park with a single way in, one tile wide.
    const park = { ...garden, anchors: [...garden.anchors, ...plugs.slice(0, 11)] };
    expect(plazaRecipeRefusal(park)).toBeNull();
    expect(plazaFreeBorder(park)).toEqual([[], [], [], [120]]);
    expect(plazaDoors(park)).toEqual([null, null, null, { x: -2.5, y: 0.125 }]);
    expect(plazaGround(park).reached.reduce((sum, each) => sum + each, 0)).toBe(240 - 92 - 4 - 4 - 11);
    expect(plazaRoutes(park)).toEqual([]);
  });
});

describe('the maze drawn by a tester: corridors one tile wide, two ways in of a single tile', () => {
  const drawing = maze(),
    { size } = drawing,
    covered = new Set(drawing.anchors.flatMap((anchor) => plazaAnchorTiles(size, anchor))),
    clearance = (point: PlazaPoint) => plazaClearance(size, point, covered),
    [south, north] = [
      { x: 1.875, y: -2.5 },
      { x: -0.875, y: 2.5 },
    ];

  it('is sound, and only lets one in where it is open', () => {
    expect([size.width, size.depth, drawing.anchors.length]).toEqual([5, 5, 219]);
    expect(plazaBlockers(drawing)).toEqual([]);
    expect(plazaRecipeRefusal(drawing)).toBeNull();
    // One piece of floor: every tile left free, by either of the two openings.
    expect(plazaGround(drawing).reached.reduce((sum, each) => sum + each, 0)).toBe(400 - 219);
    expect(plazaFreeBorder(drawing)).toEqual([[17], [], [386], []]);
    // No side has its middle free. The arrival of each open side comes in by its opening, never in a hedge; the
    // two sides closed from end to end have none, and no two arrivals share a tile.
    expect(plazaDoors(drawing)).toEqual([south, null, north, null]);
    for (const door of [south, north]) expect(clearance(door)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
    // Every hedge takes a shape the models have: straight pieces, corners, ends and tees.
    const shapes = new Map<string, number>();
    for (const { shape } of plazaJoinedPieces(drawing)) shapes.set(shape, (shapes.get(shape) ?? 0) + 1);
    expect(Object.fromEntries(shapes)).toEqual({ 'cube-angle': 8, 'cube-bout': 26, 'cube-droit': 159, 'cube-t': 26 });
  });

  it('goes from one opening to the other along the corridors, and works two ways out, no more', () => {
    const routes = plazaRoutes(drawing),
      { reached, tileAt } = plazaGround(drawing);
    // A hot path when a player fills a square with hedges: one way each way between the two doors.
    expect([...plazaRouteSteps(drawing)]).toHaveLength(2);
    expect(routes.map(({ from, to }) => `${from}>${to}`)).toEqual(['0>2', '2>0']);
    for (const { from, points } of routes) {
      expect([points[0], points.at(-1)]).toEqual(from ? [north, south] : [south, north]);
      let length = 0;
      points.forEach((point, index) => {
        // Never in a hedge, nor closer than a villager is wide: at each point, and all along each step.
        expect(clearance(point)).toBeGreaterThan(PLAZA_WALKER_RADIUS);
        if (!index) return;
        const last = points[index - 1]!;
        length += Math.hypot(point.x - last.x, point.y - last.y);
        for (let t = 0.1; t < 1; t += 0.1)
          expect(
            clearance({ x: last.x + (point.x - last.x) * t, y: last.y + (point.y - last.y) * t }),
          ).toBeGreaterThanOrEqual(PLAZA_WALKER_RADIUS);
        // In the corridors: on floor one walks on, but for the two points that stand on the outline.
        if (index < points.length - 1) expect(reached[tileAt(point)]).toBe(1);
      });
      // Forty-two tiles by the shortest corridors, ten cells and a half: the corners are rounded, not cut.
      expect(length).toBeGreaterThan(9.5);
      expect(length).toBeLessThanOrEqual(10.5);
    }
  });

  it('is walked through from door to door: nobody steps in to turn round on the doorstep', () => {
    const place = plazaPlace(drawing, undefined, plazaRoutes(drawing)),
      all = crowd(place),
      cameIn = all.map(() => -1),
      since = all.map(() => 0),
      doorOf = (each: PlazaStroller) =>
        place.doors.findIndex((door) => door && Math.hypot(door.x - each.x, door.y - each.y) < 0.01);
    let crossed = 0,
      shortest = Infinity,
      closest = Infinity,
      reads = 0,
      most = 0;
    // No bench, no water, and no room to stand anywhere: a villager has nothing to do there but to go through.
    expect([place.seats.length, place.views.length, place.halts.length]).toEqual([0, 0, 0]);
    const read = place.ground.clearance;
    place.ground.clearance = (point) => {
      reads++;
      return read(point);
    };
    for (let frame = 0; frame < 18_000; frame++)
      all.forEach((each, index) => {
        const was = each.visible,
          before = reads;
        each.update(1 / 30);
        most = Math.max(most, reads - before);
        if (!was && each.visible) {
          cameIn[index] = doorOf(each);
          since[index] = frame;
        }
        if (was && !each.visible) {
          // Out by the other door, after a walk of half a minute or so.
          expect(doorOf(each)).toBe(cameIn[index] ? 0 : 2);
          shortest = Math.min(shortest, (frame - since[index]!) / 30);
          crossed++;
        }
        if (each.visible) closest = Math.min(closest, clearance(each));
      });
    expect(crossed).toBeGreaterThan(60);
    expect(shortest).toBeGreaterThan(20);
    expect(closest).toBeGreaterThanOrEqual(PLAZA_WALKER_RADIUS);
    // The ground is read when one sets off, a bounded number of times, never on the way.
    expect(most).toBeLessThan(6000);
  });
});

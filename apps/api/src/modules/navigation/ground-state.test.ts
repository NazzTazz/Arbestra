import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSpawnTerrainField, GroundGrid, SPAWN_ACCESS_RULES, type GeneratedLandscape } from '@arbestra/contracts';
import { RC1_CANONICAL_CHECKSUM } from '../onboarding/spawn-compute-protocol.js';
import { artifactChecksum } from '../world-generator/artifact.js';
import type { NavigationData } from './context.js';
import { cellsOver, groundEdits, rc1GroundGrid } from './ground-state.js';
import { bareGround, navigationField } from './navigation-field.js';
import { RC1_GROUND_GRID_DIGEST, RC1_GROUND_GRID_RULES } from './rc1-ground-grid.js';

const landscape = JSON.parse(
    readFileSync(new URL('../../../../world-web/public/studies/t1-alpha512-rc1.json', import.meta.url), 'utf8'),
  ) as GeneratedLandscape,
  source = { data: landscape, field: createSpawnTerrainField(landscape) };
const world = (changes: Partial<NavigationData> = {}): NavigationData => ({
  worldId: 'world',
  contextId: 'revision',
  sourceId: `${RC1_CANONICAL_CHECKSUM}:1:1`,
  traversalConstraintsId: 'none',
  width: landscape.width,
  height: landscape.height,
  vertices: [],
  terraces: [],
  treeEdits: [],
  occupancies: [],
  gardens: [],
  accesses: [],
  plans: [],
  ...changes,
});
/** Edits of every kind around open, wooded ground. */
const edited = () => {
  const standing = landscape.forest!.trees.map((t, i) => ({ ...t, i })),
    wood = standing.find((t) => t.x > 60 && t.y > 60)!,
    felled = standing.filter((t) => Math.hypot(t.x - wood.x, t.y - wood.y) < 9).slice(0, 12),
    x = Math.round(wood.x),
    y = Math.round(wood.y);
  expect(felled.length).toBeGreaterThan(3);
  const grove = { initialAmount: 1500, variantSeed: 3, removed: [], grove: true };
  return world({
    vertices: Array.from({ length: 10 }, (_, i) => ({ vertexX: x - 5 + i, vertexY: y - 3, height: 40 + (i % 3) })),
    treeEdits: [
      { cellX: x, cellY: y, initialAmount: 1500, variantSeed: 3, removed: felled.map((t) => t.i), grove: false },
      { ...grove, cellX: x + 12, cellY: y },
      { ...grove, cellX: 0, cellY: 0, removedTrees: [1] },
    ],
  });
};

describe('ground shared by the journeys of a world', () => {
  it('ships the ground of the approved geography, as today’s rules certify it', () => {
    expect(artifactChecksum(landscape)).toBe(RC1_CANONICAL_CHECKSUM);
    expect(SPAWN_ACCESS_RULES).toBe(RC1_GROUND_GRID_RULES);
    const cells = rc1GroundGrid();
    expect(createHash('sha256').update(cells).digest('hex')).toBe(RC1_GROUND_GRID_DIGEST);
    expect(cells.length).toBe(landscape.width * landscape.height);
    // One cell in 16, spread over rows and columns: a rule that changes flips many of them.
    // The whole grid is certified again by scripts/build-ground-grid.ts.
    const fresh = new GroundGrid(bareGround(landscape)),
      wrong: number[] = [];
    for (let cell = 0; cell < cells.length; cell += 1)
      if ((cell + 5 * Math.floor(cell / landscape.width)) % 16 === 0 && fresh.passages(cell) !== cells[cell])
        wrong.push(cell);
    expect(fresh.checks).toBe(cells.length / 16);
    expect(wrong, 'run scripts/build-ground-grid.ts if a rule of the ground changed on purpose').toEqual([]);
  });

  it('certifies again only the cells around the edits, and finds the complete grid', () => {
    const data = edited(),
      { ground } = navigationField(data, source),
      base = rc1GroundGrid(),
      forgotten = [...ground.cells.keys()].filter((cell) => ground.cells[cell] === 0);
    const edits = groundEdits(data, landscape);
    expect(forgotten.length).toBeGreaterThan(0);
    expect(forgotten.length).toBeLessThanOrEqual(edits.size * 12);
    // Everything within 4 cells of an edit, against a grid that knows nothing in advance.
    const nearby = new Set(
        [...edits.values()].flatMap((area) => [...cellsOver({ ...area, half: area.half + 4 }, data)]),
      ),
      kept = new GroundGrid(ground.terrain, ground.cells),
      complete = new GroundGrid(ground.terrain);
    let changed = 0;
    for (const cell of nearby) {
      expect(kept.passages(cell)).toBe(complete.passages(cell));
      if (kept.passages(cell) !== base[cell]) changed++;
    }
    expect(changed).toBeGreaterThan(5);
    expect(kept.checks).toBe(forgotten.length);
    for (let cell = 0; cell < base.length; cell++)
      if (!nearby.has(cell) && ground.cells[cell] !== base[cell]) throw Error('Unexpected change far from any edit');
  }, 60_000);

  it('goes from one state of the world to the next, without touching the former', () => {
    const data = edited(),
      { ground: first } = navigationField(data, source);
    const grid = new GroundGrid(first.terrain, first.cells);
    for (let cell = 0; cell < first.cells.length; cell++) grid.passages(cell);
    const before = first.cells.slice();
    // One vertex moves, one trunk leaves: a dozen cells each.
    const { ground: second } = navigationField(
      { ...data, vertices: data.vertices!.map((v, i) => (i ? v : { ...v, height: v.height + 1 })) },
      source,
      first,
    );
    expect([...second.cells].filter((value) => value === 0).length).toBeLessThanOrEqual(12);
    expect([...second.cells].filter((value) => value === 0).length).toBeGreaterThan(0);
    expect(first.cells).toEqual(before);
    // Back to the bare ground, every edit is forgotten: the shipped grid again.
    const { ground: last } = navigationField(world(), source, second),
      restored = new GroundGrid(last.terrain, last.cells);
    for (let cell = 0; cell < last.cells.length; cell++) restored.passages(cell);
    expect(Buffer.compare(last.cells, rc1GroundGrid())).toBe(0);
  }, 60_000);

  it('certifies nothing again for a building, a plot or a road', () => {
    const data = edited(),
      { ground } = navigationField(data, source);
    const built = navigationField(
      { ...data, occupancies: [{ cellX: 141, cellY: 22, buildingId: 'house' }], gardens: [{ cellX: 142, cellY: 22 }] },
      source,
      ground,
    );
    expect(built.ground).toBe(ground);
  });

  it('starts from nothing in a world whose surface model is not the shipped one', () => {
    const terraces = world();
    delete terraces.vertices;
    expect(navigationField(terraces, source).ground.cells.every((value) => value === 0)).toBe(true);
    expect(
      navigationField(terraces, source, navigationField(world(), source).ground).ground.cells.every((v) => v === 0),
    ).toBe(true);
  });
});

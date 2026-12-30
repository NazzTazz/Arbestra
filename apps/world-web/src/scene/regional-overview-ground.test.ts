import { expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TerrainOverview, TerrainVegetationOverview } from '@arbestra/contracts';
import {
  REGIONAL_GROUND_MARGIN,
  REGIONAL_GROUND_REFIT_MS,
  REGIONAL_GROUND_SAMPLE_BUDGET,
  REGIONAL_WATER_HEIGHT,
  RegionalOverview,
} from './terrain-overview-view';
import { illumination } from './cosmology';
import { delta, normalize, WorldSpace } from './world-space';

// The light of the sheet, counted.
vi.mock('./cosmology', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./cosmology')>();
  return { ...actual, illumination: vi.fn(actual.illumination) };
});

/** A flat world whose regional means stand at elevation 20 (0.22 units). */
function fixture(center = 512, size = 1024, { height = size, centerY = 512 } = {}) {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    grid = 64;
  const data = {
    world: { id: 'w', generationVersion: 3, widthCells: size, heightCells: height, chunkSize: 32 },
    gridWidth: grid,
    gridHeight: grid,
    meanElevations: new Array(grid * grid).fill(20),
    waterCoverage: new Array(grid * grid).fill(0),
    rockCoverage: new Array(grid * grid).fill(0),
  } as unknown as TerrainOverview;
  const overview = new RegionalOverview(scene),
    space = new WorldSpace(size, height, { cellX: 512 % size, cellY: 512 % height });
  overview.set(data);
  overview.update(space, { cellX: center, cellY: centerY });
  const heights = () => {
    const p = overview.mesh!.getVerticesData('position')!;
    return Array.from({ length: p.length / 3 }, (_, i) => ({ x: p[i * 3]!, y: p[i * 3 + 1]!, z: p[i * 3 + 2]! }));
  };
  return { overview, heights, data, space, dispose: () => (scene.dispose(), engine.dispose()) };
}

// Detailed ground streamed around the village (cells 480..544), with a hollow
// at 0.0 where the regional means (0.22) would cover it.
const land = (height: number) => ({ code: 1, height });
const streamed = (x: number, y: number) =>
  x >= 480 && x <= 544 && y >= 480 && y <= 544 ? land(Math.hypot(x - 512, y - 512) < 12 ? 0 : 0.6) : null;

/** The renderer draws (or drops) the 4 × 4 ground units of a square of cells: here, around the streamed one. */
function draw(
  overview: RegionalOverview,
  area: { left?: number; top?: number; span?: number; width?: number; height?: number; drawn?: boolean } = {},
) {
  const { left = 472, top = 472, span = 80, width = 1024, drawn = true } = area,
    height = area.height ?? width;
  for (let y = top; y < top + span; y += 4)
    for (let x = left; x < left + span; x += 4) overview.groundUnit(normalize(x, width), normalize(y, height), drawn);
}

it('sinks the regional sheet under the detailed ground wherever it is drawn, and only there', () => {
  const f = fixture();
  try {
    draw(f.overview);
    const before = f.heights();
    expect(Math.max(...before.map((v) => v.y))).toBeCloseTo(20 * 0.025 - 0.28);
    f.overview.fitGround(streamed, 1, 0);
    const after = f.heights();
    for (const [i, v] of after.entries()) {
      // Local units are 2.5 per cell around the origin cell 512.
      const cx = 512 + v.x / 2.5,
        cy = 512 + v.z / 2.5;
      const near = cx >= 472 && cx <= 552 && cy >= 472 && cy <= 552;
      if (near) expect(v.y).toBeLessThanOrEqual(0.6 - REGIONAL_GROUND_MARGIN + 1e-6);
      else expect(v.y).toBe(before[i]!.y);
    }
    // In the hollow, the sheet goes under the lowest detailed sample.
    const centre = after.reduce((a, b) => (Math.hypot(a.x, a.z) < Math.hypot(b.x, b.z) ? a : b));
    expect(centre.y).toBeLessThanOrEqual(0 - REGIONAL_GROUND_MARGIN + 1e-6);
  } finally {
    f.dispose();
  }
});

it('refits only when the ground changes, at most once per interval, and probes unstreamed blocks cheaply', () => {
  const f = fixture();
  try {
    f.overview.fitGround(streamed, 1, 0);
    const first = f.overview.groundSamples;
    // 80 × 80 blocks of 8 cells: five probes each where nothing is streamed,
    // a full 9 × 9 read only around the village.
    expect(first).toBeLessThan(80 * 80 * 5 + 120 * 81);
    f.overview.groundSamples = 0;
    f.overview.fitGround(streamed, 1, 5000);
    expect(f.overview.groundSamples).toBe(0); // same revision: nothing read
    f.overview.fitGround(streamed, 2, 500);
    expect(f.overview.groundSamples).toBe(0); // throttled
    f.overview.fitGround(streamed, 2, REGIONAL_GROUND_REFIT_MS + 1);
    expect(f.overview.groundSamples).toBe(first);
  } finally {
    f.dispose();
  }
});

it('sinks the sheet under a river bed too, so the real bed shows through the water', () => {
  const f = fixture();
  try {
    draw(f.overview);
    // Streamed water, its RC1 bed deep below the regional water height.
    f.overview.fitGround(
      (x, y) => (x >= 480 && x <= 544 && y >= 480 && y <= 544 ? { code: 2, height: -6 } : null),
      1,
      0,
    );
    expect(Math.min(...f.heights().map((v) => v.y))).toBeCloseTo(-6 - REGIONAL_GROUND_MARGIN, 5);
    expect(-6 - REGIONAL_GROUND_MARGIN).toBeLessThan(REGIONAL_WATER_HEIGHT);
  } finally {
    f.dispose();
  }
});

it('rereads only the blocks of the chunks a stroke changed, with the same sheet as a full refit (§7.14)', () => {
  const f = fixture(),
    full = fixture();
  try {
    draw(f.overview);
    draw(full.overview);
    // Detailed ground around the village, one revision per 32-cell chunk.
    const heights = new Map<string, number>();
    const revisions = new Map<string, number>();
    const height = (x: number, y: number) => heights.get(`${x}:${y}`) ?? (Math.hypot(x - 512, y - 512) < 12 ? 0 : 0.6);
    const ground = (x: number, y: number) => (x >= 480 && x <= 544 && y >= 480 && y <= 544 ? land(height(x, y)) : null);
    const revisionAt = (x: number, y: number) => revisions.get(`${Math.floor(x / 32)}:${Math.floor(y / 32)}`) ?? 0;
    f.overview.fitGround(ground, 1, 0, revisionAt);
    const first = f.overview.groundSamples;
    // A stroke lowers 3 cells of chunk 16:16: one refit reads that chunk's blocks only.
    for (const x of [520, 521, 522]) heights.set(`${x}:520`, -1);
    revisions.set('16:16', 1);
    f.overview.groundSamples = 0;
    f.overview.fitGround(ground, 2, REGIONAL_GROUND_REFIT_MS + 1, revisionAt);
    // At most the 6 × 6 blocks with a corner in the chunk, 5 probes and 81 samples each.
    expect(f.overview.groundSamples).toBeGreaterThan(0);
    expect(f.overview.groundSamples).toBeLessThanOrEqual(36 * 86);
    expect(f.overview.groundSamples).toBeLessThan(first / 4);
    // The same sheet as a full refit of the same ground.
    full.overview.fitGround(ground, 2, 0);
    expect(f.heights()).toEqual(full.heights());
    expect(Math.min(...f.heights().map((v) => v.y))).toBeCloseTo(-1 - REGIONAL_GROUND_MARGIN, 5);
    // Unchanged revisions: nothing read.
    f.overview.groundSamples = 0;
    f.overview.fitGround(ground, 3, 2 * REGIONAL_GROUND_REFIT_MS + 2, revisionAt);
    expect(f.overview.groundSamples).toBe(0);
  } finally {
    f.dispose();
    full.dispose();
  }
});

// Detailed ground in one 32-cell chunk revision each, around the village (cells 480..544).
const revisionAt = (x: number, y: number) =>
  x >= 480 && x <= 544 && y >= 480 && y <= 544 ? Math.floor(x / 32) * 100 + Math.floor(y / 32) : -1;

it('recolours the sheet in place when the vegetation comes back, without rereading the ground (§7.14)', () => {
  const f = fixture();
  try {
    draw(f.overview);
    f.overview.fitGround(streamed, 1, 0, revisionAt);
    const mesh = f.overview.mesh!,
      colours = Array.from(mesh.getVerticesData('color')!),
      heights = f.heights();
    // The 30 s refresh: same geography, dense woodland everywhere.
    const grid = f.data.gridWidth;
    f.overview.set(f.data, {
      world: f.data.world,
      gridWidth: grid,
      gridHeight: grid,
      woodlandCoverage: new Array(grid * grid).fill(255),
    } as unknown as TerrainVegetationOverview);
    f.overview.update(f.space, { cellX: 512, cellY: 512 });
    f.overview.fitGround(streamed, 1, 10, revisionAt);
    expect(f.overview.groundSamples).toBe(0);
    expect(f.overview.mesh).toBe(mesh);
    expect(f.heights()).toEqual(heights);
    expect(Array.from(mesh.getVerticesData('color')!)).not.toEqual(colours);
  } finally {
    f.dispose();
  }
});

// A world under 641 cells has a narrower sheet, still in whole 8-cell blocks (RC1 development).
it.each([1024, 512])(
  'keeps the mesh and the fitted blocks when the camera moves, reading only the blocks entering (%i cells, §7.14)',
  (size) => {
    const f = fixture(512, size),
      fresh = fixture(560, size);
    try {
      draw(f.overview, { width: size });
      draw(fresh.overview, { width: size });
      f.overview.fitGround(streamed, 1, 0, revisionAt);
      const mesh = f.overview.mesh!,
        first = f.overview.groundSamples;
      // 48 cells east: three 16-cell steps, six columns of 8-cell blocks enter the region.
      f.overview.update(f.space, { cellX: 560, cellY: 512 });
      f.overview.fitGround(streamed, 1, 10, revisionAt);
      expect(f.overview.groundSamples).toBeGreaterThan(0);
      expect(f.overview.groundSamples).toBeLessThanOrEqual(6 * 80 * 86);
      expect(f.overview.groundSamples).toBeLessThan(first / 4);
      expect(f.overview.mesh).toBe(mesh);
      // The same sheet as one laid out and fitted there from scratch.
      fresh.overview.fitGround(streamed, 1, 0, revisionAt);
      expect(f.heights()).toEqual(fresh.heights());
    } finally {
      f.dispose();
      fresh.dispose();
    }
  },
);

it('spreads a whole refit over frames within its sample budget, and costs O(1) once fitted (§7.14)', () => {
  const f = fixture(),
    full = fixture();
  try {
    draw(f.overview);
    draw(full.overview);
    full.overview.fitGround(streamed, 1, 0, revisionAt);
    const total = full.overview.groundSamples,
      budget = 2000;
    expect(total).toBeGreaterThan(4 * budget);
    expect(REGIONAL_GROUND_SAMPLE_BUDGET).toBeLessThan(total);
    let calls = 0,
      frames = 0,
      read = 0;
    const counted = (x: number, y: number) => (calls++, revisionAt(x, y));
    do {
      f.overview.fitGround(streamed, 1, frames, counted, budget);
      // One block may overshoot the budget: 5 probes and 9 × 9 samples.
      expect(f.overview.groundSamples).toBeLessThanOrEqual(budget + 86);
      read += f.overview.groundSamples;
      // Hidden until fitted, so its unfitted vertices never rise above the detailed ground.
      if (frames++ === 0) expect(f.overview.mesh!.isEnabled()).toBe(false);
    } while (f.overview.groundSamples > 0 && frames < 1000);
    expect(read).toBe(total);
    expect(frames).toBeGreaterThan(4);
    expect(f.heights()).toEqual(full.heights());
    expect(f.overview.mesh!.isEnabled()).toBe(true);
    // Fitted, same revision: no sample and no revision lookup.
    calls = 0;
    for (let frame = 0; frame < 100; frame++) f.overview.fitGround(streamed, 1, 5000 + frame, counted, budget);
    expect(calls).toBe(0);
    expect(f.overview.groundSamples).toBe(0);
  } finally {
    f.dispose();
    full.dispose();
  }
});

// Across a seam the sheet moves by two blocks, not by the width of the world (RC1: 512 × 256, 31 blocks).
it.each([
  ['x', { cellX: 496, cellY: 128 }, { cellX: 0, cellY: 128 }],
  ['y', { cellX: 256, cellY: 240 }, { cellX: 256, cellY: 0 }],
] as const)(
  'keeps the fitted sheet across the %s seam of the torus, reading only the blocks entering',
  (_, from, to) => {
    const at = (cell: typeof from | typeof to) => fixture(cell.cellX, 512, { height: 256, centerY: cell.cellY });
    const f = at(from),
      fresh = at(to);
    // Detailed ground streamed on both sides of the seam, with a hollow on it.
    const ground = (x: number, y: number) => {
      const d = Math.hypot(delta(x, to.cellX, 512), delta(y, to.cellY, 256));
      return d <= 32 ? land(d < 12 ? 0 : 0.6) : null;
    };
    const chunk = (x: number, y: number) => Math.floor(x / 32) * 100 + Math.floor(y / 32);
    try {
      for (const { overview } of [f, fresh])
        draw(overview, { left: to.cellX - 40, top: to.cellY - 40, width: 512, height: 256 });
      f.overview.fitGround(ground, 1, 0, chunk);
      const first = f.overview.groundSamples;
      f.overview.update(f.space, to);
      expect(f.overview.mesh!.isEnabled()).toBe(true);
      // Before anything is read: already the sheet fitted there from scratch.
      fresh.overview.fitGround(ground, 1, 0, chunk);
      expect(f.heights()).toEqual(fresh.heights());
      f.overview.fitGround(ground, 1, 10, chunk);
      // Two rows or columns of 31 blocks enter, at most 5 probes and 81 samples each.
      expect(f.overview.groundSamples).toBeGreaterThan(0);
      expect(f.overview.groundSamples).toBeLessThanOrEqual(2 * 31 * 86);
      expect(f.overview.groundSamples).toBeLessThan(first / 4);
      expect(f.heights()).toEqual(fresh.heights());
    } finally {
      f.dispose();
      fresh.dispose();
    }
  },
);

it('keeps its base heights over ground the store holds and the renderer does not draw yet', () => {
  const f = fixture();
  try {
    const before = f.heights();
    f.overview.fitGround(streamed, 1, 0, revisionAt);
    // The data is read ahead, but nothing is published: no trench.
    expect(f.overview.groundSamples).toBeGreaterThan(0);
    expect(f.heights()).toEqual(before);
  } finally {
    f.dispose();
  }
});

/** Index of the sheet vertex at a canonical cell, around the 1024-cell fixture's centre (81 × 81, every 8 cells). */
const vertexAt = (cellX: number, cellY: number) => ((cellY - 192) / 8) * 81 + (cellX - 192) / 8;
/** The vertices of the 8-cell block whose lowest cell is given. */
const blockAt = (x: number, y: number) => [
  vertexAt(x, y),
  vertexAt(x + 8, y),
  vertexAt(x, y + 8),
  vertexAt(x + 8, y + 8),
];
/** Sheet vertices whose height differs. */
const moved = (before: { y: number }[], after: { y: number }[]) =>
  after.flatMap((v, i) => (v.y === before[i]!.y ? [] : [i]));

/** Records each ground sample read, and each upload of the sheet's positions. */
function counted(f: ReturnType<typeof fixture>, ground: (x: number, y: number) => ReturnType<typeof streamed>) {
  const count = { reads: 0, lookups: 0, uploads: 0 };
  const mesh = f.overview.mesh!,
    send = mesh.updateVerticesData.bind(mesh);
  mesh.updateVerticesData = (kind, data, ...rest) => {
    if (kind === 'position') count.uploads++;
    return send(kind, data, ...rest);
  };
  return { count, ground: (x: number, y: number) => (count.reads++, ground(x, y)) };
}

it('sinks the block of a published unit in the same call, reading at most that block', () => {
  const f = fixture(),
    { count, ground } = counted(f, streamed);
  let version = 0;
  const revisions = (x: number, y: number) => (revisionAt(x, y) < 0 ? -1 : version * 10_000 + revisionAt(x, y));
  try {
    // One block a frame: only the centre is read so far.
    f.overview.fitGround(ground, 1, 0, revisions, 1);
    const before = f.heights();
    count.reads = count.uploads = 0;
    // A block of the hollow, not read yet: read by the publication.
    f.overview.groundUnit(516, 516, true);
    expect(count.reads).toBeGreaterThan(0);
    expect(count.reads).toBeLessThanOrEqual(86);
    expect(count.uploads).toBe(0);
    f.overview.flush();
    f.overview.flush();
    expect(count.uploads).toBe(1);
    const after = f.heights();
    expect(moved(before, after)).toEqual(blockAt(512, 512));
    for (const v of blockAt(512, 512)) expect(after[v]!.y).toBeLessThanOrEqual(0 - REGIONAL_GROUND_MARGIN + 1e-6);
    // Read and unchanged: another unit of the block costs no sample.
    count.reads = 0;
    f.overview.groundUnit(512, 512, true);
    expect(count.reads).toBe(0);
    // Changed since it was read (a new chunk revision): read again, once.
    version = 1;
    f.overview.groundUnit(516, 512, true);
    f.overview.groundUnit(512, 516, true);
    expect(count.reads).toBeGreaterThan(0);
    expect(count.reads).toBeLessThanOrEqual(86);
  } finally {
    f.dispose();
  }
});

it('never stands above ground published just after a refit', () => {
  const f = fixture();
  let arrived = false,
    dug = false;
  // The data arrives after the refit, then a stroke digs it: both within the refit's one-second throttle.
  const ground = (x: number, y: number) =>
    !arrived ? null : dug && x >= 512 && x < 516 && y >= 512 && y < 516 ? land(-1) : streamed(x, y);
  const revisions = (x: number, y: number) =>
    !arrived || revisionAt(x, y) < 0 ? -1 : (dug ? 20_000 : 10_000) + revisionAt(x, y);
  const published: [number, number][] = [];
  const check = () => {
    const p = f.overview.mesh!.getVerticesData('position')!;
    for (const [x, y] of published)
      if (x % 8 === 0 && y % 8 === 0)
        expect(p[vertexAt(x, y) * 3 + 1]!).toBeLessThanOrEqual(ground(x, y)!.height - REGIONAL_GROUND_MARGIN + 1e-6);
  };
  const publish = (x: number, y: number) => {
    published.push([x, y]);
    f.overview.groundUnit(x, y, true);
    check();
  };
  try {
    f.overview.fitGround(ground, 1, 0, revisions);
    arrived = true;
    f.overview.fitGround(ground, 2, 10, revisions);
    expect(f.overview.groundSamples).toBe(0); // throttled: the refit saw no data
    // In the hollow the unfitted sheet (0.22) stands above the ground (0).
    expect(f.heights()[vertexAt(512, 512)]!.y).toBeGreaterThan(0);
    for (let y = 480; y < 544; y += 4) for (let x = 480; x < 544; x += 4) publish(x, y);
    dug = true;
    f.overview.fitGround(ground, 3, 20, revisions);
    expect(f.overview.groundSamples).toBe(0);
    publish(512, 512);
  } finally {
    f.dispose();
  }
});

it('returns to its base heights once a block has no drawn unit left', () => {
  const f = fixture(),
    { count, ground } = counted(f, streamed);
  try {
    const base = f.heights();
    f.overview.fitGround(ground, 1, 0, revisionAt);
    f.overview.groundUnit(512, 512, true);
    f.overview.groundUnit(516, 516, true);
    const sunk = f.heights();
    expect(moved(base, sunk)).toEqual(blockAt(512, 512));
    // Told twice, counted once.
    f.overview.groundUnit(512, 512, true);
    f.overview.groundUnit(512, 512, false);
    f.overview.groundUnit(512, 512, false);
    expect(f.heights()).toEqual(sunk);
    f.overview.groundUnit(516, 516, false);
    expect(f.heights()).toEqual(base);
    // The whole terrain hidden, then shown: back to base, then fitted again without a sample.
    draw(f.overview);
    const fitted = f.heights();
    count.reads = 0;
    draw(f.overview, { drawn: false });
    expect(f.heights()).toEqual(base);
    draw(f.overview);
    expect(f.heights()).toEqual(fitted);
    expect(count.reads).toBe(0);
  } finally {
    f.dispose();
  }
});

it('fits ground drawn before it had a sheet, and reads at once a block entering under drawn ground', () => {
  const f = fixture(),
    late = fixture();
  try {
    // The terrain is often drawn before the regional data arrives.
    late.overview.clear();
    draw(late.overview);
    late.overview.set(late.data);
    late.overview.update(late.space, { cellX: 512, cellY: 512 });
    late.overview.fitGround(streamed, 1, 0, revisionAt);
    draw(f.overview);
    f.overview.fitGround(streamed, 1, 0, revisionAt);
    expect(late.heights()).toEqual(f.heights());
    expect(Math.min(...f.heights().map((v) => v.y))).toBeLessThan(0);
    // A unit just beyond the sheet (192..832), which a 48-cell step brings in.
    const hill = (x: number, y: number) => (x >= 832 && x <= 848 && y >= 512 && y <= 520 ? land(-1) : streamed(x, y));
    f.overview.fitGround(hill, 2, 2000, (x, y) => (x >= 832 ? 1 : revisionAt(x, y)));
    f.overview.groundUnit(840, 512, true);
    f.overview.update(f.space, { cellX: 560, cellY: 512 });
    // Read before the next fitGround. The sheet moved 48 cells: cell 840 sits where 792 was.
    expect(f.heights()[vertexAt(840 - 48, 512)]!.y).toBeCloseTo(-1 - REGIONAL_GROUND_MARGIN, 5);
  } finally {
    f.dispose();
    late.dispose();
  }
});

it('costs one block per published unit: 64 in a row never reread or resend the sheet', () => {
  const f = fixture(),
    { count, ground } = counted(f, streamed);
  let version = 0;
  const revisions = (x: number, y: number) => (
    count.lookups++, revisionAt(x, y) < 0 ? -1 : version * 10_000 + revisionAt(x, y)
  );
  /** A 32-cell chunk: 64 units in 16 blocks. */
  const chunk = (drawn: boolean) => draw(f.overview, { left: 480, top: 480, span: 32, drawn });
  try {
    f.overview.fitGround(ground, 1, 0, revisions);
    const whole = count.reads,
      base = f.heights();
    count.reads = count.lookups = count.uploads = 0;
    chunk(true);
    expect(count.reads).toBe(0);
    expect(count.lookups).toBeLessThanOrEqual(64 * 4);
    expect(count.uploads).toBe(0);
    f.overview.flush();
    expect(count.uploads).toBe(1);
    expect(moved(base, f.heights()).length).toBeLessThanOrEqual(5 * 5);
    // Worst case, every block of the chunk changed since it was read: once each.
    chunk(false);
    version = 1;
    count.lookups = 0;
    chunk(true);
    expect(count.reads).toBeGreaterThan(0);
    expect(count.reads).toBeLessThanOrEqual(16 * 86);
    expect(count.reads).toBeLessThan(whole / 4);
    expect(count.lookups).toBeLessThanOrEqual(64 * 4 + 16 * 4);
  } finally {
    f.dispose();
  }
});

/** Mean of R + G + B over the vertex colours. */
const brightness = (colors: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0; i < colors.length; i += 4) sum += colors[i]! + colors[i + 1]! + colors[i + 2]!;
  return sum / (colors.length / 4);
};
const colours = (f: ReturnType<typeof fixture>) => Array.from(f.overview.mesh!.getVerticesData('color')!);

/** Lights the sheet at its darkest phase, then records the brightness of every colour upload that follows. */
function atNight(f: ReturnType<typeof fixture>) {
  const unlit = brightness(colours(f));
  let night = 0,
    lit = Infinity;
  for (let k = 0; k < 32; k++) {
    f.overview.updateLighting((k / 32) * 2 * Math.PI, k * 1000);
    const value = brightness(colours(f));
    if (value < lit) [night, lit] = [(k / 32) * 2 * Math.PI, value];
  }
  f.overview.updateLighting(night, 40_000);
  expect(lit).toBeLessThan(unlit * 0.6);
  const sent: number[] = [],
    mesh = f.overview.mesh!,
    send = mesh.updateVerticesData.bind(mesh);
  mesh.updateVerticesData = (kind, data, ...rest) => {
    if (kind === 'color') sent.push(brightness(data));
    return send(kind, data, ...rest);
  };
  return { night, lit, sent };
}

it('sends a lit sheet on a camera step, never the unlit colours', () => {
  const f = fixture(),
    fresh = fixture(528);
  try {
    const { night, lit, sent } = atNight(f);
    f.overview.update(f.space, { cellX: 528, cellY: 512 });
    expect(sent).toHaveLength(1);
    expect(Math.abs(sent[0]! / lit - 1)).toBeLessThan(0.05);
    // What a sheet lit there from scratch shows.
    fresh.overview.updateLighting(night, 1000);
    expect(colours(f)).toEqual(colours(fresh));
    // The step has just lit the sheet: the scene's cadence restarts, so a step costs one relight.
    f.overview.updateLighting(night + 0.001, 40_200);
    f.overview.updateLighting(night + 0.001, 40_500);
    expect(sent).toHaveLength(1);
    f.overview.updateLighting(night + 0.001, 40_700);
    expect(sent).toHaveLength(2);
    // Nothing to send at an unchanged phase; a new one still relights.
    f.overview.updateLighting(night + 0.001, 50_000);
    expect(sent).toHaveLength(2);
    f.overview.updateLighting(night + Math.PI, 51_000);
    expect(sent).toHaveLength(3);
    expect(sent[2]).not.toBe(sent[1]);
    // A sheet laid out again is lit from the start, with the last phase the scene gave.
    f.overview.updateLighting(night, 52_000);
    f.overview.clear();
    f.overview.set(f.data);
    f.overview.update(f.space, { cellX: 528, cellY: 512 });
    expect(colours(f)).toEqual(colours(fresh));
  } finally {
    f.dispose();
    fresh.dispose();
  }
});

it('sends a lit sheet when the vegetation comes back, never the unlit colours', () => {
  const f = fixture(),
    fresh = fixture();
  try {
    const { night, lit, sent } = atNight(f);
    const grid = f.data.gridWidth;
    // Sparse woodland: the recolouring alone moves the brightness by a few percent.
    const vegetation = {
      world: f.data.world,
      gridWidth: grid,
      gridHeight: grid,
      woodlandCoverage: new Array(grid * grid).fill(32),
    } as unknown as TerrainVegetationOverview;
    f.overview.set(f.data, vegetation);
    expect(sent).toHaveLength(1);
    expect(Math.abs(sent[0]! / lit - 1)).toBeLessThan(0.05);
    fresh.overview.set(fresh.data, vegetation);
    fresh.overview.updateLighting(night, 1000);
    expect(colours(f)).toEqual(colours(fresh));
    f.overview.updateLighting(night, 50_000);
    expect(sent).toHaveLength(1);
  } finally {
    f.dispose();
    fresh.dispose();
  }
});

/** RC1 dimensions under a rugged relief, one regional sample per cell, both sheets laid. */
function rugged(target = { cellX: 256, cellY: 128 }) {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    width = 512,
    height = 256;
  const data = () => {
    const cells = Array.from({ length: width * height }, (_, i) => ((i * 7919) ^ (i >> 3)) % 101);
    return {
      world: { id: 'w', generationVersion: 3, widthCells: width, heightCells: height, chunkSize: 32 },
      gridWidth: width,
      gridHeight: height,
      meanElevations: cells,
      waterCoverage: cells.map((value) => (value < 12 ? 255 : 0)),
      rockCoverage: cells.map(() => 0),
    } as unknown as TerrainOverview;
  };
  const space = new WorldSpace(width, height, {
      cellX: Math.floor(target.cellX / 32) * 32,
      cellY: Math.floor(target.cellY / 32) * 32,
    }),
    overview = new RegionalOverview(scene);
  overview.set(data());
  overview.update(space, target);
  const view = (cell: typeof target) => {
    const shift = space.rebase(cell, 32);
    if (shift) overview.shift(shift.x, shift.z);
    overview.update(space, cell);
  };
  return { scene, space, overview, data, view, dispose: () => (scene.dispose(), engine.dispose()) };
}

/** Height of the triangle of either sheet standing over this point of the scene. */
function meshHeight(scene: Scene, x: number, z: number) {
  for (const name of ['regional-overview', 'regional-far-sheet']) {
    const mesh = scene.getMeshByName(name) as Mesh,
      p = mesh.getVerticesData('position')!,
      indices = mesh.getIndices()!,
      offsets = mesh.thinInstanceCount
        ? mesh.thinInstanceGetWorldMatrices().map(({ m }) => [m[12]!, m[14]!])
        : [[0, 0]];
    for (const [ox, oz] of offsets) {
      const px = x - mesh.position.x - ox!,
        pz = z - mesh.position.z - oz!;
      for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!].map((v) => v * 3);
        const ax = p[a!]!,
          az = p[a! + 2]!;
        if (Math.abs(px - ax) > 20 || Math.abs(pz - az) > 20) continue;
        const det = (p[b! + 2]! - p[c! + 2]!) * (ax - p[c!]!) + (p[c!]! - p[b!]!) * (az - p[c! + 2]!),
          u = ((p[b! + 2]! - p[c! + 2]!) * (px - p[c!]!) + (p[c!]! - p[b!]!) * (pz - p[c! + 2]!)) / det,
          v = ((p[c! + 2]! - az) * (px - p[c!]!) + (ax - p[c!]!) * (pz - p[c! + 2]!)) / det;
        if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
        return u * p[a! + 1]! + v * p[b! + 1]! + (1 - u - v) * p[c! + 1]!;
      }
    }
  }
  return null;
}

it('gives the height of the triangle drawn there, on both sheets, across both seams (ticket 161)', () => {
  const f = rugged({ cellX: 8, cellY: 250 });
  try {
    // Ground drawn and dug around the view: the sheet sinks there.
    const dug = (x: number, y: number) =>
      Math.hypot(delta(x, 8, 512), delta(y, 250, 256)) < 30 ? land(-1 - ((x + y) % 3)) : null;
    for (let y = 224; y < 280; y += 4)
      for (let x = -20; x < 36; x += 4) f.overview.groundUnit(normalize(x, 512), normalize(y, 256), true);
    f.overview.fitGround(dug, 1, 0);
    const check = (centre: { cellX: number; cellY: number }) => {
      // Cells in every part: both halves of a square, fitted ground, the far sheet and both seams.
      const cells = [];
      for (const dx of [-250, -125.3, -100.7, -27.6, -3.2, 0, 2.9, 12.4, 123.5, 126.2, 200.4])
        for (const dy of [-127.5, -123.1, -20.8, -2.5, 0, 6.3, 18.9, 121.7, 125.6])
          cells.push({ x: normalize(centre.cellX + dx, 512), y: normalize(centre.cellY + dy, 256) });
      const at = f.space.project(centre);
      const wrong = cells.flatMap(({ x, y }) => {
        const height = f.overview.heightAt(x, y),
          drawn = meshHeight(
            f.scene,
            at.x + delta(x, centre.cellX, 512) * 2.5,
            at.z + delta(y, centre.cellY, 256) * 2.5,
          );
        return height !== null && drawn !== null && Math.abs(height - drawn) < 1e-4 ? [] : [{ x, y, height, drawn }];
      });
      expect(wrong).toEqual([]);
    };
    // The centres of the sheet: multiples of 16 cells.
    check({ cellX: 0, cellY: 240 });
    expect(f.overview.heightAt(8, 250)).toBeLessThan(-1);
    // A step across both seams, with its origin shift: still the triangle on screen.
    f.view({ cellX: 504, cellY: 2 });
    f.overview.fitGround(dug, 1, 10);
    check({ cellX: 496, cellY: 0 });
  } finally {
    f.dispose();
  }
});

it('moves no surface stamp at a step, and the chunk of a published unit only (ticket 161)', () => {
  const f = rugged();
  try {
    f.overview.fitGround(
      () => null,
      1,
      0,
      () => -1,
    );
    const chunks = [
        [256, 128],
        [300, 128],
        [96, 32],
        [480, 224],
      ] as const,
      stamps = () => chunks.map(([x, y]) => f.overview.surfaceStampAt(x, y)),
      changed = (before: number[]) => stamps().flatMap((stamp, i) => (stamp === before[i] ? [] : [i]));
    let stamp = f.overview.surfaceStamp,
      before = stamps();
    // Steps of the view keep every canonical height: the two sheets share one lattice.
    for (const cell of [
      { cellX: 272, cellY: 128 },
      { cellX: 288, cellY: 144 },
      { cellX: 256, cellY: 128 },
    ])
      f.view(cell);
    expect(f.overview.surfaceStamp).toBe(stamp);
    expect(changed(before)).toEqual([]);
    // Drawn, drawn again (new heights), dropped: its chunk each time.
    for (const drawn of [true, true, false]) {
      stamp = f.overview.surfaceStamp;
      before = stamps();
      f.overview.groundUnit(260, 132, drawn);
      expect(f.overview.drawnAt(261.4, 134.6)).toBe(drawn);
      expect(f.overview.surfaceStamp).toBeGreaterThan(stamp);
      expect(changed(before)).toEqual([0]);
    }
    // A unit nobody drew is dropped: nothing changed.
    stamp = f.overview.surfaceStamp;
    f.overview.groundUnit(100, 100, false);
    expect(f.overview.surfaceStamp).toBe(stamp);
    // A refit that lowers the sheet under drawn ground marks the chunks of the vertices moved.
    f.overview.groundUnit(300, 128, true);
    before = stamps();
    f.overview.fitGround(
      (x, y) => (x >= 296 && x <= 312 && y >= 128 && y <= 136 ? land(-3) : null),
      2,
      2000,
      () => 1,
    );
    expect(changed(before)).toContain(1);
    expect(changed(before)).not.toContain(2);
    // Another geography, or none: everything may have moved.
    before = stamps();
    f.overview.set(f.data());
    f.view({ cellX: 256, cellY: 128 });
    expect(changed(before)).toEqual([0, 1, 2, 3]);
    before = stamps();
    stamp = f.overview.surfaceStamp;
    f.overview.clear();
    expect(f.overview.surfaceStamp).toBeGreaterThan(stamp);
    expect(changed(before)).toEqual([0, 1, 2, 3]);
    expect(f.overview.heightAt(256, 128)).toBeNull();
    expect(f.overview.surfaceAt(256, 128, 3)).toBe(3);
  } finally {
    f.dispose();
  }
});

/** RC1 dimensions: 32 × 32 vertices 8 cells apart, a lattice of light of 32 × 16 points. */
const rc1 = (cellX = 256, width = 512) => fixture(cellX, width, { height: 256, centerY: 128 });
const SIDE = 32;

/** Counts the reads of the regional data: a rock one per colour, a water one per colour and base height. */
function reading(data: TerrainOverview) {
  const count = { colours: 0, water: 0 };
  const spied = <T extends object>(values: T, hit: () => void) =>
    new Proxy(values, {
      get: (target, key) => {
        if (typeof key === 'string' && key !== 'length') hit();
        return Reflect.get(target, key) as unknown;
      },
    });
  data.rockCoverage = spied(data.rockCoverage, () => count.colours++);
  data.waterCoverage = spied(data.waterCoverage, () => count.water++);
  const reset = () => {
    count.colours = count.water = 0;
    vi.mocked(illumination).mockClear();
  };
  return { count, reset, lit: () => vi.mocked(illumination).mock.calls.length };
}

it('reads only the vertices and lattice points a step brings in', () => {
  const f = rc1(),
    reads = reading(f.data);
  try {
    f.overview.fitGround(streamed, 1, 0);
    f.overview.updateLighting(1, 0);
    const cell = { cellX: 256, cellY: 128 };
    // East, south, both, back west, then across both seams.
    const steps = [
      [16, 0],
      [0, 16],
      [16, 16],
      [-16, 0],
      [224, 0],
      [16, 112],
    ] as const;
    for (const [dx, dy] of steps) {
      // The long ways are walked one step at a time: each is a step of its own.
      for (let walked = 0; walked < Math.max(Math.abs(dx), Math.abs(dy)); walked += 16) {
        const sx = walked < Math.abs(dx) ? Math.sign(dx) : 0,
          sy = walked < Math.abs(dy) ? Math.sign(dy) : 0;
        cell.cellX = normalize(cell.cellX + 16 * sx, 512);
        cell.cellY = normalize(cell.cellY + 16 * sy, 256);
        reads.reset();
        f.overview.update(f.space, cell);
        // A step of 16 cells brings in two rows of vertices, or two columns.
        const entering = SIDE * SIDE - (SIDE - 2 * Math.abs(sx)) * (SIDE - 2 * Math.abs(sy));
        expect(reads.count.colours).toBeGreaterThan(0);
        expect(reads.count.colours).toBeLessThanOrEqual(entering);
        // Once for the colour, once for the base height.
        expect(reads.count.water).toBeLessThanOrEqual(2 * entering);
        // One row or column of the lattice, 16 cells apart: at most its 17 points across the sheet.
        expect(reads.lit()).toBeLessThanOrEqual(17 * (Math.abs(sx) + Math.abs(sy)));
      }
    }
  } finally {
    f.dispose();
  }
});

it('lays everything out again after a jump, a new geography or a step that is not whole, as before', () => {
  const f = rc1(),
    odd = rc1(496, 500),
    fresh = rc1(0, 500);
  try {
    const whole = (g: typeof f, move: () => void) => {
      g.overview.fitGround(streamed, 1, 0);
      g.overview.updateLighting(1, 0);
      const reads = reading(g.data);
      reads.reset();
      move();
      expect(reads.count.colours).toBe(SIDE * SIDE);
      // The whole lattice: 17 columns of the 16 rows of the world, or about.
      expect(reads.lit()).toBeGreaterThanOrEqual(16 * 16);
    };
    // Half the world away: nothing of the sheet is kept.
    whole(f, () => f.overview.update(f.space, { cellX: 0, cellY: 128 }));
    // Another geography under the same view.
    const data = { ...rc1().data };
    const reads = reading(data);
    f.overview.set(data);
    reads.reset();
    f.overview.update(f.space, { cellX: 0, cellY: 128 });
    expect(reads.count.colours).toBeGreaterThanOrEqual(SIDE * SIDE);
    expect(reads.lit()).toBeGreaterThanOrEqual(16 * 16);
    // 500 cells wide: the step across the seam is 4 cells long, half a block.
    whole(odd, () => odd.overview.update(odd.space, { cellX: 0, cellY: 128 }));
    fresh.overview.updateLighting(1, 0);
    fresh.overview.update(fresh.space, { cellX: 16, cellY: 128 });
    fresh.overview.update(fresh.space, { cellX: 0, cellY: 128 });
    expect(odd.heights()).toEqual(fresh.heights());
  } finally {
    f.dispose();
    odd.dispose();
    fresh.dispose();
  }
});

it('sinks a drawn block not read yet, when a step comes before the end of the fit', () => {
  const f = rc1(),
    fresh = rc1(272);
  const ground = (x: number, y: number) => (Math.hypot(x - 264, y - 128) < 80 ? land(-1) : null);
  const area = { left: 216, top: 88, span: 80, width: 512, height: 256 };
  try {
    // Drawn before the first fit, which reads one block a frame: most are still unread at the step.
    for (const { overview } of [f, fresh]) draw(overview, area);
    f.overview.fitGround(ground, 1, 0, undefined, 1);
    f.overview.update(f.space, { cellX: 272, cellY: 128 });
    fresh.overview.fitGround(ground, 1, 0);
    expect(f.heights()).toEqual(fresh.heights());
  } finally {
    f.dispose();
    fresh.dispose();
  }
});

/** A small deterministic generator: the walk and the units drawn are the same at every run. */
function random(seed: number) {
  return (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
}

it('after 40 steps any way, stands and is lit as a sheet laid there from scratch', () => {
  const f = rugged({ cellX: 8, cellY: 8 }),
    pick = random(20261230);
  // Uneven ground well under the sheet: every vertex sunk from it shows which blocks it was fitted to.
  const ground = (x: number, y: number) => land(-1 - ((x * 7 + y * 13) % 31) / 10);
  const revisions = (x: number, y: number) => Math.floor(x / 32) * 100 + Math.floor(y / 32);
  const drawn = new Set<number>();
  const toggle = (x: number, y: number) => {
    const key = y * 4096 + x,
      show = !drawn.delete(key);
    if (show) drawn.add(key);
    f.overview.groundUnit(x, y, show);
  };
  const scattered = (count: number) => {
    for (let k = 0; k < count; k++) toggle(4 * pick(128), 4 * pick(64));
  };
  try {
    let phase = 1,
      now = 0;
    f.overview.updateLighting(phase, now);
    scattered(1500);
    f.overview.fitGround(ground, 1, 0, revisions);
    const cell = { cellX: 8, cellY: 8 };
    for (let step = 0; step < 40; step++) {
      // The scene gives a new phase five times a second and relights at most every 400 ms. Every tenth
      // step, the phase has jumped and no relight has run yet.
      now += 1000;
      phase += step % 10 === 9 ? 0.7 : 7.3e-5;
      if (step % 2) f.overview.updateLighting(phase, now);
      f.overview.updateLighting(phase, now + 200);
      scattered(40);
      let dx = pick(3) - 1;
      const dy = pick(3) - 1;
      if (!dx && !dy) dx = 1;
      cell.cellX = normalize(cell.cellX + 16 * dx, 512);
      cell.cellY = normalize(cell.cellY + 16 * dy, 256);
      f.view(cell);

      const fresh = new RegionalOverview(f.scene);
      fresh.updateLighting(phase, now);
      fresh.set(f.data());
      fresh.update(f.space, cell);
      for (const key of drawn) fresh.groundUnit(key % 4096, Math.floor(key / 4096), true);
      fresh.fitGround(ground, 1, 0, revisions);
      const compare = () => {
        const [a, b] = [f.overview.mesh!, fresh.mesh!];
        const [p, q] = [a.getVerticesData('position')!, b.getVerticesData('position')!];
        expect(p.length).toBe(q.length);
        const offset = [a.position.x - b.position.x, 0, a.position.z - b.position.z];
        const apart = Array.from(p).flatMap((value, i) =>
          Math.abs(value + offset[i % 3]! - q[i]!) <= 1e-5 ? [] : [[i, value, q[i]]],
        );
        expect([step, apart]).toEqual([step, []]);
        const [c, d] = [a.getVerticesData('color')!, b.getVerticesData('color')!];
        const unlike = Array.from(c).flatMap((value, i) =>
          Math.abs(value - d[i]!) <= 0.01 * d[i]! ? [] : [[i, value, d[i]]],
        );
        expect([step, unlike]).toEqual([step, []]);
      };
      // At the step itself, before anything more is read: the blocks under drawn ground are.
      compare();
      f.overview.fitGround(ground, 1, now, revisions);
      f.overview.flush();
      compare();
      fresh.dispose();
    }
  } finally {
    f.dispose();
  }
}, 120_000);

it('holds a lattice of light no larger than the world, released with the sheet', () => {
  const f = rc1();
  try {
    f.overview.fitGround(streamed, 1, 0);
    for (let step = 1; step <= 40; step++) {
      f.overview.updateLighting(step / 10, step * 1000);
      f.overview.update(f.space, { cellX: normalize(256 + 16 * step, 512), cellY: normalize(128 + 16 * step, 256) });
      expect(f.overview.lightPoints).toBe(32 * 16);
    }
    f.overview.clear();
    expect(f.overview.lightPoints).toBe(0);
  } finally {
    f.dispose();
  }
});

it('leaves the sheets alone when the vegetation comes back unchanged', () => {
  const f = rc1();
  try {
    const grid = f.data.gridWidth;
    const vegetation = (cover: number) =>
      ({
        world: f.data.world,
        gridWidth: grid,
        gridHeight: grid,
        woodlandCoverage: new Array(grid * grid).fill(cover),
      }) as unknown as TerrainVegetationOverview;
    f.overview.set(f.data, vegetation(64));
    f.overview.updateLighting(1, 0);
    const reads = reading(f.data);
    let uploads = 0;
    for (const mesh of [f.overview.mesh!, f.overview.far.mesh!]) {
      const send = mesh.updateVerticesData.bind(mesh);
      mesh.updateVerticesData = (...args) => (uploads++, send(...args));
    }
    reads.reset();
    // The same cover in another answer, thirty seconds later.
    f.overview.set(f.data, vegetation(64));
    expect([reads.count.colours, reads.lit(), uploads]).toEqual([0, 0, 0]);
    // A tree planted: both sheets take their new colours.
    const planted = vegetation(64);
    planted.woodlandCoverage[0] = 65;
    f.overview.set(f.data, planted);
    expect(reads.count.colours).toBeGreaterThan(SIDE * SIDE);
    expect(uploads).toBe(2);
  } finally {
    f.dispose();
  }
});

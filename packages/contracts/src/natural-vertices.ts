import type { SpatialDimensions } from './building-footprint.js';

/** The immutable substrate under every edit: `createSpawnTerrainField` or its equivalent. */
export interface NaturalField {
  sample(x: number, y: number): { elevation: number; surface: number };
}
type Read = (x: number, y: number) => number;
export interface NaturalVertices {
  /** Raw elevation, not rounded, at the coordinates given to `field.sample`. */
  land: Read;
  /** Water level, never under zero. */
  water: Read;
}

/** One grid per substrate: every world, window and edit of a process reads the same natural heights. */
const grids = new WeakMap<NaturalField, NaturalVertices>();

/**
 * Natural heights at the shared corners of the cells, read once from the substrate: two numbers per
 * corner (2 MB for a 512 × 256 world) instead of a copy in each surface built over it. A corner is
 * asked at its half-cell coordinates, as `vertexSurface` does; any other point goes to the substrate.
 */
export function naturalVertices(field: NaturalField, world: SpatialDimensions): NaturalVertices {
  const known = grids.get(field);
  if (known) return known;
  const { widthCells, heightCells } = world,
    size = widthCells * heightCells;
  // NaN: not read yet.
  const land = new Float64Array(size).fill(NaN),
    water = new Float64Array(size).fill(NaN);
  const dry = (surface: number) => Math.max(0, surface);
  const cornerIndex = (x: number, y: number) => {
    const vx = x + 0.5,
      vy = y + 0.5;
    return Number.isInteger(vx) && Number.isInteger(vy) && vx >= 0 && vy >= 0 && vx < widthCells && vy < heightCells
      ? vy * widthCells + vx
      : -1;
  };
  const read =
    (values: Float64Array, direct: Read): Read =>
    (x, y) => {
      const index = cornerIndex(x, y);
      if (index < 0) return direct(x, y);
      const prior = values[index]!;
      if (!Number.isNaN(prior)) return prior;
      const { elevation, surface } = field.sample(x, y);
      land[index] = elevation;
      water[index] = dry(surface);
      return values[index]!;
    };
  const grid = {
    land: read(land, (x, y) => field.sample(x, y).elevation),
    water: read(water, (x, y) => dry(field.sample(x, y).surface)),
  };
  grids.set(field, grid);
  return grid;
}

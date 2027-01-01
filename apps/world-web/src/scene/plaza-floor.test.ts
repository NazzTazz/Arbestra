import {
  plazaFloor,
  plazaTints,
  PLAZA_SIZES,
  PLAZA_TINTS,
  type PlazaSize,
  type PlazaTint,
  type PlazaSurface,
} from '@arbestra/contracts';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { describe, expect, it } from 'vitest';
import { plazaFloorGeometry, tintedSurface } from './plaza-floor';
import { CELL_UNITS, WorldSpace } from './world-space';

const colours: Record<PlazaSurface, Color3> = {
  grass: Color3.FromHexString('#526d40'),
  earth: Color3.FromHexString('#795b3d'),
  rubble: Color3.FromHexString('#b7b8b2'),
  'stone-1': Color3.FromHexString('#c5c6b8'),
  'stone-2': Color3.FromHexString('#d4d3c4'),
};
const SURFACES = Object.keys(colours) as PlazaSurface[];
const SQUARE = PLAZA_SIZES[0];
const build = (
  floor: PlazaSurface[],
  tints: PlazaTint[],
  size: PlazaSize = SQUARE,
  band?: { from: number; to: number },
) =>
  plazaFloorGeometry(
    { size, floor, tints },
    { cellX: 8, cellY: 8 },
    new WorldSpace(32, 32, { cellX: 8, cellY: 8 }),
    () => 0,
    false,
    colours,
    band,
  );

describe('floor of a square', () => {
  it('gives one geometry per surface, however many tints it holds', () => {
    const geometry = build(
      plazaFloor(SQUARE, 'earth').map((_, i) => SURFACES[i % 5]!),
      plazaTints(SQUARE).map((_, i) => PLAZA_TINTS[Math.floor(i / 4) % PLAZA_TINTS.length]!),
    );
    expect([...geometry.keys()].sort()).toEqual([...SURFACES].sort());
    for (const data of geometry.values()) expect(data.colors!.length / 4).toBe(data.positions!.length / 3);
  });

  it('leaves the ground of the village bare under natural grass, and lays tinted grass', () => {
    const tints = plazaTints(SQUARE);
    expect(build(plazaFloor(SQUARE, 'grass'), tints).size).toBe(0);
    tints[0] = 'plum';
    expect([...build(plazaFloor(SQUARE, 'grass'), tints).keys()]).toEqual(['grass']);
  });

  it('covers a long square: its long side along x', () => {
    const size = PLAZA_SIZES.at(-1)!,
      { positions } = build(plazaFloor(size, 'earth'), plazaTints(size), size).get('earth')!,
      span = (axis: number) => {
        const values = Array.from(positions!).filter((_, i) => i % 3 === axis);
        return (Math.max(...values) - Math.min(...values)) / CELL_UNITS;
      };
    expect([span(0), span(2)].map(Math.round)).toEqual([9, 5]);
  });

  it('draws in bands exactly what it draws at once', () => {
    const floor = plazaFloor(SQUARE, 'earth').map((_, i) => SURFACES[Math.floor(i / 7) % 5]!),
      tints = plazaTints(SQUARE).map((_, i) => PLAZA_TINTS[i % 3]!),
      // Each triangle by its corners: bands only change their order.
      triangles = (each: Map<PlazaSurface, VertexData>, surface: PlazaSurface) => {
        const data = each.get(surface);
        return Array.from({ length: (data?.indices!.length ?? 0) / 3 }, (_, i) =>
          [0, 1, 2]
            .flatMap((k) => Array.from(data!.positions!.slice(data!.indices![i * 3 + k]! * 3).slice(0, 3)))
            .map((v) => v.toFixed(4))
            .join(),
        );
      },
      whole = build(floor, tints),
      bands = [0, 4, 8].map((from) => build(floor, tints, SQUARE, { from, to: from + 4 }));
    for (const surface of SURFACES)
      expect(bands.flatMap((band) => triangles(band, surface)).sort()).toEqual(triangles(whole, surface).sort());
  });

  it.each(SURFACES)('keeps the edge of a drawing on %s: no triangle spans two tints or leaves its tile', (surface) => {
    const tints = plazaTints(SQUARE);
    // One tile alone, off the joints of the stones.
    tints[5 * 12 + 5] = 'brick';
    const data = build(plazaFloor(SQUARE, surface), tints).get(surface)!,
      tile = CELL_UNITS / 4,
      origin = new WorldSpace(32, 32, { cellX: 8, cellY: 8 }).project({ cellX: 8, cellY: 8 }),
      tinted = tintedSurface(colours[surface], 'brick'),
      isBrick = (vertex: number) => Math.abs(data.colors![vertex * 4 + 2]! - tinted.b / colours[surface].b) < 1e-6;
    let bricks = 0;
    for (let i = 0; i < data.indices!.length; i += 3) {
      const corners = [0, 1, 2].map((k) => data.indices![i + k]!),
        tintedCorners = corners.filter(isBrick);
      expect([0, 3]).toContain(tintedCorners.length);
      bricks += tintedCorners.length / 3;
      for (const vertex of tintedCorners)
        for (const at of [data.positions![vertex * 3]! - origin.x, data.positions![vertex * 3 + 2]! - origin.z]) {
          expect(at / tile).toBeGreaterThanOrEqual(5 - 1e-6);
          expect(at / tile).toBeLessThanOrEqual(6 + 1e-6);
        }
    }
    expect(bricks).toBeGreaterThan(0);
  });

  it('tints every surface visibly, and leaves the natural one as it is', () => {
    for (const surface of SURFACES) {
      const from = colours[surface];
      expect(tintedSurface(from, 'natural')).toEqual(from);
      const seen = PLAZA_TINTS.map((tint) => tintedSurface(from, tint));
      seen.forEach((a, i) =>
        seen.slice(i + 1).forEach((b) => {
          expect(Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b)).toBeGreaterThan(0.04);
        }),
      );
    }
  });
});

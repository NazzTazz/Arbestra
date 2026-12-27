import { readFileSync } from 'node:fs';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { naturalVertices, type NaturalField } from './natural-vertices.js';
import { editedRc1Field } from './rc1-field.js';
import { createSpawnTerrainField } from './spawn-map.js';
import { vertexSurface } from './terrain-vertices.js';
import type { GeneratedLandscape } from './world-generator.js';

const world = { widthCells: 512, heightCells: 256 };
const landscape = () =>
  JSON.parse(
    readFileSync(new URL('../../../apps/world-web/public/studies/t1-alpha512-rc1.json', import.meta.url), 'utf8'),
  ) as GeneratedLandscape;

describe('natural heights shared by every surface of a substrate', () => {
  it('gives the very heights each surface used to compute, seams of the torus included', () => {
    const base = createSpawnTerrainField(landscape()),
      edits = [
        { vertexX: 0, vertexY: 0, height: 2.5 },
        { vertexX: 511, vertexY: 255, height: -1 },
      ],
      shared = naturalVertices(base, world);
    const pairs = [
      [
        vertexSurface(world, (x, y) => base.sample(x, y).elevation, edits),
        vertexSurface(world, shared.land, edits, false),
      ],
      [
        vertexSurface(world, (x, y) => Math.max(0, base.sample(x, y).surface), []),
        vertexSurface(world, shared.water, [], false),
      ],
    ] as const;
    const corners: Array<[number, number]> = [];
    for (let x = -3; x < 515; x++) corners.push([x, 0], [x, 255], [x, 256]);
    for (let y = -3; y < 259; y++) corners.push([0, y], [511, y], [-1, y]);
    for (let i = 0; i < 512 * 256; i += 37) corners.push([i % 512, Math.floor(i / 512)]);
    for (const [before, after] of pairs) {
      expect(corners.filter(([x, y]) => !Object.is(before.height(x, y), after.height(x, y)))).toEqual([]);
      expect(corners.filter(([x, y]) => !Object.is(before.sample(x - 0.3, y), after.sample(x - 0.3, y)))).toEqual([]);
    }
  }, 60_000);

  it('reads the substrate once per corner, whatever the number of surfaces, and never mixes their edits', () => {
    const base = { sample: vi.fn((x: number, y: number) => ({ elevation: x + y / 1000, surface: -1 })) };
    const read = (height: number) => {
      const natural = naturalVertices(base, world),
        surface = vertexSurface(world, natural.land, [{ vertexX: 3, vertexY: 1, height }], false);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) natural.water(x - 0.5, y - 0.5);
      return [surface.height(3, 1), surface.height(4, 1), surface.height(516, 257)];
    };
    expect(read(9)).toEqual([9, 3.5005, 3.5005]);
    expect(base.sample).toHaveBeenCalledTimes(24);
    expect(read(7)).toEqual([7, 3.5005, 3.5005]);
    expect(base.sample).toHaveBeenCalledTimes(24);
    expect(naturalVertices(base, world).water(0.5, 0.5)).toBe(0);
  });

  it('asks the substrate itself for a point that is not a corner', () => {
    const base = { sample: vi.fn((x: number, y: number) => ({ elevation: x * 10 + y, surface: 0 })) },
      natural = naturalVertices(base, world);
    // Row 0.5 would fall on a whole index of the grid.
    for (const [x, y] of [
      [-0.5, 0],
      [0.25, 0.5],
      [-1.5, 0.5],
      [511.5, 0.5],
      [0.5, 255.5],
    ] as const)
      expect(natural.land(x, y)).toBe(x * 10 + y);
  });

  it('prepares nothing for a world without shared corners', () => {
    const data = landscape(),
      base = createSpawnTerrainField(data),
      sample = vi.spyOn(base, 'sample');
    data.forest!.trees = [];
    expect(editedRc1Field(data, base, [], []).geometry).toBeUndefined();
    expect(sample).not.toHaveBeenCalled();
  });

  it('answers the same with a small sample cache', () => {
    const data = landscape(),
      wide = createSpawnTerrainField(data),
      narrow = createSpawnTerrainField(data, 1);
    for (const [x, y] of [
      [10, 10],
      [300.125, 77.5],
      [10, 10],
      [-3, 260],
    ] as const)
      expect(narrow.sample(x, y)).toEqual(wide.sample(x, y));
  });

  it('lets go of the grid with its substrate', async () => {
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    const released = (() => {
      const base: NaturalField = { sample: () => ({ elevation: 1, surface: 0 }) },
        natural = naturalVertices(base, world);
      natural.land(0.5, 0.5);
      return [new WeakRef<object>(base), new WeakRef<object>(natural)];
    })();
    await new Promise((resolve) => setImmediate(resolve));
    collect();
    expect(released.map((ref) => ref.deref())).toEqual([undefined, undefined]);
  });
});

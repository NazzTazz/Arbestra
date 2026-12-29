import { readFileSync } from 'node:fs';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import kit from './villager-kit.json';
import { villagerPieceData } from './worker-figure';
import { campCell, TENT_URL, tentGeometry, VisitorCamps } from './visitor-camps';

const bytes = () => {
  const file = readFileSync(new URL(`../../public${TENT_URL}`, import.meta.url));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
};
const world = { widthCells: 2048, heightCells: 1024 };

describe('campCell', () => {
  it('keeps the camp while it is free, then takes the nearest free cell, across the edge of the world', () => {
    const camp = { cellX: 0, cellY: 0 };
    expect(campCell(camp, world, () => false)).toEqual(camp);
    // A road along x = 1: the tent, three cells wide, moves one cell away from it.
    expect(campCell(camp, world, (c) => c.cellX === 1)).toEqual({ cellX: 2047, cellY: 0 });
    let asked = 0;
    expect(campCell(camp, world, () => !!++asked)).toEqual(camp);
    expect(asked).toBeLessThanOrEqual(19 * 19);
  });
});

describe('tentGeometry', () => {
  it('reads the whole model, faces outwards, standing on its cell, with its own colours', () => {
    const { positions, normals, colors, indices } = tentGeometry(bytes());
    expect(indices!.length / 3).toBe(470);
    const xs = Array.from(positions!).filter((_, i) => i % 3 !== 1);
    expect(Math.max(...xs.map(Math.abs))).toBeLessThan(1.25);
    expect(Math.min(...Array.from(positions!).filter((_, i) => i % 3 === 1))).toBeGreaterThanOrEqual(-0.01);
    const computed: number[] = [];
    VertexData.ComputeNormals(positions, indices, computed);
    let agree = 0;
    for (let i = 0; i < computed.length; i += 3)
      if (computed[i]! * normals![i]! + computed[i + 1]! * normals![i + 1]! + computed[i + 2]! * normals![i + 2]! > 0)
        agree++;
    expect(agree / (computed.length / 3)).toBeGreaterThan(0.98);
    // The canvas is orange, and nothing is left white for want of its vertex colours.
    expect([colors![0], colors![1], colors![2]].map((v) => Math.round(v! * 100))).toEqual([100, 53, 0]);
    let white = 0;
    for (let i = 0; i < colors!.length; i += 4)
      if (Math.min(colors![i]!, colors![i + 1]!, colors![i + 2]!) > 0.98) white++;
    expect(white).toBe(0);
  });
});

describe('VisitorCamps', () => {
  // The flame's texture is painted on a canvas.
  beforeEach(() => {
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(
          public width: number,
          public height: number,
        ) {}
        getContext() {
          return { putImageData() {} };
        }
      },
    );
    vi.stubGlobal(
      'ImageData',
      class {
        data: Uint8ClampedArray;
        constructor(width: number, height: number) {
          this.data = new Uint8ClampedArray(width * height * 4);
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('loads nothing without a visitor, and places its tents only when something changes', async () => {
    const scene = new Scene(new NullEngine()),
      material = new StandardMaterial('m', scene),
      fetchTent = vi.fn(async () => bytes()),
      camps = new VisitorCamps(
        scene,
        {
          skin: [material],
          clothes: [material],
          hair: [material],
          pants: material,
          white: material,
          stone: material,
          timber: material,
        },
        fetchTent,
      ),
      place = vi.fn(() => ({ x: 5, y: 1, z: 7, cell: { cellX: 1, cellY: 1 } })),
      village = { place, walkable: () => true, road: () => false, height: () => 1, world: () => world },
      state = {};
    camps.setCamps([]);
    camps.update('g', state, null, true, 0, village);
    expect(fetchTent).not.toHaveBeenCalled();
    camps.setCamps([{ id: 'a', cell: { cellX: 1, cellY: 1 } }]);
    await vi.waitFor(() => {
      camps.update('g', state, null, true, 0, village);
      expect(place).toHaveBeenCalledTimes(1);
    });
    for (let frame = 0; frame < 300; frame++) camps.update('g', state, null, true, frame / 300, village);
    expect(place).toHaveBeenCalledTimes(1);
    const tent = scene.getMeshByName('visitor-tent-0')!;
    expect(tent.metadata).toEqual({ visitorId: 'a' });
    expect(tent.position.asArray()).toEqual([5, 1, 7]);
    // The traveller stands on the ground: buried to the waist, it had no legs (Tristan, 29 December).
    camps.animate(1000, false);
    const traveller = scene.getMeshByName('construction-crews')! as unknown as {
        _thinInstanceDataStorage: { matrixData: Float32Array };
      },
      leg = Array.from(villagerPieceData('jambe').positions!).filter((_, i) => i % 3 === 1),
      soles = traveller._thinInstanceDataStorage.matrixData[13]! + kit.pivots.leg[1]! + Math.min(...leg);
    expect(soles).toBeGreaterThanOrEqual(1);
    expect(soles).toBeLessThan(1.03);
    // One camp fire in front of the traveller, never rebuilt by a frame, burning only at night.
    const hearths = () => scene.meshes.filter((m) => m.name === 'brazier-masonry' && !m.isDisposed());
    expect(hearths()).toHaveLength(1);
    const hearth = hearths()[0]!,
      flames = () => scene.particleSystems.find((p) => p.name === 'brazier-fires')!;
    camps.animate(0, false);
    expect(flames().isStarted()).toBe(false);
    for (let now = 0; now < 5000; now += 16) camps.animate(now, true);
    expect(flames().isStarted()).toBe(true);
    expect(hearths()).toEqual([hearth]);
    // At night it sleeps in its tent, on its back, its head by the door; it comes out while its host
    // reads its sheet.
    const { matrixData } = traveller._thinInstanceDataStorage,
      up = () => Array.from(matrixData.slice(4, 7), (v) => Math.round(v * 100) / 100 + 0),
      lying = () => {
        expect(up()).toEqual([0, 0, 1]);
        // Under the canvas, above the ground, behind the entrance.
        expect(matrixData[13]).toBeCloseTo(1.13);
        expect(matrixData[14]! + 0.54 - 7).toBeLessThan(0.75);
      };
    let now = 5000;
    const wait = (ms: number) => {
      for (const end = now + ms; now < end; now += 16) camps.animate(now, true);
    };
    wait(8000);
    lying();
    camps.call('a');
    wait(3000);
    expect(up()).toEqual([0, 1, 0]);
    camps.call(null);
    wait(6000);
    lying();
    camps.update('moved', state, null, true, 0, village);
    expect(place).toHaveBeenCalledTimes(2);
    camps.setCamps([]);
    camps.update('moved', state, null, true, 0, village);
    expect(tent.isEnabled()).toBe(false);
    expect(hearths()).toHaveLength(0);
    expect(fetchTent).toHaveBeenCalledTimes(1);
    camps.dispose();
  });
});

import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { DestinationMarker } from './destination-marker';
import { WorldSpace } from './world-space';

it('stays on its cell across origin shifts and on the surface, read only when one of them moves', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    space = new WorldSpace(512, 256, { cellX: 0, cellY: 0 });
  let height = 1,
    reads = 0,
    stamp = 1;
  const surface = { surfaceStampAt: () => stamp },
    marker = new DestinationMarker(scene, () => (reads++, height));
  const ring = () => scene.getMeshByName('destination-ring') as Mesh | null;
  try {
    // Chosen before the scene has its space: placed as soon as it has one.
    marker.choose({ cellX: 40, cellY: 8 });
    marker.update(30, null, surface);
    expect(ring()).toBeNull();
    for (let frame = 0; frame < 30; frame++) marker.update(30, space, surface);
    expect(reads).toBe(1);
    expect(ring()!.position.asArray()).toEqual([100, 1.2, 20]);
    // An origin shift: the same cell, elsewhere in the frame.
    space.rebase({ cellX: 32, cellY: 0 }, 32);
    for (let frame = 0; frame < 30; frame++) marker.update(30, space, surface);
    expect(reads).toBe(2);
    expect(ring()!.position.asArray()).toEqual([20, 1.2, 20]);
    // The surface under it changes: read once more.
    height = 3;
    stamp = 2;
    for (let frame = 0; frame < 30; frame++) marker.update(120, space, surface);
    expect(reads).toBe(3);
    expect(ring()!.position.y).toBeCloseTo(3.2);
    expect(ring()!.scaling.x).toBe(2);
    // Another cell of the same chunk is placed at once; none hides it.
    marker.choose({ cellX: 41, cellY: 8 });
    marker.update(30, space, surface);
    expect(ring()!.position.x).toBe(22.5);
    marker.choose(null);
    expect(ring()!.isEnabled()).toBe(false);
    reads = 0;
    stamp = 3;
    marker.update(30, space, surface);
    expect(reads).toBe(0);
  } finally {
    marker.dispose();
    scene.dispose();
    engine.dispose();
  }
});

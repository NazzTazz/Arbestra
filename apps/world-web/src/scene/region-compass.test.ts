import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import { torusFrame, TAU } from './cosmology';
import { readCompass, sameReading } from './region-compass';

const HEIGHT = 256;

it('places the great equator half-way up the map and the small one along its edge', () => {
  expect(readCompass(0, 0, HEIGHT).place).toBe(0);
  expect(readCompass(0, HEIGHT / 2, HEIGHT).place).toBe(1);
  expect(readCompass(0, HEIGHT / 4, HEIGHT).place).toBe(0.5);
  // As the world itself is shaped.
  const girth = (y: number) => {
    const [x, , z] = torusFrame(0, (y / HEIGHT) * TAU + Math.PI).point;
    return Math.hypot(x, z);
  };
  expect(girth(0)).toBeLessThan(girth(HEIGHT / 4));
  expect(girth(HEIGHT / 4)).toBeLessThan(girth(HEIGHT / 2));
});

it('reverses its needle when an equator is crossed, the edge of the map included', () => {
  expect(readCompass(0, HEIGHT / 2 - 1, HEIGHT).ahead).toBe(true);
  expect(readCompass(0, HEIGHT / 2 + 1, HEIGHT).ahead).toBe(false);
  expect(readCompass(0, HEIGHT - 1, HEIGHT).ahead).toBe(false);
  expect(readCompass(0, HEIGHT + 1, HEIGHT).ahead).toBe(true);
});

it('turns with the camera as the map does on screen', () => {
  const engine = new NullEngine({
      renderWidth: 1000,
      renderHeight: 1000,
      textureSize: 512,
      deterministicLockstep: false,
      lockstepMaxSteps: 1,
    }),
    scene = new Scene(engine);
  for (const alpha of [-2.5, -Math.PI / 2, -0.67, 0, 0.9, 2, 3.1]) {
    const camera = new ArcRotateCamera('c', alpha, 0.01, 200, Vector3.Zero(), scene);
    scene.activeCamera = camera;
    scene.updateTransformMatrix(true);
    const at = Vector3.Project(
      new Vector3(0, 0, 10),
      Matrix.Identity(),
      scene.getTransformMatrix(),
      camera.viewport.toGlobal(1000, 1000),
    );
    const shown = Math.atan2(at.x - 500, 500 - at.y),
      read = (readCompass(alpha, 0, HEIGHT).turn * Math.PI) / 180;
    expect(Math.cos(shown - read)).toBeGreaterThan(0.999);
    camera.dispose();
  }
  engine.dispose();
});

it('only speaks when the dial would change', () => {
  const reading = readCompass(0.5, 60, HEIGHT);
  expect(sameReading(null, reading)).toBe(false);
  expect(sameReading(reading, readCompass(0.5, 60, HEIGHT))).toBe(true);
  expect(sameReading(reading, readCompass(0.51, 60, HEIGHT))).toBe(false);
  expect(sameReading(reading, readCompass(0.5, 61, HEIGHT))).toBe(false);
});

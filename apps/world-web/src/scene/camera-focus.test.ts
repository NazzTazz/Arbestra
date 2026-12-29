import { expect, it } from 'vitest';
import { cameraFocusAt, followGround, targetHeight, turnTowards } from './camera-focus';
it('glides across X, Y and the corner through the shortest torus displacement', () => {
  expect(cameraFocusAt({ cellX: 511, cellY: 20 }, { cellX: 1, cellY: 20 }, 512, 256, 0.5)).toMatchObject({
    cellX: 0,
    cellY: 20,
  });
  expect(cameraFocusAt({ cellX: 20, cellY: 255 }, { cellX: 20, cellY: 1 }, 512, 256, 0.5)).toMatchObject({
    cellX: 20,
    cellY: 0,
  });
  expect(cameraFocusAt({ cellX: 511, cellY: 255 }, { cellX: 1, cellY: 1 }, 512, 256, 0.5)).toMatchObject({
    cellX: 0,
    cellY: 0,
  });
});
it('starts and ends exactly, with bounded easing for interrupted or reduced-motion frames', () => {
  const from = { cellX: 5, cellY: 7 },
    to = { cellX: 10, cellY: 15 };
  expect(cameraFocusAt(from, to, 512, 256, -1)).toEqual({ ...from, eased: 0 });
  expect(cameraFocusAt(from, to, 512, 256, 2)).toEqual({ ...to, eased: 1 });
  expect(cameraFocusAt(from, to, 512, 256, 0.25).eased).toBe(0.15625);
});

it('turns the short way until the direction asked for is straight ahead', () => {
  for (const alpha of [-0.67, 3, 40])
    for (const [x, y] of [
      [1, 0],
      [0, 1],
      [-1, -1],
    ] as const) {
      const by = turnTowards(alpha, { x, y }),
        length = Math.hypot(x, y);
      expect(Math.abs(by)).toBeLessThanOrEqual(Math.PI);
      // The camera stands at its angle from the target and looks back at it.
      expect(-Math.cos(alpha + by)).toBeCloseTo(x / length);
      expect(-Math.sin(alpha + by)).toBeCloseTo(y / length);
    }
});

it('keeps a low view above the highest ground under it, climbing a step of the relief over a few frames', () => {
  // Flat ground at the height of the focus: nothing moves.
  expect(followGround(targetHeight(1, 2.4), [1, 1, 1], 2.4, 22)).toBeCloseTo(targetHeight(1, 2.4), 9);
  // A hill under the eye, three units higher than under the target: the view rises towards it.
  let height = targetHeight(1, 2.4);
  const steps: number[] = [];
  for (let frame = 0; frame < 60; frame++) steps.push((height = followGround(height, [1, 2.5, 4], 2.4, 22)));
  expect(steps[0]!).toBeGreaterThan(targetHeight(1, 2.4));
  expect(steps[0]! - targetHeight(1, 2.4), 'no jump in one frame').toBeLessThan(0.5);
  expect(height).toBeCloseTo(targetHeight(4, 2.4), 2);
  for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeGreaterThanOrEqual(steps[i - 1]!);
  // Never under the floor of the low ground, and ground not read yet is no ground at all.
  expect(followGround(5, [-3], 0, 10_000)).toBeCloseTo(0.45, 6);
  expect(followGround(5, [null, undefined], 0, 10_000)).toBe(5);
  expect(followGround(5, [null, 2], 0, 10_000)).toBeCloseTo(targetHeight(2), 6);
});

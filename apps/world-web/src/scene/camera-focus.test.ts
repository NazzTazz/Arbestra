import { expect, it } from 'vitest';
import { cameraFocusAt, turnTowards } from './camera-focus';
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

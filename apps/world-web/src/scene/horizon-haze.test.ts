import { expect, it } from 'vitest';
import { HORIZON_HAZE, displayedColor, hazeRange } from './horizon-haze';
import { skyLight } from './sky-light';

/** Share of the fog colour at a distance, as the linear fog of the scene mixes it. */
function haze(radius: number, distance: number): number {
  const { start, end } = hazeRange(radius);
  return Math.min(1, Math.max(0, (distance - start) / (end - start)));
}

it('keeps the village clear, veils the far villages and closes before the far sheet ends (ticket 161)', () => {
  // The default view: nothing veils the detailed ground; a village 640 units away is mostly haze.
  expect(haze(42, 200)).toBe(0);
  expect(haze(42, 640)).toBeGreaterThan(0.5);
  expect(haze(42, 640)).toBeLessThan(0.75);
  // The sheet reaches 1280 units from the view, the eye at most `radius` behind it.
  for (const radius of [8, 9, 42, 110, 200, 300]) expect(haze(radius, 1240 - radius)).toBe(1);
  // The region view stays sharp up to its top edge, some 390 units away at radius 300.
  expect(haze(300, 390)).toBe(0);
  for (let radius = 8; radius <= 680; radius += 4) {
    const { start, end } = hazeRange(radius);
    // Never on the target itself, and never an edge instead of a fade.
    expect(start).toBeGreaterThan(radius);
    expect(end - start).toBeGreaterThanOrEqual(HORIZON_HAZE.minimumDepth);
  }
});

it('clears the sky with the colour a fully fogged pixel ends at (ticket 161)', () => {
  // Exposure 0.92 then contrast 1.18, in gamma space around a linear exposure: the scene's settings.
  const shown = (incidence: number) =>
    displayedColor(skyLight(incidence, 0).sky, 0.92, 1.18).map((value) => Math.round(value * 255 * 10) / 10);
  expect(shown(1)).toEqual([137.5, 156.3, 156.3]); // day, #8ea0a0
  expect(shown(-1)).toEqual([25.3, 42.8, 73.2]); // night, #1e3150
  expect(displayedColor([0.82, 0.54, 0.42], 0.92, 1.18).map((value) => value.toFixed(4))).toEqual([
    '0.8068',
    '0.5217',
    '0.3961',
  ]); // dusk
  // Neutral settings change nothing; a lower contrast draws towards grey.
  expect(displayedColor([0.2, 0.5, 0.8], 1, 1).map((value) => value.toFixed(6))).toEqual([
    '0.200000',
    '0.500000',
    '0.800000',
  ]);
  expect(displayedColor([0.2, 0.5, 0.8], 1, 0.5).map((value) => value.toFixed(6))).toEqual([
    '0.350000',
    '0.500000',
    '0.650000',
  ]);
});

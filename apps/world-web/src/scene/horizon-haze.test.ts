import { expect, it } from 'vitest';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { FAR_SHEET } from './far-sheet';
import { HORIZON_HAZE, displayedColor, flattenHorizon, hazeRange } from './horizon-haze';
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

it('measures the haze ahead of the camera: the horizon is a straight line, not the limb of a planet', () => {
  const radial = 'float fogDistance=length(vFogDistance);';
  // Babylon's own include, as imported: the line this replaces is there (an upgrade would show here).
  expect(ShaderStore.IncludesShadersStore.fogFragmentDeclaration).toContain(radial);
  expect(flattenHorizon()).toBe(true);
  const source = ShaderStore.IncludesShadersStore.fogFragmentDeclaration!;
  expect(source).not.toContain(radial);
  // View space: z runs along the camera's axis. Equal over a line of ground across the screen.
  expect(source).toContain('float fogDistance=abs(vFogDistance.z);');
  // The linear fog of the scene still reads it.
  expect(source).toContain('fogCoeff=(fogEnd-fogDistance)/(fogEnd-fogStart);');
  // A second scene on the page: nothing left to replace, still flat.
  expect(flattenHorizon()).toBe(true);
  expect(ShaderStore.IncludesShadersStore.fogFragmentDeclaration).toBe(source);
  // An include without that line is left alone, and said so.
  ShaderStore.IncludesShadersStore.fogFragmentDeclaration = 'float fogDistance=0.;';
  try {
    expect(flattenHorizon()).toBe(false);
    expect(ShaderStore.IncludesShadersStore.fogFragmentDeclaration).toBe('float fogDistance=0.;');
  } finally {
    ShaderStore.IncludesShadersStore.fogFragmentDeclaration = source;
  }
});

it('fades the ground a screen can show before the far sheet ends, whatever the tilt', () => {
  // The scene's lens (#updateCameraProfile): wider and steeper as the view rises; the region view
  // ends at 85 % of the largest radius, and only the lowest views may look at the horizon itself.
  const lens = (radius: number) => {
    const ratio = (radius - 8) / (680 - 8);
    return 0.5 + 0.4 * ratio * ratio * (3 - 2 * ratio);
  };
  const steepest = (radius: number) => (radius <= 12 ? 1.5 : 0.95 + 0.4 * Math.max(0, Math.min(1, (42 - radius) / 34)));
  /** How far from the view a screen of this shape shows ground hazed by less than `share`. */
  const farthest = (aspect: number, share: number) => {
    let widest = 0;
    for (let radius = 8; radius <= 680 * 0.85; radius += 2)
      for (let beta = 0.05; beta <= steepest(radius) + 1e-9; beta += 0.05) {
        const { start, end } = hazeRange(radius),
          depth = start + share * (end - start),
          half = Math.tan(lens(radius) / 2),
          // A ground point `ahead` of the target lies radius + ahead·sin β ahead of the camera, and
          // leaves the top of the screen past radius·half / (cos β − sin β·half).
          top = Math.cos(beta) - Math.sin(beta) * half,
          ahead = Math.min((depth - radius) / Math.sin(beta), top > 0 ? (radius * half) / top : Infinity),
          aside = (radius + ahead * Math.sin(beta)) * half * aspect;
        widest = Math.max(widest, Math.hypot(ahead, aside));
      }
    return widest;
  };
  // The sheet covers at least `reach` on both axes around the view, whatever way the camera faces.
  // Up to 2.25 wide for 1 high, all of its edge is in full haze; the bound is a tight one.
  expect(farthest(16 / 9, 1)).toBeLessThan(FAR_SHEET.reach);
  expect(farthest(2.25, 1)).toBeLessThan(FAR_SHEET.reach);
  expect(farthest(2.25, 1)).toBeGreaterThan(FAR_SHEET.reach * 0.9);
  // On 21:9, from the highest region view, a corner of the screen may reach it under nine tenths of haze.
  expect(farthest(21 / 9, 1)).toBeGreaterThan(FAR_SHEET.reach);
  expect(farthest(21 / 9, 0.9)).toBeLessThan(FAR_SHEET.reach);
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

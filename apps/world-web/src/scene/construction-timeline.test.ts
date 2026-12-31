import { expect, it } from 'vitest';
import { buildingAssets } from './building-assets';
import { clampSeconds, clockLabel, phaseAt, WORKS } from './construction-timeline';

it('offers every animated works, with its finished building', () => {
  const baked = Object.keys(buildingAssets)
    .filter((key) => key.endsWith('-chantier'))
    .map((key) => key.replace(/-chantier$/, ''));
  expect(WORKS.map(({ key }) => key).sort()).toEqual(baked.sort());
  for (const { key } of WORKS) expect(buildingAssets, key).toHaveProperty(`${key}-finished`);
});

it('reads a moment of the works', () => {
  const phases = [{ at: 13 }, { at: 92 }, { at: 136 }];
  expect([0, 13, 135.9, 600].map((t) => phaseAt(phases, t))).toEqual([-1, 0, 1, 2]);
  expect([0, 9.99, 61.3, 600].map(clockLabel)).toEqual(['0:00,0', '0:09,9', '1:01,3', '10:00,0']);
  expect([-1, 700, Number.NaN, 12].map((t) => clampSeconds(t, 600))).toEqual([0, 600, 0, 12]);
});

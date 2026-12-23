import { createSolarCirculation } from '@arbestra/contracts';
import { describe, expect, it } from 'vitest';
import { groundWetness, weatherAt, weatherSeed, windAt } from './weather';

describe('shared visual weather', () => {
  const seed = weatherSeed('aube'),
    time = Date.UTC(2026, 9, 1, 15);
  it('wraps both torus seams and restores the same weather without view history', () => {
    const local = weatherAt(0.23, 0.45, time, seed);
    const wrapped = weatherAt(1.23, -0.55, time, seed);
    expect(wrapped.cloud).toBeCloseTo(local.cloud, 10);
    expect(wrapped.rain).toBeCloseTo(local.rain, 10);
    expect(groundWetness(0.23, 0.45, time, seed)).toBeCloseTo(groundWetness(1.23, -0.55, time, seed), 10);
    expect(weatherAt(0.23, 0.45, time + 900_000, seed)).not.toEqual(local);
  });
  it('blows harder with the clouds and the rain, calm in places, the same for everyone', () => {
    const samples = Array.from({ length: 1024 }, (_, i) => {
      const u = (i % 32) / 32,
        v = Math.floor(i / 32) / 32,
        sky = weatherAt(u, v, time, seed);
      return { ...sky, wind: windAt(u, v, time, seed, sky), again: windAt(u + 1, v - 1, time, seed, sky) };
    });
    const mean = (of: typeof samples) => of.reduce((sum, s) => sum + s.wind, 0) / of.length;
    for (const s of samples) {
      expect(s.wind).toBeGreaterThanOrEqual(0);
      expect(s.wind).toBeLessThanOrEqual(1);
      expect(s.again).toBeCloseTo(s.wind, 10);
    }
    expect(mean(samples.filter((s) => s.rain > 0.6))).toBeGreaterThan(mean(samples.filter((s) => s.cloud < 0.2)) + 0.4);
    // Calm enough to stop a windmill somewhere, strong enough to race it elsewhere.
    expect(Math.min(...samples.map((s) => s.wind))).toBeLessThan(0.08);
    expect(Math.max(...samples.map((s) => s.wind))).toBeGreaterThan(0.85);
  });
  it('contains clearings, clouds and rain without leaving bounded intensities', () => {
    const samples = Array.from({ length: 256 }, (_, i) =>
      weatherAt((i % 16) / 16, Math.floor(i / 16) / 16, time, seed),
    );
    expect(samples.some((s) => s.cloud < 0.2)).toBe(true);
    expect(samples.some((s) => s.rain > 0.6)).toBe(true);
    for (const sample of samples) {
      expect(sample.rain).toBeGreaterThanOrEqual(0);
      expect(sample.rain).toBeLessThanOrEqual(1);
      expect(sample.cloud).toBeGreaterThanOrEqual(0);
      expect(sample.cloud).toBeLessThanOrEqual(1);
      if (sample.rain > 0) expect(sample.cloud).toBeGreaterThan(0.68);
    }
  });
});

it('uses the saved solar circulation for r10 clouds, periodic in space and the complete cycle', () => {
  const c = createSolarCirculation(),
    time = c.epochMs + c.periodMs * 0.71;
  const a = weatherAt(0.23, 0.45, time, 42, true, c),
    b = weatherAt(1.23, -0.55, time + c.periodMs * c.torusTurns, 42, true, JSON.parse(JSON.stringify(c)));
  expect(a.cloud).toBeCloseTo(b.cloud, 9);
  expect(a.rain).toBeCloseTo(b.rain, 9);
  expect(weatherAt(0.23, 0.45, time + c.periodMs * 0.13, 42, true, c)).not.toEqual(a);
  expect(weatherAt(0.23, 0.45, time, 42, true)).not.toEqual(a);
});

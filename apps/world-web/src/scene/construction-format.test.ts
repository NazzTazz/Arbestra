import { expect, it } from 'vitest';
import {
  decodeTrack,
  encodeTrack,
  Gesture,
  nominalSeconds,
  sampleTrack,
  TRACK_STEP,
  type BuilderTrack,
} from './construction-format';

const track = (): BuilderTrack => {
  const n = 40,
    line = (f: (i: number) => number) => Float32Array.from({ length: n }, (_, i) => f(i));
  return {
    samples: n,
    x: line((i) => i * 0.0123 - 1.3),
    y: line((i) => (i < 20 ? 0 : (i - 20) * 0.04)),
    z: line((i) => Math.sin(i / 5)),
    tx: line(() => -0.84),
    ty: line((i) => i * 0.01),
    tz: line((i) => -i * 0.02),
    gesture: Uint8Array.from({ length: n }, (_, i) => (i < 20 ? Gesture.Walk : Gesture.Climb)),
  };
};
it('restores a track to the millimetre without accumulating rounding', () => {
  const source = track(),
    copy = decodeTrack(JSON.parse(JSON.stringify(encodeTrack(source))));
  for (const axis of ['x', 'y', 'z', 'tx', 'ty', 'tz'] as const)
    for (let i = 0; i < source.samples; i++) expect(Math.abs(copy[axis][i]! - source[axis][i]!)).toBeLessThan(0.00051);
  expect([...copy.gesture]).toEqual([...source.gesture]);
});
it('interpolates between samples and holds both ends', () => {
  const source = track(),
    out = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, gesture: Gesture.Idle as Gesture };
  expect(sampleTrack(source, 10.5 * TRACK_STEP, out).x).toBeCloseTo(-1.3 + 10.5 * 0.0123, 5);
  expect(out.gesture).toBe(Gesture.Walk);
  expect(sampleTrack(source, -5, out).x).toBeCloseTo(-1.3, 5);
  expect(sampleTrack(source, 1e9, out).x).toBeCloseTo(source.x[39]!, 3);
  expect(out.gesture).toBe(Gesture.Climb);
});
it('refuses a truncated track', () => {
  const encoded = encodeTrack(track());
  expect(() => decodeTrack({ ...encoded, z: encoded.z.slice(1) })).toThrow('Invalid construction track');
  expect(() => decodeTrack({ ...encoded, gestures: [Gesture.Walk, 3] })).toThrow('Invalid construction track');
});
it('maps any server duration onto the nominal works, clamped at both ends', () => {
  expect(nominalSeconds(1_300, 1_000, 2_000, 60)).toBeCloseTo(18);
  expect(nominalSeconds(500, 1_000, 2_000, 60)).toBe(0);
  expect(nominalSeconds(9_000, 1_000, 2_000, 60)).toBe(60);
  expect(nominalSeconds(9_000, null, null, 60)).toBe(0);
  expect(nominalSeconds(9_000, 2_000, 2_000, 60)).toBe(0);
});

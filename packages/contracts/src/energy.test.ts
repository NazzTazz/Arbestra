import { expect, it } from 'vitest';
import { wakesAt } from './energy.js';

it('wakes a sleeper five hours after exhaustion, sooner with energy left, at once when it is full', () => {
  const updatedAt = '2026-12-30T00:00:00.000Z';
  expect(wakesAt({ energy: 0, progress: 0, updatedAt })).toBe('2026-12-30T05:00:00.000Z');
  expect(wakesAt({ energy: 5, progress: 39_600_000, updatedAt })).toBe('2026-12-30T02:15:00.000Z');
  expect(wakesAt({ energy: 10, progress: 0, updatedAt })).toBe(updatedAt);
});

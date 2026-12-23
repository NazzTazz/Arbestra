import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ServerClock } from './server-clock';

const start = Date.parse('2026-12-23T19:00:00Z');
/** This computer is 18 s slow. */
const AHEAD = 18_000;
const server = (ago = 0) => new Date(Date.now() + AHEAD - ago).toISOString();
beforeEach(() => vi.useFakeTimers({ now: start }));
afterEach(() => vi.useRealTimers());

it('keeps the time of the server however old its last message is', () => {
  const clock = new ServerClock();
  expect(clock.offsetMs).toBe(0);
  clock.observe(server(40));
  vi.advanceTimersByTime(22_000);
  // The village is shown again, 22 s after that message: no works go back.
  expect(clock.offsetMs).toBe(AHEAD - 40);
});

it('trusts the message that took the least time, not the last one', () => {
  const clock = new ServerClock();
  for (const delay of [900, 60, 15, 2_500, 300]) {
    clock.observe(server(delay));
    vi.advanceTimersByTime(5_000);
  }
  expect(clock.offsetMs).toBe(AHEAD - 15);
  clock.observe('not a date');
  expect(clock.offsetMs).toBe(AHEAD - 15);
});

it('starts again when the clock of the computer is set', () => {
  const clock = new ServerClock();
  clock.observe(server(15));
  vi.advanceTimersByTime(5_000);
  // Set right: the server is no longer ahead.
  vi.setSystemTime(Date.now() + AHEAD);
  clock.observe(new Date(Date.now() - 30).toISOString());
  expect(clock.offsetMs).toBe(-30);
});

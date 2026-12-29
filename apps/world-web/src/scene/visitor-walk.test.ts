import { describe, expect, it, vi } from 'vitest';
import { STROLL, VisitorWalk, type WalkGround } from './visitor-walk';
import { CELL_UNITS } from './world-space';

const FRAME = 1000 / 45;
const open = (walkable: WalkGround['walkable'] = () => true): WalkGround => ({ walkable, road: () => false });
/** Plays `seconds`, looking at each frame. */
function play(
  walk: VisitorWalk,
  clock: { now: number },
  seconds: number,
  over: Partial<{ night: boolean; called: boolean; ground: WalkGround }>,
  look = () => {},
) {
  const { night = false, called = false, ground = open() } = over;
  for (const end = clock.now + seconds * 1000; clock.now < end; clock.now += FRAME) {
    walk.step(clock.now, FRAME / 1000, night, called, 1, ground);
    look();
  }
}

describe('VisitorWalk', () => {
  it('strolls by day around the houses, never far, and stops on its way', () => {
    // A wall of houses, open at one end, and the tent.
    const house = (x: number, y: number) => y === 3 && x > -5,
      walk = new VisitorWalk(7),
      clock = { now: 0 },
      seen = new Set<string>();
    let still = 0,
      frames = 0,
      last = '';
    play(walk, clock, 300, { ground: open((x, y) => !house(x, y)) }, () => {
      const cell = [Math.round(walk.x / CELL_UNITS), Math.round(walk.z / CELL_UNITS)] as const,
        here = `${walk.x}:${walk.z}`;
      expect(house(...cell)).toBe(false);
      expect(Math.max(...cell.map(Math.abs))).toBeLessThanOrEqual(STROLL);
      expect(walk.lying).toBe(0);
      seen.add(cell.join());
      frames++;
      if (here === last) still++;
      last = here;
    });
    expect(seen.size).toBeGreaterThan(20);
    expect(still / frames).toBeGreaterThan(0.1);
    expect(still / frames).toBeLessThan(0.8);
  });

  it('runs to its tent when called, waits there facing its host, then goes back to its walk', () => {
    const walk = new VisitorWalk(7),
      clock = { now: 0 };
    while (Math.hypot(walk.x, walk.z) < 4 * CELL_UNITS) play(walk, clock, 1, {});
    const from = clock.now;
    let arrived = 0,
      fastest = 0,
      { x, z } = walk;
    play(walk, clock, 12, { called: true }, () => {
      fastest = Math.max(fastest, (Math.hypot(walk.x - x, walk.z - z) * 1000) / FRAME);
      ({ x, z } = walk);
      if (!arrived && Math.hypot(x - 0.48, z - 1.08) < 0.01) arrived = clock.now;
    });
    expect(fastest).toBeGreaterThan(2.9);
    expect(fastest).toBeLessThan(6.6);
    expect(arrived - from).toBeLessThan(6000);
    expect([walk.x, walk.z, walk.lift]).toEqual([0.48, 1.08, 0]);
    expect(Math.cos(walk.yaw - 1)).toBeCloseTo(1, 3);
    play(walk, clock, 1, {});
    expect([walk.x, walk.z]).toEqual([0.48, 1.08]);
    play(walk, clock, 20, {});
    expect(Math.hypot(walk.x, walk.z)).toBeGreaterThan(1.3);
  });

  it('sleeps in its tent at night, comes out when called and goes back to bed', () => {
    const walk = new VisitorWalk(3),
      clock = { now: 0 };
    play(walk, clock, 2, { night: true });
    expect(walk.lying).toBe(1);
    play(walk, clock, 3, { night: true, called: true });
    expect([walk.lying, walk.x, walk.z]).toEqual([0, 0.48, 1.08]);
    play(walk, clock, 1, { night: true });
    expect([walk.lying, walk.x]).toEqual([0, 0.48]);
    play(walk, clock, 4, { night: true });
    expect(walk.lying).toBe(1);
    // Morning, then nightfall in the middle of a walk: home, whatever the way.
    play(walk, clock, 25, {});
    expect(walk.lying).toBe(0);
    play(walk, clock, 80, { night: true });
    expect(walk.lying).toBe(1);
  });

  it('bends under its canvas, and nowhere else', () => {
    const walk = new VisitorWalk(3),
      clock = { now: 0 },
      rest = { bL: 0, bR: 0, jL: 0, jR: 0, buste: 0.04, yaw: 0 },
      pose = { ...rest };
    let inside = 0;
    const look = () => {
      walk.pose(rest, pose);
      // From the hips up, hat included, it is 0.54 tall: the canvas is 0.93 high along its ridge.
      if (Math.abs(walk.x) < 0.3 && Math.abs(walk.z) < 0.7) {
        inside++;
        expect(0.215 + 0.54 * Math.cos(pose.buste)).toBeLessThan(0.55);
      } else if (Math.hypot(walk.x, walk.z) > 1.1) expect(pose.buste).toBeLessThan(0.3);
    };
    play(walk, clock, 2, { night: true }, look);
    play(walk, clock, 4, { night: true, called: true }, look);
    play(walk, clock, 200, {}, look);
    play(walk, clock, 60, { night: true }, look);
    expect(walk.lying).toBe(1);
    expect(inside).toBeGreaterThan(100);
  });

  it('asks about the ground only when a walk starts, once a cell', () => {
    const walkable = vi.fn(() => true),
      walk = new VisitorWalk(7),
      clock = { now: 0 },
      calls: number[] = [];
    play(walk, clock, 120, { ground: open(walkable) }, () => {
      calls.push(walkable.mock.calls.length);
      walkable.mockClear();
    });
    expect(Math.max(...calls)).toBeLessThanOrEqual((2 * STROLL + 1) ** 2);
    const asked = calls.filter(Boolean).length;
    expect(asked).toBeGreaterThan(1);
    expect(asked).toBeLessThan(25);
  });

  it('leaves a way somebody built on, and stays by its tent when shut in', () => {
    const walk = new VisitorWalk(7),
      clock = { now: 0 };
    while (Math.hypot(walk.x, walk.z) < 3 * CELL_UNITS) play(walk, clock, 0.5, {});
    const shut = open(() => false);
    walk.check(shut);
    const { x, z } = walk;
    play(walk, clock, 20, { ground: shut });
    expect(Math.hypot(walk.x - x, walk.z - z)).toBeLessThan(CELL_UNITS);
    // Called or at night, it still gets home.
    play(walk, clock, 60, { ground: shut, night: true });
    expect(walk.lying).toBe(1);
    play(walk, clock, 30, { ground: shut });
    expect(Math.hypot(walk.x, walk.z)).toBeLessThanOrEqual(CELL_UNITS);
  });
});

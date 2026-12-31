import { expect, it } from 'vitest';
import type { StandingAccessory } from '@arbestra/contracts';
import { sealedDoors } from './road-accessories.js';

it('follows only what the new pieces close, and finds the same doors', () => {
  // Wider than the largest ring that counts as a wall.
  const world = { widthCells: 32, heightCells: 32 };
  let seed = 7,
    found = 0;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n,
    hedge = (quarterX: number, quarterY: number): StandingAccessory => ({
      quarterX,
      quarterY,
      accessory: 'bush-cube',
      quarterTurns: 0,
    });
  for (let round = 0; round < 40; round++) {
    const doors = Array.from({ length: 60 }, () => ({
        // In the middle of a side, or between two quarters; some across the edge of the world.
        outside: { cellX: random(64) / 2 - 0.5, cellY: random(32) },
      })),
      built = new Set(Array.from({ length: 200 }, () => `${random(32)}:${random(32)}`)),
      pieces = new Map<string, StandingAccessory>();
    for (let i = 0; i < 5200; i++) {
      const piece = hedge(random(128), random(128));
      pieces.set(`${piece.quarterX}:${piece.quarterY}`, piece);
    }
    const all = [...pieces.values()],
      before = all.slice(0, -900),
      added = all.slice(-900),
      already = new Set(sealedDoors(doors, built, before, world)),
      newly = (sealed: number[]) => sealed.filter((i) => !already.has(i)),
      expected = newly(sealedDoors(doors, built, all, world));
    found += expected.length;
    expect(newly(sealedDoors(doors, built, all, world, added)), `round ${round}`).toEqual(expected);
  }
  expect(found).toBeGreaterThan(20);
});

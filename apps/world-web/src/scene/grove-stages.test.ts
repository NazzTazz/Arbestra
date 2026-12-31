import { SAPLING_AGE_MS } from '@arbestra/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import { ServerClock } from '../api/server-clock';
import { GroveStages, STAGES_PER_FRAME, WoodClock } from './grove-stages';
import { groveSlots, nextStageAt } from './grove-trees';

const DAY = 86_400_000;
afterEach(() => vi.useRealTimers());

it('costs one comparison a frame until the earliest deadline, however many groves are followed', () => {
  const stages = new GroveStages();
  for (let i = 0; i < 2000; i++) stages.set(`g${i}`, 28 * DAY + i);
  // An hour of frames, 28 days ahead of the first deadline.
  let due = 0;
  for (let frame = 0; frame < 216_000; frame++) due += stages.take(frame * 16).length;
  expect([due, stages.passes]).toEqual([0, 0]);
  expect(stages.take(28 * DAY)).toEqual(['g0']);
  expect(stages.passes).toBe(1);
  // g0 is redrawn and changes again later: back to nothing until g1.
  stages.set('g0', 30 * DAY);
  expect(stages.take(28 * DAY)).toEqual([]);
  expect(stages.passes).toBe(1);
});

it('redraws a bounded number of groves per frame when a whole forest changes together, the first due first', () => {
  const stages = new GroveStages(),
    seen: string[] = [];
  for (let i = 0; i < 50; i++) stages.set(`g${i}`, 1000 - i);
  let frames = 0;
  do {
    const due = stages.take(5000);
    expect(due.length).toBeLessThanOrEqual(STAGES_PER_FRAME);
    for (const id of due) {
      seen.push(id);
      // The last of them never changes again.
      stages.set(id, id === 'g0' ? null : 9000);
    }
    frames++;
  } while (stages.waiting);
  expect(frames).toBe(Math.ceil(50 / STAGES_PER_FRAME));
  expect(seen).toEqual(Array.from({ length: 50 }, (_, i) => `g${49 - i}`));
  expect(stages.passes).toBe(1);
  expect(stages.size).toBe(49);
  // One that becomes due while others wait its turn behind them.
  stages.set('late', 5001);
  for (let i = 0; i < 6; i++) stages.set(`early${i}`, 5000);
  expect(stages.take(5000)).toEqual(['early0', 'early1', 'early2', 'early3']);
  expect(stages.take(5001)).toEqual(['early4', 'early5', 'late']);
});

it('keeps nothing of a grove whose meshes are gone, nor of one that stopped changing', () => {
  const stages = new GroveStages();
  // Forty rebuilds of a grove, as many of its neighbours evicted: one entry each at most.
  for (let i = 0; i < 40; i++) {
    stages.set('kept', 1000 + i);
    stages.set(`evicted${i}`, 500 + i);
    stages.delete(`evicted${i}`);
  }
  expect(stages.size).toBe(1);
  // The deadline of an evicted grove was the earliest: one pass for nothing, then none.
  expect(stages.take(600)).toEqual([]);
  expect(stages.take(700)).toEqual([]);
  expect(stages.passes).toBe(1);
  // Evicted while it waits its turn.
  for (let i = 0; i < 6; i++) stages.set(`due${i}`, 800);
  expect(stages.take(900)).toHaveLength(4);
  stages.delete('due4');
  expect(stages.take(900)).toEqual(['due5']);
  expect([stages.size, stages.waiting]).toEqual([1, 0]);
  stages.set('kept', null);
  expect(stages.size).toBe(0);
  expect(stages.take(Infinity)).toEqual([]);
});

it('keeps the stages from going back for the jitter of a new measure', () => {
  const clock = new WoodClock();
  expect(clock.now(50_000)).toBe(50_000);
  expect(clock.measured(49_200)).toBe(false);
  expect(clock.now(49_200)).toBe(50_000);
  expect(clock.now(50_016)).toBe(50_016);
  // Forward, however far: nothing to read again, the deadlines do it.
  expect(clock.measured(90_000)).toBe(false);
  expect(clock.now(90_000)).toBe(90_000);
});

it('comes back with the server when the clock of the computer is set right, and reads every grove again', () => {
  // This computer is 60 days slow; the game is opened, then the system sets it right.
  const real = Date.parse('2026-12-30T10:00:00.000Z'),
    slow = 60 * DAY;
  vi.useFakeTimers({ now: real - slow });
  const server = new ServerClock(),
    wood = new WoodClock(),
    stages = new GroveStages(),
    worked = new Date(real - 3_600_000).toISOString();
  const feature = {
    id: 'grove',
    type: 'woodland' as const,
    cellX: 1,
    cellY: 1,
    variantSeed: 1,
    deposit: {
      featureId: 'grove',
      resourceCode: 'wood' as const,
      cellX: 1,
      cellY: 1,
      initialAmount: 500,
      remainingAmount: 0,
      reservedAmount: 0,
      availableAmount: 0,
      state: 'exhausted' as const,
      revision: 1,
      updatedAt: worked,
      trees: [
        {
          treeIndex: 0,
          remainingAmount: 0,
          reservedAmount: 0,
          felledAt: worked,
          stumpRemoved: false,
          workedAt: worked,
          generation: 0,
        },
      ],
    },
  };
  // Wired as BabylonVillageScene.
  const ids = Array.from({ length: 10 }, (_, i) => `g${i}`),
    drawn = new Map<string, string>(),
    now = () => wood.now(Date.now() + server.offsetMs);
  const draw = (id: string) => {
    const slots = groveSlots(feature, now());
    drawn.set(id, slots[0]!.state);
    stages.set(id, nextStageAt(slots));
  };
  const frame = () => {
    const due = stages.take(now());
    due.forEach(draw);
    return due.length;
  };
  const states = () => [...new Set(drawn.values())];
  server.observe(new Date(real).toISOString());
  ids.forEach(draw);
  expect(states()).toEqual(['stump']);
  // A few frames before the next message: every tree has grown up, none has a stage left.
  vi.setSystemTime(real);
  for (let i = 0; i < 5; i++) frame();
  expect(states()).toEqual(['standing']);
  expect(stages.size).toBe(0);
  server.observe(new Date(real).toISOString());
  expect(wood.measured(Date.now() + server.offsetMs)).toBe(true);
  expect(now()).toBe(real);
  stages.redraw(ids);
  expect([frame(), frame(), frame(), frame()]).toEqual([STAGES_PER_FRAME, STAGES_PER_FRAME, 2, 0]);
  expect(states()).toEqual(['stump']);
  // And they follow their own dates again.
  expect(stages.size).toBe(10);
  expect(stages.take(Date.parse(worked) + SAPLING_AGE_MS)).toHaveLength(STAGES_PER_FRAME);
});

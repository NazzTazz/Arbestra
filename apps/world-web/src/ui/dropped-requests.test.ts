import { expect, it } from 'vitest';
import type { WoodDroppedRequest } from '@arbestra/contracts';
import { droppedRequestNews, type SaidStore } from './dropped-requests';

const HOUR = 3_600_000,
  start = Date.UTC(2027, 0, 3, 9);
let ids = 0;
const request = (hours: number, over: Partial<WoodDroppedRequest> = {}): WoodDroppedRequest => ({
  id: `request-${ids++}`,
  featureId: `grove-${ids}`,
  cellX: 12,
  cellY: 7,
  treeIndices: [3],
  gesture: 'cut',
  reason: 'rotted',
  droppedAt: new Date(start + hours * HOUR).toISOString(),
  ...over,
});
const memory = (): SaidStore => {
  const kept = new Map<string, string>();
  return { get: (key) => kept.get(key) ?? null, set: (key, value) => void kept.set(key, value) };
};

it('says one sentence per reason, however many groves', () => {
  const requests = [
    ...Array.from({ length: 10 }, (_, k) => request(-k)),
    request(-1, { reason: 'grown', gesture: 'clear' }),
    request(-2, { reason: 'grown', gesture: 'clear' }),
  ];
  expect(droppedRequestNews('village', requests, start, memory())).toEqual([
    'Du bois a pourri avant qu’on vienne le chercher. J’ai goûté. Ne goûtez pas.',
    'Des arbres à défricher ont grandi avant l’arrivée de vos habitants. Ils restent.',
  ]);
  expect(droppedRequestNews('village', [], start, memory())).toEqual([]);
});

it('says it once: not at the next state, nor at the next visit, nor for what follows within a day', () => {
  const store = memory(),
    first = request(-1);
  expect(droppedRequestNews('village', [first], start, store)).toHaveLength(1);
  expect(droppedRequestNews('village', [first], start + 1_000, store)).toEqual([]);
  const soon = request(5);
  expect(droppedRequestNews('village', [first, soon], start + 5 * HOUR, store)).toEqual([]);
  // What was kept quiet is not brought up later.
  expect(droppedRequestNews('village', [first, soon], start + 48 * HOUR, store)).toEqual([]);
  expect(droppedRequestNews('village', [first, soon, request(49)], start + 49 * HOUR, store)).toHaveLength(1);
});

it('keeps each village and each reason apart', () => {
  const store = memory();
  expect(droppedRequestNews('one', [request(-1)], start, store)).toHaveLength(1);
  expect(droppedRequestNews('two', [request(-1)], start, store)).toHaveLength(1);
  expect(droppedRequestNews('one', [request(-1, { reason: 'grown' })], start, store)).toHaveLength(1);
});

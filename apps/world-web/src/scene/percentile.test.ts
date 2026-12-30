import { expect, it, vi } from 'vitest';
import { percentile } from './percentile';

it('gives the 95th percentile the comparator sort gave, without calling a comparator', () => {
  // What the scene computed before, for five windows each second.
  const before = (values: number[]) =>
    values.length ? [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * 0.95)]! : 0;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const length of [0, 1, 2, 19, 20, 21, 600, 3600]) {
    const values = Array.from({ length }, () => Math.round(random() * 4000) / 100);
    expect(percentile(values), `${length} measures`).toBe(before(values));
  }
  expect(percentile([3, 1, 2])).toBe(2);
  // Hot path of the slowest machines: no comparator call, and the window is left as it was.
  const window = [5, 1, 4, 2, 3],
    sort = vi.spyOn(Array.prototype, 'sort');
  expect(percentile(window)).toBe(4);
  expect(sort).not.toHaveBeenCalled();
  sort.mockRestore();
  expect(window).toEqual([5, 1, 4, 2, 3]);
});

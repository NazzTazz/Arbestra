import { describe, expect, it } from 'vitest';
import { rowPage, rowReach } from './showroom-pages';

/** Nine cards of 280 pixels, 18 apart, as on a computer. */
const row = (count: number, width: number, gap: number) =>
  Array.from({ length: count }, (_, index) => ({ start: index * (width + gap), end: index * (width + gap) + width }));
const cards = row(9, 280, 18),
  content = cards.at(-1)!.end,
  WIDTH = 1098;
const step = (left: number, way: 'back' | 'on', width = WIDTH, of = cards) =>
  // The browser stops at both ends.
  Math.max(0, Math.min(rowPage(of, { left, width }, way), of.at(-1)!.end - width));

describe('the chevrons of a row of cards', () => {
  it('know the start, the middle and the end of the row', () => {
    expect(rowReach({ left: 0, width: WIDTH }, content)).toEqual({ back: false, on: true });
    expect(rowReach({ left: 894, width: WIDTH }, content)).toEqual({ back: true, on: true });
    expect(rowReach({ left: content - WIDTH, width: WIDTH }, content)).toEqual({ back: true, on: false });
  });

  it('are idle when the whole row fits, and at an end rounded by the browser', () => {
    expect(rowReach({ left: 0, width: 900 }, 900)).toEqual({ back: false, on: false });
    expect(rowReach({ left: content - WIDTH - 0.6, width: WIDTH }, content).on).toBe(false);
    expect(rowReach({ left: 0.4, width: WIDTH }, content).back).toBe(false);
  });

  it('turn whole pages: the card cut on the right comes first, and none is skipped', () => {
    expect(step(0, 'on')).toBe(cards[3]!.start);
    expect(step(cards[3]!.start, 'on')).toBe(content - WIDTH);
    expect(step(content - WIDTH, 'back')).toBe(cards[3]!.start);
    expect(step(cards[3]!.start, 'back')).toBe(0);
  });

  it('reach both ends from anywhere, whatever the width', () => {
    for (const width of [136, 152, 300, 620, 1098, 1500])
      for (const of of [cards, row(9, 250, 8), row(9, 136, 8)])
        for (let origin = 0; origin <= of.at(-1)!.end - width; origin += 97)
          for (const way of ['back', 'on'] as const) {
            let left = origin,
              turns = 0;
            while (rowReach({ left, width }, of.at(-1)!.end)[way]) {
              const next = step(left, way, width, of);
              expect(way === 'on' ? next > left : next < left).toBe(true);
              // What is passed over, if anything, is the space between two cards.
              const [from, to] = way === 'on' ? [left + width, next] : [next + width, left];
              if (to > from) expect(of.some(({ start, end }) => start < to - 2 && end > from + 2)).toBe(false);
              left = next;
              expect(++turns).toBeLessThan(40);
            }
          }
  });

  it('read a card wider than the row one width at a time', () => {
    expect(step(0, 'on', 152)).toBe(152);
    expect(step(152, 'back', 152)).toBe(0);
  });
});

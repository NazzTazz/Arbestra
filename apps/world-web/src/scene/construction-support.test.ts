import { describe, expect, it } from 'vitest';
import { settle } from './construction-support';

const cube = (name: string, x: number, y: number) => ({ name, x, y, z: 0, hx: 0.5, hy: 0.5, hz: 0.5 });
const names = (pieces: ReadonlyArray<{ name: string }>) => pieces.map((p) => p.name).join(' ');

describe('settle', () => {
  const foot = cube('foot', 0, 0.5),
    middle = cube('middle', 0, 1.5),
    top = cube('top', 0, 2.5),
    away = cube('away', 5, 0.5);

  it('sets first what carries the rest, and leaves the others in their order', () => {
    const mine = [top, away, middle, foot];
    settle([{ kind: 'work', pieces: [mine, []] }], mine);
    expect(names(mine)).toBe('away foot middle top');
  });

  it('takes away last what carries the rest', () => {
    const mine = [foot, middle, away, top];
    settle([{ kind: 'work', pieces: [mine, []], removes: true }], [...mine]);
    expect(names(mine)).toBe('top middle foot away');
  });

  it('waits for the other builder, and counts on what already stands', () => {
    const left = [top, away],
      right = [middle];
    settle([{ kind: 'wait' }, { kind: 'work', pieces: [left, right] }], [foot, top, away, middle]);
    expect([names(left), names(right)]).toEqual(['away top', 'middle']);
  });

  it('sets a piece nothing will ever carry all the same', () => {
    const mine = [top, away];
    settle([{ kind: 'work', pieces: [mine, []] }], [top, away]);
    expect(names(mine)).toBe('away top');
  });
});

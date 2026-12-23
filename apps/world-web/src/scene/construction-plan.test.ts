import { describe, expect, it } from 'vitest';
import { bodiesOf, category, Lane, planConstruction, type Piece } from './construction-plan';

const block = (x: number): Piece => ({
  name: 'hall-cut-stone-block',
  category: 'wall',
  stone: true,
  x,
  y: 0.07,
  z: 0,
  hx: 0.2,
  hy: 0.07,
  hz: 0.1,
  low: 0,
  birth: 0,
  death: 0,
  from: [0, 0, 0, 0],
  slow: 1,
  cut: 1,
});

describe('construction plan', () => {
  it('reads what a piece is from its name', () => {
    expect(
      ['hall-tie-beam', 'hall-purlin', 'hall-lath', 'hall-roof-plank', 'hall-window-sill', 'factory-log'].map(category),
    ).toEqual(['frame', 'rafter', 'lath', 'covering', 'finish', 'wall']);
  });

  it('walks each half of the ring from the middle of one façade to the middle of the other', () => {
    const lane = new Lane({ x0: -1, x1: 1, z0: -0.5, z1: 0.5 }, 0.3, 0.5);
    expect(lane.length).toBeCloseTo(4.6);
    for (const sign of [-1, 1]) {
      expect(lane.at(sign, 0)).toMatchObject({ z: -1, nz: -1 });
      const side = lane.at(sign, lane.halfWidth + 1);
      expect([side.x, side.z, side.nx]).toEqual([expect.closeTo(sign * 1.3), expect.closeTo(0), sign]);
      expect(lane.at(sign, lane.length)).toMatchObject({ z: 1, nz: 1 });
    }
  });

  it('refuses a model whose masonry does not touch: a site has one crew', () => {
    const model = [block(-2), block(2)];
    expect(bodiesOf(model, [])).toHaveLength(2);
    expect(() => planConstruction({ model, added: new Set(model), removed: [], seconds: 60 })).toThrow(/one crew/);
  });
});

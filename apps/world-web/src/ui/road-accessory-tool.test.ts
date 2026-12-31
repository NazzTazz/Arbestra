import { describe, expect, it, vi } from 'vitest';
import { RoadAccessorySlots, type RoadAccessoriesRequest, type RoadAccessoriesResult } from '@arbestra/contracts';
import { RoadAccessoryTool, type AccessoryGhost } from './road-accessory-tool';

const world = { widthCells: 64, heightCells: 64 };
const RESULT: RoadAccessoriesResult = { placed: 1, moved: 0, removed: 0, unchanged: 0, stone: 0, wood: 0 };
const flush = () => new Promise((done) => setTimeout(done));
/** Pointer over the middle of a quarter. */
const over = (x: number, y: number) => ({ x: 2 * x - 3, y: 2 * y - 3 });
/** A road along row 10, from cell 5 to 9: its grass is on the quarters 40 and 43. */
const slots = () =>
  new RoadAccessorySlots(
    [5, 6, 7, 8, 9].map((cellX) => ({ cellX, cellY: 10 })),
    world,
  );
function setup() {
  const sent: RoadAccessoriesRequest[] = [],
    answers: Array<{ resolve: (r: RoadAccessoriesResult) => void; reject: (e: unknown) => void }> = [],
    shown = vi.fn(),
    markers = vi.fn();
  let ghost: AccessoryGhost | null = null,
    id = 0;
  const tool = new RoadAccessoryTool({
    world,
    uuid: () => `c${++id}`,
    command: (request) => {
      sent.push(request);
      return new Promise((resolve, reject) => answers.push({ resolve, reject }));
    },
    shown,
    markers,
    ghost: (g) => (ghost = g),
    changed: () => {},
  });
  tool.setSlots(slots());
  const click = (x: number, y: number) => (tool.down(over(x, y)), tool.up(over(x, y)));
  return { tool, sent, answers, shown, markers, click, ghost: () => ghost };
}
const names = (tool: RoadAccessoryTool) =>
  tool.items.map((a) => `${a.accessory}@${a.quarterX},${a.quarterY}/${a.quarterTurns}`);

describe('road accessory tool', () => {
  it('draws a drag at once, tells its price, and sends it as one command', async () => {
    const { tool, sent, answers, shown } = setup();
    tool.choose('bush-cube');
    tool.down(over(20, 40));
    tool.move(over(24, 40));
    expect(tool.quote).toEqual({ stone: 0, wood: 5 });
    expect(sent).toEqual([]);
    tool.up(over(24, 40));
    expect(sent).toEqual([
      {
        commandId: 'c1',
        action: 'place',
        accessory: 'bush-cube',
        places: [20, 21, 22, 23, 24].map((quarterX) => ({ quarterX, quarterY: 40, quarterTurns: 0 })),
        expectedQuote: { stone: 0, wood: 5 },
      },
    ]);
    expect(tool.items).toHaveLength(5);
    answers[0]!.resolve({ ...RESULT, placed: 5 });
    await flush();
    // Still drawn until the village carries them, then the village's own are.
    expect(shown.mock.lastCall![0]).toHaveLength(5);
    tool.setVillage([...tool.items]);
    expect(shown.mock.lastCall![0]).toBeNull();
    expect(tool.items).toHaveLength(5);
  });

  it('sends the gestures one at a time, in order; a refused one leaves the picture alone', async () => {
    const { tool, sent, answers, click } = setup();
    click(20, 40);
    click(22, 40);
    expect(sent).toHaveLength(1);
    expect(names(tool)).toEqual(['brazier@20,40/0', 'brazier@22,40/0']);
    answers[0]!.reject(Object.assign(new Error('Ressources insuffisantes.'), { status: 409 }));
    await flush();
    expect(tool.error).toBe('Ressources insuffisantes.');
    expect(sent).toHaveLength(2);
    expect(names(tool)).toEqual(['brazier@22,40/0']);
  });

  it('asks the very same command again after a lost answer, before any other', async () => {
    const { tool, sent, answers, click } = setup();
    click(20, 40);
    answers[0]!.reject(new Error('Réseau'));
    await flush();
    expect(tool.uncertain).toBe(true);
    click(24, 40);
    expect(sent).toHaveLength(1);
    tool.retry();
    expect(sent[1]).toBe(sent[0]);
    answers[1]!.resolve(RESULT);
    await flush();
    expect([tool.uncertain, tool.busy]).toEqual([false, false]);
  });

  it('rounds the corner of a hedge with a click, then turns it', () => {
    const { tool, sent, click } = setup();
    tool.setVillage([{ accessory: 'bush-cube', quarterX: 20, quarterY: 40, quarterTurns: 0 }]);
    tool.choose('bush-quarter');
    click(20, 40);
    expect(sent[0]).toMatchObject({
      action: 'move',
      from: { quarterX: 20, quarterY: 40 },
      accessory: 'bush-quarter',
      to: { quarterX: 20, quarterY: 40 },
    });
    const turns = tool.items[0]!.quarterTurns;
    click(20, 40);
    expect(tool.items).toEqual([
      { accessory: 'bush-quarter', quarterX: 20, quarterY: 40, quarterTurns: (turns + 1) % 4 },
    ]);
  });

  it('takes an accessory by right click: put elsewhere, put back, or removed', () => {
    const { tool, sent, click, ghost } = setup();
    // A bench with its back to the road.
    const bench = { accessory: 'bench' as const, quarterX: 24, quarterY: 40, quarterTurns: 3 };
    tool.setVillage([bench]);
    tool.right(over(25, 40));
    expect([tool.carrying, tool.items]).toEqual([true, []]);
    // Held as it stood.
    expect(ghost()).toMatchObject({ kind: 'bench', snapped: true, quarterTurns: 3 });
    tool.right(over(25, 40));
    expect([tool.carrying, tool.items]).toEqual([false, [bench]]);
    tool.right(null, '24:40');
    // Put down where it was: nothing to send.
    tool.down({ x: 2 * 24.5 - 3, y: 77 });
    tool.up(null);
    expect(sent).toEqual([]);
    tool.right(over(25, 40));
    click(30, 43);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ action: 'move', from: { quarterX: 24, quarterY: 40 }, accessory: 'bench' });
    tool.right(over(30, 43));
    expect(tool.remove()).toBe(true);
    expect(tool.items).toEqual([]);
    expect(tool.remove()).toBe(false);
  });

  it('places nothing without the roads, and sends nothing more once disposed', async () => {
    const { tool, sent, answers, click, shown } = setup();
    click(20, 40);
    click(22, 40);
    tool.dispose();
    expect(shown.mock.lastCall![0]).toBeNull();
    answers[0]!.reject(new Error('Réseau'));
    await flush();
    expect([sent.length, tool.uncertain]).toEqual([1, false]);
    tool.setSlots(null);
    click(24, 40);
    expect(tool.items).toEqual([]);
  });

  it('works the places out again on a new quarter only, not on every pointer sample', () => {
    const { tool, markers, shown } = setup();
    markers.mockClear();
    shown.mockClear();
    for (let i = 0; i < 100; i++) tool.move({ x: 60 + i / 200, y: 77 });
    expect(markers.mock.calls.length).toBeLessThanOrEqual(2);
    expect(shown).not.toHaveBeenCalled();
  });
});

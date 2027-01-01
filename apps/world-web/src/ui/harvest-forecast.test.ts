import { describe, expect, it } from 'vitest';
import {
  ADULT_AGE_MS,
  TRUNK_GONE_MS,
  designatedTrees,
  treeWood,
  type HarvestIntent,
  type HarvestReceipt,
  type TreeRecord,
} from '@arbestra/contracts';
import {
  GestureForecasts,
  GestureWave,
  PlannedTargets,
  dayText,
  plotStock,
  depositStock,
  forecastGesture,
  reconcileReceipt,
  refusalText,
  wholeCaseQueued,
  type ForecastLookup,
  type ReceiptContext,
} from './harvest-forecast';

const WOOD = '11111111-1111-4111-8111-111111111111';
const STONE = '22222222-2222-4222-8222-222222222222';
const intent = (over: Partial<HarvestIntent> = {}): HarvestIntent => ({
  commandId: 'c1',
  gardens: [],
  wood: [],
  stone: [],
  ...over,
});
type Tree = NonNullable<ReturnType<ForecastLookup['tree']>>;
const tree = (over: Partial<Tree> = {}): Tree => ({
  state: 'standing',
  remaining: 500,
  adultAt: null,
  queued: null,
  ...over,
});
const lookup = (over: Partial<ForecastLookup> = {}): ForecastLookup => ({
  garden: () => null,
  feature: (id) => ({ cellX: id === WOOD ? 3 : 8, cellY: 4, remaining: id === WOOD ? 1500 : 2000 }),
  tree: () => tree(),
  inBuildReach: () => true,
  caseQueued: () => false,
  stoneQueued: () => false,
  planned: new PlannedTargets(),
  ...over,
});
const ctx: ReceiptContext = {
  remainingOf: () => 500,
  cellOfRefusal: (key) => (key.startsWith('garden:') ? { cellX: 1, cellY: 2 } : { cellX: 3, cellY: 4 }),
};
const receipt = (over: Partial<HarvestReceipt> = {}): HarvestReceipt => ({
  commandId: 'c1',
  accepted: [],
  refused: [],
  ...over,
});
const texts = (labels: Array<{ text: string }>) => labels.map((l) => l.text);

describe('forecastGesture', () => {
  it('announces stored carrots per plot, the wood each tree still holds, and the stone of a deposit', () => {
    const forecast = forecastGesture(
      {
        intent: intent({
          gardens: [{ cellX: 1, cellY: 2 }],
          wood: [WOOD],
          woodTrees: [{ featureId: WOOD, treeIndices: [4, 5] }],
          stone: [STONE],
        }),
        trees: [{ featureId: WOOD, cellX: 3, cellY: 4 }],
      },
      lookup({
        garden: () => ({ completed: true, stored: 12.7, harvesting: false }),
        tree: (_id, index) => tree(index === 4 ? {} : { state: 'felled', remaining: 300 }),
      }),
    );
    expect(forecast.labels.map((l) => [l.key, l.text, l.tree?.treeIndex])).toEqual([
      ['garden:1:2', '+12', undefined],
      [WOOD, '+500', 4],
      [WOOD, '+300', 5],
      [STONE, '+2000', undefined],
    ]);
  });

  it('announces « Déjà prévu » for a plot harvested, a tree or deposit queued, or planned by another gesture', () => {
    const planned = new PlannedTargets();
    planned.addIntent(intent({ gardens: [{ cellX: 5, cellY: 5 }] }));
    const forecast = forecastGesture(
      {
        intent: intent({
          gardens: [
            { cellX: 1, cellY: 2 },
            { cellX: 5, cellY: 5 },
          ],
          wood: [WOOD],
          woodTrees: [{ featureId: WOOD, treeIndices: [4, 5] }],
          stone: [STONE],
        }),
      },
      lookup({
        garden: (cell) => ({ completed: true, stored: 9, harvesting: cell.cellX === 1 }),
        tree: (_id, index) => tree({ queued: index === 4 ? 'cut' : null }),
        stoneQueued: () => true,
        planned,
      }),
    );
    expect(texts(forecast.labels)).toEqual(['Déjà prévu', 'Déjà prévu', 'Déjà prévu', '+500', 'Déjà prévu']);
  });

  it('lets a queued cut be upgraded to a clearing, but not the reverse', () => {
    const designation = { wood: [WOOD], woodTrees: [{ featureId: WOOD, treeIndices: [4] }] };
    const queuedCut = lookup({ tree: () => tree({ queued: 'cut' }) });
    expect(texts(forecastGesture({ intent: intent({ ...designation, woodMode: 'clear' }) }, queuedCut).labels)).toEqual(
      ['+500'],
    );
    const queuedClear = lookup({ tree: () => tree({ state: 'felled', remaining: 300, queued: 'clear' }) });
    expect(texts(forecastGesture({ intent: intent(designation) }, queuedClear).labels)).toEqual(['Déjà prévu']);
    const planned = new PlannedTargets();
    planned.addIntent(intent({ ...designation, woodMode: 'clear' }));
    expect(texts(forecastGesture({ intent: intent(designation) }, lookup({ planned })).labels)).toEqual(['Déjà prévu']);
  });

  it('announces what is empty, depleted or unfinished, and leaves unknown targets to the server', () => {
    const forecast = forecastGesture(
      {
        intent: intent({
          gardens: [
            { cellX: 1, cellY: 1 },
            { cellX: 2, cellY: 2 },
            { cellX: 3, cellY: 3 },
          ],
          stone: [STONE],
        }),
      },
      lookup({
        garden: (cell) =>
          cell.cellX === 1
            ? { completed: true, stored: 0.4, harvesting: false }
            : cell.cellX === 2
              ? { completed: false, stored: 50, harvesting: false }
              : null,
        feature: () => ({ cellX: 8, cellY: 4, remaining: 0 }),
      }),
    );
    expect(texts(forecast.labels)).toEqual(['Vide', 'En construction', 'Épuisé']);
  });
});

const now = Date.parse('2026-12-30T12:00:00.000Z'),
  HOUR = 3_600_000;
const record = (treeIndex: number, over: Partial<TreeRecord> & { hoursAgo?: number } = {}): TreeRecord => {
  const { hoursAgo = 0, ...rest } = over;
  return {
    treeIndex,
    remainingAmount: 0,
    reservedAmount: 0,
    stumpRemoved: false,
    workedAt: new Date(now - hoursAgo * HOUR).toISOString(),
    generation: 0,
    ...rest,
  };
};

/** A case whose trees were all touched; the stored amount is out of date on purpose. */
const grove = (trees: TreeRecord[]) => ({
  resourceCode: 'wood' as const,
  initialAmount: 500 * trees.length,
  remainingAmount: 1,
  trees: trees.map((r) => ({ ...r, felledAt: r.workedAt })),
});

describe('wood that grows back', () => {
  /** Trees 1 to 5 and what the server answers of them, from the same records. */
  const records = new Map(
    [
      record(1, { hoursAgo: 24 }),
      record(2, { hoursAgo: 72 }),
      record(3, { hoursAgo: 700, hold: 'removal' }),
      record(4, { hoursAgo: 80, remainingAmount: 200 }),
      record(5, { stumpRemoved: true }),
    ].map((r) => [r.treeIndex, r]),
  );
  const grown = lookup({
    tree: (_id, index) => {
      const { state, remaining, adultAt } = treeWood(records.get(index), now);
      return tree({ state, remaining, adultAt });
    },
  });
  const all = [0, 1, 2, 3, 4, 5];
  const cut = (treeIndices: number[], woodMode?: 'clear') => ({
    intent: intent({
      wood: [WOOD],
      woodTrees: [{ featureId: WOOD, treeIndices }],
      ...(woodMode ? { woodMode } : {}),
    }),
  });

  it('tells each refused tree why, in the very words of the receipt', () => {
    const designated = [1, 2, 3, 4, 5],
      forecast = forecastGesture(cut(designated), grown),
      { refused } = designatedTrees(designated, all, records, 'cut', now),
      answer = receipt({ refused: refused.map((r) => ({ key: WOOD, ...r })) });
    const day = (hoursAgo: number) => dayText(now + ADULT_AGE_MS - hoursAgo * HOUR);
    expect(texts(forecast.labels)).toEqual([
      `L’arbre pousse encore : adulte le ${day(24)}`,
      `L’arbre pousse encore : adulte le ${day(72)}`,
      // Being removed: nobody knows when it would be adult.
      'L’arbre pousse encore',
      'Le tronc a pourri',
      'Épuisé',
    ]);
    expect(forecast.labels.map((l) => l.tree?.treeIndex)).toEqual(designated);
    // The same labels without a forecast (a page reloaded), and nothing more with it.
    expect(reconcileReceipt(undefined, answer, ctx)).toEqual(forecast.labels);
    expect(reconcileReceipt(forecast, answer, ctx)).toEqual([]);
  });

  it('corrects a tree that stopped being wood between the gesture and its receipt', () => {
    const late = forecastGesture(cut([4]), lookup({ tree: () => tree({ state: 'felled', remaining: 200 }) })),
      answer = receipt({ refused: [{ key: WOOD, reason: 'tree-rotten', treeIndex: 4 }] });
    expect(texts(late.labels)).toEqual(['+200']);
    expect(texts(reconcileReceipt(late, answer, ctx))).toEqual(['Le tronc a pourri\n+0']);
  });

  it('leaves out in silence the trees without wood swept beside others, as the server does', () => {
    const forecast = forecastGesture(cut([1, 0, 4]), grown);
    expect(forecast.labels.map((l) => [l.text, l.tree?.treeIndex])).toEqual([['+500', 0]]);
    const answer = receipt({
      accepted: [{ key: WOOD, cellX: 3, cellY: 4, resource: 'wood', amount: 500, treeIndices: [0] }],
    });
    expect(reconcileReceipt(forecast, answer, ctx)).toEqual([]);
  });

  it('clears young trees and rotten trunks, but never beyond the building reach', () => {
    expect(texts(forecastGesture(cut([1, 4], 'clear'), grown).labels)).toEqual(['+0', '+0']);
    const measured: unknown[] = [];
    const far = {
      ...grown,
      inBuildReach: (cell: { cellX: number; cellY: number }) => {
        measured.push([cell.cellX, cell.cellY]);
        return false;
      },
    };
    const forecast = forecastGesture(cut([0, 1], 'clear'), far);
    expect(texts(forecast.labels)).toEqual(['Trop loin pour défricher']);
    // From the cell of the case, once for all its trees.
    expect(measured).toEqual([[3, 4]]);
    const answer = receipt({ refused: [{ key: WOOD, reason: 'beyond-build-reach' }] });
    expect(reconcileReceipt(forecast, answer, ctx)).toEqual([]);
    // Cutting keeps its own range.
    expect(texts(forecastGesture(cut([0]), far).labels)).toEqual(['+500']);
  });

  it('answers a whole case without wood once, as the server does for all its trees', () => {
    const answer = (trees: TreeRecord[]) => {
      const stock = depositStock(grove(trees), now),
        forecast = forecastGesture(
          { intent: intent({ wood: [WOOD] }) },
          lookup({ feature: () => ({ cellX: 3, cellY: 4, ...stock }) }),
        );
      expect(stock.remaining).toBe(0);
      expect(reconcileReceipt(forecast, receipt({ refused: [{ key: WOOD, ...stock.refused! }] }), ctx)).toEqual([]);
      return texts(forecast.labels);
    };
    const [growing, older, held, rotten, removed] = [1, 2, 3, 4, 5].map((index) => records.get(index)!);
    // The first tree to be adult gives the date; one being removed has none.
    expect(answer([growing!, older!, held!, rotten!, removed!])).toEqual([
      refusalText('tree-growing', now + ADULT_AGE_MS - 72 * HOUR),
    ]);
    expect(answer([held!, removed!])).toEqual(['L’arbre pousse encore']);
    expect(answer([rotten!, removed!])).toEqual(['Le tronc a pourri']);
    expect(answer([removed!])).toEqual(['Épuisé']);
  });

  it('counts the wood of a case from its trees and the hour, without a word from the server', () => {
    const deposit = grove([record(0), record(1, { remainingAmount: 200 })]);
    expect(depositStock(deposit, now)).toEqual({ remaining: 200, refused: null });
    // The trunk rots, the stump is adult, then so is the second tree.
    expect(depositStock(deposit, now + 72 * HOUR)).toEqual({
      remaining: 0,
      refused: { reason: 'tree-growing', adultAt: new Date(now + ADULT_AGE_MS).toISOString() },
    });
    expect(depositStock(deposit, now + ADULT_AGE_MS)).toEqual({ remaining: 500, refused: null });
    expect(depositStock(deposit, now + TRUNK_GONE_MS + ADULT_AGE_MS).remaining).toBe(1000);
    expect(depositStock({ ...deposit, cleared: true }, now)).toEqual({
      remaining: 0,
      refused: { reason: 'depleted' },
    });
    expect(depositStock({ resourceCode: 'stone', initialAmount: 900, remainingAmount: 70 }, now).remaining).toBe(70);
  });

  it('knows a whole case is queued once the queue holds all it would take', () => {
    const stump = tree({ state: 'stump', remaining: 0 }),
      gone = tree({ state: 'removed', remaining: 0 });
    expect(wholeCaseQueued([tree({ queued: 'cut' }), stump, gone], 'cut')).toBe(true);
    expect(wholeCaseQueued([tree({ queued: 'cut' }), tree()], 'cut')).toBe(false);
    expect(wholeCaseQueued([tree({ queued: 'clear' }), stump, gone], 'clear')).toBe(false);
    expect(wholeCaseQueued([tree({ queued: 'clear' }), { ...stump, queued: 'clear' }, gone], 'clear')).toBe(true);
    expect(wholeCaseQueued([stump], 'cut')).toBe(false);
  });

  it('tells a day without its hour, the first as it is said', () => {
    expect(dayText('2027-01-27T12:00:00.000Z')).toBe('27 janvier');
    expect(dayText('2027-02-01T12:00:00.000Z')).toBe('1er février');
  });
});

it('counts the carrots grown since the village was read, up to the capacity of the plot', () => {
  const at = Date.parse('2026-12-31T12:00:00Z'),
    plot = { capacity: 600, storedCarrots: 0, productionPerHour: 120, productionUpdatedAt: '2026-12-31T12:00:00Z' };
  expect([at - 1000, at, at + 30 * 60_000, at + 24 * 3_600_000].map((now) => plotStock(plot, now))).toEqual([
    0, 0, 60, 600,
  ]);
});

describe('reconcileReceipt', () => {
  const sent = forecastGesture(
    { intent: intent({ gardens: [{ cellX: 1, cellY: 2 }], stone: [STONE] }) },
    lookup({ garden: () => ({ completed: true, stored: 40, harvesting: false }) }),
  );
  const accepted = [
    { key: 'garden:1:2', cellX: 1, cellY: 2, resource: 'carrot' as const, amount: 40 },
    { key: STONE, cellX: 8, cellY: 4, resource: 'stone' as const, amount: 2000 },
  ];

  it('shows nothing more when the receipt accepts what was announced', () => {
    expect(reconcileReceipt(sent, receipt({ accepted }), ctx)).toEqual([]);
  });

  it('corrects a refusal, above the first label, as « Raison +0 »', () => {
    const labels = reconcileReceipt(
      sent,
      receipt({ accepted: [accepted[0]!], refused: [{ key: STONE, reason: 'out-of-range' }] }),
      ctx,
    );
    expect(labels).toMatchObject([{ key: STONE, text: 'Hors de portée\n+0', resource: 'error', second: true }]);
  });

  it('says nothing when only the amount differs: the order was taken', () => {
    const labels = reconcileReceipt(sent, receipt({ accepted: [{ ...accepted[0]!, amount: 31 }, accepted[1]!] }), ctx);
    expect(labels).toEqual([]);
  });

  it('shows nothing for a refusal the forecast announced with the same reason', () => {
    const duplicate = forecastGesture({ intent: intent({ stone: [STONE] }) }, lookup({ stoneQueued: () => true }));
    expect(
      reconcileReceipt(duplicate, receipt({ refused: [{ key: STONE, reason: 'already-assigned' }] }), ctx),
    ).toEqual([]);
  });

  it('shows the amount when the server accepts what the client had announced as refused', () => {
    const early = forecastGesture({ intent: intent({ stone: [STONE] }) }, lookup({ stoneQueued: () => true }));
    expect(reconcileReceipt(early, receipt({ accepted: [accepted[1]!] }), ctx)).toMatchObject([
      { key: STONE, text: '+2000', second: true },
    ]);
  });

  it('corrects every announced target when the whole gesture is refused', () => {
    const labels = reconcileReceipt(sent, receipt({ refused: [{ key: '', reason: 'Village indisponible' }] }), {
      ...ctx,
      cellOfRefusal: () => ({ cellX: 1, cellY: 2 }),
    });
    expect(texts(labels)).toEqual(['Village indisponible', 'Village indisponible\n+0', 'Village indisponible\n+0']);
  });

  it('compares a wood case per tree, and a tree refused alone as a correction', () => {
    const wood = forecastGesture(
      { intent: intent({ wood: [WOOD], woodTrees: [{ featureId: WOOD, treeIndices: [4, 5] }] }) },
      lookup(),
    );
    const same = receipt({
      accepted: [{ key: WOOD, cellX: 3, cellY: 4, resource: 'wood', amount: 1000, treeIndices: [4, 5] }],
    });
    expect(reconcileReceipt(wood, same, ctx)).toEqual([]);
    const partial = receipt({
      accepted: [{ key: WOOD, cellX: 3, cellY: 4, resource: 'wood', amount: 500, treeIndices: [4] }],
      refused: [{ key: WOOD, reason: 'tree-not-found' }],
    });
    expect(texts(reconcileReceipt(wood, partial, ctx))).toEqual(['Arbre introuvable\n+0']);
  });

  it('shows every label when no forecast exists (a gesture replayed after a reload)', () => {
    const labels = reconcileReceipt(
      undefined,
      receipt({ accepted: [accepted[0]!], refused: [{ key: STONE, reason: 'depleted' }] }),
      ctx,
    );
    expect(labels).toMatchObject([
      { text: '+40', resource: 'carrot' },
      { text: 'Épuisé', resource: 'error' },
    ]);
    expect(labels.some((l) => l.second)).toBe(false);
  });
});

describe('GestureForecasts', () => {
  it('shows a receipt once, even when it is read twice', () => {
    const forecasts = new GestureForecasts();
    const accepted = [{ key: STONE, cellX: 8, cellY: 4, resource: 'stone' as const, amount: 2000 }];
    forecasts.plan(forecastGesture({ intent: intent({ stone: [STONE] }) }, lookup()));
    const first = forecasts.settle(receipt({ refused: [{ key: STONE, reason: 'out-of-range' }] }), ctx);
    expect(texts(first)).toEqual(['Hors de portée\n+0']);
    expect(forecasts.settle(receipt({ accepted }), ctx)).toEqual([]);
  });

  it('forgets a gesture dropped before it was sent, and replays one it never announced in full', () => {
    const forecasts = new GestureForecasts();
    forecasts.plan(forecastGesture({ intent: intent({ stone: [STONE] }) }, lookup()));
    forecasts.discard('c1');
    const accepted = [{ key: STONE, cellX: 8, cellY: 4, resource: 'stone' as const, amount: 2000 }];
    expect(texts(forecasts.settle(receipt({ accepted }), ctx))).toEqual(['+2000']);
    forecasts.reset();
    expect(texts(forecasts.settle(receipt({ accepted }), ctx))).toEqual(['+2000']);
  });

  it('turns a cancellation that arrives with the receipt into a correction', () => {
    const forecasts = new GestureForecasts();
    forecasts.plan(
      forecastGesture(
        { intent: intent({ wood: [WOOD], woodTrees: [{ featureId: WOOD, treeIndices: [4] }] }) },
        lookup(),
      ),
    );
    expect(texts(forecasts.settle(receipt({ refused: [{ key: WOOD, reason: 'cancelled' }] }), ctx))).toEqual([
      'Annulé\n+0',
    ]);
  });
});

describe('GestureWave', () => {
  const trees = (...treeIndices: number[]) => ({
    intent: intent({ wood: [WOOD], woodTrees: [{ featureId: WOOD, treeIndices }] }),
  });
  it('raises each amount once, as the gesture meets its target, and nothing more as it leaves', () => {
    const wave = new GestureWave();
    for (const index of [0, 1, 2]) {
      const now = wave.meet(forecastGesture(trees(index), lookup()).labels);
      expect(now.map((l) => [l.text, l.tree?.treeIndex])).toEqual([['+500', index]]);
    }
    expect(wave.meet(forecastGesture(trees(1), lookup()).labels)).toEqual([]);
    const whole = forecastGesture(trees(0, 1, 2), lookup());
    expect(wave.leave(whole)).toEqual({ rest: [], forecast: whole });
  });
  it('keeps the refusals for the end of the gesture', () => {
    const wave = new GestureWave(),
      queued = lookup({ tree: (_id, index) => tree({ queued: index === 1 ? 'cut' : null }) });
    expect(wave.meet(forecastGesture(trees(1), queued).labels)).toEqual([]);
    expect(texts(wave.meet(forecastGesture(trees(0), queued).labels))).toEqual(['+500']);
    expect(texts(wave.leave(forecastGesture(trees(1, 0), queued)).rest)).toEqual(['Déjà prévu']);
  });
  it('tells the tree shown but not taken, even when the village changed during the gesture', () => {
    const wave = new GestureWave(),
      felled = lookup({ tree: (_id, index) => tree(index === 0 ? { state: 'stump', remaining: 0 } : {}) });
    wave.meet(forecastGesture(trees(0), lookup()).labels);
    wave.meet(forecastGesture(trees(1), lookup()).labels);
    const { forecast, rest } = wave.leave(forecastGesture(trees(0, 1), felled));
    expect(rest).toEqual([]);
    const accepted = receipt({
      accepted: [{ key: WOOD, cellX: 3, cellY: 4, amount: 500, resource: 'wood', treeIndices: [1] }],
    });
    expect(reconcileReceipt(forecast, accepted, ctx)).toMatchObject([
      { text: 'Non pris en compte\n+0', tree: { treeIndex: 0 } },
    ]);
  });
});

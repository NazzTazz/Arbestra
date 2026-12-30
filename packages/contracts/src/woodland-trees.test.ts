import { Value } from '@sinclair/typebox/value';
import { expect, it } from 'vitest';
import { HarvestCancelReceiptSchema, HarvestIntentSchema, HarvestReceiptSchema } from './exploitation.js';
import { ExtractionSchema, ExtractionWorksiteSelectionSchema, StoneDepositSchema } from './villages.js';
import {
  ADULT_AGE_MS,
  addedTrees,
  canonicalWoodTrees,
  caseWood,
  cellTreeIndices,
  convertCutGrove,
  designatedQueue,
  designatedTrees,
  mergedTrees,
  generatedTreeCount,
  nextCaseDeadline,
  nextRemoval,
  nextWoodLot,
  planQueue,
  proceduralTreeCount,
  queueContribution,
  SAPLING_AGE_MS,
  seenTrees,
  SHRUB_AGE_MS,
  targetDesignations,
  treeCrop,
  treeWood,
  TRUNK_GONE_MS,
  TRUNK_ROT_MS,
  withdrawGesture,
  woodlandTreeIndices,
  WOOD_LOT,
  WOOD_PER_TREE,
  type QueueDesignation,
  type TreeRecord,
} from './woodland-trees.js';

const WORKED = '2026-12-01T00:00:00.000Z',
  worked = Date.parse(WORKED),
  HOUR = 3_600_000,
  DAY = 24 * HOUR;
/** An instant counted in days from the last lot of the records below. */
const day = (days: number) => worked + days * DAY;
const NOW = day(0) + HOUR;
const record = (treeIndex: number, remainingAmount: number, reservedAmount = 0, stumpRemoved = false): TreeRecord => ({
  treeIndex,
  remainingAmount,
  reservedAmount,
  stumpRemoved,
  workedAt: WORKED,
  generation: 0,
});
/** Same record, at another crop, date or hold. */
const tree = (treeIndex: number, remainingAmount: number, more: Partial<TreeRecord> = {}): TreeRecord => ({
  ...record(treeIndex, remainingAmount),
  ...more,
});
const byIndex = (...trees: TreeRecord[]) => new Map(trees.map((t) => [t.treeIndex, t]));
const converted = (treeIndex: number, remainingAmount: number) => ({
  treeIndex,
  remainingAmount,
  reservedAmount: 0,
  stumpRemoved: false,
});

it('makes a standing tree five lots, then a trunk on the ground, then a stump', () => {
  expect(WOOD_PER_TREE / WOOD_LOT).toBe(5);
  expect(treeWood(undefined, NOW)).toEqual({
    state: 'standing',
    remaining: 500,
    reserved: 0,
    available: 500,
    trunk: 0,
    regrown: false,
    shownGeneration: 0,
    exhaustedAt: null,
    rotsAt: null,
    adultAt: null,
    nextAt: null,
  });
  expect(treeWood(record(3, 400, 100), NOW)).toMatchObject({
    state: 'felled',
    remaining: 400,
    reserved: 100,
    available: 300,
    trunk: 400,
  });
  expect(treeWood(record(3, 0), NOW).state).toBe('stump');
  expect(treeWood(record(3, 0, 0, true), NOW)).toMatchObject({
    state: 'removed',
    remaining: 0,
    available: 0,
    exhaustedAt: null,
    adultAt: null,
    nextAt: null,
  });
  // A removal is definitive: nothing grows there, however long it lasts.
  expect(treeWood(record(3, 0, 0, true), day(400)).state).toBe('removed');
});

it('takes lots from the designated trees in their order, one tree per lot', () => {
  const records = new Map([
    [7, record(7, 0)],
    [2, record(2, 150, 100)],
  ]);
  // The stump gives nothing; the trunk has 50 free; the untouched tree a full lot.
  expect(nextWoodLot([7, 2, 9], records, NOW)).toEqual({ treeIndex: 2, amount: 50 });
  records.set(2, record(2, 150, 150));
  expect(nextWoodLot([7, 2, 9], records, NOW)).toEqual({ treeIndex: 9, amount: 100 });
  expect(nextWoodLot([7], records, NOW)).toBeNull();
  // Regrown, the stump gives full lots again, without any write.
  expect(nextWoodLot([7], records, day(28) - 1)).toBeNull();
  expect(nextWoodLot([7], records, day(28))).toEqual({ treeIndex: 7, amount: 100 });
  // An abandoned trunk gives nothing once rotten.
  const trunk = byIndex(record(5, 150));
  expect(nextWoodLot([5], trunk, day(3) - 1)).toEqual({ treeIndex: 5, amount: 100 });
  expect(nextWoodLot([5], trunk, day(3))).toBeNull();
});

it('keeps the RC1 order of a cell without the trees removed at installation', () => {
  expect(cellTreeIndices([40, 12, 33, 8], [33])).toEqual([40, 12, 8]);
});

it('designates every tree of a cell by default: RC1 trees, three starter trees, generated trees', () => {
  const rc1 = (sourceKey: string, treeIndices: number[], removedIndices: number[] = []) => ({
    rc1: { sourceKey, treeIndices, removedIndices },
    variantSeed: 3,
  });
  expect(woodlandTreeIndices(rc1('forest:12', [40, 12, 33], [12]))).toEqual([40, 33]);
  expect(woodlandTreeIndices(rc1('starter:village:4', []))).toEqual([0, 1, 2]);
  // An RC1 cell left without any tree has nothing to harvest.
  expect(woodlandTreeIndices(rc1('forest:12', [40], [40]))).toEqual([]);
  expect(woodlandTreeIndices(rc1('forest:13', []))).toEqual([]);
  expect(woodlandTreeIndices({ rc1: null, variantSeed: 7 })).toEqual([0, 1, 2, 3, 4]);
  expect(woodlandTreeIndices({ rc1: null, variantSeed: 4 })).toEqual([0, 1]);
  // Its stored wood counts once converted: 500 per tree.
  expect(woodlandTreeIndices({ rc1: null, variantSeed: 7, initialAmount: 1500 })).toEqual([0, 1, 2]);
  expect(proceduralTreeCount({ variantSeed: 7, initialAmount: null })).toBe(generatedTreeCount(7));
});

it('removes stumps one by one in the designated order, never one already being removed', () => {
  const records = new Map([
    [4, record(4, 0)],
    [6, record(6, 0, 0, true)],
    [8, record(8, 0)],
    [9, record(9, 200)],
  ]);
  expect(nextRemoval([6, 4, 8, 9], records, NOW)).toBe(4);
  for (const hold of ['removal', 'debit'] as const) {
    records.set(4, tree(4, 0, { hold }));
    expect(nextRemoval([6, 4, 8, 9], records, NOW)).toBe(8);
  }
  // A standing tree or a trunk with wood is not a stump.
  expect(nextRemoval([9, 1], records, NOW)).toBeNull();
});

it('removes a rotten trunk, a stump and young trees, never an adult or a trunk with a lot under way', () => {
  const stump = byIndex(record(4, 0)),
    trunk = byIndex(record(4, 200)),
    working = byIndex(record(4, 200, 100));
  for (const days of [0, 2, 8, 28 - 1e-6]) expect(nextRemoval([4], stump, day(days)), String(days)).toBe(4);
  expect(nextRemoval([4], stump, day(28))).toBeNull();
  expect(nextRemoval([4], trunk, day(3) - 1)).toBeNull();
  for (const days of [3, 5, 7, 13]) expect(nextRemoval([4], trunk, day(days)), String(days)).toBe(4);
  expect(nextRemoval([4], trunk, day(33))).toBeNull();
  expect(nextRemoval([4], working, day(10))).toBeNull();
});

it('looks past the trees out of the removal right: the first one does not hide a removable one', () => {
  const records = byIndex(record(1, 0), record(2, 0), record(3, 0, 0, true), record(4, 0));
  expect(nextRemoval([1, 2, 3, 4], records, NOW, (index) => index !== 1)).toBe(2);
  expect(nextRemoval([1, 2, 3, 4], records, NOW, (index) => index === 4)).toBe(4);
  // Free trees out of the village's right are not the same as none free.
  expect(nextRemoval([1, 2, 3, 4], records, NOW, () => false)).toBe('access');
  // The right is asked for the trees free to remove only.
  const asked: number[] = [];
  nextRemoval([3, 9, 1, 2], records, NOW, (index) => (asked.push(index), false));
  expect(asked).toEqual([1, 2]);
});

it('gives 2 to 5 trees to a generated wood cell, stable per cell', () => {
  const counts = new Set(Array.from({ length: 40 }, (_, seed) => generatedTreeCount(seed - 20)));
  expect([...counts].sort()).toEqual([2, 3, 4, 5]);
  expect(generatedTreeCount(-7)).toBe(generatedTreeCount(-7));
});

it('converts a half-cut cell into half its trees as stumps or trunk, in tree order', () => {
  const trees = [11, 12, 13, 14];
  expect(convertCutGrove({ initialAmount: 2000, cutAmount: 0, trees })).toEqual({ records: [], cutAmount: 0 });
  // Half of four trees: two stumps.
  expect(convertCutGrove({ initialAmount: 2000, cutAmount: 1000, trees })).toEqual({
    records: [converted(11, 0), converted(12, 0)],
    cutAmount: 1000,
  });
  // A quarter and a half of a tree: one stump, the second tree half on the ground.
  expect(convertCutGrove({ initialAmount: 2000, cutAmount: 750, trees })).toEqual({
    records: [converted(11, 0), converted(12, 250)],
    cutAmount: 750,
  });
  // Former procedural cell of 300 for three trees: the share, not the units.
  expect(convertCutGrove({ initialAmount: 300, cutAmount: 100, trees: [0, 1, 2] })).toEqual({
    records: [converted(0, 0)],
    cutAmount: 500,
  });
  // Regrowth recut beyond the initial amount: every tree is a stump.
  expect(convertCutGrove({ initialAmount: 1500, cutAmount: 1800, trees: [0, 1, 2] }).records).toEqual([
    converted(0, 0),
    converted(1, 0),
    converted(2, 0),
  ]);
  expect(convertCutGrove({ initialAmount: 1500, cutAmount: 600, trees: [] })).toEqual({ records: [], cutAmount: 0 });
});

it('canonicalizes a designation: one entry per case, trees deduplicated in their designated order', () => {
  expect(canonicalWoodTrees(undefined)).toBeUndefined();
  expect(canonicalWoodTrees([])).toBeUndefined();
  const a = 'B0000000-0000-4000-8000-000000000002',
    b = 'a0000000-0000-4000-8000-000000000001';
  expect(
    canonicalWoodTrees([
      { featureId: a, treeIndices: [9, 3, 9] },
      { featureId: b, treeIndices: [40, 12] },
      { featureId: a.toLowerCase(), treeIndices: [3, 1] },
    ]),
  ).toEqual([
    { featureId: b, treeIndices: [40, 12] },
    // Never sorted: the order of the trees is the order of the lots.
    { featureId: a.toLowerCase(), treeIndices: [9, 3, 1] },
  ]);
});

it('checks a designation against its case: unknown trees apart, nothing-to-do trees refused with their reason', () => {
  const adultAt = new Date(day(28)).toISOString();
  const records = new Map([
    [12, record(12, 0)],
    [33, record(33, 0, 0, true)],
    [8, record(8, 200, 100)],
  ]);
  // Tree 7 is not in the case (or was removed at installation).
  expect(designatedTrees([8, 7, 12, 40, 33], [40, 12, 33, 8], records, 'cut', NOW)).toEqual({
    kept: [8, 40],
    unknown: [7],
    refused: [
      { treeIndex: 12, reason: 'tree-growing', adultAt },
      { treeIndex: 33, reason: 'depleted' },
    ],
  });
  // Clearing keeps the stump to remove, never a stump already removed.
  expect(designatedTrees([8, 7, 12, 40, 33], [40, 12, 33, 8], records, 'clear', NOW)).toEqual({
    kept: [8, 12, 40],
    unknown: [7],
    refused: [{ treeIndex: 33, reason: 'depleted' }],
  });
});

it('refuses to cut a growing or rotten tree, and accepts it once adult', () => {
  const cutAt = (stored: TreeRecord, at: number) => designatedTrees([1], [1], byIndex(stored), 'cut', at),
    adult = (days: number) => ({
      kept: [],
      unknown: [],
      refused: [{ treeIndex: 1, reason: 'tree-growing', adultAt: new Date(day(days)).toISOString() }],
    }),
    kept = { kept: [1], unknown: [], refused: [] };
  // Stump, sapling, shrub: the same date is announced all along.
  for (const days of [0, 2, 8, 27]) expect(cutAt(record(1, 0), day(days)), String(days)).toEqual(adult(28));
  expect(cutAt(record(1, 0), day(28))).toEqual(kept);
  expect(cutAt(record(1, 200), day(3) - 1)).toEqual(kept);
  for (const at of [day(3), day(5) - 1])
    expect(cutAt(record(1, 200), at)).toEqual({
      kept: [],
      unknown: [],
      refused: [{ treeIndex: 1, reason: 'tree-rotten' }],
    });
  expect(cutAt(record(1, 200), day(5))).toEqual(adult(33));
  // Held by a removal, it has no date to announce.
  expect(cutAt(tree(1, 0, { hold: 'removal' }), day(30))).toEqual({
    kept: [],
    unknown: [],
    refused: [{ treeIndex: 1, reason: 'tree-growing' }],
  });
  // A trunk whose wood is all reserved is still wood, as before.
  expect(cutAt(record(1, 100, 100), NOW)).toEqual(kept);
  // Clearing takes every stage.
  for (const days of [0, 2, 8, 28])
    expect(designatedTrees([1], [1], byIndex(record(1, 0)), 'clear', day(days))).toEqual(kept);
  expect(designatedTrees([1], [1], byIndex(record(1, 200)), 'clear', day(4))).toEqual(kept);
});

it('adds to a queued case only the trees it does not hold, the whole case absorbing any designation', () => {
  expect(addedTrees([3, 5], [5, 7, 3, 9])).toEqual([7, 9]);
  expect(addedTrees([3, 5], [5])).toEqual([]);
  expect(addedTrees(null, [5])).toEqual([]);
  expect(addedTrees([3], null)).toBeNull();
  expect(mergedTrees([3, 5], [5, 7, 3, 9])).toEqual([3, 5, 7, 9]);
  expect(mergedTrees([3, 5], null)).toBeNull();
  expect(mergedTrees(null, [4])).toBeNull();
});

it('accepts designated trees and per-tree states in the contracts, and old payloads without them', () => {
  const featureId = 'a0000000-0000-4000-8000-000000000001',
    commandId = 'c0000000-0000-4000-8000-000000000003';
  expect(Value.Check(HarvestIntentSchema, { commandId, gardens: [], wood: [featureId], stone: [] })).toBe(true);
  expect(
    Value.Check(HarvestIntentSchema, {
      commandId,
      gardens: [],
      wood: [featureId],
      woodTrees: [{ featureId, treeIndices: [4, 1] }],
      stone: [],
    }),
  ).toBe(true);
  expect(
    Value.Check(HarvestIntentSchema, {
      commandId,
      gardens: [],
      wood: [featureId],
      woodTrees: [{ featureId, treeIndices: [] }],
      stone: [],
    }),
  ).toBe(false);
  const deposit = {
    featureId,
    resourceCode: 'wood',
    cleared: false,
    blocksCell: true,
    cutAmount: 500,
    cellX: 3,
    cellY: 4,
    initialAmount: 1500,
    remainingAmount: 1000,
    reservedAmount: 100,
    availableAmount: 900,
    state: 'available',
    revision: 3,
    updatedAt: '2026-10-29T10:00:00.000Z',
  };
  expect(Value.Check(StoneDepositSchema, deposit)).toBe(true);
  const trees = [
    { treeIndex: 4, remainingAmount: 0, reservedAmount: 0, felledAt: '2026-10-29T09:00:00.000Z', stumpRemoved: false },
    { treeIndex: 1, remainingAmount: 400, reservedAmount: 100, felledAt: deposit.updatedAt, stumpRemoved: false },
  ].map((state) => ({ ...state, workedAt: deposit.updatedAt, generation: 0 }));
  expect(Value.Check(StoneDepositSchema, { ...deposit, trees })).toBe(true);
  for (const hold of ['removal', 'debit'])
    expect(Value.Check(StoneDepositSchema, { ...deposit, trees: [{ ...trees[0]!, hold }] })).toBe(true);
  // A state without its date, or with an unknown hold or field, is refused.
  for (const wrong of [{ workedAt: undefined }, { generation: -1 }, { hold: 'other' }, { stage: 'stump' }])
    expect(Value.Check(StoneDepositSchema, { ...deposit, trees: [{ ...trees[0]!, ...wrong }] })).toBe(false);
  // The record of a tree state is the one the shared rules read.
  expect(treeWood(trees[1], Date.parse(deposit.updatedAt)).state).toBe('felled');
  // The sheet of a case tells whether its trees may be removed, a refusal when a tree is adult.
  expect(
    Value.Check(ExtractionWorksiteSelectionSchema, {
      included: [],
      excluded: [{ featureId, reason: 'tree-growing', treeIndex: 4, adultAt: deposit.updatedAt }],
    }),
  ).toBe(true);
  const refusal = { key: featureId, reason: 'tree-growing', treeIndex: 4, adultAt: deposit.updatedAt };
  expect(Value.Check(HarvestReceiptSchema, { commandId, accepted: [], refused: [refusal] })).toBe(true);
  expect(
    Value.Check(HarvestReceiptSchema, { commandId, accepted: [], refused: [{ ...refusal, adultAt: 'soon' }] }),
  ).toBe(false);
  // A stump removal is a lot without wood: its extraction carries 0.
  expect(
    Value.Check(ExtractionSchema, {
      resourceCode: 'wood',
      cellX: 3,
      cellY: 4,
      id: commandId,
      featureId,
      treeIndex: 4,
      workerCount: 1,
      reservedAmount: 0,
      status: 'in-progress',
      startedAt: deposit.updatedAt,
      completesAt: deposit.updatedAt,
      completedAt: null,
      transportMs: 0,
      path: [],
    }),
  ).toBe(true);
});

// Slice 2e: the wood queue in cut or clear mode, a share per gesture.
const share = (commandId: string | null, mode: 'cut' | 'clear', treeIndices: number[] | null): QueueDesignation => ({
  commandId,
  mode,
  treeIndices,
});

it('derives a queued case from its shares: trees in order, clearing including cutting', () => {
  expect(designatedQueue([share('a', 'cut', [2, 0]), share('b', 'clear', [1, 2])], [0, 1, 2, 3])).toEqual({
    treeIndices: [2, 0, 1],
    clearTreeIndices: [1, 2],
  });
  // A share of the whole case makes every tree queued; clearing it whole clears them all.
  expect(designatedQueue([share('a', 'cut', [2]), share('b', 'clear', null)], [0, 1, 2])).toEqual({
    treeIndices: null,
    clearTreeIndices: [0, 1, 2],
  });
  // A target queued before shares were recorded is one share without gesture.
  expect(targetDesignations({ designations: null, treeIndices: [3], clearTreeIndices: null })).toEqual([
    share(null, 'cut', [3]),
  ]);
  expect(targetDesignations({ treeIndices: null, clearTreeIndices: [1] })).toEqual([
    share(null, 'cut', null),
    share(null, 'clear', [1]),
  ]);
  // Its worksite clearing, all of its trees are to clear; nothing dates it nor gives it the former right.
  expect(targetDesignations({ designations: null, treeIndices: [3], clearTreeIndices: null }, 'clear')).toEqual([
    share(null, 'clear', [3]),
  ]);
  expect(targetDesignations({ treeIndices: null }, 'clear')).toEqual([share(null, 'clear', null)]);
  expect(targetDesignations({ treeIndices: [3] }, 'cut')).toEqual([share(null, 'cut', [3])]);
  // Its own record wins, whatever the worksite.
  const own: QueueDesignation = { ...share('a', 'cut', [3]), at: WORKED, legacy: true };
  expect(targetDesignations({ designations: [own], treeIndices: [3] }, 'clear')).toEqual([own]);
});

it('adds to a queued case what is not there yet: a clearing takes a cut tree further, a cut adds nothing to a clearing', () => {
  const queue = { treeIndices: [2, 0], clearTreeIndices: [0] };
  expect(queueContribution(queue, 'cut', [0, 2, 5], [])).toEqual([5]);
  expect(queueContribution(queue, 'cut', [0], [])).toEqual([]);
  expect(queueContribution(queue, 'clear', [0, 2], [])).toEqual([2]);
  // Clearing the whole case: the trees not cleared yet, or the whole case when none is.
  expect(queueContribution(queue, 'clear', null, [0, 1, 2])).toEqual([1, 2]);
  expect(queueContribution({ treeIndices: [2], clearTreeIndices: null }, 'clear', null, [0, 1, 2])).toBeNull();
  expect(queueContribution({ treeIndices: null, clearTreeIndices: null }, 'cut', [1], [])).toEqual([]);
  // Cutting the whole case: all of it while it holds wood not queued yet, else nothing.
  expect(queueContribution({ treeIndices: [2], clearTreeIndices: null }, 'cut', null, [0, 1, 2])).toBeNull();
  expect(queueContribution({ treeIndices: [2, 0], clearTreeIndices: null }, 'cut', null, [0, 2])).toEqual([]);
  expect(queueContribution({ treeIndices: null, clearTreeIndices: null }, 'cut', null, [0, 1, 2])).toEqual([]);
});

it('adds nothing to a case queued whole that a stump turned into a list, until that tree is adult again', () => {
  const all = [0, 1, 2],
    records = byIndex(record(1, 0)),
    whole = (commandId: string, at: number): QueueDesignation => {
      const seen = seenTrees(null, all, records, at);
      return {
        ...share(commandId, 'cut', null),
        at: new Date(at).toISOString(),
        whole: true,
        ...(seen ? { seen } : {}),
      };
    },
    contribution = (shares: readonly QueueDesignation[], at: number) =>
      queueContribution(designatedQueue(shares, all), 'cut', null, designatedTrees(all, all, records, 'cut', at).kept);
  const queued = planQueue([whole('a', day(1))], all, records, day(1)).designations;
  expect(queued.map((entry) => entry.treeIndices)).toEqual([[0, 2]]);
  expect(contribution(queued, day(1))).toEqual([]);
  expect(contribution(queued, day(28) - 1)).toEqual([]);
  // Regrown, tree 1 is worth a new gesture: one more share, then nothing again.
  expect(contribution(queued, day(28))).toBeNull();
  const extended = planQueue([...queued, whole('b', day(28))], all, records, day(28)).designations;
  expect(extended).toHaveLength(2);
  expect(contribution(extended, day(28))).toEqual([]);
});

it('withdraws a gesture from a case: all of its trees leave, the other shares stay', () => {
  const shares = [share(null, 'cut', [4]), share('a', 'cut', [2, 0]), share('b', 'clear', [0, 1])];
  // A tree under way leaves too: only its lot is delivered (Tristan, 29 October).
  expect(withdrawGesture(shares, 'b')).toEqual({
    designations: [share(null, 'cut', [4]), share('a', 'cut', [2, 0])],
    found: true,
  });
  expect(withdrawGesture(shares, 'a')).toEqual({
    designations: [share(null, 'cut', [4]), share('b', 'clear', [0, 1])],
    found: true,
  });
  // A share of the whole case leaves whole.
  expect(withdrawGesture([share('c', 'cut', null)], 'c')).toEqual({ designations: [], found: true });
  // Another gesture, or none recorded: nothing changes.
  expect(withdrawGesture(shares, 'z').found).toBe(false);
  expect(withdrawGesture(shares, 'z').designations).toEqual(shares);
});

it('accepts a clearing intent and checks the receipt of a cancellation', () => {
  const commandId = '00000000-0000-4000-8000-000000000001',
    featureId = '00000000-0000-4000-8000-000000000002';
  expect(
    Value.Check(HarvestIntentSchema, { commandId, gardens: [], wood: [featureId], woodMode: 'clear', stone: [] }),
  ).toBe(true);
  expect(
    Value.Check(HarvestIntentSchema, { commandId, gardens: [], wood: [featureId], woodMode: 'burn', stone: [] }),
  ).toBe(false);
  expect(
    Value.Check(HarvestCancelReceiptSchema, {
      commandId,
      trees: [
        { featureId, treeIndex: 0, outcome: 'removed' },
        { featureId, treeIndex: 1, outcome: 'in-progress' },
        { featureId, treeIndex: 2, outcome: 'queued', mode: 'cut' },
        { featureId, treeIndex: 3, outcome: 'not-queued' },
      ],
    }),
  ).toBe(true);
  expect(Value.Check(HarvestCancelReceiptSchema, { commandId, beforeQueue: true, trees: [] })).toBe(true);
  expect(
    Value.Check(HarvestCancelReceiptSchema, { commandId, trees: [{ featureId, treeIndex: 0, outcome: 'gone' }] }),
  ).toBe(false);
});

// Regrowth in place (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md).
it('ages an exhausted tree from stump to adult without any write, each deadline inclusive', () => {
  expect([TRUNK_ROT_MS, TRUNK_GONE_MS, SAPLING_AGE_MS, SHRUB_AGE_MS, ADULT_AGE_MS].map((ms) => ms / DAY)).toEqual([
    3, 5, 2, 8, 28,
  ]);
  const stored = tree(3, 0, { generation: 4 }),
    grown = { exhaustedAt: day(0), adultAt: day(28), rotsAt: null, remaining: 0, available: 0, trunk: 0 };
  const cases: Array<[number, object]> = [
    [day(0), { ...grown, state: 'stump', shownGeneration: 4, nextAt: day(2) }],
    [day(1), { ...grown, state: 'stump', shownGeneration: 4, nextAt: day(2) }],
    [day(2) - 1, { ...grown, state: 'stump', shownGeneration: 4, nextAt: day(2) }],
    [day(2), { ...grown, state: 'sapling', shownGeneration: 5, nextAt: day(8) }],
    [day(2) + 1, { ...grown, state: 'sapling', shownGeneration: 5, nextAt: day(8) }],
    [day(8) - 1, { ...grown, state: 'sapling', shownGeneration: 5, nextAt: day(8) }],
    [day(8), { ...grown, state: 'shrub', shownGeneration: 5, nextAt: day(28) }],
    [day(8) + 1, { ...grown, state: 'shrub', shownGeneration: 5, nextAt: day(28) }],
    [day(28) - 1, { ...grown, state: 'shrub', shownGeneration: 5, nextAt: day(28), regrown: false }],
  ];
  for (const [at, expected] of cases)
    expect(treeWood(stored, at), new Date(at).toISOString()).toMatchObject({ regrown: false, ...expected });
  for (const at of [day(28), day(28) + 1, day(900)])
    expect(treeWood(stored, at)).toEqual({
      state: 'standing',
      remaining: 500,
      reserved: 0,
      available: 500,
      trunk: 0,
      regrown: true,
      shownGeneration: 5,
      exhaustedAt: null,
      rotsAt: null,
      adultAt: null,
      nextAt: null,
    });
});

it('rots an abandoned trunk, loses its wood, then ages it from the end of the rot', () => {
  const stored = record(3, 350);
  const cases: Array<[number, object]> = [
    [day(2), { state: 'felled', remaining: 350, available: 350, rotsAt: day(3), nextAt: day(3), exhaustedAt: null }],
    [day(3) - 1, { state: 'felled', remaining: 350, available: 350, rotsAt: day(3), nextAt: day(3), adultAt: null }],
    [day(3), { state: 'rotten', remaining: 0, available: 0, rotsAt: null, nextAt: day(5), shownGeneration: 0 }],
    [day(3) + 1, { state: 'rotten', exhaustedAt: day(5), adultAt: day(33), nextAt: day(5) }],
    [day(5) - 1, { state: 'rotten', exhaustedAt: day(5), adultAt: day(33), nextAt: day(5) }],
    [day(5), { state: 'stump', exhaustedAt: day(5), adultAt: day(33), nextAt: day(7), shownGeneration: 0 }],
    [day(7) - 1, { state: 'stump', nextAt: day(7) }],
    [day(7), { state: 'sapling', nextAt: day(13), shownGeneration: 1 }],
    [day(13) - 1, { state: 'sapling', nextAt: day(13) }],
    [day(13), { state: 'shrub', nextAt: day(33) }],
    [day(33) - 1, { state: 'shrub', remaining: 0, nextAt: day(33) }],
    [day(33), { state: 'standing', remaining: 500, available: 500, regrown: true, shownGeneration: 1, nextAt: null }],
  ];
  // The rest stays stored, whatever the stage: only a write can take it off.
  for (const [at, expected] of cases)
    expect(treeWood(stored, at), new Date(at).toISOString()).toMatchObject({ trunk: 350, ...expected });
});

it('keeps a trunk from rotting while a lot is under way, even all of its wood', () => {
  for (const days of [0, 3, 5, 40]) {
    expect(treeWood(record(3, 350, 100), day(days))).toMatchObject({
      state: 'felled',
      remaining: 350,
      reserved: 100,
      available: 250,
      rotsAt: null,
      nextAt: null,
    });
    expect(treeWood(record(3, 100, 100), day(days))).toMatchObject({ state: 'felled', remaining: 100, available: 0 });
  }
});

it('keeps a held tree a shrub, without wood nor date, until the lot holding it is debited', () => {
  for (const hold of ['removal', 'debit'] as const) {
    const stored = tree(3, 0, { hold });
    // Its first stages come as usual.
    expect(treeWood(stored, day(1))).toMatchObject({ state: 'stump', adultAt: null, nextAt: day(2) });
    expect(treeWood(stored, day(2))).toMatchObject({ state: 'sapling', adultAt: null, nextAt: day(8) });
    for (const days of [8, 28, 90])
      expect(treeWood(stored, day(days))).toMatchObject({
        state: 'shrub',
        remaining: 0,
        available: 0,
        regrown: false,
        adultAt: null,
        nextAt: null,
      });
    expect(treeCrop(stored, day(28))).toBe(0);
  }
  // A due lot of another village does not protect the trunk: it dates it.
  expect(treeWood(tree(3, 200, { hold: 'debit' }), day(3) - 1).state).toBe('felled');
  expect(treeWood(tree(3, 200, { hold: 'debit' }), day(3)).state).toBe('rotten');
  expect(treeWood(tree(3, 200, { hold: 'debit' }), day(33)).state).toBe('shrub');
});

it('reads a date still to come as a stump, or as a trunk', () => {
  expect(treeWood(record(3, 0), day(-1))).toMatchObject({ state: 'stump', remaining: 0, nextAt: day(2) });
  expect(treeWood(record(3, 200), day(-1))).toMatchObject({ state: 'felled', remaining: 200, rotsAt: day(3) });
});

it('moves the crop of a tree when it is adult again, not at its first lot', () => {
  expect(treeCrop(undefined, NOW)).toBe(0);
  expect(treeCrop(record(3, 200), NOW)).toBe(0);
  const stump = tree(3, 0, { generation: 2 });
  // Drawn as the next generation from the sapling on, its crop is still the last one cut.
  for (const days of [0, 2, 8, 28 - 1e-6]) expect(treeCrop(stump, day(days)), String(days)).toBe(2);
  expect(treeCrop(stump, day(28))).toBe(3);
  // The first lot writes the generation the adult already showed.
  const cutAgain = tree(3, 500, { generation: 3, reservedAmount: 100, workedAt: new Date(day(28)).toISOString() });
  expect(treeCrop(cutAgain, day(28))).toBe(3);
  expect(treeWood(cutAgain, day(28)).shownGeneration).toBe(treeWood(stump, day(28)).shownGeneration);
  // A rotten trunk keeps its crop until it is adult again.
  expect(treeCrop(record(3, 200), day(4))).toBe(0);
  expect(treeCrop(record(3, 200), day(33))).toBe(1);
});

it('derives the wood of a case from its trees, over two generations', () => {
  const total = (trees: TreeRecord[], at: number) => caseWood({ initialAmount: 1500, trees }, at);
  expect(caseWood({ initialAmount: 1500 }, NOW)).toEqual({ remaining: 1500, reserved: 0, available: 1500 });
  expect(total([record(0, 400, 100), record(1, 0)], NOW)).toEqual({ remaining: 900, reserved: 100, available: 800 });
  // Exhausted, then regrown whole.
  const stumps = [record(0, 0), record(1, 0), record(2, 0)];
  expect(total(stumps, day(28) - 1)).toEqual({ remaining: 0, reserved: 0, available: 0 });
  expect(total(stumps, day(28))).toEqual({ remaining: 1500, reserved: 0, available: 1500 });
  // Second generation: a first lot under way, a tree exhausted again, one not touched yet.
  const again = { generation: 1, workedAt: new Date(day(28)).toISOString() },
    second = [tree(0, 500, { ...again, reservedAmount: 100 }), tree(1, 0, again), record(2, 0)];
  expect(total(second, day(29))).toEqual({ remaining: 1000, reserved: 100, available: 900 });
  expect(
    total(
      [0, 1, 2].map((index) => tree(index, 0, again)),
      day(56) - 1,
    ).remaining,
  ).toBe(0);
  expect(
    total(
      [0, 1, 2].map((index) => tree(index, 0, again)),
      day(56),
    ).remaining,
  ).toBe(1500);
  // The wood of a rotten trunk leaves the case at once; a tree removed never comes back.
  expect(total([record(0, 350)], day(3) - 1).remaining).toBe(1350);
  expect(total([record(0, 350)], day(3)).remaining).toBe(1000);
  expect(total([record(0, 350)], day(33)).remaining).toBe(1500);
  expect(total([record(0, 0, 0, true)], day(60)).remaining).toBe(1000);
  expect(caseWood({ initialAmount: 1500, cleared: true, trees: stumps }, day(28))).toEqual({
    remaining: 0,
    reserved: 0,
    available: 0,
  });
  // A broken total shows.
  expect(caseWood({ initialAmount: 500, trees: [record(0, 0), record(1, 0)] }, NOW).remaining).toBe(-500);
});

it('gives the next deadline of a case, over all of its touched trees', () => {
  expect(nextCaseDeadline(undefined, NOW)).toBeNull();
  expect(nextCaseDeadline([], NOW)).toBeNull();
  const trees = [record(0, 0), record(1, 200), record(2, 300, 100), record(3, 0, 0, true)];
  const deadlines: number[] = [];
  for (let at: number | null = NOW; (at = nextCaseDeadline(trees, at)) !== null; ) deadlines.push(at);
  expect(deadlines).toEqual([2, 3, 5, 7, 8, 13, 28, 33].map(day));
});

it('records what a gesture found: only the trees that did not bear their first crop', () => {
  const records = byIndex(
    record(1, 0),
    record(2, 300),
    tree(3, 0, { workedAt: new Date(day(-28)).toISOString() }),
    tree(4, 200, { generation: 2 }),
  );
  expect(seenTrees([0, 2], [0, 1, 2, 3, 4], records, NOW)).toBeUndefined();
  expect(seenTrees([], [0, 1], records, NOW)).toBeUndefined();
  expect(seenTrees([4, 1, 0, 1], [0, 1, 2, 3, 4], records, NOW)).toEqual([
    { treeIndex: 4, crop: 2, wood: true },
    { treeIndex: 1, crop: 0, wood: false },
  ]);
  // The whole case: its stumps, its rotten trunks and its regrown trees.
  expect(seenTrees(null, [0, 1, 2, 3, 4], records, NOW)).toEqual([
    { treeIndex: 1, crop: 0, wood: false },
    { treeIndex: 3, crop: 1, wood: true },
    { treeIndex: 4, crop: 2, wood: true },
  ]);
  expect(seenTrees([2], [2], records, day(3))).toEqual([{ treeIndex: 2, crop: 0, wood: false }]);
});

const dated = (
  commandId: string | null,
  mode: 'cut' | 'clear',
  treeIndices: number[] | null,
  more: Partial<QueueDesignation> = {},
): QueueDesignation => ({ ...share(commandId, mode, treeIndices), at: WORKED, ...more });
const nothing = { changed: false, dropped: [], cut: [], remove: [], legacy: [] };
const onTree1 = (queued: QueueDesignation, stored: TreeRecord | undefined, at: number) =>
  planQueue([queued], [1], stored ? byIndex(stored) : new Map(), at);

it('plans a queued cut against the crop its gesture found', () => {
  const cut = dated('a', 'cut', [1]),
    kept = { ...nothing, designations: [cut] },
    left = { ...nothing, designations: [], changed: true };
  // Same crop, with wood: untouched, or a trunk, even one whose wood is reserved.
  for (const stored of [undefined, record(1, 200), record(1, 200, 200)])
    expect(onTree1(cut, stored, NOW)).toEqual({ ...kept, cut: [1] });
  // Exhausted since: done, it stays listed until it is adult again, then leaves without a word.
  for (const days of [0, 2, 8, 28 - 1e-6]) expect(onTree1(cut, record(1, 0), day(days)), String(days)).toEqual(kept);
  expect(onTree1(cut, record(1, 0), day(28))).toEqual(left);
  // Another village has cut the next crop already.
  expect(onTree1(cut, tree(1, 300, { generation: 1 }), NOW)).toEqual(left);
  expect(onTree1(cut, tree(1, 0, { generation: 1 }), NOW)).toEqual(left);
  // Rotten, or aged with the lost rest still stored, adult again included: dropped.
  const rotted = { ...left, dropped: [{ treeIndex: 1, mode: 'cut', commandId: 'a', reason: 'rotted' }] };
  expect(onTree1(cut, record(1, 200), day(3) - 1)).toEqual({ ...kept, cut: [1] });
  for (const days of [3, 5, 7, 13, 33]) expect(onTree1(cut, record(1, 200), day(days)), String(days)).toEqual(rotted);
  // Removed: done.
  expect(onTree1(cut, record(1, 0, 0, true), day(40))).toEqual(kept);
});

it('never takes in a queued cut a tree without wood at its gesture, at any stage', () => {
  const cut = dated('a', 'cut', [1], { seen: [{ treeIndex: 1, crop: 0, wood: false }] });
  for (const days of [0, 2, 8, 28])
    expect(onTree1(cut, record(1, 0), day(days))).toEqual({ ...nothing, designations: [], changed: true });
  // A later crop seen with wood is the one to cut.
  const later = dated('a', 'cut', [1], { seen: [{ treeIndex: 1, crop: 1, wood: true }] });
  expect(onTree1(later, record(1, 0), day(28)).cut).toEqual([1]);
  expect(onTree1(later, tree(1, 300, { generation: 1 }), NOW).cut).toEqual([1]);
  expect(onTree1(later, tree(1, 0, { generation: 1 }), NOW)).toEqual({ ...nothing, designations: [later] });
  expect(onTree1(later, tree(1, 0, { generation: 1 }), day(28)).designations).toEqual([]);
  // Its rot is told; the rest of the crop before it is not its own.
  expect(onTree1(later, tree(1, 200, { generation: 1 }), day(3)).dropped).toHaveLength(1);
  expect(onTree1(later, record(1, 200), day(33))).toMatchObject({ dropped: [], cut: [1] });
  expect(onTree1(later, record(1, 200), day(32))).toEqual({ ...nothing, designations: [later] });
});

it('plans a queued clearing of a tree with wood to its end: cut, then removed', () => {
  const clear = dated('a', 'clear', [1]),
    kept = { ...nothing, designations: [clear] };
  for (const stored of [undefined, record(1, 200), record(1, 200, 200)])
    expect(onTree1(clear, stored, NOW)).toEqual({ ...kept, cut: [1], remove: [1] });
  // Exhausted or rotten: only removed. Adult again before that: cut again.
  for (const days of [0, 2, 8]) expect(onTree1(clear, record(1, 0), day(days))).toEqual({ ...kept, remove: [1] });
  for (const days of [3, 5, 7]) expect(onTree1(clear, record(1, 200), day(days))).toEqual({ ...kept, remove: [1] });
  expect(onTree1(clear, record(1, 0), day(28))).toEqual({ ...kept, cut: [1], remove: [1] });
  expect(onTree1(clear, record(1, 0, 0, true), day(28))).toEqual(kept);
  // Its own removal under way holds the tree: still to remove, never to cut.
  expect(onTree1(clear, tree(1, 0, { hold: 'removal' }), day(30))).toEqual({ ...kept, remove: [1] });
});

it('drops a queued removal once the tree is adult, and leaves the tree', () => {
  const clear = dated('a', 'clear', [1], { seen: [{ treeIndex: 1, crop: 0, wood: false }] }),
    kept = { ...nothing, designations: [clear] },
    grown = {
      ...nothing,
      designations: [],
      changed: true,
      dropped: [{ treeIndex: 1, mode: 'clear', commandId: 'a', reason: 'grown' }],
    };
  for (const days of [0, 2, 8, 28 - 1e-6])
    expect(onTree1(clear, record(1, 0), day(days)), String(days)).toEqual({ ...kept, remove: [1] });
  expect(onTree1(clear, record(1, 0), day(28))).toEqual(grown);
  // Cut again by another village, a stump of the next crop included.
  expect(onTree1(clear, tree(1, 300, { generation: 1 }), NOW)).toEqual(grown);
  expect(onTree1(clear, tree(1, 0, { generation: 1 }), NOW)).toEqual(grown);
  // Under removal past its date, it does not grow.
  expect(onTree1(clear, tree(1, 0, { hold: 'removal' }), day(28))).toEqual({ ...kept, remove: [1] });
  expect(onTree1(clear, record(1, 0, 0, true), day(28))).toEqual(kept);
});

it('clears a whole case to its end, stumps found at the gesture included', () => {
  const seen = [{ treeIndex: 1, crop: 0, wood: false }],
    records = byIndex(record(1, 0));
  for (const clear of [dated('a', 'clear', null, { seen }), dated('a', 'clear', [0, 1], { seen, whole: true })]) {
    expect(planQueue([clear], [0, 1], records, NOW)).toEqual({
      ...nothing,
      designations: [clear],
      cut: [0],
      remove: [0, 1],
    });
    expect(planQueue([clear], [0, 1], records, day(28))).toMatchObject({ changed: false, cut: [0, 1], remove: [0, 1] });
  }
});

it('does not take the next crop of a tree to clear that the village may not remove', () => {
  const clear = dated('a', 'clear', [1]),
    kept = { ...nothing, designations: [clear] },
    barred = (queued: QueueDesignation, stored: TreeRecord | undefined, at: number, trees = [1]) =>
      planQueue([queued], [1], stored ? byIndex(stored) : new Map(), at, new Set(trees));
  // Its wood is cut and its stump waits for a right, until it is adult again.
  expect(barred(clear, undefined, NOW)).toEqual({ ...kept, cut: [1], remove: [1] });
  for (const days of [0, 2, 8, 28 - 1e-6])
    expect(barred(clear, record(1, 0), day(days)), String(days)).toEqual({ ...kept, remove: [1] });
  const left = { ...nothing, designations: [], changed: true };
  expect(barred(clear, record(1, 0), day(28))).toEqual(left);
  expect(barred({ ...clear, whole: true }, record(1, 0), day(28))).toEqual(left);
  // With the right, it is cut again, then removed.
  expect(barred(clear, record(1, 0), day(28), [])).toEqual({ ...kept, cut: [1], remove: [1] });
  // A young tree become adult is told, right or not.
  const young = dated('a', 'clear', [1], { seen: [{ treeIndex: 1, crop: 0, wood: false }] });
  expect(barred(young, record(1, 0), day(28)).dropped).toMatchObject([{ treeIndex: 1, reason: 'grown' }]);
});

it('lists the trees of a whole cut once one of them leaves it, and then stays as it is', () => {
  const records = byIndex(record(1, 0), record(2, 200), record(3, 0, 0, true)),
    all = [3, 2, 1, 0],
    cut = dated('a', 'cut', null, {
      whole: true,
      seen: [
        { treeIndex: 1, crop: 0, wood: false },
        { treeIndex: 3, crop: 0, wood: false },
      ],
    });
  const plan = planQueue([cut], all, records, NOW);
  expect(plan).toEqual({
    ...nothing,
    changed: true,
    designations: [dated('a', 'cut', [3, 2, 0], { whole: true, seen: [{ treeIndex: 3, crop: 0, wood: false }] })],
    cut: [2, 0],
  });
  // Planned again, nothing leaves nor is dropped twice.
  expect(planQueue(plan.designations, all, records, NOW)).toEqual({ ...plan, changed: false });
  // The share given is left as it is.
  expect(cut.treeIndices).toBeNull();
  expect(cut.seen).toHaveLength(2);
  // A whole cut with nothing to leave out keeps naming no tree.
  const plain = dated('a', 'cut', null, { whole: true });
  expect(planQueue([plain], all, new Map(), NOW)).toEqual({ ...nothing, designations: [plain], cut: all });
  // A whole cut of a case without any tree asks nothing.
  expect(planQueue([plain], [], new Map(), NOW)).toEqual({ ...nothing, designations: [plain] });
});

it('reads a share without date as one on first crops, without the former right', () => {
  const cut = share('a', 'cut', [1]),
    clear = share(null, 'clear', [1]);
  expect(onTree1(cut, undefined, NOW)).toEqual({ ...nothing, designations: [cut], cut: [1] });
  expect(onTree1(cut, record(1, 0), NOW)).toEqual({ ...nothing, designations: [cut] });
  expect(onTree1(cut, record(1, 0), day(28))).toEqual({ ...nothing, designations: [], changed: true });
  // A stump it names is removed; adult again, the tree is cut, then removed.
  expect(onTree1(clear, record(1, 0), NOW)).toEqual({ ...nothing, designations: [clear], remove: [1] });
  expect(onTree1(clear, record(1, 0), day(28))).toEqual({ ...nothing, designations: [clear], cut: [1], remove: [1] });
  expect(onTree1({ ...clear, legacy: true }, record(1, 0), NOW).legacy).toEqual([]);
});

it('keeps the former right to the trees a legacy clearing removes', () => {
  const shares = [
    dated(null, 'cut', [0, 1], { legacy: true }),
    dated(null, 'clear', [1, 2], { legacy: true }),
    dated('b', 'clear', [2, 3]),
  ];
  expect(planQueue(shares, [0, 1, 2, 3], byIndex(record(2, 0)), NOW)).toEqual({
    ...nothing,
    designations: shares,
    cut: [0, 1, 3],
    remove: [1, 2, 3],
    legacy: [1, 2],
  });
});

it('settles a tree named by two shares: one that asks for it is enough, each one that drops it says so', () => {
  const cut = dated('a', 'cut', [1, 0]),
    clear = dated('b', 'clear', [1]);
  // With wood: cut once, then removed.
  expect(planQueue([cut, clear], [0, 1], new Map(), NOW)).toEqual({
    ...nothing,
    designations: [cut, clear],
    cut: [1, 0],
    remove: [1],
  });
  // Rotten: the cut is dropped, the clearing removes what is left.
  expect(planQueue([cut, clear], [0, 1], byIndex(record(1, 200)), day(3))).toEqual({
    ...nothing,
    designations: [dated('a', 'cut', [0]), clear],
    changed: true,
    dropped: [{ treeIndex: 1, mode: 'cut', commandId: 'a', reason: 'rotted' }],
    cut: [0],
    remove: [1],
  });
  // Adult again: the removal of the stump is dropped, the later cut takes the new crop.
  const removal = dated('a', 'clear', [1], { seen: [{ treeIndex: 1, crop: 0, wood: false }] }),
    later = dated('b', 'cut', [1], { seen: [{ treeIndex: 1, crop: 1, wood: true }] });
  expect(planQueue([removal, later], [0, 1], byIndex(record(1, 0)), day(28))).toEqual({
    ...nothing,
    designations: [later],
    changed: true,
    dropped: [{ treeIndex: 1, mode: 'clear', commandId: 'a', reason: 'grown' }],
    cut: [1],
  });
  // Two cuts of a rotten trunk: both gestures are told, and no share is left.
  const plan = planQueue([cut, dated('c', 'cut', [1])], [1], byIndex(record(1, 200)), day(3));
  expect(plan.dropped.map((drop) => drop.commandId)).toEqual(['a', 'c']);
  // Tree 0 is no longer in the case: it asks nothing, and stays listed.
  expect(plan.designations).toEqual([dated('a', 'cut', [0])]);
  expect(plan.cut).toEqual([]);
});

it('plans the trees in the order of the queue', () => {
  const records = byIndex(record(2, 0));
  expect(
    planQueue([dated('a', 'cut', [3, 0]), dated('b', 'clear', [2, 0, 1])], [0, 1, 2, 3], records, NOW),
  ).toMatchObject({ cut: [3, 0, 1], remove: [0, 2, 1] });
  // A share of the whole case takes the order of the case, as before.
  expect(planQueue([dated('a', 'cut', [3]), dated('b', 'cut', null)], [0, 1, 3], new Map(), NOW).cut).toEqual([
    0, 1, 3,
  ]);
});

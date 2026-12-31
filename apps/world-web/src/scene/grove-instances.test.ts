import { expect, it } from 'vitest';
import {
  ADULT_AGE_MS,
  SAPLING_AGE_MS,
  SHRUB_AGE_MS,
  TRUNK_GONE_MS,
  TRUNK_ROT_MS,
  type NaturalFeature,
  type WoodlandTreeState,
} from '@arbestra/contracts';
import { CLEAR_TINT, GroveInstances, type TreeLook } from './grove-instances';
import { groveExtras, groveSlots as slotsAt, trunkTop, type GroveSlot } from './grove-trees';

const felled = '2026-10-29T10:00:00.000Z';
/** An hour after the last lot: nothing has aged yet. */
const NOW = Date.parse(felled) + 3_600_000;
const groveSlots = (feature: NaturalFeature, at = NOW) => slotsAt(feature, at);
const state = (treeIndex: number, remainingAmount: number, stumpRemoved = false): WoodlandTreeState => ({
  treeIndex,
  remainingAmount,
  reservedAmount: 0,
  felledAt: felled,
  stumpRemoved,
  workedAt: felled,
  generation: 0,
});
const grove = (trees: WoodlandTreeState[] = []): NaturalFeature => ({
  id: 'grove',
  type: 'woodland',
  cellX: 10,
  cellY: 20,
  variantSeed: 7,
  rc1: {
    trees: [
      { x: 10.1, y: 20.2, elevation: 1, size: 1, crown: 1, index: 40 },
      { x: 10.4, y: 19.9, elevation: 1, size: 1, crown: 1, index: 41 },
      { x: 9.8, y: 20.3, elevation: 1, size: 1, crown: 1, index: 45 },
    ],
    rocks: [],
  },
  deposit: {
    featureId: 'grove',
    resourceCode: 'wood',
    cellX: 10,
    cellY: 20,
    initialAmount: 1500,
    remainingAmount: 1500,
    reservedAmount: 0,
    availableAmount: 1500,
    state: 'available',
    revision: 1,
    updatedAt: felled,
    ...(trees.length ? { trees } : {}),
  },
});
const place = (slot: GroveSlot) => ({ x: slot.index * 2, y: 1, z: 0, yaw: 0.3 });
const plain: TreeLook = { masked: false, tint: false };
/** Whether an instance draws anything: a hidden one is scaled to nothing. */
const shown = (instances: GroveInstances, piece: string, i: number) => {
  const m = instances.pieces.get(piece as never)!.matrices;
  return Math.hypot(m[i * 16]!, m[i * 16 + 1]!, m[i * 16 + 2]!) > 1e-6;
};
const refsOf = (instances: GroveInstances, slot: GroveSlot) =>
  [`${slot.variant}-fut`, `${slot.variant}-feuillage`, slot.stumpPiece].map((piece) => ({
    piece,
    i: instances.pieces.get(piece as never)!.slots.indexOf(slot.index),
  }));

it('gives each tree its trunk, foliage and stump, and names its server tree for picking', () => {
  const slots = groveSlots(grove()),
    instances = new GroveInstances(slots, place);
  expect(slots.map((s) => s.treeIndex)).toEqual([40, 41, 45]);
  instances.apply(() => plain);
  expect(instances.writes).toBe(3);
  for (const slot of slots) {
    const [fut, foliage, stump] = refsOf(instances, slot);
    expect([shown(instances, fut!.piece, fut!.i), shown(instances, foliage!.piece, foliage!.i)]).toEqual([true, true]);
    expect(shown(instances, stump!.piece, stump!.i)).toBe(false);
    expect(instances.pieces.get(fut!.piece as never)!.trees[fut!.i]).toBe(slot.treeIndex);
  }
  // Every instance is accounted for: three per tree.
  expect([...instances.pieces.values()].reduce((n, p) => n + p.slots.length, 0)).toBe(9);
  // No stump shows in an untouched grove: its stump pieces cost no draw call.
  for (const [piece, data] of instances.pieces) expect(data.shown > 0).toBe(!piece.startsWith('souche'));
});

it('rewrites only the tree whose state changed, from felled to its last trunk, its stump and its removal', () => {
  const instances = new GroveInstances(groveSlots(grove()), place);
  instances.apply(() => plain);
  // Nothing changed: no write at all.
  expect(instances.apply(() => plain, groveSlots(grove()))).toEqual([]);
  expect(instances.writes).toBe(3);
  const steps: Array<[WoodlandTreeState, [boolean, boolean, boolean]]> = [
    [state(41, 400), [true, false, true]], // Felled: trunk on the ground, stump, no foliage.
    [state(41, 100), [true, false, true]],
    [state(41, 0), [false, false, true]], // A stump only.
    [state(41, 0, true), [false, false, false]], // Removed: nothing left.
  ];
  let lying = Infinity;
  for (const [tree, expected] of steps) {
    const slots = groveSlots(grove([tree])),
      touched = instances.apply(() => plain, slots);
    // One tree, its three instances: O(changed trees), never the grove.
    expect(touched).toHaveLength(3);
    const [fut, foliage, stump] = refsOf(instances, slots[1]!);
    expect([
      shown(instances, fut!.piece, fut!.i),
      shown(instances, foliage!.piece, foliage!.i),
      shown(instances, stump!.piece, stump!.i),
    ]).toEqual(expected);
    if (tree.remainingAmount > 0) {
      // The trunk lying on the ground shortens with its wood.
      const m = instances.pieces.get(fut!.piece as never)!.matrices,
        length = Math.hypot(m[fut!.i * 16 + 4]!, m[fut!.i * 16 + 5]!, m[fut!.i * 16 + 6]!);
      expect(length).toBeLessThan(lying);
      expect(Math.abs(m[fut!.i * 16 + 5]!)).toBeLessThan(1e-6); // On its side, not upright.
      lying = length;
    }
  }
  expect(instances.writes).toBe(3 + steps.length);
  // Everything of tree 41 is hidden again: its stump piece counts no instance shown.
  const stump = instances.pieces.get(groveSlots(grove())[1]!.stumpPiece)!;
  expect(stump.shown).toBe(0);
});

it('tints the trees queued for clearing and hides the one a worksite fells, writing only those', () => {
  const slots = groveSlots(grove([state(45, 0)])),
    instances = new GroveInstances(slots, place);
  instances.apply(() => plain);
  const tinted = instances.apply((slot) => ({ masked: false, tint: slot.treeIndex === 45 }));
  expect(tinted).toHaveLength(3);
  for (const ref of refsOf(instances, slots[2]!))
    expect([...instances.pieces.get(ref.piece as never)!.colours.slice(ref.i * 4, ref.i * 4 + 4)]).toEqual(
      CLEAR_TINT.map((v) => Math.fround(v)),
    );
  for (const ref of refsOf(instances, slots[0]!))
    expect([...instances.pieces.get(ref.piece as never)!.colours.slice(ref.i * 4, ref.i * 4 + 4)]).toEqual([
      1, 1, 1, 1,
    ]);
  // The tree a worksite fells is drawn by the worksite: hidden in the grove, its stump left to the server state.
  expect(instances.apply((slot) => ({ masked: slot.index === 0, tint: slot.treeIndex === 45 }))).toHaveLength(3);
  const [fut, foliage] = refsOf(instances, slots[0]!);
  expect([shown(instances, fut!.piece, fut!.i), shown(instances, foliage!.piece, foliage!.i)]).toEqual([false, false]);
});

/** Direction and length an instance gives to one of its axes. */
const axis = (instances: GroveInstances, piece: string, i: number, k: 0 | 1 | 2) =>
  [...instances.pieces.get(piece as never)!.matrices.slice(i * 16 + k * 4, i * 16 + k * 4 + 3)] as [
    number,
    number,
    number,
  ];

it('shows a single stage at a time: puddle and stump, stump, sapling, shrub, then the whole tree', () => {
  const at = (ms: number) => Date.parse(felled) + ms,
    feature = grove([state(41, 300)]),
    pieces = ['fut', 'feuillage', 'souche', 'tronc-pourri', 'pousse-plant', 'pousse-arbuste'];
  const drawn = (ms: number) => {
    const slots = groveSlots(feature, at(ms)),
      instances = new GroveInstances(slots, place, groveExtras(feature, at(ms)));
    instances.apply(() => plain);
    return pieces.filter((piece) =>
      [...instances.pieces].some(([name, data]) => name.includes(piece) && data.visible[data.slots.indexOf(1)]),
    );
  };
  expect(drawn(0)).toEqual(['fut', 'souche']);
  expect(drawn(TRUNK_ROT_MS)).toEqual(['souche', 'tronc-pourri']);
  expect(drawn(TRUNK_GONE_MS)).toEqual(['souche']);
  expect(drawn(TRUNK_GONE_MS + SAPLING_AGE_MS)).toEqual(['pousse-plant']);
  expect(drawn(TRUNK_GONE_MS + SHRUB_AGE_MS)).toEqual(['pousse-arbuste']);
  expect(drawn(TRUNK_GONE_MS + ADULT_AGE_MS)).toEqual(['fut', 'feuillage']);
});

it('adds puddles and young trees only to a grove that has some, and writes the tree that changed alone', () => {
  const rot = Date.parse(felled) + TRUNK_ROT_MS,
    // Tree 45 rots an hour after tree 41: same meshes, one tree redrawn.
    feature = grove([state(41, 300), { ...state(45, 400), workedAt: new Date(NOW).toISOString() }]),
    instances = new GroveInstances(groveSlots(feature, rot), place, groveExtras(feature, rot));
  expect(new GroveInstances(groveSlots(feature), place, groveExtras(feature, NOW)).pieces.has('tronc-pourri')).toBe(
    false,
  );
  expect([...instances.pieces.keys()].filter((piece) => piece.startsWith('pousse'))).toEqual([]);
  instances.apply(() => plain);
  expect(instances.pieces.get('tronc-pourri')).toMatchObject({ shown: 1, trees: [40, 41, 45] });
  const touched = instances.apply(() => plain, groveSlots(feature, rot + 3_600_000));
  expect(instances.writes).toBe(4);
  expect(touched).toHaveLength(4);
  expect(instances.pieces.get('tronc-pourri')!.shown).toBe(2);
  // Saplings: two pieces more, written for the tree that grows.
  const later = Date.parse(felled) + SAPLING_AGE_MS,
    stumps = grove([state(41, 0)]),
    young = new GroveInstances(groveSlots(stumps, later), place, groveExtras(stumps, later));
  young.apply(() => plain);
  expect(young.pieces.get('pousse-plant')!.shown).toBe(1);
  expect(young.apply(() => plain, groveSlots(stumps, Date.parse(felled) + SHRUB_AGE_MS))).toHaveLength(5);
  expect([young.pieces.get('pousse-plant')!.shown, young.pieces.get('pousse-arbuste')!.shown]).toEqual([0, 1]);
});

it('lays the puddle where the trunk lay, as long as the wood lost, flat on the slope', () => {
  const feature = grove([state(41, 300)]),
    rot = Date.parse(felled) + TRUNK_ROT_MS,
    trunk = new GroveInstances(groveSlots(feature), place),
    flat = new GroveInstances(groveSlots(feature, rot), place, groveExtras(feature, rot)),
    slope = new GroveInstances(groveSlots(feature, rot), place, groveExtras(feature, rot), () => ({ x: 0.2, z: 0.1 }));
  for (const instances of [trunk, flat, slope]) instances.apply(() => plain);
  const slot = groveSlots(feature)[1]!,
    fut = `${slot.variant}-fut`,
    lying = axis(trunk, fut, trunk.pieces.get(fut as never)!.slots.indexOf(1), 1).map(
      (v) => v * trunkTop(slot.variant),
    ),
    puddle = axis(flat, 'tronc-pourri', 1, 2);
  for (const k of [0, 1, 2] as const) expect(puddle[k]).toBeCloseTo(lying[k]!, 5);
  expect(Math.hypot(...puddle)).toBeCloseTo(0.6 * trunkTop(slot.variant), 5);
  // On a slope, both of its sides follow the ground.
  for (const k of [0, 2] as const) {
    const [x, y, z] = axis(slope, 'tronc-pourri', 1, k);
    expect(y).toBeCloseTo(0.2 * x + 0.1 * z, 5);
  }
});

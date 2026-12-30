import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ADULT_AGE_MS,
  SAPLING_AGE_MS,
  SHRUB_AGE_MS,
  TRUNK_GONE_MS,
  TRUNK_ROT_MS,
  type NaturalFeature,
  type WoodlandTreeState,
} from '@arbestra/contracts';
import { GroveInstances } from './grove-instances';
import { groveExtras, groveSlots, nextStageAt, treePieceData, treeVariant, woodlandSignature } from './grove-trees';

const WORKED = '2026-10-29T10:00:00.000Z';
/** An hour after the last lot: nothing has aged yet. */
const NOW = Date.parse(WORKED) + 3_600_000;
const after = (ms: number) => Date.parse(WORKED) + ms;

const tree = (
  treeIndex: number,
  remainingAmount: number,
  stumpRemoved = false,
  reservedAmount = 0,
): WoodlandTreeState => ({
  treeIndex,
  remainingAmount,
  reservedAmount,
  felledAt: WORKED,
  stumpRemoved,
  workedAt: WORKED,
  generation: 0,
});
const grove = (
  trees: WoodlandTreeState[] = [],
  cleared = false,
  indices: Array<number | undefined> = [40, 41, 45],
) => ({
  id: 'g',
  cellX: 10,
  cellY: 20,
  variantSeed: 7,
  rc1: {
    trees: [
      { x: 10.1, y: 20.2, elevation: 1, size: 1, crown: 1 },
      { x: 10.4, y: 19.9, elevation: 1, size: 1, crown: 1 },
      { x: 9.8, y: 20.3, elevation: 1, size: 1, crown: 1 },
    ].map((t, i) => (indices[i] === undefined ? t : { ...t, index: indices[i] })),
    rocks: [],
  },
  deposit: { initialAmount: 1500, remainingAmount: 1500, cleared, ...(trees.length ? { trees } : {}) },
});

describe('grove slots, tree by tree, from the server', () => {
  it('shows every tree standing in an untouched grove, each named by its RC1 index', () => {
    const slots = groveSlots(grove(), NOW);
    expect(slots.map((s) => [s.treeIndex, s.state, s.standing, s.stump, s.lying, s.available])).toEqual([
      [40, 'standing', true, null, 0, 500],
      [41, 'standing', true, null, 0, 500],
      [45, 'standing', true, null, 0, 500],
    ]);
    // Full size: a tree is cut down, never shrunk.
    expect(slots[0]!.tree.heightScale).toBe(1);
  });

  it('draws a felled tree as a trunk on the ground as long as its wood, then a stump, then nothing', () => {
    const slots = groveSlots(grove([tree(41, 400, false, 100), tree(45, 0), tree(40, 0, true)]), NOW);
    expect(slots.map((s) => s.state)).toEqual(['removed', 'felled', 'stump']);
    expect(slots[1]).toMatchObject({ standing: false, lying: 0.8, remaining: 400, available: 300 });
    expect(slots[1]!.stump).toMatch(/^souche-/);
    expect(slots[2]).toMatchObject({ lying: 0, available: 0 });
    expect(slots[2]!.stump).toBe(slots[2]!.stumpPiece);
    // A removed stump leaves nothing.
    expect(slots[0]).toMatchObject({ stump: null, lying: 0, standing: false });
    expect(groveSlots(grove([], true), NOW)).toEqual([]);
  });

  it('numbers the trees of a world without RC1 forest in their drawn order', () => {
    const procedural = {
      id: 'g',
      cellX: 3,
      cellY: 4,
      variantSeed: 9,
      deposit: { initialAmount: 1000, remainingAmount: 600, trees: [tree(1, 100)] },
    };
    const slots = groveSlots(procedural, NOW);
    expect(slots.map((s) => [s.treeIndex, s.state])).toEqual([
      [0, 'standing'],
      [1, 'felled'],
    ]);
  });

  it('cannot name a tree an older server did not index: it stays standing and undesignatable alone', () => {
    const slots = groveSlots(grove([tree(41, 0)], false, [40, undefined, 45]), NOW);
    expect(slots.map((s) => [s.treeIndex, s.state])).toEqual([
      [40, 'standing'],
      [null, 'standing'],
      [45, 'standing'],
    ]);
  });

  it('keeps the meshes of a grove while its trees change, and rebuilds them only for new geometry', () => {
    const feature = (trees: WoodlandTreeState[] = [], cleared = false) =>
      ({
        type: 'woodland',
        ...grove(trees, cleared),
        deposit: { ...grove(trees, cleared).deposit },
      }) as unknown as NaturalFeature;
    const sign = (...args: Parameters<typeof feature>) => woodlandSignature(feature(...args), NOW);
    // The first felled tree rebuilds the grove once, to add its stump meshes;
    // later cuts, other felled trees and reservations never rebuild it.
    expect(sign([tree(41, 300)])).not.toBe(sign());
    expect(sign([tree(41, 300), tree(12, 100)])).toBe(sign([tree(41, 300)]));
    expect(sign([tree(41, 100)])).toBe(sign([tree(41, 300)]));
    expect(sign([], true)).not.toBe(sign());
  });

  it('builds stumps, puddles and young trees only once a tree of the grove shows one', () => {
    const extras = (trees: WoodlandTreeState[], at = NOW) => {
      const { stumps, rotten, young } = groveExtras({ deposit: grove(trees).deposit } as never, at);
      return [stumps, rotten, young];
    };
    expect(extras([])).toEqual([false, false, false]);
    expect(extras([tree(41, 300)])).toEqual([true, false, false]);
    expect(extras([tree(41, 0, true)])).toEqual([false, false, false]);
    expect(extras([tree(41, 300)], after(TRUNK_ROT_MS))).toEqual([true, true, false]);
    expect(extras([tree(41, 0)], after(SAPLING_AGE_MS))).toEqual([false, false, true]);
    expect(extras([tree(41, 0)], after(ADULT_AGE_MS))).toEqual([false, false, false]);
  });

  /** The commit before the regrowth drew these groves so (recorded from its code). */
  it.each([
    [
      'untouched',
      { seed: 7, count: 8, rc1: true, trees: [] as WoodlandTreeState[] },
      { signature: 'false,null,false]', trees: '80c7e40b16d6d5de' },
    ],
    [
      'with a felled tree, a stump and a removed one',
      { seed: 7, count: 8, rc1: true, trees: [tree(41, 400, false, 100), tree(43, 0), tree(44, 0, true)] },
      { signature: 'false,null,true]', trees: 'dde2317ffaa06de2' },
    ],
    [
      'without RC1 forest',
      { seed: 9, count: 4, rc1: false, trees: [tree(1, 100), tree(2, 0)] },
      { signature: '["g",10,20,9,null,false,2000,true]', trees: 'e6e7d1b39463c47e' },
    ],
  ])('draws a first generation exactly as before the regrowth: %s', (_name, { seed, count, rc1, trees }, expected) => {
    const feature = {
      ...grove(trees),
      type: 'woodland',
      variantSeed: seed,
      rc1: rc1
        ? {
            trees: Array.from({ length: count }, (_, i) => ({
              x: 10 + i * 0.11,
              y: 20 - i * 0.07,
              elevation: 1 + i * 0.1,
              size: 0.8 + i * 0.05,
              crown: 1.1 - i * 0.03,
              index: 40 + i,
            })),
            rocks: [],
          }
        : undefined,
    } as unknown as NaturalFeature;
    feature.deposit = { ...feature.deposit!, initialAmount: count * 500 };
    expect(woodlandSignature(feature, NOW).endsWith(expected.signature)).toBe(true);
    const instances = new GroveInstances(groveSlots(feature, NOW), (s) => ({
      x: s.tree.x,
      y: s.tree.elevation ?? 0,
      z: s.tree.y,
      yaw: s.yaw,
    }));
    instances.apply((s) => ({ masked: false, tint: s.index === 1 }));
    const drawn = createHash('sha256');
    for (const [piece, d] of instances.pieces)
      drawn
        .update(`${piece}:${d.slots}:${d.trees}:${d.shown}`)
        .update(new Uint8Array(d.matrices.buffer))
        .update(new Uint8Array(d.colours.buffer));
    expect(drawn.digest('hex').slice(0, 16)).toBe(expected.trees);
  });

  it('grows a stump again without any new data, and lets an abandoned trunk rot', () => {
    const at = (remaining: number, ms: number) => {
      const [, slot] = groveSlots(grove([tree(41, remaining)]), after(ms));
      return [slot!.state, slot!.stump !== null, slot!.shownGeneration, slot!.available];
    };
    expect(at(0, SAPLING_AGE_MS - 1)).toEqual(['stump', true, 0, 0]);
    expect(at(0, SAPLING_AGE_MS)).toEqual(['sapling', false, 1, 0]);
    expect(at(0, SHRUB_AGE_MS)).toEqual(['shrub', false, 1, 0]);
    expect(at(0, ADULT_AGE_MS)).toEqual(['standing', false, 1, 500]);
    expect(at(300, TRUNK_ROT_MS - 1)).toEqual(['felled', true, 0, 300]);
    expect(at(300, TRUNK_ROT_MS)).toEqual(['rotten', true, 0, 0]);
    expect(at(300, TRUNK_GONE_MS)).toEqual(['stump', true, 0, 0]);
    // A tree regrown over a rotten trunk stands: the wood still stored draws nothing.
    const [, regrown] = groveSlots(grove([tree(41, 300)]), after(TRUNK_GONE_MS + ADULT_AGE_MS));
    expect(regrown).toMatchObject({ state: 'standing', standing: true, lying: 0, stump: null, remaining: 500 });
    // The next instant to look again, the earliest of the grove.
    expect(nextStageAt(groveSlots(grove(), NOW))).toBeNull();
    expect(nextStageAt(groveSlots(grove([tree(41, 300), tree(45, 0)]), NOW))).toBe(after(SAPLING_AGE_MS));
    expect(nextStageAt(groveSlots(grove([tree(41, 0, true)]), NOW))).toBeNull();
    expect(nextStageAt(groveSlots(grove([tree(41, 0)]), after(ADULT_AGE_MS)))).toBeNull();
  });

  it('keeps the same species from the sapling to the end of the felling, for every player', () => {
    const look = (record: WoodlandTreeState, at: number, seed = 7) => {
      const { variant, stumpPiece, yaw, tree: place } = groveSlots({ ...grove([record]), variantSeed: seed }, at)[1]!;
      return { variant, stumpPiece, yaw, place };
    };
    const sapling = look(tree(41, 0), after(SAPLING_AGE_MS));
    expect(look(tree(41, 0), after(SHRUB_AGE_MS))).toEqual(sapling);
    expect(look(tree(41, 0), after(ADULT_AGE_MS))).toEqual(sapling);
    // Cut again: the row now says generation 1, trunk, puddle and stump keep its look.
    const recut = { ...tree(41, 400), generation: 1 };
    expect(look(recut, NOW)).toEqual(sapling);
    expect(look(recut, after(TRUNK_ROT_MS))).toEqual(sapling);
    expect(look({ ...recut, remainingAmount: 0 }, NOW)).toEqual(sapling);
    // Same place and size as the first tree: obstacle, halo and ground stay right.
    expect(sapling.place).toEqual(look(tree(41, 0), NOW).place);
    // Recorded: another client, or this one after a release, must draw the same tree.
    expect([sapling.variant, sapling.stumpPiece, sapling.yaw.toFixed(6)]).toEqual([
      'feuillu-a',
      'souche-a',
      '4.675211',
    ]);
    // The species changes as the sapling appears, never as the tree falls.
    const looks = new Set(
      Array.from({ length: 12 }, (_, generation) => look({ ...tree(41, 0), generation }, NOW).yaw.toFixed(6)),
    );
    expect(looks.size).toBe(12);
    const species = Array.from(
      { length: 2000 },
      (_, i) => look({ ...tree(41, 0), generation: i + 1 }, NOW).variant,
    ).filter((v) => v === 'feuillu-a').length;
    expect(species / 2000).toBeGreaterThan(0.15);
    expect(species / 2000).toBeLessThan(0.25);
  });

  it('rebuilds a grove for its first puddle, its first young tree and each new species, not for the stages between', () => {
    const feature = (...trees: WoodlandTreeState[]) =>
        ({ type: 'woodland', ...grove(trees) }) as unknown as NaturalFeature,
      sign = (ms: number, ...trees: WoodlandTreeState[]) => woodlandSignature(feature(...trees), after(ms));
    const later = (record: WoodlandTreeState, ms: number) => ({
      ...record,
      workedAt: new Date(after(ms)).toISOString(),
    });
    expect(sign(TRUNK_ROT_MS, tree(41, 300))).not.toBe(sign(0, tree(41, 300)));
    // A second trunk rots while the first is still a puddle.
    const second = later(tree(45, 200), 3_600_000);
    expect(sign(TRUNK_ROT_MS, tree(41, 300), second)).toBe(sign(TRUNK_ROT_MS + 3_600_000, tree(41, 300), second));
    expect(sign(SAPLING_AGE_MS, tree(41, 0))).not.toBe(sign(0, tree(41, 0)));
    expect(sign(SHRUB_AGE_MS, tree(41, 0))).toBe(sign(SAPLING_AGE_MS, tree(41, 0)));
    const third = later(tree(45, 0), 3_600_000);
    expect(sign(SAPLING_AGE_MS + 3_600_000, tree(41, 0), third)).not.toBe(sign(SAPLING_AGE_MS, tree(41, 0), third));
  });

  it('is the same for every reader and draws one broadleaf for four firs', () => {
    expect(groveSlots(grove([tree(41, 300)]), NOW)).toEqual(groveSlots(grove([tree(41, 300)]), NOW));
    const variants = Array.from({ length: 2000 }, (_, i) => treeVariant(3, i));
    const broadleaf = variants.filter((v) => v === 'feuillu-a').length / variants.length;
    expect(broadleaf).toBeGreaterThan(0.15);
    expect(broadleaf).toBeLessThan(0.25);
  });

  it('decodes kit pieces as unindexed coloured triangles', () => {
    const stump = treePieceData('souche-a');
    expect(stump.positions!.length).toBe(stump.indices!.length * 3);
    expect(stump.colors!.length).toBe((stump.positions!.length / 3) * 4);
  });

  it('draws a rotten trunk as a flat puddle facing up, one unit long from the foot of the tree', () => {
    const { positions, normals, indices } = treePieceData('tronc-pourri'),
      axis = (k: number) => Array.from(positions!).filter((_, i) => i % 3 === k);
    expect(indices!.length / 3).toBe(14);
    expect(Math.min(...axis(1))).toBeGreaterThan(0);
    expect(Math.max(...axis(1))).toBeLessThan(0.1);
    expect(Math.min(...axis(2))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...axis(2))).toBeLessThanOrEqual(1);
    for (const side of [Math.max(...axis(0)), -Math.min(...axis(0))]) {
      expect(side).toBeGreaterThan(0.3);
      expect(side).toBeLessThanOrEqual(0.4);
    }
    // Wound as the kit's own top faces: seen from above, not from below.
    expect(Math.min(...Array.from(normals!).filter((_, i) => i % 3 === 1))).toBeGreaterThan(0.9);
    const stump = treePieceData('souche-a'),
      heights = Array.from(stump.positions!).filter((_, i) => i % 3 === 1);
    expect(stump.normals![heights.indexOf(Math.max(...heights)) * 3 + 1]).toBeGreaterThan(0);
  });
});

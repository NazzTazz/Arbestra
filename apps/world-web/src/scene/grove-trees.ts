import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import {
  treeWood,
  woodlandTrees,
  WOOD_PER_TREE,
  type NaturalFeature,
  type StoneDeposit,
  type TreeState,
  type WoodlandTree,
} from '@arbestra/contracts';
import kit from './tree-kit.json';

/**
 * What a grove shows, tree by tree, from the server (docs/SPEC-BOIS-ARBRE-UNITE.md
 * §2, `deposit.trees` since slice 2d): an untouched tree stands; a felled one
 * lies on the ground, as long as its wood left, beside its stump; an abandoned
 * trunk rots into a puddle; then only its stump, a sapling, a shrub and a tree
 * again (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md §4); nothing once removed. The
 * server sends dates: the stage is read at an instant of its clock (`at`, epoch
 * ms), never at this machine's. Pure; the same for every player.
 */
export type TreePiece = keyof typeof kit.pieces | 'tronc-pourri';
export type TreeVariant = keyof typeof kit.trunkTop;
export type StumpPiece = 'souche-a' | 'souche-b';
export const isStumpPiece = (piece: TreePiece): piece is StumpPiece => piece === 'souche-a' || piece === 'souche-b';

export interface GroveSlot {
  /** Place of the tree in its grove's drawn order. */
  index: number;
  /** The server's tree index (the RC1 index, else the drawn order); null when an
   * older server does not name an RC1 tree: it cannot be designated alone. */
  treeIndex: number | null;
  /** Full-grown tree of this slot, as the server's navigation sees it. */
  tree: WoodlandTree;
  variant: TreeVariant;
  state: TreeState;
  /** Original tree still standing. */
  standing: boolean;
  /** Trunk of a felled tree on the ground: its wood left over a whole tree's, 0 when none. */
  lying: number;
  /** Stump drawn (a felled tree, a rotten trunk or a stump), or null. */
  stump: StumpPiece | null;
  /** The kit stump of this tree, whatever its state. */
  stumpPiece: StumpPiece;
  /** Generation drawn: the next one from the sapling on. It decides the species, the stump and the turn. */
  shownGeneration: number;
  /** Turn of the tree and of all it leaves, in radians. */
  yaw: number;
  /** Wood the server still stores: the length of a puddle. Says nothing of the state (a tree regrown over a rotten trunk keeps one). */
  trunk: number;
  /** When it bears wood again, when its trunk rots, and next change of any of this without new data (epoch ms). */
  adultAt: number | null;
  rotsAt: number | null;
  nextAt: number | null;
  /** Wood left on the tree (a whole tree while standing). */
  remaining: number;
  /** Wood free to cut: what is left, less the lots already reserved. */
  available: number;
}

type GroveInput = Pick<NaturalFeature, 'id' | 'cellX' | 'cellY' | 'variantSeed' | 'rc1'> & {
  deposit?: Pick<StoneDeposit, 'initialAmount' | 'remainingAmount' | 'cleared' | 'trees'> | null;
};

const hash = (seed: number, i: number) => {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(i + 1, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 0) / 4294967296;
};
const SAPINS: TreeVariant[] = ['sapin-a', 'sapin-b', 'sapin-c'];

/** One broadleaf for four firs. */
const variantOf = (r: number): TreeVariant =>
  r < 0.2 ? 'feuillu-a' : SAPINS[Math.min(2, Math.floor(((r - 0.2) / 0.8) * 3))]!;
const stumpOf = (r: number): StumpPiece => (r < 0.5 ? 'souche-a' : 'souche-b');
/** Species of a first-generation tree, drawn from the grove seed and the slot. */
export const treeVariant = (seed: number, index: number): TreeVariant => variantOf(hash(seed, index));

/** States with their stump on the ground. */
const STUMPED: ReadonlySet<TreeState> = new Set<TreeState>(['felled', 'rotten', 'stump']);

/** FNV-1a, continued from `h`. */
function fnv(text: string, h = 0x811c9dc5): number {
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h;
}
/** The `draw`th number from a hash, its bits mixed: two generations of a tree differ by one character. */
function drawn(h: number, draw: number): number {
  h ^= Math.imul(draw, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/**
 * Species, stump and turn of a tree. The first generation keeps the draw from
 * the grove seed and the drawn order; the next ones come from what the server
 * names, `featureId:treeIndex:generation`, so that every player sees the same
 * tree, after a reload too. `named`: the hash of the grove's part.
 */
function appearance(
  feature: GroveInput,
  tree: WoodlandTree,
  index: number,
  treeIndex: number | null,
  shown: number,
  named: number,
) {
  if (shown === 0 || treeIndex === null)
    return {
      variant: treeVariant(feature.variantSeed, index),
      stumpPiece: stumpOf(hash(feature.variantSeed, index + 997)),
      // RC1 trees carry no rotation: turn each one from its slot.
      yaw: tree.rotation || ((feature.variantSeed * 31 + index * 97) % 360) * (Math.PI / 180),
    };
  const h = fnv(`${treeIndex}:${shown}`, named);
  return { variant: variantOf(drawn(h, 0)), stumpPiece: stumpOf(drawn(h, 1)), yaw: drawn(h, 2) * Math.PI * 2 };
}

export function groveSlots(feature: GroveInput, at: number): GroveSlot[] {
  const deposit = feature.deposit;
  if (deposit?.cleared) return [];
  // Full-grown trees: a tree is cut down, never shrunk.
  const trees = woodlandTrees({
    ...feature,
    deposit: deposit
      ? { initialAmount: deposit.initialAmount, remainingAmount: deposit.initialAmount, cleared: false }
      : null,
  });
  const rc1 = feature.rc1?.trees.length ? feature.rc1.trees : null,
    records = new Map((deposit?.trees ?? []).map((t) => [t.treeIndex, t])),
    named = records.size ? fnv(`${feature.id}:`) : 0;
  return trees.map((tree, index) => {
    const treeIndex = rc1 ? (rc1[index]?.index ?? null) : index,
      wood = treeWood(treeIndex === null ? undefined : records.get(treeIndex), at),
      { variant, stumpPiece, yaw } = appearance(feature, tree, index, treeIndex, wood.shownGeneration, named);
    return {
      index,
      treeIndex,
      tree,
      variant,
      state: wood.state,
      standing: wood.state === 'standing',
      lying: wood.state === 'felled' ? Math.min(1, wood.remaining / WOOD_PER_TREE) : 0,
      stump: STUMPED.has(wood.state) ? stumpPiece : null,
      stumpPiece,
      shownGeneration: wood.shownGeneration,
      yaw,
      trunk: wood.trunk,
      adultAt: wood.adultAt,
      rotsAt: wood.rotsAt,
      nextAt: wood.nextAt,
      remaining: wood.remaining,
      available: wood.available,
    };
  });
}

/** Next instant a tree of the grove changes stage without new data; null if none. */
export function nextStageAt(slots: readonly GroveSlot[]): number | null {
  let next = Infinity;
  for (const { nextAt } of slots) if (nextAt !== null && nextAt < next) next = nextAt;
  return next === Infinity ? null : next;
}

/**
 * What a grove builds beyond its trunks and foliage. An untouched grove builds
 * none of it (loading cost): its first stump, puddle or young tree changes its
 * signature, and the grove is rebuilt once.
 */
export interface GroveExtras {
  stumps: boolean;
  rotten: boolean;
  young: boolean;
}
function readTrees(feature: Pick<NaturalFeature, 'deposit'>, at: number) {
  const extras: GroveExtras = { stumps: false, rotten: false, young: false },
    generations: number[] = [];
  for (const record of feature.deposit?.trees ?? []) {
    const { state, shownGeneration } = treeWood(record, at);
    if (state === 'removed') continue;
    if (STUMPED.has(state)) extras.stumps = true;
    if (state === 'rotten') extras.rotten = true;
    if (state === 'sapling' || state === 'shrub') extras.young = true;
    if (shownGeneration) generations.push(record.treeIndex, shownGeneration);
  }
  return { extras, generations };
}
export const groveExtras = (feature: Pick<NaturalFeature, 'deposit'>, at: number): GroveExtras =>
  readTrees(feature, at).extras;

/**
 * What decides the geometry of a grove's meshes: its trees, their places and
 * their species, not their state. A felled tree, a shorter trunk or a removed
 * stump redraws its own instances (grove-instances.ts), never the grove.
 */
export function woodlandSignature(feature: NaturalFeature, at: number): string {
  const { extras, generations } = readTrees(feature, at);
  return JSON.stringify([
    feature.id,
    feature.cellX,
    feature.cellY,
    feature.variantSeed,
    feature.rc1?.trees ?? null,
    feature.deposit?.cleared ?? false,
    // Without RC1 forest, the stored wood gives the number of trees.
    feature.rc1 ? null : (feature.deposit?.initialAmount ?? null),
    // Stump pieces are built at a grove's first felled tree only: one rebuild then.
    extras.stumps,
    // Trees drawn past their first generation, whose species changed.
    ...(generations.length || extras.rotten ? [generations, extras.rotten, extras.young] : []),
  ]);
}

/**
 * A rotten trunk: a flat brown puddle, not in the Blender kit. It lies along
 * +z like the trunk it replaces, one unit long (scaled to the wood lost), a
 * little above the ground so that the grass does not show through.
 */
const PUDDLE_RADII = [0.94, 0.8, 0.98, 0.86, 1, 0.78, 0.93, 0.99, 0.82, 0.95, 0.79, 1, 0.87, 0.97];
function puddlePiece(): { positions: number[]; colors: number[] } {
  const positions: number[] = [],
    colors: number[] = [],
    count = PUDDLE_RADII.length;
  const rim = (i: number) => {
    const angle = ((i % count) / count) * Math.PI * 2,
      radius = PUDDLE_RADII[i % count]!;
    return [Math.sin(angle) * 0.4 * radius, 0.04, 0.5 + Math.cos(angle) * 0.5 * radius];
  };
  for (let i = 0; i < count; i++) {
    positions.push(0, 0.07, 0.5, ...rim(i), ...rim(i + 1));
    colors.push(0.21, 0.13, 0.06, 0.29, 0.19, 0.1, 0.29, 0.19, 0.1);
  }
  return { positions, colors };
}

const decoded = new Map<TreePiece, VertexData>();
/** Kit piece as vertex data: unindexed triangles, colours per vertex (blender-elements/arbres). */
export function treePieceData(name: TreePiece): VertexData {
  const cached = decoded.get(name);
  if (cached) return cached;
  const { positions: at, colors: tones } = name === 'tronc-pourri' ? puddlePiece() : kit.pieces[name],
    unit = name === 'tronc-pourri' ? { position: 1, color: 1 } : kit.units,
    count = at.length / 3;
  const positions = new Float32Array(count * 3),
    colors = new Float32Array(count * 4),
    indices = new Uint32Array(count),
    normals = new Float32Array(count * 3);
  for (let i = 0; i < positions.length; i++) positions[i] = at[i]! * unit.position;
  for (let v = 0; v < count; v++)
    colors.set([tones[v * 3]! * unit.color, tones[v * 3 + 1]! * unit.color, tones[v * 3 + 2]! * unit.color, 1], v * 4);
  // Blender faces turn counter-clockwise seen from outside; the scene is left-handed.
  for (let i = 0; i < count; i += 3) indices.set([i, i + 2, i + 1], i);
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  Object.assign(data, { positions, colors, indices, normals });
  decoded.set(name, data);
  return data;
}

/** Height of a variant's trunk under its foliage, in kit units. */
export const trunkTop = (variant: TreeVariant) => kit.trunkTop[variant];

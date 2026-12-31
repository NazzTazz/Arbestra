/** The tree as the wood harvest unit (docs/SPEC-BOIS-ARBRE-UNITE.md) and its
 * regrowth in place (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md): shared rules of
 * the server economy and of the grove rendering. */

/** Wood of a standing tree, as fixed by the RC1 doc. */
export const WOOD_PER_TREE = 500;
/** Wood carried by one lot: a standing tree makes five. */
export const WOOD_LOT = 100;
/** No tree is ever added closer than this to a building, road or terrace. */
export const ADDED_TREE_MARGIN_CELLS = 2;

const HOUR = 3_600_000;
// The ages below are copied in hours in the `resource_deposits` view (migration
// 096): changing one needs a migration of the view.
/** Since the last lot: an abandoned trunk is no longer wood. */
export const TRUNK_ROT_MS = 72 * HOUR;
/** Since the last lot: the rotten trunk is gone and leaves its stump. Regrowth
 * is counted from there. */
export const TRUNK_GONE_MS = 120 * HOUR;
/** Since the exhaustion of the trunk: the stump becomes a sapling, a shrub, then
 * an adult tree of 500. */
export const SAPLING_AGE_MS = 48 * HOUR;
export const SHRUB_AGE_MS = 192 * HOUR;
export const ADULT_AGE_MS = 672 * HOUR;

export type TreeState = 'standing' | 'felled' | 'rotten' | 'stump' | 'sapling' | 'shrub' | 'removed';
/** A tree's row, the lots due and not yet debited counted as cut; absent while
 * the tree stands untouched. */
export interface TreeRecord {
  treeIndex: number;
  /** Wood stored in the trunk, less the lots due and not yet debited. */
  remainingAmount: number;
  /** Lots under way, folded the same way: above 0, the trunk does not rot. */
  reservedAmount: number;
  /** As stored on the server; also true on the wire for a removal due and not
   * yet debited (the server keeps `hold: 'removal'` for it). */
  stumpRemoved: boolean;
  /** ISO date of the end of the last lot, those folded above included. */
  workedAt: string;
  /** Times the tree has regrown and been cut again. */
  generation: number;
  /** `removal`: a lot is removing it, whatever the village. `debit`: a wood lot
   * is due and not yet debited. Either forbids adulthood and removal. */
  hold?: 'removal' | 'debit';
}

/** What a tree is at an instant: nothing is written when its stage changes. */
export interface TreeWood {
  state: TreeState;
  /** Wood to harvest now: 500 for an adult, 0 for anything but it and a trunk. */
  remaining: number;
  reserved: number;
  available: number;
  /** Wood the row still stores: the length of the lying trunk, then of what it
   * rots into. A rest stored after that is lost, until the next write. */
  trunk: number;
  /** Adult again: the row still describes the previous generation. */
  regrown: boolean;
  /** Generation to draw: the next one from the sapling on. */
  shownGeneration: number;
  /** Exhaustion of the trunk, from which the stages are counted (for a rotten
   * trunk, the coming date); null for a tree with wood or removed. */
  exhaustedAt: number | null;
  /** A trunk without a lot under way: when it rots. */
  rotsAt: number | null;
  /** When it bears wood again; null for a tree with wood, removed or on hold. */
  adultAt: number | null;
  /** Next instant this result changes without any write; null if none. */
  nextAt: number | null;
}

/** State and wood of a tree at `at` (epoch ms), every deadline inclusive. `at`
 * is the economic bound on the server, the server's time on the client. A date
 * still to come (a lot written by a village ahead of this bound) is a stump. */
export function treeWood(record: TreeRecord | undefined, at: number): TreeWood {
  const wood: TreeWood = {
    state: 'standing',
    remaining: WOOD_PER_TREE,
    reserved: 0,
    available: WOOD_PER_TREE,
    trunk: 0,
    regrown: false,
    shownGeneration: 0,
    exhaustedAt: null,
    rotsAt: null,
    adultAt: null,
    nextAt: null,
  };
  if (!record) return wood;
  const { remainingAmount, reservedAmount, generation } = record;
  wood.trunk = remainingAmount;
  wood.shownGeneration = generation;
  const bare = (state: TreeState): TreeWood => ({ ...wood, state, remaining: 0, available: 0 });
  if (record.stumpRemoved) return bare('removed');
  const workedAt = Date.parse(record.workedAt);
  let exhaustedAt = workedAt;
  if (remainingAmount > 0) {
    const rotsAt = reservedAmount > 0 ? null : workedAt + TRUNK_ROT_MS;
    if (rotsAt === null || !(at >= rotsAt))
      return {
        ...wood,
        state: 'felled',
        remaining: remainingAmount,
        reserved: reservedAmount,
        available: Math.max(0, remainingAmount - reservedAmount),
        rotsAt,
        nextAt: rotsAt,
      };
    exhaustedAt = workedAt + TRUNK_GONE_MS;
  }
  const adultAt = record.hold ? null : exhaustedAt + ADULT_AGE_MS,
    growing = { exhaustedAt, adultAt };
  if (!(at >= exhaustedAt) && remainingAmount > 0) return { ...bare('rotten'), ...growing, nextAt: exhaustedAt };
  if (!(at >= exhaustedAt + SAPLING_AGE_MS))
    return { ...bare('stump'), ...growing, nextAt: exhaustedAt + SAPLING_AGE_MS };
  wood.shownGeneration = generation + 1;
  if (!(at >= exhaustedAt + SHRUB_AGE_MS))
    return { ...bare('sapling'), ...growing, nextAt: exhaustedAt + SHRUB_AGE_MS };
  if (adultAt === null || !(at >= adultAt)) return { ...bare('shrub'), ...growing, nextAt: adultAt };
  return { ...wood, regrown: true };
}

/** The crop a tree is at: that of its wood, else the last one it bore. It moves
 * only when the tree is adult again; the first lot does not move it. */
export function treeCrop(record: TreeRecord | undefined, at: number): number {
  const { remaining, shownGeneration } = treeWood(record, at);
  return remaining > 0 ? shownGeneration : (record?.generation ?? 0);
}

/** Wood of a case at `at`: 500 per tree, less what its touched trees miss; none
 * once cleared. Never clamped: a negative total is a broken invariant. */
export function caseWood(
  deposit: { initialAmount: number; cleared?: boolean; trees?: readonly TreeRecord[] },
  at: number,
): { remaining: number; reserved: number; available: number } {
  if (deposit.cleared) return { remaining: 0, reserved: 0, available: 0 };
  let remaining = deposit.initialAmount,
    reserved = 0;
  for (const tree of deposit.trees ?? []) {
    const wood = treeWood(tree, at);
    remaining -= WOOD_PER_TREE - wood.remaining;
    reserved += wood.reserved;
  }
  return { remaining, reserved, available: remaining - reserved };
}

/** Next instant a case changes without any write: the earliest of its touched
 * trees; null if none. */
export function nextCaseDeadline(trees: readonly TreeRecord[] | undefined, at: number): number | null {
  let next: number | null = null;
  for (const tree of trees ?? []) {
    const { nextAt } = treeWood(tree, at);
    if (nextAt !== null && (next === null || nextAt < next)) next = nextAt;
  }
  return next;
}

/** Trees of a cell in their RC1 order, without those removed at installation. */
export function cellTreeIndices(treeIndices: readonly number[], removedIndices: readonly number[]): number[] {
  const removed = new Set(removedIndices);
  return treeIndices.filter((index) => !removed.has(index));
}

/** Trees of a wood cell in a world without RC1 forest: 2 to 5, stable per cell. */
export function generatedTreeCount(variantSeed: number): number {
  return 2 + (Math.abs(Math.trunc(variantSeed)) % 4);
}

/** Trees of such a cell once it holds wood: 500 per tree. The conversion of an
 * existing world keeps the former count beside buildings, roads and terraces
 * (no tree added there), so the stored wood, not the seed, gives the count. */
export function proceduralTreeCount(feature: { variantSeed: number; initialAmount?: number | null }): number {
  return feature.initialAmount && feature.initialAmount > 0
    ? Math.max(1, Math.round(feature.initialAmount / WOOD_PER_TREE))
    : generatedTreeCount(feature.variantSeed);
}

/** Trees of a starter supplement (RC1 doc: two groves of three trees), drawn
 * by the historical layout around the cell. */
export const STARTER_TREE_COUNT = 3;

/** Every tree of a wood cell, in the default designation order: the RC1 trees
 * of the cell without those removed at installation; the three historical trees
 * of a starter supplement; 0 to N−1 in a world without RC1 forest (N from its
 * stored wood, else from its seed). Another RC1
 * cell without any tree has none. */
export function woodlandTreeIndices(input: {
  rc1: { sourceKey: string; treeIndices: readonly number[]; removedIndices: readonly number[] } | null;
  variantSeed: number;
  initialAmount?: number | null;
}): number[] {
  if (!input.rc1) return Array.from({ length: proceduralTreeCount(input) }, (_, i) => i);
  if (input.rc1.sourceKey.startsWith('starter:') && !input.rc1.treeIndices.length)
    return Array.from({ length: STARTER_TREE_COUNT }, (_, i) => i);
  return cellTreeIndices(input.rc1.treeIndices, input.rc1.removedIndices);
}

/** Next lot on the designated trees, in their order: the first with wood
 * available takes up to one lot; null when nothing is left to reserve. */
export function nextWoodLot(
  designated: readonly number[],
  records: ReadonlyMap<number, TreeRecord>,
  at: number,
): { treeIndex: number; amount: number } | null {
  for (const treeIndex of designated) {
    const { available } = treeWood(records.get(treeIndex), at);
    if (available >= 1) return { treeIndex, amount: Math.min(WOOD_LOT, available) };
  }
  return null;
}

/** Trees designated by a command in one wood case. */
export interface WoodTreeDesignation {
  featureId: string;
  treeIndices: number[];
}

/** Canonical designation of a command: one entry per case (lower-case
 * identifier, cases sorted), its trees deduplicated in their first designated
 * order. Trees are never sorted: their order is the order of the lots. */
export function canonicalWoodTrees(
  entries: readonly WoodTreeDesignation[] | undefined,
): WoodTreeDesignation[] | undefined {
  if (!entries?.length) return undefined;
  const cases = new Map<string, Set<number>>();
  for (const entry of entries) {
    const id = entry.featureId.toLowerCase(),
      trees = cases.get(id) ?? new Set<number>();
    for (const index of entry.treeIndices) trees.add(index);
    cases.set(id, trees);
  }
  return [...cases]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([featureId, trees]) => ({ featureId, treeIndices: [...trees] }));
}

/** Why a designated tree is refused: it is growing (with the date it will be
 * adult, unless a lot holds it), its trunk has rotted, or nothing is left. */
export type TreeRefusal = 'tree-growing' | 'tree-rotten' | 'depleted';

/** Checks a designation against its case, keeping its order: a tree the case
 * does not have (or lost at installation) is unknown; a tree with nothing to do
 * in this mode is refused (a tree without wood when cutting, a tree already
 * removed in both modes). */
export function designatedTrees(
  designation: readonly number[],
  all: readonly number[],
  records: ReadonlyMap<number, TreeRecord>,
  mode: WoodMode,
  at: number,
): {
  kept: number[];
  unknown: number[];
  refused: Array<{ treeIndex: number; reason: TreeRefusal; adultAt?: string }>;
} {
  const members = new Set(all),
    kept: number[] = [],
    unknown: number[] = [],
    refused: Array<{ treeIndex: number; reason: TreeRefusal; adultAt?: string }> = [];
  for (const treeIndex of designation) {
    if (!members.has(treeIndex)) {
      unknown.push(treeIndex);
      continue;
    }
    const { state, remaining, adultAt } = treeWood(records.get(treeIndex), at);
    if (state === 'removed') refused.push({ treeIndex, reason: 'depleted' });
    else if (mode === 'clear' || remaining > 0) kept.push(treeIndex);
    else if (state === 'rotten') refused.push({ treeIndex, reason: 'tree-rotten' });
    else
      refused.push({
        treeIndex,
        reason: 'tree-growing',
        ...(adultAt === null ? {} : { adultAt: new Date(adultAt).toISOString() }),
      });
  }
  return { kept, unknown, refused };
}

/** What a designation adds to a case already queued (null: every tree of the
 * case): null when it adds the whole case, an empty list when it adds nothing. */
export function addedTrees(queued: readonly number[] | null, added: readonly number[] | null): number[] | null {
  if (queued === null) return [];
  if (added === null) return null;
  const known = new Set(queued);
  return added.filter((index) => !known.has(index));
}

/** A queued designation extended by another, the queued trees first. */
export function mergedTrees(queued: readonly number[] | null, added: readonly number[] | null): number[] | null {
  if (queued === null || added === null) return null;
  return [...queued, ...(addedTrees(queued, added) ?? [])];
}

/** What a queued tree is for: its wood (`cut`), or its wood then its stump
 * (`clear`). Clearing includes cutting (docs/SPEC-BOIS-ARBRE-UNITE.md). */
export type WoodMode = 'cut' | 'clear';

/** A tree as a gesture found it: its crop, and whether it bore wood. */
export interface SeenTree {
  treeIndex: number;
  crop: number;
  wood: boolean;
}

/** One gesture's share of a queued wood case (slice 2e): the trees its
 * receipt accepted there, in its mode (null: every tree of the case). A null
 * `commandId` is a share queued without a recorded gesture (before 2e, or by
 * a caller without gesture): no cancellation withdraws it. */
export interface QueueDesignation {
  commandId: string | null;
  mode: WoodMode;
  treeIndices: number[] | null;
  /** ISO date of the gesture. A share without it (written before the regrowth)
   * is read as one on trees never exhausted, without `legacy` right. */
  at?: string;
  /** Queued before the delivery of the regrowth: its removals keep the range of
   * the cut (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md §5). */
  legacy?: true;
  /** The gesture named no tree, even if they were listed since. */
  whole?: true;
  /** Trees that did not bear the wood of their crop 0 at the gesture; absent:
   * all did. */
  seen?: SeenTree[];
}

/** The shares of a queued target: its own record, or for a target queued
 * before shares were recorded, its trees as shares without gesture nor date, in
 * its worksite's mode (`clear`: all of them). */
export function targetDesignations(
  target: {
    designations?: readonly QueueDesignation[] | null;
    treeIndices: readonly number[] | null;
    clearTreeIndices?: readonly number[] | null;
  },
  siteMode?: 'cut' | 'clear' | 'extract',
): QueueDesignation[] {
  if (target.designations) return target.designations.map((d) => ({ ...d }));
  if (siteMode === 'clear')
    return [{ commandId: null, mode: 'clear', treeIndices: target.treeIndices ? [...target.treeIndices] : null }];
  const shares: QueueDesignation[] = [
    { commandId: null, mode: 'cut', treeIndices: target.treeIndices ? [...target.treeIndices] : null },
  ];
  if (target.clearTreeIndices?.length)
    shares.push({ commandId: null, mode: 'clear', treeIndices: [...target.clearTreeIndices] });
  return shares;
}

/** The queue of a case from its shares, in their order: its trees (null:
 * every tree of the case) and the trees to clear (null: none). A share that
 * clears the whole case clears `all` of its trees. */
export function designatedQueue(
  designations: readonly QueueDesignation[],
  all: readonly number[],
): { treeIndices: number[] | null; clearTreeIndices: number[] | null } {
  let trees: number[] | null = [];
  const clearing: number[] = [],
    known = new Set<number>();
  for (const share of designations) {
    trees = mergedTrees(trees, share.treeIndices);
    if (share.mode === 'clear')
      for (const index of share.treeIndices ?? all)
        if (!known.has(index)) {
          known.add(index);
          clearing.push(index);
        }
  }
  return { treeIndices: trees, clearTreeIndices: clearing.length ? clearing : null };
}

/** What a gesture adds to a queued case (its shares as `planQueue` leaves
 * them). Cutting: the trees not queued yet (`addedTrees`). Clearing: the trees
 * not queued for clearing yet, a tree queued for its wood only being taken
 * further. `candidates`, read for a gesture on the whole case (`designated`
 * null): the trees it would take in this mode now (`designatedTrees` of the
 * case). Null: the whole case; empty: nothing. */
export function queueContribution(
  queue: { treeIndices: readonly number[] | null; clearTreeIndices: readonly number[] | null },
  mode: WoodMode,
  designated: readonly number[] | null,
  candidates: readonly number[],
): number[] | null {
  if (mode === 'cut') {
    // A case queued whole becomes a list once a tree without wood left it: it
    // still holds everything a cut of the whole case would take.
    if (designated === null && addedTrees(queue.treeIndices, candidates)?.length === 0) return [];
    return addedTrees(queue.treeIndices, designated);
  }
  const clearing = new Set(queue.clearTreeIndices ?? []);
  if (designated === null && !clearing.size) return null;
  return (designated ?? candidates).filter((index) => !clearing.has(index));
}

/** Withdraws a gesture from a queued case (slice 2e): all of its trees leave
 * its shares, a tree under way included. Tristan's decision (29 October): a
 * cancelled tree is not finished; only the lot already under way is delivered,
 * like stopping a clearing (docs/SPEC-BOIS-ARBRE-UNITE.md §8.2). The other
 * shares stay. Returns the shares left and whether the gesture had any share
 * on this case. */
export function withdrawGesture(
  designations: readonly QueueDesignation[],
  commandId: string,
): { designations: QueueDesignation[]; found: boolean } {
  const left = designations.filter((share) => share.commandId !== commandId).map((share) => ({ ...share }));
  return { designations: left, found: left.length !== designations.length };
}

/** `seen` of a new share (`treeIndices` null: the whole case), from the trees
 * at the date of its gesture; undefined when they all bear their crop 0. */
export function seenTrees(
  treeIndices: readonly number[] | null,
  all: readonly number[],
  records: ReadonlyMap<number, TreeRecord>,
  at: number,
): SeenTree[] | undefined {
  const seen: SeenTree[] = [];
  for (const treeIndex of new Set(treeIndices ?? all)) {
    const record = records.get(treeIndex),
      crop = treeCrop(record, at),
      wood = treeWood(record, at).remaining > 0;
    if (crop !== 0 || !wood) seen.push({ treeIndex, crop, wood });
  }
  return seen.length ? seen : undefined;
}

/** Why a queued tree is dropped: a young tree to remove became adult, or the
 * trunk to cut rotted. */
export type DropReason = 'grown' | 'rotted';
export interface QueuePlan {
  /** The shares without their dropped or outgrown trees, none left empty. */
  designations: QueueDesignation[];
  /** A tree left the shares: only then is the target to rewrite. */
  changed: boolean;
  /** One entry per share and tree: two gestures naming a tree drop it twice. */
  dropped: Array<{ treeIndex: number; mode: WoodMode; commandId: string | null; reason: DropReason }>;
  /** Trees to fell now or once available, in queue order. */
  cut: number[];
  /** Trees to remove, once without wood, in queue order. */
  remove: number[];
  /** Trees of `remove` that a `legacy` share clears. */
  legacy: number[];
}

/** What a queued tree becomes for one share, from what its gesture found:
 * - `stay`: nothing (more) to do, it stays listed;
 * - `prune`: it is not, or no longer, part of the order. */
function sharedTree(
  mode: WoodMode,
  whole: boolean,
  before: { crop: number; wood: boolean },
  record: TreeRecord | undefined,
  at: number,
  barred: boolean,
): 'cut' | 'clear' | 'remove' | 'stay' | 'prune' | DropReason {
  const { state, remaining, trunk } = treeWood(record, at),
    crop = treeCrop(record, at);
  if (state === 'removed') return 'stay';
  if (mode === 'clear') {
    if (before.wood || whole) {
      if (barred && crop > before.crop) return 'prune';
      return remaining > 0 ? 'clear' : 'remove';
    }
    return crop > before.crop ? 'grown' : 'remove';
  }
  if (!before.wood) return 'prune';
  // The wood the gesture designated is still that of the row, and rotted there.
  const rotted = trunk > 0 && record?.generation === before.crop;
  if (crop > before.crop) return rotted ? 'rotted' : 'prune';
  if (remaining > 0) return 'cut';
  return rotted ? 'rotted' : 'stay';
}

/** What a queued case asks for at `at`. An order holds for the trees as its
 * gesture found them (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md §5): a cut does not
 * take the next crop of a tree, nor a removal a young tree become adult; a
 * clearing of trees with wood, or of the whole case, goes to its end. A tree is
 * cut or removed as soon as one share says so. `barred`: the trees the village
 * has no right to remove. A clearing is worth a cut there: it does not take their
 * next crop, or it would cut them at each regrowth without ever ending. */
export function planQueue(
  shares: readonly QueueDesignation[],
  all: readonly number[],
  records: ReadonlyMap<number, TreeRecord>,
  at: number,
  barred?: ReadonlySet<number>,
): QueuePlan {
  const members = new Set(all),
    designations: QueueDesignation[] = [],
    dropped: QueuePlan['dropped'] = [],
    cut = new Set<number>(),
    remove = new Set<number>(),
    legacy = new Set<number>();
  let changed = false;
  for (const share of shares) {
    const dated = share.at !== undefined,
      whole = share.whole === true || share.treeIndices === null,
      seen = new Map((dated ? (share.seen ?? []) : []).map((tree) => [tree.treeIndex, tree])),
      left = new Set<number>();
    for (const treeIndex of new Set(share.treeIndices ?? all)) {
      if (!members.has(treeIndex)) continue;
      const before = seen.get(treeIndex) ?? { crop: 0, wood: true },
        fate = sharedTree(share.mode, whole, before, records.get(treeIndex), at, barred?.has(treeIndex) ?? false);
      if (fate === 'cut' || fate === 'clear') cut.add(treeIndex);
      if (fate === 'clear' || fate === 'remove') {
        remove.add(treeIndex);
        if (dated && share.legacy) legacy.add(treeIndex);
      }
      if (fate === 'grown' || fate === 'rotted')
        dropped.push({ treeIndex, mode: share.mode, commandId: share.commandId, reason: fate });
      if (fate === 'grown' || fate === 'rotted' || fate === 'prune') left.add(treeIndex);
    }
    if (!left.size) {
      designations.push({ ...share });
      continue;
    }
    changed = true;
    const treeIndices = (share.treeIndices ?? all).filter((index) => !left.has(index));
    if (!treeIndices.length) continue;
    const pruned: QueueDesignation = { ...share, treeIndices };
    if (whole) pruned.whole = true;
    if (share.seen) {
      const rest = share.seen.filter((tree) => !left.has(tree.treeIndex));
      if (rest.length) pruned.seen = rest;
      else delete pruned.seen;
    }
    designations.push(pruned);
  }
  const queue = [...new Set(designatedQueue(designations, all).treeIndices ?? all)];
  return {
    designations,
    changed,
    dropped,
    cut: queue.filter((index) => cut.has(index)),
    remove: queue.filter((index) => remove.has(index)),
    legacy: queue.filter((index) => legacy.has(index)),
  };
}

/** Next tree to remove when clearing, in the designated order: a rotten trunk,
 * a stump or a young tree that no lot works on or holds, and that the village
 * may remove (`canRemove`: a tree out of its right does not hide the next one).
 * `access` when the free ones are all out of its right; null when none is free. */
export function nextRemoval(
  designated: readonly number[],
  records: ReadonlyMap<number, TreeRecord>,
  at: number,
  canRemove?: (treeIndex: number) => boolean,
): number | 'access' | null {
  let refused = false;
  for (const treeIndex of designated) {
    const record = records.get(treeIndex);
    if (!record || record.reservedAmount > 0 || record.hold) continue;
    const { state, remaining } = treeWood(record, at);
    if (state === 'removed' || remaining > 0) continue;
    if (canRemove?.(treeIndex) ?? true) return treeIndex;
    refused = true;
  }
  return refused ? 'access' : null;
}

/** A tree as the conversion of a former grove writes it, not dated yet. */
export type ConvertedTree = Pick<TreeRecord, 'treeIndex' | 'remainingAmount' | 'reservedAmount' | 'stumpRemoved'>;

/** Converts a grove of the former cell-wide stock: the share already cut
 * becomes stumps and one trunk on the ground, in the cell's tree order (a cell
 * half cut keeps half its trees standing). Former regrowth is abandoned. The
 * cut counter is recounted in trees of 500. */
export function convertCutGrove(input: { initialAmount: number; cutAmount: number; trees: readonly number[] }): {
  records: ConvertedTree[];
  cutAmount: number;
} {
  const count = input.trees.length;
  if (!count || input.initialAmount <= 0) return { records: [], cutAmount: 0 };
  const share = Math.min(1, Math.max(0, input.cutAmount / input.initialAmount)) * count,
    stumps = Math.min(count, Math.floor(share + 1e-9)),
    entamed = share - stumps;
  const records: ConvertedTree[] = input.trees
    .slice(0, stumps)
    .map((treeIndex) => ({ treeIndex, remainingAmount: 0, reservedAmount: 0, stumpRemoved: false }));
  let cut = stumps * WOOD_PER_TREE;
  if (stumps < count && entamed > 1e-9) {
    const remaining = Math.round(WOOD_PER_TREE * (1 - entamed));
    if (remaining < WOOD_PER_TREE) {
      records.push({
        treeIndex: input.trees[stumps]!,
        remainingAmount: remaining,
        reservedAmount: 0,
        stumpRemoved: false,
      });
      cut += WOOD_PER_TREE - remaining;
    }
  }
  return { records, cutAmount: cut };
}

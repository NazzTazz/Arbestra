import {
  canonicalWoodTrees,
  nextRemoval,
  nextWoodLot,
  treeWood,
  TRUNK_GONE_MS,
  WOOD_PER_TREE,
  woodlandTreeIndices,
  type QueuePlan,
  type TreeRecord,
  type WoodlandTreeState,
  type WoodTreeDesignation,
} from '@arbestra/contracts';
import { sql, type Expression, type Transaction } from 'kysely';
import type { Database } from '../../database/schema.js';
import { HttpError } from '../../errors.js';

/** The tree as the wood harvest unit (docs/SPEC-BOIS-ARBRE-UNITE.md). A case
 * (woodland_deposits) holds the sum of its trees: remaining, reserved and cut
 * wood are kept on it in the same transaction as the tree they change, under the
 * case lock, so readers and the journal keep working per case. Nothing here
 * writes on a read: only the village owning a lot debits it, at its deadline,
 * and the last stump removed clears the case.
 *
 * Trees rot and grow back (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md) without any
 * write either: their stage is deduced from `worked_at` at the economic bound
 * (`treeWood`). The rows and their case catch up when the next lot leaves: the
 * regrown tree is stored at 500 again, the wood lost in a rotten trunk is
 * written off. Null `worked_at` reads as `updated_at`, so every update of a tree
 * settles it. */

/** Trees a command designates, by case (slice 2c): each designated case must
 * also be selected, its trees kept in the player's order. A selected case
 * without designation means all of its trees. */
export function woodDesignations(
  wood: readonly string[],
  woodTrees: readonly WoodTreeDesignation[] | undefined,
): Map<string, number[]> {
  const selected = new Set(wood.map((id) => id.toLowerCase())),
    designations = new Map<string, number[]>();
  for (const entry of canonicalWoodTrees(woodTrees) ?? []) {
    if (!selected.has(entry.featureId))
      throw new HttpError(400, 'WOOD_TREES_OUTSIDE_SELECTION', 'Des arbres désignés sont hors de la sélection.');
    designations.set(entry.featureId, entry.treeIndices);
  }
  return designations;
}

/** Removed stumps of the case of a `world_rc1_resources` row (`alias`: its name
 * in the outer query, a constant of the caller), in tree order; null when none.
 * Their trunks have left the navigation (slice 2e). */
export function removedStumpsSql(alias = 'world_rc1_resources') {
  return sql<number[] | null>`(select array_agg(stump.tree_index order by stump.tree_index)
    from woodland_trees stump where stump.world_id=${sql.raw(`${alias}.world_id`)}
      and stump.feature_id=${sql.raw(`${alias}.feature_id`)} and stump.stump_removed_at is not null)`;
}

/** RC1 forest trees of a case whose trunk is gone: removed at installation,
 * stump removed (slice 2e), or every tree of a cleared case. A trunk stands,
 * whatever wood is left, until then (docs/SPEC-BOIS-ARBRE-UNITE.md). The three
 * drawn trees of a starter supplement are not RC1 trees: see `removedTrees`. */
export function rc1AbsentTrees(row: {
  treeIndices: number[];
  removedIndices: number[];
  cleared: boolean | null;
  stumps?: number[] | null;
}): number[] {
  if (row.cleared) return row.treeIndices;
  const own = new Set(row.treeIndices);
  return [...row.removedIndices, ...(row.stumps ?? []).filter((index) => own.has(index))];
}

/** Lots of a tree (`t`) not yet debited by their village, seen at `at`: the wood
 * due, its latest deadline, and the removal under way or due. The same reading
 * as the `resource_deposits` view (096). */
const undebitedLots = (at: Expression<unknown>) => sql`lateral (
      select coalesce(sum(e.reserved_amount) filter (where e.reserved_amount>0 and e.completes_at<=${at}),0)::integer as due,
        max(e.completes_at) filter (where e.reserved_amount>0 and e.completes_at<=${at}) as latest,
        coalesce(bool_or(e.reserved_amount=0),false) as removal,
        coalesce(bool_or(e.reserved_amount=0 and e.completes_at<=${at}),false) as removed
      from deposit_extractions e
      where e.world_id=t.world_id and e.feature_id=t.feature_id and e.tree_index=t.tree_index
        and e.resource_code='wood' and e.wood_debited_at is null) l`;
/** Fields of a `TreeRecord` from a tree `t` and its undebited lots `l`: the lots
 * due count as cut, at their own deadline. */
const foldedTree = sql`'treeIndex',t.tree_index,
      'remainingAmount',t.remaining_amount-l.due,
      'reservedAmount',t.reserved_amount-l.due,
      'workedAt',greatest(coalesce(t.worked_at,t.updated_at),l.latest),
      'generation',t.generation,
      'hold',case when l.removal then 'removal' when l.due>0 then 'debit' end`;
const economyClock = sql`coalesce(nullif(current_setting('arbestra.economy_through',true),'')::timestamptz,statement_timestamp())`;

/** Per-tree state of a wood case for readers (slice 2d): the trees with a row
 * only (felled, reserved, growing back, removed stump), the lots due and not yet
 * debited by their village shown as cut, and a removal due as done, exactly like
 * `resource_deposits`. Dates, never a stage: the client deduces it. */
export function woodlandTreeStatesSql(worldId: Expression<unknown> | string, featureId: Expression<unknown> | string) {
  return sql<RawWoodlandTreeState[] | null>`(select jsonb_agg(jsonb_build_object(${foldedTree},
      'felledAt',t.felled_at,
      'stumpRemoved',t.stump_removed_at is not null or l.removed) order by t.tree_index)
    from woodland_trees t cross join ${undebitedLots(economyClock)}
    where t.world_id=${worldId} and t.feature_id=${featureId})`;
}
/** As `jsonb` gives it: dates with the offset of the session. */
interface RawTreeRecord extends Omit<TreeRecord, 'hold'> {
  hold: 'removal' | 'debit' | null;
}
export interface RawWoodlandTreeState extends RawTreeRecord {
  felledAt: string;
}
const treeRecord = ({ hold, workedAt, ...tree }: RawTreeRecord): TreeRecord => ({
  ...tree,
  workedAt: new Date(workedAt).toISOString(),
  ...(hold ? { hold } : {}),
});
/** `{ trees }` for a deposit projection, nothing when every tree stands untouched. */
export function woodlandTreesField(raw: readonly RawWoodlandTreeState[] | null | undefined): {
  trees?: WoodlandTreeState[];
} {
  if (!raw?.length) return {};
  return {
    trees: raw.map(({ felledAt, ...tree }) => ({
      ...treeRecord(tree),
      felledAt: new Date(felledAt).toISOString(),
    })),
  };
}
/** Per-tree state of one case, for its details sheet. */
export async function readWoodlandTreeStates(tx: Transaction<Database>, worldId: string, featureId: string) {
  const row = await tx.selectNoFrom(woodlandTreeStatesSql(worldId, featureId).as('trees')).executeTakeFirstOrThrow();
  return woodlandTreesField(row.trees);
}

export interface WoodlandTrees {
  /** Every tree of the case, in the default designation order. */
  all: number[];
  /** Trees a target aims at: its own designation, or every tree. */
  designated: number[];
  /** Its touched trees, the lots due at `at` counted as cut. */
  records: Map<number, TreeRecord>;
}

/** Read-only. Writers hold the case lock before calling it. The lots due are
 * those of `at`, not of the transaction's bound: a completion runs at the
 * deadline of its lot. A removal due stays a `hold` until its village debits it:
 * nobody else clears the case. */
export async function readWoodlandTrees(
  tx: Transaction<Database>,
  worldId: string,
  featureId: string,
  designation: readonly number[] | null | undefined,
  at: Date,
): Promise<WoodlandTrees> {
  const row = await sql<{
    variantSeed: number;
    initialAmount: string | null;
    sourceKey: string | null;
    treeIndices: number[] | null;
    removedIndices: number[] | null;
    trees: RawTreeRecord[];
  }>`select f.variant_seed,(select d.initial_amount from woodland_deposits d
        where d.world_id=f.world_id and d.feature_id=f.id) as initial_amount,r.source_key,r.tree_indices,r.removed_indices,
      coalesce((select jsonb_agg(jsonb_build_object(${foldedTree},'stumpRemoved',t.stump_removed_at is not null)
          order by t.tree_index)
        from woodland_trees t cross join ${undebitedLots(sql`${at}::timestamptz`)}
        where t.world_id=f.world_id and t.feature_id=f.id),'[]') as trees
    from world_features f left join world_rc1_resources r on r.world_id=f.world_id and r.feature_id=f.id
    where f.world_id=${worldId} and f.id=${featureId}`.execute(tx);
  const found = row.rows[0];
  if (!found) throw new HttpError(404, 'WOODLAND_NOT_FOUND', 'Bosquet introuvable.');
  const all = woodlandTreeIndices({
    rc1:
      found.sourceKey === null
        ? null
        : {
            sourceKey: found.sourceKey,
            treeIndices: found.treeIndices ?? [],
            removedIndices: found.removedIndices ?? [],
          },
    variantSeed: found.variantSeed,
    initialAmount: found.initialAmount === null ? null : Number(found.initialAmount),
  });
  const members = new Set(all);
  return {
    all,
    designated: designation ? designation.filter((i) => members.has(i)) : all,
    records: new Map(found.trees.map((t) => [t.treeIndex, treeRecord(t)])),
  };
}

/** Wood on the designated trees of a case at `at`. */
export async function designatedWood(
  tx: Transaction<Database>,
  worldId: string,
  featureId: string,
  designation: readonly number[],
  at: Date,
) {
  const trees = await readWoodlandTrees(tx, worldId, featureId, designation, at);
  return trees.designated.reduce((sum, index) => sum + treeWood(trees.records.get(index), at.getTime()).remaining, 0);
}

export type WoodWork =
  /** A lot of wood (1 to 100) on one tree, or the removal of one without wood (0). */
  | { kind: 'lot'; treeIndex: number; amount: number }
  /** What is left on the queued trees is held by other lots. */
  | { kind: 'wait' }
  /** Only removals the village has no right to are left. */
  | { kind: 'access' }
  /** Nothing left to do on the queued trees. */
  | { kind: 'done' };

/** Next work of a queued case at `at` (`planQueue`): the wood of its trees
 * first, then its removals one by one. With `caseAvailable` (the case's free
 * wood, as departures check it), a lot never takes more than the case holds:
 * admission and departure share one bound, so a lot admitted is a lot that can
 * leave. `canRemove`: the right of the village on a tree; all of them without it. */
export function nextWoodWork(
  { records }: Pick<WoodlandTrees, 'records'>,
  plan: Pick<QueuePlan, 'cut' | 'remove'>,
  at: Date,
  caseAvailable?: number,
  canRemove?: (treeIndex: number) => boolean,
): WoodWork {
  const now = at.getTime(),
    lot = nextWoodLot(plan.cut, records, now);
  if (lot) {
    if (caseAvailable === undefined) return { kind: 'lot', ...lot };
    const amount = Math.min(lot.amount, Math.floor(caseAvailable));
    return amount >= 1 ? { kind: 'lot', treeIndex: lot.treeIndex, amount } : { kind: 'wait' };
  }
  if (plan.cut.some((i) => treeWood(records.get(i), now).remaining > 0)) return { kind: 'wait' };
  const removal = nextRemoval(plan.remove, records, now, canRemove);
  if (removal === 'access') return { kind: 'access' };
  if (removal !== null) return { kind: 'lot', treeIndex: removal, amount: 0 };
  return plan.remove.some((i) => treeWood(records.get(i), now).state !== 'removed')
    ? { kind: 'wait' }
    : { kind: 'done' };
}

/** Reserves a lot on its tree and on the case, before the lot is recorded. The
 * caller holds the case lock; the tree row is taken after it. The tree is read
 * again at `through`: one that rotted, grew back or was taken meanwhile refuses
 * the departure (409), it does not fail the wake.
 *
 * Wood: the first lot fells a standing tree. A tree adult again starts its next
 * generation, and the case gains what it regained: 500, less the rest of a
 * trunk that had rotted, still counted there. Removal (0): the wood lost in a
 * rotten trunk leaves the case, credited to nobody, and the tree is dated from
 * its exhaustion; both revisions move, so that everyone sees the tree held. */
export async function reserveWoodLot(
  tx: Transaction<Database>,
  worldId: string,
  featureId: string,
  lot: { treeIndex: number; amount: number },
  through: Date,
) {
  const { treeIndex, amount } = lot;
  const row = (
    await sql<{ stored: number; tree: RawTreeRecord }>`select t.remaining_amount as stored,
        jsonb_build_object(${foldedTree},'stumpRemoved',t.stump_removed_at is not null) as tree
      from woodland_trees t cross join ${undebitedLots(sql`${through}::timestamptz`)}
      where t.world_id=${worldId} and t.feature_id=${featureId} and t.tree_index=${treeIndex}
      for update of t`.execute(tx)
  ).rows[0];
  const record = row && treeRecord(row.tree),
    stored = row?.stored ?? WOOD_PER_TREE,
    wood = treeWood(record, through.getTime());
  const free =
    amount > 0
      ? wood.available >= amount
      : record !== undefined &&
        wood.state !== 'removed' &&
        wood.remaining === 0 &&
        record.reservedAmount === 0 &&
        !record.hold;
  if (!free) throw new HttpError(409, 'DEPOSIT_FULLY_COMMITTED', 'Lot indisponible.');
  /** What the stored wood of the case catches up with. */
  let gained = 0;
  if (!record)
    await tx
      .insertInto('woodlandTrees')
      .values({
        worldId,
        featureId,
        treeIndex,
        remainingAmount: WOOD_PER_TREE,
        reservedAmount: amount,
        felledAt: through,
        workedAt: through,
        updatedAt: through,
      })
      .execute();
  else {
    if (wood.regrown) gained = WOOD_PER_TREE - stored;
    else if (amount === 0) gained = -stored;
    const tree = await tx
      .updateTable('woodlandTrees')
      .set({
        ...(wood.regrown
          ? {
              remainingAmount: WOOD_PER_TREE,
              reservedAmount: amount,
              generation: sql`generation + 1`,
              felledAt: through,
              workedAt: through,
            }
          : amount > 0
            ? { reservedAmount: sql`reserved_amount + ${amount}`, workedAt: sql`coalesce(worked_at, updated_at)` }
            : stored > 0
              ? {
                  remainingAmount: 0,
                  workedAt: new Date(Math.min(Date.parse(record.workedAt) + TRUNK_GONE_MS, through.getTime())),
                }
              : { workedAt: sql`coalesce(worked_at, updated_at)` }),
        revision: sql`revision + 1`,
        updatedAt: through,
      })
      .where('worldId', '=', worldId)
      .where('featureId', '=', featureId)
      .where('treeIndex', '=', treeIndex)
      .where('stumpRemovedAt', 'is', null)
      .executeTakeFirst();
    if (Number(tree.numUpdatedRows) !== 1) throw new Error('Woodland tree reservation invariant failed');
  }
  const reserved = await tx
    .updateTable('woodlandDeposits')
    .set({
      remainingAmount: sql`remaining_amount + ${gained}::bigint`,
      reservedAmount: sql`reserved_amount + ${amount}::bigint`,
      revision: sql`revision + 1`,
      updatedAt: sql`statement_timestamp()`,
    })
    .where('worldId', '=', worldId)
    .where('featureId', '=', featureId)
    .where('cleared', '=', false)
    .where(sql<boolean>`remaining_amount + ${gained}::bigint - reserved_amount >= ${amount}::bigint`)
    .executeTakeFirst();
  if (Number(reserved.numUpdatedRows) !== 1) throw new Error('Woodland reservation invariant failed');
}

/** The owner debits its own lot at its deadline: the tree loses the wood (or its
 * stump), the case its sum, the cut counter gains the lot. The tree is dated from
 * the latest of its lots: villages debit theirs late, in any order. A lot already
 * folded by the former shared materialization only credits its village. Clears the
 * case when its last stump is gone. The caller holds the village and case locks. */
export async function debitWoodLot(
  tx: Transaction<Database>,
  extraction: {
    worldId: string;
    featureId: string;
    id: string;
    treeIndex: number | null;
    reservedAmount: string | number;
    woodDebitedAt: Date | null;
  },
  through: Date,
) {
  if (extraction.woodDebitedAt) return;
  const { worldId, featureId } = extraction,
    amount = Number(extraction.reservedAmount);
  if (extraction.treeIndex !== null) {
    const tree = await tx
      .updateTable('woodlandTrees')
      .set(
        amount > 0
          ? {
              remainingAmount: sql`remaining_amount - ${amount}`,
              reservedAmount: sql`reserved_amount - ${amount}`,
              workedAt: sql`greatest(coalesce(worked_at, updated_at), ${through}::timestamptz)`,
              revision: sql`revision + 1`,
              updatedAt: through,
            }
          : {
              stumpRemovedAt: through,
              workedAt: sql`coalesce(worked_at, updated_at)`,
              revision: sql`revision + 1`,
              updatedAt: through,
            },
      )
      .where('worldId', '=', worldId)
      .where('featureId', '=', featureId)
      .where('treeIndex', '=', extraction.treeIndex)
      .where('stumpRemovedAt', 'is', null)
      .where((eb) =>
        amount > 0
          ? eb.and([eb('reservedAmount', '>=', amount), eb('remainingAmount', '>=', amount)])
          : eb.and([eb('remainingAmount', '=', 0), eb('reservedAmount', '=', 0)]),
      )
      .executeTakeFirst();
    if (Number(tree.numUpdatedRows) !== 1) throw new Error('Woodland tree debit invariant failed');
  }
  const debited = await tx
    .updateTable('woodlandDeposits')
    .set({
      remainingAmount: sql`remaining_amount - ${amount}::bigint`,
      reservedAmount: sql`reserved_amount - ${amount}::bigint`,
      cutAmount: sql`cut_amount + ${amount}::bigint`,
      revision: sql`revision + 1`,
      updatedAt: through,
    })
    .where('worldId', '=', worldId)
    .where('featureId', '=', featureId)
    .where('reservedAmount', '>=', String(amount))
    .where('remainingAmount', '>=', String(amount))
    .executeTakeFirst();
  if (Number(debited.numUpdatedRows) !== 1) throw new Error('Woodland debit invariant failed');
  await tx
    .updateTable('depositExtractions')
    .set({ woodDebitedAt: through })
    .where('worldId', '=', worldId)
    .where('id', '=', extraction.id)
    .execute();
  if (amount === 0 || extraction.treeIndex === null) await clearWhenBare(tx, worldId, featureId, through);
}

/** A case becomes buildable once no tree and no stump is left on it: it is
 * cleared, its trunks leave the navigation and its occupancy goes. */
async function clearWhenBare(tx: Transaction<Database>, worldId: string, featureId: string, through: Date) {
  if (await isBare(tx, worldId, featureId, through)) await clearCase(tx, worldId, featureId, through);
}

/** Every place of the case emptied, its removals debited by their village. */
async function isBare(tx: Transaction<Database>, worldId: string, featureId: string, at: Date) {
  const { all, records } = await readWoodlandTrees(tx, worldId, featureId, null, at);
  return all.every((i) => treeWood(records.get(i), at.getTime()).state === 'removed');
}

async function clearCase(tx: Transaction<Database>, worldId: string, featureId: string, through: Date) {
  const cleared = await tx
    .updateTable('woodlandDeposits')
    .set({ cleared: true, revision: sql`revision+1`, updatedAt: through })
    .where('worldId', '=', worldId)
    .where('featureId', '=', featureId)
    .where('cleared', '=', false)
    .executeTakeFirst();
  if (!Number(cleared.numUpdatedRows)) return;
  await tx
    .deleteFrom('worldCellOccupancies')
    .where('worldId', '=', worldId)
    .where('featureId', '=', featureId)
    .where('buildingId', 'is', null)
    .execute();
  await tx
    .updateTable('worldFeatures')
    .set({ state: 'depleted', updatedAt: sql`${through}` })
    .where('worldId', '=', worldId)
    .where('id', '=', featureId)
    .execute();
}

/** Finishes the clearing of a case already bare of trees and stumps. The caller
 * holds the village and case locks; removing a stump is a lot, not this call. */
export async function clearWoodland(tx: Transaction<Database>, worldId: string, featureId: string, through: Date) {
  const wood = await tx
    .selectFrom('woodlandDeposits')
    .select('cleared')
    .where('worldId', '=', worldId)
    .where('featureId', '=', featureId)
    .executeTakeFirst();
  if (!wood) throw new HttpError(404, 'WOODLAND_NOT_FOUND', 'Bosquet introuvable.');
  if (wood.cleared) return;
  if (!(await isBare(tx, worldId, featureId, through)))
    throw new HttpError(
      409,
      'WOODLAND_NOT_CLEARABLE',
      'Abattez chaque arbre et retirez chaque souche avant de défricher.',
    );
  await clearCase(tx, worldId, featureId, through);
}

/** A validated construction claims a liberated woodland cell permanently. Since
 * a case stays occupied until cleared, this only settles cells freed before the
 * tree as harvest unit (docs/SPEC-BOIS-ARBRE-UNITE.md). */
export async function claimWoodlandCell(tx: Transaction<Database>, worldId: string, cellX: number, cellY: number) {
  await tx
    .updateTable('woodlandDeposits')
    .set({
      cleared: true,
      remainingAmount: sql`reserved_amount`,
      revision: sql`revision+1`,
      updatedAt: sql`statement_timestamp()`,
    })
    .where('worldId', '=', worldId)
    .where('cellX', '=', cellX)
    .where('cellY', '=', cellY)
    .where('cleared', '=', false)
    .execute();
}

import {
  designatedQueue,
  planQueue,
  seenTrees,
  type QueueDesignation,
  type QueuePlan,
  type SeenTree,
  type WoodMode,
} from '@arbestra/contracts';
import type { Transaction } from 'kysely';
import type { Database } from '../../database/schema.js';
import type { VillageEconomy } from '../villages/reconcile-economy.js';
import { readWoodlandTrees, type WoodlandTrees } from './woodland.js';

/** The queue of wood cases against trees that rot and grow back
 * (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md §5): each share remembers the trees as
 * its gesture found them (`planQueue`), and an order that lost its object is
 * dropped and told to the player. Writes under the village and case locks. */

/** A gesture that queues wood. `at`: when the player made it, never after the
 * bound of the transaction that queues it. */
export interface QueueGesture {
  commandId: string | null;
  mode: WoodMode;
  at: Date;
}

/** The share a gesture queues on a case. `whole`: it named no tree, even if the
 * trees it adds are listed. A removal holds for the trees as they were at the
 * gesture, so that a young tree become adult before the worker comes is not cut;
 * those written since then are taken as they are now. A cut takes the trees as
 * they are now: its receipt has just checked their wood. */
export async function gestureShare(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  featureId: string,
  { all, records }: WoodlandTrees,
  gesture: QueueGesture,
  target: { treeIndices: number[] | null; whole?: boolean },
): Promise<QueueDesignation> {
  const { treeIndices } = target,
    now = economy.through.getTime(),
    at = Math.min(gesture.at.getTime(), now);
  let seen: SeenTree[] | undefined;
  if (gesture.mode === 'cut' || at === now) seen = seenTrees(treeIndices, all, records, now);
  else {
    const written = new Set(
      (
        await tx
          .selectFrom('woodlandTrees')
          .select('treeIndex')
          .where('worldId', '=', economy.worldId)
          .where('featureId', '=', featureId)
          .where('updatedAt', '>', new Date(at))
          .execute()
      ).map((tree) => tree.treeIndex),
    );
    const named = treeIndices ?? all;
    seen = [
      ...(seenTrees(
        named.filter((index) => !written.has(index)),
        all,
        records,
        at,
      ) ?? []),
      ...(seenTrees(
        named.filter((index) => written.has(index)),
        all,
        records,
        now,
      ) ?? []),
    ];
  }
  return {
    commandId: gesture.commandId,
    mode: gesture.mode,
    treeIndices,
    at: new Date(at).toISOString(),
    ...(target.whole || treeIndices === null ? { whole: true as const } : {}),
    ...(seen?.length ? { seen } : {}),
  };
}

/** A removal that waited to be processed may already have lost its object: its
 * young trees become adult since the gesture are dropped here, told like those of
 * the queue, before the receipt promises their wood. Returns the trees left to
 * queue (null: the whole case; empty: none). */
export async function dropOutgrown(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  featureId: string,
  gesture: QueueGesture,
  target: { treeIndices: number[] | null; whole?: boolean },
): Promise<number[] | null> {
  if (gesture.mode === 'cut' || gesture.at >= economy.through) return target.treeIndices;
  const trees = await readWoodlandTrees(tx, economy.worldId, featureId, null, economy.through),
    share = await gestureShare(tx, economy, featureId, trees, gesture, target),
    plan = planQueue([share], trees.all, trees.records, economy.through.getTime());
  if (!plan.changed) return target.treeIndices;
  await recordDrops(tx, economy, featureId, plan.dropped);
  return plan.designations[0]?.treeIndices ?? [];
}

/** The columns of a target for its shares. */
export function queueColumns(designations: readonly QueueDesignation[], all: readonly number[]) {
  return { ...designatedQueue(designations, all), designations: [...designations] };
}

/** Writes a changed plan: the target keeps the trees still ordered, and each
 * drop is recorded once, in the same transaction. Returns the columns written.
 * Never called by a preview or a read. */
export async function applyQueuePlan(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  target: { worksiteId: string; featureId: string },
  plan: QueuePlan,
  all: readonly number[],
) {
  const columns = queueColumns(plan.designations, all);
  await tx
    .updateTable('extractionWorksiteTargets')
    .set({ ...columns, designations: JSON.stringify(columns.designations) })
    .where('worldId', '=', economy.worldId)
    .where('worksiteId', '=', target.worksiteId)
    .where('featureId', '=', target.featureId)
    .where('status', '=', 'pending')
    .execute();
  await recordDrops(tx, economy, target.featureId, plan.dropped);
  return columns;
}

/** One line per gesture and reason: its trees in ascending order, each once. */
async function recordDrops(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  featureId: string,
  dropped: QueuePlan['dropped'],
) {
  const lines = new Map<string, QueuePlan['dropped']>();
  for (const drop of dropped) {
    const key = [drop.mode, drop.reason, drop.commandId].join(':');
    lines.set(key, [...(lines.get(key) ?? []), drop]);
  }
  if (lines.size)
    await tx
      .insertInto('woodDroppedRequests')
      .values(
        [...lines.values()].map((drops) => ({
          worldId: economy.worldId,
          villageId: economy.villageId,
          featureId,
          treeIndices: [...new Set(drops.map((drop) => drop.treeIndex))].sort((a, b) => a - b),
          gesture: drops[0]!.mode,
          reason: drops[0]!.reason,
          commandId: drops[0]!.commandId,
          droppedAt: economy.through,
        })),
      )
      .execute();
}

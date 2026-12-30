import { randomUUID } from 'node:crypto';
import { spatialTransaction } from '../worlds/spatial-locks.js';
import { isDeepStrictEqual } from 'node:util';
import { type Kysely } from 'kysely';
import { canonicalWoodTrees } from '@arbestra/contracts';
import type { HarvestIntent, HarvestReceipt, ExploitationRequest } from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { HttpError } from '../../errors.js';
import { ownedVillage, prepareExploitation, prepareWorksiteSelection } from './service.js';
import { beginVillageEconomy } from './reconcile-economy.js';
import { WAKE_EXTRACTION_WORKSITE_TASK } from '../deposits/worksites.js';
import { appendPoolTargets } from '../deposits/extraction-pools.js';
import { dropOutgrown, type QueueGesture } from '../deposits/wood-queue.js';
import { readStoneDeposit } from '../deposits/stone-extractions.js';
import { designatedWood, woodDesignations } from '../deposits/woodland.js';
import { materializeCohorts } from '../population/work.js';
import { normalizeCell } from '../worlds/coordinates.js';

/** The canonical form of an intent, compared on replay. Cases are sorted;
 * designated trees keep the player's order (docs/SPEC-BOIS-ARBRE-UNITE.md),
 * and an intent without designation keeps its historical form. */
export function canonicalHarvestIntent(raw: HarvestIntent, village: { widthCells: number; heightCells: number }) {
  const wood = [...new Set(raw.wood.map((id) => id.toLowerCase()))].sort();
  woodDesignations(wood, raw.woodTrees);
  const woodTrees = canonicalWoodTrees(raw.woodTrees);
  const request: HarvestIntent = {
    commandId: raw.commandId.toLowerCase(),
    gardens: [
      ...new Map(
        raw.gardens.map((c) => {
          const p = {
            cellX: normalizeCell(c.cellX, village.widthCells),
            cellY: normalizeCell(c.cellY, village.heightCells),
          };
          return [`${p.cellX}:${p.cellY}`, p];
        }),
      ).values(),
    ].sort((a, b) => a.cellX - b.cellX || a.cellY - b.cellY),
    wood,
    ...(woodTrees ? { woodTrees } : {}),
    // Cutting keeps the historical form of an intent.
    ...(raw.woodMode === 'clear' ? { woodMode: 'clear' as const } : {}),
    stone: [...new Set(raw.stone.map((id) => id.toLowerCase()))].sort(),
  };
  return request;
}

/** A receipt confirms durable targets, not delivered stock or an immediate departure.
 * Existing admission/worker code chooses teams, routes and lots after commit.
 * `gestureAt`: when the player made the gesture, if it waited to be processed.
 */
export async function acceptHarvestIntent(
  db: Kysely<Database>,
  accountId: string,
  worldSlug: string,
  villageId: string,
  raw: HarvestIntent,
  gestureAt?: Date,
): Promise<HarvestReceipt> {
  return spatialTransaction(db, async (tx) => {
    const village = await ownedVillage(tx, accountId, worldSlug, villageId);
    const request = canonicalHarvestIntent(raw, village);
    const economy = await beginVillageEconomy(
      tx,
      village.worldId,
      villageId,
      undefined,
      [],
      [...request.wood, ...request.stone],
    );
    const previous = await tx
      .selectFrom('harvestIntents')
      .selectAll()
      .where('worldId', '=', village.worldId)
      .where('villageId', '=', villageId)
      .where('commandId', '=', request.commandId)
      .executeTakeFirst();
    if (previous) {
      if (!isDeepStrictEqual(previous.request, request))
        throw new HttpError(409, 'COMMAND_ID_CONFLICT', 'Cette intention a déjà été utilisée différemment.');
      return previous.receipt;
    }
    if (!request.gardens.length && !request.wood.length && !request.stone.length)
      throw new HttpError(400, 'HARVEST_EMPTY', 'Aucune ressource désignée.');
    const receipt: HarvestReceipt = { commandId: request.commandId, accepted: [], refused: [] };
    // A gesture cancelled before it was processed never queues its wood
    // (slice 2e). Both sides decide under the village lock.
    const cancelled = await tx
      .selectFrom('harvestIntentCancellations')
      .select('commandId')
      .where('worldId', '=', village.worldId)
      .where('villageId', '=', villageId)
      .where('commandId', '=', request.commandId)
      .executeTakeFirst();
    const woodMode = request.woodMode ?? 'cut';
    const cohorts = await materializeCohorts(tx, village.worldId, villageId, economy.through);
    const cap = Math.max(
      1,
      Math.min(
        21,
        cohorts.reduce((n, c) => n + c.memberCount, 0),
      ),
    );
    const { woodTrees: _designation, woodMode: _mode, ...targets } = request;
    void _designation;
    void _mode;
    const command: ExploitationRequest = {
      ...targets,
      workerCap: cap,
      durationMs: null,
      cohortId: null,
      woodMode,
      initialAdmission: 'allow-wait',
    };
    let gardenPlan: Awaited<ReturnType<typeof prepareExploitation>>['plan'] = null;
    if (request.gardens.length) {
      const prepared = await prepareExploitation(tx, village, economy, accountId, { ...command, wood: [], stone: [] });
      command.gardens = prepared.preview.gardens;
      gardenPlan = prepared.plan;
      receipt.refused.push(...prepared.preview.excluded);
      const { projectGardenPlots } = await import('./economy.js');
      const plots = await projectGardenPlots(tx, village.worldId, villageId, economy.through, command.gardens);
      for (const cell of command.gardens) {
        const plot = plots.find((p) => p.cellX === cell.cellX && p.cellY === cell.cellY);
        if (!plot) throw Error('Garden plot without production');
        receipt.accepted.push({
          key: `garden:${cell.cellX}:${cell.cellY}`,
          ...cell,
          resource: 'carrot',
          amount: Math.floor(plot.amount),
        });
      }
    }
    const queued: Record<
      'wood' | 'stone',
      Array<{ featureId: string; treeIndices?: number[] | null; whole?: boolean }>
    > = { wood: [], stone: [] };
    // Each wood target records this gesture's share: a cancellation withdraws it.
    const gesture: QueueGesture = {
      commandId: request.commandId,
      mode: woodMode,
      at: gestureAt ?? economy.through,
    };
    const named = new Set(request.woodTrees?.map((entry) => entry.featureId));
    for (const family of ['wood', 'stone'] as const) {
      if (family === 'wood' && cancelled) {
        receipt.refused.push(...request.wood.map((key) => ({ key, reason: 'cancelled' })));
        command.wood = [];
        continue;
      }
      // Wood: designated trees join the queue, even on a case already queued,
      // for their wood or for clearing (slice 2e).
      const selection = await prepareWorksiteSelection(
        tx,
        village,
        economy,
        {
          commandId: request.commandId,
          mode: family === 'wood' ? woodMode : 'extract',
          workerCap: 10,
          featureIds: request[family],
          ...(family === 'wood' && request.woodTrees ? { woodTrees: request.woodTrees } : {}),
        },
        family === 'wood',
      );
      const included: typeof selection.included = [];
      for (const target of selection.included) {
        const whole = !named.has(target.featureId);
        let treeIndices = target.treeIndices ?? null;
        if (family === 'wood') {
          treeIndices = await dropOutgrown(tx, economy, target.featureId, gesture, { treeIndices, whole });
          if (treeIndices && !treeIndices.length) continue;
        }
        queued[family].push({ featureId: target.featureId, treeIndices, whole });
        included.push(treeIndices ? { ...target, treeIndices } : target);
      }
      command[family] = included.map((i) => i.featureId);
      receipt.refused.push(
        ...selection.excluded.map((i) => ({
          key: i.featureId,
          reason: i.reason,
          ...(i.treeIndex !== undefined ? { treeIndex: i.treeIndex } : {}),
          ...(i.adultAt !== undefined ? { adultAt: i.adultAt } : {}),
        })),
      );
      for (const target of included) {
        const deposit = await readStoneDeposit(tx, village.worldId, target.featureId);
        receipt.accepted.push({
          key: target.featureId,
          cellX: target.cellX,
          cellY: target.cellY,
          resource: family,
          ...(target.treeIndices
            ? {
                amount: await designatedWood(
                  tx,
                  village.worldId,
                  target.featureId,
                  target.treeIndices,
                  economy.through,
                ),
                treeIndices: target.treeIndices,
              }
            : { amount: Math.max(0, deposit.remainingAmount) }),
          ...(family === 'wood' && woodMode === 'clear' ? { woodMode } : {}),
        });
      }
    }
    let orderId: string | null = null;
    if (receipt.accepted.length) {
      if (gardenPlan) {
        const order = await tx
          .insertInto('exploitationOrders')
          .values({
            worldId: village.worldId,
            villageId,
            commandId: request.commandId,
            request: JSON.stringify(command),
            workerCap: cap,
            confirmedAt: economy.through,
            deadline: null,
            cohortId: null,
            initialRemaining: 0,
            gardenStatus: 'pending',
            gardenPlan: JSON.stringify(gardenPlan),
            nextWakeAt: null,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        orderId = order.id;
      }
      for (const family of ['wood', 'stone'] as const)
        if (queued[family].length) {
          await appendPoolTargets(tx, economy, family, queued[family], family === 'wood' ? gesture : undefined);
        }
      if (gardenPlan)
        await tx
          .insertInto('scheduledTasks')
          .values({
            worldId: village.worldId,
            taskType: WAKE_EXTRACTION_WORKSITE_TASK,
            subjectId: randomUUID(),
            payload: { exploitationOrderId: orderId },
            dueAt: economy.through,
            availableAt: economy.through,
            completedAt: null,
            lastError: null,
          })
          .execute();
    }
    await tx
      .insertInto('harvestIntents')
      .values({
        worldId: village.worldId,
        villageId,
        commandId: request.commandId,
        request: JSON.stringify(request),
        receipt: JSON.stringify(receipt),
        orderId,
        createdAt: economy.through,
      })
      .execute();
    return receipt;
  });
}

import { randomUUID } from '../random-uuid';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  desireChunkDrift,
  desirePathsFromSyncV2,
  NO_DESIRE_PATHS,
  visibleSyncV2Scope,
  villageStateFromSyncV2,
  VILLAGE_PRESENTATION_COMPONENTS,
  type DesirePaths,
  type ExpeditionReceipt,
  type HarvestReceipt,
  type HeldPresentation,
  type HudWorkforceIntent,
  type HudWorkforceState,
  type PathSource,
  type PresentedVillage,
  type ProcessingCommand,
  type ProcessingOrder,
  type SyncV2Batch,
  type SyncV2ExpeditionReceipt,
  type SyncV2HarvestReceipt,
  type SyncV2State,
  type VillageState,
} from '@arbestra/contracts';
import type { TimedVillageState } from './client';
import { SyncV2HttpError, SyncV2Transport } from './sync-v2-transport';
import { SyncV2Outdated, SyncV2SessionExpired } from './sync-v2-session';
import { SpacedRetry } from './reconnect';
import { serverClock } from './server-clock';
import { adoptInitialSyncV2, SYNC_V2_VILLAGE_INCLUDE } from './sync-v2-initial';
import { hudFromVillage, type HudSettlement } from '../ui/hud-intents';

/** Newest first, like the historical snapshot. The private stream keeps
 * terminal orders as values, so the latest outcome stays displayable. */
export function processingOrdersV2(state: SyncV2State): ProcessingOrder[] {
  const scope = state.scopes.get(`village:${state.villageId}`);
  if (!scope) return [];
  const orders: ProcessingOrder[] = [];
  for (const [key, value] of visibleSyncV2Scope(scope))
    if (key.startsWith('processingOrders:')) orders.push(value as ProcessingOrder);
  return orders.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id));
}

/** Receipts of the intent workflows the private stream carries (migration 079):
 * expeditions oldest first, harvest gestures in no particular order. Null while
 * the village's private stream is not loaded. */
export function receiptsV2(
  state: SyncV2State,
): { expeditions: ExpeditionReceipt[]; harvests: HarvestReceipt[] } | null {
  const scope = state.scopes.get(`village:${state.villageId}`);
  if (!scope) return null;
  const expeditions: ExpeditionReceipt[] = [],
    harvests: HarvestReceipt[] = [];
  for (const [key, value] of visibleSyncV2Scope(scope))
    if (key.startsWith('expeditionReceipts:')) expeditions.push((value as SyncV2ExpeditionReceipt).receipt);
    else if (key.startsWith('harvestReceipts:')) harvests.push((value as SyncV2HarvestReceipt).receipt);
  expeditions.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.commandId.localeCompare(b.commandId));
  return { expeditions, harvests };
}
/** Revision of the market's offer index (stream offers/all), its epoch included
 * so that a replaced stream counts as a change. The index carries no offer: it
 * only says that the offer pages changed. Null while that stream is not loaded. */
export function offerIndexRevision(state: SyncV2State): string | null {
  const scope = state.scopes.get('offers:all');
  return scope ? `${scope.epoch}:${scope.revision}` : null;
}
/** A delta which changes nothing but the offer index: the village shows and
 * derives nothing from it, so it projects no state and reads no presentation.
 * A stream batch lists every subscribed stream, the unchanged ones with no
 * change: only the streams that changed count. */
export const offersOnlyBatch = (batch: SyncV2Batch): boolean => changesOnly(batch, 'offers');
/** The same for the desire path chunks: a village that does not draw them
 * (`pathSource` is not `desire`, the default) renders nothing for a delta of
 * theirs alone; one that does draws them again (`desireRendersVillage`).
 * `desirePaths()` reads the session's latest state whenever it is asked. */
export const desireOnlyBatch = (batch: SyncV2Batch): boolean => changesOnly(batch, 'desire');
/** Whether a batch that changes nothing but desire chunks renders the village. */
export const desireRendersVillage = (presentation: Pick<PresentedVillage, 'pathSource'>): boolean =>
  presentation.pathSource === 'desire';
/**
 * The desire chunks a session holds against the ones the village's window needs (slice T3c): the
 * server picks them at a bootstrap, so a window that grew since needs another one. Returns a check
 * to call with each projected state, true when the session should be reopened. One reopening per
 * distinct set of wanted chunks: a set that did not change what the session holds (a chunk the
 * server drops, a window beyond the cap) is not asked for again, so there is no loop; the memory
 * is cleared once the session holds what the window wants, so a window that comes back to an
 * earlier set is served again. Nothing happens for a village that does not draw desire paths.
 */
export function desireChunkWatch(): (
  state: Pick<SyncV2State, 'subscribedScopes'>,
  village: {
    pathSource?: PathSource | undefined;
    region: Pick<VillageState['region'], 'originCellX' | 'originCellY' | 'width' | 'height'>;
    world: Pick<VillageState['world'], 'widthCells' | 'heightCells' | 'chunkSize'>;
  },
) => boolean {
  let requested: string | null = null;
  return (state, village) => {
    if (village.pathSource !== 'desire') return false;
    const wanted = desireChunkDrift(state.subscribedScopes, village.region, village.world);
    if (!wanted) {
      requested = null;
      return false;
    }
    const key = wanted.join(' ');
    if (key === requested) return false;
    requested = key;
    return true;
  };
}
function changesOnly(batch: SyncV2Batch, kind: SyncV2Batch['groups'][number]['stream']['kind']): boolean {
  if (batch.coverage === 'scope-snapshot') return false;
  const changed = batch.groups.filter((group) =>
    group.changes.some((change) => change.upsert.length > 0 || change.remove.length > 0),
  );
  return changed.length > 0 && changed.every((group) => group.stream.kind === kind);
}
/** The previous list when nothing changed, so that a batch which carries no
 * receipt does not render the village again. */
function sameList<T>(previous: T[] | null, next: T[]): T[] {
  return previous && previous.length === next.length && previous.every((item, i) => item === next[i]) ? previous : next;
}

export function processingCommandBuilding(
  command: ProcessingCommand,
  orders: readonly ProcessingOrder[],
): string | null {
  return 'buildingId' in command
    ? command.buildingId
    : (orders.find((order) => order.id === command.orderId)?.buildingId ?? null);
}

export interface ConfirmedPlacement {
  buildingId: string;
  buildingType: string;
  anchor: { cellX: number; cellY: number };
  cells: ReadonlyArray<{ cellX: number; cellY: number }>;
}
/** The footprint the server just confirmed, shown before the recomputed
 * presentation (whose travel network can take a few hundred ms) arrives.
 * Same roles and state as the server for a new building under construction.
 * These cells are the client's, not a version of the server's: the copy forgets
 * theirs, so that the next read asks for them.
 * Null when it cannot be shown faithfully: a garden may merge with others,
 * and an unknown cell means the client's window is stale. */
export function presentationWithPlacement(
  { presentation, versions }: HeldPresentation,
  placed: ConfirmedPlacement,
): HeldPresentation | null {
  if (placed.buildingType === 'garden') return null;
  const key = (cell: { cellX: number; cellY: number }) => `${cell.cellX}:${cell.cellY}`,
    footprint = new Set(placed.cells.map(key));
  const anchor = key(placed.anchor);
  if (!footprint.has(anchor) || presentation.cells.filter((cell) => footprint.has(key(cell))).length !== footprint.size)
    return null;
  const cells = presentation.cells.map((cell) =>
    !footprint.has(key(cell))
      ? cell
      : {
          ...cell,
          canBuild: false,
          displaysBuilding: key(cell) === anchor,
          footprint: {
            buildingId: placed.buildingId,
            buildingType: placed.buildingType as NonNullable<typeof cell.footprint>['buildingType'],
            role: key(cell) === anchor ? ('anchor' as const) : ('extension' as const),
            state: 'reserved' as const,
          },
        },
  );
  const kept = { ...versions };
  delete kept.cells;
  return { presentation: { ...presentation, cells }, versions: kept };
}

/** Whether a batch changes the presentation beyond what an already
 * requested read covers. A read started after revision R reflects R: the
 * stream's later delivery of the same changes (after their ACK) is skipped.
 * A scope snapshot always rereads. */
/** Extractions only move woodland paths and deposit amounts: their reads can
 * wait. So does a building update (stock, buffer, supplies, upgrade) once its
 * footprint is known: `buildings` reports the building's economic rows too. */
export const PRESENTATION_EXTRACTION_DELAY_MS = 30_000;
export function presentationReadNeeded(
  batch: SyncV2Batch,
  covered: bigint | null,
): { needed: boolean; through: bigint | null; urgent: boolean; buildings: boolean } {
  if (batch.coverage === 'scope-snapshot') return { needed: true, through: null, urgent: true, buildings: false };
  let through: bigint | null = null,
    urgent = false,
    buildings = false;
  for (const group of batch.groups) {
    const structural = group.changes.filter(
      (change) =>
        (VILLAGE_PRESENTATION_COMPONENTS as readonly string[]).includes(change.component) &&
        (change.upsert.length > 0 || change.remove.length > 0),
    );
    if (!structural.length) continue;
    const revision = BigInt(group.toRevision);
    if (covered === null || revision > covered) {
      through = through === null || revision > through ? revision : through;
      // A removed building frees its cells at once.
      urgent ||= structural.some(
        (change) =>
          change.component !== 'extractions' && (change.component !== 'buildings' || change.remove.length > 0),
      );
      buildings ||= structural.some((change) => change.component === 'buildings');
    }
  }
  return { needed: through !== null, through, urgent, buildings };
}

/** Whether every building of the private stream already has its footprint
 * in the presentation, so the state can be shown before a reread. */
export function footprintsKnown(
  state: SyncV2State,
  villageId: string | undefined,
  presentation: PresentedVillage,
): boolean {
  const scope = state.scopes.get(`village:${villageId}`);
  if (!scope) return false;
  const placed = new Set(presentation.cells.flatMap((cell) => (cell.footprint ? [cell.footprint.buildingId] : [])));
  for (const [key] of visibleSyncV2Scope(scope))
    if (key.startsWith('buildings:') && !placed.has(key.slice(10))) return false;
  return true;
}

export type ProcessingV2Status = 'off' | 'starting' | 'ready' | 'unavailable';
type Options = {
  worldSlug: string;
  worldId: string | undefined;
  villageId: string | undefined;
  enabled: boolean;
  onState: (update: TimedVillageState) => void;
  onExpired: () => void;
  /** Sober, non-blocking message (e.g. village too large to synchronize). */
  onNotice?: (message: string) => void;
};

/** Message for a village whose snapshot exceeds the server bound. */
export function scopeTooLargeMessage(retryInMs: number): string {
  const seconds = Math.max(1, Math.round(retryInMs / 1000));
  const delay = seconds >= 60 ? `${Math.round(seconds / 60)} min` : `${seconds} s`;
  return `Village trop grand pour être synchronisé ; nouvel essai dans ${delay}.`;
}

/** One V2 transport per mounted village. When it cannot start (`unavailable`),
 * it tries again at a spaced cadence, and `retry` tries at once: the caller
 * shows the player a connection screen meanwhile, the game falls back on
 * nothing else. `outdated`: the page must be reloaded; the village stays as it
 * is and its gestures still leave. */
export function useVillageSyncV2({ worldSlug, worldId, villageId, enabled, onState, onExpired, onNotice }: Options) {
  const [status, setStatus] = useState<ProcessingV2Status>('off');
  const [villageReady, setVillageReady] = useState(false);
  // Final until the page is reloaded: the server runs another version than this page.
  const [outdated, setOutdated] = useState(false);
  const [orders, setOrders] = useState<ProcessingOrder[]>([]);
  // Null until the private stream is loaded: the receipts of the player's commands.
  const [expeditionReceipts, setExpeditionReceipts] = useState<ExpeditionReceipt[] | null>(null);
  const [harvestReceipts, setHarvestReceipts] = useState<HarvestReceipt[] | null>(null);
  // Revision of the shared offer index; the open market panel rereads its list when it moves.
  const [offersRevision, setOffersRevision] = useState<string | null>(null);
  const [unresolved, setUnresolved] = useState<ProcessingCommand[]>([]);
  // Each failed start schedules the next one by bumping `attempt`, which runs the effect again.
  const [attempt, setAttempt] = useState(0);
  const reconnect = useRef<SpacedRetry | null>(null);
  reconnect.current ??= new SpacedRetry(() => setAttempt((n) => n + 1));
  const transport = useRef<SyncV2Transport | null>(null);
  const expired = useRef(onExpired);
  expired.current = onExpired;
  const notice = useRef(onNotice);
  notice.current = onNotice;
  const accept = useRef(onState);
  accept.current = onState;
  const placed = useRef<(placement: ConfirmedPlacement) => void>(() => undefined);
  // The workforce HUD's basis after a confirmed gesture, read from the session.
  const hudBasis = useRef<(owner: SyncV2Transport) => HudWorkforceState | null>(() => null);
  // The desire paths of the subscribed chunks, read from the session on demand (the village
  // state carries them as its routes when it draws them, `pathSource: 'desire'`).
  const desireOf = useRef<() => DesirePaths>(() => NO_DESIRE_PATHS);
  useEffect(() => {
    const retrying = reconnect.current!;
    if (!enabled || !worldId || !villageId) {
      retrying.reset();
      setStatus('off');
      return;
    }
    let held: HeldPresentation | null = null,
      latest: { state: SyncV2State; observedAt: string } | null = null;
    // The village state projected from `latest`, kept for the workforce HUD.
    let projection: { source: object; state: VillageState } | null = null;
    // Highest private-stream revision a requested presentation read already
    // covers: the stream echo of an acknowledged command needs no second read.
    let covered: bigint | null = null;
    let loading = false,
      stale = false,
      lastRead = 0,
      // A provisional placement footprint: its real read never waits.
      placing = false,
      deferred: ReturnType<typeof setTimeout> | null = null;
    const publishReceipts = (state: SyncV2State) => {
      const receipts = receiptsV2(state);
      if (!receipts) return;
      setExpeditionReceipts((previous) => sameList(previous, receipts.expeditions));
      setHarvestReceipts((previous) => sameList(previous, receipts.harvests));
    };
    const watchDesireChunks = desireChunkWatch();
    const emit = () => {
      if (!held || !latest || transport.current !== current) return;
      const projected = villageStateFromSyncV2(latest.state, held.presentation, latest.observedAt);
      if (!projected) return;
      if (watchDesireChunks(latest.state, projected)) void current.resubscribe();
      projection = { source: latest, state: projected };
      accept.current({ state: projected, serverOffsetMs: serverClock.offsetMs });
      setVillageReady(true);
    };
    // Single flight; a structural change during a read triggers one more.
    const loadPresentation = async () => {
      if (loading) {
        stale = true;
        return;
      }
      loading = true;
      placing = false;
      if (deferred) clearTimeout(deferred);
      deferred = null;
      lastRead = Date.now();
      try {
        do {
          stale = false;
          held = await current.presentation(() => held);
        } while (stale && transport.current === current);
      } catch (error) {
        if (error instanceof SyncV2SessionExpired && transport.current === current) {
          current.close();
          expired.current();
          return;
        }
      } finally {
        loading = false;
      }
      emit();
    };
    // The session already holds a confirmed gesture's effects (applied before
    // its promise settles): the HUD basis is the state the session has now, at
    // the session's latest instant, whether or not it has been displayed yet.
    hudBasis.current = (owner) => {
      if (!latest || !held || transport.current !== owner) return null;
      const village =
        projection?.source === latest
          ? projection.state
          : villageStateFromSyncV2(latest.state, held.presentation, latest.observedAt);
      return village ? hudFromVillage(village) : null;
    };
    desireOf.current = () =>
      latest && transport.current === current ? desirePathsFromSyncV2(latest.state) : NO_DESIRE_PATHS;
    // A confirmed placement shows at once; the pending read replaces it.
    placed.current = (placement) => {
      const patched = held && presentationWithPlacement(held, placement);
      if (patched && transport.current === current) {
        held = patched;
        placing = true;
        emit();
      }
    };
    const handlers = {
      expired: () => expired.current(),
      outdated: () => setOutdated(true),
      onScopeTooLarge: (retryInMs: number | null) => {
        if (retryInMs !== null) notice.current?.(scopeTooLargeMessage(retryInMs));
      },
      publish: (state: SyncV2State, observedAt: string, batch: SyncV2Batch) => {
        setOffersRevision(offerIndexRevision(state));
        // An ACK carries its command time, possibly before the last delta.
        latest = { state, observedAt: latest && latest.observedAt > observedAt ? latest.observedAt : observedAt };
        // No village render for a market change (the panel rereads its own list), nor for desire
        // paths unless the village draws them (they are then its routes).
        const presentation = held?.presentation;
        if (presentation && offersOnlyBatch(batch)) return;
        if (presentation && desireOnlyBatch(batch)) {
          if (desireRendersVillage(presentation)) emit();
          return;
        }
        setOrders(processingOrdersV2(state));
        publishReceipts(state);
        const read = presentationReadNeeded(batch, covered);
        // Never show a building without its footprint: wait for the new read.
        if (read.needed || !presentation) {
          // A snapshot (possibly a new epoch) restarts the coverage.
          if (read.needed) covered = read.through;
          // On a big village, worksites start and end extractions continuously:
          // a full presentation read each time kept the server busy. Batch them.
          // A building without its footprint is never shown: read it now.
          const urgent =
            read.urgent ||
            placing ||
            (read.buildings && !!presentation && !footprintsKnown(state, villageId, presentation));
          if (presentation && read.needed && !urgent) {
            deferred ??= setTimeout(
              () => void loadPresentation(),
              Math.max(0, lastRead + PRESENTATION_EXTRACTION_DELAY_MS - Date.now()),
            );
          } else void loadPresentation();
          // An upgrade or a stock change keeps every footprint: show it now,
          // the read refreshes routes and cells. A new building still waits.
          if (presentation && footprintsKnown(state, villageId, presentation)) emit();
        } else emit();
      },
    };
    // The first village state already came from V2: adopt that session.
    const adopted = adoptInitialSyncV2(worldId, villageId);
    // Convoys are public world entities: the traffic stream shows them all.
    const current =
      adopted?.transport ??
      new SyncV2Transport(worldSlug, worldId, villageId, { include: SYNC_V2_VILLAGE_INCLUDE, ...handlers });
    transport.current = current;
    setVillageReady(false);
    const recover = async () => {
      const list = await current.recover().catch(() => current.pending());
      if (transport.current === current) setUnresolved(list);
    };
    if (adopted) {
      retrying.reset();
      current.rebind(handlers);
      held = adopted.held;
      const last = adopted.latest();
      latest = { state: last.state, observedAt: last.observedAt };
      setOrders(processingOrdersV2(last.state));
      publishReceipts(last.state);
      setOffersRevision(offerIndexRevision(last.state));
      setStatus('ready');
      emit();
      void recover();
    } else {
      // After a failed start the status stays `unavailable` until one succeeds:
      // the connection screen does not flicker between attempts.
      if (!retrying.failures) setStatus('starting');
      void (async () => {
        try {
          await current.start();
        } catch (error) {
          if (transport.current !== current) return;
          current.close();
          transport.current = null;
          if (error instanceof SyncV2SessionExpired) {
            retrying.reset();
            setStatus('off');
            expired.current();
          } else {
            setStatus('unavailable');
            // Another version of the server: trying again cannot help, only a reload.
            if (!(error instanceof SyncV2Outdated))
              retrying.failed(error instanceof SyncV2HttpError ? error.retryAfterMs : 0);
          }
          return;
        }
        if (transport.current !== current) return;
        retrying.reset();
        setStatus('ready');
        void recover();
      })();
    }
    return () => {
      retrying.cancel();
      if (deferred) clearTimeout(deferred);
      current.close();
      if (transport.current === current) transport.current = null;
      setOrders([]);
      setExpeditionReceipts(null);
      setHarvestReceipts(null);
      setOffersRevision(null);
      setUnresolved([]);
      setVillageReady(false);
    };
  }, [enabled, worldSlug, worldId, villageId, attempt]);
  const command = useCallback(async (command: ProcessingCommand) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    try {
      await current.processing(command);
    } finally {
      if (transport.current === current) setUnresolved(current.pending());
    }
  }, []);
  const discard = useCallback((commandId: string) => {
    const current = transport.current;
    if (!current) return;
    current.forget(commandId);
    setUnresolved(current.pending());
  }, []);
  const construct = useCallback((body: Parameters<SyncV2Transport['construct']>[0]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.construct(body).then((confirmation) => {
      if (confirmation.result.buildingId)
        placed.current({
          buildingId: confirmation.result.buildingId,
          buildingType: body.buildingType,
          anchor: { cellX: body.anchorCellX, cellY: body.anchorCellY },
          cells: body.cells,
        });
      return confirmation;
    });
  }, []);
  const upgrade = useCallback((buildingId: string, body: Parameters<SyncV2Transport['upgrade']>[1]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.upgrade(buildingId, body);
  }, []);
  const expand = useCallback((buildingId: string, body: Parameters<SyncV2Transport['expand']>[1]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.expand(buildingId, body);
  }, []);
  const hudWorkforce = useCallback(async (intent: HudWorkforceIntent): Promise<HudSettlement> => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    const confirmation = await current.hudWorkforce(intent);
    const hud = hudBasis.current(current);
    return {
      commandId: confirmation.commandId,
      affected: confirmation.result.affected,
      carrots: confirmation.result.carrots,
      ...(hud ? { hud } : {}),
    };
  }, []);
  const science = useCallback((command: Parameters<SyncV2Transport['science']>[0]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.science(command, randomUUID());
  }, []);
  const discoverSupplies = useCallback((buildingId: string) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.discoverSupplies(buildingId, randomUUID());
  }, []);
  const visitor = useCallback((command: Parameters<SyncV2Transport['visitor']>[0]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.visitor(command, randomUUID());
  }, []);
  const discoverCatEyes = useCallback(() => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.discoverCatEyes(randomUUID());
  }, []);
  const exploit = useCallback((request: Parameters<SyncV2Transport['exploit']>[0]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.exploit(request);
  }, []);
  const trade = useCallback((command: Parameters<SyncV2Transport['trade']>[0]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.trade(command);
  }, []);
  const changeWorksite = useCallback((id: string, change: Parameters<SyncV2Transport['changeWorksite']>[1]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.changeWorksite(id, change);
  }, []);
  const roadCells = useCallback((request: Parameters<SyncV2Transport['roadCells']>[0]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.roadCells(request);
  }, []);
  const terrainEdits = useCallback((request: Parameters<SyncV2Transport['terrainEdits']>[0]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.terrainEdits(request);
  }, []);
  const demolish = useCallback((request: Parameters<SyncV2Transport['demolish']>[0]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.demolish(request);
  }, []);
  const previewRoadCells = useCallback((body: Parameters<SyncV2Transport['previewRoadCells']>[0]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.previewRoadCells(body);
  }, []);
  const roadAnchors = useCallback((request: Parameters<SyncV2Transport['roadAnchors']>[0]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.roadAnchors(request);
  }, []);
  const previewRoadAnchors = useCallback((body: Parameters<SyncV2Transport['previewRoadAnchors']>[0]) => {
    const current = transport.current;
    if (!current) throw Error('Synchronisation indisponible.');
    return current.previewRoadAnchors(body);
  }, []);
  /** Immediate delta read, e.g. after a change the stream has not carried yet. */
  const refresh = useCallback(() => {
    transport.current?.reconnect();
  }, []);
  /** The player's retry of a start that failed. */
  const retry = useCallback(() => reconnect.current?.now(), []);
  /** The visible desire paths of the chunks the session subscribes to, as of its latest state. */
  const desirePaths = useCallback(() => desireOf.current(), []);
  return {
    status,
    outdated,
    villageReady,
    orders,
    expeditionReceipts,
    harvestReceipts,
    offersRevision,
    unresolved,
    command,
    discard,
    refresh,
    retry,
    desirePaths,
    construct,
    upgrade,
    expand,
    science,
    discoverSupplies,
    discoverCatEyes,
    visitor,
    exploit,
    trade,
    hudWorkforce,
    changeWorksite,
    roadCells,
    demolish,
    terrainEdits,
    previewRoadCells,
    roadAnchors,
    previewRoadAnchors,
  };
}

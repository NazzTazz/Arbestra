import {
  processingCommandIsValid,
  processingConfirmationV2IsValid,
  syncV2BatchIsValid,
  syncV2SnapshotIsForeign,
  syncV2SnapshotPageIsValid,
  SYNC_V2_PAGES_HEADER,
  SYNC_V2_SNAPSHOT_MAX_PAGES,
  type SyncV2SnapshotPage,
  commandReceiptReadResponseIsValid,
  heldPresentation,
  villagePresentationLayersIsValid,
  constructionConfirmationV2IsValid,
  villageCommandConfirmationV2IsValid,
  hudWorkforceConfirmationV2IsValid,
  type ConstructionConfirmationV2,
  type HudWorkforceConfirmationV2,
  type HudWorkforceIntent,
  type ExploitationRequest,
  type ChangeExtractionWorksiteRequest,
  type ScienceCommand,
  type VisitorCommand,
  type TradeCommand,
  type VillageCommandConfirmationV2,
  type HeldPresentation,
  type PresentationVersions,
  type VillagePresentationLayers,
  type ProcessingCommand,
  type ProcessingConfirmationV2,
  type RoadCellsPreview,
  type RoadCellsPreviewRequest,
  type RoadCellsRequest,
  type DemolitionRequest,
  type DemolitionResult,
  type TerrainEditsRequest,
  type TerrainEditsResult,
  type RoadCellsResult,
  type RoadAnchorsPreview,
  type RoadAnchorsPreviewRequest,
  type RoadAnchorsRequest,
  type RoadAnchorsResult,
  type SyncV2Batch,
  type SyncV2State,
  type SyncV2ReadRequest,
} from '@arbestra/contracts';
import {
  SyncV2HttpError,
  SyncV2Outdated,
  SyncV2Session,
  SyncV2ResyncRequired,
  SyncV2SessionExpired,
  syncV2HttpError,
  terrainEditRefusals,
} from './sync-v2-session.js';
import { serverClock } from './server-clock.js';
export { SyncV2HttpError };

let nextGeneration = 0;
const HUD_TIMEOUT_MS = 15_000;

/** Opt-in server phases (Server-Timing) for diagnosing a gesture, production
 * included: localStorage arbestra:timing=1, then the browser's Network tab. */
const timingHeader = (): Record<string, string> => {
  try {
    return localStorage.getItem('arbestra:timing') === '1' ? { 'x-arbestra-dev-timing': '1' } : {};
  } catch {
    return {};
  }
};
type Options = {
  publish: (state: SyncV2State, observedAt: string, batch: SyncV2Batch) => void;
  expired: () => void;
  request?: typeof fetch;
  storage?: Storage;
  scopes?: SyncV2ReadRequest['scopes'];
  /** Shared scopes keyed by the server; the private stream is implicit. `desire` stands for the
   * chunk scopes of the village's window, which the server resolves (the client does not know its
   * window before the first snapshot). */
  include?: readonly ('knowledge' | 'manifest' | 'traffic' | 'offers' | 'desire')[];
  /** The private snapshot exceeds the server bound: rereads are spaced and
   * this receives the delay before the next attempt, then null once a read
   * succeeds again. */
  onScopeTooLarge?: (retryInMs: number | null) => void;
  /** The server runs another version than this page: called once, nothing is
   * read any more. Commands still leave, so a gesture under way is not lost. */
  outdated?: () => void;
  /** False for a one-shot read: no stream is opened (one per session). */
  listen?: boolean;
};

const SCOPE_TOO_LARGE = 'SYNC_SCOPE_TOO_LARGE';
const SCOPE_TOO_LARGE_FIRST_MS = 15_000;
const SCOPE_TOO_LARGE_MAX_MS = 60_000;
const isScopeTooLarge = (error: unknown): error is SyncV2HttpError =>
  error instanceof SyncV2HttpError && error.code === SCOPE_TOO_LARGE;

async function parse(response: Response): Promise<unknown> {
  const data: unknown = await response.json();
  if (response.status === 401) throw new SyncV2SessionExpired();
  if (!response.ok) throw syncV2HttpError(response, data);
  return data;
}
const includeQuery = (options: Options) => (options.include?.length ? `&include=${options.include.join(',')}` : '');
/** Snapshot reads accept a paged answer (docs/DESIGN-PAGINATION-SNAPSHOT-V2.md);
 * a server without pages ignores the header. */
const pagesHeader = { [SYNC_V2_PAGES_HEADER]: '1' };
/** A failed page is retried with its cursor; pages already read stay valid. */
const PAGE_ATTEMPTS = 3;
const PAGE_RETRY_MS = 500;
/** Inconsistent pages start over from the first page, a bounded number of times. */
const SNAPSHOT_RESTARTS = 3;
const startsSnapshot = (input: unknown): input is SyncV2Batch | SyncV2SnapshotPage =>
  (syncV2BatchIsValid(input) && input.coverage === 'scope-snapshot') || syncV2SnapshotPageIsValid(input);

/** One mounted village owns this transport. Only intentions are persisted:
 * every reload reacquires complete projection values with their cursors. */
export class SyncV2Transport {
  /** First load without the historical village read: the server resolves
   * the default village, whose id then comes from the snapshot itself. */
  static async bootstrapWorld(worldSlug: string, options: Options): Promise<SyncV2Transport> {
    const generation = ++nextGeneration,
      request = options.request ?? ((input, init) => fetch(input, init));
    const input = await parse(
      await request(
        `/api/worlds/${encodeURIComponent(worldSlug)}/village/bootstrap?generation=${generation}${includeQuery(options)}`,
        {
          credentials: 'same-origin',
          headers: {
            'x-arbestra-protocol': '2',
            'x-arbestra-generation': String(generation),
            ...pagesHeader,
            ...timingHeader(),
          },
        },
      ),
    );
    if (syncV2SnapshotIsForeign(input, generation)) throw new SyncV2Outdated();
    if (!startsSnapshot(input) || input.generation !== generation) throw new SyncV2ResyncRequired();
    const transport = new SyncV2Transport(worldSlug, input.worldId, input.villageId, options, generation);
    try {
      await transport.open(input);
    } catch (error) {
      transport.close();
      throw error;
    }
    return transport;
  }
  generation: number;
  private session: SyncV2Session | null = null;
  private closed = false;
  private outdated = false;
  private readonly controller = new AbortController();
  private retry: ReturnType<typeof setTimeout> | undefined;
  private refreshFlight: Promise<void> | null = null;
  private pendingKey: string | null = null;
  private tooLargeFailures = 0;
  private holdUntil = 0;
  private tooLargeDelay = 2000;
  private readonly request: typeof fetch;
  private readonly storage: Storage | undefined;
  private readonly root: string;
  constructor(
    private readonly worldSlug: string,
    readonly worldId: string,
    readonly villageId: string,
    private options: Options,
    generation?: number,
  ) {
    this.generation = generation ?? ++nextGeneration;
    // Never store the global fetch as a method: browsers reject that receiver.
    this.request = options.request ?? ((input, init) => fetch(input, init));
    this.storage = options.storage ?? globalThis.sessionStorage;
    this.root = `/api/worlds/${encodeURIComponent(worldSlug)}/villages/${encodeURIComponent(villageId)}`;
  }
  get snapshot() {
    return this.session?.snapshot;
  }
  private async json(path: string, init: RequestInit = {}): Promise<unknown> {
    return parse(
      await this.request(this.root + path, {
        credentials: 'same-origin',
        ...init,
        signal: init.signal ? AbortSignal.any([this.controller.signal, init.signal]) : this.controller.signal,
        headers: {
          'content-type': 'application/json',
          'x-arbestra-protocol': '2',
          'x-arbestra-generation': String(this.generation),
          ...timingHeader(),
          ...init.headers,
        },
      }),
    );
  }
  /** A new owner (the mounted village) takes over an already open session. */
  rebind(handlers: Pick<Options, 'publish' | 'expired' | 'onScopeTooLarge' | 'outdated'>) {
    this.options = { ...this.options, ...handlers };
    if (this.outdated) this.options.outdated?.();
  }
  /** Ends every read for good when the page cannot read the server's snapshots. */
  private checkVersion(input: unknown, continued = false) {
    if (!syncV2SnapshotIsForeign(input, this.generation, continued)) return;
    if (!this.outdated && !this.closed) {
      this.outdated = true;
      this.options.outdated?.();
    }
    throw new SyncV2Outdated();
  }
  /** A refused snapshot because the village is too large: records the next
   * delay (Retry-After, else a growing bounded backoff) and flags it. */
  private noteScopeTooLarge(error: unknown) {
    if (!isScopeTooLarge(error)) return;
    this.tooLargeFailures++;
    this.tooLargeDelay = error.hasRetryAfter
      ? Math.max(1000, error.retryAfterMs)
      : Math.min(SCOPE_TOO_LARGE_FIRST_MS * 2 ** (this.tooLargeFailures - 1), SCOPE_TOO_LARGE_MAX_MS);
    this.holdUntil = Date.now() + this.tooLargeDelay;
    this.options.onScopeTooLarge?.(this.tooLargeDelay);
  }
  private clearScopeTooLarge() {
    if (!this.tooLargeFailures) return;
    this.tooLargeFailures = 0;
    this.holdUntil = 0;
    this.options.onScopeTooLarge?.(null);
  }
  /** Delay before retrying after a failure: spaced when the village is too large. */
  private retryDelay(error: unknown): number {
    return isScopeTooLarge(error) ? this.tooLargeDelay : 2000;
  }
  async start(alreadyWoken = false): Promise<void> {
    let input: unknown;
    try {
      input = await this.startRead(alreadyWoken);
    } catch (error) {
      this.noteScopeTooLarge(error);
      throw error;
    }
    this.clearScopeTooLarge();
    await this.finishStart(input);
  }
  private startRead(alreadyWoken: boolean): Promise<unknown> {
    return this.json(
      alreadyWoken ? '/sync/read' : `/bootstrap?generation=${this.generation}${includeQuery(this.options)}`,
      alreadyWoken
        ? {
            method: 'POST',
            headers: pagesHeader,
            body: JSON.stringify({
              protocol: 2,
              generation: this.generation,
              scopes: this.options.scopes ?? [],
              cursors: [],
            }),
          }
        : { headers: pagesHeader },
    );
  }
  private async finishStart(input: unknown) {
    if (this.closed) return;
    this.checkVersion(input);
    if (
      !startsSnapshot(input) ||
      input.worldId !== this.worldId ||
      input.villageId !== this.villageId ||
      input.generation !== this.generation
    )
      throw new SyncV2ResyncRequired();
    await this.open(input);
  }
  private async open(input: SyncV2Batch | SyncV2SnapshotPage) {
    // Same per-tab convention as pending constructions: world and village.
    this.pendingKey = `arbestra:pending-processing:${this.worldSlug}:${this.villageId}`;
    const session = new SyncV2Session(
      {
        worldId: this.worldId,
        villageId: this.villageId,
        generation: this.generation,
        scopes: new Map(),
        subscribedScopes: new Set(input.groups.map((group) => `${group.stream.kind}:${group.stream.key}`)),
      },
      (state, observedAt, batch) => {
        serverClock.observe(observedAt);
        this.options.publish(state, observedAt, batch);
      },
      this.request,
    );
    this.session = session;
    try {
      await this.install(input, session);
    } catch (error) {
      // Nothing was published: no half-open session stays behind.
      if (this.session === session) {
        session.close();
        this.session = null;
      }
      throw error;
    }
    if (!this.closed && this.session === session && this.options.listen !== false) void this.listen();
  }
  /** Applies a snapshot read's answer to `session`. A paged snapshot is read
   * to its last page, caught up by one delta from its first page's cursors,
   * and only then published (docs/DESIGN-PAGINATION-SNAPSHOT-V2.md). */
  private async install(input: unknown, session: SyncV2Session): Promise<void> {
    for (let restarts = 0; ; restarts++) {
      this.checkVersion(input);
      if (!syncV2SnapshotPageIsValid(input)) {
        if (!this.closed && this.session === session) session.apply(input);
        return;
      }
      if (restarts > SNAPSHOT_RESTARTS) throw new Error('SYNC_V2_SNAPSHOT_UNSTABLE');
      const first = input,
        scopes = first.groups.map(({ stream }) => ({ kind: stream.kind, key: stream.key }));
      const pages: SyncV2SnapshotPage[] = [first];
      let complete = true;
      for (let next = first.next; next; next = pages.at(-1)!.next) {
        if (pages.length >= SYNC_V2_SNAPSHOT_MAX_PAGES) throw new Error('SYNC_V2_SNAPSHOT_TOO_MANY_PAGES');
        const page = await this.snapshotPage(next);
        if (this.closed || this.session !== session) return;
        if (!page) {
          complete = false;
          break;
        }
        pages.push(page);
      }
      if (complete) {
        const delta = await this.json('/sync/read', {
          method: 'POST',
          headers: pagesHeader,
          body: JSON.stringify({
            protocol: 2,
            generation: this.generation,
            scopes,
            cursors: first.groups.map(({ stream, toRevision }) => ({ ...stream, revision: toRevision })),
          }),
        });
        if (this.closed || this.session !== session) return;
        // Too much changed meanwhile: the server answered with a snapshot.
        if (startsSnapshot(delta)) {
          input = delta;
          continue;
        }
        if (session.applyPaged(pages, delta) !== 'restart') return;
      }
      input = await this.json('/sync/read', {
        method: 'POST',
        headers: pagesHeader,
        body: JSON.stringify({ protocol: 2, generation: this.generation, scopes, cursors: [] }),
      });
      if (this.closed || this.session !== session) return;
    }
  }
  /** A later page of a paged snapshot. A failure is retried with the same
   * cursor; null means the snapshot must start over from its first page. */
  private async snapshotPage(after: string): Promise<SyncV2SnapshotPage | null> {
    for (let attempt = 1; ; attempt++) {
      try {
        const page = await this.json('/sync/read', {
          method: 'POST',
          headers: pagesHeader,
          body: JSON.stringify({
            protocol: 2,
            generation: this.generation,
            scopes: [{ kind: 'village', key: this.villageId }],
            cursors: [],
            page: { after },
          }),
        });
        this.checkVersion(page, true);
        return syncV2SnapshotPageIsValid(page) ? page : null;
      } catch (error) {
        if (error instanceof SyncV2Outdated) throw error;
        if (error instanceof SyncV2HttpError && error.code === 'SYNC_SNAPSHOT_PAGE_EXPIRED') return null;
        const transient = !(error instanceof SyncV2HttpError) || error.status >= 500;
        if (this.closed || error instanceof SyncV2SessionExpired || !transient || attempt >= PAGE_ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, PAGE_RETRY_MS * attempt));
      }
    }
  }
  private async listen(): Promise<void> {
    const session = this.session;
    if (this.closed || this.outdated || !session) return;
    try {
      await session.connect(this.root + '/sync/stream');
    } catch (error) {
      // A session replaced meanwhile (`resubscribe`) has its own listener.
      if (this.closed || this.session !== session) return;
      if (error instanceof SyncV2SessionExpired) {
        this.close();
        this.options.expired();
        return;
      }
      let failure: unknown = error;
      if (error instanceof SyncV2ResyncRequired) {
        try {
          await this.refresh(true);
        } catch (refreshError) {
          if (refreshError instanceof SyncV2SessionExpired) {
            this.close();
            this.options.expired();
            return;
          }
          // Even a snapshot is refused: a stream epoch was replaced, which a
          // subscription generation never accepts. Reopen a new one.
          if (refreshError instanceof SyncV2ResyncRequired) return this.reopen();
          if (refreshError instanceof SyncV2Outdated) return;
          failure = refreshError;
        }
      }
      // A stream refused at its opening (too large village) is spaced and flagged too.
      this.noteScopeTooLarge(failure);
      if (!this.closed) this.retry = setTimeout(() => void this.listen(), this.retryDelay(failure));
      return;
    }
    if (!this.closed && this.session === session) this.retry = setTimeout(() => void this.listen(), 2000);
  }
  private resubscribing: Promise<void> | null = null;
  /** A new subscription generation on demand: the shared scopes the server resolves at a bootstrap
   * (the desire chunks of the village's window) follow the village as it is now. One at a time; the
   * caller decides when the held chunks no longer fit (`desireChunkDrift`) and does not repeat a
   * request that did not change them. The session is replaced; commands wait for the new one. */
  resubscribe(): Promise<void> {
    if (this.closed || this.outdated) return Promise.resolve();
    // A pending stream retry would listen on the new session as well as its own listener.
    clearTimeout(this.retry);
    this.resubscribing ??= this.reopen().finally(() => {
      this.resubscribing = null;
    });
    return this.resubscribing;
  }
  /** New subscription generation from a full bootstrap; its stream starts
   * with it. Retried until it succeeds, the session expires or we close. */
  private async reopen(): Promise<void> {
    if (this.closed) return;
    this.session?.close();
    this.session = null;
    this.generation = ++nextGeneration;
    try {
      await this.start();
    } catch (error) {
      if (this.closed || this.outdated) return;
      if (error instanceof SyncV2SessionExpired) {
        this.close();
        this.options.expired();
        return;
      }
      this.retry = setTimeout(() => void this.reopen(), this.retryDelay(error));
    }
  }
  refresh(snapshot = false): Promise<void> {
    if (this.refreshFlight) return this.refreshFlight;
    this.refreshFlight = (async () => {
      const session = this.session;
      if (this.closed || this.outdated || !session) return;
      const cursors = session.cursors;
      let input: unknown;
      try {
        input = await this.json('/sync/read', {
          method: 'POST',
          headers: pagesHeader,
          body: JSON.stringify({
            protocol: 2,
            generation: this.generation,
            scopes: cursors.map(({ kind, key }) => ({ kind, key })),
            cursors: snapshot ? [] : cursors,
          }),
        });
      } catch (error) {
        this.noteScopeTooLarge(error);
        throw error;
      }
      this.clearScopeTooLarge();
      if (!this.closed && this.session === session) await this.install(input, session);
    })().finally(() => {
      this.refreshFlight = null;
    });
    return this.refreshFlight;
  }
  reconnect() {
    // A too large village is not reread on every gesture: wait for the delay.
    if (Date.now() < this.holdUntil) return;
    void this.refresh().catch((error) => {
      if (error instanceof SyncV2SessionExpired) {
        this.close();
        this.options.expired();
      }
    });
  }
  pending(): ProcessingCommand[] {
    if (!this.pendingKey) return [];
    try {
      const data: unknown = JSON.parse(this.storage?.getItem(this.pendingKey) ?? '[]');
      return Array.isArray(data) ? data.filter(processingCommandIsValid).slice(0, 32) : [];
    } catch {
      return [];
    }
  }
  private remember(command: ProcessingCommand, remove = false) {
    if (!this.pendingKey) throw Error('Synchronisation non initialisée.');
    const pending = this.pending().filter((row) => row.commandId !== command.commandId);
    if (!remove) {
      if (pending.length >= 32) throw Error('Trop de commandes à vérifier.');
      pending.push(command);
    }
    if (pending.length) this.storage?.setItem(this.pendingKey, JSON.stringify(pending));
    else this.storage?.removeItem(this.pendingKey);
  }
  /** Drops the intention locally only; an already committed command is not
   * undone and its effects still arrive through the private stream. */
  forget(commandId: string) {
    const command = this.pending().find((row) => row.commandId === commandId);
    if (command) this.remember(command, true);
  }
  /** After a reload or a lost response: applied receipts are final and
   * their effects are already in the fresh projection. Absent receipts stay
   * unknown and are returned for an explicit retry with the same UUID. */
  async recover(): Promise<ProcessingCommand[]> {
    const pending = this.pending();
    if (this.closed || !pending.length) return pending;
    const input = await this.json('/commands/receipts/read', {
      method: 'POST',
      body: JSON.stringify({ commands: pending.map(({ commandId }) => ({ family: 'processing', commandId })) }),
    });
    if (
      !commandReceiptReadResponseIsValid(input) ||
      input.worldId !== this.worldId ||
      input.villageId !== this.villageId
    )
      throw Error('Reçus de commande invalides.');
    const applied = new Set(
      input.receipts.filter((receipt) => receipt.family === 'processing').map((receipt) => receipt.commandId),
    );
    for (const command of pending) if (applied.has(command.commandId)) this.remember(command, true);
    return this.pending();
  }
  async processing(command: ProcessingCommand): Promise<ProcessingConfirmationV2> {
    if (this.closed || !this.session) throw Error('Synchronisation indisponible.');
    this.remember(command);
    let input: unknown;
    try {
      input = await this.json('/processing', { method: 'POST', body: JSON.stringify(command) });
    } catch (error) {
      // A business refusal rolled back without mutation: nothing to verify.
      if (error instanceof SyncV2HttpError && error.status >= 400 && error.status < 500) this.remember(command, true);
      throw error;
    }
    if (
      !processingConfirmationV2IsValid(input) ||
      input.commandId !== command.commandId ||
      input.worldId !== this.worldId ||
      input.villageId !== this.villageId
    )
      throw Error('Confirmation de fabrication invalide.');
    // An applied receipt is final even if its effects need a fresh projection.
    this.remember(command, true);
    if (!this.closed && input.effects) {
      try {
        this.session.apply(input.effects);
      } catch (error) {
        if (!(error instanceof SyncV2ResyncRequired)) throw error;
        this.reconnect();
      }
    }
    return input;
  }
  /** Building placement on the V2 contract. Uncertain outcomes are kept by
   * the caller's existing construction intent (same UUID on retry). */
  async construct(body: {
    commandId: string;
    buildingType: string;
    anchorCellX: number;
    anchorCellY: number;
    cells: Array<{ cellX: number; cellY: number }>;
    expectedCosts: Array<{ resourceCode: string; amount: number }>;
    quarterTurns: number;
    houseVariant: 'stone' | 'logs' | 'beams';
  }): Promise<ConstructionConfirmationV2> {
    return this.confirmConstruction('/buildings', body);
  }
  /** Upgrade of a building on the V2 contract (same confirmation as placement). */
  upgrade(
    buildingId: string,
    body: {
      commandId: string;
      expectedCosts: Array<{ resourceCode: string; amount: number }>;
      expectedLevel?: number | undefined;
    },
  ): Promise<ConstructionConfirmationV2> {
    return this.confirmConstruction(`/buildings/${encodeURIComponent(buildingId)}/upgrade`, body);
  }
  /** Garden expansion on the V2 contract. */
  expand(
    buildingId: string,
    body: {
      commandId: string;
      cells: Array<{ cellX: number; cellY: number }>;
      expectedCosts: Array<{ resourceCode: string; amount: number }>;
    },
  ): Promise<ConstructionConfirmationV2> {
    return this.confirmConstruction(`/buildings/${encodeURIComponent(buildingId)}/expansions`, body);
  }
  private async confirmConstruction(path: string, body: { commandId: string }): Promise<ConstructionConfirmationV2> {
    if (this.closed || !this.session) throw Error('Synchronisation indisponible.');
    const input = await this.json(path, { method: 'POST', body: JSON.stringify(body) });
    if (
      !constructionConfirmationV2IsValid(input) ||
      input.commandId !== body.commandId ||
      input.worldId !== this.worldId ||
      input.villageId !== this.villageId
    )
      throw Error('Confirmation de construction invalide.');
    this.applyEffects(input.effects);
    return input;
  }
  /** University command (programs, training, pause, recall) on the V2 contract. */
  science(command: ScienceCommand, commandId: string): Promise<VillageCommandConfirmationV2> {
    return this.gesture('/science', commandId, command);
  }
  /** Town-hall supplies discovery; a retry is idempotent on the server. */
  discoverSupplies(buildingId: string, commandId: string): Promise<VillageCommandConfirmationV2> {
    return this.gesture(`/buildings/${encodeURIComponent(buildingId)}/discover-supplies`, commandId);
  }
  /** A host's gesture towards its visitor; repeating it changes nothing more. */
  visitor(command: VisitorCommand, commandId: string): Promise<VillageCommandConfirmationV2> {
    return this.gesture('/visitors', commandId, command);
  }
  discoverCatEyes(commandId: string): Promise<VillageCommandConfirmationV2> {
    return this.gesture('/discover-cat-eyes', commandId);
  }
  /** Player market (publish, cancel, accept, oracle) with its receipt UUID. */
  trade(command: TradeCommand): Promise<VillageCommandConfirmationV2> {
    return this.gesture('/market/trades', command.commandId, command);
  }
  /** Workforce HUD gesture (extraction pool or population): the UUID is the
   * command's own. Its private effects update the session at once, so the
   * caller reads the confirmed state there; a replay answers without effects.
   * Bounded, like the historical route: a hung request must not stall the queue. */
  async hudWorkforce(intent: HudWorkforceIntent): Promise<HudWorkforceConfirmationV2> {
    if (this.closed || !this.session) throw Error('Synchronisation indisponible.');
    const input = await this.json(intent.kind === 'pool' ? '/extraction-pools' : '/population/gestures', {
      method: 'POST',
      body: JSON.stringify(intent.command),
      signal: AbortSignal.timeout(HUD_TIMEOUT_MS),
    });
    if (
      !hudWorkforceConfirmationV2IsValid(input) ||
      input.commandId !== intent.command.commandId ||
      input.worldId !== this.worldId ||
      input.villageId !== this.villageId
    )
      throw Error('Confirmation de geste invalide.');
    this.applyEffects(input.effects);
    return input;
  }
  /** Pause, resume, stop or cap change of an extraction worksite. */
  changeWorksite(worksiteId: string, change: ChangeExtractionWorksiteRequest): Promise<VillageCommandConfirmationV2> {
    return this.gesture(`/worksites/${encodeURIComponent(worksiteId)}`, change.commandId, change);
  }
  /** Mixed exploitation order; its own UUID identifies the gesture. */
  exploit(request: ExploitationRequest): Promise<VillageCommandConfirmationV2> {
    return this.gesture('/exploitation', request.commandId, request);
  }
  /** Road cells gesture (docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md §4.2):
   * one bounded command; its private effects carry the cells. */
  async roadCells(request: RoadCellsRequest): Promise<RoadCellsResult> {
    if (this.closed || !this.session) throw Error('Synchronisation indisponible.');
    const input = (await this.json('/road-cells', {
      method: 'POST',
      headers: { 'x-arbestra-command': request.commandId },
      body: JSON.stringify(request),
    })) as {
      protocol?: unknown;
      status?: unknown;
      commandId?: unknown;
      worldId?: unknown;
      villageId?: unknown;
      result?: Partial<Record<keyof RoadCellsResult, unknown>>;
      effects?: SyncV2Batch;
    } | null;
    const result = input?.result;
    if (
      input?.protocol !== 2 ||
      input.status !== 'applied' ||
      input.commandId !== request.commandId ||
      input.worldId !== this.worldId ||
      input.villageId !== this.villageId ||
      !result ||
      (['placed', 'restyled', 'removed', 'unchanged', 'stone'] as const).some(
        (field) => typeof result[field] !== 'number',
      ) ||
      (result.skipped !== undefined && !Array.isArray(result.skipped)) ||
      (input.effects !== undefined && !syncV2BatchIsValid(input.effects))
    )
      throw Error('Confirmation de voirie invalide.');
    this.applyEffects(input.effects);
    return result as RoadCellsResult;
  }
  /** Instant terrain edits (docs/SPEC-TERRAFORMATION-INSTANTANEE.md): one
   * batch per command; the heights come back through the ground stream. */
  async terrainEdits(request: TerrainEditsRequest): Promise<TerrainEditsResult> {
    if (this.closed || !this.session) throw Error('Synchronisation indisponible.');
    const input = (await this.json('/terrain-edits', {
      method: 'POST',
      headers: { 'x-arbestra-command': request.commandId },
      body: JSON.stringify(request),
    })) as {
      protocol?: unknown;
      status?: unknown;
      commandId?: unknown;
      worldId?: unknown;
      villageId?: unknown;
      result?: Partial<Record<keyof TerrainEditsResult, unknown>>;
      effects?: SyncV2Batch;
    } | null;
    const result = input?.result;
    if (
      input?.protocol !== 2 ||
      input.status !== 'applied' ||
      input.commandId !== request.commandId ||
      input.worldId !== this.worldId ||
      input.villageId !== this.villageId ||
      !result ||
      (['gestures', 'unchanged', 'vertices'] as const).some((field) => typeof result[field] !== 'number') ||
      (input.effects !== undefined && !syncV2BatchIsValid(input.effects))
    )
      throw Error('Confirmation de terraformation invalide.');
    this.applyEffects(input.effects);
    // The refused units of a partly applied batch (docs/SPEC-TERRAFORMATION-OUTIL.md §7).
    const refused = terrainEditRefusals(result.refused);
    return {
      gestures: result.gestures as number,
      unchanged: result.unchanged as number,
      vertices: result.vertices as number,
      ...(refused.length ? { refused } : {}),
    };
  }
  /** Demolition (docs/SPEC-DEMOLITION.md §9): one immediate command per
   * designation; its private effects remove the targets. */
  async demolish(request: DemolitionRequest): Promise<DemolitionResult> {
    if (this.closed || !this.session) throw Error('Synchronisation indisponible.');
    const input = (await this.json('/demolitions', {
      method: 'POST',
      headers: { 'x-arbestra-command': request.commandId },
      body: JSON.stringify(request),
    })) as {
      protocol?: unknown;
      status?: unknown;
      commandId?: unknown;
      worldId?: unknown;
      villageId?: unknown;
      result?: Partial<Record<keyof DemolitionResult, unknown>>;
      effects?: SyncV2Batch;
    } | null;
    const result = input?.result;
    if (
      input?.protocol !== 2 ||
      input.status !== 'applied' ||
      input.commandId !== request.commandId ||
      input.worldId !== this.worldId ||
      input.villageId !== this.villageId ||
      !result ||
      (['buildings', 'gardenCells', 'roadCells', 'braziers', 'unchanged'] as const).some(
        (field) => typeof result[field] !== 'number',
      ) ||
      (input.effects !== undefined && !syncV2BatchIsValid(input.effects))
    )
      throw Error('Confirmation de démolition invalide.');
    this.applyEffects(input.effects);
    return result as DemolitionResult;
  }
  /** Read-only quote of a road cells gesture. */
  async previewRoadCells(body: RoadCellsPreviewRequest): Promise<RoadCellsPreview> {
    if (this.closed || !this.session) throw Error('Synchronisation indisponible.');
    const input = (await this.json('/road-cells/preview', {
      method: 'POST',
      body: JSON.stringify(body),
    })) as RoadCellsPreview | null;
    if (typeof input?.valid !== 'boolean' || typeof input.quote?.stone !== 'number')
      throw Error('Devis de voirie invalide.');
    return input;
  }
  /** Road anchors gesture (docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md §5.1):
   * one bounded command; its private effects carry the anchors. */
  async roadAnchors(request: RoadAnchorsRequest): Promise<RoadAnchorsResult> {
    if (this.closed || !this.session) throw Error('Synchronisation indisponible.');
    const input = (await this.json('/road-anchors', {
      method: 'POST',
      headers: { 'x-arbestra-command': request.commandId },
      body: JSON.stringify(request),
    })) as {
      protocol?: unknown;
      status?: unknown;
      commandId?: unknown;
      worldId?: unknown;
      villageId?: unknown;
      result?: Partial<Record<keyof RoadAnchorsResult, unknown>>;
      effects?: SyncV2Batch;
    } | null;
    const result = input?.result;
    if (
      input?.protocol !== 2 ||
      input.status !== 'applied' ||
      input.commandId !== request.commandId ||
      input.worldId !== this.worldId ||
      input.villageId !== this.villageId ||
      !result ||
      (['placed', 'restored', 'removed', 'unchanged', 'stone', 'wood'] as const).some(
        (field) => typeof result[field] !== 'number',
      ) ||
      (result.skipped !== undefined && !Array.isArray(result.skipped)) ||
      (input.effects !== undefined && !syncV2BatchIsValid(input.effects))
    )
      throw Error('Confirmation d’éclairage invalide.');
    this.applyEffects(input.effects);
    return result as RoadAnchorsResult;
  }
  /** Read-only quote of a road anchors gesture. */
  async previewRoadAnchors(body: RoadAnchorsPreviewRequest): Promise<RoadAnchorsPreview> {
    if (this.closed || !this.session) throw Error('Synchronisation indisponible.');
    const input = (await this.json('/road-anchors/preview', {
      method: 'POST',
      body: JSON.stringify(body),
    })) as RoadAnchorsPreview | null;
    if (
      typeof input?.valid !== 'boolean' ||
      typeof input.quote?.stone !== 'number' ||
      typeof input.quote.wood !== 'number'
    )
      throw Error('Devis d’éclairage invalide.');
    return input;
  }
  /** A gesture without a domain result: the UUID travels in a header, the
   * commit's effects update the session at once. */
  private async gesture(path: string, commandId: string, body?: object): Promise<VillageCommandConfirmationV2> {
    if (this.closed || !this.session) throw Error('Synchronisation indisponible.');
    // A JSON request needs a body; bodyless gestures send an empty object.
    const input = await this.json(path, {
      method: 'POST',
      headers: { 'x-arbestra-command': commandId },
      body: JSON.stringify(body ?? {}),
    });
    return this.confirmed(input, commandId);
  }
  private confirmed(input: unknown, commandId: string): VillageCommandConfirmationV2 {
    if (
      !villageCommandConfirmationV2IsValid(input) ||
      input.commandId !== commandId ||
      input.worldId !== this.worldId ||
      input.villageId !== this.villageId
    )
      throw Error('Confirmation de commande invalide.');
    this.applyEffects(input.effects);
    // The ACK carries only private effects. Science programs (knowledge),
    // the other village of a trade or public convoys change in other streams:
    // read their deltas now rather than at the next stream poll.
    this.reconnect();
    return input;
  }
  private applyEffects(effects: SyncV2Batch | undefined) {
    if (this.closed || !effects || !this.session) return;
    try {
      this.session.apply(effects);
    } catch (error) {
      if (!(error instanceof SyncV2ResyncRequired)) throw error;
      this.reconnect();
    }
  }
  /** The presentation once more: the server sends only the layers that changed since the copy held.
   * `held` is asked again after the answer, since the client may have changed its copy meanwhile (a
   * footprint shown before its read): the layer omitted for a copy it no longer has is then asked for. */
  async presentation(held: () => HeldPresentation | null = () => null): Promise<HeldPresentation> {
    for (const versions of [() => held()?.versions, () => held()?.versions, () => undefined]) {
      const read = await this.presentationLayers(versions());
      const next = heldPresentation(held(), read);
      if (next) return next;
    }
    throw Error('Présentation incomplète.');
  }
  private async presentationLayers(versions: PresentationVersions = {}): Promise<VillagePresentationLayers> {
    const query = new URLSearchParams(versions).toString();
    const response = await this.request(this.root + '/presentation/layers' + (query ? '?' + query : ''), {
      credentials: 'same-origin',
      signal: this.controller.signal,
      headers: { 'x-arbestra-protocol': '2', ...timingHeader() },
    });
    if (response.status === 401) throw new SyncV2SessionExpired();
    const data: unknown = await response.json();
    if (!response.ok)
      throw new SyncV2HttpError(
        response.status,
        (data as { code?: string }).code ?? 'HTTP_ERROR',
        'Présentation indisponible.',
      );
    if (!villagePresentationLayersIsValid(data) || data.worldId !== this.worldId || data.villageId !== this.villageId)
      throw Error('Présentation invalide.');
    return data;
  }
  close() {
    this.closed = true;
    this.controller.abort();
    this.session?.close();
    if (this.retry) clearTimeout(this.retry);
  }
}

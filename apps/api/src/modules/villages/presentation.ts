import { createHash } from 'node:crypto';
import { sql, type Kysely, type Transaction } from 'kysely';
import type {
  PresentationVersions,
  ResolvedVillagePresentation,
  VillagePresentationLayers,
  VillageState,
} from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { devTime } from '../operations/dev-timing.js';
import { rc1CellIsFree } from '../worlds/rc1-ground.js';
import { readRc1Source } from '../worlds/rc1-source.js';
import { readRc1WindowGround, type CellWindow, type Rc1WindowGround } from '../worlds/rc1-window-ground.js';
import { TERRAIN } from '../worlds/generation.js';
import { marketSettings } from './market.js';
import {
  clearings,
  featuresInSnapshot,
  groupVillageOccupancies,
  ownedVillage,
  presentedFeature,
  readVillageOccupancies,
  snapshot,
  villageCells,
  withVillageProjection,
  type OwnedVillage,
  type VillageOccupancyRows,
} from './service.js';
import type { SyncScope } from './sync-v2-journal.js';
import { villageTerrainRegion } from './terrain-region.js';

type Region = VillageState['region'];
/** One part of the presentation with its own content digest. */
export interface PresentationLayer<T> {
  version: string;
  data: T;
}
/** The presentation by what makes it change: the ground when it is shaped, the resources at every
 * cut, the cells when a footprint, the ground or an obstacle changes. */
export interface PresentationLayers {
  ground: PresentationLayer<Omit<Region, 'features'>>;
  resources: PresentationLayer<Region['features']>;
  cells: PresentationLayer<ResolvedVillagePresentation['cells']>;
}
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const layer = <T>(data: T): PresentationLayer<T> => ({ version: digest(data), data });
/** Collections are ordered canonically: their rows have no SQL order and the version digests the content. */
const cellsLayer = (cells: ResolvedVillagePresentation['cells']) =>
  layer(
    cells
      .map(({ cellX, cellY, canBuild, footprint, displaysBuilding }) => ({
        cellX,
        cellY,
        canBuild,
        footprint,
        displaysBuilding,
      }))
      .sort((a, b) => a.cellY - b.cellY || a.cellX - b.cellX),
  );
const resourcesLayer = (features: Region['features']) =>
  layer([...features].sort((a, b) => a.cellY - b.cellY || a.cellX - b.cellX || a.id.localeCompare(b.id)));

/** No route is computed or sent: the browser draws them (`automaticRouteDrawer`, decision 26). The
 * field stays, empty, for the clients whose schema requires it. */
function assemble(
  identity: { worldId: string; villageId: string; observedAt: string },
  layers: PresentationLayers,
  market: ResolvedVillagePresentation['market'],
): ResolvedVillagePresentation {
  const regionVersion = digest([layers.ground.version, layers.resources.version]);
  return {
    protocol: 2,
    worldId: identity.worldId,
    villageId: identity.villageId,
    version: digest([regionVersion, layers.cells.version, market]),
    regionVersion,
    observedAt: identity.observedAt,
    cells: layers.cells.data,
    travelRoutes: [],
    region: { ...layers.ground.data, features: layers.resources.data },
    market,
  };
}
/** The same presentation taken from a whole village state: the reference of the tests, which no
 * request builds any more. */
export function villagePresentation(state: VillageState): ResolvedVillagePresentation {
  const market = state.village.market;
  if (!market) throw Error('Village projection has no market configuration');
  const { features, ...ground } = state.region;
  return assemble(
    { worldId: state.world.id, villageId: state.village.id, observedAt: state.serverTime },
    {
      ground: layer(ground),
      resources: resourcesLayer(features),
      cells: cellsLayer(state.cells.map((cell) => ({ ...cell, displaysBuilding: cell.building !== null }))),
    },
    {
      unlocked: market.unlocked,
      deliveryMs: market.deliveryMs,
      commissionPercent: market.commissionPercent,
      resources: market.resources,
    },
  );
}

/** What the chunks of the window gave: kept while their journal streams stand still. */
interface SpatialCapture {
  at: number;
  /** The window and the counters of its chunks, from the snapshot it was read in. */
  key: string;
  features: Awaited<ReturnType<typeof featuresInSnapshot>>;
  buildable: (cellX: number, cellY: number) => boolean;
  ground: PresentationLayers['ground'];
  resources: PresentationLayers['resources'];
  /** Shared-vertex worlds only: kept again as long as the ground of the window itself is the same. */
  rc1: Rc1WindowGround | null;
}
interface Entry {
  worldId: string;
  /** Instant of the oldest time-projected quantity it shows; the freshness bound counts from here. */
  at: number;
  scopes: SyncScope[];
  revisions: string;
  layers: PresentationLayers;
  presentation: ResolvedVillagePresentation;
  spatial: SpatialCapture;
}
export interface PresentationReaderOptions {
  /** Upper bound on the age of time-projected quantities (wood lots due, shown as cut before their
   * village debits them) served from a capture whose structural journal has not moved. */
  freshMs: number;
  capacity: number;
  now: () => number;
}

/** Chunks of one axis crossed by a window, on the torus. A window sampled
 * every chunk length plus its last cell reaches every chunk it touches. */
function chunkAxis(origin: number, size: number, cells: number, chunk: number): number[] {
  const count = Math.ceil(cells / chunk);
  if (size >= cells) return Array.from({ length: count }, (_, i) => i);
  const indexes = new Set<number>();
  for (const cell of [
    ...Array.from({ length: Math.ceil(size / chunk) }, (_, i) => origin + i * chunk),
    origin + size - 1,
  ])
    indexes.add(Math.floor((((cell % cells) + cells) % cells) / chunk));
  return [...indexes].sort((a, b) => a - b);
}
/** Journal streams whose writers cover every structural input of the
 * presentation: the village's own entities (buildings, plots, extractions,
 * infrastructure), the world manifest (catalog, market prices, topology)
 * and the spatial chunks of the terrain window (ground, features, deposits).
 * Only projected deposit stocks move without a journal write. */
export function presentationScopes(
  village: Pick<OwnedVillage, 'worldId' | 'villageId' | 'widthCells' | 'heightCells' | 'chunkSize'>,
  region: Pick<VillageState['region'], 'originCellX' | 'originCellY' | 'width' | 'height'>,
): SyncScope[] {
  const xs = chunkAxis(region.originCellX, region.width, village.widthCells, village.chunkSize);
  const ys = chunkAxis(region.originCellY, region.height, village.heightCells, village.chunkSize);
  return [
    { kind: 'village', key: village.villageId },
    { kind: 'manifest', key: village.worldId },
    ...ys.flatMap((y) => xs.map((x) => ({ kind: 'spatial' as const, key: `${x},${y}` }))),
  ];
}
/** One indexed read of the stream counters. A stream without a row yet is a
 * stable "none" until its first change creates it. */
async function readScopeRevisions(db: Kysely<Database>, worldId: string, scopes: readonly SyncScope[]) {
  const rows = (
    await sql<{ kind: string; key: string; epoch: string; revision: string }>`select s.stream_kind as kind,
      s.scope_key as key,s.epoch::text as epoch,s.revision::text as revision from game_sync_streams s
    join jsonb_to_recordset(${JSON.stringify(scopes)}::jsonb) r(kind text,key text)
      on r.kind=s.stream_kind and r.key=s.scope_key where s.world_id=${worldId}`.execute(db)
  ).rows;
  const counters = new Map(rows.map((row) => [`${row.kind}:${row.key}`, `${row.epoch}/${row.revision}`]));
  return scopes
    .map((scope) => `${scope.kind}:${scope.key}=${counters.get(`${scope.kind}:${scope.key}`) ?? '-'}`)
    .join('\n');
}
/** The ground of the window. Worlds without shared vertices keep the historical reader of commands. */
async function readGround(
  tx: Transaction<Database>,
  village: OwnedVillage,
  window: CellWindow,
  occupancyRows: VillageOccupancyRows,
  previous: SpatialCapture | undefined,
): Promise<Pick<SpatialCapture, 'ground' | 'buildable' | 'rc1'>> {
  if (village.generationVersion === 3) {
    const source = await readRc1Source(tx, village.worldId);
    if (source.world.terrainModel === 'vertices') {
      const rc1 = await readRc1WindowGround(tx, village.worldId, source, window, previous?.rc1 ?? undefined);
      if (previous && previous.rc1 === rc1) return { ground: previous.ground, buildable: previous.buildable, rc1 };
      const { terrainCodes, elevations, vertexHeights } = rc1;
      return {
        ground: layer({ ...window, terrainCodes, elevations, vertexHeights }),
        buildable: rc1.buildable,
        rc1,
      };
    }
  }
  const ground = await snapshot(tx, village, { footprints: occupancyRows });
  return {
    ground: layer({ ...window, terrainCodes: ground.terrainCodes, elevations: ground.elevations }),
    buildable: (cellX, cellY) =>
      ground.terrainAt(cellX, cellY) === TERRAIN.grassland &&
      (!ground.rc1 || rc1CellIsFree(ground.rc1.field, cellX, cellY)),
    rc1: null,
  };
}

/** Presentation reads of one process. Ownership is verified on every call;
 * the capture (one read-only MVCC snapshot, no path search) is reused while
 * the covering journal streams have not moved and the capture is younger than
 * the freshness bound. Concurrent reads of one village share a single capture,
 * as long as it shows what was committed when each of them asked.
 * A new capture reads again only what may have changed: the village's private
 * stream moves at every gesture, the chunks of its window much less often.
 * It never builds the whole village state (ticket 48): stocks, inhabitants,
 * orders, science and exchanges reach the client through the V2 streams.
 * No economic wake-up, admission or notification. */
export class VillagePresentationReader {
  private readonly entries = new Map<string, Entry>();
  private readonly inflight = new Map<string, Promise<Entry>>();
  private readonly options: PresentationReaderOptions;
  constructor(
    private readonly db: Kysely<Database>,
    options: Partial<PresentationReaderOptions> = {},
  ) {
    this.options = { freshMs: 60_000, capacity: 64, now: Date.now, ...options };
  }
  async read(accountId: string, worldSlug: string, villageId: string): Promise<ResolvedVillagePresentation> {
    return (await this.entry(accountId, worldSlug, villageId)).presentation;
  }
  /** The same capture by layers: those the client already holds come back without their content. */
  async layers(
    accountId: string,
    worldSlug: string,
    villageId: string,
    known: PresentationVersions = {},
  ): Promise<VillagePresentationLayers> {
    const { layers, presentation } = await this.entry(accountId, worldSlug, villageId);
    const unless = <T>(version: string | undefined, { version: current, data }: PresentationLayer<T>) => ({
      version: current,
      data: version === current ? null : data,
    });
    return {
      protocol: 2,
      worldId: presentation.worldId,
      villageId: presentation.villageId,
      observedAt: presentation.observedAt,
      ground: unless(known.ground, layers.ground),
      resources: unless(known.resources, layers.resources),
      cells: unless(known.cells, layers.cells),
      market: presentation.market,
    };
  }
  private async entry(accountId: string, worldSlug: string, villageId: string): Promise<Entry> {
    const village = await ownedVillage(this.db, accountId, worldSlug, villageId);
    const key = village.villageId;
    const cached = this.entries.get(key);
    if (cached && cached.worldId === village.worldId && this.options.now() - cached.at < this.options.freshMs) {
      const revisions = await devTime('presentation_revisions', () =>
        readScopeRevisions(this.db, village.worldId, cached.scopes),
      );
      if (revisions === cached.revisions) return cached;
      // A concurrent read may have finished its capture while this one read the
      // counters: equal counters (scopes included) make that capture current.
      const latest = this.entries.get(key);
      if (
        latest &&
        latest !== cached &&
        latest.worldId === village.worldId &&
        this.options.now() - latest.at < this.options.freshMs &&
        latest.revisions === revisions
      )
        return latest;
    }
    const joined = this.inflight.get(key);
    if (!joined) return this.start(key, accountId, worldSlug, village);
    const shared = await joined;
    // The capture joined may have begun before a change this reader must see: the client does not ask
    // twice for the same revision. Any capture under way now began after this read.
    if (shared.revisions === (await readScopeRevisions(this.db, village.worldId, shared.scopes))) return shared;
    return this.inflight.get(key) ?? this.start(key, accountId, worldSlug, village);
  }
  private start(key: string, accountId: string, worldSlug: string, village: OwnedVillage): Promise<Entry> {
    const pending = this.capture(accountId, worldSlug, village).finally(() => {
      if (this.inflight.get(key) === pending) this.inflight.delete(key);
    });
    this.inflight.set(key, pending);
    return pending;
  }
  private async capture(accountId: string, worldSlug: string, village: OwnedVillage): Promise<Entry> {
    const at = this.options.now(),
      previous = this.entries.get(village.villageId);
    // Counters and layers come from the same MVCC snapshot: a later read
    // seeing equal counters proves nothing structural committed after it.
    const entry = await withVillageProjection(
      this.db,
      accountId,
      worldSlug,
      village.villageId,
      async (tx, economy, current): Promise<Entry> => {
        const occupancyRows = await readVillageOccupancies(tx, current);
        const window = villageTerrainRegion(current, occupancyRows);
        const scopes = presentationScopes(current, window);
        const revisions = await readScopeRevisions(tx, current.worldId, scopes);
        const spatial = await this.spatial(
          tx,
          current,
          window,
          occupancyRows,
          at,
          JSON.stringify([window, revisions.split('\n').filter((line) => line.startsWith('spatial:'))]),
          previous?.worldId === current.worldId ? previous.spatial : undefined,
        );
        const protectedRows = await clearings(tx, current.worldId),
          market = await marketSettings(tx, economy);
        const layers: PresentationLayers = {
          ground: spatial.ground,
          resources: spatial.resources,
          cells: cellsLayer(
            villageCells(
              current,
              occupancyRows,
              groupVillageOccupancies(occupancyRows, current).canonicalByBuilding,
              spatial.features,
              protectedRows,
              spatial.buildable,
            ),
          ),
        };
        return {
          worldId: current.worldId,
          at: spatial.at,
          scopes,
          revisions,
          layers,
          presentation: assemble(
            { worldId: current.worldId, villageId: current.villageId, observedAt: economy.through.toISOString() },
            layers,
            market,
          ),
          spatial,
        };
      },
    );
    this.entries.delete(village.villageId);
    while (this.entries.size >= this.options.capacity) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(village.villageId, entry);
    return entry;
  }
  /** Ground and resources of the window: the previous ones while their chunks have not moved. The
   * freshness bound applies to them as to a whole capture: a wood lot falls due without a write. */
  private async spatial(
    tx: Transaction<Database>,
    village: OwnedVillage,
    window: CellWindow,
    occupancyRows: VillageOccupancyRows,
    at: number,
    key: string,
    previous: SpatialCapture | undefined,
  ): Promise<SpatialCapture> {
    if (previous && previous.key === key && at - previous.at < this.options.freshMs) return previous;
    const ground = await readGround(tx, village, window, occupancyRows, previous),
      features = await featuresInSnapshot(tx, village, window, false, true);
    return { at, key, features, ...ground, resources: resourcesLayer(features.map(presentedFeature)) };
  }
}

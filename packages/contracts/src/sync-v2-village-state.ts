import type { VillageState } from './villages.js';
import type { ProcessingOrder } from './processing.js';
import type { MarketJourney, TradeOffer } from './market.js';
import type { PresentedVillage } from './village-presentation.js';
import { visibleSyncV2Scope, type SyncV2Change, type SyncV2Scope, type SyncV2State } from './sync-v2.js';
import { wakesAt } from './energy.js';
import { emptyInfrastructure } from './infrastructure.js';
import type { TravelRoute } from './travel-paths.js';
import { desireRoutes } from './desire-routes.js';
import { recentWoodDroppedRequests } from './wood-dropped-requests.js';

const CELL_SIZE = 2.5;
type Entity<C extends SyncV2Change['component']> = Extract<SyncV2Change, { component: C }>['upsert'][number];
type Village = VillageState['village'];
type MarketExchange = NonNullable<Village['market']>['exchanges'][number];
type Garden = NonNullable<NonNullable<VillageState['cells'][number]['building']>['garden']>;

function wrappedDelta(value: number, origin: number, size: number): number {
  const direct = value - origin;
  return direct > size / 2 ? direct - size : direct < -size / 2 ? direct + size : direct;
}
const byTime = (a: string, b: string) => Date.parse(a) - Date.parse(b);

/** Historical VillageState rebuilt from applied V2 streams and the versioned
 * presentation, with the presence rules of the historical snapshot (recent
 * terminal history, in-progress missions). Returns null while a required
 * stream is not loaded: the caller keeps its previous state. */
export function villageStateFromSyncV2(
  sync: SyncV2State,
  presentation: PresentedVillage,
  observedAt: string,
): VillageState | null {
  const scope = (kind: string) => [...sync.scopes].find(([key]) => key.startsWith(kind + ':'))?.[1];
  const village = sync.scopes.get(`village:${sync.villageId}`),
    knowledge = scope('knowledge'),
    manifest = scope('manifest'),
    traffic = scope('traffic');
  if (
    !village ||
    !knowledge ||
    !manifest ||
    presentation.worldId !== sync.worldId ||
    presentation.villageId !== sync.villageId
  )
    return null;
  const values = [
    visibleSyncV2Scope(village),
    visibleSyncV2Scope(knowledge),
    visibleSyncV2Scope(manifest),
    ...(traffic ? [visibleSyncV2Scope(traffic)] : []),
  ];
  const list = <C extends SyncV2Change['component']>(component: C): Entity<C>[] => {
    const rows: Entity<C>[] = [];
    for (const map of values)
      for (const [key, value] of map) if (key.startsWith(component + ':')) rows.push(value as Entity<C>);
    return rows;
  };
  const identity = list('identity')[0],
    summary = list('populationSummary')[0],
    game = list('gameManifest')[0],
    science = list('knowledgeScience')[0];
  if (!identity || !summary || !game || !science) return null;
  const world = game.world,
    resources = list('resources').sort((a, b) => a.code.localeCompare(b.code));
  const wood = resources.find((row) => row.code === 'wood'),
    carrot = resources.find((row) => row.code === 'carrot');
  if (!wood || !carrot || !wood.productionUpdatedAt) return null;
  const buildings = new Map(list('buildings').map((row) => [row.id, row]));
  const plots = list('gardenPlots').sort((a, b) => a.cellX - b.cellX || a.cellY - b.cellY);
  const harvests = list('gardenHarvests'),
    expansions = list('buildingExpansions');
  const footprintOf = new Map<string, PresentedVillage['cells']>();
  const ownerAt = new Map<string, string>();
  for (const cell of presentation.cells)
    if (cell.footprint) {
      const rows = footprintOf.get(cell.footprint.buildingId) ?? [];
      rows.push(cell);
      footprintOf.set(cell.footprint.buildingId, rows);
      ownerAt.set(`${cell.cellX}:${cell.cellY}`, cell.footprint.buildingId);
    }
  const harvestAt = new Map<string, Entity<'gardenHarvests'>>();
  for (const harvest of harvests)
    if (harvest.plotCellX !== null && harvest.plotCellY !== null)
      for (const stop of harvest.stops.length
        ? harvest.stops
        : [{ cellX: harvest.plotCellX, cellY: harvest.plotCellY }])
        harvestAt.set(`${stop.cellX}:${stop.cellY}`, harvest);
  const garden = (logicalId: string, status: string): Garden | null => {
    const component = plots.filter((plot) => ownerAt.get(`${plot.cellX}:${plot.cellY}`) === logicalId);
    if (!component.length) return null;
    const members = new Set([logicalId, ...component.map((plot) => plot.buildingId)]);
    const footprint = footprintOf.get(logicalId) ?? [];
    const pending = footprint.filter((cell) => cell.footprint!.state === 'reserved').length;
    const ownExpansions = expansions
      .filter((expansion) => expansion.cells.some((cell) => ownerAt.get(`${cell.cellX}:${cell.cellY}`) === logicalId))
      .map(({ id, startedAt, completesAt, cells }) => ({ id, startedAt, completesAt, cells }))
      .sort((a, b) => a.completesAt.localeCompare(b.completesAt) || a.id.localeCompare(b.id));
    const legacy = harvests.find((harvest) => harvest.plotCellX === null && members.has(harvest.buildingId));
    return {
      storedCarrots: component.reduce((sum, plot) => sum + plot.amount, 0),
      capacity: component.reduce((sum, plot) => sum + plot.capacity, 0),
      productionPerHour: component.reduce((sum, plot) => sum + plot.productionPerHour, 0),
      productionUpdatedAt: observedAt,
      activeCellCount: status === 'completed' ? footprint.length - pending : 0,
      pendingCellCount: status === 'completed' ? pending : footprint.length,
      plots: component.map((plot) => {
        const harvest = harvestAt.get(`${plot.cellX}:${plot.cellY}`);
        return {
          cellX: plot.cellX,
          cellY: plot.cellY,
          storedCarrots: plot.amount,
          capacity: plot.capacity,
          productionPerHour: plot.productionPerHour,
          productionUpdatedAt: plot.productionUpdatedAt,
          full: plot.amount >= plot.capacity,
          harvest: harvest
            ? {
                id: harvest.id,
                startedAt: harvest.startedAt,
                completesAt: harvest.completesAt,
                reservedCarrots:
                  harvest.stops.find((stop) => stop.cellX === plot.cellX && stop.cellY === plot.cellY)
                    ?.reservedCarrots ?? harvest.reservedCarrots,
                transportMs: harvest.transportMs,
                path: harvest.path,
                stops: harvest.stops,
                returnPath: harvest.returnPath,
              }
            : null,
        };
      }),
      expansion: ownExpansions[0] ?? null,
      expansions: ownExpansions,
      harvest: legacy
        ? {
            id: legacy.id,
            startedAt: legacy.startedAt,
            completesAt: legacy.completesAt,
            workerCount: legacy.workerCount,
            reservedCarrots: legacy.reservedCarrots,
            transportMs: legacy.transportMs,
            path: legacy.path,
          }
        : null,
    };
  };
  const cells: VillageState['cells'] = presentation.cells.map((cell) => {
    const logical = cell.footprint?.buildingId,
      row = cell.displaysBuilding && logical ? buildings.get(logical) : undefined;
    return {
      id: `${cell.cellX}:${cell.cellY}`,
      cellX: cell.cellX,
      cellY: cell.cellY,
      x: wrappedDelta(cell.cellX, identity.anchorCellX, world.widthCells) * CELL_SIZE,
      z: wrappedDelta(cell.cellY, identity.anchorCellY, world.heightCells) * CELL_SIZE,
      building: row ? { ...row, garden: row.type === 'garden' ? garden(row.id, row.status) : null } : null,
      footprint: cell.footprint,
      canBuild: cell.canBuild,
    };
  });
  const recent = <T>(rows: T[], terminal: (row: T) => boolean, order: (a: T, b: T) => number, limit: number) =>
    [...rows.filter((row) => !terminal(row)), ...rows.filter(terminal).sort(order).slice(0, limit)].sort(order);
  const processing = recent<ProcessingOrder>(
    list('processingOrders'),
    (order) => ['completed', 'cancelled'].includes(order.status),
    (a, b) => byTime(b.createdAt, a.createdAt) || a.id.localeCompare(b.id),
    20,
  );
  const exchanges = recent<MarketExchange>(
    list('marketExchanges'),
    (exchange) => exchange.completedAt !== null,
    (a, b) => byTime(b.startedAt, a.startedAt) || a.id.localeCompare(b.id),
    20,
  );
  const visitors = list('visitors').sort((a, b) => byTime(a.arrivesAt, b.arrivesAt) || a.id.localeCompare(b.id));
  // Nothing is written when a request leaves the window: the stream still holds it.
  const woodDroppedRequests = recentWoodDroppedRequests(list('woodDroppedRequests'), observedAt);
  const townHall = [...buildings.values()].find((row) => row.type === 'town-hall');
  const villageState: Village = {
    id: identity.id,
    name: identity.name,
    anchorCellX: identity.anchorCellX,
    anchorCellY: identity.anchorCellY,
    ...(townHall ? { townHallBuildingId: townHall.id } : {}),
    resources,
    wood: wood.amount,
    carrots: carrot.amount,
    woodProductionPerHour: wood.productionPerHour,
    woodProductionUpdatedAt: wood.productionUpdatedAt,
    population: {
      ...omit(summary, ['id']),
      cohorts: list('cohorts')
        .map((cohort) => ({
          ...omit(cohort, ['clock']),
          ...(cohort.cartographer && cohort.clock.activity === 'resting' && !cohort.assignmentId
            ? { wakesAt: wakesAt(cohort.clock) }
            : {}),
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
      restHousing: list('restHousing').sort((a, b) => a.buildingId.localeCompare(b.buildingId)),
    },
    accomplishments: list('accomplishments').sort(
      (a, b) => a.completedAt.localeCompare(b.completedAt) || a.code.localeCompare(b.code),
    ),
    extractions: list('extractions')
      .filter((row) => row.status === 'in-progress')
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id)),
    worksites: list('worksites')
      .sort((a, b) => byTime(b.createdAt, a.createdAt) || a.id.localeCompare(b.id))
      .slice(0, 32),
    extractionPools: list('extractionPools').sort((a, b) => b.resource.localeCompare(a.resource)),
    exploitationOrders: list('exploitationOrders')
      .sort((a, b) => byTime(b.confirmedAt, a.confirmedAt))
      .slice(0, 32),
    processingOrders: processing,
    ...(visitors.length ? { visitors } : {}),
    ...(woodDroppedRequests.length ? { woodDroppedRequests } : {}),
    market: {
      ...presentation.market,
      // The server's rule, on the hall just received: the presentation is not read again when works end.
      ...(townHall && { unlocked: townHall.level >= 2 && townHall.status === 'completed' }),
      exchanges,
      offers: list('tradeOffers').sort((a: TradeOffer, b: TradeOffer) => byTime(b.createdAt, a.createdAt)),
      // Convoys are public: the world traffic stream when subscribed, else
      // only the village's own and incoming convoys from its private stream.
      journeys: (traffic ? list('convoys') : list('tradeJourneys')).filter(
        (row: MarketJourney) => Date.parse(row.returnsAt) > Date.parse(observedAt),
      ),
    },
  };
  // No road cell means no field, as for the historical reader.
  const roadCells = list('roadCells').sort((a, b) => a.cellX - b.cellX || a.cellY - b.cellY);
  const roadAccessories = list('roadAccessories').sort((a, b) => a.quarterX - b.quarterX || a.quarterY - b.quarterY);
  // No stored plan means the empty plan, as for the historical reader.
  // `desire` (T3c): the routes are the observed desire lines of the subscribed chunks, as the same
  // two-cell segments, kept by identity while no desire chunk moves. A state without the field is
  // the historical network, byte for byte.
  const desire = presentation.pathSource === 'desire';
  return {
    ...(desire ? { pathSource: 'desire' as const } : {}),
    infrastructure: list('infrastructure')[0]?.plan ?? emptyInfrastructure(),
    ...(roadCells.length ? { roadCells } : {}),
    ...(roadAccessories.length ? { roadAccessories } : {}),
    factoryEnabled: game.factoryEnabled,
    science: science.state,
    serverTime: observedAt,
    world,
    village: villageState,
    buildingTypes: game.buildingTypes,
    travelRoutes: desire ? desireRoutesFromSyncV2(sync, world) : presentation.travelRoutes,
    region: presentation.region,
    cells,
  };
}

/** A cell whose east edge (towards cell x + 1), south edge (towards cell
 * y + 1) or diagonal edge (south-east, towards x + 1, y + 1; south-west,
 * towards x - 1, y + 1) is a visible desire path (slices T3b and R2a). A
 * diagonal flag is present only when true, as on the wire. */
export interface DesirePathCell {
  cellX: number;
  cellY: number;
  east: boolean;
  south: boolean;
  southEast?: true;
  southWest?: true;
}
/** Visible desire path cells of every subscribed `desire` chunk, by canonical
 * cell "x,y". Derived from the applied streams, read-only, empty while none is
 * subscribed. A village whose presentation says `pathSource: 'desire'` draws
 * from it through `desireRoutesFromSyncV2` (T3c). Chunk scopes are disjoint,
 * so a cell comes from exactly one. */
export type DesirePaths = ReadonlyMap<string, DesirePathCell>;
export const NO_DESIRE_PATHS: DesirePaths = new Map();
const NO_DESIRE_ROUTES = Object.freeze([]) as unknown as TravelRoute[];

/** What a session's desire chunks derive to, kept while none of their scope objects is replaced:
 * `applySyncV2Batch` keeps the object of every scope a batch does not change, so a publication
 * that carries no desire change costs one pass over the scope list, never over the cells. One
 * entry per village; the table is small (an observer follows a few villages) and evicts the
 * oldest. */
interface DesireMemo {
  scopes: readonly SyncV2Scope[];
  paths: DesirePaths;
  routes: { size: string; routes: TravelRoute[] } | null;
}
const desireMemos = new Map<string, DesireMemo>(),
  DESIRE_MEMO_LIMIT = 16;
function desireMemoOf(sync: SyncV2State): DesireMemo {
  const scopes: SyncV2Scope[] = [];
  for (const [key, scope] of sync.scopes) if (key.startsWith('desire:')) scopes.push(scope);
  const id = `${sync.worldId}/${sync.villageId}`,
    known = desireMemos.get(id);
  if (known && known.scopes.length === scopes.length && known.scopes.every((scope, i) => scope === scopes[i]))
    return known;
  const paths = new Map<string, DesirePathCell>();
  for (const scope of scopes)
    for (const [entity, value] of visibleSyncV2Scope(scope)) {
      if (!entity.startsWith('desirePaths:')) continue;
      const cell = value as Entity<'desirePaths'>;
      paths.set(cell.id, {
        cellX: cell.cellX,
        cellY: cell.cellY,
        east: cell.east,
        south: cell.south,
        ...(cell.southEast ? { southEast: true as const } : {}),
        ...(cell.southWest ? { southWest: true as const } : {}),
      });
    }
  const memo: DesireMemo = { scopes, paths: paths.size ? paths : NO_DESIRE_PATHS, routes: null };
  desireMemos.delete(id);
  desireMemos.set(id, memo);
  while (desireMemos.size > DESIRE_MEMO_LIMIT) desireMemos.delete(desireMemos.keys().next().value!);
  return memo;
}
export function desirePathsFromSyncV2(sync: SyncV2State): DesirePaths {
  return desireMemoOf(sync).paths;
}
/** The desire paths of a session as the segments the village's consumers read (`desireRoutes`):
 * the same array, by identity, until a desire chunk of the session changes. */
export function desireRoutesFromSyncV2(
  sync: SyncV2State,
  world: { widthCells: number; heightCells: number },
): TravelRoute[] {
  const memo = desireMemoOf(sync),
    size = `${world.widthCells}x${world.heightCells}`;
  if (memo.routes?.size !== size)
    memo.routes = {
      size,
      routes: memo.paths.size ? desireRoutes(memo.paths.values(), world) : NO_DESIRE_ROUTES,
    };
  return memo.routes.routes;
}

/** Wire-only fields absent from the historical shapes (entity key, clock). */
function omit<T extends object, K extends keyof T>(row: T, keys: readonly K[]): Omit<T, K> {
  return Object.fromEntries(
    Object.entries(row).filter(([key]) => !(keys as readonly PropertyKey[]).includes(key)),
  ) as Omit<T, K>;
}

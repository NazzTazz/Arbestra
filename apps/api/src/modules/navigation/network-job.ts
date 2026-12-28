import type { GardenTourLeg, GeneratedLandscape, TravelNetworkState, TravelRoute } from '@arbestra/contracts';
import { RC1_CANONICAL_CHECKSUM } from '../onboarding/spawn-compute-protocol.js';
import { HttpError } from '../../errors.js';
import type { Rc1NetworkEdits } from './rc1-network-ground.js';

export interface NetworkJob {
  state: TravelNetworkState;
  refinement?: TravelRoute;
  /** Legs of a garden tour, each searched on its own (refonte des trajets T2). */
  legs?: GardenTourLeg[];
  /** Woodlands to route to besides every building and garden plot. */
  woodlandTargets?: string[];
  ground?: { sourceId: string; artifact?: string; edits: Rc1NetworkEdits };
}
export type NetworkLoader = (known: { sources: ReadonlySet<string> }) => Promise<NetworkJob>;
export interface TravelNetworkExecutor {
  network(load: NetworkLoader): Promise<TravelRoute[]>;
}

const encoded = new WeakMap<GeneratedLandscape, string>();
/** Copy only the geometry consumed by the planner, never accounts or economy. */
export function networkState(s: TravelNetworkState): TravelNetworkState {
  return {
    world: { id: s.world.id, widthCells: s.world.widthCells, heightCells: s.world.heightCells },
    village: {
      anchorCellX: s.village.anchorCellX,
      anchorCellY: s.village.anchorCellY,
      ...(s.village.townHallBuildingId === undefined ? {} : { townHallBuildingId: s.village.townHallBuildingId }),
    },
    region: {
      originCellX: s.region.originCellX,
      originCellY: s.region.originCellY,
      width: s.region.width,
      height: s.region.height,
      terrainCodes: s.region.terrainCodes,
      features: s.region.features.map((f) => ({
        id: f.id,
        type: f.type,
        cellX: f.cellX,
        cellY: f.cellY,
        deposit: f.deposit
          ? {
              state: f.deposit.state,
              ...(f.deposit.blocksCell === undefined ? {} : { blocksCell: f.deposit.blocksCell }),
              ...(f.deposit.cleared === undefined ? {} : { cleared: f.deposit.cleared }),
            }
          : null,
      })),
    },
    cells: s.cells.map((c) => ({
      cellX: c.cellX,
      cellY: c.cellY,
      footprint: c.footprint
        ? {
            buildingId: c.footprint.buildingId,
            ...(c.footprint.buildingType === undefined ? {} : { buildingType: c.footprint.buildingType }),
            ...(c.footprint.state === undefined ? {} : { state: c.footprint.state }),
          }
        : null,
      building: c.building
        ? {
            id: c.building.id,
            type: c.building.type,
            ...(c.building.quarterTurns === undefined ? {} : { quarterTurns: c.building.quarterTurns }),
            ...(c.building.visualLayout === undefined ? {} : { visualLayout: c.building.visualLayout }),
            ...(c.building.accesses === undefined ? {} : { accesses: c.building.accesses }),
            ...(c.building.garden
              ? { garden: { plots: c.building.garden.plots.map((p) => ({ cellX: p.cellX, cellY: p.cellY })) } }
              : {}),
          }
        : null,
    })),
    ...(s.infrastructure ? { infrastructure: s.infrastructure } : {}),
    ...(s.roadCells?.length ? { roadCells: s.roadCells } : {}),
    ...(s.trails?.length ? { trails: s.trails } : {}),
  };
}

/**
 * The geography of a worker, named by its content and never by its world: every world shares the
 * same one, and a load costs up to a second. The worker checks what it receives against this name.
 */
export const rc1SourceId = (checksum: string, seed: number | string) => `${checksum}:${seed}:rc1`;

/** A geography sent ahead of any calculation. */
export interface NavigationGeography {
  sourceId: string;
  artifact: string;
  width: number;
  height: number;
}

/** Geometry captured by the caller's transaction. Workers never read the database. */
export function networkJob(
  state: TravelNetworkState,
  ground: { data: GeneratedLandscape; navigationEdits: Rc1NetworkEdits } | undefined,
  known: { sources: ReadonlySet<string> },
): NetworkJob {
  if (!ground) return { state };
  const sourceId = rc1SourceId(RC1_CANONICAL_CHECKSUM, ground.data.seed);
  let artifact: string | undefined;
  if (!known.sources.has(sourceId)) {
    artifact = encoded.get(ground.data);
    if (!artifact) {
      artifact = JSON.stringify(ground.data);
      encoded.set(ground.data, artifact);
    }
  }
  return {
    state,
    ground: { sourceId, edits: ground.navigationEdits, ...(artifact === undefined ? {} : { artifact }) },
  };
}

/** A mission search reached its node bound before its goal (refonte des
 * trajets §4.2): `budget`, retryable, never `unreachable`. The worker reports
 * it by this message; the lane turns it into this HTTP error. */
export const NAVIGATION_BUDGET = 'NAVIGATION_BUDGET';
export function navigationBudgetError(): HttpError {
  return new HttpError(503, NAVIGATION_BUDGET, 'Trajet introuvable dans le budget de calcul. Réessayez.');
}

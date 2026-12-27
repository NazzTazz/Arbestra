import type { Selectable, Transaction } from 'kysely';
import type { VillageState } from '@arbestra/contracts';
import type { Database, PopulationCohortsTable } from '../../database/schema.js';
import { advanceEnergy, displayedEnergy } from './energy.js';
import { energyState, withoutAssignment } from './work.js';
import { housingCapacity } from './housing.js';
import { POPULATION_ARRIVAL_INTERVAL_MS } from './growth.js';

/** What a projection reads of a cohort. A large village has more than a
 * thousand of them: the columns no reader uses are left in the database. */
const COHORT_COLUMNS = [
  'id',
  'memberCount',
  'activity',
  'energy',
  'energyProgress',
  'energyUpdatedAt',
  'restingSince',
  'foodUsedSinceRest',
  'harvestId',
  'extractionId',
  'scienceActivityId',
  'processingLotId',
  'tradeJourneyId',
  'cartographer',
  'restBuildingId',
  'pendingRelease',
] as const;
export type ProjectedCohort = Pick<Selectable<PopulationCohortsTable>, (typeof COHORT_COLUMNS)[number]>;
type Home = { id: string; buildingType: string; level: number };

/** Members resting in each building, in one pass over the cohorts. */
export function restingByBuilding(
  cohorts: readonly Pick<ProjectedCohort, 'restBuildingId' | 'memberCount'>[],
): Map<string, number> {
  const resting = new Map<string, number>();
  for (const { restBuildingId, memberCount } of cohorts)
    if (restBuildingId) resting.set(restBuildingId, (resting.get(restBuildingId) ?? 0) + memberCount);
  return resting;
}

export function projectPopulation(
  cohorts: readonly ProjectedCohort[],
  homes: readonly Home[],
  growth: { nextArrivalAt: Date | null } | undefined,
  at: Date,
): VillageState['village']['population'] {
  const projected = cohorts.map((cohort) => ({ ...cohort, energy: advanceEnergy(energyState(cohort), at) }));
  const resting = restingByBuilding(cohorts);
  const capacity = homes.reduce((total, home) => total + housingCapacity(home.buildingType, home.level), 0);
  return {
    pendingRelease: {
      idle: cohorts.filter((c) => c.pendingRelease === 'idle').reduce((n, c) => n + c.memberCount, 0),
      resting: cohorts.filter((c) => c.pendingRelease === 'resting').reduce((n, c) => n + c.memberCount, 0),
    },
    total: projected.reduce((total, cohort) => total + cohort.memberCount, 0),
    housingCapacity: capacity,
    growth: {
      target: Math.floor(capacity / 2),
      arrivalIntervalMs: POPULATION_ARRIVAL_INTERVAL_MS,
      nextArrivalAt: growth?.nextArrivalAt?.toISOString() ?? null,
    },
    cohorts: projected.map((c) => ({
      id: c.id,
      memberCount: c.memberCount,
      activity: c.energy.activity,
      restBuildingId: c.restBuildingId,
      restingSince: c.energy.restingSince?.toISOString() ?? null,
      energy: displayedEnergy(c.energy),
      cartographer: c.cartographer,
      assignmentId: c.harvestId ?? c.extractionId ?? c.scienceActivityId ?? c.processingLotId ?? c.tradeJourneyId,
      assignmentKind: c.harvestId
        ? 'garden'
        : c.extractionId
          ? 'extraction'
          : c.scienceActivityId
            ? 'science'
            : c.processingLotId
              ? 'processing'
              : c.tradeJourneyId
                ? 'trade'
                : null,
    })),
    restHousing: homes
      .filter((home) => housingCapacity(home.buildingType, home.level) > 0)
      .map((home) => ({
        buildingId: home.id,
        capacity: housingCapacity(home.buildingType, home.level),
        restingCount: resting.get(home.id) ?? 0,
      })),
    restingWithoutHousing: projected
      .filter((c) => c.energy.activity === 'resting' && withoutAssignment(c) && c.restBuildingId === null)
      .reduce((n, c) => n + c.memberCount, 0),
    available: projected
      .filter((c) => c.energy.activity === 'idle' && withoutAssignment(c))
      .reduce((n, c) => n + c.memberCount, 0),
    working: projected.filter((c) => c.energy.activity === 'working').reduce((n, c) => n + c.memberCount, 0),
    resting: projected.filter((c) => c.energy.activity === 'resting').reduce((n, c) => n + c.memberCount, 0),
    energyCounts: Array.from({ length: 11 }, (_, energy) =>
      projected.filter((c) => displayedEnergy(c.energy) === energy).reduce((n, c) => n + c.memberCount, 0),
    ),
  };
}

/** Every cohort of the village, by id. `limit` bounds a caller that gives up beyond it. */
export function readVillageCohorts(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  limit?: number,
): Promise<ProjectedCohort[]> {
  const query = tx
    .selectFrom('populationCohorts')
    .select(COHORT_COLUMNS)
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .orderBy('id');
  return (limit === undefined ? query : query.limit(limit)).execute();
}

/** Aggregate reads are only for this explicitly derived summary. Selected
 * cohort entities use the separate reader below and never load buildings. */
export async function readPopulationProjection(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  at: Date,
  loaded?: { cohorts: readonly ProjectedCohort[]; homes: readonly Home[] },
) {
  const [cohorts, homes, growth] = await Promise.all([
    loaded?.cohorts ?? readVillageCohorts(tx, worldId, villageId),
    loaded?.homes ??
      tx
        .selectFrom('buildings')
        .select(['id', 'buildingType', 'level'])
        .where('worldId', '=', worldId)
        .where('villageId', '=', villageId)
        .where((eb) => eb.or([eb('status', '=', 'completed'), eb('targetLevel', 'is not', null)]))
        .execute(),
    tx
      .selectFrom('villagePopulations')
      .select('nextArrivalAt')
      .where('worldId', '=', worldId)
      .where('villageId', '=', villageId)
      .executeTakeFirst(),
  ]);
  return projectPopulation(cohorts, homes, growth, at);
}

export async function readCohortProjection(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  at: Date,
  ids: readonly string[],
) {
  if (!ids.length) return [];
  // Every arrival is its own cohort: a large village exceeds 1 024 cohorts.
  // The private snapshot already bounds the whole scope to 4 096 references.
  if (ids.length > 4096) throw new RangeError('Too many cohort ids');
  const cohorts = await tx
    .selectFrom('populationCohorts')
    .select(COHORT_COLUMNS)
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .where('id', 'in', [...new Set(ids)])
    .orderBy('id')
    .execute();
  return cohortViews(cohorts, at);
}

/** The cohort entities of the private stream, from rows already read. */
export function cohortViews(cohorts: readonly ProjectedCohort[], at: Date) {
  return projectPopulation(cohorts, [], undefined, at).cohorts!.map((view, index) => {
    const clock = energyState(cohorts[index]!);
    return {
      ...view,
      clock: {
        ...clock,
        updatedAt: clock.updatedAt.toISOString(),
        restingSince: clock.restingSince?.toISOString() ?? null,
      },
    };
  });
}

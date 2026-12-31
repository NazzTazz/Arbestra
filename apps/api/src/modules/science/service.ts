import { readVoyages } from './tales.js';
import { devTime } from '../operations/dev-timing.js';
import { readVillageExteriorBlocks } from '../worlds/building-exterior.js';
import { segmentCost, spawnDelta, travelledCells } from '@arbestra/contracts';
import { readRc1Ground } from '../worlds/rc1-ground.js';
import { sql, type Transaction } from 'kysely';
import type { Offering, ScienceCommand, ScienceState, TravelCell } from '@arbestra/contracts';
import { combinedPeriod, measureRegime, TAU } from '@arbestra/contracts/cosmology';
import type { Database } from '../../database/schema.js';
import { assertSpatialCoverage } from '../worlds/spatial-locks.js';
import { HttpError } from '../../errors.js';
import {
  assignWorkers,
  eligibleWorkers,
  isAwaited,
  materializeCohorts,
  reconcileRestHousing,
  releaseWorkers,
  withoutAssignment,
  energyState,
  clearWorksiteRotation,
} from '../population/work.js';
import { beginRest, canWorkFor } from '../population/energy.js';
import type { VillageEconomy } from '../villages/reconcile-economy.js';
import { normalizeCell } from '../worlds/coordinates.js';
import {
  CARTOGRAPHER_TRAINING_MS,
  knowledgeProfile,
  prerequisitesMet,
  programVisible,
  SCIENCE_PROGRAMS,
  UNIVERSITY_CAPACITIES,
  type Mastery,
  type ProgramDefinition,
} from './programs.js';
import {
  arriveAt,
  expeditionIds,
  leaveAt,
  luggageOf,
  packedCarrots,
  planVisit,
  readCamps,
  recallVisit,
  returnOffering,
  takeOffering,
  visitOf,
  voyageView,
} from './visits.js';
import { planFatigue, reachStageAt, sleepsUntil, sleptMs } from './stages.js';
import { reachedSmoke, smokeOf, smokeView } from './smoke.js';
import { sciencePath, type ScienceWorld } from './navigation.js';
import { travelDuration } from '@arbestra/contracts';
import { refineVillagePath } from '../villages/service.js';
import { pathRoadLookup, pathTrailLookup } from '../navigation/road-cost.js';

export const SCIENCE_WAKE_TASK = 'science.wake';
// Short reservations let several centres contribute and staffing changes apply
// promptly, while staying below the product's ten-minute maximum batch.
const BATCH_MS = 60_000;
const SURVEY_MS = 60_000;
const HISTORICAL_HALF_SIZE = 32;
const key = (p: TravelCell) => `${p.cellX}:${p.cellY}`;

async function context(tx: Transaction<Database>, economy: VillageEconomy) {
  return tx
    .selectFrom('villages')
    .innerJoin('worlds', 'worlds.id', 'villages.worldId')
    .select(['ownerAccountId', 'anchorCellX', 'anchorCellY', 'widthCells', 'heightCells', 'chunkSize'])
    .where('villages.worldId', '=', economy.worldId)
    .where('villages.id', '=', economy.villageId)
    .executeTakeFirstOrThrow();
}

/** The village is already locked. This player/world latch serializes shared
 * mastery; nothing under it acquires another village or a deposit lock. */
export async function lockScience(tx: Transaction<Database>, economy: VillageEconomy) {
  const village = await context(tx, economy);
  await tx
    .insertInto('playerScience')
    .values({ worldId: economy.worldId, accountId: village.ownerAccountId, observationsSince: null, solarReport: null })
    .onConflict((oc) => oc.columns(['worldId', 'accountId']).doNothing())
    .execute();
  const science = await tx
    .selectFrom('playerScience')
    .selectAll()
    .where('worldId', '=', economy.worldId)
    .where('accountId', '=', village.ownerAccountId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  return { village, science, accountId: village.ownerAccountId };
}

export async function levelsFor(tx: Transaction<Database>, worldId: string, accountId: string): Promise<Mastery> {
  const rows = await tx
    .selectFrom('sciencePrograms')
    .select(['discipline', 'level'])
    .where('worldId', '=', worldId)
    .where('accountId', '=', accountId)
    .where('acquiredAt', 'is not', null)
    .execute();
  const levels: Mastery = { mathematics: 0, geography: 0, astronomy: 0 };
  for (const row of rows) levels[row.discipline] = Math.max(levels[row.discipline], row.level);
  return levels;
}

async function evidence(tx: Transaction<Database>, worldId: string, accountId: string) {
  const science = await tx
    .selectFrom('playerScience')
    .select(['solarReport', 'observationsSince'])
    .select((eb) =>
      eb
        .selectFrom('sciencePlaces')
        .select(sql<number>`count(*)::integer`.as('count'))
        .where('worldId', '=', worldId)
        .where('accountId', '=', accountId)
        .where('surveyed', '=', true)
        .as('places'),
    )
    .where('worldId', '=', worldId)
    .where('accountId', '=', accountId)
    .executeTakeFirstOrThrow();
  return { places: science.places ?? 0, solar: science.solarReport !== null, since: science.observationsSince };
}
function evidenceMet(program: ProgramDefinition, facts: { places: number; solar: boolean }) {
  return program.evidence === 'none' || (program.evidence === 'surveys' ? facts.places >= 2 : facts.solar);
}
function needsFor(program: ProgramDefinition, facts: { places: number; solar: boolean }) {
  return evidenceMet(program, facts)
    ? []
    : [
        program.evidence === 'surveys'
          ? `Deux relevés rapportés de lieux distincts (${Math.min(2, facts.places)}/2).`
          : 'Une campagne locale d’observations du ciel sur 24 heures réelles.',
      ];
}

async function notify(tx: Transaction<Database>, economy: VillageEconomy, subjectId: string, dueAt: Date) {
  await tx
    .insertInto('scheduledTasks')
    .values({
      worldId: economy.worldId,
      taskType: SCIENCE_WAKE_TASK,
      subjectId,
      payload: { villageId: economy.villageId },
      dueAt,
      availableAt: dueAt,
      lastError: null,
      completedAt: null,
    })
    .onConflict((oc) => oc.doNothing())
    .execute();
}

/** Shared evidence/mastery can unblock another campus. Notify it without
 * acquiring its village; its worker will respect the normal village-first order. */
async function wakeOtherCampuses(tx: Transaction<Database>, economy: VillageEconomy, accountId: string) {
  const campuses = await tx
    .selectFrom('buildings')
    .innerJoin('villages', (join) =>
      join.onRef('villages.id', '=', 'buildings.villageId').onRef('villages.worldId', '=', 'buildings.worldId'),
    )
    .select('buildings.villageId')
    .distinct()
    .where('buildings.worldId', '=', economy.worldId)
    .where('villages.ownerAccountId', '=', accountId)
    .where('buildingType', '=', 'university')
    .where('status', '=', 'completed')
    .where('buildings.villageId', '!=', economy.villageId)
    .execute();
  for (const campus of campuses)
    await notify(tx, { ...economy, villageId: campus.villageId }, campus.villageId, economy.through);
}

/** Actual immutable terrain measurements; called only for known initial ground
 * or cells genuinely visited by a returned survey. */
async function recordPlaces(
  tx: Transaction<Database>,
  world: ScienceWorld,
  accountId: string,
  cells: TravelCell[],
  at: Date,
  surveys: readonly TravelCell[],
  activityId: string | null,
) {
  const surveyed = new Set(surveys.map(key));
  const unique = [
    ...new Map(
      [...cells, ...surveys]
        .filter((p) => Number.isInteger(p.cellX) && Number.isInteger(p.cellY))
        .map((p) => [key(p), p]),
    ).values(),
  ];
  const wanted = new Map(
    unique.map((p) => {
      const chunkX = Math.floor(p.cellX / world.chunkSize),
        chunkY = Math.floor(p.cellY / world.chunkSize);
      return [`${chunkX}:${chunkY}`, { chunkX, chunkY }] as const;
    }),
  );
  if (!wanted.size) return;
  const chunks = await tx
    .selectFrom('worldChunks')
    .select(['chunkX', 'chunkY', 'terrainCodes', 'elevations'])
    .where('worldId', '=', world.id)
    .where((eb) =>
      eb.or([...wanted.values()].map((c) => eb.and([eb('chunkX', '=', c.chunkX), eb('chunkY', '=', c.chunkY)]))),
    )
    .execute();
  const byChunk = new Map(chunks.map((c) => [`${c.chunkX}:${c.chunkY}`, c]));
  const generation = await tx
    .selectFrom('worlds')
    .select('generationVersion')
    .where('id', '=', world.id)
    .executeTakeFirstOrThrow();
  const rc1 = generation.generationVersion === 3 ? await readRc1Ground(tx, world.id) : null;
  const rows = unique.map((p) => {
    const chunk = byChunk.get(`${Math.floor(p.cellX / world.chunkSize)}:${Math.floor(p.cellY / world.chunkSize)}`);
    if (!chunk) throw new HttpError(409, 'WORLD_NOT_READY', 'Terrain incomplet pour les relevés.');
    const index = (p.cellY % world.chunkSize) * world.chunkSize + (p.cellX % world.chunkSize);
    const measurement = rc1?.cell(p.cellX, p.cellY);
    return {
      worldId: world.id,
      accountId,
      ...p,
      terrainCode: measurement?.code ?? chunk.terrainCodes[index]!,
      elevation: measurement?.elevation ?? chunk.elevations[index]!,
      observedAt: at,
      surveyed: surveyed.has(key(p)),
      sourceActivityId: activityId,
    };
  });
  for (let i = 0; i < rows.length; i += 500)
    await tx
      .insertInto('sciencePlaces')
      .values(rows.slice(i, i + 500))
      .onConflict((oc) =>
        oc.columns(['worldId', 'accountId', 'cellX', 'cellY']).doUpdateSet({
          surveyed: sql`science_places.surveyed or excluded.surveyed`,
          terrainCode: sql`excluded.terrain_code`,
          elevation: sql`excluded.elevation`,
          observedAt: sql`greatest(science_places.observed_at,excluded.observed_at)`,
          // A transit updates the observation, not the evidence of an actual survey.
          sourceActivityId: sql`case when excluded.surveyed then excluded.source_activity_id
        when science_places.surveyed then coalesce(science_places.source_activity_id,excluded.source_activity_id)
        else coalesce(excluded.source_activity_id,science_places.source_activity_id) end`,
        }),
      )
      .execute();
}

async function initializeKnowledge(tx: Transaction<Database>, economy: VillageEconomy) {
  const { village, science, accountId } = await lockScience(tx, economy);
  const first = await tx
    .selectFrom('buildings')
    .innerJoin('villages', 'villages.id', 'buildings.villageId')
    .select([
      'buildings.completedAt',
      'buildings.id',
      'villages.anchorCellX as observationX',
      'villages.anchorCellY as observationY',
    ])
    .where('buildings.worldId', '=', economy.worldId)
    .where('villages.worldId', '=', economy.worldId)
    .where('villages.ownerAccountId', '=', accountId)
    .where('buildingType', '=', 'university')
    .where('completedAt', 'is not', null)
    .orderBy('buildings.completedAt')
    .executeTakeFirst();
  if (!science.observationsSince && first?.completedAt) {
    science.observationsSince = first.completedAt;
    await tx
      .updateTable('playerScience')
      .set({ observationsSince: first.completedAt })
      .where('worldId', '=', economy.worldId)
      .where('accountId', '=', accountId)
      .execute();
    await notify(tx, economy, first.id, new Date(first.completedAt.getTime() + combinedPeriod()));
  }
  if (
    !science.solarReport &&
    science.observationsSince &&
    economy.through.getTime() >= science.observationsSince.getTime() + combinedPeriod()
  ) {
    const observationX = first?.observationX ?? village.anchorCellX,
      observationY = first?.observationY ?? village.anchorCellY;
    const u = (observationX / village.widthCells) * TAU,
      v = (observationY / village.heightCells) * TAU + Math.PI;
    const regime = measureRegime(u, v);
    await tx
      .updateTable('playerScience')
      .set({
        solarReport: JSON.stringify({
          cellX: observationX,
          cellY: observationY,
          from: science.observationsSince.toISOString(),
          through: new Date(science.observationsSince.getTime() + combinedPeriod()).toISOString(),
          days: regime.days,
          dayFraction: regime.dayFraction,
          intervals: regime.intervals,
          samples: 1024,
        }),
      })
      .where('worldId', '=', economy.worldId)
      .where('accountId', '=', accountId)
      .execute();
    await wakeOtherCampuses(tx, economy, accountId);
  }
  // Current historical 64×64 snapshot, per village; never grant a mastery.
  const initial = await tx
    .selectFrom('sciencePlaces')
    .select('cellX')
    .where('worldId', '=', economy.worldId)
    .where('accountId', '=', accountId)
    .where('cellX', '=', village.anchorCellX)
    .where('cellY', '=', village.anchorCellY)
    .executeTakeFirst();
  if (!initial) {
    const cells: TravelCell[] = [];
    for (let y = -HISTORICAL_HALF_SIZE; y < HISTORICAL_HALF_SIZE; y++)
      for (let x = -HISTORICAL_HALF_SIZE; x < HISTORICAL_HALF_SIZE; x++)
        cells.push({
          cellX: normalizeCell(village.anchorCellX + x, village.widthCells),
          cellY: normalizeCell(village.anchorCellY + y, village.heightCells),
        });
    await recordPlaces(tx, { id: economy.worldId, ...village }, accountId, cells, economy.through, [], null);
  }
  return { village, accountId };
}

async function acquireReady(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  accountId: string,
  knownFacts?: Awaited<ReturnType<typeof evidence>>,
) {
  const facts = knownFacts ?? (await evidence(tx, economy.worldId, accountId));
  const programs = await tx
    .selectFrom('sciencePrograms')
    .selectAll()
    .where('worldId', '=', economy.worldId)
    .where('accountId', '=', accountId)
    .where('acquiredAt', 'is', null)
    .where('paused', '=', false)
    .execute();
  for (const row of programs) {
    const definition = SCIENCE_PROGRAMS.find((p) => p.code === row.code)!;
    if (Number(row.workDoneMs) >= definition.workRequiredMs && evidenceMet(definition, facts)) {
      await tx
        .updateTable('sciencePrograms')
        .set({ acquiredAt: economy.through })
        .where('worldId', '=', economy.worldId)
        .where('accountId', '=', accountId)
        .where('code', '=', row.code)
        .where('acquiredAt', 'is', null)
        .execute();
      await wakeOtherCampuses(tx, economy, accountId);
    }
  }
}

/** Demolition of the buildings hosting activities (docs/SPEC-DEMOLITION.md
 * §9): the activities in progress there end without granting research or
 * training; their workers are released and the activity rows deleted. The
 * other campuses of the account are woken, as at a completion. Caller holds
 * the village lock, with `through` read after it. */
export async function abandonScienceAt(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  buildingIds: readonly string[],
): Promise<void> {
  if (!buildingIds.length) return;
  const activities = await tx
    .selectFrom('scienceActivities')
    .select(['id', 'workerCount'])
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('buildingId', 'in', buildingIds)
    .where('status', '=', 'in-progress')
    .orderBy('id')
    .execute();
  if (!activities.length) return;
  const { accountId } = await lockScience(tx, economy);
  const cohorts = await materializeCohorts(tx, economy.worldId, economy.villageId, economy.through);
  for (const activity of activities)
    await releaseWorkers(
      tx,
      cohorts.filter((c) => c.scienceActivityId === activity.id),
      activity.workerCount,
      economy.through,
    );
  await tx
    .deleteFrom('scienceActivities')
    .where('worldId', '=', economy.worldId)
    .where(
      'id',
      'in',
      activities.map((a) => a.id),
    )
    .execute();
  await wakeOtherCampuses(tx, economy, accountId);
}

/** Called in chronological order with the village's other due transitions. */
export async function arriveScienceVisitAt(tx: Transaction<Database>, economy: VillageEconomy, id: string, at: Date) {
  // Science before the visits of the world, as everywhere.
  await lockScience(tx, economy);
  const activityId = await arriveAt(tx, economy, id, at);
  return activityId ? expeditionDeadlines(tx, economy, activityId) : [];
}

/** Called in chronological order with the village's other due transitions. */
export async function leaveScienceVisitAt(tx: Transaction<Database>, economy: VillageEconomy, id: string, at: Date) {
  await lockScience(tx, economy);
  const activityId = await leaveAt(tx, economy, id, at);
  return activityId ? expeditionDeadlines(tx, economy, activityId) : [];
}

/** Called in chronological order with the village's other due transitions. */
export async function reachScienceStageAt(tx: Transaction<Database>, economy: VillageEconomy, id: string, at: Date) {
  await lockScience(tx, economy);
  return (await reachStageAt(tx, economy, id, at)) ? expeditionDeadlines(tx, economy, id) : [];
}

export type ExpeditionDeadline = {
  id: string;
  type: 'science' | 'science-stage' | 'science-visit' | 'science-departure';
  through: Date;
};
/** What an expedition still has to live, each with its notification. */
async function expeditionDeadlines(tx: Transaction<Database>, economy: VillageEconomy, activityId: string) {
  const row = await tx
      .selectFrom('scienceActivities')
      .select(['stageAt', 'completesAt'])
      .where('worldId', '=', economy.worldId)
      .where('id', '=', activityId)
      .executeTakeFirstOrThrow(),
    visit = await visitOf(tx, economy.worldId, activityId),
    deadlines: ExpeditionDeadline[] = [{ id: activityId, type: 'science', through: row.completesAt }];
  if (row.stageAt) deadlines.push({ id: activityId, type: 'science-stage', through: row.stageAt });
  if (visit?.status === 'planned') deadlines.push({ id: visit.id, type: 'science-visit', through: visit.arrivesAt });
  if (visit?.status === 'arrived' && !visit.settledAt)
    deadlines.push({ id: visit.id, type: 'science-departure', through: visit.leavesAt! });
  for (const deadline of deadlines) await notify(tx, economy, activityId, deadline.through);
  return deadlines;
}

/** Called in chronological order with the village's other due transitions. */
export async function completeScienceAt(tx: Transaction<Database>, economy: VillageEconomy, id: string, at: Date) {
  const { accountId, village } = await lockScience(tx, economy);
  const activity = await tx
    .selectFrom('scienceActivities')
    .selectAll()
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (!activity || activity.status !== 'in-progress' || activity.completesAt.getTime() !== at.getTime()) return;
  const cohorts = await materializeCohorts(tx, economy.worldId, economy.villageId, at);
  const workers = cohorts.filter((c) => c.scienceActivityId === id);
  if (activity.kind === 'training')
    await tx
      .updateTable('populationCohorts')
      .set({ cartographer: true })
      .where('worldId', '=', economy.worldId)
      .where('villageId', '=', economy.villageId)
      .where('scienceActivityId', '=', id)
      .execute();
  await releaseWorkers(tx, workers, activity.workerCount, at);
  await tx
    .updateTable('scienceActivities')
    .set({ status: 'completed', completedAt: at })
    .where('worldId', '=', economy.worldId)
    .where('id', '=', id)
    .execute();
  if (activity.kind === 'research')
    await tx
      .updateTable('sciencePrograms')
      .set({ workDoneMs: sql`work_done_ms + ${activity.workMs}::bigint` })
      .where('worldId', '=', economy.worldId)
      .where('accountId', '=', accountId)
      .where('code', '=', activity.programCode!)
      .execute();
  // The village lock and the status above make this credit the only one.
  const visit =
    activity.offering || activity.kind === 'exploration' || activity.kind === 'survey'
      ? await visitOf(tx, economy.worldId, id)
      : undefined;
  if (activity.offering && !visit?.offeringGivenAt) await returnOffering(tx, economy, activity.offering, at);
  if (activity.provisions)
    await returnOffering(tx, economy, [{ resourceCode: 'carrot', amount: activity.provisions }], at);
  if (activity.kind === 'survey' || activity.kind === 'exploration') {
    const world = { id: economy.worldId, ...village };
    const visitedCells = travelledCells(activity.pathCells, village);
    await recordPlaces(tx, world, accountId, visitedCells, at, activity.surveyCells, id);
    await wakeOtherCampuses(tx, economy, accountId);
    // Dated exterior report. Never expose owner, stocks, workers or live production.
    const visited = new Set(visitedCells.map(key));
    const others = await tx
      .selectFrom('villages')
      .select(['id', 'name', 'anchorCellX', 'anchorCellY'])
      .where('worldId', '=', economy.worldId)
      .where('ownerAccountId', '!=', accountId)
      .execute();
    for (const other of others)
      if (
        visited.has(key({ cellX: other.anchorCellX, cellY: other.anchorCellY })) ||
        // The traveller tells who received it.
        (visit?.status === 'arrived' && visit.hostVillageId === other.id) ||
        // It went to the end of the smoke, received or not; a recalled one has nothing surveyed,
        // and one that turned back before the neighbour's has not seen it.
        (activity.smokeVillageId === other.id &&
          activity.surveyCells.length > 0 &&
          reachedSmoke(activity.surveyCells[0]!, { cellX: other.anchorCellX, cellY: other.anchorCellY }, village))
      ) {
        const blocks = await readVillageExteriorBlocks(tx, world, [other.id]);
        await tx
          .insertInto('scienceVillageReports')
          .values({
            worldId: economy.worldId,
            accountId,
            villageId: other.id,
            name: other.name,
            anchorCellX: other.anchorCellX,
            anchorCellY: other.anchorCellY,
            observedAt: at,
            blocks: JSON.stringify(
              blocks.map(({ x, y, width, depth, garden, underConstruction, exterior }) => ({
                x,
                y,
                width,
                depth,
                garden,
                underConstruction,
                exterior,
              })),
            ),
          })
          .onConflict((oc) =>
            oc
              .columns(['worldId', 'accountId', 'villageId'])
              .doUpdateSet({ name: other.name, observedAt: at, blocks: sql`excluded.blocks` }),
          )
          .execute();
      }
  }
  await acquireReady(tx, { ...economy, through: at }, accountId);
}

async function freeCapacity(tx: Transaction<Database>, economy: VillageEconomy, buildingId: string) {
  const building = await tx
    .selectFrom('buildings')
    .select(['level', 'status', 'buildingType'])
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('id', '=', buildingId)
    .executeTakeFirst();
  if (!building || building.buildingType !== 'university' || building.status !== 'completed') return null;
  const capacity = UNIVERSITY_CAPACITIES.find((c) => c.level === building.level)!;
  const active = await tx
    .selectFrom('scienceActivities')
    .select('workerCount')
    .where('worldId', '=', economy.worldId)
    .where('buildingId', '=', buildingId)
    .where('status', '=', 'in-progress')
    .execute();
  return {
    centres: capacity.centres - active.length,
    workers: capacity.workers - active.reduce((n, a) => n + a.workerCount, 0),
  };
}

async function startActivity(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  accountId: string,
  input: {
    buildingId: string | null;
    programCode: string | null;
    kind: 'research' | 'training' | 'survey' | 'exploration';
    workers: number;
    durationMs: number;
    workMs: number;
    path?: TravelCell[];
    surveys?: TravelCell[];
    /** One-way duration of a survey or exploration (083). */
    transportMs?: number;
    offering?: Offering | null;
    provisions?: number | undefined;
    /** Sleeps on the way: any energy is enough to leave. */
    rests?: boolean | undefined;
    smokeVillageId?: string | undefined;
  },
) {
  const cohorts = await materializeCohorts(tx, economy.worldId, economy.villageId, economy.through);
  const expedition = input.kind === 'survey' || input.kind === 'exploration';
  const eligible = eligibleWorkers(cohorts, input.rests ? 0 : input.durationMs, expedition)
    .filter((c) => !expedition || c.cartographer)
    .filter(
      (c) =>
        (input.kind !== 'training' || !c.cartographer) && (!input.buildingId || c.avoidWorksiteId !== input.buildingId),
    );
  // The most rested leaves first: the others would sleep sooner.
  if (input.rests) eligible.sort((a, b) => b.energy - a.energy || b.energyProgress - a.energyProgress);
  if (eligible.reduce((n, c) => n + c.memberCount, 0) < input.workers) return false;
  const completesAt = new Date(economy.through.getTime() + input.durationMs);
  await assertSpatialCoverage(tx, economy.worldId, input.path ?? [], 'shared', 1, 'science trip');
  const activity = await tx
    .insertInto('scienceActivities')
    .values({
      worldId: economy.worldId,
      villageId: economy.villageId,
      accountId,
      buildingId: input.buildingId,
      programCode: input.programCode,
      kind: input.kind,
      workerCount: input.workers,
      workMs: input.workMs,
      startedAt: economy.through,
      completesAt,
      completedAt: null,
      status: 'in-progress',
      pathCells: sql`${JSON.stringify(input.path ?? [])}::jsonb`,
      surveyCells: sql`${JSON.stringify(input.surveys ?? [])}::jsonb`,
      transportMs: input.transportMs ?? null,
      offering: input.offering ? JSON.stringify(input.offering) : null,
      provisions: input.provisions ?? 0,
      smokeVillageId: input.smokeVillageId ?? null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await assignWorkers(tx, eligible, input.workers, {
    harvestId: null,
    extractionId: null,
    scienceActivityId: activity.id,
  });
  if (input.buildingId) await clearWorksiteRotation(tx, economy.worldId, economy.villageId, input.buildingId);
  await notify(tx, economy, activity.id, completesAt);
  return activity.id;
}

/** After manual commands, admit new batches at H, never in the past. Engaged
 * batches retain their due dates; free centres follow least-recently-started order. */
export async function admitScience(tx: Transaction<Database>, economy: VillageEconomy) {
  const { accountId } = await initializeKnowledge(tx, economy);
  const facts = await evidence(tx, economy.worldId, accountId);
  await acquireReady(tx, economy, accountId, facts);
  const levels = await levelsFor(tx, economy.worldId, accountId);
  const astro = SCIENCE_PROGRAMS.find((p) => p.code === 'astronomy-1')!;
  if (prerequisitesMet(astro, levels) && facts.solar && !levels.astronomy) {
    await tx
      .insertInto('sciencePrograms')
      .values({
        worldId: economy.worldId,
        accountId,
        code: astro.code,
        discipline: astro.discipline,
        level: 1,
        workDoneMs: 0,
        paused: false,
        acquiredAt: null,
        createdAt: economy.through,
        workerCap: 1,
      })
      .onConflict((oc) => oc.columns(['worldId', 'accountId', 'code']).doNothing())
      .execute();
    const campus = await tx
      .selectFrom('buildings')
      .select('id')
      .where('worldId', '=', economy.worldId)
      .where('villageId', '=', economy.villageId)
      .where('buildingType', '=', 'university')
      .where('status', '=', 'completed')
      .orderBy('id')
      .executeTakeFirst();
    if (campus)
      await tx
        .insertInto('scienceContributions')
        .values({
          worldId: economy.worldId,
          villageId: economy.villageId,
          accountId,
          buildingId: campus.id,
          programCode: astro.code,
          workerCap: 1,
          requestedAt: economy.through,
          lastStartedAt: null,
        })
        .onConflict((oc) => oc.columns(['worldId', 'buildingId', 'programCode']).doNothing())
        .execute();
  }
  const contributions = await tx
    .selectFrom('scienceContributions')
    .selectAll()
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .orderBy(sql`last_started_at asc nulls first`)
    .orderBy('requestedAt')
    .orderBy('programCode')
    .orderBy('buildingId')
    .execute();
  let rested = false;
  for (const contribution of contributions) {
    const program = await tx
      .selectFrom('sciencePrograms')
      .selectAll()
      .where('worldId', '=', economy.worldId)
      .where('accountId', '=', accountId)
      .where('code', '=', contribution.programCode)
      .executeTakeFirstOrThrow();
    if (program.acquiredAt || program.paused) continue;
    const definition = SCIENCE_PROGRAMS.find((p) => p.code === program.code)!;
    // Theory may proceed without data; the last quarter validates the model.
    const limit = evidenceMet(definition, facts)
      ? definition.workRequiredMs
      : Math.floor(definition.workRequiredMs * 0.75);
    const outstanding = await tx
      .selectFrom('scienceActivities')
      .select(['workerCount', 'workMs'])
      .where('worldId', '=', economy.worldId)
      .where('accountId', '=', accountId)
      .where('programCode', '=', program.code)
      .where('status', '=', 'in-progress')
      .execute();
    const remaining = limit - Number(program.workDoneMs) - outstanding.reduce((n, a) => n + Number(a.workMs), 0);
    const capacity = await freeCapacity(tx, economy, contribution.buildingId);
    if (!capacity || capacity.centres <= 0 || remaining <= 0) continue;
    const cohorts = await materializeCohorts(tx, economy.worldId, economy.villageId, economy.through);
    const available = eligibleWorkers(cohorts, Math.min(BATCH_MS, remaining)).reduce((n, c) => n + c.memberCount, 0);
    for (const cohort of cohorts) {
      if (
        !withoutAssignment(cohort) ||
        cohort.activity !== 'idle' ||
        isAwaited(cohort) ||
        canWorkFor(energyState(cohort), Math.min(BATCH_MS, remaining))
      )
        continue;
      const rest = beginRest(energyState(cohort));
      if (rest) {
        rested = true;
        await tx
          .updateTable('populationCohorts')
          .set({ activity: rest.activity, restingSince: rest.restingSince })
          .where('worldId', '=', economy.worldId)
          .where('villageId', '=', economy.villageId)
          .where('id', '=', cohort.id)
          .execute();
      }
    }
    const workers = Math.min(
      capacity.workers,
      contribution.workerCap,
      available,
      program.workerCap - outstanding.reduce((n, a) => n + a.workerCount, 0),
    );
    if (workers < 1) continue;
    const durationMs = Math.min(BATCH_MS, Math.ceil(remaining / workers));
    if (
      await startActivity(tx, economy, accountId, {
        kind: 'research',
        buildingId: contribution.buildingId,
        programCode: program.code,
        workers,
        durationMs,
        workMs: Math.min(remaining, durationMs * workers),
      })
    )
      await tx
        .updateTable('scienceContributions')
        .set({ lastStartedAt: economy.through })
        .where('worldId', '=', economy.worldId)
        .where('buildingId', '=', contribution.buildingId)
        .where('programCode', '=', program.code)
        .execute();
  }
  // A rest begun here takes its bed now and wakes through the worker, even
  // when this admission is the last step of a worker task (071).
  if (rested) await reconcileRestHousing(tx, economy.worldId, economy.villageId, economy.through);
  // Rest/centre waiting must progress offline. Missing evidence instead wakes
  // at the survey return or solar deadline; it needs no minute-by-minute polling.
  const pendingPrograms = contributions.length
    ? await tx
        .selectFrom('sciencePrograms')
        .selectAll()
        .where('worldId', '=', economy.worldId)
        .where('accountId', '=', accountId)
        .where(
          'code',
          'in',
          contributions.map((c) => c.programCode),
        )
        .where('acquiredAt', 'is', null)
        .where('paused', '=', false)
        .execute()
    : [];
  const pending = pendingPrograms.some((p) => {
    const definition = SCIENCE_PROGRAMS.find((d) => d.code === p.code)!;
    return Number(p.workDoneMs) < definition.workRequiredMs * (evidenceMet(definition, facts) ? 1 : 0.75);
  });
  if (!pending) return;
  const localActive = await tx
    .selectFrom('scienceActivities')
    .select('id')
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('status', '=', 'in-progress')
    .executeTakeFirst();
  if (!localActive) {
    const wake = new Date(Math.floor(economy.through.getTime() / 60_000) * 60_000 + 60_000);
    await tx
      .insertInto('scheduledTasks')
      .values({
        worldId: economy.worldId,
        taskType: SCIENCE_WAKE_TASK,
        subjectId: economy.villageId,
        payload: { villageId: economy.villageId },
        dueAt: wake,
        availableAt: wake,
        completedAt: null,
        lastError: null,
      })
      .onConflict((oc) => oc.doNothing())
      .execute();
  }
}

export async function scienceCommand(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  command: ScienceCommand,
  preparedPath?: TravelCell[],
  /** The neighbour a followed smoke leads to, chosen by the server. */
  smokeVillageId?: string,
) {
  const { village, accountId } = await initializeKnowledge(tx, economy),
    levels = await levelsFor(tx, economy.worldId, accountId);
  if (command.action === 'pause' || command.action === 'resume') {
    const changed = await tx
      .updateTable('sciencePrograms')
      .set({ paused: command.action === 'pause' })
      .where('worldId', '=', economy.worldId)
      .where('accountId', '=', accountId)
      .where('code', '=', command.programCode)
      .where('acquiredAt', 'is', null)
      .executeTakeFirst();
    if (!Number(changed.numUpdatedRows))
      throw new HttpError(404, 'SCIENCE_PROGRAM_NOT_FOUND', 'Programme actif introuvable.');
  } else if (command.action === 'research') {
    const definition = SCIENCE_PROGRAMS.find((p) => p.code === command.programCode);
    if (!definition || !prerequisitesMet(definition, levels) || levels[definition.discipline] >= definition.level)
      throw new HttpError(409, 'SCIENCE_PREREQUISITES', 'Ce programme n’est pas accessible.');
    if (
      definition.spontaneous &&
      !(await tx
        .selectFrom('sciencePrograms')
        .select('code')
        .where('worldId', '=', economy.worldId)
        .where('accountId', '=', accountId)
        .where('code', '=', definition.code)
        .executeTakeFirst())
    )
      throw new HttpError(
        409,
        'ASTRONOMY_OBSERVATIONS_PENDING',
        'Cette campagne naît spontanément des observations des habitants.',
      );
    const campus = await freeCapacity(tx, economy, command.buildingId);
    if (!campus) throw new HttpError(409, 'UNIVERSITY_NOT_READY', 'Université terminée requise.');
    await tx
      .insertInto('sciencePrograms')
      .values({
        worldId: economy.worldId,
        accountId,
        code: definition.code,
        discipline: definition.discipline,
        level: definition.level,
        workDoneMs: 0,
        paused: false,
        acquiredAt: null,
        createdAt: economy.through,
        workerCap: command.workerCount,
      })
      .onConflict((oc) => oc.columns(['worldId', 'accountId', 'code']).doUpdateSet({ workerCap: command.workerCount }))
      .execute();
    await tx
      .insertInto('scienceContributions')
      .values({
        worldId: economy.worldId,
        villageId: economy.villageId,
        accountId,
        buildingId: command.buildingId,
        programCode: definition.code,
        workerCap: command.workerCount,
        requestedAt: economy.through,
        lastStartedAt: null,
      })
      .onConflict((oc) =>
        oc.columns(['worldId', 'buildingId', 'programCode']).doUpdateSet({ workerCap: command.workerCount }),
      )
      .execute();
  } else if (command.action === 'train') {
    if (levels.geography < 1)
      throw new HttpError(409, 'GEOGRAPHY_REQUIRED', 'Géographie 1 est nécessaire pour former un cartographe.');
    const capacity = await freeCapacity(tx, economy, command.buildingId);
    if (!capacity || capacity.centres < 1 || capacity.workers < 1)
      throw new HttpError(409, 'UNIVERSITY_CAPACITY', 'Aucun centre libre dans cette Université.');
    if (
      !(await startActivity(tx, economy, accountId, {
        kind: 'training',
        buildingId: command.buildingId,
        programCode: null,
        workers: 1,
        durationMs: CARTOGRAPHER_TRAINING_MS,
        workMs: CARTOGRAPHER_TRAINING_MS,
      }))
    )
      throw new HttpError(409, 'SCIENTISTS_UNAVAILABLE', 'Aucun habitant disponible et assez reposé.');
  } else if (command.action === 'survey' || command.action === 'explore') {
    if (levels.geography < (command.action === 'survey' ? 1 : 2))
      throw new HttpError(409, 'GEOGRAPHY_REQUIRED', 'Maîtrise géographique insuffisante.');
    const offering = luggageOf(command);
    if (command.target.cellX >= village.widthCells || command.target.cellY >= village.heightCells)
      throw new HttpError(400, 'INVALID_SURVEY_TARGET', 'Objectif hors des coordonnées canoniques.');
    const known =
      command.action === 'survey'
        ? await tx
            .selectFrom('sciencePlaces')
            .select('cellX')
            .where('worldId', '=', economy.worldId)
            .where('accountId', '=', accountId)
            .where('cellX', '=', command.target.cellX)
            .where('cellY', '=', command.target.cellY)
            .executeTakeFirst()
        : undefined;
    if (command.action === 'survey' && !known)
      throw new HttpError(409, 'SURVEY_UNKNOWN_TARGET', 'Ce lieu doit d’abord être repéré par une reconnaissance.');
    let path = preparedPath;
    if (!path) {
      const coarse = await sciencePath(
        tx,
        { id: economy.worldId, ...village },
        { cellX: village.anchorCellX, cellY: village.anchorCellY },
        command.target,
      );
      const worldGeneration = await tx
        .selectFrom('worlds')
        .select('generationVersion')
        .where('id', '=', economy.worldId)
        .executeTakeFirstOrThrow();
      path = await refineVillagePath(
        tx,
        {
          ...village,
          worldId: economy.worldId,
          villageId: economy.villageId,
          generationVersion: worldGeneration.generationVersion,
        },
        coarse,
        'science',
      );
    }
    const maximumSteps = Math.floor((command.budgetSeconds * 1000 - SURVEY_MS) / 2000);
    if (maximumSteps < 0) throw new HttpError(409, 'SURVEY_BUDGET', 'Le budget doit couvrir le relevé et le retour.');
    // The stop and the duration share the path's cost: roads shorten travel (decision 8).
    const world = { worldId: economy.worldId, widthCells: village.widthCells, heightCells: village.heightCells },
      roads = await pathRoadLookup(tx, world, [path]),
      trails = await pathTrailLookup(tx, world, [path]);
    let stop = 0,
      costMs = 0;
    for (let i = 1; i < path.length; i++) {
      costMs += travelDuration([path[i - 1]!, path[i]!], world, roads, trails);
      if (costMs > maximumSteps * 1000) break;
      if (Number.isInteger(path[i]!.cellX) && Number.isInteger(path[i]!.cellY)) stop = i;
    }
    if (!stop && path.length > 1)
      throw new HttpError(409, 'SURVEY_BUDGET', 'Le budget doit couvrir le trajet jusqu’au premier lieu et le retour.');
    const outward = path.slice(0, stop + 1),
      target = outward.at(-1)!;
    const transportMs = travelDuration(outward, world, roads, trails),
      durationMs = transportMs * 2 + SURVEY_MS;
    const provisions = await packedCarrots(tx, economy, command.provisions, offering);
    const activityId = await startActivity(tx, economy, accountId, {
      kind: command.action === 'survey' ? 'survey' : 'exploration',
      buildingId: null,
      programCode: null,
      workers: 1,
      durationMs,
      workMs: SURVEY_MS,
      path: [...outward, ...outward.slice(0, -1).reverse()],
      surveys: [target],
      transportMs,
      offering,
      provisions,
      rests: command.restOnTheWay,
      smokeVillageId,
    });
    if (!activityId)
      throw new HttpError(
        409,
        'CARTOGRAPHERS_UNAVAILABLE',
        command.restOnTheWay
          ? 'Aucun cartographe disponible.'
          : 'Aucun cartographe disponible avec assez d’énergie pour revenir.',
      );
    // Debited even when nobody lives on the way: the answer must not tell the player.
    if (offering) await takeOffering(tx, economy, offering);
    if (provisions) await takeOffering(tx, economy, [{ resourceCode: 'carrot', amount: provisions }]);
    if (command.stopAtNeighbours)
      await planVisit(tx, economy, accountId, village, {
        activityId,
        outward,
        transportMs,
        hostVillageId: smokeVillageId,
      });
    if (command.restOnTheWay)
      await planFatigue(
        tx,
        economy,
        { id: activityId, completesAt: new Date(economy.through.getTime() + durationMs) },
        economy.through,
      );
    if (command.stopAtNeighbours || command.restOnTheWay) await expeditionDeadlines(tx, economy, activityId);
    return activityId;
  } else if (command.action === 'recall') {
    const activity = await tx
      .selectFrom('scienceActivities')
      .selectAll()
      .where('worldId', '=', economy.worldId)
      .where('villageId', '=', economy.villageId)
      .where('accountId', '=', accountId)
      .where('id', '=', command.activityId)
      .where('status', '=', 'in-progress')
      .executeTakeFirst();
    if (!activity || !['survey', 'exploration'].includes(activity.kind))
      throw new HttpError(404, 'EXPEDITION_NOT_FOUND', 'Expédition en cours introuvable.');
    // A recalled expedition has no survey left to perform. Retrying recall
    // must preserve its already engaged return, including its original deadline.
    if (!activity.surveyCells.length) return;
    const outwardCount = Math.floor((activity.pathCells.length + 1) / 2),
      outward = activity.pathCells.slice(0, outwardCount);
    // The engaged one-way duration, never recomputed with today's roads or
    // rule (083); before 083, read from the dates of the full trip.
    const engaged =
      activity.transportMs ??
      Math.max(
        0,
        Math.round((activity.completesAt.getTime() - activity.startedAt.getTime() - Number(activity.workMs)) / 2),
      );
    // A camp is not walked: it neither lengthens the way back nor counts as the survey.
    const returning = (travelledMs: number) => travelledMs >= engaged + SURVEY_MS;
    const slept = sleptMs(activity.rests, economy.through);
    const elapsed = (await recallVisit(tx, economy, activity, (ms) => !returning(ms - slept))) - slept;
    // Already returning: retain the original deadline and report.
    if (returning(elapsed)) return;
    // Walked so far, spread along the path by length; the way back takes as long.
    const walked = Math.min(Math.max(0, elapsed), engaged);
    let total = 0;
    for (let i = 1; i < outward.length; i++)
      total = segmentCost(outward[i - 1]!, outward[i]!, village, undefined, undefined, total);
    const visited: TravelCell[] = [outward[0]!];
    let remaining = engaged ? (walked / engaged) * total : total;
    for (let i = 1; i < outward.length; i++) {
      const a = outward[i - 1]!,
        b = outward[i]!,
        duration = segmentCost(a, b, village);
      if (remaining >= duration) {
        visited.push(b);
        remaining -= duration;
        continue;
      }
      if (remaining > 0) {
        const fraction = remaining / duration;
        visited.push({
          cellX: normalizeCell(
            a.cellX + spawnDelta(b.cellX, a.cellX, village.widthCells) * fraction,
            village.widthCells,
          ),
          cellY: normalizeCell(
            a.cellY + spawnDelta(b.cellY, a.cellY, village.heightCells) * fraction,
            village.heightCells,
          ),
        });
      }
      break;
    }
    // Nobody wakes a sleeping traveller: the way back starts after the rest under way.
    const wakesAt = sleepsUntil(activity.rests, economy.through),
      completesAt = new Date((wakesAt ?? economy.through).getTime() + walked);
    await tx
      .updateTable('scienceActivities')
      .set({
        completesAt,
        pathCells: sql`${JSON.stringify([...visited, ...visited.slice(0, -1).reverse()])}::jsonb`,
        surveyCells: sql`'[]'::jsonb`,
        // The recalled trip: out to the turning point, then back as long.
        transportMs: walked,
      })
      .where('worldId', '=', economy.worldId)
      .where('id', '=', activity.id)
      .execute();
    if (activity.stageAt && !wakesAt) await planFatigue(tx, economy, { id: activity.id, completesAt }, economy.through);
    await expeditionDeadlines(tx, economy, activity.id);
  }
}

export async function scienceSnapshot(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  readOnly = false,
): Promise<ScienceState> {
  return devTime('science', async () => {
    const owner = readOnly ? await context(tx, economy) : null;
    const { accountId, science } = owner
      ? {
          accountId: owner.ownerAccountId,
          science: (await tx
            .selectFrom('playerScience')
            .selectAll()
            .where('worldId', '=', economy.worldId)
            .where('accountId', '=', owner.ownerAccountId)
            .executeTakeFirst()) ?? { solarReport: null, observationsSince: null },
        }
      : await lockScience(tx, economy);
    const programs = await tx
      .selectFrom('sciencePrograms')
      .selectAll()
      .where('worldId', '=', economy.worldId)
      .where('accountId', '=', accountId)
      .execute();
    const levels: Mastery = { mathematics: 0, geography: 0, astronomy: 0 };
    for (const p of programs) if (p.acquiredAt) levels[p.discipline] = Math.max(levels[p.discipline], p.level);
    const places = await tx
      .selectFrom('sciencePlaces')
      .select([
        sql<number>`count(*) filter (where surveyed)::integer`.as('count'),
        sql<Date | null>`max(observed_at)`.as('at'),
        // The same places as `hasRecognizedDepositAccess`.
        sql<TravelCell[] | null>`json_agg(json_build_object('cellX', cell_x, 'cellY', cell_y) order by cell_x, cell_y)
          filter (where surveyed and source_activity_id is not null)`.as('surveyed'),
      ])
      .where('worldId', '=', economy.worldId)
      .where('accountId', '=', accountId)
      .executeTakeFirstOrThrow();
    const facts = { places: places.count, solar: science.solarReport !== null, since: science.observationsSince };
    const activities = await tx
      .selectFrom('scienceActivities')
      .selectAll()
      .where('worldId', '=', economy.worldId)
      .where('accountId', '=', accountId)
      .where('status', '=', 'in-progress')
      .orderBy('startedAt')
      .execute();
    const camps = await readCamps(tx, economy.worldId, expeditionIds(activities)),
      voyages = await readVoyages(tx, economy.worldId, accountId, economy.through),
      smoke = await smokeOf(tx, economy, economy.through);
    const campuses = await tx
      .selectFrom('buildings')
      .innerJoin('villages', 'villages.id', 'buildings.villageId')
      .select(['buildings.id', 'buildings.villageId', 'buildings.level'])
      .where('buildings.worldId', '=', economy.worldId)
      .where('villages.worldId', '=', economy.worldId)
      .where('villages.ownerAccountId', '=', accountId)
      .where('buildingType', '=', 'university')
      .where('status', '=', 'completed')
      .execute();
    const cohorts = await tx
      .selectFrom('populationCohorts')
      .innerJoin('villages', 'villages.id', 'populationCohorts.villageId')
      .select('memberCount')
      .where('populationCohorts.worldId', '=', economy.worldId)
      .where('villages.worldId', '=', economy.worldId)
      .where('villages.ownerAccountId', '=', accountId)
      .where('cartographer', '=', true)
      .execute();
    const reports = await tx
      .selectFrom('scienceVillageReports')
      .selectAll()
      .where('worldId', '=', economy.worldId)
      .where('accountId', '=', accountId)
      .orderBy('observedAt', 'desc')
      .execute();
    return {
      serverTime: economy.through.toISOString(),
      levels,
      ...knowledgeProfile(levels, facts.places),
      geographyRevision: places.at?.getTime() ?? 0,
      programs: SCIENCE_PROGRAMS.filter((p) => programVisible(p, levels)).map((definition) => {
        const program = programs.find((p) => p.code === definition.code),
          active = activities.some((a) => a.programCode === definition.code);
        const needs = needsFor(definition, facts);
        const status = program?.acquiredAt
          ? 'acquired'
          : program?.paused
            ? 'paused'
            : active
              ? 'working'
              : program
                ? needs.length && Number(program.workDoneMs) >= definition.workRequiredMs * 0.75
                  ? 'waiting-data'
                  : 'waiting-means'
                : prerequisitesMet(definition, levels)
                  ? 'available'
                  : 'blocked';
        return {
          code: definition.code,
          discipline: definition.discipline,
          level: definition.level,
          title: definition.title,
          description: definition.description,
          status,
          workDoneMs: Number(program?.workDoneMs ?? 0),
          workRequiredMs: definition.workRequiredMs,
          needs,
          spontaneous: definition.spontaneous,
          acquiredAt: program?.acquiredAt?.toISOString() ?? null,
        };
      }),
      universities: campuses.map((c) => {
        const capacity = UNIVERSITY_CAPACITIES.find((v) => v.level === c.level)!;
        const active = activities.filter((a) => a.buildingId === c.id);
        return {
          buildingId: c.id,
          villageId: c.villageId,
          level: c.level,
          centres: capacity.centres,
          workerCapacity: capacity.workers,
          occupiedCentres: active.length,
          mobilizedWorkers: active.reduce((n, a) => n + a.workerCount, 0),
        };
      }),
      activities: activities.map((a) => ({
        id: a.id,
        villageId: a.villageId,
        buildingId: a.buildingId,
        kind: a.kind,
        programCode: a.programCode,
        workerCount: a.workerCount,
        startedAt: a.startedAt.toISOString(),
        completesAt: a.completesAt.toISOString(),
        path: a.pathCells,
        target: a.surveyCells[0] ?? null,
        transportMs: a.transportMs,
        ...voyageView(a, camps),
      })),
      cartographers: cohorts.reduce((n, c) => n + c.memberCount, 0),
      surveyedPlaces: facts.places,
      surveyed: (levels.geography && places.surveyed) || [],
      solarObservations: {
        since: science.observationsSince?.toISOString() ?? null,
        readyAt: science.observationsSince
          ? new Date(science.observationsSince.getTime() + combinedPeriod()).toISOString()
          : null,
        complete: facts.solar,
      },
      villageReports: reports.map((r) => ({
        villageId: r.villageId,
        name: r.name,
        anchor: { cellX: r.anchorCellX, cellY: r.anchorCellY },
        observedAt: r.observedAt.toISOString(),
      })),
      ...(voyages.length ? { voyages } : {}),
      ...(smoke ? { smoke: smokeView(smoke) } : {}),
    };
  });
}

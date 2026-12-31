import { sql, type Kysely, type Selectable, type Transaction } from 'kysely';
import type { Database, PopulationCohortsTable } from '../../database/schema.js';
import { advanceEnergy, canWorkFor, nextActivityChangeAt, type EnergyState } from './energy.js';
import { allocateRestHousing } from './housing.js';

type Cohort = Selectable<PopulationCohortsTable>;
type Assignment =
  | { harvestId: null; extractionId: null; scienceActivityId: null; processingLotId: null; tradeJourneyId: string }
  | { harvestId: null; extractionId: null; scienceActivityId: null; processingLotId: string }
  | { harvestId: string; extractionId: null; scienceActivityId?: null }
  | { harvestId: null; extractionId: string; scienceActivityId?: null }
  | { harvestId: null; extractionId: null; scienceActivityId: string };

export function energyState(
  cohort: Pick<
    Cohort,
    'energy' | 'energyProgress' | 'activity' | 'restingSince' | 'foodUsedSinceRest' | 'energyUpdatedAt'
  >,
): EnergyState {
  return {
    energy: cohort.energy,
    progress: cohort.energyProgress,
    activity: cohort.activity,
    restingSince: cohort.restingSince,
    foodUsedSinceRest: cohort.foodUsedSinceRest,
    updatedAt: cohort.energyUpdatedAt,
  };
}

function projectCohort(cohort: Cohort, through: Date): Cohort {
  const energy = advanceEnergy(energyState(cohort), through);
  return {
    ...cohort,
    energy: energy.energy,
    energyProgress: energy.progress,
    activity: energy.activity,
    restingSince: energy.restingSince,
    foodUsedSinceRest: energy.foodUsedSinceRest,
    energyUpdatedAt: energy.updatedAt,
    avoidWorksiteId: energy.activity === 'resting' ? null : cohort.avoidWorksiteId,
    restBuildingId: energy.activity === 'resting' && withoutAssignment(cohort) ? cohort.restBuildingId : null,
  };
}

/** Idle, unassigned inhabitants without a skill who share an origin, an
 * energy point and a food count form one cohort (Tristan, 24 October): one
 * cohort per energy level rather than one per arrival. Skilled inhabitants
 * (cartographers) and cohorts named by a pending initial departure stay
 * apart. Every cohort must already be projected to the same instant. */
function mergeKey(cohort: Cohort, referenced: ReadonlySet<string>): string | null {
  if (
    cohort.activity !== 'idle' ||
    !withoutAssignment(cohort) ||
    cohort.pendingRelease !== null ||
    cohort.avoidWorksiteId !== null ||
    cohort.restBuildingId !== null ||
    cohort.restingSince !== null ||
    cohort.cartographer ||
    referenced.has(cohort.id)
  )
    return null;
  return [cohort.originVillageId, cohort.energy, cohort.foodUsedSinceRest, cohort.energyUpdatedAt.getTime()].join(':');
}

/** The survivor keeps the oldest identity, so an established group keeps its
 * ID when an arrival joins it. Sub-point progress is the member-weighted
 * mean, floored: the group keeps its energy point and loses less than one
 * energy unit in total. */
export function mergeCohorts(cohorts: readonly Cohort[], referenced: ReadonlySet<string> = new Set()) {
  const groups = new Map<string, Cohort[]>();
  for (const cohort of cohorts) {
    const key = mergeKey(cohort, referenced);
    if (key !== null) groups.set(key, [...(groups.get(key) ?? []), cohort]);
  }
  const absorbed = new Set<string>(),
    merged = new Map<string, Cohort>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [survivor, ...rest] = [...group].sort(
      (a, b) =>
        new Date(a.createdAt as unknown as string).getTime() - new Date(b.createdAt as unknown as string).getTime() ||
        a.id.localeCompare(b.id),
    );
    const members = group.reduce((n, c) => n + c.memberCount, 0);
    const progress = Math.floor(group.reduce((n, c) => n + c.energyProgress * c.memberCount, 0) / members);
    merged.set(survivor!.id, { ...survivor!, memberCount: members, energyProgress: progress });
    for (const cohort of rest) absorbed.add(cohort.id);
  }
  return {
    cohorts: cohorts.filter((c) => !absorbed.has(c.id)).map((c) => merged.get(c.id) ?? c),
    absorbed: [...absorbed],
  };
}

/** Cartographers an expedition order is waiting for: they take no other work (Tristan, 30 December).
 * Kept beside the rows, which are written back to the table as they are. */
const awaited = new WeakSet<object>();
export const isAwaited = (cohort: object) => awaited.has(cohort);
const EXPEDITION = 'expedition';

/** Cohorts named by a stored reference keep their identity: a pending
 * initial departure, or the team a running workshop order continues with.
 * Also marks the cartographers of a village whose expedition orders have not left. */
async function referencedCohorts(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  cohorts: readonly Cohort[],
) {
  const { rows } = await sql<{ id: string }>`
    select cohort_id::text as id from exploitation_orders
      where world_id=${worldId} and village_id=${villageId} and cohort_id is not null and initial_remaining>0
    union all select jsonb_array_elements_text(worker_ids) from processing_orders
      where world_id=${worldId} and village_id=${villageId} and status not in ('completed','cancelled')
    union all select ${EXPEDITION} where exists(select 1 from expedition_submissions
      where world_id=${worldId} and village_id=${villageId} and receipt->>'status'='pending')`.execute(tx);
  const ids = new Set(rows.map((row) => row.id));
  if (ids.delete(EXPEDITION)) for (const cohort of cohorts) if (cohort.cartographer) awaited.add(cohort);
  return ids;
}

/** The same eligibility clock as departures, without assigning beds or writing cursors. */
export async function projectCohorts(tx: Transaction<Database>, worldId: string, villageId: string, through: Date) {
  const cohorts = await tx
    .selectFrom('populationCohorts')
    .selectAll()
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .orderBy('id')
    .execute();
  // The same grouping as the next materialization: previewed IDs survive it.
  const projected = cohorts.map((cohort) => projectCohort(cohort, through));
  return mergeCohorts(projected, await referencedCohorts(tx, worldId, villageId, projected)).cohorts;
}

/** A successful replacement departure makes idle former members eligible again.
 * Source IDs identify an extraction site, processing order or research campus. */
export async function clearWorksiteRotation(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  sourceId: string,
) {
  await tx
    .updateTable('populationCohorts')
    .set({ avoidWorksiteId: null })
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .where('avoidWorksiteId', '=', sourceId)
    .where('activity', '=', 'idle')
    .where('pendingRelease', 'is', null)
    .execute();
}

export function withoutAssignment(
  cohort: Pick<Cohort, 'harvestId' | 'extractionId'> & {
    scienceActivityId?: string | null;
    processingLotId?: string | null;
    tradeJourneyId?: string | null;
  },
): boolean {
  return (
    cohort.harvestId === null &&
    cohort.extractionId === null &&
    !cohort.scienceActivityId &&
    !cohort.processingLotId &&
    !cohort.tradeJourneyId
  );
}

/** What materializeCohorts may change in a stored cohort, for comparison. */
function cohortCursor(c: Cohort): string {
  return JSON.stringify([
    c.memberCount,
    c.energy,
    c.energyProgress,
    c.activity,
    c.restingSince,
    c.foodUsedSinceRest,
    c.energyUpdatedAt,
    c.restBuildingId,
    c.avoidWorksiteId,
  ]);
}

/** The village lock and chronological reconciliation protect every cursor. */
export async function materializeCohorts(tx: Transaction<Database>, worldId: string, villageId: string, through: Date) {
  const locked = await tx
    .selectFrom('populationCohorts')
    .selectAll()
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .orderBy('id')
    .forUpdate()
    .execute();
  const stored = new Map(locked.map((cohort) => [cohort.id, cohortCursor(cohort)]));
  for (const cohort of locked) {
    Object.assign(cohort, projectCohort(cohort, through));
  }
  const merge = mergeCohorts(locked, await referencedCohorts(tx, worldId, villageId, locked)),
    cohorts = merge.cohorts;
  if (merge.absorbed.length)
    await tx
      .deleteFrom('populationCohorts')
      .where('worldId', '=', worldId)
      .where('villageId', '=', villageId)
      .where('id', 'in', merge.absorbed)
      .execute();
  // All rows were locked in canonical order above. Persist the same per-cohort
  // projections together instead of one round trip per inhabitant group, and
  // only those that moved: a second departure at the same instant writes nothing.
  const moved = cohorts.filter((cohort) => cohortCursor(cohort) !== stored.get(cohort.id));
  if (moved.length)
    await sql`
    update population_cohorts c set member_count=v.member_count, energy=v.energy, energy_progress=v.energy_progress,
      activity=v.activity,
      resting_since=v.resting_since, food_used_since_rest=v.food_used_since_rest,
      energy_updated_at=v.energy_updated_at, rest_building_id=v.rest_building_id, avoid_worksite_id=v.avoid_worksite_id
    from jsonb_to_recordset(${JSON.stringify(
      moved.map((c) => ({
        id: c.id,
        member_count: c.memberCount,
        energy: c.energy,
        energy_progress: c.energyProgress,
        activity: c.activity,
        resting_since: c.restingSince,
        food_used_since_rest: c.foodUsedSinceRest,
        energy_updated_at: c.energyUpdatedAt,
        rest_building_id: c.restBuildingId,
        avoid_worksite_id: c.avoidWorksiteId,
      })),
    )}::jsonb)
      as v(id uuid,member_count integer,energy integer,energy_progress integer,activity text,resting_since timestamptz,
        food_used_since_rest integer,energy_updated_at timestamptz,rest_building_id uuid,avoid_worksite_id uuid)
    where c.world_id=${worldId} and c.village_id=${villageId} and c.id=v.id
      and (c.member_count,c.energy,c.energy_progress,c.activity,c.resting_since,c.food_used_since_rest,
        c.energy_updated_at,c.rest_building_id,c.avoid_worksite_id) is distinct from
        (v.member_count,v.energy,v.energy_progress,v.activity,v.resting_since,v.food_used_since_rest,
        v.energy_updated_at,v.rest_building_id,v.avoid_worksite_id)
  `.execute(tx);
  return allocateRestHousing(tx, worldId, villageId, cohorts);
}

export const POPULATION_ENERGY_TASK = 'population.energy';

/** True when a rest without work has ended by `at` without being written:
 * inhabitants available again, the only energy change that admissions use. */
export async function cohortRestEnded(db: Kysely<Database>, worldId: string, villageId: string, at: Date) {
  const cohorts = await db
    .selectFrom('populationCohorts')
    .selectAll()
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .where('activity', '=', 'resting')
    .execute();
  return cohorts.some((c) => withoutAssignment(c) && advanceEnergy(energyState(c), at).activity === 'idle');
}

/** Next instant at which an inhabitant without work tires or wakes on its own,
 * from its energy projected at `through`. Assigned teams change activity with
 * their work's completion, which has its own notification. */
export function nextPopulationEnergyAt(cohorts: readonly Cohort[], through: Date): Date | null {
  let next: number | null = null;
  for (const cohort of cohorts) {
    if (!withoutAssignment(cohort)) continue;
    const at = nextActivityChangeAt(advanceEnergy(energyState(cohort), through)).getTime();
    if (next === null || at < next) next = at;
  }
  return next === null ? null : new Date(next);
}

/** Caller holds the village lock. Keeps one pending population.energy
 * notification no later than `at`: a new one only when none is due earlier.
 * Existing notifications are read, never locked, updated or acknowledged. A
 * handler excludes its own notification, still pending until it returns. */
export async function ensurePopulationEnergyWake(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  at: Date | null,
  ownTaskId?: string,
) {
  if (!at) return;
  await sql`insert into scheduled_tasks(world_id,task_type,subject_id,payload,due_at,available_at)
    select ${worldId}::uuid,${POPULATION_ENERGY_TASK},${villageId}::uuid,
      jsonb_build_object('villageId',${villageId}::text),${at},${at}
    where not exists(select 1 from scheduled_tasks where world_id=${worldId}::uuid
      and task_type=${POPULATION_ENERGY_TASK} and subject_id=${villageId}::uuid and completed_at is null
      and due_at<=${at} ${ownTaskId ? sql`and id<>${ownTaskId}::uuid` : sql``})
    on conflict (world_id,subject_id,due_at) where task_type='population.energy' and completed_at is null
    do nothing`.execute(tx);
}

/** Snapshots only persist activity transitions and bed changes, not every
 * cohort's energy cursor on each polling request. Full work materialization
 * remains in commands and chronological completions. Every caller ends with
 * the next energy notification of the village (worker autonomy, 071). */
export async function reconcileRestHousing(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  through: Date,
  ownTaskId?: string,
) {
  const cohorts = await tx
    .selectFrom('populationCohorts')
    .selectAll()
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .orderBy('id')
    .forUpdate()
    .execute();
  for (const cohort of cohorts) {
    const e = advanceEnergy(energyState(cohort), through);
    if (e.activity === cohort.activity && (e.activity === 'resting' || cohort.restBuildingId === null)) continue;
    const values = {
      activity: e.activity,
      energy: e.energy,
      energyProgress: e.progress,
      restingSince: e.restingSince,
      foodUsedSinceRest: e.foodUsedSinceRest,
      energyUpdatedAt: e.updatedAt,
      restBuildingId: e.activity === 'resting' && withoutAssignment(cohort) ? cohort.restBuildingId : null,
    };
    await tx
      .updateTable('populationCohorts')
      .set(values)
      .where('worldId', '=', worldId)
      .where('id', '=', cohort.id)
      .execute();
    Object.assign(cohort, values);
  }
  const housed = await allocateRestHousing(tx, worldId, villageId, cohorts);
  await ensurePopulationEnergyWake(tx, worldId, villageId, nextPopulationEnergyAt(housed, through), ownTaskId);
  return housed;
}

/** `expedition`: the work is the one the awaited cartographers are kept for. */
export function eligibleWorkers(cohorts: Cohort[], durationMs: number, expedition = false): Cohort[] {
  return cohorts
    .filter(
      (cohort) =>
        withoutAssignment(cohort) &&
        cohort.activity === 'idle' &&
        (expedition || !isAwaited(cohort)) &&
        canWorkFor(energyState(cohort), durationMs),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Shared by previews and real departures; more workers can shorten the work. */
export function workingTeam(
  cohorts: Cohort[],
  cap: number,
  durationFor: (count: number) => number,
  preferredId?: string,
) {
  for (
    let count = Math.min(
      cap,
      cohorts.reduce((n, c) => n + c.memberCount, 0),
    );
    count >= 1;
    count--
  ) {
    const durationMs = durationFor(count);
    const eligible = eligibleWorkers(cohorts, durationMs).filter((c) => !preferredId || c.id === preferredId);
    if (eligible.reduce((n, c) => n + c.memberCount, 0) >= count) return { count, durationMs, cohorts: eligible };
  }
  return { count: 0, durationMs: 0, cohorts: [] as Cohort[] };
}

/** Caller has validated the complete count before inserting the work. */
export async function assignWorkers(
  tx: Transaction<Database>,
  cohorts: Cohort[],
  count: number,
  assignment: Assignment,
): Promise<void> {
  let needed = count;
  for (const cohort of cohorts) {
    if (needed === 0) break;
    const memberCount = Math.min(needed, cohort.memberCount);
    if (memberCount === cohort.memberCount) {
      await tx
        .updateTable('populationCohorts')
        .set({ activity: 'working', avoidWorksiteId: null, pendingRelease: null, ...assignment })
        .where('worldId', '=', cohort.worldId)
        .where('id', '=', cohort.id)
        .execute();
    } else {
      await tx
        .updateTable('populationCohorts')
        .set({ memberCount: cohort.memberCount - memberCount })
        .where('worldId', '=', cohort.worldId)
        .where('id', '=', cohort.id)
        .execute();
      await tx
        .insertInto('populationCohorts')
        .values({
          worldId: cohort.worldId,
          villageId: cohort.villageId,
          originVillageId: cohort.originVillageId,
          memberCount,
          activity: 'working',
          energy: cohort.energy,
          energyProgress: cohort.energyProgress,
          energyUpdatedAt: cohort.energyUpdatedAt,
          restingSince: null,
          foodUsedSinceRest: cohort.foodUsedSinceRest,
          cartographer: cohort.cartographer,
          ...assignment,
        })
        .execute();
    }
    needed -= memberCount;
  }
  if (needed !== 0) throw new Error('Workforce allocation invariant failed');
}

export async function releaseWorkers(
  tx: Transaction<Database>,
  workers: Cohort[],
  expectedCount: number,
  through: Date,
): Promise<void> {
  if (workers.reduce((total, cohort) => total + cohort.memberCount, 0) !== expectedCount)
    throw new Error('Workforce conservation invariant failed');
  for (const cohort of workers) {
    const empty = cohort.energy === 0 && cohort.energyProgress === 0;
    const rest = empty || cohort.pendingRelease === 'resting';
    await tx
      .updateTable('populationCohorts')
      .set({
        activity: rest ? 'resting' : 'idle',
        pendingRelease: null,
        avoidWorksiteId: rest ? null : cohort.avoidWorksiteId,
        restingSince: rest ? through : null,
        harvestId: null,
        extractionId: null,
        scienceActivityId: null,
        processingLotId: null,
        tradeJourneyId: null,
        restBuildingId: null,
      })
      .where('worldId', '=', cohort.worldId)
      .where('id', '=', cohort.id)
      .execute();
  }
}

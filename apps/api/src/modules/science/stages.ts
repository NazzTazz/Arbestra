import { sql, type Transaction } from 'kysely';
import type { Database } from '../../database/schema.js';
import type { VillageEconomy } from '../villages/reconcile-economy.js';
import { feedEnergy, millisecondsUntilRested, nextActivityChangeAt, type EnergyState } from '../population/energy.js';
import { energyState, materializeCohorts } from '../population/work.js';

export interface Rest {
  startsAt: string;
  endsAt: string;
}

/** Time slept up to `through`: not walked, whether on the way out or back. */
export const sleptMs = (rests: readonly Rest[], through: Date) =>
  rests.reduce(
    (n, r) => n + Math.max(0, Math.min(Date.parse(r.endsAt), through.getTime()) - Date.parse(r.startsAt)),
    0,
  );
/** The end of the rest under way, if any. */
export const sleepsUntil = (rests: readonly Rest[], through: Date) => {
  const last = rests.at(-1);
  return last && Date.parse(last.endsAt) > through.getTime() ? new Date(last.endsAt) : null;
};

async function traveller(tx: Transaction<Database>, economy: VillageEconomy, activityId: string, at: Date) {
  const cohorts = await materializeCohorts(tx, economy.worldId, economy.villageId, at);
  return cohorts.find((cohort) => cohort.scienceActivityId === activityId);
}
function setEnergy(tx: Transaction<Database>, economy: VillageEconomy, cohortId: string, state: EnergyState) {
  return tx
    .updateTable('populationCohorts')
    .set({
      activity: state.activity,
      energy: state.energy,
      energyProgress: state.progress,
      restingSince: state.restingSince,
      foodUsedSinceRest: state.foodUsedSinceRest,
      energyUpdatedAt: state.updatedAt,
    })
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('id', '=', cohortId)
    .execute();
}
const saveStage = (tx: Transaction<Database>, economy: VillageEconomy, activityId: string, stageAt: Date | null) =>
  tx
    .updateTable('scienceActivities')
    .set({ stageAt })
    .where('worldId', '=', economy.worldId)
    .where('id', '=', activityId)
    .execute();

/** Dates the next fatigue of a walking traveller, from its energy at `at`. */
export async function planFatigue(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  activity: { id: string; completesAt: Date },
  at: Date,
): Promise<Date | null> {
  const cohort = await traveller(tx, economy, activity.id, at);
  if (!cohort) throw Error('Expedition without its cartographer');
  const tiresAt = nextActivityChangeAt(energyState(cohort)),
    stageAt = tiresAt < activity.completesAt ? tiresAt : null;
  await saveStage(tx, economy, activity.id, stageAt);
  return stageAt;
}

/** The traveller tires or wakes. Called in chronological order with the
 * village's other due transitions; returns whether anything changed. */
export async function reachStageAt(tx: Transaction<Database>, economy: VillageEconomy, id: string, at: Date) {
  const activity = await tx
    .selectFrom('scienceActivities')
    .selectAll()
    .where('worldId', '=', economy.worldId)
    .where('villageId', '=', economy.villageId)
    .where('id', '=', id)
    .where('status', '=', 'in-progress')
    .executeTakeFirst();
  if (!activity || activity.stageAt?.getTime() !== at.getTime()) return false;
  const cohort = await traveller(tx, economy, id, at);
  if (!cohort) throw Error('Expedition without its cartographer');
  const awake = { activity: 'working' as const, restingSince: null, updatedAt: at };
  // Waking is told from tiring by this equality alone: whatever moves stage_at during a night must
  // move the end of that night (`rests`) with it, or the traveller falls asleep again instead of waking.
  if (activity.rests.at(-1)?.endsAt === at.toISOString()) {
    await setEnergy(tx, economy, cohort.id, { ...awake, energy: 10, progress: 0, foodUsedSinceRest: 0 });
    await planFatigue(tx, economy, activity, at);
    return true;
  }
  const state = energyState(cohort);
  // Fed by its village since this date was set: not tired yet.
  if (state.activity === 'working' && (state.energy > 0 || state.progress > 0)) {
    await planFatigue(tx, economy, activity, at);
    return true;
  }
  const meal = activity.provisions > 0 ? feedEnergy({ ...state, ...awake }) : null;
  if (meal) {
    await setEnergy(tx, economy, cohort.id, meal);
    await tx
      .updateTable('scienceActivities')
      .set({ provisions: activity.provisions - 1 })
      .where('worldId', '=', economy.worldId)
      .where('id', '=', id)
      .execute();
    await planFatigue(tx, economy, activity, at);
    return true;
  }
  const asleep: EnergyState = { ...state, activity: 'resting', restingSince: at, updatedAt: at },
    slept = millisecondsUntilRested(asleep)!,
    endsAt = new Date(at.getTime() + slept);
  await setEnergy(tx, economy, cohort.id, asleep);
  await tx
    .updateTable('scienceActivities')
    .set({
      stageAt: endsAt,
      completesAt: new Date(activity.completesAt.getTime() + slept),
      rests: JSON.stringify([...activity.rests, { startsAt: at.toISOString(), endsAt: endsAt.toISOString() }]),
    })
    .where('worldId', '=', economy.worldId)
    .where('id', '=', id)
    .execute();
  // The neighbour is reached that much later.
  await tx
    .updateTable('scienceVisits')
    .set({ arrivesAt: sql<Date>`arrives_at + ${slept}::integer * interval '1 millisecond'` })
    .where('worldId', '=', economy.worldId)
    .where('activityId', '=', id)
    .where('status', '=', 'planned')
    .execute();
  return true;
}

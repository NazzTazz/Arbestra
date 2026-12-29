import { sql, type RawBuilder, type Transaction } from 'kysely';
import { VISITOR_MEAL_CARROTS, type Visitor, type VisitorCommand } from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { HttpError } from '../../errors.js';
import type { SyncEntityReference } from '../villages/sync-v2-readers.js';
import type { VillageEconomy } from '../villages/reconcile-economy.js';
import { housingCapacity } from '../population/housing.js';
import { rumourOf } from './tales.js';
import { tradeCredit, tradeDebit } from '../villages/trade-economy.js';

/** A host coming back later still learns that somebody came. */
const VISITOR_MEMORY_DAYS = 7;
const gone = () => new HttpError(409, 'VISITOR_GONE', 'Le visiteur est déjà reparti.');

/** The nearest house with a bed nobody sleeps in. Never the town hall. */
async function freeBed(tx: Transaction<Database>, economy: VillageEconomy, camp: { x: number; y: number }) {
  const { rows } = await sql<{ id: string; level: number; taken: number }>`
    select b.id, b.level, ((select coalesce(sum(c.member_count), 0) from population_cohorts c
            where c.world_id = b.world_id and c.village_id = b.village_id and c.rest_building_id = b.id)
        + (select count(*) from science_visits s
            where s.lodged_building_id = b.id and s.leaves_at > ${economy.through}))::integer as taken
    from buildings b join worlds w on w.id = b.world_id
      join world_cell_occupancies o on o.world_id = b.world_id and o.building_id = b.id
      cross join lateral (select abs(o.cell_x - ${camp.x}::integer) as x, abs(o.cell_y - ${camp.y}::integer) as y) d
    where b.world_id = ${economy.worldId} and b.village_id = ${economy.villageId} and b.building_type = 'dwelling'
      and (b.status = 'completed' or b.target_level is not null)
    group by b.id
    order by min(power(least(d.x, w.width_cells - d.x), 2) + power(least(d.y, w.height_cells - d.y), 2)), b.id`.execute(
    tx,
  );
  return rows.find((home) => housingCapacity('dwelling', home.level) > home.taken)?.id ?? null;
}

/** The host's gesture, under the host's village lock only. The row of the visit
 * decides between it and a recall: the traveller's village is woken to draw the
 * consequences, never written here. */
export async function visitorCommand(tx: Transaction<Database>, economy: VillageEconomy, command: VisitorCommand) {
  const visit = await tx
    .selectFrom('scienceVisits')
    .selectAll()
    .where('worldId', '=', economy.worldId)
    .where('hostVillageId', '=', economy.villageId)
    .where('id', '=', command.visitId)
    .where('status', '=', 'arrived')
    .forUpdate()
    .executeTakeFirst();
  if (!visit) throw new HttpError(404, 'VISITOR_NOT_FOUND', 'Visiteur introuvable.');
  const answer = command.action === 'meal' ? 'meal' : command.action === 'dismiss' ? 'dismissed' : null;
  if (answer ? visit.answer === answer : command.action === 'lodge' ? visit.lodgedAt : visit.seenAt) return;
  const present = !visit.settledAt && !visit.answer && visit.leavesAt! > economy.through;
  // Reading the news of a missed visit does not make the host present.
  if (command.action === 'seen' && !present) return;
  if (!present) throw gone();
  const changes: Partial<Omit<typeof visit, 'rumour'>> = { seenAt: visit.seenAt ?? economy.through };
  if (command.action === 'lodge') {
    const home = await freeBed(tx, economy, { x: visit.campCellX, y: visit.campCellY });
    if (!home) throw new HttpError(409, 'VISITOR_NO_BED', 'Aucune maison n’a de lit libre.');
    Object.assign(changes, { lodgedAt: economy.through, lodgedBuildingId: home });
  }
  if (command.action === 'meal') await tradeDebit(tx, economy, 'carrot', VISITOR_MEAL_CARROTS);
  const rumour = command.action === 'meal' ? await rumourOf(tx, economy.worldId, visit) : null;
  if (answer) Object.assign(changes, { answer, answeredAt: economy.through, leavesAt: economy.through });
  if ((command.action === 'lodge' || command.action === 'meal') && !visit.offeringGivenAt) {
    const { offering } = await tx
      .selectFrom('scienceActivities')
      .select('offering')
      .where('worldId', '=', economy.worldId)
      .where('id', '=', visit.activityId)
      .executeTakeFirstOrThrow();
    for (const { resourceCode, amount } of offering ?? []) await tradeCredit(tx, economy, resourceCode, amount);
    if (offering) changes.offeringGivenAt = economy.through;
  }
  await tx
    .updateTable('scienceVisits')
    .set({ ...changes, ...(rumour ? { rumour: JSON.stringify(rumour) } : {}) })
    .where('worldId', '=', economy.worldId)
    .where('id', '=', visit.id)
    .execute();
  if (answer)
    await tx
      .insertInto('scheduledTasks')
      .values({
        worldId: economy.worldId,
        taskType: 'science.wake',
        subjectId: visit.activityId,
        payload: { villageId: visit.villageId },
        dueAt: economy.through,
        availableAt: economy.through,
        lastError: null,
        completedAt: null,
      })
      .onConflict((oc) => oc.doNothing())
      .execute();
}

const remembered = (economy: VillageEconomy): RawBuilder<boolean> => sql<boolean>`
  status = 'arrived' and leaves_at > ${economy.through}::timestamptz - ${VISITOR_MEMORY_DAYS}::integer * interval '1 day'`;
/** For a snapshot of the host's private stream. */
export const visitorReferences = (economy: VillageEconomy): RawBuilder<SyncEntityReference> =>
  sql<SyncEntityReference>`select 'visitors'::text as component, id::text as key from science_visits
    where world_id = ${economy.worldId} and host_village_id = ${economy.villageId} and ${remembered(economy)}`;

/** The columns are listed: nothing of the traveller's side leaves the server. */
export async function readVisitors(
  tx: Transaction<Database>,
  economy: VillageEconomy,
  ids: readonly string[],
): Promise<Visitor[]> {
  const { rows } = await sql<{
    id: string;
    campCellX: number;
    campCellY: number;
    arrivesAt: Date;
    leavesAt: Date;
    lodgedAt: Date | null;
    lodgedBuildingId: string | null;
    answer: Visitor['answer'];
    offering: Visitor['offering'] | null;
    offeringGivenAt: Date | null;
    seenAt: Date | null;
    rumour: Visitor['rumour'];
  }>`select id, camp_cell_x, camp_cell_y, arrives_at, leaves_at, lodged_at, lodged_building_id, answer,
      offering_given_at, seen_at, rumour, (select a.offering from science_activities a
        where a.world_id = v.world_id and a.id = v.activity_id) as offering
    from science_visits v where world_id = ${economy.worldId} and host_village_id = ${economy.villageId}
      and id = any(${[...ids]}::uuid[]) and ${remembered(economy)} order by id`.execute(tx);
  return rows.map((row) => ({
    id: row.id,
    camp: { cellX: row.campCellX, cellY: row.campCellY },
    arrivesAt: row.arrivesAt.toISOString(),
    leavesAt: row.leavesAt.toISOString(),
    lodgedAt: row.lodgedAt?.toISOString() ?? null,
    lodgedBuildingId: row.lodgedBuildingId,
    answer: row.answer,
    offering: row.offering ?? [],
    offeringReceived: row.offeringGivenAt !== null,
    rumour: row.rumour,
    seenAt: row.seenAt?.toISOString() ?? null,
  }));
}

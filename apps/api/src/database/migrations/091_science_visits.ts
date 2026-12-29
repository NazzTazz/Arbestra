import { sql, type Kysely } from 'kysely';

/** An expedition may camp near the first village it crosses, and carry an
 * offering (docs/SPEC-VISITEUR-2026-12-29.md, first slice).
 *
 * - `science_activities.offering`: what the cartographer carries, debited at
 *   departure: `[{resourceCode, amount}]`, or NULL.
 * - `science_visits`: at most one stop per expedition. `planned` until the
 *   arrival; then `arrived` (camps until `leaves_at`) or `passed` (the host is
 *   gone or full). `recalled`: the cartographer turned back before arriving.
 *   `village_id` is the traveller's; the host may disappear first.
 *
 * An expedition may now be due several times: its arrival, its return, and its
 * return after the camp. Only one pending notification per subject was kept, so
 * a new deadline was dropped while the former one waited: already the case of a
 * recalled expedition, whose earlier return waited for the original date.
 * `science_wake_unique` (025) still keeps one notification per deadline.
 *
 * Additive: one nullable column, one empty table, one index with a weaker rule. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table science_activities add column offering jsonb
      check (offering is null or (jsonb_typeof(offering) = 'array' and kind in ('survey', 'exploration')));
    create table science_visits (
      id uuid primary key default gen_random_uuid(),
      world_id uuid not null,
      village_id uuid not null,
      account_id uuid not null,
      activity_id uuid not null,
      host_village_id uuid,
      camp_cell_x integer not null check (camp_cell_x >= 0),
      camp_cell_y integer not null check (camp_cell_y >= 0),
      status text not null default 'planned' check (status in ('planned', 'arrived', 'passed', 'recalled')),
      arrives_at timestamptz not null,
      leaves_at timestamptz,
      unique (world_id, activity_id),
      foreign key (world_id, village_id, activity_id)
        references science_activities (world_id, village_id, id) on delete cascade,
      foreign key (world_id, host_village_id) references villages (world_id, id) on delete set null (host_village_id),
      check ((status = 'arrived') = (leaves_at is not null)),
      check (leaves_at >= arrives_at),
      check (host_village_id <> village_id)
    );
    create index science_visits_due on science_visits (world_id, village_id, arrives_at) where status = 'planned';
    create index science_visits_host on science_visits (world_id, host_village_id, leaves_at) where status = 'arrived';
    drop index scheduled_tasks_one_pending_subject;
    create unique index scheduled_tasks_one_pending_subject on scheduled_tasks (world_id, task_type, subject_id)
      where completed_at is null and task_type not in
        ('building.complete', 'population.arrive', 'population.energy', 'world.desire-paths', 'science.wake');
  `.execute(db);
}

/** The index keeps its weaker rule: the former code works with it, and pending
 * notifications may already rely on it. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    drop table science_visits;
    alter table science_activities drop column offering;
  `.execute(db);
}

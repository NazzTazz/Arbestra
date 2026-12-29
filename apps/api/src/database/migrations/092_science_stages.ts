import { sql, type Kysely } from 'kysely';

/** A tired cartographer sleeps on the way instead of being refused the
 * departure (docs/SPEC-VISITEUR-2026-12-29.md, §4).
 *
 * - `provisions`: carrots still carried, eaten when tired, brought back otherwise.
 * - `stage_at`: next instant at which the traveller tires or wakes; NULL when
 *   the expedition ends before, or was not asked to rest on the way.
 * - `rests`: `[{startsAt, endsAt}]`, the last one possibly under way.
 *
 * Additive: expeditions under way keep their duration and never rest. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table science_activities
      add column provisions integer not null default 0 check (provisions >= 0),
      add column stage_at timestamptz,
      add column rests jsonb not null default '[]' check (jsonb_typeof(rests) = 'array'),
      add constraint science_activities_stages_check
        check (kind in ('survey', 'exploration') or (provisions = 0 and stage_at is null and rests = '[]'));
    create index science_activities_stage on science_activities (world_id, village_id, stage_at)
      where status = 'in-progress' and stage_at is not null;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table science_activities drop constraint science_activities_stages_check,
      drop column provisions, drop column stage_at, drop column rests;
  `.execute(db);
}

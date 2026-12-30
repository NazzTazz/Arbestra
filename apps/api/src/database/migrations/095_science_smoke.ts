import { sql, type Kysely } from 'kysely';

/** The smoke of a neighbour never met (docs/SPEC-VISITEUR-2026-12-29.md, fourth slice).
 *
 * - `science_activities.smoke_village_id`: the village an exploration goes to by following its smoke.
 * - `player_science.lost_smokes`: neighbours no way was found to, `{village id: instant}`; their
 *   smoke stays away for a while.
 *
 * Additive: one nullable column, one with a constant default. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table science_activities add column smoke_village_id uuid
        check (smoke_village_id is null or kind = 'exploration'),
      add constraint science_activities_smoke_village_fkey foreign key (world_id, smoke_village_id)
        references villages (world_id, id) on delete set null (smoke_village_id);
    create index science_activities_smoke on science_activities (world_id, account_id)
      where status = 'in-progress' and smoke_village_id is not null;
    alter table player_science add column lost_smokes jsonb not null default '{}'
      check (jsonb_typeof(lost_smokes) = 'object');
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table player_science drop column lost_smokes;
    alter table science_activities drop column smoke_village_id;
  `.execute(db);
}

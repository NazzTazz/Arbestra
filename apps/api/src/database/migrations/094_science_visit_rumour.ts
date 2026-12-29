import { sql, type Kysely } from 'kysely';

/** What a visitor told over the meal (docs/SPEC-VISITEUR-2026-12-29.md, §3): a deposit
 * seen on the way, as `{resourceCode, direction, distance}` from its camp. NULL when it
 * saw nothing worth telling, and for the meals offered before.
 *
 * Additive. The trigger of 093 publishes it to the host. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table science_visits add column rumour jsonb,
      add constraint science_visits_rumour_check
        check (rumour is null or (jsonb_typeof(rumour) = 'object' and answer = 'meal'));
    create index science_visits_account on science_visits (world_id, account_id, leaves_at)
      where status = 'arrived';
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    drop index science_visits_account;
    alter table science_visits drop constraint science_visits_rumour_check, drop column rumour;
  `.execute(db);
}

import { sql, type Kysely } from 'kysely';

/** The host may welcome a visitor (docs/SPEC-VISITEUR-2026-12-29.md, second slice).
 *
 * - `lodged_*`: slept in a house. It may be demolished since: the date stays.
 * - `answer`, `answered_at`: the one gesture that sends the visitor on its way.
 * - `offering_given_at`: the host received it; it no longer comes back.
 * - `seen_at`: the host was there. NULL after the departure: it missed the visit.
 * - `settled_at`: the traveller's village has taken the departure into account.
 *
 * The visit is published in the host's private stream once arrived, never
 * before: the way of an expedition does not announce itself.
 *
 * Additive. Visits already ended or under way have nothing left to settle. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table science_visits
      add column lodged_at timestamptz,
      add column lodged_building_id uuid references buildings (id) on delete set null,
      add column answer text check (answer in ('meal', 'dismissed')),
      add column answered_at timestamptz,
      add column offering_given_at timestamptz,
      add column seen_at timestamptz,
      add column settled_at timestamptz,
      add constraint science_visits_answer_dated_check check ((answer is null) = (answered_at is null)),
      add constraint science_visits_welcome_check check (status = 'arrived' or
        num_nonnulls(lodged_at, answer, offering_given_at, seen_at, settled_at) = 0);
    update science_visits set settled_at = leaves_at where status = 'arrived';
    create index science_visits_departures on science_visits (world_id, village_id, leaves_at)
      where status = 'arrived' and settled_at is null;
    create index science_visits_lodgers on science_visits (lodged_building_id) where lodged_building_id is not null;

    create function game_sync_science_visit() returns trigger language plpgsql as $$
    declare host uuid;
    begin
      if TG_OP = 'UPDATE' and OLD is not distinct from NEW then return null; end if;
      for host in
        select distinct h.id from (values
            (case when TG_OP <> 'INSERT' and OLD.status = 'arrived' then OLD.host_village_id end),
            (case when TG_OP <> 'DELETE' and NEW.status = 'arrived' then NEW.host_village_id end)
          ) seen(id) join villages h on h.id = seen.id
      loop
        perform game_sync_touch(coalesce(NEW.world_id, OLD.world_id), 'village', host::text, 'visitors',
          coalesce(NEW.id, OLD.id)::text);
        perform set_config('arbestra.sync_auto_publish', 'yes', true);
      end loop;
      return null;
    end $$;
    create trigger game_sync_science_visit after insert or update or delete on science_visits
      for each row execute function game_sync_science_visit();
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    drop trigger game_sync_science_visit on science_visits;
    drop function game_sync_science_visit();
    alter table science_visits drop constraint science_visits_welcome_check,
      drop constraint science_visits_answer_dated_check,
      drop column lodged_at, drop column lodged_building_id, drop column answer, drop column answered_at,
      drop column offering_given_at, drop column seen_at, drop column settled_at;
  `.execute(db);
}

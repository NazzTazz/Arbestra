import { sql, type Kysely } from 'kysely';

/** Every reconciliation rewrites the cursors of all the cohorts of a village.
 * Four row triggers converted each row to JSON and recorded its references one
 * by one: 94 % of the time of the update. One trigger per statement now
 * records the same references as 053 and 054:
 *
 * - for every row really changed, before and after: the cohort, the village's
 *   `populationSummary`, and `restHousing` of its house;
 * - `knowledgeScience` of the owner when a group of cartographers appears,
 *   disappears, changes size or changes village.
 *
 * A trigger with transition tables takes a single event, hence three. The
 * branch of `game_sync_shared_change()` for the cohorts is no longer reached.
 *
 * The markers of the first synchronization go too (#29, I.6, first step): no
 * code has read them since November. `village_sync_changes` stays, its rows
 * `navigation_changed` are the navigation revision. */

/** Rows to record: what they are, and whether they matter to the owner's science. */
const items = {
  insert: 'select n.*, true as shared from new_rows n',
  delete: 'select o.*, true as shared from old_rows o',
  update: `select side.*, (o.cartographer, o.member_count, o.village_id) is distinct from
          (n.cartographer, n.member_count, n.village_id) as shared
        from old_rows o full join new_rows n on n.id = o.id
          cross join lateral (values (o.world_id, o.village_id, o.id, o.rest_building_id, o.cartographer),
            (n.world_id, n.village_id, n.id, n.rest_building_id, n.cartographer)
          ) side(world_id, village_id, id, rest_building_id, cartographer)
        where o is distinct from n and side.id is not null`,
};
const tables = {
  insert: 'new table as new_rows',
  delete: 'old table as old_rows',
  update: 'old table as old_rows new table as new_rows',
};

/** Takes one statement out of a function, and refuses any other text than the expected one. */
async function removeFrom(db: Kysely<unknown>, name: string, statement: RegExp, replacement: string) {
  const { rows } = await sql<{ definition: string }>`
    select pg_get_functiondef(${name + '()'}::regprocedure) as definition`.execute(db);
  const parts = rows[0]!.definition.split(statement);
  if (parts.length !== 2) throw Error(`Unexpected definition of ${name}`);
  await sql.raw(parts.join(replacement)).execute(db);
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    drop trigger game_sync_cohorts on population_cohorts;
    drop trigger game_sync_population_summary on population_cohorts;
    drop trigger game_sync_rest_housing on population_cohorts;
    drop trigger game_sync_shared on population_cohorts;
  `.execute(db);
  // Everything interpolated comes from the constants above.
  for (const event of ['insert', 'delete', 'update'] as const)
    await sql
      .raw(
        `
    create function game_sync_cohorts_${event}() returns trigger language plpgsql as $$
    begin
      if not exists(${items[event]}) then return null; end if;
      if current_setting('arbestra.sync_published', true) = 'yes' then
        raise exception 'Business change after synchronization publication';
      end if;
      insert into game_sync_pending
        with items as materialized (${items[event]})
        select txid_current(), world_id, 'village', village_id::text, 'cohorts', id::text from items
        union select txid_current(), world_id, 'village', village_id::text, 'populationSummary', '*' from items
        union select txid_current(), world_id, 'village', village_id::text, 'restHousing', rest_building_id::text
          from items where rest_building_id is not null
        union select txid_current(), i.world_id, 'knowledge', v.owner_account_id::text, 'knowledgeScience', '*'
          from items i join villages v on v.world_id = i.world_id and v.id = i.village_id
          where i.shared and i.cartographer and v.owner_account_id is not null
      on conflict do nothing;
      perform set_config('arbestra.sync_auto_publish', 'yes', true);
      return null;
    end $$;
    create trigger game_sync_cohorts_${event} after ${event} on population_cohorts
      referencing ${tables[event]} for each statement execute function game_sync_cohorts_${event}();`,
      )
      .execute(db);

  // The grouped inserts of 060 and 061 also left a marker.
  await removeFrom(
    db,
    'bulk_insert_collect',
    /else\s+insert into village_sync_changes\(world_id,transaction_id\) values\(wid,txid_current\(\)\) on conflict do nothing;\s+end if;/,
    'end if;',
  );
  await removeFrom(
    db,
    'bulk_science_places_collect',
    /insert into village_sync_changes\(world_id,transaction_id\) values\(wid,txid_current\(\)\) on conflict do nothing;/,
    '',
  );
  await sql`
    do $$ declare t record; begin
      for t in select tgname, tgrelid::regclass as tab from pg_trigger
        where not tgisinternal
          and tgfoid in ('mark_village_sync_change()'::regprocedure, 'mark_village_sync_catalog()'::regprocedure)
        order by 2, 1
      loop execute format('drop trigger %I on %s', t.tgname, t.tab); end loop;
    end $$;
    drop function mark_village_sync_change();
    drop function mark_village_sync_catalog();
  `.execute(db);
}

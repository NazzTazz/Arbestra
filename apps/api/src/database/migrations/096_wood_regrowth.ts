import { sql, type Kysely } from 'kysely';

/** Wood grows back in place (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md, slice A).
 *
 * - `woodland_trees.worked_at`: the latest deadline of the lots of the current crop. The stage
 *   of a tree is deduced from it on every read (`treeWood` of the contracts): nothing is written
 *   when a tree grows or rots. Null falls back to `updated_at` (rows of `woodland_convert_to_trees`).
 * - `woodland_trees.generation`: times the tree grew back and was felled again.
 * - `extraction_worksite_targets.designations`: each share now carries the date of its gesture (`at`)
 *   and the trees that bore no wood then (`seen`). Pending wood targets are rewritten, their missing
 *   shares created, all dated now and marked `legacy`: they keep the range they were ordered with.
 * - `wood_dropped_requests`: queued trees whose order lost its object, told to the player by the Oracle.
 *
 * Every existing row is dated now plus 0 to 3 days, from a hash of its place: without it the October
 * stumps would be adult at once and the open trunks already rotten. */
export const droppedRequestSyncSource = ['wood_dropped_requests', 'woodDroppedRequests', 'id'] as const;

export async function installDroppedRequestSync(db: Kysely<unknown>): Promise<void> {
  const [table, component, key] = droppedRequestSyncSource;
  await sql`create trigger ${sql.id('game_sync_' + component)} after insert or update or delete on ${sql.id(table)}
    for each row execute function game_sync_private_change(${sql.lit(component)}, ${sql.lit(key)})`.execute(db);
}

const clock = `coalesce(nullif(current_setting('arbestra.economy_through',true),'')::timestamptz,statement_timestamp())`;

/** Lots due and not yet debited, as in 067: a scalar subquery keeps the branch flat. */
const due = `coalesce((select sum(e.reserved_amount) from deposit_extractions e
  where e.world_id=w.world_id and e.feature_id=w.feature_id and e.resource_code='wood'
    and e.wood_debited_at is null
    and e.completes_at<=${clock}),0)`;

/** What the stages change to the stored wood of a case: less the rest of its rotten trunks (their
 * due lots are already in `due`), plus 500 per tree adult again. Same rules as `treeWood`, whose
 * constants are copied here in hours: rotten at 72, adult 672 after exhaustion, so 792 after the
 * last lot of a trunk left to rot (120 + 672). Hours, never days: a day of `interval` follows the
 * clock changes of the session's time zone. A lot under way protects a trunk; a due lot not
 * debited or a removal under way keeps a tree from being adult. */
const regrowth = `case when w.cleared then 0 else coalesce((
  select sum(
    case when t.remaining_amount>l.due and t.reserved_amount=l.due and a.worked+interval '72 hours'<=${clock}
      then l.due-t.remaining_amount else 0 end
    +case when t.reserved_amount=0 and not l.removal
        and a.worked+case when t.remaining_amount>0 then interval '792 hours' else interval '672 hours' end<=${clock}
      then 500 else 0 end)
  from woodland_trees t
  cross join lateral (
    select coalesce(sum(e.reserved_amount) filter (where e.reserved_amount>0 and e.completes_at<=${clock}),0) as due,
      max(e.completes_at) filter (where e.reserved_amount>0 and e.completes_at<=${clock}) as latest,
      coalesce(bool_or(e.reserved_amount=0),false) as removal
    from deposit_extractions e
    where e.world_id=t.world_id and e.feature_id=t.feature_id and e.tree_index=t.tree_index
      and e.resource_code='wood' and e.wood_debited_at is null) l
  cross join lateral (select greatest(coalesce(t.worked_at,t.updated_at),l.latest) as worked) a
  where t.world_id=w.world_id and t.feature_id=w.feature_id and t.stump_removed_at is null
    and coalesce(t.worked_at,t.updated_at)<=${clock}-interval '72 hours'),0) end`;

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table woodland_trees
      add column worked_at timestamptz,
      add column generation integer not null default 0 check (generation >= 0);

    update woodland_trees t set worked_at = date_trunc('milliseconds', transaction_timestamp())
      + ((hashtextextended(t.world_id::text || ':' || t.feature_id::text || ':' || t.tree_index::text, 96)
          & 9223372036854775807) % 259200000) * interval '1 millisecond';

    -- Finished targets are left alone: their shares are never read again.
    update extraction_worksite_targets t set designations = coalesce((
      select jsonb_agg(
        s.share
          || jsonb_build_object('at', to_char(date_trunc('milliseconds', transaction_timestamp()) at time zone 'UTC',
               'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'legacy', true)
          || case when s.share->'treeIndices' = 'null'::jsonb then '{"whole":true}'::jsonb else '{}'::jsonb end
          || case when seen.list is null then '{}'::jsonb else jsonb_build_object('seen', seen.list) end
        order by s.ord)
      from jsonb_array_elements(coalesce(t.designations,
        case when site.mode = 'clear'
          then jsonb_build_array(jsonb_build_object('commandId', null, 'mode', 'clear',
                 'treeIndices', to_jsonb(t.tree_indices)))
          else jsonb_build_array(jsonb_build_object('commandId', null, 'mode', 'cut',
                 'treeIndices', to_jsonb(t.tree_indices)))
            || case when cardinality(t.clear_tree_indices) > 0
                 then jsonb_build_array(jsonb_build_object('commandId', null, 'mode', 'clear',
                        'treeIndices', to_jsonb(t.clear_tree_indices)))
                 else '[]'::jsonb end
        end)) with ordinality s(share, ord)
      left join lateral (
        select jsonb_agg(jsonb_build_object('treeIndex', w.tree_index, 'crop', 0, 'wood', false)
                         order by w.tree_index) as list
        from woodland_trees w
        where w.world_id = t.world_id and w.feature_id = t.feature_id
          and w.remaining_amount = 0 and w.stump_removed_at is null
          and (s.share->'treeIndices' = 'null'::jsonb or s.share->'treeIndices' @> to_jsonb(w.tree_index))
      ) seen on true
    ), '[]'::jsonb)
    from extraction_worksites site
    where site.id = t.worksite_id and site.world_id = t.world_id
      and t.status = 'pending' and site.resource_code = 'wood';

    -- One row per case, gesture, reason and command of an admission; the writer sorts the trees.
    create table wood_dropped_requests (
      id uuid primary key default gen_random_uuid(),
      world_id uuid not null,
      village_id uuid not null,
      feature_id uuid not null,
      tree_indices integer[] not null check (
        cardinality(tree_indices) > 0 and array_position(tree_indices, null) is null and 0 <= all(tree_indices)),
      gesture text not null check (gesture in ('cut', 'clear')),
      reason text not null check (reason in ('grown', 'rotted')),
      command_id uuid,
      dropped_at timestamptz not null,
      foreign key (world_id, village_id) references villages(world_id, id) on delete cascade
    );
    create index wood_dropped_requests_recent on wood_dropped_requests (world_id, village_id, dropped_at desc);

    -- Same columns, types and order as 067: only the remaining wood changes.
    create or replace view resource_deposits as
      select world_id,feature_id,cell_x,cell_y,initial_amount,remaining_amount,reserved_amount,revision,updated_at,
        'stone'::text as resource_code, false as cleared, remaining_amount>0 as blocks_cell, 0::bigint as cut_amount
        from stone_deposits
      union all
      select w.world_id,w.feature_id,w.cell_x,w.cell_y,w.initial_amount,
        (floor(w.remaining_amount)-${sql.raw(due)}+${sql.raw(regrowth)})::bigint,
        (w.reserved_amount-${sql.raw(due)})::bigint,
        w.revision,w.updated_at,'wood'::text,w.cleared,
        not w.cleared,
        (floor(w.cut_amount)+${sql.raw(due)})::bigint
        from woodland_deposits w;
  `.execute(db);
  await installDroppedRequestSync(db);
}

export async function down(): Promise<void> {
  throw new Error('The regrowth of wood is forward-only.');
}

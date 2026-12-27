import { sql, type Kysely } from 'kysely';

/** What a building lets its owner see depends on the cells it stands on, never
 * on its level: a building being upgraded keeps its surroundings visible, as
 * the town hall already did. 054 dropped them when the works started, gave them
 * back when they ended, and recorded each time 33 × 33 cells for every cell of
 * the footprint, one function call per cell: up to several seconds under the
 * village lock for a university of 30 cells (#95).
 *
 * - `buildings` gets its own trigger: only a building that starts or stops
 *   counting, or changes village, touches the surroundings.
 * - The surroundings of a whole footprint are recorded by one statement, each
 *   cell once. The references are those of 054.
 * - `game_sync_shared_change()` keeps every other table. Its branch for
 *   `buildings` is no longer reached; its test of a building for
 *   `world_cell_occupancies` follows the rule above.
 *
 * Buildings under upgrade while the migration runs change sides: their
 * surroundings are published once, in its transaction. */
const COUNTED_BEFORE = "(b.status='completed' or b.building_type='town-hall' and b.target_level is not null)";
const COUNTED = "(b.status='completed' or b.target_level is not null)";

/** Rewrites one condition of a function in place, and refuses any other text than the expected one. */
async function replaceInSharedChange(db: Kysely<unknown>, before: string, after: string) {
  const { rows } = await sql<{ definition: string }>`
    select pg_get_functiondef('game_sync_shared_change()'::regprocedure) as definition`.execute(db);
  const parts = rows[0]!.definition.split(before);
  if (parts.length !== 2) throw Error('Unexpected definition of game_sync_shared_change');
  await sql.raw(parts.join(after)).execute(db);
}
const publishUpgrades = (db: Kysely<unknown>) =>
  sql`
    do $$
    declare b record;
    begin
      for b in select u.world_id,u.id,v.owner_account_id from buildings u
        join villages v on v.world_id=u.world_id and v.id=u.village_id
        where u.status<>'completed' and u.target_level is not null and u.building_type<>'town-hall'
        order by u.world_id,u.id
      loop
        perform game_sync_touch(b.world_id,'knowledge',b.owner_account_id::text,'knowledgeCoverage','*');
        perform game_sync_footprint_visibility(b.world_id,b.id);
        perform set_config('arbestra.sync_auto_publish','yes',true);
      end loop;
    end $$`.execute(db);

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    -- Every cell within the radius of one of the given cells, and the features standing there.
    create function game_sync_visibility_touch_set(wid uuid, xs integer[], ys integer[], radius integer)
    returns void language plpgsql as $$
    declare d record;
    begin
      if current_setting('arbestra.sync_published', true) = 'yes' then
        raise exception 'Business change after synchronization publication';
      end if;
      select width_cells as w,height_cells as h,chunk_size as s into d from worlds where id=wid;
      if not found then return; end if;
      insert into game_sync_pending
        with reached as materialized (
          select distinct (((c.x+dx)%d.w)+d.w)%d.w as cx,(((c.y+dy)%d.h)+d.h)%d.h as cy
          from unnest(xs,ys) c(x,y)
          cross join generate_series(-radius,radius) dx cross join generate_series(-radius,radius) dy
        ), places as (
          select feature_id,cell_x,cell_y from world_cell_occupancies where world_id=wid and feature_id is not null
          union select feature_id,cell_x,cell_y from stone_deposits where world_id=wid
          union select feature_id,cell_x,cell_y from woodland_deposits where world_id=wid
        )
        select txid_current(),wid,'spatial',(cx/d.s)::text||','||(cy/d.s)::text,'spatialCells',cx::text||','||cy::text
          from reached
        union all
        select distinct txid_current(),wid,'spatial',(cx/d.s)::text||','||(cy/d.s)::text,'spatialFeatures',p.feature_id::text
          from reached join places p on p.cell_x=cx and p.cell_y=cy
      on conflict do nothing;
    end $$;
    create or replace function game_sync_visibility_touch(wid uuid, x integer, y integer, radius integer)
    returns void language sql as $$
      select game_sync_visibility_touch_set(wid,array[x],array[y],radius);
    $$;
    create function game_sync_footprint_visibility(wid uuid, bid uuid) returns void language sql as $$
      select game_sync_visibility_touch_set(wid,array_agg(cell_x),array_agg(cell_y),16)
        from world_cell_occupancies where world_id=wid and building_id=bid having count(*)>0;
    $$;
    create function game_sync_building_change() returns trigger language plpgsql as $$
    declare b buildings; owner_id uuid; location record; reach_changed boolean;
    begin
      if TG_OP='UPDATE' and to_jsonb(OLD)=to_jsonb(NEW) then return null; end if;
      reach_changed:=TG_OP<>'UPDATE' or
        (OLD.world_id,OLD.id,OLD.village_id,OLD.status='completed' or OLD.target_level is not null) is distinct from
        (NEW.world_id,NEW.id,NEW.village_id,NEW.status='completed' or NEW.target_level is not null);
      foreach b in array case TG_OP when 'INSERT' then array[NEW] when 'DELETE' then array[OLD] else array[OLD,NEW] end
      loop
        select owner_account_id into owner_id from villages where world_id=b.world_id and id=b.village_id;
        if owner_id is not null and b.building_type='university' then
          perform game_sync_touch(b.world_id,'knowledge',owner_id::text,'knowledgeScience','*');
        end if;
        for location in select cell_x,cell_y from world_cell_occupancies where world_id=b.world_id and building_id=b.id loop
          perform game_sync_spatial_touch(b.world_id,location.cell_x,location.cell_y,'spatialExteriors',b.id::text);
          perform game_sync_spatial_touch(b.world_id,location.cell_x,location.cell_y,'spatialCells','@cell');
        end loop;
        if reach_changed and owner_id is not null and (b.status='completed' or b.target_level is not null) then
          perform game_sync_touch(b.world_id,'knowledge',owner_id::text,'knowledgeCoverage','*');
          perform game_sync_footprint_visibility(b.world_id,b.id);
        end if;
      end loop;
      perform set_config('arbestra.sync_auto_publish','yes',true);
      return null;
    end $$;
    drop trigger game_sync_shared on buildings;
    create trigger game_sync_shared after insert or update or delete on buildings
      for each row execute function game_sync_building_change();
  `.execute(db);
  await replaceInSharedChange(db, COUNTED_BEFORE, COUNTED);
  await publishUpgrades(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await publishUpgrades(db);
  await replaceInSharedChange(db, COUNTED, COUNTED_BEFORE);
  await sql`
    drop trigger game_sync_shared on buildings;
    create trigger game_sync_shared after insert or update or delete on buildings
      for each row execute function game_sync_shared_change();
    drop function game_sync_building_change();
    drop function game_sync_footprint_visibility(uuid,uuid);
    create or replace function game_sync_visibility_touch(wid uuid, x integer, y integer, radius integer)
    returns void language plpgsql as $$
    declare dx integer; dy integer; feature record; dimensions record;
    begin
      -- Actual coverage dependencies: only cells around the changed owned
      -- footprint/anchor. Work is explicit and proportional to this area.
      select width_cells,height_cells into dimensions from worlds where id=wid;
      if not found then return; end if;
      for dx in -radius..radius loop for dy in -radius..radius loop
        perform game_sync_spatial_touch(wid,x+dx,y+dy,'spatialCells','@cell');
      end loop; end loop;
      for feature in
        select distinct o.feature_id,o.cell_x,o.cell_y from world_cell_occupancies o
          where o.world_id=wid and o.feature_id is not null
            and least(abs(o.cell_x-x),dimensions.width_cells-abs(o.cell_x-x))<=radius
            and least(abs(o.cell_y-y),dimensions.height_cells-abs(o.cell_y-y))<=radius
        union select feature_id,cell_x,cell_y from stone_deposits where world_id=wid
            and least(abs(cell_x-x),dimensions.width_cells-abs(cell_x-x))<=radius
            and least(abs(cell_y-y),dimensions.height_cells-abs(cell_y-y))<=radius
        union select feature_id,cell_x,cell_y from woodland_deposits where world_id=wid
            and least(abs(cell_x-x),dimensions.width_cells-abs(cell_x-x))<=radius
            and least(abs(cell_y-y),dimensions.height_cells-abs(cell_y-y))<=radius
      loop
        perform game_sync_spatial_touch(wid,feature.cell_x,feature.cell_y,'spatialFeatures',feature.feature_id::text);
      end loop;
    end $$;
    drop function game_sync_visibility_touch_set(uuid,integer[],integer[],integer);
  `.execute(db);
}

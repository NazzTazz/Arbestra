import { sql, type Kysely } from 'kysely';
import {
  RoadAccessorySlots,
  allBuildingAccesses,
  quarterKey,
  roadAccessoryQuarters,
  wrapCoordinate,
  type BuildingAccess,
  type BuildingAccessState,
  type RoadAccessoryKind,
} from '@arbestra/contracts';

/** Accessories beside the roads (docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md §5): one row per
 * accessory, on the quarter of a cell where it stands (a bench: the first of its two), instead of
 * the cell corners of 074. The accessories put by the villages move to the closest free place,
 * for free; the automatic braziers, never stored, are no more. `road_anchors` and its receipts
 * keep their rows, unread, for the way back. */
export const roadAccessorySyncSource = ['road_accessories', 'roadAccessories', 'accessory_key'] as const;

export async function installRoadAccessorySync(db: Kysely<unknown>): Promise<void> {
  const [table, component, key] = roadAccessorySyncSource;
  await sql`create trigger ${sql.id('game_sync_' + component)} after insert or update or delete on ${sql.id(table)}
    for each row execute function game_sync_private_change(${sql.lit(component)}, ${sql.lit(key)})`.execute(db);
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    create table road_accessories(
      world_id uuid not null,
      village_id uuid not null,
      quarter_x integer not null check(quarter_x >= 0),
      quarter_y integer not null check(quarter_y >= 0),
      accessory_key text generated always as (quarter_x::text || ',' || quarter_y::text) stored,
      accessory text not null check(accessory in ('brazier','bush-cube','bush-quarter','bush-round','planter-low',
        'planter-low-quarter','planter-high','planter-high-quarter','bench')),
      quarter_turns integer not null check(quarter_turns between 0 and 3),
      revision integer not null default 1 check(revision >= 1),
      created_at timestamptz not null default statement_timestamp(),
      primary key(world_id,quarter_x,quarter_y),
      foreign key(world_id,village_id) references villages(world_id,id) on delete cascade
    );
    create index road_accessories_village on road_accessories(world_id,village_id);
    create table road_accessory_receipts(
      world_id uuid not null,
      village_id uuid not null,
      command_id uuid not null,
      request jsonb not null,
      result jsonb not null,
      created_at timestamptz not null,
      primary key(world_id,village_id,command_id),
      foreign key(world_id,village_id) references villages(world_id,id) on delete cascade
    );
    create function road_accessory_navigation_change() returns trigger language plpgsql as $$
    declare row record;
    begin
      if TG_OP = 'DELETE' then row := OLD; else row := NEW; end if;
      -- A world being deleted cascades here: nothing to invalidate.
      if not exists (select 1 from worlds where id = row.world_id) then return null; end if;
      perform navigation_touch_box(row.world_id, (row.quarter_x - 1.5) / 4, (row.quarter_y - 1.5) / 4, 1);
      if TG_OP = 'UPDATE' and (OLD.quarter_x, OLD.quarter_y) is distinct from (NEW.quarter_x, NEW.quarter_y) then
        perform navigation_touch_box(OLD.world_id, (OLD.quarter_x - 1.5) / 4, (OLD.quarter_y - 1.5) / 4, 1);
      end if;
      insert into village_sync_changes(world_id, transaction_id, navigation_changed)
        values (row.world_id, txid_current(), true)
        on conflict (world_id, transaction_id) do update set navigation_changed = true;
      return null;
    end $$;
    create trigger road_accessory_navigation_change after insert or update or delete on road_accessories
      for each row execute function road_accessory_navigation_change();
    drop trigger ${sql.id('game_sync_roadAnchors')} on road_anchors;
  `.execute(db);
  await installRoadAccessorySync(db);
  const { moved, left } = await moveRoadAnchors(db);
  console.info(`098_road_accessories_edges: ${moved} accessories moved, ${left} left out`);
}

/** Doors of a world, of any village, by the cell (`x:y`) they open on: as the command reads them. */
async function doorsByCell(db: Kysely<unknown>, worldId: string, world: BuildingAccessState['world']) {
  const { rows } = await sql<{
    cellX: number;
    cellY: number;
    role: string;
    id: string;
    type: string;
    visualLayout: { quarterTurns?: number } | null;
    quarterTurns: number;
  }>`select o.cell_x as "cellX", o.cell_y as "cellY", o.role, b.id, b.building_type as type,
      b.visual_layout as "visualLayout", b.quarter_turns as "quarterTurns"
    from world_cell_occupancies o join buildings b on b.world_id=o.world_id and b.id=o.building_id
    where o.world_id=${worldId} and b.building_type<>'garden'`.execute(db);
  const emitted = new Set<string>(),
    cells = rows.map(({ cellX, cellY, role, id, type, visualLayout, quarterTurns }) => {
      const main = role === 'anchor' && !emitted.has(id);
      if (main) emitted.add(id);
      return {
        cellX,
        cellY,
        footprint: { buildingId: id },
        building: main ? { id, type, visualLayout, quarterTurns: visualLayout?.quarterTurns ?? quarterTurns } : null,
      };
    }),
    doors = new Map<string, BuildingAccess[]>();
  for (const door of allBuildingAccesses({ world, cells } as BuildingAccessState)) {
    const key = `${wrapCoordinate(Math.floor(door.outside.cellX + 0.5), world.widthCells)}:${wrapCoordinate(
      Math.floor(door.outside.cellY + 0.5),
      world.heightCells,
    )}`;
    doors.set(key, [...(doors.get(key) ?? []), door]);
  }
  return doors;
}

/** Closest free place of each accessory put on a cell corner; without one within a cell and a half
 * (the middle of a paved block), it is left out. Returns the counts. */
export async function moveRoadAnchors(db: Kysely<unknown>, worldId?: string): Promise<{ moved: number; left: number }> {
  const only = worldId ? sql`and a.world_id=${worldId}` : sql``;
  const { rows } = await sql<{
    worldId: string;
    villageId: string;
    vertexX: number;
    vertexY: number;
    accessory: RoadAccessoryKind;
    widthCells: number;
    heightCells: number;
  }>`select a.world_id as "worldId", a.village_id as "villageId", a.vertex_x as "vertexX", a.vertex_y as "vertexY",
      a.accessory, w.width_cells as "widthCells", w.height_cells as "heightCells"
    from road_anchors a join worlds w on w.id=a.world_id
    where a.accessory<>'none' ${only} order by a.world_id, a.village_id, a.vertex_x, a.vertex_y`.execute(db);
  let slots: RoadAccessorySlots | null = null,
    taken = new Set<string>(),
    village = '',
    doorsWorld = '',
    doors = new Map<string, BuildingAccess[]>(),
    moved = 0;
  for (const row of rows) {
    if (row.villageId !== village) {
      const world = { widthCells: row.widthCells, heightCells: row.heightCells };
      if (row.worldId !== doorsWorld) {
        doorsWorld = row.worldId;
        doors = await doorsByCell(db, doorsWorld, world);
      }
      village = row.villageId;
      taken = new Set();
      const cells = await sql<{ cellX: number; cellY: number }>`select cell_x as "cellX", cell_y as "cellY"
        from road_cells where world_id=${row.worldId} and village_id=${village}`.execute(db);
      slots = new RoadAccessorySlots(
        cells.rows,
        world,
        cells.rows.flatMap((c) => doors.get(`${c.cellX}:${c.cellY}`) ?? []),
      );
    }
    const place = slots!.snap(
      { x: row.vertexX * 8 - 4, y: row.vertexY * 8 - 4 },
      row.accessory === 'bench',
      false,
      taken,
      6,
    );
    if (!place) continue;
    for (const q of roadAccessoryQuarters({ ...place, accessory: row.accessory }, slots!.world))
      taken.add(quarterKey(q));
    await sql`insert into road_accessories(world_id,village_id,quarter_x,quarter_y,accessory,quarter_turns)
      values (${row.worldId},${village},${place.quarterX},${place.quarterY},${row.accessory},${place.quarterTurns})`.execute(
      db,
    );
    moved++;
  }
  return { moved, left: rows.length - moved };
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    drop table road_accessory_receipts;
    drop table road_accessories;
    drop function road_accessory_navigation_change();
    create trigger ${sql.id('game_sync_roadAnchors')} after insert or update or delete on road_anchors
      for each row execute function game_sync_private_change('roadAnchors', 'anchor_key');
  `.execute(db);
}

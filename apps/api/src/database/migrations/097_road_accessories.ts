import { sql, type Kysely } from 'kysely';

/** Accessories of the squares on the road anchors (docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md
 * §5.0): more kinds than the brazier of 074, and where they look (a bench has a front). Additive
 * only: every existing row stays valid. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table road_anchors
      drop constraint road_anchors_accessory_check,
      add constraint road_anchors_accessory_check check(accessory in
        ('brazier','bush-cube','bush-round','planter-low','planter-high','bench','none')),
      add column quarter_turns integer not null default 0 check(quarter_turns between 0 and 3);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    delete from road_anchors where accessory not in ('brazier','none');
    alter table road_anchors
      drop column quarter_turns,
      drop constraint road_anchors_accessory_check,
      add constraint road_anchors_accessory_check check(accessory in ('brazier','none'));
  `.execute(db);
}

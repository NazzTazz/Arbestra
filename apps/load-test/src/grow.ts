/** Develops the villages of the bots, so that a run weighs what established
 * players weigh: dozens of houses, hundreds of garden plots and inhabitants
 * (docs/TEST-DE-CHARGE.md §3). Everything goes through the game's own code —
 * placement, upgrade, reconciliation, arrivals — with two accelerations:
 * constructions last zero seconds and the arrivals clock is set back. Only the
 * stocks, the ripeness of the garden plots and the first cartographers are
 * written directly. Bot accounts only; a village already at the target size is left alone.
 *
 *   tsx src/grow.ts --target local --world charge [--count 10] [--start 1]
 *     [--houses 48] [--plots 200] [--concurrency 1] */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { sql, type Kysely } from 'kysely';
import { createDatabase } from '../../api/src/database/connection.js';
import type { Database } from '../../api/src/database/schema.js';
import { HttpError } from '../../api/src/errors.js';
import { advancePopulationGrowth, POPULATION_ARRIVAL_INTERVAL_MS } from '../../api/src/modules/population/growth.js';
import { placeBuildingV2, upgradeBuildingV2 } from '../../api/src/modules/villages/construction-v2.js';
import { beginVillageEconomy } from '../../api/src/modules/villages/reconcile-economy.js';
import { fixedBuildingFootprint } from '@arbestra/contracts';
import { BOT_EMAIL_LIKE, botIndex } from './bots.js';
import { databaseUrl, describeDatabase, guard, main, OUT_DIR, timestamp } from './cli.js';
import { gardenBlock, growthCandidates, type Offset } from './growth-plan.js';
import { LoadTargetRefused } from './target.js';

const { values } = parseArgs({
  options: {
    target: { type: 'string' },
    'database-url': { type: 'string' },
    world: { type: 'string' },
    count: { type: 'string', default: '10' },
    start: { type: 'string', default: '1' },
    houses: { type: 'string', default: '48' },
    plots: { type: 'string', default: '200' },
    concurrency: { type: 'string', default: '1' },
    'confirm-staging': { type: 'boolean', default: false },
    'confirm-dedicated': { type: 'boolean', default: false },
  },
});

/** Comfortable stocks: a run must never stop for want of resources. */
const STOCKS = { wood: 200_000, timber: 40_000, 'cut-stone': 20_000, stone: 40_000, carrot: 200_000 } as const;
/** A full plot (60 carrots per hour, ripe after ten hours). */
const RIPE_HOURS = 10;
/** Placements between two reconciliations: only a completed building extends the reach. */
const SETTLE_EVERY = 6;

interface BotVillage {
  index: number;
  accountId: string;
  villageId: string;
  worldId: string;
  anchorCellX: number;
  anchorCellY: number;
}
interface Counts {
  houses: number;
  plots: number;
  inhabitants: number;
  groups: number;
}

await main(async () => {
  const url = databaseUrl(values),
    world = values.world;
  if (!world) throw new LoadTargetRefused('Monde obligatoire : --world <slug>.');
  const checked = guard({ target: values.target, databaseUrl: url, worldSlug: world });
  const [count, start, houses, plots, concurrency] = (
    ['count', 'start', 'houses', 'plots', 'concurrency'] as const
  ).map((name) => {
    const value = Number(values[name]);
    if (!Number.isSafeInteger(value) || value < 1) throw new LoadTargetRefused(`--${name} : un entier positif.`);
    return value;
  }) as [number, number, number, number, number];
  const db = createDatabase(url);
  console.info(
    `Cible ${checked.target}, base ${describeDatabase(url)}, monde ${world} : ${houses} maisons et ${plots} parcelles par village.`,
  );
  try {
    const size = await db
      .selectFrom('worlds')
      .select(['widthCells', 'heightCells'])
      .where('slug', '=', world)
      .executeTakeFirst();
    if (!size) throw new LoadTargetRefused(`Le monde ${world} n'existe pas.`);
    const rows = await db
      .selectFrom('villages as v')
      .innerJoin('accounts as a', 'a.id', 'v.ownerAccountId')
      .innerJoin('worlds as w', 'w.id', 'v.worldId')
      .select(['a.email', 'a.id as accountId', 'v.id as villageId', 'v.worldId', 'v.anchorCellX', 'v.anchorCellY'])
      .where('w.slug', '=', world)
      .where('a.email', 'like', BOT_EMAIL_LIKE)
      .execute();
    const villages = rows
      .flatMap(({ email, ...row }) => {
        // The SQL pattern is only a prefilter: the exact bot marker decides.
        const index = botIndex(email);
        return index !== null && index >= start && index < start + count ? [{ ...row, index }] : [];
      })
      .sort((a, b) => a.index - b.index);
    if (!villages.length) throw new LoadTargetRefused(`Aucun village de bot dans ${world} entre ces numéros.`);

    const report: Array<{ bot: number; ms: number; refused: Record<string, number> } & Counts> = [];
    const queue = [...villages];
    await Promise.all(
      Array.from({ length: Math.min(4, concurrency) }, async () => {
        for (let village = queue.shift(); village; village = queue.shift()) {
          const began = performance.now(),
            refused: Record<string, number> = {};
          await grow(db, world, size, village, { houses, plots }, refused);
          const line = {
            bot: village.index,
            ms: Math.round(performance.now() - began),
            refused,
            ...(await counts(db, village)),
          };
          report.push(line);
          console.info(
            `Bot ${village.index} : ${line.houses} maisons, ${line.plots} parcelles, ${line.inhabitants} habitants en ${line.groups} groupes (${Math.round(line.ms / 1000)} s).`,
          );
        }
      }),
    );
    mkdirSync(OUT_DIR, { recursive: true });
    const path = resolve(OUT_DIR, `grow-${checked.target}-${world}-${timestamp()}.json`);
    writeFileSync(path, JSON.stringify({ world, target: { houses, plots }, villages: report }, null, 2));
    console.info(`Rapport : ${path}`);
  } finally {
    await db.destroy();
  }
});

async function counts(db: Kysely<Database>, v: BotVillage): Promise<Counts> {
  const row = await sql<Counts>`select
    (select count(*)::int from buildings where village_id=${v.villageId}::uuid and building_type='dwelling') as houses,
    (select count(*)::int from garden_plots where village_id=${v.villageId}::uuid) as plots,
    (select coalesce(sum(member_count),0)::int from population_cohorts where village_id=${v.villageId}::uuid) as inhabitants,
    (select count(*)::int from population_cohorts where village_id=${v.villageId}::uuid) as groups`.execute(db);
  return row.rows[0]!;
}

/** Completes what is due, as the next command or the scheduler would. */
function settle(db: Kysely<Database>, v: BotVillage) {
  return db.transaction().execute((tx) => beginVillageEconomy(tx, v.worldId, v.villageId));
}

async function grow(
  db: Kysely<Database>,
  slug: string,
  size: { widthCells: number; heightCells: number },
  v: BotVillage,
  wanted: { houses: number; plots: number },
  refused: Record<string, number>,
) {
  await db.transaction().execute(async (tx) => {
    await beginVillageEconomy(tx, v.worldId, v.villageId);
    for (const [code, amount] of Object.entries(STOCKS))
      await tx
        .insertInto('villageResources')
        .values({ worldId: v.worldId, villageId: v.villageId, resourceCode: code, amount })
        .onConflict((oc) =>
          oc
            .columns(['worldId', 'villageId', 'resourceCode'])
            .doUpdateSet({ amount: sql<number>`greatest(village_resources.amount, ${amount})` }),
        )
        .execute();
  });
  /** False when the game refuses: the caller tries elsewhere. */
  const accepted = async (command: () => Promise<unknown>) => {
    try {
      await command();
      return true;
    } catch (error) {
      if (!(error instanceof HttpError) || error.statusCode >= 500) throw error;
      refused[error.code] = (refused[error.code] ?? 0) + 1;
      return false;
    }
  };
  const cell = (offset: Offset) => ({
    cellX: (((v.anchorCellX + offset.x) % size.widthCells) + size.widthCells) % size.widthCells,
    cellY: (((v.anchorCellY + offset.y) % size.heightCells) + size.heightCells) % size.heightCells,
  });
  type Placed = Parameters<typeof placeBuildingV2>[4];
  /** A composed building is anchored inside its footprint, not on its first cell. */
  const place = (
    buildingType: Placed['buildingType'],
    cells: Placed['cells'],
    houseVariant: 'stone' | 'logs',
    anchor: Placed['anchor'] = cells[0]!,
  ) =>
    accepted(() =>
      placeBuildingV2(
        db,
        v.accountId,
        slug,
        v.villageId,
        { commandId: randomUUID(), buildingType, anchor, cells, houseVariant },
        0,
        0,
      ),
    );
  /** Every building of a type to a level, one upgrade at a time. */
  const raise = async (buildingType: string, level: number) => {
    for (;;) {
      const rows = await db
        .selectFrom('buildings')
        .select(['id', 'level'])
        .where('worldId', '=', v.worldId)
        .where('villageId', '=', v.villageId)
        .where('buildingType', '=', buildingType)
        .where('status', '=', 'completed')
        .where('level', '<', level)
        .orderBy('id')
        .execute();
      let raised = 0;
      for (const row of rows)
        if (
          await accepted(() =>
            upgradeBuildingV2(
              db,
              v.accountId,
              slug,
              v.villageId,
              row.id,
              { commandId: randomUUID(), expectedLevel: row.level + 1 },
              0,
              0,
            ),
          )
        )
          raised++;
      await settle(db, v);
      if (!raised) return;
    }
  };

  await raise('town-hall', 2);
  // The large footprints first, while the ground around the hall is free.
  let workshop = false,
    university = false,
    placed = 0;
  let { houses, plots } = await counts(db, v);
  const candidates = growthCandidates();
  for (const offset of candidates) {
    if (workshop && university) break;
    const anchor = cell(offset);
    for (const type of ['stonemason', 'university'] as const) {
      if (type === 'stonemason' ? workshop : university) continue;
      if (!(await place(type, fixedBuildingFootprint(type, anchor, 0, size), 'stone', anchor))) continue;
      if (type === 'stonemason') workshop = true;
      else university = true;
      await settle(db, v);
      break;
    }
    // A slope may leave no room for a campus: a bounded search.
    if (Math.max(Math.abs(offset.x), Math.abs(offset.y)) > 9) break;
  }
  for (const [turn, offset] of candidates.entries()) {
    if (houses >= wanted.houses && plots >= wanted.plots) break;
    // Houses and gardens share each ring, two candidates out of three for the houses.
    const garden = plots < wanted.plots && (houses >= wanted.houses || turn % 3 === 2);
    const block = gardenBlock(offset).map(cell);
    if (garden ? await place('garden', block, 'stone') : await place('dwelling', [cell(offset)], 'logs')) {
      if (garden) plots += block.length;
      else houses++;
      if (++placed % SETTLE_EVERY === 0) await settle(db, v);
    }
  }
  await settle(db, v);
  await raise('dwelling', 2);
  await raise('sawmill', 3);
  await raise('university', 2);

  await db.transaction().execute(async (tx) => {
    const { through } = await beginVillageEconomy(tx, v.worldId, v.villageId);
    // The arrivals of the hours a real village took to fill: one by one, each with its own energy clock.
    const homes = houses * 25 + 30;
    const first = new Date(through.getTime() - homes * POPULATION_ARRIVAL_INTERVAL_MS);
    await tx
      .updateTable('villagePopulations')
      .set({ nextArrivalAt: first })
      .where('worldId', '=', v.worldId)
      .where('villageId', '=', v.villageId)
      .execute();
    await advancePopulationGrowth(tx, v.worldId, v.villageId, through);
    await tx
      .updateTable('gardenPlots')
      .set({ productionUpdatedAt: new Date(through.getTime() - RIPE_HOURS * 3_600_000) })
      .where('worldId', '=', v.worldId)
      .where('villageId', '=', v.villageId)
      .execute();
    if (university)
      await sql`update population_cohorts set cartographer=true where id in (
        select id from population_cohorts where village_id=${v.villageId}::uuid and activity='idle' and member_count=1
          and harvest_id is null and extraction_id is null and science_activity_id is null order by id limit 3)`.execute(
        tx,
      );
  });
}

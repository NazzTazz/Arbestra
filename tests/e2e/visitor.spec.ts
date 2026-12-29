import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

import { createDatabase } from '../../apps/api/src/database/connection';
import { resetE2eState } from '../../apps/api/src/database/reset-e2e';
import { DEVELOPMENT_IDS } from '../../apps/api/src/database/seed';
import { testDatabaseUrl } from '../../apps/api/src/database/test-environment';
import { cellPoint, openVillage, seededVillageState } from './world-interactions';

// Somebody camps beside the village (docs/SPEC-VISITEUR-2026-12-29.md): the host sees the tent, reads
// the visitor's sheet, offers a meal, and finds the story again in the Grimoire.
test.setTimeout(120_000);

const HOUR = 3_600_000;
const guest = { account: randomUUID(), village: randomUUID(), rock: randomUUID() };

async function withDatabase<T>(work: (db: ReturnType<typeof createDatabase>) => Promise<T>): Promise<T> {
  const db = createDatabase(testDatabaseUrl());
  try {
    return await work(db);
  } finally {
    await db.destroy();
  }
}

/** A traveller from a village of its own, arrived `since` ms ago. */
async function camp(since: number) {
  const { village } = await seededVillageState(),
    at = { cellX: village.anchorCellX + 5, cellY: village.anchorCellY + 1 },
    home = { cellX: village.anchorCellX + 180, cellY: village.anchorCellY + 1 },
    arrivesAt = new Date(Date.now() - since),
    leavesAt = new Date(arrivesAt.getTime() + 48 * HOUR);
  await withDatabase((db) =>
    db.transaction().execute(async (tx) => {
      // A rock beside the way, 40 cells before the camp: what the visitor talks about over a meal.
      const cellX = at.cellX + 40,
        occupied = await tx
          .selectFrom('worldCellOccupancies')
          .select('cellY')
          .where('worldId', '=', DEVELOPMENT_IDS.world)
          .where('cellX', '=', cellX)
          .execute(),
        cellY = [0, 1, 2, 3, 4, 5].map((y) => at.cellY + y).find((y) => !occupied.some((c) => c.cellY === y))!,
        rock = { worldId: DEVELOPMENT_IDS.world, featureId: guest.rock, cellX, cellY };
      await tx
        .insertInto('worldFeatures')
        .values({
          id: rock.featureId,
          worldId: rock.worldId,
          featureTypeCode: 'stone_outcrop',
          state: 'available',
          variantSeed: 42,
        })
        .execute();
      await tx
        .insertInto('worldCellOccupancies')
        .values({ ...rock, buildingId: null, pendingExpansionId: null, role: 'body' })
        .execute();
      await tx
        .insertInto('stoneDeposits')
        .values({
          ...rock,
          initialAmount: 1000,
          remainingAmount: 1000,
          reservedAmount: 0,
          revision: 1,
          updatedAt: new Date(),
        })
        .execute();
      const { id: activityId } = await tx
        .insertInto('scienceActivities')
        .values({
          worldId: DEVELOPMENT_IDS.world,
          villageId: guest.village,
          accountId: guest.account,
          buildingId: null,
          programCode: null,
          kind: 'exploration',
          workerCount: 1,
          workMs: 0,
          startedAt: new Date(arrivesAt.getTime() - HOUR),
          completesAt: new Date(leavesAt.getTime() + 100 * HOUR),
          completedAt: null,
          status: 'in-progress',
          pathCells: JSON.stringify([home, at, home]) as never,
          surveyCells: JSON.stringify([at]) as never,
          transportMs: HOUR,
          offering: JSON.stringify([{ resourceCode: 'wood', amount: 120 }]),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await tx
        .insertInto('scienceVisits')
        .values({
          worldId: DEVELOPMENT_IDS.world,
          villageId: guest.village,
          accountId: guest.account,
          activityId,
          hostVillageId: DEVELOPMENT_IDS.village,
          campCellX: at.cellX,
          campCellY: at.cellY,
          status: 'arrived',
          arrivesAt,
          leavesAt,
        })
        .execute();
    }),
  );
  return at;
}

test.beforeEach(async () => {
  await resetE2eState();
  const { village } = await seededVillageState();
  await withDatabase(async (db) => {
    await db
      .insertInto('accounts')
      .values({ id: guest.account, email: `${guest.account}@test.local`, passwordHash: '!' })
      .execute();
    await db
      .insertInto('worldMemberships')
      .values({ worldId: DEVELOPMENT_IDS.world, accountId: guest.account, playerName: 'Voyageur' })
      .execute();
    await db
      .insertInto('playerScience')
      .values({
        worldId: DEVELOPMENT_IDS.world,
        accountId: guest.account,
        observationsSince: null,
        solarReport: null,
      })
      .execute();
    await db
      .insertInto('villages')
      .values({
        id: guest.village,
        worldId: DEVELOPMENT_IDS.world,
        ownerAccountId: guest.account,
        name: 'Village secret',
        anchorCellX: village.anchorCellX + 180,
        anchorCellY: village.anchorCellY + 1,
        economyActivatedAt: new Date(),
      })
      .execute();
  });
});
test.afterEach(() =>
  withDatabase(async (db) => {
    for (const table of ['worldCellOccupancies', 'stoneDeposits'] as const)
      await db.deleteFrom(table).where('featureId', '=', guest.rock).execute();
    await db.deleteFrom('worldFeatures').where('id', '=', guest.rock).execute();
    await db.deleteFrom('scienceVisits').where('worldId', '=', DEVELOPMENT_IDS.world).execute();
    await db.deleteFrom('scienceActivities').where('villageId', '=', guest.village).execute();
    await db.deleteFrom('villages').where('id', '=', guest.village).execute();
    await db.deleteFrom('playerScience').where('accountId', '=', guest.account).execute();
    await db.deleteFrom('worldMemberships').where('accountId', '=', guest.account).execute();
    await db.deleteFrom('accounts').where('id', '=', guest.account).execute();
  }),
);

const grimoire = (page: Page) => page.getByRole('button', { name: "Ouvrir le grimoire de l'Oracle" }).click();

test('un visiteur campe, partage un repas et laisse un récit', async ({ page, isMobile }, info) => {
  const at = await camp(HOUR);
  await openVillage(page);
  const badge = page.getByRole('region', { name: 'Visiteurs' }).getByRole('button');
  await expect(badge).toContainText('Un voyageur campe près de chez vous', { timeout: 20_000 });
  await badge.click();
  const sheet = page.getByTestId('world-context-menu');
  await expect(sheet).toContainText('Son sac contient 120 bois');
  await expect(sheet).not.toContainText('Village secret');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('camp.png') });

  // The tent itself opens the same sheet. The camp is on a path: the tent is drawn beside it.
  const point = await cellPoint(page, at);
  await sheet.getByRole('button', { name: 'Fermer' }).click();
  await expect(sheet).toBeHidden();
  const around = [];
  for (let y = -140; y <= 140; y += 20) for (let x = -140; x <= 140; x += 20) around.push({ x, y });
  around.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
  for (const { x, y } of around) {
    if (isMobile) await page.touchscreen.tap(point.x + x, point.y + y);
    else await page.mouse.click(point.x + x, point.y + y);
    if (await sheet.getByText('Un voyageur', { exact: true }).isVisible()) break;
  }
  await expect(sheet).toContainText('Un voyageur');

  await sheet.getByRole('button', { name: /Offrir un repas/ }).click();
  await expect(sheet).toContainText('Il a mangé pour trois.');
  await expect(sheet).toContainText('+ 120 bois');
  await expect(badge).toBeHidden();
  await expect(sheet).toContainText('à environ 40 cases de son campement');
  await page.screenshot({ path: info.outputPath('repas.png') });
  await sheet.getByRole('button', { name: 'Regarder par là' }).click();
  await expect(sheet).toBeHidden();
  // Down by the tent and up to the horizon: from higher, only the village shows.
  await expect
    .poll(() =>
      page
        .getByTestId('village-canvas')
        .evaluate((element) => (JSON.parse(element.dataset.camera ?? '[]') as number[])[1] ?? 0),
    )
    .toBeGreaterThan(1.3);
  await page.screenshot({ path: info.outputPath('par-la.png') });
  await grimoire(page);
  await expect(page.getByText('Un visiteur à table')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Regarder par là' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('grimoire.png') });
});

test('l’hôte absent trouve un mot dans le Grimoire', async ({ page }) => {
  await camp(50 * HOUR);
  await openVillage(page);
  await grimoire(page);
  await expect(
    page.getByText('Un visiteur s’est présenté dans votre village, mais vous n’étiez pas là.'),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Visiteurs' })).toBeHidden();
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

import { createDatabase } from '../../apps/api/src/database/connection';
import { resetE2eState } from '../../apps/api/src/database/reset-e2e';
import { DEVELOPMENT_IDS } from '../../apps/api/src/database/seed';
import { testDatabaseUrl } from '../../apps/api/src/database/test-environment';
import { openVillage, seededVillageState } from './world-interactions';

// A neighbour never met shows as smoke on the horizon (docs/SPEC-VISITEUR-2026-12-29.md): the player looks
// that way, then sends a cartographer without ever being told where it goes.
test.setTimeout(120_000);

const neighbour = { account: randomUUID(), village: randomUUID() },
  mine = { worldId: DEVELOPMENT_IDS.world, accountId: DEVELOPMENT_IDS.account };

async function withDatabase<T>(work: (db: ReturnType<typeof createDatabase>) => Promise<T>): Promise<T> {
  const db = createDatabase(testDatabaseUrl());
  try {
    return await work(db);
  } finally {
    await db.destroy();
  }
}

test.beforeEach(async () => {
  await resetE2eState();
  const { village } = await seededVillageState();
  await withDatabase(async (db) => {
    await db
      .insertInto('accounts')
      .values({ id: neighbour.account, email: `${neighbour.account}@test.local`, passwordHash: '!' })
      .execute();
    await db
      .insertInto('worldMemberships')
      .values({ worldId: mine.worldId, accountId: neighbour.account, playerName: 'Voisin' })
      .execute();
    await db
      .insertInto('villages')
      .values({
        id: neighbour.village,
        worldId: mine.worldId,
        ownerAccountId: neighbour.account,
        name: 'Village secret',
        anchorCellX: village.anchorCellX + 60,
        anchorCellY: village.anchorCellY + 1,
        economyActivatedAt: new Date(),
      })
      .execute();
    await db
      .insertInto('playerScience')
      .values({ ...mine, observationsSince: null, solarReport: null })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
    for (const level of [1, 2])
      await db
        .insertInto('sciencePrograms')
        .values({
          ...mine,
          code: `geography-${level}`,
          discipline: 'geography',
          level,
          workDoneMs: 0,
          paused: false,
          acquiredAt: new Date(),
          createdAt: new Date(),
          workerCap: 1,
        })
        .onConflict((conflict) =>
          conflict.columns(['worldId', 'accountId', 'code']).doUpdateSet({ acquiredAt: new Date() }),
        )
        .execute();
    await db
      .updateTable('populationCohorts')
      .set({ cartographer: true })
      .where('villageId', '=', DEVELOPMENT_IDS.village)
      .execute();
  });
});
test.afterEach(async () => {
  await withDatabase(async (db) => {
    await db.deleteFrom('expeditionSubmissions').where('villageId', '=', DEVELOPMENT_IDS.village).execute();
    await db.deleteFrom('scienceVisits').where('worldId', '=', mine.worldId).execute();
    await db
      .updateTable('populationCohorts')
      .set({ scienceActivityId: null, cartographer: false })
      .where('villageId', '=', DEVELOPMENT_IDS.village)
      .execute();
    await db.deleteFrom('scienceActivities').where('villageId', '=', DEVELOPMENT_IDS.village).execute();
    await db
      .deleteFrom('sciencePrograms')
      .where('accountId', '=', mine.accountId)
      .where('discipline', '=', 'geography')
      .execute();
    await db.deleteFrom('villages').where('id', '=', neighbour.village).execute();
    await db.deleteFrom('worldMemberships').where('accountId', '=', neighbour.account).execute();
    await db.deleteFrom('accounts').where('id', '=', neighbour.account).execute();
  });
  await resetE2eState();
});

test('une fumée se regarde, puis se suit', async ({ page }, info) => {
  const canvas = await openVillage(page),
    badge = page.getByRole('region', { name: 'Horizon' }).getByRole('button'),
    sheet = page.getByTestId('world-context-menu');
  await badge.click({ timeout: 20_000 });
  await expect(sheet).toContainText('Quelqu’un fait cuire quelque chose');
  await expect(sheet).not.toContainText('Village secret');
  await page.screenshot({ path: info.outputPath('fiche.png') });
  await sheet.getByRole('button', { name: 'Regarder par là' }).click();
  await expect
    .poll(() => canvas.evaluate((element) => (JSON.parse(element.dataset.camera ?? '[]') as number[])[1] ?? 0))
    .toBeGreaterThan(1.45);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('horizon.png') });
  // Said once; the Grimoire keeps it.
  await expect(badge).toBeHidden();
  await page.getByRole('button', { name: "Ouvrir le grimoire de l'Oracle" }).click();
  await sheet.getByRole('button', { name: 'Il y a de la fumée au loin' }).click();
  await sheet.getByRole('button', { name: 'Explorer la zone' }).click();
  await expect(page.getByText(/Cartographe parti · retour dans/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: "Ouvrir le grimoire de l'Oracle" }).click();
  await sheet.getByRole('button', { name: 'Il y a de la fumée au loin' }).click();
  await expect(sheet).toContainText('Un cartographe est en route');
  await expect(sheet.getByRole('button', { name: 'Explorer la zone' })).toBeHidden();
});

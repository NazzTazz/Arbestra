import { expect, test } from '@playwright/test';
import { createDatabase } from '../../apps/api/src/database/connection';
import { resetE2eState } from '../../apps/api/src/database/reset-e2e';
import { DEVELOPMENT_IDS as ids } from '../../apps/api/src/database/seed';
import { testDatabaseUrl } from '../../apps/api/src/database/test-environment';
import { openVillage } from './world-interactions';

test.beforeEach(async () => resetE2eState());
test.afterEach(async () => resetE2eState());

test('l’hôtel de ville s’améliore depuis sa fiche, montre ses travaux, puis ouvre le marché', async ({
  page,
  isMobile,
}, testInfo) => {
  test.skip(isMobile, 'Le parcours est le même au doigt.');
  test.setTimeout(300_000);
  const db = createDatabase(testDatabaseUrl()),
    errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const hall = () =>
    db
      .selectFrom('buildings')
      .select(['level', 'targetLevel', 'status'])
      .where('worldId', '=', ids.world)
      .where('id', '=', ids.townHall)
      .executeTakeFirstOrThrow();
  const stock = async () =>
    Object.fromEntries(
      (
        await db
          .selectFrom('villageResources')
          .select(['resourceCode', 'amount'])
          .where('worldId', '=', ids.world)
          .where('villageId', '=', ids.village)
          .where('resourceCode', 'in', ['timber', 'cut-stone'])
          .execute()
      ).map((r) => [r.resourceCode, Number(r.amount)]),
    );
  try {
    for (const [resourceCode, amount] of [
      ['timber', 500],
      ['cut-stone', 120],
    ] as const)
      await db
        .insertInto('villageResources')
        .values({ worldId: ids.world, villageId: ids.village, resourceCode, amount })
        .onConflict((c) => c.columns(['worldId', 'villageId', 'resourceCode']).doUpdateSet({ amount }))
        .execute();
    const canvas = await openVillage(page);
    await page.getByRole('button', { name: 'Vue libre', exact: true }).click();
    const market = page.getByRole('region', { name: 'Place de marché' });
    const openHall = async () => {
      await expect(canvas).toHaveAttribute('data-world-interaction-ready', 'true', { timeout: 40_000 });
      const point = await canvas.evaluate((el, id) => {
        const p = (JSON.parse(el.dataset.buildingScreens ?? '[]') as { id: string; x: number; y: number }[]).find(
            (p) => p.id === id,
          )!,
          r = el.getBoundingClientRect();
        return { x: r.x + r.width * p.x, y: r.y + r.height * p.y };
      }, ids.townHall);
      await page.mouse.click(point.x, point.y);
      await expect(market).toBeVisible({ timeout: 20_000 });
    };
    await openHall();
    await market.getByRole('button', { name: 'Améliorer l’hôtel de ville' }).click();

    // The e2e server builds in three seconds; the worker ends the works by itself.
    await expect(canvas).toHaveAttribute('data-under-construction-count', '1', { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('travaux.png') });
    expect(await stock()).toEqual({ timber: 0, 'cut-stone': 0 });
    await expect.poll(hall, { timeout: 30_000 }).toEqual({ level: 2, targetLevel: null, status: 'completed' });
    await expect(canvas).toHaveAttribute('data-under-construction-count', '0', { timeout: 30_000 });
    if (!(await market.isVisible())) await openHall();
    await expect(market.getByRole('button', { name: 'Consulter les offres' })).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('maison-commune.png') });
    expect(errors).toEqual([]);
  } finally {
    await db.destroy();
  }
});

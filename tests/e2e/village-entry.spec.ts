import { expect, test } from '@playwright/test';
import { showView } from './world-interactions';

// The other specs go straight to the village (playwright.config.ts).
test.use({ storageState: { cookies: [], origins: [] } });

test('l’entrée du village se joue une fois après le chargement, jamais au retour de Régions', async ({ page }) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const entry = { played: 0, flown: false };
    Object.assign(window, { villageEntry: entry });
    let shown = false;
    new MutationObserver(() => {
      const canvas = document.querySelector<HTMLElement>('[data-testid="village-canvas"]');
      if (canvas?.dataset.flyover || canvas?.dataset.viewMode === 'world') entry.flown = true;
      const now = !!document.querySelector('.village-arrival');
      if (now && !shown) entry.played++;
      shown = now;
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-flyover', 'data-view-mode'],
    });
  });
  await page.goto('/');
  await page.getByLabel('Adresse e-mail').fill('player@arbestra.local');
  await page.getByLabel('Mot de passe').fill('arbestra');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const href = await page.getByRole('link', { name: /Monde de l'Aube/ }).getAttribute('href');
  await page.goto(new URL(href!, page.url()).href);

  const canvas = page.getByTestId('village-canvas');
  const arrival = page.locator('.village-arrival');
  await expect(arrival).toBeVisible({ timeout: 90_000 });
  await expect(canvas).toHaveAttribute('data-initial-load', 'ready');
  await expect(arrival).toHaveCount(0, { timeout: 30_000 });
  await expect(canvas).toHaveAttribute('data-view-mode', 'village');

  await showView(canvas, 'region');
  await showView(canvas, 'village');
  await page.waitForTimeout(1500);
  await expect(canvas).toHaveAttribute('data-view-mode', 'village');
  expect(
    await page.evaluate(() => (window as unknown as { villageEntry: { played: number; flown: boolean } }).villageEntry),
  ).toEqual({ played: 1, flown: false });
  expect(errors).toEqual([]);
});

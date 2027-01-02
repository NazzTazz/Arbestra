import { expect, test } from '@playwright/test';
import { resetE2eState } from '../../apps/api/src/database/reset-e2e';
import { chooseMode, openVillage } from './world-interactions';

// The road accessories without a scrollbar: a chevron at each end of the row turns its pages.
test.setTimeout(150_000);
test.beforeEach(() => resetE2eState());

test('les accessoires défilent par deux chevrons, sans barre', async ({ page, isMobile }, info) => {
  await openVillage(page);
  await chooseMode(page, 'Constructions', isMobile);
  await page.getByRole('button', { name: 'Infrastructure', exact: true }).click();
  await page.getByRole('button', { name: 'Accessoires', exact: true }).click();
  const row = page.getByRole('region', { name: 'Infrastructure · Accessoires' }),
    track = row.locator('.showroom-track'),
    back = row.getByRole('button', { name: 'Fiches précédentes' }),
    on = row.getByRole('button', { name: 'Fiches suivantes' }),
    left = () => track.evaluate((element) => element.scrollLeft);

  for (const size of isMobile ? [page.viewportSize()!] : [1400, 900, 390].map((width) => ({ width, height: 844 }))) {
    await page.setViewportSize(size);
    await track.evaluate((element) => element.scrollTo({ left: 0, behavior: 'instant' }));
    // Headless browsers draw no scrollbar at all: the style says what the others do.
    expect(await track.evaluate((element) => getComputedStyle(element).scrollbarWidth)).toBe('none');

    // Start: the first card is there, whole, and the left chevron is idle.
    await expect(back).toBeDisabled();
    await expect(on).toBeEnabled();
    await expect(row.getByRole('button', { name: 'Brasero' })).toBeInViewport({ ratio: 0.99 });
    await page.screenshot({ path: info.outputPath(`debut-${size.width}.png`) });

    // Middle: one press turns one page, both chevrons answer, and the scene keeps the keyboard.
    await on.click();
    await expect.poll(left).toBeGreaterThan(0);
    await expect(back).toBeEnabled();
    await expect(on).toBeEnabled();
    await expect(on).not.toBeFocused();

    // End, by the keyboard: the chevron goes idle without losing its place.
    await on.focus();
    await expect(async () => {
      await page.keyboard.press('Enter');
      await expect(on).toBeDisabled({ timeout: 700 });
    }).toPass({ timeout: 20_000 });
    await expect(on).toBeFocused();
    await expect(back).toBeEnabled();
    await expect(row.getByRole('button', { name: 'Banc' })).toBeInViewport({ ratio: 0.9 });
    await page.screenshot({ path: info.outputPath(`fin-${size.width}.png`) });
  }

  // The wheel still scrolls the row, and the chevrons follow.
  if (isMobile) return;
  await track.hover();
  await page.mouse.wheel(-10_000, 0);
  await expect.poll(left).toBe(0);
  await expect(back).toBeDisabled();
});

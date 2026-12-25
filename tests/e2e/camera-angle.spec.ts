import { expect, test } from '@playwright/test';
import { openVillage } from './world-interactions';

test('le zoom rapproche la caméra du plan du sol', async ({ page }) => {
  const canvas = await openVillage(page);
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
  // Notches turned within one frame add little (Babylon bounds their momentum): keep turning until close,
  // whatever the frame rate.
  await expect
    .poll(
      async () => {
        await page.mouse.wheel(0, -1_000);
        return canvas.evaluate((element) => (JSON.parse(element.dataset.camera ?? '[]') as number[])[2] ?? Infinity);
      },
      { timeout: 20_000 },
    )
    .toBeLessThan(20);
  await expect
    .poll(() => canvas.evaluate((element) => (JSON.parse(element.dataset.cameraLimits ?? '[]') as number[])[1] ?? 0))
    .toBeGreaterThan(1.2);
  await page.screenshot({ path: 'test-results/camera-angle.png' });
});

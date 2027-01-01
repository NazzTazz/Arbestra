import { expect, test } from '@playwright/test';
import { resetE2eState } from '../../apps/api/src/database/reset-e2e';
import { openVillage, setAstronomy, showView } from './world-interactions';

// The compass of the two equators (#154): in the region view only, without a name until Astronomy 1.
test.setTimeout(150_000);
test.beforeEach(async () => {
  await resetE2eState();
  await setAstronomy(false);
});
test.afterEach(() => setAstronomy(false));

const GREAT_EQUATOR = 512;

test('la boussole suit la caméra et se retourne au grand équateur', async ({ page }, info) => {
  const canvas = await openVillage(page),
    compass = page.getByTestId('region-compass');
  await expect(compass).toBeHidden();
  const distance = () => canvas.evaluate((element) => (JSON.parse(element.dataset.camera ?? '[]') as number[])[2] ?? 0),
    near = await distance();
  await showView(canvas, 'region');
  await expect(compass).toBeVisible();
  await expect(compass).not.toContainText('équateur');
  await page.screenshot({ path: info.outputPath('arrivee.png') });

  // The page says where its camera is a little after it changes view: sent back too early, the distance
  // of the village would lead to the village again (#205).
  await expect.poll(distance).toBeGreaterThan(near);
  const radius = await distance();
  const look = (cellY: number, alpha: number) =>
    canvas.evaluate((element, detail) => element.dispatchEvent(new CustomEvent('terrain-camera', { detail })), {
      cellX: 1024,
      cellY,
      radius,
      beta: 0.3,
      alpha,
    });
  const dial = compass.locator('svg > g'),
    needle = compass.locator('.compass-needle');
  await look(GREAT_EQUATOR - 12, -Math.PI / 2);
  await expect(dial).toHaveAttribute('transform', /^rotate\(-?0\.0\)$/);
  await expect(needle).not.toHaveClass(/is-reversed/);
  await look(GREAT_EQUATOR + 12, -Math.PI / 2 + 0.7);
  await expect(dial).toHaveAttribute('transform', 'rotate(40.1)');
  await expect(needle).toHaveClass(/is-reversed/);
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath('retournee.png') });

  await showView(canvas, 'village');
  await expect(compass).toBeHidden();
});

test('Astronomie 1 donne leur nom aux deux équateurs', async ({ page }, info) => {
  await setAstronomy(true);
  const canvas = await openVillage(page),
    compass = page.getByTestId('region-compass');
  await showView(canvas, 'region');
  await expect(compass).toContainText('Grand équateur');
  await expect(compass).toContainText('Petit équateur');
  await expect(compass.locator('.compass-needle')).toBeVisible();
  await page.screenshot({ path: info.outputPath('nommee.png') });
});

test('les chevrons des bords font défiler la région, au survol comme au doigt', async ({ page }) => {
  const canvas = await openVillage(page),
    edge = page.getByRole('button', { name: 'Défiler vers la droite' }),
    place = () => canvas.evaluate((element) => (element.dataset.camera ?? '') + (element.dataset.viewTarget ?? ''));
  await expect(edge).toBeHidden();
  await showView(canvas, 'region');
  await edge.hover();
  const before = await place();
  await expect.poll(place).not.toBe(before);
  await page.mouse.move(640, 300);
  await page.waitForTimeout(500);
  const stopped = await place();
  await page.waitForTimeout(500);
  expect(await place()).toBe(stopped);

  const touch = { pointerType: 'touch', pointerId: 2, isPrimary: true, button: 0 };
  await edge.dispatchEvent('pointerdown', touch);
  await expect.poll(place).not.toBe(stopped);
  await edge.dispatchEvent('pointerup', touch);

  await showView(canvas, 'village');
  await expect(edge).toBeHidden();
});

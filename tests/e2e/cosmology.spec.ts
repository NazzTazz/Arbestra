import { expect, test } from '@playwright/test';
import { resetE2eState } from '../../apps/api/src/database/reset-e2e';
import { devOption, openVillage, regionNear, setAstronomy, showView } from './world-interactions';

test.afterEach(() => setAstronomy(false));

test.setTimeout(120_000);
test('cosmological pause, rotating torus picking and local return preserve navigation without commands', async ({
  page,
}, info) => {
  await resetE2eState();
  await setAstronomy(true);
  const errors: string[] = [],
    geography: string[] = [],
    commands: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.url().endsWith('/terrain/overview')) geography.push(r.url());
  });
  // Holds the scene's frames back on demand, as a busy machine does.
  await page.addInitScript(() => {
    const target = window as unknown as { holdFrames: boolean };
    const request = window.requestAnimationFrame.bind(window);
    target.holdFrames = false;
    window.requestAnimationFrame = (callback) =>
      request(function deliver(at): void {
        if (target.holdFrames) request(deliver);
        else callback(at);
      });
  });
  const holdFrames = (held: boolean) =>
    page.evaluate((value) => void ((window as unknown as { holdFrames: boolean }).holdFrames = value), held);
  const canvas = await openVillage(page);
  page.on('request', (r) => {
    // V2 reads (stream, catch-up) and the observation status are POSTs without effect.
    const read = /\/(sync\/(stream|read)|observation\/status)$/.test(r.url());
    if (r.method() === 'POST' && r.url().includes('/api/') && !read) commands.push(r.url());
  });
  await devOption(page, 'Laboratoire cosmologique');
  await expect(page.getByRole('region', { name: 'Laboratoire cosmologique' })).toBeVisible();
  await page.getByRole('button', { name: 'Pause cosmologique' }).click();
  const phase = async () =>
    JSON.parse((await canvas.getAttribute('data-cosmology')) ?? '{}') as {
      phase: number;
      torusPhase: number;
      sunPhase: number;
      rotationPeriodMs: number;
      paused: boolean;
    };
  // The slider follows the scene four times a second, and a key steps from the value it shows.
  const slider = page.getByLabel('Phase cosmologique');
  const pressOnSlider = async (key: 'Home' | 'PageUp' | 'PageDown') => {
    await expect
      .poll(async () => Number(await slider.inputValue()) * 2 * Math.PI - (await phase()).phase)
      .toBeCloseTo(0, 2);
    await slider.press(key);
  };
  await expect.poll(async () => (await phase()).paused).toBe(true);
  const frozen = (await phase()).phase;
  await page.waitForTimeout(1200);
  expect((await phase()).phase).toBe(frozen);
  await slider.focus();
  await pressOnSlider('Home');
  await expect.poll(async () => (await phase()).phase).toBe(0);
  await pressOnSlider('PageUp');
  await expect.poll(async () => (await phase()).phase).toBeGreaterThan(0);
  const chosenPhase = (await phase()).phase;
  expect((await phase()).torusPhase).toBeCloseTo(chosenPhase * 3);
  expect((await phase()).sunPhase).toBeCloseTo(chosenPhase * 2);
  // The slider keeps the value chosen until a late frame shows it: the next key steps from there.
  await pressOnSlider('PageUp');
  await expect.poll(async () => (await phase()).phase).toBeCloseTo(chosenPhase * 2);
  await holdFrames(true);
  await slider.press('PageUp');
  await page.waitForTimeout(700);
  expect(Number(await slider.inputValue())).toBeCloseTo(0.3);
  await slider.press('PageDown');
  await slider.press('PageDown');
  await holdFrames(false);
  await expect.poll(async () => (await phase()).phase).toBeCloseTo(chosenPhase);
  await page.getByLabel('Durée de rotation').fill('60');
  await expect.poll(async () => (await phase()).rotationPeriodMs).toBe(60_000);
  await expect(page.getByText('Tore : 60 s · Soleil : 90 s · Cycle combiné : 180 s')).toBeVisible();
  await page.getByLabel('Durée de rotation').fill('120');
  await expect.poll(async () => (await phase()).rotationPeriodMs).toBe(120_000);
  await showView(canvas, 'world');
  await expect(canvas).toHaveAttribute('data-view-mode', 'world', { timeout: 60_000 });
  await expect(canvas).toHaveAttribute('data-cloud-cover', '0');
  const cameraState = async () =>
    JSON.parse((await canvas.getAttribute('data-world-camera')) ?? '{}') as {
      sticky: boolean;
      screen: number[];
      position: number[];
      alpha: number;
      beta: number;
      radius: number;
    };
  const attached = await cameraState();
  expect(attached.sticky).toBe(true);
  expect(attached.screen[0]).toBeCloseTo(0.5, 3);
  expect(attached.screen[1]).toBeCloseTo(0.5, 3);
  expect(attached.radius).toBeGreaterThan(0);
  expect(attached.radius).toBeLessThan(2);
  await pressOnSlider('PageUp');
  await expect.poll(async () => (await cameraState()).position).not.toEqual(attached.position);
  const rotated = await cameraState();
  expect(rotated.screen[0]).toBeCloseTo(attached.screen[0]!, 3);
  expect(rotated.screen[1]).toBeCloseTo(attached.screen[1]!, 3);
  expect(rotated.alpha).toBeCloseTo(attached.alpha, 6);
  expect(rotated.beta).toBeCloseTo(attached.beta, 6);
  expect(rotated.radius).toBeCloseTo(attached.radius, 6);
  await pressOnSlider('PageDown');
  await expect.poll(async () => (await phase()).phase).toBeCloseTo(chosenPhase);
  const renderer = await canvas.evaluate((el) => {
    const gl = (el as HTMLCanvasElement).getContext('webgl2') ?? (el as HTMLCanvasElement).getContext('webgl');
    const extension = gl?.getExtension('WEBGL_debug_renderer_info');
    return extension ? String(gl!.getParameter(extension.UNMASKED_RENDERER_WEBGL)) : 'unavailable';
  });
  console.log(`Cosmology renderer (${info.project.name}): ${renderer}`);
  await page.screenshot({ path: `test-results/cosmology-debug-${info.project.name}.png` });
  await devOption(page, 'Laboratoire cosmologique', false);
  await page.getByRole('complementary', { name: 'Outils développeur' }).getByRole('button', { name: 'Fermer' }).click();
  const bounds = (await canvas.boundingBox())!;
  let chosen: string | null = null;
  for (const [x, y] of [
    [0.5, 0.4],
    [0.72, 0.68],
    [0.3, 0.55],
    [0.5, 0.72],
  ]) {
    await page.mouse.click(bounds.x + bounds.width * x, bounds.y + bounds.height * y);
    chosen = await canvas.getAttribute('data-world-pick');
    if (chosen && chosen !== 'none') break;
  }
  expect(chosen).toMatch(/^\d+,\d+$/);
  await canvas.press('+');
  // The region opens where the torus camera looks: near the picked cell, not
  // necessarily on it (the centre ray can meet the curved surface elsewhere).
  await expect.poll(() => regionNear(canvas, chosen!)).toBe(true);
  await showView(canvas, 'world');
  await expect(canvas).toHaveAttribute('data-view-mode', 'world');
  await expect(canvas).toHaveAttribute('data-cloud-cover', '0');
  await devOption(page, 'Laboratoire cosmologique');
  await page.getByRole('button', { name: 'Profil du huit' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `test-results/cosmology-profile-${info.project.name}.png` });
  await expect(page.getByRole('button', { name: 'Apercevoir le Chat' })).toHaveCount(0);
  await devOption(page, 'Laboratoire cosmologique', false);
  await page.getByRole('complementary', { name: 'Outils développeur' }).getByRole('button', { name: 'Fermer' }).click();
  await page.waitForTimeout(400);
  await expect.poll(async () => (await cameraState()).sticky).toBe(true);
  await page.screenshot({ path: `test-results/cosmology-sky-${info.project.name}.png` });
  await showView(canvas, 'village');
  await expect(canvas).toHaveAttribute('data-view-mode', 'village');
  expect((await phase()).paused).toBe(false);
  expect((await phase()).rotationPeriodMs).toBe(28_800_000);
  expect(geography).toHaveLength(1);
  expect(commands).toEqual([]);
  expect(errors).toEqual([]);
});

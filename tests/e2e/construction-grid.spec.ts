import { expect, test } from '@playwright/test';
import { resetE2eState } from '../../apps/api/src/database/reset-e2e';
import { chooseMode, openVillage } from './world-interactions';

test.setTimeout(60_000);
test.beforeEach(() => resetE2eState());

test('la grille Construire reste au-dessus du terrain texturé et se retire après annulation', async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  let expectedVertices = 0;
  let expectedAreaVertices = 0;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('BJS')) errors.push(message.text());
  });
  page.on('request', (request) => {
    if (/\/(?:color|default)\.(?:vertex|fragment)\.fx(?:\?|$)/.test(request.url())) {
      errors.push(`Missing bundled Babylon shader: ${request.url()}`);
    }
  });
  // Render-only elevated terrain fixture; eligibility remains the real server's.
  // V2 reads cells and terrain from the village presentation.
  await page.route('**/api/worlds/aube/villages/*/presentation/layers*', async (route) => {
    const response = await route.fetch();
    if (response.status() !== 200) return route.fulfill({ response });
    const layers = await response.json();
    // Count the edges of server-authorized cells, excluding occupied footprints
    // and terrain outside the derived construction radius. A later read omits
    // the layers the client already holds.
    if (layers.cells.data) {
      const buildable = layers.cells.data.filter((cell: { canBuild: boolean }) => cell.canBuild),
        edges = new Set<string>();
      for (const { cellX: x, cellY: y } of buildable) {
        edges.add(`h:${x}:${y}`);
        edges.add(`h:${x}:${y + 1}`);
        edges.add(`v:${x}:${y}`);
        edges.add(`v:${x + 1}:${y}`);
      }
      expectedVertices = edges.size * 2;
      expectedAreaVertices = buildable.length * 4;
    }
    if (layers.ground.data) layers.ground.data.elevations = layers.ground.data.elevations.map(() => 40);
    await route.fulfill({ response, json: layers });
  });
  const canvas = await openVillage(page);
  await expect
    .poll(() => canvas.evaluate((element) => JSON.parse(element.dataset.buildableGrid ?? '{}').construction))
    .toBe(false);
  await page.screenshot({ path: testInfo.outputPath('grid-normal.png') });
  await chooseMode(page, 'Constructions');
  await expect
    .poll(() => canvas.evaluate((element) => JSON.parse(element.dataset.buildableGrid ?? '{}').construction))
    .toBe(true);
  await expect
    .poll(() => canvas.evaluate((element) => JSON.parse(element.dataset.buildableGrid ?? '{}').ready))
    .toBe(true);
  await page.screenshot({ path: testInfo.outputPath('grid-construction.png') });
  const grid = await canvas.evaluate((element) => JSON.parse(element.dataset.buildableGrid!));
  expect(expectedVertices).toBeGreaterThan(0);
  expect(grid.vertices).toBe(expectedVertices);
  expect(grid.blending).toBe(true);
  expect(grid.minY).toBeGreaterThan(1);
  expect(grid.areaVertices).toBe(expectedAreaVertices);
  expect(grid.areaMinY).toBeGreaterThan(1);
  await chooseMode(page, 'Vue libre');
  await expect
    .poll(() => canvas.evaluate((element) => JSON.parse(element.dataset.buildableGrid ?? '{}').construction))
    .toBe(false);
  await expect
    .poll(() => canvas.evaluate((element) => JSON.parse(element.dataset.buildableGrid ?? '{}').areaVertices))
    .toBe(0);
  expect(errors).toEqual([]);
});

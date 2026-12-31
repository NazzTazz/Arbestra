import { expect, test } from '@playwright/test';
import { createDatabase } from '../../apps/api/src/database/connection';
import { DEVELOPMENT_IDS as ids } from '../../apps/api/src/database/seed';
import { testDatabaseUrl } from '../../apps/api/src/database/test-environment';
import type { Engine as BabylonEngine } from '@babylonjs/core/Engines/engine';
import { openVillage } from './world-interactions';

test('l’hôtel de ville niveau 2 affiche la maison commune et son horloge dans le village', async ({
  page,
  isMobile,
}, testInfo) => {
  test.skip(isMobile, 'Recette visuelle desktop.');
  test.setTimeout(300000);
  const db = createDatabase(testDatabaseUrl()),
    errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await db
      .updateTable('buildings')
      .set({ level: 2 })
      .where('worldId', '=', ids.world)
      .where('villageId', '=', ids.village)
      .where('id', '=', ids.townHall)
      .execute();
    const canvas = await openVillage(page);
    await page.getByRole('button', { name: 'Vue libre', exact: true }).click();
    const inspect = () =>
      page.evaluate(async () => {
        const module = '/node_modules/.vite/deps/@babylonjs_core_Engines_engine.js';
        const { Engine } = await import(module);
        const scene = (Engine.Instances as BabylonEngine[])
          .flatMap((e) => e.scenes)
          .find((s) => s.getMeshByName('common-house-clock-hand'));
        if (!scene) return null;
        const hands = scene.meshes.filter((m) => m.name === 'common-house-clock-hand');
        // The hands are live; the rest of the hall is baked, and loaded under the same building.
        let hall = hands[0]!.parent;
        while (hall && !(hall.metadata as { assetState?: string } | null)?.assetState) hall = hall.parent;
        if (!hall) return null;
        const body = hall.getChildMeshes().filter((m) => m.getTotalVertices() > 0 && !hands.includes(m as never));
        return {
          hands: hands.length,
          asset: (hall.metadata as { assetState?: string }).assetState,
          paintedRoof: body.some((m) => m.material?.name.includes('hall-painted-boards')),
          high: Math.max(...body.map((m) => m.getBoundingInfo().boundingBox.maximumWorld.y)) > 3,
          building: hall.name,
        };
      });
    await expect
      .poll(inspect, { timeout: 60000 })
      .toMatchObject({ hands: 2, asset: 'ready', paintedRoof: true, high: true });
    expect((await inspect())!.building).toMatch(/^(factory-|town-hall-)/);
    await page.screenshot({ path: testInfo.outputPath('hall-2-village.png') });
    await page.getByRole('button', { name: 'Exploitation', exact: true }).click();
    await expect(canvas).toHaveAttribute('data-world-interaction-ready', 'true', { timeout: 40000 });
    const point = await canvas.evaluate((el, id) => {
      const p = (JSON.parse(el.dataset.buildingScreens ?? '[]') as { id: string; x: number; y: number }[]).find(
          (p) => p.id === id,
        )!,
        r = el.getBoundingClientRect();
      return { x: r.x + r.width * p.x, y: r.y + r.height * p.y };
    }, ids.townHall);
    await page.mouse.click(point.x, point.y);
    await expect(page.getByRole('region', { name: 'Place de marché' })).toBeVisible({ timeout: 20000 });
    expect(errors).toEqual([]);
  } finally {
    await db.destroy();
  }
});

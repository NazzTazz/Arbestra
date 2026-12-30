import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { URL } from 'node:url';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import console from 'node:console';

// The market pictures, delivered with the game. After a change of recipe, run it again and
// bump RESOURCE_THUMBNAILS_VERSION (building-thumbnails.ts).
const codes = ['wood', 'timber', 'stone', 'cut-stone'];
const directory = new URL('../apps/world-web/public/thumbnails/', import.meta.url);
const browser = await chromium.launch({
  headless: true,
  args: process.platform === 'win32' ? ['--use-angle=d3d11'] : [],
});
try {
  const page = await browser.newPage();
  await page.route('**/__factory_bake__', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Thumbnail compiler</title>' }),
  );
  await page.goto(new URL('/__factory_bake__', process.env.FACTORY_BAKE_URL ?? 'http://localhost:5174/').href);
  for (const code of codes) {
    const png = await page.evaluate(async (code) => {
      const { renderBuildingThumbnail } = await import('/src/scene/building-thumbnail-renderer.ts');
      return renderBuildingThumbnail(`resource:${code}`, 1);
    }, code);
    const pixels = Buffer.from(png.split(',')[1], 'base64');
    await writeFile(new URL(`${code}.png`, directory), pixels);
    console.log(code, pixels.length);
  }
} finally {
  await browser.close();
}

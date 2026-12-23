import { chromium } from '@playwright/test';
import { mkdir, writeFile, readFile, readdir, unlink } from 'node:fs/promises';
import { URL } from 'node:url';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

// Asset compilation, not an E2E suite. Uses the real factory's canvas textures.
const distant = process.argv.includes('--lod');
// Only the animated construction assets; every other file is left alone.
const constructionOnly = process.argv.includes('--construction-only');
const selected = new Set(process.argv.slice(2).filter((arg) => !arg.startsWith('--')));
// These have one animated `chantier` asset a level, in place of `works` models.
const animated = new Set([
  'dwelling',
  'dwelling-logs',
  'dwelling-beams',
  'sawmill',
  'town-hall',
  'stonemason',
  'university',
]);
// Every village starts with this one: it is never built.
const given = (code, level) => code === 'town-hall' && level === 1;
const recipes = [
  ['university', 3],
  ['dwelling', 2],
  ['dwelling-logs', 2],
  ['dwelling-beams', 2],
  ['town-hall', 2],
  ['stonemason', 1],
  ['sawmill', 3],
];
for (const code of selected)
  if (!recipes.some(([recipe]) => recipe === code)) throw new Error(`Unknown building recipe: ${code}`);
const browser = await chromium.launch({
  headless: true,
  args: process.platform === 'win32' ? ['--use-angle=d3d11'] : [],
});
let manifest =
  selected.size || distant || constructionOnly
    ? JSON.parse(
        await readFile(new URL('../apps/world-web/src/scene/building-assets-manifest.json', import.meta.url), 'utf8'),
      )
    : {};
const directory = new URL('../apps/world-web/public/buildings/', import.meta.url);
await mkdir(directory, { recursive: true });
async function store(key, source) {
  const bytes = gzipSync(Buffer.from(source, 'base64'), { level: 9 });
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16),
    file = `${key}-${hash}.abmesh.gz`;
  await writeFile(new URL(file, directory), bytes);
  console.log(key, bytes.length);
  return { url: `/buildings/${file}`, bytes: bytes.length };
}
try {
  const page = await browser.newPage();
  await page.route('**/__factory_bake__', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Factory asset compiler</title>' }),
  );
  await page.goto(new URL('/__factory_bake__', process.env.FACTORY_BAKE_URL ?? 'http://localhost:5174/').href);
  for (const [code, levels] of recipes) {
    if (selected.size && !selected.has(code)) continue;
    if (constructionOnly && !animated.has(code)) continue;
    const phases = constructionOnly ? [] : animated.has(code) ? ['finished'] : ['finished', 'works'];
    for (let level = 1; level <= levels; level++) {
      for (const phase of phases)
        for (const variant of distant ? [1, 2] : [0, 1, 2]) {
          const source = await page.evaluate(
            async ({ code, level, phase, lod }) => {
              const { bakeBuilding } = await import('/src/scene/building-bake.ts');
              return bakeBuilding(code, level, phase, lod);
            },
            { code, level, phase, lod: variant },
          );
          const key = `${code}-${level}-${phase}${variant ? `-lod${variant}` : ''}`;
          manifest[key] = await store(key, source);
          // The market hall's headless thumbnail comes out blank (28 October);
          // the game keeps rendering that one itself.
          if (phase === 'finished' && !variant && !(code === 'town-hall' && level >= 2)) {
            const png = await page.evaluate(
              async ({ code, level }) => {
                const { renderBuildingThumbnail } = await import('/src/scene/building-thumbnail-renderer.ts');
                return renderBuildingThumbnail(code, level);
              },
              { code, level },
            );
            const pixels = Buffer.from(png.split(',')[1], 'base64');
            const image = `${code}-${level}-${createHash('sha256').update(pixels).digest('hex').slice(0, 16)}.png`;
            await writeFile(new URL(image, directory), pixels);
            manifest[key].thumbnail = `/buildings/${image}`;
          }
        }
      if (!animated.has(code)) continue;
      const works = `${code}-${level}-works`;
      delete manifest[`${works}-lod1`];
      delete manifest[`${works}-lod2`];
      if (given(code, level)) delete manifest[works];
      // Construction assets have no distant variant.
      if (distant || given(code, level)) continue;
      const key = `${code}-${level}-chantier`;
      const source = await page.evaluate(
        async ({ code, level }) => {
          const { bakeConstruction } = await import('/src/scene/construction-bake.ts');
          return bakeConstruction(code, level);
        },
        { code, level },
      );
      const entry = await store(key, source);
      // It takes the manifest place of the former works model.
      if (manifest[works])
        manifest = Object.fromEntries(
          Object.entries(manifest).map(([name, asset]) => (name === works ? [key, entry] : [name, asset])),
        );
      else manifest[key] = entry;
    }
  }
  await writeFile(
    new URL('../apps/world-web/src/scene/building-assets-manifest.json', import.meta.url),
    JSON.stringify(manifest, null, 2) + '\n',
  );
  const used = new Set(
    Object.values(manifest).flatMap((asset) =>
      [asset.url, asset.thumbnail].filter(Boolean).map((url) => url.split('/').at(-1)),
    ),
  );
  for (const file of await readdir(directory))
    if (
      /^(university|dwelling(?:-logs|-beams)?|town-hall|stonemason|sawmill)-[1-3]-(?:(?:finished|works)-(?:lod[12]-)?|chantier-)?[a-f0-9]{16}\.(?:(?:babylon|abmesh)\.gz|png)$/.test(
        file,
      ) &&
      !used.has(file)
    )
      await unlink(new URL(file, directory));
} finally {
  await browser.close();
}

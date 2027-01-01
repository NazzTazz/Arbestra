import manifest from './building-assets-manifest.json';
const baked: Record<string, { url: string; thumbnail?: string }> = manifest;
import { BuildingThumbnailCache } from './building-thumbnail-cache';

// Bump whenever presentation recipes, materials/textures, camera or resolution change.
// This includes the factories used by buildPresentation and public/tiles/garden-4.png.
const THUMBNAIL_REVISION = 'factory-10-demolish-house-png-384x240';
const workerThumbnail = (code: string) =>
  /^workers:[1-3]$/.test(code) ? `/thumbnails/workers-${code.slice(-1)}.png?v=1` : undefined;
// Captured with the market recipe, camera and materials (scripts/bake-resource-thumbnails.mjs).
// A resource must not wait for a new Babylon engine on its first appearance.
const RESOURCE_THUMBNAILS_VERSION = 1;
const resourceThumbnail = (code: string) => {
  const name = /^resource:(carrot|wood|timber|stone|cut-stone)$/.exec(code)?.[1];
  return name && `/thumbnails/${name}.png?v=${RESOURCE_THUMBNAILS_VERSION}`;
};

// Keep this module free of Babylon imports: a persistent hit needs only the pixels.
const cache = new BuildingThumbnailCache(THUMBNAIL_REVISION, async (code, level) => {
  const { renderBuildingThumbnail } = await import('./building-thumbnail-renderer');
  return renderBuildingThumbnail(code, level);
});

const ACCESSORIES =
  /^infra:(bush-cube|bush-quarter|bush-round|planter-low|planter-low-quarter|planter-high|planter-high-quarter|bench|fountain|well|oracle_statue)$/;
const accessoryThumbnail = (code: string) => {
  const name = ACCESSORIES.exec(code)?.[1];
  return name && `/thumbnails/${name}.png?v=${name === 'fountain' || name === 'well' ? 2 : 1}`;
};

export function peekBuildingThumbnail(code: string, level = 1): string | undefined {
  return (
    workerThumbnail(code) ??
    resourceThumbnail(code) ??
    accessoryThumbnail(code) ??
    baked[`${code}-${level}-finished`]?.thumbnail ??
    cache.peek(code, level)
  );
}

export function buildingThumbnail(code: string, level = 1): Promise<string> {
  const thumbnail =
    workerThumbnail(code) ??
    resourceThumbnail(code) ??
    accessoryThumbnail(code) ??
    baked[`${code}-${level}-finished`]?.thumbnail;
  return thumbnail ? Promise.resolve(thumbnail) : cache.get(code, level);
}

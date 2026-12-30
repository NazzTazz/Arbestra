import { existsSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { buildingThumbnail, peekBuildingThumbnail } from './building-thumbnails';

const { render } = vi.hoisted(() => ({
  render: vi.fn(() => {
    throw Error('A market resource must not start a 3D renderer');
  }),
}));
vi.mock('./building-thumbnail-renderer', () => ({ renderBuildingThumbnail: render }));

it.each(['carrot', 'wood', 'timber', 'stone', 'cut-stone'])('shows %s at once, without a 3D render', async (code) => {
  const url = `/thumbnails/${code}.png?v=1`;
  expect(existsSync(new URL(`../../public/thumbnails/${code}.png`, import.meta.url))).toBe(true);
  expect(peekBuildingThumbnail(`resource:${code}`)).toBe(url);
  await expect(buildingThumbnail(`resource:${code}`)).resolves.toBe(url);
  expect(render).not.toHaveBeenCalled();
});

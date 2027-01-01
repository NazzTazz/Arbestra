import { plazaFloor, plazaTints, type PlazaRecipe } from '@arbestra/contracts';
import { existsSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { peekBuildingThumbnail } from '../scene/building-thumbnails';
import { PlazaPalette, PlazaPlan, type PlazaMode } from './PlazaPalette';

const square: PlazaRecipe = {
  size: 2,
  floor: plazaFloor(2, 'stone-1'),
  tints: plazaTints(2).fill('brick', 0, 1),
  anchors: [{ column: 7, row: 0, span: 1, element: { kind: 'bush-cube', quarterTurns: 0 } }],
};
const nothing = () => {};
const show = (mode: PlazaMode, canUndo = false) =>
  renderToStaticMarkup(
    createElement(PlazaPalette, {
      mode,
      tool: { kind: 'tint', tint: 'moss' },
      view: { night: true, routes: false, anchors: false },
      models: [{ name: 'Placette', recipe: square }],
      status: 'Glissez pour peindre',
      closed: false,
      canUndo,
      swatch: (surface, tint) => `${surface}/${tint}`,
      onMode: nothing,
      onTool: nothing,
      onView: nothing,
      onModel: nothing,
      onUndo: nothing,
    }),
  );

it('keeps the tints beside the floors, the tabs for what stands, and the plans apart', () => {
  const floor = show('floor');
  expect(floor).toContain('Herbe');
  expect(floor.match(/stone-1\/\w+/g)).toHaveLength(8);
  expect(floor).not.toContain('Végétation');
  const elements = show('elements');
  for (const part of ['Végétation', 'Mobilier', 'Haie arrondie', 'Détruire']) expect(elements).toContain(part);
  expect(elements).not.toContain('Petite Pierre');
  expect(show('models')).toContain('Placette');
});

it('offers to undo only what was done', () => {
  expect(show('floor')).toMatch(/disabled=""[^>]*>Annuler/);
  expect(show('floor', true)).not.toMatch(/disabled=""[^>]*>Annuler/);
});

it('shows a square from above, its first row at the bottom', () => {
  const plan = renderToStaticMarkup(createElement(PlazaPlan, { recipe: square, swatch: (_, tint) => tint }));
  expect(plan).toMatch(/<rect x="0" y="7"[^>]*fill="brick"/);
  expect(plan).toMatch(/class="is-green" x="7.08" y="7.08"/);
});

it.each(['fountain', 'well'])('has a picture of the %s', (kind) => {
  const url = peekBuildingThumbnail(`infra:${kind}`)!;
  expect(existsSync(new URL(`../../public${url.split('?')[0]}`, import.meta.url))).toBe(true);
});

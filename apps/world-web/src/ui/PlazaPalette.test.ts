import { plazaFloor, plazaTints, PLAZA_SIZES, type PlazaRecipe } from '@arbestra/contracts';
import { existsSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { peekBuildingThumbnail } from '../scene/building-thumbnails';
import { PlazaPalette, PlazaPlan, type PlazaMode } from './PlazaPalette';

const long = PLAZA_SIZES.at(-1)!;
const square: PlazaRecipe = {
  size: long,
  floor: plazaFloor(long, 'stone-1'),
  tints: plazaTints(long).fill('brick', 0, 1),
  anchors: [{ column: 35, row: 0, span: 1, element: { kind: 'bush-cube', quarterTurns: 0 } }],
};
const nothing = () => {};
const show = (mode: PlazaMode, canUndo = false) =>
  renderToStaticMarkup(
    createElement(PlazaPalette, {
      mode,
      tool: { kind: 'tint', tint: 'moss' },
      view: { night: true, routes: false, anchors: false },
      models: (size) => [{ name: `Vide ${size.width}`, recipe: square }],
      recipe: square,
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
  for (const part of ['Végétation', 'Mobilier', 'Haie arrondie', 'Détruire', 'Arrivées'])
    expect(elements).toContain(part);
  expect(floor).not.toContain('Arrivées');
  expect(elements).not.toContain('Petite Pierre');
  const models = show('models');
  // Its own size first; every one is offered, the short side first.
  expect(models).toContain('Vide 9');
  expect(models).toMatch(/aria-pressed="true">5 × 9</);
  expect(models.match(/>\d × \d</g)).toEqual([
    '>3 × 3<',
    '>3 × 5<',
    '>3 × 7<',
    '>3 × 9<',
    '>5 × 5<',
    '>5 × 7<',
    '>5 × 9<',
  ]);
});

it('keeps the bill of the square on screen, whatever the page', () => {
  for (const mode of ['floor', 'elements', 'models'] as const) {
    const bill = show(mode).match(/aria-label="Facture">.*?<\/section>/)![0];
    // 45 paved cells at 4 stones, and one hedge.
    expect(bill).toContain('<span>Sol</span>');
    expect(bill).toMatch(/Haie<small> × 1</);
    expect(bill.match(/180/g)).toHaveLength(2);
  }
});

it('offers to undo only what was done', () => {
  expect(show('floor')).toMatch(/disabled=""[^>]*>Annuler/);
  expect(show('floor', true)).not.toMatch(/disabled=""[^>]*>Annuler/);
});

it('shows a square from above, its first row at the bottom', () => {
  const plan = renderToStaticMarkup(createElement(PlazaPlan, { recipe: square, swatch: (_, tint) => tint }));
  expect(plan).toMatch(/<rect x="0" y="19"[^>]*fill="brick"/);
  expect(plan).toMatch(/class="is-green" x="35.08" y="19.08"/);
});

it.each(['fountain', 'well', 'oracle_statue'])('has a picture of the %s', (kind) => {
  const url = peekBuildingThumbnail(`infra:${kind}`)!;
  expect(existsSync(new URL(`../../public${url.split('?')[0]}`, import.meta.url))).toBe(true);
});

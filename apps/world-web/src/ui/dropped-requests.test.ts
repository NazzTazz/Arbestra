import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { WoodDroppedRequest } from '@arbestra/contracts';
import { OracleJournal } from './OracleJournal';
import { droppedRequestPages, grownTale, rottedTale } from './dropped-requests';

// Local hours: the days are those of the player.
const at = (day: number, hour: number) => new Date(2027, 0, day, hour).toISOString();
let ids = 0;
const request = (over: Partial<WoodDroppedRequest> = {}): WoodDroppedRequest => ({
  id: `request-${ids++}`,
  featureId: 'grove',
  cellX: 12,
  cellY: 7,
  treeIndices: [3],
  gesture: 'clear',
  reason: 'grown',
  droppedAt: at(3, 9),
  ...over,
});

it('writes one page per grove, reason and day, each tree counted once', () => {
  const pages = droppedRequestPages([
    request({ droppedAt: at(3, 18), treeIndices: [3, 5] }),
    request({ droppedAt: at(3, 9), treeIndices: [3, 4] }),
    request({ droppedAt: at(4, 1) }),
    request({ gesture: 'cut', reason: 'rotted' }),
    request({ featureId: 'other', cellX: 40 }),
  ]);
  expect(pages.map((page) => [page.description, page.at, page.place?.cellX])).toEqual([
    [grownTale(3), at(3, 18), 12],
    [grownTale(1), at(4, 1), 12],
    [rottedTale(1), at(3, 9), 12],
    [grownTale(1), at(3, 9), 40],
  ]);
  expect(new Set(pages.map((page) => page.id)).size).toBe(4);
  expect(droppedRequestPages([])).toEqual([]);
});

it('counts the trees as one would say it', () => {
  expect(grownTale(1)).toContain('un arbre a grandi');
  expect(grownTale(3)).toContain('3 arbres ont grandi');
  expect(rottedTale(1)).toContain('un tronc à finir de couper');
  expect(rottedTale(2)).toContain('2 troncs à finir de couper');
});

it('puts them in the Grimoire among the others, with the way to the place', () => {
  const journal = (onPlace?: () => void) =>
    renderToStaticMarkup(
      createElement(OracleJournal, {
        accomplishments: [
          { code: 'first-harvest', completedAt: at(2, 9) },
          { code: 'first-woodcut', completedAt: at(5, 9) },
        ],
        dropped: [request()],
        onPlace,
      }),
    );
  const html = journal(() => {});
  const order = ['La première coupe', 'La forêt a gagné la course', 'Première récolte'].map((t) => html.indexOf(t));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order).not.toContain(-1);
  expect(html.match(/Voir l’endroit/g)).toHaveLength(1);
  // From the region or the world, there is nothing to show.
  expect(journal()).not.toContain('Voir l’endroit');
});

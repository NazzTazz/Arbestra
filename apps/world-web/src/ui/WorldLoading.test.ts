import { createElement } from 'react';
import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { loadingBar } from '../scene/loading-bar';
import { LOADING_BAR } from '../scene/initial-village-load';
import { WorldLoading } from './WorldLoading';

it('says the connection is impossible, what the game does about it, and offers a retry', () => {
  const lost = renderToStaticMarkup(
    createElement(WorldLoading, {
      worldName: 'Aube',
      error: 'Connexion au village impossible.',
      detail: 'Nouvelle tentative automatique en cours.',
      onRetry: () => {},
      lobbyUrl: 'http://lobby',
    }),
  );
  expect(lost).toContain('Connexion au village impossible.');
  expect(lost).toContain('Nouvelle tentative automatique en cours.');
  expect(lost).toContain('Réessayer');
  expect(lost).toContain('Retour aux mondes');
  // A problem never shows the loading bar.
  expect(lost).not.toContain('world-loading-bar');
});

it('shows a detail only next to a problem', () => {
  const loading = renderToStaticMarkup(
    createElement(WorldLoading, { worldName: 'Aube', detail: 'Ne doit pas apparaître.' }),
  );
  expect(loading).not.toContain('Ne doit pas apparaître.');
  expect(loading).toContain('world-loading-bar');
});

it('shows the progress the scene reports, else where the page stands, as the page itself did', () => {
  const bar = (props: Partial<Parameters<typeof WorldLoading>[0]>) =>
    /aria-valuenow="(\d+)".*?scaleX\(([\d.]+)\)/s
      .exec(renderToStaticMarkup(createElement(WorldLoading, props)))!
      .slice(1);
  expect(bar({ fraction: LOADING_BAR.village })).toEqual(['12', '0.12']);
  loadingBar.set(0.48);
  expect(
    bar({
      fraction: LOADING_BAR.scene,
      progress: { phase: 'terrain', completed: 20, total: 40, error: null, fraction: 0.48 },
    }),
  ).toEqual(['48', '0.48']);
  const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  expect(page).toContain(`scaleX(${LOADING_BAR.page})`);
});

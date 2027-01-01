import { createElement } from 'react';
import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { OutdatedBanner, OutdatedScreen } from './OutdatedPage';

const MESSAGE = 'Une nouvelle version d’Arbestra est disponible. Rechargez la page.';

it('offers the reload in a banner over the village, and on the whole screen when nothing could be loaded', () => {
  const banner = renderToStaticMarkup(createElement(OutdatedBanner));
  expect(banner).toContain('role="status"');
  expect(banner).toContain(MESSAGE);
  expect(banner).toMatch(/<button[^>]*>Recharger<\/button>/);
  const screen = renderToStaticMarkup(createElement(OutdatedScreen, { worldName: 'Aube', lobbyUrl: 'http://lobby' }));
  expect(screen).toContain(MESSAGE);
  expect(screen).toMatch(/<button[^>]*>Recharger<\/button>/);
  expect(screen).not.toContain('Réessayer');
  expect(screen).not.toContain('world-loading-bar');
});

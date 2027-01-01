import { expect, test, type Page, type Route } from '@playwright/test';
import { waitForVillage } from './world-interactions';

// The first read of the village goes through V2 alone (lot I.2). Its three
// failures read differently: an expired session goes straight to the login
// screen, a missing village stops with the server's refusal, and a server that
// stays unavailable ends on the "connection impossible" screen, which retries
// by itself and on the player's request.
const BOOTSTRAP = '**/api/worlds/aube/village/bootstrap*';

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Adresse e-mail').fill('player@arbestra.local');
  await page.getByLabel('Mot de passe').fill('arbestra');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('link', { name: /Monde de l'Aube/ })).toBeVisible();
}

/** The API calls the page makes, as "METHOD /path". */
function recordApi(page: Page) {
  const calls: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) calls.push(`${request.method()} ${url.pathname}`);
  });
  return {
    bootstraps: () => calls.filter((call) => call === 'GET /api/worlds/aube/village/bootstrap').length,
    /** The legacy snapshot read and the legacy stream: neither is ever used. */
    legacy: () => calls.filter((call) => /^GET \/api\/worlds\/aube\/village$|\/events$/.test(call)),
  };
}

test('une session expirée mène directement à l’écran de connexion, sans reprise ni lecture historique', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Parcours d’écran identique sur mobile.');
  await signIn(page);
  const api = recordApi(page);
  await page.route(BOOTSTRAP, (route) =>
    route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'Authentification requise.' } }),
  );
  await page.goto('http://localhost:5274/?world=aube');
  await expect(page.getByText('Connectez-vous pour entrer dans ce monde.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Connexion au village impossible.')).toHaveCount(0);
  expect(api.bootstraps()).toBe(1);
  expect(api.legacy()).toEqual([]);
});

test('un monde sans village s’arrête sur le refus du serveur, sans les 30 reprises', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Parcours d’écran identique sur mobile.');
  await signIn(page);
  const api = recordApi(page);
  await page.route(BOOTSTRAP, (route) =>
    route.fulfill({
      status: 404,
      json: { code: 'VILLAGE_NOT_FOUND', message: 'Village introuvable dans ce monde.' },
    }),
  );
  await page.goto('http://localhost:5274/?world=aube');
  await expect(page.getByText('Village introuvable dans ce monde.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  await expect(page.getByText('Connexion au village impossible.')).toHaveCount(0);
  // Whatever the delay of a retry would be, none is pending: let it pass.
  await page.waitForTimeout(3_000);
  expect(api.bootstraps()).toBe(1);
  expect(api.legacy()).toEqual([]);
});

test('un serveur indisponible finit sur l’écran de connexion, qui réessaie seul puis à la demande du joueur', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Parcours d’écran identique sur mobile.');
  test.setTimeout(240_000);
  await signIn(page);
  const api = recordApi(page);
  let attempts = 0;
  await page.route(BOOTSTRAP, (route) => {
    attempts++;
    return route.fulfill({
      status: 503,
      headers: { 'retry-after': '0' },
      json: { code: 'INTERNAL_ERROR', message: 'Indisponible.' },
    });
  });
  // The back-off (1, 2, 5, 10, 20 then 30 s, 7 attempts) runs on the page's own clock.
  await page.clock.install();
  await page.goto('http://localhost:5274/?world=aube');
  const screen = page.getByText('Connexion au village impossible.');
  await expect.poll(() => attempts, { timeout: 30_000 }).toBe(1);
  // Each failed attempt waits its step: jump over it. A jump made before the page has read the failure
  // finds no timer yet, so jump again while the attempt does not come.
  const nextAttempt = (expected: number) =>
    expect
      .poll(
        async () => {
          if (attempts < expected) await page.clock.fastForward(31_000);
          return attempts;
        },
        { timeout: 15_000, intervals: [1_000] },
      )
      .toBe(expected);
  for (let attempt = 2; attempt <= 7; attempt++) await nextAttempt(attempt);
  await expect(screen).toBeVisible();
  expect(attempts).toBe(7);
  await expect(page.getByText('Nouvelle tentative automatique en cours.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  // The screen tries again by itself at the capped cadence...
  await nextAttempt(8);
  await expect(screen).toBeVisible();
  // ...and at once when the player asks.
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect.poll(() => attempts, { timeout: 15_000 }).toBe(9);
  await expect(screen).toBeVisible();
  // The server is back: the next attempt opens the village.
  await page.unroute(BOOTSTRAP);
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await waitForVillage(page);
  await expect(screen).toHaveCount(0);
  expect(api.legacy()).toEqual([]);
});

// A deployment while the tab is open (#189): every snapshot now carries a component this page does not know.
test('un serveur plus récent que l’onglet propose de recharger, sans redemander le village en boucle', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await signIn(page);
  let deployed = false,
    asked = 0;
  const later = async (route: Route) => {
    if (!deployed) return route.continue();
    asked++;
    const response = await route.fetch();
    const body = await response.json();
    body.groups[0].changes.push({ component: 'addedByALaterDeployment', upsert: [], remove: [] });
    return route.fulfill({ response, json: body });
  };
  await page.route('**/villages/*/bootstrap*', later);
  await page.route('**/sync/read', later);
  await page.route(BOOTSTRAP, later);
  let cut = () => {};
  const ended = new Promise<void>((resolve) => (cut = resolve));
  await page.route('**/sync/stream', async (route) => {
    await ended;
    asked++;
    await route.fulfill({ contentType: 'text/event-stream', body: 'event: reset\ndata: {}\n\n' }).catch(() => {});
  });
  await page.goto('http://localhost:5274/?world=aube');
  await waitForVillage(page);
  const message = page.getByText('Une nouvelle version d’Arbestra est disponible. Rechargez la page.');
  await expect(message).toHaveCount(0);
  deployed = true;
  cut();
  await expect(message).toBeVisible({ timeout: 15_000 });
  const settled = asked;
  await page.waitForTimeout(7_000);
  expect(asked).toBe(settled);
  // The village stays usable under the banner.
  await expect(page.locator('main.game-shell')).not.toHaveAttribute('inert');
  await page.screenshot({ path: testInfo.outputPath('onglet-perime.png') });
  // Still the older page after the reload: the whole screen says so, after one read.
  asked = 0;
  await page.getByRole('button', { name: 'Recharger' }).click();
  await expect(page.locator('.world-loading')).toContainText('Une nouvelle version d’Arbestra est disponible.', {
    timeout: 15_000,
  });
  await expect(page.getByText('Connexion au village impossible.')).toHaveCount(0);
  await page.waitForTimeout(3_000);
  expect(asked).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('chargement-perime.png') });
});

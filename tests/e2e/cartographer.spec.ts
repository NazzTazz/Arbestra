import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

import { createDatabase } from '../../apps/api/src/database/connection';
import { resetE2eState } from '../../apps/api/src/database/reset-e2e';
import { DEVELOPMENT_IDS } from '../../apps/api/src/database/seed';
import { testDatabaseUrl } from '../../apps/api/src/database/test-environment';
import { chooseMode, openVillage } from './world-interactions';

// From an unknown resource to a usable one without leaving its sheet (ticket #63): touch it, send the
// cartographer, see them leave, then come back.
test.setTimeout(240_000);

// 40 cells east of the village: beyond the lands it knows (32 cells around it).
const cell = { cellX: 1063, cellY: 517 };
const scope = { worldId: DEVELOPMENT_IDS.world, accountId: DEVELOPMENT_IDS.account };
let featureId = '';

async function withDatabase<T>(work: (db: ReturnType<typeof createDatabase>) => Promise<T>): Promise<T> {
  const db = createDatabase(testDatabaseUrl());
  try {
    return await work(db);
  } finally {
    await db.destroy();
  }
}

/** Geography 2, one cartographer among the 15 inhabitants, and a stone deposit in unknown lands. */
async function prepare() {
  await resetE2eState();
  await withDatabase((db) =>
    db.transaction().execute(async (tx) => {
      const occupied = await tx
        .selectFrom('worldCellOccupancies')
        .select('featureId')
        .where('worldId', '=', scope.worldId)
        .where('cellX', '=', cell.cellX)
        .where('cellY', '=', cell.cellY)
        .executeTakeFirst();
      expect(occupied).toBeUndefined();
      featureId = randomUUID();
      const now = new Date();
      await tx
        .insertInto('worldFeatures')
        .values({
          id: featureId,
          worldId: scope.worldId,
          featureTypeCode: 'stone_outcrop',
          state: 'available',
          variantSeed: 42,
        })
        .execute();
      await tx
        .insertInto('worldCellOccupancies')
        .values({
          worldId: scope.worldId,
          ...cell,
          featureId,
          buildingId: null,
          pendingExpansionId: null,
          role: 'body',
        })
        .execute();
      await tx
        .insertInto('stoneDeposits')
        .values({
          worldId: scope.worldId,
          featureId,
          ...cell,
          initialAmount: 1000,
          remainingAmount: 1000,
          reservedAmount: 0,
          revision: 1,
          updatedAt: now,
        })
        .execute();
      await tx
        .insertInto('playerScience')
        .values({ ...scope, observationsSince: null, solarReport: null })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
      await tx
        .insertInto('sciencePrograms')
        .values(
          [1, 2].map((level) => ({
            ...scope,
            code: `geography-${level}`,
            discipline: 'geography' as const,
            level,
            workDoneMs: 0,
            paused: false,
            acquiredAt: now,
            createdAt: now,
            workerCap: 1,
          })),
        )
        .execute();
      const inhabitants = await tx
        .selectFrom('populationCohorts')
        .selectAll()
        .where('worldId', '=', scope.worldId)
        .where('villageId', '=', DEVELOPMENT_IDS.village)
        .where('activity', '=', 'idle')
        .where('memberCount', '>', 1)
        .executeTakeFirstOrThrow();
      await tx
        .updateTable('populationCohorts')
        .set({ memberCount: inhabitants.memberCount - 1 })
        .where('id', '=', inhabitants.id)
        .execute();
      await tx
        .insertInto('populationCohorts')
        .values({ ...inhabitants, id: randomUUID(), memberCount: 1, cartographer: true })
        .execute();
    }),
  );
}

/** The mission lasts more than two minutes: its return is brought forward to a few seconds from now. */
async function hastenReturn() {
  await withDatabase((db) =>
    db.transaction().execute(async (tx) => {
      const back = new Date(Date.now() + 4_000);
      const mission = await tx
        .updateTable('scienceActivities')
        .set({ completesAt: back })
        .where('worldId', '=', scope.worldId)
        .where('villageId', '=', DEVELOPMENT_IDS.village)
        .where('kind', '=', 'exploration')
        .where('status', '=', 'in-progress')
        .returning('id')
        .executeTakeFirstOrThrow();
      await tx
        .updateTable('scheduledTasks')
        .set({ dueAt: back, availableAt: back })
        .where('worldId', '=', scope.worldId)
        .where('subjectId', '=', mission.id)
        .where('completedAt', 'is', null)
        .execute();
    }),
  );
}

test.afterEach(async () => {
  await resetE2eState();
  if (!featureId) return;
  await withDatabase((db) =>
    db.transaction().execute(async (tx) => {
      await tx
        .deleteFrom('sciencePrograms')
        .where('worldId', '=', scope.worldId)
        .where('accountId', '=', scope.accountId)
        .where('discipline', '=', 'geography')
        .execute();
      for (const table of ['worldCellOccupancies', 'stoneDeposits'] as const)
        await tx.deleteFrom(table).where('worldId', '=', scope.worldId).where('featureId', '=', featureId).execute();
      await tx.deleteFrom('worldFeatures').where('worldId', '=', scope.worldId).where('id', '=', featureId).execute();
    }),
  );
});

/** Opens the sheet of the deposit as a player does: one press on its place. */
async function openSheet(page: Page, isMobile: boolean) {
  const canvas = await openVillage(page);
  await chooseMode(page, 'Exploitation', isMobile);
  // The camera takes no order while it still lands on the village.
  await expect(canvas).toHaveAttribute('data-world-interaction-ready', 'true', { timeout: 40_000 });
  await page
    .getByRole('region', { name: 'Récolte', exact: true })
    .getByRole('button', { name: 'Pierre brute', exact: true })
    .click();
  // Choosing the tool moves the camera to the nearest known stone: ask again until it is over ours.
  await expect
    .poll(
      async () => {
        const [x, y] = ((await canvas.getAttribute('data-view-target')) ?? '').split(',').map(Number);
        if (Math.abs(x! - cell.cellX) <= 2 && Math.abs(y! - cell.cellY) <= 2) return 'there';
        await canvas.evaluate(
          (element, target) =>
            (element as unknown as { arbestraFocusCell: (c: typeof target) => void }).arbestraFocusCell(target),
          cell,
        );
        return `${x},${y}`;
      },
      { timeout: 40_000, intervals: [2_000] },
    )
    .toBe('there');
  // The cell, not the rock: this older world draws no deposit in unknown lands (an RC1 world does).
  const onScreen = () =>
    canvas.evaluate(
      (element, target) =>
        (
          element as unknown as { arbestraProjectCell: (c: typeof target) => { x: number; y: number } | null }
        ).arbestraProjectCell(target),
      cell,
    );
  const settled = async () => {
    let previous = '';
    for (let i = 0; i < 120; i++) {
      const point = await onScreen(),
        key = point ? `${Math.round(point.x)}:${Math.round(point.y)}` : '';
      if (point && key === previous) return point;
      previous = key;
      await page.waitForTimeout(500);
    }
    throw new Error(
      `the cell never settled on screen: camera at ${await canvas.getAttribute('data-view-target')}, streaming ${await canvas.getAttribute('data-terrain-streaming')}`,
    );
  };
  await settled();
  if (isMobile) {
    // Above the worksite card, which covers the middle of a phone's screen.
    await page.mouse.move(60, 400);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(60, 130, { steps: 12 });
    await page.mouse.up({ button: 'right' });
  }
  const point = await settled();
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-testid'), point)).toBe(
    'village-canvas',
  );
  if (isMobile) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);

  const sheet = page.locator('.building-details');
  await expect(sheet).toContainText('Ressource non relevée');
  return sheet;
}

test('un cartographe envoyé depuis la fiche rend un gisement inconnu exploitable', async ({
  page,
  isMobile,
}, testInfo) => {
  await prepare();
  const sheet = await openSheet(page, isMobile);
  // The bag of the departure (ticket #94): the stop is ticked beforehand, the rest is chosen.
  await expect(sheet.getByRole('checkbox', { name: 'S’arrêter chez les voisins' })).toBeChecked();
  await sheet.getByRole('button', { name: 'Son sac' }).click();
  await sheet.getByLabel('Bois brut').fill('250');
  await expect(sheet.getByLabel('Bois brut')).toHaveValue('200');
  await sheet.getByLabel('Carottes de route').fill('5');
  await page.screenshot({ path: testInfo.outputPath('sac.png') });
  await page.screenshot({ path: testInfo.outputPath('cartographer-sheet.png') });
  await sheet.getByRole('button', { name: 'Envoyer un cartographe' }).click();
  await expect(page.getByText(/Cartographe parti · retour dans \d+ min/).first()).toBeVisible({ timeout: 60_000 });
  await expect(sheet).toContainText('Un cartographe est en route · retour dans');
  await page.screenshot({ path: testInfo.outputPath('cartographer-away.png') });

  await hastenReturn();
  await expect(page.getByText('Cartographe rentré · lieu relevé').first()).toBeVisible({ timeout: 60_000 });
  // The open sheet follows: the deposit is known, within reach, and work can be prepared.
  await expect(sheet).toContainText(/1\s000 disponibles/, { timeout: 30_000 });
  await expect(sheet.getByRole('button', { name: 'Préparer l’extraction' })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('cartographer-back.png') });
});

test('une mission trop courte dit au retour que la ressource reste inconnue', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Seul le message change ; le toucher est couvert par le parcours complet.');
  await prepare();
  // 110 s: a minute on the spot and 25 cells each way, out of the 40 needed.
  await page.route(
    (url) => url.pathname.endsWith('/science'),
    async (route) => {
      const intent = route.request().postDataJSON() as { budgetSeconds?: number } | null;
      if (!intent?.budgetSeconds) return route.continue();
      await route.continue({ postData: JSON.stringify({ ...intent, budgetSeconds: 110 }) });
    },
  );
  const sheet = await openSheet(page, isMobile);
  await sheet.getByRole('button', { name: 'Envoyer un cartographe' }).click();
  await expect(page.getByText('Cartographe parti, mais le chemin est trop long').first()).toBeVisible({
    timeout: 60_000,
  });
  await expect(sheet).toContainText('Un cartographe est en route · retour dans');

  await hastenReturn();
  await expect(page.getByText('il n’est pas allé jusqu’au bout, la ressource reste inconnue').first()).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText('lieu relevé')).toHaveCount(0);
  await expect(sheet).toContainText('Ressource non relevée');
});

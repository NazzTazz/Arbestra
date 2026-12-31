import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { DepositDetails, ExpeditionReceipt, ScienceState, VillageState } from '@arbestra/contracts';
import {
  cartographerCrew,
  cartographerOffer,
  countdown,
  crewText,
  departureLines,
  departureNews,
  followsSmoke,
  missionBudgetSeconds,
  returnNews,
  smokeOffer,
  type CartographerOffer,
  type Departure,
  waitingDepartures,
  wayText,
} from './cartographer';
import { DepositPanel } from './PlayerPanels';
import { SciencePanel } from './SciencePanel';
import { WorldContextMenu } from './WorldContextMenu';
import { loneResource } from './use-harvest-tool';

const NOW = Date.parse('2026-12-26T12:00:00.000Z'),
  at = (seconds: number) => new Date(NOW + seconds * 1000).toISOString(),
  target = { cellX: 40, cellY: 10 };
type Cohort = NonNullable<VillageState['village']['population']['cohorts']>[number];
type Activity = ScienceState['activities'][number];
const cohort = (over: Partial<Cohort> = {}): Cohort => ({
  id: 'c1',
  memberCount: 1,
  activity: 'idle',
  restBuildingId: null,
  restingSince: null,
  assignmentId: null,
  cartographer: true,
  ...over,
});
const activity = (over: Partial<Activity> = {}): Activity => ({
  id: 'a1',
  villageId: 'v1',
  buildingId: null,
  kind: 'exploration',
  programCode: null,
  workerCount: 1,
  startedAt: at(-30),
  completesAt: at(200),
  path: [],
  target,
  ...over,
});
function view(geography: number, cohorts: Cohort[] = [cohort()], activities: Activity[] = []): VillageState {
  return {
    world: { id: 'w1', widthCells: 512, heightCells: 256 },
    village: { id: 'v1', anchorCellX: 10, anchorCellY: 10, population: { cohorts } },
    science: {
      levels: { mathematics: 0, geography, astronomy: 0 },
      // The player's other villages have theirs: never enough to send one from here.
      cartographers: 3,
      surveyedPlaces: 0,
      activities,
      universities: [],
      programs: [],
      villageReports: [],
      solarObservations: { since: null, readyAt: null, complete: false },
    },
  } as unknown as VillageState;
}
const receipt = (over: object = {}) =>
  ({
    kind: 'expedition-receipt',
    commandId: 'e1',
    worldId: 'w1',
    villageId: 'v1',
    version: 1,
    receivedAt: at(0),
    requestedTarget: target,
    status: 'pending',
    ...over,
  }) as ExpeditionReceipt;
const admitted = (effectiveTarget = target) =>
  receipt({
    status: 'admitted',
    version: 2,
    activityId: 'a1',
    startedAt: at(0),
    completesAt: at(230),
    effectiveTarget,
  });
/** Where a mission too short for its way stops: the server gives it that place as its target. */
const halfway = { cellX: 30, cellY: 10 };
const offer = (state: VillageState, unknown = true, departures: Departure[] = []) =>
  cartographerOffer(state, target, unknown, departures, NOW);

describe('what the sheet of a resource offers', () => {
  it('sends an exploration to unknown lands, with Geography 2 and a free cartographer', () => {
    expect(offer(view(2))).toEqual({
      kind: 'ready',
      command: { action: 'explore', target, budgetSeconds: 1800 },
    });
  });
  it('sends a survey to a known place too far away, from Geography 1', () => {
    expect(offer(view(1), false)).toEqual({
      kind: 'ready',
      command: { action: 'survey', target, budgetSeconds: 1800 },
    });
  });
  it('asks for Geography 2 before unknown lands, even with Geography 1 or without any science', () => {
    const missing = {
      kind: 'missing',
      message: 'Ces terres sont inconnues. Il faut Géographie 2, à l’Université, pour y envoyer un cartographe.',
      university: true,
    };
    expect(offer(view(1))).toEqual(missing);
    expect(offer({ ...view(0), science: undefined } as unknown as VillageState)).toEqual(missing);
  });
  it('asks for Geography 1 before a place too far away', () => {
    expect(offer(view(0), false)).toEqual({
      kind: 'missing',
      message: 'C’est trop loin. Il faut Géographie 1, à l’Université, pour faire relever ce lieu.',
      university: true,
    });
  });
  it('says that this village has no cartographer, whatever the other villages have', () => {
    expect(offer(view(2, [cohort({ cartographer: false })]))).toEqual({
      kind: 'missing',
      message: 'Ce village n’a pas de cartographe. En former un prend 10 minutes à l’Université.',
      university: true,
    });
  });
  it('waits for the cartographer in training instead of asking for one', () => {
    const training = activity({ kind: 'training', target: null, completesAt: at(130) });
    expect(offer(view(2, [], [training]))).toMatchObject({
      message: 'Votre cartographe est en formation, prêt dans 3 min.',
      university: false,
    });
    // One trained elsewhere does not count.
    expect(offer(view(2, [], [{ ...training, villageId: 'v2' }]))).toMatchObject({ university: true });
  });
  it('says that the cartographers are away or asleep, and sends the one who is free', () => {
    const away = cohort({ activity: 'working', assignmentId: 'a9' }),
      asleep = cohort({ id: 'c2', activity: 'resting' });
    expect(offer(view(2, [away, asleep]))).toMatchObject({
      kind: 'ready',
      later: 'Aucun cartographe n’est libre. Il partira dès que l’un d’eux sera libre.',
    });
    expect(offer(view(2, [away, { ...asleep, wakesAt: at(7200) }]))).toMatchObject({
      later: 'Aucun cartographe n’est libre. Il partira dès qu’un cartographe se réveille, dans 2 h au plus.',
    });
    expect(offer(view(2, [away, asleep, cohort({ id: 'c3' })]))).not.toHaveProperty('later');
  });
  it('tells the order that waits, which its player may withdraw, one waking for each', () => {
    const state = view(2, [
        cohort({ activity: 'resting', wakesAt: at(7200) }),
        cohort({ id: 'c2', activity: 'resting', wakesAt: at(1800) }),
      ]),
      first = { receipt: receipt({ waiting: true }) },
      second = { receipt: receipt({ waiting: true, commandId: 'e2', receivedAt: at(5), requestedTarget: halfway }) },
      third = { receipt: receipt({ waiting: true, commandId: 'e3', receivedAt: at(9), requestedTarget: halfway }) };
    expect(offer(state, true, [first])).toEqual({
      kind: 'engaged',
      message: 'Départ enregistré · dès qu’un cartographe se réveille, dans 30 min au plus.',
      cancel: 'e1',
    });
    expect(waitingDepartures(state, [third, second, first], NOW)).toEqual([
      { commandId: 'e1', when: 'dès qu’un cartographe se réveille, dans 30 min au plus' },
      { commandId: 'e2', when: 'dès qu’un cartographe se réveille, dans 2 h au plus' },
      { commandId: 'e3', when: 'dès que l’un d’eux sera libre' },
    ]);
    expect(departureLines([first], NOW)).toEqual([]);
  });
  it('counts who is ready, asleep, away, at work, and in the other villages', () => {
    const crew = cartographerCrew(
      view(2, [
        cohort(),
        cohort({ activity: 'resting', wakesAt: at(3000) }),
        cohort({ activity: 'resting', wakesAt: at(9000) }),
        cohort({ activity: 'working', assignmentId: 'a', assignmentKind: 'science' }),
        cohort({ activity: 'working', assignmentId: 'b', assignmentKind: 'garden' }),
        cohort({ cartographer: false }),
      ]),
      NOW,
    );
    expect(crewText(crew, 7)).toBe(
      '1 prêt · 2 endormis, réveil dans 50 min · 1 en mission · 1 au travail · 2 dans vos autres villages',
    );
  });
  it('offers nothing to click while a mission to this place is prepared or on its way', () => {
    const preparing = { kind: 'engaged', message: 'Le cartographe prépare son départ…' };
    expect(offer(view(2), true, [{ intent: { commandId: 'e1', target } }])).toEqual(preparing);
    expect(offer(view(2), true, [{ receipt: receipt() }])).toEqual(preparing);
    expect(offer(view(2), true, [{ receipt: receipt({ requestedTarget: { cellX: 41, cellY: 10 } }) }]).kind).toBe(
      'ready',
    );
    expect(offer(view(2, [cohort()], [activity()]))).toEqual({
      kind: 'engaged',
      message: 'Un cartographe est en route · retour dans 4 min.',
    });
    // Too short to get there, the mission is still the one sent to this place.
    expect(
      offer(view(2, [cohort()], [activity({ target: halfway })]), true, [{ receipt: admitted(halfway) }]),
    ).toMatchObject({ kind: 'engaged', message: 'Un cartographe est en route · retour dans 4 min.' });
    // Refused: the player may try again.
    const refused = receipt({ status: 'rejected', code: 'X', message: 'Non.' });
    expect(offer(view(2), true, [{ receipt: refused }]).kind).toBe('ready');
  });
});

it('gives a mission up to 30 minutes, or 60 s and 4 s per cell when it is further, across the seam of the world', () => {
  const state = view(2);
  // Enough for a detour of four times the distance, as measured on the RC1 map.
  expect(missionBudgetSeconds(state, { cellX: 110, cellY: 10 })).toBe(1800);
  const wide = { ...state, world: { ...state.world, widthCells: 2048, heightCells: 1024 } };
  expect(missionBudgetSeconds(wide, { cellX: 610, cellY: 10 })).toBe(2460);
  // 20 cells to the west, not 2028 to the east.
  expect(missionBudgetSeconds(wide, { cellX: 2038, cellY: 10 })).toBe(1800);
  // The furthest place of the world stays under the server's ceiling, in whole seconds.
  const furthest = missionBudgetSeconds(wide, { cellX: 1034, cellY: 522 });
  expect(Number.isInteger(furthest) && furthest < 86_400).toBe(true);
});

it('counts down without ever announcing less than what is left', () => {
  expect([-5, 0, 1, 59_000, 60_000, 60_001].map(countdown)).toEqual(['0 s', '0 s', '1 s', '59 s', '1 min', '2 min']);
});

describe('what is announced wherever the player is', () => {
  it('announces a departure once, when its answer arrives', () => {
    const waiting = new Set<string>();
    expect(departureNews(waiting, [{ intent: { commandId: 'e1', target } }], NOW)).toEqual([]);
    expect(departureNews(waiting, [{ receipt: receipt() }], NOW)).toEqual([]);
    expect(departureNews(waiting, [{ receipt: admitted() }], NOW)).toEqual([
      { message: 'Cartographe parti · retour dans 4 min', tone: 'default' },
    ]);
    expect(departureNews(waiting, [{ receipt: admitted() }], NOW)).toEqual([]);
  });
  it('says once that an order is kept, then that it left; withdrawn by its player, it is not news', () => {
    const waiting = new Set<string>(),
      kept = [{ receipt: receipt({ waiting: true }) }];
    departureNews(waiting, [{ intent: { commandId: 'e1', target } }], NOW);
    expect(departureNews(waiting, kept, NOW)).toEqual([
      { message: 'Départ enregistré : un cartographe partira dès qu’il sera libre.', tone: 'default' },
    ]);
    expect(departureNews(waiting, kept, NOW)).toEqual([]);
    expect(departureNews(waiting, [{ receipt: receipt() }], NOW)).toEqual([]);
    expect(departureNews(waiting, [{ receipt: admitted() }], NOW)).toHaveLength(1);
    // Already kept when the page loads: old news.
    const reloaded = new Set<string>();
    expect(departureNews(reloaded, kept, NOW)).toEqual([]);
    const withdrawn = receipt({ status: 'rejected', code: 'EXPEDITION_CANCELLED', message: 'Départ annulé.' });
    expect(departureNews(reloaded, [{ receipt: withdrawn }], NOW)).toEqual([]);
    expect(departureLines([{ receipt: withdrawn }], NOW)).toEqual([]);
  });
  it('calls neither cut short nor missed a mission that ends beside the building touched', () => {
    const beside = { ...admitted({ cellX: target.cellX + 1, cellY: target.cellY }), besideTarget: true as const };
    expect(departureNews(new Set(['e1']), [{ receipt: beside as ExpeditionReceipt }], NOW)).toEqual([
      { message: 'Cartographe parti · retour dans 4 min', tone: 'default' },
    ]);
    expect(returnNews(view(2, [], [activity()]), view(2), [{ receipt: beside as ExpeditionReceipt }])).toEqual([
      { message: 'Cartographe rentré · lieu relevé', tone: 'default' },
    ]);
  });
  it('warns when the way is too long for the mission', () => {
    expect(departureNews(new Set(['e1']), [{ receipt: admitted(halfway) }], NOW)).toEqual([
      { message: 'Cartographe parti, mais le chemin est trop long : il s’arrêtera avant le but.', tone: 'warning' },
    ]);
  });
  it('gives the reason of a refusal, from the worker or from the request itself', () => {
    const intent = { commandId: 'e1', target };
    const refused = receipt({ status: 'failed', code: 'X', message: 'Trop fatigué.' });
    expect(departureNews(new Set(['e1']), [{ intent, receipt: refused }], NOW)).toEqual([
      { message: 'Trop fatigué.', tone: 'warning' },
    ]);
    const closed = receipt({ status: 'rejected', code: 'DESTINATION_UNREACHABLE', message: 'Extrémités.' });
    expect(departureNews(new Set(['e1']), [{ intent, receipt: closed }], NOW)).toEqual([
      { message: 'Aucun chemin ne mène jusque-là : le cartographe reste au village.', tone: 'warning' },
    ]);
    expect(departureNews(new Set(['e1']), [{ intent, message: 'Village introuvable.' }], NOW)).toEqual([
      { message: 'Village introuvable.', tone: 'warning' },
    ]);
    // Not sure it arrived: it is sent again, nothing is announced yet.
    expect(departureNews(new Set(['e1']), [{ intent, uncertain: true, message: 'À confirmer' }], NOW)).toEqual([]);
  });
  it('says nothing of the answers already there when the page loads', () => {
    expect(departureNews(new Set(), [{ receipt: admitted() }], NOW)).toEqual([]);
  });
  it('announces a return, and a recalled mission that surveyed nothing', () => {
    const before = view(2, [], [activity(), activity({ id: 'a2', target: null }), activity({ id: 'a3' })]),
      after = view(2, [], [activity({ id: 'a3' })]);
    const departures = [{ receipt: admitted() }];
    expect(returnNews(before, after, departures)).toEqual([
      { message: 'Cartographe rentré · lieu relevé', tone: 'default' },
      { message: 'Cartographe rentré, sans relevé', tone: 'default' },
    ]);
    expect(returnNews(after, after, departures)).toEqual([]);
    expect(returnNews(null, after, departures)).toEqual([]);
    // Neither research, nor training, nor another village's mission.
    const others = [activity({ kind: 'research' }), activity({ kind: 'training' }), activity({ villageId: 'v2' })];
    expect(returnNews(view(2, [], others), after, departures)).toEqual([]);
  });
  it('does not call surveyed a place the mission was too short to reach', () => {
    const back = view(2),
      cut = (kind: 'exploration' | 'survey', departures: Departure[]) =>
        returnNews(view(2, [], [activity({ kind, target: halfway })]), back, departures);
    expect(cut('exploration', [{ receipt: admitted(halfway) }])).toEqual([
      {
        message: 'Cartographe rentré · il n’est pas allé jusqu’au bout, la ressource reste inconnue',
        tone: 'warning',
      },
    ]);
    // A survey starts from a known place: that one stays out of reach.
    expect(cut('survey', [{ receipt: admitted(halfway) }])).toEqual([
      {
        message: 'Cartographe rentré · il n’est pas allé jusqu’au bout, la ressource reste hors de portée',
        tone: 'warning',
      },
    ]);
    // Without its receipt (a day old, or beyond the last 32), nothing says whether it got there.
    expect(cut('exploration', [])).toEqual([{ message: 'Cartographe rentré', tone: 'default' }]);
  });
});

describe('the sheet', () => {
  const sheet = (cartographer: CartographerOffer | null, details: DepositDetails | null = null) =>
    renderToStaticMarkup(
      createElement(DepositPanel, {
        details,
        unmapped: !details,
        cartographer,
        serverNow: 0,
        loading: false,
        pending: false,
        onPrepare: () => {},
      }),
    );
  const far = {
    deposit: { ...target, resourceCode: 'stone', availableAmount: 100, remainingAmount: 100, state: 'available' },
    eligibility: { inRange: false, onBoundary: true, protected: false, lotAmount: 100, workerOptions: [] },
  } as unknown as DepositDetails;
  it('of an unknown resource sends a cartographer, or leads to the University', () => {
    expect(sheet(offer(view(2)))).toContain('Envoyer un cartographe</button>');
    const missing = sheet(offer(view(1)));
    expect(missing).toContain('Il faut Géographie 2');
    expect(missing).toContain('Ouvrir l’Université</button>');
    expect(missing).not.toContain('Envoyer un cartographe</button>');
    const later = offer(view(2, [cohort({ activity: 'resting' })]));
    expect(sheet(later)).toContain('Il partira dès que l’un d’eux sera libre.');
    expect(sheet(later)).toContain('Envoyer un cartographe</button>');
    expect(sheet({ kind: 'engaged', message: 'Départ enregistré.', cancel: 'e1' })).toContain('Annuler ce départ');
  });
  it('of a resource too far away offers its survey; protected or closed in, it keeps its refusal', () => {
    const open = sheet(offer(view(1), false), far);
    expect(open).toContain('Envoyer un cartographe</button>');
    expect(open).not.toContain('hors de portée, protégé ou inaccessible');
    // Nothing to prepare before the survey.
    expect(open).not.toContain('Préparer');
    expect(sheet(null, far)).toContain('hors de portée, protégé ou inaccessible');
  });
});

it('opens the sheet from a gesture only when it touched one resource, known or not', () => {
  const none = { gardens: [], wood: [], stone: [] };
  expect(loneResource(none)).toBeNull();
  expect(loneResource({ ...none, stone: ['s1'] })).toBe('s1');
  // A stone in unknown lands is not designated: the gesture only met it.
  expect(loneResource(none, ['s2'])).toBe('s2');
  // An unknown grove is both designated and met.
  expect(loneResource({ ...none, wood: ['w1'] }, ['w1'])).toBe('w1');
  expect(loneResource({ ...none, wood: ['w1', 'w2'] })).toBeNull();
  expect(loneResource({ ...none, stone: ['s1'] }, ['s2'])).toBeNull();
  expect(loneResource({ ...none, gardens: [target], stone: ['s1'] })).toBeNull();
});

describe('the University', () => {
  const panel = (level: 1 | 2, activities: Activity[] = [], expeditions: Departure[] = []) =>
    renderToStaticMarkup(
      createElement(SciencePanel, {
        science: view(level, [], activities).science!,
        village: view(level).village,
        buildingId: null,
        pending: false,
        expeditions,
        serverNow: NOW,
        error: null,
        onSend: () => {},
        onCancel: () => {},
        onCommand: () => {},
        onClose: () => {},
      }),
    );
  it('never asks for coordinates: the place is chosen on the map', () => {
    expect(panel(2)).toContain('Vous choisissez l’endroit sur la carte.');
    expect(panel(2)).not.toContain('type="number"');
    expect(panel(1)).toContain('touchez-la en Exploitation');
  });
  it('has its cross', () => {
    expect(panel(1)).toContain('aria-label="Fermer les connaissances"');
  });
  it('lists the missions under way once, and names the one that follows the smoke', () => {
    const smoke = admitted();
    const html = panel(2, [activity()], [{ receipt: { ...smoke, requestedTarget: { cellX: 10, cellY: 10 } } }]);
    expect(html).toContain('Vers la fumée');
    expect(html).not.toContain('Cartographe parti');
    expect(panel(2, [activity()], [{ receipt: smoke }])).toContain('Expédition');
  });
  it('tells how far the chosen place is', () => {
    expect(wayText(view(2), { cellX: 40, cellY: 10 })).toBe('À 30 cases du village · au moins 2 min aller-retour.');
    expect(wayText(view(2), { cellX: 10, cellY: 10 })).toBe('C’est le village.');
  });
});

describe('departureLines', () => {
  const refused = (seconds: number, message: string, id = 'e1') => ({
    receipt: receipt({ status: 'failed', code: 'X', message, commandId: id, receivedAt: at(seconds) }),
  });
  it('says one line for the departures in preparation, and nothing of those already gone', () => {
    expect(departureLines([{ receipt: admitted() }, { receipt: admitted() }], NOW)).toEqual([]);
    expect(departureLines([{ receipt: receipt() }], NOW)).toEqual(['Le cartographe prépare son départ…']);
    expect(departureLines([{ receipt: receipt() }, { intent: { commandId: 'e2', target } }], NOW)).toEqual([
      '2 cartographes préparent leur départ…',
    ]);
  });
  it('keeps only the last refusal, for ten minutes, until another departure succeeds', () => {
    // The receipts of a reloaded page come in the order of their ids.
    expect(departureLines([refused(-10, 'Le dernier.'), refused(-90, 'Un ancien.', 'e2')], NOW)).toEqual([
      'Le dernier.',
    ]);
    expect(departureLines([refused(-601, 'Trop ancien.')], NOW)).toEqual([]);
    // It had waited for a cartographer all night: its player was away.
    const late = refused(-30_000, 'Au matin.');
    expect(
      departureLines([{ receipt: { ...late.receipt, answeredAt: at(-20_000) } as ExpeditionReceipt }], NOW),
    ).toEqual(['Au matin.']);
    expect(departureLines([refused(-10, 'Oublié.'), { receipt: admitted() }], NOW)).toEqual([]);
    expect(departureLines([{ intent: { commandId: 'e1', target }, message: 'Refus immédiat.' }], NOW)).toEqual([
      'Refus immédiat.',
    ]);
  });
  it('recognises the smoke by its order, which names the village itself', () => {
    const { village } = view(2),
      ordered = (cellX: number) => [{ receipt: { ...admitted(), requestedTarget: { cellX, cellY: 10 } } }];
    expect(followsSmoke(activity(), village, ordered(10))).toBe(true);
    expect(followsSmoke(activity(), village, ordered(11))).toBe(false);
    expect(followsSmoke(activity({ villageId: 'v2' }), village, ordered(10))).toBe(false);
    expect(followsSmoke(activity(), village, [])).toBe(false);
  });
});

describe('the sheets opened on the map', () => {
  it('all have their cross, whatever they show', () => {
    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720 });
    try {
      const html = renderToStaticMarkup(
        createElement(WorldContextMenu, { anchor: { x: 10, y: 10 }, onClose: () => {}, children: 'Fiche' }),
      );
      expect(html).toMatch(/aria-label="Fermer".*Fiche/s);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('smokeOffer', () => {
  const smoky = (state: VillageState, underway = false) =>
    ({ ...state, science: { ...state.science!, smoke: { direction: 3, underway } } }) as VillageState;

  it('sends a cartographer without a place to go: the village stands for it', () => {
    expect(smokeOffer(smoky(view(2)), [], NOW)).toEqual({
      kind: 'ready',
      command: {
        action: 'explore',
        target: { cellX: 10, cellY: 10 },
        budgetSeconds: 86_400,
        followSmoke: true,
      },
    });
  });

  it('asks for Geography 2, and sends one cartographer per smoke', () => {
    expect(smokeOffer(smoky(view(1)), [], NOW)).toMatchObject({ kind: 'missing', university: true });
    expect(smokeOffer(smoky(view(2), true), [], NOW)).toMatchObject({ kind: 'engaged' });
  });
});

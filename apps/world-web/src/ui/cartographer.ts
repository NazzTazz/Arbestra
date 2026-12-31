import {
  villageTripMs,
  wrappedDistance,
  type ExpeditionReceipt,
  type ScienceCommand,
  type VillageState,
} from '@arbestra/contracts';

import { travelPause } from './visitors';

type Cell = { cellX: number; cellY: number };
type Mission = Extract<ScienceCommand, { action: 'survey' | 'explore' }>;
type View = Pick<VillageState, 'world' | 'science'> & {
  village: Pick<VillageState['village'], 'id' | 'anchorCellX' | 'anchorCellY'> & {
    population: Pick<VillageState['village']['population'], 'cohorts'>;
  };
};
/** A departure as `useExpeditions` keeps it. */
export type Departure = {
  intent?: { commandId: string; target: Cell };
  receipt?: ExpeditionReceipt;
  uncertain?: boolean;
  message?: string;
};

const same = (a: Cell, b: Cell) => a.cellX === b.cellX && a.cellY === b.cellY;
/** The place asked for, or next to the building that stands on it. */
const goesAllTheWay = (r: Extract<ExpeditionReceipt, { status: 'admitted' }>) =>
  r.besideTarget === true || same(r.effectiveTarget, r.requestedTarget);
const abroad = (kind: string) => kind === 'survey' || kind === 'exploration';

/**
 * The admission of a mission. It alone tells the place asked for from the one reached: a mission too
 * short for its way has the place where it stops as its target.
 */
const admission = (activityId: string, departures: readonly Departure[]) =>
  departures.map((d) => d.receipt).find((r) => r?.status === 'admitted' && r.activityId === activityId) as
    | Extract<ExpeditionReceipt, { status: 'admitted' }>
    | undefined;

/** The server found no way to the place. */
const NO_WAY = ['DESTINATION_UNREACHABLE', 'SURVEY_ROUTE_UNAVAILABLE'];

/** « 45 s », « 4 min », « 48 h »: never less than what is left. */
export function countdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.ceil(seconds / 60);
  // Camps and nights on the way are counted in hours.
  return minutes < 120 ? `${minutes} min` : `${Math.ceil(minutes / 60)} h`;
}

/**
 * A real way is often much longer than the crow flies: with 10 minutes, up to one mission in four stopped
 * short on the RC1 map. The longest one measured there takes 24 minutes.
 */
export const MISSION_CEILING_SECONDS = 1800;

/**
 * Longest mission allowed: 30 minutes, or the minute on the spot plus 4 s per cell as the crow flies
 * when that is longer. Only a ceiling: the mission lasts its real way there and back, plus that minute.
 * With too low a ceiling, the cartographer would stop on the way and the place would stay unknown.
 */
export function missionBudgetSeconds(state: View, target: Cell): number {
  const hall = { cellX: state.village.anchorCellX, cellY: state.village.anchorCellY };
  return Math.min(
    86_400,
    Math.max(MISSION_CEILING_SECONDS, Math.ceil(60 + (4 * villageTripMs(hall, target, state.world)) / 1000)),
  );
}

export type CartographerOffer =
  /** One click sends it; `later` says when it leaves, when nobody is awake to go now. */
  | { kind: 'ready'; command: Mission; later?: string }
  /** A mission to this place is being prepared, waits (`cancel` is its order) or is on its way. */
  | { kind: 'engaged'; message: string; cancel?: string }
  /** What is missing; `university` when it is found there. */
  | { kind: 'missing'; message: string; university: boolean };

/**
 * What the sheet of a resource offers when a cartographer would make it usable. `unknown`: its cell is
 * in unknown lands, to explore (Geography 2). Otherwise it is known but too far, to survey (Geography 1).
 */
export function cartographerOffer(
  state: View,
  target: Cell,
  unknown: boolean,
  departures: readonly Departure[],
  now: number,
): CartographerOffer {
  const { science, village } = state,
    activities = science?.activities.filter((a) => a.villageId === village.id) ?? [];
  const travelling = activities.find(
    (a) => abroad(a.kind) && a.target && same(admission(a.id, departures)?.requestedTarget ?? a.target, target),
  );
  const pause = travelling && travelPause(travelling, now);
  if (travelling)
    return {
      kind: 'engaged',
      message: `Un cartographe est en route · retour dans ${countdown(Date.parse(travelling.completesAt) - now)}.${pause ? ` ${pause}` : ''}`,
    };
  const asked = departures.find((d) => open(d) && same((d.receipt?.requestedTarget ?? d.intent?.target)!, target));
  if (asked) {
    const waiting = waitingDepartures(state, departures, now).find((w) => w.commandId === asked.receipt?.commandId);
    return waiting
      ? { kind: 'engaged', message: `Départ enregistré · ${waiting.when}.`, cancel: waiting.commandId }
      : { kind: 'engaged', message: 'Le cartographe prépare son départ…' };
  }
  const geography = science?.levels.geography ?? 0;
  if (unknown && geography < 2)
    return {
      kind: 'missing',
      message: 'Ces terres sont inconnues. Il faut Géographie 2, à l’Université, pour y envoyer un cartographe.',
      university: true,
    };
  if (!unknown && geography < 1)
    return {
      kind: 'missing',
      message: 'C’est trop loin. Il faut Géographie 1, à l’Université, pour faire relever ce lieu.',
      university: true,
    };
  // `science.cartographers` counts every village of the player, sleepers included.
  const cartographers = village.population.cohorts?.filter((c) => c.cartographer) ?? [];
  if (!cartographers.length) {
    const training = activities.find((a) => a.kind === 'training');
    return training
      ? {
          kind: 'missing',
          message: `Votre cartographe est en formation, prêt dans ${countdown(Date.parse(training.completesAt) - now)}.`,
          university: false,
        }
      : {
          kind: 'missing',
          message: 'Ce village n’a pas de cartographe. En former un prend 10 minutes à l’Université.',
          university: true,
        };
  }
  const crew = cartographerCrew(state, now);
  return {
    kind: 'ready',
    ...(crew.ready
      ? {}
      : { later: `Aucun cartographe n’est libre. Il partira ${turn(crew, departures.filter(waits).length)}.` }),
    command: {
      action: unknown ? 'explore' : 'survey',
      target: { cellX: target.cellX, cellY: target.cellY },
      budgetSeconds: missionBudgetSeconds(state, target),
    },
  };
}

/** What the smoke on the horizon offers. The server alone knows where it leads: the village itself
 * stands for the place, and the time allowed is the longest. */
export function smokeOffer(state: View, departures: readonly Departure[], now: number): CartographerOffer {
  const offer = cartographerOffer(
    state,
    { cellX: state.village.anchorCellX, cellY: state.village.anchorCellY },
    true,
    departures,
    now,
  );
  if (state.science?.smoke?.underway && offer.kind !== 'engaged')
    return { kind: 'engaged', message: 'Un cartographe suit déjà cette fumée.' };
  return offer.kind === 'ready'
    ? { ...offer, command: { ...offer.command, budgetSeconds: 86_400, followSmoke: true } }
    : offer;
}

/** « À 52 cases du village · au moins 3 min aller-retour ». */
export function wayText(state: View, target: Cell): string {
  const hall = { cellX: state.village.anchorCellX, cellY: state.village.anchorCellY },
    x = wrappedDistance(target.cellX, hall.cellX, state.world.widthCells),
    y = wrappedDistance(target.cellY, hall.cellY, state.world.heightCells),
    cells = Math.round(Math.hypot(x, y));
  if (!cells) return 'C’est le village.';
  return `À ${cells} cases du village · au moins ${countdown(2 * villageTripMs(hall, target, state.world) + 60_000)} aller-retour.`;
}

/** Not answered yet: sent, waiting for its receipt, or to be sent again. */
function open(d: Departure): boolean {
  if (!d.receipt) return Boolean(d.intent && (d.uncertain || !d.message));
  return d.receipt.status === 'pending';
}

/** An order kept until a cartographer is awake and free. */
const waits = (d: Departure) => d.receipt?.status === 'pending' && d.receipt.waiting === true;

export type Crew = { ready: number; resting: number; away: number; working: number; wakes: number[] };
/** What the cartographers of this village are doing, and in how long those asleep wake, soonest first. */
export function cartographerCrew(state: Pick<View, 'village'>, now: number): Crew {
  const crew: Crew = { ready: 0, resting: 0, away: 0, working: 0, wakes: [] };
  for (const c of state.village.population.cohorts ?? []) {
    if (!c.cartographer) continue;
    if (c.assignmentId) crew[c.assignmentKind === 'science' ? 'away' : 'working'] += c.memberCount;
    else if (c.activity === 'idle') crew.ready += c.memberCount;
    else {
      crew.resting += c.memberCount;
      if (c.wakesAt) crew.wakes.push(Date.parse(c.wakesAt) - now);
    }
  }
  crew.wakes.sort((a, b) => a - b);
  return crew;
}

/** « 2 prêts · 3 endormis, réveil dans 60 min · 1 en mission »: this village's, then the others'. */
export function crewText(crew: Crew, everywhere: number): string {
  const here = crew.ready + crew.resting + crew.away + crew.working,
    many = (n: number, one: string, more = `${one}s`) => `${n} ${n > 1 ? more : one}`,
    parts = [many(crew.ready, 'prêt')];
  if (crew.resting)
    parts.push(
      many(crew.resting, 'endormi') +
        (crew.wakes.length ? `, réveil dans ${countdown(Math.max(0, crew.wakes[0]!))}` : ''),
    );
  if (crew.away) parts.push(`${crew.away} en mission`);
  if (crew.working) parts.push(`${crew.working} au travail`);
  if (everywhere > here) parts.push(`${everywhere - here} dans vos autres villages`);
  return parts.join(' · ');
}

/** When the order that has `before` others ahead of it leaves. Only a sleep has a known end. */
function turn(crew: Crew, before: number): string {
  const wake = crew.wakes[before];
  return wake === undefined
    ? 'dès que l’un d’eux sera libre'
    : `dès qu’un cartographe se réveille, dans ${countdown(Math.max(0, wake))} au plus`;
}

/** The orders waiting for a cartographer, in the order they leave. */
export function waitingDepartures(
  state: Pick<View, 'village'>,
  departures: readonly Departure[],
  now: number,
): Array<{ commandId: string; when: string }> {
  const crew = cartographerCrew(state, now);
  return departures
    .filter(waits)
    .sort((a, b) => Date.parse(a.receipt!.receivedAt) - Date.parse(b.receipt!.receivedAt))
    .map((d, before) => ({ commandId: d.receipt!.commandId, when: turn(crew, before) }));
}

export type ExpeditionNews = { message: string; tone: 'default' | 'warning' };

/** Why a departure did not happen; null for one that did, or that waits for its answer. */
function refusal(d: Departure): string | null {
  if (open(d) || d.receipt?.status === 'admitted') return null;
  const refused = d.receipt && 'code' in d.receipt ? d.receipt : null;
  // Its own player did it.
  if (refused?.code === 'EXPEDITION_CANCELLED') return null;
  if (refused?.code === 'TRADE_STOCK')
    return 'L’offrande manque dans vos réserves : le cartographe reste au village. Choisissez-en une autre.';
  return refused && NO_WAY.includes(refused.code)
    ? 'Aucun chemin ne mène jusque-là : le cartographe reste au village.'
    : (refused?.message ?? d.message ?? 'Départ impossible.');
}

/** How long the University still tells why the last departure failed. */
const REFUSAL_SHOWN_MS = 10 * 60_000;
/** The same for an order that waited: its player was probably away. */
const LATE_REFUSAL_SHOWN_MS = 24 * 3_600_000;
function refusalStillShown(receipt: ExpeditionReceipt, now: number): boolean {
  const received = Date.parse(receipt.receivedAt),
    answered = 'answeredAt' in receipt && receipt.answeredAt ? Date.parse(receipt.answeredAt) : received;
  // A preparation lasts 30 seconds at most.
  return now - answered < (answered - received > 60_000 ? LATE_REFUSAL_SHOWN_MS : REFUSAL_SHOWN_MS);
}

/**
 * What the University says of the departures: those in preparation, and why the last one failed. Those
 * on their way are listed there as activities, and older answers have already been announced.
 */
export function departureLines(departures: readonly Departure[], now: number): string[] {
  // After a reload the receipts come in no order: the last order is the last one received. An order
  // refused before any receipt is only known to this page, where the last sent is the last entry; it
  // has no time, and is told until the next departure.
  const received = (d: Departure) => Date.parse(d.receipt!.receivedAt),
    waiting = departures.filter((d) => open(d) && !waits(d)),
    sent = departures.at(-1),
    last =
      sent && !sent.receipt
        ? sent
        : departures
            .filter((d) => d.receipt)
            .reduce<Departure | undefined>((a, b) => (a && received(a) > received(b) ? a : b), undefined),
    refused = last && refusal(last),
    lines: string[] = [];
  if (waiting.length)
    lines.push(
      waiting.find((d) => d.message)?.message ??
        (waiting.length > 1
          ? `${waiting.length} cartographes préparent leur départ…`
          : 'Le cartographe prépare son départ…'),
    );
  if (refused && (!last.receipt || refusalStillShown(last.receipt, now))) lines.push(refused);
  return lines;
}

/** The mission left to follow the smoke: its order named the village itself, see `smokeOffer`. */
export function followsSmoke(
  activity: { id: string; villageId: string },
  village: Pick<VillageState['village'], 'id' | 'anchorCellX' | 'anchorCellY'>,
  departures: readonly Departure[],
): boolean {
  const asked = admission(activity.id, departures)?.requestedTarget;
  return (
    activity.villageId === village.id &&
    asked !== undefined &&
    same(asked, { cellX: village.anchorCellX, cellY: village.anchorCellY })
  );
}

/**
 * Departures answered since the last call, to announce wherever the player is. `waiting` holds the ids
 * seen unanswered: a receipt already settled when the page loads is old news and is not announced.
 */
export function departureNews(waiting: Set<string>, departures: readonly Departure[], now: number): ExpeditionNews[] {
  const news: ExpeditionNews[] = [];
  for (const d of departures) {
    const id = d.receipt?.commandId ?? d.intent?.commandId;
    if (!id) continue;
    const kept = `${id}:kept`;
    if (open(d)) {
      if (waits(d) && waiting.has(id) && !waiting.has(kept))
        news.push({ message: 'Départ enregistré : un cartographe partira dès qu’il sera libre.', tone: 'default' });
      if (waits(d)) waiting.add(kept);
      waiting.add(id);
      continue;
    }
    waiting.delete(kept);
    if (!waiting.delete(id)) continue;
    const receipt = d.receipt;
    if (receipt?.status !== 'admitted') {
      const why = refusal(d);
      if (why) news.push({ message: why, tone: 'warning' });
    } else if (goesAllTheWay(receipt))
      news.push({
        message: `Cartographe parti · retour dans ${countdown(Date.parse(receipt.completesAt) - now)}`,
        tone: 'default',
      });
    else
      news.push({
        message: 'Cartographe parti, mais le chemin est trop long : il s’arrêtera avant le but.',
        tone: 'warning',
      });
  }
  return news;
}

/** Cartographers of this village back between two states of the same village. */
export function returnNews(previous: View | null, next: View, departures: readonly Departure[]): ExpeditionNews[] {
  if (!previous?.science || !next.science) return [];
  if (previous.world.id !== next.world.id || previous.village.id !== next.village.id) return [];
  const out = new Set(next.science.activities.map((a) => a.id));
  return previous.science.activities
    .filter((a) => a.villageId === next.village.id && abroad(a.kind) && !out.has(a.id))
    .map((a) => {
      // A recalled mission surveys nothing: it has no target any more.
      if (!a.target) return { message: 'Cartographe rentré, sans relevé', tone: 'default' };
      const sent = admission(a.id, departures);
      // The village only receives the last receipts: without it, nothing says whether it got there.
      if (!sent) return { message: 'Cartographe rentré', tone: 'default' };
      if (goesAllTheWay(sent)) return { message: 'Cartographe rentré · lieu relevé', tone: 'default' };
      const still = a.kind === 'exploration' ? 'inconnue' : 'hors de portée';
      return {
        message: `Cartographe rentré · il n’est pas allé jusqu’au bout, la ressource reste ${still}`,
        tone: 'warning',
      };
    });
}

import {
  caseWood,
  designatedTrees,
  type HarvestIntent,
  type HarvestReceipt,
  type StoneDeposit,
  type TreeRefusal,
  type TreeState,
} from '@arbestra/contracts';

/**
 * Immediate feedback of a harvest gesture (Tristan, 2 November): the « +500 »
 * above the trees confirms that the command left, from what the client already
 * knows; the receipt then only corrects what differs. Everything here is
 * visual: nothing is credited and the server still decides. Pure, computed once
 * per target as the gesture meets it, then once as it leaves, never per frame.
 */

export interface FeedbackSpec {
  /** `garden:x:y` for a plot, the feature id for a wood case or a deposit. */
  key: string;
  cellX: number;
  cellY: number;
  text: string;
  resource: 'carrot' | 'wood' | 'stone' | 'error';
  /** A wood feedback rises from its own tree, not from the grove's cell. */
  tree?: { featureId: string; treeIndex: number };
  /** Amount of a « + » label (absent on a refusal). */
  amount?: number;
  /** A correction, drawn above the first label. */
  second?: boolean;
}

export const reasons: Record<string, string> = {
  'already-assigned': 'Déjà prévu',
  'out-of-range': 'Hors de portée',
  protected: 'Protégé',
  interior: 'Inaccessible',
  unreachable: 'Sans chemin',
  depleted: 'Épuisé',
  empty: 'Vide',
  'not-found': 'Indisponible',
  'tree-not-found': 'Arbre introuvable',
  cancelled: 'Annulé',
  'building-incomplete': 'En construction',
  'tree-growing': 'L’arbre pousse encore',
  'tree-rotten': 'Le tronc a pourri',
  'beyond-build-reach': 'Trop loin pour défricher',
};
const DAY = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });
/** « 3 janvier »: the stages of a tree are told by the day, never by the hour. */
export const dayText = (at: string | number) => DAY.format(new Date(at)).replace(/^1 /, '1er ');
/** `adultAt`: when a growing tree bears wood again, if known. The forecast and
 * the receipt both speak through here: same reason, same text. */
export function refusalText(reason: string, adultAt?: string | number | null): string {
  const text = reasons[reason] ?? reason;
  return reason === 'tree-growing' && adultAt != null ? `${text} : adulte le ${dayText(adultAt)}` : text;
}
const NOT_TAKEN = 'Non pris en compte';

/**
 * The wood a receipt accepted, tree by tree (Tristan, 29 October: one « +500 »
 * per tree, not one per grove): each designated tree takes what it still holds,
 * in the order designated, until the accepted amount is spent; the amounts add
 * up to the receipt's. A tree the scene does not know shares what is left.
 */
export function woodFeedbackAmounts(
  amount: number,
  treeIndices: readonly number[],
  remainingOf: (treeIndex: number) => number | null,
): Array<{ treeIndex: number; amount: number }> {
  let left = amount;
  return treeIndices.map((treeIndex, i) => {
    const rest = treeIndices.length - i,
      share = Math.min(left, remainingOf(treeIndex) ?? Math.ceil(left / rest)),
      given = i === treeIndices.length - 1 ? left : share;
    left -= given;
    return { treeIndex, amount: given };
  });
}

type WoodMode = 'cut' | 'clear';
type Accepted = HarvestReceipt['accepted'][number];

/** What the village is already going to do, by target: other gestures not yet
 * settled, and targets the server accepted a moment ago. */
export class PlannedTargets {
  readonly #keys = new Set<string>();
  addIntent(intent: HarvestIntent) {
    for (const cell of intent.gardens) this.#keys.add(`garden:${cell.cellX}:${cell.cellY}`);
    for (const id of intent.stone) this.#keys.add(id);
    const mode: WoodMode = intent.woodMode === 'clear' ? 'clear' : 'cut';
    for (const id of intent.wood) {
      const designated = intent.woodTrees?.find((entry) => entry.featureId === id);
      for (const index of designated?.treeIndices ?? ['*']) this.#keys.add(`${id}:${index}:${mode}`);
    }
  }
  addAccepted(a: Accepted) {
    if (a.resource !== 'wood') this.#keys.add(a.key);
    else for (const index of a.treeIndices ?? ['*']) this.#keys.add(`${a.key}:${index}:${a.woodMode ?? 'cut'}`);
  }
  garden(cell: { cellX: number; cellY: number }) {
    return this.#keys.has(`garden:${cell.cellX}:${cell.cellY}`);
  }
  stone(id: string) {
    return this.#keys.has(id);
  }
  /** A cut is planned by a cut or a clearing; a clearing only by a clearing. */
  wood(id: string, treeIndex: number | null, mode: WoodMode) {
    const modes: WoodMode[] = mode === 'clear' ? ['clear'] : ['clear', 'cut'];
    return modes.some(
      (m) => this.#keys.has(`${id}:*:${m}`) || (treeIndex !== null && this.#keys.has(`${id}:${treeIndex}:${m}`)),
    );
  }
}

/** What the client knows of the world, read once for a gesture. `null`: unknown, left to the server. */
export interface ForecastLookup {
  garden(cell: { cellX: number; cellY: number }): { completed: boolean; stored: number; harvesting: boolean } | null;
  /** `refused`: in a wood case without wood, why it is not cut whole. */
  feature(id: string): { cellX: number; cellY: number; remaining: number; refused?: CaseRefusal | null } | null;
  tree(
    featureId: string,
    treeIndex: number,
  ): { state: TreeState; remaining: number; adultAt: number | null; queued: WoodMode | null } | null;
  /** The village may remove the trees of this case (measured from its cell, as the server does). */
  inBuildReach(cell: { cellX: number; cellY: number }): boolean;
  /** A gesture on the whole case adds nothing to the village's wood queue, in this mode. */
  caseQueued(featureId: string, mode: WoodMode): boolean;
  stoneQueued(id: string): boolean;
  planned: PlannedTargets;
}

export type CaseRefusal = { reason: TreeRefusal; adultAt?: string };
/** What a deposit holds at `at`; for a wood case without wood, the one answer the
 * server gives for all its trees: growing (with the first date known), else rotten. */
export function depositStock(
  deposit: Pick<StoneDeposit, 'resourceCode' | 'initialAmount' | 'remainingAmount' | 'cleared' | 'trees'>,
  at: number,
): { remaining: number; refused: CaseRefusal | null } {
  if (deposit.resourceCode !== 'wood') return { remaining: deposit.remainingAmount, refused: null };
  const { remaining } = caseWood(deposit, at);
  if (remaining > 0) return { remaining, refused: null };
  const records = new Map((deposit.cleared ? [] : (deposit.trees ?? [])).map((tree) => [tree.treeIndex, tree])),
    trees = [...records.keys()],
    { refused } = designatedTrees(trees, trees, records, 'cut', at),
    has = (reason: TreeRefusal) => refused.some((tree) => tree.reason === reason),
    [adultAt] = refused.flatMap((tree) => tree.adultAt ?? []).sort();
  return {
    remaining,
    refused: has('tree-growing')
      ? { reason: 'tree-growing', ...(adultAt ? { adultAt } : {}) }
      : { reason: has('tree-rotten') ? 'tree-rotten' : 'depleted' },
  };
}

/** Whether the queue already holds every tree that a gesture on the whole case
 * would take: a tree without wood is not cut, a removed one is not cleared. */
export function wholeCaseQueued(
  trees: ReadonlyArray<{ state: TreeState; remaining: number; queued: WoodMode | null }>,
  mode: WoodMode,
): boolean {
  const taken = trees.filter((tree) => (mode === 'cut' ? tree.remaining > 0 : tree.state !== 'removed'));
  return taken.length > 0 && taken.every((tree) => (mode === 'cut' ? tree.queued !== null : tree.queued === 'clear'));
}

/** Why a tree has nothing to give in this mode, as the server's `designatedTrees`. */
function treeRefusal(tree: { state: TreeState; remaining: number }, mode: WoodMode): TreeRefusal | null {
  if (tree.state === 'removed') return 'depleted';
  if (mode === 'clear' || tree.remaining > 0) return null;
  return tree.state === 'rotten' ? 'tree-rotten' : 'tree-growing';
}

/** Carrots of a plot at this time: it kept growing since the village was read. */
export function plotStock(
  plot: { capacity: number; storedCarrots: number; productionPerHour: number; productionUpdatedAt: string },
  now: number,
): number {
  const grown = (plot.productionPerHour * Math.max(0, now - Date.parse(plot.productionUpdatedAt))) / 3_600_000;
  return Math.floor(Math.min(plot.capacity, plot.storedCarrots + grown));
}

export interface Forecast {
  commandId: string;
  labels: FeedbackSpec[];
}

const refusal = (
  key: string,
  cell: { cellX: number; cellY: number },
  reason: string,
  tree?: FeedbackSpec['tree'],
  adultAt?: string | number | null,
): FeedbackSpec => ({
  key,
  cellX: cell.cellX,
  cellY: cell.cellY,
  text: refusalText(reason, adultAt),
  resource: 'error',
  ...(tree ? { tree } : {}),
});

/** The labels a gesture shows as it leaves: gardens, then wood tree by tree, then stone. */
export function forecastGesture(
  item: { intent: HarvestIntent; trees?: ReadonlyArray<{ featureId: string; cellX: number; cellY: number }> },
  lookup: ForecastLookup,
): Forecast {
  const { intent } = item,
    labels: FeedbackSpec[] = [],
    mode: WoodMode = intent.woodMode === 'clear' ? 'clear' : 'cut';
  for (const cell of intent.gardens) {
    const plot = lookup.garden(cell),
      key = `garden:${cell.cellX}:${cell.cellY}`;
    if (!plot) continue;
    const reason = !plot.completed
      ? 'building-incomplete'
      : plot.harvesting || lookup.planned.garden(cell)
        ? 'already-assigned'
        : plot.stored < 1
          ? 'empty'
          : null;
    if (reason) labels.push(refusal(key, cell, reason));
    else {
      const amount = Math.floor(plot.stored);
      labels.push({ key, cellX: cell.cellX, cellY: cell.cellY, text: `+${amount}`, resource: 'carrot', amount });
    }
  }
  for (const id of intent.wood) {
    const feature = lookup.feature(id);
    if (!feature) continue;
    const cell = item.trees?.find((t) => t.featureId === id) ?? feature,
      designated = intent.woodTrees?.find((entry) => entry.featureId === id)?.treeIndices,
      beyond = mode === 'clear' && !lookup.inBuildReach(feature);
    // The reasons in the server's order: what the trees are, the reach, then the queue.
    if (!designated) {
      if (feature.remaining <= 0 && mode === 'cut')
        labels.push(refusal(id, feature, feature.refused?.reason ?? 'depleted', undefined, feature.refused?.adultAt));
      else if (beyond) labels.push(refusal(id, feature, 'beyond-build-reach'));
      else if (lookup.caseQueued(id, mode) || lookup.planned.wood(id, null, mode))
        labels.push(refusal(id, feature, 'already-assigned'));
      else
        labels.push({
          key: id,
          cellX: feature.cellX,
          cellY: feature.cellY,
          text: `+${feature.remaining}`,
          resource: 'wood',
          amount: feature.remaining,
        });
      continue;
    }
    const trees = designated.flatMap((treeIndex) => {
      const tree = lookup.tree(id, treeIndex);
      return tree ? [{ ...tree, at: { featureId: id, treeIndex }, refused: treeRefusal(tree, mode) }] : [];
    });
    // Beside trees to take, those with nothing to give are left out in silence;
    // alone, each one says why.
    if (trees.every((tree) => tree.refused)) {
      for (const tree of trees) labels.push(refusal(id, cell, tree.refused!, tree.at, tree.adultAt));
      continue;
    }
    if (beyond) {
      labels.push(refusal(id, cell, 'beyond-build-reach'));
      continue;
    }
    for (const { at, refused, ...tree } of trees) {
      if (refused) continue;
      if (tree.queued === 'clear' || (mode === 'cut' && tree.queued) || lookup.planned.wood(id, at.treeIndex, mode))
        labels.push(refusal(id, cell, 'already-assigned', at));
      else
        labels.push({
          key: id,
          cellX: cell.cellX,
          cellY: cell.cellY,
          text: `+${tree.remaining}`,
          resource: 'wood',
          tree: at,
          amount: tree.remaining,
        });
    }
  }
  for (const id of intent.stone) {
    const feature = lookup.feature(id);
    if (!feature) continue;
    if (lookup.stoneQueued(id) || lookup.planned.stone(id)) labels.push(refusal(id, feature, 'already-assigned'));
    else if (feature.remaining <= 0) labels.push(refusal(id, feature, 'depleted'));
    else
      labels.push({
        key: id,
        cellX: feature.cellX,
        cellY: feature.cellY,
        text: `+${feature.remaining}`,
        resource: 'stone',
        amount: feature.remaining,
      });
  }
  return { commandId: intent.commandId, labels };
}

export interface ReceiptContext {
  /** Wood left on a tree of the scene (null: unknown). */
  remainingOf(featureId: string, treeIndex: number): number | null;
  /** Where a refusal of this key shows (a plot, a feature, a designated tree, the gesture's first cell). */
  cellOfRefusal(key: string): { cellX: number; cellY: number } | undefined;
}

/** Every label a receipt calls for, as it was shown before the forecast existed. */
export function receiptLabels(receipt: HarvestReceipt, ctx: ReceiptContext): FeedbackSpec[] {
  const entries = receipt.accepted.flatMap((a): FeedbackSpec[] => {
    const base = { key: a.key, cellX: a.cellX, cellY: a.cellY, resource: a.resource };
    if (a.resource !== 'wood' || !a.treeIndices?.length) return [{ ...base, text: `+${a.amount}`, amount: a.amount }];
    return woodFeedbackAmounts(a.amount, a.treeIndices, (index) => ctx.remainingOf(a.key, index)).map(
      ({ treeIndex, amount }) => ({
        ...base,
        text: `+${amount}`,
        amount,
        tree: { featureId: a.key, treeIndex },
      }),
    );
  });
  for (const rejection of receipt.refused) {
    const cell = ctx.cellOfRefusal(rejection.key);
    if (!cell) continue;
    // A refused tree says it at its own foot, like in the forecast.
    const tree =
      rejection.treeIndex === undefined ? undefined : { featureId: rejection.key, treeIndex: rejection.treeIndex };
    entries.push(refusal(rejection.key, cell, rejection.reason, tree, rejection.adultAt));
  }
  return entries;
}

const identity = (label: FeedbackSpec) => `${label.key}|${label.tree?.treeIndex ?? ''}`;

/**
 * The labels of a gesture in progress: each amount rises as the gesture meets
 * its target, in a wave (Tristan, 31 December), instead of all at its end. A
 * refusal waits for the end: beside targets to take, it is left out in silence.
 */
export class GestureWave {
  readonly #shown = new Map<string, FeedbackSpec>();
  /** What to show now for the targets just met. */
  meet(labels: readonly FeedbackSpec[]): FeedbackSpec[] {
    const fresh = labels.filter((l) => l.resource !== 'error' && !this.#shown.has(identity(l)));
    for (const label of fresh) this.#shown.set(identity(label), label);
    return fresh;
  }
  /**
   * The gesture leaves: what is left to show, and the forecast the receipt will
   * correct, which holds what the player saw, even if the village changed since.
   */
  leave(forecast: Forecast): { forecast: Forecast; rest: FeedbackSpec[] } {
    const known = new Set(forecast.labels.map(identity)),
      whole = new Set(forecast.labels.filter((l) => !l.tree).map((l) => l.key));
    return {
      rest: forecast.labels.filter((l) => !this.#shown.has(identity(l))),
      forecast: {
        ...forecast,
        labels: [
          ...forecast.labels.map((l) => this.#shown.get(identity(l)) ?? l),
          ...[...this.#shown.values()].filter((l) => !known.has(identity(l)) && !whole.has(l.key)),
        ],
      },
    };
  }
}

/** A label contradicting the one shown, drawn above it: « Raison\n+0 » for a refusal, « +N » for an order taken after all. */
const correction = (actual: FeedbackSpec): FeedbackSpec => ({
  ...actual,
  text: actual.resource === 'error' ? `${actual.text}\n+0` : actual.text,
  second: true,
});

/**
 * What the receipt adds to the labels already shown: whether each order was
 * taken, never by how much the amount differs (Tristan, 31 December: the
 * amount only informs). Without a forecast (a gesture replayed after a
 * reload), every label.
 */
export function reconcileReceipt(
  forecast: Forecast | undefined,
  receipt: HarvestReceipt,
  ctx: ReceiptContext,
): FeedbackSpec[] {
  const actual = receiptLabels(receipt, ctx);
  if (!forecast) return actual;
  const shownByKey = new Map<string, FeedbackSpec[]>(),
    actualByKey = new Map<string, FeedbackSpec[]>();
  for (const label of forecast.labels) shownByKey.set(label.key, [...(shownByKey.get(label.key) ?? []), label]);
  for (const label of actual) actualByKey.set(label.key, [...(actualByKey.get(label.key) ?? []), label]);
  const out: FeedbackSpec[] = [];
  for (const [key, labels] of actualByKey) {
    const shown = shownByKey.get(key);
    if (!shown) {
      out.push(...labels);
      continue;
    }
    const shownIds = new Map(shown.map((l) => [identity(l), l]));
    for (const label of labels) {
      const before = shownIds.get(identity(label)),
        // Another granularity (a tree refused alone, a case answered whole): compare the case.
        told = before ? [before] : shown;
      const known =
        label.resource === 'error'
          ? told.some((l) => l.resource === 'error' && l.text === label.text)
          : told.some((l) => l.resource !== 'error');
      if (!known) out.push(correction(label));
    }
  }
  // A target the forecast announced and the receipt does not mention at all.
  const generic = receipt.refused.find((r) => r.key === '');
  for (const [key, shown] of shownByKey) {
    const labels = actualByKey.get(key) ?? [];
    // An answer for the whole case covers its trees.
    if (labels.some((l) => !l.tree)) continue;
    const answered = new Set(labels.map(identity));
    for (const label of shown) {
      if (label.resource === 'error' || answered.has(identity(label)) || (labels.length && !label.tree)) continue;
      const { amount: _amount, ...rest } = label;
      void _amount;
      out.push({
        ...rest,
        text: `${generic ? refusalText(generic.reason) : NOT_TAKEN}\n+0`,
        resource: 'error',
        second: true,
      });
    }
  }
  return out;
}

/** The forecasts of the gestures in flight, and the receipts already settled (a receipt read twice shows once). */
export class GestureForecasts {
  readonly #forecasts = new Map<string, Forecast>();
  readonly #settled = new Set<string>();
  plan(forecast: Forecast) {
    this.#forecasts.set(forecast.commandId, forecast);
  }
  discard(commandId: string) {
    this.#forecasts.delete(commandId);
  }
  reset() {
    this.#forecasts.clear();
    this.#settled.clear();
  }
  settle(receipt: HarvestReceipt, ctx: ReceiptContext): FeedbackSpec[] {
    if (this.#settled.has(receipt.commandId)) return [];
    this.#settled.add(receipt.commandId);
    if (this.#settled.size > 64) this.#settled.delete(this.#settled.values().next().value!);
    const forecast = this.#forecasts.get(receipt.commandId);
    this.#forecasts.delete(receipt.commandId);
    return reconcileReceipt(forecast, receipt, ctx);
  }
}

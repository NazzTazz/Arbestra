import {
  ROAD_ACCESSORIES_PER_COMMAND,
  ROAD_ACCESSORY_PRICES,
  RoadAccessorySlots,
  isQuarterRound,
  isRoadBench,
  joinedFamily,
  quarterKey,
  roadAccessoryCentre,
  roadAccessoryQuarters,
  wrappedDistance,
  type RoadAccessoriesRequest,
  type RoadAccessoriesResult,
  type RoadAccessoryKind,
  type RoadAccessoryPlace,
  type RoadAccessoryQuarter,
  type StandingAccessory,
} from '@arbestra/contracts';

type World = { widthCells: number; heightCells: number };
/** A pointer position, in eighths of a cell. */
type Point = { x: number; y: number };
type Order = { request: RoadAccessoriesRequest; done: boolean };
/** How long an applied order is still drawn when the village has not changed since. */
const SETTLED_MS = 500;
/** Highlighted places around the pointer, in quarters. */
const HIGHLIGHT = 28;
/** Farther than this (eighths of a cell), a right click takes nothing. */
const TAKE = 2.5;

/** The accessories after an order. Done again on a village that already carries it, it changes nothing. */
export function applyAccessoryOrder(
  items: readonly StandingAccessory[],
  request: RoadAccessoriesRequest,
  world: World,
): readonly StandingAccessory[] {
  const covers = (item: StandingAccessory, keys: ReadonlySet<string>) =>
    roadAccessoryQuarters(item, world).some((q) => keys.has(quarterKey(q)));
  if (request.action === 'remove') {
    const keys = new Set(request.quarters.map(quarterKey));
    return items.filter((item) => !covers(item, keys));
  }
  if (request.action === 'move') {
    const from = new Set([quarterKey(request.from)]),
      moved = { ...request.to, accessory: request.accessory };
    return items.map((item) => (covers(item, from) ? moved : item));
  }
  const taken = new Set(items.flatMap((item) => roadAccessoryQuarters(item, world).map(quarterKey))),
    added = request.places
      .map((place) => ({ ...place, accessory: request.accessory }))
      .filter((item) => !covers(item, taken));
  return added.length ? [...items, ...added] : items;
}

/** What the pointer shows: the held accessory, on a place or floating (`snapped: false`). */
export interface AccessoryGhost {
  cellX: number;
  cellY: number;
  snapped: boolean;
  kind: RoadAccessoryKind;
  quarterTurns: number;
}
export interface RoadAccessoryToolDeps {
  world: World;
  uuid: () => string;
  command: (request: RoadAccessoriesRequest) => Promise<RoadAccessoriesResult>;
  /** What the scene draws instead of the village's accessories; null: the village's own. */
  shown: (items: readonly StandingAccessory[] | null) => void;
  /** Free places around the pointer (cell coordinates); null hides them. */
  markers: (places: Array<{ cellX: number; cellY: number }> | null) => void;
  ghost: (ghost: AccessoryGhost | null) => void;
  changed: () => void;
}

/**
 * The tool of the accessories beside the roads: a drag places, a click on a hedge or a planter
 * rounds or turns it, a right click takes an accessory to put it elsewhere.
 *
 * Every gesture is drawn at once and sent as one command, one at a time, in order; the server has
 * the last word, and a refused gesture leaves the picture. A pointer sample looks at the places
 * around it only; the accessories are gone through when one changes.
 */
export class RoadAccessoryTool {
  kind: RoadAccessoryKind = 'brazier';
  busy = false;
  error: string | null = null;
  notice: string | null = null;
  /** Sent, without an answer: the same command is asked again before any other. */
  uncertain = false;
  #spin = 0;
  #slots: RoadAccessorySlots | null = null;
  #village: readonly StandingAccessory[] = [];
  #orders: Order[] = [];
  /** The accessory taken from its place, until it is put down. */
  #carried: { item: StandingAccessory; spin: number } | null = null;
  #drag: { places: RoadAccessoryPlace[]; last: Point | null } | null = null;
  #items: readonly StandingAccessory[] = [];
  #taken = new Set<string>();
  #drawn = false;
  #pointed: Point | null = null;
  #marked = '';
  #settling: ReturnType<typeof setTimeout> | undefined;
  constructor(private readonly deps: RoadAccessoryToolDeps) {}

  get carrying() {
    return this.#carried !== null;
  }
  get held(): RoadAccessoryKind {
    return this.#carried?.item.accessory ?? this.kind;
  }
  get turns() {
    return isRoadBench(this.held) || isQuarterRound(this.held);
  }
  /** Price of the drag in progress. */
  get quote() {
    const count = this.#drag?.places.length ?? 0,
      price = ROAD_ACCESSORY_PRICES[this.kind];
    return count ? { stone: count * price.stone, wood: count * price.wood } : null;
  }
  /** The accessories as drawn: the village's, and what the gestures not yet answered make of them. */
  get items() {
    return this.#items;
  }

  /** The village has changed: what it already carries is no longer drawn over it. */
  setVillage(items: readonly StandingAccessory[]) {
    this.#village = items;
    this.#orders = this.#orders.filter((order) => !order.done);
    this.#refresh();
  }
  /** Places of the village's roads; null while the tool is not in hand. */
  setSlots(slots: RoadAccessorySlots | null) {
    this.#slots = slots;
    this.#marked = '';
    this.#point(slots ? this.#pointed : null);
  }
  choose(kind: RoadAccessoryKind) {
    this.kind = kind;
    this.#spin = 0;
    this.#point(this.#pointed);
    this.deps.changed();
  }
  turn() {
    if (this.#carried) this.#carried.spin++;
    else this.#spin++;
    this.#point(this.#pointed);
    this.deps.changed();
  }
  down(point: Point | null) {
    if (!point || !this.#slots || this.uncertain) return;
    this.error = this.notice = null;
    const moving = this.#carried;
    if (moving) {
      const place = this.#placeAt(point, this.#taken);
      if (!place) return;
      this.#carried = null;
      this.#move(moving.item, { ...place, accessory: moving.item.accessory });
    } else {
      const change = this.#changeAt(point);
      if (change) this.#move(change.item, change.to);
      else {
        this.#drag = { places: [], last: null };
        this.#draw(point);
      }
    }
    this.#point(point);
  }
  move(point: Point | null) {
    if (point && this.#drag && !isQuarterRound(this.kind)) this.#draw(point);
    this.#point(point);
  }
  up(point: Point | null) {
    this.move(point);
    const places = this.#drag?.places;
    this.#drag = null;
    if (places?.length)
      this.#order({
        commandId: this.deps.uuid(),
        action: 'place',
        accessory: this.kind,
        places,
        expectedQuote: {
          stone: places.length * ROAD_ACCESSORY_PRICES[this.kind].stone,
          wood: places.length * ROAD_ACCESSORY_PRICES[this.kind].wood,
        },
      });
  }
  /** Drops the gesture in progress; without one, takes the accessory under the pointer: its shape
   * (`x:y`) first, else the closest one on the ground. */
  right(point: Point | null, shape?: string) {
    if (this.#drag || this.#carried) this.#drop();
    else if (this.#slots && !this.uncertain) this.#take(point, shape);
    this.#point(point);
  }
  cancel() {
    this.#drop();
    this.#point(null);
  }
  /** Removes the accessory in hand; false without one. */
  remove(): boolean {
    const item = this.#carried?.item;
    if (!item) return false;
    this.#carried = null;
    const { quarterX, quarterY } = item;
    this.#order({ commandId: this.deps.uuid(), action: 'remove', quarters: [{ quarterX, quarterY }] });
    this.#point(this.#pointed);
    return true;
  }
  retry() {
    if (!this.uncertain || this.busy) return;
    this.uncertain = false;
    void this.#send();
  }
  /** Leaves the village: what was not sent yet is not sent. */
  dispose() {
    clearTimeout(this.#settling);
    this.#drag = this.#carried = null;
    this.#orders = [];
    this.uncertain = false;
    this.#refresh();
    this.#point(null);
  }

  #drop() {
    if (!this.#drag && !this.#carried) return;
    this.#drag = this.#carried = null;
    this.#refresh();
  }
  #move(from: StandingAccessory, to: StandingAccessory) {
    const same =
      quarterKey(from) === quarterKey(to) && from.accessory === to.accessory && from.quarterTurns === to.quarterTurns;
    if (same) this.#refresh();
    else
      this.#order({
        commandId: this.deps.uuid(),
        action: 'move',
        from: { quarterX: from.quarterX, quarterY: from.quarterY },
        accessory: to.accessory,
        to: { quarterX: to.quarterX, quarterY: to.quarterY, quarterTurns: to.quarterTurns },
      });
  }
  #order(request: RoadAccessoriesRequest) {
    this.#orders.push({ request, done: false });
    this.#refresh();
    void this.#send();
  }
  async #send() {
    const order = this.#orders.find(({ done }) => !done);
    if (this.busy || this.uncertain || !order) return;
    this.busy = true;
    this.deps.changed();
    try {
      const result = await this.deps.command(order.request);
      order.done = true;
      const left = result.skipped?.length ?? 0;
      if (left) this.notice = left > 1 ? `${left} emplacements laissés de côté.` : 'Un emplacement laissé de côté.';
      // The village that comes with the answer replaces the order; it may have come before.
      clearTimeout(this.#settling);
      this.#settling = setTimeout(() => this.setVillage(this.#village), SETTLED_MS);
    } catch (reason) {
      const status = (reason as { status?: unknown } | null)?.status;
      this.error = reason instanceof Error ? reason.message : 'Commande impossible.';
      if (typeof status === 'number' && status < 500) this.#orders = this.#orders.filter((o) => o !== order);
      // Left behind with its village (`dispose`), it is not asked again.
      else this.uncertain = this.#orders.includes(order);
    } finally {
      this.busy = false;
    }
    this.#refresh();
    void this.#send();
  }
  #refresh() {
    const { world } = this.deps;
    let items = this.#village;
    for (const { request } of this.#orders) items = applyAccessoryOrder(items, request, world);
    if (this.#drag?.places.length)
      items = [...items, ...this.#drag.places.map((place) => ({ ...place, accessory: this.kind }))];
    const carried = this.#carried && quarterKey(this.#carried.item);
    if (carried) items = items.filter((item) => quarterKey(item) !== carried);
    this.#items = items;
    this.#taken = new Set(items.flatMap((item) => roadAccessoryQuarters(item, world).map(quarterKey)));
    const own = items === this.#village;
    if (!own || this.#drawn) this.deps.shown(own ? null : items);
    this.#drawn = !own;
    this.#marked = '';
    this.#point(this.#pointed);
    this.deps.changed();
  }

  /** Where the held accessory would stand, and how. */
  #placeAt(point: Point, taken: ReadonlySet<string>): RoadAccessoryPlace | null {
    const kind = this.held,
      spin = this.#carried?.spin ?? this.#spin,
      place = this.#slots?.snap(point, isRoadBench(kind), spin % 2 === 1, taken) ?? null;
    if (!place || !isQuarterRound(kind)) return place;
    return { ...place, quarterTurns: (this.#slots!.quarterTurns(place, kind, this.#items) + spin) % 4 };
  }
  /** The piece under the pointer that the held one would round, square or turn. */
  #changeAt(point: Point): { item: StandingAccessory; to: StandingAccessory } | null {
    const kind = this.kind,
      family = joinedFamily(kind);
    if (this.#carried || !family || !this.#slots) return null;
    const at = quarterKey(this.#slots.quarterAt(point)),
      item = this.#taken.has(at)
        ? this.#items.find((a) => quarterKey(a) === at && joinedFamily(a.accessory) === family)
        : undefined;
    if (!item || (item.accessory === kind && !isQuarterRound(kind))) return null;
    const quarterTurns =
      item.accessory === kind
        ? (item.quarterTurns + 1) % 4
        : isQuarterRound(kind)
          ? this.#slots.quarterTurns(item, kind, this.#items)
          : 0;
    return { item, to: { quarterX: item.quarterX, quarterY: item.quarterY, accessory: kind, quarterTurns } };
  }
  /** The press takes the free place shown by the ghost; the drag, only those it passes over. */
  #draw(point: Point) {
    const drag = this.#drag!,
      { world } = this.deps,
      from = drag.last ?? point,
      steps = Math.min(400, Math.ceil(Math.max(Math.abs(point.x - from.x), Math.abs(point.y - from.y))) || 1),
      taken = new Set(this.#taken);
    let added = false;
    for (let i = 1; i <= steps && drag.places.length < ROAD_ACCESSORIES_PER_COMMAND; i++) {
      const place = this.#placeAt(
        { x: from.x + ((point.x - from.x) * i) / steps, y: from.y + ((point.y - from.y) * i) / steps },
        drag.last ? new Set() : taken,
      );
      if (!place) continue;
      const keys = roadAccessoryQuarters({ ...place, accessory: this.kind }, world).map(quarterKey);
      if (keys.some((key) => taken.has(key))) continue;
      for (const key of keys) taken.add(key);
      drag.places.push(place);
      added = true;
    }
    drag.last = point;
    if (added) this.#refresh();
  }
  #take(point: Point | null, shape: string | undefined) {
    const { world } = this.deps,
      far = (item: StandingAccessory) => {
        const at = roadAccessoryCentre(item, world);
        return Math.hypot(
          8 * wrappedDistance(at.cellX, point!.x / 8, world.widthCells),
          8 * wrappedDistance(at.cellY, point!.y / 8, world.heightCells),
        );
      };
    let item = this.#items.find((a) => quarterKey(a) === shape);
    if (!item && point)
      item = this.#items.reduce<StandingAccessory | undefined>(
        (best, a) => (far(a) < (best ? far(best) : TAKE) ? a : best),
        undefined,
      );
    if (!item) return;
    this.error = this.notice = null;
    this.#carried = { item, spin: 0 };
    this.#refresh();
    // Held as it stood: its own place, chosen again, gives the same front.
    if (isRoadBench(item.accessory)) {
      const at = roadAccessoryCentre(item, world),
        place = this.#slots!.snap({ x: 8 * at.cellX, y: 8 * at.cellY }, true, false, this.#taken);
      this.#carried.spin = place?.quarterTurns === item.quarterTurns ? 0 : 1;
    } else if (isQuarterRound(item.accessory))
      this.#carried.spin = (item.quarterTurns - this.#slots!.quarterTurns(item, item.accessory, this.#items) + 4) % 4;
  }
  #point(point: Point | null) {
    this.#pointed = point;
    if (!point || !this.#slots) {
      this.#marked = '';
      this.deps.markers(null);
      this.deps.ghost(null);
      return;
    }
    const { world } = this.deps,
      centre = (item: StandingAccessory) => roadAccessoryCentre(item, world),
      at = quarterKey(this.#slots.quarterAt(point));
    if (this.#marked !== at) {
      this.#marked = at;
      this.deps.markers(
        this.#slots
          .near(point, HIGHLIGHT)
          .filter((q: RoadAccessoryQuarter) => !this.#taken.has(quarterKey(q)))
          .map((q) => centre({ ...q, accessory: 'brazier', quarterTurns: 0 })),
      );
    }
    const kind = this.held,
      place = this.#changeAt(point)?.to ?? this.#placeAt(point, this.#taken),
      spin = this.#carried?.spin ?? this.#spin;
    this.deps.ghost(
      place
        ? { ...centre({ ...place, accessory: kind }), snapped: true, kind, quarterTurns: place.quarterTurns }
        : {
            cellX: point.x / 8,
            cellY: point.y / 8,
            snapped: false,
            kind,
            quarterTurns: isRoadBench(kind) && spin % 2 ? 2 : 0,
          },
    );
  }
}

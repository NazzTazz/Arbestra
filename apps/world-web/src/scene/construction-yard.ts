import type { Rect } from './construction-format';

/**
 * Where the materials of one construction go in its village and how its carriers and mason walk
 * (docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §5, lot B). Pure: everything is in the building's own
 * frame (metres, origin at the body, before its rotation), and the village is only seen through the
 * three questions of `YardInput`. The same answers always give the same yard, so every player and
 * every reload sees the same one.
 */
export interface Point {
  x: number;
  z: number;
}
export type StockKind = 'stone' | 'wood';
export interface YardInput {
  /** Ground taken by the building, its scaffold and its ladders. */
  apron: Rect;
  /** Where a carrier hands its load over. */
  gates: readonly Point[];
  /** Which stocks the baked works carry. */
  stone: boolean;
  wood: boolean;
  /** Ground a body of this radius can stand on. */
  free(x: number, z: number, radius: number): boolean;
  /** A road cell or a displayed path. */
  path(x: number, z: number): boolean;
  height(x: number, z: number): number | null;
  /** The walk to leave between a stock and its nearest delivery point, when there is room to choose. */
  carry?: number;
}
/** A stock's centre; `turns` 1 lays it across. */
export interface StockPlace extends Point {
  turns: 0 | 1;
}
export interface Route {
  points: Point[];
  /** Distance from the start to each point. */
  at: number[];
  length: number;
}
export interface Carrier {
  /** From the stock to the gate. */
  route: Route;
  period: number;
  offset: number;
  /** Headings while picking a load up (the stock) and handing it over (the works). */
  pickFace: number;
  handFace: number;
}
/** How one carrier goes from stone to timber, in seconds from the moment the works do. */
export interface Turn {
  /** Its last stone is handed over. */
  leave: number;
  /** From there to the timber; null when it carries only one of them, or has no way between them. */
  walk: Route | null;
  /** It leaves the timber with its first load. */
  start: number;
}
export interface MasonPost extends Point {
  face: number;
}
export interface Yard {
  stone: StockPlace | null;
  wood: StockPlace | null;
  /** One list per phase: fetching stone, then timber. The same place in both is the same person. */
  carriers: { stone: Carrier[]; wood: Carrier[] };
  /** One per person. */
  turns: Turn[];
  /** `leave`: seconds from the moment the works turn to timber to the mason's walk over to it. */
  mason: { stone: MasonPost | null; wood: MasonPost | null; walk: Route | null; leave: number };
}

/** Nominal metres per second. */
export const CARRIER_SPEED = 1;
/** Two carriers, or a carrier and the mason, never come closer. */
export const CARRIER_GAP = 0.42;

const HALF = { stone: { x: 0.31, z: 0.25 }, wood: { x: 0.375, z: 0.6 } } as const;
const STEP = 0.25,
  REACH = 25,
  SIDE = 2 * REACH + 1,
  NODES = SIDE * SIDE;
const BODY = 0.2,
  OFF_APRON = 0.08;
/** A walking body keeps this far from a stock; who works at it stands within `BESIDE`. */
const CLEAR = 0.15,
  BESIDE = 0.45;
/** How far from the apron a stock may still be looked for when nothing against it is open. */
const RING = 1.6;
const MIN_CARRY = 1,
  ON_PATH = 100,
  UNEVEN = 0.04;
const HANDOVER = 0.6,
  REST = 1.5,
  PICK = 0.4,
  MIN_PERIOD = 5,
  SAMPLE = 0.1,
  MASON_WAIT = 0.5;
/** Shares of the period by which the second carrier may follow the first, best first. */
const OFFSETS = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8];

export function stockRect(kind: StockKind, place: StockPlace): Rect {
  const { x, z } = HALF[kind],
    hx = place.turns ? z : x,
    hz = place.turns ? x : z;
  return { x0: place.x - hx, x1: place.x + hx, z0: place.z - hz, z1: place.z + hz };
}
// Math.hypot is several times slower, and this module runs within a frame.
const norm = (x: number, z: number) => Math.sqrt(x * x + z * z);
export const rectGap = (x: number, z: number, r: Rect) =>
  norm(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
const overlaps = (a: Rect, b: Rect, margin: number) =>
  a.x0 < b.x1 + margin && a.x1 > b.x0 - margin && a.z0 < b.z1 + margin && a.z1 > b.z0 - margin;

// Read thousands of times a yard, often before the code is optimised: tables, not arithmetic.
const NODE_X = Float64Array.from({ length: NODES }, (_, n) => ((n % SIDE) - REACH) * STEP),
  NODE_Z = Float64Array.from({ length: NODES }, (_, n) => (Math.floor(n / SIDE) - REACH) * STEP);
/** The node at these grid steps from the centre, -1 outside the grid. */
const nodeAt = (i: number, j: number) =>
  i < -REACH || i > REACH || j < -REACH || j > REACH ? -1 : (j + REACH) * SIDE + i + REACH;
/** The node nearest to a point. */
const nodeNear = (p: Point) => nodeAt(Math.round(p.x / STEP), Math.round(p.z / STEP));

/** From a stock's centre node: the nodes under it, and those a worker stands on to work at it. */
interface Shape {
  under: Int32Array;
  beside: Int32Array;
}
/** A stock's centre keeps this many grid steps from the edge: its shape never leaves the grid. */
const EDGE = 5;
function shapeOf(kind: StockKind, turns: 0 | 1): Shape {
  const rect = stockRect(kind, { x: 0, z: 0, turns }),
    under: number[] = [],
    beside: number[] = [];
  for (let j = -EDGE; j <= EDGE; j++)
    for (let i = -EDGE; i <= EDGE; i++) {
      const gap = rectGap(i * STEP, j * STEP, rect);
      if (gap === 0) under.push(j * SIDE + i);
      else if (gap >= CLEAR && gap <= BESIDE) beside.push(j * SIDE + i);
    }
  return { under: Int32Array.from(under), beside: Int32Array.from(beside) };
}
const SHAPES = {
  stone: [shapeOf('stone', 0), shapeOf('stone', 1)],
  wood: [shapeOf('wood', 0), shapeOf('wood', 1)],
} as const;
/** Where a stock may be centred, from the works outwards so that equal places resolve towards them. */
const CENTRES = Int32Array.from(
  Array.from({ length: NODES }, (_, n) => n)
    .filter((n) => Math.max(Math.abs(NODE_X[n]!), Math.abs(NODE_Z[n]!)) <= (REACH - EDGE) * STEP)
    .sort(
      (a, b) =>
        Math.max(Math.abs(NODE_X[a]!), Math.abs(NODE_Z[a]!)) - Math.max(Math.abs(NODE_X[b]!), Math.abs(NODE_Z[b]!)) ||
        a - b,
    ),
);

/** Steps from the nearest start to each node, -1 if unreached, and the node it came from. */
interface Spread {
  steps: Int32Array;
  from: Int32Array;
}

class Ground {
  /** 0 not asked yet, 1 open, -1 closed: `free` is asked once per node. */
  readonly #open = new Int8Array(NODES);
  /** Under or against a placed stock: in the way of everything that walks. */
  readonly #taken = new Uint8Array(NODES);
  /** Another walker's way, kept clear for the time of one search. */
  readonly #avoided = new Uint8Array(NODES);
  readonly stocks: Rect[] = [];
  constructor(private readonly input: YardInput) {}
  walkable(n: number): boolean {
    if (n < 0) return false;
    if (!this.#open[n]) {
      const x = NODE_X[n]!,
        z = NODE_Z[n]!;
      // A body's half depth off the apron: nobody brushes a scaffold pole.
      this.#open[n] = rectGap(x, z, this.input.apron) >= OFF_APRON && this.input.free(x, z, BODY) ? 1 : -1;
    }
    return this.#open[n] === 1 && !this.#taken[n] && !this.#avoided[n];
  }
  /** Asks about every node, a few at a time: the searches then only read the answers. */
  *survey(): Generator<void> {
    for (let n = 0; n < NODES; n++) {
      this.walkable(n);
      if (n % 16 === 15) yield;
    }
  }
  take(stock: Rect): void {
    this.stocks.push(stock);
    for (let j = Math.floor((stock.z0 - CLEAR) / STEP); j * STEP <= stock.z1 + CLEAR; j++)
      for (let i = Math.floor((stock.x0 - CLEAR) / STEP); i * STEP <= stock.x1 + CLEAR; i++) {
        const n = nodeAt(i, j);
        if (n >= 0 && rectGap(i * STEP, j * STEP, stock) < CLEAR) this.#taken[n] = 1;
      }
  }
  avoid(way: readonly Point[]): void {
    this.#avoided.fill(0);
    const reach = Math.ceil(CARRIER_GAP / STEP);
    for (const p of way) {
      const i = Math.round(p.x / STEP),
        j = Math.round(p.z / STEP);
      for (let dj = -reach; dj <= reach; dj++)
        for (let di = -reach; di <= reach; di++) {
          const n = nodeAt(i + di, j + dj);
          if (n >= 0 && norm((i + di) * STEP - p.x, (j + dj) * STEP - p.z) < CARRIER_GAP) this.#avoided[n] = 1;
        }
    }
  }
  spread(starts: readonly number[]): Spread {
    const steps = new Int32Array(NODES).fill(-1),
      from = new Int32Array(NODES).fill(-1),
      queue = new Int32Array(NODES);
    let tail = 0,
      n = -1;
    const visit = (next: number) => {
      if (steps[next]! >= 0 || !this.walkable(next)) return;
      steps[next] = n < 0 ? 0 : steps[n]! + 1;
      from[next] = n;
      queue[tail++] = next;
    };
    for (const start of starts) if (start >= 0) visit(start);
    for (let head = 0; head < tail; head++) {
      n = queue[head]!;
      const column = n % SIDE;
      if (column > 0) visit(n - 1);
      if (column < SIDE - 1) visit(n + 1);
      if (n >= SIDE) visit(n - SIDE);
      if (n < NODES - SIDE) visit(n + SIDE);
    }
    return { steps, from };
  }
  /** Every sample of the straight line is on walkable ground. */
  clearLine(a: Point, b: Point): boolean {
    const length = norm(b.x - a.x, b.z - a.z);
    for (let d = SAMPLE; d < length; d += SAMPLE) {
      const f = d / length,
        x = a.x + (b.x - a.x) * f,
        z = a.z + (b.z - a.z) * f;
      if (!this.walkable(nodeAt(Math.round(x / STEP), Math.round(z / STEP)))) return false;
    }
    return true;
  }
  /** The way from `node` to the start of the spread, without the grid's stairs. */
  way(spread: Spread, node: number): Point[] {
    const nodes: Point[] = [];
    for (let n = node; n >= 0; n = spread.from[n]!) nodes.push({ x: NODE_X[n]!, z: NODE_Z[n]! });
    const points = [nodes[0]!];
    for (let at = 0; at < nodes.length - 1; ) {
      let next = nodes.length - 1;
      while (next > at + 1 && !this.clearLine(nodes[at]!, nodes[next]!)) next--;
      points.push(nodes[(at = next)]!);
    }
    return points;
  }
}

/** The open nodes along the outside of the apron or, between two other works, the nearest ones past
 * what stands against it. */
function ringOf(ground: Ground, apron: Rect): number[] {
  for (let out = OFF_APRON + STEP; out <= RING; out += STEP) {
    const nodes: number[] = [];
    for (let n = 0; n < NODES; n++) {
      const gap = rectGap(NODE_X[n]!, NODE_Z[n]!, apron);
      if (gap >= OFF_APRON && gap <= out && ground.walkable(n)) nodes.push(n);
    }
    if (nodes.length) return nodes;
  }
  return [];
}

/** Nodes a worker can stand on to work at this stock. */
function beside(kind: StockKind, place: StockPlace): number[] {
  const centre = nodeNear(place);
  return Array.from(SHAPES[kind][place.turns].beside, (delta) => centre + delta);
}
function samplesOf(rect: Rect): Point[] {
  const x = (rect.x0 + rect.x1) / 2,
    z = (rect.z0 + rect.z1) / 2;
  return [
    { x, z },
    { x: rect.x0, z: rect.z0 },
    { x: rect.x1, z: rect.z0 },
    { x: rect.x0, z: rect.z1 },
    { x: rect.x1, z: rect.z1 },
  ];
}

interface Placed {
  place: StockPlace;
  rect: Rect;
  access: number;
}
/** The nearest free place on foot that still leaves a carry to make, off paths and on level ground
 * first. `keep` stays clear. */
function* placeStock(
  input: YardInput,
  ground: Ground,
  kind: StockKind,
  field: Spread,
  keep: readonly Point[],
): Generator<void, Placed | null> {
  let best: Placed | null = null,
    score = Infinity;
  for (let c = 0; c < CENTRES.length; c++) {
    if (c % 32 === 31) yield;
    const n = CENTRES[c]!,
      x = NODE_X[n]!,
      z = NODE_Z[n]!;
    for (let turns = 0; turns < 2; turns++) {
      const { under, beside: around } = SHAPES[kind][turns]!;
      // Cheapest first: most places are no better than the one already found.
      let access = -1,
        steps = Infinity;
      for (let k = 0; k < around.length; k++) {
        const spot = n + around[k]!,
          walked = field.steps[spot]!;
        if (walked >= 0 && walked < steps) {
          access = spot;
          steps = walked;
        }
      }
      if (access < 0) continue;
      // Against its delivery point a stock would leave its carriers nothing to walk. Between equal
      // walks, stone goes to one side and timber to the other: room for both in a single cell.
      const walk = steps * STEP,
        cost =
          walk +
          Math.max(0, (input.carry ?? MIN_CARRY) - walk) * 2 +
          (kind === 'stone' ? x : -x) * 0.02 +
          Math.abs(z) * 0.01;
      if (cost >= score) continue;
      if (!under.every((delta) => ground.walkable(n + delta))) continue;
      const place = { x, z, turns: turns as 0 | 1 },
        rect = stockRect(kind, place);
      if (overlaps(rect, input.apron, 0.05) || ground.stocks.some((s) => overlaps(rect, s, 0.1))) continue;
      if (input.gates.some((g) => rectGap(g.x, g.z, rect) < BODY + CLEAR)) continue;
      if (keep.some((p) => rectGap(p.x, p.z, rect) < CLEAR)) continue;
      const samples = samplesOf(rect),
        heights = samples.map((p) => input.height(p.x, p.z));
      if (heights.some((h) => h === null)) continue;
      const uneven = Math.max(...(heights as number[])) - Math.min(...(heights as number[])),
        value =
          cost +
          (samples.some((p) => input.path(p.x, p.z)) ? ON_PATH : 0) +
          Math.max(0, uneven - UNEVEN) * ON_PATH * 0.2;
      if (value < score) {
        score = value;
        best = { place, rect, access };
      }
    }
  }
  return best;
}

function route(points: Point[]): Route {
  const at = [0];
  for (let i = 1; i < points.length; i++)
    at.push(at[i - 1]! + norm(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z));
  return { points, at, length: at[at.length - 1]! };
}

/** Position and heading at a distance along a route. */
export function alongRoute(
  path: Route,
  distance: number,
  out: { x: number; z: number; face: number },
): { x: number; z: number; face: number } {
  const { points, at } = path,
    d = Math.max(0, Math.min(path.length, distance));
  let i = 0;
  while (i < points.length - 2 && at[i + 1]! < d) i++;
  const a = points[i]!,
    b = points[i + 1] ?? a,
    span = (at[i + 1] ?? 0) - at[i]!,
    f = span > 0 ? (d - at[i]!) / span : 0;
  out.x = a.x + (b.x - a.x) * f;
  out.z = a.z + (b.z - a.z) * f;
  out.face = Math.atan2(b.x - a.x, b.z - a.z);
  return out;
}

/** A point every tenth of a metre along a route, both ends included. */
function samplesAlong(path: Route): Point[] {
  const points: Point[] = [],
    at = { x: 0, z: 0, face: 0 };
  for (let d = 0; d < path.length + SAMPLE; d += SAMPLE) {
    alongRoute(path, d, at);
    points.push({ x: at.x, z: at.z });
  }
  return points;
}

/** `value` brought between 0 and `period`. */
const wrap = (value: number, period: number) => ((value % period) + period) % period;

export interface CarrierPose {
  x: number;
  z: number;
  face: number;
  moving: boolean;
  loaded: boolean;
}
/** Where a carrier is at `seconds`: out with a load, hands it over, back, waits. */
export function carrierAt(carrier: Carrier, seconds: number, out: CarrierPose): CarrierPose {
  const { period, offset } = carrier,
    length = carrier.route.length,
    leg = length / CARRIER_SPEED,
    u = wrap(seconds + offset, period);
  if (u < leg) {
    alongRoute(carrier.route, u * CARRIER_SPEED, out);
    out.moving = true;
    out.loaded = true;
  } else if (u < leg + HANDOVER) {
    alongRoute(carrier.route, length, out);
    out.face = carrier.handFace;
    out.moving = false;
    out.loaded = u < leg + HANDOVER / 2;
  } else if (u < 2 * leg + HANDOVER) {
    alongRoute(carrier.route, length - (u - leg - HANDOVER) * CARRIER_SPEED, out);
    out.face += Math.PI;
    out.moving = true;
    out.loaded = false;
  } else {
    alongRoute(carrier.route, 0, out);
    out.face = carrier.pickFace;
    out.moving = false;
    out.loaded = u > period - PICK;
  }
  return out;
}

type Crew = Pick<Yard, 'carriers' | 'turns'>;
/** Where a carrier is `since` seconds after the works turn to timber (negative before), and which
 * stock it works for; null when it is not there. */
export function carrierDuring(crew: Crew, index: number, since: number, out: CarrierPose): StockKind | null {
  const stone = crew.carriers.stone[index],
    wood = crew.carriers.wood[index],
    turn = crew.turns[index];
  if (!turn) return null;
  if (stone && since < turn.leave) {
    carrierAt(stone, since, out);
    return 'stone';
  }
  if (!wood) return null;
  if (since >= turn.start) carrierAt(wood, since, out);
  else {
    if (!turn.walk) return null;
    const walked = (since - turn.leave) * CARRIER_SPEED;
    alongRoute(turn.walk, walked, out);
    out.moving = walked < turn.walk.length;
    if (!out.moving) out.face = wood.pickFace;
    out.loaded = since > turn.start - PICK;
  }
  return 'wood';
}

/** The first moment from `until` on at which a carrier waits by its last stock, empty-handed: it can stay
 * there for good. */
export function carrierRest({ carriers, turns }: Crew, index: number, until: number): number {
  const round = carriers.wood[index] ?? carriers.stone[index];
  if (!round) return until;
  const { period, offset, route } = round,
    back = (2 * route.length) / CARRIER_SPEED + HANDOVER + 0.05,
    from = carriers.wood[index] ? Math.max(until, turns[index]?.start ?? 0) : until,
    into = wrap(from + offset, period);
  return into >= back && into < period - PICK ? from : from + wrap(back - into, period);
}

const still = (): CarrierPose => ({ x: 0, z: 0, face: 0, moving: false, loaded: false });
function apart(a: Carrier, b: Carrier): boolean {
  const p = still(),
    q = still();
  for (let t = 0; t < a.period; t += SAMPLE) {
    carrierAt(a, t, p);
    carrierAt(b, t, q);
    if (norm(p.x - q.x, p.z - q.z) < CARRIER_GAP) return false;
  }
  return true;
}

const towards = (from: Point, to: Point) => Math.atan2(to.x - from.x, to.z - from.z);
const centre = (rect: Rect): Point => ({ x: (rect.x0 + rect.x1) / 2, z: (rect.z0 + rect.z1) / 2 });

/** One carrier per delivery point, two at most, never in each other's way. */
function* carriersOf(
  input: YardInput,
  ground: Ground,
  spots: readonly number[],
  rect: Rect,
  gates: readonly number[],
): Generator<void, Carrier[]> {
  /** The shortest walk from these spots to one of the wanted delivery points. */
  const shortest = (from: readonly number[], wanted: (gate: number) => boolean) => {
    const field = ground.spread(from);
    let gate = -1,
      steps = Infinity;
    gates.forEach((node, g) => {
      const walked = node < 0 ? -1 : field.steps[node]!;
      if (wanted(g) && walked >= 0 && walked < steps) {
        gate = g;
        steps = walked;
      }
    });
    if (gate < 0) return null;
    return { gate, points: [...ground.way(field, gates[gate]!).reverse(), input.gates[gate]!] };
  };
  const first = shortest(spots, () => true);
  if (!first) return [];
  yield;
  const chosen = [first],
    lead = route(first.points),
    start = lead.points[0]!,
    elsewhere = (gate: number) => gate !== first.gate,
    apartSpots = spots.filter((n) => norm(NODE_X[n]! - start.x, NODE_Z[n]! - start.z) >= CARRIER_GAP);
  // The second one goes round the first one's way when it can.
  ground.avoid(samplesAlong(lead));
  const clear = shortest(spots, elsewhere);
  ground.avoid([]);
  yield;
  const second = clear ?? shortest(apartSpots, elsewhere) ?? shortest(spots, elsewhere);
  yield;
  if (second) chosen.push(second);
  const routes = chosen.map((o) => route(o.points)),
    longest = Math.max(...routes.map((r) => r.length)),
    period = Math.max(MIN_PERIOD, (2 * longest) / CARRIER_SPEED + HANDOVER + REST);
  const carriers: Carrier[] = routes.map((r) => ({
    route: r,
    period,
    offset: 0,
    pickFace: towards(r.points[0]!, centre(rect)),
    handFace: towards(r.points[r.points.length - 1]!, { x: 0, z: 0 }),
  }));
  const [leader, follower] = carriers;
  if (!follower) return carriers;
  for (const share of OFFSETS) {
    follower.offset = share * period;
    if (apart(leader!, follower)) return carriers;
    yield;
  }
  return [leader!];
}

/** When the last of these carriers is at its timber round. */
const turned = (crew: Crew) => Math.max(0, ...crew.turns.map((turn) => turn.start));
/** The least distance between the two carriers while they turn to timber or, given the mason's walk and
 * when it begins, between the mason and either of them; gives up at `floor`. */
function closest(crew: Crew, floor: number, walk: Route | null = null, leave = 0): number {
  const p = still(),
    q = still(),
    m = still(),
    end = Math.max(turned(crew), walk ? leave + walk.length / CARRIER_SPEED : 0);
  let least = Infinity;
  for (let t = Math.min(0, ...crew.turns.map((turn) => turn.leave)); t < end && least > floor; t += SAMPLE) {
    const first = carrierDuring(crew, 0, t, p),
      second = carrierDuring(crew, 1, t, q);
    if (walk) {
      alongRoute(walk, (t - leave) * CARRIER_SPEED, m);
      if (first) least = Math.min(least, norm(p.x - m.x, p.z - m.z));
      if (second) least = Math.min(least, norm(q.x - m.x, q.z - m.z));
    } else if (first && second) least = Math.min(least, norm(p.x - q.x, p.z - q.z));
  }
  return least;
}
/** The first choice that keeps people apart, or else the one that keeps them furthest. */
function* clearest<T>(choices: readonly T[], gap: (choice: T, floor: number) => number): Generator<void, T> {
  let best: T = choices[0]!,
    widest = -1;
  for (const choice of choices) {
    const least = gap(choice, widest);
    if (least > widest) {
      best = choice;
      widest = least;
    }
    if (widest > CARRIER_GAP - SAMPLE / 2) break;
    yield;
  }
  return best;
}

/**
 * From stone to timber on foot: after its last delivery each carrier walks to the timber and waits
 * there for its round. Both rounds are set already, one carrier against the other; what is left to
 * choose is who takes which and when they begin: the sooner the better.
 */
function* turnToTimber(ground: Ground, stone: readonly Carrier[], wood: readonly Carrier[]): Generator<void, Crew> {
  const handed = (c: Carrier) => c.route.length / CARRIER_SPEED + HANDOVER,
    // The first carrier's last delivery ends as the works turn, the other's just before.
    lag = stone[0] ? handed(stone[0]) : 0,
    rounds = stone.map((c) => ({ ...c, offset: c.offset + lag })),
    leaves = rounds.map((c) => 0 - wrap(c.offset - handed(c), c.period)),
    ways: Array<Array<Route | null>> = rounds.map(() => []);
  if (stone.length)
    for (const { route: to } of wood) {
      const field = ground.spread([nodeNear(to.points[0]!)]);
      yield;
      for (const [k, { route: from }] of rounds.entries()) {
        const [last, gate] = from.points.slice(-2),
          node = nodeNear(last!);
        ways[k]!.push(field.steps[node]! < 0 ? null : route([gate!, ...ground.way(field, node)]));
        yield;
      }
    }
  const plan = (swapped: boolean, late: number) => {
    const s = rounds.map((_, k) => k),
      w = wood.map((_, k) => k);
    if (swapped) (w.length < s.length ? s : w).reverse();
    const carriers = {
        stone: s.map((k) => rounds[k]!),
        wood: w.map((k) => ({ ...wood[k]!, offset: wood[k]!.offset + late })),
      },
      turns = Array.from({ length: Math.max(s.length, w.length) }, (_, k): Turn => {
        const leave = leaves[s[k]!] ?? 0,
          walk = ways[s[k]!]?.[w[k]!] ?? null,
          round = carriers.wood[k],
          ready = leave + (walk ? walk.length / CARRIER_SPEED + PICK : 0);
        return { leave, walk, start: round ? ready + wrap(-ready - round.offset, round.period) : leave };
      });
    return { carriers, turns };
  };
  // Without stone, timber is carried from the start.
  if (!stone.length || !wood.length) {
    const { carriers, turns } = plan(false, 0);
    return { carriers, turns: stone.length ? turns : turns.map((turn) => ({ ...turn, start: 0 })) };
  }
  const plans = [];
  for (let late = 0; late < wood[0]!.period; late += 2 * SAMPLE) plans.push(plan(false, late), plan(true, late));
  plans.sort((a, b) => turned(a) - turned(b));
  yield;
  return yield* clearest(plans, closest);
}

/** Standing against the stock, out of every carrier's way. */
function masonPost(
  input: YardInput,
  ground: Ground,
  spots: readonly number[],
  rect: Rect,
  field: Spread,
  carriers: readonly Carrier[],
): (MasonPost & { node: number }) | null {
  const walked = carriers.flatMap((c) => samplesAlong(c.route)),
    middle = centre(rect);
  let best: (MasonPost & { node: number }) | null = null,
    score = Infinity;
  for (const n of spots) {
    const x = NODE_X[n]!,
      z = NODE_Z[n]!;
    if (field.steps[n]! < 0 || !ground.walkable(n)) continue;
    if (walked.some((p) => norm(p.x - x, p.z - z) < CARRIER_GAP)) continue;
    const value = norm(x - middle.x, z - middle.z) + (input.path(x, z) ? ON_PATH : 0);
    if (value < score) {
      score = value;
      best = { x, z, face: towards({ x, z }, middle), node: n };
    }
  }
  return best;
}

/** The whole yard at once. */
export function buildYard(input: YardInput): Yard {
  const steps = yardSteps(input);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** The same, in short steps to spread over several frames: tens of milliseconds in all.
 * Nothing free: no stock, no carrier, no mason; the two builders work alone. */
export function* yardSteps(input: YardInput): Generator<void, Yard> {
  const ground = new Ground(input);
  yield* ground.survey();
  const gates = input.gates.map((gate) => {
      let best = -1,
        near = 2 * STEP;
      const i = Math.round(gate.x / STEP),
        j = Math.round(gate.z / STEP);
      for (let dj = -2; dj <= 2; dj++)
        for (let di = -2; di <= 2; di++) {
          const n = nodeAt(i + di, j + dj),
            gap = norm((i + di) * STEP - gate.x, (j + dj) * STEP - gate.z);
          if (gap <= near && ground.walkable(n)) {
            near = gap;
            best = n;
          }
        }
      return best;
    }),
    // Where no delivery point can be walked from, a stock still stands by the works.
    around = ringOf(ground, input.apron),
    placed: Partial<Record<StockKind, { place: StockPlace; rect: Rect }>> = {},
    keep: Point[] = [];
  for (const kind of ['stone', 'wood'] as const) {
    if (!input[kind]) continue;
    let field = ground.spread(gates),
      stock = yield* placeStock(input, ground, kind, field, keep);
    if (!stock) {
      field = ground.spread(around);
      stock = yield* placeStock(input, ground, kind, field, keep);
    }
    yield;
    if (!stock) continue;
    // The next stock leaves the way to this one open.
    keep.push(...ground.way(field, stock.access));
    ground.take(stock.rect);
    placed[kind] = stock;
  }
  const spots = {
      stone: placed.stone ? beside('stone', placed.stone.place) : [],
      wood: placed.wood ? beside('wood', placed.wood.place) : [],
    },
    carriers = {
      stone: placed.stone ? yield* carriersOf(input, ground, spots.stone, placed.stone.rect, gates) : [],
      wood: placed.wood ? yield* carriersOf(input, ground, spots.wood, placed.wood.rect, gates) : [],
    };
  yield;
  const field = ground.spread([...gates, ...around]),
    stonePost = placed.stone ? masonPost(input, ground, spots.stone, placed.stone.rect, field, carriers.stone) : null;
  yield;
  const woodPost = placed.wood ? masonPost(input, ground, spots.wood, placed.wood.rect, field, carriers.wood) : null;
  yield;
  const crew = yield* turnToTimber(ground, carriers.stone, carriers.wood);
  let walk: Route | null = null,
    leave = 0;
  if (stonePost && woodPost) {
    const over = () => {
      const back = ground.spread([woodPost.node]);
      return back.steps[stonePost.node]! < 0 ? null : route(ground.way(back, stonePost.node));
    };
    // Round the carriers' ways when there is room, across them otherwise.
    ground.avoid(
      [...crew.carriers.wood.map((c) => c.route), ...crew.turns.map((turn) => turn.walk)].flatMap((way) =>
        way ? samplesAlong(way) : [],
      ),
    );
    walk = over();
    ground.avoid([]);
    yield;
    walk ??= over();
  }
  yield;
  if (walk) {
    // The mason lets the carriers go by.
    const until = turned(crew) + (carriers.wood[0]?.period ?? 0),
      moments = Array.from({ length: Math.floor(until / MASON_WAIT) + 1 }, (_, k) => k * MASON_WAIT);
    leave = yield* clearest(moments, (moment, floor) => closest(crew, floor, walk, moment));
  }
  const post = (p: (MasonPost & { node: number }) | null) => p && { x: p.x, z: p.z, face: p.face };
  return {
    stone: placed.stone?.place ?? null,
    wood: placed.wood?.place ?? null,
    ...crew,
    mason: { stone: post(stonePost), wood: post(woodPost), walk, leave },
  };
}

/**
 * Which builders to keep off (0 works on -x, 1 on +x): an older construction next door already has
 * its own in the passage between the two walls. `neighbours` are the aprons of those constructions
 * in this building's frame.
 */
export function sharedSides(apron: Rect, neighbours: readonly Rect[]): [boolean, boolean] {
  const hidden: [boolean, boolean] = [false, false],
    own = centre(apron);
  for (const other of neighbours) {
    if (!overlaps(apron, other, 0)) continue;
    const dx = (other.x0 + other.x1) / 2 - own.x,
      dz = (other.z0 + other.z1) / 2 - own.z;
    // In front, behind or cornerwise, nobody shares a passage.
    if (Math.abs(dx) > Math.abs(dz) + 0.1) hidden[dx < 0 ? 0 : 1] = true;
  }
  return hidden;
}

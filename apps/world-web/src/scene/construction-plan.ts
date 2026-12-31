/**
 * Offline construction compiler, the plan of a building: the order its pieces
 * are set, its scaffold and the two builders' tracks. Pure: no scene. Never
 * imported by the player application.
 * docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §5, lot A.
 */
import {
  Gesture,
  NEVER,
  TRACK_STEP,
  type BuilderTrack,
  type ConstructionSiteData,
  type PieceTiming,
  type Rect,
} from './construction-format';
import { settle } from './construction-support';

export type Category = 'wall' | 'floor' | 'frame' | 'ceiling' | 'rafter' | 'lath' | 'covering' | 'finish' | 'tree';

/** One piece of the model, in the building's frame; the plan dates it. */
export interface Piece {
  name: string;
  category: Category;
  /** Cut from stone: stocked on the pallet rather than with the timber. */
  stone: boolean;
  /** Centre, half extents and lowest point. */
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  low: number;
  birth: number;
  death: number;
  from: PieceTiming['from'];
  /** Flight duration factors, on arrival and on removal. */
  slow: number;
  cut: number;
}

/** A box the plan adds: scaffold, plank or stock. */
export interface Box {
  name: string;
  sx: number;
  sy: number;
  sz: number;
  x: number;
  y: number;
  z: number;
  birth: number;
  death: number;
  from: PieceTiming['from'];
  cut: number;
}

/** Height of one scaffold lift. */
const LIFT = 0.56;
/** The scaffold stands this far outside the walking line. */
const SCAFFOLD_OUT = 0.26;
/** Along a z façade from its middle: the ladder, and landings alternating on both sides of it. */
const LADDER_ALONG = 0.63;
const landingAlong = (level: number) => (level % 2 ? 1.02 : 0.24);
/** Room a builder takes, for the collision control. */
export const BUILDER = { height: 0.75, halfWidth: 0.19, halfDepth: 0.115 } as const;
/**
 * A neighbour's wall starts 1.66 from the centre: everything off a z façade
 * stays short of it. The walking line clears the roof, and the sills and log
 * ends by a builder turned any way (0.222).
 */
const Z_OFFSET = { pastRoof: 0.17, pastWall: 0.23 };
/** Outwards from the walking line of a z façade: the ladder clears a turned
 * builder, the climbing builder clears the ladder. */
const LADDER_OUT = 0.245;
const CLIMB_OUT = 0.381;
/** A landing hangs on a rail in the ladder's plane, from the ladder to an
 * upright clear of the way out: the façade's middle post, or its own post
 * `aside` of an outer landing. Its planks cantilever outwards. */
const LANDING = { boards: [0.285, 0.37, 0.455], boardDepth: 0.08, rail: 0.245, aside: 0.22, reach: 0.498 };
/** Half the distance between the two rails of a ladder. */
const LADDER_HALF = 0.13;
/** Posts and ladders standing on the ground go this far below it: a neighbour's ground may be lower. */
const SUNK = 0.5;

export function category(piece: string): Category {
  // The roof of a gable set across another one.
  const name = piece.replace(/^gable-/, '');
  if (/tree/.test(name)) return 'tree';
  if (/^hall-(tie|rafter|king-post|strut|peg|ridge-purlin)/.test(name)) return 'frame';
  if (/parquet/.test(name)) return 'floor';
  if (/flat-ceiling|ceiling-hay/.test(name)) return 'ceiling';
  if (/^hall-(purlin|chevron)/.test(name)) return 'rafter';
  if (/^hall-lath/.test(name)) return 'lath';
  if (/roof|plank-nail|board-ridge/.test(name)) return 'covering';
  if (/door|trim|sill|glass|pane/.test(name)) return 'finish';
  return 'wall';
}

const boundsOf = (pieces: readonly Piece[]): Rect => ({
  x0: Math.min(...pieces.map((p) => p.x - p.hx)),
  x1: Math.max(...pieces.map((p) => p.x + p.hx)),
  z0: Math.min(...pieces.map((p) => p.z - p.hz)),
  z1: Math.max(...pieces.map((p) => p.z + p.hz)),
});
const grow = (r: Rect, x: number, z = x): Rect => ({ x0: r.x0 - x, x1: r.x1 + x, z0: r.z0 - z, z1: r.z1 + z });
const union = (rects: readonly Rect[]): Rect => ({
  x0: Math.min(...rects.map((r) => r.x0)),
  x1: Math.max(...rects.map((r) => r.x1)),
  z0: Math.min(...rects.map((r) => r.z0)),
  z1: Math.max(...rects.map((r) => r.z1)),
});

/** The line a builder walks to work on a wall, from its ladder on. */
export interface Walkway {
  readonly length: number;
  /** Distances at which it turns. */
  readonly corners: readonly number[];
  /** The point at that distance, with its outward normal. */
  at(sign: number, along: number): { x: number; z: number; nx: number; nz: number };
  /** Where one stands to work on a piece at (x, z). */
  project(sign: number, x: number, z: number): number;
}

/** The half ring one builder walks: middle of the z0 façade, corner, long side,
 * corner, middle of the z1 façade. `sign` picks the half, `along` the distance. */
export class Lane implements Walkway {
  readonly ring: Rect;
  readonly middle: number;
  readonly halfWidth: number;
  readonly depth: number;
  readonly length: number;
  readonly corners: readonly number[];
  constructor(
    readonly wall: Rect,
    offsetX: number,
    offsetZ: number,
  ) {
    this.ring = grow(wall, offsetX, offsetZ);
    this.middle = (wall.x0 + wall.x1) / 2;
    this.halfWidth = this.ring.x1 - this.middle;
    this.depth = this.ring.z1 - this.ring.z0;
    this.length = 2 * this.halfWidth + this.depth;
    this.corners = [this.halfWidth, this.halfWidth + this.depth];
  }
  at(sign: number, along: number) {
    if (along < this.halfWidth) return { x: this.middle + sign * along, z: this.ring.z0, nx: 0, nz: -1 };
    if (along < this.halfWidth + this.depth)
      return { x: this.middle + sign * this.halfWidth, z: this.ring.z0 + along - this.halfWidth, nx: sign, nz: 0 };
    return { x: this.middle + sign * (this.length - along), z: this.ring.z1, nx: 0, nz: 1 };
  }
  project(sign: number, x: number, z: number) {
    const toFront = z - this.wall.z0,
      toBack = this.wall.z1 - z,
      toSide = sign > 0 ? this.wall.x1 - x : x - this.wall.x0,
      across = Math.abs(x - this.middle);
    const along =
      toSide <= Math.min(toFront, toBack) ? this.side(z) : toFront <= toBack ? across : this.length - across;
    return this.clamp(along);
  }
  /** The point of the long side level with `z`. */
  side(z: number) {
    return this.halfWidth + Math.max(0.05, Math.min(this.depth - 0.05, z - this.ring.z0));
  }
  clamp(along: number) {
    return Math.max(0.24, Math.min(this.length - 0.24, along));
  }
}

/** One storey footprint: a body set back above another is a second tier. */
export interface Tier {
  wall: Rect;
  /** Heights the crew works from: the ground, then the scaffold lifts. */
  levels: number[];
  pieces: Piece[];
  lane: Lane;
  floating: boolean;
  pitched: boolean;
  /** Ladders on the z0 façade only: the other one has no room for them. */
  front?: boolean;
  ground: (x: number, z: number) => number;
}
/** A detached building: it gets its own crew, scaffold and apron. */
export interface Body {
  tiers: Tier[];
  plinth: Piece[];
  around: Piece[];
  removed: Piece[];
  apron: Rect;
  /** Lowest roof frame of the model being removed. */
  oldTop: number;
}

const MASONRY = /^(factory-(stone|log|beam)|hall-cut-stone-block)$/;

interface Shell {
  masonry: Piece[];
  bounds: Rect;
  pieces: Piece[];
}

/** Masonry that touches makes one body; every other piece joins the nearest. */
function shellsOf(pieces: readonly Piece[]): Shell[] {
  const masonry = pieces.filter((p) => MASONRY.test(p.name)),
    root = masonry.map((_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]!]!;
    return i;
  };
  const west = (p: Piece) => p.x - p.hx;
  const order = masonry.map((_, i) => i).sort((a, b) => west(masonry[a]!) - west(masonry[b]!));
  for (let a = 0; a < order.length; a++)
    for (let b = a + 1; b < order.length; b++) {
      const p = masonry[order[a]!]!,
        q = masonry[order[b]!]!;
      if (west(q) > p.x + p.hx + 0.15) break;
      if (Math.abs(p.z - q.z) < p.hz + q.hz + 0.15) root[find(order[a]!)] = find(order[b]!);
    }
  const groups = new Map<number, Piece[]>();
  masonry.forEach((p, i) => {
    const key = find(i);
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(p);
  });
  const shells: Shell[] = [...groups.values()].map((group) => ({
    masonry: group,
    bounds: boundsOf(group),
    pieces: [],
  }));
  for (const p of pieces) {
    if (p.category === 'tree') continue;
    let best = shells[0]!,
      far = Infinity;
    for (const shell of shells) {
      const { x0, x1, z0, z1 } = shell.bounds,
        distance = Math.max(0, x0 - p.x, p.x - x1) + Math.max(0, z0 - p.z, p.z - z1);
      if (distance < far) {
        far = distance;
        best = shell;
      }
    }
    best.pieces.push(p);
  }
  return shells;
}

/** Height from which the masonry steps back by more than half a metre. */
function setbackHeight({ masonry, bounds }: Shell, base: number) {
  const course = (p: Piece) => Math.round((p.low - base) / 0.14);
  for (const from of [...new Set(masonry.map(course))].sort((a, b) => a - b)) {
    const above = boundsOf(masonry.filter((p) => course(p) >= from));
    if (
      above.x0 - bounds.x0 > 0.5 ||
      bounds.x1 - above.x1 > 0.5 ||
      above.z0 - bounds.z0 > 0.5 ||
      bounds.z1 - above.z1 > 0.5
    )
      return base + from * 0.14;
  }
  return Infinity;
}

function tierOf(
  pieces: Piece[],
  wall: Rect,
  foot: number,
  support: readonly Piece[],
  floating: boolean,
  removed: readonly Piece[],
): Tier {
  const ground = (x: number, z: number) =>
    support.reduce(
      (y, p) => (Math.abs(p.x - x) < p.hx + 0.03 && Math.abs(p.z - z) < p.hz + 0.03 ? Math.max(y, p.y + p.hy) : y),
      0,
    );
  const roofs = [...pieces, ...removed].filter((p) => ['covering', 'rafter', 'lath'].includes(p.category)),
    roof = roofs.length ? boundsOf(roofs) : wall;
  const trim = pieces.filter((p) => p.category === 'finish'),
    face = trim.length ? boundsOf(trim) : wall;
  const overX = (r: Rect) => Math.max(wall.x0 - r.x0, r.x1 - wall.x1),
    overZ = (r: Rect) => Math.max(wall.z0 - r.z0, r.z1 - wall.z1);
  const lane = new Lane(
    wall,
    Math.max(0.3, overX(roof) + 0.17),
    Math.max(overZ(roof) + Z_OFFSET.pastRoof, Math.max(0, overZ(face)) + Z_OFFSET.pastWall),
  );
  const top = Math.max(...pieces.filter((p) => MASONRY.test(p.name)).map((p) => p.y + p.hy));
  const levels = floating ? [0, foot + 0.24] : [foot < 0.1 ? 0 : foot];
  while (levels.at(-1)! + LIFT + 0.14 < top) levels.push(levels.at(-1)! + LIFT);
  const pitched = pieces.some((p) => p.name === 'hall-roof-plank');
  return { wall, levels, pieces, lane, floating, pitched, ground };
}

function bodyOf(shell: Shell, removed: Piece[]): Body {
  const { masonry, bounds, pieces } = shell,
    base = Math.min(...masonry.map((p) => p.low)),
    split = setbackHeight(shell, base);
  const upper = masonry.filter((p) => p.low >= split - 0.02),
    upperBounds = upper.length ? boundsOf(upper) : null;
  const plinth = base > 0.1 ? pieces.filter((p) => p.y + p.hy <= base + 0.01) : [];
  const around = pieces.filter(
    (p) =>
      p.category === 'wall' &&
      !plinth.includes(p) &&
      (p.z - p.hz < bounds.z0 - 0.3 ||
        p.z + p.hz > bounds.z1 + 0.3 ||
        p.x - p.hx < bounds.x0 - 0.3 ||
        p.x + p.hx > bounds.x1 + 0.3),
  );
  const rest = pieces.filter((p) => !plinth.includes(p) && !around.includes(p));
  const high = upperBounds
    ? rest.filter(
        (p) =>
          p.low >= split - 0.02 &&
          p.x > upperBounds.x0 - 0.35 &&
          p.x < upperBounds.x1 + 0.35 &&
          p.z > upperBounds.z0 - 0.35 &&
          p.z < upperBounds.z1 + 0.35,
      )
    : [];
  const tiers: Tier[] = [],
    below = [...plinth];
  const storeys = [
    {
      list: rest.filter((p) => !high.includes(p)),
      wall: upperBounds ? boundsOf(masonry.filter((p) => !upper.includes(p))) : bounds,
      foot: base,
    },
    { list: high, wall: upperBounds, foot: split },
  ];
  for (const { list, wall, foot } of storeys) {
    if (!wall || !list.length) continue;
    tiers.push(tierOf(list, wall, foot, below.slice(), tiers.length > 0, removed));
    below.push(...list, ...around);
  }
  const oldTop = removed.length ? Math.min(...removed.filter((p) => p.category === 'frame').map((p) => p.low)) : 0;
  const apron = union([
    boundsOf([...plinth, ...around, ...rest]),
    ...(plinth.length ? [grow(boundsOf([...plinth, ...around]), 0.6)] : []),
    ...tiers.map((tier) => grow(tier.lane.ring, SCAFFOLD_OUT + 0.05, LANDING.reach)),
  ]);
  return { tiers, plinth, around, removed, apron, oldTop };
}

/** Separates the buildings that do not touch, then their set-back storeys. */
export function bodiesOf(pieces: Piece[], removed: Piece[]): Body[] {
  return shellsOf(pieces).map((shell) => bodyOf(shell, removed));
}

export type Pair<T> = [T, T];
/** Builder 0 works on -x, builder 1 on +x. */
const BUILDERS = [0, 1] as const;
export type BuilderIndex = (typeof BUILDERS)[number];
export const SIGN = [-1, 1] as const;
export const both = <T>(make: (builder: BuilderIndex) => T): Pair<T> => [make(0), make(1)];

export interface Point {
  x: number;
  y: number;
  z: number;
}
/** Where a builder stands, what they look at, and how far along the lane. */
export interface Spot extends Point {
  tx: number;
  ty: number;
  tz: number;
  along: number;
}
export type Height = (x: number, z: number) => number;
/** Where a moving builder looks: ahead, at what they looked at before, or along ±z. */
type Look = 'ahead' | 'previous' | -1 | 1;

type Step =
  | {
      kind: 'work';
      phase: string;
      gesture: Gesture;
      /** Seconds it takes at least, and its share of the spare time. */
      min: number;
      weight: number;
      pieces: Pair<Piece[]>;
      removes: boolean;
      at: (builder: BuilderIndex, progress: number) => Spot;
    }
  | { kind: 'move'; gesture: Gesture; legs: Pair<Point[]>; look: Look }
  | { kind: 'wait'; seconds: number }
  | { kind: 'mark'; run: (time: number) => void };
type Work = Extract<Step, { kind: 'work' }>;

/** Each builder takes their side; the pieces astride the middle alternate. */
export function split(
  pieces: readonly Piece[],
  middle: number,
  order: (builder: BuilderIndex, piece: Piece) => number,
): Pair<Piece[]> {
  const sides: Pair<Piece[]> = [[], []];
  let astride = 0;
  for (const p of pieces)
    sides[Math.abs(p.x - middle) < 0.06 ? ((astride++ % 2) as BuilderIndex) : p.x < middle ? 0 : 1].push(p);
  return both((builder) =>
    sides[builder]
      .map((piece) => ({ piece, rank: order(builder, piece) }))
      .sort((a, b) => a.rank - b.rank)
      .map((entry) => entry.piece),
  );
}

/** Moving average, so a builder glides along rather than jumps from piece to piece. */
function smoothed(rows: readonly number[][], reach: number) {
  return rows.map((row, i) =>
    row.map((_, axis) => {
      let sum = 0,
        count = 0;
      for (let j = Math.max(0, i - reach); j <= Math.min(rows.length - 1, i + reach); j++) {
        sum += rows[j]![axis]!;
        count++;
      }
      return sum / count;
    }),
  );
}

interface WorkOrder {
  phase: string;
  gesture: Gesture;
  groups: Pair<Piece[]>;
  /** Coordinates of the builder's place for a piece, turned into a spot by `spot`. */
  where: (builder: BuilderIndex, piece: Piece) => number[];
  spot: (builder: BuilderIndex, coords: number[]) => Spot;
  min: number;
  weight: number;
  removes: boolean;
  /** Share of the pieces the place is averaged over. */
  smoothing: number;
}

export function workStep({ groups, where, spot, smoothing, ...step }: WorkOrder): Work | null {
  if (!groups[0].length && !groups[1].length) return null;
  const places = both((builder) => {
    // A builder with nothing to set shadows the other one.
    const source = groups[builder].length ? groups[builder] : groups[1 - builder]!;
    return smoothed(
      source.map((p) => where(builder, p)),
      Math.max(1, Math.round(source.length * smoothing)),
    );
  });
  const at = (builder: BuilderIndex, progress: number) => {
    const rows = places[builder],
      cursor = Math.max(0, Math.min(rows.length - 1, progress * rows.length - 0.5)),
      i = Math.min(rows.length - 1, Math.floor(cursor)),
      j = Math.min(rows.length - 1, i + 1);
    const here = spot(
      builder,
      rows[i]!.map((value, axis) => value + (rows[j]![axis]! - value) * (cursor - i)),
    );
    const group = groups[builder],
      piece = group[Math.min(group.length - 1, Math.floor(progress * group.length))];
    if (piece) {
      here.tx = piece.x;
      here.ty = piece.y;
      here.tz = piece.z;
    }
    return here;
  };
  return { kind: 'work', pieces: groups, at, ...step };
}

/** The pitched roof the builders stand on, fitted on its boards. */
export interface Roof {
  /** The ridge; distances `u` start from it. */
  middle: number;
  /** Nearest the ridge a builder stands. */
  clear: number;
  height: (u: number, builder: BuilderIndex) => number;
  edge: Pair<number>;
}
export function roofOf(pieces: readonly Piece[], middle: number, clear = 0.28, name = 'hall-roof-plank'): Roof {
  const boards = pieces.filter((p) => p.name === name),
    across = boards.map((p) => Math.abs(p.x - middle)),
    meanAcross = across.reduce((a, b) => a + b, 0) / boards.length,
    meanHeight = boards.reduce((a, p) => a + p.y, 0) / boards.length;
  const fall =
    -across.reduce((a, u, i) => a + (u - meanAcross) * (boards[i]!.y - meanHeight), 0) /
    across.reduce((a, u) => a + (u - meanAcross) ** 2, 0);
  const edge = Math.max(...boards.map((p) => Math.abs(p.x - middle) + p.hx));
  return { middle, clear, height: (u) => meanHeight + fall * (meanAcross - u) + 0.045, edge: [edge, edge] };
}

/** One scaffold lift: posts, rails, ladders and landings. It stays until the strike. */
function scaffoldLift(tier: Tier, level: number, at: number): Box[] {
  const { lane, levels, ground } = tier,
    top = levels[level]!,
    low = level > 1 ? levels[level - 1]! : null;
  const lift: Box[] = [];
  const put = (name: string, sx: number, sy: number, sz: number, x: number, y: number, z: number) =>
    lift.push({
      name,
      sx,
      sy,
      sz,
      x,
      y,
      z,
      birth: at + lift.length * 0.006,
      death: NEVER,
      from: [0, 0.3, 0, 0],
      cut: 1,
    });
  const outer = grow(lane.ring, SCAFFOLD_OUT, SCAFFOLD_OUT),
    bays = Math.max(1, Math.round((outer.z1 - outer.z0) / 1.15));
  const footing = (y: number) => (y === 0 ? -SUNK : y);
  const upright = (name: string, size: number, x: number, z: number, from: number, to: number) =>
    put(name, size, to - footing(from), size, x, (to + footing(from)) / 2, z);
  const post = (x: number, z: number) => upright('post', 0.05, x, z, low ?? ground(x, z), top + 0.06);
  for (const x of [outer.x0, outer.x1]) {
    for (let i = 0; i <= bays; i++) post(x, outer.z0 + ((outer.z1 - outer.z0) * i) / bays);
    put('rail', 0.04, 0.04, outer.z1 - outer.z0, x, top - 0.06, (outer.z0 + outer.z1) / 2);
  }
  for (const z of [outer.z0, outer.z1]) {
    post(lane.middle, z);
    const free = lane.halfWidth + SCAFFOLD_OUT - 1.3,
      count = Math.round(free / 1.15);
    for (const sign of SIGN) {
      for (let i = 0; i < count; i++) post(lane.middle + sign * (1.3 + (free * i) / count), z);
      if (free > 0.4) put('rail', free, 0.04, 0.04, lane.middle + sign * (1.3 + free / 2), top - 0.06, z);
    }
  }
  if (tier.front) put('rail', outer.x1 - outer.x0, 0.04, 0.04, lane.middle, top - 0.06, outer.z1);
  for (const end of tier.front ? ([0] as const) : BUILDERS)
    for (const sign of SIGN) {
      const z = end ? lane.ring.z1 : lane.ring.z0,
        outwards = end ? 1 : -1,
        ladder = lane.middle + sign * LADDER_ALONG,
        landing = lane.middle + sign * landingAlong(level),
        foot = low ?? ground(ladder, z + outwards * CLIMB_OUT);
      for (const rail of [-LADDER_HALF, LADDER_HALF])
        upright('ladder', 0.035, ladder + rail, z + outwards * LADDER_OUT, foot, top);
      for (let rung = foot + 0.12; rung < top - 0.03; rung += 0.14)
        put('rung', 0.23, 0.025, 0.025, ladder, rung, z + outwards * LADDER_OUT);
      for (const board of LANDING.boards)
        put('landing', 0.34, 0.03, LANDING.boardDepth, landing, top - 0.02, z + outwards * board);
      const inner = landingAlong(level) < LADDER_ALONG,
        stile = ladder + sign * (inner ? -LADDER_HALF : LADDER_HALF),
        prop = inner ? lane.middle : landing + sign * LANDING.aside,
        out = z + outwards * LANDING.rail;
      if (!inner) upright('post', 0.04, prop, out, ground(prop, out), top - 0.03);
      put('rail', Math.abs(stile - prop), 0.03, 0.04, (stile + prop) / 2, top - 0.05, out);
    }
  return lift;
}

/** The planks of one level, all around the walls. */
function deck(tier: Tier, level: number, at: number): Box[] {
  const top = tier.levels[level]!,
    wall = tier.wall,
    ring = tier.lane.ring;
  const boards: Box[] = [];
  const put = (sx: number, sz: number, x: number, z: number, name = 'plank', y = top - 0.0185, sy = 0.035) =>
    boards.push({ name, sx, sy, sz, x, y, z, birth: at, death: NEVER, from: [0, -0.35, 0, 0], cut: 0.01 });
  for (const sign of SIGN) {
    // Along the side of that half, over the whole depth.
    const a = sign < 0 ? ring.x0 - 0.21 : wall.x1 + 0.06,
      b = sign < 0 ? wall.x0 - 0.06 : ring.x1 + 0.21,
      wide = (b - a) / 3,
      long = ring.z1 - ring.z0 + 0.42,
      rows = Math.max(1, Math.round(long / 1.3));
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < rows; j++)
        put(wide - 0.012, long / rows - 0.012, a + wide * (i + 0.5), ring.z0 - 0.21 + (long * (j + 0.5)) / rows);
    // Along one z façade, between the walls.
    const c = sign < 0 ? ring.z0 - 0.21 : wall.z1 + 0.06,
      d = sign < 0 ? wall.z0 - 0.06 : ring.z1 + 0.21,
      deep = (d - c) / 3,
      span = wall.x1 - wall.x0 + 0.1,
      columns = Math.max(1, Math.round((wall.x1 - wall.x0) / 1.3));
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < columns; j++)
        put(span / columns - 0.012, deep - 0.012, wall.x0 - 0.05 + (span * (j + 0.5)) / columns, c + deep * (i + 0.5));
    // Putlogs carry the side planks.
    const logs = Math.max(1, Math.round((ring.z1 - ring.z0 + 2 * SCAFFOLD_OUT) / 1.15));
    for (let i = 0; i <= logs; i++) {
      const z = ring.z0 - SCAFFOLD_OUT + ((ring.z1 - ring.z0 + 2 * SCAFFOLD_OUT) * i) / logs;
      if (z > wall.z0 && z < wall.z1) put(b - a + 0.05, 0.04, (a + b) / 2, z, 'putlog', top - 0.06, 0.04);
    }
  }
  return boards;
}

/** What one tier's floor changes keep track of. */
export interface TierState {
  tier: Tier;
  level: number;
  /** Highest lift erected. */
  built: number;
  /** Planks under the crew, filled when they are laid. */
  deck: Box[];
  lifts: Array<(at: number) => void>;
}
export const heightOn =
  (tier: Tier, level: number): Height =>
  (x, z) =>
    level > 0 ? tier.levels[level]! : tier.ground(x, z);

/** A floor change: out onto the landing, across to the ladder, up or down, back and in. */
function climbLegs(tier: Tier, sign: number, from: number, to: number, z: number, out: number) {
  const x = (along: number) => tier.lane.middle + sign * along;
  const start = x(landingAlong(from)),
    ladder = x(LADDER_ALONG),
    end = x(landingAlong(to)),
    up = tier.levels[to]!;
  const startIn = heightOn(tier, from)(start, z),
    startOut = from ? startIn : tier.ground(start, out),
    ladderFoot = from ? startIn : tier.ground(ladder, out),
    ladderHead = to ? up : tier.ground(ladder, out),
    endOut = to ? up : tier.ground(end, out),
    endIn = to ? up : tier.ground(end, z);
  return {
    out: [
      { x: start, y: startIn, z },
      { x: start, y: Math.max(startIn, startOut), z: out },
      { x: start, y: startOut, z: out },
    ],
    across: [
      { x: start, y: startOut, z: out },
      { x: ladder, y: ladderFoot, z: out },
    ],
    climb: [
      { x: ladder, y: ladderFoot, z: out },
      { x: ladder, y: ladderHead, z: out },
    ],
    back: [
      { x: ladder, y: ladderHead, z: out },
      { x: end, y: endOut, z: out },
    ],
    in: [
      { x: end, y: endOut, z: out },
      { x: end, y: Math.max(endOut, endIn), z: out },
      { x: end, y: endIn, z },
    ],
  };
}

/** Straight across, rising before a step up and dropping after a step down. */
export function stepped(a: Point, b: Point, ground: Height): Point[] {
  const path = [a];
  let y = a.y;
  for (let i = 0; i <= 14; i++) {
    const f = i / 14,
      x = a.x + (b.x - a.x) * f,
      z = a.z + (b.z - a.z) * f,
      next = i === 14 ? b.y : ground(x, z);
    if (next > y) path.push({ ...path.at(-1)!, y: next });
    path.push({ x, y: Math.max(y, next), z });
    if (next < y) path.push({ x, y: next, z });
    y = next;
  }
  return path;
}

export interface LaneWork {
  phase: string;
  gesture: Gesture;
  pieces: readonly Piece[];
  height: Height;
  where: (builder: BuilderIndex, piece: Piece) => number;
  /** Pieces of a lower rank are all set first. */
  rank?: (piece: Piece) => number;
  min: number;
  weight: number;
  removes?: boolean;
  smoothing?: number;
}
export interface RoofWork {
  phase: string;
  pieces: readonly Piece[];
  roof: Roof;
  /** Whether the crew climbs onto the roof first, and leaves it after. */
  enter: boolean;
  leave: boolean;
  rows: (piece: Piece) => number;
  min: number;
  weight: number;
  removes: boolean;
}

/** Writes down what the two builders do, in order, with no dates yet. */
export class Crew {
  readonly steps: Step[] = [];
  /** Filled by the `mark` steps, once the schedule dates them. */
  readonly boxes: Box[] = [];
  protected along: Pair<number> = [0, 0];
  /** Height of the floor the crew stands on. */
  protected floor = 0;
  /** Which z façade the crew is nearer. */
  protected end: 0 | 1 = 0;
  protected here: Pair<Point> = [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
  ];
  protected placed = false;
  constructor(protected lane: Lane) {}
  /** The lane each builder walks: the same for both, unless the building is not symmetrical. */
  protected lanes(): Pair<Walkway> {
    return [this.lane, this.lane];
  }

  protected mark(run: (time: number) => void) {
    this.steps.push({ kind: 'mark', run });
  }
  protected wait(seconds: number) {
    this.steps.push({ kind: 'wait', seconds });
  }
  protected move(gesture: Gesture, legs: Pair<Point[]>, look: Look) {
    this.steps.push({ kind: 'move', gesture, legs, look });
  }

  /** Along the lane, never cutting a corner. The first call only places the crew. */
  protected walk(target: Pair<number>, height: Height) {
    const legs = both((builder) => {
      const lane = this.lanes()[builder],
        from = this.along[builder],
        to = target[builder],
        count = Math.max(1, Math.ceil(Math.abs(to - from) / 0.08));
      const stops = Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
      for (const corner of lane.corners) if ((corner - from) * (corner - to) < 0) stops.push(corner);
      stops.sort((a, b) => (a - b) * Math.sign(to - from || 1));
      return stops.map((along) => {
        const p = lane.at(SIGN[builder], along);
        return { x: p.x, y: height(p.x, p.z), z: p.z };
      });
    });
    if (this.placed) this.move(Gesture.Walk, legs, 'ahead');
    this.placed = true;
    this.along = [...target];
    this.here = both((builder) => legs[builder].at(-1)!);
  }
  protected walkToBack(distance: number, height: Height) {
    this.walk(
      both(() => this.lane.length - distance),
      height,
    );
    this.end = 1;
  }

  /** Work from a floor: start on the side the crew is, finish at the other end. */
  protected onLane({
    phase,
    gesture,
    pieces,
    height,
    where,
    rank = () => 0,
    min,
    weight,
    removes = false,
    smoothing = 0.1,
  }: LaneWork) {
    const lane = this.lane,
      direction = this.end === 0 ? 1 : -1;
    const course = (p: Piece) => Math.max(0, Math.round((p.low - this.floor - 0.14) / 0.14));
    const groups = split(
      pieces,
      lane.middle,
      (builder, p) => rank(p) * 1000 + direction * where(builder, p) + course(p) * 0.32,
    );
    if (removes) groups.forEach((group) => group.reverse());
    const work = workStep({
      phase,
      gesture,
      groups,
      where: (builder, p) => [where(builder, p)],
      spot: (builder, coords) => {
        const along = coords[0]!,
          p = lane.at(SIGN[builder], along);
        return { x: p.x, y: height(p.x, p.z), z: p.z, tx: p.x - p.nx, ty: 0.4, tz: p.z - p.nz, along };
      },
      min,
      weight,
      removes,
      smoothing,
    });
    if (!work) return;
    const first = both((builder) => work.at(builder, 0)),
      last = both((builder) => work.at(builder, 1));
    this.walk(
      both((builder) => first[builder].along),
      height,
    );
    this.steps.push(work);
    this.along = both((builder) => last[builder].along);
    this.end = (last[0].along + last[1].along) / 2 > lane.length / 2 ? 1 : 0;
    this.here = last;
  }

  /** Covering: leave the floor by the eave and work standing on the slope. */
  protected onRoof(state: TierState, { phase, pieces, roof, enter, leave, rows, min, weight, removes }: RoofWork) {
    const lane = this.lane,
      { wall } = lane,
      { middle, clear } = roof,
      floor = this.floor;
    const groups = split(pieces, middle, (_, p) => {
      const row = rows(p);
      return row * 100 + (Math.round(row) % 2 ? -p.z : p.z) + (/nail/.test(p.name) ? 0.02 : 0);
    });
    if (removes) groups.forEach((group) => group.reverse());
    const work = workStep({
      phase,
      gesture: Gesture.Hammer,
      groups,
      where: (_, p) => [Math.abs(p.x - middle) - 0.3, Math.max(wall.z0, Math.min(wall.z1, p.z))],
      spot: (builder, coords) => {
        const u = Math.max(clear, coords[0]!),
          z = coords[1]!;
        return {
          x: middle + SIGN[builder] * u,
          y: roof.height(u, builder),
          z,
          tx: middle + SIGN[builder] * (u + 0.3),
          ty: roof.height(u + 0.3, builder),
          tz: z,
          along: 0,
        };
      },
      min,
      weight,
      removes,
      smoothing: 0.1,
    });
    if (!work) return;
    const slope = (builder: BuilderIndex, from: Point, u: number, z: number) => {
      const start = Math.abs(from.x - middle);
      return Array.from({ length: 9 }, (_, i) => {
        const at = start + ((u - start) * i) / 8;
        return { x: middle + SIGN[builder] * at, y: roof.height(at, builder), z: from.z + ((z - from.z) * i) / 8 };
      });
    };
    const eaveward = (builder: BuilderIndex) => roof.edge[builder] - 0.12;
    /** From the floor, up and over the eave. */
    const overEave = (builder: BuilderIndex, z: number) => {
      const x = lane.middle + SIGN[builder] * lane.halfWidth,
        lip = Math.max(clear, eaveward(builder)),
        over = Math.max(floor, roof.height(lip, builder) + 0.06),
        inner = middle + SIGN[builder] * lip;
      return [
        { x, y: floor, z },
        { x, y: over, z },
        { x: inner, y: over, z },
        { x: inner, y: roof.height(lip, builder), z },
      ];
    };
    const first = both((builder) => work.at(builder, 0));
    if (enter) {
      this.walk(
        both((builder) => lane.side(first[builder].z)),
        heightOn(state.tier, state.level),
      );
      this.move(
        Gesture.Climb,
        both((builder) => overEave(builder, first[builder].z)),
        'previous',
      );
      this.move(
        Gesture.Walk,
        both((builder) => slope(builder, first[builder], eaveward(builder), first[builder].z).reverse()),
        'ahead',
      );
    } else
      this.move(
        Gesture.Walk,
        both((builder) => slope(builder, this.here[builder], Math.abs(first[builder].x - middle), first[builder].z)),
        'ahead',
      );
    this.steps.push(work);
    const last = both((builder) => work.at(builder, 1));
    this.here = last;
    if (leave) {
      this.move(
        Gesture.Walk,
        both((builder) => slope(builder, last[builder], eaveward(builder), last[builder].z)),
        'ahead',
      );
      this.move(
        Gesture.Climb,
        both((builder) => overEave(builder, last[builder].z).reverse()),
        'previous',
      );
      this.along = both((builder) => lane.side(last[builder].z));
      this.end = (this.along[0] + this.along[1]) / 2 > lane.length / 2 ? 1 : 0;
    }
  }

  protected erect(state: TierState, level: number, at: number) {
    const lift = scaffoldLift(state.tier, level, at);
    this.boxes.push(...lift);
    // The upper lifts come down first.
    state.lifts.push((down) =>
      lift.forEach((box, i) => {
        box.death = down + (state.tier.levels.length - level) * 0.12 + i * 0.003;
      }),
    );
  }

  protected strike(state: TierState) {
    if (!state.built) return;
    this.mark((at) => state.lifts.forEach((strike) => strike(at)));
    this.wait(1.1);
  }

  /** Changing level: out onto the landing, take the ladder, back in by the landing there. */
  protected climb(state: TierState, to: number) {
    const { tier } = state,
      from = state.level;
    if (to === from) return;
    if (tier.front) this.end = 0;
    else if (tier.floating && (from === 0 || to === 0)) this.end = 1;
    const lane = this.lane,
      end = this.end;
    const landingAt = (level: number) => both(() => (end ? lane.length - landingAlong(level) : landingAlong(level)));
    const foot = landingAt(from),
      height = heightOn(tier, from);
    if (to > state.built && tier.floating && !state.built) {
      state.built = to;
      this.walk(foot, height);
      this.mark((at) => {
        for (let level = 1; level <= to; level++) this.erect(state, level, at + 0.2 + level * 0.12);
      });
      this.wait(1.3);
    }
    if (to > state.built) {
      const next = state.built + 1;
      state.built = to;
      this.mark((at) => {
        for (let level = next; level <= to; level++) this.erect(state, level, at - 0.9 + (level - next) * 0.12);
      });
    }
    this.walk(foot, height);
    const outwards = end ? 1 : -1,
      z = end ? lane.ring.z1 : lane.ring.z0,
      out = z + outwards * CLIMB_OUT;
    const legs = both((builder) => climbLegs(tier, SIGN[builder], from, to, z, out));
    const toWall = -outwards as -1 | 1;
    const leg = (name: keyof (typeof legs)[0], gesture: Gesture, look: Look) =>
      this.move(
        gesture,
        both((builder) => legs[builder][name]),
        look,
      );
    // The floor they leave is struck once they are out; the next is laid before they step in.
    const left = state.deck,
      next: Box[] = [];
    state.deck = next;
    leg('out', Gesture.Walk, 'ahead');
    this.mark((at) =>
      left.forEach((box) => {
        box.death = at;
      }),
    );
    leg('across', Gesture.Walk, toWall);
    leg('climb', Gesture.Climb, toWall);
    leg('back', Gesture.Walk, toWall);
    if (to)
      this.mark((at) => {
        const boards = deck(tier, to, at - 0.05);
        this.boxes.push(...boards);
        next.push(...boards);
      });
    leg('in', Gesture.Walk, 'ahead');
    state.level = to;
    this.floor = tier.levels[to]!;
    this.along = landingAt(to);
    this.here = both((builder) => legs[builder].in.at(-1)!);
  }
}

/** The order of a house, or of a building made of set-back storeys. */
class Planner extends Crew {
  /** Around a raised base and its porch. */
  private readonly porch: Lane | null;

  constructor(private readonly body: Body) {
    super(body.tiers[0]!.lane);
    const base = [...body.plinth, ...body.around];
    this.porch = base.length ? new Lane(boundsOf(base), 0.3, 0.3) : null;
  }

  plan() {
    const { body, porch } = this,
      main = body.tiers[0]!;
    if (porch && body.plinth.length) {
      this.lane = porch;
      this.end = 0;
      this.floor = 0;
      this.onLane({
        phase: 'plinth',
        gesture: Gesture.Lay,
        pieces: body.plinth,
        height: () => 0,
        where: (builder, p) => porch.project(SIGN[builder], p.x, p.z),
        rank: (p) => (/stair/.test(p.name) ? 1 : 0),
        min: porch.length / 1.4,
        weight: body.plinth.length * 0.09,
      });
      if (!this.end) this.walkToBack(1.02, () => 0);
      this.crossTo(main.lane, main.ground, 1.02);
    }
    this.workTier(main, true);
    for (const tier of body.tiers.slice(1)) {
      if (porch && body.around.length) {
        if (this.end)
          this.walk(
            both(() => this.lane.length - 0.24),
            main.ground,
          );
        this.crossTo(porch, main.ground, 1.02);
        this.onLane({
          phase: 'portico',
          gesture: Gesture.Lay,
          pieces: body.around,
          height: () => 0,
          where: () => 1.75,
          min: 3,
          weight: 5,
        });
        this.walkToBack(1.02, () => 0);
        this.crossTo(main.lane, main.ground, 1.02);
      } else if (!this.end) this.walkToBack(1.02, main.ground);
      this.workTier(tier, false);
    }
  }

  /** From one lane to another through a z façade, at the same distance from its middle. */
  private crossTo(to: Lane, height: Height, distance: number) {
    const from = this.lane,
      main = this.body.tiers[0]!;
    const along = (lane: Lane) => both(() => (this.end ? lane.length - distance : distance));
    this.walk(along(from), (x, z) => (from === this.porch ? 0 : height(x, z)));
    const starts = this.here;
    this.lane = to;
    this.along = along(to);
    const ends = both((builder) => {
      const p = to.at(SIGN[builder], this.along[builder]);
      return { x: p.x, y: to === this.porch ? 0 : height(p.x, p.z), z: p.z };
    });
    const reach = [-0.23, 0, 0.23];
    const highest = (x: number, z: number) =>
      Math.max(...reach.flatMap((i) => reach.map((j) => main.ground(x + i, z + j))));
    this.move(
      Gesture.Walk,
      both((builder) => stepped(starts[builder], ends[builder], highest)),
      'ahead',
    );
    this.here = ends;
  }

  private workTier(tier: Tier, first: boolean) {
    // The same distance from the middle, on the new lane.
    if (!first && this.end) {
      const shift = tier.lane.length - this.lane.length;
      this.along = both((builder) => shift + this.along[builder]);
    }
    const lane = (this.lane = tier.lane),
      { levels } = tier;
    const state: TierState = { tier, level: 0, built: 0, deck: [], lifts: [] };
    this.floor = levels[0]!;
    const of = (pieces: readonly Piece[], ...categories: Category[]) =>
      pieces.filter((p) => categories.includes(p.category));
    const row = (p: Piece) => Math.round((p.y + 10) / 0.09);
    const sideAt = (_: BuilderIndex, p: Piece) => lane.side(p.z);
    const around = (builder: BuilderIndex, p: Piece) => lane.project(SIGN[builder], p.x, p.z);
    const lap = lane.length / 1.5,
      side = lane.depth / 1.3;
    // Astride the ridge purlin, never inside it.
    const astride = Math.max(
      0.28,
      ...[...tier.pieces, ...this.body.removed].filter((p) => p.name === 'hall-ridge-purlin').map((p) => p.hx + 0.245),
    );
    const levelOf = (p: Piece) => {
      let level = tier.floating ? 1 : 0;
      for (let i = level + 1; i < levels.length; i++) if (p.low >= levels[i]! + 0.13) level = i;
      return level;
    };
    const onFloor = (level: number, work: Omit<LaneWork, 'height'>) =>
      this.onLane({ ...work, height: heightOn(tier, level) });

    if (first && !this.placed) {
      this.end = 1;
      this.walk(
        both(() => lane.length - landingAlong(0)),
        heightOn(tier, 0),
      );
      this.wait(0.4);
    }

    if (this.body.removed.length && first) {
      const old = this.body.removed,
        roof = roofOf(old, lane.middle, astride);
      let level = 0;
      while (level + 1 < levels.length && levels[level + 1]! + 0.14 < this.body.oldTop) level++;
      this.wait(1.4);
      this.climb(state, level);
      this.onRoof(state, {
        phase: 'roof removal',
        pieces: of(old, 'covering'),
        roof,
        enter: true,
        leave: false,
        rows: row,
        min: 5,
        weight: 5,
        removes: true,
      });
      this.onRoof(state, {
        phase: 'roof removal',
        pieces: of(old, 'lath'),
        roof,
        enter: false,
        leave: true,
        rows: row,
        min: 1.5,
        weight: 2,
        removes: true,
      });
      onFloor(state.level, {
        phase: 'frame removal',
        gesture: Gesture.Hammer,
        pieces: of(old, 'rafter', 'ceiling', 'frame'),
        where: sideAt,
        rank: (p) => (p.category === 'frame' ? 0 : p.category === 'ceiling' ? 1 : 2),
        min: 3,
        weight: 6,
        removes: true,
      });
    }

    for (let level = 0; level < levels.length; level++) {
      const list = of(tier.pieces, 'wall', 'floor').filter((p) => levelOf(p) === level);
      if (!list.length) continue;
      const walls = of(list, 'wall'),
        floors = of(list, 'floor');
      this.climb(state, level);
      if (walls.length)
        onFloor(level, {
          phase: 'walls',
          gesture: Gesture.Lay,
          pieces: walls,
          where: around,
          min: lap,
          weight: walls.length * 0.09,
          smoothing: 0.05,
        });
      if (floors.length)
        onFloor(level, {
          phase: 'floor',
          gesture: Gesture.Lay,
          pieces: floors,
          where: around,
          min: lap * 0.8,
          weight: 1.5,
        });
    }

    const top = levels.length - 1;
    if (of(tier.pieces, 'frame', 'ceiling', 'rafter', 'lath', 'covering').length) {
      this.climb(state, top);
      const carpentry = (work: Omit<LaneWork, 'height' | 'gesture' | 'where'>) =>
        onFloor(top, { ...work, gesture: Gesture.Hammer, where: sideAt });
      carpentry({
        phase: 'frame',
        pieces: of(tier.pieces, 'frame'),
        rank: (p) => (p.name === 'hall-ridge-purlin' ? 1 : 0),
        min: side * 1.5,
        weight: 7,
      });
      carpentry({ phase: 'ceiling', pieces: of(tier.pieces, 'ceiling'), min: side, weight: 3 });
      carpentry({
        phase: 'rafters',
        pieces: of(tier.pieces, 'rafter'),
        rank: (p) => (p.name === 'hall-purlin' ? 0 : 1),
        min: side,
        weight: 3,
      });
      if (tier.pitched) {
        const roof = roofOf(tier.pieces, lane.middle, astride),
          laths = of(tier.pieces, 'lath');
        const rows = (p: Piece) => (/ridge/.test(p.name) ? 500 : row(p));
        this.onRoof(state, {
          phase: 'laths',
          pieces: laths,
          roof,
          enter: true,
          leave: false,
          rows,
          min: 1.5,
          weight: 2,
          removes: false,
        });
        this.onRoof(state, {
          phase: 'covering',
          pieces: of(tier.pieces, 'covering'),
          roof,
          enter: !laths.length,
          leave: true,
          rows,
          min: 5,
          weight: 9,
          removes: false,
        });
      } else
        onFloor(top, {
          phase: 'roofing',
          gesture: Gesture.Lay,
          pieces: of(tier.pieces, 'covering'),
          where: around,
          rank: (p) => (/parapet/.test(p.name) ? 1 : 0),
          min: lap,
          weight: 5,
        });
    }

    // Finishes from the top down; the scaffold is struck before the ground floor's.
    for (let level = top; level >= 0; level--) {
      const list = of(tier.pieces, 'finish').filter((p) => levelOf(p) === level);
      if (level === 0) {
        this.climb(state, 0);
        this.strike(state);
      }
      if (!list.length) continue;
      this.climb(state, level);
      onFloor(level, {
        phase: 'finishing',
        gesture: Gesture.Hammer,
        pieces: list,
        where: around,
        min: lap * 0.8,
        weight: list.length * 0.12,
      });
    }
  }
}

/** A small piece leaves the builder's hands (or returns to them); the rest drops from above. */
export type Flight = (piece: Piece, spot: Spot) => PieceTiming['from'];
export const flightFrom: Flight = (piece, spot) => {
  const away = Math.hypot(piece.x - spot.x, piece.z - spot.z) || 1,
    size = 2 * Math.max(piece.hx, piece.hy, piece.hz);
  return size < 0.75 && away < 1.8
    ? [
        spot.x + ((piece.x - spot.x) / away) * 0.25 - piece.x,
        spot.y + 0.4 - piece.y,
        spot.z + ((piece.z - spot.z) / away) * 0.25 - piece.z,
        0.2,
      ]
    : [0, 0.5, 0, 0];
};

const segment = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
const pathLength = (path: readonly Point[]) => path.slice(1).reduce((total, p, i) => total + segment(path[i]!, p), 0);

/** The segment holding the point `distance` along the path, and how far into it. */
function pointAt(path: readonly Point[], distance: number) {
  let rest = distance,
    i = 0,
    size = 0;
  for (; i < path.length - 1; i++) {
    size = segment(path[i]!, path[i + 1]!);
    if (rest <= size || i === path.length - 2) break;
    rest -= size;
  }
  const a = path[i]!,
    b = path[i + 1] ?? a,
    f = size ? Math.min(1, rest / size) : 0;
  return { a, b, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
}

/** Samples a builder's spots at the fixed step, one stretch after the other. */
function recorder(samples: number) {
  const axis = () => new Float32Array(samples);
  const track: BuilderTrack = {
    samples,
    x: axis(),
    y: axis(),
    z: axis(),
    tx: axis(),
    ty: axis(),
    tz: axis(),
    gesture: new Uint8Array(samples),
  };
  let cursor = 0;
  const record = (until: number, spot: (time: number) => Spot, gesture: Gesture) => {
    while (cursor < samples && cursor * TRACK_STEP <= until) {
      const i = cursor++,
        s = spot(i * TRACK_STEP);
      track.x[i] = s.x;
      track.y[i] = s.y;
      track.z[i] = s.z;
      track.tx[i] = s.tx;
      track.ty[i] = s.ty;
      track.tz[i] = s.tz;
      track.gesture[i] = gesture;
    }
  };
  return { track, record };
}

/** Turns the steps into dates: travel at walking pace, the spare time to the work. */
export function schedule(steps: readonly Step[], seconds: number, flight: Flight = flightFrom) {
  const pace = (gesture: Gesture) => (gesture === Gesture.Climb ? 0.75 : 1.25);
  const fixed = steps.map((s) =>
    s.kind === 'move'
      ? Math.max(pathLength(s.legs[0]), pathLength(s.legs[1])) / pace(s.gesture)
      : s.kind === 'wait'
        ? s.seconds
        : s.kind === 'work'
          ? s.min
          : 0,
  );
  const weights = steps.reduce((total, s) => total + (s.kind === 'work' ? s.weight : 0), 0),
    begin = Math.min(2, seconds * 0.02),
    room = seconds * 0.985 - begin,
    need = fixed.reduce((a, b) => a + b, 0),
    hurry = Math.min(1, (room * 0.8) / need),
    spare = room - need * hurry,
    samples = Math.ceil(seconds / TRACK_STEP) + 2;
  const recorders = both(() => recorder(samples));
  const phases: ConstructionSiteData['phases'] = [];

  const opening = steps.find((s) => s.kind === 'work' || s.kind === 'move') as Extract<Step, { kind: 'work' | 'move' }>;
  const last = both<Spot>((builder) => {
    const p = opening.kind === 'work' ? opening.at(builder, 0) : opening.legs[builder][0]!;
    return { ...p, tx: p.x, ty: p.y, tz: p.z + 1, along: 0 };
  });
  for (const builder of BUILDERS) recorders[builder].record(begin, () => last[builder], Gesture.Idle);

  let time = begin;
  steps.forEach((step, index) => {
    if (step.kind === 'mark') return step.run(time);
    const share = step.kind === 'work' ? (spare * step.weight) / weights : 0,
      duration = Math.max(0.0001, fixed[index]! * hurry + share),
      start = time,
      until = start + duration;
    if (step.kind === 'work') {
      if (phases.at(-1)?.label !== step.phase) phases.push({ label: step.phase, at: start });
      for (const builder of BUILDERS) {
        recorders[builder].record(until, (t) => step.at(builder, (t - start) / duration), step.gesture);
        last[builder] = step.at(builder, 1);
        const pieces = step.pieces[builder];
        pieces.forEach((piece, i) => {
          const at = start + (duration * (i + 0.5)) / pieces.length;
          if (step.removes) piece.death = at;
          else piece.birth = at;
          piece.from = flight(piece, step.at(builder, (i + 0.5) / pieces.length));
        });
      }
    } else if (step.kind === 'move')
      for (const builder of BUILDERS) {
        const path = step.legs[builder],
          total = pathLength(path),
          previous = last[builder],
          { look } = step;
        recorders[builder].record(
          until,
          (t) => {
            const { a, b, x, y, z } = pointAt(path, Math.min(1, (t - start) / duration) * total);
            const still = Math.hypot(b.x - a.x, b.z - a.z) < 1e-4;
            const target =
              look === 'previous'
                ? { tx: previous.tx, tz: previous.tz }
                : look !== 'ahead'
                  ? { tx: x, tz: z + look }
                  : still
                    ? { tx: x, tz: z + 1 }
                    : { tx: x + (b.x - a.x) * 10, tz: z + (b.z - a.z) * 10 };
            return { x, y, z, ty: 0, along: 0, ...target };
          },
          total < 1e-3 ? Gesture.Idle : step.gesture,
        );
        const end = path.at(-1)!,
          before = path.at(-2) ?? end;
        last[builder] = {
          ...end,
          tx: end.x + (end.x - before.x) * 10,
          ty: 0,
          tz: end.z + (end.z - before.z) * 10,
          along: 0,
        };
      }
    else for (const builder of BUILDERS) recorders[builder].record(until, () => last[builder], Gesture.Idle);
    time = until;
  });
  for (const builder of BUILDERS) recorders[builder].record(seconds + 1, () => last[builder], Gesture.Idle);
  return {
    tracks: both((builder) => recorders[builder].track),
    phases,
    /** When the last step is over. */
    end: time,
  };
}

/** Plans one body over the nominal duration. Dates the pieces it is given; `all` also holds those that stay. */
export function compile(body: Body, seconds: number, all: readonly Piece[]) {
  const planner = new Planner(body);
  planner.plan();
  settle(planner.steps, all);
  const { tracks, phases, end } = schedule(planner.steps, seconds);
  return { tracks, phases, end, boxes: planner.boxes };
}

/** Carriers hand their load over this far outside the apron, level with the ladders. */
const GATE_MARGIN = 0.28;

/** A pile loses its top box as the pieces it feeds are set. */
function pile(
  count: number,
  births: readonly number[],
  box: (i: number) => Omit<Box, 'birth' | 'death' | 'from' | 'cut'>,
) {
  if (!births.length) return [];
  return Array.from(
    { length: count },
    (_, i): Box => ({
      ...box(i),
      birth: 0.2 + i * 0.03,
      death: births[Math.min(births.length - 1, Math.floor(((count - i - 0.5) / count) * births.length))]!,
      from: [0, 0.3, 0, 0],
      cut: 1,
    }),
  );
}

/** Stones on a pallet, about their own origin: 0.62 across, 0.50 deep. */
function stonePile(births: readonly number[], until: number): Box[] {
  if (!births.length) return [];
  const pallet: Box = {
    name: 'pallet',
    sx: 0.62,
    sy: 0.06,
    sz: 0.5,
    x: 0,
    y: 0.03,
    z: 0,
    birth: 0.2,
    death: until,
    from: [0, 0.3, 0, 0],
    cut: 1,
  };
  const stones = pile(24, births, (i) => ({
    name: 'stone',
    sx: 0.19,
    sy: 0.12,
    sz: 0.23,
    x: ((i % 3) - 1) * 0.2,
    y: 0.12 + Math.floor(i / 6) * 0.125,
    z: ((Math.floor(i / 3) % 2) - 0.5) * 0.24,
  }));
  return [pallet, ...stones];
}

/** Squared timbers, about their own origin: 0.75 across, 1.20 deep. */
const woodPile = (births: readonly number[]) =>
  pile(18, births, (i) => ({
    name: 'timber',
    sx: 0.11,
    sy: 0.09,
    sz: 1.2,
    x: ((i % 6) - 2.5) * 0.125,
    y: 0.045 + Math.floor(i / 6) * 0.095,
    z: 0,
  }));

/**
 * The whole works of one building. Dates the pieces of `model` that are in
 * `added` (the others stand from the start) and those of `removed`.
 */
export function planConstruction({
  model,
  added,
  removed,
  seconds,
}: {
  model: Piece[];
  added: ReadonlySet<Piece>;
  removed: Piece[];
  seconds: number;
}) {
  // A courtyard tree is raised from the ground once everything else is done.
  for (const p of model)
    if (p.category === 'tree') {
      p.birth = seconds * 0.985;
      p.from = [0, -2.4, 0, 0];
      p.slow = 6;
    }
  const bodies = bodiesOf(model, removed);
  if (bodies.length !== 1) throw new Error(`The construction format holds one crew, not ${bodies.length} bodies`);
  const body = bodies[0]!;
  for (const tier of body.tiers) tier.pieces = tier.pieces.filter((p) => added.has(p));
  return sitePlan({
    ...compile(
      body,
      seconds,
      [...model, ...removed].filter((p) => p.category !== 'tree'),
    ),
    set: [...body.plinth, ...body.around, ...body.tiers.flatMap((tier) => tier.pieces)],
    middle: body.tiers[0]!.lane.middle,
    apron: body.apron,
  });
}

/** The stocks and the hand-overs that go with a scheduled works; `set` is what it puts up. */
export function sitePlan({
  set,
  middle,
  apron,
  tracks,
  phases,
  end,
  boxes,
}: ReturnType<typeof compile> & { set: readonly Piece[]; middle: number; apron: Rect }) {
  const births = (stone: boolean) =>
    set
      .filter((p) => p.stone === stone && p.birth > 0)
      .map((p) => p.birth)
      .sort((a, b) => a - b);
  const stone = births(true);
  return {
    scaffold: boxes,
    stoneStock: stonePile(stone, end),
    woodStock: woodPile(births(false)),
    tracks,
    phases,
    // Not `frame removal`: carriers bring stone until the walls are up.
    woodFrom: stone.length ? (phases.find((p) => /^(frame|roofing|finishing)$/.test(p.label))?.at ?? 0) : -10,
    apron,
    gates: [apron.z0 - GATE_MARGIN, apron.z1 + GATE_MARGIN].flatMap((z) =>
      SIGN.map((sign) => ({ x: middle + sign * LADDER_ALONG, z })),
    ),
  };
}

/**
 * Offline construction compiler, the university: three departments around a lawn, each with its own
 * two builders, all at work together. A level keeps every stone of the one before that is still in its
 * place, and still carried by something. Never imported by the player application.
 * docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §12.
 */
import { Gesture, NEVER, type Rect } from './construction-format';
import {
  both,
  Crew,
  flightFrom,
  Lane,
  roofOf,
  schedule,
  SIGN,
  sitePlan,
  stepped,
  workStep,
  type Box,
  type BuilderIndex,
  type Flight,
  type Height,
  type Pair,
  type Piece,
  type TierState,
  type Walkway,
} from './construction-plan';
import { buildYard, type Yard } from './construction-yard';

type Spot2 = { x: number; z: number };
type Level = 1 | 2 | 3;

/** Neighbours' walls start 0.41 outside the campus; a builder's shoulder may brush one on the west. */
const APRON: Rect = { x0: -6.72, x1: 6.72, z0: -7.91, z1: 7.91 };
/** From a wall to the line its builder walks, clear of the sills; hung on brackets where a neighbour is too close. */
const OFF = 0.3,
  NARROW = 0.255;
/** Across that line: how far the planks go outwards, then the posts. */
const PLANKS = 0.21,
  POSTS = 0.26,
  POST = 0.045;
/** A ladder stands at the start of each path, through every floor: its builder climbs on the path's side. */
const LADDER = { climb: 0.136, rail: 0.13, hatch: 0.3, step: 0.24, clear: 0.36 };
/** The first storey starts from its foot; the others from above their neighbours' parapets. */
const LIFTS = { first: [0, 0.6, 1.2], next: [0.36, 0.95], crown: [0.36, 0.98] };
/** A storey's walls, and the floor over them. */
const STOREY = 1.45,
  WALL = 1.4;

/** One straight stretch of a path. `wall`: how far the wall is on its inner side. */
interface Run {
  a: Spot2;
  dx: number;
  dz: number;
  /** Outwards. */
  nx: number;
  nz: number;
  from: number;
  size: number;
  wall: number;
}
/** Any line around a wall, from the ladder on. */
class Path implements Walkway {
  readonly runs: Run[] = [];
  readonly length: number;
  readonly corners: number[];
  /** `inside`: any point on the wall's side. `walls`: one distance a stretch. */
  constructor(points: readonly Spot2[], inside: Spot2, walls: readonly number[] = []) {
    let from = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!,
        b = points[i]!,
        size = Math.hypot(b.x - a.x, b.z - a.z),
        dx = (b.x - a.x) / size,
        dz = (b.z - a.z) / size,
        out = -dz * ((a.x + b.x) / 2 - inside.x) + dx * ((a.z + b.z) / 2 - inside.z) > 0 ? 1 : -1;
      this.runs.push({ a, dx, dz, nx: -dz * out, nz: dx * out, from, size, wall: walls[i - 1] ?? OFF });
      from += size;
    }
    this.length = from;
    this.corners = this.runs.slice(1).map((run) => run.from);
  }
  at(_: number, along: number) {
    const run = this.runs.findLast((r) => along >= r.from) ?? this.runs[0]!,
      s = along - run.from;
    return { x: run.a.x + run.dx * s, z: run.a.z + run.dz * s, nx: run.nx, nz: run.nz, narrow: run.wall < OFF };
  }
  private nearest(x: number, z: number) {
    let along = 0,
      far = Infinity;
    for (const run of this.runs) {
      const s = Math.max(0, Math.min(run.size, (x - run.a.x) * run.dx + (z - run.a.z) * run.dz)),
        distance = Math.hypot(run.a.x + run.dx * s - x, run.a.z + run.dz * s - z);
      if (distance < far - 1e-6) {
        far = distance;
        along = run.from + s;
      }
    }
    return { along, far };
  }
  project(_: number, x: number, z: number) {
    return this.nearest(x, z).along;
  }
  distance(x: number, z: number) {
    return this.nearest(x, z).far;
  }
}

/** The two halves of a loop around a block, from the middle of its front. `across`: the front runs along z. */
function halves(
  block: { low: number; high: number; front: number; back: number },
  across: boolean,
  { front = OFF, side = OFF, back = OFF } = {},
): Pair<Path> {
  const point = (u: number, v: number): Spot2 => (across ? { x: v, z: u } : { x: u, z: v }),
    middle = (block.low + block.high) / 2,
    outwards = Math.sign(block.front - block.back),
    [v0, v1] = [block.front + outwards * front, block.back - outwards * back],
    inside = point(middle, (block.front + block.back) / 2);
  return both((builder) => {
    const u = builder ? block.high + side : block.low - side;
    return new Path([point(middle, v0), point(u, v0), point(u, v1), point(middle, v1)], inside, [front, side, back]);
  });
}

/** A scaffold: what the crew stands on, from its foot up. */
interface Rig {
  levels: Array<{ y: number; paths: Pair<Path>; lane?: Lane }>;
  /** The top of whatever a post stands on. */
  ground: Height;
}

type Part = Omit<Box, 'birth' | 'death' | 'from' | 'cut'>;
/** A box along a stretch: `l` with it, `w` across it. */
const along = (run: Run, name: string, l: number, h: number, w: number, at: number, out: number, y: number): Part => ({
  name,
  sx: Math.abs(run.dx) > 0.5 ? l : w,
  sy: h,
  sz: Math.abs(run.dx) > 0.5 ? w : l,
  x: run.a.x + run.dx * at + run.nx * out,
  y,
  z: run.a.z + run.dz * at + run.nz * out,
});
/** The planks of one level, open around the ladder. */
function floorOf({ y, paths }: Rig['levels'][number]): Part[] {
  return paths.flatMap((path) =>
    path.runs.flatMap((run, i) => {
      const before = path.runs[i - 1],
        next = path.runs[i + 1],
        narrow = run.wall < OFF,
        // Each corner belongs to the stretch that comes to it.
        s0 = before ? before.wall - 0.06 : LADDER.hatch,
        s1 = run.size + (next ? (next.wall < OFF ? 0.115 : PLANKS) : 0),
        w0 = -(run.wall - (narrow ? 0.07 : 0.06)),
        w1 = narrow ? 0.115 : PLANKS,
        rows = narrow ? 2 : Math.max(3, Math.round((w1 - w0) / 0.17)),
        lengths = Math.max(1, Math.round((s1 - s0) / 1.4));
      if (s1 - s0 < 0.05) return [];
      return Array.from({ length: rows * lengths }, (_, k) =>
        along(
          run,
          'plank',
          (s1 - s0) / lengths - 0.012,
          0.035,
          (w1 - w0) / rows - 0.012,
          s0 + ((s1 - s0) * ((k % lengths) + 0.5)) / lengths,
          w0 + ((w1 - w0) * (Math.floor(k / lengths) + 0.5)) / rows,
          y - 0.0185,
        ),
      );
    }),
  );
}
/** What carries that level: posts from what is below, rails, brackets, and the ladder up to it. */
function liftOf({ levels, ground }: Rig, level: number): Part[] {
  const { y, paths } = levels[level]!,
    below = levels[level - 1]!.y,
    out: Part[] = [];
  /** Posts on the lawn go below it: the ground may fall away. */
  const upright = (name: string, size: number, x: number, z: number, top: number) => {
    const under = ground(x, z),
      from = under > below - 0.01 || level === 1 ? (under > 0 ? under : -0.5) : below;
    out.push({ name, sx: size, sy: top - from, sz: size, x, y: (top + from) / 2, z });
  };
  paths.forEach((path, builder) => {
    path.runs.forEach((run, i) => {
      const next = path.runs[i + 1],
        s0 = i ? 0.5 : LADDER.clear,
        s1 = run.size + (next ? (next.wall < OFF ? 0 : POSTS) : -0.4),
        count = Math.max(1, Math.round((s1 - s0) / 1.2)),
        narrow = run.wall < OFF;
      for (let k = i && !narrow ? 1 : 0; k <= count; k++) {
        const at = s0 + ((s1 - s0) * k) / count;
        if (narrow) {
          out.push(along(run, 'bracket', 0.04, 0.04, run.wall + 0.1, at, 0.05 - run.wall / 2, y - 0.056));
          out.push(along(run, 'bracket', 0.035, 0.26, 0.035, at, 0.02 - run.wall, y - 0.2));
        } else
          upright(
            'post',
            POST,
            run.a.x + run.dx * at + run.nx * POSTS,
            run.a.z + run.dz * at + run.nz * POSTS,
            y + 0.06,
          );
      }
      if (!narrow) out.push(along(run, 'rail', s1 - s0, 0.04, 0.04, (s0 + s1) / 2, POSTS, y - 0.056));
    });
    const run = path.runs[0]!,
      first = paths[0].runs[0]!;
    // The same ladder for both when their paths start together.
    if (builder && Math.hypot(run.a.x - first.a.x, run.a.z - first.a.z) < 0.01) return;
    for (const side of [-LADDER.rail, LADDER.rail])
      upright('ladder', 0.035, run.a.x + run.nx * side, run.a.z + run.nz * side, y);
    for (let rung = below + 0.12; rung < y - 0.03; rung += 0.14)
      out.push(along(run, 'rung', 0.025, 0.025, 0.23, 0, 0, rung));
  });
  return out;
}

/* What the pieces are. */

const FLOOR = /parquet|hall-floor/,
  TOP = /flat-roof|parapet/,
  isWall = (p: Piece) => p.category === 'wall' && !FLOOR.test(p.name);
/** The time one takes, against that of a stone. */
const effort = (p: Piece) =>
  /flat-roof|landing/.test(p.name) ? 8 : /nail/.test(p.name) ? 0.1 : FLOOR.test(p.name) ? 0.4 : p.stone ? 1 : 0.7;
const total = (pieces: readonly Piece[]) => pieces.reduce((sum, p) => sum + effort(p), 0);
const FRAME = [
  /hall-tie/,
  /king-post/,
  /hall-rafter/,
  /strut|peg/,
  /ridge-purlin/,
  /ceiling/,
  /hall-purlin/,
  /chevron/,
  /lath/,
];
const frameRank = (p: Piece) => FRAME.findIndex((name) => name.test(p.name));

interface Job {
  phase: string;
  gesture: Gesture;
  pieces: readonly Piece[];
  /** Pieces of a lower rank are all set first; the crew turns round from one rank to the next. */
  rank?: (piece: Piece) => number;
  removes?: boolean;
  /** From the far end to the ladder, wherever the crew is. */
  homeward?: boolean;
}

class CampusCrew extends Crew {
  private rig: Rig | null = null;
  private level = 0;
  private lifts: Box[][] = [];
  private deck: Box[] = [];

  constructor(start: Pair<Spot2>) {
    super(new Lane({ x0: -1, x1: 1, z0: -1, z1: 1 }, 0, 0));
    this.here = both((builder) => ({ ...start[builder], y: 0 }));
    this.placed = true;
    this.wait(0.4);
  }
  protected override lanes(): Pair<Path> {
    return this.rig!.levels[this.level]!.paths;
  }
  private get y() {
    return this.rig!.levels[this.level]!.y;
  }

  /* On foot. */

  /** Across the lawn and up the steps, by these points. */
  go(ways: Pair<readonly Spot2[]>, ground: Height = () => 0) {
    const reach = [-0.2, 0, 0.2],
      highest: Height = (x, z) => Math.max(...reach.flatMap((i) => reach.map((j) => ground(x + i, z + j))));
    const legs = both((builder) => {
      let at = this.here[builder];
      return ways[builder].flatMap((p) => {
        const to = { ...p, y: ground(p.x, p.z) },
          flat = at.y === to.y && ground === LAWN,
          leg = flat ? [at, to] : stepped(at, to, highest);
        at = to;
        return leg;
      });
    });
    this.move(Gesture.Walk, legs, 'ahead');
    this.here = both((builder) => legs[builder].at(-1)!);
  }
  /** To the foot of a scaffold, by these points. */
  enter(rig: Rig, ways: Pair<readonly Spot2[]>, ground: Height = LAWN) {
    const { paths, y } = rig.levels[0]!;
    this.go(
      both((builder) => [...ways[builder], paths[builder].at(0, LADDER.step)]),
      (x, z) => ground(x, z),
    );
    this.rig = rig;
    this.level = 0;
    this.lifts = rig.levels.map(() => []);
    this.along = [LADDER.step, LADDER.step];
    this.here = both((builder) => ({ ...this.here[builder], y }));
  }
  /** Back where their paths start. */
  home() {
    this.stroll(both(() => LADDER.step));
  }
  private stroll(target: Pair<number>) {
    const { y } = this;
    this.walk(target, () => y);
  }

  /* The scaffold. */

  private put(parts: readonly Part[], at: number, each: number, from: Box['from'] = [0, 0.3, 0, 0]) {
    const set = parts.map((part, i): Box => ({ ...part, birth: at + i * each, death: NEVER, from, cut: 1 }));
    this.boxes.push(...set);
    return set;
  }
  climbTo(to: number) {
    if (to === this.level) return;
    const { levels } = this.rig!,
      // This scaffold's own: by the time the works are dated, the crew has moved on to its last one.
      { lifts } = this,
      built = lifts.findLastIndex((lift) => lift.length > 0);
    this.home();
    for (let level = Math.max(1, built + 1); level <= to; level++) {
      const parts = liftOf(this.rig!, level);
      this.mark((at) => {
        lifts[level] = this.put(parts, at + 0.2, 0.8 / parts.length);
      });
      this.wait(1.2);
      // Until the works are dated: the next climb asks what stands.
      lifts[level] = [null as never];
    }
    const start = both((builder) => this.lanes()[builder].runs[0]!),
      rung = (y: number) =>
        both((builder) => ({
          x: start[builder].a.x + start[builder].dx * LADDER.climb,
          y,
          z: start[builder].a.z + start[builder].dz * LADDER.climb,
        })),
      [from, up] = [rung(this.y), rung(levels[to]!.y)],
      left = this.deck,
      deck: Box[] = (this.deck = []);
    this.move(
      Gesture.Walk,
      both((builder) => [this.here[builder], from[builder]]),
      'ahead',
    );
    // The next floor is over their heads until they are on the ladder.
    this.mark((at) => {
      if (to) deck.push(...this.put(floorOf(levels[to]!), at + 0.3, 0.002, [0, -0.3, 0, 0]));
      for (const plank of left) plank.death = at + 0.25;
    });
    this.move(
      Gesture.Climb,
      both((builder) => [from[builder], up[builder]]),
      'previous',
    );
    this.level = to;
    this.floor = this.y;
    const off = both((builder) => ({ ...this.lanes()[builder].at(0, LADDER.step), y: this.y }));
    this.move(
      Gesture.Walk,
      both((builder) => [up[builder], { x: off[builder].x, y: off[builder].y, z: off[builder].z }]),
      'ahead',
    );
    this.here = off;
    this.along = [LADDER.step, LADDER.step];
  }
  /** Down to that level; what stood above it goes, from the top. */
  unrig(level = 0) {
    this.climbTo(level);
    const { lifts } = this;
    if (!lifts.some((lift, i) => i > level && lift.length)) return;
    this.mark((at) => {
      for (let i = lifts.length - 1, n = 0; i > level; i--, n++) {
        lifts[i]!.forEach((box, k) => {
          box.death = at + n * 0.2 + k * 0.002;
        });
        lifts[i] = [];
      }
    });
    this.wait(1);
    lifts.fill([], level + 1);
  }

  /* At work. */

  /** Each piece to the nearer builder; one as far from both, to each in turn. */
  private shared(pieces: readonly Piece[]): Pair<Piece[]> {
    const groups: Pair<Piece[]> = [[], []],
      paths = this.lanes();
    let astride = 0;
    for (const p of pieces) {
      const nearer = paths[0].distance(p.x, p.z) - paths[1].distance(p.x, p.z);
      groups[Math.abs(nearer) < 0.06 ? ((astride++ % 2) as BuilderIndex) : nearer < 0 ? 0 : 1].push(p);
    }
    return groups;
  }
  job({ phase, gesture, pieces, rank = () => 0, removes = false, homeward = false }: Job) {
    if (!pieces.length) return;
    const paths = this.lanes(),
      { y } = this,
      standing = this.lifts.some((lift) => lift.length > 0),
      where = (builder: BuilderIndex, p: Piece) =>
        Math.max(
          standing ? LADDER.clear : LADDER.step,
          Math.min(paths[builder].length - 0.24, paths[builder].project(0, p.x, p.z)),
        ),
      groups = this.shared(pieces),
      low = Math.min(...pieces.map((p) => p.low));
    let passes = 1;
    const ordered = both((builder) => {
      const end = !homeward && this.along[builder] < paths[builder].length / 2 ? -1 : 1,
        ranks = [...new Set(groups[builder].map(rank))].sort((a, b) => (removes ? b - a : a - b));
      passes = Math.max(passes, ranks.length);
      return groups[builder]
        .map((piece) => {
          const turn = ranks.indexOf(rank(piece)),
            course = Math.round((piece.low - low) / 0.14) * (removes ? -0.32 : 0.32);
          return { piece, key: turn * 1000 + (turn % 2 ? 1 : -1) * end * where(builder, piece) + course };
        })
        .sort((a, b) => a.key - b.key)
        .map(({ piece }) => piece);
    });
    const spans = both((builder) => {
      const at = groups[builder].map((p) => where(builder, p));
      return at.length ? Math.max(...at) - Math.min(...at) : 0;
    });
    const work = workStep({
      phase,
      gesture,
      groups: ordered,
      where: (builder, p) => [where(builder, p)],
      spot: (builder, coords) => {
        const p = paths[builder].at(0, coords[0]!);
        return { x: p.x, y, z: p.z, tx: p.x - p.nx, ty: y + 0.4, tz: p.z - p.nz, along: coords[0]! };
      },
      min: 1.5 + (passes * Math.max(...spans)) / 0.9,
      weight: total(pieces),
      removes,
      smoothing: 0.05,
    });
    if (!work) return;
    // Turned to a piece aside, shoulders would not fit between two walls.
    const { at } = work;
    work.at = (builder, progress) => {
      const spot = at(builder, progress),
        { nx, nz, narrow } = paths[builder].at(0, spot.along);
      return narrow ? { ...spot, tx: spot.x - nx, tz: spot.z - nz } : spot;
    };
    this.stroll(both((builder) => work.at(builder, 0).along));
    this.steps.push(work);
    this.here = both((builder) => work.at(builder, 1));
    this.along = both((builder) => work.at(builder, 1).along);
  }

  /** The lowest of these levels from which a piece is in reach, `reach` above the feet. */
  private reached(p: Piece, levels: readonly number[], reach: number) {
    return levels.find((level) => p.low < this.rig!.levels[level]!.y + reach) ?? levels.at(-1)!;
  }
  /** Takes these pieces down, from the top; for good, the scaffold goes with them. */
  dismantle(pieces: readonly Piece[], levels: readonly number[], forGood = false) {
    for (const level of [...levels].reverse()) {
      const list = pieces.filter((p) => this.reached(p, levels, 0.7) === level);
      if (!list.length) continue;
      if (forGood) this.unrig(level);
      else this.climbTo(level);
      this.job({
        phase: 'removal',
        gesture: Gesture.Hammer,
        pieces: list,
        rank: (p) => Math.floor((p.low + 0.001) / 0.42),
        removes: true,
      });
    }
  }
  /** Floor, walls, then the roof over them. */
  raise(pieces: readonly Piece[], levels: readonly number[]) {
    const floor = pieces.filter((p) => FLOOR.test(p.name)),
      walls = pieces.filter(isWall),
      top = pieces.filter((p) => TOP.test(p.name));
    if (floor.length) {
      this.climbTo(levels[0]!);
      this.job({
        phase: 'floor',
        gesture: Gesture.Hammer,
        pieces: floor,
        rank: (p) => (/hall-floor/.test(p.name) ? 0 : 1),
      });
    }
    for (const level of levels) {
      const list = walls.filter((p) => this.reached(p, levels, 0.7) === level);
      if (!list.length) continue;
      this.climbTo(level);
      const low = Math.min(...list.map((p) => p.low));
      this.job({
        phase: 'walls',
        gesture: Gesture.Lay,
        pieces: list,
        rank: (p) => Math.floor((p.low - low + 0.01) / 0.28),
      });
    }
    if (!top.length) return;
    this.climbTo(levels.at(-1)!);
    this.job({ phase: 'roofing', gesture: Gesture.Lay, pieces: top, rank: (p) => (/parapet/.test(p.name) ? 1 : 0) });
  }
  /** Sills, frames and doors from the top down, the scaffold with them. */
  finish(pieces: readonly Piece[]) {
    const list = pieces.filter((p) => p.category === 'finish'),
      levels = this.rig!.levels.map((_, level) => level);
    for (const level of [...levels].reverse()) {
      const own = list.filter((p) => this.reached(p, levels, 0.55) === level);
      if (level && !own.length) continue;
      this.unrig(level);
      // Back to the ladder with the work: nobody brushes past a sill that is just set.
      this.job({ phase: 'finishing', gesture: Gesture.Hammer, pieces: own, homeward: true });
    }
  }

  /** A pitched roof, from its slopes: set, or taken away. */
  private onSlopes(pieces: readonly Piece[], removes: boolean) {
    const covering = pieces.filter((p) => p.category === 'covering' && !TOP.test(p.name)),
      laths = pieces.filter((p) => p.category === 'lath'),
      { lane, y } = this.rig!.levels[this.level]!,
      purlin = pieces.find((p) => p.name === 'hall-ridge-purlin'),
      // Astride the ridge purlin, never inside it.
      roof = roofOf(covering, 0, Math.max(0.28, (purlin?.hx ?? 0) + 0.245)),
      state = { tier: { levels: [0, y] }, level: 1, built: 1, deck: [], lifts: [] } as unknown as TierState,
      rows = (p: Piece) => (/ridge/.test(p.name) ? 500 : Math.round((p.y + 10) / 0.09));
    this.lane = lane!;
    const parts = [
      { phase: 'laths', pieces: laths, min: 5 },
      { phase: 'covering', pieces: covering, min: 16 },
    ];
    if (removes) parts.reverse();
    parts.forEach((part, i) =>
      this.onRoof(state, {
        ...part,
        phase: removes ? 'roof removal' : part.phase,
        roof,
        rows,
        enter: !i,
        leave: i > 0,
        weight: total(part.pieces),
        removes,
      }),
    );
  }
  private carpentry(pieces: readonly Piece[], removes: boolean) {
    this.job({
      phase: removes ? 'frame removal' : 'frame',
      gesture: Gesture.Hammer,
      pieces: pieces.filter((p) => frameRank(p) >= 0 && p.category !== 'lath'),
      rank: frameRank,
      removes,
    });
  }
  /** The glazed pavilion over the mathematics, on the two topmost levels. */
  crown(pieces: readonly Piece[]) {
    const top = this.rig!.levels.length - 1;
    this.raise(pieces, [top - 1, top]);
    this.climbTo(top);
    this.carpentry(pieces, false);
    this.onSlopes(pieces, false);
  }
  uncrown(pieces: readonly Piece[]) {
    const top = this.rig!.levels.length - 1;
    this.climbTo(top);
    this.onSlopes(pieces, true);
    this.carpentry(pieces, true);
    this.dismantle(
      pieces.filter((p) => frameRank(p) < 0 && (p.category !== 'covering' || TOP.test(p.name))),
      [top - 1, top],
    );
  }

  /** From the lawn: each builder's own pieces, standing at that spot. */
  garden(rounds: ReadonlyArray<{ pieces: Pair<Piece[]>; spots: Pair<Spot2> }>, removes = false) {
    for (const { pieces, spots } of rounds) {
      this.go(both((builder) => [spots[builder]]));
      const work = workStep({
        phase: 'garden',
        gesture: Gesture.Lay,
        groups: pieces,
        where: () => [0],
        spot: (builder) => ({ ...spots[builder], y: 0, tx: 0, ty: 0.3, tz: 0, along: 0 }),
        min: 4,
        weight: 6,
        removes,
        smoothing: 0.5,
      });
      if (!work) continue;
      this.steps.push(work);
      this.here = both((builder) => work.at(builder, 1));
    }
  }
}
const LAWN: Height = () => 0;

/* The departments. */

const within = (p: Piece, r: Rect) => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1;
const isTree = (p: Piece) => p.category === 'tree';
interface Change {
  added: readonly Piece[];
  removed: readonly Piece[];
}
const inside = ({ added, removed }: Change, keep: (p: Piece) => boolean): Change => ({
  added: added.filter(keep),
  removed: removed.filter(keep),
});
/** The pieces of the tree that stands there: its trunk, then its crown. */
const treeAt = (pieces: readonly Piece[], x: number, z: number) =>
  pieces.filter((p) => isTree(p) && Math.hypot(p.x - x, p.z - z) < 0.3).sort((a, b) => a.y - b.y);
const PLANTED = {
  medicine: [
    { x: -2.65, z: -4.65 },
    { x: -1.85, z: -3.15 },
    { x: -1.85, z: -4.45 },
  ],
  geography: [
    { x: 2.8, z: -4.7 },
    { x: 3.45, z: -2.8 },
    { x: 2.65, z: -2.3 },
  ],
  mathematics: [{ x: -4.6, z: 2.5 }],
};

/** Trees that both levels have, in the way all the same: taken out first, replanted last. */
export const isTransplanted = (level: number, p: Piece) =>
  level === 2 && [...PLANTED.medicine, PLANTED.geography[1]!].some((tree) => treeAt([p], tree.x, tree.z).length > 0);

/** Everything about these two is symmetrical around that line. */
const MIDDLE = -3.75,
  ENDS = { low: -7.1875, high: -0.3125 };

const MEDICINE = { ...ENDS, front: -3.75, back: -6.25 };
/** The campus stops at the west wall: no post there, planks on brackets. */
const medicineLoop = halves(MEDICINE, true, { back: NARROW });
function medicine(level: Level, { added, removed }: Change) {
  const crew = new CampusCrew([
      { x: level === 2 ? -2.25 : -3.1, z: level === 2 ? -3.76 : MIDDLE - 0.3 },
      { x: level === 2 ? -1 : -3.1, z: level === 2 ? -4.3 : MIDDLE + 0.3 },
    ]),
    [first, second, third] = PLANTED.medicine as [Spot2, Spot2, Spot2];
  /** The two sides of the wall, or of the lawn, are each other's mirror. */
  const mirrored = (x: number, z: number): Pair<Spot2> => [
    { x, z },
    { x, z: 2 * MIDDLE - z },
  ];
  const trees = (pieces: readonly Piece[], removes: boolean) => {
    const [trunk, ...leaves] = treeAt(pieces, third.x, third.z),
      rounds: Parameters<CampusCrew['garden']>[0] = [
        {
          pieces: [treeAt(pieces, first.x, first.z), treeAt(pieces, second.x, second.z)],
          spots: [
            { x: -2.65, z: -3.78 },
            { x: -1, z: -3.15 },
          ],
        },
        {
          pieces: [[trunk!], leaves],
          spots: [
            { x: -2.25, z: -3.72 },
            { x: -1, z: -4.45 },
          ],
        },
      ];
    crew.garden(removes ? [...rounds].reverse() : rounds, removes);
  };
  if (level === 1) {
    const rig: Rig = { levels: LIFTS.first.map((y) => ({ y, paths: medicineLoop })), ground: LAWN };
    crew.enter(rig, [[], []]);
    crew.raise(
      added.filter((p) => !isTree(p)),
      [0, 1, 2],
    );
    crew.finish(added);
    crew.home();
    crew.go(mirrored(-3.1, MIDDLE - 0.3).map((p) => [p]) as Pair<Spot2[]>);
    trees(added, false);
  } else if (level === 2) {
    // The trees make room for the scaffolds of the wings, and come back.
    trees(removed, true);
    const pair = (points: readonly Spot2[], walls?: number[]): Pair<Path> =>
      both((builder) => {
        const own = points.map((p) => mirrored(p.x, p.z)[builder]);
        return new Path(own, builder ? { x: -4, z: -1.25 } : { x: -4, z: -6.25 }, walls);
      });
    // Two openings in the front, from inside the wings to come.
    const opening = pair([
        { x: -3.45, z: -5.2 },
        { x: -3.45, z: -7.05 },
      ]),
      wing = both((builder) => {
        const points = [
          { x: -3.38, z: -5.3125 + OFF },
          { x: -1.25 + OFF, z: -5.3125 + OFF },
          { x: -1.25 + OFF, z: -7.1875 - OFF },
          { x: -3.5, z: -7.1875 - OFF },
        ].map((p) => mirrored(p.x, p.z)[builder]);
        return new Path(points, mirrored(-2.5, -6.25)[builder]);
      }),
      levels = (paths: Pair<Path>): Rig => ({ levels: LIFTS.first.map((y) => ({ y, paths })), ground: LAWN });
    const building = removed.filter((p) => !isTree(p));
    crew.enter(levels(opening), mirrored(-2.9, -4.4).map((p) => [p]) as Pair<Spot2[]>);
    crew.dismantle(building, [0, 1, 2], true);
    crew.unrig();
    crew.home();
    crew.enter(levels(wing), mirrored(-3.1, -5.05).map((p) => [p]) as Pair<Spot2[]>);
    crew.raise(
      added.filter((p) => !isTree(p)),
      [0, 1, 2],
    );
    crew.finish(added);
    crew.home();
    crew.go(mirrored(-3.05, -4.4).map((p) => [p]) as Pair<Spot2[]>);
    trees(added, false);
  } else {
    const base = 1.7,
      ground: Height = (x, z) => (x > -3.7 && Math.abs(z - MIDDLE) > 1.56 && Math.abs(z - MIDDLE) < 3.44 ? 1.78 : 0),
      // Above the parapets of the wings.
      heights = [0, base + 0.4, base + LIFTS.next[1]!],
      rig: Rig = { levels: heights.map((y) => ({ y, paths: medicineLoop })), ground };
    crew.enter(rig, [[], []]);
    crew.dismantle(removed, [1, 2]);
    crew.raise(added, [1, 2]);
    crew.finish(added);
  }
  return crew;
}

const GEOGRAPHY = { front: 4.0625, back: 5.9375 },
  /** The seams of its three modules. */
  SEAMS = [-7.1875, -4.6875, -2.8125, -0.3125] as const;
const GEO_ROOF = { 1: [1.5, 1.5, 1.5], 2: [1.5, 2.95, 1.5], 3: [2.95, 4.4, 1.5] } as const;
/** What stands at that level of the building, seen by a post. */
const geographyTop =
  (level: Level): Height =>
  (x, z) =>
    x < 4.05 || x > 5.95
      ? 0
      : z < SEAMS[0] || z > SEAMS[3]
        ? 0
        : GEO_ROOF[level][z < SEAMS[1] ? 0 : z < SEAMS[2] ? 1 : 2];
function geography(level: Level, { added, removed }: Change) {
  const crew = new CampusCrew([
      { x: 3.3, z: MIDDLE - 0.1 },
      { x: level === 2 ? 2.7 : 3.4, z: level === 2 ? -3.2 : MIDDLE + 0.35 },
    ]),
    [first, second, third] = PLANTED.geography as [Spot2, Spot2, Spot2],
    middle = halves({ ...GEOGRAPHY, low: SEAMS[1], high: SEAMS[2] }, true),
    storey = (paths: Pair<Path>, base: number, ground: Height): Rig => ({
      levels: [0, base + 0.44, base + 1].map((y) => ({ y, paths })),
      ground,
    });
  if (level === 1) {
    const paths = halves({ ...GEOGRAPHY, ...ENDS }, true);
    crew.enter({ levels: LIFTS.first.map((y) => ({ y, paths })), ground: LAWN }, [[], []]);
    crew.raise(
      added.filter((p) => !isTree(p)),
      [0, 1, 2],
    );
    crew.finish(added);
    crew.home();
    crew.garden([
      {
        pieces: [treeAt(added, first.x, first.z), treeAt(added, second.x, second.z)],
        spots: [
          { x: 2.8, z: -3.8 },
          { x: 2.55, z: -2.8 },
        ],
      },
      {
        pieces: [treeAt(added, third.x, third.z).slice(1), treeAt(added, third.x, third.z).slice(0, 1)],
        spots: [
          { x: 1.75, z: -2.75 },
          { x: 1.75, z: -1.95 },
        ],
      },
    ]);
  } else if (level === 2) {
    /** One tree stands where the scaffold goes. */
    const tree = (pieces: readonly Piece[], removes: boolean) => {
        const [trunk, ...leaves] = treeAt(pieces, second.x, second.z);
        crew.garden(
          [
            {
              pieces: [[trunk!], leaves],
              spots: [
                { x: 3.3, z: MIDDLE - 0.1 },
                { x: 2.65, z: -3.1 },
              ],
            },
          ],
          removes,
        );
      },
      stones = (pieces: readonly Piece[]) => pieces.filter((p) => !isTree(p));
    tree(removed, true);
    crew.enter(storey(middle, 1.42, geographyTop(1)), [[], []]);
    crew.dismantle(stones(removed), [1, 2]);
    crew.raise(stones(added), [1, 2]);
    crew.finish(added);
    crew.home();
    tree(added, false);
  } else {
    // The front module first, against the middle one; then the third storey of that one.
    const centre = (SEAMS[0] + SEAMS[1]) / 2,
      [front, back] = [GEOGRAPHY.front - OFF, GEOGRAPHY.back + OFF],
      block = { x: 5, z: centre },
      paths: Pair<Path> = [
        new Path(
          [
            { x: front, z: centre },
            { x: front, z: SEAMS[0] - OFF },
            { x: back, z: SEAMS[0] - OFF },
            { x: back, z: SEAMS[1] - 0.05 },
          ],
          block,
        ),
        new Path(
          [
            { x: front, z: centre },
            { x: front, z: SEAMS[1] + 0.45 },
          ],
          block,
        ),
      ],
      low = (p: Piece) => p.z < SEAMS[1] + 0.02 || (p.low < 2.8 && p.low > 1.4);
    crew.enter(storey(paths, 1.42, geographyTop(2)), [[{ x: 3.5, z: centre + 0.5 }], [{ x: 3.5, z: centre + 1 }]]);
    crew.dismantle(removed.filter(low), [1, 2]);
    crew.raise(added.filter(low), [1, 2]);
    crew.finish(added.filter(low));
    crew.home();
    const [oldRoof, thirdFloor] = [removed, added].map((list) => list.filter((p) => !low(p))) as [Piece[], Piece[]];
    crew.enter(storey(middle, 2.87, geographyTop(3)), [[{ x: 3.5, z: MIDDLE - 0.6 }], [{ x: 3.5, z: MIDDLE - 0.1 }]]);
    crew.dismantle(oldRoof, [1, 2]);
    crew.raise(thirdFloor, [1, 2]);
    crew.finish(thirdFloor);
  }
  return crew;
}

const HALL = { half: 3.4375, wide: 5.9375, crown: 1.5625, front: 5.3125, back: 7.1875 };
/** The roof of the pavilion overhangs both façades: the whole front is worked from that much further. */
const HALL_OFF = 0.345;
/** Of its stairs. */
const STEP = 0.3125,
  STAIRS = 2.5,
  /** From the edge of the platform to its masons: any wider and a neighbour's wall is in the way. */
  LEDGE = 0.21;
interface Hall {
  level: Level;
  /** The top of its platform, the front of its stairs, half its width. */
  foot: number;
  stairs: number;
  half: number;
  /** The roof of the main body. */
  roof: number;
}
const hallOf = (level: Level): Hall => ({
  level,
  foot: 0.28 * level,
  stairs: 5 - 2 * level * STEP,
  half: level === 3 ? 6.25 : 3.75,
  roof: 0.28 * level + STOREY * level - 0.05,
});
/** The platform and its stairs. */
const hallGround =
  ({ foot, stairs, half }: Hall): Height =>
  (x, z) =>
    z >= 4.98 && Math.abs(x) <= half
      ? foot
      : Math.abs(x) <= STAIRS && z >= stairs
        ? 0.14 * Math.min(Math.round(foot / 0.14), Math.floor((z - stairs) / STEP + 1e-6) + 1)
        : 0;
/** Around the body: the ground floor, each storey above it, then the pavilion on its roof. */
function hallRig(hall: Hall): Rig & { storeys: number[][] } {
  const loop = (half: number, side = OFF) =>
    halves({ low: -half, high: half, front: HALL.front, back: HALL.back }, false, {
      front: HALL_OFF,
      side,
      back: HALL_OFF,
    });
  const levels: Rig['levels'] = LIFTS.first.map((y) => ({
      y: hall.foot + y,
      paths: loop(hall.level === 3 ? HALL.wide : HALL.half),
    })),
    storeys = [[0, 1, 2]];
  for (let storey = 1; storey < hall.level; storey++) {
    storeys.push(LIFTS.next.map((_, i) => levels.length + i));
    const base = hall.foot + STOREY * storey;
    levels.push(...LIFTS.next.map((y) => ({ y: base + y, paths: loop(HALL.half) })));
  }
  const wall = { x0: -HALL.crown, x1: HALL.crown, z0: HALL.front, z1: HALL.back };
  levels.push(
    ...LIFTS.crown.map((y) => ({
      y: hall.roof + y,
      paths: loop(HALL.crown, 0.46),
      lane: new Lane(wall, 0.46, HALL_OFF),
    })),
  );
  const steps = hallGround(hall);
  return {
    levels,
    storeys,
    ground: (x, z) =>
      z > HALL.front && z < HALL.back && Math.abs(x) < HALL.half
        ? hall.roof + 0.08
        : z > HALL.front && z < HALL.back && hall.level === 3 && Math.abs(x) < HALL.wide
          ? hall.foot + WALL + 0.08
          : steps(x, z),
  };
}
const isPortico = (p: Piece) => /portico/.test(p.name),
  isPlatform = (p: Piece) => /platform|mathematics-stair/.test(p.name);

function mathematics(level: Level, { added, removed }: Change) {
  const hall = hallOf(level),
    old = level > 1 ? hallOf((level - 1) as Level) : null,
    aside = (hall: Hall, x: number, z: number): Pair<Spot2> =>
      both((builder) => ({ x: SIGN[builder] * x, z: hall.stairs - z })),
    crew = new CampusCrew(aside(old ?? hall, 0.6, 0.8));
  const one = (spots: Pair<Spot2>) => spots.map((p) => [p]) as Pair<Spot2[]>;
  /** The pavilion stands on the roof of the main body, whose parapet it interrupts. */
  const isCrown = (hall: Hall) => (p: Piece) =>
    p.low >= hall.roof - 0.01 && Math.abs(p.x) < 1.95 && !TOP.test(p.name) && p.y > hall.roof + 0.01;
  /** Two trestles, one on each side of the portico. */
  const portico = (hall: Hall, removes: boolean) => {
    const paths = both(
      (builder) =>
        new Path(
          [
            { x: SIGN[builder] * 2.4, z: 4.97 },
            { x: SIGN[builder] * 1.45, z: 4.97 },
          ],
          { x: 0, z: 6 },
        ),
    );
    crew.enter(
      { levels: [0, 0.55].map((y) => ({ y: hall.foot + y, paths })), ground: hallGround(hall) },
      one(aside(hall, 2, 0.5)),
      hallGround(hall),
    );
    crew.climbTo(1);
    const pieces = (removes ? removed : added).filter(isPortico),
      rank = (p: Piece) => [/base/, /column$/, /capital/, /canopy/].findIndex((name) => name.test(p.name));
    crew.job({ phase: 'portico', gesture: removes ? Gesture.Hammer : Gesture.Lay, pieces, rank, removes });
    crew.unrig();
    crew.home();
    crew.go(one(aside(hall, 2, 0.5)), hallGround(hall));
  };
  const platform = (hall: Hall, pieces: Piece[], removes: boolean) => {
    const paths = both((builder) => {
      const s = SIGN[builder];
      return new Path(
        [
          { x: s * 0.05, z: hall.stairs - OFF },
          { x: s * (STAIRS + OFF), z: hall.stairs - OFF },
          { x: s * (STAIRS + OFF), z: 4.7 },
          { x: s * (hall.half + LEDGE), z: 4.7 },
          { x: s * (hall.half + LEDGE), z: 7.5 + LEDGE },
          { x: 0, z: 7.5 + LEDGE },
        ],
        { x: s * 0.6, z: 6 },
        [OFF, OFF, OFF, LEDGE, LEDGE],
      );
    });
    crew.enter({ levels: [{ y: 0, paths }], ground: LAWN }, [[], []]);
    crew.job({
      phase: removes ? 'removal' : 'platform',
      gesture: removes ? Gesture.Hammer : Gesture.Lay,
      pieces,
      rank: (p) =>
        /landing/.test(p.name) ? 90 : /stair/.test(p.name) ? 50 - Math.round(p.z / STEP) : Math.round(p.low / 0.14),
      removes,
    });
    crew.home();
  };
  const upstairs = (hall: Hall, rig: Rig) =>
    crew.enter(rig, one(aside(hall, 0.35, 0.3)), (x, z) => (z > 4.9 ? hall.foot : hallGround(hall)(x, z)));
  const downstairs = (hall: Hall) =>
    crew.go(one(aside(hall, 0.35, 0.3)), (x, z) => (z > 4.9 ? hall.foot : hallGround(hall)(x, z)));
  const body = (list: readonly Piece[]) => list.filter((p) => !isPortico(p) && !isPlatform(p) && !isTree(p));

  if (old) {
    portico(old, true);
    const rig = hallRig(old),
      crown = isCrown(old),
      gone = body(removed);
    upstairs(old, rig);
    crew.uncrown(gone.filter(crown));
    const rest = gone.filter((p) => !crown(p));
    crew.dismantle(rest, rig.storeys.flat(), true);
    crew.unrig();
    crew.home();
    downstairs(old);
    platform(old, removed.filter(isPlatform), true);
  }
  platform(hall, added.filter(isPlatform), false);
  const rig = hallRig(hall),
    crown = isCrown(hall),
    fresh = body(added),
    storeyOf = (p: Piece) => Math.max(0, Math.min(level - 1, Math.floor((p.low - hall.foot + 0.06) / STOREY)));
  upstairs(hall, rig);
  rig.storeys.forEach((levels, storey) =>
    crew.raise(
      fresh.filter((p) => !crown(p) && storeyOf(p) === storey),
      levels,
    ),
  );
  crew.crown(fresh.filter(crown));
  crew.finish(fresh);
  crew.home();
  downstairs(hall);
  portico(hall, false);
  const [trunk, ...leaves] = treeAt(added, PLANTED.mathematics[0]!.x, PLANTED.mathematics[0]!.z);
  if (trunk)
    crew.garden([
      {
        pieces: [[trunk], leaves],
        spots: [
          { x: -4.6, z: 1.6 },
          { x: -3.65, z: 2.5 },
        ],
      },
    ]);
  return crew;
}

/* The yard: the campus' own lawn, whatever the village around. */

/** Two carriers for three crews: each level leaves out the department with the least to do. */
function yardOf(level: Level): { yard: Yard; gates: Spot2[] } {
  const { stairs } = hallOf(level),
    trees = level === 1 ? [] : Object.values(PLANTED).flat(),
    // The wings of the medicine come that far, and their scaffold.
    lawn: Rect = { x0: { 1: -2.3, 2: -0.6, 3: -1.1 }[level], x1: 2.9, z0: -7.3, z1: stairs - 0.95 },
    medicine = { x: level === 1 ? -2.1 : -0.35, z: MIDDLE },
    geography = { x: 2.6, z: -3.6 },
    mathematics = { x: level === 3 ? -1 : 1, z: stairs - 1.2 },
    gates = [
      [medicine, geography],
      [medicine, mathematics],
      [mathematics, geography],
    ][level - 1]!,
    /** What each of them looks at when it hands its load over. */
    works = new Map<Spot2, Spot2>([
      [medicine, { x: -5, z: MIDDLE }],
      [geography, { x: 5, z: MIDDLE }],
      [mathematics, { x: 0, z: 6.25 }],
    ]);
  const yard = buildYard({
    // Nothing else stands on the lawn.
    apron: { x0: 0, x1: 0, z0: 90, z1: 90 },
    gates,
    stone: true,
    wood: true,
    free: (x, z, radius) =>
      x - radius >= lawn.x0 &&
      x + radius <= lawn.x1 &&
      z - radius >= lawn.z0 &&
      z + radius <= lawn.z1 &&
      trees.every((tree) => Math.hypot(tree.x - x, tree.z - z) > radius + 0.6),
    path: () => false,
    height: () => 0,
    carry: 2.6,
  });
  for (const carrier of [...yard.carriers.stone, ...yard.carriers.wood]) {
    const end = carrier.route.points.at(-1)!,
      gate = gates.reduce((a, b) =>
        Math.hypot(b.x - end.x, b.z - end.z) < Math.hypot(a.x - end.x, a.z - end.z) ? b : a,
      ),
      to = works.get(gate)!;
    carrier.handFace = Math.atan2(to.x - end.x, to.z - end.z);
  }
  return { yard, gates };
}

/** The works of one level: `removed` is what the one before had and this one has not. */
export function planUniversity({ level, seconds, ...change }: Change & { level: Level; seconds: number }) {
  const { added, removed } = change;
  for (const p of added) {
    if (isTree(p)) p.slow = 5;
    if (/flat-roof|landing/.test(p.name)) p.slow = 6;
  }
  for (const p of removed) if (isTree(p) || /flat-roof|landing/.test(p.name)) p.cut = 4;
  const flight: Flight = (piece, spot) => {
    if (isTree(piece)) return [0, -2.4, 0, 0];
    if (/flat-roof/.test(piece.name)) return [0, 0.4, 0, 0];
    return flightFrom(piece, spot);
  };
  const near = (trees: readonly Spot2[]) => (p: Piece) =>
    isTree(p) && trees.some((t) => Math.hypot(p.x - t.x, p.z - t.z) < 0.3);
  const crews = [
    medicine(
      level,
      inside(change, (p) => near(PLANTED.medicine)(p) || (!isTree(p) && within(p, { x0: -7, x1: -1, z0: -8, z1: 0 }))),
    ),
    geography(
      level,
      inside(change, (p) => near(PLANTED.geography)(p) || (!isTree(p) && within(p, { x0: 3.9, x1: 7, z0: -8, z1: 0 }))),
    ),
    mathematics(
      level,
      inside(change, (p) => near(PLANTED.mathematics)(p) || (!isTree(p) && p.z > 3)),
    ),
  ];
  const dated = crews.map((crew) => ({ ...schedule(crew.steps, seconds, flight), boxes: crew.boxes }));
  // A piece no job takes would stand from the start, or never leave.
  const left = [...added.filter((p) => p.birth < 0), ...removed.filter((p) => p.death === NEVER)];
  if (left.length)
    throw new Error(
      `University pieces without a date: ${[...new Set(left.map((p) => `${p.name} (${[p.x, p.y, p.z].map((v) => v.toFixed(2)).join()})`))].slice(0, 20).join(' · ')}`,
    );
  const [lead, ...others] = dated,
    end = Math.max(...dated.map((d) => d.end)),
    { yard, gates } = yardOf(level),
    stone = added
      .filter((p) => p.stone)
      .map((p) => p.birth)
      .sort((a, b) => a - b);
  return {
    ...sitePlan({
      tracks: lead!.tracks,
      phases: dated[2]!.phases,
      end,
      boxes: dated.flatMap((d) => d.boxes),
      set: added,
      middle: 0,
      apron: APRON,
    }),
    gates,
    /** Carriers turn to timber once most of the masonry is up. */
    woodFrom: stone[Math.floor(stone.length * 0.8)]!,
    crews: others.flatMap((d) => d.tracks),
    yard,
    /** The trees come last, on ground the carriers have left. */
    rest: Math.min(
      ...dated.flatMap(({ phases }) => phases.filter((p, i) => p.label === 'garden' && i > 0).map((p) => p.at)),
      end,
    ),
  };
}

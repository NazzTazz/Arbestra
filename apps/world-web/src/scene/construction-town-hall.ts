/**
 * Offline construction compiler, the town hall: the order in which the common house of
 * level 2 grows out of level 1. The hall stays in use: its walls keep their place, and its
 * scaffold leaves the way to the door free. Never imported by the player application.
 * docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §10.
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
  split,
  workStep,
  type Box,
  type BuilderIndex,
  type Flight,
  type Height,
  type Pair,
  type Piece,
  type Point,
  type Roof,
} from './construction-plan';

/** Along x, where the two builders meet at each end: one takes the front, the other the back. */
const MIDDLE = 0;
/** Neighbours' walls start at 1.66 on the long sides, 2.91 at the ends. */
const APRON: Rect = { x0: -1.66, x1: 1.66, z0: -2.92, z1: 2.92 };
const RING = { x: 1.403, z: 2.675 };
/** The scaffold's outer posts. */
const POSTS = { x: 1.643, z: 2.893, size: 0.034 };
/** Around the outline of level 2: its piers, then its floor. */
const LANE = new Lane({ x0: -1.12, x1: 1.12, z0: -2.24, z1: 2.24 }, RING.x - 1.12, RING.z - 2.24);

/** What the crew stands on: the inhabitants walk under the first lift, the last one is at the ends alone. */
const LEVELS = [0, 0.9, 1.8, 2.45, 3.05] as const;
type Level = 0 | 1 | 2 | 3 | 4;
/** A ladder stands in the middle of each end, through every floor: one builder on each side of it. */
const LADDER = { climb: 0.136, rail: 0.13, hatch: 0.3 };

/** The roofs: their ridge, where one steps over the ends of each slope, and where one stands beside the gable. */
const ROOFS = {
  old: { ridge: 0.28, over: [0.8, 0.75], gable: { z: 1.12, from: 0.35, to: 0.85 } },
  new: { ridge: 0, over: [0.95, 0.95], gable: { z: 1.42, from: 0.35, to: 0.95 } },
} as const;

type Part =
  | 'door'
  | 'porch'
  | 'piers'
  | 'beams'
  | 'slab'
  | 'floor'
  | 'walls'
  | 'frame'
  | 'laths'
  | 'covering'
  | 'gable'
  | 'boards'
  | 'trims';
function partOf(p: Piece): Part {
  if (/^gable-board$|^clock-/.test(p.name)) return 'boards';
  if (/^gable-/.test(p.name)) return 'gable';
  if (/^porch-/.test(p.name)) return 'porch';
  if (/-pier$/.test(p.name)) return 'piers';
  if (/^(hall-joist|lintel|belt)$/.test(p.name)) return 'beams';
  if (/flat-roof|parapet/.test(p.name)) return 'slab';
  if (p.category === 'covering') return 'covering';
  if (p.category === 'lath') return 'laths';
  if (['frame', 'ceiling', 'rafter'].includes(p.category)) return 'frame';
  if (p.y < 1.7) return 'door';
  if (p.category === 'floor') return 'floor';
  return p.category === 'finish' ? 'trims' : 'walls';
}

/** The place of the first name that matches: pieces of an earlier one are all set first. */
const inOrder =
  (...names: RegExp[]) =>
  (p: Piece) =>
    names.findIndex((name) => name.test(p.name));
/** Up a slope, row after row, then the ridge. */
const row = (p: Piece) => (/ridge/.test(p.name) ? 500 : Math.round((p.y + 10) / 0.09));
/** The frame of a gable, then its laths and its boards. */
const gableOrder = inOrder(/tie/, /king-post/, /rafter/, /strut|peg/, /ridge-purlin/, /purlin/, /chevron/, /lath/, /./);

interface Job {
  phase: string;
  gesture: Gesture;
  groups: Pair<Piece[]>;
  where?: (builder: BuilderIndex, piece: Piece) => number;
  /** Pieces of a lower rank are all set first; the crew turns round from one rank to the next. */
  rank?: ((piece: Piece) => number) | undefined;
  min: number;
  weight: number;
  removes?: boolean;
}

/** Metres along the wall by which a piece waits for the one that carries it, as they come in line. */
const after = (p: Piece) =>
  /window-sill/.test(p.name) ? -0.4 : /window-jamb|king-post/.test(p.name) ? 0.5 : /hall-peg/.test(p.name) ? 0.8 : 0;

class HallCrew extends Crew {
  private level: Level = 0;
  /** What stands of the scaffold, by lift. */
  private readonly lifts = new Map<string, Box[]>();

  constructor() {
    super(LANE);
    this.walk(
      both(() => 0.9),
      () => 0,
    );
    this.wait(0.4);
  }

  /** Which end each builder is nearer. */
  private ends(): Pair<-1 | 1> {
    return both((builder) => (this.along[builder] < LANE.length / 2 ? -1 : 1));
  }
  private around(pieces: readonly Piece[]): Pair<Piece[]> {
    return split(pieces, MIDDLE, () => 0);
  }
  /** The floor they are on now, whenever it is asked. */
  private floorAt(): Height {
    const y = LEVELS[this.level];
    return () => y;
  }

  /** Work from the ring: each builder starts from the end they are at. */
  private job({ phase, gesture, groups, rank = () => 0, min, weight, removes = false, ...job }: Job) {
    const lanes = this.lanes(),
      height = this.floorAt(),
      where =
        job.where ??
        ((builder: BuilderIndex, p: Piece) => {
          const along = lanes[builder].project(SIGN[builder], p.x, p.z);
          // Clear of the ladder's opening.
          return Math.max(0.36, Math.min(lanes[builder].length - 0.36, along));
        });
    const ends = this.ends();
    const ordered = both((builder) => {
      const ranks = [...new Set(groups[builder].map(rank))].sort((a, b) => (removes ? b - a : a - b)),
        low = Math.min(...groups[builder].map((p) => p.low));
      return groups[builder]
        .map((piece) => {
          const turn = ranks.indexOf(rank(piece)),
            course = Math.round((piece.low - low) / 0.14) * (removes ? -0.32 : 0.32);
          return {
            piece,
            key:
              turn * 1000 +
              (turn % 2 ? 1 : -1) * ends[builder] * where(builder, piece) +
              course +
              (removes ? -after(piece) : after(piece)),
          };
        })
        .sort((a, b) => a.key - b.key)
        .map(({ piece }) => piece);
    });
    const work = workStep({
      phase,
      gesture,
      groups: ordered,
      where: (builder, p) => [where(builder, p)],
      spot: (builder, coords) => {
        const along = coords[0]!,
          p = lanes[builder].at(SIGN[builder], along);
        return { x: p.x, y: height(p.x, p.z), z: p.z, tx: p.x - p.nx, ty: 0.4, tz: p.z - p.nz, along };
      },
      min,
      weight,
      removes,
      smoothing: 0.04,
    });
    if (!work) return;
    this.walk(
      both((builder) => work.at(builder, 0).along),
      height,
    );
    this.steps.push(work);
    const last = both((builder) => work.at(builder, 1));
    this.along = both((builder) => last[builder].along);
    this.here = last;
  }

  /* The scaffold. */

  private put(lift: string, boxes: readonly Omit<Box, 'birth' | 'death' | 'from' | 'cut'>[], at: number) {
    const set = boxes.map(
      (box, i): Box => ({ ...box, birth: at + i * 0.012, death: NEVER, from: [0, 0.3, 0, 0], cut: 1 }),
    );
    this.boxes.push(...set);
    this.lifts.set(lift, [...(this.lifts.get(lift) ?? []), ...set]);
  }
  private raise(lift: string, boxes: () => Array<Omit<Box, 'birth' | 'death' | 'from' | 'cut'>>, seconds = 1.2) {
    this.mark((at) => this.put(lift, boxes(), at + 0.3));
    this.wait(seconds);
  }
  private dismantle(...lifts: string[]) {
    this.mark((at) =>
      lifts.forEach((lift, n) =>
        this.lifts.get(lift)?.forEach((box, i) => {
          box.death = at + n * 0.25 + i * 0.004;
        }),
      ),
    );
    this.wait(0.8);
  }

  /** Up or down the ladder at the end each builder is at, both at once. */
  private climbTo(to: Level, underway?: (at: number) => void) {
    const lanes = this.lanes(),
      ends = this.ends();
    this.walk(
      both((builder) => (ends[builder] < 0 ? 0.24 : lanes[builder].length - 0.24)),
      this.floorAt(),
    );
    this.onLadder(ends, LEVELS[this.level], LEVELS[to], underway);
    this.level = to;
    this.stepOff(ends);
  }
  private rung(builder: BuilderIndex, y: number, end: number) {
    return { x: MIDDLE + SIGN[builder] * LADDER.climb, y, z: end * RING.z };
  }
  private onLadder(ends: Pair<number>, from: number, to: number, underway?: (at: number) => void) {
    this.move(
      Gesture.Walk,
      both((builder) => [this.here[builder], this.rung(builder, from, ends[builder])]),
      'ahead',
    );
    if (underway) this.mark(underway);
    this.move(
      Gesture.Climb,
      both((builder) => [this.rung(builder, from, ends[builder]), this.rung(builder, to, ends[builder])]),
      'previous',
    );
  }
  /** From the ladder back onto the ring. */
  private stepOff(ends: Pair<number>) {
    const y = LEVELS[this.level],
      off = both((builder) => ({ x: MIDDLE + SIGN[builder] * 0.24, y, z: ends[builder] * RING.z }));
    this.move(
      Gesture.Walk,
      both((builder) => [this.rung(builder, y, ends[builder]), off[builder]]),
      'ahead',
    );
    this.here = off;
    this.along = both((builder) => (ends[builder] < 0 ? 0.24 : this.lanes()[builder].length - 0.24));
  }

  /** Where they step over the end of a slope, from the ladder's floor. */
  private over(builder: BuilderIndex, end: number, roof: Roof, out: number): Point[] {
    const x = roof.middle + SIGN[builder] * out,
      y = roof.height(out, builder),
      floor = LEVELS[this.level];
    return [
      { x, y: floor, z: end * RING.z },
      { x, y: y + 0.08, z: end * RING.z },
      { x, y: y + 0.08, z: end * 2.2 },
      { x, y, z: end * 2.2 },
    ];
  }
  private ontoRoof(roof: Roof, out: Pair<number>) {
    const ends = this.ends(),
      up = both((builder) => this.over(builder, ends[builder], roof, out[builder]));
    this.walk(
      both((builder) => {
        const along = Math.abs(up[builder][0]!.x - MIDDLE);
        return ends[builder] < 0 ? along : LANE.length - along;
      }),
      this.floorAt(),
    );
    this.move(Gesture.Climb, up, 'previous');
    this.here = both((builder) => up[builder].at(-1)!);
  }
  private offRoof(roof: Roof, out: Pair<number>) {
    const ends = both((builder) => (this.here[builder].z < 0 ? -1 : 1)),
      down = both((builder) => this.over(builder, ends[builder], roof, out[builder]).reverse());
    this.acrossRoof(
      roof,
      both((builder) => down[builder][0]!),
    );
    this.move(Gesture.Climb, down, 'previous');
    this.here = both((builder) => down[builder].at(-1)!);
    this.along = both((builder) => {
      const along = Math.abs(this.here[builder].x - MIDDLE);
      return ends[builder] < 0 ? along : LANE.length - along;
    });
  }
  private acrossRoof(roof: Roof, to: Pair<Point>) {
    this.move(
      Gesture.Walk,
      both((builder) => {
        const from = this.here[builder],
          there = to[builder];
        return Array.from({ length: 9 }, (_, i) => {
          const x = from.x + ((there.x - from.x) * i) / 8;
          return { x, y: roof.height(Math.abs(x - roof.middle), builder), z: from.z + ((there.z - from.z) * i) / 8 };
        });
      }),
      'ahead',
    );
  }

  /** Standing on the slopes; the front builder works on the gable from beside it, never across it. */
  private onSlopes(
    roof: Roof,
    gable: { z: number; from: number; to: number },
    { groups, ...step }: Pick<Job, 'phase' | 'groups' | 'min' | 'weight'> & { removes: boolean },
  ) {
    const side = this.here[0].z < 0 ? -1 : 1;
    const work = workStep({
      ...step,
      gesture: Gesture.Hammer,
      groups,
      where: (_, p) => {
        const u = Math.abs(p.x - roof.middle);
        return partOf(p) === 'gable'
          ? [Math.max(gable.from, Math.min(gable.to, u)), side * gable.z]
          : [Math.max(roof.clear, u - 0.3), Math.max(-2.2, Math.min(2.2, p.z))];
      },
      spot: (builder, coords) => {
        const [u, z] = coords as [number, number],
          x = roof.middle + SIGN[builder] * u;
        return {
          x,
          y: roof.height(u, builder),
          z,
          tx: x + SIGN[builder] * 0.3,
          ty: roof.height(u + 0.3, builder),
          tz: z,
          along: 0,
        };
      },
      smoothing: 0.1,
    });
    if (!work) return;
    this.acrossRoof(
      roof,
      both((builder) => work.at(builder, 0)),
    );
    this.steps.push(work);
    this.here = both((builder) => work.at(builder, 1));
  }

  /** The slopes and the gable, in the order they are set; taken down the other way round. */
  private roof(
    phase: string,
    roof: Roof,
    { gable: beside }: { gable: { z: number; from: number; to: number } },
    covering: readonly Piece[],
    gable: readonly Piece[],
    removes: boolean,
    seconds: { min: number; weight: number },
  ) {
    const [front, back] = split(covering, roof.middle, (_, p) => {
        const at = row(p);
        return at * 100 + (at % 2 ? -p.z : p.z) + (/nail/.test(p.name) ? 0.15 : 0);
      }),
      cross = [...gable]
        .map((piece) => ({ piece, key: gableOrder(piece) * 1000 + row(piece) }))
        .sort((a, b) => a.key - b.key)
        .map(({ piece }) => piece),
      // While one is at the gable, the other goes on with the back.
      share = cross.length / (cross.length + front.length),
      cut = Math.round(back.length * (1 - share));
    const steps = [
      { groups: [front, back.slice(0, cut)] as Pair<Piece[]>, part: 1 - share },
      { groups: [cross, back.slice(cut)] as Pair<Piece[]>, part: share },
    ];
    if (removes) for (const { groups } of steps.reverse()) for (const group of groups) group.reverse();
    for (const { groups, part } of steps)
      this.onSlopes(roof, beside, {
        phase,
        groups,
        min: seconds.min * part,
        weight: seconds.weight * part,
        removes,
      });
  }

  private unroof(of: (part: Part) => Piece[]) {
    const { old } = ROOFS,
      covering = of('covering'),
      roof = roofOf(covering, old.ridge, 0.3);
    this.ontoRoof(roof, [...old.over]);
    this.roof('roof removal', roof, old, covering, of('gable'), true, { min: 26, weight: 52 });
    const laths = split(of('laths'), old.ridge, (_, p) => -row(p));
    this.onSlopes(roof, old.gable, { phase: 'roof removal', groups: laths, min: 4, weight: 6, removes: true });
    this.offRoof(roof, [...old.over]);
    this.climbTo(1);
    const porch = inOrder(/foot/, /post/, /brace/, /beam|tie/);
    this.job({
      phase: 'frame removal',
      gesture: Gesture.Hammer,
      groups: this.around([...of('frame'), ...of('boards'), ...of('porch')]),
      where: (_, p) => LANE.side(p.z),
      rank: (p) =>
        partOf(p) === 'porch'
          ? porch(p) - 9
          : partOf(p) === 'boards'
            ? 3
            : ['frame', 'ceiling', 'rafter'].indexOf(p.category),
      min: 14,
      weight: 30,
      removes: true,
    });
  }

  /** The hall before the door: its piers, what they carry, and the slab over the ground floor. */
  private hall(of: (part: Part) => Piece[]) {
    const piers = of('piers'),
      high = (p: Piece) => p.low >= LEVELS[1] + 0.1;
    for (const [level, min, weight] of [
      [0, 12, 26],
      [1, 10, 22],
    ] as const) {
      if (level !== this.level) this.climbTo(level);
      this.job({
        phase: 'piers',
        gesture: Gesture.Lay,
        // The back builder raises the last pier, from the end of the hall.
        groups: both((builder) => piers.filter((p) => high(p) === level > 0 && p.z > 1 === builder > 0)),
        where: (builder, p) => (builder ? LANE.length - 0.36 : LANE.side(p.z)),
        rank: (p) => Math.floor((p.low - LEVELS[level] + 0.01) / 0.42),
        min,
        weight,
      });
    }
    this.job({
      phase: 'floor',
      gesture: Gesture.Hammer,
      groups: this.around([...of('slab'), ...of('beams')]),
      where: (builder, p) => Math.max(0.36, Math.min(LANE.length - 0.36, LANE.project(SIGN[builder], p.x, p.z))),
      rank: inOrder(/flat-roof/, /lintel/, /joist/, /belt/, /parapet/),
      min: 14,
      weight: 30,
    });
  }

  private storey(of: (part: Part) => Piece[]) {
    this.raise('sides 2', () => sideLift(1));
    this.climbTo(2);
    this.job({
      phase: 'floor',
      gesture: Gesture.Hammer,
      groups: this.around(of('floor')),
      min: 9,
      weight: 16,
    });
    const walls = of('walls'),
      low = (p: Piece) => p.low < LEVELS[3] + 0.1;
    const wall = (pieces: Piece[], min: number, weight: number) =>
      this.job({
        phase: 'upper walls',
        gesture: Gesture.Lay,
        groups: this.around(pieces),
        rank: (p) => Math.floor((p.low - 1.9) / 0.28),
        min,
        weight,
      });
    wall(walls.filter(low), 20, 80);
    this.raise('lift 3', () => [...endPosts(2), ...sidePosts(2)]);
    // Its floor would be over their heads until they are on the ladder.
    this.climbTo(3, (at) => this.put('lift 3', [...endFloors(2), ...sideFloors(2)], at + 0.2));
    wall(
      walls.filter((p) => !low(p)),
      16,
      56,
    );
  }

  private newRoof(of: (part: Part) => Piece[]) {
    const { ridge, over, gable } = ROOFS.new,
      covering = of('covering'),
      boards = roofOf(covering, ridge, 0.3),
      // Steep: their feet are level where they stand, clear of what rises behind.
      roof: Roof = { ...boards, height: (u, builder) => boards.height(u, builder) + 0.03 };
    this.job({
      phase: 'frame',
      gesture: Gesture.Hammer,
      groups: this.around(of('frame')),
      where: (_, p) => LANE.side(p.z),
      rank: inOrder(
        /hall-tie/,
        /king-post/,
        /hall-rafter/,
        /strut|peg/,
        /ridge-purlin/,
        /ceiling/,
        /hall-purlin/,
        /chevron/,
      ),
      min: 18,
      weight: 40,
    });
    this.raise('lift 4', () => endPosts(3));
    this.climbTo(4, (at) => this.put('floor 4', endFloors(3), at + 0.2));
    this.ontoRoof(roof, [...over]);
    const laths = split(of('laths'), ridge, (_, p) => row(p));
    this.onSlopes(roof, gable, { phase: 'laths', groups: laths, min: 4, weight: 8, removes: false });
    this.roof('covering', roof, ROOFS.new, covering, of('gable'), false, { min: 30, weight: 70 });
    this.offRoof(roof, [...over]);
    this.climbTo(3, (at) => this.lifts.get('floor 4')!.forEach((box) => (box.death = at + 0.2)));
    this.dismantle('lift 4');
  }

  private finishes(of: (part: Part) => Piece[], opened: readonly Piece[]) {
    this.job({
      phase: 'clock',
      gesture: Gesture.Hammer,
      groups: this.around([...of('boards'), ...of('trims')]),
      rank: (p) => (partOf(p) === 'trims' ? 0 : 1 + inOrder(/board/, /rim/, /face/, /mark/)(p)),
      min: 14,
      weight: 24,
    });
    this.climbTo(0);
    this.dismantle('lift 3', 'sides 2', 'ends 2', 'lift 1');
    // The way in is widened last: the inhabitants use the old one until then.
    for (const removes of [true, false])
      this.job({
        phase: 'finishing',
        gesture: removes ? Gesture.Hammer : Gesture.Lay,
        groups: this.around(removes ? opened : of('door')),
        where: (builder, p) => LANE.side(builder ? 0.6 : p.z),
        rank: (p) => (/^timber-door/.test(p.name) ? 1 : 0),
        min: 5,
        weight: 6,
        removes,
      });
  }

  works(added: readonly Piece[], removed: readonly Piece[]) {
    const sorted = (pieces: readonly Piece[]) => {
      const parts = new Map<Part, Piece[]>();
      for (const p of pieces) parts.set(partOf(p), [...(parts.get(partOf(p)) ?? []), p]);
      return (part: Part) => parts.get(part) ?? [];
    };
    const of = sorted(added),
      old = sorted(removed);
    this.raise('lift 1', firstLift);
    this.raise('ends 2', () => endLift(1));
    this.climbTo(2);
    this.unroof(old);
    this.hall(of);
    this.storey(of);
    this.newRoof(of);
    this.finishes(of, old('door'));
  }
}

/* The scaffold's boxes. */

type Part3 = Omit<Box, 'birth' | 'death' | 'from' | 'cut'>;
const box = (name: string, sx: number, sy: number, sz: number, x: number, y: number, z: number): Part3 => ({
  name,
  sx,
  sy,
  sz,
  x,
  y,
  z,
});
/** Posts on the ground go below it: a neighbour's ground may be lower. */
const post = (x: number, z: number, from: number, to: number) =>
  box('post', POSTS.size, to - from + (from ? 0 : 0.5), POSTS.size, x, (to + from - (from ? 0 : 0.5)) / 2, z);
/** Planks of a rectangle whose top is at `y`, laid along its longer side. */
function planks(x0: number, x1: number, z0: number, z1: number, y: number): Part3[] {
  const alongX = x1 - x0 > z1 - z0,
    [long, wide] = alongX ? [x1 - x0, z1 - z0] : [z1 - z0, x1 - x0],
    rows = Math.max(1, Math.round(wide / 0.19)),
    lengths = Math.max(1, Math.round(long / 1.4));
  return Array.from({ length: rows * lengths }, (_, i) => {
    const a = (long * ((i % lengths) + 0.5)) / lengths,
      b = (wide * (Math.floor(i / lengths) + 0.5)) / rows,
      l = long / lengths - 0.012,
      w = wide / rows - 0.012;
    return alongX
      ? box('plank', l, 0.035, w, x0 + a, y - 0.0185, z0 + b)
      : box('plank', w, 0.035, l, x0 + b, y - 0.0185, z0 + a);
  });
}
/** One lift of the ladder at the middle of an end. */
function ladder(x: number, z: number, from: number, to: number): Part3[] {
  const rungs = Math.floor((to - from - 0.06) / 0.14);
  return [
    ...[-LADDER.rail, LADDER.rail].map((side) =>
      box('ladder', 0.035, to - from + (from ? 0 : 0.5), 0.035, x, (to + from - (from ? 0 : 0.5)) / 2, z + side),
    ),
    ...Array.from({ length: rungs }, (_, i) => box('rung', 0.025, 0.025, 0.23, x, from + 0.12 + i * 0.14, z)),
  ];
}
/** The floor of one end between two abscissas, open around the ladder. */
const endFloor = (end: number, x0: number, x1: number, y: number) => {
  const [z0, z1] = [end * 2.27, end * 2.87].sort((a, b) => a - b) as [number, number];
  return [...planks(x0, MIDDLE - LADDER.hatch, z0, z1, y), ...planks(MIDDLE + LADDER.hatch, x1, z0, z1, y)];
};
const rail = (y: number, x0: number, x1: number, z0: number, z1: number) =>
  box('rail', x1 - x0 || POSTS.size, 0.04, z1 - z0 || POSTS.size, (x0 + x1) / 2, y - 0.056, (z0 + z1) / 2);

/** The posts of the long sides, front then back: nothing in front of the door. */
const SIDES = [
  { x: -POSTS.x, posts: [-1.93, -0.98, 0.98, 1.93] },
  { x: POSTS.x, posts: [-1.73, -0.58, 0.58, 1.73] },
] as const;
/** One lift of the long sides, then the floor on it. */
const sidePosts = (from: Level) =>
  SIDES.flatMap(({ x, posts }) => posts.map((z) => post(x, z, LEVELS[from], LEVELS[from + 1]!)));
const sideFloors = (from: Level): Part3[] => {
  const y = LEVELS[from + 1]!;
  return SIDES.flatMap(({ x }) => {
    const [x0, x1] = [Math.sign(x) * 1.18, Math.sign(x) * 1.585].sort((a, b) => a - b) as [number, number];
    return [rail(y, x, x, -POSTS.z, POSTS.z), ...planks(x0, x1, -2.26, 2.26, y)];
  });
};
/** One lift of the ends, with its ladder, then its floor. */
const endPosts = (from: Level): Part3[] =>
  [-1, 1].flatMap((end) => [
    ...[-POSTS.x, MIDDLE, POSTS.x].map((x) => post(x, end * POSTS.z, LEVELS[from], LEVELS[from + 1]!)),
    ...ladder(MIDDLE, end * RING.z, LEVELS[from], LEVELS[from + 1]!),
  ]);
const endFloors = (from: Level): Part3[] => {
  const y = LEVELS[from + 1]!;
  return [-1, 1].flatMap((end) => [
    rail(y, -POSTS.x, POSTS.x, end * POSTS.z, end * POSTS.z),
    ...endFloor(end, -1.585, 1.585, y),
  ]);
};
const sideLift = (from: Level) => [...sidePosts(from), ...sideFloors(from)];
const endLift = (from: Level) => [...endPosts(from), ...endFloors(from)];
/** All around, up to the first floor. */
const firstLift = () => [...endLift(0), ...sideLift(0)];

/** The works of level 2: `removed` is what goes of level 1, in the same frame. */
export function planTownHall({
  added,
  removed,
  seconds,
}: {
  added: readonly Piece[];
  removed: readonly Piece[];
  seconds: number;
}) {
  /** Where each piece comes from. */
  const flight: Flight = (piece, spot) => (/flat-roof/.test(piece.name) ? [0, 0.4, 0, 0] : flightFrom(piece, spot));
  for (const piece of added) if (/flat-roof/.test(piece.name)) piece.slow = 6;
  const crew = new HallCrew();
  crew.works(added, removed);
  const { tracks, phases, end } = schedule(crew.steps, seconds, flight);
  // A piece no job takes would stand from the start, or never leave.
  const left = [...added.filter((p) => p.birth < 0), ...removed.filter((p) => p.death === NEVER)];
  if (left.length)
    throw new Error(
      `Town hall pieces without a date: ${[...new Set(left.map((p) => `${p.name} (${p.y.toFixed(2)})`))].join()}`,
    );
  return sitePlan({ tracks, phases, end, boxes: crew.boxes, set: added, middle: MIDDLE, apron: APRON });
}

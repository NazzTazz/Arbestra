/**
 * Offline construction compiler, the town hall: the order in which the market of
 * level 2 replaces the hall. The hall stays in use, so its walls are never taken
 * down: they are opened and dressed again in place, under a scaffold that leaves
 * the way to the door free. Never imported by the player application.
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
} from './construction-plan';

/** Along x, where the two builders meet at each end: near the axis of the upper room, clear of the old ridge. */
const MIDDLE = 0.32;
/** Half the length of the hall, along z. */
const END = 2.24;
/** Neighbours' walls start at 1.66 on the long sides, 2.91 at the ends. */
const APRON: Rect = { x0: -1.66, x1: 1.66, z0: -2.92, z1: 2.92 };
const RING = { x: 1.403, z: 2.675 };
/** The scaffold's outer posts. */
const POSTS = { x: 1.643, z: 2.893, size: 0.034 };
/** The lane of one builder: the face of the wall at `wall`, the walking line `out` of it. */
const half = (sign: number, wall: number, out: number) => {
  const reach = sign * (wall - MIDDLE);
  return new Lane({ x0: MIDDLE - reach, x1: MIDDLE + reach, z0: -END, z1: END }, out, RING.z - END);
};
const BACK = half(1, 1.12, RING.x - 1.12);
/** Around the ground floor, then around the upper room: there the front builder walks on the balcony. */
const LOWER: Pair<Lane> = [half(-1, -1.12, RING.x - 1.12), BACK],
  UPPER: Pair<Lane> = [half(-1, -0.42, 0.285), BACK];

/** What the crew stands on. The inhabitants walk under the first lift; the second is level with the balcony. */
const LEVELS = [0, 0.9, 1.795, 2.42] as const;
type Level = 0 | 1 | 2 | 3;
const TERRACE = 3.12,
  TRESTLE = 3.68;
/** A ladder stands in the middle of each end, through every floor: one builder on each side of it. */
const LADDER = { climb: 0.136, rail: 0.13, hatch: 0.3 };
/** On the terrace, one builder at each end of the pavilion. */
const PAVILION = { z: 1.7, x0: -0.14, x1: 0.76, ladder: -0.08, climb: -0.216 };

/** Pieces of the new hall, by the part of the works that sets them. */
const FLAT = /flat-roof|parapet/;
const is = {
  mortar: (p: Piece) => p.name === 'market-wall-mortar',
  trim: (p: Piece) => p.category === 'finish' || /rounded-window-(wood|sill)/.test(p.name),
  door: (p: Piece) => /market-niche|door-pier/.test(p.name),
  rail: (p: Piece) => /balcony-(side|end)/.test(p.name),
  canopy: (p: Piece) => /canopy|half-truss|dark-roof-slat/.test(p.name),
  board: (p: Piece) => p.name === 'hall-market-balcony-floor',
  /** The slab over the ground floor and the curb around it. */
  slab: (p: Piece) => p.low > 1.69 && p.y < 1.9 && (FLAT.test(p.name) || p.y < 1.779),
  terrace: (p: Piece) => p.low > 3.03 && p.y < 3.2 && (FLAT.test(p.name) || /rounded/.test(p.name)),
};
type Part = 'ground' | 'slab' | 'boards' | 'room' | 'terrace' | 'pavilion' | 'canopy' | 'rails' | 'trims' | 'door';
function partOf(p: Piece): Part {
  if (is.door(p)) return 'door';
  if (is.rail(p)) return 'rails';
  if (is.canopy(p)) return 'canopy';
  if (is.board(p)) return 'boards';
  if (is.slab(p)) return 'slab';
  if (is.terrace(p)) return 'terrace';
  if (p.low > TERRACE - 0.01) return 'pavilion';
  if (is.trim(p)) return 'trims';
  return p.y < 1.7 ? 'ground' : 'room';
}

/** The place of the first name that matches: pieces of an earlier one are all set first. */
const inOrder =
  (...names: RegExp[]) =>
  (p: Piece) =>
    names.findIndex((name) => name.test(p.name));

/** The stones and boards of the old hall whose place a new one takes, by the new one. */
function renewals(added: readonly Piece[], removed: readonly Piece[]) {
  const found = new Map<Piece, Piece>(),
    near = (a: number, b: number) => Math.abs(a - b) < 0.02;
  for (const piece of added) {
    if (partOf(piece) !== 'ground' || is.mortar(piece)) continue;
    const old = removed.find(
      (p) =>
        p.stone === piece.stone &&
        near(p.x, piece.x) &&
        near(p.z, piece.z) &&
        // The new hall stands 2 cm higher.
        near(p.y + 0.02, piece.y) &&
        near(p.hx, piece.hx) &&
        near(p.hy, piece.hy) &&
        near(p.hz, piece.hz),
    );
    if (old) found.set(piece, old);
  }
  return found;
}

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

class HallCrew extends Crew {
  private level: Level = 0;
  /** What stands of the scaffold, by lift. */
  private readonly lifts = new Map<string, Box[]>();

  constructor() {
    super(LOWER[0]);
    this.walk(
      both(() => 0.9),
      () => 0,
    );
    this.wait(0.4);
  }

  protected override lanes() {
    return this.level > 1 ? UPPER : LOWER;
  }
  /** Which end each builder is nearer. */
  private ends(): Pair<-1 | 1> {
    return both((builder) => (this.along[builder] < this.lanes()[builder].length / 2 ? -1 : 1));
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
          return { piece, key: turn * 1000 + (turn % 2 ? 1 : -1) * ends[builder] * where(builder, piece) + course };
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

  /** The old roof, from its slopes, reached over the gables; then its frame, from under the eaves. */
  private unroof(removed: readonly Piece[]) {
    const covering = removed.filter((p) => p.category === 'covering'),
      laths = removed.filter((p) => p.category === 'lath'),
      roof = roofOf(covering, 0, 0.3),
      state = { tier: null as never, level: 0, built: 0, deck: [], lifts: [] };
    /** Where they step over the gable, from the ladder's end. */
    const over = (builder: BuilderIndex, end: number) => {
      const x = [-0.66, 0.9][builder]!,
        y = roof.height(Math.abs(x), builder);
      return [
        { x, y: LEVELS[2], z: end * RING.z },
        { x, y: y + 0.08, z: end * RING.z },
        { x, y: y + 0.08, z: end * 2.2 },
        { x, y, z: end * 2.2 },
      ];
    };
    const ends = this.ends();
    this.walk(
      both((builder) => {
        const along = Math.abs(over(builder, 1)[0]!.x - MIDDLE);
        return ends[builder] < 0 ? along : this.lanes()[builder].length - along;
      }),
      this.floorAt(),
    );
    const up = both((builder) => over(builder, ends[builder]));
    this.move(Gesture.Climb, up, 'previous');
    this.here = both((builder) => up[builder].at(-1)!);
    const rows = (p: Piece) => (/ridge/.test(p.name) ? 500 : Math.round((p.y + 10) / 0.09));
    for (const [pieces, min, weight] of [
      [covering, 14, 34],
      [laths, 4, 6],
    ] as const)
      this.onRoof(state, {
        phase: 'roof removal',
        pieces,
        roof,
        enter: false,
        leave: false,
        rows,
        min,
        weight,
        removes: true,
      });
    const back = both((builder) => (this.here[builder].z < 0 ? -1 : 1)),
      down = both((builder) => over(builder, back[builder]).reverse());
    this.move(
      Gesture.Walk,
      both((builder) => {
        const from = this.here[builder],
          to = down[builder][0]!;
        return Array.from({ length: 9 }, (_, i) => {
          const x = from.x + ((to.x - from.x) * i) / 8;
          return { x, y: roof.height(Math.abs(x), builder), z: from.z + ((to.z - from.z) * i) / 8 };
        });
      }),
      'ahead',
    );
    this.move(Gesture.Climb, down, 'previous');
    this.here = both((builder) => down[builder].at(-1)!);
    this.along = both((builder) => {
      const along = Math.abs(this.here[builder].x - MIDDLE);
      return back[builder] < 0 ? along : this.lanes()[builder].length - along;
    });
    this.climbTo(1);
    this.job({
      phase: 'frame removal',
      gesture: Gesture.Hammer,
      groups: split(
        removed.filter((p) => ['rafter', 'ceiling', 'frame'].includes(p.category)),
        0,
        () => 0,
      ),
      where: (builder, p) => this.lanes()[builder].side(p.z),
      rank: (p) => (p.category === 'frame' ? 0 : p.category === 'ceiling' ? 1 : 2),
      min: 10,
      weight: 22,
      removes: true,
    });
  }

  /** The ground floor's walls, opened then dressed again: stone by stone, what is above stays up. */
  private groundFloor(added: readonly Piece[], opened: readonly Piece[]) {
    const high = (p: Piece) => p.low >= LEVELS[1] + 0.1;
    const walls = added.filter((p) => partOf(p) === 'ground' && !is.mortar(p));
    const from = (level: Level, removes: boolean, min: number, weight: number) => {
      if (level !== this.level) this.climbTo(level);
      this.job({
        phase: removes ? 'opening' : 'walls',
        gesture: removes ? Gesture.Hammer : Gesture.Lay,
        groups: this.around((removes ? opened : walls).filter((p) => high(p) === level > 0)),
        rank: removes ? undefined : (p) => Math.floor((p.low - LEVELS[level] + 0.01) / 0.42),
        min,
        weight,
        removes,
      });
    };
    from(1, true, 8, 12);
    from(0, true, 8, 14);
    from(0, false, 16, 48);
    from(1, false, 12, 32);
  }

  private upperRoom(of: (part: Part) => Piece[]) {
    this.climbTo(2);
    const slab = of('slab'),
      floor = [...of('boards'), ...of('room').filter((p) => p.category === 'floor')],
      walls = of('room').filter((p) => p.category !== 'floor' && !is.mortar(p));
    // Lowered in one piece while they hold still.
    this.job({
      phase: 'floor',
      gesture: Gesture.Lay,
      groups: this.around(slab.filter((p) => !is.mortar(p))),
      rank: (p) => (/flat-roof/.test(p.name) ? 0 : 1),
      min: 8,
      weight: 8,
    });
    this.dismantle('props');
    this.raise('back 2', () => [...backLift(LEVELS[1], LEVELS[2]), ...backFloor(LEVELS[2])]);
    this.job({
      phase: 'floor',
      gesture: Gesture.Hammer,
      groups: this.around(floor),
      min: 7,
      weight: 9,
    });
    const split = LEVELS[3] + 0.1;
    const wall = (pieces: Piece[], min: number, weight: number) =>
      this.job({
        phase: 'upper walls',
        gesture: Gesture.Lay,
        groups: this.around(pieces),
        rank: (p) => Math.floor((p.low - 1.77) / 0.28),
        min,
        weight,
      });
    wall(
      walls.filter((p) => p.low < split),
      20,
      78,
    );
    this.raise('lift 3', () => [...endLift(LEVELS[2], LEVELS[3]), ...backLift(LEVELS[2], LEVELS[3])]);
    // Its floor is over their heads until they are on the ladder.
    this.climbTo(3, (at) => this.put('floor 3', [...floors(LEVELS[3]), ...balconyTrestle()], at + 0.2));
    wall(
      walls.filter((p) => p.low >= split),
      16,
      54,
    );
    this.job({
      phase: 'terrace',
      gesture: Gesture.Lay,
      groups: this.around(of('terrace').filter((p) => !is.mortar(p))),
      rank: (p) => (/flat-roof/.test(p.name) ? 0 : 1),
      min: 8,
      weight: 9,
    });
  }

  /** The clock's pavilion, one builder at each end of it: it fills the terrace from front to back. */
  private pavilion(pieces: readonly Piece[]) {
    // Over the parapet; the back builder goes on to the other end.
    const ends = this.ends(),
      sides = both((builder) => (builder ? -ends[0] : ends[0])),
      lip = TERRACE + 0.1;
    this.walk(
      both((builder) => (ends[builder] < 0 ? 0.24 : this.lanes()[builder].length - 0.24)),
      this.floorAt(),
    );
    this.onLadder(ends, LEVELS[3], lip);
    const landing = both((builder) => {
      const { x, z } = this.rung(builder, lip, ends[builder]),
        inside = ends[builder] * 1.9;
      return [
        { x, y: lip, z },
        { x, y: lip, z: inside },
        { x, y: TERRACE, z: inside },
        { x, y: TERRACE, z: sides[builder] * PAVILION.z },
      ];
    });
    this.move(Gesture.Walk, landing, 'ahead');
    this.here = both((builder) => landing[builder].at(-1)!);
    this.dismantle('floor 3');

    const at = (builder: BuilderIndex, y: number, x: number) => ({ x, y, z: sides[builder] * PAVILION.z });
    const stand = (y: number, job: Pick<Job, 'phase' | 'gesture' | 'min' | 'weight' | 'rank'>, list: Piece[]) => {
      const rank = job.rank ?? (() => 0),
        // On the trestle, past the ladder.
        across = (p: Piece) => Math.max(y > TERRACE ? 0.14 : PAVILION.x0, Math.min(PAVILION.x1, p.x));
      let astride = 0;
      const groups: Pair<Piece[]> = [[], []];
      for (const p of list)
        groups[Math.abs(p.z) < 0.06 ? ((astride++ % 2) as BuilderIndex) : p.z * sides[0] > 0 ? 0 : 1].push(p);
      const work = workStep({
        ...job,
        groups: both((builder) =>
          groups[builder]
            .map((piece) => ({ piece, key: rank(piece) * 100 + (rank(piece) % 2 ? -1 : 1) * across(piece) }))
            .sort((a, b) => a.key - b.key)
            .map(({ piece }) => piece),
        ),
        where: (_, p) => [across(p)],
        spot: (builder, coords) => ({ ...at(builder, y, coords[0]!), tx: coords[0]!, ty: y + 0.4, tz: 0, along: 0 }),
        removes: false,
        smoothing: 0.06,
      });
      if (!work) return;
      this.move(
        Gesture.Walk,
        both((builder) => [this.here[builder], work.at(builder, 0)]),
        'ahead',
      );
      this.steps.push(work);
      this.here = both((builder) => work.at(builder, 1));
    };
    const masonry = pieces.filter((p) => p.category === 'wall' && /^factory/.test(p.name)),
      split = TERRACE + 0.66;
    const course = (p: Piece) => Math.round((p.low - TERRACE) / 0.09);
    stand(
      TERRACE,
      {
        phase: 'pavilion',
        gesture: Gesture.Lay,
        min: 10,
        weight: 26,
        rank: (p) => (p.category === 'floor' ? 0 : 1 + course(p)),
      },
      [...pieces.filter((p) => p.category === 'floor'), ...masonry.filter((p) => p.low < split)],
    );
    stand(
      TERRACE,
      { phase: 'pavilion', gesture: Gesture.Lay, min: 4, weight: 6, rank: (p) => (/stand/.test(p.name) ? 0 : 1) },
      pieces.filter((p) => /^display/.test(p.name)),
    );
    const ladder = (up: boolean) => {
      const foot = both((builder) => at(builder, TERRACE, PAVILION.climb)),
        head = both((builder) => at(builder, TRESTLE, PAVILION.climb)),
        [from, to] = up ? [foot, head] : [head, foot];
      this.move(
        Gesture.Walk,
        // The last step turns them to the ladder.
        both((builder) => [this.here[builder], { ...from[builder], x: PAVILION.climb - 0.02 }, from[builder]]),
        'ahead',
      );
      if (up) this.raise('pavilion', () => [...pavilionTrestle(-1), ...pavilionTrestle(1)]);
      this.move(
        Gesture.Climb,
        both((builder) => [from[builder], to[builder]]),
        'previous',
      );
      // Still facing it while it is taken away.
      if (!up)
        this.move(
          Gesture.Walk,
          both((builder) => [{ ...to[builder], x: PAVILION.climb - 0.02 }, to[builder]]),
          'ahead',
        );
      this.here = to;
    };
    ladder(true);
    stand(
      TRESTLE,
      { phase: 'pavilion', gesture: Gesture.Lay, min: 6, weight: 16, rank: course },
      masonry.filter((p) => p.low >= split),
    );
    const frame = inOrder(
      /hall-tie/,
      /king-post/,
      /hall-rafter/,
      /strut|peg/,
      /ridge-purlin/,
      /ceiling/,
      /hall-purlin/,
      /chevron/,
      /lath/,
    );
    stand(
      TRESTLE,
      { phase: 'frame', gesture: Gesture.Hammer, min: 9, weight: 20, rank: frame },
      pieces.filter((p) => frame(p) >= 0),
    );
    stand(
      TRESTLE,
      {
        phase: 'covering',
        gesture: Gesture.Hammer,
        min: 10,
        weight: 24,
        rank: (p) => (/ridge/.test(p.name) ? 1000 : Math.round(p.y / 0.09)),
      },
      pieces.filter((p) => p.category === 'covering'),
    );
    stand(
      TRESTLE,
      {
        phase: 'clock',
        gesture: Gesture.Hammer,
        min: 5,
        weight: 5,
        rank: (p) => (/face/.test(p.name) ? 1 : /clock/.test(p.name) ? 2 : 0),
      },
      pieces.filter((p) => is.trim(p) || /clock/.test(p.name)),
    );
    ladder(false);
    this.dismantle('pavilion');

    // Down by the end each builder is at, to the balcony's level.
    const out = both((builder) => {
      const end = sides[builder],
        x = MIDDLE + SIGN[builder] * LADDER.climb;
      return [
        { x, y: TERRACE, z: end * 1.9 },
        { x, y: lip, z: end * 1.9 },
        { x: x + SIGN[builder] * 0.02, y: lip, z: end * RING.z },
        { x, y: lip, z: end * RING.z },
      ];
    });
    this.move(
      Gesture.Walk,
      both((builder) => [this.here[builder], ...out[builder]]),
      'ahead',
    );
    this.move(
      Gesture.Climb,
      both((builder) => [this.rung(builder, lip, sides[builder]), this.rung(builder, LEVELS[2], sides[builder])]),
      'previous',
    );
    this.level = 2;
    this.stepOff(sides);
    this.dismantle('lift 3');
  }

  private finishes(of: (part: Part) => Piece[]) {
    const upper = of('trims').filter((p) => p.y > 1.8),
      lower = of('trims').filter((p) => p.y <= 1.8),
      canopy = inOrder(/post$/, /tie|half-truss-post|rafter|strut|purlin/, /slat/);
    const groups = this.around(upper);
    groups[0].push(...of('canopy'));
    this.job({
      phase: 'canopy',
      gesture: Gesture.Hammer,
      groups,
      // Under the canopy, not from the ends.
      where: (builder, p) =>
        is.canopy(p)
          ? this.lanes()[0].side(Math.max(-1.9, Math.min(1.9, p.z)))
          : Math.max(
              0.36,
              Math.min(this.lanes()[builder].length - 0.36, this.lanes()[builder].project(SIGN[builder], p.x, p.z)),
            ),
      rank: (p) => (is.trim(p) ? 0 : 1 + canopy(p)),
      min: 14,
      weight: 26,
    });
    this.climbTo(1);
    this.job({
      phase: 'balcony',
      gesture: Gesture.Hammer,
      groups: this.around(of('rails')),
      where: (builder, p) => this.lanes()[builder].side(p.z),
      rank: (p) => (/end/.test(p.name) ? 1 : 0),
      min: 6,
      weight: 3,
    });
    this.climbTo(0);
    this.dismantle('back 2', 'ends 2', 'lift 1');
    this.job({
      phase: 'finishing',
      gesture: Gesture.Hammer,
      groups: this.around([...lower, ...of('door')]),
      // The pier between the two doors comes last: the inhabitants use the old way until then.
      rank: (p) => (/pier/.test(p.name) ? 1 : 0),
      min: 8,
      weight: 7,
    });
  }

  works(added: readonly Piece[], removed: readonly Piece[], opened: readonly Piece[]) {
    const parts = new Map<Part, Piece[]>();
    for (const p of added) {
      const part = partOf(p);
      parts.set(part, [...(parts.get(part) ?? []), p]);
    }
    const of = (part: Part) => parts.get(part) ?? [];
    this.raise('lift 1', firstLift);
    this.raise('ends 2', () => [
      ...endLift(LEVELS[1], LEVELS[2]),
      ...[-1, 1].flatMap((end) => endFloor(end, -1.585, 1.585, LEVELS[2])),
    ]);
    this.climbTo(2);
    this.unroof(removed);
    // Under what the back wall keeps above its new opening, until the slab ties it all together.
    this.raise('props', storefrontProps, 0.6);
    this.groundFloor(added, opened);
    this.upperRoom(of);
    this.pavilion(of('pavilion'));
    this.finishes(of);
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

/** All around, up to the first floor; nothing in front of the door. */
function firstLift(): Part3[] {
  const y = LEVELS[1],
    out: Part3[] = [];
  for (const z of [POSTS.z, 1.93, 0.98]) for (const end of [-1, 1]) out.push(post(-POSTS.x, end * z, 0, y));
  for (const z of [POSTS.z, 1.73, 0.58]) for (const end of [-1, 1]) out.push(post(POSTS.x, end * z, 0, y));
  for (const x of [-POSTS.x, POSTS.x]) out.push(rail(y, x, x, -POSTS.z, POSTS.z));
  for (const end of [-1, 1]) {
    out.push(post(MIDDLE, end * POSTS.z, 0, y));
    out.push(rail(y, -POSTS.x, POSTS.x, end * POSTS.z, end * POSTS.z));
    out.push(...ladder(MIDDLE, end * RING.z, 0, y), ...endFloor(end, -1.585, 1.585, y));
  }
  for (const sign of [-1, 1]) {
    const [x0, x1] = [sign * 1.18, sign * 1.585].sort((a, b) => a - b) as [number, number];
    out.push(...planks(x0, x1, -2.26, 2.26, y));
  }
  return out;
}
/** A higher lift, at both ends. */
const endLift = (from: number, to: number): Part3[] =>
  [-1, 1].flatMap((end) => [
    ...[-POSTS.x, MIDDLE, POSTS.x].map((x) => post(x, end * POSTS.z, from, to)),
    rail(to, -POSTS.x, POSTS.x, end * POSTS.z, end * POSTS.z),
    ...ladder(MIDDLE, end * RING.z, from, to === LEVELS[3] ? TERRACE + 0.1 : to),
  ]);
/** A higher lift, along the back. */
const backLift = (from: number, to: number): Part3[] => [
  ...[-1.73, -0.58, 0.58, 1.73].map((z) => post(POSTS.x, z, from, to)),
  rail(to, POSTS.x, POSTS.x, -POSTS.z, POSTS.z),
];
const backFloor = (y: number) => planks(1.18, 1.585, -2.26, 2.26, y);
/** The floors of a higher lift. */
const floors = (y: number) => [...[-1, 1].flatMap((end) => endFloor(end, -1.585, 1.585, y)), ...backFloor(y)];
/** In the opening of the back wall. */
const storefrontProps = (): Part3[] => [-0.9, 0.28, 1.46].map((z) => box('prop', 0.08, 1.12, 0.08, 1.05, 0.86, z));
/** On the balcony, for the top of the front wall. */
const balconyTrestle = (): Part3[] => [
  ...[-2.05, -0.7, 0.7, 2.05].map((z) => post(-0.94, z, LEVELS[2], LEVELS[3])),
  rail(LEVELS[3], -0.94, -0.94, -2.1, 2.1),
  ...planks(-0.98, -0.47, -2.26, 2.26, LEVELS[3]),
];
/** On the terrace, at one end of the pavilion. */
const pavilionTrestle = (end: number): Part3[] => {
  const [z0, z1] = [end * 1.49, end * 1.93].sort((a, b) => a - b) as [number, number];
  return [
    ...[0.03, 0.83].flatMap((x) => [z0 + 0.03, z1 - 0.03].map((z) => post(x, z, TERRACE, TRESTLE))),
    ...ladder(PAVILION.ladder, end * PAVILION.z, TERRACE, TRESTLE),
    ...planks(0, 0.87, z0, z1, TRESTLE),
  ];
};

/** The works of level 2: `removed` is the hall, in the same frame. */
export function planTownHall({
  added,
  removed,
  seconds,
}: {
  added: readonly Piece[];
  removed: readonly Piece[];
  seconds: number;
}) {
  const renewed = renewals(added, removed),
    renewedOld = new Set(renewed.values()),
    walls = removed.filter((p) => ['wall', 'floor', 'finish'].includes(p.category) && !renewedOld.has(p));
  /** Where each piece comes from. */
  const flight: Flight = (piece, spot) => {
    if (renewed.has(piece)) return [0, 0, 0, 0];
    if (/flat-roof/.test(piece.name)) return [0, 0.4, 0, 0];
    return flightFrom(piece, spot);
  };
  // A stone dressed again changes in place.
  for (const piece of renewed.keys()) piece.slow = 0.01;
  for (const piece of renewedOld) piece.cut = 0.01;
  for (const piece of added) if (/flat-roof/.test(piece.name)) piece.slow = 6;
  const crew = new HallCrew();
  crew.works(added, removed, walls);
  const { tracks, phases, end } = schedule(crew.steps, seconds, flight);
  for (const [piece, old] of renewed) old.death = piece.birth;
  // The mortar shows behind the last stone in front of it.
  const stones = added.filter((p) => p.stone && p.birth > 0);
  for (const p of added) {
    if (!is.mortar(p)) continue;
    const near = (q: Piece) =>
      Math.abs(q.x - p.x) < q.hx + p.hx && Math.abs(q.y - p.y) < q.hy + p.hy && Math.abs(q.z - p.z) < q.hz + p.hz;
    p.birth = Math.max(-1, ...stones.filter(near).map((q) => q.birth));
    p.from = [0, 0, 0, 0];
    p.slow = 0.01;
  }
  // A piece no job takes would stand from the start, or never leave.
  const left = [...added.filter((p) => p.birth < 0), ...removed.filter((p) => p.death === NEVER)];
  if (left.length)
    throw new Error(
      `Town hall pieces without a date: ${[...new Set(left.map((p) => `${p.name} (${p.y.toFixed(2)})`))].join()}`,
    );
  return sitePlan({ tracks, phases, end, boxes: crew.boxes, set: added, middle: MIDDLE, apron: APRON });
}

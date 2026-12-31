/**
 * Offline construction compiler, the stonemason's workshop: its walls and arches,
 * its roof, then its yard. Once the crew is done, and only then, a rebel slips out
 * from under the roof and paints the rear wall. Never imported by the player
 * application.
 * docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §11.
 */
import { Gesture, NEVER, PAINT_STROKES, TRACK_STEP, type BuilderTrack, type Rect } from './construction-format';
import {
  both,
  Crew,
  flightFrom,
  heightOn,
  Lane,
  roofOf,
  schedule,
  SIGN,
  sitePlan,
  workStep,
  type Box,
  type Flight,
  type LaneWork,
  type Pair,
  type Piece,
  type Spot,
  type Tier,
  type TierState,
} from './construction-plan';
import { settle } from './construction-support';

const ground = () => 0;
/** Neighbours' walls start 2.91 from the middle of these four cells. */
const APRON: Rect = { x0: -2.92, x1: 2.92, z0: -2.92, z1: 2.92 };
/** Around the workshop, clear of its eaves; its front half is an open yard. */
const WALLS: Rect = { x0: -1.99, x1: 1.99, z0: -0.32, z1: 1.99 };
const LEVELS = [0, 0.8, 1.6];
/** The arches of the side walls. */
const ARCH = { x: 1.85, z: 0.8, spring: 1.12, radius: 0.69 };

/** What stands in the yard, and under the roof once it is up. */
const inYard = (p: Piece) => /bench|workpiece|mallet|chisel|stock|rough/.test(p.name);
/** The place of the first name that matches: pieces of an earlier one are all set first. */
const inOrder =
  (...names: RegExp[]) =>
  (p: Piece) =>
    names.findIndex((name) => name.test(p.name));
const FRAME = inOrder(/tie|hall-rafter|king-post|strut|peg/, /purlin/, /chevron/, /lath/);
const BENCH = inOrder(/leg/, /top/, /workpiece|rough/, /mallet|chisel/);

/** Three benches in a row, their chips at the foot of them, then the stocks in front. */
type Place = { x: number; z: number; rank: number; builder: 0 | 1 };
function placeOf(p: Piece): Place {
  if (/finished-stock/.test(p.name)) return { x: 1, z: -0.42, rank: 20, builder: 1 };
  if (/brick-stock/.test(p.name)) return { x: 0, z: -1, rank: 30, builder: 1 };
  if (p.z < -0.6) return { x: -0.95, z: -0.95, rank: 30, builder: 0 };
  const station = Math.max(-1, Math.min(1, Math.round(p.x / 1.25))),
    chip = p.y < 0.2 && /rough/.test(p.name);
  return {
    x: station * 1.25,
    z: -0.22,
    rank: (station ? 0 : 10) + (chip ? 4 : BENCH(p)),
    builder: station > 0 ? 1 : 0,
  };
}

const flight: Flight = (piece, spot) => {
  if (piece.name === 'stonemason-yard') return [0, -0.06, 0, 0];
  // Under the roof: from the hands, not from above.
  if (inYard(piece)) {
    const x = spot.x - piece.x,
      z = spot.z - piece.z,
      share = Math.max(0, 1 - 0.25 / (Math.hypot(x, z) || 1));
    return [x * share, 0.4 - piece.y, z * share, 0.2];
  }
  return flightFrom(piece, spot);
};

class StonemasonCrew extends Crew {
  private readonly state: TierState;

  constructor() {
    const lane = new Lane(WALLS, 0.43, 0.3);
    super(lane);
    const tier: Tier = { wall: WALLS, levels: LEVELS, pieces: [], lane, floating: false, pitched: true, ground };
    this.state = { tier, level: 0, built: 0, deck: [], lifts: [] };
    this.walk(
      both(() => 0.9),
      ground,
    );
    this.wait(0.3);
  }

  private onFloor(work: Omit<LaneWork, 'height'>) {
    this.onLane({ ...work, height: heightOn(this.state.tier, this.state.level) });
  }

  works(pieces: readonly Piece[]) {
    const masonry = pieces.filter((p) => p.category === 'wall' && !inYard(p));
    LEVELS.forEach((height, level) => {
      this.climb(this.state, level);
      if (level === 1) this.mark((at) => this.boxes.push(...centring(at)));
      this.onFloor({
        phase: 'walls',
        gesture: Gesture.Lay,
        pieces: masonry.filter((p) => p.low >= height - 0.01 && p.low < (LEVELS[level + 1] ?? NEVER) - 0.01),
        where: (builder, p) => this.lane.project(SIGN[builder], p.x, p.z),
        rank: (p) => (p.name === 'stonemason-yard' ? 0 : 1),
        min: 3.2,
        weight: 6,
        smoothing: 0.1,
      });
    });
    this.mark((at) => {
      for (const box of this.boxes) if (box.name === 'centring') box.death = at + 0.5;
    });
    this.onFloor({
      phase: 'frame',
      gesture: Gesture.Hammer,
      pieces: pieces.filter((p) => FRAME(p) >= 0),
      where: (_, p) => this.lane.side(p.z),
      rank: FRAME,
      min: 3,
      weight: 4,
    });
    const covering = pieces.filter((p) => p.category === 'covering');
    this.onRoof(this.state, {
      phase: 'covering',
      pieces: covering,
      // Astride the ridge purlin, never inside it.
      roof: roofOf(covering, 0, 0.345),
      enter: true,
      leave: true,
      rows: (p) => (/ridge/.test(p.name) ? 500 : Math.round((p.y + 10) / 0.09)),
      min: 3.8,
      weight: 6,
      removes: false,
    });
    // Down in front, where the yard is.
    this.end = 0;
    this.climb(this.state, 0);
    // The crew forgets one trestle, behind.
    this.mark((at) => this.boxes.push(...trestle(at + 0.2)));
    this.strike(this.state);
    this.yard(pieces.filter(inYard));
  }

  /** The benches and the stocks, from the middle of the yard. */
  private yard(pieces: readonly Piece[]) {
    const groups: Pair<Piece[]> = both((builder) =>
      pieces
        .filter((p) => placeOf(p).builder === builder)
        .sort((a, b) => placeOf(a).rank - placeOf(b).rank || a.low - b.low || a.x - b.x),
    );
    const work = workStep({
      phase: 'finishing',
      gesture: Gesture.Lay,
      groups,
      where: (_, p) => [placeOf(p).x, placeOf(p).z],
      spot: (_, [x, z]) => ({ x: x!, y: 0, z: z!, tx: x!, ty: 0.4, tz: z! + 1, along: 0 }),
      min: 5,
      weight: 6,
      removes: false,
      smoothing: 0.03,
    })!;
    this.move(
      Gesture.Walk,
      both((builder) => [this.here[builder], work.at(builder, 0)]),
      'ahead',
    );
    this.steps.push(work);
    // A step back, to look at what they have built.
    this.move(
      Gesture.Walk,
      both((builder) => [work.at(builder, 1), { x: SIGN[builder] * 0.36, y: 0, z: -0.72 }]),
      'ahead',
    );
    this.move(
      Gesture.Idle,
      both((builder) => [
        { x: SIGN[builder] * 0.36, y: 0, z: -0.72 },
        { x: SIGN[builder] * 0.36, y: 0, z: -0.7 },
      ]),
      'ahead',
    );
  }
}

type Part = Omit<Box, 'birth' | 'death' | 'from' | 'cut'>;
const put = (parts: readonly Part[], at: number): Box[] =>
  parts.map((part, i) => ({ ...part, birth: at + i * 0.02, death: NEVER, from: [0, 0.3, 0, 0], cut: 1 }));

/** Under each arch until it holds by itself: two posts, then planks to the curve. */
function centring(at: number): Box[] {
  const parts: Part[] = [],
    rows = 5,
    high = ARCH.radius / rows;
  for (const side of SIGN) {
    const add = (sx: number, sy: number, sz: number, y: number, z: number) =>
      parts.push({ name: 'centring', sx, sy, sz, x: side * ARCH.x, y, z });
    for (const end of SIGN) add(0.09, ARCH.spring, 0.09, ARCH.spring / 2, ARCH.z + end * 0.6);
    for (let row = 0; row < rows; row++) {
      const top = (row + 0.9) * high;
      add(0.2, high - 0.01, 2 * Math.sqrt(ARCH.radius ** 2 - top ** 2), ARCH.spring + (row + 0.5) * high, ARCH.z);
    }
  }
  return put(parts, at);
}

/* The rebel. */

/** Forgotten behind the rear wall: high enough for a small painter with a big idea. */
const TRESTLE = { name: 'trestle', top: 0.56, reach: 2, z: 2.32 };
function trestle(at: number): Box[] {
  const { name, top, reach, z } = TRESTLE,
    parts: Part[] = [];
  for (const x of [-reach + 0.1, 0, reach - 0.1]) {
    for (const side of SIGN)
      parts.push({ name, sx: 0.05, sy: top + 0.44, sz: 0.05, x, y: (top - 0.56) / 2, z: z + side * 0.15 });
    parts.push({ name, sx: 0.06, sy: 0.05, sz: 0.4, x, y: top - 0.065, z });
  }
  for (const half of SIGN)
    for (const side of SIGN)
      parts.push({
        name,
        sx: reach - 0.012,
        sy: 0.035,
        sz: 0.19,
        x: (half * reach) / 2,
        y: top - 0.018,
        z: z + side * 0.1,
      });
  return put(parts, at);
}

/** The tag, as the factory projects it on the rear wall. */
const TAG = { half: 1.95, z: 1.99, low: 0.2, high: 1.7 };
/** Seconds of the coat of black, then of the colours. */
const COATS = [2.9, 3.4] as const;

/**
 * Out through an arch, a look at the crew, along the trestle and back, then away the same way.
 * `from`: when the last piece of the works is set.
 */
function rebel(from: number, seconds: number) {
  interface Beat {
    gesture: Gesture;
    seconds: number;
    at: (f: number) => Omit<Spot, 'along' | 'ty'> & { ty?: number };
  }
  const beats: Beat[] = [];
  let time = from;
  const dates: number[] = [];
  const beat = (gesture: Gesture, length: number, at: Beat['at']) => {
    dates.push(time);
    beats.push({ gesture, seconds: length, at });
    time += length;
  };
  type Place = readonly [x: number, z: number];
  const run = (a: Place, b: Place, pace = 1.7) =>
    beat(Gesture.Walk, Math.hypot(b[0] - a[0], b[1] - a[1]) / pace, (f) => ({
      x: a[0] + (b[0] - a[0]) * f,
      y: 0,
      z: a[1] + (b[1] - a[1]) * f,
      tx: a[0] + (b[0] - a[0]) * 10,
      tz: a[1] + (b[1] - a[1]) * 10,
    }));
  const hop = (a: Place, b: Place, up: boolean) =>
    beat(Gesture.Walk, 0.6, (f) => ({
      x: a[0] + (b[0] - a[0]) * f,
      y: TRESTLE.top * (up ? f : 1 - f) + 1.7 * f * (1 - f),
      z: a[1] + (b[1] - a[1]) * f,
      tx: b[0] + (b[0] - a[0]) * 10,
      tz: b[1],
    }));
  const coat = (length: number, direction: 1 | -1) => {
    const at = time;
    beat(Gesture.Paint, length, (f) => {
      const stroke = f * PAINT_STROKES,
        rise = stroke % 2 < 1 ? stroke % 1 : 1 - (stroke % 1),
        x = direction * (TAG.half - 2 * TAG.half * f);
      return {
        x: Math.max(-1.72, Math.min(1.72, x)),
        y: TRESTLE.top,
        z: TRESTLE.z,
        tx: x,
        ty: TAG.low + (TAG.high - TAG.low) * rise,
        tz: TAG.z,
      };
    });
    return at;
  };
  const hidden: Place = [0.7, 1.25],
    arch: Place = [2.4, 1.25],
    corner: Place = [2.42, TRESTLE.z],
    perch: Place = [1.72, TRESTLE.z];
  const still = (gesture: Gesture, length: number, [x, z]: Place, y: number, tz: number) =>
    beat(gesture, length, () => ({ x, y, z, tx: x, tz }));

  run(hidden, arch);
  still(Gesture.Idle, 0.5, arch, 0, -9);
  run(arch, corner);
  hop(corner, perch, true);
  const black = coat(COATS[0], 1);
  still(Gesture.Paint, 0.2, [-1.72, TRESTLE.z], TRESTLE.top, TAG.z);
  const colours = coat(COATS[1], -1);
  still(Gesture.Cheer, 0.7, perch, TRESTLE.top, 9);
  hop(perch, corner, false);
  const down = time;
  run(corner, arch, 2);
  run(arch, hidden, 2);
  if (time > seconds) throw new Error(`The rebel is still there ${(time - seconds).toFixed(1)} s after the works`);

  const samples = Math.ceil(seconds / TRACK_STEP) + 2,
    axis = () => new Float32Array(samples),
    track: BuilderTrack = {
      samples,
      x: axis(),
      y: axis(),
      z: axis(),
      tx: axis(),
      ty: axis(),
      tz: axis(),
      gesture: new Uint8Array(samples),
    };
  for (let i = 0, k = 0; i < samples; i++) {
    const t = Math.max(from, i * TRACK_STEP);
    while (k < beats.length - 1 && t >= dates[k + 1]!) k++;
    const { gesture, seconds: length, at } = beats[k]!,
      spot = at(Math.min(1, (t - dates[k]!) / length));
    track.x[i] = spot.x;
    track.y[i] = spot.y;
    track.z[i] = spot.z;
    track.tx[i] = spot.tx;
    track.ty[i] = spot.ty ?? spot.y + 0.4;
    track.tz[i] = spot.tz;
    track.gesture[i] = i * TRACK_STEP < from || t >= time ? Gesture.Away : gesture;
  }
  return { track, down, paint: { black, blackSeconds: COATS[0], colours, coloursSeconds: COATS[1] } };
}

/**
 * A rough stone is a block with its corners knocked off: the lowest one left is up to 6 cm above
 * what the finished model puts it on.
 */
const SEAT = 0.06;
export const seated = <T extends Pick<Piece, 'name' | 'y' | 'hy'>>(p: T): T =>
  p.name === 'stonemason-rough-stone' ? { ...p, y: p.y - SEAT / 2, hy: p.hy + SEAT / 2 } : p;

/** The crew's share of the works; the rest is the rebel's. */
const CREW = 0.8;

export function planStonemason({ added, seconds }: { added: readonly Piece[]; seconds: number }) {
  const crew = new StonemasonCrew();
  crew.works(added);
  settle(crew.steps, added, seated);
  const { tracks, phases, end } = schedule(crew.steps, seconds * CREW, flight),
    left = added.filter((p) => p.birth < 0);
  if (left.length) throw new Error(`Stonemason pieces without a date: ${[...new Set(left.map((p) => p.name))].join()}`);
  // The last seconds of the crew are only spent looking at the front.
  const { track, down, paint } = rebel(Math.max(...added.map((p) => p.birth)) + 0.2, seconds);
  for (const box of crew.boxes) if (box.name === TRESTLE.name) box.death = down + 0.1;
  return {
    ...sitePlan({
      tracks,
      phases: [...phases, { label: 'tag', at: paint.black }],
      end,
      boxes: crew.boxes,
      set: added,
      middle: 0,
      apron: APRON,
    }),
    rebel: track,
    paint,
    rest: end,
  };
}

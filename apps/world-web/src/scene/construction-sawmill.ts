/**
 * Offline construction compiler, the sawmill: the order its three levels are put
 * up, each one after the previous has been taken down. An open yard rather than
 * walls: most of the work is done from the edge of the cell. Never imported by
 * the player application.
 * docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §9.
 */
import { Gesture, NEVER, PIECE_FLIGHT, type Rect } from './construction-format';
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
  type Box,
  type Flight,
  type LaneWork,
  type Piece,
  type Roof,
  type Tier,
  type TierState,
} from './construction-plan';
import { settle } from './construction-support';

export type SawmillLevel = 1 | 2 | 3;

const ground = () => 0;
/** Between the edge of the cell and a neighbour's wall (1.66), a builder turned any way (0.222). */
const YARD = new Lane({ x0: -1.2, x1: 1.2, z0: -1.2, z1: 1.2 }, 0.235, 0.235);
const APRON: Rect = { x0: -1.66, x1: 1.66, z0: -1.66, z1: 1.66 };
/** Distance from the middle of the façade at which the crew goes from one ring to another: the foot of the ladders. */
const PASSAGE = 0.24;

const tier = (wall: Rect, offsetX: number, offsetZ: number, levels: number[]): Tier => ({
  wall,
  levels,
  pieces: [],
  lane: new Lane(wall, offsetX, offsetZ),
  floating: false,
  pitched: false,
  front: true,
  ground,
});
/** Around the oak hall, clear of its eaves. */
const hallTier = () => tier({ x0: -1.15, x1: 1.15, z0: -0.39, z1: 1.11 }, 0.22, 0.26, [0, 0.56, 1.12]);
/** Around the windmill's walls, clear of its skirt roof. */
const skirtTier = () => tier({ x0: -1.15, x1: 1.15, z0: -0.6, z1: 1.11 }, 0.22, 0.26, [0, 0.56]);
/** Around its tower: the posts stand clear of the skirt roof, and the floors above it. */
const towerTier = () => tier({ x0: -0.58, x1: 0.58, z0: -0.3, z1: 0.86 }, 0.42, 0.42, [0, 0.56, 1.12, 1.68, 2.24]);

/** Middle of the oak hall's roof; its lean-to carries the +x slope on. */
const HALL_RIDGE = -0.41;
/** The windmill's cap starts here; below, its boards are the skirt's or the tower's. */
const CAP = 2.3;
const SAILS = /sail|windshaft/;
/** Seconds a sail takes from the ground to its shaft. */
const HOIST = 2.4;

/** Bottom up, a course after the other. */
const upwards = (p: Piece) => Math.round(p.low * 40);
/** The place of the first name that matches: pieces of an earlier one are all set first. */
const inOrder =
  (...names: RegExp[]) =>
  (p: Piece) =>
    names.findIndex((name) => name.test(p.name)) * 100 + upwards(p) / 10;

/** Work done from the ground, all of it undone the other way round at the next level. */
interface Job extends Pick<LaneWork, 'phase' | 'gesture' | 'min' | 'weight' | 'rank'> {
  of: (piece: Piece) => boolean;
}
const isStock = (p: Piece) => /stock/.test(p.name) || (/bearer/.test(p.name) && p.y < 0.1);

const PIT: readonly Job[] = [
  {
    phase: 'digging',
    gesture: Gesture.Hammer,
    of: (p) => /yard|pit|kerb/.test(p.name),
    rank: inOrder(/yard/, /pit/, /kerb/),
    min: 5,
    weight: 6,
  },
  {
    phase: 'tripod',
    gesture: Gesture.Lay,
    of: (p) => (/bearer/.test(p.name) && !isStock(p)) || /pole|pulley|rope/.test(p.name),
    rank: inOrder(/bearer/, /pole/, /pulley/, /rope/),
    min: 6,
    weight: 8,
  },
  { phase: 'stocks', gesture: Gesture.Lay, of: isStock, rank: upwards, min: 6, weight: 8 },
  {
    phase: 'finishing',
    gesture: Gesture.Lay,
    of: (p) => /sawn-log|cut|blade|handle|sawdust/.test(p.name),
    rank: inOrder(/sawn-log/, /cut/, /blade/, /handle/, /sawdust/),
    min: 4,
    weight: 5,
  },
];

const isSaw = (p: Piece) => /saw-|blade|rail|sawn-|sawdust/.test(p.name);
const SAW_ORDER = inOrder(/rail-support/, /rail$/, /saw-guide/, /saw-head/, /saw-frame|blade/, /sawn/, /sawdust/);
/** Behind the front posts: what stands under the roofs. */
const inside = (p: Piece) => p.z > -0.45;
const HALL_INSIDE: Job = {
  phase: 'finishing',
  gesture: Gesture.Hammer,
  of: (p) => /boarding/.test(p.name) || (isStock(p) && inside(p)),
  // One drying stack after the other.
  rank: (p) => (isStock(p) ? (p.z > 0.42 ? 100 : 0) + upwards(p) : 0),
  min: 7,
  weight: 9,
};
/** The machine then the stocks in front of it: one builder each side of the yard. */
const FRONT: Job = {
  phase: 'finishing',
  gesture: Gesture.Lay,
  of: (p) => isSaw(p) || (isStock(p) && !inside(p)),
  rank: (p) => (isSaw(p) ? SAW_ORDER(p) / 100 : 100 + upwards(p)),
  min: 8,
  weight: 10,
};
const FOOTINGS: Job = {
  phase: 'footings',
  gesture: Gesture.Lay,
  of: (p) => /footing/.test(p.name),
  min: 4,
  weight: 3,
};
const FRAME_ORDER = inOrder(/sawmill-plate/, /hall-tie/, /king-post/, /hall-rafter/, /strut/, /purlin|shed-rafter/);

/** Where each piece comes from. */
const flight: Flight = (piece, spot) => {
  if (/yard|pit$/.test(piece.name)) return [0, -0.06, 0, 0];
  // Under a roof: in from the side the builder is on, not from above.
  if (/boarding|shutter/.test(piece.name) || isSaw(piece) || (/stock-plank/.test(piece.name) && inside(piece))) {
    const x = spot.x - piece.x,
      z = spot.z - piece.z,
      share = Math.min(1, 0.6 / (Math.hypot(x, z) || 1));
    return [x * share, 0.05, z * share, 0.06];
  }
  return flightFrom(piece, spot);
};

class SawmillCrew extends Crew {
  constructor() {
    super(YARD);
    this.walk(
      both(() => 0.9),
      ground,
    );
    this.wait(0.4);
  }

  /** The jobs of a level done from the yard, or undone in the reverse order. */
  jobs(jobs: readonly Job[], pieces: readonly Piece[], removes = false) {
    for (const { of, phase, min, weight, ...job } of removes ? [...jobs].reverse() : jobs)
      this.onLane({
        ...job,
        phase: removes ? 'clearing' : phase,
        pieces: pieces.filter(of),
        height: ground,
        where: (builder, p) => this.lane.project(SIGN[builder], p.x, p.z),
        min: removes ? min * 0.6 : min,
        weight: removes ? weight * 0.5 : weight,
        removes,
        smoothing: 0.12,
      });
  }

  hall(pieces: readonly Piece[]) {
    this.jobs([FOOTINGS], pieces);
    this.hallPosts(pieces, false);
    const state = this.enter(hallTier()),
      top = heightOn(state.tier, 2);
    this.climb(state, 2);
    this.hallFrame(pieces, top, false);
    this.hallRoof(state, pieces, false);
    this.leave(state);
    this.jobs([HALL_INSIDE, FRONT], pieces);
  }

  hallTakenDown(pieces: readonly Piece[]) {
    this.jobs([HALL_INSIDE, FRONT], pieces, true);
    const state = this.enter(hallTier());
    this.climb(state, 2);
    this.hallRoof(state, pieces, true);
    this.hallFrame(pieces, heightOn(state.tier, 2), true);
    this.leave(state);
    this.hallPosts(pieces, true);
    this.jobs([FOOTINGS], pieces, true);
  }

  private hallPosts(pieces: readonly Piece[], removes: boolean) {
    this.onLane({
      phase: removes ? 'frame removal' : 'frame',
      gesture: Gesture.Hammer,
      pieces: pieces.filter((p) => p.name === 'sawmill-post'),
      height: ground,
      where: (_, p) => this.lane.side(p.z),
      min: 4,
      weight: removes ? 2 : 5,
      removes,
    });
  }

  private hallFrame(pieces: readonly Piece[], height: LaneWork['height'], removes: boolean) {
    this.onLane({
      phase: removes ? 'frame removal' : 'frame',
      gesture: Gesture.Hammer,
      pieces: pieces.filter((p) => FRAME_ORDER(p) >= 0),
      height,
      where: (_, p) => this.lane.side(p.z),
      rank: FRAME_ORDER,
      min: 6,
      weight: removes ? 6 : 12,
      removes,
    });
  }

  private hallRoof(state: TierState, pieces: readonly Piece[], removes: boolean) {
    const boards = pieces.filter((p) => /roof|board-ridge/.test(p.name)),
      main = roofOf(boards, HALL_RIDGE),
      shed = roofOf(boards, HALL_RIDGE, 0, 'sawmill-shed-roof'),
      eave = main.edge[1];
    const roof: Roof = {
      ...main,
      // Far enough in, on the lean-to, to be clear of the deck, which is higher.
      edge: [main.edge[0], shed.edge[1] - 0.12],
      // A step down from the main slope onto the lean-to, past the plate they share; its boards are thinner.
      height: (u, builder) => {
        const over = builder ? Math.max(0, Math.min(1, (u - eave - 0.08) / 0.2)) : 0;
        return main.height(u, builder) * (1 - over) + (over && (shed.height(u, builder) + 0.02) * over);
      },
    };
    this.onRoof(state, {
      phase: removes ? 'roof removal' : 'covering',
      pieces: boards,
      roof,
      enter: true,
      leave: true,
      rows: (p) => (/ridge/.test(p.name) ? 500 : Math.round((p.y + 10) / 0.09)),
      min: 8,
      weight: removes ? 8 : 18,
      removes,
    });
  }

  windmill(pieces: readonly Piece[]) {
    const around: LaneWork['where'] = (builder, p) => this.lane.project(SIGN[builder], p.x, p.z);
    const frame = (p: Piece) => /lintel|sawmill-plate/.test(p.name);
    const skirt = this.enter(skirtTier());
    this.onLane({
      phase: 'walls',
      gesture: Gesture.Lay,
      pieces: pieces.filter((p) => p.name === 'sawmill-wall'),
      height: ground,
      where: around,
      min: 12,
      weight: 34,
      smoothing: 0.05,
    });
    this.onLane({
      phase: 'frame',
      gesture: Gesture.Hammer,
      pieces: pieces.filter(frame),
      height: ground,
      where: around,
      min: 4,
      weight: 3,
    });
    // The tower stands on the skirt roof: that comes first, its upper edge on props.
    const props = this.props();
    this.climb(skirt, 1);
    this.onLane({
      phase: 'covering',
      gesture: Gesture.Hammer,
      pieces: pieces.filter((p) => /roof-plank|board-ridge/.test(p.name) && p.y < CAP),
      height: heightOn(skirt.tier, 1),
      where: around,
      rank: (p) => (/ridge/.test(p.name) ? 1000 : Math.round(p.y * 8)),
      min: 8,
      weight: 14,
    });
    this.climb(skirt, 0);
    this.strike(skirt);

    const tower = this.enter(towerTier());
    const from = (level: number, work: Omit<LaneWork, 'height' | 'gesture' | 'where'>) => {
      this.climb(tower, level);
      this.onLane({ ...work, gesture: Gesture.Hammer, where: around, height: heightOn(tower.tier, level) });
    };
    // Never from the lift below: its floor would go through the skirt roof.
    from(3, {
      phase: 'tower',
      pieces: pieces.filter((p) => /sawmill-post|cladding|shutter/.test(p.name)),
      rank: inOrder(/post/, /cladding/, /shutter/),
      min: 10,
      weight: 22,
    });
    const cap = inOrder(/hall-tie/, /king-post/, /hall-rafter/, /strut/, /purlin/, /roof-plank/, /board-ridge/);
    from(4, {
      phase: 'covering',
      pieces: pieces.filter((p) => cap(p) >= 0 && p.y > CAP),
      rank: cap,
      min: 9,
      weight: 26,
    });
    this.mark((at) => {
      for (const prop of props) prop.death = at;
    });
    this.leave(tower);
    this.sails(pieces.filter((p) => SAILS.test(p.name)));
    this.jobs([FRONT], pieces);
  }

  private props() {
    const props: Box[] = [];
    for (const x of [-0.56, 0.56])
      for (const z of [-0.28, 0.84])
        props.push({
          name: 'prop',
          sx: 0.08,
          sy: 1.36,
          sz: 0.08,
          x,
          y: 0.68,
          z,
          birth: 0,
          death: NEVER,
          from: [0, 0.5, 0, 0],
          cut: 1,
        });
    this.mark((at) => {
      props.forEach((prop, i) => (prop.birth = at + 0.5 + i * 0.1));
      this.boxes.push(...props);
    });
    return props;
  }

  /** The shaft, then the sails, whole, hauled up from the front of the yard; opposite ones in turn. */
  private sails(pieces: readonly Piece[]) {
    this.walk(
      both(() => 0.55),
      ground,
    );
    const shaft = pieces.filter((p) => /windshaft/.test(p.name)),
      hub = shaft[0]!,
      quarter = (x: number, y: number) =>
        pieces.filter((p) => p !== hub && Math.sign(p.x) === x && Math.sign(p.y - hub.y) === y);
    for (const group of [shaft, quarter(1, 1), quarter(-1, -1), quarter(-1, 1), quarter(1, -1)]) {
      this.mark((at) => {
        for (const piece of group) {
          piece.birth = at + HOIST;
          piece.slow = HOIST / PIECE_FLIGHT;
          piece.from = [0, -1.6, -0.6, 0];
        }
      });
      this.steps.push({
        kind: 'work',
        phase: 'sails',
        gesture: Gesture.Lay,
        min: HOIST + 0.4,
        weight: 1,
        pieces: [[], []],
        removes: false,
        at: (builder, progress) => ({
          x: SIGN[builder] * 0.55,
          y: 0,
          z: YARD.ring.z0,
          tx: SIGN[builder] * 0.3,
          ty: 0.7 + Math.min(1, progress * 1.2) * 1.6,
          tz: hub.z,
          along: 0.55,
        }),
      });
    }
  }

  /** Through the open front onto the ring of a scaffold, or back out onto the yard's. */
  private enter(to: Tier | null, known?: TierState): TierState {
    this.walk(
      both(() => PASSAGE),
      ground,
    );
    const starts = this.here;
    this.lane = to?.lane ?? YARD;
    this.along = [PASSAGE, PASSAGE];
    this.floor = 0;
    this.end = 0;
    const ends = both((builder) => {
      const { x, z } = this.lane.at(SIGN[builder], PASSAGE);
      return { x, y: 0, z };
    });
    this.move(
      Gesture.Walk,
      both((builder) => [starts[builder], ends[builder]]),
      'ahead',
    );
    this.here = ends;
    if (known || !to) return known!;
    // The first lift goes up around them, never across their way.
    this.wait(1);
    return { tier: to, level: 0, built: 0, deck: [], lifts: [] };
  }
  private leave(state: TierState) {
    this.climb(state, 0);
    this.strike(state);
    this.enter(null);
  }
}

/** The works of one level: `removed` is what stood there, taken down first. */
export function planSawmill({
  level,
  added,
  removed,
  seconds,
}: {
  level: SawmillLevel;
  added: readonly Piece[];
  removed: readonly Piece[];
  seconds: number;
}) {
  const crew = new SawmillCrew();
  if (level === 2) crew.jobs(PIT, removed, true);
  if (level === 3) crew.hallTakenDown(removed);
  if (level === 1) crew.jobs(PIT, added);
  else if (level === 2) crew.hall(added);
  else crew.windmill(added);
  // What stays from one level to the next is trodden earth: it carries nothing the lawn does not. The sails have their own dates.
  settle(
    crew.steps,
    [...added, ...removed].filter((p) => !SAILS.test(p.name)),
  );
  const { tracks, phases, end } = schedule(crew.steps, seconds, flight);
  // A piece no job takes would stand from the start, or never leave.
  const left = [...added.filter((p) => p.birth < 0), ...removed.filter((p) => p.death === NEVER)];
  if (left.length) throw new Error(`Sawmill pieces without a date: ${[...new Set(left.map((p) => p.name))].join()}`);
  return sitePlan({ tracks, phases, end, boxes: crew.boxes, set: added, middle: 0, apron: APRON });
}

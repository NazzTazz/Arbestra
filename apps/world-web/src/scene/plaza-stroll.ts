import {
  PLAZA_TILES_PER_CELL,
  PLAZA_WALKER_RADIUS,
  plazaAnchorPosition,
  plazaColumns,
  plazaDefaultArrivals,
  plazaDoors,
  plazaGround,
  plazaSeats,
  type PlazaArrival,
  type PlazaGround,
  type PlazaPoint,
  type PlazaRecipe,
  type PlazaRoute,
  type PlazaSeat,
} from '@arbestra/contracts';
import { ease, newPose, walkPose, type Pose } from './worker-gestures';
import { CELL_UNITS } from './world-space';

/**
 * Villagers who take their time in a square: they come in, stroll, look at the water, sit on a bench, and leave.
 * Display only. Nothing here credits a mood: what a square offers is `plazaAmenities`, read from its recipe.
 * A path is searched when a villager sets off, never per frame.
 */

/** A way from a door to another, by their place among the arrivals. */
export interface PlazaCrossing {
  from: number;
  to: number;
  route: readonly PlazaPoint[];
}
interface Halt {
  point: PlazaPoint;
  /** What one stops to look at. */
  sight?: PlazaPoint;
}
/** What the villagers of one square share. Made again when its anchors change. */
export interface PlazaPlace {
  ground: PlazaGround;
  seats: readonly PlazaSeat[];
  /** Tiles to stop on, and those in front of water. */
  halts: readonly Halt[];
  views: readonly Halt[];
  /** Where one comes in and leaves, per arrival: null by a closed side. */
  doors: ReadonlyArray<PlazaPoint | null>;
  /** Given at once, or set when the routes are worked out: until then, nobody only walks through. */
  crossings: readonly PlazaCrossing[];
}
/** The routes of `plazaRoutes` as villagers take them: a way with no way back is walked both ways. */
export const plazaCrossings = (routes: readonly PlazaRoute[]): PlazaCrossing[] =>
  routes.flatMap(({ from, to, points }) => [
    { from, to, route: points },
    ...(routes.some((back) => back.from === to && back.to === from)
      ? []
      : [{ from: to, to: from, route: points.toReversed() }]),
  ]);

const centreOf = ({ size }: PlazaGround, index: number): PlazaPoint => {
  const columns = plazaColumns(size);
  return {
    x: ((index % columns) + 0.5) / PLAZA_TILES_PER_CELL - size.width / 2,
    y: (Math.floor(index / columns) + 0.5) / PLAZA_TILES_PER_CELL - size.depth / 2,
  };
};
const apart = (a: PlazaPoint, b: PlazaPoint) => Math.hypot(a.x - b.x, a.y - b.y);

/** `routes` are those of `plazaRoutes` for the same arrivals. */
export function plazaPlace(
  recipe: Pick<PlazaRecipe, 'size' | 'anchors'>,
  arrivals: readonly PlazaArrival[] = plazaDefaultArrivals(),
  routes: readonly PlazaRoute[] = [],
): PlazaPlace {
  const ground = plazaGround(recipe),
    water = recipe.anchors.flatMap((anchor) =>
      anchor.element?.kind === 'fountain' || anchor.element?.kind === 'well'
        ? [{ at: plazaAnchorPosition(recipe.size, anchor), reach: anchor.span / 2 / PLAZA_TILES_PER_CELL + 0.45 }]
        : [],
    ),
    halts: Halt[] = [],
    views: Halt[] = [];
  ground.reached.forEach((reached, index) => {
    if (!reached) return;
    const point = centreOf(ground, index);
    if (ground.clearance(point) >= 0.2) halts.push({ point });
    const near = water.find(({ at, reach }) => apart(at, point) < reach);
    if (near) views.push({ point, sight: near.at });
  });
  return {
    ground,
    seats: plazaSeats(recipe, ground),
    halts,
    views,
    doors: plazaDoors(recipe, arrivals),
    crossings: plazaCrossings(routes),
  };
}

/** Whether one can walk straight from a point to another. */
function clear(ground: PlazaGround, a: PlazaPoint, b: PlazaPoint): boolean {
  const steps = Math.ceil(apart(a, b) / 0.06);
  for (let i = 1; i < steps; i++)
    if (
      ground.clearance({ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps }) < PLAZA_WALKER_RADIUS
    )
      return false;
  return true;
}
/** From a point to another around the anchors, as straight as they allow; null when there is no way. */
export function plazaPath(ground: PlazaGround, from: PlazaPoint, to: PlazaPoint): PlazaPoint[] | null {
  const start = ground.tileAt(from),
    goal = ground.tileAt(to),
    { reached } = ground,
    columns = plazaColumns(ground.size);
  if (!reached[start] || !reached[goal]) return null;
  if (clear(ground, from, to)) return [from, to];
  const cost = new Map([[start, 0]]),
    before = new Map<number, number>(),
    open = new Set([start]);
  while (open.size) {
    let next = -1;
    for (const index of open) if (next < 0 || cost.get(index)! < cost.get(next)!) next = index;
    open.delete(next);
    if (next === goal) break;
    const column = next % columns;
    for (const step of [1, columns, -1, -columns]) {
      const index = next + step;
      if (!reached[index] || (step === 1 && column === columns - 1) || (step === -1 && !column)) continue;
      // Rather not along an obstacle.
      const total = cost.get(next)! + (ground.clearance(centreOf(ground, index)) < 0.2 ? 1.6 : 1);
      if (total >= (cost.get(index) ?? Infinity)) continue;
      cost.set(index, total);
      before.set(index, next);
      open.add(index);
    }
  }
  if (!before.has(goal)) return null;
  const tiles: PlazaPoint[] = [to];
  for (let at = before.get(goal); at !== undefined && at !== start; at = before.get(at))
    tiles.unshift(centreOf(ground, at));
  // Then straight on, as far as one can see.
  const path = [from];
  for (let i = 0; i < tiles.length; i++) {
    const last = path[path.length - 1]!;
    while (i + 1 < tiles.length && clear(ground, last, tiles[i + 1]!)) i++;
    path.push(tiles[i]!);
  }
  return path;
}

const SPEED = 0.3;
/** Seconds to turn in front of a bench and sit down, or to get up. */
const SIT_S = 0.9;
const TURN_RATE = 7;
const POSE_RATE = 12;
type Phase = 'away' | 'walk' | 'sit-down' | 'sit' | 'get-up' | 'look';

export class PlazaStroller {
  x = 0;
  y = 0;
  /** Where the villager faces, as the angle from +y towards +x. */
  angle = 0;
  /** 0 standing, 1 seated. */
  seated = 0;
  visible = false;
  readonly pose: Pose = newPose();
  phase: Phase = 'away';
  /** The bench kept for this villager, from the moment they set off for it. */
  seat: PlazaSeat | null = null;
  #target: Halt | null = null;
  #path: readonly PlazaPoint[] = [];
  #leg = 1;
  #left: number;
  #halts = 0;
  #leaving = false;
  #stride = 0;
  #clock = 0;
  #random: number;
  readonly #aim: Pose = newPose();

  /** `others` holds everyone in the square, this one included: a bench seat and a halt take one villager. */
  constructor(
    public place: PlazaPlace,
    readonly others: readonly PlazaStroller[],
    seed: number,
    readonly speed = SPEED,
  ) {
    this.#random = (Math.imul(seed + 1, 0x9e3779b9) ^ 0x5bd1e995) >>> 0;
    this.#left = seed * 1.3;
  }

  /** Mulberry32. */
  #draw(): number {
    this.#random = (this.#random + 0x6d2b79f5) >>> 0;
    let t = this.#random;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  #pick<T>(list: readonly T[]): T | undefined {
    return list[Math.floor(this.#draw() * list.length)];
  }

  /** The anchors changed: whoever can go on does, from where they are. */
  settle(place: PlazaPlace): void {
    this.place = place;
    if (this.phase === 'away') return;
    const kept = this.seat;
    this.seat =
      (kept && place.seats.find((s) => s.x === kept.x && s.y === kept.y && s.quarterTurns === kept.quarterTurns)) ??
      null;
    // Seated, or on the last step to the bench.
    if (this.seat && (this.phase !== 'walk' || this.#leg === this.#path.length - 1)) return;
    const { ground } = place,
      /** Inside what was put down on them, or in a nook it has just shut off. */
      caught = () => ground.clearance(this) === 0 || !ground.reached[ground.tileAt(this)];
    if (!kept && this.phase === 'look') {
      if (!caught()) return;
    } else if (kept && this.phase !== 'walk') {
      // The bench is gone from under them: on their feet where they stood to sit down.
      this.x = kept.stand.x;
      this.y = kept.stand.y;
    }
    this.seat = null;
    // In again by a door.
    if (caught()) this.#goAway(0.5);
    else this.#next();
  }

  update(seconds: number): void {
    this.#clock += seconds;
    this.#left -= seconds;
    const aim = this.#aim;
    aim.bR = aim.bL = aim.buste = aim.jR = aim.jL = aim.yaw = 0;
    let facing = this.angle;
    if (this.phase === 'away') {
      if (this.#left <= 0) this.#enter();
      return;
    }
    if (this.phase === 'walk') {
      const before = { x: this.x, y: this.y },
        arrived = this.#advance(this.speed * seconds),
        walked = apart(before, this);
      if (walked > 1e-6) facing = Math.atan2(this.x - before.x, this.y - before.y);
      this.#stride += walked * CELL_UNITS * 6.3;
      walkPose(this.#stride, false, aim);
      if (arrived) this.#arrive();
    } else if (this.phase === 'look') {
      const sight = this.#target?.sight;
      if (sight) facing = Math.atan2(sight.x - this.x, sight.y - this.y);
      aim.bR = -0.1;
      aim.bL = -0.05;
      aim.yaw = Math.sin(this.#clock * 0.7) * (sight ? 0.2 : 0.55);
      if (this.#left <= 0) this.#next();
    } else if (this.seat) {
      const { seat } = this,
        facings = (seat.quarterTurns * Math.PI) / 2,
        t = Math.max(0, Math.min(1, 1 - this.#left / SIT_S)),
        // They turn round first, then sit; and get up before they turn.
        down = this.phase === 'sit' ? 1 : this.phase === 'sit-down' ? ease((t - 0.4) / 0.6) : 1 - ease(t / 0.6);
      facing = Math.PI / 2 - facings;
      this.seated = down;
      this.x = seat.stand.x + (seat.x - seat.stand.x) * down;
      this.y = seat.stand.y + (seat.y - seat.stand.y) * down;
      aim.bR = aim.bL = -0.5 * down;
      aim.jR = aim.jL = -1.4 * down;
      aim.buste = -0.06 * down;
      if (this.#left <= 0) {
        if (this.phase === 'sit-down') {
          this.phase = 'sit';
          this.#left = 12 + this.#draw() * 18;
        } else if (this.phase === 'sit') {
          this.phase = 'get-up';
          this.#left = SIT_S;
        } else {
          this.seated = 0;
          this.#next();
        }
      }
    }
    const turn = Math.atan2(Math.sin(facing - this.angle), Math.cos(facing - this.angle));
    this.angle += turn * Math.min(1, seconds * TURN_RATE);
    const t = Math.min(1, seconds * POSE_RATE);
    for (const joint of ['bR', 'bL', 'buste', 'jR', 'jL', 'yaw'] as const)
      this.pose[joint] += (aim[joint] - this.pose[joint]) * t;
  }

  /** One step along the path; true at its end. */
  #advance(step: number): boolean {
    while (this.#leg < this.#path.length) {
      const to = this.#path[this.#leg]!,
        left = apart(this, to);
      if (left > step) {
        this.x += ((to.x - this.x) / left) * step;
        this.y += ((to.y - this.y) / left) * step;
        return false;
      }
      this.x = to.x;
      this.y = to.y;
      step -= left;
      this.#leg++;
    }
    return true;
  }
  #arrive(): void {
    if (this.#leaving) this.#goAway(1 + this.#draw() * 5);
    else if (this.seat) {
      this.phase = 'sit-down';
      this.#left = SIT_S;
    } else this.#look(3 + this.#draw() * 5);
  }
  #look(seconds: number): void {
    this.phase = 'look';
    this.#left = seconds;
  }
  #goAway(seconds: number): void {
    this.phase = 'away';
    this.visible = false;
    this.seated = 0;
    this.seat = null;
    this.#target = null;
    this.#leaving = false;
    this.#left = seconds;
  }
  #follow(path: readonly PlazaPoint[]): void {
    this.#path = path;
    this.#leg = 1;
    this.phase = 'walk';
  }
  #doors(): number[] {
    return this.place.doors.flatMap((door, index) => (door ? [index] : []));
  }
  #door(index: number): PlazaPoint {
    const { x, y } = this.place.doors[index]!;
    // Just inside the edge, so that it lies on a tile of the border.
    return { x: x * (1 - 1e-6), y: y * (1 - 1e-6) };
  }
  #enter(): void {
    const doors = this.#doors(),
      side = this.#pick(doors);
    if (side === undefined) {
      this.#left = 1;
      return;
    }
    Object.assign(this, this.#door(side));
    this.angle = Math.atan2(-this.x, -this.y);
    this.visible = true;
    this.#halts = 2 + Math.floor(this.#draw() * 3);
    // A square with several doors also has people who only walk through.
    const through = this.#draw() < 0.35 && this.#pick(this.place.crossings.filter(({ from }) => from === side));
    if (through && through.route.every((p, i) => !i || clear(this.place.ground, through.route[i - 1]!, p))) {
      this.#leaving = true;
      this.#follow(through.route);
    } else this.#next();
    // Nowhere to stop and no other door to walk to: they would turn round on the doorstep. Nobody comes in
    // for that.
    if (this.#leaving && this.#path.length === 2 && apart(this.#path[0]!, this.#path[1]!) < 1e-3)
      this.#goAway(4 + this.#draw() * 8);
  }
  /** Towards a bench, the water or anywhere, then out; they wait where they are when nothing can be reached. */
  #next(): void {
    const { ground, seats, halts, views } = this.place,
      here = { x: this.x, y: this.y },
      // Up from a bench: off its anchor first.
      bench = this.phase === 'get-up' ? this.seat : null,
      pathTo = (to: PlazaPoint) => {
        const path = plazaPath(ground, bench?.front ?? here, to);
        return path && bench ? [here, ...path] : path;
      };
    this.seat = null;
    this.#target = null;
    this.#leaving = false;
    if (this.#halts-- > 0)
      for (let i = 0; i < 4; i++) {
        const wish = this.#draw(),
          free = wish < 0.55 ? seats.filter((seat) => !this.others.some((each) => each.seat === seat)) : [],
          seat = this.#pick(free),
          halt = seat ? { point: seat.front } : this.#pick(wish < 0.8 && views.length ? views : halts);
        if (!halt) continue;
        if (!seat && this.others.some((each) => each.#target && apart(each.#target.point, halt.point) < 0.3)) continue;
        const path = pathTo(halt.point);
        if (!path) continue;
        this.seat = seat ?? null;
        this.#target = halt;
        this.#follow(seat ? [...path, seat.stand] : path);
        return;
      }
    // Out by any door but the one they stand in, which is only the last resort.
    const doors = this.#doors(),
      apartFrom = (side: number) => apart(this.#door(side), here) > 1e-3;
    for (const among of [doors.filter(apartFrom), doors.filter((side) => !apartFrom(side))])
      while (among.length) {
        const [side] = among.splice(Math.floor(this.#draw() * among.length), 1),
          path = pathTo(this.#door(side!));
        if (!path) continue;
        this.#leaving = true;
        this.#follow(path);
        return;
      }
    this.#halts = 1;
    this.#look(2);
  }
}

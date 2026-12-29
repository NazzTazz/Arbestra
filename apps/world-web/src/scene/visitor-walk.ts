import { CELL_UNITS } from './world-space';
import { walkPose, type Pose } from './worker-gestures';

/**
 * What a camping visitor does (Tristan, 29 December): by day it strolls through the village, at night
 * it sleeps in its tent; while its host reads its sheet it stands by its fire, running there if need
 * be. Display only. Positions are in scene units from the tent, cells are counted from the tent's.
 */
export interface WalkGround {
  /** Neither building, nor tree, nor rock, nor water, nor tent. Asked for when a walk starts. */
  walkable(dx: number, dy: number): boolean;
  /** A road or a path: where a stroll goes first. */
  road(dx: number, dy: number): boolean;
}
interface Node {
  x: number;
  z: number;
  /** Index in ACCESS, or -1 on the cells around. */
  step: number;
  dx: number;
  dy: number;
}
type Aim = 'bed' | 'stand' | 'stroll';

/** How far from its tent a visitor goes, in cells. */
export const STROLL = 8;
const WALK = 0.8;
const BENT = 1;
/** Seconds. */
const LIE_DOWN = 1.1,
  GET_UP = 0.7;
const RUN = { slowest: 3, fastest: 6.5, seconds: 3.5 };
/** From the bed to the first cell: out by the door, between the map and the ropes, round the fire. */
const ACCESS: readonly Node[] = [
  [0, 0.15],
  [0.12, 0.7],
  [0.48, 1.08],
  [0.05, 1.55],
  [0, CELL_UNITS],
].map(([x, z], step) => ({ x: x!, z: z!, step, dx: 0, dy: 1 }));
const BED = 0,
  STAND = 2,
  GATE = 4;
const SIDE = 2 * STROLL + 1;
const AROUND = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;
const at = (dx: number, dy: number) => (dy + STROLL) * SIDE + dx + STROLL;

/** The cells within reach of a cell, the nearest first, each with the one before it. */
function explore(from: Node, ground: WalkGround): { order: number[]; before: Int16Array } {
  const before = new Int16Array(SIDE * SIDE).fill(-1),
    open = new Int8Array(SIDE * SIDE),
    free = (dx: number, dy: number) => {
      // Its own tent is in the way too.
      if (Math.abs(dx) > STROLL || Math.abs(dy) > STROLL || (!dx && !dy)) return false;
      const i = at(dx, dy);
      return (open[i] ||= ground.walkable(dx, dy) ? 1 : -1) === 1;
    },
    start = at(from.dx, from.dy),
    order = [start];
  before[start] = start;
  for (let head = 0; head < order.length; head++) {
    const cell = order[head]!,
      x = (cell % SIDE) - STROLL,
      y = Math.floor(cell / SIDE) - STROLL;
    for (const [dx, dy] of AROUND) {
      if (!free(x + dx, y + dy) || before[at(x + dx, y + dy)] !== -1) continue;
      // Never through the corner of a house.
      if (dx && dy && !(free(x + dx, y) && free(x, y + dy))) continue;
      before[at(x + dx, y + dy)] = cell;
      order.push(at(x + dx, y + dy));
    }
  }
  return { order, before };
}

export class VisitorWalk {
  x = 0;
  z = 0;
  yaw = 0.35;
  /** From standing (0) to on its back in its tent (1), its head by the door: its host sees it asleep. */
  lying = 0;
  /** How high a stride lifts it. */
  lift = 0;
  #aim: Aim | null = null;
  #from: Node = ACCESS[STAND]!;
  #path: Node[] = [];
  #speed = WALK;
  #until = 0;
  #stride = 0;
  #moving = false;
  #seed: number;

  constructor(seed: number) {
    this.#seed = seed >>> 0 || 1;
  }

  /** The ground changed: a way that is no longer free is left. */
  check(ground: WalkGround): void {
    if (this.#path.some((node) => node.step < 0 && !ground.walkable(node.dx, node.dy))) {
      this.#path = [];
      this.#aim = null;
    }
  }

  /** `now` in ms, `seconds` since the last frame; `facing`: the heading of who called it. */
  step(now: number, seconds: number, night: boolean, called: boolean, facing: number, ground: WalkGround): void {
    const aim: Aim = called ? 'stand' : night ? 'bed' : 'stroll';
    if (this.#aim === null && !this.#until) {
      // First seen: in bed at night, in front of its tent by day.
      this.#from = ACCESS[aim === 'bed' ? BED : STAND]!;
      this.x = this.#from.x;
      this.z = this.#from.z;
      if (aim === 'bed') {
        this.lying = 1;
        this.yaw = Math.PI;
      }
      this.#aim = aim;
      this.#until = now + 1500;
    } else if (aim !== this.#aim) {
      // Its host is gone: a moment before it goes back to its business.
      if (this.#aim === 'stand' && !this.#path.length) this.#until = now + 1500;
      else this.#until = now;
      this.#aim = aim;
      if (aim !== 'stroll') this.#go(aim, now, ground);
    }
    if (aim === 'stroll' && !this.#path.length && now >= this.#until) this.#go(aim, now, ground);

    const waiting = aim === 'bed' && now < this.#until;
    // It lies down once in, its back to the door, and gets up before it leaves.
    const inBed = !this.#path.length && this.#from.step === BED;
    if (inBed && Math.cos(this.yaw) < -0.99) this.lying = Math.min(1, this.lying + seconds / LIE_DOWN);
    else if (this.#path.length && !waiting) this.lying = Math.max(0, this.lying - seconds / GET_UP);
    if (inBed) this.#turn(Math.PI, seconds);
    const moved = waiting || this.lying ? 0 : this.#advance(this.#speed * seconds);
    this.#moving = moved > 0;
    if (moved && !this.#path.length) this.#until = now + 4000 + 7000 * this.#draw();
    this.#stride += moved * (this.#speed > WALK ? 4.5 : 6.3);
    this.lift = moved && this.#speed > WALK ? 0.05 * Math.abs(Math.sin(this.#stride)) : 0;
    if (!moved && aim === 'stand') this.#turn(facing, seconds);
  }

  pose(rest: Pose, out: Pose): Pose {
    if (!this.#moving) return this.#bend(Object.assign(out, rest));
    const running = this.#speed > WALK;
    walkPose(this.#stride, false, out);
    if (running) {
      out.jL *= 1.8;
      out.jR *= 1.8;
      out.bL = out.bL * 1.8 - 0.5;
      out.bR = out.bR * 1.8 - 0.5;
      out.buste = 0.22;
    }
    return this.#bend(out);
  }
  /** Under the canvas, its head stays below the ridge. */
  #bend(out: Pose): Pose {
    if (Math.abs(this.x) > 0.5 || this.z < -0.5 || this.z > 1.05) return out;
    out.buste = Math.max(out.buste, BENT * Math.min(1, (1.05 - this.z) / 0.3));
    return out;
  }

  #draw(): number {
    // xorshift: the same visitor strolls the same way from one test to the next.
    let s = this.#seed;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.#seed = s >>> 0;
    return this.#seed / 4294967296;
  }
  #turn(yaw: number, seconds: number): void {
    const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.yaw += turn * Math.min(1, 9 * seconds);
  }
  #advance(distance: number): number {
    let left = distance;
    while (left > 0 && this.#path.length) {
      const next = this.#path[0]!,
        x = next.x - this.x,
        z = next.z - this.z,
        away = Math.hypot(x, z);
      if (away > 0.001) this.#turn(Math.atan2(x, z), Math.min(away, left) / this.#speed);
      if (away > left) {
        this.x += (x / away) * left;
        this.z += (z / away) * left;
        return distance;
      }
      this.x = next.x;
      this.z = next.z;
      this.#from = next;
      this.#path.shift();
      left -= away;
    }
    return distance - left;
  }

  /** From the node ahead, or the one behind when it is on the way. */
  #go(aim: Aim, now: number, ground: WalkGround): void {
    const ahead = this.#path[0],
      start = ahead ?? this.#from,
      way = this.#way(start, aim, ground);
    this.#path = !ahead || (way[0]?.x === this.#from.x && way[0].z === this.#from.z) ? way : [ahead, ...way];
    let length = 0,
      { x, z } = this;
    for (const node of this.#path) {
      length += Math.hypot(node.x - x, node.z - z);
      ({ x, z } = node);
    }
    // Called from its bed or from two steps away, it walks out; from the village it runs.
    this.#speed =
      aim === 'stand' && length > CELL_UNITS
        ? Math.min(RUN.fastest, Math.max(RUN.slowest, length / RUN.seconds))
        : WALK;
    // Nowhere to go for now.
    if (!this.#path.length) this.#until = now + 4000;
  }
  #way(start: Node, aim: Aim, ground: WalkGround): Node[] {
    const goal = aim === 'bed' ? BED : aim === 'stand' ? STAND : GATE,
      way: Node[] = [];
    if (start.step >= 0) {
      for (let i = start.step; i !== goal; ) way.push(ACCESS[(i += Math.sign(goal - i))]!);
      if (aim !== 'stroll') return way;
      start = ACCESS[GATE]!;
    }
    const { order, before } = explore(start, ground),
      cells = (to: number) => {
        const path: Node[] = [];
        for (let i = to; before[i] !== i; i = before[i]!) {
          const dx = (i % SIDE) - STROLL,
            dy = Math.floor(i / SIDE) - STROLL;
          path.unshift({ x: dx * CELL_UNITS, z: dy * CELL_UNITS, step: -1, dx, dy });
        }
        return path;
      };
    if (aim !== 'stroll') {
      const gate = at(0, 1),
        home = before[gate] === -1 ? [] : cells(gate);
      // The gate itself belongs to the access. Shut in by a new building, it goes straight there.
      home.pop();
      for (let i = GATE; i >= goal; i--) home.push(ACCESS[i]!);
      return home;
    }
    if (order.length < 2) return way;
    // One of four cells drawn within reach: a road if there is one.
    let to = 0;
    for (let i = 0; i < 4; i++) {
      to = order[1 + Math.floor(this.#draw() * (order.length - 1))]!;
      if (ground.road((to % SIDE) - STROLL, Math.floor(to / SIDE) - STROLL)) break;
    }
    return [...way, ...cells(to)];
  }
}

/** The town hall's double door: `out` leaves on the walker's right, `in` enters on the walker's right. */
export type DoorLane = 'in' | 'out';
export interface WorkerPoint {
  x: number;
  z: number;
  width?: number;
  key?: string;
  /** A one-way door lane: walked in one direction only, so it is never a traffic passage. */
  lane?: DoorLane;
  /** Two points in a row of the same gap: the stretch between them is behind an obstacle, crossed unseen. */
  gap?: number;
}
export type WorkerRole = 'axe' | 'saw' | 'wood-chop' | 'pick' | 'break' | 'carry' | 'garden' | 'walk';
export const WORKER_RADIUS = 0.18;
export const WORKER_GAP = 0.08;
export const WORKER_CLEARANCE = WORKER_RADIUS * 2 + WORKER_GAP;
export const WORKER_STEP = 1 / 30;
export const WORKER_REBUILD_MS = 8_000;
/** Two places closer than this, in scene units, are the same: projected again after an origin shift, a
 * point differs from the translated one in its last digits, (a + d) - s being not always (a - s) + d. */
export const SAME_PLACE = 1e-6;

export function workerAppearance(key: string, index: number) {
  let seed = 2166136261;
  for (const char of key) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  // 7 is coprime with 45: one team never repeats a combination.
  const combination = (((seed >>> 0) % 45) + index * 7) % 45;
  return { skin: combination % 3, clothes: Math.floor(combination / 3) % 5, hair: Math.floor(combination / 15) };
}

export function workerRoles(resource: 'wood' | 'stone' | 'garden', count: number): WorkerRole[] {
  if (resource === 'garden') return Array.from({ length: count }, () => 'garden');
  if (resource === 'wood') {
    if (count === 1) return ['axe'];
    const saws = [0, 0, 2, 2, 2, 4, 4, 4, 6, 6, 6][Math.min(10, count)]!;
    return Array.from({ length: count }, (_, i) => (i < saws ? 'saw' : 'wood-chop'));
  }
  const distribution: readonly (readonly [number, number])[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [1, 1],
    [2, 1],
    [2, 2],
    [3, 2],
    [3, 2],
    [4, 2],
    [4, 3],
    [5, 3],
  ];
  const [picks, breaks] = distribution[Math.min(10, count)]!;
  return Array.from({ length: count }, (_, i) => (i < picks ? 'pick' : i < picks + breaks ? 'break' : 'carry'));
}

/** Strictly closer than `r` on the ground plane; squares, no square root (hot path). */
function near(a: { x: number; z: number }, b: { x: number; z: number }, r: number) {
  const dx = a.x - b.x,
    dz = a.z - b.z;
  return dx * dx + dz * dz < r * r;
}

export function pathLength(path: readonly WorkerPoint[]) {
  let length = 0;
  for (let i = 1; i < path.length; i++) {
    const dx = path[i]!.x - path[i - 1]!.x,
      dz = path[i]!.z - path[i - 1]!.z;
    length += Math.sqrt(dx * dx + dz * dz);
  }
  return length;
}

/** Walking factor at a scene point: ROAD_STEP_COST on a road laid by a player,
 * 1 elsewhere (decision 8, 10 November). A walker covers `speed / factor` per
 * second: it goes faster on a road, at the server's own cost rule. */
export type WalkFactor = (point: WorkerPoint) => number;
export const flatWalk: WalkFactor = () => 1;
/** Cumulative length and walking cost of a path, sampled every eighth of a cell. */
export interface CostProfile {
  readonly distances: Float64Array;
  readonly costs: Float64Array;
}
/** An eighth of a cell, in scene units (world-space.ts, CELL_UNITS = 2.5). */
const COST_STEP = 2.5 / 8;
const profiles = new WeakMap<readonly WorkerPoint[], { factor: WalkFactor; profile: CostProfile }>();
/**
 * Built once per path and walk factor (a new factor when the roads change),
 * then read by binary search: never per frame. The visual counterpart of the
 * server's travelDuration, on the walked (visual) path.
 */
export function costProfile(path: readonly WorkerPoint[], factor: WalkFactor): CostProfile {
  const cached = profiles.get(path);
  if (cached?.factor === factor) return cached.profile;
  const distances = [0],
    costs = [0];
  let distance = 0,
    cost = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!,
      b = path[i]!,
      length = Math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2),
      n = Math.max(1, Math.ceil(length / COST_STEP)),
      step = length / n;
    for (let j = 1; j <= n; j++) {
      distance += step;
      cost += step * factor({ x: a.x + ((b.x - a.x) * j) / n, z: a.z + ((b.z - a.z) * j) / n });
      distances.push(distance);
      costs.push(cost);
    }
  }
  const profile = { distances: Float64Array.from(distances), costs: Float64Array.from(costs) };
  profiles.set(path, { factor, profile });
  return profile;
}
export const profileCost = (profile: CostProfile) => profile.costs[profile.costs.length - 1]!;
/** Distance along the path once `cost` has been walked. O(log n). */
export function distanceAtCost(profile: CostProfile, cost: number): number {
  const { costs, distances } = profile;
  if (cost <= 0) return 0;
  if (cost >= costs[costs.length - 1]!) return distances[distances.length - 1]!;
  let lo = 0,
    hi = costs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (costs[mid]! < cost) lo = mid;
    else hi = mid;
  }
  const span = costs[hi]! - costs[lo]!;
  return distances[lo]! + (span > 0 ? ((cost - costs[lo]!) / span) * (distances[hi]! - distances[lo]!) : 0);
}

/** A committed path across a square that no longer lets anyone through (a building raised on the
 * way): the same path, with the stretch inside the square marked as a gap. The walker vanishes at
 * its edge and shows again beyond. Same array when the path keeps clear of it. */
export function gapAround(path: WorkerPoint[], centre: WorkerPoint, half: number, gap: number): WorkerPoint[] {
  const result: WorkerPoint[] = [];
  let crossed = false;
  for (let i = 0; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]!;
    if (a) {
      const dx = b.x - a.x,
        dz = b.z - a.z;
      // The part of the segment inside the square, as shares of its length.
      let from = 0,
        to = 1;
      for (const [start, step] of [
        [a.x - centre.x, dx],
        [a.z - centre.z, dz],
      ] as const) {
        if (Math.abs(step) < 1e-9) {
          if (Math.abs(start) >= half) to = -1;
          continue;
        }
        const enter = (-half - start) / step,
          leave = (half - start) / step;
        from = Math.max(from, Math.min(enter, leave));
        to = Math.min(to, Math.max(enter, leave));
      }
      if (to - from > 1e-6 && (a.gap === undefined || a.gap !== b.gap)) {
        crossed = true;
        const at = (t: number): WorkerPoint => ({
          x: a.x + dx * t,
          z: a.z + dz * t,
          width: Math.min(a.width ?? 0.8, b.width ?? 0.8),
          gap,
        });
        result.push(at(from), at(to));
      }
    }
    result.push(b);
  }
  return crossed ? result : path;
}

/** Access searches can revisit a waypoint before continuing to the worksite.
 * Remove those closed detours for presentation: a following pair cannot pass
 * its leader on a narrow out-and-back spur. Every retained leg already exists
 * in the committed path. Work/economic paths and deadlines remain untouched. */
export function workerPassagePath<T extends WorkerPoint>(path: readonly T[]): T[] {
  const result: T[] = [],
    indices = new Map<string, number>();
  for (const point of path) {
    // A fine connector may retrace part of its final segment when it joins the
    // coarse grid. Remove only that collinear spur: the retained segment is
    // entirely contained in the committed passage, without cutting a corner.
    while (result.length >= 2) {
      const a = result[result.length - 2]!,
        b = result[result.length - 1]!;
      const dx = b.x - a.x,
        dz = b.z - a.z,
        ex = point.x - b.x,
        ez = point.z - b.z;
      if (Math.abs(dx * ez - dz * ex) > 1e-9 || dx * ex + dz * ez >= 0) break;
      result.pop();
      indices.delete(`${b.x}:${b.z}`);
    }
    const key = `${point.x}:${point.z}`,
      prior = indices.get(key);
    if (prior !== undefined) {
      while (result.length > prior + 1) {
        const removed = result.pop()!;
        indices.delete(`${removed.x}:${removed.z}`);
      }
    } else {
      indices.set(key, result.length);
      result.push(point);
    }
  }
  return result;
}

// Three crop rows along X, joined by rounded headland turns. Entry and exit
// stay at the plot centre so the road/plot connectors remain continuous.
const gardenSweep: WorkerPoint[] = [
  { x: 0, z: 0 },
  { x: -0.7, z: -0.64 },
  { x: 0.7, z: -0.64 },
];
for (let i = 1; i <= 12; i++) {
  const a = -Math.PI / 2 + (i * Math.PI) / 12;
  gardenSweep.push({ x: 0.7 + Math.cos(a) * 0.32, z: -0.32 + Math.sin(a) * 0.32 });
}
gardenSweep.push({ x: -0.7, z: 0 });
for (let i = 1; i <= 12; i++) {
  const a = -Math.PI / 2 - (i * Math.PI) / 12;
  gardenSweep.push({ x: -0.7 + Math.cos(a) * 0.32, z: 0.32 + Math.sin(a) * 0.32 });
}
gardenSweep.push({ x: 0.7, z: 0.64 }, { x: 0, z: 0 });
const gardenSweepLength = pathLength(gardenSweep);
/** Pure visual progress on one plot; server work and credit times are unchanged. */
export function gardenHarvestPoint(centre: WorkerPoint, progress: number): WorkerPoint {
  const p = sampleWorkerPath(gardenSweep, Math.max(0, Math.min(1, progress)) * gardenSweepLength);
  return { x: centre.x + p.x, z: centre.z + p.z };
}

/**
 * A bend a walker must straighten up for and that opposite files take in
 * turn. A door lane merges onto the road at a shallow angle (a road point is
 * at least a cell from the join) on its own side of it: that merge is no
 * bend, the lane offset carries over with a jump under four centimetres.
 */
export function bendsAt(a: WorkerPoint, p: WorkerPoint, b: WorkerPoint): boolean {
  if (a.lane || b.lane) return false;
  return Math.abs((p.x - a.x) * (b.z - p.z) - (p.z - a.z) * (b.x - p.x)) > 0.01;
}

function cycleKey(path: readonly WorkerPoint[]): string | null {
  if (path.length < 4) return null;
  const key = (p: WorkerPoint) => p.key ?? `${p.x.toFixed(3)}:${p.z.toFixed(3)}`;
  if (key(path[0]!) !== key(path[path.length - 1]!)) return null;
  const keys = path.slice(0, -1).map(key),
    first = keys.indexOf([...keys].sort()[0]!);
  return [...keys.slice(first), ...keys.slice(0, first)].join('>');
}

export function sampleWorkerPath(path: readonly WorkerPoint[], distance: number, lateral = 0) {
  if (path.length < 2) return { ...(path[0] ?? { x: 0, z: 0 }), dx: 0, dz: 1, corner: 0 };
  let remaining = Math.max(0, distance);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!,
      b = path[i]!,
      length = Math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2);
    if (length < 0.001) continue;
    if (remaining <= length || i === path.length - 1) {
      const t = Math.min(1, remaining / length),
        dx = (b.x - a.x) / length,
        dz = (b.z - a.z) / length;
      const width = Math.min(a.width ?? 0.8, b.width ?? 0.8);
      const edge = Math.min(t * length, (1 - t) * length);
      // Straight joins keep lanes; turns and doors narrow smoothly.
      const turnAt = (n: number) => {
        if (n === 0 || n === path.length - 1) return true;
        const p = path[n - 1]!,
          q = path[n]!,
          r = path[n + 1]!;
        return Math.min(p.width ?? 0.8, q.width ?? 0.8, r.width ?? 0.8) < 0.8 || bendsAt(p, q, r);
      };
      const taper = Math.min(1, Math.min(turnAt(i - 1) ? t * length : 1, turnAt(i) ? (1 - t) * length : 1) / 0.7);
      const offset = Math.max(-width / 2 + WORKER_RADIUS, Math.min(width / 2 - WORKER_RADIUS, lateral)) * taper;
      return {
        x: a.x + (b.x - a.x) * t + dz * offset,
        z: a.z + (b.z - a.z) * t - dx * offset,
        dx,
        dz,
        width,
        corner: edge,
        // Behind an obstacle: the walker goes on unseen (see `gap`).
        ...(a.gap !== undefined && a.gap === b.gap ? { gap: a.gap } : {}),
      };
    }
    remaining -= length;
  }
  return { ...path[path.length - 1]!, dx: 0, dz: 1, corner: 0 };
}

/** Minimum distance between synchronously moving discs, including between frames. */
export function sweptWorkerDistance(a: WorkerPoint, b: WorkerPoint, nextA: WorkerPoint, nextB: WorkerPoint) {
  const x = a.x - b.x,
    z = a.z - b.z,
    dx = nextA.x - a.x - (nextB.x - b.x),
    dz = nextA.z - a.z - (nextB.z - b.z);
  const d = dx * dx + dz * dz,
    t = d > 1e-12 ? Math.max(0, Math.min(1, -(x * dx + z * dz) / d)) : 0;
  return Math.sqrt((x + dx * t) ** 2 + (z + dz * t) ** 2);
}

export interface TrafficActor {
  id: string;
  mission: string;
  rank: number;
  direction: 1 | -1;
  path: WorkerPoint[];
  distance: number;
  speed: number;
  position: WorkerPoint;
  visible: boolean;
  waitingSince: number | null;
  startAt: number;
  done: boolean;
  member?: number;
  formation?: number;
  lateral?: number;
  /** On a short connector around its worksite: shares the road's passages with its team, never a flow. */
  local?: boolean;
  /** Sent straight on after failed searches: walks through bodies, fluidity first. */
  ghost?: boolean;
  /** Out for a walk: gives way to every walker with a task, and never holds one up. */
  stroller?: boolean;
}
interface Passage {
  id: string;
  points: WorkerPoint[];
  owners: Set<string>;
  lastDirection: number;
  lastMission: string;
  /** Missions served in a row in `lastDirection`: a team's convoy is one turn. */
  served: number;
  straight: boolean;
}

/** Local right-of-way only. This class never knows resources or server credits. */
export class WorkerTraffic {
  readonly passages = new Map<string, Passage>();
  blocked = 0;
  /** Walking factor of the ground (roads), set by the owner before each step. */
  factor: WalkFactor = flatWalk;
  #waitOrder = new Map<string, number>();
  /** The ways the plan was made for: what they say of each point, and apart from it their places,
   * which an origin shift carries (see shift). */
  #built: { ways: string; places: number[] } | null = null;
  /** Same ways as last time: nothing to do. Every piece of ground streamed in while the view travels
   * asks for the plan again, and it reads the ways alone. */
  rebuild(paths: readonly WorkerPoint[][]) {
    const ways = paths
        .map((path) => path.map((p) => `${p.key ?? ''},${p.width ?? ''},${p.lane ?? ''}`).join(';'))
        .join('|'),
      places = paths.flatMap((path) => path.flatMap((p) => [p.x, p.z]));
    const built = this.#built;
    if (built?.ways === ways && built.places.every((v, i) => Math.abs(v - places[i]!) <= SAME_PLACE)) return;
    this.#built = { ways, places };
    const nodes = new Map<string, { point: WorkerPoint; links: Set<string>; turn: boolean }>();
    // A door lane carries one direction only: bodies keep their distance there,
    // and no walker ever holds it against the opposite flow.
    for (const path of paths)
      for (let i = 0; i < path.length; i++) {
        const p = path[i]!,
          key = p.key ?? `${p.x.toFixed(3)}:${p.z.toFixed(3)}`;
        if (p.lane) continue;
        // A copy: the plan moves its points itself (see shift), the caller its ways.
        const node = nodes.get(key) ?? {
          point: { x: p.x, z: p.z, width: p.width ?? 0.8 },
          links: new Set<string>(),
          turn: i === 0 || i === path.length - 1,
        };
        for (const n of [path[i - 1], path[i + 1]])
          if (n && !n.lane) node.links.add(n.key ?? `${n.x.toFixed(3)}:${n.z.toFixed(3)}`);
        if (i > 0 && i < path.length - 1) node.turn ||= bendsAt(path[i - 1]!, p, path[i + 1]!);
        nodes.set(key, node);
      }
    const conflicts = [...nodes.entries()].filter(
      ([, n]) => n.turn || n.links.size > 2 || (n.point.width ?? 0.8) < 0.8,
    );
    // A narrow segment is one exclusive passage, not two unrelated end gates.
    for (const path of paths)
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!,
          b = path[i]!;
        if (a.lane || b.lane || Math.min(a.width ?? 0.8, b.width ?? 0.8) >= 0.8) continue;
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.6),
          edge = [a.key ?? `${a.x}:${a.z}`, b.key ?? `${b.x}:${b.z}`].sort().join('~');
        for (let n = 1; n < steps; n++) {
          const t = n / steps,
            point = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, width: 0.5 };
          const forward = (a.key ?? `${a.x}:${a.z}`) < (b.key ?? `${b.x}:${b.z}`);
          conflicts.push([`${edge}:${forward ? n : steps - n}/${steps}`, { point, links: new Set(), turn: true }]);
        }
      }
    interface Cluster {
      order: number;
      keys: string[];
      points: WorkerPoint[];
      into: Cluster | null;
    }
    // Squares as wide as the reach: only the nine around a point can touch it. Comparing every pair
    // made the long ways of a few cartographers cost 80 ms a plan and more (recette of 29 December).
    const reach = 1.1,
      squares = new Map<string, Array<{ point: WorkerPoint; cluster: Cluster }>>(),
      clusters = new Set<Cluster>();
    let order = 0;
    for (const [key, n] of new Map(conflicts)) {
      const column = Math.floor(n.point.x / reach),
        row = Math.floor(n.point.z / reach),
        found = new Set<Cluster>();
      for (let x = column - 1; x <= column + 1; x++)
        for (let z = row - 1; z <= row + 1; z++)
          for (const near of squares.get(`${x}:${z}`) ?? [])
            if (Math.hypot(near.point.x - n.point.x, near.point.z - n.point.z) < reach) {
              while (near.cluster.into) near.cluster = near.cluster.into;
              found.add(near.cluster);
            }
      const touching = [...found].sort((a, b) => a.order - b.order),
        cluster: Cluster = touching[0] ?? { order: order++, keys: [], points: [], into: null };
      clusters.add(cluster);
      cluster.keys.push(key);
      cluster.points.push(n.point);
      const square = `${column}:${row}`,
        there = squares.get(square);
      if (there) there.push({ point: n.point, cluster });
      else squares.set(square, [{ point: n.point, cluster }]);
      for (const other of touching.slice(1)) {
        cluster.keys.push(...other.keys);
        cluster.points.push(...other.points);
        other.into = cluster;
        clusters.delete(other);
      }
    }
    const next = new Map<string, Passage>();
    for (const c of clusters) {
      const id = c.keys.sort().join('|');
      const prior = this.passages.get(id),
        a = c.points[0]!,
        b = c.points.find((p) => Math.hypot(p.x - a.x, p.z - a.z) > 0.1) ?? a;
      const straight =
        c.points.length > 2 &&
        c.points.every((p) => Math.abs((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) < 0.01);
      next.set(id, {
        id,
        points: c.points,
        owners: prior?.owners ?? new Set(),
        lastDirection: prior?.lastDirection ?? 0,
        lastMission: prior?.lastMission ?? '',
        served: prior?.served ?? 0,
        straight,
      });
    }
    this.passages.clear();
    for (const [id, p] of next) this.passages.set(id, p);
  }
  /** The origin moved by (x, z): the plan moves with it, and remembers its ways where the caller now
   * has them, so that the next rebuild finds them unchanged. */
  shift(x: number, z: number) {
    const places = this.#built?.places ?? [];
    for (let i = 0; i < places.length; i += 2) {
      places[i]! -= x;
      places[i + 1]! -= z;
    }
    for (const passage of this.passages.values())
      for (const p of passage.points) {
        p.x -= x;
        p.z -= z;
      }
  }
  reset() {
    this.#built = null;
    this.passages.clear();
    this.#waitOrder.clear();
  }
  step(
    actors: TrafficActor[],
    now: number,
    dt = WORKER_STEP,
    stationary: readonly WorkerPoint[] = [],
    canOccupy: (point: WorkerPoint) => boolean = () => true,
  ) {
    this.blocked = 0;
    const live = new Set(actors.filter((a) => !a.done).map((a) => a.id));
    // Memos of this step (hot path, AGENTS.md): an actor's sample at its current distance, the
    // length and cycle of a path. Keyed on the path array and the distance, so an actor moved
    // within the step is sampled again.
    const samples = new Map<
      TrafficActor,
      { path: WorkerPoint[]; distance: number; at: ReturnType<typeof sampleWorkerPath> }
    >();
    const heading = (a: TrafficActor) => {
      const memo = samples.get(a);
      if (memo && memo.path === a.path && memo.distance === a.distance) return memo.at;
      const at = sampleWorkerPath(a.path, a.distance);
      samples.set(a, { path: a.path, distance: a.distance, at });
      return at;
    };
    const lengths = new Map<WorkerPoint[], number>();
    const lengthOf = (path: WorkerPoint[]) => {
      let length = lengths.get(path);
      if (length === undefined) lengths.set(path, (length = pathLength(path)));
      return length;
    };
    const cycles = new Map<WorkerPoint[], string | null>();
    const cycleOf = (path: WorkerPoint[]) => {
      let cycle = cycles.get(path);
      if (cycle === undefined) cycles.set(path, (cycle = cycleKey(path)));
      return cycle;
    };
    // A passage is kept to 1.3 m, or until the walker is through it and out of
    // its turn: back on its own side of the road, it no longer bars the
    // opposite file, whose head would otherwise hold the next passage against
    // this walker's own file.
    const through = (a: TrafficActor, p: Passage) => {
      const at = heading(a);
      return p.points.every((q) => {
        const dx = q.x - a.position.x,
          dz = q.z - a.position.z;
        return dx * at.dx + dz * at.dz < 0 && dx * dx + dz * dz >= (0.7 + WORKER_RADIUS) ** 2;
      });
    };
    for (const p of this.passages.values())
      for (const id of p.owners) {
        const owner = live.has(id) ? actors.find((a) => a.id === id) : undefined;
        if (!owner || !p.points.some((q) => near(owner.position, q, 1.3)) || through(owner, p)) p.owners.delete(id);
      }
    const holders = new Set<string>();
    for (const p of this.passages.values()) for (const id of p.owners) holders.add(id);
    const ordered = actors
      .filter((a) => !a.done && now >= a.startAt)
      .sort((a, b) => {
        const engaged = (v: TrafficActor) => (holders.has(v.id) ? 0 : 1);
        return (
          Number(a.stroller ?? false) - Number(b.stroller ?? false) ||
          engaged(a) - engaged(b) ||
          (a.waitingSince ?? this.#waitOrder.get(a.id) ?? a.startAt) -
            (b.waitingSince ?? this.#waitOrder.get(b.id) ?? b.startAt) ||
          a.direction - b.direction ||
          a.id.localeCompare(b.id)
        );
      });
    const grid = new Map<string, Array<{ position: WorkerPoint; actor: TrafficActor | undefined }>>();
    const add = (position: WorkerPoint, actor?: TrafficActor) => {
      const key = `${Math.floor(position.x)}:${Math.floor(position.z)}`;
      const bucket = grid.get(key) ?? [];
      bucket.push({ position, actor });
      grid.set(key, bucket);
    };
    for (const a of actors) if (a.visible && !a.done) add(a.position, a);
    for (const p of stationary) add(p);
    const neighbours = (p: WorkerPoint) => {
      const out: Array<{ position: WorkerPoint; actor: TrafficActor | undefined }> = [];
      for (let x = Math.floor(p.x) - 1; x <= Math.floor(p.x) + 1; x++)
        for (let z = Math.floor(p.z) - 1; z <= Math.floor(p.z) + 1; z++) out.push(...(grid.get(`${x}:${z}`) ?? []));
      return out;
    };
    const processed = new Set<string>();
    for (const actor of ordered) {
      if (processed.has(actor.id)) continue;
      const length = lengthOf(actor.path);
      const base = heading(actor);
      let opposite = false,
        // A team and a stroller on the same way: he keeps to his right, it goes by on his left.
        passing = false;
      for (const other of actors) {
        if (!other.visible || other.mission === actor.mission || !near(other.position, actor.position, 3)) continue;
        const v = heading(other),
          along = v.dx * base.dx + v.dz * base.dz;
        if (along < -0.5) {
          opposite = true;
          break;
        }
        if (along > 0.5 && !other.done && Boolean(other.stroller) !== Boolean(actor.stroller)) {
          const ahead =
            (other.position.x - actor.position.x) * base.dx + (other.position.z - actor.position.z) * base.dz;
          // Until the second of a pair, half a metre behind, is past him too.
          passing ||= (actor.stroller ? -ahead : ahead) > -(WORKER_CLEARANCE + 0.6);
        }
      }
      /** Side of the road an actor makes for. */
      const side = (a: TrafficActor, formation: number) =>
        opposite || (passing && a.stroller)
          ? 0.22
          : passing
            ? -0.22
            : (a.member === 1 ? 0.22 : -0.22) * Math.sin((formation * Math.PI) / 2);
      /** Nobody with a task waits for a stroller: where the road is too narrow to go by, it walks on. */
      const givesWay = (other: TrafficActor | undefined) => !actor.stroller && Boolean(other?.stroller);
      const nearPassage = [...this.passages.values()].some((p) => p.points.some((q) => near(q, base, 1.6)));
      const partner = ordered.find(
        (a) => a.mission === actor.mission && a.rank === actor.rank && a.id !== actor.id && !processed.has(a.id),
      );
      const together =
        partner &&
        Math.abs(partner.distance - actor.distance) < 0.12 &&
        Math.abs(lengthOf(partner.path) - length) < 0.1 &&
        near(partner.path[0]!, actor.path[0]!, 0.1);
      const paired = Boolean(!opposite && !passing && !nearPassage && (base.width ?? 0.8) >= 0.8 && together);
      const batch = together ? [actor, partner] : [actor];
      const propose = (a: TrafficActor, holdFormation = false, holdDistance = false) => {
        let formation =
          holdFormation || holdDistance
            ? (a.formation ?? 0)
            : Math.max(0, Math.min(1, (a.formation ?? 0) + (paired ? 1 : -1) * dt * 4));
        let offset = (a.member ?? 0) * 0.5 * Math.cos((formation * Math.PI) / 2);
        const priorOffset = (a.member ?? 0) * 0.5 * Math.cos(((a.formation ?? 0) * Math.PI) / 2);
        // Formation changes must not pull a follower backwards along its route.
        let distance = holdDistance
          ? a.distance
          : Math.min(
              length + (a.member ?? 0) * 0.5,
              a.distance + (a.speed * dt) / this.factor(a.position) + Math.max(0, offset - priorOffset),
            );
        const leader = actors.find(
          (v) => v.mission === a.mission && v.rank === a.rank && v.member === 0 && !v.done && v.path === a.path,
        );
        if (
          !paired &&
          a.member === 1 &&
          leader &&
          leader.distance - a.distance + a.member * 0.5 * Math.cos(((a.formation ?? 0) * Math.PI) / 2) < 0.5
        ) {
          // First open longitudinal room. Converging beside the leader keeps
          // both lanes occupied and can trap the opposing rank at the meeting.
          formation = a.formation ?? 0;
          offset = 0.5 * Math.cos((formation * Math.PI) / 2);
          distance = a.distance;
        }
        const target = side(a, formation);
        const lateral = holdFormation
          ? (a.lateral ?? 0)
          : (a.lateral ?? 0) + Math.max(-dt * 0.8, Math.min(dt * 0.8, target - (a.lateral ?? 0)));
        return {
          actor: a,
          distance,
          formation,
          lateral,
          visible: distance >= offset,
          point: sampleWorkerPath(a.path, Math.max(0, distance - offset), lateral),
        };
      };
      const attempt = (proposals: ReturnType<typeof propose>[]) => {
        const batch = proposals.map((p) => p.actor);
        let denied = false;
        const leases: Passage[] = [];
        for (const proposal of proposals) {
          const a = proposal.actor,
            p = proposal.point;
          if (!proposal.visible || a.ghost) continue;
          if (!canOccupy(p) || !canOccupy(a.position)) {
            denied = true;
            break;
          }
          for (const n of neighbours(p))
            if (
              n.actor !== a &&
              !batch.includes(n.actor!) &&
              !n.actor?.ghost &&
              !givesWay(n.actor) &&
              sweptWorkerDistance(
                a.visible ? a.position : p,
                n.actor?.position ?? n.position,
                p,
                n.actor?.position ?? n.position,
              ) <
                WORKER_CLEARANCE - 0.005
            ) {
              denied = true;
              break;
            }
          const other = proposals.find((v) => v.actor !== a && v.visible);
          if (
            other &&
            sweptWorkerDistance(
              a.visible ? a.position : p,
              other.actor.visible ? other.actor.position : other.point,
              p,
              other.point,
            ) <
              WORKER_CLEARANCE - 0.005
          ) {
            denied = true;
            break;
          }
          for (const passage of this.passages.values())
            if (passage.points.some((q) => near(p, q, 1.15)) && !through(a, passage)) {
              const owners = [...passage.owners].filter((id) => !batch.some((a) => a.id === id));
              const compatible = owners.every((id) => {
                const owner = actors.find((v) => v.id === id);
                if (!owner || givesWay(owner)) return true;
                if (owner.mission === a.mission && (owner.direction === a.direction || owner.local || a.local))
                  return true;
                const cycle = cycleOf(a.path);
                if (cycle !== null && cycle === cycleOf(owner.path)) return true;
                const tangent = heading(owner);
                return passage.straight && tangent.dx * p.dx + tangent.dz * p.dz > 0.98;
              });
              if (owners.length && !compatible) {
                denied = true;
                break;
              }
              if (!passage.owners.has(a.id)) {
                // Where the walker will stand, on its own side of the road: an
                // opposite file waiting across the road does not seal the exit.
                const exit = sampleWorkerPath(a.path, Math.min(length, proposal.distance + 1), proposal.lateral);
                if (
                  neighbours(exit).some(
                    (n) =>
                      n.actor !== a &&
                      !batch.includes(n.actor!) &&
                      !givesWay(n.actor) &&
                      near(exit, n.position, WORKER_CLEARANCE),
                  )
                ) {
                  denied = true;
                  break;
                }
                const opposingWait = ordered.some(
                  (v) =>
                    v.direction !== a.direction &&
                    !v.local &&
                    !givesWay(v) &&
                    v.waitingSince !== null &&
                    passage.points.some((q) => near(v.position, q, 1.6)),
                );
                if (passage.served >= 2 && passage.lastDirection === a.direction && opposingWait) {
                  denied = true;
                  break;
                }
              }
              leases.push(passage);
            }
        }
        if (denied) return false;
        for (const proposal of proposals) {
          const a = proposal.actor;
          a.position = proposal.point;
          a.distance = proposal.distance;
          a.formation = proposal.formation;
          a.lateral = proposal.lateral;
          a.visible = proposal.visible;
          a.waitingSince = null;
          this.#waitOrder.delete(a.id);
          if (a.visible) add(a.position, a);
          if (a.distance >= length + (a.member ?? 0) * 0.5 - 0.001) a.done = true;
        }
        for (const lease of new Set(leases)) {
          if (!batch.some((a) => lease.owners.has(a.id))) {
            lease.served =
              lease.lastDirection !== actor.direction
                ? 1
                : lease.lastMission === actor.mission
                  ? lease.served
                  : lease.served + 1;
            lease.lastDirection = actor.direction;
            lease.lastMission = actor.mission;
          }
          for (const a of batch) lease.owners.add(a.id);
        }
        return true;
      };
      for (const a of batch) processed.add(a.id);
      if (attempt(batch.map((a) => propose(a)))) continue;
      // A rank is not a rigid body. Let its leader clear a turn while the
      // follower waits; a denied lateral convergence can keep its current lane.
      for (const a of [...batch].sort((a, b) => (a.member ?? 0) - (b.member ?? 0))) {
        const following =
          (a.member ?? 0) > 0 &&
          actors.some((v) => v.mission === a.mission && v.rank === a.rank && v.member === 0 && !v.done);
        const changingLane = a.visible && Math.abs((a.lateral ?? 0) - side(a, a.formation ?? 0)) > 0.00001;
        if (
          attempt([propose(a)]) ||
          (!following && attempt([propose(a, true)])) ||
          (changingLane && attempt([propose(a, false, true)]))
        )
          continue;
        a.waitingSince ??= now;
        this.#waitOrder.set(a.id, a.waitingSince);
        this.blocked++;
      }
    }
  }
}

import { buildingAccesses, type BuildingAccessState } from './building-access.js';
import { SPAWN_MAX_PEDESTRIAN_SLOPE } from './spawn-access.js';
import {
  blocksTravelFootprint,
  GARDEN_CROSSING_COST,
  ROAD_STEP_COST,
  type TravelCell,
  type TravelRoute,
} from './travel-paths.js';
import type { VillageState } from './villages.js';

/**
 * The automatic roads of a village, drawn by the browser from the state it already holds
 * (docs/SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md, decision 26): from the town hall door to every
 * building, garden plot, available stone and wood under way. Display only: no duration, refusal or
 * credit depends on them, and the server never computes them.
 *
 * One network grows from the hall. Each goal in turn (permanent ones first, nearest first) is joined
 * to what is already drawn by the cheapest cardinal path, following the network at SHARED_STEP_COST:
 * roads merge into common trunks instead of running side by side, as the former server network did.
 * The result is a tree: two routes share their cells from the hall to the point where they part.
 *
 * Deterministic: the same village gives the same routes whatever the order of its cells, features or
 * extractions, so every viewer sees the same roads. A goal the hall cannot reach has no route.
 */

/** What the routes depend on. `village.extractions` only for the wood under way. */
export type AutomaticRouteState = Pick<VillageState, 'world' | 'cells' | 'region'> &
  Partial<Pick<VillageState, 'roadCells'>> & {
    village: Pick<VillageState['village'], 'extractions'> &
      Partial<Pick<VillageState['village'], 'townHallBuildingId'>>;
  };
export interface AutomaticRouteStats {
  /** Networks drawn: one per real change of the village, none for a change of stocks. */
  networks: number;
  /** Cells taken from the search queues. */
  visited: number;
}

/** Following a road already drawn, against 1 for a new cell (the former network's factor). */
const SHARED_STEP_COST = 0.7;
/** Straight lines are preferred between equal lengths (the former network's factor). */
const TURN_COST = 0.05;
/** A standing grove: gone around when a few more cells are enough, crossed otherwise. The browser
 * does not hold the trunks the server walked between. */
const GROVE_COST = 4;
const EPSILON = 1e-9;
/** East, south, west, north: `(d + 2) & 3` is the way back. */
const DX = [1, 0, -1, 0] as const,
  DY = [0, 1, 0, -1] as const;

interface Goal {
  id: string;
  kind: TravelRoute['kind'];
  destination: TravelCell;
  /** Buildings and gardens, then stone, then wood: a mission never moves a permanent road. */
  rank: 0 | 1 | 2;
  /** `[cell the road reaches, cell it goes on into or -1]`, as region indices. */
  ends: Array<readonly [number, number]>;
}
/** The village reduced to what a route can depend on: equal problems have equal routes. Shared with
 * `village-walks.ts`, not with the applications. */
export interface Problem {
  world: string;
  originCellX: number;
  originCellY: number;
  width: number;
  height: number;
  /** Cost of entering each cell of the region, 0 when it is an obstacle. */
  cost: Float64Array;
  /** The garden a plot belongs to, named by its first cell; -1 elsewhere. */
  garden: Int32Array;
  road: Uint8Array;
  heights: readonly number[] | null;
  /** The hall door: `[cell in front, cell behind]`. */
  door: readonly [number, number];
  goals: Goal[];
}

const wrap = (value: number, size: number) => ((value % size) + size) % size;

export function problemOf(state: AutomaticRouteState): Problem | null {
  const { world, region, cells } = state,
    { originCellX, originCellY, width, height } = region,
    size = width * height;
  const hallId = state.village.townHallBuildingId,
    hall = cells.find((c) => c.building && (hallId ? c.building.id === hallId : c.building.type === 'town-hall'));
  if (!hall?.building) return null;
  const at = (cellX: number, cellY: number): number => {
    const x = wrap(cellX - originCellX, world.widthCells),
      y = wrap(cellY - originCellY, world.heightCells);
    return x < width && y < height ? y * width + x : -1;
  };
  const cost = new Float64Array(size),
    garden = new Int32Array(size).fill(-1),
    road = new Uint8Array(size);
  for (let i = 0; i < size; i++) cost[i] = region.terrainCodes[i] === 1 ? 1 : 0;
  for (const f of region.features) {
    const i = at(f.cellX, f.cellY);
    if (i < 0 || !cost[i]) continue;
    if (f.type === 'woodland') {
      if (f.deposit?.blocksCell !== false && !f.deposit?.cleared) cost[i] = GROVE_COST;
    } else if (f.deposit?.state !== 'depleted') cost[i] = 0;
  }
  for (const c of state.roadCells ?? []) {
    const i = at(c.cellX, c.cellY);
    if (i >= 0 && cost[i]) road[i] = cost[i] = 1;
  }
  const gardens = new Map<string, number>(),
    plots: Array<readonly [number, string]> = [],
    // Only what a door depends on, so that a goal costs one pass over its own cells.
    own = new Map<string, Array<BuildingAccessState['cells'][number]>>();
  for (const c of cells) {
    if (!c.footprint) continue;
    const id = c.footprint.buildingId,
      list = own.get(id);
    if (list) list.push(c);
    else own.set(id, [c]);
    const i = at(c.cellX, c.cellY);
    if (i < 0) continue;
    if (blocksTravelFootprint(c.footprint)) cost[i] = 0;
    else {
      cost[i] = GARDEN_CROSSING_COST;
      plots.push([i, id]);
      gardens.set(id, Math.min(gardens.get(id) ?? i, i));
    }
  }
  for (const [i, id] of plots) garden[i] = gardens.get(id)!;
  const doorsOf = (id: string, anchor: VillageState['cells'][number]): Goal['ends'] =>
    buildingAccesses({ world, cells: own.get(id) ?? [anchor] }, id).flatMap((access) => {
      const x = Math.round(access.outside.cellX),
        y = Math.round(access.outside.cellY),
        outside = at(x, y);
      return outside < 0 ? [] : [[outside, at(x - access.normal.x, y - access.normal.y)] as const];
    });
  const beside = (x: number, y: number): Goal['ends'] => {
    const cell = at(x, y);
    return DX.flatMap((dx, d) => {
      const side = at(x + dx, y + DY[d]!);
      return side < 0 ? [] : [[side, cell] as const];
    });
  };
  const goals: Goal[] = [];
  for (const c of cells) {
    const b = c.building;
    if (!b || b === hall.building) continue;
    const destination = { cellX: c.cellX, cellY: c.cellY };
    if (b.type !== 'garden') {
      goals.push({ id: b.id, kind: 'building', destination, rank: 0, ends: doorsOf(b.id, c) });
      continue;
    }
    // The plots of the state are the active ones: a garden under construction has none.
    const active = b.garden?.plots ?? [];
    goals.push({
      id: b.id,
      kind: 'building',
      destination,
      rank: 0,
      ends: active.length ? [[at(c.cellX, c.cellY), -1]] : beside(c.cellX, c.cellY),
    });
    for (const p of active)
      goals.push({
        id: `${b.id}:${p.cellX}:${p.cellY}`,
        kind: 'garden',
        destination: { cellX: p.cellX, cellY: p.cellY },
        rank: 0,
        ends: [[at(p.cellX, p.cellY), -1]],
      });
  }
  for (const f of region.features)
    if (f.type === 'stone_outcrop' && f.deposit?.state === 'available')
      goals.push({
        id: f.id,
        kind: 'stone',
        destination: { cellX: f.cellX, cellY: f.cellY },
        rank: 1,
        ends: beside(f.cellX, f.cellY),
      });
  const felled = new Set<string>();
  for (const e of state.village.extractions) {
    if (e.resourceCode !== 'wood' || felled.has(e.featureId)) continue;
    felled.add(e.featureId);
    goals.push({
      id: e.featureId,
      kind: 'wood',
      destination: { cellX: e.cellX, cellY: e.cellY },
      rank: 2,
      // A grove can be walked through: its own cell is the goal, that a road or the hall door may
      // already hold. From beside it only when no slope leads in.
      ends: [[at(e.cellX, e.cellY), -1], ...beside(e.cellX, e.cellY)],
    });
  }
  const door = doorsOf(hall.building.id, hall).find(([outside]) => cost[outside]! > 0);
  if (!door) return null;
  // Nearest first: the network is dense near the hall and later goals join it there.
  const distance = (goal: Goal) => {
    const end = goal.ends[0]?.[0] ?? -1;
    return end < 0
      ? Infinity
      : Math.abs((end % width) - (door[0] % width)) + Math.abs(Math.floor(end / width) - Math.floor(door[0] / width));
  };
  const near = new Map(goals.map((goal) => [goal, distance(goal)]));
  goals.sort(
    (a, b) =>
      a.rank - b.rank ||
      near.get(a)! - near.get(b)! ||
      (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return {
    world: `${world.id}/${world.widthCells}x${world.heightCells}`,
    originCellX,
    originCellY,
    width,
    height,
    cost,
    garden,
    road,
    heights: region.vertexHeights?.length === (width + 1) * (height + 1) ? region.vertexHeights : null,
    door,
    goals,
  };
}

/** The steps out of each cell, one bit per direction: towards a cell that is no obstacle, on a slope
 * a pedestrian climbs. The slope is the server's, on each half of the step, from the heights of the
 * cell corners the browser holds. Symmetrical between two free cells. */
export function openSteps(p: Problem): Uint8Array {
  const { width, height, cost, heights: h } = p,
    stride = width + 1,
    limit = SPAWN_MAX_PEDESTRIAN_SLOPE / 2 + 1e-6,
    open = new Uint8Array(width * height);
  const corner = (x: number, y: number) => h![y * stride + x]!;
  const centre = (x: number, y: number) =>
    (corner(x, y) + corner(x + 1, y) + corner(x, y + 1) + corner(x + 1, y + 1)) / 4;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const cell = y * width + x;
      if (!cost[cell]) continue;
      // Each pair of neighbours once: east and south, then the way back.
      if (x + 1 < width && cost[cell + 1]) {
        const side = h ? (corner(x + 1, y) + corner(x + 1, y + 1)) / 2 : 0;
        if (!h || (Math.abs(side - centre(x, y)) <= limit && Math.abs(centre(x + 1, y) - side) <= limit)) {
          open[cell]! |= 1;
          open[cell + 1]! |= 4;
        }
      }
      if (y + 1 < height && cost[cell + width]) {
        const side = h ? (corner(x, y + 1) + corner(x + 1, y + 1)) / 2 : 0;
        if (!h || (Math.abs(side - centre(x, y)) <= limit && Math.abs(centre(x, y + 1) - side) <= limit)) {
          open[cell]! |= 2;
          open[cell + width]! |= 8;
        }
      }
    }
  return open;
}

/** Binary heap on two parallel arrays: lowest score first, then lowest node, so ties are stable. */
export class NodeQueue {
  readonly #nodes: number[] = [];
  readonly #scores: number[] = [];
  get length() {
    return this.#nodes.length;
  }
  get score() {
    return this.#scores[0]!;
  }
  clear() {
    this.#nodes.length = this.#scores.length = 0;
  }
  push(node: number, score: number) {
    const nodes = this.#nodes,
      scores = this.#scores;
    let i = nodes.length;
    nodes.push(node);
    scores.push(score);
    while (i) {
      const parent = (i - 1) >> 1;
      if (scores[parent]! < score || (scores[parent] === score && nodes[parent]! <= node)) break;
      nodes[i] = nodes[parent]!;
      scores[i] = scores[parent]!;
      i = parent;
    }
    nodes[i] = node;
    scores[i] = score;
  }
  pop(): number {
    const nodes = this.#nodes,
      scores = this.#scores,
      top = nodes[0]!,
      node = nodes.pop()!,
      score = scores.pop()!,
      length = nodes.length;
    if (!length) return top;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= length) break;
      if (
        child + 1 < length &&
        (scores[child + 1]! < scores[child]! ||
          (scores[child + 1] === scores[child] && nodes[child + 1]! < nodes[child]!))
      )
        child++;
      if (scores[child]! > score || (scores[child] === score && nodes[child]! >= node)) break;
      nodes[i] = nodes[child]!;
      scores[i] = scores[child]!;
      i = child;
    }
    nodes[i] = node;
    scores[i] = score;
    return top;
  }
}

function draw(p: Problem, world: VillageState['world'], stats?: AutomaticRouteStats): TravelRoute[] {
  if (stats) stats.networks++;
  const { width, height, cost, garden, road } = p,
    size = width * height,
    open = openSteps(p),
    offset = [1, width, -1, -width] as const,
    [door, behind] = p.door,
    queue = new NodeQueue();
  // The cost of walking from every cell to the hall (the cells entered, the door's included), once.
  // It says what the hall reaches (a goal behind water or a moat costs nothing below), and guides each
  // search: the way that remains never costs less than its shared price.
  const away = new Float64Array(size).fill(Infinity);
  away[door] = 0;
  queue.push(door, 0);
  while (queue.length) {
    const score = queue.score,
      cell = queue.pop();
    if (score > away[cell]!) continue;
    for (let d = 0; d < 4; d++) {
      if (!(open[cell]! & (1 << d))) continue;
      const to = cell + offset[d]!,
        total = score + cost[cell]!;
      if (total >= away[to]!) continue;
      away[to] = total;
      queue.push(to, total);
    }
  }
  // The network: the cost of following it to the hall and the next cell towards it. That cost only
  // decreases, and always strictly towards the hall: the network stays a tree.
  const length = new Float64Array(size).fill(Infinity),
    next = new Int32Array(size).fill(-1);
  length[door] = 0;
  // One entry per cell: the best way to it from the goal of the current run, and its last direction.
  const spent = new Float64Array(size),
    previous = new Int32Array(size),
    arrived = new Int8Array(size),
    bound = new Float64Array(size),
    seen = new Uint32Array(size),
    doorX = door % width,
    doorY = Math.floor(door / width);
  const joined: Array<readonly [Goal, number, number]> = [];
  p.goals.forEach((goal, index) => {
    const run = index + 1,
      wood = goal.kind === 'wood';
    let ends = goal.ends.filter(([end]) => end >= 0 && away[end]! < Infinity);
    if (!ends.length) return;
    if (wood && ends[0]![1] < 0) ends = [ends[0]!];
    const own = goal.kind === 'garden' || ends[0]![1] < 0 ? garden[ends[0]![0]]! : -1;
    let joint = -1,
      best = Infinity;
    const visit = (cell: number, value: number, from: number, direction: number) => {
      seen[cell] = run;
      spent[cell] = value;
      previous[cell] = from;
      arrived[cell] = direction;
      const mine = own >= 0 && garden[cell] === own;
      // A plot in the network is joined by its own garden only: a road never goes through another one
      // because a harvest path enters it.
      if (length[cell]! < Infinity && (mine || garden[cell]! < 0)) {
        const total = value + SHARED_STEP_COST * length[cell]!;
        if (total < best - EPSILON) {
          best = total;
          joint = cell;
        }
      }
      // Inside its own garden a search pays 1 where the way from the hall paid the crossing price:
      // only the straight distance is certain there.
      const left = mine ? Math.abs((cell % width) - doorX) + Math.abs(Math.floor(cell / width) - doorY) : away[cell]!;
      queue.push(cell, value + SHARED_STEP_COST * left);
      bound[cell] = value + SHARED_STEP_COST * left;
    };
    queue.clear();
    for (const [end] of ends) if (seen[end] !== run) visit(end, 0, -1, -1);
    while (queue.length && queue.score < best - EPSILON) {
      const score = queue.score,
        cell = queue.pop();
      // An older entry of a cell reached at a lower cost since.
      if (score > bound[cell]!) continue;
      if (stats) stats.visited++;
      // Wood stops at the first road it can join: beyond, it would only double it.
      if (wood && length[cell]! < Infinity && garden[cell]! < 0) continue;
      const value = spent[cell]!,
        direction = arrived[cell]!;
      for (let d = 0; d < 4; d++) {
        if (!(open[cell]! & (1 << d))) continue;
        const to = cell + offset[d]!,
          step = own >= 0 && garden[to] === own ? 1 : road[to] && road[cell] ? ROAD_STEP_COST : cost[to]!,
          total = value + step + (direction >= 0 && d !== direction ? TURN_COST : 0);
        if (seen[to] !== run || total < spent[to]! - EPSILON) visit(to, total, cell, d);
      }
    }
    if (joint < 0) return;
    // From the network to the goal: every cell now knows its way to the hall. Wood crossing a plot
    // that has one already keeps it: no permanent road moves.
    let cell = joint;
    for (let to = previous[joint]!; to >= 0; to = previous[to]!) {
      const total = length[cell]! + (own >= 0 && garden[cell] === own ? 1 : cost[cell]!);
      if (total < length[to]! - EPSILON && !(wood && length[to]! < Infinity)) {
        length[to] = total;
        next[to] = cell;
      }
      cell = to;
    }
    joined.push([goal, cell, ends.find(([end]) => end === cell)![1]]);
  });
  const cellOf = (i: number): TravelCell => ({
    cellX: wrap(p.originCellX + (i % width), world.widthCells),
    cellY: wrap(p.originCellY + Math.floor(i / width), world.heightCells),
  });
  // Read once the network is complete: every route follows the same tree.
  return joined
    .map(([goal, end, into]): TravelRoute => {
      const cells = into >= 0 ? [into] : [];
      for (let i = end; i >= 0; i = next[i]!) cells.push(i);
      if (behind >= 0) cells.push(behind);
      return {
        id: goal.id,
        kind: goal.kind,
        destination: goal.destination,
        cells: cells.reverse().map(cellOf),
      };
    })
    .sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const sameValues = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
export function sameProblem(a: Problem, b: Problem): boolean {
  return (
    a.world === b.world &&
    a.originCellX === b.originCellX &&
    a.originCellY === b.originCellY &&
    a.width === b.width &&
    a.height === b.height &&
    a.door[0] === b.door[0] &&
    a.door[1] === b.door[1] &&
    sameValues(a.cost, b.cost) &&
    sameValues(a.garden, b.garden) &&
    sameValues(a.road, b.road) &&
    (a.heights === b.heights || (!!a.heights && !!b.heights && sameValues(a.heights, b.heights))) &&
    a.goals.length === b.goals.length &&
    a.goals.every((goal, i) => {
      const other = b.goals[i]!;
      return (
        goal.id === other.id &&
        goal.kind === other.kind &&
        goal.destination.cellX === other.destination.cellX &&
        goal.destination.cellY === other.destination.cellY &&
        goal.ends.length === other.ends.length &&
        goal.ends.every((end, j) => end[0] === other.ends[j]![0] && end[1] === other.ends[j]![1])
      );
    })
  );
}
/** The cheap test of every publication, whose cells are new objects each time: the same ground, and
 * the same buildings, plots, roads and felled groves at the same places. */
export function sameLayout(a: AutomaticRouteState, b: AutomaticRouteState): boolean {
  const roadsA = a.roadCells ?? [],
    roadsB = b.roadCells ?? [];
  if (
    a.world.id !== b.world.id ||
    a.region !== b.region ||
    a.village.townHallBuildingId !== b.village.townHallBuildingId ||
    a.cells.length !== b.cells.length ||
    roadsA.length !== roadsB.length
  )
    return false;
  const sameCell = (x: TravelCell, y: TravelCell) => x.cellX === y.cellX && x.cellY === y.cellY;
  if (!roadsA.every((road, i) => sameCell(road, roadsB[i]!))) return false;
  if (a.village.extractions !== b.village.extractions) {
    const woodA = a.village.extractions.filter((e) => e.resourceCode === 'wood'),
      woodB = b.village.extractions.filter((e) => e.resourceCode === 'wood');
    if (woodA.length !== woodB.length || !woodA.every((e, i) => e.featureId === woodB[i]!.featureId)) return false;
  }
  return a.cells.every((x, i) => {
    const y = b.cells[i]!;
    if (x === y) return true;
    if (!sameCell(x, y) || !x.building !== !y.building || !x.footprint !== !y.footprint) return false;
    if (
      x.footprint &&
      x.footprint !== y.footprint &&
      (x.footprint.buildingId !== y.footprint!.buildingId || x.footprint.state !== y.footprint!.state)
    )
      return false;
    if (!x.building || x.building === y.building) return true;
    const plotsA = x.building.garden?.plots ?? [],
      plotsB = y.building!.garden?.plots ?? [];
    return (
      x.building.id === y.building!.id &&
      x.building.type === y.building!.type &&
      // Its doors: the same objects as long as the synchronized row is the same.
      x.building.quarterTurns === y.building!.quarterTurns &&
      x.building.visualLayout === y.building!.visualLayout &&
      x.building.accesses === y.building!.accesses &&
      plotsA.length === plotsB.length &&
      plotsA.every((plot, j) => sameCell(plot, plotsB[j]!))
    );
  });
}
const NO_ROUTES: TravelRoute[] = [];

/**
 * The automatic routes of one followed village. Called on every published state: the same array is
 * returned, by identity, until something a road depends on changes (a building, a plot, a deposit
 * that appears or runs out, the ground, a road cell, a wood target). A change of stocks, workers or
 * clocks draws nothing.
 */
export function automaticRouteDrawer(stats?: AutomaticRouteStats): (state: AutomaticRouteState) => TravelRoute[] {
  let last: { state: AutomaticRouteState; problem: Problem | null; routes: TravelRoute[] } | null = null;
  return (state) => {
    if (last && sameLayout(last.state, state)) return last.routes;
    const problem = problemOf(state);
    const routes = !problem
      ? NO_ROUTES
      : last?.problem && sameProblem(last.problem, problem)
        ? last.routes
        : draw(problem, state.world, stats);
    last = { state, problem, routes };
    return routes;
  };
}

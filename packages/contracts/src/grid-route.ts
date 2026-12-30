import { NodeQueue } from './automatic-routes.js';
import { MESH_DIRECTIONS } from './chunk-navigation-mesh.js';
import { ROUTE_POLICY_VERSION, type RouteEndpoint, type RouteQuery, type RouteResult } from './route-planner.js';
import { canWalkSpawnSegment, type SpawnAccessField, type SpawnAccessSample } from './spawn-access.js';
import { spawnDelta } from './spawn-map.js';
import { GARDEN_CROSSING_COST, segmentCost, type RoadLookup, type TravelCell } from './travel-paths.js';

/**
 * Journeys between villages (docs/SPEC-TRAJETS-ENTRE-VILLAGES-2026-12-25.md): the ground is
 * certified once per cell, then a journey is searched in memory, from cell centre to cell centre
 * in 8 directions. Version of the rules of this search, part of the namespace of kept routes.
 */
export const GRID_ROUTE_VERSION = 'grid-1';

const wrap = (value: number, size: number) => ((value % size) + size) % size;

/** Bit of a cell whose passages are known. */
export const GROUND_CERTIFIED = 16;
/**
 * Passages of the bare ground (water, slopes, rocks, trunks; never a building, a plot or a road)
 * between the centres of neighbouring cells. One byte per cell: bits 0 to 3 are its passages
 * towards east, south-east, south and south-west (`MESH_DIRECTIONS`), the four others belong to its
 * neighbours; bit 4 says they are known. An unknown cell is certified on its first use.
 */
export class GroundGrid {
  /** Cells certified by the physical test through this grid. */
  checks = 0;
  constructor(
    private readonly field: SpawnAccessField,
    readonly cells: Uint8Array = new Uint8Array(field.width * field.height),
  ) {
    if (cells.length !== field.width * field.height) throw Error('Invalid ground grid size');
  }
  passages(cell: number): number {
    const known = this.cells[cell]!;
    if (known & GROUND_CERTIFIED) return known;
    const x = cell % this.field.width,
      y = (cell - x) / this.field.width;
    let value = GROUND_CERTIFIED;
    for (let direction = 0; direction < 4; direction++) {
      const [dx, dy] = MESH_DIRECTIONS[direction]!;
      if (canWalkSpawnSegment(this.field, { x, y }, { x: x + dx, y: y + dy })) value |= 1 << direction;
    }
    this.checks++;
    return (this.cells[cell] = value);
  }
}

/** What stands on a cell at the time of the calculation (bits). */
export const RouteCell = {
  /** Building, worksite or plot being laid out: nobody enters. */
  closed: 1,
  /** Active garden: crossed as a last resort, at GARDEN_CROSSING_COST (decision 30). */
  garden: 2,
  /** Holds a pixel of a player's road: its steps are priced by segmentCost. */
  road: 4,
  /** Within reach of a road accessory: its steps are checked against it. */
  accessory: 8,
} as const;

export interface GridRouteField extends SpawnAccessField {
  worldId: string;
  contextId: string;
  traversalConstraintsId: string;
  ground: GroundGrid;
  /** RouteCell bits of every cell. */
  cells: Uint8Array;
  accesses: ReadonlyArray<{ id: string; path: TravelCell[] }>;
  /** Certifies the doorway of a building, with the exemption of that building only. */
  connector: (access: { id: string; path: TravelCell[] }) => boolean;
  roads?: RoadLookup | undefined;
  /** No road accessory stands on the straight step between two cell centres. */
  clear: (a: TravelCell, b: TravelCell) => boolean;
  /** Lower bound of the price of one unit of length: ROAD_STEP_COST as soon as there is a road. */
  minimumCost: number;
  /** Historical worlds only: a target is reached even when its cell is occupied. */
  occupiedGoals?: boolean;
}

/** Radius, in cells, of the fine connection of a doorway or a target to the cell centres. */
const REACH = 3;
/** Connection of an end of the journey to a cell centre, from that end. */
type Link = { path: TravelCell[]; cost: number };
/** `inside`: the part of the journey within the doorway, before `point`. */
type End = { inside: TravelCell[]; point: TravelCell; cost: number; links: Map<number, Link> };

/**
 * Fastest journey from one of `starts` to one of `goals`, roads included, gardens at their dissuasive
 * price. `found` paths are certified; `unreachable` means that no journey exists from cell to cell
 * (a passage finer than a cell is only seen within REACH of the ends); `budget-exceeded` is a
 * technical stop. Same input, same path.
 */
export function planGridRoute(
  field: GridRouteField,
  q: RouteQuery,
  now: () => number = () => performance.now(),
): RouteResult {
  if (
    q.worldId !== field.worldId ||
    q.contextId !== field.contextId ||
    q.traversalConstraintsId !== field.traversalConstraintsId ||
    q.policyVersion !== ROUTE_POLICY_VERSION ||
    q.movementProfileId !== 'pedestrian-v1' ||
    !q.starts.length ||
    !q.goals.length
  )
    return { kind: 'context-unavailable', visited: 0 };
  const began = now(),
    { width, height, cells, ground } = field,
    size = width * height,
    world = { widthCells: width, heightCells: height };
  const cellOf = (x: number, y: number) => wrap(Math.floor(y + 0.5), height) * width + wrap(Math.floor(x + 0.5), width);
  const centre = (cell: number): TravelCell => ({ cellX: cell % width, cellY: Math.floor(cell / width) });
  const is = (cell: number, bit: number) => (cells[cell]! & bit) !== 0;
  const gardenFactor = (x: number, y: number) => (is(cellOf(x, y), RouteCell.garden) ? GARDEN_CROSSING_COST : 1);
  const price = (a: TravelCell, b: TravelCell) => segmentCost(a, b, world, field.roads, gardenFactor);
  const walk = (a: TravelCell, b: TravelCell) =>
    canWalkSpawnSegment(field, { x: a.cellX, y: a.cellY }, { x: b.cellX, y: b.cellY });

  /** The eight neighbours of a cell, in the order of MESH_DIRECTIONS (one buffer, refilled). */
  const around = new Int32Array(8);
  const surround = (cell: number) => {
    const x = cell % width,
      row = cell - x,
      east = x + 1 < width ? x + 1 : 0,
      west = x ? x - 1 : width - 1,
      south = row + width < size ? row + width : 0,
      north = row ? row - width : size - width;
    around[0] = row + east;
    around[1] = south + east;
    around[2] = south + x;
    around[3] = south + west;
    around[4] = row + west;
    around[5] = north + west;
    around[6] = north + x;
    around[7] = north + east;
  };
  /** Price of the step from a surrounded cell to its neighbour, Infinity when it is refused. */
  const step = (from: number, direction: number): number => {
    const to = around[direction]!,
      diagonal = (direction & 1) === 1;
    let marks = cells[from]! | cells[to]!;
    // Never between two corners, nor against one: both sides of a diagonal must be free.
    if (diagonal)
      marks |= (cells[around[(direction + 7) & 7]!]! | cells[around[(direction + 1) & 7]!]!) & ~RouteCell.garden;
    if (marks & RouteCell.closed) return Infinity;
    const passages = direction < 4 ? ground.passages(from) >> direction : ground.passages(to) >> (direction - 4);
    if (!(passages & 1)) return Infinity;
    const length = diagonal ? Math.SQRT2 : 1;
    if (!marks) return length;
    if (marks & RouteCell.accessory && !field.clear(centre(from), centre(to))) return Infinity;
    const paved = marks & RouteCell.road ? segmentCost(centre(from), centre(to), world, field.roads) : length;
    const factor = (cell: number) => (is(cell, RouteCell.garden) ? GARDEN_CROSSING_COST : 1);
    return marks & RouteCell.garden ? (paved * (factor(from) + factor(to))) / 2 : paved;
  };

  /** Every cell centre within REACH of an end, by straight lines first, then finely if some are cut off. */
  const attach = (point: TravelCell): Map<number, Link> => {
    const links = new Map<number, Link>(),
      cx = Math.floor(point.cellX + 0.5),
      cy = Math.floor(point.cellY + 0.5),
      own = cellOf(cx, cy);
    if (Number.isInteger(point.cellX) && Number.isInteger(point.cellY) && !is(own, RouteCell.closed))
      links.set(own, { path: [point], cost: 0 });
    else
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const cell = cellOf(cx + dx, cy + dy);
          if (!is(cell, RouteCell.closed) && walk(point, centre(cell)))
            links.set(cell, { path: [point, centre(cell)], cost: price(point, centre(cell)) });
        }
    // Cells of the box that no building separates from the end: a yard closed on all sides is out of reach.
    const box = new Set<number>();
    for (let dy = -REACH; dy <= REACH; dy++) for (let dx = -REACH; dx <= REACH; dx++) box.add(cellOf(cx + dx, cy + dy));
    const missing = new Set([own]);
    for (const cell of missing) {
      surround(cell);
      for (let direction = 0; direction < 8; direction += 2) {
        const to = around[direction]!;
        if (box.has(to) && !is(to, RouteCell.closed)) missing.add(to);
      }
    }
    for (const cell of missing)
      if (links.has(cell) || is(cell, RouteCell.closed) || !walk(centre(cell), centre(cell))) missing.delete(cell);
    const reached = [...links.keys()];
    for (const cell of reached) {
      if (!missing.size) break;
      surround(cell);
      for (let direction = 0; direction < 8; direction++) {
        const to = around[direction]!;
        if (missing.has(to) && step(cell, direction) < Infinity) {
          missing.delete(to);
          reached.push(to);
        }
      }
    }
    if (missing.size) refine(point, cx, cy, missing, links);
    return links;
  };

  /** The centres that only a passage finer than a cell reaches: eighth-cell steps, inside the box. */
  const refine = (point: TravelCell, cx: number, cy: number, missing: Set<number>, links: Map<number, Link>) => {
    const half = REACH * 8,
      side = half * 2 + 1,
      cost = new Float64Array(side * side).fill(Infinity),
      parent = new Int32Array(side * side).fill(-1),
      queue = new NodeQueue();
    // Neighbouring steps read the same points, all on a sixteenth of a cell: each is sampled once.
    const seen = new Map<number, SpawnAccessSample>();
    const sampled: SpawnAccessField = {
      width,
      height,
      sample(x, y) {
        const key = y * 16 * width * 16 + x * 16;
        let value = seen.get(key);
        if (!value) seen.set(key, (value = field.sample(x, y)));
        return value;
      },
    };
    const at = (node: number): TravelCell => ({
      cellX: wrap(cx + ((node % side) - half) / 8, width),
      cellY: wrap(cy + (Math.floor(node / side) - half) / 8, height),
    });
    const reach = (node: number, from: TravelCell, base: number, previous: number) => {
      const to = at(node),
        total = base + price(from, to);
      if (total >= cost[node]!) return;
      if (!canWalkSpawnSegment(sampled, { x: from.cellX, y: from.cellY }, { x: to.cellX, y: to.cellY })) return;
      cost[node] = total;
      parent[node] = previous;
      queue.push(node, total);
    };
    const ox = (point.cellX - cx) * 8 + half,
      oy = (point.cellY - cy) * 8 + half;
    for (const y of new Set([Math.floor(oy), Math.ceil(oy)]))
      for (const x of new Set([Math.floor(ox), Math.ceil(ox)])) reach(y * side + x, point, 0, -1);
    const settled = new Uint8Array(side * side);
    while (queue.length && missing.size) {
      const node = queue.pop();
      if (settled[node]) continue;
      settled[node] = 1;
      const x = node % side,
        y = (node - x) / side,
        here = at(node);
      if ((x - half) % 8 === 0 && (y - half) % 8 === 0) {
        const cell = cellOf(here.cellX, here.cellY);
        if (missing.delete(cell)) {
          const path: TravelCell[] = [];
          for (let n = node; n >= 0; n = parent[n]!) path.push(at(n));
          links.set(cell, { path: [point, ...path.reverse()], cost: cost[node]! });
        }
      }
      if (x + 1 < side) reach(node + 1, here, cost[node]!, node);
      if (y + 1 < side) reach(node + side, here, cost[node]!, node);
      if (x > 0) reach(node - 1, here, cost[node]!, node);
      if (y > 0) reach(node - side, here, cost[node]!, node);
    }
  };

  const resolve = (end: RouteEndpoint, goal: boolean): End | null => {
    if (end.kind === 'access') {
      const access = field.accesses.find((a) => a.id === end.accessId);
      if (!access?.path.length || !field.connector(access)) return null;
      let cost = 0;
      for (let i = 1; i < access.path.length; i++) cost += price(access.path[i - 1]!, access.path[i]!);
      const point = access.path.at(-1)!;
      return { inside: access.path.slice(0, -1), point, cost, links: attach(point) };
    }
    const point = { cellX: end.cellX, cellY: end.cellY };
    if (!(point.cellX >= 0 && point.cellY >= 0 && point.cellX < width && point.cellY < height)) return null;
    if (goal && !field.occupiedGoals && is(cellOf(point.cellX, point.cellY), RouteCell.garden)) return null;
    return walk(point, point) ? { inside: [], point, cost: 0, links: attach(point) } : null;
  };
  const starts = q.starts.flatMap((e) => resolve(e, false) ?? []),
    goals = q.goals.flatMap((e) => resolve(e, true) ?? []);
  if (!starts.length || !goals.length)
    return { kind: 'unreachable', reason: 'endpoints', visited: 0, missing: starts.length ? 'goals' : 'starts' };

  // Admissible bound: the octile distance to a goal, less what its fine connection may spare.
  const octile = (cell: number, to: TravelCell) => {
    const dx = Math.abs(spawnDelta(cell % width, to.cellX, width)),
      dy = Math.abs(spawnDelta(Math.floor(cell / width), to.cellY, height));
    return field.minimumCost * (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy));
  };
  const spared = goals.map((goal) =>
    [...goal.links].reduce((most, [cell, link]) => Math.max(most, octile(cell, goal.point) - link.cost), 0),
  );
  const bound = (cell: number) => {
    let least = Infinity;
    for (let i = 0; i < goals.length; i++)
      least = Math.min(least, Math.max(0, octile(cell, goals[i]!.point) - spared[i]!) + goals[i]!.cost);
    return least;
  };

  const cost = new Float64Array(size).fill(Infinity),
    parent = new Int32Array(size).fill(-1),
    origin = new Map<number, End>(),
    settled = new Uint8Array(size),
    queue = new NodeQueue();
  for (const start of starts)
    for (const [cell, link] of start.links) {
      const total = start.cost + link.cost;
      if (total >= cost[cell]!) continue;
      cost[cell] = total;
      origin.set(cell, start);
      queue.push(cell, total + bound(cell));
    }
  /** Virtual node: the best arrival so far. It leaves the queue once nothing can beat it. */
  const arrival = size;
  let best: { cell: number; goal: End; cost: number } | undefined,
    visited = 0;
  while (queue.length) {
    const cell = queue.pop();
    if (cell === arrival) break;
    if (settled[cell]) continue;
    if (visited >= q.limits.maxNodes || (visited % 256 === 0 && now() - began >= q.limits.maxDurationMs))
      return { kind: 'budget-exceeded', visited };
    settled[cell] = 1;
    visited++;
    for (const goal of goals) {
      const link = goal.links.get(cell);
      if (!link) continue;
      const total = cost[cell]! + link.cost + goal.cost;
      if (total >= (best?.cost ?? Infinity)) continue;
      best = { cell, goal, cost: total };
      queue.push(arrival, total);
    }
    surround(cell);
    for (let direction = 0; direction < 8; direction++) {
      const to = around[direction]!;
      if (settled[to]) continue;
      const total = cost[cell]! + step(cell, direction);
      if (total >= cost[to]!) continue;
      cost[to] = total;
      parent[to] = cell;
      queue.push(to, total + bound(to));
    }
  }
  if (!best) return { kind: 'unreachable', reason: 'no-path', visited };

  const middle: number[] = [];
  for (let cell = best.cell; cell >= 0; cell = parent[cell]!) middle.push(cell);
  middle.reverse();
  const start = origin.get(middle[0]!)!;
  /** Drops the aligned points of a fine connection, then the corners a straight line can spare. */
  const straighten = ({ path }: Link) => {
    const corners = path.filter((p, i) => {
      const a = path[i - 1],
        b = path[i + 1];
      if (!a || !b) return true;
      const cross =
        spawnDelta(p.cellX, a.cellX, width) * spawnDelta(b.cellY, p.cellY, height) -
        spawnDelta(p.cellY, a.cellY, height) * spawnDelta(b.cellX, p.cellX, width);
      return Math.abs(cross) > 1e-9;
    });
    const result = [corners[0]!];
    for (let i = 0; i < corners.length - 1; ) {
      let j = corners.length - 1;
      for (; j > i + 1; j--) {
        let along = 0;
        for (let k = i + 1; k <= j; k++) along += price(corners[k - 1]!, corners[k]!);
        if (price(corners[i]!, corners[j]!) <= along && walk(corners[i]!, corners[j]!)) break;
      }
      result.push(corners[j]!);
      i = j;
    }
    return result;
  };
  const path = [
    ...start.inside,
    ...straighten(start.links.get(middle[0]!)!),
    ...middle.map(centre),
    ...straighten(best.goal.links.get(best.cell)!).reverse(),
    ...best.goal.inside.slice().reverse(),
  ].filter((p, i, all) => !i || p.cellX !== all[i - 1]!.cellX || p.cellY !== all[i - 1]!.cellY);
  if (path.length > 8192) return { kind: 'budget-exceeded', visited };
  let length = 0;
  for (let i = 1; i < path.length; i++)
    length = segmentCost(path[i - 1]!, path[i]!, world, undefined, undefined, length);
  return {
    kind: 'found',
    contextId: q.contextId,
    policyVersion: q.policyVersion,
    movementProfileId: q.movementProfileId,
    traversalConstraintsId: q.traversalConstraintsId,
    path,
    length,
    cost: best.cost,
    visited,
  };
}

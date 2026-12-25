import {
  NodeQueue,
  openSteps,
  problemOf,
  sameLayout,
  sameProblem,
  type AutomaticRouteState,
  type Problem,
} from './automatic-routes.js';
import { buildingAccesses } from './building-access.js';
import { wrappedDistance } from './infrastructure.js';
import { GARDEN_CROSSING_COST, ROAD_STEP_COST, type TravelCell, type TravelRoute } from './travel-paths.js';
import type { VillageState } from './villages.js';

/**
 * The ways the inhabitants of a village walk, drawn by the browser from the state it already holds
 * (docs/SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md §4.3). Display only: how long a trip lasts comes from
 * the server (`villageTripMs`), and no refusal depends on a way.
 *
 * One search from the town hall door gives, in eight directions, the way of every cell of the region
 * to the hall, along the roads laid by the player and the automatic ones where they help. It is done
 * once per change of the village, when a team first leaves. Reading a way is then a walk along that
 * tree: from the hall to a target, or from a house up to where the two ways meet and down again.
 *
 * Deterministic: every viewer of the same village sees the same ways.
 */
export type VillageWalkState = AutomaticRouteState & {
  travelRoutes: readonly TravelRoute[];
  village: { anchorCellX: number; anchorCellY: number };
};
export interface VillageWalk {
  cells: TravelCell[];
  /** Cells walked, √2 for a diagonal step. */
  length: number;
  /** The last step is not walked (water, a moat): the way stops on the near side and starts again on the target. */
  gap: boolean;
}
export interface VillageWalks {
  /** From behind the hall door to a place of work. */
  fromHall(target: TravelCell): VillageWalk;
  /** From behind a house door to a place of work; null when the hall cannot reach the house. */
  fromHome(buildingId: string, target: TravelCell): VillageWalk | null;
  /** Between two plots of a tour: straight on when they touch, else a short search, else straight on. */
  between(from: TravelCell, to: TravelCell): VillageWalk;
}
export interface VillageWalkStats {
  /** Searches from the hall: one per change of the village at most, none while nobody leaves. */
  trees: number;
  /** Ways read. */
  reads: number;
}

/** Cells around two plots where a way between them is searched. */
const LOCAL_MARGIN = 4;
const EPSILON = 1e-9;
/** East, south, west, north, then the diagonals; `[first, second]` cardinal steps of a diagonal. */
const DX = [1, 0, -1, 0, 1, -1, -1, 1] as const,
  DY = [0, 1, 0, -1, 1, 1, -1, -1] as const,
  SIDES = [
    [0, 1],
    [2, 1],
    [2, 3],
    [0, 3],
  ] as const;

const wrap = (value: number, size: number) => ((value % size) + size) % size;
const octile = (dx: number, dy: number) => Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);

/** The same way walked back, or any list of cells: its length on the torus. */
function lengthOf(cells: readonly TravelCell[], world: VillageState['world']): number {
  let length = 0;
  for (let i = 1; i < cells.length; i++)
    length += octile(
      Math.abs(wrappedDistance(cells[i]!.cellX, cells[i - 1]!.cellX, world.widthCells)),
      Math.abs(wrappedDistance(cells[i]!.cellY, cells[i - 1]!.cellY, world.heightCells)),
    );
  return length;
}

/** Straight lines, when the village has no hall to walk from. */
function straightWalks(state: VillageWalkState): VillageWalks {
  const { world, village } = state,
    straight = (from: TravelCell, to: TravelCell): VillageWalk => {
      const cells = [from, to].map(({ cellX, cellY }) => ({ cellX, cellY }));
      return { cells, length: lengthOf(cells, world), gap: false };
    };
  return {
    fromHall: (target) => straight({ cellX: village.anchorCellX, cellY: village.anchorCellY }, target),
    fromHome: () => null,
    between: straight,
  };
}

function walksOf(p: Problem, state: VillageWalkState, stats?: VillageWalkStats): VillageWalks {
  const { width, height, cost, garden } = p,
    { world } = state,
    size = width * height,
    [door, behind] = p.door;
  const at = (cell: TravelCell): number => {
    const x = wrap(cell.cellX - p.originCellX, world.widthCells),
      y = wrap(cell.cellY - p.originCellY, world.heightCells);
    return x < width && y < height ? y * width + x : -1;
  };
  const cellOf = (i: number): TravelCell => ({
    cellX: wrap(p.originCellX + (i % width), world.widthCells),
    cellY: wrap(p.originCellY + Math.floor(i / width), world.heightCells),
  });
  const offset = DX.map((dx, d) => DY[d]! * width + dx);
  /** The steps out of each cell, one bit per direction. A diagonal never cuts a corner: both ways
   * around it are open. */
  let moves: Uint8Array | null = null;
  const steps = () => {
    if (moves) return moves;
    const open = openSteps(p);
    moves = Uint8Array.from(open);
    for (let cell = 0; cell < size; cell++)
      for (let d = 4; d < 8; d++) {
        const [a, b] = SIDES[d - 4]!,
          bits = (1 << a) | (1 << b);
        if ((open[cell]! & bits) === bits && open[cell + offset[a]!]! & (1 << b) && open[cell + offset[b]!]! & (1 << a))
          moves[cell]! |= 1 << d;
      }
    return moves;
  };

  /** Next cell towards the hall, -1 at the door and where the hall does not lead. */
  let tree: { away: Float64Array; next: Int32Array } | null = null;
  const grow = () => {
    if (tree) return tree;
    if (stats) stats.trees++;
    const roads = Uint8Array.from(p.road);
    for (const route of state.travelRoutes)
      for (const cell of route.cells) {
        const i = at(cell);
        if (i >= 0 && cost[i] && garden[i]! < 0) roads[i] = 1;
      }
    const open = steps(),
      away = new Float64Array(size).fill(Infinity),
      next = new Int32Array(size).fill(-1),
      direction = new Int8Array(size).fill(-1),
      turns = new Uint16Array(size),
      queue = new NodeQueue();
    away[door] = 0;
    queue.push(door, 0);
    while (queue.length) {
      const score = queue.score,
        cell = queue.pop(),
        bits = open[cell]!;
      if (score > away[cell]!) continue;
      for (let d = 0; d < 8; d++) {
        if (!(bits & (1 << d))) continue;
        const to = cell + offset[d]!;
        let step: number;
        if (d < 4) step = roads[cell] && roads[to] ? ROAD_STEP_COST : cost[to]!;
        else {
          const [a, b] = SIDES[d - 4]!,
            sideA = cell + offset[a]!,
            sideB = cell + offset[b]!;
          // Along a diagonal road or across a wide one; the bend of a road is walked, not cut.
          step =
            Math.SQRT2 *
            (roads[cell] && roads[to] && roads[sideA] === roads[sideB]
              ? ROAD_STEP_COST
              : Math.max(cost[to]!, cost[sideA]!, cost[sideB]!));
        }
        const total = score + step,
          bends = turns[cell]! + (direction[cell]! >= 0 && direction[cell] !== d ? 1 : 0);
        // Between equal ways, the one with fewer turns.
        if (total > away[to]! + EPSILON || (total > away[to]! - EPSILON && bends >= turns[to]!)) continue;
        const better = total < away[to]! - EPSILON;
        away[to] = Math.min(total, away[to]!);
        next[to] = cell;
        direction[to] = d;
        turns[to] = bends;
        if (better) queue.push(to, total);
      }
    }
    return (tree = { away, next });
  };

  /** From a cell the hall reaches to the door, both included. */
  const chain = (from: number): number[] => {
    const { next } = grow(),
      cells = [from];
    for (let i = next[from]!; i >= 0; i = next[i]!) cells.push(i);
    return cells;
  };
  /** Where a target is reached from the hall: the last cell walked, then the cells beyond it. */
  const reach = (target: TravelCell): { end: number; beyond: TravelCell[]; gap: boolean } => {
    const { away } = grow(),
      cell = { cellX: target.cellX, cellY: target.cellY },
      i = at(cell);
    if (i >= 0 && away[i]! < Infinity) return { end: i, beyond: [], gap: false };
    if (i >= 0) {
      // A stone stands on its cell: from the nearest of the four around it.
      let best = -1;
      for (let d = 0; d < 4; d++) {
        const x = (i % width) + DX[d]!,
          y = Math.floor(i / width) + DY[d]!;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const side = i + offset[d]!;
        if (away[side]! < (best < 0 ? Infinity : away[best]!)) best = side;
      }
      if (best >= 0) return { end: best, beyond: [cell], gap: false };
    }
    // Beyond the region, or behind water: as near as the hall leads, then straight on.
    const centreX = p.originCellX + (width - 1) / 2,
      centreY = p.originCellY + (height - 1) / 2,
      x = (width - 1) / 2 + wrappedDistance(target.cellX, wrap(centreX, world.widthCells), world.widthCells),
      y = (height - 1) / 2 + wrappedDistance(target.cellY, wrap(centreY, world.heightCells), world.heightCells);
    let end = door,
      nearest = Infinity;
    for (let j = 0; j < size; j++) {
      if (away[j] === Infinity) continue;
      const distance = octile(Math.abs((j % width) - x), Math.abs(Math.floor(j / width) - y));
      if (distance < nearest - EPSILON || (distance < nearest + EPSILON && away[j]! < away[end]!)) {
        nearest = distance;
        end = j;
      }
    }
    return { end, beyond: [cell], gap: i >= 0 };
  };
  const walk = (before: readonly number[], indices: readonly number[], beyond: TravelCell[], gap: boolean) => {
    const cells = [...before.filter((i) => i >= 0), ...indices].map(cellOf).concat(beyond);
    return { cells, length: lengthOf(cells, world), gap };
  };

  /** The way between two plots, within a few cells around them. */
  const local = (from: number, to: number): number[] | null => {
    const left = Math.max(0, Math.min(from % width, to % width) - LOCAL_MARGIN),
      right = Math.min(width - 1, Math.max(from % width, to % width) + LOCAL_MARGIN),
      top = Math.max(0, Math.floor(Math.min(from, to) / width) - LOCAL_MARGIN),
      bottom = Math.min(height - 1, Math.floor(Math.max(from, to) / width) + LOCAL_MARGIN);
    const open = steps(),
      own = (i: number) => garden[i]! >= 0 && (garden[i] === garden[from] || garden[i] === garden[to]);
    const spent = new Map<number, number>([[from, 0]]),
      previous = new Map<number, number>(),
      queue = new NodeQueue();
    queue.push(from, 0);
    while (queue.length) {
      const score = queue.score,
        cell = queue.pop();
      if (cell === to) {
        const cells = [to];
        for (let i = previous.get(to); i !== undefined; i = previous.get(i)) cells.push(i);
        return cells.reverse();
      }
      if (score > spent.get(cell)!) continue;
      for (let d = 0; d < 8; d++) {
        if (!(open[cell]! & (1 << d))) continue;
        const next = cell + offset[d]!,
          x = next % width,
          y = Math.floor(next / width);
        if (x < left || x > right || y < top || y > bottom) continue;
        const total = score + (own(next) ? 1 : cost[next]!) * (d < 4 ? 1 : Math.SQRT2);
        if (total >= (spent.get(next) ?? Infinity) - EPSILON) continue;
        spent.set(next, total);
        previous.set(next, cell);
        queue.push(next, total);
      }
    }
    return null;
  };

  return {
    fromHall(target) {
      if (stats) stats.reads++;
      const { end, beyond, gap } = reach(target);
      return walk([behind], chain(end).reverse(), beyond, gap);
    },
    fromHome(buildingId, target) {
      if (stats) stats.reads++;
      const { away } = grow(),
        open = steps(),
        exit = buildingAccesses(state, buildingId)
          .map((access) => {
            const x = Math.round(access.outside.cellX),
              y = Math.round(access.outside.cellY);
            return [
              at({ cellX: x, cellY: y }),
              at({ cellX: x - access.normal.x, cellY: y - access.normal.y }),
            ] as const;
          })
          .find(([outside]) => outside >= 0 && away[outside]! < Infinity);
      if (!exit) return null;
      const { end, beyond, gap } = reach(target),
        up = chain(exit[0]),
        down = chain(end),
        place = new Map(down.map((cell, i) => [cell, i]));
      // Where to leave the way to the hall for the way to the target: they join at the door at the
      // latest, and often run side by side long before.
      const along = (cells: readonly number[]) => {
        const lengths = [0];
        for (let i = 1; i < cells.length; i++) {
          const a = cells[i - 1]!,
            b = cells[i]!;
          lengths.push(lengths[i - 1]! + (a % width !== b % width && Math.abs(a - b) !== 1 ? Math.SQRT2 : 1));
        }
        return lengths;
      };
      const upTo = along(up),
        downTo = along(down);
      let best = Infinity,
        leave = up.length - 1,
        join = down.length - 1;
      for (let i = 0; i < up.length && upTo[i]! < best; i++) {
        const same = place.get(up[i]!);
        if (same !== undefined && upTo[i]! + downTo[same]! < best - EPSILON) {
          best = upTo[i]! + downTo[same]!;
          leave = i;
          join = same;
        }
        for (let d = 0; d < 8; d++) {
          const beside = place.get(up[i]! + offset[d]!);
          if (beside === undefined || !(open[up[i]!]! & (1 << d)) || cost[down[beside]!]! >= GARDEN_CROSSING_COST)
            continue;
          const total = upTo[i]! + (d < 4 ? 1 : Math.SQRT2) + downTo[beside]!;
          if (total >= best - EPSILON) continue;
          best = total;
          leave = i;
          join = beside;
        }
      }
      const cells = up.slice(0, leave + 1);
      for (let j = up[leave] === down[join] ? join - 1 : join; j >= 0; j--) cells.push(down[j]!);
      return walk([exit[1]], cells, beyond, gap);
    },
    between(from, to) {
      if (stats) stats.reads++;
      const a = at(from),
        b = at(to),
        dx = Math.abs(wrappedDistance(to.cellX, from.cellX, world.widthCells)),
        dy = Math.abs(wrappedDistance(to.cellY, from.cellY, world.heightCells)),
        found = Math.max(dx, dy) > 1 && a >= 0 && b >= 0 ? local(a, b) : null,
        cells = found ? found.map(cellOf) : [from, to].map(({ cellX, cellY }) => ({ cellX, cellY }));
      return { cells, length: lengthOf(cells, world), gap: false };
    },
  };
}

/**
 * The walks of one followed village. Called when a team leaves: the same object is returned, by
 * identity, until something a way depends on changes, and nothing is searched before a way is read.
 */
export function villageWalker(stats?: VillageWalkStats): (state: VillageWalkState) => VillageWalks {
  let last: { state: VillageWalkState; problem: Problem | null; walks: VillageWalks } | null = null;
  return (state) => {
    const sameRoutes = last?.state.travelRoutes === state.travelRoutes;
    if (last && sameRoutes && sameLayout(last.state, state)) return last.walks;
    const problem = problemOf(state),
      walks = !problem
        ? straightWalks(state)
        : last?.problem && sameRoutes && sameProblem(last.problem, problem)
          ? last.walks
          : walksOf(problem, state, stats);
    last = { state, problem, walks };
    return walks;
  };
}

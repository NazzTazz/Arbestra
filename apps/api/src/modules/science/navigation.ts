import type { Transaction } from 'kysely';
import { spawnDelta, type TravelCell } from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { normalizeCell, toroidalManhattan } from '../worlds/coordinates.js';
import { HttpError } from '../../errors.js';

export interface ScienceWorld {
  id: string;
  widthCells: number;
  heightCells: number;
  chunkSize: number;
}
const DIAGONALS = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
];
const key = (p: TravelCell) => `${p.cellX}:${p.cellY}`;

/** Bounded A* over real terrain, with lazy chunk reads. Its budget is a server
 * work limit, not a new scientific exploitation radius. No straight water crossing. */
export async function sciencePath(
  tx: Transaction<Database>,
  world: ScienceWorld,
  from: TravelCell,
  target: TravelCell,
  /** Cells of returned journeys: followed as they were walked, diagonal steps included. */
  allowed?: Set<string>,
): Promise<TravelCell[]> {
  const chunks = new Map<string, { codes: number[]; blocked: Set<string> }>();
  async function passable(p: TravelCell) {
    if (key(p) === key(from)) return true;
    const cx = Math.floor(p.cellX / world.chunkSize),
      cy = Math.floor(p.cellY / world.chunkSize),
      ck = `${cx}:${cy}`;
    let chunk = chunks.get(ck);
    if (!chunk) {
      const row = await tx
        .selectFrom('worldChunks')
        .select('terrainCodes')
        .where('worldId', '=', world.id)
        .where('chunkX', '=', cx)
        .where('chunkY', '=', cy)
        .executeTakeFirstOrThrow();
      const occupied = await tx
        .selectFrom('worldCellOccupancies')
        .select(['cellX', 'cellY', 'buildingId'])
        .where('worldId', '=', world.id)
        .where('cellX', '>=', cx * world.chunkSize)
        .where('cellX', '<', (cx + 1) * world.chunkSize)
        .where('cellY', '>=', cy * world.chunkSize)
        .where('cellY', '<', (cy + 1) * world.chunkSize)
        .where('buildingId', 'is not', null)
        .execute();
      chunk = { codes: row.terrainCodes, blocked: new Set(occupied.map(key)) };
      chunks.set(ck, chunk);
    }
    return (
      chunk.codes[(p.cellY % world.chunkSize) * world.chunkSize + (p.cellX % world.chunkSize)] !== 2 &&
      (key(p) === key(target) || !chunk.blocked.has(key(p)))
    );
  }
  const distance = (p: TravelCell) => {
    if (!allowed)
      return toroidalManhattan(p.cellX, p.cellY, target.cellX, target.cellY, world.widthCells, world.heightCells);
    const dx = Math.abs(spawnDelta(p.cellX, target.cellX, world.widthCells)),
      dy = Math.abs(spawnDelta(p.cellY, target.cellY, world.heightCells));
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  const open = new Map<string, TravelCell>([[key(from), from]]),
    done = new Set<string>(),
    costs = new Map([[key(from), 0]]),
    previous = new Map<string, TravelCell>();
  for (let visited = 0; visited < 8192 && open.size; visited++) {
    let current = from,
      best = Infinity;
    for (const p of open.values()) {
      const score = costs.get(key(p))! + distance(p);
      if (score < best) {
        best = score;
        current = p;
      }
    }
    const ck = key(current);
    open.delete(ck);
    if (ck === key(target)) {
      const result = [current];
      while (previous.has(key(result[0]!))) result.unshift(previous.get(key(result[0]!))!);
      return result;
    }
    done.add(ck);
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], ...(allowed ? DIAGONALS : [])]) {
      const at = (x: number, y: number) => ({
        cellX: normalizeCell(current.cellX + x, world.widthCells),
        cellY: normalizeCell(current.cellY + y, world.heightCells),
      });
      const next = at(dx!, dy!),
        nk = key(next),
        cost = costs.get(ck)! + (dx && dy ? Math.SQRT2 : 1);
      if (done.has(nk) || cost >= (costs.get(nk) ?? Infinity) || (allowed && !allowed.has(nk) && nk !== key(from)))
        continue;
      if (!(await passable(next))) continue;
      // A diagonal step never passes between two corners.
      if (dx && dy && !((await passable(at(dx, 0))) && (await passable(at(0, dy))))) continue;
      previous.set(nk, current);
      costs.set(nk, cost);
      open.set(nk, next);
    }
  }
  throw new HttpError(
    409,
    'SURVEY_ROUTE_UNAVAILABLE',
    'Aucun itinéraire praticable dans le budget de calcul. Choisissez un objectif intermédiaire.',
  );
}

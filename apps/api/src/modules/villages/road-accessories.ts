import { isDeepStrictEqual } from 'node:util';
import { sql, type Kysely, type Transaction } from 'kysely';
import {
  ACCESSORY_RESOURCES,
  RoadAccessorySlots,
  allBuildingAccesses,
  joinedFamily,
  pathPassageIntersectsBox,
  quarterCell,
  quarterKey,
  roadAccessoriesPrice,
  roadAccessoryCentre,
  roadAccessoryQuarters,
  roadAccessoryReach,
  wrapCoordinate,
  wrappedDistance,
  type BuildingAccess,
  type BuildingAccessState,
  type RoadAccessoriesConfirmationV2,
  type RoadAccessoriesRequest,
  type RoadAccessoriesResult,
  type RoadAccessoryKind,
  type RoadAccessoryPlace,
  type RoadAccessoryQuarter,
  type RoadAccessorySkip,
  type RoadAccessorySkipCode,
  type StandingAccessory,
  type SyncV2Batch,
  type TravelCell,
} from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { HttpError } from '../../errors.js';
import { beginVillageEconomy, type VillageEconomy } from './reconcile-economy.js';
import { projectVillageResource } from './economy.js';
import { publishPrivateEffects } from './sync-v2-effects.js';
import { worldActivePaths } from './infrastructure.js';
import { spatialTransaction } from '../worlds/spatial-locks.js';
import { debit, ownedVillage, villageCommandResult, type OwnedVillage } from './service.js';

type World = { widthCells: number; heightCells: number };
type Cell = { cellX: number; cellY: number };
const cellKey = (c: Cell) => `${c.cellX}:${c.cellY}`;
/** A closed ring of accessories holds at most this many quarters: a wider one is not a wall. */
const SEALED_QUARTERS = 4096;
/** Cells read around a gesture, to follow the ways out of the buildings next to it. */
const SURROUNDINGS = 32;
/** Widest gesture, in cells: what a player can draw on screen, and what one command reads. */
const GESTURE_SPAN = 96;

const SKIP_MESSAGES: Record<RoadAccessorySkipCode, string> = {
  PLACE_MISSING: 'Un accessoire se pose au bord d’une route du village, sans boucher une porte.',
  PLACE_OCCUPIED: 'Un autre accessoire occupe cet emplacement.',
  ENGAGED_PASSAGE: 'Un convoi utilise encore ce passage.',
};
const unnestQuarters = (quarters: readonly RoadAccessoryQuarter[]) =>
  sql<boolean>`(quarter_x,quarter_y) in (select * from unnest(${quarters.map((q) => q.quarterX)}::int[],${quarters.map((q) => q.quarterY)}::int[]))`;
const unnestCells = (cells: readonly Cell[]) =>
  sql<boolean>`(cell_x,cell_y) in (select * from unnest(${cells.map((c) => c.cellX)}::int[],${cells.map((c) => c.cellY)}::int[]))`;
/** Whether an accessory there would stand on a path. */
const blocksPath = (path: readonly TravelCell[], item: StandingAccessory, world: World) => {
  const reach = roadAccessoryReach(item);
  return pathPassageIntersectsBox(path, roadAccessoryCentre(item, world), reach.x, reach.y, world);
};
const around = (cells: readonly Cell[], radius: number, world: World) => {
  const found = new Map<string, Cell>();
  for (const c of cells)
    for (let y = -radius; y <= radius; y++)
      for (let x = -radius; x <= radius; x++) {
        const cell = {
          cellX: wrapCoordinate(c.cellX + x, world.widthCells),
          cellY: wrapCoordinate(c.cellY + y, world.heightCells),
        };
        found.set(cellKey(cell), cell);
      }
  return [...found.values()];
};
const readAccessories = (tx: Kysely<Database>, worldId: string, villageId: string) =>
  tx
    .selectFrom('roadAccessories')
    .select(['quarterX', 'quarterY', 'accessory', 'quarterTurns'])
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .execute();
const readRoads = (tx: Kysely<Database>, worldId: string, villageId: string, cells: readonly Cell[]) =>
  tx
    .selectFrom('roadCells')
    .select(['cellX', 'cellY'])
    .where('worldId', '=', worldId)
    .where('villageId', '=', villageId)
    .where(unnestCells(cells))
    .execute();

/** Buildings, of any village, that stand within `radius` cells of `centre`. */
async function readSurroundings(
  tx: Kysely<Database>,
  worldId: string,
  centre: Cell,
  radius: { x: number; y: number },
  world: World,
): Promise<BuildingAccessState> {
  // Plain bounds, so that the primary key (world, x, y) serves them; two ranges across the edge.
  const near = (column: string, at: number, size: number, reach: number) => {
    if (2 * reach + 1 >= size) return sql<boolean>`true`;
    const from = wrapCoordinate(at - reach, size),
      to = wrapCoordinate(at + reach, size),
      ref = sql.ref(column);
    return from <= to
      ? sql<boolean>`${ref} between ${from} and ${to}`
      : sql<boolean>`(${ref} >= ${from} or ${ref} <= ${to})`;
  };
  const rows = await tx
    .selectFrom('worldCellOccupancies as o')
    .innerJoin('buildings as b', (join) => join.onRef('b.worldId', '=', 'o.worldId').onRef('b.id', '=', 'o.buildingId'))
    .select(['o.cellX', 'o.cellY', 'o.role', 'b.id', 'b.buildingType', 'b.visualLayout', 'b.quarterTurns'])
    .where('o.worldId', '=', worldId)
    .where(near('o.cellX', centre.cellX, world.widthCells, radius.x))
    .where(near('o.cellY', centre.cellY, world.heightCells, radius.y))
    // Gardens are walked through, and have no door.
    .where('b.buildingType', '<>', 'garden')
    .execute();
  const emitted = new Set<string>();
  return {
    world,
    cells: rows.map((row) => {
      const main = row.role === 'anchor' && !emitted.has(row.id);
      if (main) emitted.add(row.id);
      return {
        cellX: row.cellX,
        cellY: row.cellY,
        footprint: { buildingId: row.id },
        building: main
          ? {
              id: row.id,
              type: row.buildingType,
              visualLayout: row.visualLayout,
              quarterTurns: row.visualLayout?.quarterTurns ?? row.quarterTurns,
            }
          : null,
      };
    }),
  } as BuildingAccessState;
}

/** Doors from which nobody leaves any more: every way out is closed by a building or an accessory
 * within `SEALED_QUARTERS`. The ground itself is not looked at: only a wall can be refused.
 * With `added`, the last pieces of `standing`: only the doors that these may have closed are
 * followed. What they close touches one of them, so the walk starts there and not at every door. */
export function sealedDoors(
  doors: readonly Pick<BuildingAccess, 'outside'>[],
  built: ReadonlySet<string>,
  standing: readonly StandingAccessory[],
  world: World,
  added?: readonly StandingAccessory[],
): number[] {
  const width = world.widthCells * 4,
    height = world.heightCells * 4,
    closed = new Set(
      standing.flatMap((item) => roadAccessoryQuarters(item, world)).map((q) => q.quarterY * width + q.quarterX),
    ),
    open = new Set<number>(),
    free = (at: number) =>
      !closed.has(at) && !built.has(`${Math.floor((at % width) / 4)}:${Math.floor(at / width / 4)}`);
  const beside = (at: number) => {
    const qx = at % width,
      qy = Math.floor(at / width);
    return [
      qy * width + ((qx + 1) % width),
      qy * width + ((qx + width - 1) % width),
      ((qy + 1) % height) * width + qx,
      ((qy + height - 1) % height) * width + qx,
    ];
  };
  /** The quarters around `starts` when a wall closes them, null when they lead outside. */
  const enclosed = (starts: readonly number[]) => {
    const seen = new Set(starts.filter(free)),
      queue = [...seen];
    for (let n = 0; n < queue.length; n++) {
      if (open.has(queue[n]!) || seen.size > SEALED_QUARTERS) {
        for (const q of seen) open.add(q);
        return null;
      }
      for (const next of beside(queue[n]!))
        if (!seen.has(next) && free(next)) {
          seen.add(next);
          queue.push(next);
        }
    }
    return seen;
  };
  let suspect: Set<number> | null = null;
  if (added) {
    suspect = new Set();
    for (const q of added.flatMap((item) => roadAccessoryQuarters(item, world)))
      for (const next of beside(q.quarterY * width + q.quarterX))
        if (free(next) && !open.has(next) && !suspect.has(next))
          for (const inside of enclosed([next]) ?? []) suspect.add(inside);
  }
  return doors.flatMap(({ outside }, i) => {
    const x = outside.cellX * 4 + 1.5,
      y = outside.cellY * 4 + 1.5,
      // A door between two quarters opens on both.
      starts = [Math.floor(x + 1e-6), Math.ceil(x - 1e-6)].flatMap((a) =>
        [Math.floor(y + 1e-6), Math.ceil(y - 1e-6)].map(
          (b) => wrapCoordinate(b, height) * width + wrapCoordinate(a, width),
        ),
      );
    if (suspect && starts.some(free) && !starts.some((at) => suspect.has(at))) return [];
    return enclosed(starts) ? [i] : [];
  });
}

interface Prepared {
  result: RoadAccessoriesResult;
  /** Rows deleted first, then rows inserted. */
  remove: RoadAccessoryQuarter[];
  insert: StandingAccessory[];
}
const nothing = (): RoadAccessoriesResult => ({ placed: 0, moved: 0, removed: 0, unchanged: 0, stone: 0, wood: 0 });

/** Bounded reads: the village's accessories, its roads and the buildings around the gesture, and the
 * convoys in progress. Every refusal is thrown before any write. */
async function prepare(
  tx: Transaction<Database>,
  village: OwnedVillage,
  economy: VillageEconomy,
  request: RoadAccessoriesRequest,
): Promise<Prepared> {
  const { worldId, villageId } = village,
    world = { widthCells: village.widthCells, heightCells: village.heightCells },
    standing = await readAccessories(tx, worldId, villageId),
    covering = new Map(
      standing.flatMap((item) => roadAccessoryQuarters(item, world).map((q) => [quarterKey(q), item] as const)),
    ),
    result = nothing();
  if (request.action === 'remove') {
    const remove = new Set<StandingAccessory>();
    for (const q of request.quarters) {
      const item = covering.get(quarterKey(q));
      if (item) remove.add(item);
      else result.unchanged++;
    }
    result.removed = remove.size;
    return { result, remove: [...remove], insert: [] };
  }

  let from: StandingAccessory | undefined;
  const wanted: StandingAccessory[] = [];
  if (request.action === 'move') {
    from = covering.get(quarterKey(request.from));
    if (!from) throw new HttpError(409, 'ACCESSORY_MISSING', 'Cet accessoire n’est plus là.');
    const { accessory, to } = request,
      family = joinedFamily(accessory);
    if (accessory !== from.accessory && (!family || family !== joinedFamily(from.accessory)))
      throw new HttpError(409, 'ACCESSORY_CHANGED', 'Un accessoire ne se change pas en un autre.');
    if (isDeepStrictEqual({ ...from }, { ...to, accessory }))
      return { result: { ...result, unchanged: 1 }, remove: [], insert: [] };
    for (const q of roadAccessoryQuarters(from, world)) covering.delete(quarterKey(q));
    wanted.push({ ...to, accessory });
  } else wanted.push(...request.places.map((place) => ({ ...place, accessory: request.accessory })));

  const cells = wanted.map(quarterCell),
    first = cells[0]!,
    offsets = cells.map((c) => ({
      x: wrappedDistance(c.cellX, first.cellX, world.widthCells),
      y: wrappedDistance(c.cellY, first.cellY, world.heightCells),
    })),
    span = (axis: 'x' | 'y') => {
      const values = offsets.map((o) => o[axis]);
      return { least: Math.min(...values), most: Math.max(...values) };
    },
    sx = span('x'),
    sy = span('y');
  if (sx.most - sx.least > GESTURE_SPAN || sy.most - sy.least > GESTURE_SPAN)
    throw new HttpError(400, 'GESTURE_TOO_WIDE', 'Ces emplacements sont trop éloignés les uns des autres.');
  const surroundings = await readSurroundings(
      tx,
      worldId,
      {
        cellX: wrapCoordinate(first.cellX + Math.round((sx.least + sx.most) / 2), world.widthCells),
        cellY: wrapCoordinate(first.cellY + Math.round((sy.least + sy.most) / 2), world.heightCells),
      },
      {
        x: Math.ceil((sx.most - sx.least) / 2) + SURROUNDINGS,
        y: Math.ceil((sy.most - sy.least) / 2) + SURROUNDINGS,
      },
      world,
    ),
    doors = allBuildingAccesses(surroundings),
    // The next quarter of a bench may be in the next cell, whose shape follows its own neighbours.
    roads = await readRoads(tx, worldId, villageId, around(cells, 2, world)),
    slots = new RoadAccessorySlots(roads, world, doors),
    paths = await worldActivePaths(tx, worldId),
    skipped: RoadAccessorySkip[] = [],
    insert: StandingAccessory[] = [];
  for (const item of wanted) {
    const quarters = roadAccessoryQuarters(item, world),
      code: RoadAccessorySkipCode | null = !slots.stands(item)
        ? 'PLACE_MISSING'
        : quarters.some((q) => covering.has(quarterKey(q)))
          ? 'PLACE_OCCUPIED'
          : paths.some((path) => blocksPath(path, item, world))
            ? 'ENGAGED_PASSAGE'
            : null;
    if (code) {
      skipped.push({ quarterX: item.quarterX, quarterY: item.quarterY, code });
      continue;
    }
    for (const q of quarters) covering.set(quarterKey(q), item);
    insert.push(item);
  }
  if (!insert.length) throw new HttpError(409, skipped[0]!.code, SKIP_MESSAGES[skipped[0]!.code]);
  // A wall is refused whole: none of its pieces closes it alone.
  const built = new Set(surroundings.cells.map(cellKey)),
    before = standing.filter((item) => item !== from),
    sealed = sealedDoors(doors, built, [...before, ...insert], world, insert);
  if (
    sealed.length &&
    sealedDoors(
      sealed.map((i) => doors[i]!),
      built,
      standing,
      world,
    ).length < sealed.length
  )
    throw new HttpError(409, 'BUILDING_SEALED', 'Laissez un passage : un bâtiment serait enfermé.');
  if (skipped.length) result.skipped = skipped;
  if (from) return { result: { ...result, moved: 1 }, remove: [from], insert };
  result.placed = insert.length;
  // One gesture places one kind.
  Object.assign(result, roadAccessoriesPrice(insert[0]!.accessory, insert.length));
  for (const code of ACCESSORY_RESOURCES) {
    const due = result[code] ?? 0;
    if (!due) continue;
    const stock = await projectVillageResource(tx, worldId, villageId, code, economy.through);
    if (stock.amount < due) throw new HttpError(409, 'INSUFFICIENT_RESOURCES', 'Ressources insuffisantes.');
  }
  return { result, remove: [], insert };
}

async function write(tx: Transaction<Database>, village: OwnedVillage, prepared: Prepared, through: Date) {
  const { worldId, villageId } = village;
  if (prepared.remove.length)
    await tx
      .deleteFrom('roadAccessories')
      .where('worldId', '=', worldId)
      .where('villageId', '=', villageId)
      .where(unnestQuarters(prepared.remove))
      .execute();
  if (prepared.insert.length)
    await tx
      .insertInto('roadAccessories')
      .values(
        prepared.insert.map(({ quarterX, quarterY, accessory, quarterTurns }) => ({
          worldId,
          villageId,
          quarterX,
          quarterY,
          accessory,
          quarterTurns,
          createdAt: through,
        })),
      )
      .execute();
}

/** After a change of `cells`, the accessories around them that have lost their place leave: no road
 * beside them any more, or the road now goes through. Called once the cells are written. */
export async function cleanRoadAccessories(
  tx: Transaction<Database>,
  worldId: string,
  villageId: string,
  cells: readonly Cell[],
  world: World,
): Promise<number> {
  if (!cells.length) return 0;
  const near = new Set(around(cells, 1, world).map(cellKey)),
    items = (await readAccessories(tx, worldId, villageId)).filter((item) =>
      roadAccessoryQuarters(item, world).some((q) => near.has(cellKey(quarterCell(q)))),
    );
  if (!items.length) return 0;
  const roads = await readRoads(tx, worldId, villageId, around(items.map(quarterCell), 2, world)),
    slots = new RoadAccessorySlots(roads, world),
    gone = items.filter((item) => !slots.stands(item));
  if (gone.length)
    await tx
      .deleteFrom('roadAccessories')
      .where('worldId', '=', worldId)
      .where('villageId', '=', villageId)
      .where(unnestQuarters(gone))
      .execute();
  return gone.length;
}

/** Removal inside the caller's village command (demolition, docs/SPEC-DEMOLITION.md §9). */
export async function removeRoadAccessories(
  tx: Transaction<Database>,
  village: OwnedVillage,
  economy: VillageEconomy,
  quarters: readonly RoadAccessoryQuarter[],
): Promise<RoadAccessoriesResult> {
  if (!quarters.length) return nothing();
  const prepared = await prepare(tx, village, economy, { commandId: '', action: 'remove', quarters: [...quarters] });
  await write(tx, village, prepared, economy.through);
  return prepared.result;
}

/** Canonical content of a gesture: what one command identifier names. */
function canonical(request: RoadAccessoriesRequest) {
  const quarter = ({ quarterX, quarterY }: RoadAccessoryQuarter) => ({ quarterX, quarterY }),
    place = (p: RoadAccessoryPlace) => ({ ...quarter(p), quarterTurns: p.quarterTurns });
  if (request.action === 'remove') return { action: request.action, quarters: request.quarters.map(quarter) };
  const { action, accessory }: { action: string; accessory: RoadAccessoryKind } = request;
  if (request.action === 'move') return { action, accessory, from: quarter(request.from), to: place(request.to) };
  const quote = request.expectedQuote,
    expectedQuote = Object.fromEntries(
      ACCESSORY_RESOURCES.flatMap((code) => (quote[code] === undefined ? [] : [[code, quote[code]]])),
    );
  return { action, accessory, places: request.places.map(place), expectedQuote };
}

/** Test seams: `afterWrites` runs after the accessories and the debit are written, before the
 * receipt and the publication; `afterLock` once the village and its zones are held. */
export const roadAccessoriesTestHooks: {
  afterLock?: () => Promise<void>;
  afterWrites?: (tx: Transaction<Database>) => Promise<void>;
} = {};

/** V2-native gesture: village lock and exclusive zones (an accessory is an obstacle), bounded reads,
 * refusal without writes, debit, writes, receipt, then publication of the private effects.
 * Idempotent by `commandId`. */
export async function roadAccessoriesCommandV2(
  db: Kysely<Database>,
  accountId: string,
  slug: string,
  villageId: string,
  request: RoadAccessoriesRequest,
  generation: number,
): Promise<RoadAccessoriesConfirmationV2> {
  if (!Number.isSafeInteger(generation) || generation < 0) throw Error('Invalid synchronization generation');
  const content = canonical(request);
  const replay = async (tx: Kysely<Database>, village: OwnedVillage) => {
    const receipt = await tx
      .selectFrom('roadAccessoryReceipts')
      .selectAll()
      .where('worldId', '=', village.worldId)
      .where('villageId', '=', village.villageId)
      .where('commandId', '=', request.commandId)
      .executeTakeFirst();
    if (!receipt) return null;
    if (!isDeepStrictEqual(receipt.request, content))
      throw new HttpError(409, 'COMMAND_REUSED', 'Identifiant de commande déjà utilisé.');
    return {
      protocol: 2 as const,
      worldId: village.worldId,
      villageId: village.villageId,
      commandId: request.commandId,
      status: 'applied' as const,
      commandTime: new Date(receipt.createdAt).toISOString(),
      result: receipt.result,
    };
  };
  // An exact replay answers from its receipt, without lock or reconciliation.
  const known = await replay(db, await ownedVillage(db, accountId, slug, villageId));
  if (known) return known;
  const quarters =
    request.action === 'place'
      ? request.places
      : request.action === 'move'
        ? [request.from, request.to]
        : request.quarters;
  return spatialTransaction(db, async (tx) => {
    const village = await ownedVillage(tx, accountId, slug, villageId),
      { worldId } = village;
    if (quarters.some((q) => q.quarterX >= 4 * village.widthCells || q.quarterY >= 4 * village.heightCells))
      throw new HttpError(400, 'INVALID_COORDINATES', 'Coordonnées non canoniques.');
    const economy = await beginVillageEconomy(tx, worldId, villageId, undefined, [], [], {
      write: quarters.map(quarterCell),
    });
    await roadAccessoriesTestHooks.afterLock?.();
    // A concurrent first attempt of the same identifier committed meanwhile.
    const raced = await replay(tx, village);
    if (raced) return raced;
    const prepared = await prepare(tx, village, economy, request),
      { result } = prepared;
    // Never more than what the player saw; less when places are skipped.
    if (
      request.action === 'place' &&
      ACCESSORY_RESOURCES.some((code) => (result[code] ?? 0) > (request.expectedQuote[code] ?? 0))
    )
      throw new HttpError(409, 'QUOTE_CHANGED', 'Le prix a changé. Aucun accessoire posé.');
    const costs = ACCESSORY_RESOURCES.map((code) => ({ resourceCode: code, amount: result[code] ?? 0 })).filter(
      (cost) => cost.amount > 0,
    );
    if (costs.length) await debit(tx, worldId, villageId, costs, economy.through);
    await write(tx, village, prepared, economy.through);
    await roadAccessoriesTestHooks.afterWrites?.(tx);
    await tx
      .insertInto('roadAccessoryReceipts')
      .values({
        worldId,
        villageId,
        commandId: request.commandId,
        request: JSON.stringify(content),
        result: JSON.stringify(result),
        createdAt: economy.through,
      })
      .execute();
    let effects: SyncV2Batch | undefined;
    await villageCommandResult(tx, village, economy, request.commandId, async (t, e) => {
      effects = await publishPrivateEffects(t, e, generation);
    });
    return {
      protocol: 2,
      worldId,
      villageId,
      commandId: request.commandId,
      status: 'applied',
      commandTime: economy.through.toISOString(),
      result,
      ...(effects ? { effects } : {}),
    };
  });
}

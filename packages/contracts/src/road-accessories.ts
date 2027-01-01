import './formats.js';
import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { BuildingAccess } from './building-access.js';
import { wrapCoordinate, wrappedDistance } from './infrastructure.js';
import {
  PLAZA_ELEMENT_WIDTHS,
  PLAZA_TILES_PER_CELL,
  plazaJoinedPieces,
  type PlazaElementKind,
  type PlazaRecipe,
} from './plazas.js';
import { ROAD_CELL_STONE_SURFACE } from './road-cells.js';

/** Accessories beside the road cells (docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md §5, places decided
 * by Tristan on 31 December, after the corners of the cells).
 *
 * A road is half a cell wide, in the middle of its cell. An accessory stands on the grass left on
 * both sides, on a **quarter of a cell**: cell `x` holds the quarters `4x … 4x+3`, and quarter `q`
 * is centred at `(q-1.5)/4` in cell coordinates, cell centres being integers. A bench takes two
 * quarters along the road and is stored on the first one (towards +x or +y).
 *
 * A place belongs to one road cell, so to one village. It is never on the road, on the next cell,
 * nor before a door. An accessory blocks passage, and leaves when its place does: the road cell
 * was removed, or the road now goes through it. Nothing is lit or placed by itself. */
export const ROAD_ACCESSORY_KINDS = [
  'brazier',
  'bush-cube',
  'bush-quarter',
  'bush-round',
  'planter-low',
  'planter-low-quarter',
  'planter-high',
  'planter-high-quarter',
  'bench',
] as const satisfies readonly PlazaElementKind[];
export const RoadAccessoryKindSchema = Type.Union(ROAD_ACCESSORY_KINDS.map((value) => Type.Literal(value)));
export type RoadAccessoryKind = (typeof ROAD_ACCESSORY_KINDS)[number];
/** Most places one gesture may name. */
export const ROAD_ACCESSORIES_PER_COMMAND = 256;
const HEDGE = { stone: 0, wood: 1 },
  LOW = { stone: 2, wood: 0 },
  HIGH = { stone: 4, wood: 0 };
/** What an accessory may cost. The worked materials are named only where they are needed. */
export const ACCESSORY_RESOURCES = ['stone', 'wood', 'timber', 'cut-stone'] as const;
const amount = Type.Integer({ minimum: 0 }),
  costs = { stone: amount, wood: amount, timber: Type.Optional(amount), 'cut-stone': Type.Optional(amount) };
export const RoadAccessoriesQuoteSchema = Type.Object(costs, { additionalProperties: false });
export type RoadAccessoriesQuote = Static<typeof RoadAccessoriesQuoteSchema>;
/** Set by Tristan on 31 December, the bench on 1 January: a round corner costs what the straight
 * piece does. Moving is free; removing refunds nothing (default rule of the game). */
export const ROAD_ACCESSORY_PRICES: Record<RoadAccessoryKind, RoadAccessoriesQuote> = {
  brazier: { stone: 2, wood: 1 },
  'bush-cube': HEDGE,
  'bush-quarter': HEDGE,
  'bush-round': { stone: 0, wood: 1 },
  'planter-low': LOW,
  'planter-low-quarter': LOW,
  'planter-high': HIGH,
  'planter-high-quarter': HIGH,
  bench: { stone: 0, wood: 0, timber: 2, 'cut-stone': 1 },
};
/** The same on a square, with what stands on squares only (Tristan, 1 January). */
export const PLAZA_ELEMENT_PRICES: Record<PlazaElementKind, RoadAccessoriesQuote> = {
  ...ROAD_ACCESSORY_PRICES,
  well: { stone: 0, wood: 0, timber: 4, 'cut-stone': 10 },
  fountain: { stone: 0, wood: 0, 'cut-stone': 50 },
  /** Open: it is to be earned, and Tristan has not set a price (spec §6.1). */
  oracle_statue: { stone: 0, wood: 0 },
};
/** What a square costs, line by line. */
export interface PlazaBill {
  /** The paving of the roads (Tristan, 1 January), by the tile, rounded up for the whole square. */
  floor: RoadAccessoriesQuote;
  elements: Array<{ kind: PlazaElementKind; count: number; costs: RoadAccessoriesQuote }>;
  total: RoadAccessoriesQuote;
}
const times = (costs: RoadAccessoriesQuote, count: number) =>
  Object.fromEntries(Object.entries(costs).map(([code, each]) => [code, each * count])) as RoadAccessoriesQuote;
export function plazaBill({ floor, anchors }: Pick<PlazaRecipe, 'floor' | 'anchors'>): PlazaBill {
  const paved = floor.filter((surface) => surface === 'stone-1' || surface === 'stone-2').length,
    counts = new Map<PlazaElementKind, number>();
  for (const { element } of anchors) if (element) counts.set(element.kind, (counts.get(element.kind) ?? 0) + 1);
  const ground = { stone: Math.ceil((paved * ROAD_CELL_STONE_SURFACE) / PLAZA_TILES_PER_CELL ** 2), wood: 0 },
    elements = [...counts].map(([kind, count]) => ({ kind, count, costs: times(PLAZA_ELEMENT_PRICES[kind], count) })),
    total: RoadAccessoriesQuote = { ...ground };
  for (const { costs } of elements)
    for (const code of ACCESSORY_RESOURCES) if (costs[code]) total[code] = (total[code] ?? 0) + costs[code];
  return { floor: ground, elements, total };
}
/** Price of `count` accessories of one kind. */
export const roadAccessoriesPrice = (kind: RoadAccessoryKind, count: number): RoadAccessoriesQuote =>
  times(ROAD_ACCESSORY_PRICES[kind], count);
/** Two quarters long: it has a front, and lies along the road. */
export const isRoadBench = (kind: RoadAccessoryKind) => PLAZA_ELEMENT_WIDTHS[kind] > 1 / 4;
export const isQuarterRound = (kind: RoadAccessoryKind) => kind.endsWith('-quarter');
/** What a piece joins: the hedges together, the planters of one profile together. */
export const joinedFamily = (kind: RoadAccessoryKind): string | null =>
  kind === 'bush-cube' || kind.startsWith('planter') || isQuarterRound(kind)
    ? kind.replace('-quarter', '').replace('-cube', '')
    : null;

const coordinate = Type.Integer({ minimum: 0, maximum: 4_000_000 }),
  quarterTurns = Type.Integer({ minimum: 0, maximum: 3 }),
  quarter = { quarterX: coordinate, quarterY: coordinate };
export const RoadAccessoryQuarterSchema = Type.Object(quarter, { additionalProperties: false });
export type RoadAccessoryQuarter = Static<typeof RoadAccessoryQuarterSchema>;
/** Where an accessory stands, and its front, from +x towards +y (0 +x, 1 +y, 2 −x, 3 −y). */
export const RoadAccessoryPlaceSchema = Type.Object({ ...quarter, quarterTurns }, { additionalProperties: false });
export type RoadAccessoryPlace = Static<typeof RoadAccessoryPlaceSchema>;
/** One gesture:
 * - `place`: the accessory on each free place, at its price. `expectedQuote` is the most the player
 *   agreed to pay; a skipped place is not paid;
 * - `move`: one accessory to another place, or turned, or its corner rounded (`accessory`, of the
 *   same family). Free;
 * - `remove`: the accessories that cover these quarters; an empty one is `unchanged`. */
export const RoadAccessoriesRequestSchema = Type.Union([
  Type.Object(
    {
      commandId: Type.String({ format: 'uuid' }),
      action: Type.Literal('place'),
      accessory: RoadAccessoryKindSchema,
      places: Type.Array(RoadAccessoryPlaceSchema, { minItems: 1, maxItems: ROAD_ACCESSORIES_PER_COMMAND }),
      expectedQuote: RoadAccessoriesQuoteSchema,
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      commandId: Type.String({ format: 'uuid' }),
      action: Type.Literal('move'),
      from: RoadAccessoryQuarterSchema,
      accessory: RoadAccessoryKindSchema,
      to: RoadAccessoryPlaceSchema,
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      commandId: Type.String({ format: 'uuid' }),
      action: Type.Literal('remove'),
      quarters: Type.Array(RoadAccessoryQuarterSchema, { minItems: 1, maxItems: ROAD_ACCESSORIES_PER_COMMAND }),
    },
    { additionalProperties: false },
  ),
]);
export type RoadAccessoriesRequest = Static<typeof RoadAccessoriesRequestSchema>;
/** Refusals of a place, first rule wins; it is skipped and the others are used. All refused: the
 * gesture is, with the first code.
 * - `PLACE_MISSING`: not beside a road of the village, or before a door;
 * - `PLACE_OCCUPIED`: another accessory is there;
 * - `ENGAGED_PASSAGE`: a convoy in progress (any village) goes through. */
export const ROAD_ACCESSORY_SKIP_CODES = ['PLACE_MISSING', 'PLACE_OCCUPIED', 'ENGAGED_PASSAGE'] as const;
export type RoadAccessorySkipCode = (typeof ROAD_ACCESSORY_SKIP_CODES)[number];
export const RoadAccessorySkipSchema = Type.Object(
  { ...quarter, code: Type.Union(ROAD_ACCESSORY_SKIP_CODES.map((value) => Type.Literal(value))) },
  { additionalProperties: false },
);
export type RoadAccessorySkip = Static<typeof RoadAccessorySkipSchema>;
/** Compact receipt: counts and the resources debited; the accessories travel as V2 effects. */
export const RoadAccessoriesResultSchema = Type.Object(
  {
    placed: Type.Integer({ minimum: 0 }),
    moved: Type.Integer({ minimum: 0 }),
    removed: Type.Integer({ minimum: 0 }),
    unchanged: Type.Integer({ minimum: 0 }),
    ...costs,
    skipped: Type.Optional(Type.Array(RoadAccessorySkipSchema, { maxItems: ROAD_ACCESSORIES_PER_COMMAND })),
  },
  { additionalProperties: false },
);
export type RoadAccessoriesResult = Static<typeof RoadAccessoriesResultSchema>;
/** One accessory of the private V2 stream, keyed `x,y` (its first quarter). */
export const RoadAccessorySchema = Type.Object(
  {
    id: Type.String({ pattern: '^[0-9]+,[0-9]+$' }),
    ...quarter,
    accessory: RoadAccessoryKindSchema,
    quarterTurns,
    revision: Type.Integer({ minimum: 1 }),
  },
  { additionalProperties: false },
);
export type RoadAccessory = Static<typeof RoadAccessorySchema>;
export type StandingAccessory = Pick<RoadAccessory, 'quarterX' | 'quarterY' | 'accessory' | 'quarterTurns'>;
export const roadAccessoriesRequestIsValid = (value: unknown): value is RoadAccessoriesRequest =>
  Value.Check(RoadAccessoriesRequestSchema, value);

type World = { widthCells: number; heightCells: number };
type Cell = { cellX: number; cellY: number };
type Point = { x: number; y: number };
const key = (x: number, y: number) => `${x}:${y}`;
export const quarterKey = (q: RoadAccessoryQuarter) => key(q.quarterX, q.quarterY);
const wrapQuarter = (x: number, y: number, world: World): RoadAccessoryQuarter => ({
  quarterX: wrapCoordinate(x, world.widthCells * 4),
  quarterY: wrapCoordinate(y, world.heightCells * 4),
});
/** The cell that holds a quarter. */
export const quarterCell = (q: RoadAccessoryQuarter): Cell => ({
  cellX: Math.floor(q.quarterX / 4),
  cellY: Math.floor(q.quarterY / 4),
});
const alongX = (turns: number) => turns % 2 === 1;
/** The quarters an accessory covers, the one it is stored on first. */
export function roadAccessoryQuarters(item: StandingAccessory, world: World): RoadAccessoryQuarter[] {
  const { quarterX, quarterY } = item,
    first = { quarterX, quarterY };
  if (!isRoadBench(item.accessory)) return [first];
  const x = alongX(item.quarterTurns);
  return [first, wrapQuarter(quarterX + (x ? 1 : 0), quarterY + (x ? 0 : 1), world)];
}
/** Its middle, in (canonical, fractional) cell coordinates. */
export function roadAccessoryCentre(item: StandingAccessory, world: World): Cell {
  const half = isRoadBench(item.accessory) ? 0.5 : 0,
    x = alongX(item.quarterTurns);
  return {
    cellX: wrapCoordinate((item.quarterX + (x ? half : 0) - 1.5) / 4, world.widthCells),
    cellY: wrapCoordinate((item.quarterY + (x ? 0 : half) - 1.5) / 4, world.heightCells),
  };
}
/** Half sides of its footprint, in cells. */
export function roadAccessoryReach({ accessory, quarterTurns: turns }: StandingAccessory) {
  if (!isRoadBench(accessory)) return { x: 1 / 8, y: 1 / 8 };
  return alongX(turns) ? { x: 1 / 4, y: 1 / 8 } : { x: 1 / 8, y: 1 / 4 };
}
/** The equipment boxes (±1/8 cell, positions in eighths of a cell) that cover it for the navigation.
 * Those of a bench overlap: no path slips between two of them. */
export function roadAccessorySubPoints(item: StandingAccessory, world: World): Point[] {
  const x = alongX(item.quarterTurns);
  return (isRoadBench(item.accessory) ? [0, 1, 2] : [0]).map((step) => ({
    x: wrapCoordinate(2 * item.quarterX - 3 + (x ? step : 0), world.widthCells * 8),
    y: wrapCoordinate(2 * item.quarterY - 3 + (x ? 0 : step), world.heightCells * 8),
  }));
}

const DIRECTIONS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
/** How far the pointer snaps, in quarters. */
const SNAP = 2;
/** Half a door way, and half a quarter: closer than this, an accessory stands before the door. */
const DOOR_CLEARANCE = 1 / 16 + 1 / 8 - 1e-6;

/**
 * The places beside the roads of one village: the quarters of grass on both sides, four per side of
 * a cell. Computed once per change of the roads; a pointer sample looks at a few only.
 */
export class RoadAccessorySlots {
  /** Quarter → the directions (bits) from which the road is seen. */
  readonly #slots = new Map<string, RoadAccessoryQuarter & { sides: number }>();
  constructor(
    cells: readonly Cell[],
    readonly world: World,
    /** Doors kept clear (`buildingAccesses`). */
    doors: ReadonlyArray<Pick<BuildingAccess, 'outside' | 'normal'>> = [],
    /** Per road cell (`x:y`), the directions (bits) in which a path of the inhabitants joins it:
     * seen by the player only, the server does not know these paths. */
    paths: ReadonlyMap<string, number> = new Map(),
  ) {
    const roads = new Set(cells.map((c) => key(c.cellX, c.cellY))),
      road = (x: number, y: number) =>
        roads.has(key(wrapCoordinate(x, world.widthCells), wrapCoordinate(y, world.heightCells)));
    for (const { cellX, cellY } of cells)
      DIRECTIONS.forEach(([dx, dy], d) => {
        const [ex, ey] = DIRECTIONS[(d + 1) % 4]!,
          arm = road(cellX + dx, cellY + dy),
          // From the middle of the cell, in quarters.
          at = (out: number, along: number, sides: number) =>
            this.#add(4 * cellX + 1.5 + out * dx + along * ex, 4 * cellY + 1.5 + out * dy + along * ey, sides);
        const back = 1 << (d + 2) % 4;
        // The road leaves the cell on this side, or the grass follows it.
        if (!arm && !((paths.get(key(cellX, cellY)) ?? 0) & (1 << d)))
          for (const along of [-0.5, 0.5]) at(1.5, along, back);
        // The corner before the next direction is grass, but inside a paved block.
        if (!(arm && road(cellX + ex, cellY + ey) && road(cellX + dx + ex, cellY + dy + ey)))
          at(1.5, 1.5, back | (1 << (d + 3) % 4));
      });
    for (const door of doors) this.#open(door);
  }
  #add(x: number, y: number, side: number) {
    const q = wrapQuarter(x, y, this.world),
      known = this.#slots.get(quarterKey(q));
    if (known) known.sides |= side;
    else this.#slots.set(quarterKey(q), { ...q, sides: side });
  }
  /** Clears the grass between a door and the road of the cell it opens on. */
  #open({ outside, normal }: Pick<BuildingAccess, 'outside' | 'normal'>) {
    const { widthCells, heightCells } = this.world,
      cellX = wrapCoordinate(Math.floor(outside.cellX + 0.5), widthCells),
      cellY = wrapCoordinate(Math.floor(outside.cellY + 0.5), heightCells);
    for (let y = 4 * cellY; y < 4 * cellY + 4; y++)
      for (let x = 4 * cellX; x < 4 * cellX + 4; x++) {
        const dx = wrappedDistance((x - 1.5) / 4, outside.cellX, widthCells),
          dy = wrappedDistance((y - 1.5) / 4, outside.cellY, heightCells),
          ahead = dx * normal.x + dy * normal.y,
          beside = Math.abs(dx * normal.y - dy * normal.x);
        if (beside < DOOR_CLEARANCE && ahead < DOOR_CLEARANCE) this.#slots.delete(key(x, y));
      }
  }
  get size() {
    return this.#slots.size;
  }
  /** Whether an accessory may stand there, turned so; whatever stands there already. */
  stands(item: StandingAccessory): boolean {
    const quarters = roadAccessoryQuarters(item, this.world).map((q) => this.#slots.get(quarterKey(q)));
    if (quarters.some((slot) => !slot)) return false;
    if (quarters.length === 1) return true;
    // A bench faces the road or turns its back to it, never across.
    const facing = alongX(item.quarterTurns) ? 0b1010 : 0b0101;
    return (quarters[0]!.sides & quarters[1]!.sides & facing) !== 0;
  }
  /** Quarters within `radius` of a pointer (eighths of a cell). */
  near(point: Point, radius: number): RoadAccessoryQuarter[] {
    const { quarterX, quarterY } = this.quarterAt(point);
    return [...this.#slots.values()].filter(
      (q) =>
        Math.abs(wrappedDistance(q.quarterX, quarterX, this.world.widthCells * 4)) <= radius &&
        Math.abs(wrappedDistance(q.quarterY, quarterY, this.world.heightCells * 4)) <= radius,
    );
  }
  quarterAt(point: Point): RoadAccessoryQuarter {
    return wrapQuarter(Math.round(point.x / 2 + 1.5), Math.round(point.y / 2 + 1.5), this.world);
  }
  /** How a quarter round stands: its flat sides to the pieces it can join, else along the road. */
  quarterTurns(at: RoadAccessoryQuarter, kind: RoadAccessoryKind, standing: readonly StandingAccessory[]): number {
    const family = joinedFamily(kind),
      scores = DIRECTIONS.map(([dx, dy], d) => {
        const next = quarterKey(wrapQuarter(at.quarterX + dx, at.quarterY + dy, this.world)),
          piece = standing.find((a) => joinedFamily(a.accessory) === family && quarterKey(a) === next),
          opens =
            piece &&
            (!isQuarterRound(piece.accessory) ||
              [2, 3].some((side) => (side + piece.quarterTurns) % 4 === (d + 2) % 4));
        return (opens ? 10 : 0) + (this.#slots.has(next) ? 1 : 0);
      }),
      score = (turns: number) => scores[(2 + turns) % 4]! + scores[(3 + turns) % 4]!;
    return [0, 1, 2, 3].reduce((best, turns) => (score(turns) > score(best) ? turns : best), 0);
  }
  /** The free place closest to a pointer (eighths of a cell), or null when none is near. */
  snap(
    point: Point,
    bench: boolean,
    backwards: boolean,
    taken: ReadonlySet<string>,
    reach = SNAP,
  ): RoadAccessoryPlace | null {
    const px = point.x / 2 + 1.5,
      py = point.y / 2 + 1.5;
    let best: RoadAccessoryPlace | null = null,
      least = reach * reach;
    const offer = (x: number, y: number, slot: RoadAccessoryQuarter, turns: number) => {
      const d = (x - px) ** 2 + (y - py) ** 2;
      if (d >= least) return;
      least = d;
      best = { quarterX: slot.quarterX, quarterY: slot.quarterY, quarterTurns: turns };
    };
    const free = (x: number, y: number) => {
      const slot = this.#slots.get(quarterKey(wrapQuarter(x, y, this.world)));
      return slot && !taken.has(quarterKey(slot)) ? slot : null;
    };
    for (let y = Math.floor(py) - reach; y <= py + reach + 1; y++)
      for (let x = Math.floor(px) - reach; x <= px + reach + 1; x++) {
        const slot = free(x, y);
        if (!slot) continue;
        if (!bench) offer(x, y, slot, 0);
        else
          for (let d = 0; d < 4; d++) {
            if (!(slot.sides & (1 << d))) continue;
            // Laid along the road it touches: this quarter and the next one of the same side.
            const [ax, ay] = d % 2 ? [1, 0] : [0, 1],
              next = free(x + ax, y + ay);
            if (next && next.sides & (1 << d)) offer(x + ax / 2, y + ay / 2, slot, (d + (backwards ? 2 : 0)) % 4);
          }
      }
    return best;
  }
}

/** What a scene draws. `model`: the shape a hedge or a planter takes from its neighbours. */
export interface RoadAccessoryView extends Cell {
  /** `x:y` of the quarter it is stored on. */
  id: string;
  kind: RoadAccessoryKind;
  quarterTurns: number;
  model?: string;
}
export function roadAccessoryViews(items: readonly StandingAccessory[], world: World): RoadAccessoryView[] {
  const joined = new Map(
    plazaJoinedPieces({
      anchors: items
        .filter(({ accessory }) => joinedFamily(accessory))
        .map(({ accessory: kind, quarterX, quarterY, quarterTurns }) => ({
          column: quarterX,
          row: quarterY,
          span: 1 as const,
          element: { kind, quarterTurns },
        })),
    }).map((piece) => [key(piece.column, piece.row), piece]),
  );
  return items.map((item) => {
    const id = quarterKey(item),
      piece = joinedFamily(item.accessory) ? joined.get(id) : undefined,
      // Half a turn leaves a straight piece the same: one in two, so that the flowers do not repeat.
      half = piece?.shape === 'cube-droit' && (piece.column + piece.row) % 2 ? 2 : 0;
    return {
      ...roadAccessoryCentre(item, world),
      id,
      kind: item.accessory,
      quarterTurns: piece ? (piece.quarterTurns + half) % 4 : item.quarterTurns,
      ...(piece ? { model: `${piece.family}-${piece.shape}` } : {}),
    };
  });
}

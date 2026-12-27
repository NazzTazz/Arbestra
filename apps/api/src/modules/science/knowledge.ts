import { devTime } from '../operations/dev-timing.js';
import type { Kysely } from 'kysely';
import { depositRangeCells, withinDepositRange, type TravelCell } from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { normalizeCell, wrappedDelta } from '../worlds/coordinates.js';
import type { FeatureArea } from '../worlds/natural-features.js';

/** Optional canonical areas bound recorded places for point/chunk consultation.
 * Callers building a recognized route omit them and retain the whole graph. */
export async function knownGeography(
  db: Kysely<Database>,
  worldId: string,
  accountId: string,
  width: number,
  height: number,
  areas?: readonly FeatureArea[],
) {
  return devTime('knowledge', async () => {
    let recorded = db
      .selectFrom('sciencePlaces')
      .select(['cellX', 'cellY'])
      .where('worldId', '=', worldId)
      .where('accountId', '=', accountId);
    if (areas)
      recorded = recorded.where((eb) =>
        eb.or(
          areas.map((a) =>
            eb.and([
              eb('cellX', '>=', a.minX),
              eb('cellX', '<', a.maxX),
              eb('cellY', '>=', a.minY),
              eb('cellY', '<', a.maxY),
            ]),
          ),
        ),
      );
    const [places, villages, footprints] = await Promise.all([
      recorded.execute(),
      db
        .selectFrom('villages')
        .select(['id', 'anchorCellX', 'anchorCellY'])
        .where('worldId', '=', worldId)
        .where('ownerAccountId', '=', accountId)
        .execute(),
      db
        .selectFrom('worldCellOccupancies as o')
        .innerJoin('buildings as b', (j) => j.onRef('b.worldId', '=', 'o.worldId').onRef('b.id', '=', 'o.buildingId'))
        .innerJoin('villages as v', (j) => j.onRef('v.worldId', '=', 'b.worldId').onRef('v.id', '=', 'b.villageId'))
        .select(['o.cellX', 'o.cellY'])
        .where('o.worldId', '=', worldId)
        .where('v.ownerAccountId', '=', accountId)
        .where('o.pendingExpansionId', 'is', null)
        .where((eb) =>
          eb.or([
            eb('b.status', '=', 'completed'),
            eb.and([eb('b.buildingType', '=', 'town-hall'), eb('b.targetLevel', 'is not', null)]),
          ]),
        )
        .execute(),
    ]);
    const cells = new Set(places.map((p) => `${p.cellX}:${p.cellY}`));
    // Read-only fallback allows the streamer to race the first village snapshot.
    const initial = (p: TravelCell) =>
      villages.some((v) => {
        const dx = wrappedDelta(p.cellX, v.anchorCellX, width),
          dy = wrappedDelta(p.cellY, v.anchorCellY, height);
        return dx >= -32 && dx < 32 && dy >= -32 && dy < 32;
      });
    const world = { widthCells: width, heightCells: height };
    // One cell is compared with each footprint; whole chunks share a map of the cells in reach.
    let asked = 0,
      reached: Uint8Array | undefined;
    const inReach = (p: TravelCell) => {
      if (++asked <= 16) return withinDepositRange(footprints, p, world);
      reached ??= depositRangeCells(footprints, world);
      return reached[normalizeCell(p.cellY, height) * width + normalizeCell(p.cellX, width)] === 1;
    };
    return {
      villages,
      cells,
      known: (p: TravelCell) => cells.has(`${p.cellX}:${p.cellY}`) || initial(p) || inReach(p),
    };
  });
}

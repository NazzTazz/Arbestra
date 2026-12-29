import { neverStopped } from '../science/visits.js';
import { infrastructurePlanSurface, spawnPathSurfaces, type SpawnSurface, type TravelCell } from '@arbestra/contracts';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../../database/schema.js';

/** Private server snapshot. Never serialize routes or resource reservations into
 * the arrival map. No economy reconciliation, locking or writes. */
export async function spawnSpatialState(db: Kysely<Database>, worldId: string) {
  const result: SpawnSurface[] = [];
  const walkBlockedSurfaces: SpawnSurface[] = [];
  const occupants = await db
    .selectFrom('worldCellOccupancies')
    .leftJoin('worldFeatures', (join) =>
      join
        .onRef('worldFeatures.worldId', '=', 'worldCellOccupancies.worldId')
        .onRef('worldFeatures.id', '=', 'worldCellOccupancies.featureId'),
    )
    .select([
      'cellX',
      'cellY',
      'buildingId',
      'pendingExpansionId',
      'worldFeatures.featureTypeCode',
      'worldFeatures.state',
    ])
    .where('worldCellOccupancies.worldId', '=', worldId)
    .execute();
  for (const c of occupants)
    if (c.buildingId || c.pendingExpansionId || c.featureTypeCode !== 'woodland' || c.state === 'reserved') {
      const surface = { x: c.cellX, y: c.cellY, halfWidth: 0.5, halfHeight: 0.5 };
      result.push(surface);
      walkBlockedSurfaces.push(surface);
    }
  const plans = await db.selectFrom('villageInfrastructure').select('plan').where('worldId', '=', worldId).execute();
  for (const { plan } of plans) {
    for (const p of infrastructurePlanSurface(plan, { widthCells: 512, heightCells: 256 }).values())
      if (p.material !== 'none' || p.border)
        result.push({ x: p.x / 16, y: p.y / 16, halfWidth: 1 / 32, halfHeight: 1 / 32 });
    for (const e of plan.equipment) {
      const surface = { x: e.x / 8, y: e.y / 8, halfWidth: 0.125, halfHeight: 0.125 };
      result.push(surface);
      walkBlockedSurfaces.push(surface);
    }
  }
  const protect = (path: readonly TravelCell[] | null) => {
    if (path)
      result.push(
        ...spawnPathSurfaces(
          path.map((p) => ({ x: p.cellX, y: p.cellY })),
          512,
          256,
        ),
      );
  };
  // Convoys and science keep their route; a village trip has none to protect.
  const activities = await db
    .selectFrom('scienceActivities')
    .select('pathCells')
    .where('worldId', '=', worldId)
    .where('status', '=', 'in-progress')
    .where(neverStopped)
    .execute();
  for (const row of activities) protect(row.pathCells);
  const trades = await db
    .selectFrom('tradeJourneys')
    .select('path')
    .where('worldId', '=', worldId)
    .where('returnsAt', '>', sql<Date>`statement_timestamp()`)
    .execute();
  for (const row of trades) protect(row.path);
  // Reserved wood can still have feature.state=available while workers are away.
  const reserved = await db
    .selectFrom('woodlandDeposits')
    .select(['cellX', 'cellY'])
    .where('worldId', '=', worldId)
    .where('reservedAmount', '>', '0')
    .execute();
  for (const c of reserved) {
    const surface = { x: c.cellX, y: c.cellY, halfWidth: 0.5, halfHeight: 0.5 };
    result.push(surface);
    walkBlockedSurfaces.push(surface);
  }
  // Shared roads and mission passages forbid placing a building/deposit on top;
  // their presence does not by itself close that ground to pedestrian traffic.
  return { protectedSurfaces: result, walkBlockedSurfaces };
}

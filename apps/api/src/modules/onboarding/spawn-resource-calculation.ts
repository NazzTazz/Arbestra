import {
  canWalkSpawnSegment,
  type SpawnAccessField,
  buildingAccesses,
  poseStarterElement,
  type SpawnPoint,
} from '@arbestra/contracts';
import { STARTER_KIT } from './starter-kit.js';

export function starterTownHallAccesses(point: SpawnPoint, turns: number) {
  const hall = poseStarterElement(STARTER_KIT.elements.find((b) => b.type === 'town-hall')!, point, turns);
  const accesses = buildingAccesses(
    {
      world: { widthCells: 512, heightCells: 256 },
      cells: hall.cells.map((c) => ({
        ...c,
        footprint: { buildingId: 'starter-hall' },
        building: c.role === 'anchor' ? { ...hall, id: 'starter-hall' } : null,
      })),
    },
    'starter-hall',
  );
  return accesses;
}
export function starterTownHallExits(point: SpawnPoint, turns: number, passage?: SpawnAccessField): SpawnPoint[][] {
  return starterTownHallAccesses(point, turns)
    .filter(
      (a) =>
        !passage ||
        canWalkSpawnSegment(
          passage,
          { x: a.position.cellX, y: a.position.cellY },
          { x: a.outside.cellX, y: a.outside.cellY },
        ),
    )
    .map((access) => [
      point,
      access.normal.x ? { x: point.x, y: access.outside.cellY } : { x: access.outside.cellX, y: point.y },
      { x: access.outside.cellX, y: access.outside.cellY },
    ]);
}

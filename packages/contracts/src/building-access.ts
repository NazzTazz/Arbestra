import { rotateSpawnPoint } from './spawn-map.js';
import type { VillageState } from './villages.js';
import type { TravelCell } from './travel-paths.js';
import { wrapCoordinate, wrappedDistance } from './infrastructure.js';
export interface BuildingAccess {
  id: string;
  position: TravelCell;
  outside: TravelCell;
  normal: { x: number; y: number };
  width: number;
  principal: boolean;
}
export interface BuildingAccessState {
  world: Pick<VillageState['world'], 'widthCells' | 'heightCells'>;
  cells: ReadonlyArray<
    Pick<VillageState['cells'][number], 'cellX' | 'cellY'> & {
      building: Pick<
        NonNullable<VillageState['cells'][number]['building']>,
        'id' | 'type' | 'quarterTurns' | 'visualLayout' | 'accesses'
      > | null;
      footprint: { buildingId: string } | null;
    }
  >;
}
/** Recipe offsets are in cells, relative to the unrotated footprint centre. */
export function buildingAccesses(state: BuildingAccessState, buildingId: string): BuildingAccess[] {
  const anchor = state.cells.find((c) => c.building?.id === buildingId);
  if (!anchor?.building) return [];
  return accessesOf(
    state.world,
    anchor,
    anchor.building,
    state.cells.filter((c) => c.footprint?.buildingId === buildingId),
  );
}
/** `buildingAccesses` of every building, in cell order: the cells are read twice, not twice per building. */
export function allBuildingAccesses(state: BuildingAccessState): BuildingAccess[] {
  const footprints = new Map<string, AccessCell[]>();
  for (const cell of state.cells) {
    if (!cell.footprint) continue;
    const cells = footprints.get(cell.footprint.buildingId);
    if (cells) cells.push(cell);
    else footprints.set(cell.footprint.buildingId, [cell]);
  }
  return state.cells.flatMap((c) =>
    c.building ? accessesOf(state.world, c, c.building, footprints.get(c.building.id) ?? []) : [],
  );
}
type AccessCell = BuildingAccessState['cells'][number];
function accessesOf(
  world: BuildingAccessState['world'],
  anchor: AccessCell,
  b: NonNullable<AccessCell['building']>,
  cells: readonly AccessCell[],
): BuildingAccess[] {
  const xs = (cells.length ? cells : [anchor]).map((c) => wrappedDistance(c.cellX, anchor.cellX, world.widthCells));
  const ys = (cells.length ? cells : [anchor]).map((c) => wrappedDistance(c.cellY, anchor.cellY, world.heightCells));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2,
    cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const halfX = (Math.max(...xs) - Math.min(...xs) + 1) / 2,
    halfY = (Math.max(...ys) - Math.min(...ys) + 1) / 2;
  const turn = b.quarterTurns ?? b.visualLayout?.quarterTurns ?? 0;
  const rotate = (x: number, y: number) => rotateSpawnPoint({ x, y }, turn);
  const at = (x: number, y: number): TravelCell => ({
    cellX: wrapCoordinate(anchor.cellX + cx + x, world.widthCells),
    cellY: wrapCoordinate(anchor.cellY + cy + y, world.heightCells),
  });
  const definitions = b.accesses?.length
    ? b.accesses
    : (() => {
        const face = b.visualLayout?.entranceFace ?? '-z';
        const n = face.endsWith('x')
          ? { x: face.startsWith('-') ? -1 : 1, y: 0 }
          : { x: 0, y: face.startsWith('-') ? -1 : 1 };
        const half = n.x ? (turn % 2 ? halfY : halfX) : turn % 2 ? halfX : halfY;
        const bodyHalf =
          b.type === 'dwelling'
            ? 0.336
            : b.type === 'town-hall'
              ? b.visualLayout
                ? face.endsWith('x')
                  ? 0.448
                  : 0.896
                : 0.416
              : half * 0.8;
        const offset = b.visualLayout?.offset ?? [0, 0];
        const factoryDoor = b.type === 'dwelling' || (b.type === 'town-hall' && Boolean(b.visualLayout));
        return [
          {
            id: 'main',
            x: n.x * bodyHalf + offset[0] / 2.5,
            y: n.y * bodyHalf + offset[1] / 2.5,
            dx: n.x,
            dy: n.y,
            width: factoryDoor ? 0.224 : 0.25,
            principal: true,
          },
        ];
      })();
  return definitions
    .map((access) => {
      const p = rotate(access.x, access.y),
        n = rotate(access.dx, access.dy);
      const edge = n.x ? halfX : halfY,
        positionOnNormal = p.x * n.x + p.y * n.y;
      const clearance = b.type === 'town-hall' && !b.visualLayout ? Math.max(edge, 0.75) : edge;
      const outside = Math.ceil((Math.max(clearance, positionOnNormal) + 0.125) * 8) / 8 - positionOnNormal;
      return {
        id: access.id,
        position: at(p.x, p.y),
        outside: at(p.x + n.x * outside, p.y + n.y * outside),
        normal: n,
        width: access.width,
        principal: access.principal,
      };
    })
    .sort((a, b) => Number(b.principal) - Number(a.principal) || a.id.localeCompare(b.id));
}

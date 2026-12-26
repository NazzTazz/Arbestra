import type { VillageCell } from '@arbestra/contracts';

const NONE: readonly VillageCell[] = [];

/** The cells of one published village, sorted once by building and by id.
 * Published cells are replaced, never mutated: a new array asks for a new index. */
export class VillageCellIndex {
  readonly #footprints = new Map<string, VillageCell[]>();
  readonly #anchors = new Map<string, VillageCell>();
  readonly #occupied = new Map<string, VillageCell>();
  constructor(readonly cells: readonly VillageCell[]) {
    for (const cell of cells) {
      if (cell.building && !this.#anchors.has(cell.building.id)) this.#anchors.set(cell.building.id, cell);
      if (cell.building || cell.footprint) this.#occupied.set(cell.id, cell);
      if (!cell.footprint) continue;
      const footprint = this.#footprints.get(cell.footprint.buildingId);
      if (footprint) footprint.push(cell);
      else this.#footprints.set(cell.footprint.buildingId, [cell]);
    }
  }
  /** Cells a building stands on, in published order; empty when none is published. */
  footprint(buildingId: string): readonly VillageCell[] {
    return this.#footprints.get(buildingId) ?? NONE;
  }
  /** The cell that carries the building. */
  anchor(buildingId: string): VillageCell | undefined {
    return this.#anchors.get(buildingId);
  }
  /** A cell with a building or a footprint, by its id. */
  occupied(cellId: string): VillageCell | undefined {
    return this.#occupied.get(cellId);
  }
}

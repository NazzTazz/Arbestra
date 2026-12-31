import { withinBuildReach, withinDepositRange, type VillageState } from '@arbestra/contracts';
import { reachSources } from '../ui/terraform-refusals';
import { cellKey, type Cell } from './construction-selection';
import type { HarvestMode } from './halo-marker';

/**
 * What the wood tool may do with a known grove, as the server decides it
 * (`depositAccess`): `in`, it takes the order; `survey`, too far to cut until a
 * cartographer has surveyed the place (Geography 1); `out`, nothing.
 */
export type WoodReachTier = 'in' | 'survey' | 'out';

const CUT = 1,
  CLEAR = 2;

/**
 * Asked for every grove in view each time the halos are offered: a grove is
 * measured once, against the village's buildings, and again only when the
 * buildings or the surveyed places change.
 */
export class WoodReach {
  #cells: VillageState['cells'] | null = null;
  #surveyed: unknown = null;
  #signature = '';
  #sources: Cell[] = [];
  #places = new Set<string>();
  #world = { widthCells: 1, heightCells: 1 };
  readonly #known = new Map<string, number>();
  /** Groves measured since the start, for tests. */
  measured = 0;

  observe(state: Pick<VillageState, 'cells' | 'world' | 'science'>): void {
    const surveyed = state.science?.surveyed;
    if (state.cells === this.#cells && surveyed === this.#surveyed) return;
    this.#cells = state.cells;
    this.#surveyed = surveyed;
    const sources = reachSources(state),
      signature = [
        state.world.id,
        sources.map(cellKey).sort().join(),
        (surveyed ?? []).map(cellKey).sort().join(),
      ].join('|');
    if (signature === this.#signature) return;
    this.#signature = signature;
    this.#sources = sources;
    this.#places = new Set((surveyed ?? []).map(cellKey));
    this.#world = state.world;
    this.#known.clear();
  }

  tier(cell: Cell, mode: HarvestMode): WoodReachTier {
    const key = cellKey(cell);
    let reach = this.#known.get(key);
    if (reach === undefined) {
      this.measured++;
      reach =
        (this.#places.has(key) || withinDepositRange(this.#sources, cell, this.#world) ? CUT : 0) |
        (withinBuildReach(cell, this.#sources, this.#world) ? CLEAR : 0);
      this.#known.set(key, reach);
    }
    if (mode === 'clear') return reach & CLEAR ? 'in' : 'out';
    return reach & CUT ? 'in' : 'survey';
  }
}

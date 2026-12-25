import { wrappedDistance } from './infrastructure.js';
import type { TravelCell } from './travel-paths.js';

/**
 * How long a village trip lasts (docs/SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md, decision 27): one second
 * per cell as the crow flies, √2 for a diagonal one, on the torus. Neither roads, relief nor obstacles
 * count: no route is searched, and the way the inhabitants take is drawn by the browser.
 *
 * Previews, sheets and departures all use this function, so a trip lasts what was announced. Trips
 * between players (trade, expeditions, combat) and local science keep the server's exact route.
 */
export interface TripWorld {
  widthCells: number;
  heightCells: number;
}

/** Work on one plot of a garden tour. */
export const GARDEN_PLOT_WORK_MS = 60_000;

/** One way between two cells, in whole milliseconds. */
export function villageTripMs(from: TravelCell, to: TravelCell, world: TripWorld): number {
  const dx = Math.abs(wrappedDistance(to.cellX, from.cellX, world.widthCells)),
    dy = Math.abs(wrappedDistance(to.cellY, from.cellY, world.heightCells));
  return Math.round((Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)) * 1000);
}

/** A garden tour in the order of its plots: each leg, the work on each plot, then the way home. The
 * paths stay empty: the browser draws them. Null without any plot. */
export function planVillageGardenTour(home: TravelCell, plots: readonly TravelCell[], world: TripWorld) {
  let previous = home,
    elapsed = 0;
  const stops = plots.map(({ cellX, cellY }) => {
    const plot = { cellX, cellY },
      arrivesAfterMs = elapsed + villageTripMs(previous, plot, world);
    elapsed = arrivesAfterMs + GARDEN_PLOT_WORK_MS;
    previous = plot;
    return { ...plot, path: [] as TravelCell[], arrivesAfterMs, workEndsAfterMs: elapsed };
  });
  if (!stops.length) return null;
  return { stops, returnPath: [] as TravelCell[], durationMs: elapsed + villageTripMs(previous, home, world) };
}

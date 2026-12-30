export const TERRAIN_STREAMING = {
  detailRadiusCells: 48,
  fadeCells: 8,
  graphicChunks: 17,
  cachedChunks: 64,
  batchChunks: 4,
  concurrentBatches: 2,
  coalesceMs: 100,
  freshnessMs: 5000,
  requestTimeoutMs: 30000,
  admissionMs: 1,
  /** While this many units of the view wait to be built, a frame gives them up to that long
   * (admissionBudget): a view that travels asks for three times what 1 ms builds. */
  admissionBacklogUnits: 64,
  admissionBacklogMs: 4,
  renderUnitCells: 4,
  /** Evicted meshes disposed per frame, and the time it may take (one at least):
   * each disposal searches the scene's mesh list, and one chunk holds hundreds. */
  disposalsPerFrame: 32,
  disposalMs: 2,
  /** Evicted chunks awaiting disposal at most; beyond, the oldest goes at once. A chunk keeps its
   * meshes and geometries until then, up to 6 MB each measured: a chunk border evicts a column of
   * them, five at most, and a view that jumps would have held sixteen, 98 MB, for some 160 frames. */
  retiredChunks: 8,
} as const;
export function coverage(width: number, height: number, size: number): { radius: number; ring: number } {
  // This bounds detailed chunk residency, not the visible geographic horizon.
  let radius = Math.max(1, Math.min(TERRAIN_STREAMING.detailRadiusCells, Math.floor(Math.min(width, height) / 4) - 1)),
    ring = 1;
  const demandLimit = Math.min(64, TERRAIN_STREAMING.cachedChunks);
  while ((Math.ceil((2 * radius) / size) + 3) ** 2 > demandLimit && ring > 0) ring--;
  while ((Math.ceil((2 * radius) / size) + 1 + 2 * ring) ** 2 > demandLimit && radius > 1) radius--;
  while ((Math.ceil((2 * radius) / size) + 1) ** 2 > TERRAIN_STREAMING.graphicChunks - 1 && radius > 1) radius--;
  return { radius, ring };
}
/**
 * The time a frame gives to building terrain units, from how many of the view wait. A unit of
 * ground costs 2.6 ms on the slowest machine measured (29 December 2026), so 1 ms built one every
 * other frame: 13 a second, a band 13 cells wide for a view that travels 16 cells a second, and
 * hundreds of visible units waiting for as long as it travelled. A few waiting units (an edit, a
 * turn of the view) keep the 1 ms that never shows in a frame.
 */
export function admissionBudget(queued: number): number {
  const { admissionMs, admissionBacklogMs, admissionBacklogUnits } = TERRAIN_STREAMING;
  return admissionMs + (admissionBacklogMs - admissionMs) * Math.max(0, Math.min(1, queued / admissionBacklogUnits));
}

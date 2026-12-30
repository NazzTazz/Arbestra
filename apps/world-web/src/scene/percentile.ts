/**
 * The 95th percentile of a window of measures (0 for none). A native numeric sort: sorted through a
 * comparator, the five windows of 3 600 frames the scene reports each second cost 20 to 45 ms on the
 * slowest machine measured, a hitch a second for every player (ticket 34, 30 December 2026).
 */
export function percentile(values: readonly number[]): number {
  if (!values.length) return 0;
  return Float64Array.from(values).sort()[Math.floor((values.length - 1) * 0.95)]!;
}

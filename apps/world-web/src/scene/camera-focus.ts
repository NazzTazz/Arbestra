import type { Cell } from './construction-selection';
import { delta, normalize } from './world-space';
/** Canonical interpolation remains continuous when the local Babylon frame rebases. */
/** The turn that brings a direction of the map (x to the east, y to the south) to the top of the screen, the short way. */
export function turnTowards(alpha: number, direction: { x: number; y: number }): number {
  const turn = Math.atan2(-direction.y, -direction.x) - alpha;
  return Math.atan2(Math.sin(turn), Math.cos(turn));
}
export function cameraFocusAt(from: Cell, to: Cell, width: number, height: number, progress: number) {
  const t = Math.max(0, Math.min(1, progress)),
    eased = t * t * (3 - 2 * t);
  return {
    cellX: normalize(from.cellX + delta(to.cellX, from.cellX, width) * eased, width),
    cellY: normalize(from.cellY + delta(to.cellY, from.cellY, height) * eased, height),
    eased,
  };
}
/** Height of the target of a view close to the ground: the rule a focus ends on (camera focus of the scene). */
export const targetHeight = (ground: number, lift = 0) => Math.max(0.45, ground + 0.35) + lift;
/**
 * A view close to the ground keeps above it while it travels: its target follows the highest ground
 * read under the view (the target, the eye, halfway), eased over `ease` ms so that a step of the
 * relief is climbed, not jumped. Its height stayed the one of the place focused, and the eye went
 * through the first hill (recette of 29 December 2026). No ground read yet: nothing moves.
 */
export function followGround(
  current: number,
  grounds: ReadonlyArray<number | null | undefined>,
  lift: number,
  elapsedMs: number,
  ease = 180,
): number {
  let ground: number | null = null;
  for (const height of grounds)
    if (height !== null && height !== undefined) ground = Math.max(ground ?? height, height);
  if (ground === null) return current;
  return current + (targetHeight(ground, lift) - current) * (1 - Math.exp(-Math.max(0, elapsedMs) / ease));
}

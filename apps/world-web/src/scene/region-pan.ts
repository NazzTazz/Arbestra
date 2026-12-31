/** How the region view moves under a finger, a mouse or an edge chevron. Pure and O(1): read at every frame. */

/** Babylon's own, kept by the village view. */
export const VILLAGE_PAN = { sensibility: 105, inertia: 0.9, depth: 1 };
/** Shorter than Babylon's 0.9: the ground stays under the finger instead of catching up with it. */
const REGION_INERTIA = 0.72;

/** World units under one CSS pixel at the centre of the view. */
export function unitsPerPixel(radius: number, fov: number, height: number): number {
  return (2 * radius * Math.tan(fov / 2)) / Math.max(1, height);
}

/**
 * What Babylon needs for the ground to follow the pointer. It divides the move by the sensibility and
 * spreads it over frames (their sum is 1 / (1 - inertia)); it also shortens a vertical move by sin(beta),
 * down to nothing from straight above, while the tilt of the ground asks for 1 / cos(beta).
 */
export function regionPan(camera: { radius: number; fov: number; beta: number }, height: number): typeof VILLAGE_PAN {
  return {
    sensibility: 1 / (unitsPerPixel(camera.radius, camera.fov, height) * (1 - REGION_INERTIA)),
    inertia: REGION_INERTIA,
    depth: 1 / Math.max(0.01, Math.sin(camera.beta) * Math.cos(camera.beta)),
  };
}

export type PanEdge = 'up' | 'down' | 'left' | 'right';
const EDGES: Record<PanEdge, { right: number; ahead: number }> = {
  up: { right: 0, ahead: 1 },
  down: { right: 0, ahead: -1 },
  left: { right: -1, ahead: 0 },
  right: { right: 1, ahead: 0 },
};
/** Heights of the view per second: the further the camera, the faster it goes over the ground. */
const EDGE_SPEED = 0.8;
const EDGE_RAMP_MS = 400;
/** After a long frame, a small step rather than a jump. */
const LONGEST_STEP_MS = 100;

/** The step of one frame towards an edge, `heldMs` after it began. */
export function edgeStep(
  edge: PanEdge,
  camera: { radius: number; fov: number; alpha: number },
  heldMs: number,
  elapsedMs: number,
): { x: number; z: number } {
  const { right, ahead } = EDGES[edge],
    ramp = Math.min(1, Math.max(0, heldMs) / EDGE_RAMP_MS),
    step =
      unitsPerPixel(camera.radius, camera.fov, 1) *
      EDGE_SPEED *
      ramp *
      (Math.min(LONGEST_STEP_MS, Math.max(0, elapsedMs)) / 1000),
    cos = Math.cos(camera.alpha),
    sin = Math.sin(camera.alpha);
  return { x: (-sin * right - cos * ahead) * step, z: (cos * right - sin * ahead) * step };
}

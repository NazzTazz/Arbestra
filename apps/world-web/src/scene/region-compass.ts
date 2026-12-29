/**
 * The compass of the region view (Tristan, 29 December, #154). A torus has no north: what it has is two
 * equators, the great one half-way up the map and the small one along its edge. One end of the needle
 * always shows the way to each; the other axis only has the way the world turns, towards growing x.
 */
export interface CompassReading {
  /** Clockwise turn on screen of the direction of growing y, in degrees. */
  turn: number;
  /** The great equator is towards growing y; otherwise the needle is reversed. */
  ahead: boolean;
  /** Place of the cell looked at: 0 on the small equator, 1 on the great one. */
  place: number;
}

/** `alpha`: the camera's, on the plane where x and y of the map are x and z of the scene. */
export function readCompass(alpha: number, cellY: number, heightCells: number): CompassReading {
  const half = heightCells / 2,
    y = ((cellY % heightCells) + heightCells) % heightCells;
  return {
    turn: ((alpha + Math.PI / 2) * 180) / Math.PI,
    ahead: y < half,
    place: 1 - Math.abs(y - half) / half,
  };
}

/** Too close to tell apart on a dial of about a hundred pixels. */
export const sameReading = (a: CompassReading | null, b: CompassReading): boolean =>
  !!a && a.ahead === b.ahead && Math.abs(a.turn - b.turn) < 0.1 && Math.abs(a.place - b.place) < 0.002;

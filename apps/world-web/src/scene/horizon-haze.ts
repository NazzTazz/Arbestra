import type { Rgb } from './sky-light';

/**
 * Distance fades into the sky (ticket 161): the far sheet and the villages on it end in the colour of
 * the horizon, not at an edge. The scene's linear fog, computed by every material already: no pass
 * and no work per village. Units from the camera; to tune by eye.
 */
export const HORIZON_HAZE = { start: 280, radiusFactor: 2, end: 800, margin: 40, minimumDepth: 140 } as const;

/** Where the fog starts and ends for a camera radius: the target and its surroundings stay clear. */
export function hazeRange(radius: number): { start: number; end: number } {
  const end = Math.hypot(radius, HORIZON_HAZE.end) + HORIZON_HAZE.margin,
    start = Math.max(HORIZON_HAZE.start, radius * HORIZON_HAZE.radiusFactor);
  return { start: Math.min(end - HORIZON_HAZE.minimumDepth, start), end };
}

/**
 * What a fully fogged pixel shows once the scene's image processing has run over it, exposure then
 * contrast, as Babylon's shader does (imageProcessingFunctions): the clear colour, which skips that
 * processing, has to be this for the ground to meet the sky.
 */
export function displayedColor(rgb: Rgb, exposure: number, contrast: number): Rgb {
  const shown = (value: number) => {
    const c = Math.min(1, Math.pow(Math.pow(value, 2.2) * exposure, 1 / 2.2));
    return contrast < 1 ? 0.5 + (c - 0.5) * contrast : c + (contrast - 1) * (c * c * (3 - 2 * c) - c);
  };
  return [shown(rgb[0]), shown(rgb[1]), shown(rgb[2])];
}

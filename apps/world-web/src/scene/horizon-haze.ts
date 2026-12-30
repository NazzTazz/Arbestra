import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import '@babylonjs/core/Shaders/ShadersInclude/fogFragmentDeclaration';
import type { Rgb } from './sky-light';

/**
 * Distance fades into the sky (ticket 161): the far sheet and the villages on it end in the colour of
 * the horizon, not at an edge. The scene's linear fog, computed by every material already: no pass
 * and no work per village. Units ahead of the camera (flattenHorizon); to tune by eye.
 */
export const HORIZON_HAZE = { start: 280, radiusFactor: 2, end: 800, margin: 40, minimumDepth: 140 } as const;

const FROM_THE_EYE = 'float fogDistance=length(vFogDistance);',
  AHEAD = 'float fogDistance=abs(vFogDistance.z);';

/**
 * Babylon measures its fog from the eye: over a flat ground seen from above, the haze ended on a
 * circle and the horizon read as the limb of a planet, which a torus has not. Measured ahead of the
 * camera, it ends on a straight line across the screen. One include, shared by every material: to
 * call before the first of them compiles. False when Babylon's include no longer has the line to
 * replace (an upgrade): the fog is then left as it comes.
 */
export function flattenHorizon(): boolean {
  const includes = ShaderStore.IncludesShadersStore,
    source = includes.fogFragmentDeclaration;
  if (!source) return false;
  if (source.includes(AHEAD)) return true;
  if (!source.includes(FROM_THE_EYE)) return false;
  includes.fogFragmentDeclaration = source.replace(FROM_THE_EYE, AHEAD);
  return true;
}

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

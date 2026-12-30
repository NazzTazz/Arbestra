import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { smokeHeading } from './horizon-smoke-heading';
import { CELL_UNITS, delta } from './world-space';
import type { Scene } from '@babylonjs/core/scene';

/** Scene units: a cell is 2.5. Far enough to stand on the horizon, low enough for its top to stay in
 * the view of « Regarder par là », its foot below the edge of the ground. */
export const HORIZON_SMOKE = { distance: 260, width: 34, height: 62, sunk: 14 } as const;
/** Cells past the last building of the village: the smoke is whole up to `from`, gone at `to`.
 * It is seen from home, and walking the view towards it never reaches it. `told`: what is left of it
 * when the player is told so, while it still thins out before their eyes. */
export const SMOKE_FADE = { from: 32, to: 64, told: 0.5 } as const;

/** How far the buildings of a village stand from its anchor, in cells. Once per change of its cells. */
export function villageReach(
  cells: readonly { cellX: number; cellY: number; building?: unknown; footprint?: unknown }[],
  anchor: { cellX: number; cellY: number },
  width: number,
  height: number,
): number {
  let reach = 0;
  for (const cell of cells)
    if (cell.building || cell.footprint)
      reach = Math.max(
        reach,
        Math.hypot(delta(cell.cellX, anchor.cellX, width), delta(cell.cellY, anchor.cellY, height)),
      );
  return reach;
}

const DAY = new Color3(0.86, 0.85, 0.84),
  NIGHT = new Color3(0.56, 0.57, 0.62);
const VERTEX = `precision highp float;
  attribute vec3 position; attribute vec2 uv;
  uniform mat4 worldViewProjection; varying vec2 vUV;
  void main() { vUV = uv; gl_Position = worldViewProjection * vec4(position, 1.); }`;
/** A thin thread that sways, widens and frays as it climbs. */
const FRAGMENT = `precision highp float;
  varying vec2 vUV; uniform float time; uniform vec3 tint; uniform float strength; uniform float fire;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
  }
  void main() {
    float h = vUV.y, up = h * 5. - time * .22;
    float sway = (noise(vec2(up * .55, 3.)) - .5) * .42 * h + .16 * h * h;
    float across = abs(vUV.x - .4 - sway), width = .05 + .17 * h;
    float body = 1. - smoothstep(width * .25, width, across);
    float puffs = .55 + .45 * noise(vec2(vUV.x * 9., up * 2.6)) + .25 * noise(vec2(vUV.x * 21., up * 6.)) - .12;
    float fade = smoothstep(0., .05, h) * pow(1. - h, .8);
    float alpha = body * puffs * fade * strength;
    if (alpha < .004) discard;
    float glow = fire * (.85 + .15 * noise(vec2(time * 3., 0.))) * (1. - smoothstep(.2, .5, h));
    gl_FragColor = vec4(mix(tint, vec3(1., .5, .2), glow), alpha);
  }`;

/** The smoke of a neighbour never met. Only its direction is known, and only that is shown: it stands
 * on the line that leaves the village that way, always as far ahead of the view, and thins out once
 * the view has left the village. One draw, built at the first smoke. */
export class HorizonSmoke {
  #mesh: Mesh | null = null;
  #material: ShaderMaterial | null = null;
  #heading: { x: number; y: number } | null = null;
  #direction: number | null = null;
  #presence = 1;
  #lostTold = false;

  constructor(private readonly scene: Scene) {}

  get active(): boolean {
    return this.#mesh?.isEnabled() ?? false;
  }

  /** Whether a smoke is to be drawn: the scene skips its own sums without one. */
  get wanted(): boolean {
    return this.#heading !== null;
  }

  /** 1 seen from the village, 0 once the view has gone too far from it. */
  get presence(): number {
    return this.#presence;
  }

  set(direction: number | null): void {
    // Another smoke is another tale: the word about losing it may be said again.
    if (direction !== this.#direction) this.#lostTold = false;
    this.#direction = direction;
    this.#heading = direction === null ? null : smokeHeading(direction);
    if (this.#heading && !this.#mesh) this.#build();
    if (!this.#heading) this.#mesh?.setEnabled(false);
  }

  /** Every frame: a few numbers. `from`: where the camera looks. `home`: the anchor of the village
   * in the scene, `reach` how far its buildings stand from it, in cells. Returns true once per smoke,
   * the first time it thins out for a view that walks its way. */
  update(
    now: number,
    from: { x: number; z: number },
    shown: boolean,
    night: boolean,
    home?: { x: number; z: number } | null,
    reach = 0,
  ): boolean {
    const mesh = this.#mesh,
      heading = this.#heading;
    if (!mesh || !heading) return false;
    let footX = from.x,
      footZ = from.z,
      lost = false;
    this.#presence = 1;
    if (home) {
      const dx = from.x - home.x,
        dz = from.z - home.z,
        along = dx * heading.x + dz * heading.y,
        away = Math.hypot(dx, dz) / CELL_UNITS - reach;
      this.#presence = 1 - Math.min(1, Math.max(0, (away - SMOKE_FADE.from) / (SMOKE_FADE.to - SMOKE_FADE.from)));
      // On the line that leaves the village: stepping aside does not carry the smoke along.
      footX = home.x + heading.x * along;
      footZ = home.z + heading.y * along;
      // Half gone, and the view went more towards it than sideways.
      lost = shown && this.#presence <= SMOKE_FADE.told && along * along * 2 > dx * dx + dz * dz && along > 0;
    }
    shown &&= this.#presence > 0;
    if (mesh.isEnabled() !== shown) mesh.setEnabled(shown);
    const tell = lost && !this.#lostTold;
    if (tell) this.#lostTold = true;
    if (!shown) return tell;
    const { distance, height, sunk } = HORIZON_SMOKE,
      eye = this.scene.activeCamera?.globalPosition;
    mesh.position.set(footX + heading.x * distance, height / 2 - sunk, footZ + heading.y * distance);
    if (eye) mesh.rotation.y = Math.atan2(mesh.position.x - eye.x, mesh.position.z - eye.z);
    this.#material!.setFloat('time', (now / 1000) % 3600);
    this.#material!.setFloat('strength', (night ? 0.7 : 0.9) * this.#presence);
    // Whoever is there has a fire.
    this.#material!.setFloat('fire', night ? 0.8 : 0);
    this.#material!.setColor3('tint', night ? NIGHT : DAY);
    return tell;
  }

  #build(): void {
    const mesh = MeshBuilder.CreatePlane(
        'horizon-smoke',
        { width: HORIZON_SMOKE.width, height: HORIZON_SMOKE.height },
        this.scene,
      ),
      material = new ShaderMaterial(
        'horizon-smoke',
        this.scene,
        { vertexSource: VERTEX, fragmentSource: FRAGMENT },
        {
          attributes: ['position', 'uv'],
          uniforms: ['worldViewProjection', 'time', 'tint', 'strength', 'fire'],
          needAlphaBlending: true,
        },
      );
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.alphaMode = Constants.ALPHA_COMBINE;
    mesh.material = material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.setEnabled(false);
    this.#mesh = mesh;
    this.#material = material;
  }

  dispose(): void {
    this.#mesh?.dispose(false, true);
    this.#mesh = null;
  }
}

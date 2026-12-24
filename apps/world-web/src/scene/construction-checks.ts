/**
 * Test support: compiles an animated works without a GPU, then checks its crew against it.
 * docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §5, lot A.
 */
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { vi } from 'vitest';
import { TimberThatch } from './timber-thatch';
import { buildConstruction, type ConstructionCode, type ConstructionLevel } from './construction-bake';
import { BUILDER, category } from './construction-plan';
import {
  decodeTrack,
  Gesture,
  PIECE_STRIDE,
  sampleTrack,
  TRACK_STEP,
  type BuilderPoint,
  type BuilderTrack,
  type ConstructionMeshData,
  type ConstructionSiteData,
} from './construction-format';
import { supportOf } from './construction-support';

/** The factory paints its textures on a canvas; nothing here looks at them. */
export const stubCanvas = () =>
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return {
          fillRect() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          stroke() {},
          bezierCurveTo() {},
          ellipse() {},
          clearRect() {},
          drawImage() {},
          canvas: this,
        };
      }
    },
  );

/** A neighbour's wall starts this far from the centre of the cell. */
export const NEIGHBOUR = 1.66;

export interface BakedPiece {
  role: ConstructionMeshData['role'];
  name: string;
  count: number;
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  birth: number;
  death: number;
  cut: number;
}
type Box = Pick<BakedPiece, 'name' | 'x' | 'y' | 'z' | 'hx' | 'hy' | 'hz' | 'birth' | 'death'>;

export function bake(code: ConstructionCode, level: ConstructionLevel) {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    kit = new TimberThatch(scene),
    { root, names } = buildConstruction(kit, code, level);
  const meshes = root.getChildMeshes(false) as Mesh[];
  const pieces: BakedPiece[] = meshes.flatMap((mesh) => {
    const { role, pieces } = mesh.metadata.construction as ConstructionMeshData,
      positions = mesh.getVerticesData('position')!;
    let next = 0;
    return Array.from({ length: pieces.length / PIECE_STRIDE }, (_, index) => {
      const [count, birth, death, , , , , , cut] = pieces.slice(index * PIECE_STRIDE, (index + 1) * PIECE_STRIDE);
      const low = [Infinity, Infinity, Infinity],
        high = [-Infinity, -Infinity, -Infinity];
      for (let vertex = next; vertex < next + count!; vertex++)
        for (let axis = 0; axis < 3; axis++) {
          low[axis] = Math.min(low[axis]!, positions[vertex * 3 + axis]!);
          high[axis] = Math.max(high[axis]!, positions[vertex * 3 + axis]!);
        }
      next += count!;
      const centre = low.map((value, axis) => (value + high[axis]!) / 2),
        half = low.map((value, axis) => (high[axis]! - value) / 2);
      return {
        role,
        name: names.get(mesh)![index]!,
        count: count!,
        x: centre[0]!,
        y: centre[1]!,
        z: centre[2]!,
        hx: half[0]!,
        hy: half[1]!,
        hz: half[2]!,
        birth: birth!,
        death: death!,
        cut: cut!,
      };
    });
  });
  const site = root.metadata.constructionSite as ConstructionSiteData;
  const tracks = [...site.builders, ...(site.crews ?? []), ...(site.rebel ? [site.rebel] : [])].map(decodeTrack);
  return { engine, scene, kit, root, meshes, pieces, site, tracks };
}
export type Baked = ReturnType<typeof bake>;

/** Everything a builder could walk into: the roof and ceiling they stand on are left out. */
function obstacles(pieces: readonly BakedPiece[]) {
  const posts = pieces.filter((p) => /king-post/.test(p.name));
  /** The king post a rafter climbs to: its own truss's. */
  const ridge = (p: BakedPiece) =>
    posts.reduce((a, b) => (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a));
  return pieces.flatMap((p): Box[] => {
    if (p.role === 'scaffold') return [p];
    if (p.role !== 'building' || !['wall', 'frame', 'finish', 'floor'].includes(category(p.name))) return [];
    if (/strut/.test(p.name)) return [];
    if (!/rafter/.test(p.name)) return [p];
    // A sloping rafter is cut into small boxes along its axis; its box also holds its squared ends.
    const along = p.hx > p.hz ? 'x' : 'z',
      half = Math.max(p.hx, p.hz);
    let slope = Math.atan2(p.hy, half);
    for (let i = 0; i < 4; i++) slope = Math.atan2(p.hy - 0.06 * Math.cos(slope), half - 0.06 * Math.sin(slope));
    const rise = (p[along] < ridge(p)[along] ? half : -half) * Math.tan(slope);
    return Array.from({ length: 12 }, (_, i) => {
      const f = ((i + 0.5) / 12) * 2 - 1;
      return { ...p, [along]: p[along] + f * half, y: p.y + f * rise, [`h${along}`]: half / 12, hy: 0.07 };
    });
  });
}

const point = (): BuilderPoint => ({ x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, gesture: Gesture.Idle });
/** A builder's place and the direction their body faces. */
function stance(track: BuilderTrack, seconds: number) {
  const now = sampleTrack(track, seconds, point()),
    before = sampleTrack(track, seconds - TRACK_STEP, point());
  const dx = now.tx - now.x,
    dz = now.tz - now.z;
  const facing = Math.hypot(dx, dz) > 0.02 ? Math.atan2(dx, dz) : Math.atan2(now.x - before.x, now.z - before.z);
  const cos = Math.cos(facing),
    sin = Math.sin(facing),
    { halfWidth: w, halfDepth: d } = BUILDER;
  return {
    ...now,
    cos,
    sin,
    reachX: w * Math.abs(cos) + d * Math.abs(sin),
    reachZ: w * Math.abs(sin) + d * Math.abs(cos),
    speed: Math.hypot(now.x - before.x, now.y - before.y, now.z - before.z) / TRACK_STEP,
  };
}

/** The obstacles a body standing at a point could touch, by squares of one metre. */
function nearby(solid: readonly Box[]) {
  const reach = Math.hypot(BUILDER.halfWidth, BUILDER.halfDepth),
    squares = new Map<string, Box[]>();
  for (const p of solid)
    for (let i = Math.floor(p.x - p.hx - reach); i <= p.x + p.hx + reach; i++)
      for (let j = Math.floor(p.z - p.hz - reach); j <= p.z + p.hz + reach; j++) {
        const key = `${i}:${j}`,
          square = squares.get(key);
        if (square) square.push(p);
        else squares.set(key, [p]);
      }
  return (x: number, z: number) => squares.get(`${Math.floor(x)}:${Math.floor(z)}`) ?? [];
}

export function contacts({ pieces, tracks, site }: Baked, step = 0.1) {
  const near = nearby(obstacles(pieces)),
    hits: string[] = [];
  const { halfWidth: w, halfDepth: d, height } = BUILDER;
  let positions = 0;
  for (let t = 0; t <= site.seconds; t += step)
    for (const [builder, track] of tracks.entries()) {
      const s = stance(track, t);
      if (s.gesture === Gesture.Away) continue;
      positions++;
      for (const p of near(s.x, s.z)) {
        if (p.birth - 0.15 > t || p.death < t || s.y + 0.03 >= p.y + p.hy || s.y + height <= p.y - p.hy) continue;
        const dx = p.x - s.x,
          dz = p.z - s.z;
        if (Math.abs(dx) >= p.hx + s.reachX || Math.abs(dz) >= p.hz + s.reachZ) continue;
        const ax = Math.abs(s.cos),
          az = Math.abs(s.sin);
        if (
          Math.abs(dx * s.cos - dz * s.sin) >= w + p.hx * ax + p.hz * az ||
          Math.abs(dx * s.sin + dz * s.cos) >= d + p.hx * az + p.hz * ax
        )
          continue;
        hits.push(
          `${p.name} · builder ${builder} at ${t.toFixed(1)} s (${s.x.toFixed(2)}, ${s.y.toFixed(2)}, ${s.z.toFixed(2)})`,
        );
      }
    }
  return { positions, hits };
}

/** The most pieces of the building in the air at once, over that many moments of the works. */
export function floating({ pieces, site }: Baked, moments = 120) {
  const building = pieces.filter((p) => p.role === 'building'),
    loose = supportOf(building);
  let most = 0,
    when = 0;
  for (let i = 0; i <= moments; i++) {
    const t = (i * site.seconds) / moments,
      { length } = loose((p) => p.birth <= t && p.death > t);
    if (length > most) [most, when] = [length, t];
  }
  return { most, when };
}

/** How far from the centre the scaffold and the builders' bodies go. */
export function overflow({ pieces, tracks, site }: Baked) {
  let x = 0,
    z = 0,
    speed = 0;
  for (const p of pieces)
    if (p.role === 'scaffold') {
      x = Math.max(x, Math.abs(p.x) + p.hx);
      z = Math.max(z, Math.abs(p.z) + p.hz);
    }
  for (const track of tracks)
    for (let t = 0; t <= site.seconds; t += TRACK_STEP) {
      const s = stance(track, t);
      if (s.gesture === Gesture.Away) continue;
      x = Math.max(x, Math.abs(s.x) + s.reachX);
      z = Math.max(z, Math.abs(s.z) + s.reachZ);
      speed = Math.max(speed, s.speed);
    }
  return { x, z, speed };
}

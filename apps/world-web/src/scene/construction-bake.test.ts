import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TimberThatch } from './timber-thatch';
import { factoryPlan } from './building-bake';
import { buildConstruction, type ConstructionCode, type ConstructionLevel } from './construction-bake';
import { BUILDER, category } from './construction-plan';
import {
  decodeTrack,
  Gesture,
  NEVER,
  PIECE_FLIGHT,
  PIECE_STRIDE,
  sampleTrack,
  TRACK_STEP,
  type BuilderPoint,
  type BuilderTrack,
  type ConstructionMeshData,
  type ConstructionSiteData,
} from './construction-format';

/** A neighbour's wall starts this far from the centre of the cell. */
const NEIGHBOUR = 1.66;

interface BakedPiece {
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

function bake(code: ConstructionCode, level: ConstructionLevel) {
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
  return { engine, scene, kit, root, meshes, pieces, site, tracks: site.builders.map(decodeTrack) };
}
type Baked = ReturnType<typeof bake>;

/** Everything a builder could walk into: the roof and ceiling they stand on are left out. */
function obstacles(pieces: readonly BakedPiece[]) {
  return pieces.flatMap((p): Box[] => {
    if (p.role === 'scaffold') return [p];
    if (p.role !== 'building' || !['wall', 'frame', 'finish', 'floor'].includes(category(p.name))) return [];
    if (/strut/.test(p.name)) return [];
    if (!/rafter/.test(p.name)) return [p];
    // A sloping rafter is cut into small boxes along its axis.
    const rise = p.x < 0 ? 1 : -1;
    return Array.from({ length: 12 }, (_, i) => {
      const f = ((i + 0.5) / 12) * 2 - 1;
      return { ...p, x: p.x + f * p.hx, y: p.y + f * rise * (p.hy - 0.07), hx: p.hx / 12, hy: 0.07 };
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

function contacts({ pieces, tracks, site }: Baked, step = 0.1) {
  const solid = obstacles(pieces),
    hits: string[] = [];
  const { halfWidth: w, halfDepth: d, height } = BUILDER;
  let positions = 0;
  for (let t = 0; t <= site.seconds; t += step)
    for (const [builder, track] of tracks.entries()) {
      const s = stance(track, t);
      positions++;
      for (const p of solid) {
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

/** How far from the centre the scaffold and the builders' bodies go. */
function overflow({ pieces, tracks, site }: Baked) {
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
      x = Math.max(x, Math.abs(s.x) + s.reachX);
      z = Math.max(z, Math.abs(s.z) + s.reachZ);
      speed = Math.max(speed, s.speed);
    }
  return { x, z, speed };
}

/** The factory's own finished model, vertex positions by material. */
function finishedModel(kit: TimberThatch, code: ConstructionCode, level: ConstructionLevel) {
  const root = new Mesh('reference', kit.scene);
  kit.recordPieces = false;
  kit.build(root, factoryPlan(code, level, 'finished'));
  return root.getChildMeshes(false) as Mesh[];
}
const vertices = (meshes: readonly Mesh[]) => meshes.reduce((total, mesh) => total + mesh.getTotalVertices(), 0);

describe('construction assets', () => {
  beforeAll(() =>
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
    ),
  );
  afterAll(() => vi.unstubAllGlobals());

  describe.each<[ConstructionCode, ConstructionLevel]>([
    ['dwelling', 1],
    ['dwelling', 2],
    ['dwelling-logs', 1],
    ['dwelling-logs', 2],
    ['dwelling-beams', 1],
    ['dwelling-beams', 2],
  ])('%s level %i', (code, level) => {
    let baked: Baked;
    beforeAll(() => {
      baked = bake(code, level);
    });
    afterAll(() => {
      baked.scene.dispose();
      baked.engine.dispose();
    });

    it('never lets a builder into a piece that is there', () => {
      const { positions, hits } = contacts(baked);
      expect(positions).toBeGreaterThanOrEqual(2 * baked.site.seconds * 10);
      expect(hits).toEqual([]);
    });

    it("keeps the scaffold and the builders short of a neighbour's wall, without any leap", () => {
      const { x, z, speed } = overflow(baked),
        { apron, gates } = baked.site;
      expect(x).toBeLessThanOrEqual(NEIGHBOUR);
      expect(z).toBeLessThanOrEqual(NEIGHBOUR);
      expect(speed).toBeLessThan(4);
      for (const side of [apron.x0, apron.x1, apron.z0, apron.z1])
        expect(Math.abs(side)).toBeLessThanOrEqual(NEIGHBOUR);
      for (const p of baked.pieces.filter((q) => q.role === 'scaffold')) {
        expect(p.x - p.hx).toBeGreaterThanOrEqual(apron.x0);
        expect(p.x + p.hx).toBeLessThanOrEqual(apron.x1);
        expect(p.z - p.hz).toBeGreaterThanOrEqual(apron.z0);
        expect(p.z + p.hz).toBeLessThanOrEqual(apron.z1);
      }
      // Two hand-overs in front and two behind, clear of the apron by a carrier's radius.
      expect(gates.map((gate) => [Math.sign(gate.x), Math.sign(gate.z)])).toEqual([
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]);
      for (const gate of gates) expect(Math.abs(gate.z)).toBeGreaterThanOrEqual(apron.z1 + 0.2);
      // Uprights on the ground reach below it: the terrain next door may be lower.
      const lowest = Math.min(...baked.pieces.filter((p) => p.role === 'scaffold').map((p) => p.y - p.hy));
      expect(lowest).toBeCloseTo(-0.5, 3);
    });

    it('starts from the previous model and ends on exactly the finished one', () => {
      const { pieces, site, kit, meshes } = baked;
      const gone = (p: BakedPiece) => p.death + PIECE_FLIGHT * p.cut <= site.seconds,
        stands = (p: BakedPiece) => p.death === NEVER && p.birth <= site.seconds;
      for (const p of pieces) {
        if (p.role !== 'building') {
          expect(p.birth).toBeGreaterThan(0);
          expect(gone(p)).toBe(true);
          continue;
        }
        expect(stands(p) || (p.birth === -NEVER && gone(p))).toBe(true);
      }
      const finished = finishedModel(kit, code, level);
      const standing = pieces.filter((p) => p.role === 'building' && stands(p));
      expect(standing.reduce((total, p) => total + p.count, 0)).toBe(vertices(finished));
      // The finished model's vertices are the first of each material's mesh, in the same order.
      for (const model of finished) {
        const mesh = meshes.find((m) => m.material === model.material && m.metadata.construction.role === 'building')!;
        const expected = model.getVerticesData('position')!;
        expect(Array.from(mesh.getVerticesData('position')!.slice(0, expected.length))).toEqual(Array.from(expected));
      }
      const atStart = pieces.filter((p) => p.role === 'building' && p.birth === -NEVER);
      const previous = level === 2 ? vertices(finishedModel(kit, code, 1)) : 0;
      expect(atStart.reduce((total, p) => total + p.count, 0)).toBe(previous);
    });

    it('lists every vertex of every mesh in its pieces', () => {
      for (const mesh of baked.meshes) {
        const { pieces } = mesh.metadata.construction as ConstructionMeshData;
        expect(pieces.length % PIECE_STRIDE).toBe(0);
        let listed = 0;
        for (let i = 0; i < pieces.length; i += PIECE_STRIDE) listed += pieces[i]!;
        expect(listed).toBe(mesh.getTotalVertices());
      }
    });

    it('centres its stocks on their origin, without stone for timber houses', () => {
      const stock = (role: string) => baked.meshes.find((m) => m.metadata.construction.role === role);
      const extent = (mesh: Mesh) => {
        mesh.refreshBoundingInfo();
        const { minimum, maximum } = mesh.getBoundingInfo().boundingBox;
        expect(minimum.y).toBeCloseTo(0, 5);
        expect(minimum.x + maximum.x).toBeCloseTo(0, 1);
        expect(minimum.z + maximum.z).toBeCloseTo(0, 5);
        return [maximum.x - minimum.x, maximum.z - minimum.z];
      };
      const [across, deep] = extent(stock('wood-stock')!);
      expect(across).toBeLessThanOrEqual(0.75);
      expect(deep).toBeCloseTo(1.2, 5);
      if (code === 'dwelling') {
        const [width, depth] = extent(stock('stone-stock')!);
        expect(width).toBeCloseTo(0.62, 5);
        expect(depth).toBeCloseTo(0.5, 5);
        // Stone until the last wall is up, also after a roof was taken down.
        const walls = baked.site.phases.findLast((phase) => phase.label === 'walls')!;
        expect(baked.site.woodFrom).toBeGreaterThan(walls.at);
      } else {
        expect(stock('stone-stock')).toBeUndefined();
        expect(baked.site.woodFrom).toBeLessThan(0);
      }
    });

    it('compiles the same asset twice', () => {
      const snapshot = ({ root, meshes }: Baked) =>
        JSON.stringify([
          root.metadata,
          meshes.map((mesh) => [
            mesh.name,
            mesh.metadata,
            Array.from(mesh.getVerticesData('position')!),
            Array.from(mesh.getIndices()!),
          ]),
        ]);
      const again = bake(code, level);
      try {
        expect(snapshot(again)).toBe(snapshot(baked));
        expect(baked.site.seconds).toBe(level === 1 ? 60 : 120);
        for (const track of baked.tracks) expect(track.samples).toBe(Math.ceil(baked.site.seconds / TRACK_STEP) + 2);
      } finally {
        again.scene.dispose();
        again.engine.dispose();
      }
    });
  });
});

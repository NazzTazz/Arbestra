import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TimberThatch } from './timber-thatch';
import { factoryPlan } from './building-bake';
import type { ConstructionCode, ConstructionLevel } from './construction-bake';
import {
  bake,
  contacts,
  floating,
  NEIGHBOUR,
  overflow,
  stubCanvas,
  type Baked,
  type BakedPiece,
} from './construction-checks';
import { NEVER, PIECE_FLIGHT, PIECE_STRIDE, TRACK_STEP, type ConstructionMeshData } from './construction-format';

/** The factory's own finished model, vertex positions by material. */
function finishedModel(kit: TimberThatch, code: ConstructionCode, level: ConstructionLevel) {
  const root = new Mesh('reference', kit.scene);
  kit.recordPieces = false;
  kit.build(root, factoryPlan(code, level, 'finished'));
  return root.getChildMeshes(false) as Mesh[];
}
const vertices = (meshes: readonly Mesh[]) => meshes.reduce((total, mesh) => total + mesh.getTotalVertices(), 0);

describe('construction assets', () => {
  beforeAll(stubCanvas);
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

    it('never leaves a piece in the air', () => {
      // Ten times a second.
      const { most, when } = floating(baked, 10 * baked.site.seconds);
      expect(most, `at ${when} s`).toBe(0);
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

import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { NEVER, PIECE_FLIGHT, type ConstructionMeshData } from './construction-format';
import { buildCommonHouse } from './town-hall-common-house';

/** The hall is two cells long: at its ends the neighbour's wall is one more half cell away. */
const NEIGHBOUR_END = 2.91 + 1e-6;
const building = (p: BakedPiece) => p.role === 'building',
  scaffold = (p: BakedPiece) => p.role === 'scaffold',
  count = (pieces: readonly BakedPiece[]) => pieces.reduce((total, p) => total + p.count, 0);

describe('town hall works, level 2', () => {
  let baked: Baked;
  beforeAll(() => {
    stubCanvas();
    baked = bake('town-hall', 2);
  }, 60_000);
  afterAll(() => {
    baked.scene.dispose();
    baked.engine.dispose();
    vi.unstubAllGlobals();
  });
  /** Vertices of a finished level, without the glass, which comes with the finished model. */
  const model = (level: 1 | 2) => {
    const root = new Mesh('reference', baked.kit.scene);
    buildCommonHouse(root, baked.kit, level, 'shell');
    const total = (root.getChildMeshes(false) as Mesh[])
      .filter((mesh) => ((mesh.material as StandardMaterial | null)?.alpha ?? 0) === 1)
      .reduce((sum, mesh) => sum + mesh.getTotalVertices(), 0);
    root.dispose(false, false);
    return total;
  };

  it('never lets a builder into a piece that is there', () => {
    const { positions, hits } = contacts(baked);
    expect(positions).toBeGreaterThanOrEqual(2 * baked.site.seconds * 10);
    expect(hits).toEqual([]);
  }, 60_000);

  it("keeps the scaffold and the builders short of a neighbour's wall, without any leap", () => {
    const { x, z, speed } = overflow(baked);
    expect(x).toBeLessThanOrEqual(NEIGHBOUR + 1e-6);
    expect(z).toBeLessThanOrEqual(NEIGHBOUR_END);
    expect(speed).toBeLessThan(4);
  });

  it('never leaves a piece in the air', () => {
    const { most, when } = floating(baked, 1200);
    expect(most, `at ${when} s`).toBe(0);
  }, 60_000);

  it('leaves the way to the door free: the hall stays in use', () => {
    // An inhabitant is 0.75 high and goes through the middle of the front.
    const inTheWay = baked.pieces.filter(
      (p) => scaffold(p) && p.x < -1 && Math.abs(p.z) - p.hz < 0.94 && p.y - p.hy < 0.8,
    );
    expect(inTheWay.map((p) => p.name)).toEqual([]);
  });

  it('keeps the walls of the ground floor from one level to the other', () => {
    const stone = (p: BakedPiece) => building(p) && /^factory-stone$/.test(p.name) && p.y < 1.7,
      changed = baked.pieces.filter((p) => stone(p) && (p.birth > 0 || p.death !== NEVER));
    // Around the door alone, which is widened.
    expect(baked.pieces.filter(stone).length).toBeGreaterThan(400);
    for (const p of changed) expect(Math.abs(p.z) - p.hz, p.name).toBeLessThan(0.98);
  });

  it('takes the old hall away, then ends on exactly the finished one', () => {
    const { pieces, site } = baked;
    const stands = (p: BakedPiece) => p.death === NEVER && p.birth <= site.seconds,
      gone = (p: BakedPiece) => p.death + PIECE_FLIGHT * p.cut <= site.seconds,
      old = pieces.filter((p) => building(p) && p.birth === -NEVER);
    for (const p of pieces.filter((q) => !building(q) || (old.includes(q) && !stands(q))))
      expect(gone(p), p.name).toBe(true);
    expect(count(old)).toBe(model(1));
    expect(count(pieces.filter((p) => building(p) && stands(p)))).toBe(model(2));
  }, 30_000);

  it('is drawn in few calls, with both stocks', () => {
    const roles = baked.meshes.map((mesh) => (mesh.metadata.construction as ConstructionMeshData).role);
    expect(roles.filter((role) => role === 'building').length).toBeLessThanOrEqual(18);
    expect(roles.filter((role) => role === 'scaffold')).toHaveLength(1);
    expect(roles).toContain('stone-stock');
    expect(roles).toContain('wood-stock');
  });
});

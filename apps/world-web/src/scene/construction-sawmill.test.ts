import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ConstructionLevel } from './construction-bake';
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
import { buildSawmill } from './sawmill-factory';

beforeAll(stubCanvas);
afterAll(() => vi.unstubAllGlobals());

const building = (p: BakedPiece) => p.role === 'building',
  yard = (p: BakedPiece) => p.name === 'sawmill-yard',
  count = (pieces: readonly BakedPiece[]) => pieces.reduce((total, p) => total + p.count, 0);

describe.each<[ConstructionLevel]>([[1], [2], [3]])('sawmill works, level %i', (level) => {
  let baked: Baked;
  beforeAll(() => {
    baked = bake('sawmill', level);
  });
  afterAll(() => {
    baked.scene.dispose();
    baked.engine.dispose();
  });
  /** Vertices of a finished level: all of it, and its yard alone. */
  const model = (of: number) => {
    const root = new Mesh('reference', baked.kit.scene);
    baked.kit.recordPieces = false;
    buildSawmill(root, baked.kit, of);
    const total = root.getChildMeshes().reduce((sum, mesh) => sum + mesh.getTotalVertices(), 0);
    root.dispose(false, false);
    return total;
  };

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
    const { x, z, speed } = overflow(baked);
    expect(x).toBeLessThanOrEqual(NEIGHBOUR);
    expect(z).toBeLessThanOrEqual(NEIGHBOUR);
    expect(speed).toBeLessThan(4);
  });

  it('takes the previous level down, then ends on exactly the finished one', () => {
    const { pieces, site } = baked;
    const stands = (p: BakedPiece) => p.death === NEVER && p.birth <= site.seconds,
      gone = (p: BakedPiece) => p.death + PIECE_FLIGHT * p.cut <= site.seconds,
      old = pieces.filter((p) => building(p) && p.birth === -NEVER && !yard(p));
    for (const p of pieces.filter((q) => !building(q) || old.includes(q))) expect(gone(p), p.name).toBe(true);
    expect(count(pieces.filter((p) => building(p) && stands(p)))).toBe(model(level));
    if (level === 1) expect(old).toEqual([]);
    else {
      // The trodden earth stays; nothing else of the previous level does.
      expect(count(old) + count(pieces.filter(yard))).toBe(model(level - 1));
      const added = pieces.filter((p) => building(p) && !old.includes(p) && !yard(p)),
        walls = added.filter((p) => !/footing/.test(p.name));
      expect(Math.max(...old.map((p) => p.death))).toBeLessThan(Math.min(...walls.map((p) => p.birth)));
    }
  });

  it('hauls the sails up last of the mill, before its yard is filled', () => {
    const sails = baked.pieces.filter((p) => /sail-/.test(p.name)),
      dates = [...new Set(sails.map((p) => p.birth))];
    // Whole, one after the other.
    expect(dates).toHaveLength(level === 3 ? 4 : 0);
    if (!sails.length) return;
    const rest = baked.pieces.filter((p) => building(p) && p.birth > 0 && /wall|cladding|roof|tie/.test(p.name));
    expect(Math.min(...dates)).toBeGreaterThan(Math.max(...rest.map((p) => p.birth)));
    expect(baked.meshes.map((mesh) => mesh.name)).not.toContain('sawmill-sails');
  });

  it.runIf(level === 3)('roofs the walls of the mill before its tower, which stands on that roof', () => {
    const added = baked.pieces.filter((p) => building(p) && p.birth > 0),
      tower = added.filter((p) => /^sawmill-(post|cladding|shutter)$/.test(p.name)),
      skirt = added.filter((p) => /roof-plank|board-ridge/.test(p.name) && p.y < 1.5);
    expect(skirt.length).toBeGreaterThan(40);
    expect(Math.min(...tower.map((p) => p.birth))).toBeGreaterThan(Math.max(...skirt.map((p) => p.birth)));
  });

  it('is drawn in few calls, with stone in stock only where it lays some', () => {
    const roles = baked.meshes.map((mesh) => (mesh.metadata.construction as ConstructionMeshData).role);
    expect(roles.filter((role) => role === 'building')).toHaveLength(level === 1 ? 2 : 4);
    expect(roles.filter((role) => role === 'scaffold')).toHaveLength(level === 1 ? 0 : 1);
    expect(roles.includes('stone-stock')).toBe(level > 1);
    expect(roles).toContain('wood-stock');
  });
});

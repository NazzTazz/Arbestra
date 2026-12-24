import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bake, contacts, floating, overflow, stubCanvas, type Baked, type BakedPiece } from './construction-checks';
import { Gesture, NEVER, PIECE_FLIGHT, type ConstructionMeshData } from './construction-format';
import { stockRect } from './construction-yard';
import { buildUniversity } from './university-factory';

/** Five cells by six. A shoulder may brush a neighbour's wall, 0.41 from the edge, while a builder turns. */
const EDGE = { x: 6.25 + 0.41 + 0.07, z: 7.5 + 0.41 + 0.02 };
const building = (p: BakedPiece) => p.role === 'building',
  count = (pieces: readonly BakedPiece[]) => pieces.reduce((total, p) => total + p.count, 0),
  isTree = (p: BakedPiece) => /tree/.test(p.name);

describe.each([1, 2, 3] as const)('university works, level %i', (level) => {
  let baked: Baked;
  beforeAll(() => {
    stubCanvas();
    baked = bake('university', level);
  }, 60_000);
  afterAll(() => {
    baked.scene.dispose();
    baked.engine.dispose();
    vi.unstubAllGlobals();
  });
  /** Vertices of a finished level, without the glass, which comes with the finished model. */
  const model = (of: number) => {
    const root = new Mesh('reference', baked.kit.scene);
    baked.kit.recordPieces = false;
    buildUniversity(root, baked.kit, of, 'finished', of - 1, { mathematics: false, astronomy: false });
    const total = (root.getChildMeshes(false) as Mesh[])
      .filter((mesh) => ((mesh.material as StandardMaterial | null)?.alpha ?? 0) === 1)
      .reduce((sum, mesh) => sum + mesh.getTotalVertices(), 0);
    root.dispose(false, false);
    return total;
  };

  it('never lets one of the six builders into a piece that is there', () => {
    const { positions, hits } = contacts(baked);
    expect(baked.tracks).toHaveLength(6);
    expect(positions).toBeGreaterThanOrEqual(6 * baked.site.seconds * 10);
    expect(hits).toEqual([]);
  }, 60_000);

  it("keeps the scaffolds and the builders short of a neighbour's wall, without any leap", () => {
    const { x, z, speed } = overflow(baked);
    expect(x).toBeLessThanOrEqual(EDGE.x);
    expect(z).toBeLessThanOrEqual(EDGE.z);
    expect(speed).toBeLessThan(4);
  });

  it('has its three crews at work until the end', () => {
    for (const track of baked.tracks) {
      const busy = track.gesture.filter((gesture) => gesture === Gesture.Lay || gesture === Gesture.Hammer).length;
      expect(busy / track.samples).toBeGreaterThan(0.8);
      expect(track.gesture).not.toContain(Gesture.Away);
    }
  });

  it('takes down what changes, then ends on exactly the finished campus', () => {
    const { pieces, site } = baked;
    const stands = (p: BakedPiece) => p.death === NEVER && p.birth <= site.seconds,
      gone = (p: BakedPiece) => p.death + PIECE_FLIGHT * p.cut <= site.seconds,
      old = pieces.filter((p) => building(p) && p.birth === -NEVER),
      lost = old.filter((p) => p.death !== NEVER);
    for (const p of pieces.filter((q) => !building(q) || lost.includes(q))) expect(gone(p), p.name).toBe(true);
    expect(count(old)).toBe(level === 1 ? 0 : model(level - 1));
    // Medicine and geography mostly stay where they are. The mathematics stand on steps that rise with
    // each level: what they carry is taken down first.
    const beside = (p: BakedPiece) => p.z < 0;
    expect(count(lost.filter(beside))).toBeLessThan(0.25 * count(old.filter(beside)) + 1);
    expect(count(pieces.filter((p) => building(p) && stands(p)))).toBe(model(level));
  }, 30_000);

  it('leaves no wall in the air when what carried it goes', () => {
    // But for a few seconds, a parapet whose roof has just gone.
    const { most, when } = floating(baked);
    expect(most, `at ${when} s`).toBeLessThanOrEqual(20);
  });

  it('puts no scaffold through a tree', () => {
    const trees = baked.pieces.filter(isTree);
    expect(trees.length).toBeGreaterThanOrEqual(14);
    const through = baked.pieces.filter(
      (q) =>
        q.role === 'scaffold' &&
        trees.some((p) => {
          const gap = (axis: 'x' | 'y' | 'z') =>
            Math.max(0, Math.abs(p[axis] - q[axis]) - q[`h${axis}`]) / p[`h${axis}`];
          return p.birth < q.death && p.death > q.birth && Math.hypot(gap('x'), gap('y'), gap('z')) < 0.9;
        }),
    );
    expect(through.map((p) => p.name)).toEqual([]);
  });

  it('keeps its stocks and carriers on the lawn, out of the way of the crews', () => {
    const { site, pieces, tracks } = baked,
      { stone, wood, carriers, mason } = site.yard!,
      stocks = [stockRect('stone', stone!), stockRect('wood', wood!)],
      ways = [...carriers.stone, ...carriers.wood].flatMap(({ route }) => route.points);
    expect([carriers.stone.length, carriers.wood.length]).toEqual([2, 2]);
    expect(mason.stone && mason.wood).toBeTruthy();
    for (const { route } of [...carriers.stone, ...carriers.wood]) expect(route.length).toBeGreaterThan(2);
    for (const p of pieces.filter((q) => q.role === 'scaffold' || (building(q) && !isTree(q))))
      for (const r of stocks)
        expect(p.x + p.hx < r.x0 || p.x - p.hx > r.x1 || p.z + p.hz < r.z0 || p.z - p.hz > r.z1, p.name).toBe(true);
    // The trees are planted once the carriers have stopped.
    for (const p of pieces.filter((q) => isTree(q) && q.birth > 0)) expect(p.birth).toBeGreaterThan(site.rest!);
    let closest = Infinity;
    for (const { samples, step, x, z } of tracks)
      for (let i = 0; i < Math.min(samples, site.rest! / step!); i += 5)
        for (const p of ways) closest = Math.min(closest, Math.hypot(p.x - x[i]!, p.z - z[i]!));
    expect(closest).toBeGreaterThan(0.38);
  });

  it('is drawn in few calls, with both stocks', () => {
    const roles = baked.meshes.map((mesh) => (mesh.metadata.construction as ConstructionMeshData).role);
    expect(roles.filter((role) => role === 'building').length).toBeLessThanOrEqual(24);
    expect(roles.filter((role) => role === 'scaffold')).toHaveLength(1);
    expect(roles).toContain('stone-stock');
    expect(roles).toContain('wood-stock');
  });
});

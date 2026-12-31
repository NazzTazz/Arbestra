import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bake, contacts, floating, overflow, stubCanvas, type Baked, type BakedPiece } from './construction-checks';
import {
  decodeTrack,
  Gesture,
  NEVER,
  PIECE_FLIGHT,
  TRACK_STEP,
  type ConstructionMeshData,
} from './construction-format';
import { CONSTRUCTION_COAT_GLSL } from './construction-shader';
import { seated } from './construction-stonemason';
import { buildStonemason } from './stonemason-factory';

/** Four cells: every neighbour's wall is one more half cell away. */
const NEIGHBOUR = 2.91 + 1e-6;
const role = (mesh: Mesh) => (mesh.metadata.construction as ConstructionMeshData).role;

describe('stonemason works', () => {
  let baked: Baked;
  const paint = () =>
      (baked.meshes.find((mesh) => role(mesh) === 'paint')!.metadata.construction as ConstructionMeshData).paint!,
    building = () => baked.pieces.filter((p) => p.role === 'building'),
    lastSet = () => Math.max(...building().map((p) => p.birth));
  beforeAll(() => {
    stubCanvas();
    baked = bake('stonemason', 1);
  }, 60_000);
  afterAll(() => {
    baked.scene.dispose();
    baked.engine.dispose();
    vi.unstubAllGlobals();
  });

  it('never lets anybody into a piece that is there', () => {
    const { positions, hits } = contacts(baked);
    // The two builders all along, the rebel for a while.
    expect(positions).toBeGreaterThan(2 * baked.site.seconds * 10 + 100);
    expect(hits).toEqual([]);
  }, 60_000);

  it('never leaves a piece in the air', () => {
    // Ten times a second.
    const { most, when } = floating({ ...baked, pieces: baked.pieces.map(seated) }, 10 * baked.site.seconds);
    expect(most, `at ${when} s`).toBe(0);
  });

  it("keeps the scaffold and everybody short of a neighbour's wall, without any leap", () => {
    const { x, z, speed } = overflow(baked);
    expect(x).toBeLessThanOrEqual(NEIGHBOUR);
    expect(z).toBeLessThanOrEqual(NEIGHBOUR);
    expect(speed).toBeLessThan(4);
  });

  it('ends on exactly the finished workshop', () => {
    const { pieces, site, kit } = baked,
      stands = (p: BakedPiece) => p.death === NEVER && p.birth > 0 && p.birth <= site.seconds;
    for (const p of pieces)
      if (p.role === 'building' || p.role === 'paint') expect(stands(p), p.name).toBe(true);
      else expect(p.death + PIECE_FLIGHT * p.cut, p.name).toBeLessThanOrEqual(site.seconds);
    const root = new Mesh('reference', kit.scene);
    kit.recordPieces = false;
    buildStonemason(root, kit, 'finished', false);
    const count = (opaque: boolean) =>
      (root.getChildMeshes(false) as Mesh[])
        .filter((mesh) => mesh.getTotalVertices() && ((mesh.material as StandardMaterial).alpha === 1) === opaque)
        .reduce((sum, mesh) => sum + mesh.getTotalVertices(), 0);
    const kept = (of: BakedPiece['role']) => pieces.filter((p) => p.role === of).reduce((sum, p) => sum + p.count, 0);
    expect(kept('building')).toBe(count(true));
    expect(kept('paint')).toBe(count(false));
    root.dispose(false, false);
  }, 30_000);

  it('holds each arch on its centring until its last stone, and no longer', () => {
    const centring = baked.pieces.filter((p) => p.name === 'centring'),
      arch = building().filter((p) => /voussoir/.test(p.name));
    expect(centring.length).toBeGreaterThan(0);
    expect(Math.max(...centring.map((p) => p.birth))).toBeLessThan(Math.min(...arch.map((p) => p.birth)));
    expect(Math.min(...centring.map((p) => p.death))).toBeGreaterThan(Math.max(...arch.map((p) => p.birth)));
  });

  it('leaves the tag for last: a rebel, once the crew has put everything up and stopped', () => {
    const { site } = baked,
      rebel = decodeTrack(site.rebel!),
      seen = [...rebel.gesture.keys()].filter((i) => rebel.gesture[i] !== Gesture.Away).map((i) => i * TRACK_STEP);
    expect(site.builders).toHaveLength(2);
    expect(seen[0]!).toBeGreaterThan(lastSet());
    expect(paint().black).toBeGreaterThan(Math.max(lastSet(), site.rest!));
    // Black, then the colours, then away before the works end.
    expect(paint().colours).toBeGreaterThanOrEqual(paint().black + paint().blackSeconds);
    expect(paint().colours + paint().coloursSeconds).toBeLessThan(seen.at(-1)!);
    expect(seen.at(-1)!).toBeLessThan(site.seconds * 0.998);
  });

  it('comes from under the roof and goes back there: nobody appears in the open', () => {
    const rebel = decodeTrack(baked.site.rebel!),
      out = [...rebel.gesture.keys()].filter((i) => rebel.gesture[i] !== Gesture.Away);
    for (const i of [out[0]!, out.at(-1)!]) {
      expect(Math.abs(rebel.x[i]!)).toBeLessThan(1.7);
      // Between the benches and the rear wall.
      expect(rebel.z[i]!).toBeGreaterThan(0.96);
      expect(rebel.z[i]!).toBeLessThan(1.71);
      expect(rebel.y[i]!).toBe(0);
    }
  });

  it('paints where the brush goes, coat after coat', () => {
    // The shader's own arithmetic, read as JavaScript.
    const body = CONSTRUCTION_COAT_GLSL.match(/\{([\s\S]*)\}/)![1]!.replace(/float /g, 'let '),
      coat = new Function('at', `const { max, ceil } = Math; ${body}`) as (at: { x: number; y: number }) => number,
      rebel = decodeTrack(baked.site.rebel!),
      { black, blackSeconds, colours, coloursSeconds } = paint();
    for (let u = 0; u <= 1; u += 0.02)
      for (let v = 0; v <= 1; v += 0.05) {
        expect(coat({ x: u, y: v })).toBeGreaterThanOrEqual(0);
        expect(coat({ x: u, y: v })).toBeLessThanOrEqual(1);
      }
    for (const [start, seconds, backwards] of [
      [black, blackSeconds, false],
      [colours, coloursSeconds, true],
    ] as const)
      for (let t = start + 0.1; t < start + seconds - 0.1; t += 0.1) {
        const i = Math.round(t / TRACK_STEP),
          share = (i * TRACK_STEP - start) / seconds,
          across = 0.5 - rebel.tx[i]! / 3.9,
          at = { x: backwards ? 1 - across : across, y: (rebel.ty[i]! - 0.2) / 1.5 };
        expect(rebel.gesture[i]).toBe(Gesture.Paint);
        // Under the brush it is wet already; two strokes ahead, still bare.
        expect(coat(at)).toBeLessThanOrEqual(share + 0.02);
        if (at.x + 0.31 <= 1) expect(coat({ x: at.x + 0.31, y: at.y })).toBeGreaterThan(share);
      }
  });

  it('is drawn in few calls, with both stocks', () => {
    const roles = baked.meshes.map(role);
    expect(roles.filter((r) => r === 'building').length).toBeLessThanOrEqual(5);
    for (const one of ['scaffold', 'stone-stock', 'wood-stock', 'paint'])
      expect(roles.filter((r) => r === one)).toHaveLength(1);
  });
});

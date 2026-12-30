import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { turnTowards } from './camera-focus';
import { HORIZON_SMOKE, HorizonSmoke, SMOKE_FADE, villageReach } from './horizon-smoke';
import { smokeHeading } from './horizon-smoke-heading';
import { CELL_UNITS } from './world-space';

const engines: NullEngine[] = [];
afterEach(() => engines.splice(0).forEach((engine) => engine.dispose()));
function setup() {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  engines.push(engine);
  new FreeCamera('eye', new Vector3(0, 5, 0), scene);
  return { scene, smoke: new HorizonSmoke(scene), mesh: () => scene.getMeshByName('horizon-smoke') };
}

describe('the smoke on the horizon', () => {
  it('builds nothing without a smoke', () => {
    const { smoke, mesh } = setup();
    smoke.set(null);
    smoke.update(0, { x: 0, z: 0 }, true, false);
    expect(mesh()).toBeNull();
  });

  it('stands where « Regarder par là » turns the camera, always as far', () => {
    const { smoke, mesh } = setup();
    for (const direction of [0, 3, 4, 9, 15]) {
      smoke.set(direction);
      for (const from of [
        { x: 0, z: 0 },
        { x: 400, z: -90 },
      ]) {
        smoke.update(1000, from, true, false);
        const dx = mesh()!.position.x - from.x,
          dz = mesh()!.position.z - from.z,
          alpha = turnTowards(0, smokeHeading(direction));
        expect(Math.hypot(dx, dz)).toBeCloseTo(HORIZON_SMOKE.distance);
        // An orbiting camera looks opposite to the side it stands on.
        expect(dx / HORIZON_SMOKE.distance).toBeCloseTo(-Math.cos(alpha));
        expect(dz / HORIZON_SMOKE.distance).toBeCloseTo(-Math.sin(alpha));
      }
    }
  });

  it('is one mesh for good, hidden with the view or once followed to its end', () => {
    const { scene, smoke, mesh } = setup();
    smoke.set(2);
    for (let frame = 0; frame < 200; frame++) smoke.update(frame * 16, { x: frame, z: 0 }, true, frame > 100);
    expect(scene.meshes).toHaveLength(1);
    expect(scene.materials).toHaveLength(1);
    expect(mesh()!.isEnabled()).toBe(true);
    smoke.update(5000, { x: 0, z: 0 }, false, false);
    expect(mesh()!.isEnabled()).toBe(false);
    smoke.update(5016, { x: 0, z: 0 }, true, false);
    smoke.set(null);
    expect(mesh()!.isEnabled()).toBe(false);
  });

  it('keeps to the line that leaves the village: stepping aside does not carry it along', () => {
    const { smoke, mesh } = setup(),
      home = { x: 50, z: -20 };
    smoke.set(0); // east
    for (const from of [home, { x: 90, z: -20 }, { x: 90, z: 40 }, { x: 30, z: -70 }]) {
      smoke.update(0, from, true, false, home, 100);
      expect(mesh()!.position.z).toBeCloseTo(home.z);
      expect(mesh()!.position.x).toBeCloseTo(from.x + HORIZON_SMOKE.distance);
    }
  });

  it('is whole from the village, thins out past its last building and is gone further on', () => {
    const { scene, smoke, mesh } = setup(),
      home = { x: 0, z: 0 },
      reach = 20;
    smoke.set(4); // south
    const at = (cells: number) => {
      smoke.update(0, { x: 0, z: cells * CELL_UNITS }, true, false, home, reach);
      return smoke.presence;
    };
    expect(at(0)).toBe(1);
    expect(at(reach + SMOKE_FADE.from)).toBe(1);
    expect(at(reach + (SMOKE_FADE.from + SMOKE_FADE.to) / 2)).toBeCloseTo(0.5);
    expect(mesh()!.isEnabled()).toBe(true);
    expect(at(reach + SMOKE_FADE.to)).toBe(0);
    expect(mesh()!.isEnabled()).toBe(false);
    // Back home, it is there again, and nothing was built on the way.
    expect(at(10)).toBe(1);
    expect(mesh()!.isEnabled()).toBe(true);
    expect(scene.meshes).toHaveLength(1);
  });

  it('says once per smoke that it cannot be caught, while it thins out, and only to who walked towards it', () => {
    const { smoke } = setup(),
      home = { x: 0, z: 0 },
      far = (SMOKE_FADE.to + 1) * CELL_UNITS,
      left = (presence: number) => (SMOKE_FADE.to - presence * (SMOKE_FADE.to - SMOKE_FADE.from)) * CELL_UNITS,
      walk = (x: number, z: number, shown = true) => smoke.update(0, { x, z }, shown, false, home, 0);
    smoke.set(0); // east
    expect(walk(0, far)).toBe(false); // sideways
    expect(walk(-far, 0)).toBe(false); // the other way
    expect(walk(far, 0, false)).toBe(false); // another view
    expect(walk(left(1), 0)).toBe(false); // whole
    expect(walk(left(SMOKE_FADE.told + 0.1), 0)).toBe(false); // barely thinner
    expect(walk(left(SMOKE_FADE.told), 0)).toBe(true);
    expect(smoke.presence).toBeCloseTo(SMOKE_FADE.told);
    expect(walk(far, 0)).toBe(false); // said already, gone or not
    expect(walk(far + 10, 0)).toBe(false);
    expect(walk(0, 0)).toBe(false);
    expect(walk(far, 0)).toBe(false); // said already
    smoke.set(0);
    expect(walk(far, 0)).toBe(false); // the same smoke
    smoke.set(3);
    const next = smokeHeading(3);
    expect(walk(next.x * far, next.y * far)).toBe(true);
    // Without a village to measure from, nothing is ever lost.
    smoke.set(5);
    expect(smoke.update(0, { x: 9000, z: 9000 }, true, false)).toBe(false);
    expect(smoke.presence).toBe(1);
  });

  it('measures how far the buildings stand from the anchor, across the edge of the world', () => {
    const anchor = { cellX: 2, cellY: 3 };
    expect(villageReach([], anchor, 512, 256)).toBe(0);
    expect(villageReach([{ cellX: 40, cellY: 3, building: null, footprint: null }], anchor, 512, 256)).toBe(0);
    expect(
      villageReach(
        [
          { cellX: 5, cellY: 7, building: {}, footprint: null },
          { cellX: 510, cellY: 3, building: null, footprint: {} },
          { cellX: 2, cellY: 250, building: {}, footprint: null },
        ],
        anchor,
        512,
        256,
      ),
    ).toBeCloseTo(9);
  });
});

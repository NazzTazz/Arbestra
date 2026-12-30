import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { turnTowards } from './camera-focus';
import { HORIZON_SMOKE, HorizonSmoke } from './horizon-smoke';
import { smokeHeading } from './horizon-smoke-heading';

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
});

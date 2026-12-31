import { ArcRotateCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { describe, expect, it } from 'vitest';
import { edgeStep, regionPan, unitsPerPixel, VILLAGE_PAN } from './region-pan';

const HEIGHT = 900;

describe('the region view under the pointer', () => {
  /** Where the ground goes when the pointer moves, through the real camera. */
  function dragged(radius: number, beta: number, alpha: number, dx: number, dy: number): Vector3 {
    const engine = new NullEngine({
        renderWidth: 1600,
        renderHeight: HEIGHT,
        textureSize: 512,
        deterministicLockstep: false,
        lockstepMaxSteps: 1,
      }),
      scene = new Scene(engine),
      camera = new ArcRotateCamera('c', alpha, beta, radius, Vector3.Zero(), scene);
    camera.fov = 0.7;
    camera.lowerBetaLimit = 0.05;
    const pan = regionPan(camera, HEIGHT);
    camera.panningAxis = new Vector3(1, 0, pan.depth);
    camera.panningInertia = pan.inertia;
    camera.getViewMatrix(true);
    camera.inertialPanningX = -dx / pan.sensibility;
    camera.inertialPanningY = dy / pan.sensibility;
    for (let i = 0; i < 90; i++) {
      camera._checkInputs();
      camera.getViewMatrix(true);
    }
    const target = camera.target.clone();
    engine.dispose();
    return target;
  }

  it('keeps the ground under it at any distance and tilt, sideways and in depth', () => {
    for (const radius of [110, 260, 560])
      for (const beta of [0.05, 0.4, 0.9]) {
        const unit = unitsPerPixel(radius, 0.7, HEIGHT),
          sideways = dragged(radius, beta, -Math.PI / 2, 100, 0),
          depth = dragged(radius, beta, -Math.PI / 2, 0, 100);
        expect(sideways.x / (-100 * unit)).toBeCloseTo(1, 1);
        expect(sideways.z).toBeCloseTo(0, 5);
        // The same 100 pixels cover more of a tilted ground.
        expect((depth.z * Math.cos(beta)) / (100 * unit)).toBeCloseTo(1, 1);
      }
  });
  it('leaves the village view to the values it had', () => {
    expect(VILLAGE_PAN).toEqual({ sensibility: 105, inertia: 0.9, depth: 1 });
  });
});

describe('an edge chevron', () => {
  const camera = { radius: 260, fov: 0.7, alpha: -Math.PI / 2 };
  const speed = (over: Partial<typeof camera> = {}) => {
    const { x, z } = edgeStep('right', { ...camera, ...over }, 1000, 16);
    return Math.hypot(x, z);
  };
  it('goes where it points on the screen, whichever way the view is turned', () => {
    const step = (edge: 'up' | 'down' | 'left' | 'right', alpha: number) => {
      const { x, z } = edgeStep(edge, { ...camera, alpha }, 1000, 16),
        length = Math.hypot(x, z);
      return [Math.round(x / length) + 0, Math.round(z / length) + 0];
    };
    expect([step('up', -Math.PI / 2), step('right', -Math.PI / 2)]).toEqual([
      [0, 1],
      [1, 0],
    ]);
    expect([step('down', -Math.PI / 2), step('left', -Math.PI / 2)]).toEqual([
      [0, -1],
      [-1, 0],
    ]);
    expect([step('up', 0), step('right', 0)]).toEqual([
      [-1, 0],
      [0, 1],
    ]);
  });
  it('goes faster from further, starts gently, and never jumps after a long frame', () => {
    expect(speed({ radius: 520 })).toBeCloseTo(2 * speed(), 6);
    expect(Math.abs(edgeStep('right', camera, 100, 16).x)).toBeCloseTo(speed() / 4, 6);
    expect(edgeStep('right', camera, 0, 16).x).toBeCloseTo(0, 9);
    expect(edgeStep('right', camera, 1000, 5000)).toEqual(edgeStep('right', camera, 1000, 100));
  });
});

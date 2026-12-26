import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Scene } from '@babylonjs/core/scene';
import { SceneReadiness } from './scene-readiness';

let engine: NullEngine, scene: Scene;
beforeEach(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
});
afterEach(() => {
  scene.dispose();
  engine.dispose();
});

it('stops at the first missing mesh, never asks a ready one again, and reveals on a complete check', () => {
  const missing = new Set([3]),
    asked = Array.from({ length: 50 }, (_, i) =>
      vi.spyOn(MeshBuilder.CreateBox(`box-${i}`, {}, scene), 'isReady').mockImplementation(() => !missing.has(i)),
    );
  const complete = vi.spyOn(scene, 'isReady').mockImplementation(() => !missing.size),
    readiness = new SceneReadiness(scene);
  expect(readiness.check(0)).toBe(false);
  for (const spy of asked) spy.mockClear();
  for (let frame = 1; frame <= 30; frame++) expect(readiness.check(frame * 16)).toBe(false);
  expect(asked.reduce((sum, spy) => sum + spy.mock.calls.length, 0)).toBeLessThanOrEqual(50 + 30);
  expect(complete).toHaveBeenCalledTimes(1);
  missing.clear();
  expect(readiness.check(500)).toBe(true);
  expect(complete).toHaveBeenCalledTimes(2);
});

it('spaces the complete checks when no mesh is missing', () => {
  const complete = vi.spyOn(scene, 'isReady').mockReturnValue(false),
    readiness = new SceneReadiness(scene);
  for (let now = 0; now < 1500; now += 16) readiness.check(now);
  expect(complete.mock.calls.length).toBeLessThanOrEqual(10);
  complete.mockReturnValue(true);
  expect(readiness.check(2000)).toBe(true);
});

it('asks for the shaders once while meshes are still being made, and answers after', () => {
  const complete = vi.spyOn(scene, 'isReady').mockReturnValue(true),
    readiness = new SceneReadiness(scene);
  for (let now = 0; now < 1000; now += 16) expect(readiness.check(now, false)).toBe(false);
  expect(complete).toHaveBeenCalledTimes(1);
  expect(readiness.check(1016)).toBe(true);
  expect(complete).toHaveBeenCalledTimes(2);
});

it('does not wait for a mesh removed meanwhile', () => {
  const box = MeshBuilder.CreateBox('box', {}, scene);
  vi.spyOn(box, 'isReady').mockReturnValue(false);
  const readiness = new SceneReadiness(scene);
  expect(readiness.check(0)).toBe(false);
  box.dispose();
  expect(readiness.check(200)).toBe(true);
});

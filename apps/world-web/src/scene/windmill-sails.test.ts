import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { freezeStaticHierarchy } from './static-transforms';
import { attachSails, SAIL_CALM, SAIL_SPEED, turnSails } from './windmill-sails';

let engine: NullEngine, scene: Scene;
beforeEach(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
});
afterEach(() => {
  scene.dispose();
  engine.dispose();
});

/** A frozen building, its walls and one set of sails a level of detail. */
function mill(levels = 1) {
  const building = new Mesh('mill', scene),
    walls = MeshBuilder.CreateBox('walls', {}, scene);
  walls.parent = building;
  const sails = Array.from({ length: levels }, (_, i) => {
    const mesh = MeshBuilder.CreateBox(`sails-${i}`, {}, scene);
    mesh.parent = building;
    mesh.position.y = 2;
    attachSails(mesh, building);
    return mesh;
  });
  freezeStaticHierarchy(building);
  return { building, walls, sails };
}
/** Radians turned over the last of `seconds` of a steady wind. */
function pace(sails: Mesh, wind: number, seconds = 40) {
  let before = 0;
  turnSails(scene, 0, wind);
  for (let frame = 1; frame <= seconds * 60; frame++) {
    if (frame === (seconds - 1) * 60 + 1) before = sails.rotation.z;
    turnSails(scene, (frame * 1000) / 60, wind);
  }
  const turned = before - sails.rotation.z;
  return turned < 0 ? turned + 2 * Math.PI : turned;
}

it('turns with the strength of the wind and stands still in a calm', () => {
  const { sails } = mill(),
    [mesh] = sails as [Mesh];
  expect(pace(mesh, SAIL_CALM / 2)).toBe(0);
  const breeze = pace(mesh, 0.3),
    gale = pace(mesh, 1);
  expect(gale / breeze).toBeCloseTo(1 / 0.3, 1);
  expect(gale).toBeGreaterThan(SAIL_SPEED * 0.85);
  expect(gale).toBeLessThan(SAIL_SPEED * 1.15);
});

it('starts from rest and follows a change of wind little by little, even after a hidden tab', () => {
  const { sails } = mill(),
    [mesh] = sails as [Mesh];
  turnSails(scene, 0, 1);
  expect(mesh.rotation.z).toBe(0);
  let last = 0;
  for (let frame = 1; frame <= 60; frame++) {
    turnSails(scene, (frame * 1000) / 60, 1);
    // Less than its full speed: a mill has weight.
    expect(last - mesh.rotation.z).toBeLessThan((SAIL_SPEED * 0.3) / 60);
    last = mesh.rotation.z;
  }
  turnSails(scene, 3_600_000, 1);
  expect(last - mesh.rotation.z).toBeLessThan(0.05);
});

it('keeps its levels of detail at the same angle and turns nothing else', () => {
  const { walls, sails } = mill(3),
    other = mill();
  pace(sails[0]!, 1, 5);
  expect(new Set(sails.map((mesh) => mesh.rotation.z)).size).toBe(1);
  expect(sails[0]!.rotation.z).not.toBe(other.sails[0]!.rotation.z);
  expect(walls.isWorldMatrixFrozen).toBe(true);
  // The world pose follows, though the building is frozen.
  const matrix = vi.spyOn(walls, 'computeWorldMatrix');
  for (const mesh of sails) {
    expect(mesh.isWorldMatrixFrozen).toBe(false);
    expect(mesh.computeWorldMatrix().m[0]).toBeCloseTo(Math.cos(mesh.rotation.z), 5);
  }
  expect(matrix).not.toHaveBeenCalled();
});

it('forgets a demolished mill', () => {
  const { building, sails } = mill(),
    [mesh] = sails as [Mesh];
  building.dispose();
  const angle = mesh.rotation.z;
  turnSails(scene, 0, 1);
  for (let frame = 1; frame < 100; frame++) turnSails(scene, frame * 16, 1);
  expect(mesh.rotation.z).toBe(angle);
});

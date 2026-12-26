import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Ray } from '@babylonjs/core/Culling/ray';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Scene } from '@babylonjs/core/scene';
import { buildingUnderRay } from './building-pointer';

let engine: NullEngine, scene: Scene;
beforeEach(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
});
afterEach(() => {
  scene.dispose();
  engine.dispose();
});

function building(name: string, x: number) {
  const root = new Mesh(name, scene),
    body = MeshBuilder.CreateBox(`${name}-body`, { size: 2 }, scene);
  body.parent = root;
  root.position.x = x;
  root.computeWorldMatrix(true);
  body.computeWorldMatrix(true);
  return { root, body };
}
const along = (y: number) => new Ray(new Vector3(-10, y, 0), new Vector3(1, 0, 0));

it('finds the nearest building without reading a triangle', () => {
  const far = building('far', 8),
    near = building('near', 0);
  const triangles = [far, near].flatMap(({ root, body }) => [
    vi.spyOn(root, 'intersects'),
    vi.spyOn(body, 'intersects'),
  ]);
  expect(buildingUnderRay(along(0), [far.root, near.root])).toBe(near.root);
  expect(buildingUnderRay(along(5), [far.root, near.root])).toBeNull();
  for (const spy of triangles) expect(spy).not.toHaveBeenCalled();
});

it('ignores what is hidden, not pickable or behind the pointer', () => {
  const near = building('near', 0),
    far = building('far', 8),
    behind = building('behind', -20);
  const roots = [near.root, far.root, behind.root];
  near.body.isPickable = false;
  expect(buildingUnderRay(along(0), roots)).toBe(far.root);
  far.root.setEnabled(false);
  expect(buildingUnderRay(along(0), roots)).toBeNull();
});

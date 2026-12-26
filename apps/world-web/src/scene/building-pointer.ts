import type { Ray } from '@babylonjs/core/Culling/ray';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';

/** Distance along the ray to an axis-aligned box, or null when it misses. */
export function rayBoxDistance(ray: Pick<Ray, 'origin' | 'direction'>, min: Vector3, max: Vector3): number | null {
  let near = 0,
    far = Infinity;
  for (const axis of ['x', 'y', 'z'] as const) {
    const origin = ray.origin[axis],
      direction = ray.direction[axis];
    if (Math.abs(direction) < 1e-9) {
      if (origin < min[axis] || origin > max[axis]) return null;
      continue;
    }
    const a = (min[axis] - origin) / direction,
      b = (max[axis] - origin) / direction;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return null;
  }
  return near;
}

/** The building under the pointer, by the boxes of its parts and never their triangles: picking
 * the triangles of a big village took 0.5 to 0.85 s of a hover (#74). Returns the nearest root. */
export function buildingUnderRay<T extends AbstractMesh>(
  ray: Pick<Ray, 'origin' | 'direction'>,
  roots: Iterable<T>,
): T | null {
  let nearest: T | null = null,
    distance = Infinity;
  for (const root of roots) {
    if (!root.isEnabled()) continue;
    for (const part of [root, ...root.getChildMeshes(false)]) {
      if (!part.isPickable || !part.isVisible || !part.isEnabled() || !part.getTotalVertices()) continue;
      const box = part.getBoundingInfo().boundingBox,
        hit = rayBoxDistance(ray, box.minimumWorld, box.maximumWorld);
      if (hit !== null && hit < distance) {
        distance = hit;
        nearest = root;
      }
    }
  }
  return nearest;
}

import { Node } from '@babylonjs/core/node';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

/**
 * A mesh drawing the geometry of `source`, without its pose, material or metadata. `Mesh.clone`
 * walks every property of both prototypes at each call: about 1.5 s over the loading of a big
 * village (#12).
 */
export function shareGeometry(source: Mesh, name: string, parent: TransformNode | null = null): Mesh {
  const mesh = new Mesh(name, source.getScene());
  mesh.parent = parent;
  source.geometry?.applyToMesh(mesh);
  return mesh;
}

/** Makes `clone` of a node without geometry copy only what a compiled building gives such a node. */
export function cloneLightly(source: Mesh): void {
  source.clone = (name = '', parent = null) => {
    const mesh = new Mesh(name, source.getScene());
    mesh.parent = parent instanceof Node ? parent : null;
    mesh.position.copyFrom(source.position);
    mesh.rotation.copyFrom(source.rotation);
    mesh.rotationQuaternion = source.rotationQuaternion?.clone() ?? null;
    mesh.scaling.copyFrom(source.scaling);
    mesh.setPivotMatrix(source.getPivotMatrix(), false);
    mesh.metadata = source.metadata;
    mesh.isVisible = source.isVisible;
    mesh.isPickable = source.isPickable;
    mesh.receiveShadows = source.receiveShadows;
    mesh.setEnabled(source.isEnabled(false));
    return mesh;
  };
}

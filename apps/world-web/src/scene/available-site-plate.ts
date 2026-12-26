import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Geometry } from '@babylonjs/core/Meshes/geometry';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';

/**
 * The picking plate of a free construction site. Its material is fully
 * transparent (alpha 0): it never showed anything, but in construction and
 * terraforming modes each visible plate was one more sorted transparent draw
 * call (≈ 250 in the Bressuire view, twice the draw calls of the free view,
 * docs/SPEC-TERRAFORMATION-OUTIL.md §7.14). With visibility 0 Babylon leaves it
 * out of the active meshes; `isVisible` and `isPickable` still let construction
 * picking find it. `baseVisibility` is what the LOD fade of the village meshes
 * multiplies: it keeps the plate at 0.
 */
export function createAvailableSitePlate(
  scene: Scene,
  name: string,
  highlighted: boolean,
  material: Material,
  visible: boolean,
): Mesh {
  const marker = plateMesh(scene, name, highlighted);
  marker.material = material;
  // Picking/preview plates belong only to construction. The LOD fade must
  // neither reveal them outside that mode nor replace their base opacity.
  showAvailableSitePlate(marker, visible);
  marker.metadata = { baseVisibility: 0 };
  marker.visibility = 0;
  return marker;
}

/** One box per scene and size: a village has more than a thousand free sites. */
const boxes = new WeakMap<Scene, Map<boolean, Geometry>>();
function plateMesh(scene: Scene, name: string, highlighted: boolean): Mesh {
  let shared = boxes.get(scene);
  if (!shared) boxes.set(scene, (shared = new Map()));
  const geometry = shared.get(highlighted);
  // Babylon frees a geometry with its last mesh.
  if (geometry && !geometry.isDisposed()) {
    const mesh = new Mesh(name, scene);
    geometry.applyToMesh(mesh);
    return mesh;
  }
  const side = highlighted ? 2.3 : 2.15,
    mesh = MeshBuilder.CreateBox(name, { height: highlighted ? 0.045 : 0.018, width: side, depth: side }, scene);
  shared.set(highlighted, mesh.geometry!);
  return mesh;
}

/**
 * Shows or hides a free site's plate and its highlight border. A hidden plate is
 * also disabled, so selectEnabledCandidates (enabled-candidates.ts) leaves it out
 * of the meshes Babylon evaluates every frame: 1 426 plates were 37 % of the
 * Bressuire meshes (docs/SPEC-RENDU-P5-OBJETS-TRIES-2026-12-10.md §3.1). Every
 * picking predicate already requires isEnabled() && isVisible: what can be
 * picked, hovered or highlighted does not change.
 */
export function showAvailableSitePlate(plate: Mesh, shown: boolean): void {
  plate.isVisible = shown;
  for (const border of plate.getChildMeshes()) border.isVisible = shown;
  if (plate.isEnabled(false) !== shown) plate.setEnabled(shown);
}

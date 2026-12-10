import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Ray } from '@babylonjs/core/Culling/ray';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import '@babylonjs/core/Culling/ray';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { createAvailableSitePlate, showAvailableSitePlate } from './available-site-plate';
import { selectEnabledCandidates } from './enabled-candidates';

it('leaves hidden free-site plates out of the evaluated meshes and restores them in construction mode (P5 §3.1)', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    new ArcRotateCamera('camera', 0, 0.8, 60, Vector3.Zero(), scene);
    selectEnabledCandidates(scene);
    const material = new StandardMaterial('available-site', scene);
    material.alpha = 0;
    const plates = Array.from({ length: 200 }, (_, i) => {
      // Outside construction mode, as BabylonVillageScene creates and syncs them.
      const plate = createAvailableSitePlate(scene, `site-${i}`, i % 50 === 0, material, false);
      plate.position.set((i % 20) * 2.5 - 25, 0.075, Math.floor(i / 20) * 2.5 - 12);
      plate.metadata = { ...plate.metadata, siteId: `site-${i}` };
      if (i % 50 === 0) {
        const border = MeshBuilder.CreateBox(`site-border-${i}`, {}, scene);
        border.parent = plate;
        border.isVisible = plate.isVisible;
      }
      showAvailableSitePlate(plate, false);
      return plate;
    });
    const candidates = () => scene.getActiveMeshCandidates().length;
    expect(candidates()).toBe(0);
    expect(plates.every((plate) => !plate.isVisible && !plate.isEnabled())).toBe(true);
    // Construction mode: only buildable sites are shown; the loop also sets isPickable.
    const canBuild = (i: number) => i % 3 !== 0;
    for (const [i, plate] of plates.entries()) {
      showAvailableSitePlate(plate, canBuild(i));
      plate.isPickable = canBuild(i);
    }
    const shown = plates.filter((_, i) => canBuild(i)),
      hidden = plates.filter((_, i) => !canBuild(i));
    expect(shown.every((plate) => plate.isEnabled() && plate.isVisible && plate.isPickable)).toBe(true);
    expect(hidden.every((plate) => !plate.isEnabled() && !plate.isVisible)).toBe(true);
    const bordered = plates[50]!.getChildMeshes()[0]!;
    expect(bordered.isEnabled() && bordered.isVisible).toBe(true);
    expect(plates[0]!.getChildMeshes()[0]!.isEnabled()).toBe(false);
    // Buildable plates and their borders (sites 50 and 100; 0 and 150 are not buildable).
    expect(candidates()).toBe(shown.length + 2);
    scene.render();
    // The plates themselves are never drawn (visibility 0); the two borders are.
    expect(scene.getActiveMeshes().length).toBe(2);
    const pick = (plate: (typeof plates)[number]) =>
      scene.pickWithRay(
        new Ray(plate.position.add(new Vector3(0, 5, 0)), new Vector3(0, -1, 0), 10),
        (mesh) => mesh.isEnabled() && mesh.isVisible && mesh.isPickable && typeof mesh.metadata?.siteId === 'string',
      )?.pickedMesh;
    expect(pick(plates[41]!)).toBe(plates[41]);
    expect(pick(plates[42]!)).toBeFalsy();
    // Leaving construction mode disables them again.
    for (const plate of plates) showAvailableSitePlate(plate, false);
    expect(candidates()).toBe(0);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('keeps 300 construction plates pickable without a single draw call (§7.14)', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    new ArcRotateCamera('camera', 0, 0.8, 60, Vector3.Zero(), scene);
    const material = new StandardMaterial('available-site', scene);
    material.alpha = 0;
    const plates = [];
    for (let i = 0; i < 300; i++) {
      const plate = createAvailableSitePlate(scene, `site-${i}`, i % 50 === 0, material, true);
      plate.position.set((i % 20) * 2.5 - 25, 0.075, Math.floor(i / 20) * 2.5 - 20);
      plate.metadata = { ...plate.metadata, siteId: `site-${i}` };
      plates.push(plate);
    }
    // As the LOD fade of the village meshes: base visibility × mode factor.
    for (const plate of plates) plate.visibility = plate.metadata.baseVisibility * 1;
    scene.render();
    expect(scene.getActiveMeshes().length).toBe(0);
    // Construction picking (isEnabled, isVisible, isPickable, siteId) still finds a plate.
    const target = plates[42]!;
    const hit = scene.pickWithRay(
      new Ray(target.position.add(new Vector3(0, 5, 0)), new Vector3(0, -1, 0), 10),
      (mesh) => mesh.isEnabled() && mesh.isVisible && mesh.isPickable && typeof mesh.metadata?.siteId === 'string',
    );
    expect(hit?.pickedMesh).toBe(target);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

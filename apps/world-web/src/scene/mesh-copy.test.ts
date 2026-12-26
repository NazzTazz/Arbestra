import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { createAvailableSitePlate } from './available-site-plate';
import { cloneLightly } from './mesh-copy';

it('clones an empty node like Babylon does', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    const source = new Mesh('node', scene);
    source.position.set(1, 2, 3);
    source.rotationQuaternion = Quaternion.RotationYawPitchRoll(0.4, 0.2, 0.1);
    source.scaling.set(2, 1, 0.5);
    source.metadata = { buildingAttachment: 'sails' };
    source.isVisible = false;
    const generic = source.clone('copy');
    cloneLightly(source);
    const light = source.clone('copy');
    for (const mesh of [generic, light]) mesh.computeWorldMatrix(true);
    expect(light.getWorldMatrix().asArray()).toEqual(generic.getWorldMatrix().asArray());
    expect(light.metadata).toEqual(generic.metadata);
    expect([light.isVisible, light.isPickable, light.isEnabled(), light.receiveShadows]).toEqual([
      generic.isVisible,
      generic.isPickable,
      generic.isEnabled(),
      generic.receiveShadows,
    ]);
    expect(light.rotationQuaternion).not.toBe(source.rotationQuaternion);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('draws every free-site plate from one box, made again after the last one is gone', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    const material = new StandardMaterial('available-site', scene),
      plate = (i: number, highlighted = false) =>
        createAvailableSitePlate(scene, `site-${i}`, highlighted, material, true);
    const plates = Array.from({ length: 300 }, (_, i) => plate(i));
    expect(scene.geometries).toHaveLength(1);
    expect(plate(300, true).geometry).not.toBe(plates[0]!.geometry);
    for (const mesh of plates) mesh.dispose(false, false);
    expect(plate(0).getTotalVertices()).toBe(24);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

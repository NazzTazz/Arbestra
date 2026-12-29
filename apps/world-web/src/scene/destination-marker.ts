import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Scene } from '@babylonjs/core/scene';

/** Camera radius under which the marker keeps its size; beyond, it grows with the distance. */
const NEAR = 60;

/** The place chosen on the map for a cartographer: a ring on the ground and a pin above it. */
export class DestinationMarker {
  #ring: Mesh | null = null;
  constructor(private readonly scene: Scene) {}

  /** Built at the first choice; null hides it. */
  place(at: { x: number; y: number; z: number } | null): void {
    if (at && !this.#ring) {
      const material = new StandardMaterial('destination-marker', this.scene);
      material.emissiveColor = Color3.FromHexString('#ffd257');
      material.disableLighting = true;
      this.#ring = CreateTorus('destination-ring', { diameter: 3, thickness: 0.3, tessellation: 24 }, this.scene);
      const pin = CreateCylinder(
        'destination-pin',
        { height: 3, diameterTop: 1.1, diameterBottom: 0, tessellation: 8 },
        this.scene,
      );
      pin.position.y = 2.2;
      pin.parent = this.#ring;
      for (const mesh of [this.#ring, pin]) {
        mesh.material = material;
        mesh.isPickable = false;
      }
    }
    this.#ring?.setEnabled(at !== null);
    if (at) this.#ring!.position.copyFromFloats(at.x, at.y + 0.2, at.z);
  }

  /** Every frame: as large on screen from far away as from near. */
  update(cameraRadius: number): void {
    if (this.#ring?.isEnabled()) this.#ring.scaling.setAll(Math.max(1, cameraRadius / NEAR));
  }

  dispose(): void {
    this.#ring?.dispose(false, true);
  }
}

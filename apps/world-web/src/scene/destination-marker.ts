import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { TravelCell } from '@arbestra/contracts';
import type { RegionalSurface } from './regional-villages';
import type { WorldSpace } from './world-space';

/** Camera radius under which the marker keeps its size; beyond, it grows with the distance. */
const NEAR = 60;

/** The place chosen on the map for a cartographer: a ring on the ground and a pin above it. */
export class DestinationMarker {
  #ring: Mesh | null = null;
  #cell: TravelCell | null = null;
  /** What the ring was placed with: the origin, and the surface stamp of its cell (NaN: to place). */
  #version = NaN;
  #stamp = NaN;
  constructor(
    private readonly scene: Scene,
    private readonly ground: (cellX: number, cellY: number) => number | null,
  ) {}

  /** Null hides it. A cell is placed at the next frame. */
  choose(cell: TravelCell | null): void {
    this.#cell = cell && { cellX: cell.cellX, cellY: cell.cellY };
    this.#version = NaN;
    if (!cell) this.#ring?.setEnabled(false);
  }

  /** Built at the first choice. */
  #place(x: number, y: number, z: number): void {
    if (!this.#ring) {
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
    this.#ring.setEnabled(true);
    this.#ring.position.copyFromFloats(x, y + 0.2, z);
  }

  /**
   * Every frame, O(1): kept on its cell across origin shifts and on the surface under it, read again
   * only when one of them moves; as large on screen from far away as from near.
   */
  update(cameraRadius: number, space: WorldSpace | null, surface: Pick<RegionalSurface, 'surfaceStampAt'>): void {
    const cell = this.#cell;
    if (cell && space) {
      const stamp = surface.surfaceStampAt(cell.cellX, cell.cellY);
      if (space.version !== this.#version || stamp !== this.#stamp) {
        this.#version = space.version;
        this.#stamp = stamp;
        const { x, z } = space.project(cell);
        this.#place(x, this.ground(cell.cellX, cell.cellY) ?? 0, z);
      }
    }
    if (this.#ring?.isEnabled()) this.#ring.scaling.setAll(Math.max(1, cameraRadius / NEAR));
  }

  dispose(): void {
    this.#ring?.dispose(false, true);
  }
}

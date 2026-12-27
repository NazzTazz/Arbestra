import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';

/** Between two complete checks, when only something else than a mesh is missing. */
const COMPLETE_CHECK_MS = 150;

/**
 * `scene.isReady()` for the frames spent behind the loading cover. Each call walks every mesh and
 * rebuilds its material defines: 1 to 2 s over the loading of a big village (#12). The first call
 * starts every compilation; the next ones stop at the first mesh still missing and never ask again
 * a mesh found ready. The complete check then runs once more, so `true` always comes from Babylon.
 */
export class SceneReadiness {
  #waiting: AbstractMesh[] = [];
  #completeAt = -Infinity;
  #asked = 0;
  constructor(private readonly scene: Scene) {}
  /** Share of the meshes found ready since the shaders were asked for. */
  get done(): number {
    return this.#asked ? 1 - this.#waiting.length / this.#asked : 0;
  }
  /** `complete`: false while meshes are still being made. The shaders are asked for, the answer waits. */
  check(now: number, complete = true): boolean {
    if (this.#waiting.length) {
      if (!this.#advance()) return false;
    } else if (now - this.#completeAt < COMPLETE_CHECK_MS) return false;
    if (!complete && this.#completeAt > -Infinity) return false;
    this.#completeAt = now;
    if (this.scene.isReady()) return complete;
    this.#waiting = [...this.scene.meshes];
    this.#asked = this.#waiting.length;
    return false;
  }
  /** Drops the meshes that are ready; false at the first one that is not. */
  #advance(): boolean {
    const engine = this.scene.getEngine(),
      pass = engine.currentRenderPassId;
    // As scene.isReady(): effects are kept per render pass, the camera's here.
    engine.currentRenderPassId = this.scene.activeCamera?.renderPassId ?? pass;
    try {
      for (let mesh = this.#waiting.at(-1); mesh; mesh = this.#waiting.at(-1)) {
        if (!mesh.isDisposed() && mesh.subMeshes?.length && !mesh.isReady(true)) return false;
        this.#waiting.pop();
      }
      return true;
    } finally {
      engine.currentRenderPassId = pass;
    }
  }
}

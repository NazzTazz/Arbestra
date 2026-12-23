/**
 * The sails of the windmills, turned by the wind of the place in view (`windAt`).
 * Presentation only: they turn whether the mill is at work or not, and their
 * angle is nobody's business but this screen's.
 */
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import { keepWorldMatrixDynamic } from './static-transforms';

/** Radians a second in the strongest wind: a turn every four seconds. */
export const SAIL_SPEED = 1.55;
/** Below this wind they stand still. */
export const SAIL_CALM = 0.08;
/** Seconds they take to follow the wind. */
const INERTIA = 4;

interface Mill {
  angle: number;
  speed: number;
  /** No two mills keep step. */
  temper: number;
  /** One mesh a level of detail, only one of them shown. */
  sails: Set<AbstractMesh>;
}
interface Mills {
  of: Map<AbstractMesh, Mill>;
  last: number;
}
const scenes = new WeakMap<Scene, Mills>();

/** Gives the wind the sails of `building`; they leave with either of them. */
export function attachSails(sails: AbstractMesh, building: AbstractMesh): void {
  const scene = building.getScene();
  let mills = scenes.get(scene);
  if (!mills) scenes.set(scene, (mills = { of: new Map(), last: 0 }));
  let mill = mills.of.get(building);
  if (!mill) {
    // As the works leave them: at rest.
    mill = { angle: 0, speed: 0, temper: 0.9 + ((building.uniqueId * 0.618) % 1) * 0.2, sails: new Set() };
    mills.of.set(building, mill);
    building.onDisposeObservable.addOnce(() => mills.of.delete(building));
  }
  const { sails: all } = mill;
  all.add(sails);
  sails.onDisposeObservable.addOnce(() => all.delete(sails));
  keepWorldMatrixDynamic(sails);
  sails.rotationQuaternion = null;
  sails.rotation.z = mill.angle;
}

/** Once a frame: a few numbers a mill, and nothing at all without one. */
export function turnSails(scene: Scene, now: number, wind: number): void {
  const mills = scenes.get(scene);
  if (!mills?.of.size) return;
  const dt = Math.max(0, Math.min(0.1, (now - mills.last) / 1000)),
    follow = 1 - Math.exp(-dt / INERTIA),
    pace = wind > SAIL_CALM ? wind * SAIL_SPEED : 0;
  mills.last = now;
  for (const mill of mills.of.values()) {
    mill.speed += (pace * mill.temper - mill.speed) * follow;
    if (mill.speed < 0.005) continue;
    // Clockwise seen from the yard: each sail's stock leads its canvas.
    mill.angle = (mill.angle - mill.speed * dt) % (2 * Math.PI);
    for (const sails of mill.sails) sails.rotation.z = mill.angle;
  }
}

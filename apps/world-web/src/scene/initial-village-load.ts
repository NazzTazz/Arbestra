export type InitialLoadPhase = 'terrain' | 'details' | 'buildings' | 'routes' | 'render' | 'ready';
export interface InitialLoadProgress {
  phase: InitialLoadPhase;
  completed: number;
  total: number;
  error: string | null;
  /** Share of the whole loading already done, for the bar: 0 to 1, in whole percents, never back. */
  fraction: number;
}
export interface InitialLoadEvidence {
  ground: { completed: number; total: number };
  detailsPending: number;
  terrainFailed: boolean;
  /** Buildings still to assemble or whose model is still loading. */
  buildingsLeft: number;
  buildingsFailed: boolean;
  routesPrepared: boolean;
  /** Road sectors still without their curbs or stone: they used to appear up to 6 s after the reveal (#12). */
  roadSectorsLeft: number;
  /** Share of the scene's meshes found ready to draw (`SceneReadiness.done`), null before the first hidden frame. */
  meshesReady: number | null;
  rendered: boolean;
}

/**
 * Where the bar stands when each part of the loading starts. The widths are the shares of the time measured on the slow
 * laptop (27 December, 11 to 12 s; close to those of a fast one), so that the bar moves at an even pace: page, village
 * read, scene (30 %), ground and buildings (36 %), roads (12 %), curbs and first frame (22 %).
 */
export const LOADING_BAR = {
  page: 0.03,
  app: 0.08,
  village: 0.12,
  scene: 0.24,
  ground: 0.3,
  routes: 0.66,
  render: 0.78,
};

/** How much of a count is done, against the highest value it had. */
class Countdown {
  #most = 0;
  done(left: number): number {
    this.#most = Math.max(this.#most, left);
    return this.#most ? 1 - left / this.#most : 1;
  }
}

/** A reveal requires actual geometry and a rendered frame, never a timer or an empty demand. */
export class InitialVillageLoad {
  ready = false;
  #fraction = 0;
  readonly #buildings = new Countdown();
  readonly #roads = new Countdown();
  /** Only counts of work really done move the bar: a part that waits shows it. */
  #advance(phase: InitialLoadPhase, e: InitialLoadEvidence): number {
    const buildings = this.#buildings.done(e.buildingsLeft),
      roads = this.#roads.done(e.roadSectorsLeft),
      { ground, routes, render } = LOADING_BAR;
    const at =
      phase === 'ready'
        ? 1
        : phase === 'render'
          ? render + (1 - render) * (e.meshesReady === null ? 0 : 0.15 + roads * 0.6 + e.meshesReady * 0.2)
          : phase === 'routes'
            ? routes
            : ground +
              (routes - ground) *
                ((e.ground.total ? e.ground.completed / e.ground.total : 0) * 0.6 +
                  (e.ground.total ? buildings : 0) * 0.4);
    this.#fraction = Math.max(this.#fraction, Math.floor(at * 100) / 100);
    return this.#fraction;
  }
  observe(e: InitialLoadEvidence): InitialLoadProgress {
    if (this.ready) return { phase: 'ready', ...e.ground, error: null, fraction: 1 };
    const phase: InitialLoadPhase =
      !e.ground.total || e.ground.completed < e.ground.total
        ? 'terrain'
        : e.detailsPending
          ? 'details'
          : e.buildingsLeft || e.buildingsFailed
            ? 'buildings'
            : !e.routesPrepared
              ? 'routes'
              : !e.rendered || e.roadSectorsLeft
                ? 'render'
                : 'ready';
    const error = e.terrainFailed
      ? 'Le terrain est momentanément inaccessible. Nouvelle tentative en cours…'
      : e.buildingsFailed
        ? 'Certains bâtiments n’ont pas pu être chargés.'
        : null;
    this.ready = phase === 'ready' && !error;
    const shown = phase === 'ready' && error ? 'terrain' : phase;
    return { phase: shown, ...e.ground, error, fraction: this.#advance(shown, e) };
  }
}

/**
 * Whether the villagers walk this frame. Never behind the loading cover (opaque, full screen): the
 * frames there come about 300 ms apart and each one caught up four traffic steps of walkers no one
 * saw, 10 to 25 ms a frame with desire paths on (15 November, Bressuire). Figures resume on the
 * first visible frame, as after a long absence. Then only in the village view, close enough to see
 * them.
 */
export function villagersAnimated(ready: boolean, mode: string, cameraRadius: number): boolean {
  return ready && mode === 'village' && cameraRadius < 165;
}

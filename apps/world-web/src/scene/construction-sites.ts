/**
 * The buildings under construction (docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §5, lot C). The scene
 * creates one root per works; this loads its baked model, sets its clock from the server's dates,
 * places its stocks in the village and animates its crew. Presentation only: nothing here completes
 * a building.
 */
import { infrastructurePlanSurface, type TravelRoute, type VillageCell, type VillageState } from '@arbestra/contracts';
import '@babylonjs/core/Meshes/instancedMesh';
import type { Plane } from '@babylonjs/core/Maths/math.plane';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import type { Scene } from '@babylonjs/core/scene';
import { bakedContainer, instantiateBakedBuilding, preloadBakedBuilding } from './building-assets';
import {
  CONSTRUCTION_VERSION,
  decodeTrack,
  Gesture,
  nominalSeconds,
  sampleTrack,
  type BuilderPoint,
  type BuilderTrack,
  type ConstructionMeshData,
  type ConstructionSiteData,
  type Rect,
} from './construction-format';
import { CONSTRUCTION_CLOCK, constructionClock, prepareConstruction } from './construction-shader';
import {
  alongRoute,
  CARRIER_SPEED,
  carrierDuring,
  carrierRest,
  rectGap,
  sharedSides,
  stockRect,
  yardSteps,
  type CarrierPose,
  type StockKind,
  type Yard,
} from './construction-yard';
import { refreshStaticHierarchy } from './static-transforms';
import { CrewFigures, Held, REBEL_CLOTHES, type FigureLook, type FigureMaterials } from './crew-figures';
import { HAIR_STYLES } from './worker-figure';
import { ease, gestureSeed, mixPose, newPose, StrikePlan, walkPose, type Pose } from './worker-gestures';
import { workerAppearance } from './worker-motion';

/** All in scene coordinates. */
export interface SiteHooks {
  /** Ground a body of this radius can stand on. */
  free(x: number, z: number, radius: number): boolean;
  path(x: number, z: number): boolean;
  height(x: number, z: number): number | null;
  /** Anything around this point that would move a stock, as one comparable value. */
  surroundings(x: number, z: number): string;
}

/** Sites with a crew at once, the nearest in view; the others rise without builders. */
const TEAMS = 6;
/** Two builders, two carriers, a mason and, at some works, a rebel or two more crews of two. */
const TEAM_SIZE = 10;
const REBEL = 5,
  CREWS = 6;
/** Room for one figure, its load and the frame of lag of the frustum planes. */
const FIGURE_REACH = 0.9;
/** A figurine's origin above its soles. */
const FEET = 0.215;
/** Above this a builder stands on the scaffold, not on the terrain. */
const CLIMBED = 0.5;
/** Works further apart than this never meet. */
const NEIGHBOUR = 14;
/** Milliseconds a frame may spend on placing stocks. */
const YARD_MS = 2;

interface Asset {
  /** Furthest a builder goes from the middle of the works; carriers go as far as the stocks. */
  reach: number;
  data: ConstructionSiteData;
  builders: [BuilderTrack, BuilderTrack];
  /** What the other figures follow, if there are any: the rebel, then the other crews. */
  others: Array<{ index: number; track: BuilderTrack }>;
}
interface Figure {
  /** Where it stands; nothing hangs from it, all the figures being one mesh. */
  root: TransformNode;
  look: FigureLook;
  held: Held;
  plan: StrikePlan;
  pose: Pose;
  walk: number;
  yaw: number;
  x: number;
  z: number;
  /** Not yet placed since it appeared: no movement to smooth from. */
  fresh: boolean;
}
interface Site {
  id: string;
  root: Mesh;
  angle: number;
  cos: number;
  sin: number;
  /** The building's frame without its mesh: stocks and crew, which are never picked. */
  node: TransformNode;
  crew: TransformNode;
  /** Builders 0 and 1, carriers 2 and 3, mason 4, rebel 5, other crews from 6; built when first shown. */
  figures: Array<Figure | undefined>;
  asset: Asset | null;
  /** Instances that read the clock: the model's own, and the demolition red's copies. */
  clocked: InstancedMesh[];
  followers: InstancedMesh[];
  clock: number;
  seconds: number;
  stocks: Partial<Record<StockKind, InstancedMesh>>;
  yard: Yard | null;
  context: string;
  stale: boolean;
  hidden: [boolean, boolean];
  /** Furthest a figure goes from the middle of the works. */
  reach: number;
}
interface Dates {
  start: number | null;
  end: number | null;
}

const assets = new WeakMap<AssetContainer, Asset>();
function assetOf(container: AssetContainer, key: string): Asset {
  let asset = assets.get(container);
  if (asset) return asset;
  const data = container.meshes.find((m) => m.metadata?.constructionSite)?.metadata.constructionSite as
    | ConstructionSiteData
    | undefined;
  if (data?.version !== CONSTRUCTION_VERSION) throw new Error(`Unsupported construction model: ${key}`);
  const builders: Asset['builders'] = [decodeTrack(data.builders[0]), decodeTrack(data.builders[1])],
    others: Asset['others'] = (data.crews ?? []).map((track, i) => ({ index: CREWS + i, track: decodeTrack(track) }));
  if (data.rebel) others.push({ index: REBEL, track: decodeTrack(data.rebel) });
  let furthest = 0;
  for (const { samples, x, y, z } of [...builders, ...others.map((other) => other.track)])
    for (let i = 0; i < samples; i++) furthest = Math.max(furthest, x[i]! ** 2 + y[i]! ** 2 + z[i]! ** 2);
  asset = { data, builders, others, reach: Math.sqrt(furthest) };
  prepareConstruction(container);
  assets.set(container, asset);
  return asset;
}

export class ConstructionSites {
  readonly #sites = new Map<AbstractMesh, Site>();
  readonly #dates = new Map<string, Dates>();
  readonly #nearest: Site[] = [];
  readonly #distances: number[] = [];
  readonly #point: BuilderPoint = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, gesture: Gesture.Idle };
  readonly #carrier: CarrierPose = { x: 0, z: 0, face: 0, moving: false, loaded: false };
  readonly #at = { x: 0, y: 0, z: 0 };
  readonly #next = newPose();
  readonly #low = newPose();
  readonly #high = newPose();
  /** The yard being worked out, over as many frames as it takes. */
  #job: { site: Site; steps: Generator<void, Yard>; done: (yard: Yard) => void } | null = null;
  /** Built with the first crew in the picture. */
  #crews: CrewFigures | null = null;
  #blend = 1;
  #last = 0;
  /** Smoothing of this frame, whatever its length. */
  #turn = 1;
  #bend = 1;

  constructor(
    private readonly scene: Scene,
    private readonly materials: FigureMaterials,
    private readonly hooks: SiteHooks,
  ) {}

  /** The dates of the works, at each publication; the meshes are not rebuilt. */
  publish(cells: readonly VillageCell[]): void {
    this.#dates.clear();
    for (const { building } of cells)
      if (building?.status === 'under-construction')
        this.#dates.set(building.id, {
          start: building.constructionStartedAt ? Date.parse(building.constructionStartedAt) : null,
          end: building.constructionCompletesAt ? Date.parse(building.constructionCompletesAt) : null,
        });
    this.refresh();
  }

  /** The village or its ground may have changed: each yard is checked again, one at a time. */
  refresh(): void {
    for (const site of this.#sites.values()) site.stale = true;
  }

  /** Puts the works `key` under a building root; disposing the root removes everything. */
  add(root: Mesh, key: string, buildingId: string): void {
    const node = new TransformNode(`construction-${buildingId}`, this.scene),
      crew = new TransformNode(`construction-${buildingId}-crew`, this.scene),
      angle = root.rotation.y;
    node.position.copyFrom(root.position);
    node.rotation.y = angle;
    crew.parent = node;
    crew.setEnabled(false);
    const site: Site = {
      id: buildingId,
      root,
      angle,
      cos: Math.cos(angle),
      sin: Math.sin(angle),
      node,
      crew,
      figures: [],
      asset: null,
      clocked: [],
      followers: [],
      clock: -1,
      seconds: 0,
      stocks: {},
      yard: null,
      context: '',
      stale: true,
      hidden: [false, false],
      reach: 0,
    };
    this.#sites.set(root, site);
    root.onDisposeObservable.addOnce(() => this.#remove(root));
    this.#load(site, key, 0);
  }

  /** The demolition red draws copies of a building's meshes: they read the same clock. */
  follow(root: AbstractMesh): void {
    const site = this.#sites.get(root);
    if (!site) return;
    site.followers = root
      .getChildMeshes()
      .filter(
        (mesh): mesh is InstancedMesh =>
          mesh instanceof InstancedMesh &&
          !!mesh.instancedBuffers &&
          CONSTRUCTION_CLOCK in mesh.instancedBuffers &&
          !site.clocked.includes(mesh),
      );
    for (const mesh of site.followers) mesh.instancedBuffers[CONSTRUCTION_CLOCK] = site.clock;
  }

  animate(now: number, figures: boolean, blend: number, view: { x: number; z: number }): void {
    if (!this.#sites.size) return this.#crews?.flush();
    const dt = Math.max(0, Math.min(0.1, (now - this.#last) / 1000));
    this.#last = now;
    this.#turn = 1 - 0.75 ** (dt * 60);
    this.#bend = 1 - 0.65 ** (dt * 60);
    if (blend !== this.#blend) {
      this.#blend = blend;
      if (this.#crews) this.#crews.mesh.visibility = blend;
    }
    this.#place();
    const nearest = this.#nearest,
      distances = this.#distances;
    nearest.length = distances.length = 0;
    for (const site of this.#sites.values()) {
      if (!site.asset) continue;
      site.node.position.copyFrom(site.root.position);
      const dates = this.#dates.get(site.id);
      site.seconds = nominalSeconds(now, dates?.start ?? null, dates?.end ?? null, site.asset.data.seconds);
      const clock = constructionClock(site.seconds);
      if (clock !== site.clock) this.#setClock(site, clock);
      const done = site.seconds / site.asset.data.seconds;
      if (!figures || blend <= 0 || done <= 0.002 || done >= 0.998) continue;
      const { x, y, z } = site.root.position;
      if (!this.#sees(x, y, z, site.reach + FIGURE_REACH)) continue;
      const distance = (site.root.position.x - view.x) ** 2 + (site.root.position.z - view.z) ** 2;
      let at = nearest.length;
      while (at > 0 && distances[at - 1]! > distance) at--;
      if (at >= TEAMS) continue;
      nearest.splice(at, 0, site);
      distances.splice(at, 0, distance);
      if (nearest.length > TEAMS) nearest.length = distances.length = TEAMS;
    }
    for (const site of this.#sites.values()) {
      const shown = nearest.includes(site);
      if (site.crew.isEnabled(false) !== shown) {
        site.crew.setEnabled(shown);
        if (shown) for (const figure of site.figures) if (figure) figure.fresh = true;
      }
      if (shown) this.#work(site, now);
    }
    this.#crews?.flush();
  }

  /** The local frame moved with its camera: so do the planes of the last render, which `animate` reads
   * before the next one. */
  shift(x: number, z: number): void {
    const planes = this.scene.frustumPlanes as Plane[] | undefined;
    if (planes) for (const plane of planes) plane.d += plane.normal.x * x + plane.normal.z * z;
  }

  /** Six plane tests, for a site then for each of its figures: what is out of the picture is neither
   * animated nor handed to Babylon. */
  #sees(x: number, y: number, z: number, reach: number): boolean {
    const planes = this.scene.frustumPlanes as readonly Plane[] | undefined;
    if (!planes) return true;
    for (const { normal, d } of planes) if (normal.x * x + normal.y * y + normal.z * z + d < -reach) return false;
    return true;
  }

  dispose(): void {
    for (const root of [...this.#sites.keys()]) this.#remove(root);
    this.#crews?.dispose();
    this.#crews = null;
  }

  #remove(root: AbstractMesh): void {
    const site = this.#sites.get(root);
    if (!site) return;
    this.#sites.delete(root);
    if (this.#job?.site === site) this.#job = null;
    site.node.dispose(false, false);
    this.refresh();
  }

  #load(site: Site, key: string, attempt: number): void {
    const { root } = site;
    root.metadata = { ...root.metadata, assetState: 'loading' };
    const gone = () => root.isDisposed() || this.scene.isDisposed || this.#sites.get(root) !== site;
    void bakedContainer(this.scene, key)
      .then((container) => {
        if (gone()) return;
        this.#build(site, container, key);
        root.metadata = { ...root.metadata, assetState: 'ready' };
        // The finished house is fetched now, so that completing never leaves a hole.
        preloadBakedBuilding(this.scene, key.replace(/chantier$/, 'finished'));
      })
      .catch((error) => {
        if (gone()) return;
        if (attempt < 2) {
          const timer = setTimeout(
            () => {
              if (!gone()) this.#load(site, key, attempt + 1);
            },
            500 * (attempt + 1),
          );
          root.onDisposeObservable.addOnce(() => clearTimeout(timer));
        } else {
          root.metadata = { ...root.metadata, assetState: 'error' };
          console.error('Construction asset failed', key, error);
        }
      });
  }

  #build(site: Site, container: AssetContainer, key: string): void {
    const asset = assetOf(container, key);
    instantiateBakedBuilding(container, site.root);
    for (const mesh of site.root.getChildMeshes()) {
      if (!(mesh instanceof InstancedMesh)) continue;
      const role = (mesh.metadata?.construction as ConstructionMeshData | undefined)?.role;
      if (!role) continue;
      site.clocked.push(mesh);
      if (role !== 'stone-stock' && role !== 'wood-stock') continue;
      site.stocks[role === 'stone-stock' ? 'stone' : 'wood'] = mesh;
      mesh.parent = site.node;
      mesh.isPickable = false;
      mesh.metadata = { construction: mesh.metadata.construction };
      mesh.setEnabled(false);
    }
    site.asset = asset;
    site.reach = asset.reach;
    this.#setClock(site, constructionClock(0));
    refreshStaticHierarchy(site.root);
    // Its apron now counts for its neighbours.
    this.refresh();
  }

  #setClock(site: Site, clock: number): void {
    site.clock = clock;
    for (const mesh of site.clocked) mesh.instancedBuffers[CONSTRUCTION_CLOCK] = clock;
    for (const mesh of site.followers) if (!mesh.isDisposed()) mesh.instancedBuffers[CONSTRUCTION_CLOCK] = clock;
  }

  /** The earlier works keep their places; the later one yields. */
  #older(a: Site, b: Site): boolean {
    const first = this.#dates.get(a.id)?.start ?? Infinity,
      second = this.#dates.get(b.id)?.start ?? Infinity;
    return first === second ? a.id < b.id : first < second;
  }

  /** One yard at a time, a little each frame, and only when its surroundings changed. */
  #place(): void {
    if (!this.#job) this.#plan();
    const job = this.#job;
    if (!job) return;
    const until = performance.now() + YARD_MS;
    do {
      const step = job.steps.next();
      if (!step.done) continue;
      this.#job = null;
      job.done(step.value);
      return;
    } while (performance.now() < until);
  }

  /** Starts on the oldest works whose surroundings changed. */
  #plan(): void {
    let site: Site | null = null;
    for (const other of this.#sites.values())
      if (other.stale && other.asset && (!site || this.#older(other, site))) site = other;
    if (!site) return;
    site.stale = false;
    const { root, asset } = site,
      { x, z } = root.position,
      neighbours = [...this.#sites.values()]
        .filter(
          (other) =>
            other !== site &&
            other.asset &&
            Math.max(Math.abs(other.root.position.x - x), Math.abs(other.root.position.z - z)) < NEIGHBOUR,
        )
        .sort((a, b) => (a.id < b.id ? -1 : 1)),
      older = neighbours.filter((other) => this.#older(other, site)),
      context = `${this.hooks.surroundings(x, z)}|${neighbours
        .map(
          (other) =>
            `${other.id}:${older.includes(other) ? JSON.stringify([other.yard?.stone, other.yard?.wood]) : ''}`,
        )
        .join()}`;
    if (context === site.context) return;
    site.context = context;
    // In the site's own frame: a scene rebased meanwhile moves every root, not these.
    const taken = neighbours.map((other) => localRect(site, sceneRect(other, other.asset!.data.apron)));
    for (const other of older)
      for (const kind of ['stone', 'wood'] as const) {
        const place = other.yard?.[kind];
        if (place) taken.push(localRect(site, sceneRect(other, stockRect(kind, place))));
      }
    const { cos, sin } = site,
      sceneX = (lx: number, lz: number) => root.position.x + cos * lx + sin * lz,
      sceneZ = (lx: number, lz: number) => root.position.z - sin * lx + cos * lz,
      height = (lx: number, lz: number) => {
        const ground = this.hooks.height(sceneX(lx, lz), sceneZ(lx, lz));
        return ground === null ? null : ground - root.position.y;
      };
    if (asset!.data.yard) return this.#settle(site, asset!.data.yard, height);
    const steps = yardSteps({
      apron: asset!.data.apron,
      gates: asset!.data.gates,
      stone: !!site.stocks.stone && asset!.data.woodFrom >= 0,
      wood: !!site.stocks.wood,
      free: (lx, lz, radius) =>
        taken.every((rect) => rectGap(lx, lz, rect) >= radius) &&
        this.hooks.free(sceneX(lx, lz), sceneZ(lx, lz), radius),
      path: (lx, lz) => this.hooks.path(sceneX(lx, lz), sceneZ(lx, lz)),
      height,
    });
    this.#job = { site, steps, done: (yard) => this.#settle(site, yard, height) };
    // Whichever way it faces, an older neighbour's builders use that passage: one crew is enough there.
    site.hidden = sharedSides(
      asset!.data.apron,
      older.map((other) => localRect(site, sceneRect(other, other.asset!.data.apron))),
    );
  }

  /** Puts the stocks where the yard has them. */
  #settle(site: Site, yard: Yard, height: (x: number, z: number) => number | null): void {
    site.yard = yard;
    const { carriers, turns, mason } = yard;
    site.reach = Math.max(
      site.asset!.reach,
      ...[
        ...[...carriers.stone, ...carriers.wood].flatMap((carrier) => carrier.route.points),
        ...turns.flatMap((turn) => turn.walk?.points ?? []),
        ...(mason.walk?.points ?? []),
        ...[mason.stone, mason.wood].filter((post) => post !== null),
      ].map((p) => Math.hypot(p.x, p.z)),
    );
    for (const kind of ['stone', 'wood'] as const) {
      const mesh = site.stocks[kind],
        place = yard[kind];
      if (!mesh) continue;
      mesh.setEnabled(!!place);
      if (!place) continue;
      mesh.position.set(place.x, height(place.x, place.z) ?? 0, place.z);
      mesh.rotationQuaternion = null;
      mesh.rotation.set(0, (place.turns * Math.PI) / 2, 0);
    }
    // The younger works next door keep clear of these stocks.
    const { x, z } = site.root.position;
    for (const other of this.#sites.values())
      if (
        other !== site &&
        Math.max(Math.abs(other.root.position.x - x), Math.abs(other.root.position.z - z)) < NEIGHBOUR &&
        this.#older(site, other)
      )
        other.stale = true;
  }

  /** One frame of a site's crew: `hooks.height` at most once per figure. */
  #work(site: Site, now: number): void {
    const { data } = site.asset!,
      dates = this.#dates.get(site.id)!,
      // Walking and striking go at their own pace, however long the works last.
      elapsed = (now - dates.start!) / 1000,
      // Real seconds since the works turned to timber.
      pace = (dates.end! - dates.start!) / 1000 / data.seconds,
      since = pace * (site.seconds - data.woodFrom),
      over = data.rest !== undefined && site.seconds > data.rest ? pace * (data.rest - data.woodFrom) : Infinity;
    for (let builder = 0; builder < 2; builder++)
      if (site.hidden[builder]) this.#hide(site, builder);
      else this.#builder(site, builder, elapsed);
    for (let k = 0; k < 2; k++) {
      const at = over < Infinity && site.yard ? Math.min(since, carrierRest(site.yard, k, over)) : since,
        stock = site.yard && carrierDuring(site.yard, k, at, this.#carrier);
      if (stock) this.#carry(site, 2 + k, this.#carrier, stock === 'wood');
      else this.#hide(site, 2 + k);
    }
    this.#mason(site, elapsed, since, over < Infinity);
    for (const { index, track } of site.asset!.others) this.#builder(site, index, elapsed, track);
  }

  #builder(site: Site, index: number, elapsed: number, track = site.asset!.builders[index]!): void {
    const point = sampleTrack(track, site.seconds, this.#point),
      next = this.#next;
    if (point.gesture === Gesture.Away) return this.#hide(site, index);
    const figure = this.#figure(site, index);
    let y = point.y;
    if (point.y < CLIMBED) y += this.#terrain(site, point.x, point.z) * (1 - Math.max(0, point.y) / CLIMBED);
    const moved = this.#step(figure, point.x, point.z);
    const face =
      Math.hypot(point.tx - point.x, point.tz - point.z) > 0.02
        ? Math.atan2(point.tx - point.x, point.tz - point.z)
        : moved > 1e-4
          ? Math.atan2(point.x - figure.x, point.z - figure.z)
          : figure.yaw;
    if (point.gesture === Gesture.Hammer) figure.plan.pose(elapsed, Infinity, next);
    else if (point.gesture === Gesture.Lay) {
      // The arms aim at the piece in hand: low, the builder bends; high, the hands go up.
      const rise = point.ty - point.y,
        reach = -Math.max(0.55, Math.min(2.7, Math.PI / 2 + Math.atan2(rise - 0.42, 0.3))),
        lean = rise < 0.2 ? 0.6 : rise < 0.4 ? 0.3 : 0.08,
        q = (elapsed * 0.9 + index * 0.5) % 1;
      pose(this.#low, -0.95, -0.95, 0.05, 0, 0);
      pose(this.#high, reach - lean * 0.3, reach - lean * 0.3 + 0.15, lean, -0.1, 0.1);
      mixPose(this.#low, this.#high, q < 0.5 ? ease(q * 2) : ease(2 - q * 2), next);
    } else if (point.gesture === Gesture.Climb) {
      const q = Math.sin(point.y * 22);
      pose(next, -2.1 - q * 0.45, -2.1 + q * 0.45, 0.05, -0.45 + q * 0.4, -0.45 - q * 0.4);
    } else if (point.gesture === Gesture.Walk) walkPose(figure.walk, false, next);
    else if (point.gesture === Gesture.Paint) {
      // The brush points at what it paints, and the pot follows.
      const rise = point.ty - point.y,
        lean = rise < 0.4 ? 0.25 : 0.05;
      walkPose(figure.walk, false, next);
      next.bR = -Math.max(0.35, Math.min(2.8, Math.PI / 2 + Math.atan2(rise - 0.46, 0.33))) - lean;
      next.bL = -0.45 - lean;
      next.buste = lean;
    } else if (point.gesture === Gesture.Cheer) pose(next, -2.9, -2.6, -0.08, 0.1, -0.1);
    else pose(next, 0, 0, 0, 0, 0);
    figure.held = index === REBEL ? Held.Brush : point.gesture === Gesture.Hammer ? Held.Mallet : Held.Nothing;
    this.#apply(site, figure, point.x, y, point.z, face);
  }

  #carry(site: Site, index: number, at: CarrierPose, timber: boolean): void {
    const figure = this.#figure(site, index),
      next = this.#next;
    this.#step(figure, at.x, at.z);
    if (at.moving) {
      walkPose(figure.walk, at.loaded && !timber, next);
      if (at.loaded && timber) next.bR = -2.5;
    } else if (!at.loaded) pose(next, 0, 0, 0, 0, 0);
    else if (timber) pose(next, -2.5, 0, 0, 0, 0);
    else pose(next, -0.9, -0.9, -0.12, 0, 0);
    figure.held = !at.loaded ? Held.Nothing : timber ? Held.Plank : Held.Block;
    this.#apply(site, figure, at.x, this.#terrain(site, at.x, at.z), at.z, at.face);
  }

  /** At the stone until the works turn to timber, then over to it when the way is clear, if there is one.
   * `over`: nothing is left to cut. */
  #mason(site: Site, elapsed: number, since: number, over: boolean): void {
    const posts = site.yard?.mason,
      { woodFrom } = site.asset!.data,
      stone = woodFrom >= 0 ? posts?.stone : null,
      wood = posts?.wood,
      walked = (since - (posts?.leave ?? 0)) * CARRIER_SPEED,
      moved = woodFrom < 0 || walked > 0;
    const post = stone && !(moved && wood && posts!.walk) ? stone : wood;
    if (!post) return this.#hide(site, 4);
    const figure = this.#figure(site, 4);
    const next = this.#next;
    let x = post.x,
      z = post.z,
      face = post.face;
    const walking = moved && !!stone && !!wood && !!posts!.walk && walked < posts!.walk.length;
    if (walking) {
      const at = alongRoute(posts!.walk!, walked, this.#carrier);
      x = at.x;
      z = at.z;
      face = at.face;
    }
    this.#step(figure, x, z);
    if (walking) walkPose(figure.walk, false, next);
    else if (over) pose(next, 0, 0, 0, 0, 0);
    else figure.plan.pose(elapsed, Infinity, next);
    figure.held = walking || over ? Held.Nothing : Held.Mallet;
    this.#apply(site, figure, x, this.#terrain(site, x, z), z, face);
  }

  /** Ground under a point of the building's frame, relative to its base. */
  #terrain(site: Site, x: number, z: number): number {
    const { position } = site.root,
      ground = this.hooks.height(position.x + site.cos * x + site.sin * z, position.z - site.sin * x + site.cos * z);
    return ground === null ? 0 : ground - position.y;
  }

  /** Advances the walk cycle by the distance covered since the last frame. */
  #step(figure: Figure, x: number, z: number): number {
    const moved = figure.fresh ? 0 : Math.hypot(x - figure.x, z - figure.z);
    figure.walk += Math.min(0.2, moved) * 6.3;
    return moved;
  }

  /** Poses the figure and has it drawn, if it is in the picture. */
  #apply(site: Site, figure: Figure, x: number, y: number, z: number, face: number): void {
    const { position } = site.root,
      at = this.#at;
    at.x = position.x + site.cos * x + site.sin * z;
    at.y = position.y + y + FEET;
    at.z = position.z - site.sin * x + site.cos * z;
    if (!this.#sees(at.x, at.y, at.z, FIGURE_REACH)) return this.#rest(figure);
    if (!figure.root.isEnabled(false)) figure.root.setEnabled(true);
    const next = this.#next,
      { fresh, pose: current } = figure;
    figure.yaw += Math.atan2(Math.sin(face - figure.yaw), Math.cos(face - figure.yaw)) * (fresh ? 1 : this.#turn);
    mixPose(current, next, fresh ? 1 : this.#bend, current);
    figure.fresh = false;
    figure.x = x;
    figure.z = z;
    figure.root.position.set(x, y + FEET, z);
    figure.root.rotation.y = figure.yaw + current.yaw;
    this.#crews ??= this.#newCrews();
    this.#crews.add(at, site.angle + figure.root.rotation.y, current, figure.look, figure.held);
  }

  #hide(site: Site, index: number): void {
    const figure = site.figures[index];
    if (figure) this.#rest(figure);
  }
  #rest(figure: Figure): void {
    figure.fresh = true;
    if (figure.root.isEnabled(false)) figure.root.setEnabled(false);
  }

  #figure(site: Site, index: number): Figure {
    const known = site.figures[index];
    if (known) return known;
    const root = new TransformNode(`construction-${site.id}-figure-${index}`, this.scene),
      { skin, clothes, hair } = workerAppearance(site.id, index);
    root.parent = site.crew;
    return (site.figures[index] = {
      root,
      look: {
        skin,
        clothes: index === REBEL ? REBEL_CLOTHES : clothes,
        hair,
        style: (skin + hair + index) % HAIR_STYLES.length,
      },
      held: Held.Nothing,
      plan: new StrikePlan(gestureSeed(site.id, index), 'masse'),
      pose: newPose(),
      walk: index,
      yaw: 0,
      x: 0,
      z: 0,
      fresh: true,
    });
  }

  #newCrews(): CrewFigures {
    const crews = new CrewFigures(this.scene, this.materials, TEAMS * TEAM_SIZE);
    crews.mesh.visibility = this.#blend;
    return crews;
  }
}

function pose(out: Pose, bR: number, bL: number, buste: number, jR: number, jL: number): void {
  out.bR = bR;
  out.bL = bL;
  out.buste = buste;
  out.jR = jR;
  out.jL = jL;
  out.yaw = 0;
}
/** A rect of a site's frame as a scene rect; sites are turned by quarters. */
function sceneRect(site: Site, rect: Rect): Rect {
  const { position } = site.root,
    ax = position.x + site.cos * rect.x0 + site.sin * rect.z0,
    az = position.z - site.sin * rect.x0 + site.cos * rect.z0,
    bx = position.x + site.cos * rect.x1 + site.sin * rect.z1,
    bz = position.z - site.sin * rect.x1 + site.cos * rect.z1;
  return { x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) };
}
/** The reverse: a scene rect in a site's frame. */
function localRect(site: Site, rect: Rect): Rect {
  const { position } = site.root,
    ax = site.cos * (rect.x0 - position.x) - site.sin * (rect.z0 - position.z),
    az = site.sin * (rect.x0 - position.x) + site.cos * (rect.z0 - position.z),
    bx = site.cos * (rect.x1 - position.x) - site.sin * (rect.z1 - position.z),
    bz = site.sin * (rect.x1 - position.x) + site.cos * (rect.z1 - position.z);
  return { x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) };
}

/** What of a publication moves a stock or weighs on its place, indexed by cell. */
export class ConstructionGround {
  readonly #paths = new Set<string>();
  readonly #rocks = new Set<string>();
  readonly #things = new Map<string, string>();
  readonly #width: number;
  readonly #height: number;

  constructor(
    state: Pick<VillageState, 'cells' | 'region' | 'roadCells' | 'infrastructure' | 'world'>,
    routes: readonly TravelRoute[],
    equipment: readonly { x: number; y: number }[],
  ) {
    this.#width = state.world.widthCells;
    this.#height = state.world.heightCells;
    const add = (key: string, thing: string) => this.#things.set(key, `${this.#things.get(key) ?? ''}${thing};`);
    for (const c of state.cells)
      if (c.building || c.footprint) add(this.#key(c.cellX, c.cellY), c.building?.id ?? c.footprint!.buildingId);
    for (const f of state.region.features) {
      const key = this.#key(f.cellX, f.cellY);
      add(key, f.deposit?.cleared ? `${f.id}-cleared` : f.id);
      // A woodland leaves room between its trunks; anything else fills its cell.
      if (f.type !== 'woodland' && f.deposit?.blocksCell !== false && !f.deposit?.cleared) this.#rocks.add(key);
    }
    for (const e of equipment) add(this.#key(e.x / 8, e.y / 8), `${e.x},${e.y}`);
    for (const c of state.roadCells ?? []) this.#paths.add(this.#key(c.cellX, c.cellY));
    for (const route of routes) for (const c of route.cells) this.#paths.add(this.#key(c.cellX, c.cellY));
    const plan = state.infrastructure;
    if (plan && (plan.roads.length || plan.inheritedRoads?.length))
      for (const p of infrastructurePlanSurface(plan, state.world).values())
        if (p.material !== 'none') this.#paths.add(this.#key((p.x + 0.5) / 16, (p.y + 0.5) / 16));
  }

  /** Canonical key of the cell holding these cell coordinates, on the torus. */
  #key(x: number, y: number): string {
    const wrap = (value: number, size: number) => ((Math.round(value) % size) + size) % size;
    return `${wrap(x, this.#width)}:${wrap(y, this.#height)}`;
  }

  path(cellX: number, cellY: number): boolean {
    return this.#paths.has(this.#key(cellX, cellY));
  }

  rock(cellX: number, cellY: number): boolean {
    return this.#rocks.has(this.#key(cellX, cellY));
  }

  /** The five cells by five around a construction. */
  signature(cellX: number, cellY: number, revision: (x: number, y: number) => number): string {
    let out = '';
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const key = this.#key(cellX + dx, cellY + dy),
          [x, y] = key.split(':').map(Number) as [number, number];
        out += `${revision(x, y)},${this.#paths.has(key) ? 'p' : ''}${this.#things.get(key) ?? ''}|`;
      }
    return out;
  }
}

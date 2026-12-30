import type { ObservationPose } from '@arbestra/contracts';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Mesh, type Mesh as MeshType } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { TerrainOverview, TerrainVegetationOverview, TravelCell } from '@arbestra/contracts';
import { CELL_UNITS, delta, normalize, type WorldSpace } from './world-space';
import { CosmologyWorld } from './cosmology-world';
import { FAR_SHEET, FarSheet } from './far-sheet';
import { TERRAIN_STREAMING } from './terrain-settings';
import { TAU, illumination } from './cosmology';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import {
  attachSurfaceCamera,
  surfaceFrame,
  surfaceRadius,
  keepSurfaceCameraClear,
  blendDirection,
} from './torus-camera';
import { volumeMesh } from './regional-villages';
import { WeatherMaterial, type WeatherMap } from './weather-view';

const R = 2.4,
  TUBE = 1;
const REGION_CELLS = 640,
  REGION_STEP = 8;
/** Under the detailed terrain, the regional sheet stays this far below its lowest sample. */
export const REGIONAL_GROUND_MARGIN = 0.15;
/** Ground streams in chunk by chunk: refit the sheet at most this often. */
export const REGIONAL_GROUND_REFIT_MS = 1000;
/**
 * Detailed-ground samples one frame reads for the sheet; the rest waits for the next frames.
 * A whole refit is about 43 000 samples around Bressuire, 113 to 288 ms in one frame locally
 * (1.7 to 2.9 µs each by the ground lookups): about 7 to 12 ms per frame.
 */
export const REGIONAL_GROUND_SAMPLE_BUDGET = 4_000;
/**
 * The same budget once the sheet shows. Reading ahead of the ground being drawn is no longer what
 * keeps the sheet under it (a unit published reads its own block at once, groundUnit): 4 000 samples
 * in a frame were 15 to 30 ms on the slowest machine, at each step of a view that travels.
 */
export const REGIONAL_GROUND_SHOWN_BUDGET = 1_000;
/** Height of the sheet's water where no detailed terrain is streamed. */
export const REGIONAL_WATER_HEIGHT = -0.86;
const SURFACE_RADIUS = 0.48;
/** Packs a canonical cell in one number; worlds are far narrower. */
const CELL_KEY = 0x10000;
/** The far sheet's hole stays this far inside the regional one: they overlap rather than leave a slit. */
const FAR_HOLE_OVERLAP = 0.05;
/** How far the phase may leave the one the light was read at before a step reads it all again (7 s of a day). */
const STEP_LIGHT_DRIFT = 5e-4;

function sample(data: TerrainOverview, x: number, y: number): number {
  const bx = Math.floor((normalize(x, data.world.widthCells) * data.gridWidth) / data.world.widthCells);
  const by = Math.floor((normalize(y, data.world.heightCells) * data.gridHeight) / data.world.heightCells);
  return by * data.gridWidth + bx;
}

export function torusPoint(cell: TravelCell, world: TerrainOverview['world']): Vector3 {
  const theta = (2 * Math.PI * normalize(cell.cellX, world.widthCells)) / world.widthCells;
  const phi = (2 * Math.PI * normalize(cell.cellY, world.heightCells)) / world.heightCells + Math.PI;
  return new Vector3(
    (R + TUBE * Math.cos(phi)) * Math.cos(theta),
    TUBE * Math.sin(phi),
    (R + TUBE * Math.cos(phi)) * Math.sin(theta),
  );
}

export function torusCell(point: Vector3, world: TerrainOverview['world']): TravelCell {
  const theta = Math.atan2(point.z, point.x),
    phi = Math.atan2(point.y, Math.hypot(point.x, point.z) - R);
  return {
    cellX: Math.floor(normalize(theta / (2 * Math.PI), 1) * world.widthCells) % world.widthCells,
    cellY: Math.floor(normalize((phi - Math.PI) / (2 * Math.PI), 1) * world.heightCells) % world.heightCells,
  };
}

/** The woodland a geography is coloured with: none from a vegetation of another world or grid. */
function woodland(data: TerrainOverview, vegetation: TerrainVegetationOverview | null): ArrayLike<number> | null {
  return vegetation &&
    vegetation.world.id === data.world.id &&
    vegetation.world.generationVersion === data.world.generationVersion &&
    vegetation.gridWidth === data.gridWidth &&
    vegetation.gridHeight === data.gridHeight
    ? vegetation.woodlandCoverage
    : null;
}

function sameCover(a: ArrayLike<number> | null, b: ArrayLike<number> | null): boolean {
  if (!a || !b || a.length !== b.length) return a === b;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Moves a square grid of `side` points a side, `size` numbers each, `di` columns and `dj` rows back:
 * point (i, j) takes what (i + di, j + dj) held. The points entering keep stale values.
 */
function slide(values: Float32Array, side: number, size: number, di: number, dj: number): void {
  const length = (side - Math.abs(di)) * size;
  for (let k = 0; k < side - Math.abs(dj); k++) {
    // Rows in the order that never writes over one still to be read.
    const j = dj >= 0 ? k : side - 1 - k,
      from = ((j + dj) * side + Math.max(0, di)) * size;
    values.copyWithin((j * side + Math.max(0, -di)) * size, from, from + length);
  }
}

function color(
  data: TerrainOverview,
  vegetation: TerrainVegetationOverview | null,
  index: number,
): [number, number, number] {
  const water = data.waterCoverage[index]! / 255,
    rock = data.rockCoverage[index]! / 255;
  const cover = woodland(data, vegetation),
    wood = cover ? cover[index]! / 255 : 0;
  const elevation = Math.min(1, Math.max(0, data.meanElevations[index]! / 25));
  const grass: [number, number, number] = [
    91 + elevation * 20 - wood * 25,
    117 + elevation * 19 - wood * 9,
    63 + elevation * 10 - wood * 25,
  ];
  const land = Math.max(0, 1 - water - rock);
  return [
    grass[0] * land + 105 * rock + 58 * water,
    grass[1] * land + 108 * rock + 105 * water,
    grass[2] * land + 92 * rock + 117 * water,
  ];
}

export class RegionalOverview {
  #mesh: MeshType | null = null;
  #masses: MeshType | null = null;
  readonly #massMaterial: StandardMaterial;
  #material: StandardMaterial;
  #centerX = NaN;
  #centerY = NaN;
  /** Local position of the centre cell when the sheet was laid out (before any later rebase). */
  #originX = 0;
  #originZ = 0;
  #data: TerrainOverview | null = null;
  #vegetation: TerrainVegetationOverview | null = null;
  #baseColors: Float32Array | null = null;
  #litColors: Float32Array | null = null;
  #extent = 0;
  #subdivisions = 0;
  #lightAt = 0;
  #lastLightPhase = NaN;
  /**
   * Light on a lattice of the world (NaN: not read), all at #fieldPhase: one point per 16 cells each
   * way at most (512 on 512 × 256), freed with the sheet.
   */
  #field: Float32Array | null = null;
  #fieldPhase = NaN;
  /** The phase of the scene's last updateLighting call, kept across sheets (NaN: none yet). */
  #phase = NaN;
  /** Canonical cell of each vertex, and its height from the regional means. */
  #vertexCells: Float64Array | null = null;
  #baseHeights: Float32Array | null = null;
  /** The sheet's positions, rewritten in place: the mesh is built once per extent. */
  #positions: Float32Array | null = null;
  #groundRevision = NaN;
  #groundAt = -Infinity;
  /** Lowest detailed sample of each block (NaN: none), and the ground revision at each sheet vertex when read. */
  #blockLows: Float64Array | null = null;
  #blockRevisions: Float64Array | null = null;
  /** Blocks to read again: one flag per block, and their queue, nearest to the centre first. */
  #pending: Uint8Array | null = null;
  #queue: number[] = [];
  #queueHead = 0;
  /** Detailed-ground samples read by the last fitGround call, for diagnostics and tests. */
  groundSamples = 0;
  /** Ground units the renderer draws, by their lowest canonical cell, and how many each block holds. */
  #drawn = new Set<number>();
  #units: Uint8Array | null = null;
  /** The ground revision each block was last read at (NaN: never read). */
  #blockStamps: Float64Array | null = null;
  /** What the last fitGround read the ground with: a unit drawn between two refits reads with it. */
  #ground: ((x: number, y: number) => { code: number; height: number } | null) | null = null;
  #revisionAt: ((x: number, y: number) => number) | null = null;
  /** Heights rewritten and not uploaded yet. */
  #dirty = false;
  /** The torus beyond this sheet, and the geography it was built for. */
  readonly #far: FarSheet;
  #farData: TerrainOverview | null = null;
  /**
   * What stands on screen, ground or sheet, for who stands on it (far villages, markers): a counter
   * advanced at each change, its value at the last change of each 32-cell chunk (one entry per chunk
   * of the world at most, 128 for 512 × 256), and at the last change of everything.
   */
  #surfaceStamp = 0;
  #surfaceEpoch = 0;
  readonly #stamps = new Map<number, number>();
  constructor(
    private readonly scene: Scene,
    weather: () => WeatherMap | null = () => null,
    space: () => WorldSpace | null = () => null,
  ) {
    this.#massMaterial = new StandardMaterial('regional-masses-material', scene);
    this.#massMaterial.diffuseColor = Color3.White();
    this.#massMaterial.specularColor = Color3.Black();
    this.#material = new StandardMaterial('regional-overview-material', scene);
    this.#material.diffuseColor = Color3.White();
    this.#material.specularColor = Color3.Black();
    this.#material.backFaceCulling = false;
    this.#material.disableLighting = true;
    this.#material.emissiveColor = Color3.White();
    new WeatherMaterial(this.#material, 'ground', weather, space);
    new WeatherMaterial(this.#massMaterial, 'ground', weather, space);
    this.#far = new FarSheet(scene, weather, space);
  }
  get far(): FarSheet {
    return this.#far;
  }
  /**
   * The vegetation overview comes back every 30 s for the same geography: it
   * recolours the sheet in place and keeps its fit. Rebuilding the sheet and
   * refitting it under all the streamed ground cost a 67 to 78 ms frame twice
   * a minute on staging (docs/SPEC-TERRAFORMATION-OUTIL.md §7.14). The forests
   * seldom change between two answers: the same cover leaves the sheets alone.
   */
  set(data: TerrainOverview, vegetation: TerrainVegetationOverview | null = null): void {
    const recolour = data === this.#data && this.#mesh !== null && !Number.isNaN(this.#centerX);
    const same = recolour && sameCover(woodland(data, vegetation), woodland(data, this.#vegetation));
    this.#data = data;
    this.#vegetation = vegetation;
    if (!recolour) {
      this.#centerX = NaN;
      this.#farData = null;
      return;
    }
    if (same) return;
    const cells = this.#vertexCells!,
      colors = this.#baseColors!;
    for (let v = 0; v < cells.length / 2; v++) {
      const [r, g, b] = color(data, vegetation, sample(data, cells[v * 2]!, cells[v * 2 + 1]!));
      colors[v * 4] = r / 255;
      colors[v * 4 + 1] = g / 255;
      colors[v * 4 + 2] = b / 255;
    }
    this.#shade(STEP_LIGHT_DRIFT);
    this.#mesh!.updateVerticesData('color', this.#litColors!);
    this.#far.recolour((x, y) => color(data, vegetation, sample(data, x, y)));
    this.#buildMasses();
  }
  /**
   * Follows the camera by steps of 16 cells. The mesh is kept and rewritten in
   * place, and the blocks already fitted move with it: the next fitGround
   * reads only the blocks entering the region. So do the vertices: only the two
   * rows or columns entering are read from the regional data (a whole sheet read
   * again took 18 to 42 ms of a frame on a 15 W laptop, once a second).
   */
  update(space: WorldSpace, target: TravelCell): void {
    if (!this.#data) return;
    const cx = Math.floor(target.cellX / 16) * 16,
      cy = Math.floor(target.cellY / 16) * 16;
    if (cx === this.#centerX && cy === this.#centerY) return;
    const data = this.#data;
    // Whole 8-cell blocks, aligned on canonical cells: a 16-cell move shifts the fit by two blocks.
    const side = Math.min(data.world.widthCells, data.world.heightCells) - 1;
    const extent = Math.min(REGION_CELLS, Math.floor(side / REGION_STEP) * REGION_STEP || side);
    const n = Math.max(1, Math.ceil(extent / REGION_STEP)),
      step = extent / n,
      count = (n + 1) * (n + 1);
    // A shift by whole blocks keeps the fit (NaN after set(): a new geography or a first sheet).
    // It then keeps every canonical height too: no surface stamp moves.
    // Measured the short way round: across a seam the sheet moves by a few blocks, not by the world.
    const di = delta(cx, this.#centerX, data.world.widthCells) / step,
      dj = delta(cy, this.#centerY, data.world.heightCells) / step;
    const keep =
      extent === this.#extent &&
      n === this.#subdivisions &&
      Number.isInteger(di) &&
      Number.isInteger(dj) &&
      Math.abs(di) < n &&
      Math.abs(dj) < n &&
      this.#blockLows !== null &&
      this.#pending !== null;
    // True of any sheet kept: its mesh and arrays are.
    const reuse = this.#mesh !== null && this.#positions?.length === count * 3;
    this.#centerX = cx;
    this.#centerY = cy;
    this.#extent = extent;
    this.#subdivisions = n;
    const positions = reuse ? this.#positions! : new Float32Array(count * 3),
      colors = reuse ? this.#baseColors! : new Float32Array(count * 4),
      cells = reuse ? this.#vertexCells! : new Float64Array(count * 2),
      base = reuse ? this.#baseHeights! : new Float32Array(count);
    const point = space.project({ cellX: cx, cellY: cy });
    this.#originX = point.x;
    this.#originZ = point.z;
    // What a vertex holds of its canonical cell (fitted height, base height, colour) moves with it.
    if (keep) {
      slide(positions, n + 1, 3, di, dj);
      slide(base, n + 1, 1, di, dj);
      slide(colors, n + 1, 4, di, dj);
    }
    const held = (i: number) => i >= 0 && i <= n;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const v = j * (n + 1) + i,
          x = cx - extent / 2 + i * step,
          y = cy - extent / 2 + j * step;
        cells[v * 2] = x;
        cells[v * 2 + 1] = y;
        positions[v * 3] = point.x + (x - cx) * CELL_UNITS;
        positions[v * 3 + 2] = point.z + (y - cy) * CELL_UNITS;
        if (keep && held(i + di) && held(j + dj)) continue;
        const index = sample(data, x, y);
        base[v] = this.#baseAt(index);
        positions[v * 3 + 1] = base[v]!;
        const [r, g, b] = color(data, this.#vegetation, index);
        colors[v * 4] = r / 255;
        colors[v * 4 + 1] = g / 255;
        colors[v * 4 + 2] = b / 255;
        colors[v * 4 + 3] = 1;
      }
    this.#vertexCells = cells;
    this.#baseHeights = base;
    this.#positions = positions;
    this.#baseColors = colors;
    if (keep) {
      const moved = <T extends Float64Array | Uint8Array>(from: T, side: number, empty: number): T => {
        const to = from.slice().fill(empty) as T;
        for (let j = 0; j < side; j++)
          for (let i = 0; i < side; i++) {
            const oi = i + di,
              oj = j + dj;
            if (oi >= 0 && oj >= 0 && oi < side && oj < side) to[j * side + i] = from[oj * side + oi]!;
          }
        return to;
      };
      this.#blockLows = moved(this.#blockLows!, n, NaN);
      this.#blockStamps = moved(this.#blockStamps!, n, NaN);
      if (this.#blockRevisions) this.#blockRevisions = moved(this.#blockRevisions, n + 1, NaN);
      this.#pending = moved(this.#pending!, n, 0);
      this.#enqueue();
    } else {
      this.#blockLows = this.#blockStamps = this.#blockRevisions = this.#pending = null;
      this.#queue = [];
      this.#queueHead = 0;
    }
    const read = this.#countUnits();
    if (keep) {
      // A moved vertex keeps its height, but on the new edge, where a block may have left it, and
      // around the blocks just read (those entering under drawn ground, or not read yet).
      for (let k = 0; k <= n; k++)
        for (const v of [k, n * (n + 1) + k, k * (n + 1), k * (n + 1) + n]) positions[v * 3 + 1] = this.#fitted(v);
      for (const b of read) this.#refit(b);
    } else {
      this.#restamp();
      this.#fieldPhase = NaN; // a sheet laid out anew reads its light anew
    }
    this.#dirty = false; // the whole sheet is uploaded below
    this.#groundRevision = NaN; // a moved sheet is fitted at once, not throttled
    if (!reuse) this.#litColors = new Float32Array(colors); // alpha included
    this.#shade(STEP_LIGHT_DRIFT);
    // A step has just lit the sheet: the scene's cadence restarts from its next call.
    if (!Number.isNaN(this.#phase)) this.#lightAt = NaN;
    if (reuse) {
      const mesh = this.#mesh!;
      mesh.position.set(0, 0, 0);
      mesh.updateVerticesData('position', positions, true);
      mesh.updateVerticesData('color', this.#litColors!);
    } else {
      const indices: number[] = [];
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const a = j * (n + 1) + i,
            b = a + 1,
            c = a + n + 1,
            d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      const mesh = new Mesh('regional-overview', this.scene);
      const vertex = new VertexData();
      vertex.positions = positions;
      vertex.indices = indices;
      vertex.colors = this.#litColors!;
      const normals = new Float32Array(count * 3);
      for (let index = 1; index < normals.length; index += 3) normals[index] = 1;
      vertex.normals = normals;
      vertex.applyToMesh(mesh, true);
      mesh.material = this.#material;
      mesh.isPickable = false;
      this.#mesh?.dispose(false, false);
      this.#mesh = mesh;
    }
    // An unfitted sheet rises above the detailed ground in hollows: it shows once fitted.
    if (!keep) this.#mesh!.setEnabled(false);
    this.#layFar(space, target);
    this.#buildMasses();
  }
  /** Height of a vertex off any drawn ground: one formula for this sheet and the far one. */
  #base(x: number, y: number): number {
    return this.#baseAt(sample(this.#data!, x, y));
  }
  #baseAt(index: number): number {
    const data = this.#data!;
    return data.waterCoverage[index]! > 127 ? REGIONAL_WATER_HEIGHT : data.meanElevations[index]! * 0.025 - 0.28;
  }
  get surfaceStamp(): number {
    return this.#surfaceStamp;
  }
  /** The surface stamp of the last change over the 32-cell chunk of this cell. O(1). */
  surfaceStampAt(cellX: number, cellY: number): number {
    return (this.#data && this.#stamps.get(this.#chunkOf(cellX, cellY))) || this.#surfaceEpoch;
  }
  /** Whether the renderer draws the ground unit of this cell: the units groundUnit was told. O(1). */
  drawnAt(cellX: number, cellY: number): boolean {
    const data = this.#data;
    if (!data) return false;
    const x = normalize(Math.round(cellX), data.world.widthCells),
      y = normalize(Math.round(cellY), data.world.heightCells),
      unit = TERRAIN_STREAMING.renderUnitCells;
    return this.#drawn.has((y - (y % unit)) * CELL_KEY + x - (x % unit));
  }
  /**
   * Height of the sheet on screen at this cell, on the triangle drawn there: the fitted vertices of
   * this sheet, the lattice of the far one beyond it. Null without a sheet, or past both. O(1).
   */
  heightAt(cellX: number, cellY: number): number | null {
    const data = this.#data,
      positions = this.#positions;
    if (!data || !positions || Number.isNaN(this.#centerX)) return null;
    const n = this.#subdivisions,
      step = this.#extent / n,
      u0 = normalize(cellX - this.#centerX + this.#extent / 2, data.world.widthCells) / step,
      v0 = normalize(cellY - this.#centerY + this.#extent / 2, data.world.heightCells) / step,
      i = Math.floor(u0),
      j = Math.floor(v0),
      u = u0 - i,
      v = v0 - j;
    let a: number, b: number, c: number, d: number;
    if (i < n && j < n) {
      const at = j * (n + 1) + i;
      a = positions[at * 3 + 1]!;
      b = positions[(at + 1) * 3 + 1]!;
      c = positions[(at + n + 1) * 3 + 1]!;
      d = positions[(at + n + 2) * 3 + 1]!;
    } else if (this.#far.mesh) {
      const x = this.#centerX - this.#extent / 2 + i * step,
        y = this.#centerY - this.#extent / 2 + j * step;
      a = this.#base(x, y);
      b = this.#base(x + step, y);
      c = this.#base(x, y + step);
      d = this.#base(x + step, y + step);
    } else return null;
    // The two triangles of a square share its b–c diagonal.
    return u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
  }
  /**
   * What stands at this cell on screen: the detailed ground given by the store where it is drawn, else
   * the sheet, else that ground; null with none of them.
   */
  surfaceAt(cellX: number, cellY: number, ground: number | undefined): number | null {
    if (ground !== undefined && this.drawnAt(cellX, cellY)) return ground;
    return this.heightAt(cellX, cellY) ?? ground ?? null;
  }
  /** The chunk of a cell, in one number. */
  #chunkOf(cellX: number, cellY: number): number {
    const { widthCells: w, heightCells: h, chunkSize } = this.#data!.world;
    return (
      Math.floor(normalize(Math.round(cellY), h) / chunkSize) * CELL_KEY +
      Math.floor(normalize(Math.round(cellX), w) / chunkSize)
    );
  }
  /** The surface changed around this cell. */
  #stamp(cellX: number, cellY: number): void {
    if (this.#data) this.#stamps.set(this.#chunkOf(cellX, cellY), ++this.#surfaceStamp);
  }
  /** It may have changed everywhere: another sheet, or none. */
  #restamp(): void {
    this.#stamps.clear();
    this.#surfaceEpoch = ++this.#surfaceStamp;
  }
  /** The far sheet follows each step: the copy under the view, with its hole where this sheet lies. */
  #layFar(space: WorldSpace, target: TravelCell): void {
    const data = this.#data!,
      half = (this.#extent / 2) * CELL_UNITS;
    if (this.#farData !== data) {
      this.#farData = data;
      // Where this sheet already reaches that far, nothing more is laid.
      if (half >= FAR_SHEET.nearEnough) this.#far.clear();
      else
        this.#far.build(
          data.world,
          // The lattice of this sheet: its centres are multiples of 16 cells.
          normalize(-this.#extent / 2, FAR_SHEET.step),
          (x, y) => this.#base(x, y),
          (x, y) => color(data, this.#vegetation, sample(data, x, y)),
        );
    }
    this.#far.place(space, target);
    this.#far.hole(this.#originX, this.#originZ, half - FAR_HOLE_OVERLAP);
  }
  #buildMasses(): void {
    const data = this.#data!;
    // RC1 has real streamed trees/rocks. These historical anonymous cuboids
    // otherwise appear as additional, uninspectable deposits at regional zoom.
    if (data.world.generationVersion === 3) {
      this.#masses?.dispose();
      this.#masses = null;
      return;
    }
    const n = this.#subdivisions,
      step = this.#extent / n,
      cx = this.#centerX,
      cy = this.#centerY;
    // Same frame as the sheet, which may have been rebased since it was laid out.
    const ox = this.#originX + (this.#mesh?.position.x ?? 0),
      oz = this.#originZ + (this.#mesh?.position.z ?? 0);
    const masses: Parameters<typeof volumeMesh>[2] = [];
    for (let j = 0; j < n; j += 2)
      for (let i = 0; i < n; i += 2) {
        const x = cx - this.#extent / 2 + (i + 1) * step,
          y = cy - this.#extent / 2 + (j + 1) * step;
        const index = sample(data, x, y);
        if (data.waterCoverage[index]! > 96) continue;
        const wood = this.#vegetation?.woodlandCoverage[index] ?? 0,
          rock = data.rockCoverage[index]!;
        if (wood < 48 && rock < 96) continue;
        const forest = wood >= 48,
          height = forest ? 4 + wood / 64 : 2 + rock / 128;
        masses.push({
          x: ox + (x - cx) * CELL_UNITS,
          z: oz + (y - cy) * CELL_UNITS,
          y: data.meanElevations[index]! * 0.025 + height / 2,
          width: step * CELL_UNITS * (forest ? 1.5 : 1.2),
          depth: step * CELL_UNITS * (forest ? 1.5 : 1.2),
          height,
          color: forest ? [0.18, 0.29, 0.12] : [0.43, 0.45, 0.38],
        });
      }
    this.#masses?.dispose();
    this.#masses = volumeMesh(this.scene, 'regional-forest-rock-masses', masses, this.#massMaterial);
  }
  get mesh(): MeshType | null {
    return this.#mesh;
  }
  /** Rebuilds the queue from the pending flags, nearest block to the centre first. */
  #enqueue(): void {
    const n = this.#subdivisions,
      pending = this.#pending!,
      queue: number[] = [];
    for (let b = 0; b < pending.length; b++) if (pending[b]) queue.push(b);
    const distance = (b: number) => ((b % n) - (n - 1) / 2) ** 2 + (Math.floor(b / n) - (n - 1) / 2) ** 2;
    queue.sort((a, b) => distance(a) - distance(b));
    this.#queue = queue;
    this.#queueHead = 0;
  }
  /** Height of vertex v: under the lowest detailed sample of its four blocks, else the regional mean. */
  #fitted(v: number): number {
    const n = this.#subdivisions,
      blocks = this.#blockLows!,
      i = v % (n + 1),
      j = Math.floor(v / (n + 1));
    let low = Infinity;
    for (const [bi, bj] of [
      [i - 1, j - 1],
      [i, j - 1],
      [i - 1, j],
      [i, j],
    ] as const)
      if (bi >= 0 && bj >= 0 && bi < n && bj < n && this.#units![bj * n + bi]) {
        const value = blocks[bj * n + bi]!;
        if (!Number.isNaN(value) && value < low) low = value;
      }
    return Math.min(this.#baseHeights![v]!, low - REGIONAL_GROUND_MARGIN);
  }
  /** Block of the sheet holding this canonical cell, -1 outside it. */
  #blockOf(cellX: number, cellY: number): number {
    const data = this.#data;
    if (!data || Number.isNaN(this.#centerX)) return -1;
    const n = this.#subdivisions,
      step = this.#extent / n,
      i = Math.floor(normalize(cellX - this.#centerX + this.#extent / 2, data.world.widthCells) / step),
      j = Math.floor(normalize(cellY - this.#centerY + this.#extent / 2, data.world.heightCells) / step);
    return i < n && j < n ? j * n + i : -1;
  }
  /**
   * Drawn units per block of a sheet just laid out; a block entering under one is read at once.
   * Returns the blocks read.
   */
  #countUnits(): number[] {
    const units = (this.#units = new Uint8Array(this.#subdivisions ** 2)),
      read: number[] = [];
    for (const key of this.#drawn) {
      const b = this.#blockOf(key % CELL_KEY, Math.floor(key / CELL_KEY));
      if (b < 0) continue;
      units[b]!++;
      if (this.#blockStamps && Number.isNaN(this.#blockStamps[b]!)) {
        this.#read(b);
        read.push(b);
      }
    }
    return read;
  }
  /** The newest ground revision at the corners of block b: it moves when a chunk under it changes. */
  #revisionOf(b: number): number {
    const n = this.#subdivisions,
      v = Math.floor(b / n) * (n + 1) + (b % n),
      cells = this.#vertexCells!,
      world = this.#data!.world;
    let newest = -Infinity;
    for (const corner of [v, v + 1, v + n + 1, v + n + 2]) {
      const x = normalize(Math.round(cells[corner * 2]!), world.widthCells),
        y = normalize(Math.round(cells[corner * 2 + 1]!), world.heightCells);
      newest = Math.max(newest, this.#revisionAt!(x, y));
    }
    return newest;
  }
  /** Reads the lowest detailed sample of block b; returns the samples read (at most 5 + 9 × 9). */
  #read(b: number): number {
    const n = this.#subdivisions,
      step = this.#extent / n,
      v = Math.floor(b / n) * (n + 1) + (b % n),
      x0 = this.#vertexCells![v * 2]!,
      y0 = this.#vertexCells![v * 2 + 1]!,
      world = this.#data!.world;
    let samples = 0;
    const at = (x: number, y: number) => {
      samples++;
      const cellX = normalize(Math.round(x), world.widthCells),
        cellY = normalize(Math.round(y), world.heightCells);
      return this.#ground!(cellX, cellY)?.height ?? null;
    };
    this.#pending![b] = 0;
    this.#blockStamps![b] = this.#revisionAt ? this.#revisionOf(b) : 0;
    this.#blockLows![b] = NaN;
    // Most of the region has no detailed ground: five probes rule a block out.
    const probes = [
      [x0, y0],
      [x0 + step, y0],
      [x0, y0 + step],
      [x0 + step, y0 + step],
      [x0 + step / 2, y0 + step / 2],
    ] as const;
    if (probes.every(([x, y]) => at(x, y) === null)) return samples;
    let low = Infinity;
    for (let dy = 0; dy <= step; dy++)
      for (let dx = 0; dx <= step; dx++) {
        const height = at(x0 + dx, y0 + dy);
        if (height !== null && height < low) low = height;
      }
    if (low !== Infinity) this.#blockLows![b] = low;
    return samples;
  }
  /** Rewrites the four vertices of block b. */
  #refit(b: number): void {
    if (!this.#blockLows || !this.#positions) return;
    const n = this.#subdivisions,
      v = Math.floor(b / n) * (n + 1) + (b % n);
    for (const corner of [v, v + 1, v + n + 1, v + n + 2]) this.#positions[corner * 3 + 1] = this.#fitted(corner);
    this.#dirty = true;
  }
  /**
   * The renderer starts or stops drawing a ground unit, by its lowest canonical
   * cell. Only a block with a drawn unit sinks: the store holds the data seconds
   * before the meshes, and the sheet sank into a trench with nothing above it.
   * A unit drawn sinks its block in this call, read again if its data changed,
   * so the sheet never cuts through new ground. O(1): one block, four vertices,
   * uploaded by flush().
   */
  groundUnit(cellX: number, cellY: number, drawn: boolean): void {
    const key = cellY * CELL_KEY + cellX,
      had = this.#drawn.has(key);
    if (drawn) this.#drawn.add(key);
    else if (!this.#drawn.delete(key)) return;
    // Its ground appears, changes or leaves, and the sheet may move up to a block around it.
    this.#stamp(cellX, cellY);
    const b = this.#blockOf(cellX, cellY);
    if (b < 0 || !this.#units) return;
    let changed = false;
    if (!drawn) changed = --this.#units[b]! === 0;
    else {
      if (!had) changed = this.#units[b]!++ === 0;
      // Null before the first refit: a sheet not fitted yet is hidden.
      if (this.#blockStamps && (!this.#revisionAt || this.#blockStamps[b] !== this.#revisionOf(b))) {
        this.#read(b);
        changed = true;
      }
    }
    if (changed) this.#refit(b);
  }
  /** Uploads the heights rewritten since the last upload: once a frame, however many units changed. */
  flush(): void {
    if (!this.#dirty || !this.#mesh || !this.#positions) return;
    this.#dirty = false;
    this.#mesh.updateVerticesData('position', this.#positions);
  }
  /**
   * The sheet is a backdrop for terrain not streamed yet. Its vertices follow
   * regional means, so in a hollow they rose above the detailed ground and
   * shimmered through it (an « oil slick », Tristan, 28 October). Where detailed
   * ground is drawn (groundUnit), each vertex sinks below the lowest sample of
   * the blocks around it, so the sheet stays under the real surface, river beds
   * included: the real bed is what shows through the water. The samples are read
   * ahead, from the data, before the ground is drawn.
   *
   * Incremental with `revisionAt` (TerrainStore.groundSourceRevision): a block
   * (8 cells, within 2 × 2 chunks) is queued again only when the revision at
   * one of its corners changed, at most once per REGIONAL_GROUND_REFIT_MS.
   * Called every frame: the queue is read for at most `budget` samples (plus
   * one block), nearest to the centre first, and an empty queue costs O(1). A
   * whole refit read every streamed block in one frame (66 to 140 ms on
   * staging, docs/SPEC-TERRAFORMATION-OUTIL.md §7.14 and §7.14).
   */
  fitGround(
    ground: (x: number, y: number) => { code: number; height: number } | null,
    revision: number,
    now: number,
    revisionAt?: (x: number, y: number) => number,
    budget = Infinity,
  ): void {
    const mesh = this.#mesh,
      cells = this.#vertexCells,
      data = this.#data,
      positions = this.#positions;
    this.#ground = ground;
    this.#revisionAt = revisionAt ?? null;
    this.groundSamples = 0;
    if (!mesh || !cells || !data || !positions) return;
    const n = this.#subdivisions,
      w = data.world.widthCells,
      h = data.world.heightCells;
    if (
      revision !== this.#groundRevision &&
      (Number.isNaN(this.#groundRevision) || now - this.#groundAt >= REGIONAL_GROUND_REFIT_MS)
    ) {
      this.#groundRevision = revision;
      this.#groundAt = now;
      const fresh = this.#blockLows?.length !== n * n || !this.#pending;
      if (fresh) {
        this.#blockLows = new Float64Array(n * n).fill(NaN);
        this.#blockStamps = new Float64Array(n * n).fill(NaN);
        this.#pending = new Uint8Array(n * n);
        this.#blockRevisions = null;
      }
      const pending = this.#pending!;
      if (revisionAt) {
        // The revision at each sheet vertex: a block is stale when one of its four corners changed.
        const prior = fresh ? null : this.#blockRevisions,
          lattice = new Float64Array((n + 1) * (n + 1)),
          changed = new Uint8Array((n + 1) * (n + 1));
        for (let v = 0; v < lattice.length; v++) {
          lattice[v] = revisionAt(normalize(Math.round(cells[v * 2]!), w), normalize(Math.round(cells[v * 2 + 1]!), h));
          changed[v] = prior && prior[v] === lattice[v] ? 0 : 1;
        }
        for (let j = 0; j < n; j++)
          for (let i = 0; i < n; i++) {
            const v = j * (n + 1) + i;
            if (changed[v] || changed[v + 1] || changed[v + n + 1] || changed[v + n + 2]) pending[j * n + i] = 1;
          }
        this.#blockRevisions = lattice;
      } else pending.fill(1);
      this.#enqueue();
    }
    if (this.#queueHead >= this.#queue.length) return;
    const pending = this.#pending!;
    let samples = 0;
    const touched: number[] = [];
    while (this.#queueHead < this.#queue.length && (samples === 0 || samples < budget)) {
      const b = this.#queue[this.#queueHead++]!;
      if (!pending[b]) continue;
      const v = Math.floor(b / n) * (n + 1) + (b % n);
      touched.push(v, v + 1, v + n + 1, v + n + 2);
      samples += this.#read(b);
    }
    this.groundSamples = samples;
    for (const v of touched) {
      const height = Math.fround(this.#fitted(v));
      if (height === positions[v * 3 + 1]) continue;
      positions[v * 3 + 1] = height;
      this.#stamp(cells[v * 2]!, cells[v * 2 + 1]!);
    }
    this.#dirty = true;
    this.flush();
    // A new sheet shows once all its blocks are read.
    if (this.#queueHead >= this.#queue.length && !mesh.isEnabled()) mesh.setEnabled(true);
  }
  shift(x: number, z: number): void {
    for (const mesh of [this.#mesh, this.#masses])
      if (mesh) {
        mesh.position.x -= x;
        mesh.position.z -= z;
      }
    this.#far.shift(x, z);
  }
  detailBlend(blend: number): void {
    if (this.#masses) this.#masses.visibility = blend;
  }
  setPresentationLight(factor: number): void {
    const light = 0.24 + 0.76 * factor;
    this.#material.emissiveColor.copyFromFloats(light, light, light);
    this.#far.dim(light);
  }
  clear(): void {
    this.#mesh?.dispose();
    this.#masses?.dispose();
    this.#mesh = this.#masses = null;
    this.#data = this.#vegetation = this.#farData = null;
    this.#far.clear();
    this.#restamp();
    this.#centerX = NaN;
    this.#positions = this.#blockLows = this.#blockStamps = this.#blockRevisions = this.#pending = null;
    this.#units = null;
    this.#field = null;
    this.#fieldPhase = NaN;
    this.#drawn.clear();
    this.#ground = this.#revisionAt = null;
    this.#dirty = false;
    this.#queue = [];
    this.#queueHead = 0;
  }
  updateLighting(phase: number, now: number): void {
    this.#phase = phase;
    this.#far.light(phase, now);
    // Lit by a step since the last call: the cadence restarts here.
    if (Number.isNaN(this.#lightAt)) this.#lightAt = now + 400;
    if (
      !this.#mesh ||
      !this.#data ||
      !this.#baseColors ||
      !this.#litColors ||
      now < this.#lightAt ||
      phase === this.#lastLightPhase
    )
      return;
    this.#shade();
    this.#lightAt = now + 400;
    this.#mesh.updateVerticesData('color', this.#litColors);
  }
  /** Lattice points of light held, read or not: for diagnostics and tests. */
  get lightPoints(): number {
    return this.#field?.length ?? 0;
  }
  /**
   * Writes the lit colours from the base ones, at the last phase the scene gave
   * (the base ones until it gave one). A sheet moved or recoloured is uploaded
   * lit: unlit, it flashed two to three times brighter until the next call.
   * The light is read on a lattice of the world, not of the sheet: while the
   * phase stays within `drift` of the one it was read at, only the points not
   * read yet are (about 8 µs each, 289 at every step before).
   */
  #shade(drift = 0): void {
    const data = this.#data!,
      baseColors = this.#baseColors!,
      litColors = this.#litColors!,
      phase = this.#phase;
    if (Number.isNaN(phase)) return litColors.set(baseColors);
    const { widthCells: width, heightCells: height } = data.world;
    // Closing on itself, and 16 cells apart on 512 × 256 as the far sheet's: wider under a wider sheet.
    const spacing = Math.max(16, this.#extent / 16),
      columns = Math.max(1, Math.round(width / spacing)),
      rows = Math.max(1, Math.round(height / spacing));
    if (this.#field?.length !== columns * rows) {
      this.#field = new Float32Array(columns * rows);
      this.#fieldPhase = NaN;
    }
    // Never within it from NaN: nothing read, or a sheet laid out anew.
    const apart = Math.atan2(Math.sin(phase - this.#fieldPhase), Math.cos(phase - this.#fieldPhase));
    if (!(Math.abs(apart) <= drift)) {
      this.#field.fill(NaN);
      this.#fieldPhase = phase;
    }
    this.#lastLightPhase = this.#fieldPhase;
    const field = this.#field,
      at = (column: number, row: number) => {
        const p = row * columns + column;
        if (Number.isNaN(field[p]!))
          field[p] =
            0.34 + 0.66 * illumination((column / columns) * TAU, (row / rows) * TAU + Math.PI, this.#fieldPhase).direct;
        return field[p]!;
      };
    const n = this.#subdivisions,
      cells = this.#vertexCells!;
    for (let j = 0; j <= n; j++) {
      const v = (normalize(cells[j * (n + 1) * 2 + 1]!, height) * rows) / height,
        top = Math.floor(v),
        bottom = (top + 1) % rows,
        fy = v - top;
      for (let i = 0; i <= n; i++) {
        const u = (normalize(cells[i * 2]!, width) * columns) / width,
          left = Math.floor(u),
          right = (left + 1) % columns,
          fx = u - left;
        const light =
            (at(left, top) * (1 - fx) + at(right, top) * fx) * (1 - fy) +
            (at(left, bottom) * (1 - fx) + at(right, bottom) * fx) * fy,
          index = (j * (n + 1) + i) * 4;
        for (let c = 0; c < 3; c++) litColors[index + c] = baseColors[index + c]! * light;
      }
    }
  }
  dispose(): void {
    this.#drawn.clear(); // a renderer disposed after this one tells it about nothing
    this.#mesh?.dispose(false, false);
    this.#masses?.dispose();
    this.#massMaterial.dispose();
    this.#material.dispose();
    this.#far.dispose();
  }
}

export class TorusOverview {
  observationPose(): Extract<ObservationPose, { mode: 'world' }> {
    this.camera.getViewMatrix(true);
    const inverse = this.#cosmology.root.computeWorldMatrix(true).clone().invert();
    const local = this.camera.parent === this.#cosmology.root;
    const eye = local ? this.camera.position : Vector3.TransformCoordinates(this.camera.globalPosition, inverse),
      target = this.camera.getTarget();
    const canonicalTarget = local ? target : Vector3.TransformCoordinates(target, inverse);
    const up = local ? this.camera.upVector : Vector3.TransformNormal(this.camera.upVector, inverse).normalize();
    return {
      mode: 'world',
      eye: eye.asArray() as [number, number, number],
      target: canonicalTarget.asArray() as [number, number, number],
      up: up.asArray() as [number, number, number],
      fov: this.camera.fov,
    };
  }
  applyObservationPose(p: Extract<ObservationPose, { mode: 'world' }>) {
    this.camera.parent = this.#cosmology.root;
    this.camera.upVector = Vector3.FromArray(p.up);
    this.camera.setTarget(Vector3.FromArray(p.target));
    this.camera.setPosition(Vector3.FromArray(p.eye));
    this.camera.fov = p.fov;
    this.camera.inertialAlphaOffset = this.camera.inertialBetaOffset = this.camera.inertialRadiusOffset = 0;
  }
  readonly scene: Scene;
  readonly camera: ArcRotateCamera;
  readonly #mesh: MeshType;
  readonly #material: StandardMaterial;
  readonly #texture: DynamicTexture;
  readonly #villageMarker: MeshType;
  readonly #targetMarker: MeshType;
  readonly #cosmology: CosmologyWorld;
  readonly #stats: SceneInstrumentation;
  #fitRadius = 8.2;
  #anchor = Vector3.Zero();
  #surfaceView = false;
  #globalModelAvailable = true;
  #entryRadius = SURFACE_RADIUS;
  #normal = Vector3.Up();
  #previousRadius = Infinity;
  #flyover = false;
  #lastDisplayPhase: number | null = null;
  #displayPhaseOffset = 0;
  #savedNavigation: { target: Vector3; position: Vector3; up: Vector3; radius: number } | null = null;
  #data: TerrainOverview;
  #vegetation: TerrainVegetationOverview | null = null;
  constructor(
    engine: Engine,
    data: TerrainOverview,
    village: TravelCell,
    target: TravelCell,
    weather: () => WeatherMap | null = () => null,
  ) {
    this.#data = data;
    this.scene = new Scene(engine);
    this.#stats = new SceneInstrumentation(this.scene);
    this.#stats.captureRenderTime = true;
    try {
      this.scene.clearColor = new Color4(0, 0, 0, 1);
      this.camera = new ArcRotateCamera('world-camera', 0.5, 0.68, 8.2, Vector3.Zero(), this.scene);
      this.camera.lowerRadiusLimit = 5.8;
      this.camera.upperRadiusLimit = 11;
      this.camera.lowerBetaLimit = 0.05;
      this.camera.upperBetaLimit = Math.PI - 0.05;
      this.camera.panningSensibility = 0;
      this.camera.wheelDeltaPercentage = 0.015;
      this.camera.pinchDeltaPercentage = 0.015;
      this.fit(engine);
      this.#texture = new DynamicTexture(
        'world-overview-texture',
        { width: data.gridWidth, height: data.gridHeight },
        this.scene,
        true,
      );
      this.#texture.wrapU = Texture.WRAP_ADDRESSMODE;
      this.#texture.wrapV = Texture.WRAP_ADDRESSMODE;
      this.#material = new StandardMaterial('world-overview-material', this.scene);
      this.#material.diffuseTexture = this.#texture;
      this.#material.emissiveColor = Color3.Black();
      this.#material.linkEmissiveWithDiffuse = true;
      this.#material.specularColor = Color3.Black();
      this.#material.backFaceCulling = false;
      this.#mesh = MeshBuilder.CreateTorus(
        'canonical-world-torus',
        { diameter: R * 2, thickness: TUBE * 2, tessellation: 96 },
        this.scene,
      );
      this.#mesh.material = this.#material;
      this.#villageMarker = MeshBuilder.CreateSphere('village-marker', { diameter: 0.13, segments: 8 }, this.scene);
      this.#targetMarker = MeshBuilder.CreateSphere('target-marker', { diameter: 0.11, segments: 8 }, this.scene);
      for (const [marker, hex] of [
        [this.#villageMarker, '#f5db83'],
        [this.#targetMarker, '#dcf1ee'],
      ] as const) {
        const material = new StandardMaterial(`${marker.name}-material`, this.scene);
        material.emissiveColor = Color3.FromHexString(hex);
        material.disableLighting = true;
        marker.material = material;
        marker.isPickable = false;
      }
      this.#cosmology = new CosmologyWorld(this.scene, this.#mesh, [this.#villageMarker, this.#targetMarker], weather);
      this.mark(village, target);
      this.#draw();
      const focus = torusPoint(target, data.world);
      this.camera.alpha = Math.atan2(focus.z, focus.x);
    } catch (error) {
      this.scene.dispose();
      throw error;
    }
  }
  setVegetation(data: TerrainVegetationOverview): void {
    this.#vegetation = data;
    this.#draw();
  }
  setGeography(data: TerrainOverview): void {
    this.#data = data;
    this.#draw();
  }
  setGlobalModel(available: boolean): void {
    this.#globalModelAvailable = available;
    this.camera.upperRadiusLimit = available
      ? this.#fitRadius * 2.8
      : Math.max(this.#entryRadius, Math.min(0.48, this.#entryRadius * 1.6));
    if (!available) this.camera.radius = Math.min(this.camera.radius, this.camera.upperRadiusLimit);
  }
  fit(engine: Engine): void {
    const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
    const radius = Math.max(8.2, 3.9 / (Math.tan(this.camera.fov / 2) * aspect));
    this.#fitRadius = radius;
    this.camera.lowerRadiusLimit = this.#surfaceView ? this.#entryRadius * 0.67 : radius * 0.72;
    this.camera.upperRadiusLimit = radius * 2.8;
    if (!this.#surfaceView && this.camera.radius < radius) this.camera.radius = radius;
    if (!this.#globalModelAvailable) this.setGlobalModel(false);
  }
  enter(target: TravelCell, planarAlpha: number, planarRadius = 260, planarBeta = 0, planarFov = 0.8): void {
    this.#lastDisplayPhase = null;
    this.#displayPhaseOffset = 0;
    this.#savedNavigation = null;
    this.camera.fov = planarFov;
    this.#entryRadius = surfaceRadius(target, this.#data.world, planarRadius, planarBeta);
    this.#normal = Vector3.FromArray([...surfaceFrame(target, this.#data.world).normal]);
    this.#surfaceView = true;
    this.#previousRadius = this.#entryRadius;
    this.camera.minZ = 0.01;
    this.camera.lowerRadiusLimit = this.#entryRadius * 0.67;
    this.#anchor = attachSurfaceCamera(
      this.camera,
      this.#cosmology.root,
      target,
      this.#data.world,
      planarAlpha,
      this.#entryRadius,
    );
    this.setGlobalModel(this.#globalModelAvailable);
  }
  mark(village: TravelCell, target: TravelCell): void {
    for (const [marker, cell] of [
      [this.#villageMarker, village],
      [this.#targetMarker, target],
    ] as const) {
      const p = torusPoint(cell, this.#data.world);
      const theta = (2 * Math.PI * normalize(cell.cellX, this.#data.world.widthCells)) / this.#data.world.widthCells;
      const center = new Vector3(R * Math.cos(theta), 0, R * Math.sin(theta));
      marker.position = p.add(p.subtract(center).normalize().scale(0.065));
    }
  }
  select(x: number, y: number): TravelCell | null {
    const hit = this.scene.pick(x, y, (mesh) => mesh === this.#mesh, false, this.camera);
    return hit?.hit && hit.pickedPoint
      ? torusCell(
          Vector3.TransformCoordinates(hit.pickedPoint, this.#cosmology.root.computeWorldMatrix(true).clone().invert()),
          this.#data.world,
        )
      : null;
  }
  updateCosmology(phase: number, turns: number, now: number, debug: boolean): void {
    const markerScale = Math.min(1, this.camera.radius / this.#fitRadius);
    this.#villageMarker.scaling.setAll(markerScale);
    this.#targetMarker.scaling.setAll(markerScale);
    if (this.#surfaceView && !this.#flyover) {
      const radius = this.camera.radius,
        limit = this.camera.lowerRadiusLimit ?? 0.06;
      if (radius < this.#previousRadius && radius < this.#entryRadius * 3) {
        this.camera.getViewMatrix(true);
        const amount = Math.min(1, ((this.#previousRadius - radius) / Math.max(0.001, radius - limit)) * 2);
        const direction = blendDirection(this.camera.position.subtract(this.#anchor).normalize(), this.#normal, amount);
        this.camera.setPosition(this.#anchor.add(direction.scale(radius)));
      }
      this.#previousRadius = radius;
      keepSurfaceCameraClear(this.camera, this.#anchor, this.#normal);
    }
    if (this.#lastDisplayPhase !== null) {
      const step = Math.atan2(Math.sin(phase - this.#lastDisplayPhase), Math.cos(phase - this.#lastDisplayPhase));
      // Follow pauses/seeks, and accelerate elapsed motion rather than multiplying the epoch.
      if (Math.abs(step) < 0.05) this.#displayPhaseOffset += step * 4;
      else this.#displayPhaseOffset = 0;
    }
    this.#lastDisplayPhase = phase;
    // Recover the local lighting phase before crossing back through the cloud mask.
    const blend = this.#surfaceView ? Math.max(0, Math.min(1, (this.camera.radius / this.#entryRadius - 1) / 2)) : 1;
    const smooth = blend * blend * (3 - 2 * blend);
    this.#cosmology.update(phase + this.#displayPhaseOffset * smooth, turns, now, debug);
  }
  /** One orbit in the torus frame, then a normal-aligned descent to the village. */
  flyover(elapsed: number, target: TravelCell, heading: number): boolean {
    if (!this.#flyover) {
      this.enter(target, heading, 260, 0, 0.8);
      this.#flyover = true;
    }
    const frame = surfaceFrame(target, this.#data.world),
      normal = Vector3.FromArray([...frame.normal]);
    const radius = this.camera.upperRadiusLimit ?? this.#fitRadius * 2.8;
    const azimuth = Math.atan2(normal.z, normal.x);
    this.camera.detachControl();
    this.camera.inertialAlphaOffset = this.camera.inertialBetaOffset = this.camera.inertialRadiusOffset = 0;
    if (elapsed < 12000) {
      const angle = azimuth + (Math.PI * 2 * Math.max(0, elapsed)) / 12000;
      this.camera.upVector = Vector3.Up();
      this.camera.setTarget(Vector3.Zero());
      this.camera.setPosition(
        new Vector3(Math.cos(angle) * 0.86, 0.51, Math.sin(angle) * 0.86).normalize().scale(radius),
      );
    } else {
      const t = Math.min(1, (elapsed - 12000) / 6000),
        eased = t * t * (3 - 2 * t);
      const from = new Vector3(Math.cos(azimuth) * 0.86, 0.51, Math.sin(azimuth) * 0.86).normalize();
      const direction = blendDirection(from, normal, eased);
      const up = Vector3.FromArray([...frame.east])
        .scale(-Math.cos(heading))
        .add(Vector3.FromArray([...frame.north]).scale(-Math.sin(heading)))
        .normalize();
      this.camera.upVector = blendDirection(Vector3.Up(), up, eased);
      const aim = this.#anchor.scale(eased);
      this.camera.setTarget(aim);
      this.camera.setPosition(aim.add(direction.scale(radius + (this.#entryRadius * 0.7 - radius) * eased)));
    }
    return elapsed >= 18000;
  }
  finishFlyover(): void {
    if (this.#flyover) this.camera.setTarget(this.#anchor);
    this.#flyover = false;
    this.#previousRadius = this.camera.radius;
  }
  eyesVisible(): boolean {
    return this.#surfaceView && this.#cosmology.eyesVisible();
  }
  observed(): TravelCell {
    return (
      this.select(this.scene.getEngine().getRenderWidth() / 2, this.scene.getEngine().getRenderHeight() / 2) ??
      torusCell(this.#anchor, this.#data.world)
    );
  }
  planarHeading(): number {
    const cell = this.observed(),
      frame = surfaceFrame(cell, this.#data.world);
    const upWorld = Vector3.TransformNormal(Vector3.Up(), this.camera.getViewMatrix(true).clone().invert());
    const up = Vector3.TransformNormal(
      upWorld,
      this.#cosmology.root.computeWorldMatrix(true).clone().invert(),
    ).normalize();
    return Math.atan2(
      -Vector3.Dot(up, Vector3.FromArray([...frame.north])),
      -Vector3.Dot(up, Vector3.FromArray([...frame.east])),
    );
  }
  focus(target: TravelCell): void {
    const next = torusPoint(target, this.#data.world);
    const offset = this.camera.position.subtract(this.camera.target);
    this.#anchor = next;
    this.#normal = Vector3.FromArray([...surfaceFrame(target, this.#data.world).normal]);
    this.camera.setTarget(next);
    this.camera.setPosition(next.add(offset));
  }
  restoreNavigation(): void {
    const saved = this.#savedNavigation;
    if (!saved) return;
    this.camera.lowerRadiusLimit = this.#entryRadius * 0.67;
    this.camera.parent = this.#cosmology.root;
    this.camera.upVector = saved.up;
    this.camera.setTarget(saved.target);
    this.camera.setPosition(saved.position);
    this.camera.radius = saved.radius;
    this.#surfaceView = true;
    this.camera.lowerRadiusLimit = this.#entryRadius * 0.67;
    this.camera.inertialAlphaOffset = this.camera.inertialBetaOffset = this.camera.inertialRadiusOffset = 0;
    this.#savedNavigation = null;
  }
  metrics() {
    return {
      worldRenderMs: this.#stats.renderTimeCounter.current,
      worldMeshes: this.scene.meshes.length,
      shadowBytes: 512 * 512 * 6 * 4,
    };
  }
  navigationMetrics() {
    const root = this.#cosmology.root.computeWorldMatrix(true);
    const anchor = Vector3.TransformCoordinates(this.#anchor, root);
    const viewport = this.camera.viewport.toGlobal(
      this.scene.getEngine().getRenderWidth(),
      this.scene.getEngine().getRenderHeight(),
    );
    const screen = Vector3.Project(anchor, Matrix.Identity(), this.scene.getTransformMatrix(), viewport);
    return {
      sticky: this.camera.parent === this.#cosmology.root,
      anchor: this.#anchor.asArray(),
      screen: [screen.x / viewport.width, screen.y / viewport.height],
      position: this.camera.globalPosition.asArray(),
      radius: this.camera.radius,
      alpha: this.camera.alpha,
      beta: this.camera.beta,
    };
  }
  showSolarProfile(): void {
    if (!this.#globalModelAvailable) return;
    if (!this.#savedNavigation)
      this.#savedNavigation = {
        target: this.camera.target.clone(),
        position: this.camera.position.clone(),
        up: this.camera.upVector.clone(),
        radius: this.camera.radius,
      };
    this.camera.lowerRadiusLimit = this.#fitRadius * 0.7;
    this.#surfaceView = false;
    this.camera.parent = null;
    this.camera.upVector = Vector3.Up();
    this.camera.setTarget(Vector3.Zero());
    this.camera.radius = this.#fitRadius * 1.6;
    this.camera.alpha = -Math.PI / 2;
    this.camera.beta = Math.PI / 2;
  }
  showCatEyes(): void {
    if (!this.#globalModelAvailable) return;
    this.showSolarProfile();
    const eyes = this.#cosmology.eyePosition();
    this.camera.setTarget(eyes);
    this.camera.setPosition(eyes.add(eyes.negate().normalize().scale(6)));
    this.camera.inertialAlphaOffset = this.camera.inertialBetaOffset = this.camera.inertialRadiusOffset = 0;
    this.camera.inertialPanningX = this.camera.inertialPanningY = 0;
  }
  #draw(): void {
    const data = this.#data,
      width = data.gridWidth,
      height = data.gridHeight;
    const context = this.#texture.getContext();
    const image = new ImageData(width, height);
    const xBuckets = new Uint16Array(width),
      yBuckets = new Uint16Array(height);
    for (let x = 0; x < width; x++) {
      const outer = (2 * Math.PI * (x + 0.5)) / width - Math.PI / 2;
      const matrix = Matrix.Translation(R, 0, 0).multiply(Matrix.RotationY(outer));
      const point = Vector3.TransformCoordinates(new Vector3(TUBE, 0, 0), matrix);
      const cell = torusCell(point, data.world);
      xBuckets[x] = Math.floor((cell.cellX * width) / data.world.widthCells);
    }
    const outerZero = Matrix.Translation(R, 0, 0).multiply(Matrix.RotationY(-Math.PI / 2));
    for (let y = 0; y < height; y++) {
      const inner = 2 * Math.PI * (1 - (y + 0.5) / height) + Math.PI;
      const point = Vector3.TransformCoordinates(
        new Vector3(TUBE * Math.cos(inner), TUBE * Math.sin(inner), 0),
        outerZero,
      );
      const cell = torusCell(point, data.world);
      yBuckets[y] = Math.floor((cell.cellY * height) / data.world.heightCells);
    }
    const palette = new Uint8Array(width * height * 3);
    for (let index = 0; index < width * height; index++) {
      const [r, g, b] = color(data, this.#vegetation, index);
      const offset = index * 3;
      palette[offset] = r;
      palette[offset + 1] = g;
      palette[offset + 2] = b;
    }
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const colorOffset = (yBuckets[y]! * width + xBuckets[x]!) * 3,
          offset = (y * width + x) * 4;
        image.data[offset] = palette[colorOffset]!;
        image.data[offset + 1] = palette[colorOffset + 1]!;
        image.data[offset + 2] = palette[colorOffset + 2]!;
        image.data[offset + 3] = 255;
      }
    context.putImageData(image, 0, 0);
    this.#texture.update(false);
  }
  dispose(): void {
    this.#stats.dispose();
    this.scene.dispose();
  }
}

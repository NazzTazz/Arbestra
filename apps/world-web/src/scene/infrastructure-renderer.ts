import {
  infrastructurePlanSurface,
  infrastructureSidewalkSurface,
  infrastructureBorders,
  type BuildingAccess,
  type RoadPixel,
  type InfrastructurePlan,
  type SubPoint,
} from '@arbestra/contracts';
import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { BuildingGeometry } from './building-geometry';
import { WorldSpace, CELL_UNITS } from './world-space';
import { sidewalkPaving, type SidewalkStone } from './sidewalk-paving';
import { flatRoadGeometry } from './infrastructure-surface-geometry';
import { freezeStaticHierarchy, refreshStaticHierarchy } from './static-transforms';

interface GroundCell {
  key: string;
  x: number;
  y: number;
  identity: string | number;
}
/** What was read of the ground: the heights by position, and the identity of the cells they lie in. */
interface GroundReads {
  probes: Map<string, number | null>;
  cells: Map<string, GroundCell>;
}
interface RenderLayer extends GroundReads {
  key: string;
  meshes: Mesh[];
  /** Ground it read is gone: it holds nothing until it is laid again. */
  lost: boolean;
  /** It has ground to lie on, its meshes wait for a slice. */
  waiting: boolean;
}
interface LayerDefinition {
  key: string;
  generate: (read: (x: number, y: number) => number | null) => Mesh[];
}
interface GroundSource {
  ground: (x: number, y: number) => number | null;
  groundCellIdentity: ((x: number, y: number) => string | number) | undefined;
}
/** The work of one update, or of one slice, on layers getting their ground back (ms); one layer at least. */
export const RETURN_SLICE_MS = 4;
/**
 * One pass over the ground: each position and each cell identity is read once, and a height that `prior` already read is
 * kept while its cell, or the whole ground, is unchanged.
 */
function groundReading(space: WorldSpace, { ground, groundCellIdentity }: GroundSource, sameGround: boolean) {
  const heights = new Map<string, number | null>(),
    cells = new Map<string, GroundCell>();
  const cellAt = groundCellIdentity
    ? (x: number, y: number) => {
        x = ((Math.round(x) % space.width) + space.width) % space.width;
        y = ((Math.round(y) % space.height) + space.height) % space.height;
        const key = x + ':' + y;
        let value = cells.get(key);
        if (!value) {
          value = { key, x, y, identity: groundCellIdentity(x, y) };
          cells.set(key, value);
        }
        return value;
      }
    : undefined;
  const sample = (x: number, y: number, prior?: GroundReads) => {
    const key = `${x}:${y}`;
    let value = heights.get(key);
    if (value === undefined) {
      const c = cellAt?.(x, y),
        retained = sameGround || (c !== undefined && prior?.cells.get(c.key)?.identity === c.identity);
      value = retained && prior?.probes.has(key) ? prior.probes.get(key)! : ground(x, y);
      heights.set(key, value);
    }
    return value;
  };
  return { sample, cellAt, heights, cells };
}
type Reading = ReturnType<typeof groundReading>;
const position = (point: string) => point.split(':').map(Number) as [number, number];
function cellsCurrent(reads: GroundReads, cellAt: NonNullable<Reading['cellAt']>): boolean {
  for (const c of reads.cells.values()) if (cellAt(c.x, c.y).identity !== c.identity) return false;
  return true;
}
/** What moved under what was read: nothing, only ground that left, or a height where ground still is. */
function movedHeights(reads: GroundReads, sample: Reading['sample']): 'none' | 'lost' | 'changed' {
  let moved: 'none' | 'lost' = 'none';
  for (const [point, height] of reads.probes) {
    const now = sample(...position(point), reads);
    if (now === height) continue;
    if (now !== null) return 'changed';
    moved = 'lost';
  }
  return moved;
}
const heightsCurrent = (reads: GroundReads, sample: Reading['sample']) => movedHeights(reads, sample) === 'none';
// update() makes no closure over its reading: the layer generators outlive the call, and in V8 they keep with them every
// variable that a closure of that scope captures, ground closures of the scene included (and the snapshot they hold).
/** Whether the ground under all these reads is still there, unmoved. */
function allCurrent(all: Iterable<GroundReads>, { sample, cellAt }: Reading): boolean {
  return [...all].every((reads) => (cellAt ? cellsCurrent(reads, cellAt) : heightsCurrent(reads, sample)));
}
/** The heights of this pass, keeping those `prior` already read. */
const readingFrom =
  ({ sample }: Reading, prior: GroundReads) =>
  (x: number, y: number) =>
    sample(x, y, prior);
/** The cells keep the identities just seen, written over in place: the probes stay as they are. */
function seeCells(reads: GroundReads, cellAt: Reading['cellAt']): void {
  if (cellAt) for (const [key, c] of reads.cells) reads.cells.set(key, cellAt(c.x, c.y));
}
/** Whether nothing the layer read has ground any more: its cells when they are known, its positions otherwise. */
function groundless(layer: RenderLayer, { sample, cellAt }: Reading): boolean {
  // A waiting layer still holds what it read when its ground was gone.
  const prior = layer.waiting ? undefined : layer;
  if (cellAt && layer.cells.size) {
    for (const c of layer.cells.values()) if (sample(c.x, c.y, prior) !== null) return false;
    return true;
  }
  for (const point of layer.probes.keys()) if (sample(...position(point), prior) !== null) return false;
  return layer.probes.size > 0;
}
/** The ground cell a vertex reads: continuous on RC1, the nearest cell centre otherwise. */
function groundCell(v: number, size: number, followTerrain: boolean): number {
  return followTerrain ? ((v % size) + size) % size : ((Math.floor(v + 0.5) % size) + size) % size;
}
/**
 * Clipped masonry modules of one stone layer: boxes for the runs of `group`
 * within each module, clipped by `pixels` (the whole layer). Shared by the
 * stroke renderer and the road cell tiles (docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md §4.6).
 */
export function masonryPieces(
  code: 'stone-1' | 'stone-2',
  group: Iterable<{ x: number; y: number }>,
  pixels: ReadonlyMap<string, unknown>,
  space: WorldSpace,
  read: (x: number, y: number) => number | null,
  followTerrain: boolean,
  pavementHeight: number,
): BuildingGeometry[] {
  const cell = (v: number, size: number) => groundCell(v, size, followTerrain);
  const length = code === 'stone-1' ? 6 : 8,
    depth = code === 'stone-1' ? 2 : 4;
  const pieces: BuildingGeometry[] = [],
    seen = new Set<string>();
  const box = (x: number, y: number, width: number, depth: number, top: number) => {
    const p = space.project({ cellX: x, cellY: y }),
      piece = BuildingGeometry.box(code, { width, height: pavementHeight, depth });
    piece.position = new Vector3(p.x, top - pavementHeight / 2, p.z);
    if (followTerrain) {
      const centre = read(cell(x, space.width), cell(y, space.height)),
        positions = piece.data.positions!;
      for (let i = 0; i < positions.length; i += 3) {
        const cx = cell(x + positions[i]! / 2.5, space.width),
          cy = cell(y + positions[i + 2]! / 2.5, space.height);
        positions[i + 1]! += (read(cx, cy) ?? centre ?? 0) - (centre ?? 0);
      }
      VertexData.ComputeNormals(positions, piece.data.indices!, piece.data.normals!);
    }
    pieces.push(piece);
  };
  // Only changed material layers regenerate their clipped masonry modules.
  for (const p of group) {
    const x = (p.x + 0.5) / 16,
      y = (p.y + 0.5) / 16,
      h = read(cell(x, space.width), cell(y, space.height));
    if (h === null) continue;
    const row = Math.floor(p.y / depth),
      shift = ((row % 2) * length) / 2;
    const bx = Math.floor((p.x - shift) / length) * length + shift,
      by = row * depth,
      key = bx + ':' + by;
    if (seen.has(key)) continue;
    seen.add(key);
    const runs: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
    for (let yy = by; yy < by + depth; yy++) {
      let first: number | null = null;
      for (let xx = bx; xx <= bx + length; xx++) {
        const included =
          xx < bx + length &&
          pixels.has(
            `${(xx + space.width * 16) % (space.width * 16)}:${(yy + space.height * 16) % (space.height * 16)}`,
          );
        if (included && first === null) first = xx;
        if (!included && first !== null) {
          const prior = runs.find((r) => r.x0 === first && r.x1 === xx && r.y1 === yy);
          if (prior) prior.y1++;
          else runs.push({ x0: first, x1: xx, y0: yy, y1: yy + 1 });
          first = null;
        }
      }
    }
    for (const r of runs)
      box(
        (r.x0 + r.x1) / 32,
        (r.y0 + r.y1) / 32,
        ((r.x1 - r.x0) * 2.5) / 16 - 0.012,
        ((r.y1 - r.y0) * 2.5) / 16 - 0.008,
        (followTerrain
          ? (read(cell((r.x0 + r.x1) / 32, space.width), cell((r.y0 + r.y1) / 32, space.height)) ?? h)
          : h) + 0.003,
      );
  }
  return pieces;
}
/** One raised curb stone (a sidewalk fragment), or null where the ground is unknown. */
export function curbStonePiece(
  stone: SidewalkStone,
  space: WorldSpace,
  read: (x: number, y: number) => number | null,
  followTerrain: boolean,
  curbHeight: number,
): BuildingGeometry | null {
  const cell = (v: number, size: number) => groundCell(v, size, followTerrain);
  const polygon = stone.polygon,
    n = polygon.length,
    x = polygon.reduce((s, p) => s + p.x, 0) / n / 16,
    y = polygon.reduce((s, p) => s + p.y, 0) / n / 16;
  const h = read(cell(x, space.width), cell(y, space.height));
  if (h === null) return null;
  const positions: number[] = [],
    indices: number[] = [],
    normals: number[] = [],
    uvs: number[] = [];
  const point = (i: number, top: boolean) => {
    const q = polygon[i]!,
      cx = q.x / 16,
      cy = q.y / 16,
      p = space.project({ cellX: cx, cellY: cy });
    const height = followTerrain ? (read(cell(cx, space.width), cell(cy, space.height)) ?? h) : h;
    return [p.x, height + 0.004 + (top ? curbHeight : 0), p.z];
  };
  const face = (vertices: number[][], triangles: number[]) => {
    const offset = positions.length / 3;
    positions.push(...vertices.flat());
    for (const v of vertices)
      uvs.push(stone.axis === 'x' ? v[0]! / 3.75 : v[2]! / 3.75, stone.axis === 'x' ? v[2]! / 0.3125 : v[0]! / 0.3125);
    indices.push(...triangles.map((i) => i + offset));
  };
  face(
    polygon.map((_, i) => point(i, true)),
    Array.from({ length: n - 2 }, (_, i) => [0, i + 1, i + 2]).flat(),
  );
  face(
    polygon.map((_, i) => point(i, false)),
    Array.from({ length: n - 2 }, (_, i) => [0, i + 2, i + 1]).flat(),
  );
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    face([point(i, false), point(j, false), point(j, true), point(i, true)], [0, 1, 2, 0, 2, 3]);
  }
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  Object.assign(data, { positions, indices, normals, uvs });
  return new BuildingGeometry('border', data);
}
export class InfrastructureRenderer {
  #meshes: Mesh[] = [];
  #signature = '';
  readonly materials: Record<string, StandardMaterial> = {};
  #requestSignature = '';
  #groundIdentity: string | undefined;
  /** What the flat editing preview read; the confirmed layers each keep their own. */
  #previewReads: GroundReads = { probes: new Map(), cells: new Map() };
  /** The arrays of the last plan serialized, and the version of its content. */
  #planInputs: readonly unknown[] = [];
  #planKey = '';
  #planVersion = 0;
  #surfaceVersion = 0;
  #surface: ReadonlyMap<string, RoadPixel> = new Map();
  #layers = new Map<string, RenderLayer>();
  #definitions = new Map<string, LayerDefinition>();
  // Stable projection object for retained layer generators, including callers
  // that supply a new WorldSpace instance on their next update.
  #space: WorldSpace | null = null;
  #preview = false;
  /** Counters for tests and measurements. */
  readonly stats = { planSerializations: 0, generations: 0 };
  /** The layers waiting for a slice, their ground back or partly gone, and where that slice reads the ground. */
  readonly #waiting = new Set<string>();
  #source: GroundSource | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #visible = true;
  /** Called when a slice has laid waiting layers: their meshes are new. */
  onSlice: (() => void) | null = null;
  #sidewalkKey = '';
  #sidewalkReads = new Map<string, boolean>();
  #sidewalks = new Map<string, { x: number; y: number }>();
  #paving: SidewalkStone[] = [];
  constructor(
    readonly scene: Scene,
    private readonly staticTransforms = false,
  ) {
    for (const [code, color] of Object.entries({
      earth: '#795b3d',
      rubble: '#b7b8b2',
      'stone-1': '#c5c6b8',
      'stone-2': '#d4d3c4',
      border: '#c5c6b8',
      preview: '#95caff',
    })) {
      const m = new StandardMaterial(`infrastructure-${code}`, scene);
      m.diffuseColor = Color3.FromHexString(color);
      m.specularColor = Color3.Black();
      this.materials[code] = m;
    }
  }
  update(
    plan: InfrastructurePlan,
    space: WorldSpace,
    ground: (x: number, y: number) => number | null,
    preview = false,
    terrainRevision = 0,
    surfaceOverride?: ReadonlyMap<string, RoadPixel>,
    bordersOnly = false,
    accesses: readonly BuildingAccess[] = [],
    dimensions: {
      pavementHeight?: number;
      curbHeight?: number;
      followTerrain?: boolean;
      groundIdentity?: string | undefined;
      groundCellIdentity?: (x: number, y: number) => string | number;
    } = {},
  ) {
    void accesses; // Sidewalk shape is independent of building entrances.
    const reprojected = this.#moveOrigin(space, preview);
    space = this.#space!;
    // The scene replaces its snapshots and never mutates them: the same arrays are the same plan. Serializing it grows
    // with the village, and it ran at every published unit of ground and at every origin shift (ticket 35).
    const inputs = [
      surfaceOverride,
      plan.revision,
      plan.roads,
      plan.inheritedRoads,
      plan.inheritedCells,
      plan.roadCells,
      space.width,
      space.height,
    ];
    if (inputs.some((input, i) => input !== this.#planInputs[i])) {
      this.#planInputs = inputs;
      this.stats.planSerializations++;
      const planKey = JSON.stringify([
        surfaceOverride ? [...surfaceOverride] : [plan.roads, plan.inheritedRoads, plan.inheritedCells, plan.roadCells],
        space.width,
        space.height,
      ]);
      // The same content in new arrays keeps its version, and so its meshes.
      if (planKey !== this.#planKey) {
        this.#planKey = planKey;
        this.#planVersion++;
      }
    }
    // The caller identity covers ground values and availability, independently of mesh admission.
    const { groundIdentity, groundCellIdentity, ...shape } = dimensions,
      sameGround = groundIdentity !== undefined && groundIdentity === this.#groundIdentity;
    const signature = JSON.stringify([
      this.#planVersion,
      preview ? space.origin : null,
      preview,
      bordersOnly,
      shape,
      Boolean(groundCellIdentity),
    ]);
    const requestSignature =
      signature + ':' + terrainRevision + ':' + groundIdentity + ':' + JSON.stringify(space.origin);
    if (requestSignature === this.#requestSignature) return;
    this.#requestSignature = requestSignature;
    this.#groundIdentity = groundIdentity;
    const sameShape = signature === this.#signature;
    const source: GroundSource = { ground, groundCellIdentity },
      reading = groundReading(space, source, sameGround);
    if (
      !reprojected &&
      sameShape &&
      (sameGround || allCurrent(preview ? [this.#previewReads] : this.#layers.values(), reading))
    )
      return;
    this.#signature = signature;
    // Ground publications do not change road clipping, masonry groups or layer keys.
    // Retain only the current shape, and still validate every layer's actual ground probes.
    if (sameShape && !preview) {
      this.#projectLayers(sameGround, reading, source);
      return;
    }
    if (this.#planVersion !== this.#surfaceVersion) {
      this.#surfaceVersion = this.#planVersion;
      this.#surface =
        surfaceOverride ?? infrastructurePlanSurface(plan, { widthCells: space.width, heightCells: space.height });
    }
    const surface = this.#surface;
    if (preview !== this.#preview) {
      this.#meshes.forEach((m) => m.dispose(false, false));
      this.#meshes = [];
      this.#layers.clear();
      this.#stopWaiting();
      this.#preview = preview;
    }
    const world = { widthCells: space.width, heightCells: space.height };
    let sidewalks: ReadonlyMap<string, { x: number; y: number }>;
    if (preview) sidewalks = infrastructureSidewalkSurface(surface, world);
    else {
      const key = JSON.stringify([world, [...infrastructureBorders(surface, world).values()]]);
      if (
        key !== this.#sidewalkKey ||
        [...this.#sidewalkReads].some(([point, manual]) => Boolean(surface.get(point)?.manual) !== manual)
      ) {
        // Track the shared helpers' actual occupancy reads, without copying their rules.
        const reads = new Map<string, boolean>();
        const observed: ReadonlyMap<string, RoadPixel> = {
          size: surface.size,
          get(point) {
            const pixel = surface.get(point);
            reads.set(point, Boolean(pixel?.manual));
            return pixel;
          },
          has: (point) => surface.has(point),
          keys: () => surface.keys(),
          values: () => surface.values(),
          entries: () => surface.entries(),
          forEach: (callback, thisArg) =>
            surface.forEach((pixel, point) => callback.call(thisArg, pixel, point, observed)),
          [Symbol.iterator]: () => surface[Symbol.iterator](),
        };
        this.#sidewalks = infrastructureSidewalkSurface(observed, world);
        this.#paving = sidewalkPaving(observed, this.#sidewalks, world);
        this.#sidewalkReads = reads;
        this.#sidewalkKey = key;
      }
      sidewalks = this.#sidewalks;
    }
    if (preview) {
      // A single welded top surface: no masonry joints, boxes or internal walls.
      this.#meshes.forEach((m) => m.dispose(false, false));
      this.#meshes = [];
      const pixels = new Map<string, { x: number; y: number }>();
      if (!bordersOnly) for (const [key, p] of surface) if (p.manual) pixels.set(key, p);
      for (const [key, p] of sidewalks) pixels.set(key, p);
      const read = readingFrom(reading, this.#previewReads),
        data = flatRoadGeometry(pixels, space, read, dimensions.followTerrain ?? false, 0.04);
      if (data.indices?.length) this.#meshes.push(this.#mesh('preview', data));
      this.#previewReads = { probes: reading.heights, cells: reading.cells };
      return;
    }
    // Not `dimensions` in the generators: it holds the scene's cell identity closure.
    const followTerrain = dimensions.followTerrain ?? false;
    const baseKey = JSON.stringify([space.width, space.height, followTerrain]);
    const definitions = new Map<string, LayerDefinition>();
    const layer = (
      code: string,
      geometryKey: unknown,
      generate: (read: (x: number, y: number) => number | null) => Mesh[],
    ) => {
      definitions.set(code, { key: baseKey + ':' + JSON.stringify(geometryKey), generate });
    };
    if (!bordersOnly)
      for (const code of ['earth', 'rubble'] as const) {
        const pixels = new Map([...surface].filter(([, p]) => p.manual && p.material === code));
        // Eight-cell sectors bound the geometry replaced by a short earth/rubble stroke.
        const sectorSize = 128,
          sectors = new Map<string, Map<string, RoadPixel>>();
        for (const [point, p] of pixels) {
          const sector = Math.floor(p.x / sectorSize) + ':' + Math.floor(p.y / sectorSize);
          let group = sectors.get(sector);
          if (!group) {
            group = new Map();
            sectors.set(sector, group);
          }
          group.set(point, p);
        }
        for (const [sector, group] of sectors) {
          // Adjacent-sector occupancy determines exposed walls, including toric seams.
          const halo: Array<[string, boolean]> = [];
          for (const p of group.values())
            for (const [dx, dy] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ]) {
              const x = (p.x + dx! + space.width * 16) % (space.width * 16),
                y = (p.y + dy! + space.height * 16) % (space.height * 16),
                point = x + ':' + y;
              if (!group.has(point)) halo.push([point, pixels.has(point)]);
            }
          layer(code + ':' + sector, [[...group.values()].map((p) => [p.x, p.y]), halo], (read) => {
            const data = flatRoadGeometry(group, space, read, followTerrain, 0.015, 0.025, pixels);
            return data.indices?.length ? [this.#mesh(code, data)] : [];
          });
        }
      }
    const pavementHeight = dimensions.pavementHeight ?? 0.04,
      curbHeight = dimensions.curbHeight ?? 0.06;
    if (!bordersOnly)
      for (const code of ['stone-1', 'stone-2'] as const) {
        const pixels = new Map([...surface].filter(([, p]) => p.manual && p.material === code));
        // Keep a complete masonry module in one four-cell sector, including clipped edges.
        const length = code === 'stone-1' ? 6 : 8,
          depth = code === 'stone-1' ? 2 : 4,
          sectors = new Map<string, RoadPixel[]>();
        for (const p of pixels.values()) {
          const row = Math.floor(p.y / depth),
            shift = ((row % 2) * length) / 2,
            bx = Math.floor((p.x - shift) / length) * length + shift,
            by = row * depth;
          const key = Math.floor(bx / 64) + ':' + Math.floor(by / 64);
          let group = sectors.get(key);
          if (!group) {
            group = [];
            sectors.set(key, group);
          }
          group.push(p);
        }
        for (const [sector, group] of sectors)
          layer(code + ':' + sector, [pavementHeight, group.map((p) => [p.x, p.y])], (read) =>
            this.#merge(code, masonryPieces(code, group, pixels, space, read, followTerrain, pavementHeight)),
          );
      }
    const borderSectors = new Map<string, SidewalkStone[]>();
    for (const stone of this.#paving) {
      const p = stone.polygon,
        x = p.reduce((sum, v) => sum + v.x, 0) / p.length,
        y = p.reduce((sum, v) => sum + v.y, 0) / p.length;
      const key = Math.floor(x / 64) + ':' + Math.floor(y / 64);
      let group = borderSectors.get(key);
      if (!group) {
        group = [];
        borderSectors.set(key, group);
      }
      group.push(stone);
    }
    for (const [sector, stones] of borderSectors)
      layer('border:' + sector, [curbHeight, stones], (read) => {
        const pieces: BuildingGeometry[] = [];
        for (const stone of stones) {
          const piece = curbStonePiece(stone, space, read, followTerrain, curbHeight);
          if (piece) pieces.push(piece);
        }
        return this.#merge('border', pieces);
      });
    this.#definitions = definitions;
    this.#projectLayers(sameGround, reading, source);
  }
  /** Moving the local origin does not change masonry, heights, or UVs. Only
   * layers crossing the opposite toric cut need their vertices projected again. */
  #moveOrigin(next: WorldSpace, preview: boolean): boolean {
    const prior = this.#space;
    if (!prior) {
      this.#space = new WorldSpace(next.width, next.height, { ...next.origin });
      return false;
    }
    let invalid = false;
    if (
      !preview &&
      !this.#preview &&
      prior.width === next.width &&
      prior.height === next.height &&
      (prior.origin.cellX !== next.origin.cellX || prior.origin.cellY !== next.origin.cellY)
    ) {
      const shift = next.project(prior.origin),
        halfX = (next.width * CELL_UNITS) / 2,
        halfZ = (next.height * CELL_UNITS) / 2;
      for (const layer of this.#layers.values()) {
        const crosses = layer.meshes.some((mesh) => {
          const b = mesh.getBoundingInfo().boundingBox;
          return (
            b.minimumWorld.x + shift.x < -halfX ||
            b.maximumWorld.x + shift.x >= halfX ||
            b.minimumWorld.z + shift.z < -halfZ ||
            b.maximumWorld.z + shift.z >= halfZ
          );
        });
        if (crosses) {
          layer.key = '';
          invalid = true;
          continue;
        }
        for (const mesh of layer.meshes) {
          mesh.position.x += shift.x;
          mesh.position.z += shift.z;
          if (this.staticTransforms) refreshStaticHierarchy(mesh);
          else mesh.computeWorldMatrix(true);
        }
      }
    }
    prior.width = next.width;
    prior.height = next.height;
    prior.origin = { ...next.origin };
    prior.version = next.version;
    return invalid;
  }
  #projectLayers(sameGround: boolean, reading: Reading, source: GroundSource) {
    const { sample, cellAt } = reading,
      nextLayers = new Map<string, RenderLayer>();
    let returning: number | null = null;
    this.#waiting.clear();
    for (const [code, definition] of this.#definitions) {
      const prior = this.#layers.get(code);
      if (prior && prior.key === definition.key) {
        if (!prior.waiting && (sameGround || (cellAt && cellsCurrent(prior, cellAt)))) {
          nextLayers.set(code, prior);
          continue;
        }
        const moved = groundless(prior, reading) ? 'gone' : prior.waiting ? 'waiting' : movedHeights(prior, sample);
        if (moved !== 'changed') {
          // Where ground only left, nothing is generated here (ticket 35): the meshes go, and a layer that keeps some
          // ground is laid on it by a slice.
          if (moved === 'gone' || moved === 'lost') this.#abandon(prior);
          if (moved === 'lost') prior.waiting = true;
          if (prior.waiting) this.#waiting.add(code);
          seeCells(prior, cellAt);
          nextLayers.set(code, prior);
          continue;
        }
      }
      // Ground returning under the whole village at once would lay every layer in one frame.
      if (prior?.lost) {
        if (returning === null) returning = performance.now();
        else if (performance.now() - returning >= RETURN_SLICE_MS) {
          prior.waiting = true;
          this.#waiting.add(code);
          nextLayers.set(code, prior);
          continue;
        }
      }
      nextLayers.set(code, this.#generate(definition, prior, reading));
    }
    for (const [code, prior] of this.#layers)
      if (!nextLayers.has(code)) prior.meshes.forEach((m) => m.dispose(false, false));
    this.#layers = nextLayers;
    this.#collect();
    this.#source = this.#waiting.size ? source : null;
    this.#schedule();
  }
  #generate(
    { key, generate }: LayerDefinition,
    prior: RenderLayer | undefined,
    { sample, cellAt }: Reading,
  ): RenderLayer {
    const probes = new Map<string, number | null>(),
      cells = new Map<string, GroundCell>(),
      // What a lost layer read says nothing of the ground that came back.
      reuse = prior?.lost ? undefined : prior;
    const read = (x: number, y: number) => {
      const c = cellAt?.(x, y);
      if (c) cells.set(c.key, c);
      const value = sample(x, y, reuse);
      probes.set(x + ':' + y, value);
      return value;
    };
    this.stats.generations++;
    const meshes = generate(read);
    if (this.staticTransforms) for (const mesh of meshes) freezeStaticHierarchy(mesh);
    prior?.meshes.forEach((m) => m.dispose(false, false));
    return { key, probes, cells, meshes, lost: false, waiting: false };
  }
  /** Its meshes go; it keeps what it read, without heights, to notice the ground coming back. */
  #abandon(layer: RenderLayer) {
    layer.waiting = false;
    if (layer.lost) return;
    layer.meshes.forEach((m) => m.dispose(false, false));
    layer.meshes = [];
    layer.lost = true;
    for (const point of layer.probes.keys()) layer.probes.set(point, null);
  }
  #collect() {
    this.#meshes = [...this.#layers.values()].flatMap((layer) => layer.meshes);
  }
  #schedule() {
    if (this.#timer !== null || !this.#waiting.size) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#slice(RETURN_SLICE_MS);
      this.#schedule();
    }, 0);
  }
  /** Lays waiting layers for `budget` ms, one at least. */
  #slice(budget: number) {
    if (!this.#waiting.size) return;
    const reading = groundReading(this.#space!, this.#source!, false),
      started = performance.now();
    for (const code of this.#waiting) {
      this.#waiting.delete(code);
      const layer = this.#layers.get(code)!;
      // Gone again before its turn: it stays empty, and remembers that it saw no ground.
      const gone = groundless(layer, reading);
      layer.waiting = false;
      if (gone) {
        seeCells(layer, reading.cellAt);
        continue;
      }
      const next = this.#generate(this.#definitions.get(code)!, layer, reading);
      for (const mesh of next.meshes) mesh.setEnabled(this.#visible);
      this.#layers.set(code, next);
      if (performance.now() - started >= budget) break;
    }
    this.#collect();
    if (!this.#waiting.size) this.#source = null;
    this.onSlice?.();
  }
  /** One slice of the waiting layers, now; true when none is left. */
  advance(budget = RETURN_SLICE_MS): boolean {
    this.#slice(budget);
    return !this.#waiting.size;
  }
  #stopWaiting() {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    this.#waiting.clear();
    this.#source = null;
  }
  #mesh(code: string, data: VertexData): Mesh {
    const mesh = new Mesh('infrastructure-' + code, this.scene);
    data.applyToMesh(mesh);
    mesh.material = this.materials[code] ?? null;
    mesh.isPickable = false;
    return mesh;
  }
  #merge(code: string, pieces: BuildingGeometry[]): Mesh[] {
    const meshes: Mesh[] = [];
    for (let i = 0; i < pieces.length; i += 1024) {
      const mesh = new Mesh('infrastructure-' + code, this.scene);
      BuildingGeometry.merge(pieces.slice(i, i + 1024)).applyToMesh(mesh);
      mesh.material = this.materials[code] ?? null;
      mesh.isPickable = false;
      meshes.push(mesh);
    }
    return meshes;
  }
  setInvalid(invalid: boolean) {
    this.materials.preview!.emissiveColor = Color3.FromHexString(invalid ? '#bd453b' : '#244a73');
    this.materials.preview!.alpha = 0.65;
  }
  visible(value: boolean) {
    this.#visible = value;
    this.#meshes.forEach((m) => m.setEnabled(value));
  }
  get meshes() {
    return this.#meshes;
  }
  clear() {
    this.#stopWaiting();
    this.#meshes.forEach((m) => m.dispose(false, false));
    this.#meshes = [];
    this.#signature = '';
    this.#requestSignature = '';
    this.#groundIdentity = undefined;
    this.#previewReads = { probes: new Map(), cells: new Map() };
    this.#planInputs = [];
    this.#layers.clear();
    this.#definitions.clear();
    this.#space = null;
    this.#sidewalkKey = '';
    this.#sidewalkReads.clear();
    this.#sidewalks.clear();
    this.#paving = [];
  }
  dispose() {
    this.clear();
    Object.values(this.materials).forEach((m) => m.dispose());
  }
}
export interface InfrastructureGesture {
  kind: 'hover' | 'down' | 'up' | 'right' | 'cancel';
  point: SubPoint | null;
  drag?: boolean;
  equipmentId?: string;
}

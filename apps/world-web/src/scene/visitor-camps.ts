import '@babylonjs/core/Meshes/instancedMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import { CrewFigures, FEET, Held, type FigureMaterials } from './crew-figures';
import { VillageBraziers } from './village-braziers';
import { VisitorWalk, type WalkGround } from './visitor-walk';
import { ease, newPose } from './worker-gestures';

/** blender-elements/tente/assets/tente.glb, named after its content. */
export const TENT_URL = '/visitors/tente-c065b8575d9b87f1.glb';
/** How far a tent moves when something stands on its camp, in cells. */
const REACH = 8;
/** Visitors a village receives at once, on the server. */
const CAPACITY = 3;
/** The camp fire: in front of the traveller, clear of the map and of the ropes. It lights the
 * traveller at night (Tristan, 29 December). */
const FIRE = { x: 0.5, z: 1.62 };
/** The canvas lets the lantern through: seen at night without a light to compute. */
const NIGHT_GLOW = 0.16;
/** Hips above the ground, once on its back. */
const LYING = 0.13;
const REST = { bL: 0.12, bR: -0.18, jL: 0, jR: 0, buste: 0.04, yaw: 0 };

type Cell = { cellX: number; cellY: number };
export interface CampView {
  id: string;
  cell: Cell;
}
/** What the camps ask of the village. */
export interface CampGround {
  /** Where a tent stands, in scene units, and the cell it is on. */
  place(camp: CampView): { x: number; y: number; z: number; cell: Cell };
  /** Nothing is built, grows or flows on this cell: a visitor may walk there. */
  walkable(cell: Cell): boolean;
  road(cell: Cell): boolean;
  height(x: number, z: number): number | null;
  world(): World;
}
interface Camp {
  id: string;
  cell: Cell;
  at: { x: number; y: number; z: number };
  walk: VisitorWalk;
  ground: WalkGround;
}
type World = { widthCells: number; heightCells: number };

/** Cells around a camp, the nearest first. */
const AROUND = Array.from({ length: (2 * REACH + 1) ** 2 }, (_, i) => ({
  dx: (i % (2 * REACH + 1)) - REACH,
  dy: Math.floor(i / (2 * REACH + 1)) - REACH,
})).sort((a, b) => a.dx ** 2 + a.dy ** 2 - b.dx ** 2 - b.dy ** 2);

/** The camp itself, or the nearest place once the host has built there: a tent spreads over the
 * cells next to its own. Nothing is reserved. Each cell is asked for once. */
export function campCell(camp: Cell, world: World, taken: (cell: Cell) => boolean): Cell {
  const wrap = (value: number, size: number) => ((value % size) + size) % size,
    known = new Map<string, boolean>();
  const at = (dx: number, dy: number): Cell => ({
    cellX: wrap(camp.cellX + dx, world.widthCells),
    cellY: wrap(camp.cellY + dy, world.heightCells),
  });
  const busy = (dx: number, dy: number) => {
    const key = `${dx}:${dy}`;
    let answer = known.get(key);
    if (answer === undefined) known.set(key, (answer = taken(at(dx, dy))));
    return answer;
  };
  const free = ({ dx, dy }: { dx: number; dy: number }) => {
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (busy(dx + x, dy + y)) return false;
    return true;
  };
  const place = AROUND.find(free);
  return place ? at(place.dx, place.dy) : camp;
}

interface Gltf {
  meshes: Array<{ primitives: Array<{ attributes: Record<string, number>; indices: number; material: number }> }>;
  materials: Array<{ pbrMetallicRoughness?: { baseColorFactor?: number[] } }>;
  accessors: Array<{ bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }>;
  bufferViews: Array<{ byteOffset?: number; byteStride?: number }>;
}
const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
/** glTF colours are linear; the village's materials work on displayed ones. */
const displayed = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

/** The tent's only mesh, its materials turned into vertex colours: one draw. Enough of glTF for
 * this model (one node at the identity, no image), without the general loader. */
export function tentGeometry(file: ArrayBuffer): VertexData {
  const view = new DataView(file);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB file');
  const length = view.getUint32(12, true),
    gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, length))) as Gltf,
    binary = 20 + length + 8;
  const read = (index: number): { values: number[]; size: number } => {
    const accessor = gltf.accessors[index]!,
      buffer = gltf.bufferViews[accessor.bufferView]!,
      size = SIZES[accessor.type]!,
      [bytes, get] = {
        5121: [1, (at: number) => view.getUint8(at)],
        5123: [2, (at: number) => view.getUint16(at, true)],
        5125: [4, (at: number) => view.getUint32(at, true)],
        5126: [4, (at: number) => view.getFloat32(at, true)],
      }[accessor.componentType] as [number, (at: number) => number],
      // Colours come as normalized integers.
      scale =
        accessor.type === 'SCALAR'
          ? 1
          : accessor.componentType === 5121
            ? 1 / 255
            : accessor.componentType === 5123
              ? 1 / 65535
              : 1,
      stride = buffer.byteStride ?? size * bytes,
      from = binary + (buffer.byteOffset ?? 0) + (accessor.byteOffset ?? 0),
      values: number[] = [];
    for (let i = 0; i < accessor.count; i++)
      for (let k = 0; k < size; k++) values.push(get(from + i * stride + k * bytes) * scale);
    return { values, size };
  };
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  for (const primitive of gltf.meshes[0]!.primitives) {
    const first = positions.length / 3,
      { values: at } = read(primitive.attributes.POSITION!),
      { values: normal } = read(primitive.attributes.NORMAL!),
      { values: colour, size } = read(primitive.attributes.COLOR_0!),
      tint = gltf.materials[primitive.material]!.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1];
    // From a right-handed frame to the scene's: X mirrored.
    for (let i = 0; i < at.length; i += 3) {
      positions.push(-at[i]!, at[i + 1]!, at[i + 2]!);
      normals.push(-normal[i]!, normal[i + 1]!, normal[i + 2]!);
      const vertex = (i / 3) * size;
      for (let k = 0; k < 3; k++) colors.push(displayed(Math.min(1, colour[vertex + k]! * tint[k]!)));
      colors.push(1);
    }
    for (const index of read(primitive.indices).values) indices.push(first + index);
  }
  const data = new VertexData();
  Object.assign(data, { positions, normals, colors, indices });
  return data;
}

/** Seven stones around three crossed logs, one mesh with vertex colours, its origin on the ground. */
export function campHearth(scene: Scene, stone: Material): Mesh {
  const tinted = (mesh: Mesh, r: number, g: number, b: number) => {
    const colors: number[] = [];
    for (let i = 0; i < mesh.getTotalVertices(); i++) colors.push(r, g, b, 1);
    mesh.setVerticesData('color', colors);
    mesh.material = stone;
    return mesh;
  };
  const stones = Array.from({ length: 7 }, (_, i) => {
    const angle = (i / 7) * 2 * Math.PI,
      grey = 0.62 + 0.09 * (i % 3),
      mesh = MeshBuilder.CreatePolyhedron('camp-stone', { type: 2, size: 0.04 + 0.006 * (i % 2) }, scene);
    mesh.position.set(0.17 * Math.cos(angle), 0.03, 0.17 * Math.sin(angle));
    mesh.rotation.set(i, 2 * i, 0);
    return tinted(mesh, grey, grey, grey);
  });
  const logs = Array.from({ length: 3 }, (_, i) => {
    const mesh = MeshBuilder.CreateCylinder('camp-log', { height: 0.28, diameter: 0.05, tessellation: 6 }, scene);
    mesh.position.y = 0.04 + 0.02 * i;
    mesh.rotation.set(Math.PI / 2, (i * Math.PI) / 3, 0);
    return tinted(mesh, 0.42, 0.26, 0.15);
  });
  const hearth = Mesh.MergeMeshes([...stones, ...logs], true)!;
  hearth.name = 'camp-hearth';
  hearth.isPickable = false;
  return hearth;
}

/** Bigger than a brazier, its light high enough for the traveller's face. */
const CAMP_FIRE = { hearth: campHearth, light: 4, lightHeight: 0.55, flame: 1.6 };

/** The tents of the visitors camping in the village, each with its traveller. Placed when a visitor
 * or the ground changes: a frame without any change costs one comparison. */
export class VisitorCamps {
  readonly #tents: InstancedMesh[] = [];
  #source: Mesh | null = null;
  #material: StandardMaterial | null = null;
  #figures: CrewFigures | null = null;
  #fires: VillageBraziers | null = null;
  #requested = false;
  #disposed = false;
  #camps: readonly CampView[] = [];
  #placed: unknown[] = [];
  #loads = 0;
  #village: CampGround | null = null;
  #standing: Camp[] = [];
  #called: string | null = null;
  #last = 0;
  readonly #pose = newPose();
  readonly #at = { x: 0, y: 0, z: 0 };

  constructor(
    private readonly scene: Scene,
    private readonly materials: FigureMaterials,
    private readonly fetchTent: () => Promise<ArrayBuffer> = async () => {
      const response = await fetch(TENT_URL, { cache: 'force-cache' });
      if (!response.ok) throw new Error(`Tent HTTP ${response.status}`);
      return response.arrayBuffer();
    },
  ) {}

  /** Nothing is loaded, not even the model, before the first visitor. */
  setCamps(camps: readonly CampView[]): void {
    this.#camps = camps.slice(0, CAPACITY);
    if (!camps.length || this.#requested) return;
    this.#requested = true;
    void this.fetchTent().then(
      (file) => {
        if (this.#disposed || this.scene.isDisposed) return;
        const mesh = new Mesh('visitor-tent', this.scene),
          material = new StandardMaterial('visitor-tent', this.scene);
        tentGeometry(file).applyToMesh(mesh);
        material.specularColor = Color3.Black();
        mesh.material = this.#material = material;
        mesh.isVisible = false;
        mesh.isPickable = false;
        this.#source = mesh;
        this.#figures = new CrewFigures(this.scene, this.materials, CAPACITY);
        this.#fires = new VillageBraziers(this.scene, CAMP_FIRE);
        this.#loads++;
      },
      (error) => {
        // Asked again at the next change of the village.
        this.#requested = false;
        console.error('Visitor tent failed', error);
      },
    );
  }

  /** The visitor whose sheet its host is reading: it comes to its tent, or out of it. */
  call(id: string | null): void {
    this.#called = id;
  }

  /** `ground`, `state` and `roads`: what the places depend on; `village.place`: called for each camp only when it changes. */
  update(ground: string, state: unknown, roads: unknown, shown: boolean, night: number, village: CampGround): void {
    if (!this.#source) return;
    const glow = night * NIGHT_GLOW;
    if (this.#material && this.#material.emissiveColor.r !== glow) this.#material.emissiveColor.set(glow, glow, glow);
    const inputs = [this.#camps, ground, state, roads, shown, this.#loads];
    if (inputs.every((value, i) => value === this.#placed[i])) return;
    this.#placed = inputs;
    this.#village = village;
    const camps = shown ? this.#camps : [],
      fires: Array<{ x: number; y: number; z: number; seed: number; renderKey: string }> = [];
    while (this.#tents.length < camps.length) {
      const tent = this.#source.createInstance(`visitor-tent-${this.#tents.length}`);
      tent.isPickable = true;
      this.#tents.push(tent);
    }
    const before = this.#standing;
    this.#standing = [];
    this.#tents.forEach((tent, i) => {
      const camp = camps[i];
      tent.setEnabled(camp !== undefined);
      if (!camp) return;
      const at = village.place(camp);
      tent.position.copyFromFloats(at.x, at.y, at.z);
      tent.metadata = { visitorId: camp.id };
      fires.push({
        x: at.x + FIRE.x,
        y: at.y,
        z: at.z + FIRE.z,
        seed: look(camp.id).skin / 3,
        renderKey: `camp:${camp.id}`,
      });
      this.#standing.push(this.#settle(camp.id, at, village, before));
    });
    this.#fires!.updatePoints(fires);
  }

  /** The walk goes on while the tent stays where it is. */
  #settle(id: string, at: ReturnType<CampGround['place']>, village: CampGround, before: readonly Camp[]): Camp {
    const { cell } = at,
      same = before.find((c) => c.id === id && c.cell.cellX === cell.cellX && c.cell.cellY === cell.cellY);
    if (same) {
      same.at = at;
      same.walk.check(same.ground);
      return same;
    }
    const world = village.world(),
      wrap = (value: number, size: number) => ((value % size) + size) % size,
      there = (dx: number, dy: number): Cell => ({
        cellX: wrap(cell.cellX + dx, world.widthCells),
        cellY: wrap(cell.cellY + dy, world.heightCells),
      }),
      tentOn = (c: Cell) => this.#standing.some((o) => o.cell.cellX === c.cellX && o.cell.cellY === c.cellY);
    return {
      id,
      cell,
      at,
      walk: new VisitorWalk(hashed(id)),
      ground: {
        walkable: (dx, dy) => !tentOn(there(dx, dy)) && village.walkable(there(dx, dy)),
        road: (dx, dy) => village.road(there(dx, dy)),
      },
    };
  }

  /** Every frame: the flames, only at night, and the visitors about. */
  animate(now: number, night: boolean): void {
    this.#fires?.animate(now, night, 1);
    const seconds = Math.min(0.1, Math.max(0, now - this.#last) / 1000),
      eye = this.scene.activeCamera?.globalPosition;
    this.#last = now;
    if (!this.#figures) return;
    for (const { id, at, walk, ground } of this.#standing) {
      const x = at.x + walk.x,
        z = at.z + walk.z;
      walk.step(now, seconds, night, id === this.#called, eye ? Math.atan2(eye.x - x, eye.z - z) : 0, ground);
      this.#at.x = at.x + walk.x;
      this.#at.z = at.z + walk.z;
      const lying = ease(walk.lying),
        pose = walk.pose(REST, this.#pose);
      // Asleep, it breathes.
      pose.buste += (0.04 + 0.03 * Math.sin(now / 700) - pose.buste) * lying;
      this.#at.y = (this.#village!.height(this.#at.x, this.#at.z) ?? at.y) + FEET + (LYING - FEET) * lying + walk.lift;
      this.#figures.add(this.#at, walk.yaw, pose, look(id), Held.Nothing, (lying * Math.PI) / 2);
    }
    this.#figures.flush();
  }

  dispose(): void {
    this.#disposed = true;
    this.#fires?.dispose();
    this.#figures?.dispose();
    this.#source?.dispose(false, true);
  }
}

function hashed(id: string): number {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash;
}
/** Always the same face for the same visitor. */
function look(id: string) {
  const hash = hashed(id);
  return { skin: hash % 3, clothes: (hash >> 3) % 5, hair: (hash >> 6) % 3, style: (hash >> 9) % 3 };
}

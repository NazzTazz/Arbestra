/**
 * Every builder in the picture, in one draw (docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §6). A figurine
 * drawn piece by piece costs the processor ten draws and more; here the pieces are one mesh, each
 * builder one instance, and the GPU bends the limbs.
 */
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Scene } from '@babylonjs/core/scene';
import { buildWorkerFigure, HAIR_STYLES, villagerPieceData, type PieceTint, type VillagerPiece } from './worker-figure';
import type { Pose } from './worker-gestures';

/** The village's figurine materials, shared with its villagers. */
export interface FigureMaterials {
  skin: StandardMaterial[];
  clothes: StandardMaterial[];
  hair: StandardMaterial[];
  pants: StandardMaterial;
  white: StandardMaterial;
  stone: StandardMaterial;
  timber: StandardMaterial;
}
export interface FigureLook {
  skin: number;
  clothes: number;
  hair: number;
  /** Index in HAIR_STYLES. */
  style: number;
}
/** A figurine's origin above its soles: added to the ground it stands on. */
export const FEET = 0.215;
/** What a builder holds. */
export const Held = { Nothing: 0, Mallet: 10, Block: 11, Plank: 12, Brush: 13 } as const;
export type Held = (typeof Held)[keyof typeof Held];

/** The parts of a figurine: its body, its waist, then its limbs as buildWorkerFigure lists them. */
const WAIST = 1,
  LEFT_ARM = 2,
  RIGHT_ARM = 3;
/** Colours a vertex takes: the instance's three, then the same for everybody. */
const SLOTS = ['skin', 'clothes', 'hair', 'pants', 'white', 'stone', 'timber'] as const;
type Slot = (typeof SLOTS)[number];
const LOOK_BASE = 8;
/** The clothes of a rebel: these, a beret and a scarf over the nose, where a crew wears its caps. */
export const REBEL_CLOTHES = LOOK_BASE - 1;
const REBEL_TUNIC = { r: 0.17, g: 0.15, b: 0.2 };
/** Who wears a piece. */
const Worn = { All: 0, Crew: 1, Rebel: 2 } as const;

const FIGURE = 'crewVertex';
const LIMBS = 'crewLimbs';
const LOOK = 'crewLook';

/**
 * Where a vertex of a figurine is, in the figurine's frame; exported whole so that a shadow pass can
 * bend the same way. `vertex`: part, slot, the option it belongs to (0: none), who wears it.
 * `limbs`: left arm, right arm, left leg, right leg. `look`: waist, hair style, colours, held.
 */
export const crewMotionGlsl = (pivots: readonly Vector3[]): string => `
vec3 crewLean(vec3 v, float angle) {
  float c = cos(angle), s = sin(angle);
  return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
}
bool crewHides(vec4 vertex, vec4 look) {
  bool rebel = mod(floor(look.z / ${LOOK_BASE}.0), ${LOOK_BASE}.0) > ${REBEL_CLOTHES - 1}.5;
  if (vertex.w > 0.5 && (vertex.w > 1.5) != rebel) return true;
  return vertex.z > 0.5 && abs(vertex.z - look.y) > 0.5 && abs(vertex.z - look.w) > 0.5;
}
float crewAngle(float part, vec4 limbs) {
  return part < 2.5 ? limbs.x : part < 3.5 ? limbs.y : part < 4.5 ? limbs.z : limbs.w;
}
vec3 crewPivot(float part) {
  return part < 2.5 ? ${glsl(pivots[2]!)} : part < 3.5 ? ${glsl(pivots[3]!)} : part < 4.5 ? ${glsl(pivots[4]!)} : ${glsl(pivots[5]!)};
}
vec3 crewPosition(vec3 at, vec4 vertex, vec4 limbs, vec4 look) {
  if (crewHides(vertex, look)) return vec3(0.0, -50.0, 0.0);
  float part = vertex.x;
  if (part < 0.5) return at;
  if (part > 1.5) at = crewLean(at, crewAngle(part, limbs)) + crewPivot(part);
  return part < 3.5 ? crewLean(at, look.x) + ${glsl(pivots[1]!)} : at;
}
vec3 crewNormal(vec3 normal, vec4 vertex, vec4 limbs, vec4 look) {
  float part = vertex.x;
  if (part > 1.5) normal = crewLean(normal, crewAngle(part, limbs));
  return part > 0.5 && part < 3.5 ? crewLean(normal, look.x) : normal;
}
`;

const float = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
function glsl(v: { x: number; y: number; z: number }): string {
  return `vec3(${float(v.x)}, ${float(v.y)}, ${float(v.z)})`;
}

class CrewPlugin extends MaterialPluginBase {
  constructor(
    material: StandardMaterial,
    private readonly motion: string,
    private readonly tint: string,
  ) {
    super(material, 'Crew', 200);
    this._enable(true);
  }
  override getClassName(): string {
    return 'CrewPlugin';
  }
  override getAttributes(attributes: string[]): void {
    attributes.push(FIGURE, LIMBS, LOOK);
  }
  override getCustomCode(shaderType: string) {
    if (shaderType === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: `attribute vec4 ${FIGURE};
attribute vec4 ${LIMBS};
attribute vec4 ${LOOK};
varying vec3 vCrewTint;
${this.motion}${this.tint}`,
        CUSTOM_VERTEX_UPDATE_POSITION: `positionUpdated = crewPosition(positionUpdated, ${FIGURE}, ${LIMBS}, ${LOOK});
vCrewTint = crewTint(${FIGURE}.y, ${LOOK}.z);`,
        CUSTOM_VERTEX_UPDATE_NORMAL: `normalUpdated = crewNormal(normalUpdated, ${FIGURE}, ${LIMBS}, ${LOOK});`,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying vec3 vCrewTint;',
      // The diffuse of the villagers' own materials: builders take the light exactly as they do.
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: 'diffuseColor = vCrewTint;',
    };
  }
}

/** The colour of a slot for an instance's packed colours (see `packed`). */
function tintGlsl(materials: FigureMaterials): string {
  const colour = ({ diffuseColor: { r, g, b } }: StandardMaterial) => glsl({ x: r, y: g, z: b }),
    pick = (list: readonly StandardMaterial[]) =>
      list.reduceRight((rest, m, i) => (rest ? `i < ${i}.5 ? ${colour(m)} : ${rest}` : colour(m)), ''),
    fixed = SLOTS.slice(3).map((slot, i) => `if (slot < ${i + 3}.5) return ${colour(materials[slot as 'pants'])};`);
  return `
vec3 crewTint(float slot, float packed) {
  float i;
  if (slot < 0.5) { i = mod(packed, ${LOOK_BASE}.0); return ${pick(materials.skin)}; }
  if (slot < 1.5) { i = mod(floor(packed / ${LOOK_BASE}.0), ${LOOK_BASE}.0); return i > ${REBEL_CLOTHES - 1}.5 ? ${glsl({ x: REBEL_TUNIC.r, y: REBEL_TUNIC.g, z: REBEL_TUNIC.b })} : ${pick(materials.clothes)}; }
  if (slot < 2.5) { i = floor(packed / ${LOOK_BASE ** 2}.0); return ${pick(materials.hair)}; }
  ${fixed.join('\n  ')}
  return vec3(1.0);
}
`;
}
const packed = (look: FigureLook) => look.skin + LOOK_BASE * look.clothes + LOOK_BASE ** 2 * look.hair;

/** Every piece any builder may wear or hold, as one geometry, with the pivots of the parts. */
function figureGeometry(scene: Scene): { data: VertexData; vertices: Float32Array; pivots: Vector3[] } {
  const root = new TransformNode('construction-crew-figure', scene),
    all: Array<{ data: VertexData; part: number; slot: Slot; option: number; worn?: number }> = [],
    worn: Array<[VillagerPiece, PieceTint, TransformNode]> = [],
    rig = buildWorkerFigure(root, (...piece) => worn.push(piece), HAIR_STYLES[0]!, 'bonnet'),
    parts = [root, rig.waist, ...rig.limbs];
  for (const [name, tint, node] of worn) {
    const part = parts.indexOf(node);
    if (tint !== 'hair')
      all.push({
        data: villagerPieceData(name),
        part,
        slot: tint,
        option: 0,
        worn: name === 'chapeau-bonnet' ? Worn.Crew : Worn.All,
      });
    else
      HAIR_STYLES.forEach((style, i) =>
        all.push({ data: villagerPieceData(`cheveux-${style}`), part, slot: 'hair', option: i + 1 }),
      );
  }
  all.push({ data: villagerPieceData('outil-masse'), part: RIGHT_ARM, slot: 'white', option: Held.Mallet });
  // A block in the arms, a plank on the shoulder.
  for (const [size, at, slot, option] of [
    [[0.2, 0.12, 0.14], [0, 0.17, 0.25], 'stone', Held.Block],
    [[0.1, 0.05, 0.8], [0.15, 0.31, 0], 'timber', Held.Plank],
  ] as const) {
    const data = CreateBoxVertexData({ width: size[0], height: size[1], depth: size[2] });
    data.transform(Matrix.Translation(at[0], at[1], at[2]));
    all.push({ data, part: 0, slot, option });
  }
  const beret = villagerPieceData('chapeau-beret').clone();
  beret.colors = Array.from(beret.colors!, (v, i) => (i % 4 < 3 ? v * 0.4 : v));
  all.push({ data: beret, part: WAIST, slot: 'white', option: 0, worn: Worn.Rebel });
  // The scarf and its knot; the brush, its hairs and, in the other hand, the pot of paint.
  const RED = [0.74, 0.1, 0.08, 1];
  for (const [part, size, at, slot, colour, option] of [
    [WAIST, [0.216, 0.075, 0.224], [0, 0.272, 0.002], 'white', RED, 0],
    [WAIST, [0.05, 0.05, 0.05], [0, 0.265, -0.13], 'white', RED, 0],
    [RIGHT_ARM, [0.024, 0.34, 0.024], [0, -0.36, 0], 'timber', [1, 1, 1, 1], Held.Brush],
    [RIGHT_ARM, [0.11, 0.09, 0.045], [0, -0.57, 0], 'white', RED, Held.Brush],
    [LEFT_ARM, [0.12, 0.11, 0.12], [0, -0.33, 0], 'white', [0.36, 0.26, 0.17, 1], Held.Brush],
    [LEFT_ARM, [0.095, 0.02, 0.095], [0, -0.272, 0], 'white', RED, Held.Brush],
  ] as const) {
    const data = CreateBoxVertexData({ width: size[0], height: size[1], depth: size[2] });
    data.transform(Matrix.Translation(at[0], at[1], at[2]));
    data.colors = Array.from({ length: data.positions!.length / 3 }, () => [...colour]).flat();
    all.push({ data, part, slot, option, worn: Worn.Rebel });
  }
  const pivots = parts.map((node) => node.position.clone()),
    positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    indices: number[] = [],
    vertices: number[] = [];
  for (const { data, part, slot, option, worn = Worn.All } of all) {
    const first = positions.length / 3,
      count = data.positions!.length / 3;
    for (const v of data.positions!) positions.push(v);
    for (const v of data.normals!) normals.push(v);
    for (const i of data.indices!) indices.push(first + i);
    for (let v = 0; v < count; v++) vertices.push(part, SLOTS.indexOf(slot), option, worn);
    if (data.colors) for (const v of data.colors) colors.push(v);
    else for (let v = 0; v < count; v++) colors.push(1, 1, 1, 1);
  }
  root.dispose();
  const data = new VertexData();
  Object.assign(data, { positions, normals, colors, indices });
  return { data, vertices: new Float32Array(vertices), pivots };
}

export class CrewFigures {
  readonly mesh: Mesh;
  readonly #matrices: Float32Array;
  readonly #limbs: Float32Array;
  readonly #looks: Float32Array;
  #count = 0;

  /** `capacity`: builders drawn at once, at most. */
  constructor(scene: Scene, materials: FigureMaterials, capacity: number) {
    const { data, vertices, pivots } = figureGeometry(scene),
      mesh = (this.mesh = new Mesh('construction-crews', scene)),
      material = materials.white.clone('construction-crews');
    data.applyToMesh(mesh);
    mesh.setVerticesData(FIGURE, vertices, false, 4);
    new CrewPlugin(material, crewMotionGlsl(pivots), tintGlsl(materials));
    mesh.material = material;
    mesh.isPickable = false;
    // Only builders in the picture are added: nothing left for the scene to sort out.
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    this.#matrices = new Float32Array(16 * capacity);
    this.#limbs = new Float32Array(4 * capacity);
    this.#looks = new Float32Array(4 * capacity);
    mesh.thinInstanceSetBuffer('matrix', this.#matrices, 16, false);
    mesh.thinInstanceSetBuffer(LIMBS, this.#limbs, 4, false);
    mesh.thinInstanceSetBuffer(LOOK, this.#looks, 4, false);
    mesh.setEnabled(false);
  }

  /** A builder of this frame, in scene coordinates, turned by `yaw`; `tilt`: backwards, a quarter turn on its back. */
  add(at: { x: number; y: number; z: number }, yaw: number, pose: Pose, look: FigureLook, held: Held, tilt = 0): void {
    const matrix = 16 * this.#count,
      own = 4 * this.#count,
      m = this.#matrices,
      cos = Math.cos(yaw),
      sin = Math.sin(yaw),
      upright = Math.cos(tilt),
      back = Math.sin(tilt);
    if (matrix >= m.length) return;
    this.#count++;
    m[matrix] = cos;
    m[matrix + 2] = -sin;
    m[matrix + 4] = -back * sin;
    m[matrix + 5] = upright;
    m[matrix + 6] = -back * cos;
    m[matrix + 8] = upright * sin;
    m[matrix + 9] = back;
    m[matrix + 10] = upright * cos;
    m[matrix + 15] = 1;
    m[matrix + 12] = at.x;
    m[matrix + 13] = at.y;
    m[matrix + 14] = at.z;
    this.#limbs[own] = pose.bL;
    this.#limbs[own + 1] = pose.bR;
    this.#limbs[own + 2] = pose.jL;
    this.#limbs[own + 3] = pose.jR;
    this.#looks[own] = pose.buste;
    this.#looks[own + 1] = look.style + 1;
    this.#looks[own + 2] = packed(look);
    this.#looks[own + 3] = held;
  }

  /** Draws the builders added since the last frame; with none, a mesh would draw itself once. */
  flush(): void {
    const { mesh } = this,
      count = this.#count;
    this.#count = 0;
    if (mesh.isEnabled(false) !== count > 0) mesh.setEnabled(count > 0);
    if (!count) return;
    mesh.thinInstanceCount = count;
    for (const kind of ['matrix', LIMBS, LOOK]) mesh.thinInstanceBufferUpdated(kind);
  }

  dispose(): void {
    this.mesh.dispose(false, true);
  }
}

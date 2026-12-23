/**
 * The pieces of a construction, moved on the GPU
 * (docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §5, lot C). Each vertex carries its piece's dates and
 * trajectory, each site's instance its clock: the mesh is never rebuilt while the works advance.
 */
import '@babylonjs/core/Meshes/instancedMesh';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { Material } from '@babylonjs/core/Materials/material';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { RegisterClass } from '@babylonjs/core/Misc/typeStore';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import type { Scene } from '@babylonjs/core/scene';
import { PIECE_FLIGHT, PIECE_STRIDE, type ConstructionMeshData } from './construction-format';

export const CONSTRUCTION_CLOCK = 'constructionNow';
/** The instance value for `seconds` of nominal works, shifted so that an instance nobody set (0)
 * shows the finished house. */
export const constructionClock = (seconds: number) => seconds + 1;
/** Past every date of any works, short of `NEVER`. */
const FINISHED = 100000;

/** Where a vertex is at `clock`; exported whole so that a shadow pass can move the same way. */
export const CONSTRUCTION_MOTION_GLSL = `
vec3 constructionPosition(vec3 at, vec4 from, vec4 time, float clock) {
  float now = clock > 0.0 ? clock - 1.0 : ${FINISHED}.0;
  float inT = clamp((now - time.x) / (${PIECE_FLIGHT} * time.z) + 1.0, 0.0, 1.0);
  float outT = clamp((now - time.y) / (${PIECE_FLIGHT} * time.w), 0.0, 1.0);
  if (inT <= 0.0 || outT >= 1.0) return vec3(0.0, -50.0, 0.0);
  float k = 1.0 - inT * inT * (3.0 - 2.0 * inT) + outT * outT;
  return at + from.xyz * k + vec3(0.0, from.w * sin(3.14159 * min(k, 1.0)), 0.0);
}
`;

export class ConstructionPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'Construction', 200, { CONSTRUCTION: false });
    this._enable(true);
  }
  override getClassName(): string {
    return 'ConstructionPlugin';
  }
  override prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh): void {
    (defines as unknown as { CONSTRUCTION: boolean }).CONSTRUCTION = mesh.isVerticesDataPresent('constructionTime');
  }
  override getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh): void {
    if (mesh.isVerticesDataPresent('constructionTime'))
      attributes.push('constructionFrom', 'constructionTime', CONSTRUCTION_CLOCK);
  }
  override getCustomCode(shaderType: string) {
    if (shaderType !== 'vertex') return null;
    return {
      CUSTOM_VERTEX_DEFINITIONS: `#ifdef CONSTRUCTION
attribute vec4 constructionFrom;
attribute vec4 constructionTime;
attribute float ${CONSTRUCTION_CLOCK};
${CONSTRUCTION_MOTION_GLSL}#endif`,
      CUSTOM_VERTEX_UPDATE_POSITION: `#ifdef CONSTRUCTION
positionUpdated = constructionPosition(positionUpdated, constructionFrom, constructionTime, ${CONSTRUCTION_CLOCK});
#endif`,
    };
  }
}
// `Material.clone` (the demolition red) rebuilds its plugins from their registered class name.
RegisterClass('BABYLON.ConstructionPlugin', ConstructionPlugin);

/** Expands the pieces onto the vertices; trajectories are turned from the building's frame into the mesh's. */
function uploadPieces(mesh: Mesh, pieces: readonly number[]): void {
  const vertices = mesh.getTotalVertices(),
    from = new Float32Array(vertices * 4),
    time = new Float32Array(vertices * 4),
    toMesh = mesh.computeWorldMatrix(true).clone().invert(),
    local = new Vector3();
  let vertex = 0;
  for (let p = 0; p < pieces.length; p += PIECE_STRIDE) {
    const [count, birth, death, x, y, z, hop, slow, cut] = pieces.slice(p, p + PIECE_STRIDE) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    if (vertex + count > vertices) break;
    Vector3.TransformNormalFromFloatsToRef(x, y, z, toMesh, local);
    for (let at = vertex * 4, end = (vertex += count) * 4; at < end; at += 4) {
      from[at] = local.x;
      from[at + 1] = local.y;
      from[at + 2] = local.z;
      from[at + 3] = hop;
      time[at] = birth;
      time[at + 1] = death;
      time[at + 2] = slow;
      time[at + 3] = cut;
    }
  }
  if (vertex !== vertices) throw new Error(`Invalid construction pieces: ${mesh.name}`);
  mesh.setVerticesData('constructionFrom', from, false, 4);
  mesh.setVerticesData('constructionTime', time, false, 4);
}

function giveClock(mesh: Mesh): void {
  mesh.registerInstancedBuffer(CONSTRUCTION_CLOCK, 1);
  // A clone (the demolition red) gets no per-instance buffer: without its own, it would show the finished house.
  mesh.onClonedObservable.add((clone) => giveClock(clone as Mesh));
}

const prepared = new WeakSet<AssetContainer>();
/** Once per downloaded model, before its first instance. */
export function prepareConstruction(container: AssetContainer): void {
  if (prepared.has(container)) return;
  for (const mesh of container.meshes) {
    const data = mesh.metadata?.construction as ConstructionMeshData | undefined;
    if (!data || !(mesh instanceof Mesh)) continue;
    uploadPieces(mesh, data.pieces);
    const material = mesh.material;
    if (material && !material.pluginManager?.getPlugin('Construction')) new ConstructionPlugin(material);
    giveClock(mesh);
  }
  prepared.add(container);
}

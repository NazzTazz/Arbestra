import '@babylonjs/core/Meshes/instancedMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { RoadAccessoryKind, RoadAccessoryView } from '@arbestra/contracts';
import { readGlb, type GlbPrimitive } from './glb';
import type { AccessoryGround } from './road-accessory-braziers';
import type { WorldSpace } from './world-space';

/** blender-elements/accessoires/exporte.py, lightened by allege.py; named after its content. */
export const ROAD_ACCESSORIES_URL = '/accessories/road-7b40e880fcda06da.glb.gz';
/** From here on (scene units) the simple model stands in: the leaves are then a pixel wide. */
const FAR = 30;
type Kind = Exclude<RoadAccessoryKind, 'brazier'>;
/** The model of an accessory that stands alone. */
const ALONE: Record<Kind, string> = {
  'bush-cube': 'hedge-cube-seul',
  'bush-quarter': 'hedge-quart-seul',
  'bush-round': 'bush-round',
  'planter-low': 'planter-low-cube-seul',
  'planter-low-quarter': 'planter-low-quart-seul',
  'planter-high': 'planter-high-cube-seul',
  'planter-high-quarter': 'planter-high-quart-seul',
  bench: 'bench',
};
/** The models look along +x once mirrored and turned by a half turn; quarter turns go from +x towards +y. */
export const accessoryRotation = (quarterTurns: number) => (-(quarterTurns + 2) * Math.PI) / 2;

/** The file as gzip wrote it, or already unpacked by the browser when the host names its encoding:
 * the first two bytes tell, not a header that a proxy may drop. */
export async function unpacked(file: ArrayBuffer): Promise<ArrayBuffer> {
  const [first, second] = new Uint8Array(file, 0, Math.min(2, file.byteLength));
  if (first !== 0x1f || second !== 0x8b) return file;
  return new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/**
 * Hedges, planters and benches beside the roads, one instance per accessory and per material.
 * Nothing is loaded before the first one, or before the tool asks for a ghost. A state change
 * creates and disposes the changed ones only; a frame costs nothing here.
 */
export class RoadAccessories {
  /** Per kind: the near parts, the first one also carrying the far model. */
  readonly #sources = new Map<string, Mesh[]>();
  readonly #materials = new Map<string, StandardMaterial>();
  readonly #urls: string[] = [];
  readonly #standing = new Map<string, { look: string; parts: InstancedMesh[] }>();
  #requested = false;
  #disposed = false;
  #visible = true;
  #ready = false;
  #placed: Parameters<RoadAccessories['update']> | null = null;
  #spaceVersion = -1;

  constructor(
    private readonly scene: Scene,
    private readonly fetchModels: () => Promise<ArrayBuffer> = async () => {
      const response = await fetch(ROAD_ACCESSORIES_URL, { cache: 'force-cache' });
      if (!response.ok) throw new Error(`Accessories HTTP ${response.status}`);
      return unpacked(await response.arrayBuffer());
    },
  ) {}

  load(): void {
    if (this.#requested) return;
    this.#requested = true;
    void this.fetchModels().then(
      (file) => {
        if (this.#disposed || this.scene.isDisposed) return;
        const { nodes, images } = readGlb(file);
        for (const [name, image] of images) this.#material(name, image);
        for (const [name, primitives] of nodes) {
          if (name.endsWith('-far')) continue;
          const parts = primitives.map((primitive, i) => this.#source(`${name}-${i}`, primitive)),
            far = nodes.get(`${name}-far`)?.[0];
          if (far) parts.forEach((part, i) => part.addLODLevel(FAR, i ? null : this.#source(`${name}-far`, far)));
          this.#sources.set(name, parts);
        }
        this.#ready = true;
        this.#again();
      },
      (error) => {
        // Asked again at the next change of the village.
        this.#requested = false;
        console.error('Road accessories failed', error);
      },
    );
  }

  #material(name: string, image?: Blob): StandardMaterial {
    let material = this.#materials.get(name);
    if (material) return material;
    material = new StandardMaterial(`accessory-${name}`, this.scene);
    material.specularColor = Color3.Black();
    if (image) {
      const url = URL.createObjectURL(image),
        texture = new Texture(url, this.scene, { invertY: false });
      this.#urls.push(url);
      material.diffuseTexture = texture;
      // Twigs are cut out of their image, and seen from both sides.
      if (image.type === 'image/png') {
        texture.hasAlpha = true;
        material.alphaCutOff = 0.45;
        material.backFaceCulling = false;
      }
    }
    this.#materials.set(name, material);
    return material;
  }
  #source(name: string, { material, positions, normals, colors, uvs, indices }: GlbPrimitive): Mesh {
    const mesh = new Mesh(`accessory-${name}`, this.scene),
      data = new VertexData();
    Object.assign(data, { positions, normals, colors, indices, ...(uvs.length ? { uvs } : {}) });
    data.applyToMesh(mesh);
    mesh.material = this.#material(material);
    mesh.isVisible = false;
    mesh.isPickable = false;
    return mesh;
  }

  /** Returns how many accessories were created or disposed. */
  update(
    views: readonly RoadAccessoryView[],
    space: WorldSpace,
    ground: AccessoryGround,
    groundKey: string | undefined,
  ): number {
    if (views.some((view) => view.kind !== 'brazier')) this.load();
    const placed = this.#placed;
    if (placed?.[0] === views && placed[1] === space && placed[3] === groundKey && this.#spaceVersion === space.version)
      return 0;
    this.#placed = [views, space, ground, groundKey];
    this.#spaceVersion = space.version;
    if (!this.#ready) return 0;
    let touched = 0;
    const gone = new Set(this.#standing.keys());
    for (const view of views) {
      if (view.kind === 'brazier') continue;
      const model = view.model ?? ALONE[view.kind],
        sources = this.#sources.get(model),
        // An unpublished ground keeps what stands on it, unseen, and builds nothing.
        height = ground(view.cellX, view.cellY),
        key = view.id,
        look = `${model}:${view.quarterTurns}`;
      if (!sources) continue;
      let item = this.#standing.get(key);
      if (item && item.look !== look) {
        this.#remove(key);
        touched++;
        item = undefined;
      }
      gone.delete(key);
      if (!item) {
        if (height === null) continue;
        item = {
          look,
          parts: sources.map((source) => {
            const part = source.createInstance(`accessory-${key}`);
            part.isPickable = false;
            part.rotation.y = accessoryRotation(view.quarterTurns);
            return part;
          }),
        };
        this.#standing.set(key, item);
        touched++;
      }
      const p = space.project(view);
      for (const part of item.parts) {
        part.setEnabled(this.#visible && height !== null);
        if (height === null) continue;
        part.unfreezeWorldMatrix();
        // Above the road tiles, laid 2 cm over the highest sampled ground point.
        part.position.set(p.x, height + 0.03, p.z);
        part.freezeWorldMatrix();
      }
    }
    for (const key of gone) {
      this.#remove(key);
      touched++;
    }
    return touched;
  }
  #remove(key: string): void {
    for (const part of this.#standing.get(key)?.parts ?? []) part.dispose(false, false);
    this.#standing.delete(key);
  }
  visible(value: boolean): void {
    if (value === this.#visible) return;
    this.#visible = value;
    this.#again();
  }
  /** Places the same accessories anew: their models have come, or the view has changed. */
  #again(): void {
    const placed = this.#placed;
    this.#placed = null;
    if (placed) this.update(...placed);
  }
  /** The meshes of one accessory (`x:y`), for a transient tint. */
  meshesOf(key: string): readonly InstancedMesh[] {
    return this.#standing.get(key)?.parts ?? [];
  }
  get count(): number {
    return this.#standing.size;
  }
  /** A copy of one accessory, sharing its geometry, for the ghost of the tool; null until loaded. */
  shape(kind: Kind): Mesh | null {
    this.load();
    const source = this.#sources.get(ALONE[kind])?.[0];
    if (!source) return null;
    const copy = source.clone(`accessory-ghost-${kind}`, null, true);
    copy.isVisible = true;
    return copy;
  }
  dispose(): void {
    this.#disposed = true;
    for (const key of [...this.#standing.keys()]) this.#remove(key);
    for (const parts of this.#sources.values())
      for (const part of parts) {
        for (const level of part.getLODLevels()) level.mesh?.dispose();
        part.dispose();
      }
    for (const material of this.#materials.values()) material.dispose(false, true);
    for (const url of this.#urls) URL.revokeObjectURL(url);
  }
}

import '@babylonjs/core/Meshes/instancedMesh';
import type { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { readGlb, type GlbPrimitive } from './glb';
import { unpacked } from './road-accessories';

/** blender-elements/accessoires/statue.py: both levels and their images, once; named after its content. */
export const ORACLE_STATUE_URL = '/accessories/oracle-statue-b785714fca18e028.glb.gz';
/** From here on (scene units) the light model stands in, as for the other accessories. */
export const ORACLE_STATUE_FAR = 30;
/** The images are a dull grey (median 112 of 255), lost at night beside the village's cut stone (about 197):
 * the light they give back is raised by this much, and that of the plinth less, being paler. */
export const ORACLE_STATUE_BRIGHTNESS = { stone: 1.6, plinth: 1.25 };
/** Near model, and far one where there is one: the plinth is the same at both levels. */
const PARTS = [
  ['Oracle_LOD0', 'Oracle_LOD1'],
  ['Chat_LOD0', 'Chat_LOD1'],
  ['Oracle_support', null],
] as const;

export interface OracleStatue {
  /** At the centre of the base, on the ground. */
  root: TransformNode;
  /** An object of its own, for what will be done with it later. */
  cat: AbstractMesh;
}

/**
 * The statue of the Oracle (ticket 37), 1 unit to the metre. Loaded when first asked for. Its normals are
 * those of the model: never facet it. The copies share geometry, material and images.
 */
export class OracleStatues {
  readonly #sources = new Map<string, Mesh>();
  readonly #materials = new Map<string, StandardMaterial>();
  readonly #urls: string[] = [];
  #loading: Promise<void> | null = null;
  #disposed = false;

  constructor(
    private readonly scene: Scene,
    private readonly fetchModel: () => Promise<ArrayBuffer> = async () => {
      const response = await fetch(ORACLE_STATUE_URL, { cache: 'force-cache' });
      if (!response.ok) throw new Error(`Oracle statue HTTP ${response.status}`);
      return unpacked(await response.arrayBuffer());
    },
  ) {}

  /** A failed load is tried anew at the next call. */
  load(): Promise<void> {
    return (this.#loading ??= this.#load().catch((error: unknown) => {
      this.#loading = null;
      throw error;
    }));
  }
  async #load(): Promise<void> {
    const file = await this.fetchModel();
    if (this.#disposed || this.scene.isDisposed) return;
    const { nodes, images, normalMaps } = readGlb(file),
      source = (name: string) => {
        const [primitive] = nodes.get(name) ?? [];
        if (!primitive) throw new Error(`Oracle statue without ${name}`);
        return this.#source(name, primitive, images, normalMaps);
      };
    for (const [near, far] of PARTS) {
      const mesh = source(near);
      if (far) mesh.addLODLevel(ORACLE_STATUE_FAR, source(far));
      this.#sources.set(near, mesh);
    }
  }
  #texture(image: Blob): Texture {
    const url = URL.createObjectURL(image);
    this.#urls.push(url);
    return new Texture(url, this.scene, { invertY: false });
  }
  #source(
    name: string,
    { material: of, positions, normals, colors, uvs, indices }: GlbPrimitive,
    images: Map<string, Blob>,
    normalMaps: Map<string, Blob>,
  ): Mesh {
    let material = this.#materials.get(of);
    if (!material) {
      material = new StandardMaterial(`statue-${of}`, this.scene);
      material.specularColor = Color3.Black();
      // The model says so: the cloth is a single sheet in places.
      material.backFaceCulling = false;
      const image = images.get(of),
        relief = normalMaps.get(of);
      material.diffuseColor = Color3.White().scale(ORACLE_STATUE_BRIGHTNESS[image ? 'stone' : 'plinth']);
      if (image) material.diffuseTexture = this.#texture(image);
      if (relief) {
        material.bumpTexture = this.#texture(relief);
        // glTF's green points up; X is mirrored with the model. As Babylon's own loader does.
        material.invertNormalMapX = true;
      }
      this.#materials.set(of, material);
    }
    const mesh = new Mesh(name, this.scene),
      data = new VertexData();
    Object.assign(data, { positions, normals, colors, indices, ...(uvs.length ? { uvs } : {}) });
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isVisible = false;
    mesh.isPickable = false;
    return mesh;
  }

  /** A statue at the origin, looking along +x, turned from there towards +y; after `load`. With `paint`, its
   * materials are replaced (ghost of a tool, refusal) and it keeps the near model. */
  create(quarterTurns: number, paint?: (material: Material | null) => Material | null): OracleStatue {
    const root = new TransformNode('oracle-statue', this.scene),
      parts = PARTS.map(([name]) => {
        const source = this.#sources.get(name);
        if (!source) throw new Error('Oracle statue not loaded');
        let part: AbstractMesh;
        if (paint) {
          part = source.clone(name, root);
          part.isVisible = true;
          part.material = paint(source.material);
        } else {
          part = source.createInstance(name);
          part.parent = root;
        }
        part.isPickable = false;
        return part;
      });
    // The model looks along +z.
    root.rotation.y = ((1 - quarterTurns) * Math.PI) / 2;
    return { root, cat: parts[1]! };
  }

  /** Takes the statues still standing with it. */
  dispose(): void {
    this.#disposed = true;
    for (const source of this.#sources.values()) {
      for (const level of source.getLODLevels()) level.mesh?.dispose();
      source.dispose();
    }
    this.#sources.clear();
    for (const material of this.#materials.values()) material.dispose(false, true);
    for (const url of this.#urls) URL.revokeObjectURL(url);
  }
}

interface Gltf {
  nodes: Array<{ name?: string; mesh?: number }>;
  meshes: Array<{ primitives: Array<{ attributes: Record<string, number>; indices: number; material: number }> }>;
  materials: Array<{
    name?: string;
    pbrMetallicRoughness?: { baseColorFactor?: number[]; baseColorTexture?: { index: number } };
    normalTexture?: { index: number };
  }>;
  textures?: Array<{ source?: number; extensions?: { EXT_texture_webp?: { source: number } } }>;
  images?: Array<{ bufferView: number; mimeType: string }>;
  accessors: Array<{ bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }>;
  bufferViews: Array<{ byteOffset?: number; byteLength: number; byteStride?: number }>;
}
export interface GlbPrimitive {
  material: string;
  positions: number[];
  normals: number[];
  /** Red, green, blue and an opaque alpha, as displayed. */
  colors: number[];
  uvs: number[];
  indices: number[];
}
const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
/** glTF colours are linear; the village's materials work on displayed ones. */
const displayed = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

/** Enough of glTF for the models of `blender-elements` (nodes at the identity, vertex colours),
 * without the general loader: the primitives of each node, in the scene's frame (X mirrored), and
 * the image and the normal map of each material that has one. */
export function readGlb(file: ArrayBuffer): {
  nodes: Map<string, GlbPrimitive[]>;
  images: Map<string, Blob>;
  normalMaps: Map<string, Blob>;
} {
  const view = new DataView(file);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB file');
  const length = view.getUint32(12, true),
    gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, length))) as Gltf,
    binary = 20 + length + 8;
  // Normalized integers (KHR_mesh_quantization): positions within a metre, normals, colours.
  const read = (index: number): { values: number[]; size: number } => {
    const accessor = gltf.accessors[index]!,
      buffer = gltf.bufferViews[accessor.bufferView]!,
      size = SIZES[accessor.type]!,
      [bytes, get] = {
        5120: [1, (at: number) => view.getInt8(at)],
        5121: [1, (at: number) => view.getUint8(at)],
        5122: [2, (at: number) => view.getInt16(at, true)],
        5123: [2, (at: number) => view.getUint16(at, true)],
        5125: [4, (at: number) => view.getUint32(at, true)],
        5126: [4, (at: number) => view.getFloat32(at, true)],
      }[accessor.componentType] as [number, (at: number) => number],
      scale =
        accessor.type === 'SCALAR'
          ? 1
          : ({ 5120: 1 / 127, 5121: 1 / 255, 5122: 1 / 32767, 5123: 1 / 65535 }[accessor.componentType] ?? 1),
      stride = buffer.byteStride ?? size * bytes,
      from = binary + (buffer.byteOffset ?? 0) + (accessor.byteOffset ?? 0),
      values: number[] = [];
    for (let i = 0; i < accessor.count; i++)
      for (let k = 0; k < size; k++) values.push(get(from + i * stride + k * bytes) * scale);
    return { values, size };
  };
  const nodes = new Map<string, GlbPrimitive[]>();
  for (const [index, node] of gltf.nodes.entries()) {
    if (node.mesh === undefined) continue;
    nodes.set(
      node.name ?? String(index),
      gltf.meshes[node.mesh]!.primitives.map((primitive) => {
        const painted = primitive.attributes.COLOR_0,
          // A model without vertex colours has those of its material alone.
          { values: colour, size } =
            painted === undefined
              ? {
                  values: new Array<number>(gltf.accessors[primitive.attributes.POSITION!]!.count * 3).fill(1),
                  size: 3,
                }
              : read(painted),
          material = gltf.materials[primitive.material]!,
          tint = material.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1],
          mirrored = (values: number[]) => values.map((value, i) => (i % 3 ? value : -value)),
          colors: number[] = [];
        for (let at = 0; at < colour.length; at += size) {
          for (let k = 0; k < 3; k++) colors.push(displayed(Math.min(1, colour[at + k]! * tint[k]!)));
          colors.push(1);
        }
        return {
          material: material.name ?? '',
          positions: mirrored(read(primitive.attributes.POSITION!).values),
          normals: mirrored(read(primitive.attributes.NORMAL!).values),
          colors,
          uvs: primitive.attributes.TEXCOORD_0 === undefined ? [] : read(primitive.attributes.TEXCOORD_0).values,
          indices: read(primitive.indices).values,
        };
      }),
    );
  }
  const images = new Map<string, Blob>(),
    normalMaps = new Map<string, Blob>();
  const keep = (into: Map<string, Blob>, name = '', texture?: { index: number }) => {
    if (!texture) return;
    const { source, extensions } = gltf.textures![texture.index]!,
      image = gltf.images![(extensions?.EXT_texture_webp?.source ?? source)!]!,
      buffer = gltf.bufferViews[image.bufferView]!;
    into.set(
      name,
      new Blob([new Uint8Array(file, binary + (buffer.byteOffset ?? 0), buffer.byteLength)], { type: image.mimeType }),
    );
  };
  for (const { name, pbrMetallicRoughness, normalTexture } of gltf.materials) {
    keep(images, name, pbrMetallicRoughness?.baseColorTexture);
    keep(normalMaps, name, normalTexture);
  }
  return { nodes, images, normalMaps };
}

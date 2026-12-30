import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';

/** What lies under `x * a + y * b + z * c <= d`, in the frame of the mesh. */
export type HalfSpace = readonly [a: number, b: number, c: number, d: number];

/**
 * Removes from a mesh all that lies within every half-space: a clean opening, cut through its triangles.
 * The list of its pieces, kept for the construction compiler, loses those that are gone.
 */
export function cutOpening(mesh: Mesh, opening: readonly HalfSpace[]): void {
  const data = VertexData.ExtractFromMesh(mesh, true, true),
    layers = (['positions', 'normals', 'uvs', 'colors'] as const).flatMap((kind) => {
      const values = data[kind];
      return values ? [{ kind, values, size: { positions: 3, normals: 3, uvs: 2, colors: 4 }[kind] }] : [];
    }),
    out = layers.map(() => [] as number[]),
    indices: number[] = [],
    // Neighbouring triangles keep sharing their vertices.
    seen = new Map<string, number>();
  // A vertex is its attributes end to end; its position comes first.
  type Vertex = readonly number[];
  const read = (i: number): Vertex =>
    layers.flatMap(({ values, size }) => Array.from({ length: size }, (_, k) => values[i * size + k]!));
  const emit = (polygon: readonly Vertex[]) => {
    const corners = polygon.map((vertex) => {
      const key = vertex.map((value) => Math.round(value * 1e5)).join(),
        known = seen.get(key);
      if (known !== undefined) return known;
      const index = out[0]!.length / 3;
      seen.set(key, index);
      let at = 0;
      layers.forEach(({ size }, layer) => {
        out[layer]!.push(...vertex.slice(at, at + size));
        at += size;
      });
      return index;
    });
    for (let i = 1; i < polygon.length - 1; i++) indices.push(corners[0]!, corners[i]!, corners[i + 1]!);
  };
  const split = (polygon: readonly Vertex[], [a, b, c, d]: HalfSpace) => {
    const inside: Vertex[] = [],
      outside: Vertex[] = [],
      over = (p: Vertex) => a * p[0]! + b * p[1]! + c * p[2]! - d;
    polygon.forEach((p, i) => {
      const q = polygon[(i + 1) % polygon.length]!,
        dp = over(p),
        dq = over(q);
      (dp <= 0 ? inside : outside).push(p);
      if (dp <= 0 !== dq <= 0) {
        const t = dp / (dp - dq),
          cut = p.map((value, k) => value + (q[k]! - value) * t);
        inside.push(cut);
        outside.push(cut);
      }
    });
    return { inside, outside };
  };
  const source = data.indices!,
    recorded = mesh.metadata?.buildingPieces as Array<{ name: string; count: number }> | undefined,
    pieces: Array<{ name: string; count: number }> = [];
  // The triangles of a merged mesh come piece by piece, like its vertices.
  let piece = -1,
    end = 0,
    start = 0;
  const close = () => {
    const count = out[0]!.length / 3 - start;
    if (piece >= 0 && count) pieces.push({ name: recorded![piece]!.name, count });
    start += count;
    seen.clear();
  };
  for (let i = 0; i < source.length; i += 3) {
    while (recorded && source[i]! >= end) {
      close();
      end += recorded[++piece]!.count;
    }
    const triangle = [read(source[i]!), read(source[i + 1]!), read(source[i + 2]!)],
      kept: Vertex[][] = [];
    let rest: Vertex[] = triangle;
    for (const space of opening) {
      const { inside, outside } = split(rest, space);
      if (outside.length > 2) kept.push(outside);
      rest = inside;
      if (rest.length < 3) break;
    }
    // Untouched triangles stay whole.
    if (rest.length < 3) emit(triangle);
    else kept.forEach(emit);
  }
  if (recorded) {
    close();
    mesh.metadata = { ...mesh.metadata, buildingPieces: pieces };
  }
  const cut = new VertexData();
  layers.forEach(({ kind }, layer) => (cut[kind] = out[layer]!));
  cut.indices = indices;
  cut.applyToMesh(mesh);
}

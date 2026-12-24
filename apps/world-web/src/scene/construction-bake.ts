/**
 * Offline construction compiler: the finished model of a house, its plan and
 * the `<code>-<level>-chantier` asset. Never imported by the player application.
 * docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §5, lot A.
 */
import '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Material } from '@babylonjs/core/Materials/material';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TimberThatch } from './timber-thatch';
import { BuildingGeometry } from './building-geometry';
import { assetBase64, factoryPlan } from './building-bake';
import {
  CONSTRUCTION_VERSION,
  encodeTrack,
  NEVER,
  type BuilderTrack,
  type ConstructionMeshData,
  type ConstructionSiteData,
  type PieceTiming,
} from './construction-format';
import { category, planConstruction, type Box, type Piece } from './construction-plan';
import { planSawmill } from './construction-sawmill';
import { planStonemason } from './construction-stonemason';
import { planTownHall } from './construction-town-hall';
import { supportOf } from './construction-support';
import { isTransplanted, planUniversity } from './construction-university';
import { buildSawmill } from './sawmill-factory';
import { buildStonemason } from './stonemason-factory';
import { buildTownHallMarket } from './town-hall-market-factory';
import { buildUniversity } from './university-factory';

export type ConstructionCode =
  | 'dwelling'
  | 'dwelling-logs'
  | 'dwelling-beams'
  | 'sawmill'
  | 'town-hall'
  | 'stonemason'
  | 'university';
/** Level 3: the sawmill and the university. */
export type ConstructionLevel = 1 | 2 | 3;
/** Nominal duration of the works of each level. */
const CONSTRUCTION_SECONDS: Record<ConstructionLevel, number> = { 1: 60, 2: 120, 3: 240 },
  /** The town hall only has works at level 2: a village starts with its level 1. */
  TOWN_HALL_SECONDS = 600,
  UNIVERSITY_SECONDS: Record<ConstructionLevel, number> = { 1: 600, 2: 1200, 3: 2400 };
/** Samples kept of the university's tracks: six builders for up to forty minutes. */
const UNIVERSITY_SAMPLES = 2;
/** These are assemblies of placed meshes. */
const ASSEMBLED: readonly ConstructionCode[] = ['town-hall', 'stonemason', 'university'];
/** The pallet shares the stones' mesh and material: tinted back to oak. */
const PALLET_TINT = [0.64, 0.5, 0.34, 1];
const WHITE = [1, 1, 1, 1];

/** A piece of a factory mesh: its vertices, and what the plan needs to know. */
interface ModelPiece extends Piece {
  mesh: Mesh;
  first: number;
  count: number;
  /** Same piece in two models: same name, shape and place, to 5 mm. */
  key: string;
}

/** The factory's merged meshes are untransformed: vertices are in the building's frame. */
function piecesOf(root: Mesh, stone: Material): ModelPiece[] {
  return (root.getChildMeshes(false) as Mesh[]).flatMap((mesh) => {
    const positions = mesh.getVerticesData('position')!;
    let next = 0;
    return (mesh.metadata.buildingPieces as Array<{ name: string; count: number }>).map(({ name, count }) => {
      const first = next;
      next += count;
      const low = [Infinity, Infinity, Infinity],
        high = [-Infinity, -Infinity, -Infinity];
      for (let vertex = first; vertex < next; vertex++)
        for (let axis = 0; axis < 3; axis++) {
          const value = positions[vertex * 3 + axis]!;
          low[axis] = Math.min(low[axis]!, value);
          high[axis] = Math.max(high[axis]!, value);
        }
      const centre = low.map((value, axis) => (value + high[axis]!) / 2),
        half = low.map((value, axis) => (high[axis]! - value) / 2);
      return {
        mesh,
        first,
        count,
        // The trodden earth of a sawmill stays from one level to the next: only its edge changes.
        key:
          name === 'sawmill-yard'
            ? name
            : [name, count, ...[...centre, ...half].map((value) => Math.round(value * 200))].join('|'),
        name,
        category: category(name),
        stone: mesh.material === stone,
        x: centre[0]!,
        y: centre[1]!,
        z: centre[2]!,
        hx: half[0]!,
        hy: half[1]!,
        hz: half[2]!,
        low: low[1]!,
        birth: -NEVER,
        death: NEVER,
        from: [0, 0.6, 0, 0],
        slow: 1,
        cut: 1,
      };
    });
  });
}

/**
 * A town hall's market and a stonemason's workshop are assemblies of placed meshes: the same
 * vertices as one merged mesh a material, in the building's frame. What is transparent stays apart:
 * the glass is left to the finished hall, the tag to its rebel.
 */
function flattened(source: Mesh, name: string): Mesh {
  const root = new Mesh(name, source.getScene()),
    batches = new Map<string, { material: StandardMaterial; parts: VertexData[]; pieces: object[] }>();
  for (const mesh of source.getChildMeshes(false) as Mesh[]) {
    const material = mesh.material as StandardMaterial | null,
      count = mesh.getTotalVertices();
    if (!count || !material || material.alpha < 1) continue;
    const data = VertexData.ExtractFromMesh(mesh, true, true);
    data.uvs ??= new Array(count * 2).fill(0);
    data.colors ??= new Array(count * 4).fill(1);
    const look = `${material.diffuseTexture?.uniqueId} ${material.diffuseColor.toHexString()}`,
      batch = batches.get(look) ?? { material, parts: [], pieces: [] };
    batch.parts.push(data.transform(mesh.computeWorldMatrix(true)));
    batch.pieces.push(...(mesh.metadata?.buildingPieces ?? [{ name: mesh.name, count }]));
    batches.set(look, batch);
  }
  for (const { material, parts, pieces } of batches.values()) {
    const mesh = new Mesh(`${name}-${material.name}`, source.getScene());
    parts[0]!.merge(parts.slice(1), true).applyToMesh(mesh);
    mesh.parent = root;
    mesh.material = material;
    mesh.receiveShadows = true;
    mesh.metadata = { buildingPieces: pieces };
  }
  // Still in the scene: disposing of it would take its materials away.
  source.setEnabled(false);
  return root;
}

/** The vertices and triangles of some pieces of one merged mesh, in that order. */
function excerpt(mesh: Mesh, pieces: readonly ModelPiece[]) {
  const source = VertexData.ExtractFromMesh(mesh, false, true),
    moved = new Map<number, number>();
  for (const piece of pieces)
    for (let vertex = piece.first; vertex < piece.first + piece.count; vertex++) moved.set(vertex, moved.size);
  const take = (values: ArrayLike<number> | null | undefined, size: number) => {
    if (!values) return null;
    const out: number[] = [];
    for (const vertex of moved.keys()) for (let i = 0; i < size; i++) out.push(values[vertex * size + i]!);
    return out;
  };
  const indices: number[] = [];
  for (let i = 0; i < source.indices!.length; i += 3)
    if (moved.has(source.indices![i]!))
      for (let corner = 0; corner < 3; corner++) indices.push(moved.get(source.indices![i + corner]!)!);
  const data = new VertexData();
  data.positions = take(source.positions, 3);
  data.normals = take(source.normals, 3);
  data.uvs = take(source.uvs, 2);
  data.colors = take(source.colors, 4);
  data.indices = indices;
  return data;
}

const millimetre = (value: number) => Math.round(value * 1000) / 1000;
/** `PIECE_STRIDE` numbers, in the order of `ConstructionMeshData.pieces`. */
const timing = ({ count, birth, death, from, slow, cut }: PieceTiming) => [
  count,
  ...[birth, death, ...from, slow, cut].map(millimetre),
];
const constructionData = (role: ConstructionMeshData['role'], pieces: readonly PieceTiming[]) => ({
  construction: { role, pieces: pieces.flatMap(timing) } satisfies ConstructionMeshData,
});

/** One mesh of boxes, one piece each. */
function boxMesh(
  root: Mesh,
  role: ConstructionMeshData['role'],
  material: Material,
  boxes: readonly Box[],
  tint?: (box: Box) => number[],
) {
  const parts = boxes.map((box) => {
    const part = BuildingGeometry.box(box.name, { width: box.sx, height: box.sy, depth: box.sz });
    part.position.set(box.x, box.y, box.z);
    if (tint) part.setVerticesData('color', Array.from({ length: part.getTotalVertices() }, () => tint(box)).flat());
    return part;
  });
  const counts = parts.map((part) => part.getTotalVertices());
  const mesh = new Mesh(`${root.name}-${role}`, root.getScene());
  BuildingGeometry.merge(parts).applyToMesh(mesh);
  mesh.parent = root;
  mesh.material = material;
  mesh.receiveShadows = true;
  mesh.metadata = constructionData(
    role,
    boxes.map((box, i) => ({ ...box, count: counts[i]!, slow: 1 })),
  );
  return mesh;
}

/** The asset's hierarchy, in the kit's scene, and the piece names behind each mesh. */
export function buildConstruction(kit: TimberThatch, code: ConstructionCode, level: ConstructionLevel) {
  kit.lod = 0;
  kit.recordPieces = true;
  const model = (name: string, of: number) => {
    const root = new Mesh(name, kit.scene);
    if (code === 'sawmill') buildSawmill(root, kit, of);
    else if (code === 'town-hall' && of === 2) buildTownHallMarket(root, kit, 'finished', null, false, 'shell');
    else if (code === 'stonemason') buildStonemason(root, kit, 'finished', false);
    else if (code === 'university')
      buildUniversity(root, kit, of, 'finished', of - 1, { mathematics: false, astronomy: false });
    else kit.build(root, factoryPlan(code, of, 'finished'));
    return ASSEMBLED.includes(code) ? flattened(root, name) : root;
  };
  const root = model('construction-asset', level),
    finished = piecesOf(root, kit.stone);
  let added = finished,
    removed: ModelPiece[] = [];
  const previous = level > 1 ? model('construction-previous', level - 1) : null;
  if (previous) {
    const before = piecesOf(previous, kit.stone),
      after = new Set(finished.map((piece) => piece.key)),
      had = new Set(before.map((piece) => piece.key)),
      kept = before.filter((piece) => after.has(piece.key) && !isTransplanted(level, piece)),
      // What nothing would carry any more comes down with the rest, then goes back up.
      loose = new Set(code === 'university' ? supportOf(kept)(() => true).map((piece) => piece.key) : []),
      moved = (piece: ModelPiece) => code === 'university' && (isTransplanted(level, piece) || loose.has(piece.key));
    added = finished.filter((piece) => !had.has(piece.key) || moved(piece));
    removed = before.filter((piece) => !after.has(piece.key) || moved(piece));
  }
  const seconds =
    code === 'town-hall'
      ? TOWN_HALL_SECONDS
      : (code === 'university' ? UNIVERSITY_SECONDS : CONSTRUCTION_SECONDS)[level];
  const stonemason = code === 'stonemason' ? planStonemason({ added, seconds }) : null,
    university = code === 'university' ? planUniversity({ level, added, removed, seconds }) : null,
    plan =
      stonemason ??
      university ??
      (code === 'town-hall'
        ? planTownHall({ added, removed, seconds })
        : code === 'sawmill'
          ? planSawmill({ level, added, removed, seconds })
          : planConstruction({ model: finished, added: new Set(added), removed, seconds }));

  const names = new Map<Mesh, string[]>();
  // The finished model, then what is taken down of the previous one, material by material.
  const unplaced = new Set(removed);
  for (const mesh of root.getChildMeshes(false) as Mesh[]) {
    const own = finished.filter((piece) => piece.mesh === mesh),
      // By name: a sawmill owns one of its materials.
      gone = removed.filter((piece) => piece.mesh.material!.name === mesh.material!.name);
    if (gone.length) {
      const data = VertexData.ExtractFromMesh(mesh, false, true);
      data.merge(
        [...new Set(gone.map((piece) => piece.mesh))].map((source) =>
          excerpt(
            source,
            gone.filter((piece) => piece.mesh === source),
          ),
        ),
        true,
      );
      data.applyToMesh(mesh);
      for (const piece of gone) unplaced.delete(piece);
    }
    const pieces = [...own, ...gone];
    mesh.metadata = constructionData('building', pieces);
    names.set(
      mesh,
      pieces.map((piece) => piece.name),
    );
  }
  if (unplaced.size) throw new Error('Removed pieces have no finished mesh of their material');
  previous?.dispose(false, false);

  const boxes = (
    role: ConstructionMeshData['role'],
    material: Material,
    list: Box[],
    tint?: (box: Box) => number[],
  ) => {
    if (list.length)
      names.set(
        boxMesh(root, role, material, list, tint),
        list.map((box) => box.name),
      );
  };
  boxes('scaffold', kit.wood, plan.scaffold);
  boxes('stone-stock', kit.stone, plan.stoneStock, (box) => (box.name === 'pallet' ? PALLET_TINT : WHITE));
  boxes('wood-stock', kit.wood, plan.woodStock);
  if (stonemason) {
    const tag = kit.scene.getMeshByName('stonemason-perlin-tag') as Mesh,
      { paint } = stonemason;
    tag.parent = root;
    tag.metadata = {
      construction: {
        role: 'paint',
        pieces: timing({
          count: tag.getTotalVertices(),
          birth: paint.black,
          death: NEVER,
          from: [0, 0, 0, 0],
          slow: 1,
          cut: 1,
        }),
        paint: {
          black: millimetre(paint.black),
          blackSeconds: paint.blackSeconds,
          colours: millimetre(paint.colours),
          coloursSeconds: paint.coloursSeconds,
        },
      } satisfies ConstructionMeshData,
    };
    names.set(tag, [tag.name]);
  }

  const { apron } = plan,
    track = (of: BuilderTrack) => encodeTrack(of, university ? UNIVERSITY_SAMPLES : 1);
  const site: ConstructionSiteData = {
    version: CONSTRUCTION_VERSION,
    seconds,
    apron: {
      x0: millimetre(apron.x0),
      x1: millimetre(apron.x1),
      z0: millimetre(apron.z0),
      z1: millimetre(apron.z1),
    },
    gates: plan.gates.map(({ x, z }) => ({ x: millimetre(x), z: millimetre(z) })),
    phases: plan.phases.map(({ label, at }) => ({ label, at: millimetre(at) })),
    woodFrom: millimetre(plan.woodFrom),
    builders: [track(plan.tracks[0]), track(plan.tracks[1])],
    ...(university && {
      crews: university.crews.map(track),
      yard: university.yard,
      rest: millimetre(university.rest),
    }),
    ...(stonemason && { rebel: encodeTrack(stonemason.rebel), rest: millimetre(stonemason.rest) }),
  };
  root.metadata = { constructionSite: site };
  return { root, names };
}

/** Compiler script entry point: the asset file, in base64. */
export function bakeConstruction(code: ConstructionCode, level: ConstructionLevel) {
  const canvas = document.createElement('canvas'),
    engine = new Engine(canvas),
    scene = new Scene(engine);
  try {
    return assetBase64(buildConstruction(new TimberThatch(scene), code, level).root);
  } finally {
    scene.dispose();
    engine.dispose();
  }
}

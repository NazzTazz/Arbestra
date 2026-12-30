import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { BuildingGeometry } from './building-geometry';
import { compactTimberBeamGeometry, stoneBlockGeometry, type TimberThatch } from './timber-thatch';

/** What each level is, for the workshop page. */
export const SAWMILL_LEVELS = ['fosse à ciel ouvert', 'halle en bois clair', 'moulin à vent'] as const;

type Point = readonly [number, number, number];
type Tint = readonly [number, number, number];
/** Factors on the kit's materials: one oak texture serves bark, slabs and fresh cuts. */
const OAK: Tint = [1, 1, 1],
  DARK: Tint = [0.66, 0.6, 0.56],
  BARK: Tint = [0.55, 0.49, 0.48],
  CUT: Tint = [1.26, 1.28, 1.24],
  SLAB: Tint = [0.62, 0.56, 0.52],
  PALE: Tint = [1.24, 1.26, 1.24],
  SHADE: Tint = [0.16, 0.14, 0.13];
/** Colours of the untextured pieces, which share one white material. */
const EARTH: Tint = [0.57, 0.5, 0.416],
  SAWDUST: Tint = [0.86, 0.72, 0.42],
  ROPE: Tint = [0.76, 0.64, 0.4],
  LINEN: Tint = [0.95, 0.89, 0.74],
  STEEL: Tint = [0.57, 0.575, 0.575];
/** The sails are one mesh, which turns: their timber cannot wear the oak texture. */
const SAIL_TIMBER: Tint = [0.5, 0.36, 0.23];
/** Middle of the windmill's sails, which face -z. */
export const SAIL_HUB: Point = [0, 2.5, -0.48];
const COURSE = 0.14,
  JOINT = 0.004;
/** From a rafter's axis to the underside of the boards, along the slope's normal (kit's own layers). */
const ROOF_LAYER = 0.153 / 2 + 0.07;
/** Distant models drop what falls under a pixel: ropes and saw cuts first, then laths and blades. */
const THINNEST = [0, 0.022, 0.05] as const;

const v = (p: Point) => new Vector3(p[0], p[1], p[2]);
/** Repeatable irregularity in [-1, 1]. */
const jitter = (seed: number) => {
  const n = Math.sin(seed * 127.1 + 11.7) * 43758.5453;
  return (n - Math.floor(n)) * 2 - 1;
};

/** Collects a building's pieces, then merges them by material. */
class Carpentry {
  private readonly batches = new Map<StandardMaterial, BuildingGeometry[]>();
  private readonly sails: BuildingGeometry[] = [];
  private readonly plain: StandardMaterial;
  constructor(
    readonly root: Mesh,
    readonly kit: TimberThatch,
  ) {
    this.plain = new StandardMaterial('sawmill-plain', kit.scene);
    this.plain.specularColor = Color3.Black();
    root.onDisposeObservable.addOnce(() => this.plain.dispose());
  }

  add(piece: BuildingGeometry, tint: Tint, material = this.plain) {
    piece.data.colors = Array.from({ length: piece.getTotalVertices() }, () => [...tint, 1]).flat();
    const batch = this.batches.get(material) ?? [];
    batch.push(piece);
    this.batches.set(material, batch);
  }

  /** What the wind turns. */
  sail(piece: BuildingGeometry, tint: Tint) {
    piece.data.colors = Array.from({ length: piece.getTotalVertices() }, () => [...tint, 1]).flat();
    this.sails.push(piece);
  }

  /** Squared timber from a to b, `across` wide and `upright` deep whatever its slope. */
  beam(name: string, a: Point, b: Point, across: number, upright = across, tint = OAK, material = this.kit.wood) {
    if (Math.max(across, upright) <= THINNEST[this.kit.lod]) return;
    const from = v(a),
      to = v(b),
      axis = to.subtract(from),
      length = axis.length();
    axis.normalize();
    const reference = Math.abs(axis.y) > 0.99 ? Vector3.Forward() : Vector3.Up(),
      up = reference.subtract(axis.scale(Vector3.Dot(reference, axis))).normalize();
    const piece = this.kit.lod
      ? BuildingGeometry.box(name, { height: length, width: across, depth: upright })
      : new BuildingGeometry(name, compactTimberBeamGeometry(length, across, upright));
    // The last quarter of the oak texture shows growth rings, for cut ends only.
    if (this.kit.lod) piece.data.uvs = Array.from(piece.data.uvs!, (uv, i) => (i % 2 ? uv : 0.02 + uv * 0.68));
    piece.position = Vector3.Center(from, to);
    piece.rotationQuaternion = turned(Vector3.Cross(axis, up), axis, up);
    if (name.startsWith('sawmill-sail-')) this.sail(piece, tint);
    else this.add(piece, tint, material);
  }

  /** Round timber: bark on the side, fresh cut at both ends. */
  log(name: string, a: Point, b: Point, radius: number, tint = BARK) {
    const from = v(a),
      to = v(b),
      length = Vector3.Distance(from, to);
    const piece = BuildingGeometry.cylinder(name, {
      height: length,
      diameterBottom: radius * 2,
      diameterTop: radius * 1.88,
      tessellation: [9, 6, 5][this.kit.lod]!,
    });
    const { positions, normals, uvs } = piece.data as { positions: number[]; normals: number[]; uvs: number[] };
    this.add(piece, tint, this.kit.wood);
    const colours = piece.data.colors as number[];
    for (let i = 0; i < positions.length / 3; i++) {
      if (Math.abs(normals[i * 3 + 1]!) < 0.9) {
        uvs[i * 2] = 0.02 + uvs[i * 2]! * 0.66;
        continue;
      }
      // The oak texture keeps a square of growth rings for cut ends.
      uvs[i * 2] = 0.875 + (positions[i * 3]! / radius) * 0.1;
      uvs[i * 2 + 1] = 0.5 + (positions[i * 3 + 2]! / radius) * 0.05;
      for (let c = 0; c < 3; c++) colours[i * 4 + c] = CUT[c]!;
    }
    piece.position = Vector3.Center(from, to);
    piece.rotationQuaternion = new Quaternion();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), to.subtract(from).normalize(), piece.rotationQuaternion);
  }

  stone(name: string, centre: Point, width: number, height: number, depth: number, seed = 0) {
    const piece = new BuildingGeometry(name, stoneBlockGeometry(height, width, depth)),
      shade = 0.96 + jitter(seed) * 0.03;
    piece.position = v(centre);
    this.add(piece, [shade, shade, shade], this.kit.stone);
  }

  /** Staggered courses along x or z; one block a course on distant models, with no joint left open between two. */
  wall(
    name: string,
    axis: 'x' | 'z',
    fixed: number,
    [lo, hi]: readonly [number, number],
    rows: number,
    thickness: number,
  ) {
    for (let row = 0; row < rows; row++) {
      const y = (row + 0.5) * COURSE;
      let start = lo;
      while (start < hi - 0.02) {
        const end = this.kit.lod ? hi : Math.min(hi, start + (start === lo && row % 2 ? 0.14 : 0.28)),
          middle = (start + end) / 2,
          joint = this.kit.lod ? 0 : JOINT,
          length = end - start - joint,
          seed = row * 17 + middle * 31,
          deep = thickness + jitter(seed) * 0.004;
        if (length > 0.026) {
          if (axis === 'x') this.stone(name, [middle, y, fixed], length, COURSE - joint, deep, seed);
          else this.stone(name, [fixed, y, middle], deep, COURSE - joint, length, seed);
        }
        start = end;
      }
    }
  }

  /** Staggered boards on a plane: `top` is the middle of its upper edge, `width` its extent at a distance down. */
  boards(
    name: string,
    top: Vector3,
    towards: Vector3,
    side: Vector3,
    length: number,
    width: (distance: number) => readonly [number, number],
    tint = OAK,
  ) {
    const down = towards.normalizeToNew(),
      along = side.normalizeToNew(),
      normal = Vector3.Cross(along, down),
      thickness = 0.038,
      rows = Math.ceil(length / 0.42),
      step = length / rows,
      breadth = [0.245, 0.49, Infinity][this.kit.lod]!,
      rotation = turned(down, normal, along);
    for (let row = 0; row < rows; row++) {
      const middle = (row + 0.5) * step,
        [lo, hi] = width(middle),
        first = lo - (row % 2 && breadth < 1 ? breadth / 2 : 0);
      for (let from = first, column = 0; from < hi - 0.02; from += breadth, column++) {
        const a = Math.max(lo, from),
          b = Math.min(hi, from + breadth);
        if (b - a < 0.02) continue;
        const board = BuildingGeometry.box(name, { width: step - 0.003, height: thickness, depth: b - a - 0.006 });
        board.position = top
          .add(down.scale(middle))
          .add(along.scale((a + b) / 2))
          .add(normal.scale(thickness / 2));
        board.rotationQuaternion = rotation.clone();
        const shade = 1 + jitter(row * 13 + column * 7 + lo) * 0.05;
        this.add(board, [tint[0] * shade, tint[1] * shade, tint[2] * shade], this.kit.boards);
      }
    }
  }

  /** King-post trusses, purlins and boards; the ridge runs along z. */
  gable(options: {
    centre: number;
    half: number;
    eave: number;
    slope: number;
    from: number;
    to: number;
    overhang: number;
    ends?: number;
    trusses: readonly number[];
    tint?: Tint;
  }) {
    const { centre, half, eave, from, to, overhang, ends = 0.16, tint = OAK } = options,
      angle = (options.slope * Math.PI) / 180,
      ridge = eave + half * Math.tan(angle),
      // The boards lie above the rafters: they start higher up to meet at the ridge.
      closing = (ROOF_LAYER + 0.038) * Math.tan(angle),
      reach = (half + overhang) / Math.cos(angle) + closing;
    for (const z of options.trusses) {
      this.beam('hall-tie', [centre - half - 0.06, eave, z], [centre + half + 0.06, eave, z], 0.11, 0.13);
      for (const side of [-1, 1]) {
        this.beam('hall-rafter', [centre + side * (half + 0.04), eave, z], [centre, ridge, z], 0.1, 0.12);
        const x = half * 0.48;
        this.beam(
          'hall-strut',
          [centre, eave + 0.09, z],
          [centre + side * x, ridge - x * Math.tan(angle) - 0.05, z],
          0.07,
        );
      }
      this.beam('hall-king-post', [centre, eave, z], [centre, ridge, z], 0.1);
    }
    for (const side of [-1, 1]) {
      const down = new Vector3(side * Math.cos(angle), -Math.sin(angle), 0),
        normal = new Vector3(side * Math.sin(angle), Math.cos(angle), 0),
        top = new Vector3(centre, ridge, 0),
        crest = top.add(normal.scale(ROOF_LAYER)).subtract(down.scale(closing)),
        along = new Vector3(0, 0, side),
        extent = (more: number) => (): readonly [number, number] =>
          side > 0 ? [from - ends - more, to + ends + more] : [-to - ends - more, -from + ends + more];
      for (const share of [0.1, 0.52, 0.98]) {
        const p = top.add(down.scale((half / Math.cos(angle)) * share)).add(normal.scale(0.153 / 2 + 0.03));
        this.beam('hall-purlin', [p.x, p.y, from - ends + 0.03], [p.x, p.y, to + ends - 0.03], 0.07);
      }
      this.boards('hall-roof-plank', crest, down, along, reach, extent(0), tint);
      // Two narrow boards cover the seam at the ridge.
      this.boards(
        'hall-board-ridge',
        crest.add(normal.scale(0.038)).subtract(down.scale(0.038 * Math.tan(angle))),
        down,
        along,
        0.17,
        extent(0.01),
        tint,
      );
    }
  }

  /** Single pitch along z, from an upper edge [x, y] down to a lower one at a greater x. */
  shed(
    [from, to]: readonly [number, number],
    high: readonly [number, number],
    low: readonly [number, number],
    tint: Tint,
    rafters: number,
  ) {
    for (let i = 0; i < rafters; i++) {
      const z = from + 0.08 + (i * (to - from - 0.16)) / (rafters - 1);
      this.beam('sawmill-shed-rafter', [high[0], high[1], z], [low[0], low[1], z], 0.08, 0.1);
    }
    const down = new Vector3(low[0] - high[0], low[1] - high[1], 0),
      length = down.length(),
      normal = new Vector3(-down.y, down.x, 0).normalize();
    this.boards(
      'sawmill-shed-roof',
      new Vector3(high[0], high[1], 0).add(normal.scale(0.055)),
      down,
      Vector3.Forward(),
      length,
      () => [from, to],
      tint,
    );
  }

  /** Post on its stone footing. */
  post(x: number, z: number, top: number, size: number) {
    this.stone('sawmill-footing', [x, 0.05, z], 0.2, 0.1, 0.2, x * 7 + z);
    this.beam('sawmill-post', [x, 0.1, z], [x, top, z], size);
  }

  // ---- Yard and workstations ----

  /** Trodden earth, irregular but inside the cell. */
  ground(seed: number) {
    const count = 18,
      data = new VertexData(),
      edge = Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2,
          square = Math.min(1 / Math.abs(Math.cos(angle)), 1 / Math.abs(Math.sin(angle))),
          radius = Math.min(1.19 * square, 1.42) * (0.95 + jitter(seed * 31 + i) * 0.05);
        return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
      });
    data.positions = [0, 0.018, 0, ...edge.flatMap(([x, z]) => [x, 0.018, z])];
    data.indices = edge.flatMap((_, i) => [0, 1 + i, 1 + ((i + 1) % count)]);
    data.normals = Array.from({ length: count + 1 }, () => [0, 1, 0]).flat();
    data.uvs = new Array((count + 1) * 2).fill(0) as number[];
    this.add(new BuildingGeometry('sawmill-yard', data), EARTH);
  }

  sawdust(x: number, z: number, radius: number, depth = radius * 0.7) {
    const heap = BuildingGeometry.cylinder('sawmill-sawdust', {
      height: 0.05,
      diameterBottom: 2,
      diameterTop: 1,
      tessellation: 9,
    });
    const positions = heap.data.positions as number[];
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] = positions[i]! * radius;
      positions[i + 2] = positions[i + 2]! * depth;
    }
    heap.position.set(x, 0.035, z);
    this.add(heap, SAWDUST);
  }

  /** Logs stacked on two bearers; `rows` counts them from the ground up. */
  logPile(x: number, z: number, rows: readonly number[], length: number, radius = 0.1, along: 'x' | 'z' = 'x') {
    const at = (u: number, y: number, w: number): Point => (along === 'x' ? [x + u, y, z + w] : [x + w, y, z + u]),
      half = rows[0]! * radius + 0.02;
    for (const u of [-0.32, 0.32])
      this.beam('sawmill-bearer', at(u * length, 0.045, -half), at(u * length, 0.045, half), 0.07, 0.07, DARK);
    rows.forEach((count, row) => {
      for (let i = 0; i < count; i++) {
        const w = (i - (count - 1) / 2) * 2.02 * radius,
          y = 0.08 + radius + row * radius * 1.74,
          shift = jitter(row * 5 + i + x * 9) * 0.045;
        this.log('sawmill-stock-log', at(shift - length / 2, y, w), at(shift + length / 2, y, w), radius);
      }
    });
  }

  /** Drying stack: spaced boards, crossed by laths at every layer. */
  plankStack(
    x: number,
    z: number,
    layers: number,
    length: number,
    count: number,
    along: 'x' | 'z' = 'x',
    cover = false,
  ) {
    const at = (u: number, y: number, w: number): Point => (along === 'x' ? [x + u, y, z + w] : [x + w, y, z + u]),
      pitch = 0.145,
      half = (count * pitch) / 2;
    let y = 0.035;
    for (const u of [-0.38, 0.38])
      this.beam('sawmill-bearer', at(u * length, y, -half), at(u * length, y, half), 0.07, 0.07, DARK);
    y += 0.035;
    // From afar the gaps between the boards close up.
    if (this.kit.lod === 2) {
      const top = y + layers * 0.05 - 0.02,
        middle = (y + top) / 2;
      this.beam('sawmill-stock-plank', at(-length / 2, middle, 0), at(length / 2, middle, 0), half * 2, top - y, PALE);
      y = top;
      layers = 0;
    }
    for (let layer = 0; layer < layers; layer++) {
      for (let i = 0; i < count; i++) {
        const w = -half + (i + 0.5) * pitch,
          shift = jitter(layer * 11 + i * 3 + z) * 0.03;
        this.beam(
          'sawmill-stock-plank',
          at(shift - length / 2, y + 0.015, w),
          at(shift + length / 2, y + 0.015, w),
          0.125,
          0.03,
          CUT,
        );
      }
      y += 0.03;
      if (layer === layers - 1) break;
      for (const u of [-0.38, 0.38])
        this.beam(
          'sawmill-stock-lath',
          at(u * length, y + 0.01, -half),
          at(u * length, y + 0.01, half),
          0.03,
          0.02,
          DARK,
        );
      y += 0.02;
    }
    if (!cover) return;
    for (const side of [-1, 1])
      this.beam(
        'sawmill-stock-cover',
        at(-length / 2 - 0.05, y + 0.05, (side * half) / 2),
        at(length / 2 + 0.05, y + 0.05, (side * half) / 2),
        half + 0.05,
        0.03,
        SLAB,
      );
  }

  /** Two-man rip saw, upright in the cut of a log lying along z. */
  ripSaw(x: number, z: number, bottom: number, top: number) {
    this.beam('sawmill-blade', [x, bottom, z], [x, top, z], 0.014, 0.13, STEEL, this.plain);
    for (const y of [bottom, top])
      this.beam('sawmill-saw-handle', [x - 0.17, y, z], [x + 0.17, y, z], 0.04, 0.04, DARK);
  }

  /** Upright frame saw: a log enters from the front, boards come out behind the blades. */
  frameSaw(x: number, front: number, blades: number, back: number, height: number) {
    for (const side of [-1, 1]) {
      this.beam('sawmill-saw-guide', [x + side * 0.33, 0.02, blades], [x + side * 0.33, height, blades], 0.09);
      this.beam('sawmill-saw-guide', [x + side * 0.22, 0.3, blades], [x + side * 0.22, height - 0.12, blades], 0.045);
      this.beam('sawmill-rail', [x + side * 0.13, 0.3, front], [x + side * 0.13, 0.3, back], 0.06, 0.07, DARK);
    }
    this.beam('sawmill-saw-head', [x - 0.41, height, blades], [x + 0.41, height, blades], 0.1, 0.11);
    for (const y of [0.28, height - 0.14])
      this.beam('sawmill-saw-frame', [x - 0.25, y, blades], [x + 0.25, y, blades], 0.05, 0.055);
    for (const dx of [-0.075, 0, 0.075])
      this.beam(
        'sawmill-blade',
        [x + dx, 0.3, blades],
        [x + dx, height - 0.15, blades],
        0.012,
        0.05,
        STEEL,
        this.plain,
      );
    for (const share of [0.12, 0.5, 0.88]) {
      const z = front + (back - front) * share;
      this.beam('sawmill-rail-support', [x - 0.2, 0.14, z], [x + 0.2, 0.14, z], 0.08, 0.26, DARK);
    }
    this.log('sawmill-sawn-log', [x, 0.47, front + 0.02], [x, 0.47, blades - 0.03], 0.13);
    for (const dx of [-0.11, -0.037, 0.037, 0.11])
      this.beam(
        'sawmill-sawn-plank',
        [x + dx, 0.47, blades + 0.03],
        [x + dx, 0.47, back - 0.04],
        0.055,
        Math.abs(dx) > 0.1 ? 0.14 : 0.22,
        CUT,
      );
    this.sawdust(x + 0.02, blades, 0.36, 0.24);
  }

  rope(from: Point, to: Point) {
    this.beam('sawmill-rope', from, to, 0.02, 0.02, ROPE, this.plain);
  }

  /** Merges the pieces, one mesh a material, and the sails apart about their hub. */
  finish() {
    // During the works they are pieces like the others: nothing turns before the end.
    if (this.kit.recordPieces) for (const piece of this.sails.splice(0)) this.batches.get(this.plain)!.push(piece);
    for (const [material, pieces] of this.batches) this.merged(material, pieces);
    if (!this.sails.length) return;
    const hub = v(SAIL_HUB);
    for (const piece of this.sails) piece.position.subtractInPlace(hub);
    const sails = this.merged(this.plain, this.sails, 'sawmill-sails');
    sails.position = hub;
    sails.metadata = { buildingAttachment: 'sails' };
  }

  private merged(material: StandardMaterial, pieces: BuildingGeometry[], name = `sawmill-${material.name}`) {
    const mesh = new Mesh(name, this.kit.scene);
    // Listed before merging, which grows the first piece.
    if (this.kit.recordPieces)
      mesh.metadata = { buildingPieces: pieces.map((p) => ({ name: p.name, count: p.getTotalVertices() })) };
    BuildingGeometry.merge(pieces).applyToMesh(mesh);
    mesh.material = material;
    mesh.parent = this.root;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    return mesh;
  }
}

/** Rotation taking a piece's own x, y and z onto three orthogonal directions. */
function turned(x: Vector3, y: Vector3, z: Vector3) {
  return Quaternion.FromRotationMatrix(
    Matrix.FromValues(x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, 0, 0, 0, 1),
  );
}

type Recipe = (c: Carpentry) => void;

const sawPit: Recipe = (c) => {
  c.ground(4);
  // The pit itself: a dark floor within a timber kerb.
  c.beam('sawmill-pit', [0.12, 0.016, -0.62], [0.12, 0.016, 0.72], 0.5, 0.012, SHADE);
  for (const x of [-0.17, 0.41]) c.beam('sawmill-kerb', [x, 0.05, -0.72], [x, 0.05, 0.82], 0.09, 0.1, DARK);
  for (const z of [-0.67, 0.77]) c.beam('sawmill-kerb', [-0.21, 0.05, z], [0.45, 0.05, z], 0.09, 0.1, DARK);
  for (const z of [-0.42, 0.52]) c.log('sawmill-bearer', [-0.3, 0.16, z], [0.54, 0.16, z], 0.06);
  // Three poles and a rope bring the logs over the pit.
  const top: Point = [0.12, 1.62, 0.15];
  for (const [x, z] of [
    [-0.72, -0.42],
    [0.98, -0.32],
    [0.1, 1.12],
  ])
    c.log(
      'sawmill-pole',
      [x!, 0, z!],
      [top[0] + (top[0] - x!) * 0.05, top[1] + 0.08, top[2] + (top[2] - z!) * 0.05],
      0.045,
    );
  c.logPile(-0.72, 0.42, [3, 2], 1.2, 0.095, 'z');
  c.log('sawmill-sawn-log', [0.12, 0.35, -0.8], [0.12, 0.35, 0.9], 0.135);
  c.beam('sawmill-cut', [0.12, 0.478, -0.8], [0.12, 0.478, 0], 0.022, 0.02, SHADE);
  c.ripSaw(0.12, 0, 0.03, 0.98);
  c.beam('sawmill-pulley', [0.07, 1.46, 0.15], [0.17, 1.46, 0.15], 0.13, 0.13, DARK);
  c.rope([0.12, 1.46, 0.15], [0.12, 0.49, 0.15]);
  c.sawdust(0.62, 0.35, 0.18, 0.3);
  c.plankStack(0.82, -0.72, 3, 0.72, 4, 'z', true);
};

const oakHall: Recipe = (c) => {
  c.ground(8);
  const left = -1.04,
    right = 0.22,
    centre = (left + right) / 2,
    half = (right - left) / 2,
    trusses = [-0.32, 0.36, 1.04];
  for (const z of trusses) {
    for (const x of [left, right]) c.post(x, z, 1.36, 0.14);
    c.post(1.08, z, 0.86, 0.12);
  }
  for (const x of [left, right]) c.beam('sawmill-plate', [x, 1.4, -0.44], [x, 1.4, 1.14], 0.12);
  c.beam('sawmill-plate', [1.08, 0.9, -0.44], [1.08, 0.9, 1.14], 0.11);
  // Upright boarding on the closed sides, sawn on the spot: the palest building of the three.
  const boarding = (x: number, z: number, along: 'x' | 'z', top: number, i: number) =>
    c.beam('sawmill-boarding', [x, 0.1, z], [x, top, z], along === 'x' ? 0.135 : 0.03, along === 'x' ? 0.03 : 0.135, [
      CUT[0] * (0.95 + jitter(i) * 0.05),
      CUT[1] * (0.95 + jitter(i) * 0.05),
      CUT[2] * (0.95 + jitter(i) * 0.05),
    ]);
  for (let i = 0; i < 9; i++) {
    boarding(left + 0.07 + i * 0.141, 1.06, 'x', 1.36, i);
    boarding(left - 0.03, -0.18 + i * 0.141, 'z', 1.36, 20 + i);
  }
  c.gable({
    centre,
    half,
    eave: 1.44,
    slope: 36,
    from: -0.32,
    to: 1.04,
    overhang: 0.09,
    trusses,
    tint: PALE,
  });
  // Open lean-to over the drying stacks.
  c.shed([-0.48, 1.2], [right + 0.02, 1.34], [1.2, 0.9], PALE, 4);
  c.plankStack(0.66, 0.02, 5, 0.76, 4, 'z');
  c.plankStack(0.66, 0.78, 7, 0.62, 4, 'z');
  c.frameSaw(centre, -0.8, 0.36, 1.0, 1.14);
  c.logPile(-0.62, -1.0, [2, 1], 1.0);
  c.plankStack(0.72, -0.9, 3, 0.9, 4);
};

const windmill: Recipe = (c) => {
  c.ground(6);
  const z0 = 0.28,
    rows = 6,
    wall = rows * COURSE;
  c.wall('sawmill-wall', 'x', 1.02, [-1.02, 1.02], rows, 0.16);
  for (const x of [-0.94, 0.94]) c.wall('sawmill-wall', 'z', x, [-0.4, 0.94], rows, 0.16);
  c.beam('sawmill-lintel', [-1.04, wall + 0.06, -0.36], [1.04, wall + 0.06, -0.36], 0.14, 0.12);
  c.beam('sawmill-lintel', [-1.04, wall + 0.06, 1.02], [1.04, wall + 0.06, 1.02], 0.14, 0.12);
  for (const x of [-0.94, 0.94]) c.beam('sawmill-plate', [x, wall + 0.06, -0.4], [x, wall + 0.06, 1.06], 0.14, 0.12);
  // Skirt roof on four sides, up to the foot of the tower.
  const foot = 0.56,
    skirtTop = wall + 0.56,
    low = wall + 0.1,
    outer = { x: 1.17, z: 0.91 };
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const run = (dx ? outer.x : outer.z) - foot,
      wide = dx ? outer.z : outer.x,
      down = new Vector3(dx * run, low - skirtTop, dz * run),
      length = down.length(),
      along = Vector3.Cross(down, Vector3.Up()).normalize();
    // The board layer needs its normal upwards.
    const side = Vector3.Cross(along, down).y < 0 ? along.scale(-1) : along;
    c.boards('hall-roof-plank', new Vector3(dx * foot, skirtTop, z0 + dz * foot), down, side, length, (d) => {
      const reach = foot + ((wide - foot) * d) / length;
      return [-reach, reach];
    });
  }
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      c.beam(
        'hall-board-ridge',
        [x * foot, skirtTop + 0.045, z0 + z * foot],
        [x * outer.x, low + 0.045, z0 + z * outer.z],
        0.1,
        0.04,
        OAK,
        c.kit.boards,
      );
  // Tapered timber tower.
  const head = 2.34,
    neck = 0.43;
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const down = new Vector3(dx * (foot - neck), skirtTop - 0.06 - head, dz * (foot - neck)),
      length = down.length(),
      side = new Vector3(dz, 0, -dx),
      outward = Vector3.Cross(side, down);
    if (outward.x * dx + outward.z * dz < 0) side.scaleInPlace(-1);
    c.boards(
      'sawmill-cladding',
      new Vector3(dx * neck, head, z0 + dz * neck),
      down,
      side,
      length,
      (d) => {
        const reach = neck + ((foot - neck) * d) / length;
        return [-reach, reach];
      },
      [0.86, 0.82, 0.78],
    );
  }
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      c.beam(
        'sawmill-post',
        [x * (foot + 0.02), skirtTop - 0.06, z0 + z * (foot + 0.02)],
        [x * (neck + 0.02), head, z0 + z * (neck + 0.02)],
        0.08,
      );
  c.gable({
    centre: 0,
    half: 0.46,
    eave: head + 0.05,
    slope: 42,
    from: z0 - 0.42,
    to: z0 + 0.42,
    overhang: 0.09,
    ends: 0.1,
    trusses: [z0 - 0.42, z0 + 0.42],
  });
  c.logPile(-0.68, -0.9, [3, 2, 1], 0.98, 0.095);
  c.plankStack(0.72, -0.86, 6, 0.9, 4);
  // A small window on each visible side of the tower.
  for (const side of [-1, 1]) {
    c.beam('sawmill-shutter', [side * 0.53, 1.72, z0], [side * 0.51, 2.0, z0], 0.05, 0.2, SHADE);
    c.beam('sawmill-shutter', [side * 0.545, 1.71, z0 - 0.13], [side * 0.545, 1.71, z0 + 0.13], 0.05, 0.04);
  }
  // Four lattice sails, set clear of the neighbours whatever their angle.
  const [, hub, plane] = SAIL_HUB,
    span = 1.18;
  c.log('sawmill-windshaft', [0, hub, z0 - 0.2], [0, hub, plane - 0.1], 0.07, DARK);
  for (let sail = 0; sail < 4; sail++) {
    const angle = Math.PI / 4 + (sail * Math.PI) / 2,
      at = (r: number, w: number, dz = 0): Point => [
        Math.cos(angle) * r - Math.sin(angle) * w,
        hub + Math.sin(angle) * r + Math.cos(angle) * w,
        plane + dz,
      ];
    c.beam('sawmill-sail-whip', at(0.02, 0), at(span, 0), 0.055, 0.055, SAIL_TIMBER);
    for (const w of [0.15, 0.28])
      c.beam('sawmill-sail-lath', at(0.3, w), at(span - 0.02, w), 0.025, 0.025, SAIL_TIMBER);
    for (let r = 0.3; r < span; r += 0.145)
      c.beam('sawmill-sail-lath', at(r, 0), at(r, 0.29), 0.025, 0.025, SAIL_TIMBER);
    // Canvas on the outer half of each sail.
    const canvas = BuildingGeometry.box('sawmill-sail-canvas', { width: 0.72, height: 0.27, depth: 0.012 });
    canvas.position = v(at(0.79, 0.145, -0.025));
    canvas.rotation.z = angle;
    c.sail(canvas, LINEN);
  }
  c.frameSaw(0, -0.78, 0.3, 0.92, 0.86);
};

const LEVELS: readonly Recipe[] = [sawPit, oakHall, windmill];

/** Visual recipe only: one cell, open towards local -Z. */
export function buildSawmill(root: Mesh, kit: TimberThatch, level: number) {
  const carpentry = new Carpentry(root, kit);
  LEVELS[level - 1]!(carpentry);
  carpentry.finish();
}

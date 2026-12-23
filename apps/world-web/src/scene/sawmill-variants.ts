import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { BuildingGeometry } from './building-geometry';
import { compactTimberBeamGeometry, stoneBlockGeometry, type TimberThatch } from './timber-thatch';

/**
 * Proposals for the three levels of the sawmill, shown in the workshop page only: the game never loads
 * this file. Each family fits the sawmill's single cell and is open towards local -Z, like the stonemason.
 */
export const SAWMILL_VARIANTS = {
  a: { label: 'A · la hauteur', levels: ['abri du scieur', 'halle ouverte', 'scierie à étage, séchoir et palan'] },
  b: { label: 'B · la force', levels: ['fosse à ciel ouvert', 'halle à roue de marche', 'moulin à vent'] },
  c: { label: 'C · le matériau', levels: ['cabane de rondins', 'halle en bois clair', 'atelier de pierre'] },
} as const;
export type SawmillVariant = keyof typeof SAWMILL_VARIANTS;
export type SawmillLevel = 1 | 2 | 3;

type Point = readonly [number, number, number];
type Tint = readonly [number, number, number];
/** Factors on the kit's materials: one oak texture serves bark, slabs and fresh cuts. */
const OAK: Tint = [1, 1, 1],
  DARK: Tint = [0.66, 0.6, 0.56],
  BARK: Tint = [0.55, 0.49, 0.48],
  CUT: Tint = [1.26, 1.28, 1.24],
  SLAB: Tint = [0.62, 0.56, 0.52],
  PALE: Tint = [1.24, 1.26, 1.24],
  LINEN: Tint = [0.95, 0.89, 0.75],
  STEEL: Tint = [1.7, 1.95, 2.4],
  SHADE: Tint = [0.16, 0.14, 0.13];
const COURSE = 0.14,
  JOINT = 0.004;
/** From a rafter's axis to the underside of the boards, along the slope's normal (kit's own layers). */
const ROOF_LAYER = 0.153 / 2 + 0.07;

const v = (p: Point) => new Vector3(p[0], p[1], p[2]);
/** Repeatable irregularity in [-1, 1]. */
const jitter = (seed: number) => {
  const n = Math.sin(seed * 127.1 + 11.7) * 43758.5453;
  return (n - Math.floor(n)) * 2 - 1;
};

/** Collects a building's pieces, then merges them by material. */
class Carpentry {
  private readonly batches = new Map<StandardMaterial, BuildingGeometry[]>();
  constructor(
    readonly root: Mesh,
    readonly kit: TimberThatch,
  ) {}

  add(piece: BuildingGeometry, material: StandardMaterial, tint: Tint = OAK) {
    piece.data.colors = Array.from({ length: piece.getTotalVertices() }, () => [...tint, 1]).flat();
    const batch = this.batches.get(material) ?? [];
    batch.push(piece);
    this.batches.set(material, batch);
    return piece;
  }

  /** Squared timber from a to b, `across` wide and `upright` deep whatever its slope. */
  beam(name: string, a: Point, b: Point, across: number, upright = across, tint = OAK, material = this.kit.wood) {
    const from = v(a),
      to = v(b),
      axis = to.subtract(from),
      length = axis.length();
    axis.normalize();
    const reference = Math.abs(axis.y) > 0.99 ? Vector3.Forward() : Vector3.Up(),
      up = reference.subtract(axis.scale(Vector3.Dot(reference, axis))).normalize();
    const piece = new BuildingGeometry(name, compactTimberBeamGeometry(length, across, upright));
    piece.position = Vector3.Center(from, to);
    piece.rotationQuaternion = turned(Vector3.Cross(axis, up), axis, up);
    return this.add(piece, material, tint);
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
      tessellation: 9,
    });
    const { positions, normals, uvs } = piece.data as { positions: number[]; normals: number[]; uvs: number[] };
    this.add(piece, this.kit.wood, tint);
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
    return piece;
  }

  stone(name: string, centre: Point, width: number, height: number, depth: number, seed = 0) {
    const piece = new BuildingGeometry(name, stoneBlockGeometry(height, width, depth)),
      shade = 0.96 + jitter(seed) * 0.03;
    piece.position = v(centre);
    return this.add(piece, this.kit.stone, [shade, shade, shade]);
  }

  /** Staggered courses along x or z; `gap` gives the opening of a course, `span` its extent. */
  wall(
    name: string,
    axis: 'x' | 'z',
    fixed: number,
    span: readonly [number, number] | ((row: number) => readonly [number, number]),
    rows: readonly [number, number],
    thickness: number,
    gap: (y: number) => readonly [number, number] | null = () => null,
  ) {
    for (let row = rows[0]; row < rows[1]; row++) {
      const [lo, hi] = typeof span === 'function' ? span(row) : span,
        y = (row + 0.5) * COURSE,
        opening = gap(y);
      let start = lo;
      while (start < hi - 0.02) {
        const end = Math.min(hi, start + (start === lo && row % 2 ? 0.14 : 0.28));
        const parts = opening
          ? [
              [start, Math.min(end, opening[0])],
              [Math.max(start, opening[1]), end],
            ]
          : [[start, end]];
        for (const [from, to] of parts) {
          if (to! - from! < 0.03) continue;
          const middle = (from! + to!) / 2,
            length = to! - from! - JOINT,
            seed = row * 17 + middle * 31;
          if (axis === 'x')
            this.stone(name, [middle, y, fixed], length, COURSE - JOINT, thickness + jitter(seed) * 0.004, seed);
          else this.stone(name, [fixed, y, middle], thickness + jitter(seed) * 0.004, COURSE - JOINT, length, seed);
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
    material = this.kit.boards,
  ) {
    const down = towards.normalizeToNew(),
      along = side.normalizeToNew(),
      normal = Vector3.Cross(along, down),
      thickness = 0.038,
      rows = Math.ceil(length / 0.42),
      step = length / rows,
      rotation = turned(down, normal, along);
    for (let row = 0; row < rows; row++) {
      const middle = (row + 0.5) * step,
        [lo, hi] = width(middle),
        first = lo - (row % 2 ? 0.1225 : 0);
      for (let from = first, column = 0; from < hi - 0.02; from += 0.245, column++) {
        const a = Math.max(lo, from),
          b = Math.min(hi, from + 0.245);
        if (b - a < 0.02) continue;
        const board = BuildingGeometry.box(name, { width: step - 0.003, height: thickness, depth: b - a - 0.006 });
        board.position = top
          .add(down.scale(middle))
          .add(along.scale((a + b) / 2))
          .add(normal.scale(thickness / 2));
        board.rotationQuaternion = rotation.clone();
        const shade = 1 + jitter(row * 13 + column * 7 + lo) * 0.05;
        this.add(board, material, [tint[0] * shade, tint[1] * shade, tint[2] * shade]);
      }
    }
  }

  /** King-post trusses, purlins and boards. `ridge` runs along z, or along x when `turned`. */
  gable(options: {
    centre: number;
    half: number;
    eave: number;
    slope: number;
    from: number;
    to: number;
    overhang?: number;
    ends?: number;
    trusses: readonly number[];
    ridgeAlongX?: boolean;
    tint?: Tint;
    frame?: 'timber' | 'logs';
  }) {
    const { centre, half, eave, from, to, ridgeAlongX, tint = OAK, frame = 'timber' } = options,
      { overhang = 0.18, ends = 0.16 } = options,
      angle = (options.slope * Math.PI) / 180,
      ridge = eave + half * Math.tan(angle),
      // The boards lie above the rafters: they start higher up to meet at the ridge.
      closing = (ROOF_LAYER + 0.038) * Math.tan(angle),
      reach = (half + overhang) / Math.cos(angle) + closing;
    const at = (across: number, y: number, along: number): Point =>
      ridgeAlongX ? [along, y, centre + across] : [centre + across, y, along];
    const member = (name: string, a: Point, b: Point, across: number, upright: number) =>
      frame === 'logs' ? this.log(name, a, b, upright / 2) : this.beam(name, a, b, across, upright);
    for (const z of options.trusses) {
      member('hall-tie', at(-half - 0.06, eave, z), at(half + 0.06, eave, z), 0.11, 0.13);
      for (const side of [-1, 1]) {
        member('hall-rafter', at(side * (half + 0.04), eave, z), at(0, ridge, z), 0.1, 0.12);
        const x = half * 0.48;
        member('hall-strut', at(0, eave + 0.09, z), at(side * x, ridge - x * Math.tan(angle) - 0.05, z), 0.07, 0.07);
      }
      member('hall-king-post', at(0, eave, z), at(0, ridge, z), 0.1, 0.1);
    }
    for (const side of [-1, 1]) {
      const down = v(at(side * Math.cos(angle), -Math.sin(angle), 0)).subtract(v(at(0, 0, 0))),
        along = v(at(0, 0, 1)).subtract(v(at(0, 0, 0))),
        flip = Vector3.Cross(along, down).y < 0 ? -1 : 1,
        normal = Vector3.Cross(along, down).scale(flip),
        crest = v(at(0, ridge, 0))
          .add(normal.scale(ROOF_LAYER))
          .subtract(down.scale(closing));
      for (const share of [0.1, 0.52, 0.98]) {
        const p = v(at(0, ridge, 0))
          .add(down.scale((half / Math.cos(angle)) * share))
          .add(normal.scale(0.153 / 2 + 0.03));
        const end = (z: number): Point => (ridgeAlongX ? [z, p.y, p.z] : [p.x, p.y, z]);
        this.beam('hall-purlin', end(from - ends + 0.03), end(to + ends - 0.03), 0.07, 0.07);
      }
      const lo = from - ends,
        hi = to + ends;
      this.boards(
        'hall-roof-plank',
        crest,
        down,
        along.scale(flip),
        reach,
        () => (flip > 0 ? [lo, hi] : [-hi, -lo]),
        tint,
      );
      // Two narrow boards cover the seam at the ridge.
      this.boards(
        'hall-board-ridge',
        crest.add(normal.scale(0.038)).subtract(down.scale(0.038 * Math.tan(angle))),
        down,
        along.scale(flip),
        0.17,
        () => (flip > 0 ? [lo - 0.01, hi + 0.01] : [-hi - 0.01, -lo + 0.01]),
        tint,
      );
    }
    return ridge;
  }

  /** Single pitch between two horizontal edges running along x (`axis` x) or z. */
  shed(
    axis: 'x' | 'z',
    span: readonly [number, number],
    high: readonly [number, number],
    low: readonly [number, number],
    tint = OAK,
    rafters = 3,
    frame: 'timber' | 'logs' = 'timber',
  ) {
    const at = (along: number, [across, y]: readonly [number, number]): Point =>
      axis === 'x' ? [along, y, across] : [across, y, along];
    for (let i = 0; i < rafters; i++) {
      const along = span[0] + 0.08 + (i * (span[1] - span[0] - 0.16)) / (rafters - 1);
      if (frame === 'logs') this.log('hall-rafter', at(along, high), at(along, low), 0.05);
      else this.beam('hall-rafter', at(along, high), at(along, low), 0.08, 0.1);
    }
    const down = v(at(0, low)).subtract(v(at(0, high))),
      length = down.length(),
      along = v(at(1, [0, 0]));
    down.normalize();
    const flip = Vector3.Cross(along, down).y < 0 ? -1 : 1,
      normal = Vector3.Cross(along, down).scale(flip);
    this.boards(
      'hall-roof-plank',
      v(at(0, high)).add(normal.scale(0.055)),
      down,
      along.scale(flip),
      length,
      () => (flip > 0 ? span : [-span[1], -span[0]]),
      tint,
    );
  }

  post(x: number, z: number, from: number, to: number, size = 0.13, footing = true) {
    if (footing) this.stone('sawmill-footing', [x, 0.05, z], 0.2, 0.1, 0.2, x * 7 + z);
    this.beam('sawmill-post', [x, footing ? 0.1 : from, z], [x, to, z], size);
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
    const earth = new StandardMaterial('sawmill-yard-earth', this.kit.scene);
    earth.diffuseColor = Color3.FromHexString('#91806a');
    earth.specularColor = Color3.Black();
    this.root.onDisposeObservable.addOnce(() => earth.dispose());
    this.add(new BuildingGeometry('sawmill-yard', data), earth);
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
    this.add(heap, this.kit.hay, [1.1, 1.08, 1.02]);
  }

  /** Logs stacked on two bearers; `rows` counts them from the ground up. */
  logPile(x: number, z: number, rows: readonly number[], length: number, radius = 0.1, along: 'x' | 'z' = 'x') {
    const at = (u: number, y: number, w: number): Point => (along === 'x' ? [x + u, y, z + w] : [x + w, y, z + u]),
      half = rows[0]! * radius + 0.05;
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
    base = 0,
    cover = false,
  ) {
    const at = (u: number, y: number, w: number): Point => (along === 'x' ? [x + u, y, z + w] : [x + w, y, z + u]),
      pitch = 0.145,
      half = (count * pitch) / 2;
    let y = base + 0.035;
    for (const u of [-0.38, 0.38])
      this.beam('sawmill-bearer', at(u * length, y, -half), at(u * length, y, half), 0.07, 0.07, DARK);
    y += 0.035;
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

  trestle(x: number, z: number, top: number, length: number, along: 'x' | 'z') {
    const at = (u: number, y: number, w: number): Point => (along === 'x' ? [x + u, y, z + w] : [x + w, y, z + u]);
    this.beam('sawmill-trestle', at(-length / 2, top, 0), at(length / 2, top, 0), 0.09, 0.09);
    for (const end of [-1, 1])
      for (const side of [-1, 1])
        this.beam(
          'sawmill-trestle-leg',
          at(end * length * 0.42, 0.02, side * top * 0.36),
          at(end * length * 0.34, top, side * 0.02),
          0.055,
        );
  }

  /** Two-man rip saw, upright in its cut: the blade's plane holds the log's axis. */
  ripSaw(x: number, z: number, bottom: number, top: number, along: 'x' | 'z') {
    const wide = along === 'x' ? 0.13 : 0.014,
      deep = along === 'x' ? 0.014 : 0.13;
    this.beam('sawmill-blade', [x, bottom, z], [x, top, z], wide, deep, STEEL, this.kit.nails);
    for (const y of [bottom, top])
      if (along === 'x') this.beam('sawmill-saw-handle', [x, y, z - 0.17], [x, y, z + 0.17], 0.04, 0.04, DARK);
      else this.beam('sawmill-saw-handle', [x - 0.17, y, z], [x + 0.17, y, z], 0.04, 0.04, DARK);
  }

  /** Upright frame saw: a log enters from the front, boards come out behind the blades. */
  frameSaw(x: number, front: number, blades: number, back: number, height = 1.02) {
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
        this.kit.nails,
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
    this.beam('sawmill-rope', from, to, 0.02, 0.02, OAK, this.kit.hay);
  }

  finish() {
    for (const [material, pieces] of this.batches) {
      const mesh = new Mesh(`sawmill-${material.name}`, this.kit.scene);
      BuildingGeometry.merge(pieces).applyToMesh(mesh);
      mesh.material = material;
      mesh.parent = this.root;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
    }
    return this.root;
  }
}

/** Rotation taking a piece's own x, y and z onto three orthogonal directions. */
function turned(x: Vector3, y: Vector3, z: Vector3) {
  return Quaternion.FromRotationMatrix(
    Matrix.FromValues(x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, 0, 0, 0, 1),
  );
}

type Recipe = (c: Carpentry) => void;

// ---- A: the workshop grows upwards ----

const shelter: Recipe = (c) => {
  c.ground(1);
  for (const x of [-0.95, 0.95]) {
    c.log('sawmill-pole', [x, 0, 0.25], [x, 1.24, 0.25], 0.055);
    c.log('sawmill-pole', [x, 0, 1.08], [x, 0.9, 1.08], 0.055);
  }
  c.log('sawmill-pole', [-1.05, 1.22, 0.25], [1.05, 1.22, 0.25], 0.05);
  c.log('sawmill-pole', [-1.05, 0.88, 1.08], [1.05, 0.88, 1.08], 0.05);
  c.shed('x', [-1.12, 1.12], [0.08, 1.36], [1.2, 0.9], SLAB, 4, 'logs');
  c.plankStack(0, 0.68, 4, 1.5, 4);
  // The log lies high on two trestles: one sawyer stands on it, the other below.
  for (const x of [-0.5, 0.5]) c.trestle(x, -0.5, 0.56, 0.62, 'z');
  c.log('sawmill-sawn-log', [-0.86, 0.74, -0.5], [0.8, 0.74, -0.5], 0.135);
  c.beam('sawmill-cut', [0.1, 0.868, -0.5], [0.82, 0.868, -0.5], 0.022, 0.02, SHADE);
  c.ripSaw(0.1, -0.5, 0.2, 1.36, 'x');
  c.sawdust(0.12, -0.5, 0.36, 0.28);
  c.logPile(-0.45, -0.98, [2], 1.1, 0.095);
};

const openHall: Recipe = (c) => {
  c.ground(2);
  const trusses = [-0.2, 0.42, 1.03];
  for (const z of trusses)
    for (const side of [-1, 1]) {
      c.post(side * 0.88, z, 0, 1.2, 0.14);
      c.beam('sawmill-brace', [side * 0.88, 0.88, z], [side * 0.6, 1.2, z], 0.075);
    }
  for (const side of [-1, 1]) c.beam('sawmill-plate', [side * 0.88, 1.24, -0.32], [side * 0.88, 1.24, 1.13], 0.12);
  // Low boarding against the wind, at the back only.
  for (const y of [0.2, 0.38, 0.56]) c.beam('sawmill-boarding', [-0.95, y, 1.03], [0.95, y, 1.03], 0.03, 0.16, DARK);
  c.gable({ centre: 0, half: 0.88, eave: 1.28, slope: 27, from: -0.2, to: 1.03, trusses });
  c.frameSaw(0, -0.72, 0.42, 1.0);
  c.logPile(-0.62, -0.86, [3, 2], 1.02);
  c.plankStack(0.7, -0.8, 4, 0.9, 4);
};

const loft: Recipe = (c) => {
  c.ground(3);
  const front = -0.28,
    back = 1.04,
    floor = 9 * COURSE;
  c.wall('sawmill-wall', 'x', back, [-1, 1], [0, 9], 0.16);
  for (const x of [-0.92, 0.92])
    c.wall('sawmill-wall', 'z', x, [front - 0.08, back - 0.08], [0, 9], 0.16, (y) =>
      y > 0.5 && y < 1.1 ? [0.2, 0.62] : null,
    );
  // Timber floor laid on the masonry, its joists showing over the opening.
  c.beam('sawmill-lintel', [-1.02, floor + 0.07, front], [1.02, floor + 0.07, front], 0.16, 0.14);
  c.beam('sawmill-lintel', [-1.02, floor + 0.07, back], [1.02, floor + 0.07, back], 0.16, 0.14);
  for (const x of [-0.92, -0.46, 0, 0.46, 0.92])
    c.beam('sawmill-joist', [x, floor + 0.17, front - 0.2], [x, floor + 0.17, back + 0.12], 0.09, 0.08);
  for (let i = 0; i < 8; i++)
    c.beam(
      'sawmill-floor',
      [-1, floor + 0.225, front + (i + 0.5) * 0.165],
      [1, floor + 0.225, front + (i + 0.5) * 0.165],
      0.16,
      0.03,
    );
  const base = floor + 0.24,
    eave = base + 0.74;
  // Drying loft: louvres all round, boards stacked behind them, a hatch under the hoist.
  for (const z of [front, 0.38, back])
    for (const x of [-0.92, 0.92]) c.beam('sawmill-post', [x, base, z], [x, eave, z], 0.11);
  for (const x of [-0.3, 0.3]) c.beam('sawmill-post', [x, base, front], [x, eave, front], 0.09);
  for (let y = base + 0.09; y < eave - 0.08; y += 0.12) {
    for (const side of [-1, 1]) {
      const x = side * 0.93;
      for (const dy of [0, 0.03])
        c.beam('sawmill-louvre', [x + side * dy, y - dy, front], [x + side * dy, y - dy, back], 0.05, 0.03);
      c.beam('sawmill-louvre', [side * 0.3, y, front - 0.02], [side * 0.92, y, front - 0.02], 0.07, 0.035);
    }
    c.beam('sawmill-louvre', [-0.92, y, back + 0.02], [0.92, y, back + 0.02], 0.07, 0.035);
  }
  c.plankStack(-0.02, 0.45, 5, 1.05, 9, 'z', base - 0.02);
  const ridge = c.gable({
    centre: 0,
    half: 0.92,
    eave: eave + 0.04,
    slope: 34,
    from: front,
    to: back,
    trusses: [front, 0.38, back],
  });
  // Hoist: a beam out of the gable carries a log over the yard.
  const reach = -0.92,
    head = ridge - 0.12;
  c.beam('sawmill-hoist', [0, head, 0.3], [0, head, reach - 0.06], 0.1, 0.12);
  c.beam('sawmill-hoist', [0, head - 0.42, front - 0.02], [0, head - 0.05, reach + 0.18], 0.07);
  c.beam('sawmill-pulley', [-0.05, head - 0.13, reach], [0.05, head - 0.13, reach], 0.13, 0.13, DARK);
  c.rope([0.03, head - 0.13, reach], [0.03, 1.2, reach]);
  for (const x of [-0.3, 0.3]) c.rope([0.03, 1.2, reach], [x, 1.0, reach]);
  c.log('sawmill-hoisted-log', [-0.52, 0.92, reach], [0.52, 0.92, reach], 0.1);
  c.frameSaw(0, -0.6, 0.4, 0.95, 1.08);
  c.logPile(-0.66, -0.88, [3, 2, 1], 1.0, 0.095);
  c.plankStack(0.72, -0.84, 6, 0.9, 4);
};

// ---- B: arms, then a tread wheel, then the wind ----

const sawPit: Recipe = (c) => {
  c.ground(4);
  // The pit itself: a dark floor within a timber kerb.
  c.beam('sawmill-pit', [0.12, 0.016, -0.62], [0.12, 0.016, 0.72], 0.5, 0.012, SHADE);
  for (const x of [-0.17, 0.41]) c.beam('sawmill-kerb', [x, 0.05, -0.72], [x, 0.05, 0.82], 0.09, 0.1, DARK);
  for (const z of [-0.67, 0.77]) c.beam('sawmill-kerb', [-0.21, 0.05, z], [0.45, 0.05, z], 0.09, 0.1, DARK);
  for (const z of [-0.42, 0.52]) c.log('sawmill-bearer', [-0.3, 0.16, z], [0.54, 0.16, z], 0.06);
  c.log('sawmill-sawn-log', [0.12, 0.35, -0.8], [0.12, 0.35, 0.9], 0.135);
  c.beam('sawmill-cut', [0.12, 0.478, -0.8], [0.12, 0.478, 0], 0.022, 0.02, SHADE);
  c.ripSaw(0.12, 0, 0.03, 0.98, 'z');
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
  c.beam('sawmill-pulley', [0.07, 1.46, 0.15], [0.17, 1.46, 0.15], 0.13, 0.13, DARK);
  c.rope([0.12, 1.46, 0.15], [0.12, 0.49, 0.15]);
  c.sawdust(0.62, 0.35, 0.18, 0.3);
  c.logPile(-0.72, 0.42, [3, 2], 1.2, 0.095, 'z');
  c.plankStack(0.82, -0.72, 3, 0.72, 4, 'z', 0, true);
};

const treadWheel: Recipe = (c) => {
  c.ground(5);
  const centre = -0.36,
    half = 0.66,
    trusses = [-0.3, 0.36, 1.02];
  for (const z of trusses) for (const side of [-1, 1]) c.post(centre + side * half, z, 0, 1.2, 0.13);
  for (const side of [-1, 1])
    c.beam('sawmill-plate', [centre + side * half, 1.23, -0.42], [centre + side * half, 1.23, 1.12], 0.11);
  for (const y of [0.2, 0.38, 0.56, 0.74])
    c.beam('sawmill-boarding', [centre - half, y, 1.02], [centre + half, y, 1.02], 0.03, 0.16, DARK);
  c.gable({ centre, half, eave: 1.27, slope: 32, from: -0.3, to: 1.02, overhang: 0.12, trusses });
  // Tread wheel: a villager walks inside it, its shaft drives the blades.
  const hub = 0.8,
    z = 0.3,
    radius = 0.72,
    rims = [0.62, 1.02],
    sides = 16;
  const rim = (x: number, i: number, r = radius): Point => {
    const angle = (i / sides) * Math.PI * 2;
    return [x, hub + Math.sin(angle) * r, z + Math.cos(angle) * r];
  };
  for (const x of rims) {
    for (let i = 0; i < sides; i++) c.beam('sawmill-wheel-rim', rim(x, i - 0.06), rim(x, i + 1.06), 0.05, 0.09);
    for (let i = 0; i < 4; i++) c.beam('sawmill-wheel-spoke', rim(x, i * 2), rim(x, i * 2 + 8), 0.045, 0.06);
  }
  for (let i = 0; i < sides; i++) {
    const a = rim(rims[0]!, i + 0.5, radius - 0.03),
      b = rim(rims[1]!, i + 0.5, radius - 0.03);
    const angle = ((i + 0.5) / sides) * Math.PI * 2,
      tread = BuildingGeometry.box('sawmill-wheel-tread', { width: b[0] - a[0], height: 0.03, depth: 0.2 });
    tread.position.set((a[0] + b[0]) / 2, a[1], a[2]);
    tread.rotation.x = Math.PI / 2 - angle;
    c.add(tread, c.kit.wood, CUT);
  }
  c.log('sawmill-wheel-shaft', [1.16, hub, z], [centre, hub, z], 0.06, DARK);
  for (const x of [0.52, 1.13])
    for (const side of [-1, 1])
      c.beam('sawmill-wheel-stand', [x, 0.02, z + side * 0.42], [x, hub + 0.05, z + side * 0.03], 0.08);
  c.frameSaw(centre, -0.78, 0.3, 1.0);
  c.logPile(-0.7, -0.98, [2, 1], 0.95);
  c.plankStack(0.5, -0.86, 4, 1.05, 4);
};

const windmill: Recipe = (c) => {
  c.ground(6);
  const z0 = 0.28,
    rows = 6,
    wall = rows * COURSE;
  c.wall('sawmill-wall', 'x', 1.02, [-1.02, 1.02], [0, rows], 0.16);
  for (const x of [-0.94, 0.94]) c.wall('sawmill-wall', 'z', x, [-0.4, 0.94], [0, rows], 0.16);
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
  // A small window on each visible side of the tower.
  for (const side of [-1, 1]) {
    c.beam('sawmill-shutter', [side * 0.53, 1.72, z0], [side * 0.51, 2.0, z0], 0.05, 0.2, SHADE);
    c.beam('sawmill-shutter', [side * 0.545, 1.71, z0 - 0.13], [side * 0.545, 1.71, z0 + 0.13], 0.05, 0.04);
  }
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
  // Four lattice sails, set clear of the neighbours whatever their angle.
  const hub = 2.5,
    plane = -0.42,
    span = 1.18;
  c.log('sawmill-windshaft', [0, hub, z0 - 0.2], [0, hub, plane - 0.1], 0.07, DARK);
  for (let sail = 0; sail < 4; sail++) {
    const angle = Math.PI / 4 + (sail * Math.PI) / 2,
      at = (r: number, w: number, dz = 0): Point => [
        Math.cos(angle) * r - Math.sin(angle) * w,
        hub + Math.sin(angle) * r + Math.cos(angle) * w,
        plane + dz,
      ];
    c.beam('sawmill-sail-stock', at(0.02, 0), at(span, 0), 0.055, 0.055);
    for (const w of [0.15, 0.28]) c.beam('sawmill-sail-lath', at(0.3, w), at(span - 0.02, w), 0.025, 0.025);
    for (let r = 0.3; r < span; r += 0.145) c.beam('sawmill-sail-lath', at(r, 0), at(r, 0.29), 0.025, 0.025);
    // Canvas on the outer half of each sail.
    const canvas = BuildingGeometry.box('sawmill-sail-canvas', { width: 0.72, height: 0.27, depth: 0.012 });
    canvas.position = v(at(0.79, 0.145, -0.025));
    canvas.rotation.z = angle;
    c.add(canvas, c.kit.stone, LINEN);
  }
  c.frameSaw(0, -0.78, 0.3, 0.92, 0.86);
  c.logPile(-0.68, -0.9, [3, 2, 1], 0.98, 0.095);
  c.plankStack(0.72, -0.86, 6, 0.9, 4);
};

// ---- C: logs, then squared oak, then stone ----

const logCabin: Recipe = (c) => {
  c.ground(7);
  const radius = 0.075,
    courses = 6;
  for (let row = 0; row < courses; row++) {
    const y = radius + row * radius * 1.9;
    c.log('factory-log', [-1.02, y, 1.02], [1.02, y, 1.02], radius);
    for (const x of [-0.88, 0.88])
      c.log('factory-log', [x, y + radius * 0.95, -0.02], [x, y + radius * 0.95, 1.14], radius);
  }
  for (const x of [-0.88, 0.88]) c.log('sawmill-pole', [x, 0, -0.06], [x, 1.0, -0.06], 0.07);
  c.log('sawmill-pole', [-1.04, 1.0, -0.06], [1.04, 1.0, -0.06], 0.065);
  c.log('sawmill-pole', [-1.04, 0.98, 1.02], [1.04, 0.98, 1.02], 0.065);
  c.gable({
    centre: 0.465,
    half: 0.53,
    eave: 1.03,
    slope: 30,
    from: -0.9,
    to: 0.9,
    overhang: 0.16,
    ends: 0.18,
    trusses: [-0.88, 0, 0.88],
    ridgeAlongX: true,
    tint: SLAB,
    frame: 'logs',
  });
  c.plankStack(0.1, 0.62, 3, 1.2, 3);
  for (const x of [-0.35, 0.45]) c.trestle(x, -0.62, 0.4, 0.44, 'z');
  c.log('sawmill-sawn-log', [-0.72, 0.56, -0.62], [0.82, 0.56, -0.62], 0.12);
  c.beam('sawmill-cut', [0.05, 0.674, -0.62], [0.83, 0.674, -0.62], 0.022, 0.02, SHADE);
  c.ripSaw(0.05, -0.62, 0.12, 1.02, 'x');
  c.sawdust(0.06, -0.62, 0.34, 0.26);
  c.logPile(-0.5, -1.06, [1], 1.1, 0.09);
};

const oakHall: Recipe = (c) => {
  c.ground(8);
  const left = -1.04,
    right = 0.22,
    centre = (left + right) / 2,
    half = (right - left) / 2,
    trusses = [-0.32, 0.36, 1.04];
  for (const z of trusses) {
    for (const x of [left, right]) c.post(x, z, 0, 1.36, 0.14);
    c.post(1.08, z, 0, 0.86, 0.12);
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
  for (let i = 0; i < 9; i++) boarding(left + 0.07 + i * 0.141, 1.06, 'x', 1.36, i);
  for (let i = 0; i < 9; i++) boarding(left - 0.03, -0.18 + i * 0.141, 'z', 1.36, 20 + i);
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
  c.shed('z', [-0.48, 1.2], [right + 0.02, 1.34], [1.2, 0.9], PALE, 4);
  c.plankStack(0.66, 0.02, 5, 0.76, 4, 'z');
  c.plankStack(0.66, 0.78, 7, 0.62, 4, 'z');
  c.frameSaw(centre, -0.8, 0.36, 1.0, 1.14);
  c.logPile(-0.62, -1.0, [2, 1], 1.0);
  c.plankStack(0.72, -0.9, 3, 0.9, 4);
};

const stoneHall: Recipe = (c) => {
  c.ground(9);
  const front = -0.34,
    back = 1.06,
    rows = 10,
    half = 0.96,
    slope = 38,
    eave = rows * COURSE,
    radius = 0.56,
    spring = 0.66,
    ring = 0.15;
  const arch = (y: number): readonly [number, number] | null => {
    const outer = radius + ring;
    const gap = y < spring ? outer : Math.sqrt(Math.max(0, outer ** 2 - (y - spring) ** 2));
    return gap > 0.02 ? [-gap, gap] : null;
  };
  // Crow-stepped gables: every course above the eaves steps back by the roof's own slope.
  const step = (row: number): readonly [number, number] => {
    const reach =
      row < rows
        ? half + 0.09
        : Math.max(0.2, half + 0.2 - (Math.floor((row - rows) / 2) * 2 * COURSE) / Math.tan((slope * Math.PI) / 180));
    return [-reach, reach];
  };
  const top = rows + 8;
  c.wall('sawmill-wall', 'x', front, step, [0, top], 0.18, arch);
  c.wall('sawmill-wall', 'x', back, step, [0, top], 0.18, (y) => (y > 1.62 && y < 1.92 ? [-0.14, 0.14] : null));
  for (const x of [-half, half])
    c.wall('sawmill-wall', 'z', x, [front + 0.09, back - 0.09], [0, rows], 0.18, (y) =>
      y > 0.55 && y < 1.12 ? [0.18, 0.54] : null,
    );
  for (const x of [-half, half]) c.beam('sawmill-lintel', [x, 1.16, 0.08], [x, 1.16, 0.64], 0.2, 0.09);
  // Jambs and wedge-shaped voussoirs around the opening.
  for (const side of [-1, 1])
    for (let row = 0; (row + 1) * COURSE <= spring + 0.06; row++)
      c.stone(
        'sawmill-jamb',
        [side * (radius + ring / 2), (row + 0.5) * COURSE, front],
        ring - JOINT,
        COURSE - JOINT,
        0.22,
        row,
      );
  for (let segment = 0; segment < 11; segment++) {
    const a = (segment * Math.PI) / 11 + 0.006,
      b = ((segment + 1) * Math.PI) / 11 - 0.006,
      piece = BuildingGeometry.box('sawmill-voussoir', { width: 1, height: 1, depth: 0.22 }),
      positions = piece.data.positions as number[];
    for (let i = 0; i < positions.length; i += 3) {
      const r = positions[i + 1]! > 0 ? radius + ring : radius,
        angle = positions[i]! > 0 ? a : b;
      positions[i] = Math.cos(angle) * r;
      positions[i + 1] = spring + 0.04 + Math.sin(angle) * r;
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, piece.data.indices!, normals);
    piece.data.normals = normals;
    piece.position.z = front;
    c.add(piece, c.kit.stone, segment === 5 ? [1.02, 1.02, 1.02] : [0.97, 0.97, 0.97]);
  }
  c.gable({
    centre: 0,
    half,
    eave: eave - 0.02,
    slope,
    from: front + 0.1,
    to: back - 0.1,
    overhang: 0.14,
    ends: 0,
    trusses: [0.36],
  });
  c.frameSaw(0, -0.78, 0.36, 0.94, 1.14);
  // Jib crane over the log pile.
  const mast: Point = [-1.1, 0, -0.62];
  c.stone('sawmill-footing', [mast[0], 0.06, mast[2]], 0.22, 0.12, 0.22, 4);
  c.beam('sawmill-crane', [mast[0], 0.1, mast[2]], [mast[0], 1.78, mast[2]], 0.11);
  c.beam('sawmill-crane', [mast[0] - 0.08, 1.7, mast[2] - 0.0], [-0.3, 1.7, -0.96], 0.09, 0.1);
  c.beam('sawmill-crane', [mast[0], 1.12, mast[2]], [-0.62, 1.66, -0.84], 0.07);
  c.rope([-0.36, 1.68, -0.95], [-0.36, 0.86, -0.95]);
  c.beam('sawmill-hook', [-0.36, 0.88, -0.95], [-0.36, 0.78, -0.95], 0.05, 0.05, STEEL, c.kit.nails);
  c.logPile(-0.52, -0.9, [3, 2, 1], 0.96, 0.09);
  c.plankStack(0.74, -0.84, 7, 0.88, 4);
};

const RECIPES: Record<SawmillVariant, readonly [Recipe, Recipe, Recipe]> = {
  a: [shelter, openHall, loft],
  b: [sawPit, treadWheel, windmill],
  c: [logCabin, oakHall, stoneHall],
};

export function buildSawmillVariant(root: Mesh, kit: TimberThatch, variant: SawmillVariant, level: SawmillLevel) {
  const carpentry = new Carpentry(root, kit);
  RECIPES[variant][level - 1]!(carpentry);
  return carpentry.finish();
}

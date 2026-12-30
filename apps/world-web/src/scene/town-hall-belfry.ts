import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { BuildingGeometry } from './building-geometry';
import { buildingPlan, HALL_RECIPE } from './building-plan';
import { glazeWindows } from './frosted-glass';
import { paintedKit, type HallPaint } from './painted-boards';
import { keepWorldMatrixDynamic } from './static-transforms';
import { compactTimberBeamGeometry, stoneBlockGeometry, TimberThatch } from './timber-thatch';
import { buildTownHallMarket } from './town-hall-market-factory';

/** Workshop proposal (#104): the town hall found from the region view by its belfry and its painted roofs. */

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Pieces of one mesh per material, as the kit makes them. */
class Pieces {
  readonly #batches = new Map<StandardMaterial, BuildingGeometry[]>();
  constructor(
    private readonly name: string,
    private readonly kit: TimberThatch,
  ) {}
  add(piece: BuildingGeometry, material: StandardMaterial): BuildingGeometry {
    // The kit multiplies stone by a shade: bare, it would come out darker than the walls.
    if (material === this.kit.stone) piece.setVerticesData('color', new Array(piece.getTotalVertices() * 4).fill(1));
    const batch = this.#batches.get(material);
    if (batch) batch.push(piece);
    else this.#batches.set(material, [piece]);
    return piece;
  }
  beam(a: Vector3, b: Vector3, width: number, depth = width, material = this.kit.wood) {
    const length = Vector3.Distance(a, b),
      coarse = this.kit.lod === 2 || material === this.kit.stone,
      piece = new BuildingGeometry(
        this.name,
        coarse ? stoneBlockGeometry(length, width, depth) : compactTimberBeamGeometry(length, width, depth),
      );
    piece.position = Vector3.Center(a, b);
    piece.rotationQuaternion = new Quaternion();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), b.subtract(a).normalize(), piece.rotationQuaternion);
    return this.add(piece, material);
  }
  attach(parent: Mesh) {
    for (const [material, batch] of this.#batches) {
      const mesh = new Mesh(`${this.name}-${material.name}`, this.kit.scene);
      BuildingGeometry.merge(batch).applyToMesh(mesh);
      mesh.parent = parent;
      mesh.material = material;
      mesh.receiveShadows = true;
    }
  }
}

type Flat = readonly [across: number, along: number];
/** What is left of a board between the two hips, `across` from the middle of its slope. */
function cutAtHips(board: readonly Flat[], half: number, slope: number): Flat[] {
  let polygon = [...board];
  for (const side of [-1, 1]) {
    const out: Flat[] = [],
      over = ([across, along]: Flat) => side * across - half * (1 - along / slope);
    polygon.forEach((a, i) => {
      const b = polygon[(i + 1) % polygon.length]!,
        da = over(a),
        db = over(b);
      if (da <= 1e-9) out.push(a);
      if (da < -1e-9 !== db < -1e-9 && Math.abs(da - db) > 1e-9) {
        const t = da / (da - db);
        if (t > 1e-6 && t < 1 - 1e-6) out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    });
    polygon = out;
  }
  return polygon;
}

/** One board of a slope facing +z, as thick as the kit's. */
function boardGeometry(outline: readonly Flat[], half: number, height: number, slope: number): VertexData {
  const thickness = 0.038,
    normal = v(0, half / slope, height / slope),
    at = ([across, along]: Flat, out: number) =>
      v(across, (height * along) / slope, half * (1 - along / slope)).add(normal.scale(out)),
    positions: number[] = [],
    indices: number[] = [],
    normals: number[] = [],
    uvs: number[] = [];
  // The grain runs down the slope.
  const face = (points: Vector3[], outward: Vector3, flat: readonly Flat[]) => {
    const base = positions.length / 3,
      turned = Vector3.Dot(Vector3.Cross(points[1]!.subtract(points[0]!), points[2]!.subtract(points[0]!)), outward);
    points.forEach((p, i) => {
      positions.push(p.x, p.y, p.z);
      normals.push(outward.x, outward.y, outward.z);
      uvs.push(flat[i]![0] * 1.7, flat[i]![1] / 0.84);
    });
    // Babylon is left-handed: clockwise seen from outside.
    for (let i = 1; i < points.length - 1; i++)
      indices.push(base, base + (turned > 0 ? i + 1 : i), base + (turned > 0 ? i : i + 1));
  };
  face(
    outline.map((p) => at(p, thickness)),
    normal,
    outline,
  );
  const middle = outline.reduce((sum, p) => sum.add(at(p, 0)), Vector3.Zero()).scale(1 / outline.length);
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]!,
      low = at(a, 0),
      edge = at(b, 0).subtract(low);
    let outward = Vector3.Cross(edge, normal).normalize();
    if (Vector3.Dot(outward, low.subtract(middle)) < 0) outward = outward.scale(-1);
    face([low, at(b, 0), at(b, thickness), at(a, thickness)], outward, [a, b, b, a]);
  });
  const data = new VertexData();
  Object.assign(data, { positions, indices, normals, uvs });
  return data;
}

/** A spire: four hip rafters, and staggered painted boards cut along them. */
function buildSpire(pieces: Pieces, kit: TimberThatch, centre: Vector3, side: number, height: number) {
  const half = side / 2,
    slope = Math.hypot(half, height),
    rows = kit.lod === 2 ? 1 : Math.ceil(slope / 0.42),
    step = slope / rows,
    width = kit.lod === 2 ? side : 0.245;
  for (let turn = 0; turn < 4; turn++) {
    const rotation = (turn * Math.PI) / 2;
    for (let row = 0; row < rows; row++)
      for (let column = -Math.ceil(side / width) - 1; column <= Math.ceil(side / width); column++) {
        const left = (column + (row % 2 ? 0.5 : 0) + (kit.lod === 2 ? 0.5 : 0)) * width,
          low = row * step,
          outline = cutAtHips(
            [
              [left + 0.003, low],
              [left + width - 0.003, low],
              [left + width - 0.003, low + step - 0.003],
              [left + 0.003, low + step - 0.003],
            ],
            half,
            slope,
          );
        if (outline.length < 3) continue;
        const board = new BuildingGeometry('hall-spire-board', boardGeometry(outline, half, height, slope));
        board.position = centre;
        board.rotation.y = rotation;
        pieces.add(board, kit.boards);
      }
    const corner = v(Math.cos(rotation + Math.PI / 4), 0, Math.sin(rotation + Math.PI / 4)).scale(half * Math.SQRT2),
      foot = centre.add(corner.scale(1.02)),
      top = centre.add(v(0, height + 0.06, 0));
    pieces.beam(foot, top, 0.065, 0.065, kit.boards);
    // The eaves: a timber plate under the boards.
    const next = v(Math.cos(rotation + (3 * Math.PI) / 4), 0, Math.sin(rotation + (3 * Math.PI) / 4)).scale(
      half * Math.SQRT2 * 0.97,
    );
    pieces.beam(centre.add(corner.scale(0.97)), centre.add(next), 0.09, 0.09);
  }
  pieces.beam(centre.add(v(0, height - 0.1, 0)), centre.add(v(0, height + 0.34, 0)), 0.06);
}

/** A bronze bell under its yoke. */
function buildBell(pieces: Pieces, kit: TimberThatch, top: Vector3) {
  const bronze = new StandardMaterial('hall-bell-bronze', kit.scene);
  bronze.diffuseColor = Color3.FromHexString('#8f6c3a');
  bronze.specularColor = Color3.FromHexString('#4a3a20');
  const tessellation = kit.lod ? 8 : 16;
  for (const [y, height, diameterTop, diameterBottom] of [
    [-0.09, 0.08, 0.13, 0.2],
    [-0.21, 0.16, 0.2, 0.26],
    [-0.32, 0.06, 0.26, 0.35],
  ] as const) {
    const ring = BuildingGeometry.cylinder('hall-bell', { height, diameterTop, diameterBottom, tessellation });
    ring.position = top.add(v(0, y, 0));
    pieces.add(ring, bronze);
  }
  return bronze;
}

/** Level 1: an open timber belfry, standing on the frame of the hall and rising through its roof. */
function buildTimberBelfry(root: Mesh, kit: TimberThatch, eave: number) {
  const pieces = new Pieces('hall-timber-belfry', kit),
    side = 0.92,
    half = side / 2,
    z = -1.3,
    floor = 3.25,
    head = 4.3,
    post = 0.123;
  for (const [x, dz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const)
    pieces.beam(v(x * half, eave, z + dz * half), v(x * half, head, z + dz * half), post);
  for (let turn = 0; turn < 4; turn++) {
    const angle = (turn * Math.PI) / 2,
      at = (across: number, y: number, out: number) =>
        v(Math.cos(angle) * across + Math.sin(angle) * out, y, z - Math.sin(angle) * across + Math.cos(angle) * out);
    for (const y of [floor, head]) pieces.beam(at(-half - 0.09, y, half), at(half + 0.09, y, half), 0.1, 0.12);
    pieces.beam(at(-half, floor + 0.34, half), at(half, floor + 0.34, half), 0.055);
    // Weatherboards from the roof to the bell floor, laid flat between the posts.
    const rows = kit.lod === 2 ? 1 : 10,
      height = (floor - eave) / rows;
    for (let row = 0; row < rows; row++) {
      const y = eave + (row + 0.5) * height;
      pieces.beam(at(-half + 0.05, y, half - 0.01), at(half - 0.05, y, half - 0.01), height - 0.008, 0.04);
    }
    if (kit.lod < 2) {
      for (let i = -2; i <= 2; i++) pieces.beam(at(i * 0.14, floor, half), at(i * 0.14, floor + 0.33, half), 0.03);
      for (const sign of [-1, 1])
        pieces.beam(at(sign * half, head - 0.3, half), at(sign * (half - 0.28), head - 0.02, half), 0.06);
    }
  }
  pieces.beam(v(-half, head - 0.06, z), v(half, head - 0.06, z), 0.1);
  const bronze = buildBell(pieces, kit, v(0, head - 0.1, z));
  buildSpire(pieces, kit, v(0, head + 0.09, z), side + 0.42, 1.35);
  pieces.attach(root);
  root.onDisposeObservable.addOnce(() => bronze.dispose());
}

/** A pale dial on each face of the tower, its hands on the player's time. */
function buildDials(root: Mesh, kit: TimberThatch, centre: Vector3, half: number, diameter: number) {
  const pale = new StandardMaterial('hall-belfry-dial', kit.scene),
    dark = new StandardMaterial('hall-belfry-dial-marks', kit.scene);
  pale.diffuseTexture = kit.stone.diffuseTexture;
  pale.diffuseColor = Color3.FromHexString('#f3e8cd');
  // Still read by night.
  pale.emissiveColor = Color3.FromHexString('#3a3322');
  pale.specularColor = Color3.Black();
  dark.diffuseColor = Color3.FromHexString('#2b2118');
  dark.specularColor = Color3.Black();
  const pivots: Mesh[][] = [];
  for (let turn = 0; turn < 4; turn++) {
    const dial = new Mesh('hall-belfry-clock', kit.scene),
      angle = (turn * Math.PI) / 2;
    dial.parent = root;
    dial.position = centre.add(v(Math.sin(angle) * half, 0, Math.cos(angle) * half));
    dial.rotation.y = angle;
    const pieces = new Pieces('hall-belfry-clock', kit);
    for (const [size, depth, material] of [
      [diameter + 0.1, 0.05, kit.wood],
      [diameter, 0.075, pale],
    ] as const) {
      const disc = BuildingGeometry.cylinder('hall-belfry-dial', {
        diameter: size,
        height: depth,
        tessellation: kit.lod === 2 ? 12 : 32,
      });
      disc.rotation.x = Math.PI / 2;
      disc.position = v(0, 0, depth / 2);
      pieces.add(disc, material);
    }
    if (kit.lod < 2)
      for (let hour = 0; hour < 12; hour++) {
        const a = (hour * Math.PI) / 6,
          mark = (r: number) => v(Math.sin(a) * r, Math.cos(a) * r, 0.08);
        pieces.beam(mark(diameter * 0.38), mark(diameter * 0.46), hour % 3 ? 0.02 : 0.035, 0.012, dark);
      }
    pieces.attach(dial);
    pivots.push(
      [0.27, 0.4].map((reach, i) => {
        const pivot = new Mesh('hall-belfry-clock-hand-pivot', kit.scene),
          hand = MeshBuilder.CreateBox(
            'hall-belfry-clock-hand',
            { width: i ? 0.028 : 0.042, height: diameter * reach, depth: 0.012 },
            kit.scene,
          );
        pivot.parent = dial;
        pivot.position.z = 0.09 + i * 0.012;
        keepWorldMatrixDynamic(pivot);
        hand.position.y = (diameter * reach) / 2;
        hand.material = dark;
        hand.parent = pivot;
        return pivot;
      }),
    );
  }
  let lastSecond = -1;
  const update = () => {
    const now = new Date(),
      second = Math.floor(now.getTime() / 1000);
    if (second === lastSecond) return;
    lastSecond = second;
    const minute = now.getMinutes() + now.getSeconds() / 60;
    // Seen from outside, +x of a dial is on the left.
    for (const [hours, minutes] of pivots) {
      hours!.rotation.z = (((now.getHours() % 12) + minute / 60) * Math.PI) / 6;
      minutes!.rotation.z = (minute * Math.PI) / 30;
    }
  };
  update();
  const observer = kit.scene.onBeforeRenderObservable.add(update);
  root.onDisposeObservable.addOnce(() => {
    kit.scene.onBeforeRenderObservable.remove(observer);
    pale.dispose();
    dark.dispose();
  });
}

const TOWER = { x: 0.12, z: -1.91, courses: 46 };
/** Level 2: a belfry of the ground floor's own stones, engaged in the gable from the ground up. */
function buildStoneBelfry(root: Mesh, kit: TimberThatch) {
  const plan = buildingPlan({
      id: 'hall-belfry',
      anchor: { cellX: 0, cellY: 0 },
      cells: [{ cellX: 0, cellY: 0 }],
      world: { widthCells: 32, heightCells: 32 },
      recipe: {
        ...HALL_RECIPE,
        id: 'hall-belfry',
        modules: [4, 4],
        courses: TOWER.courses,
        entrance: { ...HALL_RECIPE.entrance, enabled: false },
        windows: {},
        windowOpenings: [
          { face: '-z', level: 0, centre: 0, width: 1, sill: 5, courses: 5 },
          { face: '-z', level: 0, centre: 0, width: 1, sill: 16, courses: 5 },
          ...(['-x', '+x', '-z', '+z'] as const).map((face) => ({
            face,
            level: 0,
            centre: 0,
            width: 1,
            sill: 31,
            courses: 6,
          })),
        ],
        roof: { ...HALL_RECIPE.roof, style: 'flat-stone', overhang: 0, sideOverhang: 0, lengthExtraRatio: 0 },
      },
    }),
    tower = new Mesh('hall-stone-belfry', kit.scene);
  tower.parent = root;
  tower.position.set(TOWER.x, plan.base, TOWER.z);
  kit.build(tower, plan);
  glazeWindows(tower, plan);
  const pieces = new Pieces('hall-stone-belfry-trim', kit),
    half = plan.width / 2;
  // String courses under the dials and under the spire: cut stones like the walls', a little proud of them.
  const shades = [0.8, 0.76, 0.83, 0.78];
  for (const [y, height, out] of [
    [plan.height - 1.2, 0.09, 0.035],
    [plan.height + 0.05, 0.14, 0.06],
  ] as const)
    for (let turn = 0; turn < 4; turn++) {
      const angle = (turn * Math.PI) / 2,
        reach = half + out,
        depth = 0.14,
        // Each face stops short of the next one: no overlap at the corners.
        blocks = kit.lod === 2 ? 1 : 4,
        length = (2 * reach - depth) / blocks,
        at = (across: number) =>
          v(
            Math.cos(angle) * across + Math.sin(angle) * (reach - depth / 2),
            y,
            -Math.sin(angle) * across + Math.cos(angle) * (reach - depth / 2),
          );
      for (let i = 0; i < blocks; i++) {
        const stone = BuildingGeometry.box('hall-belfry-course', { width: length - 0.003, height, depth });
        stone.position = at(-reach + (i + 0.5) * length);
        stone.rotation.y = angle;
        pieces.add(stone, kit.stone);
        const shade = shades[(i + turn) % 4]!;
        stone.setVerticesData(
          'color',
          Array.from({ length: stone.getTotalVertices() }, () => [shade, shade, shade, 1]).flat(),
        );
      }
    }
  buildSpire(pieces, kit, v(0, plan.height + 0.17, 0), plan.width + 0.26, 2.15);
  pieces.attach(tower);
  buildDials(tower, kit, v(0, plan.height - 0.58, 0), half, 0.84);
}

/** The gable left as a stone terrace beside the glazed pavilion receives the same roof. */
function buildEndRoof(root: Mesh, kit: TimberThatch, eave: number) {
  const plan = buildingPlan({
      id: 'hall-end-roof',
      anchor: { cellX: 0, cellY: 0 },
      cells: [{ cellX: 0, cellY: 0 }],
      world: { widthCells: 32, heightCells: 32 },
      recipe: {
        ...HALL_RECIPE,
        modules: [11, 7],
        courses: 8,
        module: { length: 0.14, height: 0.07, thickness: 0.07, joint: 0.003 },
        entrance: { ...HALL_RECIPE.entrance, enabled: false },
        windows: {},
        roof: { ...HALL_RECIPE.roof, sideOverhang: 0.12, lengthExtraRatio: 0 },
      },
    }),
    roof = new Mesh('hall-end-roof', kit.scene);
  roof.parent = root;
  roof.position.set(0.35, eave - plan.height, 1.75);
  kit.buildRoof(roof, plan);
}

/** The whole proposal, at the place and on the footprint of today's hall. */
export function buildTownHallBelfry(root: Mesh, bare: TimberThatch, level: 1 | 2, paint: HallPaint): Mesh {
  const kit = paintedKit(bare, paint);
  if (level === 1) {
    const plan = buildingPlan({
        id: 'hall-belfry-body',
        anchor: { cellX: 0, cellY: 0 },
        cells: [
          { cellX: 0, cellY: 0 },
          { cellX: 0, cellY: 1 },
        ],
        world: { widthCells: 32, heightCells: 32 },
        recipe: HALL_RECIPE,
      }),
      body = new Mesh('hall-belfry-body', kit.scene);
    body.parent = root;
    body.position.y = plan.base;
    kit.build(body, plan);
    buildTimberBelfry(body, kit, plan.height);
  } else {
    buildTownHallMarket(root, kit, 'finished', kit.lod ? null : root);
    for (const mesh of root.getChildMeshes()) {
      // Its clock climbs into the belfry; its gallery takes the paint of the roofs.
      if (/^hall-market-wooden-clock/.test(mesh.name)) mesh.dispose();
      else if (mesh.name === 'market-dark-roof-slats') mesh.material = kit.boards;
    }
    buildStoneBelfry(root, kit);
    buildEndRoof(root, kit, 3.24);
  }
  for (const mesh of root.getChildMeshes()) mesh.isPickable = false;
  return root;
}

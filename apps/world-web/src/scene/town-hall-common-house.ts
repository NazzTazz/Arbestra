import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { BuildingGeometry } from './building-geometry';
import { buildingPlan, HALL_RECIPE, type BuildingRecipe } from './building-plan';
import { glazeWindows } from './frosted-glass';
import { paintedKit } from './painted-boards';
import { cutOpening, type HalfSpace } from './roof-opening';
import { keepWorldMatrixDynamic } from './static-transforms';
import { compactTimberBeamGeometry, stoneBlockGeometry, TimberThatch } from './timber-thatch';

/**
 * Workshop proposal (#104): the town hall as a common house. Stones, beams and boards of the
 * village, a hall on posts before its door, and the only blue roof around. The door is on -x.
 */

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Pieces of one mesh per material, as the kit makes them. */
class Pieces {
  readonly stone: StandardMaterial;
  readonly #batches = new Map<StandardMaterial, BuildingGeometry[]>();
  constructor(
    private readonly name: string,
    private readonly kit: TimberThatch,
  ) {
    this.stone = kit.stone;
  }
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

/** A body of the factory on the lot of the hall, `x` off its middle. */
function part(root: Mesh, kit: TimberThatch, name: string, recipe: BuildingRecipe, x: number, y: number) {
  const plan = buildingPlan({
      id: name,
      anchor: { cellX: 0, cellY: 0 },
      cells: [
        { cellX: 0, cellY: 0 },
        { cellX: 0, cellY: 1 },
      ],
      world: { widthCells: 32, heightCells: 32 },
      recipe,
    }),
    body = new Mesh(name, kit.scene);
  body.parent = root;
  body.position.set(x, y, 0);
  kit.build(body, plan);
  glazeWindows(body, plan);
  return { plan, body };
}

/** A gable to the front, across the roof of `main`, which opens to let it through. */
function crossGable(
  root: Mesh,
  kit: TimberThatch,
  main: ReturnType<typeof part>,
  gable: { width: number; front: number; closedAt: number },
  pieces: Pieces,
) {
  const slope = main.plan.recipe.roof.slope,
    tan = Math.tan((slope * Math.PI) / 180),
    eave = main.body.position.y + main.plan.height,
    plan = buildingPlan({
      id: 'common-house-gable',
      anchor: { cellX: 0, cellY: 0 },
      cells: [{ cellX: 0, cellY: 0 }],
      world: { widthCells: 32, heightCells: 32 },
      recipe: {
        ...HALL_RECIPE,
        modules: [gable.width, 5],
        courses: 8,
        entrance: { ...HALL_RECIPE.entrance, enabled: false },
        windows: {},
        roof: { ...HALL_RECIPE.roof, slope, sideOverhang: 0.16, lengthExtraRatio: 0 },
      },
    }),
    half = plan.width / 2,
    rise = half * tan,
    roof = new Mesh('common-house-gable', kit.scene);
  roof.parent = root;
  roof.position.set(gable.front + plan.depth / 2, eave - plan.height, 0);
  roof.rotation.y = Math.PI / 2;
  kit.buildRoof(roof, plan);
  // Boards lie 0.147 off their rafters.
  const lift = 0.147 / Math.cos((slope * Math.PI) / 180),
    // The gable stops where it meets the main roof: nobody sees what would run on beneath. Its frame is
    // turned a quarter, its z along the x of the house.
    behind = main.body.position.x - roof.position.x,
    ridge = plan.height + (main.plan.width / 2) * tan + lift;
  for (const mesh of roof.getChildMeshes(true) as Mesh[]) {
    cutOpening(mesh, [
      [0, 0, -1, roof.position.x - gable.closedAt - 0.03],
      [0, 1, -tan, ridge - behind * tan],
      [0, 1, tan, ridge + behind * tan],
    ]);
    // Nor does its ridge come out on the other slope.
    cutOpening(mesh, [[0, 0, -1, -behind]]);
  }
  // The triangle under the boards of the gable.
  const top = main.plan.height + rise + lift,
    wall = -main.plan.width / 2,
    opening = (x: number): HalfSpace[] => [
      [1, 0, 0, x],
      [0, -1, 0, 0.25 - main.plan.height],
      [0, 1, tan, top],
      [0, 1, -tan, top],
      [0, 0, 1, half + 0.12],
      [0, 0, -1, half + 0.12],
    ];
  for (const mesh of main.body.getChildMeshes(true) as Mesh[])
    if (mesh.material === kit.boards || mesh.material === kit.nails) cutOpening(mesh, opening(0));
    // The frame inside stays whole behind the weatherboards; only its eaves crossed the gable.
    else if (mesh.material === kit.wood) cutOpening(mesh, opening(wall - 0.01));
  // Weatherboards close the opening.
  const rows = kit.lod === 2 ? 3 : 8,
    height = (rise + 0.08) / rows;
  for (let row = 0; row < rows; row++) {
    const reach = half * (1 - ((row + 1) * height) / rise) + 0.14,
      y = eave + (row + 0.5) * height;
    pieces.beam(v(gable.closedAt, y, -reach), v(gable.closedAt, y, reach), 0.05, height - 0.004);
  }
  return { rise };
}

/** A row of posts along the front, braced under the beam they carry. */
function postRow(pieces: Pieces, x: number, posts: readonly number[], top: number) {
  const last = posts[posts.length - 1]!;
  for (const z of posts) {
    pieces.beam(v(x, 0.09, z), v(x, top, z), 0.13);
    pieces.beam(v(x, 0, z), v(x, 0.1, z), 0.22, 0.22, pieces.stone);
    for (const side of [-1, 1])
      if (Math.abs(z + side * 0.3) < last) pieces.beam(v(x, top - 0.34, z), v(x, top - 0.02, z + side * 0.32), 0.07);
  }
  pieces.beam(v(x, top + 0.07, posts[0]! - 0.1), v(x, top + 0.07, last + 0.1), 0.14);
}

/** Piers of cut stones, bonded like the walls. */
function stonePiers(pieces: Pieces, x: number, piers: readonly number[], top: number) {
  const { height, joint } = HALL_RECIPE.module,
    courses = Math.round(top / height),
    course = top / courses,
    side = 0.24;
  for (const z of piers)
    for (let row = 0; row < courses; row++) {
      const base = row === 0 || row === courses - 1 ? side + 0.08 : side,
        block = (across: number, width: number, depth: number, along: 'x' | 'z') => {
          const stone = BuildingGeometry.box('common-house-pier', {
            width: width - joint,
            height: course - joint,
            depth: depth - joint,
          });
          stone.position = v(x + (along === 'x' ? across : 0), (row + 0.5) * course, z + (along === 'z' ? across : 0));
          pieces.add(stone, pieces.stone);
        };
      // Whole blocks at the foot and the head, halves crossed between them.
      if (base > side) block(0, base, base, 'x');
      else
        for (const half of [-1, 1]) {
          if (row % 2) block((half * side) / 4, side / 2, side, 'x');
          else block((half * side) / 4, side, side / 2, 'z');
        }
    }
}

/** The village clock, on the boards of the gable. */
function buildClock(root: Mesh, kit: TimberThatch, at: Vector3, diameter: number) {
  const clock = new Mesh('common-house-clock', kit.scene),
    pieces = new Pieces('common-house-clock', kit),
    dark = new StandardMaterial('common-house-clock-dark', kit.scene);
  dark.diffuseColor = Color3.FromHexString('#2b2118');
  dark.specularColor = Color3.Black();
  clock.parent = root;
  clock.position = at;
  // Built facing +z, then turned to the front.
  clock.rotation.y = -Math.PI / 2;
  for (const [size, depth, material] of [
    [diameter + 0.09, 0.04, kit.wood],
    [diameter, 0.06, kit.stone],
  ] as const) {
    const disc = BuildingGeometry.cylinder('common-house-dial', {
      diameter: size,
      height: depth,
      tessellation: kit.lod === 2 ? 12 : 28,
    });
    disc.rotation.x = Math.PI / 2;
    disc.position = v(0, 0, depth / 2);
    pieces.add(disc, material);
  }
  if (kit.lod < 2)
    for (let hour = 0; hour < 12; hour++) {
      const a = (hour * Math.PI) / 6,
        mark = (r: number) => v(Math.sin(a) * r, Math.cos(a) * r, 0.064);
      pieces.beam(mark(diameter * 0.37), mark(diameter * 0.46), hour % 3 ? 0.016 : 0.03, 0.01, dark);
    }
  pieces.attach(clock);
  const hands = [0.27, 0.4].map((reach, i) => {
    const pivot = new Mesh('common-house-clock-hand-pivot', kit.scene),
      hand = MeshBuilder.CreateBox(
        'common-house-clock-hand',
        { width: i ? 0.022 : 0.034, height: diameter * reach, depth: 0.01 },
        kit.scene,
      );
    pivot.parent = clock;
    pivot.position.z = 0.074 + i * 0.01;
    keepWorldMatrixDynamic(pivot);
    hand.position.y = (diameter * reach) / 2;
    hand.material = dark;
    hand.parent = pivot;
    return pivot;
  });
  let lastSecond = -1;
  const update = () => {
    const now = new Date(),
      second = Math.floor(now.getTime() / 1000);
    if (second === lastSecond) return;
    lastSecond = second;
    const minute = now.getMinutes() + now.getSeconds() / 60;
    // Seen from outside, +x of the dial is on the left.
    hands[0]!.rotation.z = (((now.getHours() % 12) + minute / 60) * Math.PI) / 6;
    hands[1]!.rotation.z = (minute * Math.PI) / 30;
  };
  update();
  const observer = kit.scene.onBeforeRenderObservable.add(update);
  clock.onDisposeObservable.addOnce(() => {
    kit.scene.onBeforeRenderObservable.remove(observer);
    dark.dispose();
  });
}

/** A bench against the wall on each side of the door. */
function benches(pieces: Pieces) {
  for (const side of [-1, 1]) {
    pieces.beam(v(-0.74, 0.3, side * 0.95), v(-0.74, 0.3, side * 1.95), 0.24, 0.05);
    for (const z of [1.05, 1.85]) pieces.beam(v(-0.74, 0, side * z), v(-0.74, 0.28, side * z), 0.09);
  }
}

/** Level 1: a stone house, and a gabled porch where the village gathers. */
function buildFirst(root: Mesh, kit: TimberThatch) {
  const main = part(root, kit, 'common-house-body', { ...HALL_RECIPE, modules: [6, 16] }, 0.3, 0.02),
    pieces = new Pieces('common-house-porch', kit),
    front = -1.12,
    eave = main.plan.height + 0.02;
  crossGable(root, kit, main, { width: 5, front: front - 0.08, closedAt: -0.57 }, pieces);
  postRow(pieces, front, [-0.63, 0.63], eave - 0.14);
  for (const z of [-0.63, 0.63]) pieces.beam(v(front, eave - 0.07, z), v(-0.5, eave - 0.07, z), 0.12);
  benches(pieces);
  pieces.attach(root);
}

/** Level 2: the house gains a stone floor, carried over an open hall, and the clock in its gable. */
function buildSecond(root: Mesh, kit: TimberThatch) {
  const { plan: lower } = part(
      root,
      kit,
      'common-house-ground-floor',
      {
        ...HALL_RECIPE,
        modules: [6, 16],
        entrance: { ...HALL_RECIPE.entrance, width: 4, courses: 8 },
        roof: { ...HALL_RECIPE.roof, style: 'flat-stone', overhang: 0, sideOverhang: 0, lengthExtraRatio: 0 },
      },
      0.28,
      0.02,
    ),
    pieces = new Pieces('common-house-hall', kit),
    front = -1.12,
    // The floor stands on the last course of the ground floor: its slab, then its rim.
    floor = lower.height + 0.02 + 0.08 + HALL_RECIPE.module.height - 0.003,
    upper = part(
      root,
      kit,
      'common-house-floor',
      {
        ...HALL_RECIPE,
        id: 'common-house-floor',
        courses: 10,
        entrance: { ...HALL_RECIPE.entrance, enabled: false },
        windows: { '-x': [4], '+x': [4], '-z': [1], '+z': [1] },
        roof: { ...HALL_RECIPE.roof, slope: 42, sideOverhang: 0.24 },
      },
      0,
      floor,
    ),
    eave = floor + upper.plan.height,
    ends = upper.plan.depth / 2 - 0.07;
  // The hall: posts to the front, joists over it, their ends seen under the floor.
  stonePiers(pieces, front + 0.12, [-ends + 0.05, -0.8, 0.8, ends - 0.05], floor - 0.22);
  if (kit.lod < 2)
    for (let i = 0; i <= 12; i++) {
      const z = -ends + (i * 2 * ends) / 12;
      pieces.beam(v(front - 0.06, floor - 0.08, z), v(0.2, floor - 0.08, z), 0.1);
    }
  // The lintel of the piers and a belt of oak, set in the masonry and a little proud of it: no gap under the floor.
  pieces.beam(v(front + 0.08, floor - 0.11, -ends - 0.08), v(front + 0.08, floor - 0.11, ends + 0.08), 0.18, 0.22);
  for (const z of [-ends, ends]) pieces.beam(v(front, floor - 0.07, z), v(-front, floor - 0.07, z), 0.16);
  pieces.beam(v(-front - 0.07, floor - 0.07, -ends - 0.08), v(-front - 0.07, floor - 0.07, ends + 0.08), 0.16);
  benches(pieces);
  const { rise } = crossGable(root, kit, upper, { width: 7, front: front - 0.12, closedAt: front - 0.06 }, pieces);
  pieces.attach(root);
  buildClock(root, kit, v(front - 0.13, eave + rise * 0.36, 0), 0.52);
}

/** The whole proposal, on the footprint of today's hall. */
export function buildCommonHouse(root: Mesh, bare: TimberThatch, level: 1 | 2): Mesh {
  const kit = paintedKit(bare);
  if (level === 1) buildFirst(root, kit);
  else buildSecond(root, kit);
  for (const mesh of root.getChildMeshes()) mesh.isPickable = false;
  return root;
}

/**
 * Essai de l'atelier des places (ticket 37) : sol au pinceau, ancrages libres, accessoires, et des villageois qui
 * traversent. Page de développement uniquement, sans API ni base ; les règles viennent de packages/contracts/src/plazas.ts.
 */
import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  LoadAssetContainerAsync,
  Matrix,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexData,
  type AbstractMesh,
  type AssetContainer,
  type Material,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import {
  plazaAnchorDepth,
  plazaAnchorPosition,
  plazaAnchorTiles,
  plazaArrivalPoint,
  plazaBlockers,
  plazaBorder,
  plazaDefaultArrivals,
  plazaElementFits,
  plazaElementOrigin,
  plazaElementShape,
  plazaElementSpan,
  plazaFreeBorder,
  plazaJoinedPieces,
  plazaRecipeRefusal,
  plazaRouteSteps,
  plazaColumns,
  plazaRows,
  PLAZA_ARRIVALS_MOST,
  PLAZA_SIZES,
  PLAZA_SURFACES,
  PLAZA_TILES_PER_CELL,
  type PlazaAnchor,
  type PlazaArrival,
  type PlazaElementKind,
  type PlazaPoint,
  type PlazaRecipe,
  type PlazaRoute,
  type PlazaSize,
  type PlazaSurface,
  type PlazaTint,
  type VillageState,
} from '@arbestra/contracts';
import { benchStrip, blank, frenchGarden, maze, oracleSquare, parvis, standing } from './place-models';
import { demolitionTintedMaterial } from '../src/scene/demolition-tint';
import { InfrastructureRenderer } from '../src/scene/infrastructure-renderer';
import { OracleStatues } from '../src/scene/oracle-statue';
import { plazaFloorGeometry, tintedSurface } from '../src/scene/plaza-floor';
import { PlazaStroller, plazaCrossings, plazaPlace } from '../src/scene/plaza-stroll';
import { skyLight } from '../src/scene/sky-light';
import { brazierMasonry, VillageBraziers } from '../src/scene/village-braziers';
import { buildWorkerPresentation } from '../src/scene/worker-figure';
import { CELL_UNITS, WorldSpace } from '../src/scene/world-space';
import '../src/styles.css';
import { Hud } from '../src/ui/Hud';
import { PLAZA_TINT_NAMES, PlazaPalette, type PlazaMode, type PlazaTool, type PlazaView } from '../src/ui/PlazaPalette';
import { joinedModel } from './joined-models';
import { accessoryKit } from './kit-accessoires';

const FILES = import.meta.glob<string>('./assets/accessoires/*.glb', { query: '?url', import: 'default', eager: true });
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>('vue'),
  hud = createRoot(element('atelier'));
let view: PlazaView = { night: false, routes: true, anchors: false },
  mode: PlazaMode = 'floor',
  tool: PlazaTool = { kind: 'floor', surface: 'stone-1' },
  message = 'Chargement…';
const TILE = CELL_UNITS / PLAZA_TILES_PER_CELL,
  FLOOR = 0.03;

const engine = new Engine(canvas, true),
  scene = new Scene(engine);
const camera = new ArcRotateCamera('atelier', -Math.PI / 2 + 0.6, 0.75, 14, new Vector3(0, 0, 0), scene);
// The left button belongs to the tools; the right one turns around the square.
camera.attachControl(true, true, -1);
// The catalogue covers the bottom of the view.
camera.targetScreenOffset.y = camera.radius * 0.13;
camera.lowerRadiusLimit = 4;
camera.upperRadiusLimit = 40;
camera.upperBetaLimit = 1.45;
camera.minZ = 0.2;
camera.wheelDeltaPercentage = 0.02;
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
const daylight = new HemisphericLight('jour', new Vector3(-0.35, 1, -0.25), scene),
  sun = new DirectionalLight('soleil', new Vector3(-0.62, -1, 0.42), scene);
sun.diffuse = new Color3(1, 0.82, 0.58);
const plain = (name: string, colour: string, alpha = 1) => {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = Color3.FromHexString(colour);
  material.specularColor = Color3.Black();
  material.alpha = alpha;
  return material;
};
/** Marks of the workshop: the same by day and by night. */
const mark = (name: string, colour: string, alpha: number) => {
  const material = plain(name, colour, alpha);
  material.emissiveColor = Color3.FromHexString(colour);
  material.disableLighting = true;
  // Flat on the floor, drawn whichever way their triangles turn.
  material.backFaceCulling = false;
  return material;
};
const ground = MeshBuilder.CreateGround('sol', { width: 200, height: 200 }, scene);
const meadow = plain('herbe', '#526d40');
ground.material = meadow;
const marks = {
  anchor: mark('ancrage', '#7fc4ff', 0.45),
  closed: mark('ancrage-ferme', '#ff4a3a', 0.6),
  border: mark('bord-libre', '#ffb52e', 0.75),
  route: mark('trajet', '#fff3c4', 0.85),
  broken: mark('trajet-coupe', '#ff5a48', 0.9),
  shut: mark('arrivee-sans-entree', '#9aa3ad', 0.7),
};

const { asInGame, splash, jet } = accessoryKit(scene);
/** The model of the game, loaded with the page here. */
const statues = new OracleStatues(scene);
const shapes = new Map<string, { node: string; parts: Mesh[] }>();
let fountainMarks: TransformNode[] = [];
/** A shape with two materials comes as one mesh per material (`_primitive0`, `_primitive1`);
 * Blender numbers the copies of a shape (`.001`): the first one is enough. */
async function loadShapes(): Promise<void> {
  const materials = new Map<Material | null, StandardMaterial>();
  const containers = await Promise.all(
    [
      'essai-haies',
      'buisson-cube-pres',
      'buisson-quart-pres',
      'buisson-rond-pres',
      'bacs',
      'banc',
      'puits',
      'fontaine',
    ].map(
      (file): Promise<AssetContainer> =>
        LoadAssetContainerAsync(FILES[`./assets/accessoires/${file}.glb`]!, scene, {
          pluginExtension: '.glb',
          pluginOptions: { gltf: { useSRGBBuffers: false } },
        }),
    ),
  );
  for (const container of containers)
    for (const mesh of container.meshes) {
      if (!(mesh instanceof Mesh) || !mesh.getTotalVertices()) continue;
      const node = mesh.name.replace(/_primitive\d+$/, ''),
        shape = node.replace(/\.\d+$/, ''),
        known = shapes.get(shape) ?? { node, parts: [] };
      if (known.node !== node) continue;
      asInGame(mesh, materials);
      known.parts.push(mesh);
      shapes.set(shape, known);
    }
  fountainMarks = containers.at(-1)!.transformNodes.filter((node) => /^(eclat|jet)-/.test(node.name));
}

/** The four corners: quarter turns of a round piece there, and the way to the inside. */
function corners(size: PlazaSize) {
  const column = plazaColumns(size) - 1,
    row = plazaRows(size) - 1;
  return [
    { turns: 0, column, row, dx: -1, dy: -1 },
    { turns: 1, column: 0, row, dx: 1, dy: -1 },
    { turns: 2, column: 0, row: 0, dx: 1, dy: 1 },
    { turns: 3, column, row: 0, dx: -1, dy: 1 },
  ];
}
/** A hedge all around but for the middle cell of each side, a fire in each corner and fountains along the middle. */
function trial(size: PlazaSize): PlazaRecipe {
  const result = blank(size),
    [columns, rows] = [plazaColumns(size), plazaRows(size)];
  for (const { turns, column, row, dx, dy } of corners(size)) {
    result.anchors.push(standing('bush-quarter', column, row, turns));
    for (let i = 1; i < columns / 2 - 2; i++) result.anchors.push(standing('bush-cube', column + dx * i, row));
    for (let i = 1; i < rows / 2 - 2; i++) result.anchors.push(standing('bush-cube', column, row + dy * i));
    result.anchors.push(standing('brazier', column + dx * 2, row + dy * 2));
  }
  for (const cells of size.width > 5 ? [-2, 0, 2] : [0])
    result.anchors.push(standing('fountain', columns / 2 - 2 + cells * PLAZA_TILES_PER_CELL, rows / 2 - 2));
  return result;
}

/** Benches around a well, planters of both profiles with their square and round corners. */
function flowered(size: PlazaSize): PlazaRecipe {
  const result = blank(size),
    [columns, rows] = [plazaColumns(size), plazaRows(size)];
  for (const { turns, column, row, dx, dy } of corners(size)) {
    const kind = turns % 2 ? 'planter-high' : 'planter-low';
    result.anchors.push(standing(turns < 2 ? `${kind}-quarter` : kind, column, row, turns));
    for (let i = 1; i < columns / 2 - 2; i++) result.anchors.push(standing(kind, column + dx * i, row));
    for (let i = 1; i < rows / 2 - 2; i++) result.anchors.push(standing(kind, column, row + dy * i));
    // Against the planter that runs along x, looking at the middle of the square.
    for (let i = 1; i < columns / 2 - 3; i += 4)
      result.anchors.push(standing('bench', dx > 0 ? i : column - i - 1, row ? row - 2 : 1, row ? 3 : 1));
  }
  result.anchors.push(standing('well', columns / 2 - 1, rows / 2 - 1));
  return result;
}

/** Grass behind a hedge with a single opening, an earth path to the well, and benches along it. */
function park(size: PlazaSize): PlazaRecipe {
  const result = blank(size),
    [columns, rows] = [plazaColumns(size), plazaRows(size)],
    middle = columns / 2;
  result.floor = result.floor.map((_, index) => {
    const column = index % columns,
      row = Math.floor(index / columns),
      path = Math.abs(column + 0.5 - middle) < 1 && row < rows / 2,
      round = Math.hypot(column + 0.5 - middle, row + 0.5 - rows / 2) < 3;
    return path || round ? 'earth' : 'grass';
  });
  for (const { turns, column, row } of corners(size)) result.anchors.push(standing('bush-quarter', column, row, turns));
  for (let column = 1; column < columns - 1; column++) {
    if (column < middle - 2 || column >= middle + 2) result.anchors.push(standing('bush-cube', column, 0));
    result.anchors.push(standing('bush-cube', column, rows - 1));
  }
  for (let row = 1; row < rows - 1; row++)
    result.anchors.push(standing('bush-cube', 0, row), standing('bush-cube', columns - 1, row));
  result.anchors.push(standing('well', middle - 1, rows / 2 - 1));
  for (const column of [middle - 5, middle + 3])
    result.anchors.push(
      standing('bench', column, rows / 2 - 1, column < middle ? 0 : 2),
      standing('bush-round', column + (column < middle ? 0 : 1), 2),
    );
  return result;
}

/** A drawing in tints alone, as a player would paint it: one letter per tile, the far row first. */
const LETTERS: Record<string, PlazaTint> = { '.': 'light', v: 'moss', o: 'brick', j: 'ochre', d: 'dark' };
const CARROT = [
  'dddddddddddd',
  'd....v.v...d',
  'd..v.vvv.v.d',
  'd...vvvvv..d',
  'd...oooov..d',
  'd..oojoooo.d',
  'd..ooojooo.d',
  'd...oojoo..d',
  'd...ooooo..d',
  'd....ooo...d',
  'd.....o....d',
  'dddddddddddd',
];
function drawn(): PlazaRecipe {
  return {
    ...blank(PLAZA_SIZES[0]),
    tints: CARROT.toReversed().flatMap((row) => [...row].map((letter) => LETTERS[letter]!)),
  };
}

/** The drawing outlives the page: this browser keeps the last one. */
const KEPT = 'arbestra-essai-place';
function keptDrawing(): PlazaRecipe | null {
  try {
    const read = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as PlazaRecipe | null,
      // A drawing kept before 1 January 2027 has its benches on squares.
      kept = read && { ...read, anchors: read.anchors.map(benchStrip) },
      refusal = kept && plazaRecipeRefusal(kept);
    // A way still closed is part of a drawing in progress.
    if (!kept || (refusal && refusal !== 'PASSAGE_BLOCKED')) return null;
    // The pages compare sizes by identity.
    const size = PLAZA_SIZES.find(({ width, depth }) => width === kept.size.width && depth === kept.size.depth)!;
    return { ...kept, size };
  } catch {
    return null;
  }
}
/** Where the roads of the trial arrive, kept beside the drawing: they are no part of the square. */
const KEPT_ARRIVALS = `${KEPT}-arrivees`;
function keptArrivals(size: PlazaSize): PlazaArrival[] | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT_ARRIVALS) ?? 'null') as {
      width: number;
      depth: number;
      arrivals: PlazaArrival[];
    } | null;
    if (!kept || kept.width !== size.width || kept.depth !== size.depth || !Array.isArray(kept.arrivals)) return null;
    const sound = kept.arrivals.every(
      ({ side, offset }) =>
        [0, 1, 2, 3].includes(side) &&
        Number.isFinite(offset) &&
        Math.abs(offset) <= (side % 2 ? size.depth : size.width) / 2,
    );
    return sound && kept.arrivals.length <= PLAZA_ARRIVALS_MOST
      ? kept.arrivals.map(({ side, offset }) => ({ side, offset }))
      : null;
  } catch {
    return null;
  }
}
function keepDrawing(): void {
  const text = JSON.stringify(plaza),
    { width, depth } = plaza.size;
  canvas.dataset.recette = text;
  canvas.dataset.arrivees = JSON.stringify(arrivals);
  try {
    localStorage.setItem(KEPT, text);
    localStorage.setItem(KEPT_ARRIVALS, JSON.stringify({ width, depth, arrivals }));
  } catch {
    // No room, or not allowed: the drawing lasts as long as the page.
  }
}
let plaza = keptDrawing() ?? trial(PLAZA_SIZES[0]);
let arrivals: readonly PlazaArrival[] = keptArrivals(plaza.size) ?? plazaDefaultArrivals();
const renderer = new InfrastructureRenderer(scene),
  fires = new VillageBraziers(scene);
const stage = new TransformNode('place', scene);
let overlay = new TransformNode('calques', scene),
  blocked: ReadonlySet<number> = new Set(),
  /** The anchors in red. */
  closing: ReadonlySet<number> = new Set(),
  routes: PlazaRoute[] = [],
  /** Where one comes in from each arrival; null by a closed side. */
  doors: ReadonlyArray<PlazaPoint | null> = [];
const reds = new Map<Material, StandardMaterial>();
const reddened = (material: Material | null) => {
  if (!(material instanceof StandardMaterial)) return material;
  let red = reds.get(material);
  if (!red) reds.set(material, (red = demolitionTintedMaterial(material, 0.6)));
  return red;
};

/** The floor is the roads' own, in its tints. */
const space = new WorldSpace(32, 32, { cellX: 16, cellY: 16 }),
  floorMaterials = Object.fromEntries(
    PLAZA_SURFACES.map((surface) => [surface, surface === 'grass' ? meadow : renderer.materials[surface]!]),
  ) as Record<PlazaSurface, StandardMaterial>,
  floorColours = Object.fromEntries(
    Object.entries(floorMaterials).map(([surface, material]) => [surface, material.diffuseColor]),
  ) as Record<PlazaSurface, Color3>;
/** One band of the floor per cell of depth: a stroke redraws those it touches. */
let floorBands: Mesh[][] = [];
let drawnFloor: PlazaRecipe | null = null;
let floorStale = false;
function drawFloor(): void {
  floorStale = false;
  const started = performance.now(),
    before = drawnFloor?.size === plaza.size ? drawnFloor : null,
    corner = { cellX: 16 - plaza.size.width / 2, cellY: 16 - plaza.size.depth / 2 },
    perBand = plazaColumns(plaza.size) * PLAZA_TILES_PER_CELL,
    touched = new Set<number>();
  plaza.floor.forEach((surface, index) => {
    if (before && before.floor[index] === surface && before.tints[index] === plaza.tints[index]) return;
    // The row next to a band counts in the edges of its earth and its grass.
    const row = Math.floor(index / plazaColumns(plaza.size));
    for (const near of [row - 1, row, row + 1]) touched.add(Math.floor(near / PLAZA_TILES_PER_CELL));
  });
  if (!before) {
    for (const mesh of floorBands.flat()) mesh.dispose();
    floorBands = Array.from({ length: plaza.floor.length / perBand }, () => []);
  }
  for (const band of touched) {
    const old = floorBands[band];
    if (!old) continue;
    const from = band * PLAZA_TILES_PER_CELL,
      geometry = plazaFloorGeometry(plaza, corner, space, () => 0, false, floorColours, {
        from,
        to: from + PLAZA_TILES_PER_CELL,
      });
    for (const mesh of old) mesh.dispose();
    floorBands[band] = [...geometry].map(([surface, data]) => {
      const mesh = new Mesh(`sol-${surface}`, scene);
      data.applyToMesh(mesh);
      mesh.material = floorMaterials[surface];
      mesh.isPickable = false;
      return mesh;
    });
  }
  drawnFloor = plaza;
  canvas.dataset.solMs = (performance.now() - started).toFixed(1);
}

/** Stands where an element does (`plazaElementOrigin`). The glTF frame is the game's turned by half a turn: two
 * more quarters here. */
function holder({ x, y }: PlazaPoint, quarterTurns: number): TransformNode {
  const node = new TransformNode('emplacement', scene),
    root = new TransformNode('gltf', scene);
  node.parent = stage;
  node.position.set(x * CELL_UNITS, FLOOR, y * CELL_UNITS);
  node.rotation.y = (-(quarterTurns + 2) * Math.PI) / 2;
  root.parent = node;
  // What the glTF loader puts on its own root in a left-handed scene.
  root.rotation.y = Math.PI;
  root.scaling.z = -1;
  return root;
}
/** What stands on the square, by shape and place: a change only makes and removes what differs. */
let standingNow = new Map<string, { dispose: () => void }>(),
  standingBefore = standingNow;
function keep(key: string, make: () => { dispose: () => void }): void {
  const known = standingBefore.get(key);
  standingBefore.delete(key);
  standingNow.set(key, known ?? make());
}
function stand(shape: string, anchor: PlazaAnchor, quarterTurns: number, red: boolean, mirrored = false): void {
  const source = shapes.get(shape);
  if (!source) return console.warn(`Forme absente du banc : ${shape}`);
  keep([shape, anchor.column, anchor.row, anchor.span, anchor.depth, quarterTurns, red, mirrored].join(), () =>
    made(source, shape, anchor, quarterTurns, red, mirrored),
  );
}
function made(
  source: { parts: Mesh[] },
  shape: string,
  anchor: PlazaAnchor,
  quarterTurns: number,
  red: boolean,
  mirrored: boolean,
) {
  const root = holder(plazaElementOrigin(plaza.size, anchor), quarterTurns),
    top = root.parent!;
  if (mirrored) {
    // Across the diagonal through the round corner of the piece: x and z change places. A half turn, the
    // one the holder adds, leaves that line where it is.
    const mirror = new TransformNode('miroir', scene);
    mirror.parent = top;
    mirror.rotation.y = Math.PI / 2;
    mirror.scaling.x = -1;
    root.parent = mirror;
  }
  for (const part of source.parts) {
    const copy = part.clone(shape, root);
    copy.position.setAll(0);
    copy.rotationQuaternion = null;
    copy.rotation.setAll(0);
    copy.scaling.setAll(1);
    copy.setEnabled(true);
    if (red) copy.material = reddened(part.material);
  }
  return top;
}
/** The statue, already in the frame of the game. */
function statue(anchor: PlazaAnchor, quarterTurns: number, paint?: (material: Material | null) => Material | null) {
  const { root } = statues.create(quarterTurns, paint),
    { x, y } = plazaAnchorPosition(plaza.size, anchor);
  root.position.set(x * CELL_UNITS, FLOOR, y * CELL_UNITS);
  return root;
}
let drawnSize: PlazaSize | null = null;
let paintedBraziers: Array<{ mesh: AbstractMesh; material: Material | null }> = [];
function drawElements(): void {
  const resized = drawnSize !== plaza.size;
  drawnSize = plaza.size;
  if (resized) for (const old of standingNow.values()) old.dispose();
  standingBefore = resized ? new Map() : standingNow;
  standingNow = new Map();
  const at = new Map(plaza.anchors.map((anchor, index) => [`${anchor.column}:${anchor.row}`, { anchor, index }]));
  for (const { family, shape, column, row, quarterTurns } of plazaJoinedPieces(plaza)) {
    const { anchor, index } = at.get(`${column}:${row}`)!,
      // Half a turn leaves a straight piece the same: one in two, so that the flowers do not repeat.
      half = shape === 'cube-droit' && (column + row) % 2 ? 2 : 0;
    const { node, mirrored } = joinedModel(family, shape);
    stand(node, anchor, quarterTurns + half, closing.has(index), mirrored);
  }
  for (const { mesh, material } of paintedBraziers) if (!mesh.isDisposed()) mesh.material = material;
  paintedBraziers = [];
  fires.updatePoints(
    plaza.anchors.flatMap((anchor, index) => {
      if (anchor.element?.kind !== 'brazier') return [];
      const { x, y } = plazaAnchorPosition(plaza.size, anchor);
      return [
        { id: `${anchor.column}:${anchor.row}`, x: x * CELL_UNITS, y: FLOOR, z: y * CELL_UNITS, seed: (index % 7) / 7 },
      ];
    }),
  );
  plaza.anchors.forEach((anchor, index) => {
    const { element: held } = anchor,
      red = closing.has(index);
    if (held?.kind === 'bush-round') stand('buisson-rond-pres', anchor, held.quarterTurns, red);
    if (held?.kind === 'bench') stand('banc', anchor, held.quarterTurns, red);
    if (held?.kind === 'well') stand('puits', anchor, held.quarterTurns, red);
    if (held?.kind === 'oracle_statue')
      keep(['statue', anchor.column, anchor.row, anchor.span, held.quarterTurns, red].join(), () =>
        statue(anchor, held.quarterTurns, red ? reddened : undefined),
      );
    if (held?.kind === 'brazier' && red)
      for (const mesh of fires.meshesOf(`${anchor.column}:${anchor.row}`)) {
        paintedBraziers.push({ mesh, material: mesh.material });
        mesh.material = reddened(mesh.material);
      }
    if (held?.kind !== 'fountain') return;
    for (const part of ['fontaine-pierre', 'fontaine-eau-bassin', 'fontaine-eau-chute'])
      stand(part, anchor, held.quarterTurns, red);
    keep(['eau', anchor.column, anchor.row].join(), () => {
      const root = holder(plazaElementOrigin(plaza.size, anchor), held.quarterTurns),
        systems = fountainMarks.map((point) => {
          const node = new TransformNode(point.name, scene);
          node.parent = root;
          node.position.copyFrom(point.position);
          node.computeWorldMatrix(true);
          return (point.name.startsWith('jet-') ? jet : splash)(node.getAbsolutePosition().clone());
        });
      return {
        dispose: () => {
          root.parent!.dispose();
          for (const system of systems) system.dispose(false);
        },
      };
    });
  });
  for (const old of standingBefore.values()) old.dispose();
}
function square(anchor: PlazaAnchor, material: StandardMaterial, inset: number, height: number): Mesh {
  const mesh = MeshBuilder.CreateGround(
      'repere',
      { width: anchor.span * TILE - inset, height: plazaAnchorDepth(anchor) * TILE - inset },
      scene,
    ),
    { x, y } = plazaAnchorPosition(plaza.size, anchor);
  mesh.position.set(x * CELL_UNITS, height, y * CELL_UNITS);
  mesh.material = material;
  mesh.parent = overlay;
  return mesh;
}
/** What is drawn flat in one colour: every ribbon and disc of an overlay goes into one mesh, so that their
 * number does not weigh on a change. */
interface Ink {
  positions: number[];
  indices: number[];
}
const ink = (): Ink => ({ positions: [], indices: [] });
/** A flat ribbon along a route. */
function drawRoute({ positions, indices }: Ink, route: readonly PlazaPoint[]): void {
  const first = positions.length / 3;
  route.forEach((point, i) => {
    const a = route[Math.max(0, i - 1)]!,
      b = route[Math.min(route.length - 1, i + 1)]!,
      length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    for (const offset of [-0.035, 0.035])
      positions.push(
        (point.x - ((b.y - a.y) / length) * offset) * CELL_UNITS,
        FLOOR + 0.03,
        (point.y + ((b.x - a.x) / length) * offset) * CELL_UNITS,
      );
    const at = first + i * 2;
    if (i) indices.push(at - 2, at - 1, at, at - 1, at + 1, at);
  });
}
function drawDisc({ positions, indices }: Ink, centre: PlazaPoint, radius: number): void {
  const first = positions.length / 3,
    rim = 20;
  positions.push(centre.x * CELL_UNITS, FLOOR + 0.03, centre.y * CELL_UNITS);
  for (let i = 0; i < rim; i++) {
    const angle = (i / rim) * Math.PI * 2;
    positions.push(
      (centre.x + Math.cos(angle) * radius) * CELL_UNITS,
      FLOOR + 0.03,
      (centre.y + Math.sin(angle) * radius) * CELL_UNITS,
    );
    indices.push(first, first + 1 + i, first + 1 + ((i + 1) % rim));
  }
}
function drawInk({ positions, indices }: Ink, material: StandardMaterial): void {
  if (!indices.length) return;
  const mesh = new Mesh('trajets', scene),
    data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.parent = overlay;
}
/** Out of the square from a side, in the order of its border. */
const OUTWARDS = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
] as const;
/** How far out of the square an arrival is shown, in cells. */
const ARRIVAL_OUT = 0.16;
/** A disc just outside the edge where a road of the trial arrives, and the step from there to its door: along
 * the edge when something stands on the arrival. Grey by a side closed from end to end: a park may have some. */
function drawArrival(whole: Ink, shut: Ink, arrival: PlazaArrival, index: number): void {
  const out = OUTWARDS[arrival.side]!,
    outside = ({ x, y }: PlazaPoint) => ({ x: x + out.x * ARRIVAL_OUT, y: y + out.y * ARRIVAL_OUT }),
    point = plazaArrivalPoint(plaza.size, arrival),
    door = doors[index],
    from = outside(point);
  drawDisc(door ? whole : shut, from, index === heldArrival ? 0.13 : 0.1);
  if (door) drawRoute(whole, door.x === point.x && door.y === point.y ? [from, door] : [from, outside(door), door]);
}
/** The free border, where one comes in: a band along each stretch of it. None along a nook, which is closed. */
function drawFreeBorder(): void {
  const open = new Set(plazaFreeBorder(plaza).flat()),
    covered = { has: (tile: number) => !open.has(tile) };
  plazaBorder(plaza.size).forEach((tiles, side) => {
    const out = OUTWARDS[side]!,
      // A corner is on two sides: the long ones show it.
      [first, last] = side % 2 ? [1, tiles.length - 1] : [0, tiles.length];
    for (let from = first; from < last; from++) {
      if (covered.has(tiles[from]!)) continue;
      let to = from + 1;
      while (to < last && !covered.has(tiles[to]!)) to++;
      const long = (to - from) * TILE,
        along = ((from + to) / 2 / PLAZA_TILES_PER_CELL - tiles.length / PLAZA_TILES_PER_CELL / 2) * CELL_UNITS,
        edge = ((side % 2 ? plaza.size.width : plaza.size.depth) / 2) * CELL_UNITS - TILE / 4,
        band = MeshBuilder.CreateGround(
          'bord-libre',
          side % 2 ? { width: TILE / 2, height: long } : { width: long, height: TILE / 2 },
          scene,
        );
      band.position.set(out.x ? out.x * edge : along, FLOOR + 0.02, out.y ? out.y * edge : along);
      band.material = marks.border;
      band.isPickable = false;
      band.parent = overlay;
      from = to;
    }
  });
}
function drawOverlay(): void {
  overlay.dispose();
  overlay = new TransformNode('calques', scene);
  const whole = ink(),
    cut = ink(),
    shut = ink();
  if (view.routes)
    for (const { points } of routes)
      drawRoute(points.some((point) => blocked.has(tileAt(point) ?? -1)) ? cut : whole, points);
  if (view.routes || tool.kind === 'arrival')
    arrivals.forEach((arrival, index) => drawArrival(whole, shut, arrival, index));
  drawInk(whole, marks.route);
  drawInk(cut, marks.broken);
  drawInk(shut, marks.shut);
  if (!view.anchors) return;
  plaza.anchors.forEach((anchor, index) =>
    square(anchor, closing.has(index) ? marks.closed : marks.anchor, 0.08, FLOOR + 0.02),
  );
  drawFreeBorder();
}

/** The tile under a point given in cells from the centre, or null outside. */
function tileAt(point: PlazaPoint): number | null {
  const columns = plazaColumns(plaza.size),
    column = Math.floor((point.x + plaza.size.width / 2) * PLAZA_TILES_PER_CELL),
    row = Math.floor((point.y + plaza.size.depth / 2) * PLAZA_TILES_PER_CELL);
  return column < 0 || row < 0 || column >= columns || row >= plazaRows(plaza.size) ? null : row * columns + column;
}

interface Walker {
  body: Mesh;
  limbs: TransformNode[];
  waist: TransformNode;
  stroll: PlazaStroller;
}
const strollers: PlazaStroller[] = [],
  nowhere = plazaPlace(plaza);
const walkers: Walker[] = [0, 1, 2, 3, 4, 5].map((i) => {
  const body = buildWorkerPresentation(scene, 1),
    named = (suffix: string) => body.getDescendants().filter((node) => node.name.endsWith(suffix)) as TransformNode[];
  if (i % 3)
    for (const mesh of body.getChildMeshes())
      if (mesh.material?.name.startsWith('portrait-clothes'))
        mesh.material = plain('habit', ['', '#526e86', '#a95f47'][i % 3]!);
  return {
    body,
    limbs: [...named('-arm'), ...named('-leg')],
    waist: named('-waist')[0]!,
    stroll: (strollers[i] = new PlazaStroller(nowhere, strollers, i, 0.3 + 0.02 * i)),
  };
});
const soles = walkers[0]!.body.getHierarchyBoundingVectors(true).min.y;
/** They stroll, sit down and leave (plaza-stroll.ts). Seated, their hips rest on the bench. */
function walk({ body, limbs, waist, stroll }: Walker, seconds: number): void {
  stroll.update(seconds);
  body.setEnabled(stroll.visible);
  if (!stroll.visible) return;
  const { pose } = stroll;
  body.position.set(stroll.x * CELL_UNITS, FLOOR - soles + 0.03 * stroll.seated, stroll.y * CELL_UNITS);
  // The portrait faces −z.
  body.rotation.y = stroll.angle + pose.yaw + Math.PI;
  [pose.bL, pose.bR, pose.jL, pose.jR].forEach((angle, i) => (limbs[i]!.rotation.x = angle));
  waist.rotation.x = pose.buste;
}
const REFUSALS: Partial<Record<NonNullable<ReturnType<typeof plazaRecipeRefusal>>, string>> = {
  ANCHOR_OUTSIDE: 'Cela dépasse de la place.',
  ANCHOR_OVERLAP: 'La place est déjà prise ici.',
  ELEMENT_TOO_LARGE: 'Cet emplacement est trop petit pour cet accessoire.',
};
/** Whether the routes are to be worked out again: once per image, however many pieces a stroke puts down. */
let waysStale = false;
/** Milliseconds of routes per image: with eight arrivals there are up to thirty-two to work out. */
const WAYS_BUDGET_MS = 10;
/** The routes still to come for the square as it is, and those already worked out. */
let underWay: {
  steps: Generator<PlazaRoute, void, void>;
  found: PlazaRoute[];
  /** What they took so far: in all, over how many images, and in the longest of them. */
  ms: number;
  images: number;
  longest: number;
  /** What the start took, counted with the first image. */
  start: number;
} | null = null;
let place = nowhere;
/** The square changed: the villagers know at once where they can walk, and its routes start again. */
function startWays(): void {
  const started = performance.now();
  waysStale = false;
  place = plazaPlace(plaza, arrivals);
  ({ doors } = place);
  for (const stroller of strollers) stroller.settle(place);
  canvas.dataset.portes = JSON.stringify(doors);
  underWay = {
    steps: plazaRouteSteps(plaza, arrivals),
    found: [],
    ms: 0,
    images: 0,
    longest: 0,
    start: performance.now() - started,
  };
}
/** A few routes per image; once all are there, they are drawn and the villagers may take them. */
function stepWays(): void {
  if (!underWay) return;
  const started = performance.now(),
    { steps, found } = underWay;
  let done = false;
  while (!done && performance.now() - started < WAYS_BUDGET_MS) {
    const step = steps.next();
    if (step.done) done = true;
    else found.push(step.value);
  }
  if (done) {
    routes = found;
    place.crossings = plazaCrossings(routes);
    drawOverlay();
  }
  const spent = performance.now() - started + underWay.start;
  underWay.start = 0;
  underWay.ms += spent;
  underWay.images++;
  underWay.longest = Math.max(underWay.longest, spent);
  if (!done) return;
  canvas.dataset.trajetsMs = underWay.ms.toFixed(1);
  canvas.dataset.trajetsImages = String(underWay.images);
  canvas.dataset.trajetsImageMs = underWay.longest.toFixed(1);
  canvas.dataset.trajets = String(routes.length);
  underWay = null;
}
/** Why something is red, and what to do about it: nothing when the square is sound. */
function closure(): string {
  if (!closing.size) return '';
  // No way in left: what is red closed the last one. A corner tile shut in alone is none.
  if (plazaFreeBorder(plaza).every((side) => !side.length))
    return 'Cette place n’a plus d’entrée. Ouvrez un passage sur un bord.';
  return closing.size > 1
    ? 'Les accessoires en rouge enferment une partie de la place. Déplacez-les ou laissez un passage.'
    : 'L’accessoire en rouge enferme une partie de la place. Déplacez-le ou laissez un passage.';
}
function show(refusal = ''): void {
  const started = performance.now();
  closing = new Set(plazaBlockers(plaza));
  blocked = new Set(
    plaza.anchors.flatMap((anchor, index) => (closing.has(index) ? plazaAnchorTiles(plaza.size, anchor) : [])),
  );
  drawElements();
  waysStale = true;
  message = refusal || closure();
  canvas.dataset.poseMs = (performance.now() - started).toFixed(1);
  canvas.dataset.fermes = String(closing.size);
  keepDrawing();
  drawHud();
}

const covering = (index: number) =>
  plaza.anchors.findIndex((anchor) => plazaAnchorTiles(plaza.size, anchor).includes(index));
/** An anchor of this shape under the pointer, whose exact place decides for the wide ones. */
function anchorAt(point: PlazaPoint, shape: Pick<PlazaAnchor, 'span' | 'depth'>): PlazaAnchor {
  const start = (v: number, cells: number, tiles: number) =>
    Math.round((v + cells / 2) * PLAZA_TILES_PER_CELL - tiles / 2);
  return {
    column: start(point.x, plaza.size.width, shape.span),
    row: start(point.y, plaza.size.depth, plazaAnchorDepth(shape)),
    ...shape,
  };
}
const refusalOf = (anchor: PlazaAnchor) =>
  anchor.column < 0 ||
  anchor.row < 0 ||
  anchor.column >= plazaColumns(plaza.size) ||
  anchor.row >= plazaRows(plaza.size)
    ? 'ANCHOR_OUTSIDE'
    : plazaRecipeRefusal({ ...plaza, anchors: [...plaza.anchors, anchor] });
function tryAnchor(anchor: PlazaAnchor): string {
  const refusal = refusalOf(anchor);
  // A closed way is shown, not refused: the red says which accessory to move.
  if (refusal && refusal !== 'PASSAGE_BLOCKED') return REFUSALS[refusal] ?? refusal;
  plaza = { ...plaza, anchors: [...plaza.anchors, anchor] };
  return '';
}
const fronted = (kind: PlazaElementKind) => kind === 'bench' || kind === 'oracle_statue';
const turnable = (kind: PlazaElementKind) => fronted(kind) || kind === 'well' || kind.endsWith('-quarter');
/** Quarter turns given with R to what is about to be put down. */
let spin = 0;
/** A quarter turns its round side outwards, a bench or a statue looks at the middle; R then turns them. */
function facing(kind: PlazaElementKind, { x, y }: PlazaPoint): number {
  const alone = fronted(kind)
    ? Math.abs(x) > Math.abs(y)
      ? x > 0
        ? 2
        : 0
      : y > 0
        ? 3
        : 1
    : x > 0
      ? y > 0
        ? 0
        : 3
      : y > 0
        ? 1
        : 2;
  return turnable(kind) ? (alone + spin) % 4 : alone;
}
/** Turns what stands on an anchor by a quarter. A bench takes its strip along: the new one starts on the same
 * tile, and must be free. Says why when it cannot. */
function turn(index: number): string {
  const anchor = plaza.anchors[index]!,
    element = { ...anchor.element!, quarterTurns: (anchor.element!.quarterTurns + 1) % 4 },
    turned: PlazaAnchor = plazaElementFits(anchor, element)
      ? { ...anchor, element }
      : { column: anchor.column, row: anchor.row, ...plazaElementShape(element.kind, element.quarterTurns), element },
    anchors = plaza.anchors.with(index, turned),
    refusal = plazaRecipeRefusal({ ...plaza, anchors });
  // A closed way is shown, not refused.
  if (refusal && refusal !== 'PASSAGE_BLOCKED') return REFUSALS[refusal] ?? refusal;
  plaza = { ...plaza, anchors };
  return '';
}
function use(point: PlazaPoint, first: boolean): void {
  const index = tileAt(point);
  if (index === null || mode === 'models' || tool.kind === 'arrival') return;
  // Two brushes: one changes the surface and keeps the tint, the other does the reverse.
  if (tool.kind === 'floor' || tool.kind === 'tint') {
    if (tool.kind === 'floor' ? plaza.floor[index] === tool.surface : plaza.tints[index] === tool.tint) return;
    plaza =
      tool.kind === 'floor'
        ? { ...plaza, floor: plaza.floor.with(index, tool.surface) }
        : { ...plaza, tints: plaza.tints.with(index, tool.tint) };
    keepDrawing();
    // A fast stroke crosses several tiles between two images: one drawing for all.
    floorStale = true;
    return;
  }
  const there = covering(index);
  if (tool.kind === 'erase') {
    if (there < 0) return;
    plaza = { ...plaza, anchors: plaza.anchors.filter((_, i) => i !== there) };
    return show();
  }
  const kind = tool.element,
    held = plaza.anchors[there],
    element = { kind, quarterTurns: facing(kind, point) };
  if (!held) return show(tryAnchor({ ...anchorAt(point, plazaElementShape(kind, element.quarterTurns)), element }));
  // A click on the same element turns it.
  if (held.element?.kind === kind) return first && turnable(kind) ? show(turn(there)) : undefined;
  if (!plazaElementFits(held, element)) return show(first ? REFUSALS.ELEMENT_TOO_LARGE : '');
  plaza = { ...plaza, anchors: plaza.anchors.with(there, { ...held, element }) };
  show();
}

const cursor = MeshBuilder.CreateGround('curseur', { width: 1, height: 1 }, scene);
cursor.material = mark('curseur', '#ffffff', 0.35);
cursor.setEnabled(false);
function pointed(event: PointerEvent): PlazaPoint | null {
  const box = canvas.getBoundingClientRect(),
    ray = scene.createPickingRay(event.clientX - box.left, event.clientY - box.top, Matrix.Identity(), camera);
  if (ray.direction.y >= 0) return null;
  const distance = (FLOOR - ray.origin.y) / ray.direction.y;
  return {
    x: (ray.origin.x + ray.direction.x * distance) / CELL_UNITS,
    y: (ray.origin.z + ray.direction.z * distance) / CELL_UNITS,
  };
}
/** What a click would put down, seen through: its model, the way it looks, and red where it cannot stand. */
const GHOSTS: Record<Exclude<PlazaElementKind, 'oracle_statue'>, string> = {
  'bush-cube': 'buisson-cube-seul-pres',
  'bush-quarter': 'buisson-quart-seul-pres',
  'bush-round': 'buisson-rond-pres',
  'planter-low': 'bac-bas-cube-seul-pres',
  'planter-low-quarter': 'bac-bas-quart-seul-pres',
  'planter-high': 'bac-haut-cube-seul-pres',
  'planter-high-quarter': 'bac-haut-quart-seul-pres',
  bench: 'banc',
  well: 'puits',
  fountain: 'fontaine-pierre',
  brazier: 'brasero',
};
const veils = new Map<Material, StandardMaterial>();
function veiled(material: Material | null, red: boolean): Material | null {
  const source = red ? reddened(material) : material;
  if (!(source instanceof StandardMaterial)) return source;
  let veil = veils.get(source);
  if (!veil) {
    // Shares the textures: a plain clone would copy them.
    veil = demolitionTintedMaterial(source);
    veil.diffuseColor = source.diffuseColor;
    veil.ambientColor = source.ambientColor;
    veil.alpha = 0.6;
    // Only the near faces show through, not the inside of the model.
    veil.needDepthPrePass = true;
    veils.set(source, veil);
  }
  return veil;
}
let ghost: TransformNode | null = null,
  ghostOf: { plaza: PlazaRecipe; key: string } | null = null;
function drawGhost(): void {
  const index = aim && tileAt(aim),
    kind = tool.kind === 'element' ? tool.element : null;
  let anchor: PlazaAnchor | null = null,
    red = false;
  const quarterTurns = aim && kind ? facing(kind, aim) : 0;
  if (aim && index !== null && kind && mode === 'elements' && !pressed) {
    const held = plaza.anchors[covering(index)],
      fits = !held || plazaElementFits(held, { kind, quarterTurns });
    // On bare floor, the anchor it would make: a strip for a bench, turned as it is.
    if (held?.element?.kind !== kind)
      anchor = held && fits ? held : anchorAt(aim, plazaElementShape(kind, quarterTurns));
    red = !fits;
  }
  const key = anchor ? [kind, anchor.column, anchor.row, anchor.span, anchor.depth, quarterTurns, red].join(':') : '';
  canvas.dataset.fantome = key;
  if (ghostOf?.plaza === plaza && ghostOf.key === key) return;
  ghostOf = { plaza, key };
  ghost?.dispose();
  ghost = null;
  if (!anchor || !kind) return;
  if (!red && !plaza.anchors.includes(anchor)) red = !!refusalOf({ ...anchor, element: { kind, quarterTurns } });
  if (kind === 'oracle_statue') {
    ghost = statue(anchor, quarterTurns, (material) => veiled(material, red));
    return;
  }
  const root = holder(plazaElementOrigin(plaza.size, anchor, { kind, quarterTurns }), quarterTurns);
  ghost = root.parent as TransformNode;
  ghost.parent = null;
  for (const part of shapes.get(GHOSTS[kind])?.parts ?? []) {
    // The twigs are cut out of flat cards: seen through, they turn pale and hide the leaves.
    if (part.material?.name.includes('rameaux')) continue;
    const copy = part.clone('fantome', root);
    copy.position.setAll(0);
    copy.rotationQuaternion = null;
    copy.rotation.setAll(0);
    copy.scaling.setAll(1);
    copy.setEnabled(true);
    copy.isPickable = false;
    copy.material = veiled(part.material, red);
  }
}
/** The tiles a click would take: the strip of a bench as it is turned, not a square. */
function drawCursor(): void {
  cursor.setEnabled(!!aim && mode !== 'models');
  if (!aim) return;
  const shape =
      tool.kind === 'element' ? plazaElementShape(tool.element, facing(tool.element, aim)) : { span: 1 as const },
    { x, y } = plazaAnchorPosition(plaza.size, anchorAt(aim, shape));
  cursor.scaling.set(shape.span * TILE, 1, plazaAnchorDepth(shape) * TILE);
  cursor.position.set(x * CELL_UNITS, FLOOR + 0.04, y * CELL_UNITS);
}
/** Where the stroke is, so that a fast one leaves no gap. */
let last: PlazaPoint | null = null,
  aim: PlazaPoint | null = null,
  pressed = false;
/** One stroke is one step back: the square, and the arrivals of its trial. */
interface Drawing {
  plaza: PlazaRecipe;
  arrivals: readonly PlazaArrival[];
}
const drawing = (): Drawing => ({ plaza, arrivals });
let before = drawing();
const HISTORY = 100,
  history: Drawing[] = [];
function remember(previous: Drawing): void {
  if (previous.plaza === plaza && previous.arrivals === arrivals) return;
  history.push(previous);
  if (history.length > HISTORY) history.shift();
  drawHud();
}
function undo(): void {
  const previous = pressed ? undefined : history.pop();
  if (!previous) return;
  const resized = plaza.size !== previous.plaza.size;
  ({ plaza, arrivals } = previous);
  if (resized) frame();
  drawFloor();
  show();
  drawGhost();
}

/** The arrival under the pointer or in hand, by its place in the list; −1 for none. */
let heldArrival = -1,
  /** Whether the arrival in hand was just put down or has moved: a plain click on one takes it away. */
  carried = false;
/** The place on the outline nearest to a point, by eighths of a cell; null too far from the edge. */
function arrivalAt(point: PlazaPoint): PlazaArrival | null {
  const [halfWidth, halfDepth] = [plaza.size.width / 2, plaza.size.depth / 2],
    x = Math.min(halfWidth, Math.max(-halfWidth, point.x)),
    y = Math.min(halfDepth, Math.max(-halfDepth, point.y)),
    away = [y + halfDepth, halfWidth - x, halfDepth - y, x + halfWidth],
    side = away.indexOf(Math.min(...away));
  if (Math.hypot(point.x - x, point.y - y) + away[side]! > 0.6) return null;
  // Never on a corner: it belongs to two sides.
  const most = (side % 2 ? halfDepth : halfWidth) - 0.125;
  return { side, offset: Math.min(most, Math.max(-most, Math.round((side % 2 ? y : x) * 8) / 8)) };
}
/** The arrival a spot of the outline falls on. */
function arrivalNear(spot: PlazaArrival): number {
  const at = plazaArrivalPoint(plaza.size, spot);
  return arrivals.findIndex((each) => {
    const point = plazaArrivalPoint(plaza.size, each);
    return Math.hypot(point.x - at.x, point.y - at.y) < 0.2;
  });
}
function setArrivals(next: readonly PlazaArrival[]): void {
  arrivals = next;
  waysStale = true;
  keepDrawing();
}
/** The arrivals tool: a click on the edge puts one down, a drag moves it, a click on one takes it away. */
function pressArrival(point: PlazaPoint): void {
  const spot = arrivalAt(point);
  if (!spot) return;
  pressed = true;
  before = drawing();
  heldArrival = arrivalNear(spot);
  carried = heldArrival < 0;
  if (heldArrival >= 0) return;
  if (arrivals.length >= PLAZA_ARRIVALS_MOST) {
    pressed = false;
    message = `Pas plus de ${PLAZA_ARRIVALS_MOST} arrivées : retirez-en une d’abord.`;
    return drawHud();
  }
  heldArrival = arrivals.length;
  setArrivals([...arrivals, spot]);
}
function aimArrival(point: PlazaPoint | null): void {
  const spot = point && arrivalAt(point);
  aim = null;
  drawGhost();
  cursor.setEnabled(!!spot);
  if (spot) {
    const { x, y } = plazaArrivalPoint(plaza.size, spot),
      out = OUTWARDS[spot.side]!;
    cursor.scaling.set(TILE, 1, TILE);
    cursor.position.set((x + out.x * ARRIVAL_OUT) * CELL_UNITS, FLOOR + 0.04, (y + out.y * ARRIVAL_OUT) * CELL_UNITS);
  }
  if (!pressed) {
    const over = spot ? arrivalNear(spot) : -1;
    if (over === heldArrival) return;
    heldArrival = over;
    return drawOverlay();
  }
  const now = arrivals[heldArrival];
  if (!spot || !now || (spot.side === now.side && spot.offset === now.offset)) return;
  // Never two on the same spot.
  if (arrivals.some((each, index) => index !== heldArrival && each.side === spot.side && each.offset === spot.offset))
    return;
  carried = true;
  setArrivals(arrivals.map((each, index) => (index === heldArrival ? spot : each)));
}
function dropArrival(index: number): void {
  if (!arrivals[index]) return;
  heldArrival = -1;
  setArrivals(arrivals.filter((_, i) => i !== index));
}
canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || mode === 'models') return;
  const point = pointed(event);
  if (!point) return;
  if (tool.kind === 'arrival') return pressArrival(point);
  pressed = true;
  before = drawing();
  last = point;
  use(point, true);
});
canvas.addEventListener('pointermove', (event) => {
  if (tool.kind === 'arrival' && mode !== 'models') return aimArrival(pointed(event));
  const point = pointed(event),
    index = point && tileAt(point);
  aim = index === null ? null : point;
  drawGhost();
  drawCursor();
  if (!point || index === null) return;
  // Dragging repeats a small tool on each new tile, never a fountain or a bench.
  if (!pressed || !last || (tool.kind === 'element' && plazaElementSpan(tool.element) > 1)) return;
  const from = last,
    steps = Math.ceil(Math.hypot(point.x - from.x, point.y - from.y) * PLAZA_TILES_PER_CELL * 2);
  let done = tileAt(from);
  for (let i = 1; i <= steps; i++) {
    const at = { x: from.x + ((point.x - from.x) * i) / steps, y: from.y + ((point.y - from.y) * i) / steps },
      tile = tileAt(at);
    if (tile === done) continue;
    done = tile;
    use(at, false);
  }
  last = point;
});
canvas.addEventListener('pointerleave', () => {
  aim = null;
  cursor.setEnabled(false);
  drawGhost();
});
const release = () => {
  if (!pressed) return;
  pressed = false;
  if (tool.kind === 'arrival' && !carried) dropArrival(heldArrival);
  remember(before);
  drawGhost();
};
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);
window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (key === 'z' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    undo();
  }
  if (event.ctrlKey || event.metaKey || event.repeat || pressed || mode !== 'elements') return;
  if (tool.kind === 'arrival') {
    if (key !== 'delete' || heldArrival < 0) return;
    before = drawing();
    dropArrival(heldArrival);
    return remember(before);
  }
  const tile = aim && tileAt(aim);
  if (key === 'delete' && tile !== null) {
    const there = covering(tile);
    if (there < 0) return;
    before = drawing();
    plaza = { ...plaza, anchors: plaza.anchors.filter((_, i) => i !== there) };
    show();
    remember(before);
    return drawGhost();
  }
  if (key !== 'r') return;
  // What is about to be put down turns first, then what already stands there.
  if (ghost && tool.kind === 'element' && turnable(tool.element)) {
    spin = (spin + 1) % 4;
    drawCursor();
    return drawGhost();
  }
  if (tile === null) return;
  const index = covering(tile),
    standingThere = plaza.anchors[index]?.element;
  if (!standingThere || !turnable(standingThere.kind)) return;
  before = drawing();
  show(turn(index));
  remember(before);
});

/** Each page takes back its last tool. */
const lastTool: Record<PlazaMode, PlazaTool> = {
  floor: tool,
  elements: { kind: 'element', element: 'bush-cube' },
  models: tool,
};
/** Among the models there is nothing to draw: the left button turns around the square too. */
function chooseMode(next: PlazaMode): void {
  mode = next;
  tool = lastTool[next];
  const pointers = camera.inputs.attached.pointers!;
  pointers.detachControl();
  (pointers as unknown as { buttons: number[] }).buttons = next === 'models' ? [0, 1, 2] : [1, 2];
  camera.inputs.attachInput(pointers);
  drawGhost();
  drawHud();
}
const swatch = (surface: PlazaSurface, tint: PlazaTint) => tintedSurface(floorColours[surface], tint).toHexString(),
  models = (size: PlazaSize) => [
    { name: 'Vide', recipe: blank(size) },
    { name: 'À fontaine', recipe: trial(size) },
    { name: 'Fleurie', recipe: flowered(size) },
    { name: 'Parc', recipe: park(size) },
    ...(size === PLAZA_SIZES[6] ? [{ name: 'Parvis', recipe: parvis() }] : []),
    ...(size === PLAZA_SIZES[1] ? [{ name: 'Jardin à la française', recipe: frenchGarden() }] : []),
    ...(size === PLAZA_SIZES[4] ? [{ name: 'Labyrinthe', recipe: maze() }] : []),
    ...(size === PLAZA_SIZES[0]
      ? [
          { name: 'Place de l’Oracle', recipe: oracleSquare() },
          { name: 'Carotte', recipe: drawn() },
        ]
      : []),
  ],
  HINTS: Record<PlazaMode, () => string> = {
    models: () => 'Choisissez un point de départ · « Annuler » rend votre place',
    floor: () =>
      tool.kind === 'tint'
        ? `Teinte ${PLAZA_TINT_NAMES[tool.tint].toLowerCase()} · glissez pour peindre · clic droit : tourner la vue`
        : 'Glissez pour peindre · clic droit : tourner la vue',
    elements: () =>
      tool.kind === 'erase'
        ? 'Cliquez ou glissez sur ce qui part'
        : tool.kind === 'arrival'
          ? 'Arrivées d’essai : cliquez sur le bord pour en poser une · glissez pour la déplacer · cliquez dessus pour la retirer'
          : 'Cliquez pour poser · R : tourner · Suppr : retirer · clic droit : tourner la vue',
  };
/** The bar of the game under the catalogue, with sample figures: this page has no village. */
const sample = {
    world: { id: 'essai', name: 'Atelier' },
    serverTime: new Date(0).toISOString(),
    village: {
      id: 'essai',
      name: 'Essai de place',
      wood: 1240,
      carrots: 386,
      woodProductionPerHour: 0,
      resources: [
        { code: 'timber', amount: 210 },
        { code: 'stone', amount: 645 },
        { code: 'cut-stone', amount: 92 },
      ],
      population: { total: 24, housingCapacity: 30, available: 6 },
      accomplishments: [],
    },
  } as unknown as VillageState,
  nothing = () => {},
  bar = createElement(Hud, {
    state: sample,
    displayedWood: sample.village.wood,
    notifications: [],
    onPopulation: nothing,
    onJournal: nothing,
    devOpen: false,
    devActive: false,
    onDev: nothing,
  });
function drawHud(): void {
  const palette = createElement(PlazaPalette, {
    mode,
    tool,
    view,
    models,
    recipe: plaza,
    status: message || HINTS[mode](),
    closed: canvas.dataset.fermes !== undefined && canvas.dataset.fermes !== '0',
    canUndo: history.length > 0,
    swatch,
    onMode: chooseMode,
    onTool: (next) => {
      if (next.kind === 'element' && turnable(next.element)) spin = 0;
      lastTool[mode] = tool = next;
      show();
    },
    onView: (next) => {
      view = next;
      showLight();
      show();
    },
    onModel: (recipe) => {
      const previous = drawing();
      plaza = recipe;
      // Another drawing: its trial starts again from the middle of each side.
      arrivals = plazaDefaultArrivals();
      if (previous.plaza.size !== recipe.size) frame();
      drawFloor();
      show();
      remember(previous);
    },
    onUndo: undo,
  });
  hud.render(createElement(Fragment, null, palette, bar));
}
/** The whole square in view, whatever its size. */
function frame(): void {
  camera.radius = 8 + 2.4 * plaza.size.width;
  camera.targetScreenOffset.y = camera.radius * 0.13;
}
function showLight(): void {
  // By night, the light and the image settings of the village: what is judged here is what will be seen there.
  const night = skyLight(-1, 0),
    image = scene.imageProcessingConfiguration;
  daylight.diffuse = view.night ? new Color3(...night.ambientColor) : new Color3(0.92, 0.94, 0.79);
  daylight.groundColor = view.night ? new Color3(...night.groundColor) : new Color3(0.18, 0.22, 0.14);
  daylight.intensity = view.night ? night.ambient : 0.62;
  sun.intensity = view.night ? night.sun : 0.5;
  image.exposure = view.night ? 0.92 : 1;
  image.contrast = view.night ? 1.18 : 1;
  scene.clearColor = view.night ? new Color4(0.03, 0.05, 0.08, 1) : new Color4(0.55, 0.68, 0.74, 1);
}
window.addEventListener('resize', () => engine.resize());

showLight();
drawFloor();
drawHud();
await Promise.all([loadShapes(), statues.load()]);
// The ghost of a brazier: the game's own masonry.
const masonry = brazierMasonry(scene, plain('brasero', '#c4c7cb'), 'brasero');
masonry.setEnabled(false);
shapes.set('brasero', { node: 'brasero', parts: [masonry] });
frame();
show();
scene.onBeforeRenderObservable.add(() => {
  const now = performance.now();
  if (floorStale) drawFloor();
  if (waysStale) startWays();
  stepWays();
  fires.animate(now, view.night, 1);
  for (const walker of walkers) walk(walker, Math.min(0.1, engine.getDeltaTime() / 1000));
});
engine.runRenderLoop(() => scene.render());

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
  type AbstractMesh,
  type AssetContainer,
  type Material,
  type ParticleSystem,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import {
  plazaAnchorPosition,
  plazaAnchorTiles,
  plazaBlockers,
  plazaElementSpan,
  plazaEntrances,
  plazaFloor,
  plazaJoinedPieces,
  plazaRecipeRefusal,
  plazaRoutes,
  plazaSide,
  plazaTints,
  PLAZA_ELEMENT_WIDTHS,
  PLAZA_TILES_PER_CELL,
  type PlazaAnchor,
  type PlazaAnchorSpan,
  type PlazaElementKind,
  type PlazaJoinedFamily,
  type PlazaPoint,
  type PlazaRecipe,
  type PlazaSize,
  type PlazaTint,
  type RoadCellSurface,
} from '@arbestra/contracts';
import { demolitionTintedMaterial } from '../src/scene/demolition-tint';
import { InfrastructureRenderer } from '../src/scene/infrastructure-renderer';
import { plazaFloorGeometry, tintedSurface } from '../src/scene/plaza-floor';
import { VillageBraziers } from '../src/scene/village-braziers';
import { buildWorkerPresentation } from '../src/scene/worker-figure';
import { newPose, walkPose } from '../src/scene/worker-gestures';
import { CELL_UNITS, WorldSpace } from '../src/scene/world-space';
import '../src/styles.css';
import { PlazaPalette, type PlazaMode, type PlazaTool, type PlazaView } from '../src/ui/PlazaPalette';
import { accessoryKit } from './kit-accessoires';

const FILES = import.meta.glob<string>('./assets/accessoires/*.glb', { query: '?url', import: 'default', eager: true });
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>('vue'),
  hud = createRoot(element('atelier'));
let view: PlazaView = { night: false, routes: true, anchors: false },
  mode: PlazaMode = 'draw',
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
camera.targetScreenOffset.y = 1.3;
camera.lowerRadiusLimit = 4;
camera.upperRadiusLimit = 40;
camera.upperBetaLimit = 1.45;
camera.minZ = 0.2;
camera.wheelDeltaPercentage = 0.02;
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
const daylight = new HemisphericLight('jour', new Vector3(-0.35, 1, -0.25), scene),
  sun = new DirectionalLight('soleil', new Vector3(-0.62, -1, 0.42), scene);
daylight.diffuse = new Color3(0.92, 0.94, 0.79);
daylight.groundColor = new Color3(0.18, 0.22, 0.14);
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
  return material;
};
const ground = MeshBuilder.CreateGround('sol', { width: 200, height: 200 }, scene);
ground.material = plain('herbe', '#526d40');
ground.position.y = -0.03;
const marks = {
  anchor: mark('ancrage', '#7fc4ff', 0.45),
  closed: mark('ancrage-ferme', '#ff4a3a', 0.6),
  entrance: mark('entree', '#f1d48a', 0.35),
  route: mark('trajet', '#fff3c4', 0.85),
  broken: mark('trajet-coupe', '#ff5a48', 0.9),
};

const { asInGame, splash, jet } = accessoryKit(scene);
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

const blank = (size: PlazaSize): PlazaRecipe => ({
  size,
  floor: plazaFloor(size, 'stone-1'),
  tints: plazaTints(size),
  anchors: [],
});
const standing = (kind: PlazaElementKind, column: number, row: number, quarterTurns = 0): PlazaAnchor => ({
  column,
  row,
  span: plazaElementSpan(kind),
  element: { kind, quarterTurns },
});
/** A hedge in each corner, then what the size allows. */
function trial(size: PlazaSize): PlazaRecipe {
  const last = plazaSide(size) - 1,
    result = blank(size);
  for (const [turns, column, row] of [
    [0, last, last],
    [1, 0, last],
    [2, 0, 0],
    [3, last, 0],
  ] as const) {
    result.anchors.push(standing('bush-quarter', column, row, turns));
    const dx = column ? -1 : 1,
      dy = row ? -1 : 1;
    for (let i = 1; i <= (size === 3 ? 3 : 1); i++)
      result.anchors.push(standing('bush-cube', column + dx * i, row), standing('bush-cube', column, row + dy * i));
    if (size === 3) result.anchors.push(standing('brazier', column + dx * 2, row + dy * 2));
  }
  if (size === 3) result.anchors.push(standing('fountain', 4, 4));
  else result.anchors.push({ column: 3, row: 3, span: 2, element: { kind: 'brazier', quarterTurns: 0 } });
  return result;
}

/** Benches facing a well, planters of both profiles with their square and round corners. */
function flowered(): PlazaRecipe {
  const result = blank(3);
  for (const [turns, column, row, low] of [
    [0, 11, 11, true],
    [1, 0, 11, false],
    [2, 0, 0, true],
    [3, 11, 0, false],
  ] as const) {
    const dx = column ? -1 : 1,
      dy = row ? -1 : 1,
      kind = low ? 'planter-low' : 'planter-high';
    result.anchors.push(standing(turns < 2 ? `${kind}-quarter` : kind, column, row, turns));
    for (let i = 1; i <= 3; i++)
      result.anchors.push(standing(kind, column + dx * i, row), standing(kind, column, row + dy * i));
    // Against the planter that runs along x, looking at the middle of the square.
    result.anchors.push(standing('bench', column ? 9 : 1, row ? 9 : 1, row ? 3 : 1));
  }
  result.anchors.push(standing('well', 5, 5));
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
  return { ...blank(3), tints: CARROT.toReversed().flatMap((row) => [...row].map((letter) => LETTERS[letter]!)) };
}

let plaza = trial(3);
const renderer = new InfrastructureRenderer(scene),
  fires = new VillageBraziers(scene);
let stage = new TransformNode('place', scene),
  overlay = new TransformNode('calques', scene),
  drops: ParticleSystem[] = [],
  blocked: ReadonlySet<number> = new Set(),
  routes: PlazaPoint[][] = [];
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
    (['earth', 'rubble', 'stone-1', 'stone-2'] as const).map((surface) => [surface, renderer.materials[surface]!]),
  ) as Record<RoadCellSurface, StandardMaterial>,
  floorColours = Object.fromEntries(
    Object.entries(floorMaterials).map(([surface, material]) => [surface, material.diffuseColor]),
  ) as Record<RoadCellSurface, Color3>;
let floorMeshes: Mesh[] = [];
let floorStale = false;
function drawFloor(): void {
  floorStale = false;
  const started = performance.now(),
    corner = 16 - plaza.size / 2,
    geometry = plazaFloorGeometry(plaza, { cellX: corner, cellY: corner }, space, () => 0, false, floorColours);
  for (const mesh of floorMeshes) mesh.dispose();
  floorMeshes = [...geometry].map(([surface, data]) => {
    const mesh = new Mesh(`sol-${surface}`, scene);
    data.applyToMesh(mesh);
    mesh.material = floorMaterials[surface];
    mesh.isPickable = false;
    return mesh;
  });
  canvas.dataset.solMs = (performance.now() - started).toFixed(1);
}

/** Stands on an anchor. The glTF frame is the game's turned by half a turn: two more quarters here. */
function holder(anchor: PlazaAnchor, quarterTurns: number): TransformNode {
  const node = new TransformNode('emplacement', scene),
    { x, y } = plazaAnchorPosition(plaza.size, anchor),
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
function stand(shape: string, anchor: PlazaAnchor, quarterTurns: number, red: boolean): void {
  const source = shapes.get(shape);
  if (!source) return console.warn(`Forme absente du banc : ${shape}`);
  const root = holder(anchor, quarterTurns);
  for (const part of source.parts) {
    const copy = part.clone(shape, root);
    copy.position.setAll(0);
    copy.rotationQuaternion = null;
    copy.rotation.setAll(0);
    copy.scaling.setAll(1);
    copy.setEnabled(true);
    if (red) copy.material = reddened(part.material);
  }
}
const FAMILIES: Record<PlazaJoinedFamily, (shape: string) => string> = {
  // The mirrored end of a hedge is not exported by the bench yet: close enough for a trial.
  hedge: (shape) => `buisson-${shape.replace('bout-b', 'bout-a')}-pres`,
  'planter-low': (shape) => `bac-bas-${shape}-pres`,
  'planter-high': (shape) => `bac-haut-${shape}-pres`,
};
let paintedBraziers: Array<{ mesh: AbstractMesh; material: Material | null }> = [];
function drawElements(closing: ReadonlySet<number>): void {
  stage.dispose();
  stage = new TransformNode('place', scene);
  for (const system of drops) system.dispose(false);
  drops = [];
  const at = new Map(plaza.anchors.map((anchor, index) => [`${anchor.column}:${anchor.row}`, { anchor, index }]));
  for (const { family, shape, column, row, quarterTurns } of plazaJoinedPieces(plaza)) {
    const { anchor, index } = at.get(`${column}:${row}`)!,
      // Half a turn leaves a straight piece the same: one in two, so that the flowers do not repeat.
      half = shape === 'cube-droit' && (column + row) % 2 ? 2 : 0;
    stand(FAMILIES[family](shape), anchor, quarterTurns + half, closing.has(index));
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
    if (held?.kind === 'brazier' && red)
      for (const mesh of fires.meshesOf(`${anchor.column}:${anchor.row}`)) {
        paintedBraziers.push({ mesh, material: mesh.material });
        mesh.material = reddened(mesh.material);
      }
    if (held?.kind !== 'fountain') return;
    for (const part of ['fontaine-pierre', 'fontaine-eau-bassin', 'fontaine-eau-chute'])
      stand(part, anchor, held.quarterTurns, red);
    for (const point of fountainMarks) {
      const node = new TransformNode(point.name, scene);
      node.parent = holder(anchor, held.quarterTurns);
      node.position.copyFrom(point.position);
      node.computeWorldMatrix(true);
      drops.push((point.name.startsWith('jet-') ? jet : splash)(node.getAbsolutePosition().clone()));
    }
  });
}
function square(anchor: PlazaAnchor, material: StandardMaterial, inset: number, height: number): Mesh {
  const mesh = MeshBuilder.CreateGround(
      'repere',
      { width: anchor.span * TILE - inset, height: anchor.span * TILE - inset },
      scene,
    ),
    { x, y } = plazaAnchorPosition(plaza.size, anchor);
  mesh.position.set(x * CELL_UNITS, height, y * CELL_UNITS);
  mesh.material = material;
  mesh.parent = overlay;
  return mesh;
}
/** A flat ribbon along a route. */
function drawRoute(route: readonly PlazaPoint[]): void {
  const cut = route.some((point) => blocked.has(tileAt(point) ?? -1)),
    sides = [-0.035, 0.035].map((offset) =>
      route.map((point, i) => {
        const a = route[Math.max(0, i - 1)]!,
          b = route[Math.min(route.length - 1, i + 1)]!,
          length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        return new Vector3(
          (point.x - ((b.y - a.y) / length) * offset) * CELL_UNITS,
          FLOOR + 0.03,
          (point.y + ((b.x - a.x) / length) * offset) * CELL_UNITS,
        );
      }),
    ),
    ribbon = MeshBuilder.CreateRibbon('trajet', { pathArray: sides, sideOrientation: Mesh.DOUBLESIDE }, scene);
  ribbon.material = cut ? marks.broken : marks.route;
  ribbon.parent = overlay;
}
function drawOverlay(closing: ReadonlySet<number>): void {
  overlay.dispose();
  overlay = new TransformNode('calques', scene);
  if (view.routes) for (const route of routes) drawRoute(route);
  if (!view.anchors) return;
  plaza.anchors.forEach((anchor, index) =>
    square(anchor, closing.has(index) ? marks.closed : marks.anchor, 0.08, FLOOR + 0.02),
  );
  const side = plazaSide(plaza.size);
  for (const index of plazaEntrances(plaza.size).flat())
    square({ column: index % side, row: Math.floor(index / side), span: 1 }, marks.entrance, 0.02, FLOOR + 0.02);
}

/** The tile under a point given in cells from the centre, or null outside. */
function tileAt(point: PlazaPoint): number | null {
  const side = plazaSide(plaza.size),
    column = Math.floor((point.x + plaza.size / 2) * PLAZA_TILES_PER_CELL),
    row = Math.floor((point.y + plaza.size / 2) * PLAZA_TILES_PER_CELL);
  return column < 0 || row < 0 || column >= side || row >= side ? null : row * side + column;
}

interface Walker {
  body: Mesh;
  limbs: TransformNode[];
  waist: TransformNode;
  /** Which of the four routes: towards +x, +y, −x or −y. */
  route: number;
  /** Distance along the route (cells), and the way it goes. */
  along: number;
  heading: 1 | -1;
  stride: number;
  speed: number;
}
const pose = newPose();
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
    route: i % 4,
    along: 0.4 * i,
    heading: 1,
    stride: i,
    speed: 0.3 + 0.03 * i,
  };
});
const soles = walkers[0]!.body.getHierarchyBoundingVectors(true).min.y;
function pointOn(route: readonly PlazaPoint[], along: number): { point: PlazaPoint; dx: number; dy: number } | null {
  let left = along;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!,
      b = route[i]!,
      length = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= length && left >= 0) {
      const t = length ? left / length : 0;
      return {
        point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        dx: (b.x - a.x) / (length || 1),
        dy: (b.y - a.y) / (length || 1),
      };
    }
    left -= length;
  }
  return null;
}
/** Across the square, then back by the other way; whoever meets a closing accessory turns around. */
function walk(walker: Walker, seconds: number): void {
  const route = routes[walker.route];
  if (!route) return;
  const next = walker.along + walker.heading * walker.speed * seconds,
    here = pointOn(route, next);
  if (!here) {
    // Out by the far entrance: back by the opposite route. Out by the near one: in again.
    if (walker.heading === 1) walker.route = (walker.route + 2) % 4;
    walker.along = 0;
    walker.heading = 1;
    return;
  }
  const ahead = pointOn(route, next + walker.heading * 0.14);
  if (ahead && blocked.has(tileAt(ahead.point) ?? -1)) {
    // Caught inside it, when it was put down on them: start again from the entrance.
    if (blocked.has(tileAt(here.point) ?? -1)) walker.along = 0;
    walker.heading = walker.heading === 1 ? -1 : 1;
    return;
  }
  walker.along = next;
  const { point, dx, dy } = here,
    side = 0.045 * walker.heading;
  walker.body.position.set((point.x + dy * side) * CELL_UNITS, FLOOR - soles, (point.y - dx * side) * CELL_UNITS);
  // The portrait faces −z.
  walker.body.rotation.y = Math.atan2(dx * walker.heading, dy * walker.heading) + Math.PI;
  walker.stride += walker.speed * seconds * CELL_UNITS * 6.3;
  walkPose(walker.stride, false, pose);
  [pose.bL, pose.bR, pose.jL, pose.jR].forEach((angle, i) => (walker.limbs[i]!.rotation.x = angle));
  walker.waist.rotation.x = pose.buste;
}
const REFUSALS: Partial<Record<NonNullable<ReturnType<typeof plazaRecipeRefusal>>, string>> = {
  ANCHOR_OUTSIDE: 'Cela dépasse de la place.',
  ENTRANCE_BLOCKED: 'Les quatre entrées restent libres.',
  ANCHOR_OVERLAP: 'La place est déjà prise ici.',
  ELEMENT_TOO_LARGE: 'Cet ancrage est trop petit.',
};
function show(refusal = ''): void {
  const closing = new Set(plazaBlockers(plaza));
  blocked = new Set(
    plaza.anchors.flatMap((anchor, index) => (closing.has(index) ? plazaAnchorTiles(plaza.size, anchor) : [])),
  );
  routes = plazaRoutes(plaza);
  drawElements(closing);
  drawOverlay(closing);
  message = refusal || (closing.size ? 'On ne passe plus : retirez ce qui est en rouge.' : '');
  canvas.dataset.fermes = String(closing.size);
  canvas.dataset.recette = JSON.stringify(plaza);
  drawHud();
}

const covering = (index: number) =>
  plaza.anchors.findIndex((anchor) => plazaAnchorTiles(plaza.size, anchor).includes(index));
/** An anchor of this span under the pointer, whose exact place decides for the wide ones. */
function anchorAt(point: PlazaPoint, span: PlazaAnchorSpan): PlazaAnchor {
  const start = (v: number) => Math.round((v + plaza.size / 2) * PLAZA_TILES_PER_CELL - span / 2);
  return { column: start(point.x), row: start(point.y), span };
}
function tryAnchor(anchor: PlazaAnchor): string {
  const candidate = { ...plaza, anchors: [...plaza.anchors, anchor] },
    refusal =
      anchor.column < 0 ||
      anchor.row < 0 ||
      anchor.column >= plazaSide(plaza.size) ||
      anchor.row >= plazaSide(plaza.size)
        ? 'ANCHOR_OUTSIDE'
        : plazaRecipeRefusal(candidate);
  // A closed way is shown, not refused: the red says which accessory to move.
  if (refusal && refusal !== 'PASSAGE_BLOCKED') return REFUSALS[refusal] ?? refusal;
  plaza = candidate;
  return '';
}
const turnable = (kind: PlazaElementKind) => kind === 'bench' || kind === 'well' || kind.endsWith('-quarter');
function use(point: PlazaPoint, first: boolean): void {
  const index = tileAt(point);
  if (index === null || mode !== 'draw') return;
  // Two brushes: one changes the surface and keeps the tint, the other does the reverse.
  if (tool.kind === 'floor' || tool.kind === 'tint') {
    if (tool.kind === 'floor' ? plaza.floor[index] === tool.surface : plaza.tints[index] === tool.tint) return;
    plaza =
      tool.kind === 'floor'
        ? { ...plaza, floor: plaza.floor.with(index, tool.surface) }
        : { ...plaza, tints: plaza.tints.with(index, tool.tint) };
    canvas.dataset.recette = JSON.stringify(plaza);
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
  if (tool.kind === 'anchor') return show(tryAnchor(anchorAt(point, tool.span)));
  const kind = tool.element,
    centre = (plazaSide(plaza.size) - 1) / 2,
    side = plazaSide(plaza.size),
    right = index % side > centre,
    far = Math.floor(index / side) > centre,
    held = plaza.anchors[there];
  // A quarter turns its round side outwards, a bench looks at the middle; clicking them again turns them.
  const turns = turnable(kind),
    { x, y } = point,
    outwards =
      kind === 'bench'
        ? Math.abs(x) > Math.abs(y)
          ? x > 0
            ? 2
            : 0
          : y > 0
            ? 3
            : 1
        : right
          ? far
            ? 0
            : 3
          : far
            ? 1
            : 2;
  if (!held)
    return show(tryAnchor({ ...anchorAt(point, plazaElementSpan(kind)), element: { kind, quarterTurns: outwards } }));
  if (PLAZA_ELEMENT_WIDTHS[kind] > held.span / PLAZA_TILES_PER_CELL)
    return show(first ? REFUSALS.ELEMENT_TOO_LARGE : '');
  if (held.element?.kind === kind && !(first && turns)) return;
  const quarterTurns = held.element?.kind === kind ? (held.element.quarterTurns + 1) % 4 : outwards;
  plaza = {
    ...plaza,
    anchors: plaza.anchors.map((anchor, i) => (i === there ? { ...anchor, element: { kind, quarterTurns } } : anchor)),
  };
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
/** Where the stroke is, so that a fast one leaves no gap. */
let last: PlazaPoint | null = null,
  hovered: number | null = null,
  pressed = false;
/** One stroke is one step back. */
let before = plaza;
const HISTORY = 100,
  history: PlazaRecipe[] = [];
function remember(previous: PlazaRecipe): void {
  if (previous === plaza) return;
  history.push(previous);
  if (history.length > HISTORY) history.shift();
  drawHud();
}
function undo(): void {
  const previous = pressed ? undefined : history.pop();
  if (!previous) return;
  plaza = previous;
  drawFloor();
  show();
}
canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || mode !== 'draw') return;
  const point = pointed(event);
  if (!point) return;
  pressed = true;
  before = plaza;
  last = point;
  use(point, true);
});
canvas.addEventListener('pointermove', (event) => {
  const point = pointed(event),
    index = point && tileAt(point);
  hovered = index;
  cursor.setEnabled(index !== null && mode === 'draw');
  if (!point || index === null) return;
  const span = tool.kind === 'anchor' ? tool.span : tool.kind === 'element' ? plazaElementSpan(tool.element) : 1,
    { x, y } = plazaAnchorPosition(plaza.size, anchorAt(point, span));
  cursor.scaling.set(span * TILE, 1, span * TILE);
  cursor.position.set(x * CELL_UNITS, FLOOR + 0.04, y * CELL_UNITS);
  // Dragging repeats a small tool on each new tile, never a fountain.
  if (!pressed || !last || span > 1) return;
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
const release = () => {
  if (!pressed) return;
  pressed = false;
  remember(before);
};
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);
window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (key === 'z' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    undo();
  }
  // R turns the accessory under the pointer, as in the game.
  if (key !== 'r' || event.ctrlKey || event.metaKey || event.repeat || pressed || mode !== 'draw' || hovered === null)
    return;
  const index = covering(hovered),
    held = plaza.anchors[index]?.element;
  if (!held || !turnable(held.kind)) return;
  before = plaza;
  plaza = {
    ...plaza,
    anchors: plaza.anchors.map((anchor, i) =>
      i === index ? { ...anchor, element: { ...held, quarterTurns: (held.quarterTurns + 1) % 4 } } : anchor,
    ),
  };
  show();
  remember(before);
});

/** In free view the left button turns around the square too. */
function chooseMode(next: PlazaMode): void {
  mode = next;
  const pointers = camera.inputs.attached.pointers!;
  pointers.detachControl();
  (pointers as unknown as { buttons: number[] }).buttons = next === 'look' ? [0, 1, 2] : [1, 2];
  camera.inputs.attachInput(pointers);
  drawHud();
}
const swatch = (surface: RoadCellSurface, tint: PlazaTint) => tintedSurface(floorColours[surface], tint).toHexString(),
  models = [
    { name: 'Grande place', recipe: trial(3) },
    { name: 'Place fleurie', recipe: flowered() },
    { name: 'Carotte', recipe: drawn() },
    { name: 'Placette', recipe: trial(2) },
    { name: 'Vide, grande', recipe: blank(3) },
    { name: 'Vide, petite', recipe: blank(2) },
  ],
  HINTS: Record<PlazaMode, () => string> = {
    look: () => 'Glissez pour tourner · molette : zoomer',
    models: () => 'Choisissez un point de départ · « Annuler » rend votre place',
    draw: () =>
      tool.kind === 'floor' || tool.kind === 'tint'
        ? 'Glissez pour peindre · clic droit : tourner la vue'
        : tool.kind === 'erase'
          ? 'Cliquez ou glissez sur ce qui part'
          : 'Cliquez pour poser · R : tourner l’accessoire visé · clic droit : tourner la vue',
  };
function drawHud(): void {
  hud.render(
    createElement(PlazaPalette, {
      mode,
      tool,
      view,
      models,
      status: message || HINTS[mode](),
      closed: canvas.dataset.fermes !== undefined && canvas.dataset.fermes !== '0',
      canUndo: history.length > 0,
      swatch,
      onMode: chooseMode,
      onTool: (next) => {
        tool = next;
        // The empty places only show on their layer.
        if (next.kind === 'anchor') view = { ...view, anchors: true };
        show();
      },
      onView: (next) => {
        view = next;
        showLight();
        show();
      },
      onModel: (recipe) => {
        const previous = plaza;
        plaza = recipe;
        drawFloor();
        show();
        remember(previous);
      },
      onUndo: undo,
    }),
  );
}
function showLight(): void {
  daylight.intensity = view.night ? 0.3 : 0.62;
  sun.intensity = view.night ? 0.08 : 0.5;
  scene.clearColor = view.night ? new Color4(0.03, 0.05, 0.08, 1) : new Color4(0.55, 0.68, 0.74, 1);
}
window.addEventListener('resize', () => engine.resize());

showLight();
drawFloor();
drawHud();
await loadShapes();
show();
scene.onBeforeRenderObservable.add(() => {
  const now = performance.now();
  if (floorStale) drawFloor();
  fires.animate(now, view.night, 1);
  for (const walker of walkers) walk(walker, Math.min(0.1, engine.getDeltaTime() / 1000));
});
engine.runRenderLoop(() => scene.render());

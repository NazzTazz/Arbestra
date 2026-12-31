/**
 * Banc des accessoires de voirie (buissons, tonneau, places) : un modèle .glb posé
 * à côté d'une vraie route et d'un vrai brasero du jeu. Page de développement
 * uniquement, sans API ni base.
 *
 * Les couleurs sont montrées comme le jeu les affichera : glTF les range en
 * linéaire, le matériau du jeu attend du sRGB (défaut des jardins, ticket 103).
 *
 * Une « place composée » est dessinée depuis sa recette (packages/contracts/src/plazas.ts).
 *
 * Paramètres d'URL : ?composition=place, ?modele=tonneau.glb, ?distance=35, ?nuit, ?serie, ?route=t.
 */
import {
  ArcRotateCamera,
  Color3,
  Color4,
  DynamicTexture,
  Engine,
  HemisphericLight,
  DirectionalLight,
  LoadAssetContainerAsync,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  PBRMaterial,
  Ray,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
  type AbstractMesh,
  type AssetContainer,
  type Material,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import {
  plazaAnchorPosition,
  plazaHedges,
  plazaRecipeRefusal,
  type PlazaElement,
  type PlazaRecipe,
} from '@arbestra/contracts';
import { buildFootprintGrid } from '../src/scene/footprint-grid';
import { buildInfrastructurePresentation, type InfrastructureRecipe } from '../src/scene/infrastructure-factory';
import { buildWorkerPresentation } from '../src/scene/worker-figure';
import { CELL_UNITS } from '../src/scene/world-space';

const FILES = import.meta.glob<string>('./assets/accessoires/*.glb', { query: '?url', import: 'default', eager: true });
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const models = element<HTMLSelectElement>('modele'),
  compositions = element<HTMLSelectElement>('composition'),
  road = element<HTMLSelectElement>('route'),
  material = element<HTMLSelectElement>('matiere'),
  night = element<HTMLInputElement>('nuit'),
  grid = element<HTMLInputElement>('grille'),
  series = element<HTMLInputElement>('serie'),
  status = element<HTMLParagraphElement>('etat'),
  canvas = element<HTMLCanvasElement>('vue');

const engine = new Engine(canvas, true),
  scene = new Scene(engine);
const camera = new ArcRotateCamera('banc', -Math.PI / 2 + 0.9, 0.84, 6, new Vector3(0, 0.3, -CELL_UNITS * 0.36), scene);
camera.attachControl(canvas, true);
camera.lowerRadiusLimit = 1.5;
camera.upperRadiusLimit = 160;
camera.upperBetaLimit = 1.5;
camera.minZ = 0.2;
camera.maxZ = 400;
camera.wheelDeltaPercentage = 0.02;
const daylight = new HemisphericLight('jour', new Vector3(-0.35, 1, -0.25), scene),
  sun = new DirectionalLight('soleil', new Vector3(-0.62, -1, 0.42), scene);
daylight.diffuse = new Color3(0.92, 0.94, 0.79);
daylight.groundColor = new Color3(0.18, 0.22, 0.14);
sun.diffuse = new Color3(1, 0.82, 0.58);

const ground = MeshBuilder.CreateGround('sol', { width: 200, height: 200 }, scene),
  grass = new StandardMaterial('herbe', scene);
grass.diffuseColor = Color3.FromHexString('#526d40');
grass.specularColor = Color3.Black();
ground.material = grass;
ground.position.y = -0.01;

const gridRoot = new Mesh('grille', scene);
buildFootprintGrid(scene, gridRoot, 6, 6, 2);
// The workshop draws this grid over everything; here the models must hide it.
for (const lines of gridRoot.getChildMeshes()) lines.renderingGroupId = 0;

const villager = buildWorkerPresentation(scene, 1);
villager.position.set(CELL_UNITS * 0.4, 0, -CELL_UNITS * 0.36);
villager.setEnabled(true);
// Portraits are centred on the body: the soles hang below the origin.
const soles = villager.getHierarchyBoundingVectors(true).min.y;

const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** The game's plain material, with the model's linear colours turned to sRGB. */
function gameMaterial(source: Material | null): StandardMaterial {
  const plain = new StandardMaterial(`jeu-${source?.name ?? 'nu'}`, scene);
  plain.specularColor = Color3.Black();
  if (source) plain.backFaceCulling = source.backFaceCulling;
  if (source instanceof PBRMaterial) {
    const { r, g, b } = source.albedoColor;
    plain.diffuseColor = new Color3(toSrgb(r), toSrgb(g), toSrgb(b));
    plain.diffuseTexture = source.albedoTexture;
  }
  if (source?.name.startsWith('eau-')) {
    plain.diffuseColor = Color3.White();
    plain.emissiveColor = new Color3(0.12, 0.16, 0.18);
    plain.diffuseTexture = source.name.startsWith('eau-chute') ? fall : pool;
    plain.useAlphaFromDiffuseTexture = true;
  }
  return plain;
}

/** Tiling streaks on a transparent ground: a slow shimmer for pools, long threads for falls. */
function waterTexture(name: string, falling: boolean): DynamicTexture {
  const size = 128,
    texture = new DynamicTexture(name, { width: size, height: size }, scene, true),
    context = texture.getContext();
  context.fillStyle = falling ? 'rgba(150, 205, 226, 0.34)' : 'rgba(150, 196, 216, 0.72)';
  context.fillRect(0, 0, size, size);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < (falling ? 46 : 26); i++) {
    const x = random() * size,
      y = random() * size,
      long = falling ? 18 + random() * 46 : 10 + random() * 22;
    context.fillStyle = `rgba(255, 255, 255, ${(falling ? 0.5 : 0.25) + random() * 0.45})`;
    // Drawn on both sides of the seam, so that the scroll never shows an edge.
    for (const [dx, dy] of [
      [0, 0],
      [-size, 0],
      [0, -size],
    ] as const)
      context.fillRect(x + dx, y + dy, falling ? 2 + random() * 3 : long, falling ? long : 2);
  }
  texture.update();
  texture.hasAlpha = true;
  // Dynamic textures clamp by default: the scroll would freeze on their edge.
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  return texture;
}
const pool = waterTexture('eau-bassin', false),
  fall = waterTexture('eau-chute', true);
scene.onBeforeRenderObservable.add(() => {
  const seconds = performance.now() / 1000;
  pool.uOffset = seconds * 0.03;
  pool.vOffset = seconds * 0.05;
  // V follows the flow in the model, whatever the slope of the fall (glTF counts it downwards).
  fall.vOffset = -seconds * 0.9;
});

/** Droplets where a fall meets the pool: the model marks these points with `eclat-` empties. */
function splash(at: Vector3, capacity = 40): ParticleSystem {
  const drops = new ParticleSystem('eclat', capacity, scene);
  drops.particleTexture = dropTexture;
  drops.emitter = at;
  drops.minEmitBox = new Vector3(-0.05, 0, -0.05);
  drops.maxEmitBox = new Vector3(0.05, 0, 0.05);
  drops.direction1 = new Vector3(-0.35, 0.5, -0.35);
  drops.direction2 = new Vector3(0.35, 0.95, 0.35);
  drops.gravity = new Vector3(0, -4, 0);
  drops.minLifeTime = 0.2;
  drops.maxLifeTime = 0.42;
  drops.minSize = 0.014;
  drops.maxSize = 0.034;
  drops.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
  drops.minScaleY = 1.4;
  drops.maxScaleY = 2.6;
  drops.emitRate = 60;
  drops.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  drops.color1 = new Color4(1, 1, 1, 0.8);
  drops.color2 = new Color4(0.8, 0.93, 1, 0.6);
  drops.colorDead = new Color4(0.8, 0.93, 1, 0);
  drops.start();
  return drops;
}
/** A jet: drops thrown straight up that fall back into the bowl. Ballistic, no physics engine (`jet-` empties). */
function jet(at: Vector3): ParticleSystem {
  const drops = splash(at, 260);
  drops.name = 'jet';
  drops.minEmitBox = new Vector3(-0.015, 0, -0.015);
  drops.maxEmitBox = new Vector3(0.015, 0, 0.015);
  drops.direction1 = new Vector3(-0.13, 2.45, -0.13);
  drops.direction2 = new Vector3(0.13, 2.8, 0.13);
  drops.minEmitPower = drops.maxEmitPower = 1;
  drops.minLifeTime = 1.2;
  drops.maxLifeTime = 1.42;
  drops.minSize = 0.012;
  drops.maxSize = 0.034;
  drops.emitRate = 180;
  return drops;
}
const dropTexture = new DynamicTexture('goutte', { width: 32, height: 32 }, scene, false);
{
  const context = dropTexture.getContext();
  // Soft edges: hard discs read as soap bubbles up close.
  const glow = context.createRadialGradient(16, 16, 0, 16, 16, 15);
  glow.addColorStop(0, 'rgba(255, 255, 255, 1)');
  glow.addColorStop(0.45, 'rgba(255, 255, 255, 0.75)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, 32, 32);
  dropTexture.update();
  dropTexture.hasAlpha = true;
}

function asInGame(mesh: AbstractMesh, materials: Map<Material | null, StandardMaterial>): void {
  const colors = mesh.getVerticesData(VertexBuffer.ColorKind);
  // Blender always exports an alpha channel: the loader would then blend the model,
  // without depth writing, and its far faces would show through the near ones.
  // Water alone keeps it: a jet fades out towards its top.
  mesh.hasVertexAlpha = !!mesh.material?.name.startsWith('eau-');
  if (colors && mesh instanceof Mesh) {
    const stride = colors.length / mesh.getTotalVertices();
    mesh.setVerticesData(
      VertexBuffer.ColorKind,
      Float32Array.from(colors, (c, i) => (i % stride < 3 ? toSrgb(c) : c)),
      false,
      stride,
    );
  }
  let plain = materials.get(mesh.material);
  if (!plain) materials.set(mesh.material, (plain = gameMaterial(mesh.material)));
  mesh.material = plain;
}

let roadRoot: Mesh | null = null,
  brazier: Mesh | null = null,
  loaded: {
    container: Pick<AssetContainer, 'dispose'>;
    stage: Mesh;
    materials: StandardMaterial[];
    splashes: { drops: ParticleSystem; node: TransformNode }[];
    width: number;
  } | null = null,
  summary = '',
  turn = 0;

/** `place`, `placette`: a paved square of 3 × 3 or 2 × 2 cells, for what stands in the middle of one. */
function recipe(fixture: InfrastructureRecipe['fixture'] | 'place' | 'placette'): InfrastructureRecipe {
  if (fixture === 'place') return { ...recipe('straight'), border: false, width: 24, length: 1.5 };
  if (fixture === 'placette') return { ...recipe('straight'), border: false, width: 16, length: 1 };
  return {
    fixture,
    material: material.value as InfrastructureRecipe['material'],
    width: 4,
    border: true,
    quarterTurns: 0,
    length: 2,
  };
}

/** Top of the road (or the grass) at a point: nothing here follows the terrain. */
function surface(x: number, z: number): number {
  const ray = new Ray(new Vector3(x, 5, z), Vector3.Down(), 10),
    hit = scene.pickWithRay(ray, (mesh) => mesh === ground || (!!roadRoot && mesh.isDescendantOf(roadRoot)));
  return hit?.pickedPoint?.y ?? 0;
}

/** Stands the villager and the model on the road, whose thickness changes with its material. */
function settle(): void {
  roadRoot?.computeWorldMatrix(true);
  for (const mesh of roadRoot?.getChildMeshes() ?? []) mesh.computeWorldMatrix(true);
  // A roadside prop stands on the verge; a square's centrepiece at its centre, the villager clear of it.
  const wide = !!loaded && loaded.width > CELL_UNITS / 2,
    z = wide ? 0 : -CELL_UNITS * 0.36;
  // Inside a whole composed square, he walks around its centrepiece.
  const square = wide && loaded!.width > 1.5 * CELL_UNITS;
  villager.position.set(square ? CELL_UNITS * 0.75 : wide ? loaded!.width / 2 + 0.45 : CELL_UNITS * 0.4, 0, z);
  brazier?.position.set(-villager.position.x, 0, z);
  if (loaded) loaded.stage.position.z = z;
  villager.position.y = surface(villager.position.x, villager.position.z) - soles;
  if (!loaded) return;
  loaded.stage.position.y = surface(loaded.stage.position.x, loaded.stage.position.z);
  loaded.stage.computeWorldMatrix(true);
  for (const { drops, node } of loaded.splashes) {
    node.computeWorldMatrix(true);
    drops.emitter = node.getAbsolutePosition().clone();
  }
}

function showRoad(): void {
  roadRoot?.dispose();
  brazier?.dispose();
  roadRoot = buildInfrastructurePresentation(
    scene,
    recipe(road.value as InfrastructureRecipe['fixture'] | 'place' | 'placette'),
  );
  brazier = buildInfrastructurePresentation(scene, recipe('brazier'));
  // A composed square brings its own.
  brazier.setEnabled(!compositions.value);
  settle();
}

function showLight(): void {
  daylight.intensity = night.checked ? 0.3 : 0.62;
  sun.intensity = night.checked ? 0.08 : 0.5;
  scene.clearColor = night.checked ? new Color4(0.03, 0.05, 0.08, 1) : new Color4(0.55, 0.68, 0.74, 1);
}

function showSeries(): void {
  if (!loaded) return;
  for (const copy of loaded.stage.getChildren()) if (copy.name.startsWith('copie-')) copy.dispose();
  if (!series.checked) return;
  const model = loaded.stage.getChildren()[0] as Mesh;
  for (let i = 1; i <= 8; i++) {
    const copy = model.instantiateHierarchy(loaded.stage, undefined, (_source, clone) => {
      clone.name = `copie-${i}`;
    })!;
    copy.name = `copie-${i}`;
    copy.position.x += ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * CELL_UNITS) / 2;
    copy.rotate(Vector3.Up(), (i * Math.PI) / 2);
  }
}

/** Two trials for Tristan, not a catalogue: a hedge in each corner, then what the size allows. */
function trial(size: PlazaRecipe['size']): PlazaRecipe {
  const last = size * 4 - 1,
    arm = size === 3 ? 3 : 1,
    elements: PlazaElement[] = [];
  const put = (kind: PlazaElement['kind'], anchor: PlazaElement['anchor'], quarterTurns = 0) =>
    elements.push({ kind, anchor, quarterTurns });
  for (const [turns, column, row] of [
    [0, last, last],
    [1, 0, last],
    [2, 0, 0],
    [3, last, 0],
  ] as const) {
    put('bush-quarter', { at: 'band', column, row }, turns);
    for (let i = 1; i <= arm; i++) {
      put('bush-cube', { at: 'band', column: column ? column - i : i, row });
      put('bush-cube', { at: 'band', column, row: row ? row - i : i });
    }
    if (size === 3) put('brazier', { at: 'inner', corner: turns });
  }
  put(size === 3 ? 'fountain' : 'brazier', { at: 'centre' });
  return { size, surface: 'stone-1', elements };
}
const TRIALS: Record<string, { name: string; recipe: PlazaRecipe }> = {
  place: { name: 'Place à la fontaine, 3 × 3', recipe: trial(3) },
  placette: { name: 'Placette au brasero, 2 × 2', recipe: trial(2) },
};

/** Draws a square from its recipe and the models of the bench, nothing else. */
async function showComposition(id: string): Promise<void> {
  const { name, recipe: plaza } = TRIALS[id]!,
    refusal = plazaRecipeRefusal(plaza),
    mine = ++turn;
  if (refusal) {
    status.textContent = `Recette refusée : ${refusal}`;
    return;
  }
  status.textContent = `Chargement de ${name}…`;
  const files = ['essai-haies', 'buisson-cube-pres', 'buisson-quart-pres', 'buisson-rond-pres', 'fontaine'],
    containers = await Promise.all(
      files.map((file) =>
        LoadAssetContainerAsync(FILES[`./assets/accessoires/${file}.glb`]!, scene, {
          pluginExtension: '.glb',
          pluginOptions: { gltf: { useSRGBBuffers: false } },
        }),
      ),
    );
  const release = () => containers.forEach((container) => container.dispose());
  if (mine !== turn) return release();
  clear();
  const stage = new Mesh('place', scene),
    materials = new Map<Material | null, StandardMaterial>(),
    shapes = new Map<string, { node: string; parts: Mesh[] }>();
  let triangles = 0;
  // A shape with two materials comes as one mesh per material (`_primitive0`, `_primitive1`);
  // Blender numbers the copies of a shape (`.001`): the first one is enough.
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
  /** Stands on an anchor. The glTF frame is the game's turned by half a turn: two more quarters here. */
  const holder = (anchor: PlazaElement['anchor'], quarterTurns: number, gltf: boolean) => {
    const node = new TransformNode('emplacement', scene),
      { x, y } = plazaAnchorPosition(plaza.size, anchor);
    node.parent = stage;
    node.position.set(x * CELL_UNITS, 0, y * CELL_UNITS);
    node.rotation.y = (-(quarterTurns + (gltf ? 2 : 0)) * Math.PI) / 2;
    if (!gltf) return node;
    const root = new TransformNode('gltf', scene);
    root.parent = node;
    // What the glTF loader puts on its own root in a left-handed scene.
    root.rotation.y = Math.PI;
    root.scaling.z = -1;
    return root;
  };
  const stand = (shape: string, anchor: PlazaElement['anchor'], quarterTurns: number) => {
    const source = shapes.get(shape);
    if (!source) throw new Error(`Forme absente du banc : ${shape}`);
    const root = holder(anchor, quarterTurns, true);
    for (const part of source.parts) {
      const copy = part.clone(shape, root);
      copy.position.setAll(0);
      copy.rotationQuaternion = null;
      copy.rotation.setAll(0);
      copy.scaling.setAll(1);
      copy.setEnabled(true);
      triangles += copy.getTotalIndices() / 3;
    }
  };
  for (const { shape, anchor, quarterTurns } of plazaHedges(plaza))
    stand(`buisson-${shape}-pres`, anchor, quarterTurns);
  const splashes: NonNullable<typeof loaded>['splashes'] = [];
  for (const { kind, anchor, quarterTurns } of plaza.elements) {
    if (kind === 'bush-round') stand('buisson-rond-pres', anchor, quarterTurns);
    if (kind === 'brazier')
      buildInfrastructurePresentation(scene, recipe('brazier')).parent = holder(anchor, quarterTurns, false);
    if (kind !== 'fountain') continue;
    const fountain = containers.at(-1)!;
    for (const part of ['fontaine-pierre', 'fontaine-eau-bassin', 'fontaine-eau-chute'])
      stand(part, anchor, quarterTurns);
    for (const mark of fountain.transformNodes.filter((node) => /^(eclat|jet)-/.test(node.name))) {
      const node = new TransformNode(mark.name, scene);
      node.parent = holder(anchor, quarterTurns, true);
      node.position.copyFrom(mark.position);
      splashes.push({ drops: (mark.name.startsWith('jet-') ? jet : splash)(Vector3.Zero()), node });
    }
  }
  loaded = {
    container: { dispose: release },
    stage,
    materials: [...materials.values()],
    splashes,
    width: plaza.size * CELL_UNITS,
  };
  road.value = id;
  showRoad();
  camera.target.set(0, 0.6, 0);
  status.textContent = [
    name,
    `${plaza.elements.length} éléments, ${triangles.toLocaleString('fr-FR')} triangles de près, sans les braseros`,
    'Essai à juger : ni prix, ni pose en jeu.',
  ].join('\n');
  canvas.dataset.modele = id;
}

function clear(): void {
  if (!loaded) return;
  loaded.stage.dispose();
  loaded.container.dispose();
  for (const old of loaded.materials) old.dispose();
  for (const old of loaded.splashes) old.drops.dispose(false);
  loaded = null;
}

/** Replaces the model once the new one is ready; a stale load never wins. */
async function show(source: string | File, name: string): Promise<void> {
  const mine = ++turn;
  status.textContent = `Chargement de ${name}…`;
  try {
    const container = await LoadAssetContainerAsync(source, scene, {
      pluginExtension: '.glb',
      // The game's plain material works in sRGB: textures decoded to linear by the GPU would come out near black.
      pluginOptions: { gltf: { useSRGBBuffers: false } },
    });
    if (mine !== turn) return container.dispose();
    clear();
    container.addAllToScene();
    const stage = new Mesh('modele', scene),
      materials = new Map<Material | null, StandardMaterial>(),
      drawn = container.meshes.filter((m) => m.getTotalVertices() > 0);
    for (const mesh of drawn) asInGame(mesh, materials);
    for (const node of container.rootNodes) node.parent = stage;
    const { min, max } = stage.getHierarchyBoundingVectors(true),
      size = max.subtract(min),
      triangles = drawn.reduce((sum, m) => sum + m.getTotalIndices() / 3, 0);
    stage.position.set(0, 0, -CELL_UNITS * 0.36);
    loaded = { container, stage, materials: [...materials.values()], splashes: [], width: Math.max(size.x, size.z) };
    for (const node of [...container.transformNodes, ...container.meshes])
      if (/^(eclat|jet)-/.test(node.name))
        loaded.splashes.push({ drops: (node.name.startsWith('jet-') ? jet : splash)(Vector3.Zero()), node });
    settle();
    // Turn around the middle of a tall model, not around its foot.
    camera.target.y = Math.max(0.3, size.y / 2);
    const cells = (v: number) => (v / CELL_UNITS).toFixed(2).replace('.', ',');
    summary = [
      name,
      `${triangles.toLocaleString('fr-FR')} triangles, ${materials.size} matériau(x)`,
      `${cells(size.x)} × ${cells(size.z)} case, hauteur ${cells(size.y)}`,
      ...(Math.abs(min.y) > 0.02 ? [`⚠ La base est à ${min.y.toFixed(2)} du sol`] : []),
      ...(Math.max(size.x, size.z) > CELL_UNITS ? ['⚠ Plus large qu’une case'] : []),
    ].join('\n');
    status.textContent = summary;
    showSeries();
    canvas.dataset.modele = name;
  } catch (error) {
    if (mine === turn) status.textContent = `Lecture impossible : ${name}\n${String(error).slice(0, 200)}`;
  }
}

const versions = new Map<string, string>();
async function version(url: string): Promise<string> {
  const head = await fetch(url, { method: 'HEAD', cache: 'no-store' });
  return `${head.headers.get('etag')}|${head.headers.get('last-modified')}|${head.headers.get('content-length')}`;
}
async function showSelected(): Promise<void> {
  if (compositions.value)
    return showComposition(compositions.value).catch((error: unknown) => {
      status.textContent = `Composition impossible\n${String(error).slice(0, 200)}`;
    });
  const url = models.value;
  if (!url) return;
  versions.set(url, await version(url));
  await show(`${url}${url.includes('?') ? '&' : '?'}v=${Date.now()}`, models.selectedOptions[0]!.text);
}

for (const [path, url] of Object.entries(FILES)) models.add(new Option(path.split('/').at(-1)!, url));
if (!models.options.length) {
  models.add(new Option('aucun', ''));
  status.textContent = 'Aucun modèle pour l’instant.';
}
const wanted = [...models.options].find((o) => o.text === params.get('modele'));
if (wanted) models.value = wanted.value;
for (const [id, { name }] of Object.entries(TRIALS)) compositions.add(new Option(name, id));
if (TRIALS[params.get('composition') ?? '']) compositions.value = params.get('composition')!;
if (params.has('route')) road.value = params.get('route')!;
night.checked = params.has('nuit');
series.checked = params.has('serie');
camera.radius = Number(params.get('distance')) || 6;

models.addEventListener('change', () => {
  compositions.value = '';
  showRoad();
  void showSelected();
});
compositions.addEventListener('change', () => void showSelected());
road.addEventListener('change', showRoad);
material.addEventListener('change', showRoad);
night.addEventListener('change', showLight);
series.addEventListener('change', showSeries);
grid.addEventListener('change', () => gridRoot.setEnabled(grid.checked));
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-distance]'))
  button.addEventListener('click', () => (camera.radius = Number(button.dataset.distance)));
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => {
  event.preventDefault();
  const file = event.dataTransfer?.files[0];
  if (file) {
    models.selectedIndex = -1;
    compositions.value = '';
    void show(file, file.name);
  }
});
window.addEventListener('resize', () => engine.resize());

showRoad();
showLight();
void showSelected();
// Blender overwrites the file in place: reload it when it changes on disk.
window.setInterval(() => {
  const url = models.value;
  if (url && !compositions.value)
    void version(url)
      .then((now) => (now !== versions.get(url) ? showSelected() : undefined))
      .catch(() => {});
}, 1500);
engine.runRenderLoop(() => scene.render());

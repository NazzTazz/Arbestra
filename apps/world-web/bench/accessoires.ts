/**
 * Banc des accessoires de voirie (buissons, tonneau, places) : un modèle .glb posé
 * à côté d'une vraie route et d'un vrai brasero du jeu. Page de développement
 * uniquement, sans API ni base.
 *
 * Les couleurs sont montrées comme le jeu les affichera : glTF les range en
 * linéaire, le matériau du jeu attend du sRGB (défaut des jardins, ticket 103).
 *
 * Paramètres d'URL : ?modele=tonneau.glb, ?distance=35, ?nuit, ?serie, ?route=t.
 */
import {
  ArcRotateCamera,
  Color3,
  Color4,
  Engine,
  HemisphericLight,
  DirectionalLight,
  LoadAssetContainerAsync,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Ray,
  Scene,
  StandardMaterial,
  Vector3,
  VertexBuffer,
  type AbstractMesh,
  type AssetContainer,
  type Material,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { buildFootprintGrid } from '../src/scene/footprint-grid';
import { buildInfrastructurePresentation, type InfrastructureRecipe } from '../src/scene/infrastructure-factory';
import { buildWorkerPresentation } from '../src/scene/worker-figure';
import { CELL_UNITS } from '../src/scene/world-space';

const FILES = import.meta.glob<string>('./assets/accessoires/*.glb', { query: '?url', import: 'default', eager: true });
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const models = element<HTMLSelectElement>('modele'),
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
  return plain;
}

function asInGame(mesh: AbstractMesh, materials: Map<Material | null, StandardMaterial>): void {
  const colors = mesh.getVerticesData(VertexBuffer.ColorKind);
  // Blender always exports an alpha channel: the loader would then blend the model,
  // without depth writing, and its far faces would show through the near ones.
  mesh.hasVertexAlpha = false;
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
  loaded: { container: AssetContainer; stage: Mesh; materials: StandardMaterial[] } | null = null,
  summary = '',
  turn = 0;

function recipe(fixture: InfrastructureRecipe['fixture']): InfrastructureRecipe {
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
  villager.position.y = surface(villager.position.x, villager.position.z) - soles;
  if (loaded) loaded.stage.position.y = surface(loaded.stage.position.x, loaded.stage.position.z);
}

function showRoad(): void {
  roadRoot?.dispose();
  brazier?.dispose();
  roadRoot = buildInfrastructurePresentation(scene, recipe(road.value as InfrastructureRecipe['fixture']));
  brazier = buildInfrastructurePresentation(scene, recipe('brazier'));
  brazier.position.set(-CELL_UNITS * 0.4, 0, -CELL_UNITS * 0.36);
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

/** Replaces the model once the new one is ready; a stale load never wins. */
async function show(source: string | File, name: string): Promise<void> {
  const mine = ++turn;
  status.textContent = `Chargement de ${name}…`;
  try {
    const container = await LoadAssetContainerAsync(source, scene, { pluginExtension: '.glb' });
    if (mine !== turn) return container.dispose();
    if (loaded) {
      loaded.stage.dispose();
      loaded.container.dispose();
      for (const old of loaded.materials) old.dispose();
    }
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
    loaded = { container, stage, materials: [...materials.values()] };
    settle();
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
if (params.has('route')) road.value = params.get('route')!;
night.checked = params.has('nuit');
series.checked = params.has('serie');
camera.radius = Number(params.get('distance')) || 6;

models.addEventListener('change', () => void showSelected());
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
  if (url)
    void version(url)
      .then((now) => (now !== versions.get(url) ? showSelected() : undefined))
      .catch(() => {});
}, 1500);
engine.runRenderLoop(() => scene.render());

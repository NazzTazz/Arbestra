import '@babylonjs/core/Shaders/default.vertex';
import '@babylonjs/core/Shaders/default.fragment';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TimberThatch } from '../src/scene/timber-thatch';
import { buildPresentation } from '../src/scene/building-presentation';

// A study, outside the game: the models of the village are read, never changed.
type Look = 'today' | 'belfry' | 'roof' | 'both';
const W = 760,
  H = 470;
const canvas = document.createElement('canvas');
canvas.width = W;
canvas.height = H;
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
const scene = new Scene(engine);
scene.clearColor = new Color4(0.2, 0.27, 0.15, 1);
const camera = new ArcRotateCamera('c', -Math.PI / 2 + 0.6, 1, 20, Vector3.Zero(), scene);
camera.minZ = 0.1;
camera.maxZ = 2000;
const sky = new HemisphericLight('sky', new Vector3(-0.35, 1, -0.25), scene);
sky.groundColor = new Color3(0.18, 0.22, 0.14);
const sun = new DirectionalLight('sun', new Vector3(-0.62, -1, 0.42), scene);
sun.diffuse = new Color3(1, 0.86, 0.66);
const mat = (name: string, hex: string, glow = 0) => {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.FromHexString(hex);
  m.specularColor = Color3.Black();
  m.emissiveColor = m.diffuseColor.scale(glow);
  return m;
};
const grass = mat('grass', '#4d6a35'),
  slate = mat('slate', '#2f62a6', 0.1),
  wood = mat('wood', '#7a5539'),
  stone = mat('stone', '#d9d2c2'),
  dial = mat('dial', '#fff2c4', 0.75),
  hand = mat('hand', '#2a221c'),
  gold = mat('gold', '#e6b84a', 0.3);
slate.backFaceCulling = false;
MeshBuilder.CreateGround('g', { width: 900, height: 900 }, scene).material = grass;
const kit = new TimberThatch(scene);
kit.lod = 2;

const box = (p: Mesh, w: number, h: number, d: number, x: number, y: number, z: number, m: StandardMaterial) => {
  const b = MeshBuilder.CreateBox('b', { width: w, height: h, depth: d }, scene);
  b.position.set(x, y + h / 2, z);
  b.material = m;
  b.parent = p;
};
const spire = (p: Mesh, side: number, h: number, x: number, y: number, z: number) => {
  const s = MeshBuilder.CreateCylinder(
    's',
    { diameterTop: 0, diameterBottom: side * Math.SQRT2, height: h, tessellation: 4 },
    scene,
  );
  s.rotation.y = Math.PI / 4;
  s.position.set(x, y + h / 2, z);
  s.material = slate;
  s.parent = p;
  s.convertToFlatShadedMesh();
  const ball = MeshBuilder.CreateSphere('ball', { diameter: 0.22, segments: 6 }, scene);
  ball.position.set(x, y + h + 0.05, z);
  ball.material = gold;
  ball.parent = p;
};
/** A hipped roof: `run` is how far the ridge stops short of each end. */
const hipped = (p: Mesh, w: number, d: number, h: number, run: number, x: number, y: number, z: number) => {
  const a = w / 2,
    b = d / 2,
    r = b - run,
    v = [
      [-a, 0, -b],
      [a, 0, -b],
      [a, 0, b],
      [-a, 0, b],
      [0, h, -r],
      [0, h, r],
    ],
    faces = [
      [0, 4, 1],
      [1, 4, 5],
      [1, 5, 2],
      [2, 5, 3],
      [3, 5, 4],
      [3, 4, 0],
    ],
    data = new VertexData();
  data.positions = faces.flat().flatMap((i) => v[i]!);
  data.indices = faces.flat().map((_, i) => i);
  const normals: number[] = [];
  VertexData.ComputeNormals(data.positions, data.indices, normals);
  data.normals = normals.some((n, i) => i % 3 === 1 && n < 0) ? normals.map((n) => -n) : normals;
  const m = new Mesh('roof', scene);
  data.applyToMesh(m);
  m.position.set(x, y, z);
  m.material = slate;
  m.parent = p;
};
const clock = (p: Mesh, half: number, size: number, x: number, y: number, z: number) => {
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const c = MeshBuilder.CreateCylinder('dial', { diameter: size, height: 0.06, tessellation: 20 }, scene);
    if (dx) c.rotation.z = Math.PI / 2;
    else c.rotation.x = Math.PI / 2;
    c.position.set(x + dx * (half + 0.02), y, z + dz * (half + 0.02));
    c.material = dial;
    c.parent = p;
    for (const [len, turn] of [
      [0.4, 0.5],
      [0.28, 2.2],
    ] as const) {
      const n = MeshBuilder.CreateBox(
          'n',
          { width: dx ? 0.03 : 0.06, height: size * len, depth: dx ? 0.06 : 0.03 },
          scene,
        ),
        o = (size * len) / 2;
      const across = Math.sin(turn) * o,
        up = Math.cos(turn) * o;
      n.position.set(x + dx * (half + 0.07) + (dx ? 0 : across), y + up, z + dz * (half + 0.07) + (dx ? across : 0));
      if (dx) n.rotation.x = turn;
      else n.rotation.z = -turn;
      n.material = hand;
      n.parent = p;
    }
  }
};
export function hall(level: 1 | 2, look: Look): Mesh {
  const root = buildPresentation(kit, 'town-hall', level);
  const b = root.getHierarchyBoundingVectors(true);
  (window as any).__bounds = { ...(window as any).__bounds, [level]: [b.min.asArray(), b.max.asArray()] };
  if (look === 'today') return root;
  const tower = look !== 'roof',
    roof = look !== 'belfry';
  if (level === 1) {
    if (roof) hipped(root, 3.15, 5.25, 1.55, 0, 0, 1.62, 0);
    if (tower) {
      const z = -1.55;
      box(root, 1.05, 4.1, 1.05, 0, 0, z, wood);
      for (const [x, dz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const)
        box(root, 0.14, 0.75, 0.14, x * 0.45, 4.1, z + dz * 0.45, wood);
      box(root, 0.34, 0.4, 0.34, 0, 4.25, z, gold);
      spire(root, 1.35, 1.5, 0, 4.85, z);
    } else {
      box(root, 0.6, 0.55, 0.6, 0, 3.35, 0, wood);
      spire(root, 0.85, 0.75, 0, 3.9, 0);
    }
  } else {
    if (roof) {
      for (const m of root.getDescendants(false))
        if (/clock|pavilion|resource/i.test(m.name) && !m.isDisposed()) m.dispose();
      hipped(root, 2.6, 5, 2, 1.3, 0.05, 3.3, 0);
    }
    if (tower) {
      const x = 0.55,
        z = -1.55,
        side = 1.3;
      box(root, side, 6.3, side, x, 0, z, stone);
      box(root, side + 0.18, 0.16, side + 0.18, x, 4.55, z, stone);
      box(root, side + 0.22, 0.18, side + 0.22, x, 6.3, z, stone);
      clock(root, side / 2, 1.05, x, 5.45, z);
      spire(root, side + 0.3, 2.5, x, 6.48, z);
    } else {
      box(root, 0.8, 0.95, 0.8, 0.05, 5.05, 0, stone);
      clock(root, 0.4, 0.6, 0.05, 5.6, 0);
      spire(root, 1.05, 1.1, 0.05, 6, 0);
    }
  }
  return root;
}
/** A village as the region view shows it: the hall is in the middle of the others. */
function village(level: 1 | 2, look: Look): Mesh {
  const group = new Mesh('village', scene),
    C = 2.5;
  const put = (code: string, l: number, x: number, z: number, turn = 0) => {
    const m = code === 'hall' ? hall(level, look) : buildPresentation(kit, code, l);
    m.parent = group;
    m.position.set(x * C, 0, z * C);
    m.rotation.y += (turn * Math.PI) / 2;
  };
  put('hall', level, 0, 0.5);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) put('dwelling', level, -9 + i * 1.6, -7 + j * 2, j % 2);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) put('dwelling', 1, 4 + i * 1.6, 5 + j * 2, i % 2);
  put('university', level, 7, -5);
  put('sawmill', level, -5, 5);
  put('sawmill', level, -7.5, 6);
  put('stonemason', 1, 1, -5);
  return group;
}
async function shoot(make: () => Mesh, radius: number, beta: number, y: number, fov: number, night = false, zoom = 1) {
  const root = make();
  camera.target.set(0, y, 0);
  camera.radius = radius;
  camera.beta = beta;
  camera.fov = fov / zoom;
  sky.intensity = night ? 0.2 : 0.5;
  sun.intensity = night ? 0.05 : 0.6;
  scene.clearColor = night ? new Color4(0.05, 0.07, 0.06, 1) : new Color4(0.2, 0.27, 0.15, 1);
  await scene.whenReadyAsync();
  scene.render();
  scene.render();
  const url = canvas.toDataURL('image/jpeg', 0.92);
  root.dispose(false, false);
  return url;
}
const LOOKS: Array<[Look, string]> = [
  ['today', "Aujourd'hui"],
  ['belfry', 'A · Le beffroi'],
  ['roof', 'B · Le grand toit bleu'],
  ['both', 'C · Beffroi et toit bleu'],
];
document.body.style.cssText =
  'margin:0;padding:18px;background:#13221e;color:#f4eedb;font:15px Georgia,serif;width:1500px;box-sizing:border-box';
const grid = document.createElement('div');
grid.style.cssText = 'display:grid;grid-template-columns:90px repeat(4,1fr);gap:8px;align-items:center';
document.body.append(grid);
const cell = (html: string) => {
  const d = document.createElement('div');
  d.innerHTML = html;
  d.style.textAlign = 'center';
  grid.append(d);
};
cell('');
for (const [, name] of LOOKS) cell(`<b>${name}</b>`);
const rows: Array<[string, (l: Look) => Promise<string>]> = [
  ['Niveau 1, de près', (l) => shoot(() => hall(1, l), 15, 1.05, 2.2, 0.55)],
  ['Niveau 2, de près', (l) => shoot(() => hall(2, l), 19, 1.1, 3.6, 0.55)],
  ['Niveau 1, vue région', (l) => shoot(() => village(1, l), 260, 0.66, 0, 0.63 * (H / 957), false, 2)],
  ['Niveau 2, vue région', (l) => shoot(() => village(2, l), 260, 0.66, 0, 0.63 * (H / 957), false, 2)],
  ['Niveau 2, la nuit', (l) => shoot(() => village(2, l), 260, 0.66, 0, 0.63 * (H / 957), true, 2)],
  ['Niveau 2, au plus loin', (l) => shoot(() => village(2, l), 560, 0.24, 0, 0.85 * (H / 957), false, 2)],
];
for (const [name, shot] of rows) {
  cell(name);
  for (const [l] of LOOKS) cell(`<img src="${await shot(l)}" style="width:100%;display:block;border-radius:4px">`);
}
document.body.dataset.done = '1';

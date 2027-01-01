import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { PLAZA_ELEMENT_WIDTHS, plazaElementSpan } from '@arbestra/contracts';
import { readGlb } from './glb';
import { ORACLE_STATUE_BRIGHTNESS, ORACLE_STATUE_FAR, ORACLE_STATUE_URL, OracleStatues } from './oracle-statue';
import { CELL_UNITS } from './world-space';

const download = readFileSync(new URL(`../../public${ORACLE_STATUE_URL}`, import.meta.url)),
  file = gunzipSync(download);
const bytes = () => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;

async function plaza(run: (statues: OracleStatues, scene: Scene, fetched: () => number) => Promise<void> | void) {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'data:,', revokeObjectURL: () => {} }));
  const engine = new NullEngine(),
    scene = new Scene(engine),
    model = vi.fn(async () => bytes()),
    statues = new OracleStatues(scene, model);
  try {
    await run(statues, scene, () => model.mock.calls.length);
  } finally {
    statues.dispose();
    scene.dispose();
    engine.dispose();
  }
}

it('stays a small download, in metres, on the centre of its base', () => {
  expect(download.byteLength).toBeLessThan(900_000);
  const { nodes } = readGlb(bytes());
  expect([...nodes.keys()].sort()).toEqual(['Chat_LOD0', 'Chat_LOD1', 'Oracle_LOD0', 'Oracle_LOD1', 'Oracle_support']);
  const points = ['Oracle_LOD0', 'Chat_LOD0', 'Oracle_support'].flatMap((name) => nodes.get(name)![0]!.positions),
    range = (axis: number) => {
      const values = points.filter((_, i) => i % 3 === axis);
      return [values.reduce((a, b) => Math.min(a, b)), values.reduce((a, b) => Math.max(a, b))];
    };
  for (const [axis, [low, high]] of [
    [-0.5, 0.5],
    [0, 2],
    [-0.54, 0.54],
  ].entries()) {
    expect(range(axis)[0]).toBeCloseTo(low!, 2);
    expect(range(axis)[1]).toBeCloseTo(high!, 2);
  }
  // It fits the place the catalogue gives it.
  expect(1.08 / CELL_UNITS).toBeLessThanOrEqual(PLAZA_ELEMENT_WIDTHS.oracle_statue);
  expect(plazaElementSpan('oracle_statue')).toBe(2);
});

it('is smooth: neighbouring faces share their vertices and normals', () => {
  const { nodes } = readGlb(bytes());
  for (const name of ['Oracle_LOD0', 'Oracle_LOD1', 'Chat_LOD0', 'Chat_LOD1']) {
    const { positions, indices } = nodes.get(name)![0]!;
    // Faceted, there would be one vertex per corner of each face.
    expect(positions.length / 3).toBeLessThan(indices.length / 2);
  }
});

it('loads its file and its two images once, whatever the levels and the copies', () =>
  plaza(async (statues, scene, fetched) => {
    const before = scene.textures.length;
    await Promise.all([statues.load(), statues.load()]);
    statues.create(0);
    statues.create(1);
    await statues.load();
    expect(fetched()).toBe(1);
    expect(scene.textures.length - before).toBe(2);
    const near = scene.getMeshByName('Oracle_LOD0') as Mesh,
      far = scene.getMeshByName('Oracle_LOD1') as Mesh,
      stone = near.material as StandardMaterial;
    expect(far.material).toBe(stone);
    expect(scene.getMeshByName('Chat_LOD0')!.material).toBe(stone);
    expect(stone.diffuseTexture).toBeTruthy();
    expect(stone.bumpTexture).toBeTruthy();
    // Brighter than its images, or it is lost at night.
    expect(stone.diffuseColor.r).toBe(ORACLE_STATUE_BRIGHTNESS.stone);
    const plinth = scene.getMeshByName('Oracle_support')!.material as StandardMaterial;
    expect(plinth.diffuseColor.r).toBe(ORACLE_STATUE_BRIGHTNESS.plinth);
  }));

it('takes the light model from afar, and keeps the cat an object of its own', () =>
  plaza(async (statues, scene) => {
    await statues.load();
    const { root, cat } = statues.create(0),
      camera = new FreeCamera('eye', new Vector3(0, 1, -ORACLE_STATUE_FAR + 3), scene),
      shown = (mesh: InstancedMesh) => {
        camera.computeWorldMatrix();
        mesh.computeWorldMatrix(true);
        return mesh.getLOD(camera).name;
      },
      woman = root.getChildMeshes().find(({ name }) => name === 'Oracle_LOD0') as InstancedMesh;
    expect(cat).toBeInstanceOf(InstancedMesh);
    expect(cat).not.toBe(woman);
    expect([shown(woman), shown(cat as InstancedMesh)]).toEqual(['Oracle_LOD0', 'Chat_LOD0']);
    camera.position.z = -ORACLE_STATUE_FAR - 3;
    expect([shown(woman), shown(cat as InstancedMesh)]).toEqual(['Oracle_LOD1', 'Chat_LOD1']);
  }));

it.each([
  [0, 1, 0],
  [1, 0, 1],
  [2, -1, 0],
  [3, 0, -1],
])('looks the right way after %i quarter turns', (turns, x, z) =>
  plaza(async (statues) => {
    await statues.load();
    const { root } = statues.create(turns),
      front = Vector3.TransformNormal(new Vector3(0, 0, 1), root.computeWorldMatrix(true));
    expect(front.x).toBeCloseTo(x);
    expect(front.z).toBeCloseTo(z);
  }),
);

it('leaves nothing behind when a statue or the whole goes', () =>
  plaza(async (statues, scene) => {
    await statues.load();
    const meshes = scene.meshes.length,
      red = new StandardMaterial('red', scene);
    for (let i = 0; i < 40; i++) statues.create(i % 4, i % 2 ? () => red : undefined).root.dispose();
    expect(scene.meshes.length).toBe(meshes);
    statues.dispose();
    expect([scene.meshes.length, scene.textures.length]).toEqual([0, 0]);
  }));

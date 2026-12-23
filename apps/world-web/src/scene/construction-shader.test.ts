import { expect, it } from 'vitest';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { AssetContainer } from '@babylonjs/core/assetContainer';
import { Scene } from '@babylonjs/core/scene';
import { instantiateBakedBuilding } from './building-assets';
import { NEVER } from './construction-format';
import { constructionClock, CONSTRUCTION_CLOCK, ConstructionPlugin, prepareConstruction } from './construction-shader';
import { DemolitionTint } from './demolition-tint';

function setup() {
  const engine = new NullEngine();
  engine.getCaps().instancedArrays = true;
  const scene = new Scene(engine),
    camera = new ArcRotateCamera('camera', 0, 1, 20, Vector3.Zero(), scene),
    container = new AssetContainer(scene),
    root = new Mesh('asset', scene),
    wall = MeshBuilder.CreateBox('wall', {}, scene);
  wall.parent = root;
  wall.rotation.y = Math.PI / 2;
  wall.material = new StandardMaterial('stone', scene);
  // A box has 24 vertices: a first piece from one metre along +x, a second from below.
  wall.metadata = {
    construction: {
      role: 'building',
      pieces: [10, -NEVER, NEVER, 1, 0, 0, 0.2, 1, 1, 14, 5, 9, 0, -2, 0, 0, 1.5, 0.5],
    },
  };
  container.meshes.push(root, wall);
  container.materials.push(wall.material);
  container.removeAllFromScene();
  scene.activeCamera = camera;
  const site = (name: string) => {
    const parent = new Mesh(name, scene);
    instantiateBakedBuilding(container, parent);
    return parent.getChildMeshes().find((m) => m.getTotalVertices()) as InstancedMesh;
  };
  return { engine, scene, container, wall, material: wall.material as StandardMaterial, site };
}
/** NullEngine compiles a new effect on the next tick, and draws nothing until then. */
async function draw(scene: Scene) {
  scene.render();
  await new Promise((resolve) => setTimeout(resolve, 50));
  scene.render();
}
const stored = (mesh: Mesh): Float32Array =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (mesh as any)._userInstancedBuffersStorage.data[CONSTRUCTION_CLOCK];

it('expands each piece onto its vertices, its trajectory turned into the mesh frame', () => {
  const { engine, scene, container, wall } = setup();
  try {
    prepareConstruction(container);
    prepareConstruction(container);
    const from = wall.getVerticesData('constructionFrom')!,
      time = wall.getVerticesData('constructionTime')!;
    expect(from).toHaveLength(24 * 4);
    // Turned a quarter, the mesh's +z is the building's +x.
    expect([...from.slice(0, 4)].map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0, 1, 0.2]);
    expect([...time.slice(9 * 4, 10 * 4)]).toEqual([-NEVER, NEVER, 1, 1]);
    expect([...from.slice(10 * 4, 10 * 4 + 4)].map((v) => Math.round(v * 1000) / 1000)).toEqual([0, -2, 0, 0]);
    expect([...time.slice(23 * 4)]).toEqual([5, 9, 1.5, 0.5]);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('gives a painted wall its coats instead of a trajectory', async () => {
  const { engine, scene, container, wall, site } = setup();
  try {
    wall.metadata.construction = {
      role: 'paint',
      pieces: [24, 50, NEVER, 0, 0, 0, 0, 1, 1],
      paint: { black: 50, blackSeconds: 3, colours: 54, coloursSeconds: 4 },
    };
    prepareConstruction(container);
    expect(wall.isVerticesDataPresent('constructionTime')).toBe(false);
    const paint = wall.getVerticesData('constructionPaint')!;
    expect(paint).toHaveLength(24 * 4);
    expect([...paint.slice(23 * 4)]).toEqual([50, 3, 54, 4]);
    site('a').instancedBuffers[CONSTRUCTION_CLOCK] = constructionClock(52);
    await draw(scene);
    const subMesh = wall.subMeshes[0]!,
      defines = subMesh.materialDefines as unknown as Record<string, unknown>;
    expect([defines.CONSTRUCTION, defines.CONSTRUCTION_PAINT]).toEqual([false, true]);
    expect(subMesh.effect!.getAttributesNames()).toEqual(
      expect.arrayContaining(['constructionPaint', CONSTRUCTION_CLOCK]),
    );
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('refuses pieces that do not cover the mesh', () => {
  const { engine, scene, container, wall } = setup();
  try {
    wall.metadata.construction.pieces = [10, 0, NEVER, 0, 0, 0, 0, 1, 1];
    expect(() => prepareConstruction(container)).toThrow(/wall/);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('draws the sites of one model with a clock each, one site or several', async () => {
  const { engine, scene, container, wall, material, site } = setup();
  try {
    prepareConstruction(container);
    const first = site('a');
    first.instancedBuffers[CONSTRUCTION_CLOCK] = constructionClock(3);
    await draw(scene);
    expect(material.pluginManager?.getPlugin('Construction')).toBeInstanceOf(ConstructionPlugin);
    const subMesh = wall.subMeshes[0]!,
      defines = subMesh.materialDefines as unknown as Record<string, unknown>;
    expect(defines.CONSTRUCTION).toBe(true);
    expect(defines.INSTANCES).toBe(true);
    expect(subMesh.effect!.getAttributesNames()).toEqual(
      expect.arrayContaining(['constructionFrom', 'constructionTime', CONSTRUCTION_CLOCK]),
    );
    // NullEngine compiles nothing: check the code handed to the shader processor.
    const code = (material.pluginManager!.getPlugin('Construction') as ConstructionPlugin).getCustomCode('vertex')!;
    expect(code.CUSTOM_VERTEX_DEFINITIONS).toContain('vec3 constructionPosition(');
    expect(code.CUSTOM_VERTEX_UPDATE_POSITION).toContain('positionUpdated = constructionPosition(positionUpdated');
    expect(stored(wall)[0]).toBe(4);
    const second = site('b');
    second.instancedBuffers[CONSTRUCTION_CLOCK] = constructionClock(7);
    await draw(scene);
    expect([...stored(wall).slice(0, 2)].sort()).toEqual([4, 8]);
    first.parent!.dispose(false, false);
    await draw(scene);
    expect(stored(wall)[0]).toBe(8);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('survives the demolition red, whose copy of the mesh keeps the pieces', async () => {
  const { engine, scene, container, site } = setup();
  try {
    prepareConstruction(container);
    const instance = site('a');
    instance.instancedBuffers[CONSTRUCTION_CLOCK] = constructionClock(3);
    await draw(scene);
    const tint = new DemolitionTint(scene);
    tint.tint('building:a', [instance.parent as Mesh]);
    const copy = instance.getChildMeshes()[0] as InstancedMesh;
    expect(copy.sourceMesh).not.toBe(instance.sourceMesh);
    expect(() => scene.render()).not.toThrow();
    expect((copy.sourceMesh.material as StandardMaterial).pluginManager?.getPlugin('Construction')).toBeTruthy();
    copy.instancedBuffers[CONSTRUCTION_CLOCK] = constructionClock(3);
    await draw(scene);
    expect(stored(copy.sourceMesh)[0]).toBe(4);
    tint.dispose();
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

import { afterEach, beforeEach, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { CrewFigures, Held, REBEL_CLOTHES, type FigureLook } from './crew-figures';
import { HAIR_STYLES, villagerPieceData } from './worker-figure';

let scene: Scene;
beforeEach(() => {
  scene = new Scene(new NullEngine());
});
afterEach(() => scene.dispose());

const material = (name: string, colour: string) => {
  const made = new StandardMaterial(name, scene);
  made.diffuseColor = Color3.FromHexString(colour);
  return made;
};
const materials = () => ({
  skin: ['#ff0000', '#ee0000'].map((c, i) => material(`skin-${i}`, c)),
  clothes: ['#00ff00', '#00ee00'].map((c, i) => material(`clothes-${i}`, c)),
  hair: ['#0000ff', '#0000ee'].map((c, i) => material(`hair-${i}`, c)),
  pants: material('pants', '#333333'),
  white: material('white', '#ffffff'),
  stone: material('stone', '#666666'),
  timber: material('timber', '#996633'),
});
const pose = { bL: 0.1, bR: 0.2, buste: 0.3, jL: 0.4, jR: 0.5, yaw: 0 };
const look = (over: Partial<FigureLook> = {}): FigureLook => ({ skin: 1, clothes: 0, hair: 1, style: 2, ...over });
const sent = (mesh: Mesh): Record<string, Float32Array> => {
  const inner = mesh as unknown as {
    _userThinInstanceBuffersStorage: { data: Record<string, Float32Array> };
    _thinInstanceDataStorage: { matrixData: Float32Array };
  };
  return { ...inner._userThinInstanceBuffersStorage.data, matrix: inner._thinInstanceDataStorage.matrixData };
};

it('holds every piece a builder may wear or carry in one mesh', () => {
  const { mesh } = new CrewFigures(scene, materials(), 4),
    vertices = mesh.getVerticesData('crewVertex')!,
    count = (test: (part: number, slot: number, option: number) => boolean) => {
      let n = 0;
      for (let v = 0; v < vertices.length; v += 4) if (test(vertices[v]!, vertices[v + 1]!, vertices[v + 2]!)) n++;
      return n;
    },
    size = (name: Parameters<typeof villagerPieceData>[0]) => villagerPieceData(name).positions!.length / 3;
  expect(vertices).toHaveLength(4 * mesh.getTotalVertices());
  // Waist: tunic, head, the three heads of hair and the hat. Arms: sleeves and hands. Legs.
  expect(count((part, slot) => part === 1 && slot === 1)).toBe(size('tunique'));
  expect(count((part, slot) => part === 1 && slot === 0)).toBe(size('tete'));
  HAIR_STYLES.forEach((style, i) =>
    expect(count((_, slot, option) => slot === 2 && option === i + 1)).toBe(size(`cheveux-${style}`)),
  );
  for (const arm of [2, 3]) {
    expect(count((part, _, option) => part === arm && !option)).toBe(size('bras') + size('main'));
    expect(count((part) => part === arm + 2)).toBe(size('jambe'));
  }
  // The mallet hangs from the right arm; the loads from the body.
  expect(count((part, _, option) => option === Held.Mallet && part === 3)).toBe(size('outil-masse'));
  for (const load of [Held.Block, Held.Plank]) expect(count((part, _, o) => o === load && part === 0)).toBe(24);
  // A cap for the crew; for a rebel a beret and a scarf, a brush in one hand and a pot in the other.
  const worn = (who: number) => {
    let n = 0;
    for (let v = 0; v < vertices.length; v += 4)
      if (vertices[v + 3] === who && vertices[v] === 1 && !vertices[v + 2]) n++;
    return n;
  };
  expect(worn(1)).toBe(size('chapeau-bonnet'));
  expect(worn(2)).toBe(size('chapeau-beret') + 2 * 24);
  for (const arm of [2, 3]) expect(count((part, _, o) => o === Held.Brush && part === arm)).toBe(2 * 24);
  expect(scene.transformNodes).toHaveLength(0);
});

it('dresses a rebel by the clothes alone', () => {
  const crews = new CrewFigures(scene, materials(), 1),
    vertex = Object.values(crews.mesh.material!.pluginManager!.getPlugin('Crew')!.getCustomCode('vertex')!).join('\n');
  crews.add({ x: 0, y: 0, z: 0 }, 0, pose, look({ clothes: REBEL_CLOTHES }), Held.Brush);
  crews.flush();
  expect(sent(crews.mesh).crewLook![2]).toBe(1 + 8 * REBEL_CLOTHES + 64);
  expect(vertex).toContain('bool rebel = mod(floor(look.z / 8.0), 8.0) > 6.5;');
  crews.dispose();
});

it('draws the builders of the frame and nobody else', () => {
  const crews = new CrewFigures(scene, materials(), 2),
    { mesh } = crews;
  expect(mesh.isEnabled()).toBe(false);
  crews.add({ x: 3, y: 1, z: -2 }, Math.PI / 2, pose, look(), Held.Plank);
  crews.add({ x: 5, y: 0, z: 0 }, 0, pose, look({ clothes: 1 }), Held.Nothing);
  // No room for a third: it is left out, not written over another.
  crews.add({ x: 9, y: 9, z: 9 }, 0, pose, look(), Held.Nothing);
  crews.flush();
  expect([mesh.isEnabled(), mesh.thinInstanceCount]).toEqual([true, 2]);
  const { matrix, crewLimbs, crewLook } = sent(mesh);
  // The front, +Z, turned a quarter towards +X.
  expect([...matrix!.slice(8, 11)]).toEqual([expect.closeTo(1), 0, expect.closeTo(0)]);
  expect([...matrix!.slice(12, 16)]).toEqual([3, 1, -2, 1]);
  expect([...matrix!.slice(28, 31)]).toEqual([5, 0, 0]);
  expect([...crewLimbs!.slice(0, 4)]).toEqual([0.1, 0.2, 0.4, 0.5].map((v) => expect.closeTo(v)));
  expect([...crewLook!]).toEqual([expect.closeTo(0.3), 3, 1 + 64, 12, expect.closeTo(0.3), 3, 1 + 8 + 64, 0]);
  crews.flush();
  expect(mesh.isEnabled()).toBe(false);
  crews.dispose();
  expect(scene.meshes).toHaveLength(0);
});

it('takes the colours of the village figurines, in the light they take', () => {
  const { mesh } = new CrewFigures(scene, materials(), 1),
    plugin = mesh.material!.pluginManager!.getPlugin('Crew')!,
    vertex = Object.values(plugin.getCustomCode('vertex')!).join('\n');
  expect(vertex).toContain('vec3(1.0, 0.0, 0.0)');
  expect(vertex).toContain(`vec3(0.0, 0.0, ${238 / 255})`);
  // Numbers GLSL would read as integers do not compile.
  expect(vertex).not.toMatch(/vec3\([^)]*(?<![\d.])\d+(?=[,)])/);
  expect(plugin.getCustomCode('fragment')!.CUSTOM_FRAGMENT_UPDATE_DIFFUSE).toContain('diffuseColor = ');
});

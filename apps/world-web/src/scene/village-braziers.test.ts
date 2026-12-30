import { expect, it, vi } from 'vitest';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ClusteredLightContainer } from '@babylonjs/core/Lights/Clustered/clusteredLightContainer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { Particle } from '@babylonjs/core/Particles/particle';
import type { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
import type { CustomParticleEmitter } from '@babylonjs/core/Particles/EmitterTypes/customParticleEmitter';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { bindBrazierLights, brazierBlocks, roadCorners, setSceneNight, VillageBraziers } from './village-braziers';
import { buildStonemasonFire } from './stonemason-factory';
import { TimberThatch } from './timber-thatch';
import { emptyInfrastructure, type TravelRoute, type VillageState } from '@arbestra/contracts';
import { BrazierMeshIndex } from './brazier-mesh-index';
import { WorldSpace } from './world-space';

it('does not query fallback light receivers during the day, including after a night', () => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { putImageData() {} };
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
  const engine = new NullEngine(),
    scene = new Scene(engine),
    braziers = new VillageBraziers(scene);
  const nearby = vi.spyOn(BrazierMeshIndex.prototype, 'nearby');
  try {
    MeshBuilder.CreateBox('receiver', {}, scene);
    braziers.updatePoints([{ id: 'fire', x: 0, y: 0, z: 0, seed: 0.4 }]);
    for (let now = 1000; now <= 5000; now += 1000) braziers.animate(now, false, 1);
    expect(nearby).not.toHaveBeenCalled();
    braziers.animate(6000, true, 1);
    expect(nearby).toHaveBeenCalledTimes(1);
    for (let now = 7000; now <= 12000; now += 1000) braziers.animate(now, false, 1);
    expect(nearby).toHaveBeenCalledTimes(1);
    expect(scene.getLightByName('brazier-light-0')!.isEnabled()).toBe(false);
    expect(scene.getLightByName('brazier-light-0')!.intensity).toBe(0);
    braziers.animate(13000, true, 1);
    expect(nearby).toHaveBeenCalledTimes(2);
  } finally {
    nearby.mockRestore();
    braziers.dispose();
    scene.dispose();
    engine.dispose();
    vi.unstubAllGlobals();
  }
});

it('illuminates receivers with every brazier group within the material light budget and preserves independent lifetimes', () => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { putImageData() {} };
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
  const engine = new NullEngine(),
    scene = new Scene(engine);
  Object.assign(engine.getCaps(), {
    texelFetch: true,
    colorBufferFloat: true,
    blendFloat: true,
    shaderFloatPrecision: 23,
  });
  Object.defineProperty(engine, 'version', { value: 2 });
  new HemisphericLight('sky', Vector3.Up(), scene);
  new DirectionalLight('sun', Vector3.Down(), scene);
  const ground = MeshBuilder.CreateGround('receiver', { width: 20, height: 20 }, scene),
    material = new StandardMaterial('receiver', scene);
  ground.material = material;
  const groups = [new VillageBraziers(scene), new VillageBraziers(scene), new VillageBraziers(scene)];
  try {
    groups.forEach((group, i) => {
      group.updatePoints([{ id: `fire-${i}`, x: i, y: 0, z: 0, seed: 0.4 }]);
      group.animate(1000, true, 1);
    });
    const received = () =>
      ground.lightSources
        .slice(0, material.maxSimultaneousLights)
        .flatMap((light) => (light instanceof ClusteredLightContainer ? light.lights : []));
    expect(
      received()
        .map((light) => (light as PointLight).position.x)
        .sort(),
    ).toEqual([0, 1, 2]);
    const cluster = scene.lights.find((light) => light instanceof ClusteredLightContainer) as ClusteredLightContainer;
    expect(scene.lights.filter((light) => light instanceof ClusteredLightContainer)).toHaveLength(1);
    const [road, hall, workshop] = [0, 1, 2].map(
      (x) => cluster.lights.find((l) => (l as PointLight).position.x === x)!,
    );
    groups[0]!.animate(2000, false, 1);
    expect(road!.intensity).toBe(0);
    expect(hall!.intensity).toBeGreaterThan(0);
    expect(workshop!.intensity).toBeGreaterThan(0);
    expect(received()).toContain(hall);
    expect(received()).toContain(workshop);
    groups[1]!.animate(2000, true, 0);
    expect(hall!.intensity).toBe(0);
    expect(cluster.isEnabled()).toBe(true);
    groups[2]!.dispose();
    expect(workshop!.isDisposed()).toBe(true);
    expect(hall!.isDisposed()).toBe(false);
    expect(cluster.isEnabled()).toBe(false);
    groups[0]!.animate(3000, true, 1);
    expect(received()).toContain(road);
    expect(road!.intensity).toBeGreaterThan(0);
    groups[0]!.updatePoints([{ id: 'fire-0', x: -80, y: 0.5, z: -80, seed: 0.4 }]);
    expect(cluster.lights).toContain(road);
    expect((road as PointLight).position.asArray()).toEqual([-80, 0.66, -80]);
    groups[0]!.dispose();
    groups[1]!.dispose();
    expect(cluster.isDisposed()).toBe(true);
    expect(scene.lights.map((light) => light.name)).toEqual(['sky', 'sun']);
  } finally {
    for (const group of groups) group.dispose();
    scene.dispose();
    engine.dispose();
    vi.unstubAllGlobals();
  }
});

it.each(['equipment', 'decoration'])(
  'moves %s braziers with their lights and flames without rebuilding, then removes absent items',
  (kind) => {
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(
          public width: number,
          public height: number,
        ) {}
        getContext() {
          return { putImageData() {} };
        }
      },
    );
    vi.stubGlobal(
      'ImageData',
      class {
        data: Uint8ClampedArray;
        constructor(width: number, height: number) {
          this.data = new Uint8ClampedArray(width * height * 4);
        }
      },
    );
    const engine = new NullEngine(),
      scene = new Scene(engine),
      braziers = new VillageBraziers(scene);
    try {
      const point = {
        ...(kind === 'equipment' ? { id: 'brazier-1' } : { renderKey: 'campus:building:1' }),
        x: 10,
        y: 1,
        z: 20,
        seed: 0.4,
      };
      braziers.updatePoints([point]);
      const masonry = scene.getMeshByName('brazier-masonry')!,
        light = scene.getLightByName('brazier-light-0') as PointLight,
        flame = scene.particleSystems[0] as ParticleSystem;
      const particle = new Particle(flame);
      particle.position.set(10, 1.4, 20);
      flame.particles.push(particle);
      const centre = masonry.getBoundingInfo().boundingBox.centerWorld.clone(),
        lightPosition = light.position.clone();
      braziers.updatePoints([{ ...point, x: -70, y: 1.5, z: -60 }]);
      const shift = new Vector3(-80, 0.5, -80);
      expect(scene.getMeshByName('brazier-masonry')).toBe(masonry);
      expect(masonry.isDisposed()).toBe(false);
      expect(masonry.isWorldMatrixFrozen).toBe(true);
      expect(masonry.isPickable).toBe(kind === 'equipment');
      expect(masonry.metadata?.equipmentId).toBe(kind === 'equipment' ? 'brazier-1' : undefined);
      expect(masonry.getBoundingInfo().boundingBox.centerWorld.equalsWithEpsilon(centre.add(shift), 1e-5)).toBe(true);
      // One shared flame system (rendering P2): its emitter stays at the origin,
      // the live flames follow the shift and new ones are born at the new point.
      expect(scene.particleSystems).toEqual([flame]);
      expect((flame.emitter as Vector3).equalsWithEpsilon(Vector3.Zero())).toBe(true);
      expect(particle.position.equalsWithEpsilon(new Vector3(-70, 1.9, -60))).toBe(true);
      const born = new Vector3();
      (flame.particleEmitterType as CustomParticleEmitter).particlePositionGenerator(0, particle, born);
      expect(Vector3.Distance(born, new Vector3(-70, 1.6, -60))).toBeLessThan(0.02);
      expect(scene.getLightByName('brazier-light-0')).toBe(light);
      expect(light.position.equalsWithEpsilon(lightPosition.add(shift))).toBe(true);
      // A streamed brazier reuses the shared masonry geometry, placed by its own transform.
      braziers.updatePoints([
        { ...point, x: -70, y: 1.5, z: -60 },
        { id: 'brazier-2', x: 4, y: 2, z: 6, seed: 0.7 },
      ]);
      const second = scene.meshes.find((m) => m.metadata?.equipmentId === 'brazier-2');
      expect((second as Mesh).geometry).toBe((masonry as Mesh).geometry);
      expect(
        second!
          .getBoundingInfo()
          .boundingBox.centerWorld.subtract(new Vector3(4, 2, 6))
          .length(),
      ).toBeLessThan(0.2);
      // Instances of one never-drawn template, not reflective clones.
      expect(second).toBeInstanceOf(InstancedMesh);
      expect((second as InstancedMesh).sourceMesh).toBe(scene.getMeshByName('brazier-masonry-template'));
      expect(scene.getMeshByName('brazier-masonry-template')!.isVisible).toBe(false);
      braziers.updatePoints([]);
      expect(masonry.isDisposed()).toBe(true);
      expect(scene.particleSystems).toHaveLength(0);
      expect(scene.getLightByName('brazier-light-0')).toBeNull();
    } finally {
      braziers.dispose();
      scene.dispose();
      engine.dispose();
      vi.unstubAllGlobals();
    }
  },
);

it('registers clustered light shaders before the first night frame', () => {
  expect(ShaderStore.ShadersStore.lightProxyVertexShader).toContain('gl_Position');
  expect(ShaderStore.ShadersStore.lightProxyPixelShader).toContain('void main');
});

it('preserves unchanged light bindings and material readiness, but follows moving objects', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    const mesh = MeshBuilder.CreateBox('house', {}, scene);
    const material = new StandardMaterial('stone', scene);
    mesh.material = material;
    material.freeze();
    mesh.computeWorldMatrix(true);
    const light = new PointLight('fire', Vector3.Zero(), scene);
    const unfreeze = vi.spyOn(material, 'unfreeze');
    bindBrazierLights([light], [mesh]);
    const bindings = light.includedOnlyMeshes;
    const enabled = vi.spyOn(light, 'setEnabled');
    for (let i = 0; i < 10; i++) bindBrazierLights([light], [mesh]);
    expect(light.includedOnlyMeshes).toBe(bindings);
    expect(unfreeze).toHaveBeenCalledTimes(1);
    expect(enabled).not.toHaveBeenCalled();
    mesh.position.x = 20;
    mesh.computeWorldMatrix(true);
    bindBrazierLights([light], [mesh]);
    expect(light.isEnabled()).toBe(false);
    mesh.position.x = 0;
    mesh.computeWorldMatrix(true);
    bindBrazierLights([light], [mesh]);
    expect(light.isEnabled()).toBe(true);
    expect(light.includedOnlyMeshes).toHaveLength(1);
    expect(light.includedOnlyMeshes[0]).toBe(mesh);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('lights shared building sources at each visible instance position and clears stale bindings', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    const source = MeshBuilder.CreateBox('source', {}, scene);
    source.isVisible = false;
    source.material = new StandardMaterial('stone', scene);
    const a = source.createInstance('a'),
      b = source.createInstance('b');
    a.position.x = 20;
    b.position.x = 40;
    const left = new PointLight('left', new Vector3(20, 0, 0), scene),
      right = new PointLight('right', new Vector3(40, 0, 0), scene);
    for (const mesh of [source, a, b]) mesh.computeWorldMatrix(true);
    bindBrazierLights([left, right], [source, a, b]);
    expect(left.includedOnlyMeshes.map((m) => m.name)).toEqual(['a', 'source']);
    expect(right.includedOnlyMeshes.map((m) => m.name)).toEqual(['b', 'source']);
    expect(source.lightSources).toContain(left);
    expect(source.lightSources).toContain(right);
    a.dispose();
    bindBrazierLights([left, right], [source, b]);
    expect(left.isEnabled()).toBe(false);
    expect(right.isEnabled()).toBe(true);
    expect(source.lightSources.filter((l) => l.isEnabled())).toEqual([right]);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('finds bends and intersections once, but not straight sections or endpoints across a toric seam', () => {
  const cells = [
    { cellX: 63, cellY: 2 },
    { cellX: 0, cellY: 2 },
    { cellX: 1, cellY: 2 },
    { cellX: 1, cellY: 3 },
  ];
  const route: TravelRoute = { id: 'a', kind: 'building', cells, destination: cells[3]! };
  expect(roadCorners([route], 64, 64)).toEqual([cells[2]]);
  const branch: TravelRoute = {
    id: 'b',
    kind: 'stone',
    cells: [cells[1]!, { cellX: 0, cellY: 1 }],
    destination: { cellX: 0, cellY: 1 },
  };
  expect(roadCorners([route, route, branch], 64, 64)).toEqual([cells[1], cells[2]]);
});
it('builds two courses of four blocks with reversed joints and an open centre', () => {
  const blocks = brazierBlocks();
  expect(blocks).toHaveLength(8);
  for (let i = 0; i < 4; i++) {
    expect(blocks[i]!.y).toBe(0.5);
    expect(blocks[i + 4]!.y).toBe(1.5);
    expect(blocks[i + 4]!.x).toBeCloseTo(-blocks[i]!.x);
    expect(blocks[i + 4]!.z).toBeCloseTo(blocks[i]!.z);
    expect(Math.max(Math.abs(blocks[i]!.x), Math.abs(blocks[i]!.z))).toBeCloseTo(1.5);
  }
});

it('lights building fires only at village night, and always in a workshop scene without a clock', () => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        const noop = () => {};
        return new Proxy({ canvas: this }, { get: (target, key) => (key in target ? Reflect.get(target, key) : noop) });
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
  const engine = new NullEngine();
  const fire = (night?: boolean) => {
    const scene = new Scene(engine),
      root = MeshBuilder.CreateBox('stonemason', {}, scene);
    if (night !== undefined) setSceneNight(scene, night);
    buildStonemasonFire(root, new TimberThatch(scene));
    scene.onBeforeRenderObservable.notifyObservers(scene);
    return {
      scene,
      lit: () => scene.particleSystems[0]!.isStarted() && scene.getLightByName('brazier-light-0')!.intensity > 0,
    };
  };
  try {
    const village = fire(false);
    expect(village.lit()).toBe(false);
    setSceneNight(village.scene, true);
    village.scene.onBeforeRenderObservable.notifyObservers(village.scene);
    expect(village.lit()).toBe(true);
    setSceneNight(village.scene, false);
    village.scene.onBeforeRenderObservable.notifyObservers(village.scene);
    expect(village.lit()).toBe(false);
    expect(fire().lit()).toBe(true);
  } finally {
    engine.dispose();
    vi.unstubAllGlobals();
  }
});

it('hands clustered fires to the cluster without registering each one in the scene', () => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { putImageData() {} };
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
  const engine = new NullEngine(),
    scene = new Scene(engine);
  Object.assign(engine.getCaps(), {
    texelFetch: true,
    colorBufferFloat: true,
    blendFloat: true,
    shaderFloatPrecision: 23,
  });
  Object.defineProperty(engine, 'version', { value: 2 });
  const ground = MeshBuilder.CreateGround('receiver', { width: 20, height: 20 }, scene);
  const braziers = new VillageBraziers(scene),
    hall = new VillageBraziers(scene);
  const added = vi.spyOn(scene, 'addLight');
  // Toggling a light walks every mesh of the scene, as registering it does.
  const toggled = vi.spyOn(PointLight.prototype, 'setEnabled');
  try {
    braziers.updatePoints(Array.from({ length: 5 }, (_, i) => ({ id: `fire-${i}`, x: i, y: 0, z: 0, seed: 0.4 })));
    // A building's own fires (the market hall's niches) join the same cluster.
    hall.updatePoints([{ x: 9, y: 0, z: 0, seed: 0.2 }]);
    const cluster = scene.lights.find((light) => light instanceof ClusteredLightContainer) as ClusteredLightContainer;
    expect(added.mock.calls.filter(([light]) => light instanceof PointLight)).toHaveLength(0);
    expect(toggled).not.toHaveBeenCalled();
    // The cluster draws them: no mesh receives a fire as a direct light source.
    expect(ground.lightSources.filter((light) => light instanceof PointLight)).toHaveLength(0);
    expect(cluster.lights).toHaveLength(6);
    hall.dispose();
    expect(cluster.lights).toHaveLength(5);
    expect(scene.lights.filter((light) => light instanceof PointLight)).toHaveLength(0);
    braziers.animate(1000, true, 1);
    expect(ground.lightSources).toContain(cluster);
    braziers.updatePoints([]);
    expect(cluster.lights).toHaveLength(0);
  } finally {
    added.mockRestore();
    toggled.mockRestore();
    braziers.dispose();
    scene.dispose();
    engine.dispose();
    vi.unstubAllGlobals();
  }
});

it('draws every flame of 117 braziers with one particle system, born at each fire in turn (rendering P2)', () => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { putImageData() {} };
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
  const engine = new NullEngine(),
    scene = new Scene(engine),
    braziers = new VillageBraziers(scene);
  try {
    const points = Array.from({ length: 117 }, (_, i) => ({ id: `b-${i}`, x: i * 3, y: 1, z: 0, seed: (i % 10) / 10 }));
    braziers.updatePoints(points);
    // One draw call and one CPU update for all fires, room for 24 particles each.
    expect(scene.particleSystems).toHaveLength(1);
    const flames = scene.particleSystems[0] as ParticleSystem;
    expect(flames.getCapacity()).toBeGreaterThanOrEqual(117 * 24);
    const born = new Vector3(),
      hit = new Set<number>();
    for (let i = 0; i < 117; i++) {
      (flames.particleEmitterType as CustomParticleEmitter).particlePositionGenerator(i, null as never, born);
      hit.add(Math.round(born.x / 3));
    }
    expect(hit.size).toBe(117);
    // At night, the total rate is the sum of the fires' (29 ± 9 each).
    setSceneNight(scene, true);
    braziers.animate(1000, true, 1);
    expect(flames.isStarted()).toBe(true);
    expect(flames.emitRate).toBeGreaterThan(117 * 20);
    expect(flames.emitRate).toBeLessThan(117 * 38);
    const stop = vi.spyOn(flames, 'stop');
    braziers.animate(2000, false, 1);
    braziers.animate(3000, false, 1);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(flames.particles).toHaveLength(0);
    // Fewer fires keep the system; more than it holds rebuild it once.
    braziers.updatePoints(points.slice(0, 10));
    expect(scene.particleSystems).toEqual([flames]);
  } finally {
    braziers.dispose();
    scene.dispose();
    engine.dispose();
    vi.unstubAllGlobals();
  }
});

it('keeps the flames and light of a building fire on its building when the building moves (braseros fantômes)', () => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { putImageData() {} };
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
  const engine = new NullEngine(),
    scene = new Scene(engine),
    braziers = new VillageBraziers(scene);
  try {
    // A stonemason or market niche: the fire is placed once, in world space,
    // then its building moves (floating-origin shift, raised base, ground).
    const building = MeshBuilder.CreateBox('stonemason', { size: 1 }, scene);
    building.computeWorldMatrix(true);
    braziers.updatePoints([{ x: 1, y: 0, z: 0, seed: 0.4 }], building);
    const masonry = scene.getMeshByName('brazier-masonry')!,
      light = scene.getLightByName('brazier-light-0') as PointLight,
      flames = scene.particleSystems[0] as ParticleSystem;
    building.position.set(10, 2, -5);
    building.computeWorldMatrix(true);
    masonry.computeWorldMatrix(true);
    expect(masonry.getAbsolutePosition().equalsWithEpsilon(new Vector3(11, 2, -5), 1e-5)).toBe(true);
    braziers.animate(1000, true, 1);
    expect(light.position.equalsWithEpsilon(new Vector3(11, 2.16, -5), 1e-5)).toBe(true);
    const born = new Vector3();
    (flames.particleEmitterType as CustomParticleEmitter).particlePositionGenerator(0, null as never, born);
    expect(Vector3.Distance(born, new Vector3(11, 2.1, -5))).toBeLessThan(0.02);
  } finally {
    braziers.dispose();
    scene.dispose();
    engine.dispose();
    vi.unstubAllGlobals();
  }
});

/** The canvas of the flame texture, which Node does not have. */
function stubCanvas(): void {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { putImageData() {} };
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
}

/** A village of three automatic fires and one placed by hand, in cells 2 to 5 of row 3, over a ground
 * that the test publishes and retires. `clustered` picks the engine of the browser or the fallback. */
function sleepingVillage(clustered = true) {
  stubCanvas();
  const engine = new NullEngine(),
    scene = new Scene(engine);
  if (clustered) {
    Object.assign(engine.getCaps(), {
      texelFetch: true,
      colorBufferFloat: true,
      blendFloat: true,
      shaderFloatPrecision: 23,
    });
    Object.defineProperty(engine, 'version', { value: 2 });
  }
  const braziers = new VillageBraziers(scene),
    space = new WorldSpace(128, 128, { cellX: 0, cellY: 0 }),
    automatic = [2, 3, 4].map((cellX) => ({
      id: `auto:${cellX}`,
      cellX,
      cellY: 3,
      position: { x: cellX * 8, y: 24 },
    })),
    plan = { ...emptyInfrastructure(), equipment: [{ id: 'manual', x: 40, y: 24, quarterTurns: 0, version: 1 }] },
    snapshot = {} as VillageState,
    routes: TravelRoute[] = [],
    occupied = new Set<string>();
  const village = {
    engine,
    scene,
    braziers,
    space,
    automatic,
    /** Height of the published ground, null once retired; only the cells `from` this column on if set. */
    height: 1 as number | null,
    from: 0,
    ground: vi.fn((cell: { cellX: number }) =>
      village.height === null || cell.cellX < village.from ? null : { code: 1, height: village.height },
    ),
    update(identity?: string, fires = automatic) {
      braziers.update(routes, space, village.ground, occupied, [], plan, snapshot, fires, identity);
    },
    masonry: () => scene.meshes.filter((mesh) => mesh.name === 'brazier-masonry'),
    cluster: () => scene.lights.find((l) => l instanceof ClusteredLightContainer) as ClusteredLightContainer,
    flames: () => scene.particleSystems[0] as ParticleSystem,
    /** Where the next `count` flames are born. */
    born(count: number) {
      const emitter = this.flames().particleEmitterType as CustomParticleEmitter;
      return Array.from({ length: count }, (_, i) => {
        const at = new Vector3();
        emitter.particlePositionGenerator(i, null as never, at);
        return at;
      });
    },
    dispose() {
      braziers.dispose();
      scene.dispose();
      engine.dispose();
      vi.unstubAllGlobals();
    },
  };
  return village;
}

it('sleeps every fire while the village ground is unpublished and wakes the same ones (ticket 35)', () => {
  const village = sleepingVillage(),
    { braziers, space } = village;
  try {
    village.update();
    braziers.animate(1000, true, 1);
    const masonry = village.masonry(),
      lights = [...village.cluster().lights] as PointLight[];
    expect(masonry).toHaveLength(4);
    expect(lights).toHaveLength(4);
    const lightDisposals = vi.spyOn(PointLight.prototype, 'dispose'),
      // Babylon ends a stopped system at its next frame only: watch the orders themselves.
      stop = vi.spyOn(village.flames(), 'stop'),
      start = vi.spyOn(village.flames(), 'start');

    village.height = null;
    village.update();
    braziers.animate(2000, true, 1);
    braziers.animate(3000, true, 1);
    expect(braziers.stats).toEqual({ created: 4, removed: 0 });
    expect(lightDisposals).not.toHaveBeenCalled();
    // Neither seen, nor lighting, nor burning, nor tinted by the demolition tool.
    expect(masonry.map((mesh) => [mesh.isDisposed(), mesh.isEnabled()])).toEqual(Array(4).fill([false, false]));
    expect(village.cluster().lights).toHaveLength(0);
    expect(lights.map((light) => light.intensity)).toEqual([0, 0, 0, 0]);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
    expect(village.flames().emitRate).toBe(0);
    expect(village.born(8).map((at) => at.y)).toEqual(Array(8).fill(-1000));
    expect(braziers.meshesOf('manual')).toEqual([]);

    // The ground returns higher, after the origin of the scene has moved.
    village.height = 3;
    space.rebase({ cellX: 32, cellY: 0 }, 32);
    village.update();
    braziers.animate(4000, true, 1);
    expect(braziers.stats).toEqual({ created: 4, removed: 0 });
    expect(village.masonry()).toEqual(masonry);
    expect(masonry.every((mesh) => mesh.isEnabled())).toBe(true);
    const places = [2, 3, 4, 5].map((cellX) => space.project({ cellX, cellY: 3 }));
    masonry.forEach((mesh, i) => {
      mesh.computeWorldMatrix(true);
      expect(mesh.getAbsolutePosition().equalsWithEpsilon(new Vector3(places[i]!.x, 3.02, places[i]!.z), 1e-5)).toBe(
        true,
      );
    });
    const awake = village.cluster().lights as PointLight[];
    expect(new Set(awake)).toEqual(new Set(lights));
    lights.forEach((light, i) => {
      expect(light.position.equalsWithEpsilon(new Vector3(places[i]!.x, 3.18, places[i]!.z), 1e-5)).toBe(true);
      expect(light.intensity).toBeGreaterThan(0);
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(new Set(village.born(4).map((at) => Math.round(at.x / 2.5))).size).toBe(4);
    expect(braziers.meshesOf('manual')).toHaveLength(1);
  } finally {
    village.dispose();
    vi.restoreAllMocks();
  }
});

it('burns only the awake fires when the ground is retired under part of the village', () => {
  const village = sleepingVillage(),
    { braziers, space } = village;
  try {
    village.update();
    braziers.animate(1000, true, 1);
    village.from = 4;
    village.update();
    braziers.animate(2000, true, 1);
    expect(braziers.stats).toEqual({ created: 4, removed: 0 });
    expect(village.cluster().lights).toHaveLength(2);
    // Two fires at 29 ± 9 particles per second each.
    expect(village.flames().emitRate).toBeGreaterThanOrEqual(2 * 20);
    expect(village.flames().emitRate).toBeLessThanOrEqual(2 * 38);
    const awake = [4, 5].map((cellX) => space.project({ cellX, cellY: 3 }).x / 2.5);
    expect(new Set(village.born(8).map((at) => Math.round(at.x / 2.5)))).toEqual(new Set(awake));
  } finally {
    village.dispose();
  }
});

it('destroys a fire the village no longer holds while it sleeps, and every sleeping fire on dispose', () => {
  const village = sleepingVillage(),
    { braziers } = village;
  try {
    village.update();
    const masonry = village.masonry(),
      lights = [...village.cluster().lights] as PointLight[];
    village.height = null;
    village.update();
    village.update(undefined, village.automatic.slice(1));
    expect(braziers.stats).toEqual({ created: 4, removed: 1 });
    expect(masonry.map((mesh) => mesh.isDisposed())).toEqual([true, false, false, false]);
    expect(lights.map((light) => light.isDisposed())).toEqual([true, false, false, false]);
    braziers.dispose();
    expect(masonry.every((mesh) => mesh.isDisposed())).toBe(true);
    expect(lights.every((light) => light.isDisposed())).toBe(true);
  } finally {
    village.dispose();
  }
});

it('does no work while neither the fires nor the ground identity change, and serializes nothing', () => {
  const village = sleepingVillage(),
    { braziers } = village;
  try {
    village.update('g1');
    expect(village.ground).toHaveBeenCalledTimes(4);
    const serialized = vi.spyOn(JSON, 'stringify');
    for (let i = 0; i < 40; i++) village.update('g1');
    expect(village.ground).toHaveBeenCalledTimes(4);
    expect(serialized).not.toHaveBeenCalled();
    // A unit published elsewhere: the ground is read again, the same fires are not serialized.
    village.update('g2');
    expect(village.ground).toHaveBeenCalledTimes(8);
    expect(serialized).not.toHaveBeenCalled();
    // A new height still moves them.
    village.height = 2;
    village.update('g3');
    expect(village.masonry().map((mesh) => mesh.position.y)).toEqual(Array(4).fill(2.02));
    // Points given directly make the inputs of `update` stale.
    braziers.updatePoints([]);
    village.update('g3');
    expect(braziers.stats).toEqual({ created: 8, removed: 4 });
    const points = [{ id: 'one', x: 1, y: 0, z: 0, seed: 0.4 }];
    braziers.updatePoints(points);
    serialized.mockClear();
    for (let i = 0; i < 40; i++) braziers.updatePoints(points.map((point) => ({ ...point })));
    expect(serialized).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    village.dispose();
  }
});

it('switches a sleeping fallback light off and never binds it', () => {
  const village = sleepingVillage(false),
    { braziers, scene } = village;
  const nearby = vi.spyOn(BrazierMeshIndex.prototype, 'nearby');
  try {
    const lit = () => scene.lights.filter((light) => light.isEnabled()).length;
    village.update();
    braziers.animate(1000, true, 1);
    expect(lit()).toBe(4);
    village.height = null;
    village.update();
    expect(lit()).toBe(0);
    nearby.mockClear();
    braziers.animate(2000, true, 1);
    braziers.animate(4000, true, 1);
    expect(lit()).toBe(0);
    expect(nearby).not.toHaveBeenCalled();
    expect(braziers.stats).toEqual({ created: 4, removed: 0 });
    village.height = 1;
    village.update();
    braziers.animate(5000, true, 1);
    expect(lit()).toBe(4);
  } finally {
    nearby.mockRestore();
    village.dispose();
  }
});

it('sleeps an extra fire with the ground under it, so that no origin shift leaves it behind', () => {
  const village = sleepingVillage(),
    { braziers, space } = village;
  // A campus fire of the university, as the scene gives it: placed, with its key.
  const update = () =>
    braziers.update(
      [],
      space,
      village.ground,
      new Set(),
      [{ renderKey: 'campus:1', ...space.project({ cellX: 6, cellY: 3 }), y: 1.02, seed: 0.5 }],
      undefined,
      {} as VillageState,
      [],
    );
  try {
    update();
    braziers.animate(1000, true, 1);
    const [masonry] = village.masonry();
    expect(village.ground).toHaveBeenLastCalledWith({ cellX: 6, cellY: 3 });
    expect(village.cluster().lights).toHaveLength(1);
    village.height = null;
    update();
    expect(masonry!.isEnabled()).toBe(false);
    expect(village.cluster().lights).toHaveLength(0);
    village.height = 1;
    space.rebase({ cellX: 32, cellY: 0 }, 32);
    update();
    expect(village.masonry()).toEqual([masonry]);
    expect(masonry!.isEnabled()).toBe(true);
    expect(masonry!.position.x).toBeCloseTo(space.project({ cellX: 6, cellY: 3 }).x);
    expect(braziers.stats).toEqual({ created: 1, removed: 0 });
  } finally {
    village.dispose();
  }
});

/** Full collections, once the turns that hold the objects have ended: a WeakRef keeps its target until then, and
 * Babylon tells of new meshes and lights in a timer. Two: V8 may keep, at the first, what it was still compiling on. */
async function collectGarbage() {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  for (let turn = 0; turn < 2; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    collect();
  }
}

it('lets go of the plan, the snapshot and the fire lists that later updates replaced', async () => {
  const village = sleepingVillage(),
    { braziers, space } = village;
  try {
    const fires = new Set<object>(),
      built: WeakRef<object>[] = [];
    // Built in a function of its own, so that the test keeps none of what it hands over.
    const update = (i: number) => {
      // One automatic fire is destroyed and another created each time, the manual one moves.
      const automatic = [2, 3, 5 + (i % 2)].map((cellX) => ({
          id: `auto:${cellX}`,
          cellX,
          cellY: 3,
          position: { x: cellX * 8, y: 24 },
        })),
        plan = {
          ...emptyInfrastructure(),
          equipment: [{ id: 'manual', x: 40 + (i % 3), y: 24, quarterTurns: 0, version: 1 }],
        },
        snapshot = {} as VillageState,
        routes: TravelRoute[] = [],
        occupied = new Set<string>(),
        campus = { renderKey: 'campus', ...space.project({ cellX: 7, cellY: 3 }), y: 1.02, seed: 0.5 },
        extra = [campus],
        // Not the helper's: a mock keeps the arguments of its calls.
        ground = () => ({ code: 1, height: 1 });
      braziers.update(routes, space, ground, occupied, extra, plan, snapshot, automatic, 'ground-' + i);
      for (const fire of [...village.masonry(), ...village.cluster().lights])
        if (!fires.has(fire)) {
          built.push(new WeakRef(fire));
          // Its number only: the test must not keep the fire.
          fires.add(fire);
        }
      fires.clear();
      return {
        kept: [plan, snapshot, automatic, routes, occupied].map((held) => new WeakRef<object>(held)),
        dropped: [extra, campus, ground].map((held) => new WeakRef<object>(held)),
      };
    };
    const updates = Array.from({ length: 40 }, (_, i) => update(i));
    await collectGarbage();
    // What `update` compares its next inputs with: the last ones alone.
    expect(updates.map(({ kept }) => kept.filter((ref) => ref.deref()).length)).toEqual([...Array(39).fill(0), 5]);
    expect(updates.flatMap(({ dropped }) => dropped.filter((ref) => ref.deref()))).toHaveLength(0);
    // Five fires stand, each a masonry and a light; the destroyed ones are gone.
    expect(village.masonry()).toHaveLength(5);
    expect(built.length).toBeGreaterThan(40);
    expect(new Set(built.map((ref) => ref.deref()).filter(Boolean)).size).toBe(10);
  } finally {
    village.dispose();
  }
});

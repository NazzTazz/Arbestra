/** Matières, eau et gouttes des modèles d'accessoires, communes au banc accessoires et à l'essai de places. */
import {
  Color3,
  Color4,
  DynamicTexture,
  Mesh,
  ParticleSystem,
  PBRMaterial,
  StandardMaterial,
  Texture,
  Vector3,
  VertexBuffer,
  type AbstractMesh,
  type Material,
  type Scene,
} from '@babylonjs/core';

export function accessoryKit(scene: Scene) {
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

  return { asInGame, splash, jet };
}

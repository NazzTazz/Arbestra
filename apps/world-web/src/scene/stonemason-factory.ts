import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateDecal } from '@babylonjs/core/Meshes/Builders/decalBuilder';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { CreateIcoSphereVertexData } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { sceneNight, VillageBraziers } from './village-braziers';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { BuildingGeometry } from './building-geometry';
import { timberBeamGeometry, type TimberThatch } from './timber-thatch';
import { buildingPlan, HALL_RECIPE } from './building-plan';

/** Visual recipe only: a 2 × 2 yard, open towards local -Z. */
export function buildStonemason(root: Mesh, kit: TimberThatch, phase: 'finished' | 'works', previewFires = true) {
  const works = phase === 'works';
  const batches = new Map<StandardMaterial, BuildingGeometry[]>();
  const add = (piece: BuildingGeometry, material: StandardMaterial, shade = 1) => {
    piece.data.colors = Array.from({ length: piece.getTotalVertices() }, () => [shade, shade, shade, 1]).flat();
    const batch = batches.get(material) ?? [];
    batch.push(piece);
    batches.set(material, batch);
    return piece;
  };
  const box = (
    name: string,
    size: readonly [number, number, number],
    position: readonly [number, number, number],
    material: StandardMaterial,
  ) => {
    const piece = BuildingGeometry.box(name, { width: size[0], height: size[1], depth: size[2] });
    piece.position.set(...position);
    return add(piece, material);
  };
  const stone = (
    name: string,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    shade = 1,
  ) => {
    const piece = kit.lod
      ? BuildingGeometry.box(name, { height, width, depth })
      : new BuildingGeometry(name, timberBeamGeometry(height, width, depth, true, 2));
    piece.position.set(x, y, z);
    return add(piece, kit.stone, shade);
  };
  const rawStone = (x: number, y: number, z: number, radius: number, seed: number) => {
    const data = CreateIcoSphereVertexData({ radius, subdivisions: 1, flat: true });
    const positions = data.positions!;
    for (let i = 0; i < positions.length; i += 3) {
      const variation = 0.9 + 0.12 * Math.sin(positions[i]! * 17 + positions[i + 2]! * 23 + seed);
      positions[i] = positions[i]! * variation;
      positions[i + 1] = positions[i + 1]! * 0.72;
      positions[i + 2] = positions[i + 2]! * variation;
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, data.indices!, normals);
    data.normals = normals;
    const piece = new BuildingGeometry('stonemason-rough-stone', data);
    piece.position.set(x, y, z);
    piece.rotation.y = seed;
    add(piece, kit.stone, 0.75 + (seed % 0.12));
  };

  // An irregular dusty apron fits entirely inside the four reserved cells.
  const dust = new StandardMaterial('stonemason-yard-earth', kit.scene);
  dust.diffuseColor = Color3.FromHexString('#91806a');
  dust.specularColor = Color3.Black();
  root.onDisposeObservable.addOnce(() => dust.dispose());
  const yard = new VertexData();
  const edge = [
    [-2.3, -1.8],
    [-1.9, -2.28],
    [0.6, -2.35],
    [2.25, -1.9],
    [2.35, 0.1],
    [2.2, 2.23],
    [0.5, 2.35],
    [-2.25, 2.18],
    [-2.35, 0.2],
  ];
  yard.positions = [0, 0.018, 0, ...edge.flatMap(([x, z]) => [x!, 0.018, z!])];
  yard.indices = edge.flatMap((_, i) => [0, 1 + i, 1 + ((i + 1) % edge.length)]);
  yard.normals = Array.from({ length: edge.length + 1 }, () => [0, 1, 0]).flat();
  yard.uvs = Array.from({ length: edge.length + 1 }, () => [0, 0]).flat();
  add(new BuildingGeometry('stonemason-yard', yard), dust);

  // A rectangular rear wall and exactly two front piers support the standard roof.
  const courses = works ? 11 : 16,
    courseHeight = 0.14,
    joint = 0.003,
    // Distant models close their joints: thinner than a pixel there, an open one draws a dashed line.
    seam = kit.lod ? 0 : joint;
  for (let row = 0; row < courses; row++) {
    let start = -1.96;
    while (start < 1.96 - joint) {
      const end = Math.min(1.96, start + (start === -1.96 && row % 2 ? 0.21 : 0.42));
      stone(
        'stonemason-rear-wall',
        (start + end) / 2,
        (row + 0.5) * courseHeight,
        1.85,
        end - start - seam,
        courseHeight - seam,
        0.28,
        0.94 + (row % 3) * 0.02,
      );
      start = end;
    }
    // One square block per course forms each slender front support.
    for (const x of [-1.65, 1.65])
      stone(
        'stonemason-stone-pier',
        x,
        (row + 0.5) * courseHeight,
        -0.25,
        0.14 - seam,
        courseHeight - seam,
        0.14 - seam,
        0.96,
      );
  }
  // Side walls have genuine open semicircular arches, including wedge-shaped voussoirs.
  const spring = 1.12,
    innerRadius = 0.7,
    outerRadius = 0.9,
    centre = 0.8;
  const crownHalf = outerRadius * Math.sin(Math.PI / 22);
  const crownBottom = spring + outerRadius * Math.cos(Math.PI / 22);
  const crownRow = Math.floor(crownBottom / courseHeight);
  for (const x of [-1.85, 1.85]) {
    for (let row = 0; row < courses; row++) {
      const bottom = row * courseHeight;
      const gap = bottom < spring ? outerRadius : Math.sqrt(Math.max(0, outerRadius ** 2 - (bottom - spring) ** 2));
      const spans =
        gap > 0
          ? [
              [-0.32, centre - gap],
              [centre + gap, 1.92],
            ]
          : [[-0.32, 1.92]];
      for (const [lo, hi] of spans) {
        let start = lo!;
        while (start < hi! - joint) {
          const end = Math.min(hi!, start + 0.42);
          const cutLeft = row !== crownRow && gap > 0 && hi! < centre && end === hi;
          const cutRight = row !== crownRow && gap > 0 && lo! > centre && start === lo;
          if (cutLeft || cutRight) {
            const piece = BuildingGeometry.box('stonemason-arch-wall-cut', {
              width: 0.28,
              height: courseHeight - seam,
              depth: end - start - seam,
            });
            const positions = piece.data.positions!,
              mid = (start + end) / 2;
            for (let i = 0; i < positions.length; i += 3) {
              if (cutLeft ? positions[i + 2]! <= 0 : positions[i + 2]! >= 0) continue;
              const y = (row + 0.5) * courseHeight + positions[i + 1]!;
              const halfOpening =
                y < spring ? outerRadius : Math.sqrt(Math.max(0, outerRadius ** 2 - (y - spring) ** 2));
              positions[i + 2] = centre + (cutLeft ? -1 : 1) * (halfOpening + seam / 2) - mid;
            }
            const normals: number[] = [];
            VertexData.ComputeNormals(positions, piece.data.indices!, normals);
            piece.data.normals = normals;
            piece.position.set(x, (row + 0.5) * courseHeight, mid);
            add(piece, kit.stone, 0.96);
          } else
            stone(
              'stonemason-side-wall',
              x,
              (row + 0.5) * courseHeight,
              (start + end) / 2,
              0.28,
              courseHeight - seam,
              end - start - seam,
              0.96,
            );
          start = end;
        }
      }
    }
    if (!works) {
      // A rectangular crown block and two trapezoids close the apex without pinched triangles.
      const bottom = crownRow * courseHeight,
        top = (crownRow + 1) * courseHeight - seam / 2;
      const extent = Math.sqrt(outerRadius ** 2 - (bottom - spring) ** 2);
      stone(
        'stonemason-arch-crown-rectangle',
        x,
        (crownBottom + top) / 2,
        centre,
        0.28,
        top - crownBottom - seam / 2,
        crownHalf * 2 - seam,
        0.96,
      );
      for (const side of [-1, 1]) {
        const lo = centre + side * crownHalf,
          hi = centre + side * extent;
        const piece = BuildingGeometry.box('stonemason-arch-crown-trapezoid', {
          width: 0.28,
          height: 1,
          depth: Math.abs(hi - lo) - seam,
        });
        const positions = piece.data.positions!,
          mid = (lo + hi) / 2;
        for (let i = 0; i < positions.length; i += 3) {
          const inner = positions[i + 2]! * side < 0;
          positions[i + 1] = positions[i + 1]! > 0 ? top : (inner ? crownBottom : bottom) + seam / 2;
        }
        const normals: number[] = [];
        VertexData.ComputeNormals(positions, piece.data.indices!, normals);
        piece.data.normals = normals;
        piece.position.set(x, 0, mid);
        add(piece, kit.stone, 0.96);
      }
    }
    const visibleHeight = courses * courseHeight;
    for (const sign of [-1, 1])
      for (let row = 0; row < Math.min(courses, 8); row++)
        stone(
          'stonemason-arch-jamb',
          x,
          (row + 0.5) * courseHeight,
          centre + (sign * (innerRadius + outerRadius)) / 2,
          0.3,
          courseHeight - seam,
          outerRadius - innerRadius - seam,
          0.99,
        );
    if (visibleHeight >= spring + outerRadius)
      for (let segment = 0; segment < 11; segment++) {
        const a = (segment * Math.PI) / 11 + seam,
          b = ((segment + 1) * Math.PI) / 11 - seam;
        const piece = BuildingGeometry.box('stonemason-arch-voussoir', { width: 0.3, height: 1, depth: 1 });
        const positions = piece.data.positions!;
        for (let i = 0; i < positions.length; i += 3) {
          const radius = positions[i + 1]! > 0 ? outerRadius : innerRadius;
          const angle = positions[i + 2]! > 0 ? a : b;
          positions[i + 1] = spring + Math.sin(angle) * radius;
          positions[i + 2] = centre + Math.cos(angle) * radius;
        }
        const normals: number[] = [];
        VertexData.ComputeNormals(positions, piece.data.indices!, normals);
        piece.data.normals = normals;
        piece.position.x = x;
        add(piece, kit.stone, segment === 5 ? 1 : 0.97);
      }
  }
  const roof = new Mesh('stonemason-canopy', kit.scene);
  roof.parent = root;
  roof.position.z = 0.8;
  const plan = buildingPlan({
    id: 'stonemason-canopy',
    anchor: { cellX: 0, cellY: 0 },
    cells: [
      { cellX: 0, cellY: 0 },
      { cellX: 1, cellY: 0 },
      { cellX: 0, cellY: 1 },
      { cellX: 1, cellY: 1 },
    ],
    world: { widthCells: 100, heightCells: 100 },
    phase,
    sourceLevels: 0,
    recipe: {
      ...HALL_RECIPE,
      id: 'stonemason-canopy',
      modules: [14, 8],
      courses: 16,
      entrance: { ...HALL_RECIPE.entrance, enabled: false },
      windows: {},
      roof: { ...HALL_RECIPE.roof, maxSpan: 4, slope: 25, frameMaterial: 'logs' },
    },
  });
  kit.buildRoof(roof, plan);
  for (const mesh of roof.getChildMeshes()) {
    mesh.isPickable = false;
    mesh.receiveShadows = true;
  }

  // Left: rough stock. Centre: three benches. Right: stacked, usable ashlar.
  for (const [i, x, z, radius] of [
    [0, -1.7, -1.45, 0.42],
    [1, -1.13, -1.7, 0.36],
    [2, -1.65, -0.92, 0.3],
    [3, -1.6, -1.4, 0.28],
  ])
    rawStone(x!, i === 3 ? 0.68 : radius! * 0.72 + 0.02, z!, radius!, i! * 0.8);
  if (!works) {
    for (const [station, x] of [-1.25, 0, 1.25].entries()) {
      for (const legX of [-0.28, 0.28])
        for (const legZ of [-0.19, 0.19])
          box('stonemason-bench-leg', [0.09, 0.48, 0.09], [x + legX, 0.26, 0.65 + legZ], kit.wood);
      box('stonemason-bench-top', [0.78, 0.1, 0.62], [x, 0.55, 0.65], kit.wood);
      if (station === 0) rawStone(x, 0.82, 0.65, 0.27, 1.7);
      else stone('stonemason-workpiece', x, 0.76, 0.65, 0.48, 0.32, 0.34, station === 1 ? 0.85 : 0.98);
      // Mallet and chisel rest beside the workpiece, readable from above.
      box('stonemason-mallet-handle', [0.045, 0.035, 0.24], [x - 0.26, 0.62, 0.48], kit.wood).rotation.y = -0.35;
      box('stonemason-mallet-head', [0.15, 0.08, 0.08], [x - 0.3, 0.66, 0.4], kit.wood);
      box('stonemason-chisel', [0.028, 0.025, 0.24], [x + 0.29, 0.615, 0.65], kit.nails).rotation.y = 0.4;
      for (let chip = 0; chip < 6; chip++)
        rawStone(
          x - 0.35 + chip * 0.13,
          0.04,
          0.05 + (chip % 2) * 0.11,
          0.035 + (chip % 3) * 0.009,
          chip + station * 3,
        );
    }
    // Rotate the whole large-block stack together, preserving its staggered courses.
    const stockAngle = (-35 * Math.PI) / 180,
      c = Math.cos(stockAngle),
      s = Math.sin(stockAngle);
    const stock = (x: number, y: number, z: number) => {
      const dx = x - 1.35,
        dz = z + 1.3;
      stone(
        'stonemason-finished-stock',
        1.35 + c * dx + s * dz,
        y,
        -1.3 - s * dx + c * dz,
        0.42,
        0.225,
        0.32,
        0.98,
      ).rotation.y = stockAngle;
    };
    for (let row = 0; row < 3; row++)
      for (let column = 0; column < (row === 2 ? 2 : 3); column++)
        stock(0.8 + column * 0.43 + (row % 2) * 0.1, 0.12 + row * 0.23, -1.45);
    for (let column = 0; column < 3; column++) stock(0.85 + column * 0.43, 0.12, -1.08);
    // A smaller brick-shaped stock sits at the centre of the front apron.
    for (let row = 0; row < 3; row++)
      for (let rank = 0; rank < 2; rank++)
        for (let column = 0; column < 4 - row; column++)
          stone(
            'stonemason-small-brick-stock',
            -0.44 + column * 0.27 + row * 0.12,
            0.075 + row * 0.105,
            -1.5 + rank * 0.135,
            0.26,
            0.1,
            0.125,
            0.96 + row * 0.015,
          );
  } else {
    for (let i = 0; i < 4; i++)
      box('stonemason-construction-timber', [1.25, 0.09, 0.12], [0.75, 0.07 + i * 0.09, -1.2], kit.wood);
  }

  let masonry: Mesh | undefined;
  for (const [material, pieces] of batches) {
    const mesh = new Mesh(`stonemason-${material.name}`, kit.scene);
    // Merging grows the first piece: they are counted before.
    const buildingPieces = pieces.map((p) => ({ name: p.name, count: p.getTotalVertices() }));
    BuildingGeometry.merge(pieces).applyToMesh(mesh);
    mesh.material = material;
    mesh.parent = root;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    if (kit.recordPieces) mesh.metadata = { buildingPieces };
    if (material === kit.stone) masonry = mesh;
  }
  if (!works && masonry) {
    // Project onto the actual stone faces: bevels and mortar gaps remain intact.
    const texture = new Texture('/decals/perlin-tag.png', kit.scene);
    texture.hasAlpha = true;
    texture.coordinatesIndex = 1;
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    const paint = new StandardMaterial('stonemason-perlin-paint', kit.scene);
    paint.diffuseTexture = texture;
    paint.diffuseColor = kit.stone.diffuseColor.clone();
    paint.ambientTexture = kit.stone.diffuseTexture; // Original UVs retain the limestone grain.
    paint.useAlphaFromDiffuseTexture = true;
    paint.alpha = 0.9;
    paint.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
    paint.specularColor = Color3.Black();
    const world = root.computeWorldMatrix(true);
    masonry.computeWorldMatrix(true);
    const tag = CreateDecal('stonemason-perlin-tag', masonry, {
      position: Vector3.TransformCoordinates(new Vector3(0, 0.985, 1.99), world),
      normal: Vector3.TransformNormal(new Vector3(0, 0, 1), world),
      size: new Vector3(3.9, 1.95, 0.06),
      captureUVS: true,
      cullBackFaces: true,
      localMode: true,
    });
    const positions = tag.getVerticesData('position')!,
      normals = tag.getVerticesData('normal')!;
    const projected: number[] = [],
      colors: number[] = [];
    for (let i = 0; i < positions.length; i += 3) {
      projected.push(0.5 - positions[i]! / 3.9, (positions[i + 1]! - 0.01) / 1.95);
      const shade = 0.94 + (Math.floor(positions[i + 1]! / courseHeight) % 3) * 0.02;
      colors.push(shade, shade, shade, 1);
      for (let axis = 0; axis < 3; axis++) positions[i + axis] = positions[i + axis]! + normals[i + axis]! * 0.001;
    }
    tag.setVerticesData('uv2', projected);
    tag.setVerticesData('color', colors);
    tag.setVerticesData('position', positions);
    tag.material = paint;
    tag.isPickable = false;
    tag.receiveShadows = true;
    root.onDisposeObservable.addOnce(() => {
      paint.ambientTexture = null; // The kit, not the tag, owns the shared grain.
      paint.dispose(false, true);
    });
  }

  if (!works && previewFires) {
    buildStonemasonFire(root, kit);
  }
  return root;
}

/** One live fire for the logical workshop, shared by its graphical variants. */
export function buildStonemasonFire(root: Mesh, kit: TimberThatch) {
  const braziers = new VillageBraziers(kit.scene);
  const point = Vector3.TransformCoordinates(new Vector3(-1.18, 0.02, -0.45), root.computeWorldMatrix(true));
  braziers.updatePoints([{ x: point.x, y: point.y, z: point.z, seed: 0.4 }], root);
  const observer = kit.scene.onBeforeRenderObservable.add(() =>
    braziers.animate(performance.now(), sceneNight(kit.scene), root.isEnabled() ? 1 : 0),
  );
  root.onDisposeObservable.addOnce(() => {
    kit.scene.onBeforeRenderObservable.remove(observer);
    braziers.dispose();
  });
}

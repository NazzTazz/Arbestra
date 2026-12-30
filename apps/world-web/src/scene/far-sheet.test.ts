import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TerrainOverview, TravelCell } from '@arbestra/contracts';
import { RegionalOverview } from './terrain-overview-view';
import { CELL_UNITS, WorldSpace } from './world-space';

/** A rugged world with lakes, one regional sample per cell up to 512 samples a side, as served. */
function world(widthCells = 512, heightCells = 256) {
  const gridWidth = Math.min(512, widthCells),
    gridHeight = Math.min(512, heightCells);
  const noise = (x: number, y: number) => ((x * 7919 + y * 104729) ^ (x * y * 31)) % 101;
  const cells = Array.from({ length: gridWidth * gridHeight }, (_, i) =>
    noise(i % gridWidth, Math.floor(i / gridWidth)),
  );
  return {
    world: { id: 'w', generationVersion: 3, widthCells, heightCells, chunkSize: 32 },
    gridWidth,
    gridHeight,
    meanElevations: cells.map((value) => value / 2),
    waterCoverage: cells.map((value) => (value < 12 ? 255 : 0)),
    rockCoverage: cells.map((value) => (value > 90 ? 200 : 0)),
  } as unknown as TerrainOverview;
}

/** The sheets as the scene lays them: the origin on the chunk of the view, then the sheet around it. */
function fixture(target: TravelCell = { cellX: 256, cellY: 128 }, data = world()) {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    { widthCells, heightCells } = data.world;
  const space = new WorldSpace(widthCells, heightCells, {
    cellX: Math.floor(target.cellX / 32) * 32,
    cellY: Math.floor(target.cellY / 32) * 32,
  });
  const overview = new RegionalOverview(scene);
  overview.set(data);
  overview.update(space, target);
  const view = (cell: TravelCell) => {
    const shift = space.rebase(cell, 32);
    if (shift) overview.shift(shift.x, shift.z);
    overview.update(space, cell);
  };
  return {
    engine,
    scene,
    space,
    overview,
    data,
    view,
    near: () => overview.mesh!,
    far: () => scene.getMeshByName('regional-far-sheet') as Mesh | null,
    dispose: () => (scene.dispose(), engine.dispose()),
  };
}

/** The footprint of a mesh's positions, in the frame of the scene. */
function footprint(mesh: Mesh) {
  const p = mesh.getVerticesData('position')!;
  const xs = p.filter((_, i) => i % 3 === 0),
    zs = p.filter((_, i) => i % 3 === 2);
  return {
    minX: mesh.position.x + Math.min(...xs),
    maxX: mesh.position.x + Math.max(...xs),
    minZ: mesh.position.z + Math.min(...zs),
    maxZ: mesh.position.z + Math.max(...zs),
  };
}

/** The footprints of the far tile's copies. */
function copies(mesh: Mesh) {
  const tile = footprint(mesh);
  return mesh.thinInstanceGetWorldMatrices().map(({ m }) => ({
    x: m[12]!,
    z: m[14]!,
    minX: tile.minX + m[12]!,
    maxX: tile.maxX + m[12]!,
    minZ: tile.minZ + m[14]!,
    maxZ: tile.maxZ + m[14]!,
  }));
}

/** Whether something of either sheet is drawn over this point. */
function covered(f: ReturnType<typeof fixture>) {
  const near = footprint(f.near()),
    far = f.far(),
    tiles = far ? copies(far) : [],
    cut = f.overview.far?.cut;
  return (x: number, z: number) => {
    if (x >= near.minX && x <= near.maxX && z >= near.minZ && z <= near.maxZ) return true;
    if (cut && Math.abs(x - cut.x) < cut.z && Math.abs(z - cut.y) < cut.w) return false;
    return tiles.some((t) => x >= t.minX && x <= t.maxX && z >= t.minZ && z <= t.maxZ);
  };
}

const VIEWS: TravelCell[] = [
  { cellX: 256, cellY: 128 },
  { cellX: 0, cellY: 0 },
  { cellX: 511, cellY: 255 },
  { cellX: 31, cellY: 250 },
  { cellX: 505.5, cellY: 7.25 },
];

it('covers every village the server can send, from any view of the torus', () => {
  // The server sends villages up to 320 cells per axis: on a 512 × 256 world, every village of the
  // world, projected up to 256 × 128 cells from the view.
  for (const target of VIEWS) {
    const f = fixture(target);
    try {
      const aim = f.space.project(target),
        drawn = covered(f);
      for (const dx of [-256, -200, -128, -124.5, -124, -60, 0, 60, 124, 124.5, 128, 200, 256])
        for (const dz of [-128, -125, -124, -60, 0, 60, 124, 125, 128])
          expect([target, dx, dz, drawn(aim.x + dx * CELL_UNITS, aim.z + dz * CELL_UNITS)]).toEqual([
            target,
            dx,
            dz,
            true,
          ]);
      // And to the horizon: 1280 units on every side of the view, less a step of the sheet.
      const tiles = copies(f.far()!);
      expect(Math.min(...tiles.map((t) => t.minX))).toBeLessThanOrEqual(aim.x - 1240);
      expect(Math.max(...tiles.map((t) => t.maxX))).toBeGreaterThanOrEqual(aim.x + 1240);
      expect(Math.min(...tiles.map((t) => t.minZ))).toBeLessThanOrEqual(aim.z - 1240);
      expect(Math.max(...tiles.map((t) => t.maxZ))).toBeGreaterThanOrEqual(aim.z + 1240);
    } finally {
      f.dispose();
    }
  }
});

/** The far vertex drawn at this point of the scene, whatever the copy; null when none stands there. */
function farVertex(far: Mesh, x: number, z: number) {
  const p = far.getVerticesData('position')!;
  for (const tile of copies(far)) {
    const localX = x - far.position.x - tile.x,
      localZ = z - far.position.z - tile.z;
    for (let v = 0; v < p.length / 3; v++) if (p[v * 3] === localX && p[v * 3 + 2] === localZ) return v;
  }
  return null;
}

it('shares its border vertices with the near sheet: no hole and no step at the junction', () => {
  for (const target of VIEWS) {
    const f = fixture(target);
    try {
      const near = f.near(),
        far = f.far()!,
        positions = near.getVerticesData('position')!,
        side = Math.sqrt(positions.length / 3);
      const border: number[] = [];
      for (let v = 0; v < side * side; v++) {
        const i = v % side,
          j = Math.floor(v / side);
        if (i === 0 || j === 0 || i === side - 1 || j === side - 1) border.push(v);
      }
      expect(border).toHaveLength(4 * (side - 1));
      const twins = border.map((v) =>
        farVertex(far, near.position.x + positions[v * 3]!, near.position.z + positions[v * 3 + 2]!),
      );
      expect(twins.filter((twin) => twin === null)).toEqual([]);
      const farPositions = far.getVerticesData('position')!;
      expect(twins.map((twin) => farPositions[twin! * 3 + 1])).toEqual(border.map((v) => positions[v * 3 + 1]));
      // Lit alike at any phase: the two light lattices differ by little.
      for (let k = 0; k < 8; k++) {
        f.overview.updateLighting((k / 8) * 2 * Math.PI, (k + 1) * 20_000);
        for (let call = 0; call < 16; call++)
          f.overview.updateLighting((k / 8) * 2 * Math.PI, (k + 1) * 20_000 + 1000 * (call + 1));
        const nearColours = near.getVerticesData('color')!,
          farColours = far.getVerticesData('color')!;
        const gap = Math.max(
          ...border.flatMap((v, index) =>
            [0, 1, 2].map((c) => Math.abs(nearColours[v * 4 + c]! - farColours[twins[index]! * 4 + c]!)),
          ),
        );
        expect(gap).toBeLessThan(0.08);
      }
    } finally {
      f.dispose();
    }
  }
});

it('writes one position at a 16-cell step and uploads nothing', () => {
  const f = fixture();
  try {
    const far = f.far()!;
    let uploads = 0;
    const update = far.updateVerticesData.bind(far),
      instances = far.thinInstanceBufferUpdated.bind(far);
    far.updateVerticesData = (...args) => (uploads++, update(...args));
    far.thinInstanceBufferUpdated = (kind) => (uploads++, instances(kind));
    const target = { cellX: 256, cellY: 128 };
    const places = new Set<string>();
    for (let step = 0; step < 100; step++) {
      target.cellX = (target.cellX + 16) % 512;
      target.cellY = (target.cellY + (step % 3 === 0 ? 16 : 0)) % 256;
      f.view(target);
      expect(f.far()).toBe(far);
      places.add(`${far.position.x}:${far.position.z}`);
      // The tile holding the view moves with it: it still reaches the horizon on every side.
      const aim = f.space.project(target),
        tiles = copies(far);
      expect(Math.min(...tiles.map((t) => t.minX))).toBeLessThanOrEqual(aim.x - 1240);
      expect(Math.max(...tiles.map((t) => t.maxX))).toBeGreaterThanOrEqual(aim.x + 1240);
      expect(Math.min(...tiles.map((t) => t.minZ))).toBeLessThanOrEqual(aim.z - 1240);
      expect(Math.max(...tiles.map((t) => t.maxZ))).toBeGreaterThanOrEqual(aim.z + 1240);
    }
    expect(places.size).toBeGreaterThan(1);
    expect(uploads).toBe(0);
  } finally {
    f.dispose();
  }
});

it('relights one row of 32 per call, sends once a cycle and nothing while the phase holds', () => {
  const f = fixture();
  try {
    const far = f.overview.far!,
      mesh = f.far()!;
    let sent = 0;
    const update = mesh.updateVerticesData.bind(mesh);
    mesh.updateVerticesData = (...args) => (sent++, update(...args));
    // Unlit until the scene gives a phase, then lit whole at once: nothing flashes.
    expect(far.illuminations).toBe(0);
    f.overview.updateLighting(1, 1000);
    expect(far.illuminations).toBe(32 * 16);
    expect(sent).toBe(1);
    for (let now = 1200; now < 30_000; now += 200) f.overview.updateLighting(1, now);
    expect(far.illuminations).toBe(32 * 16);
    expect(sent).toBe(1);
    // A new phase: one row a call, and one upload once the sixteen rows are read.
    for (let call = 1; call <= 16; call++) {
      const before = far.illuminations;
      f.overview.updateLighting(2.5, 30_000 + call * 200);
      expect(far.illuminations - before).toBe(32);
      expect(sent).toBe(call < 16 ? 1 : 2);
    }
    // At most a cycle every ten seconds, however often the phase moves.
    const read = far.illuminations;
    for (let now = 33_400; now < 40_000; now += 200) f.overview.updateLighting(3 + now / 1e6, now);
    expect(far.illuminations).toBe(read);
    f.overview.updateLighting(3.5, 40_300);
    expect(far.illuminations).toBe(read + 32);
  } finally {
    f.dispose();
  }
});

it('follows an origin shift with its hole, which stays the footprint of the near sheet', () => {
  const f = fixture();
  try {
    const far = f.overview.far!,
      mesh = f.far()!;
    const holed = () => {
      const near = footprint(f.near()),
        { x, y, z, w } = far.cut;
      // Half a tenth of a unit inside the near sheet: the two overlap, never leave a slit.
      expect(x - z).toBeCloseTo(near.minX + 0.05, 6);
      expect(x + z).toBeCloseTo(near.maxX - 0.05, 6);
      expect(y - w).toBeCloseTo(near.minZ + 0.05, 6);
      expect(y + w).toBeCloseTo(near.maxZ - 0.05, 6);
    };
    holed();
    const before = mesh.position.clone(),
      centre = far.cut.x;
    f.overview.shift(80, -40);
    expect(mesh.position.x).toBe(before.x - 80);
    expect(mesh.position.z).toBe(before.z + 40);
    expect(far.cut.x).toBe(centre - 80);
    holed();
    f.view({ cellX: 320, cellY: 160 });
    holed();
  } finally {
    f.dispose();
  }
});

it('cuts the hole in the fragment shader, from a uniform bound at every draw', () => {
  const f = fixture();
  try {
    const material = f.far()!.material as StandardMaterial,
      plugin = material.pluginManager!.getPlugin('FarHole')!;
    expect(plugin.getCustomCode('vertex')).toBeNull();
    const code = plugin.getCustomCode('fragment')!.CUSTOM_FRAGMENT_MAIN_BEGIN!;
    expect(code).toContain('vec2 farInside = farHole.zw - abs(vPositionW.xz - farHole.xy);');
    // Not flush with the regional sheet: a pixel that sheet covers in part would keep the sky in its
    // other samples, a dotted line around it (seen in the region view). Two pixels inside, and behind.
    expect(code).toContain('if (farDepth > 2.0 * fwidth(farDepth)) discard;');
    expect(code).not.toContain('lessThan');
    expect(material.zOffset).toBeGreaterThan(0);
    expect(material.zOffsetUnits).toBeGreaterThan(0);
    expect(plugin.getUniforms().ubo).toEqual([{ name: 'farHole', size: 4, type: 'vec4' }]);
    expect(plugin.registerForExtraEvents).toBe(true);
    const bound: unknown[] = [];
    plugin.hardBindForSubMesh({ updateFloat4: (...args: unknown[]) => bound.push(args) } as never, null!, null!, null!);
    const { x, y, z, w } = f.overview.far!.cut;
    expect(bound).toEqual([['farHole', x, y, z, w]]);
  } finally {
    f.dispose();
  }
});

it('lays no far sheet where the near one already reaches far, nor beyond 20 000 vertices', () => {
  for (const data of [world(2048, 1024), world(1024, 1024), world(512, 8192), world(500, 252)]) {
    const f = fixture({ cellX: 64, cellY: 64 }, data);
    try {
      expect(f.near()).not.toBeNull();
      expect(f.far()).toBeNull();
    } finally {
      f.dispose();
    }
  }
});

it('keeps one far sheet, released when replaced, cleared and disposed', () => {
  const f = fixture();
  try {
    const first = f.far()!;
    // The same geography comes back with its vegetation: recoloured in place.
    const colours = Array.from(first.getVerticesData('color')!);
    f.overview.set(f.data, {
      world: f.data.world,
      gridWidth: f.data.gridWidth,
      gridHeight: f.data.gridHeight,
      woodlandCoverage: new Array(f.data.gridWidth * f.data.gridHeight).fill(255),
    } as never);
    f.view({ cellX: 256, cellY: 128 });
    expect(f.far()).toBe(first);
    expect(Array.from(first.getVerticesData('color')!)).not.toEqual(colours);
    // A new geography: the former tile is released.
    for (let edit = 0; edit < 40; edit++) {
      f.overview.set(world());
      f.view({ cellX: 256, cellY: 128 });
    }
    expect(first.isDisposed()).toBe(true);
    expect(f.scene.meshes.filter((mesh) => mesh.name === 'regional-far-sheet')).toHaveLength(1);
    const last = f.far()!;
    f.overview.clear();
    expect(last.isDisposed()).toBe(true);
    expect(f.far()).toBeNull();
    f.overview.set(f.data);
    f.view({ cellX: 256, cellY: 128 });
    expect(f.far()).not.toBeNull();
    f.overview.dispose();
    expect(f.scene.meshes).toEqual([]);
    expect(f.scene.materials).toEqual([]);
  } finally {
    f.dispose();
  }
});

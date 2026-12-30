import type { TravelCell } from '@arbestra/contracts';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { TAU, illumination } from './cosmology';
import { WeatherMaterial, type WeatherMap } from './weather-view';
import { CELL_UNITS, type WorldSpace } from './world-space';

/**
 * `reach`: units of sheet on every side of the view, beyond anything the camera sees. `step`: cells
 * between two vertices, as the regional sheet. `nearEnough`: a regional sheet reaching this far needs
 * no far one. `lightMs`: the least time between two lightings. `seamPixels`: width on screen of the
 * band where the far sheet runs under the edge of the regional one.
 */
export const FAR_SHEET = {
  reach: 1280,
  step: 8,
  nearEnough: 800,
  maxVertices: 20_000,
  lightMs: 10_000,
  seamPixels: 2,
} as const;
/** The light lattice over the whole world, periodic both ways: one row of its points is read a call. */
const LIGHT_COLUMNS = 32,
  LIGHT_ROWS = 16;

type Height = (cellX: number, cellY: number) => number;
type Colour = (cellX: number, cellY: number) => readonly [number, number, number];
/** The vertices of the tile: `offset` is the canonical cell of its first one, on both axes. */
type Tile = { width: number; height: number; columns: number; rows: number; offset: number };

/**
 * Cuts the regional sheet's rectangle out of the far one. A discard, not a depth offset or a draw
 * order: the relief is ten units tall, a low view would see through either. The depth offset of the
 * material only settles the thin band along the cut where both sheets are drawn.
 */
class FarHole extends MaterialPluginBase {
  constructor(
    material: StandardMaterial,
    private readonly cut: Vector4,
  ) {
    super(material, 'FarHole', 220, {}, true, false);
    this.registerForExtraEvents = true;
    this._enable(true);
  }
  override getUniforms() {
    return { ubo: [{ name: 'farHole', size: 4, type: 'vec4' }], fragment: 'uniform vec4 farHole;' };
  }
  override hardBindForSubMesh(buffer: UniformBuffer): void {
    buffer.updateFloat4('farHole', this.cut.x, this.cut.y, this.cut.z, this.cut.w);
  }
  override getCustomCode(type: string) {
    // A discard holds for the whole pixel, the edge of the regional sheet for some of its samples
    // (antialiasing): cut flush, the other samples kept the sky, a dotted line around that sheet.
    // The cut stays `seamPixels` inside the edge, whatever the distance: both sheets draw that band.
    return type === 'fragment'
      ? {
          CUSTOM_FRAGMENT_MAIN_BEGIN: `vec2 farInside = farHole.zw - abs(vPositionW.xz - farHole.xy);
float farDepth = min(farInside.x, farInside.y);
if (farDepth > ${FAR_SHEET.seamPixels.toFixed(1)} * fwidth(farDepth)) discard;`,
        }
      : null;
  }
}

/**
 * The whole torus as one coarse tile, repeated to the horizon around the regional sheet: without it,
 * the far villages stood over the void beyond that sheet (ticket 161). The tile has the vertices,
 * heights and colours of the regional sheet, on the same lattice, so that they meet without a seam.
 * It is built once: a step of the view moves it, nothing is uploaded.
 */
export class FarSheet {
  readonly #material: StandardMaterial;
  #mesh: Mesh | null = null;
  #tile: Tile | null = null;
  #baseColours: Float32Array | null = null;
  #litColours: Float32Array | null = null;
  readonly #field = new Float32Array(LIGHT_COLUMNS * LIGHT_ROWS);
  /** The scene's last phase; the one being read; the one the colours are lit with (NaN: none). */
  #phase = NaN;
  #reading = NaN;
  #litPhase = NaN;
  /** The next row of the lattice to read, -1 between two lightings. */
  #row = -1;
  #due = -Infinity;
  /** The rectangle cut out, in the frame of the scene: centre x, centre z, half width, half depth. */
  readonly cut = new Vector4(0, 0, 0, 0);
  /** Lattice points lit so far: 32 a call at most once the sheet is lit. */
  illuminations = 0;

  constructor(
    private readonly scene: Scene,
    weather: () => WeatherMap | null = () => null,
    space: () => WorldSpace | null = () => null,
  ) {
    // Made with the sheet's owner, not with the first tile: frozen with the other materials of the scene.
    this.#material = new StandardMaterial('regional-far-sheet-material', scene);
    this.#material.diffuseColor = Color3.White();
    this.#material.specularColor = Color3.Black();
    this.#material.backFaceCulling = false;
    this.#material.disableLighting = true;
    this.#material.emissiveColor = Color3.White();
    // Behind the regional sheet where both are drawn, on the same triangles: that sheet shows there.
    this.#material.zOffset = 1;
    this.#material.zOffsetUnits = 2;
    new WeatherMaterial(this.#material, 'ground', weather, space);
    new FarHole(this.#material, this.cut);
  }

  get mesh(): Mesh | null {
    return this.#mesh;
  }

  /**
   * The tile of a world, its first vertex on the canonical cell `offset` of both axes: none for a
   * world that is not a whole number of steps wide, which would not repeat, nor past the vertex limit.
   */
  build(world: { widthCells: number; heightCells: number }, offset: number, height: Height, colour: Colour): void {
    this.clear();
    const { widthCells: width, heightCells: depth } = world,
      step = FAR_SHEET.step,
      columns = width / step,
      rows = depth / step,
      count = (columns + 1) * (rows + 1);
    if (!Number.isInteger(columns) || !Number.isInteger(rows) || count > FAR_SHEET.maxVertices) return;
    this.#tile = { width, height: depth, columns, rows, offset };
    const positions = new Float32Array(count * 3),
      normals = new Float32Array(count * 3),
      indices: number[] = [];
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= columns; i++) {
        const v = j * (columns + 1) + i;
        positions[v * 3] = i * step * CELL_UNITS;
        positions[v * 3 + 1] = height(offset + i * step, offset + j * step);
        positions[v * 3 + 2] = j * step * CELL_UNITS;
        normals[v * 3 + 1] = 1;
      }
    // The triangles of the regional sheet, the same diagonal.
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < columns; i++) {
        const a = j * (columns + 1) + i,
          b = a + 1,
          c = a + columns + 1,
          d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    this.#baseColours = new Float32Array(count * 4).fill(1);
    this.#paint(colour);
    this.#litColours = new Float32Array(this.#baseColours);
    // Lit from the start when the scene has given a phase: nothing shows unlit.
    if (!Number.isNaN(this.#phase)) this.#lightWhole();
    const mesh = new Mesh('regional-far-sheet', this.scene),
      data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    data.colors = this.#litColours;
    data.applyToMesh(mesh, true);
    mesh.material = this.#material;
    mesh.isPickable = false;
    // Its bounds are those of the tile, not of its copies: always drawn.
    mesh.alwaysSelectAsActiveMesh = true;
    // Copies to `reach` units beyond the one holding the view, on every side.
    const tileWidth = width * CELL_UNITS,
      tileDepth = depth * CELL_UNITS,
      across = Math.ceil(FAR_SHEET.reach / tileWidth),
      along = Math.ceil(FAR_SHEET.reach / tileDepth),
      matrices = new Float32Array((2 * across + 1) * (2 * along + 1) * 16);
    let n = 0;
    for (let j = -along; j <= along; j++)
      for (let i = -across; i <= across; i++)
        Matrix.Translation(i * tileWidth, 0, j * tileDepth).copyToArray(matrices, 16 * n++);
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
    this.#mesh = mesh;
  }

  /** The same geography with other colours (vegetation): sent once, lit as before. */
  recolour(colour: Colour): void {
    if (!this.#mesh) return;
    this.#paint(colour);
    this.#shade();
    this.#mesh.updateVerticesData('color', this.#litColours!);
  }

  /** Lays under the view the copy holding it: one position, whatever the distance travelled. O(1). */
  place(space: WorldSpace, target: TravelCell): void {
    if (!this.#mesh) return;
    const aim = space.project(target),
      first = space.project({ cellX: this.#tile!.offset, cellY: this.#tile!.offset }),
      width = space.width * CELL_UNITS,
      depth = space.height * CELL_UNITS;
    this.#mesh.position.set(first.x - (first.x > aim.x ? width : 0), 0, first.z - (first.z > aim.z ? depth : 0));
  }

  /** The regional sheet lies on this square: nothing of the far one is drawn there. */
  hole(x: number, z: number, half: number): void {
    this.cut.set(x, z, half, half);
  }

  /** An origin shift: the tile and its hole move with the rest of the scene. */
  shift(x: number, z: number): void {
    this.cut.x -= x;
    this.cut.y -= z;
    if (!this.#mesh) return;
    this.#mesh.position.x -= x;
    this.#mesh.position.z -= z;
  }

  /**
   * Called with the regional sheet's lighting. A point of the lattice costs about 10 µs: one row of
   * 32 a call, at most a lighting every `lightMs`, one upload once the lattice is read. The first one
   * comes whole. O(1) while the phase holds.
   */
  light(phase: number, now: number): void {
    this.#phase = phase;
    if (!this.#mesh) return;
    if (this.#row < 0) {
      if (phase === this.#litPhase || now < this.#due) return;
      this.#due = now + FAR_SHEET.lightMs;
      if (Number.isNaN(this.#litPhase)) {
        this.#lightWhole();
        this.#mesh.updateVerticesData('color', this.#litColours!);
        return;
      }
      this.#reading = phase;
      this.#row = 0;
    }
    this.#readRow(this.#row++);
    if (this.#row < LIGHT_ROWS) return;
    this.#row = -1;
    this.#litPhase = this.#reading;
    this.#shade();
    this.#mesh.updateVerticesData('color', this.#litColours!);
  }

  /** The presentation dimming of the regional sheet. */
  dim(light: number): void {
    this.#material.emissiveColor.copyFromFloats(light, light, light);
  }

  clear(): void {
    this.#mesh?.dispose();
    this.#mesh = null;
    this.#tile = null;
    this.#baseColours = this.#litColours = null;
    this.#litPhase = NaN;
    this.#row = -1;
    this.#due = -Infinity;
  }

  dispose(): void {
    this.clear();
    this.#material.dispose();
  }

  #paint(colour: Colour): void {
    const { columns, rows, offset } = this.#tile!,
      base = this.#baseColours!;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= columns; i++) {
        const [r, g, b] = colour(offset + i * FAR_SHEET.step, offset + j * FAR_SHEET.step),
          index = (j * (columns + 1) + i) * 4;
        base[index] = r / 255;
        base[index + 1] = g / 255;
        base[index + 2] = b / 255;
      }
  }

  #lightWhole(): void {
    this.#reading = this.#phase;
    for (let row = 0; row < LIGHT_ROWS; row++) this.#readRow(row);
    this.#row = -1;
    this.#litPhase = this.#reading;
    this.#shade();
  }

  /** The light of the regional sheet (RegionalOverview), on a lattice closing on itself. */
  #readRow(row: number): void {
    for (let column = 0; column < LIGHT_COLUMNS; column++) {
      this.illuminations++;
      const { direct } = illumination(
        (column / LIGHT_COLUMNS) * TAU,
        (row / LIGHT_ROWS) * TAU + Math.PI,
        this.#reading,
      );
      this.#field[row * LIGHT_COLUMNS + column] = 0.34 + 0.66 * direct;
    }
  }

  /** Writes the lit colours from the base ones, between the points of the lattice. */
  #shade(): void {
    const base = this.#baseColours!,
      lit = this.#litColours!;
    if (Number.isNaN(this.#litPhase)) return lit.set(base);
    const { columns, rows, offset, width, height } = this.#tile!,
      field = this.#field;
    for (let j = 0; j <= rows; j++) {
      const v = ((offset + j * FAR_SHEET.step) / height) * LIGHT_ROWS,
        y = Math.floor(v),
        fy = v - y,
        top = (y % LIGHT_ROWS) * LIGHT_COLUMNS,
        bottom = ((y + 1) % LIGHT_ROWS) * LIGHT_COLUMNS;
      for (let i = 0; i <= columns; i++) {
        const u = ((offset + i * FAR_SHEET.step) / width) * LIGHT_COLUMNS,
          x = Math.floor(u),
          fx = u - x,
          a = x % LIGHT_COLUMNS,
          b = (x + 1) % LIGHT_COLUMNS;
        const light =
          (field[top + a]! * (1 - fx) + field[top + b]! * fx) * (1 - fy) +
          (field[bottom + a]! * (1 - fx) + field[bottom + b]! * fx) * fy;
        const index = (j * (columns + 1) + i) * 4;
        for (let c = 0; c < 3; c++) lit[index + c] = base[index + c]! * light;
      }
    }
  }
}

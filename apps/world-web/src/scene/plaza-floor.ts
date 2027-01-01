import {
  plazaColumns,
  PLAZA_TILES_PER_CELL,
  type PlazaRecipe,
  type PlazaSurface,
  type PlazaTint,
} from '@arbestra/contracts';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { BuildingGeometry } from './building-geometry';
import { masonryPieces } from './infrastructure-renderer';
import { flatRoadGeometry } from './infrastructure-surface-geometry';
import type { WorldSpace } from './world-space';

/** What a tint pulls a surface towards, how far, and how much light it leaves. Never a plain colour: the surface
 * stays recognizable under it. */
export const PLAZA_TINT_LOOKS: Record<PlazaTint, { colour: string; strength: number; light: number }> = {
  natural: { colour: '#ffffff', strength: 0, light: 1 },
  light: { colour: '#fffaf0', strength: 0.3, light: 1.2 },
  dark: { colour: '#5c5f66', strength: 0.3, light: 0.58 },
  ochre: { colour: '#d9a441', strength: 0.34, light: 0.95 },
  brick: { colour: '#c4603f', strength: 0.34, light: 0.85 },
  moss: { colour: '#6f9a4a', strength: 0.34, light: 0.85 },
  slate: { colour: '#5d86b0', strength: 0.34, light: 0.85 },
  plum: { colour: '#96609c', strength: 0.34, light: 0.82 },
};
const luminance = ({ r, g, b }: Color3) => 0.3 * r + 0.59 * g + 0.11 * b;
/** The colour of a surface under a tint: the tint's hue at the surface's own brightness, mixed in. */
export function tintedSurface(surface: Color3, tint: PlazaTint): Color3 {
  const { colour, strength, light } = PLAZA_TINT_LOOKS[tint],
    hue = Color3.FromHexString(colour),
    level = luminance(surface) / luminance(hue),
    mixed = (from: number, towards: number) => Math.min(1, (from + (towards * level - from) * strength) * light);
  return new Color3(mixed(surface.r, hue.r), mixed(surface.g, hue.g), mixed(surface.b, hue.b));
}

const PER_TILE = 16 / PLAZA_TILES_PER_CELL,
  PAVEMENT = 0.04;
/** The floor of a square whose lowest corner is the cell `corner`: one geometry per surface, whatever its tints,
 * which are vertex colours. A stone never spans two tints, so a drawing keeps its edges. `colours` are those of
 * the materials the geometries will wear. Natural grass is the village's own ground: nothing is laid on it.
 * `band`: only the rows `from` (included) to `to` (excluded), so that a brush redraws what it touches. No stone
 * crosses a row of tiles, and the bands join without a seam. */
export function plazaFloorGeometry(
  recipe: Pick<PlazaRecipe, 'size' | 'floor' | 'tints'>,
  corner: { cellX: number; cellY: number },
  space: WorldSpace,
  ground: (x: number, y: number) => number | null,
  followTerrain: boolean,
  colours: Record<PlazaSurface, Color3>,
  band?: { from: number; to: number },
): Map<PlazaSurface, VertexData> {
  const columns = plazaColumns(recipe.size),
    width = space.width * 16,
    height = space.height * 16,
    surfaces = new Map<PlazaSurface, Map<PlazaTint, Map<string, { x: number; y: number }>>>(),
    /** Of each surface, with the rows next to the band: its edges there are no edges. */
    layers = new Map<PlazaSurface, Map<string, { x: number; y: number }>>();
  recipe.floor.forEach((surface, index) => {
    const tint = recipe.tints[index]!,
      tileRow = Math.floor(index / columns),
      drawn = !band || (tileRow >= band.from && tileRow < band.to);
    if (band && (tileRow < band.from - 1 || tileRow > band.to)) return;
    if (surface === 'grass' && tint === 'natural') return;
    let layer = layers.get(surface);
    if (!layer) layers.set(surface, (layer = new Map()));
    let pixels: Map<string, { x: number; y: number }> | undefined;
    if (drawn) {
      let tints = surfaces.get(surface);
      if (!tints) surfaces.set(surface, (tints = new Map()));
      pixels = tints.get(tint);
      if (!pixels) tints.set(tint, (pixels = new Map()));
    }
    for (let dy = 0; dy < PER_TILE; dy++)
      for (let dx = 0; dx < PER_TILE; dx++) {
        const x = (corner.cellX * 16 + (index % columns) * PER_TILE + dx + width) % width,
          y = (corner.cellY * 16 + tileRow * PER_TILE + dy + height) % height;
        layer.set(`${x}:${y}`, { x, y });
        pixels?.set(`${x}:${y}`, { x, y });
      }
  });
  const result = new Map<PlazaSurface, VertexData>();
  for (const [surface, tints] of surfaces) {
    const own = layers.get(surface)!,
      parts: VertexData[] = [];
    for (const [tint, pixels] of tints) {
      let data: VertexData;
      if (surface === 'stone-1' || surface === 'stone-2') {
        const pieces = masonryPieces(surface, pixels.values(), pixels, space, ground, followTerrain, PAVEMENT);
        if (!pieces.length) continue;
        data = BuildingGeometry.merge(pieces);
      } else {
        data = flatRoadGeometry(pixels, space, ground, followTerrain, 0.015, 0.025, own);
        if (!data.indices?.length) continue;
      }
      const from = colours[surface],
        to = tintedSurface(from, tint),
        rgba = [to.r / from.r, to.g / from.g, to.b / from.b, 1];
      data.colors = Array.from({ length: (data.positions!.length / 3) * 4 }, (_, i) => rgba[i % 4]!);
      parts.push(data);
    }
    if (parts.length) result.set(surface, parts.length > 1 ? parts[0]!.merge(parts.slice(1), true) : parts[0]!);
  }
  return result;
}

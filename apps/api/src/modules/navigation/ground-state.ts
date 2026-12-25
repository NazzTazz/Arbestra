import { gunzipSync } from 'node:zlib';
import type { GeneratedLandscape, SpawnAccessField } from '@arbestra/contracts';
import { RC1_CANONICAL_CHECKSUM } from '../onboarding/spawn-compute-protocol.js';
import type { NavigationData } from './context.js';
import { RC1_GROUND_GRID } from './rc1-ground-grid.js';
import { standingGroveTrees } from './rc1-network-ground.js';

/** Area of the ground, in cells, whose walkability depends on an edit. */
type Area = { x: number; y: number; half: number };
/**
 * Every edit of the ground of a world over its signed geography, by an identity that holds its
 * value: two states differ exactly by the edits that only one of them has. Read from the very data
 * the calculation uses, so no writer of the ground can be forgotten.
 */
export type GroundEdits = ReadonlyMap<string, Area>;

export function groundEdits(
  data: Pick<NavigationData, 'vertices' | 'terraces' | 'treeEdits'>,
  landscape: GeneratedLandscape | undefined,
): GroundEdits {
  const edits = new Map<string, Area>();
  // Cell (x, y) spans ±.5 around its centre: a vertex sits on its corner and shapes four cells.
  for (const v of data.vertices ?? [])
    edits.set(`v:${v.vertexX}:${v.vertexY}:${v.height}`, { x: v.vertexX - 0.5, y: v.vertexY - 0.5, half: 1 });
  // Once a world is on vertices, its former terraces no longer shape it (editedRc1Field).
  if (!data.vertices)
    for (const t of data.terraces)
      edits.set(`t:${t.cellX}:${t.cellY}:${t.height}`, { x: t.cellX, y: t.cellY, half: 0.5 });
  // The radius of a trunk, as woodlandPassage blocks it.
  const trunk = (scale: number) => (0.19 / 2.5) * scale + 1 / 16;
  for (const e of data.treeEdits) {
    for (const index of e.removed) {
      const tree = landscape?.forest?.trees[index];
      if (tree) edits.set(`r:${index}`, { x: tree.x, y: tree.y, half: trunk(tree.crown * tree.size) });
    }
    if (e.grove)
      for (const tree of standingGroveTrees({
        cellX: e.cellX,
        cellY: e.cellY,
        variantSeed: e.variantSeed,
        initialAmount: e.initialAmount,
        ...(e.removedTrees ? { removedTrees: e.removedTrees } : {}),
      }))
        edits.set(`g:${tree.x}:${tree.y}:${tree.scale}`, { x: tree.x, y: tree.y, half: trunk(tree.scale) });
  }
  return edits;
}

/** Cells one of whose four stored passages is swept (±1/16) over the area. */
export function* cellsOver(area: Area, world: { width: number; height: number }): Generator<number> {
  const reach = area.half + 1 / 16 + 1e-6,
    wrap = (value: number, size: number) => ((value % size) + size) % size;
  for (let y = Math.ceil(area.y - reach - 1); y <= Math.floor(area.y + reach); y++)
    for (let x = Math.ceil(area.x - reach - 1); x <= Math.floor(area.x + reach + 1); x++)
      yield wrap(y, world.height) * world.width + wrap(x, world.width);
}

let base: Uint8Array | undefined;
/** The bare RC1 ground, shipped with the code and certified by its test (scripts/build-ground-grid.ts). */
export function rc1GroundGrid(): Uint8Array {
  return (base ??= new Uint8Array(gunzipSync(Buffer.from(RC1_GROUND_GRID, 'base64'))));
}

export interface GroundState {
  /** Geography and surface model these cells belong to. */
  source: string;
  edits: GroundEdits;
  /** Ground without anything built, for the few cells still to certify. */
  terrain: SpawnAccessField;
  /** GroundGrid bytes; a cell left unknown is certified when a search first meets it. */
  cells: Uint8Array;
}

/**
 * Ground of a world for one calculation: the previous one (or the shipped base), where only the
 * cells around the edits that differ are forgotten. The previous state is never modified.
 */
export function nextGroundState(
  data: NavigationData,
  landscape: GeneratedLandscape | undefined,
  terrain: () => SpawnAccessField,
  previous?: GroundState,
): GroundState {
  const source = data.sourceId + (data.vertices ? ':vertices' : ':terraces'),
    edits = groundEdits(data, landscape),
    prior = previous?.source === source ? previous : undefined,
    before: GroundEdits = prior?.edits ?? new Map(),
    changed: Area[] = [];
  for (const [id, area] of edits) if (!before.has(id)) changed.push(area);
  for (const [id, area] of before) if (!edits.has(id)) changed.push(area);
  if (prior && !changed.length) return prior;
  const shipped = Boolean(data.vertices) && data.sourceId.startsWith(RC1_CANONICAL_CHECKSUM + ':');
  const cells = prior?.cells.slice() ?? (shipped ? rc1GroundGrid().slice() : new Uint8Array(data.width * data.height));
  for (const area of changed) for (const cell of cellsOver(area, data)) cells[cell] = 0;
  return { source, edits, terrain: terrain(), cells };
}

import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { editedRc1Field, type GeneratedLandscape, type TerrainVertex } from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { removedStumpsSql, rc1AbsentTrees } from '../deposits/woodland.js';
import { devTime } from '../operations/dev-timing.js';
import { cellRanges, normalizeCell } from './coordinates.js';
import { TERRAIN } from './generation.js';
import { rc1CellIsFree, rc1FieldCell } from './rc1-ground.js';
import type { readRc1Source } from './rc1-source.js';

export interface CellWindow {
  originCellX: number;
  originCellY: number;
  width: number;
  height: number;
}
/** The ground of one window of a shared-vertex RC1 world. */
export interface Rc1WindowGround {
  terrainCodes: number[];
  elevations: number[];
  vertexHeights: number[];
  /** Whether the ground itself (water, rock, trees) lets a building stand on a cell of the window. */
  buildable(cellX: number, cellY: number): boolean;
  /** Everything mutable it was built from: the same inputs give back the same object. */
  inputs: string;
  data: GeneratedLandscape;
}

/** Trees of the immutable forest by cell, prepared once per verified artifact. */
const forests = new WeakMap<GeneratedLandscape, Map<number, number[]>>();
function treesByCell(data: GeneratedLandscape): Map<number, number[]> {
  let cells = forests.get(data);
  if (!cells) {
    cells = new Map();
    for (const [index, tree] of (data.forest?.trees ?? []).entries()) {
      const key = Math.floor(tree.y) * data.width + Math.floor(tree.x),
        bucket = cells.get(key);
      if (bucket) bucket.push(index);
      else cells.set(key, [index]);
    }
    forests.set(data, cells);
  }
  return cells;
}

/**
 * Reads the ground of one window without the rest of the world. `readRc1Ground` serves commands and
 * journeys, which may look anywhere: it holds one geometry per world, so any edit, even at the other
 * end of the map, makes its next reader load every vertex and every resource again. A window only
 * needs its own edited vertices and its own missing trees over the immutable artifact. The rules are
 * those of the shared field (`editedRc1Field`), given the trees of the window alone.
 *
 * `previous` is returned as it is while its inputs have not changed: its cells keep the checks
 * already made. The caller supplies the transaction, so the inputs share its snapshot.
 */
export async function readRc1WindowGround(
  db: Kysely<Database>,
  worldId: string,
  source: Awaited<ReturnType<typeof readRc1Source>>,
  window: CellWindow,
  previous?: Rc1WindowGround,
): Promise<Rc1WindowGround> {
  return devTime('window_ground', async () => {
    const { data, world } = source;
    const { widthCells, heightCells } = world,
      { originCellX, originCellY, width, height } = window;
    // One more vertex than cells on each axis: the last cell's far corners.
    const xs = cellRanges(originCellX, width + 1, widthCells),
      ys = cellRanges(originCellY, height + 1, heightCells);
    const vertices: TerrainVertex[] = await db
      .selectFrom('worldTerrainVertices')
      .select(['vertexX', 'vertexY', 'height'])
      .where('worldId', '=', worldId)
      .where((eb) =>
        eb.or(
          xs.flatMap(([minX, maxX]) =>
            ys.map(([minY, maxY]) =>
              eb.and([
                eb('vertexX', '>=', minX),
                eb('vertexX', '<', maxX),
                eb('vertexY', '>=', minY),
                eb('vertexY', '<', maxY),
              ]),
            ),
          ),
        ),
      )
      .orderBy('vertexX')
      .orderBy('vertexY')
      .execute();
    // A grove spreads over several cells around its deposit: the missing trees of the world are read
    // (a few dozen rows, the untouched groves stay in the database), then kept by their own position.
    const edited = await db
      .selectFrom('worldRc1Resources')
      .leftJoin('woodlandDeposits', (join) =>
        join
          .onRef('woodlandDeposits.worldId', '=', 'worldRc1Resources.worldId')
          .onRef('woodlandDeposits.featureId', '=', 'worldRc1Resources.featureId'),
      )
      .select(['treeIndices', 'removedIndices', 'cleared', removedStumpsSql().as('stumps')])
      .where('worldRc1Resources.worldId', '=', worldId)
      .where((eb) =>
        eb.or([
          sql<boolean>`world_rc1_resources.removed_indices<>'[]'::jsonb`,
          eb('woodlandDeposits.cleared', '=', true),
          sql<boolean>`exists(select 1 from woodland_trees missing where missing.world_id=world_rc1_resources.world_id
            and missing.feature_id=world_rc1_resources.feature_id and missing.stump_removed_at is not null)`,
        ]),
      )
      .execute();
    const absent = new Set(edited.flatMap(rc1AbsentTrees));
    // A cell also meets the trees of the previous column and row (`intersectsTree`).
    const forest = treesByCell(data),
      standing = new Set<number>();
    for (let y = -1; y <= height; y++)
      for (let x = -1; x <= width; x++)
        for (const index of forest.get(
          normalizeCell(originCellY + y, heightCells) * widthCells + normalizeCell(originCellX + x, widthCells),
        ) ?? [])
          if (!absent.has(index)) standing.add(index);
    const inputs = JSON.stringify([originCellX, originCellY, width, height, vertices, [...standing]]);
    if (previous && previous.data === data && previous.inputs === inputs) return previous;

    return buildWindowGround(source, window, vertices, standing, inputs);
  });
}

/**
 * Builds the ground from its inputs. Apart from the read above on purpose: `buildable` keeps alive
 * everything its scope can see, so built there it would hold the ground it replaces, which holds the
 * one before, and so on: about 1 MB lost at every edit of the land or cut tree.
 */
function buildWindowGround(
  source: Awaited<ReturnType<typeof readRc1Source>>,
  { originCellX, originCellY, width, height }: CellWindow,
  vertices: readonly TerrainVertex[],
  standing: ReadonlySet<number>,
  inputs: string,
): Rc1WindowGround {
  const { data, field: base } = source,
    { widthCells, heightCells } = source.world;
  const trees = [...standing].map((index) => data.forest!.trees[index]!);
  const field = editedRc1Field(
    data.forest ? { ...data, forest: { ...data.forest, trees } } : data,
    base,
    [],
    [],
    vertices,
  );
  const terrainCodes: number[] = [],
    elevations: number[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const cell = rc1FieldCell(
        field,
        normalizeCell(originCellX + x, widthCells),
        normalizeCell(originCellY + y, heightCells),
      );
      terrainCodes.push(cell.code);
      elevations.push(cell.elevation);
    }
  const vertexHeights = Array.from({ length: (width + 1) * (height + 1) }, (_, i) =>
    field.geometry!.height(originCellX + (i % (width + 1)), originCellY + Math.floor(i / (width + 1))),
  );
  const checked = new Map<number, boolean>();
  return {
    terrainCodes,
    elevations,
    vertexHeights,
    inputs,
    data,
    buildable(cellX, cellY) {
      const x = normalizeCell(cellX, widthCells),
        y = normalizeCell(cellY, heightCells),
        dx = normalizeCell(x - originCellX, widthCells),
        dy = normalizeCell(y - originCellY, heightCells);
      // Nothing was read there: an unknown ground is never declared free.
      if (dx >= width || dy >= height) return false;
      const index = dy * width + dx;
      let free = checked.get(index);
      if (free === undefined) {
        free = terrainCodes[index] === TERRAIN.grassland && rc1CellIsFree(field, x, y);
        checked.set(index, free);
      }
      return free;
    },
  };
}

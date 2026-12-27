import { devTime, devTimeSync } from '../operations/dev-timing.js';
import { sql, type Kysely } from 'kysely';
import {
  vertexSurface,
  type TerrainVertex,
  type TravelGround,
  type GeneratedLandscape,
  type Rc1Ground,
  type Rc1FeatureGeometry,
  type SpawnTerrace,
} from '@arbestra/contracts';
import { rc1NetworkGround, type Rc1NetworkEdits } from '../navigation/rc1-network-ground.js';
import type { Database } from '../../database/schema.js';
import { readRc1Source } from './rc1-source.js';
import { editedRc1Field } from '../onboarding/rc1-field.js';
import { rc1GroundVersion } from './rc1-ground-version.js';
import { TERRAIN } from './generation.js';
import { rc1AbsentTrees, removedStumpsSql } from '../deposits/woodland.js';
type Rc1Field = ReturnType<typeof editedRc1Field>;
/** Terrain code and elevation of a cell, read at its centre. */
export function rc1FieldCell(field: Pick<Rc1Field, 'physicalSample'>, x: number, y: number) {
  const s = field.physicalSample(x, y);
  return {
    code: s.elevation <= Math.max(0, s.surface) + 1e-6 ? TERRAIN.water : TERRAIN.grassland,
    elevation: Math.round(s.elevation * 100),
  };
}
/** Whether water, rock and trees leave a whole cell free. */
export function rc1CellIsFree(
  field: Pick<Rc1Field, 'surfaceReason' | 'intersectsTree'>,
  cellX: number,
  cellY: number,
): boolean {
  const surface = { x: cellX, y: cellY, halfWidth: 0.5, halfHeight: 0.5 };
  return !field.surfaceReason(surface, null, 0.125) && !field.intersectsTree(surface);
}
type GroundGeometry = {
  data: GeneratedLandscape;
  field: ReturnType<typeof editedRc1Field>;
  cell: (x: number, y: number) => { code: number; elevation: number };
  patch: (x: number, y: number, size: number) => Rc1Ground;
  terraces: SpawnTerrace[];
  /** Built at its first read: routes are searched by the workers, which build their own. */
  readonly navigation: TravelGround;
  navigationEdits: Rc1NetworkEdits;
};
/** Apart from the reader on purpose: it keeps alive its own arguments only. */
function navigationOnDemand(...inputs: Parameters<typeof rc1NetworkGround>): () => TravelGround {
  let ground: TravelGround | undefined;
  return () => (ground ??= rc1NetworkGround(...inputs));
}
const geometries = new Map<string, GroundGeometry>();
const MAX_GEOMETRIES = 4,
  MAX_GEOMETRY_KEY = 131_072;
const patches = new Map<string, { data: GeneratedLandscape; ground: Omit<Rc1Ground, 'terraces'> }>();
const verifiedGeometry = new WeakMap<object, Map<string, string>>();
export async function readRc1Ground(db: Kysely<Database>, worldId: string) {
  return devTime('rc1_ground', async () => {
    const source = await readRc1Source(db, worldId),
      { world } = source;
    const adapter = db.getExecutor().adapter;
    let verified = verifiedGeometry.get(adapter);
    if (!verified) {
      verified = new Map();
      verifiedGeometry.set(adapter, verified);
    }
    const version = await rc1GroundVersion(db, worldId),
      versionKey = JSON.stringify([worldId, world, version.version]);
    const cachedKey = verified.get(versionKey),
      cached = cachedKey === undefined ? undefined : geometries.get(cachedKey);
    if (cached?.data === source.data) {
      verified.delete(versionKey);
      verified.set(versionKey, cachedKey!);
      geometries.delete(cachedKey!);
      geometries.set(cachedKey!, cached);
      return cached;
    }
    const remember = async (geometry: GroundGeometry) => {
      // READ COMMITTED callers can see edits between statements. Never label the
      // resulting geometry with a fingerprint read before a concurrent change.
      const after = await rc1GroundVersion(db, worldId);
      // Include physical tuples in the load guard: semantic A -> B -> A edits
      // during a READ COMMITTED load must not cache the intermediate B as A.
      if (geometries.has(key) && after.version === version.version && after.rows === version.rows) {
        verified!.set(versionKey, key);
        while (verified!.size > 4) verified!.delete(verified!.keys().next().value!);
      }
      return geometry;
    };
    const vertices =
      world.terrainModel === 'vertices'
        ? await db
            .selectFrom('worldTerrainVertices')
            .select(['vertexX', 'vertexY', 'height'])
            .where('worldId', '=', worldId)
            .orderBy('vertexX')
            .orderBy('vertexY')
            .execute()
        : undefined;
    // On a version miss, read current transactional edits before reusing any
    // geometric projection. No stock, permission or occupancy is cached.
    const terraces = await db
      .selectFrom('worldSpawnTerraces')
      .select(['cellX', 'cellY', 'height'])
      .where('worldId', '=', worldId)
      .orderBy('cellX')
      .orderBy('cellY')
      .execute();
    // Correlated LIMIT 1 preserves each unique world/feature lookup and uses
    // both index keys before PostgreSQL has statistics for a new world.
    const resourceEdits = await db
      .selectFrom('worldRc1Resources')
      .leftJoinLateral(
        (eb) =>
          eb
            .selectFrom('woodlandDeposits')
            .select(['cleared', 'initialAmount', 'cellX', 'cellY'])
            .whereRef('woodlandDeposits.worldId', '=', 'worldRc1Resources.worldId')
            .whereRef('woodlandDeposits.featureId', '=', 'worldRc1Resources.featureId')
            .limit(1)
            .as('woodlandDeposits'),
        (j) => j.onTrue(),
      )
      .leftJoinLateral(
        (eb) =>
          eb
            .selectFrom('worldFeatures')
            .select('variantSeed')
            .whereRef('worldFeatures.worldId', '=', 'worldRc1Resources.worldId')
            .whereRef('worldFeatures.id', '=', 'worldRc1Resources.featureId')
            .limit(1)
            .as('worldFeatures'),
        (j) => j.onTrue(),
      )
      .select([
        'treeIndices',
        'removedIndices',
        'cleared',
        'initialAmount',
        'woodlandDeposits.cellX',
        'woodlandDeposits.cellY',
        'variantSeed',
        removedStumpsSql().as('stumps'),
      ])
      .where('worldRc1Resources.worldId', '=', worldId)
      .orderBy('worldRc1Resources.featureId')
      .execute();
    const canonicalIndices = (indices: number[]) => [...new Set(indices)].sort((a, b) => a - b);
    // A trunk stands, whatever wood is left, until its stump is removed or its
    // case cleared (docs/SPEC-BOIS-ARBRE-UNITE.md): collisions and navigation alike.
    const absent = canonicalIndices(resourceEdits.flatMap(rc1AbsentTrees)),
      removed = absent;
    const groves = resourceEdits.filter(
      (r) => !r.treeIndices.length && r.cellX !== null && r.cellY !== null && !r.cleared,
    );
    // woodlandTrees receives equal remaining/initial amounts for full growth;
    // only a zero amount changes that ratio. Positive quantities are irrelevant.
    const key = JSON.stringify([
      worldId,
      world.widthCells,
      world.heightCells,
      world.chunkSize,
      world.seed,
      vertices,
      terraces,
      removed,
      absent,
      groves.map((r) => [
        r.cellX,
        r.cellY,
        r.variantSeed ?? 3,
        Number(r.initialAmount) === 0 ? 0 : 1,
        ...(r.stumps?.length ? [r.stumps] : []),
      ]),
    ]);
    const prior = geometries.get(key);
    if (prior?.data === source.data) {
      geometries.delete(key);
      geometries.set(key, prior);
      return remember(prior);
    }
    const field = devTimeSync('rc1_field', () =>
      editedRc1Field(source.data, source.field, terraces, removed, vertices),
    );
    const cells = new Map<string, { code: number; elevation: number }>();
    const cell = (x: number, y: number) => {
      x = ((x % world.widthCells) + world.widthCells) % world.widthCells;
      y = ((y % world.heightCells) + world.heightCells) % world.heightCells;
      const k = x + ':' + y,
        prior = cells.get(k);
      if (prior) return { ...prior };
      const result = rc1FieldCell(field, x, y);
      if (cells.size >= 32768) cells.delete(cells.keys().next().value!);
      cells.set(k, result);
      return { ...result };
    };
    const patch = (originX: number, originY: number, size: number): Rc1Ground => {
      if (vertices) {
        const stride = size + 1,
          heights: number[] = [],
          water: number[] = [];
        for (let y = 0; y < stride; y++)
          for (let x = 0; x < stride; x++) {
            const s = field.physicalSample(originX - 0.5 + x, originY - 0.5 + y);
            heights.push(s.elevation);
            water.push(Math.max(0, s.surface));
          }
        return { model: 'vertices', stride, heights, water, terraces: [] };
      }
      const patchKey =
        worldId + ':' + world.widthCells + ':' + world.heightCells + ':' + originX + ':' + originY + ':' + size;
      let p = patches.get(patchKey);
      if (!p || p.data !== source.data) {
        const stride = size * 2 + 1,
          heights: number[] = [],
          water: number[] = [];
        for (let y = 0; y < stride; y++)
          for (let x = 0; x < stride; x++) {
            const s = source.field.sample(originX - 0.5 + x / 2, originY - 0.5 + y / 2);
            heights.push(s.elevation);
            water.push(Math.max(0, s.surface));
          }
        p = { data: source.data, ground: { stride, heights, water } };
        patches.set(patchKey, p);
        while (patches.size > 32) patches.delete(patches.keys().next().value!);
      }
      return {
        ...p.ground,
        terraces: terraces.filter(
          (t) => t.cellX >= originX && t.cellX < originX + size && t.cellY >= originY && t.cellY < originY + size,
        ),
      };
    };
    const navigationEdits: Rc1NetworkEdits = {
      worldId,
      width: world.widthCells,
      height: world.heightCells,
      terraces,
      absent,
      ...(vertices ? { vertices } : {}),
      groves: groves.map((r) => ({
        cellX: r.cellX!,
        cellY: r.cellY!,
        variantSeed: r.variantSeed ?? 3,
        initialAmount: Number(r.initialAmount),
        // Absent while every stump stands: the network fingerprint is unchanged.
        ...(r.stumps?.length ? { removedTrees: r.stumps } : {}),
      })),
    };
    const navigation = navigationOnDemand(source.data, source.field, navigationEdits, field);
    const geometry: GroundGeometry = {
      data: source.data,
      field,
      cell,
      patch,
      terraces,
      get navigation() {
        return navigation();
      },
      navigationEdits,
    };
    if (key.length <= MAX_GEOMETRY_KEY) {
      geometries.delete(key);
      // Every felled tree or levelled vertex makes a new key for the same world
      // (about 15 MB each on alpha). Keep the previous one for transactions that
      // still read it, not a history of past edits.
      const sameWorld = [...geometries.keys()].filter((k) => k.startsWith(JSON.stringify([worldId]).slice(0, -1)));
      for (const old of sameWorld.slice(0, Math.max(0, sameWorld.length - 1))) geometries.delete(old);
      geometries.set(key, geometry);
      while (geometries.size > MAX_GEOMETRIES) geometries.delete(geometries.keys().next().value!);
    }
    return remember(geometry);
  });
}
export async function rc1FeatureGeometry(
  db: Kysely<Database>,
  worldId: string,
  data: GeneratedLandscape,
  ids: string[],
  field?: GroundGeometry['field'],
): Promise<Map<string, Rc1FeatureGeometry>> {
  return devTime('rc1_geometry', async () => {
    if (!ids.length) return new Map();
    const rows = await db
      .selectFrom('worldRc1Resources')
      .select(['featureId', 'sourceKey', 'treeIndices', 'removedIndices'])
      .where('worldId', '=', worldId)
      .where('featureId', 'in', ids)
      .execute();
    // The surface alone: the whole sample also works out the climate and geology under each tree.
    const surface = field?.geometry;
    const grounded = <T extends { x: number; y: number; elevation: number }>(p: T): T =>
      surface ? { ...p, elevation: surface.sample(p.x, p.y) } : p;
    return new Map(
      rows.map((r) => {
        const removed = new Set(r.removedIndices);
        return [
          r.featureId,
          {
            // Each tree names its RC1 index: the `treeIndex` a gesture designates.
            trees: r.treeIndices
              .filter((i) => !removed.has(i))
              .map((i) => ({ ...grounded(data.forest!.trees[i]!), index: i })),
            rocks: (r.sourceKey.startsWith('stone:')
              ? (data.stoneSites?.find((s) => String(s.id) === r.sourceKey.slice(6))?.rocks ?? [])
              : []
            ).map(grounded),
          },
        ];
      }),
    );
  });
}

/** A selected feature needs only the four corners under each visible tree or
 * rock. Do not prepare the world's navigation/ground cache for this delta. */
export async function readSelectedRc1FeatureGeometry(
  db: Kysely<Database>,
  worldId: string,
  ids: string[],
): Promise<Map<string, Rc1FeatureGeometry>> {
  if (!ids.length) return new Map();
  const source = await readRc1Source(db, worldId);
  const geometry = await rc1FeatureGeometry(db, worldId, source.data, ids);
  if (source.world.terrainModel !== 'vertices') return geometry;
  const corners = new Map<string, { vertexX: number; vertexY: number }>();
  for (const feature of geometry.values())
    for (const point of [...feature.trees, ...feature.rocks]) {
      const x = Math.floor(point.x + 0.5),
        y = Math.floor(point.y + 0.5);
      for (const dx of [0, 1])
        for (const dy of [0, 1]) {
          const vertexX = (((x + dx) % source.world.widthCells) + source.world.widthCells) % source.world.widthCells;
          const vertexY = (((y + dy) % source.world.heightCells) + source.world.heightCells) % source.world.heightCells;
          corners.set(`${vertexX}:${vertexY}`, { vertexX, vertexY });
        }
    }
  if (!corners.size) return geometry;
  const vertices = (
    await sql<TerrainVertex>`select v.vertex_x,v.vertex_y,v.height from world_terrain_vertices v
   join jsonb_to_recordset(${JSON.stringify([...corners.values()])}::jsonb) c("vertexX" int,"vertexY" int)
     on v.vertex_x=c."vertexX" and v.vertex_y=c."vertexY" where v.world_id=${worldId}`.execute(db)
  ).rows;
  const surface = vertexSurface(source.world, (x, y) => source.field.sample(x, y).elevation, vertices);
  const ground = <T extends { x: number; y: number; elevation: number }>(point: T): T => ({
    ...point,
    elevation: surface.sample(point.x, point.y),
  });
  return new Map(
    [...geometry].map(([id, feature]) => [id, { trees: feature.trees.map(ground), rocks: feature.rocks.map(ground) }]),
  );
}

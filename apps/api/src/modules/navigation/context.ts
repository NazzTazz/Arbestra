import { createHash } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import {
  buildingAccesses,
  emptyInfrastructure,
  type BuildingAccessState,
  type InfrastructurePlan,
  type SpawnTerrace,
} from '@arbestra/contracts';
import type { Database } from '../../database/schema.js';
import { HttpError } from '../../errors.js';
import { RC1_CANONICAL_CHECKSUM } from '../onboarding/spawn-compute-protocol.js';
import { rc1SourceId } from './network-job.js';
import { navigationVersions } from './route-cache.js';
import { rc1AbsentTrees, removedStumpsSql } from '../deposits/woodland.js';
import { roadAnchorEquipment } from '../villages/infrastructure.js';
export interface NavigationData {
  vertices?: import('@arbestra/contracts').TerrainVertex[];
  worldId: string;
  contextId: string;
  traversalConstraintsId: string;
  width: number;
  height: number;
  artifact?: string | undefined;
  sourceId: string;
  terraces: SpawnTerrace[];
  treeEdits: Array<{
    cellX: number;
    cellY: number;
    initialAmount: number;
    variantSeed: number;
    removed: number[];
    grove: boolean;
    /** Drawn trees of a starter supplement whose stump is removed (slice 2e). */
    removedTrees?: number[];
  }>;
  legacy?:
    | {
        chunkSize: number;
        chunks: Array<{ chunkX: number; chunkY: number; terrainCodes: number[]; elevations: number[] }>;
      }
    | undefined;
  occupancies: Array<{ cellX: number; cellY: number; buildingId: string | null }>;
  /** Cells of active gardens, crossed as a last resort (decision 30); a plot being laid out is occupied. */
  gardens: Array<{ cellX: number; cellY: number }>;
  accesses: Array<{ id: string; buildingId: string; path: Array<{ cellX: number; cellY: number }> }>;
  plans: InfrastructurePlan[];
}
export async function navigationRevision(db: Kysely<Database>, worldId: string): Promise<string> {
  const r = await sql<{
    n: string;
  }>`select count(*)::text n from village_sync_changes where world_id=${worldId} and navigation_changed`.execute(db);
  return r.rows[0]!.n;
}
export async function loadNavigationContext(
  db: Kysely<Database>,
  worldId: string,
  knownSources: ReadonlySet<string>,
  knownContexts: ReadonlySet<string>,
) {
  return db
    .transaction()
    .setIsolationLevel('repeatable read')
    .execute(async (tx) => {
      await sql`set transaction read only`.execute(tx);
      await sql`set local statement_timeout='5s'`.execute(tx);
      await sql`set local transaction_timeout='6s'`.execute(tx);
      const world = await tx
        .selectFrom('worlds')
        .select([
          'generationVersion',
          'generationStatus',
          'widthCells',
          'heightCells',
          'chunkSize',
          'seed',
          'terrainModel',
        ])
        .where('id', '=', worldId)
        .executeTakeFirstOrThrow();
      if (world.generationStatus !== 'ready') throw new HttpError(409, 'WORLD_NOT_READY', 'Terrain indisponible.');
      const revision = await navigationRevision(tx, worldId);
      const manifest = await navigationVersions(tx, worldId);
      const identity =
        world.generationVersion === 3
          ? await tx
              .selectFrom('worldGenerationCandidates')
              .select(['checksum', sql<string>`xmin::text || ':' || ctid::text`.as('version')])
              .where('worldId', '=', worldId)
              .executeTakeFirst()
          : null;
      if (
        world.generationVersion === 3 &&
        (!identity ||
          identity.checksum !== RC1_CANONICAL_CHECKSUM ||
          world.widthCells !== 512 ||
          world.heightCells !== 256)
      )
        throw new HttpError(409, 'WORLD_NOT_READY', 'Géographie RC1 incohérente.');
      const sourceId = identity
        ? rc1SourceId(RC1_CANONICAL_CHECKSUM, world.seed)
        : 'legacy:' + worldId + ':' + revision;
      // A garden opens to walkers when its work ends, which marks no navigation change.
      const worksites = await tx
        .selectFrom('buildings')
        .select('id')
        .where('worldId', '=', worldId)
        .where('buildingType', '=', 'garden')
        .where('status', '=', 'under-construction')
        .orderBy('id')
        .execute();
      const reserved = createHash('sha256')
        .update(worksites.map((b) => b.id).join())
        .digest('hex')
        .slice(0, 16);
      const contextId = `${worldId}:${revision}:${identity?.version ?? 'legacy'}:${reserved}`;
      if (knownContexts.has(contextId)) return { contextId, revision, sourceId, manifest, data: undefined };
      const occupied = await tx
        .selectFrom('worldCellOccupancies')
        .select(['cellX', 'cellY', 'buildingId', 'role', 'pendingExpansionId'])
        .where('worldId', '=', worldId)
        .where('buildingId', 'is not', null)
        .execute();
      const buildings = await tx
        .selectFrom('buildings')
        .select(['id', 'buildingType', 'status', 'visualLayout', 'quarterTurns'])
        .where('worldId', '=', worldId)
        .execute();
      const byId = new Map(buildings.map((b) => [b.id, b]));
      const state = {
        world,
        cells: occupied.map((c) => {
          const b = c.buildingId ? byId.get(c.buildingId) : null;
          return {
            ...c,
            footprint: { buildingId: c.buildingId! },
            building:
              b && c.role === 'anchor'
                ? {
                    id: b.id,
                    type: b.buildingType,
                    visualLayout: b.visualLayout,
                    quarterTurns: b.visualLayout?.quarterTurns ?? b.quarterTurns,
                  }
                : null,
          };
        }),
      } as BuildingAccessState;
      // Only one anchor per building, while every footprint remains available.
      const emitted = new Set<string>();
      for (const c of state.cells)
        if (c.building) {
          if (emitted.has(c.building.id)) c.building = null;
          else emitted.add(c.building.id);
        }
      const plans = (
        await tx.selectFrom('villageInfrastructure').select('plan').where('worldId', '=', worldId).execute()
      ).map((r) => r.plan);
      // Road cells and their accessories, as in a village (navigation T1): a
      // road shortens a trade or an expedition (decision 8), an accessory
      // blocks it. Migration 082 versions them with the rest of the ground.
      const roadCells = await tx
        .selectFrom('roadCells')
        .select(['villageId', 'cellX', 'cellY', 'surface', 'sidewalks'])
        .where('worldId', '=', worldId)
        .orderBy('cellX')
        .orderBy('cellY')
        .execute();
      if (roadCells.length) {
        const anchors = await tx
          .selectFrom('roadAnchors')
          .select(['villageId', 'vertexX', 'vertexY', 'accessory', 'quarterTurns'])
          .where('worldId', '=', worldId)
          .orderBy('vertexX')
          .orderBy('vertexY')
          .execute();
        plans.push({
          ...emptyInfrastructure(),
          roadCells: roadCells.map(({ cellX, cellY, surface, sidewalks }) => ({ cellX, cellY, surface, sidewalks })),
          equipment: roadAnchorEquipment(roadCells, anchors, world),
        });
      }
      const accesses = buildings.flatMap((b) =>
        buildingAccesses(state, b.id).map((a) => ({
          id: b.id + ':' + a.id,
          buildingId: b.id,
          path: [a.position, a.outside],
        })),
      );
      // Site reservations block new commercial routes until the terrain change commits.
      const sites = await tx
        .selectFrom('worldCellOccupancies as o')
        .innerJoin('worldFeatures as f', (j) =>
          j.onRef('f.worldId', '=', 'o.worldId').onRef('f.id', '=', 'o.featureId'),
        )
        .select(['o.cellX', 'o.cellY', 'o.featureId'])
        .where('o.worldId', '=', worldId)
        .where('f.featureTypeCode', '=', 'leveling-site')
        .execute();
      // The state of a plot, as in a village (villages/service.ts): active, or reserved by its work.
      const occupancies: NavigationData['occupancies'] = sites.map((c) => ({
          cellX: c.cellX,
          cellY: c.cellY,
          buildingId: c.featureId,
        })),
        gardens: NavigationData['gardens'] = [];
      for (const { cellX, cellY, buildingId, pendingExpansionId } of occupied) {
        const building = buildingId ? byId.get(buildingId) : undefined;
        if (building?.buildingType === 'garden' && building.status !== 'under-construction' && !pendingExpansionId)
          gardens.push({ cellX, cellY });
        else occupancies.push({ cellX, cellY, buildingId });
      }
      const vertices =
        world.terrainModel === 'vertices'
          ? await tx
              .selectFrom('worldTerrainVertices')
              .select(['vertexX', 'vertexY', 'height'])
              .where('worldId', '=', worldId)
              .orderBy('vertexX')
              .orderBy('vertexY')
              .execute()
          : undefined;
      const terraces = await tx
        .selectFrom('worldSpawnTerraces')
        .select(['cellX', 'cellY', 'height'])
        .where('worldId', '=', worldId)
        .execute();
      let artifact: string | undefined;
      let treeEdits: NavigationData['treeEdits'] = [];
      let legacy: NavigationData['legacy'];
      if (identity) {
        if (!knownSources.has(sourceId)) {
          const row = await tx
            .selectFrom('worldGenerationCandidates')
            .select(sql<string>`artifact::text`.as('artifact'))
            .where('worldId', '=', worldId)
            .executeTakeFirstOrThrow();
          artifact = row.artifact;
        }
        // Compact overlays are expanded into canonical tree positions in the CPU worker.
        const edits = await tx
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
          .execute();
        // A trunk leaves with its stump (slice 2e), before its case is cleared.
        treeEdits = edits.map((r) => {
          const grove = !r.treeIndices.length && !r.cleared;
          return {
            cellX: r.cellX ?? 0,
            cellY: r.cellY ?? 0,
            initialAmount: Number(r.initialAmount ?? 0),
            variantSeed: r.variantSeed ?? 3,
            removed: rc1AbsentTrees(r),
            grove,
            ...(grove && r.stumps?.length ? { removedTrees: r.stumps } : {}),
          };
        });
      } else
        legacy = {
          chunkSize: world.chunkSize,
          chunks: await tx
            .selectFrom('worldChunks')
            .select(['chunkX', 'chunkY', 'terrainCodes', 'elevations'])
            .where('worldId', '=', worldId)
            .execute(),
        };
      return {
        contextId,
        revision,
        sourceId,
        manifest,
        data: {
          worldId,
          contextId,
          sourceId,
          traversalConstraintsId: 'none',
          width: world.widthCells,
          height: world.heightCells,
          artifact,
          legacy,
          ...(vertices ? { vertices } : {}),
          terraces,
          treeEdits,
          occupancies,
          gardens,
          accesses,
          plans,
        } satisfies NavigationData,
      };
    });
}

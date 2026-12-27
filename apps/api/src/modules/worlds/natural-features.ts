import { sql, type Kysely, type Selectable } from 'kysely';
import type { Database } from '../../database/schema.js';
import { woodlandTreeStatesSql, type RawWoodlandTreeState } from '../deposits/woodland.js';

export interface FeatureArea {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
const DEPOSIT_COLUMNS = [
  'initialAmount',
  'remainingAmount',
  'reservedAmount',
  'revision',
  'updatedAt',
  'resourceCode',
  'cleared',
  'blocksCell',
  'cutAmount',
] as const;
type Deposit = Selectable<Database['resourceDeposits']>;
/** A feature in its cell, with its deposit when it has one. */
type FeatureLocation = { worldId: string; featureId: string; cellX: number; cellY: number } & {
  [K in (typeof DEPOSIT_COLUMNS)[number]]: Deposit[K] | null;
};
/** Restrict the economic view before projecting stock. A deposit's canonical
 * location wins over any surviving occupancy, including outside the window.
 * `withTrees` adds the touched trees of each uncleared wood case (one indexed
 * lookup per case), for the readers that expose them. */
export function naturalFeaturesQuery(
  db: Kysely<Database>,
  worldId: string,
  areas: readonly FeatureArea[],
  excludeWoodlands = false,
  featureIds?: readonly string[],
  withTrees = false,
) {
  if (!areas.length) throw Error('A natural-feature read needs an area');
  const inside = (x: string, y: string) =>
    sql<boolean>`(${sql.join(
      areas.map(
        (a) =>
          sql`(${sql.ref(x)} >= ${a.minX} and ${sql.ref(x)} < ${a.maxX} and ${sql.ref(y)} >= ${a.minY} and ${sql.ref(y)} < ${a.maxY})`,
      ),
      sql` or `,
    )})`;
  return (
    db
      .with(
        (cte) => cte('projectedDeposits').materialized(),
        (eb) =>
          eb
            .selectFrom('resourceDeposits')
            .selectAll()
            .where('worldId', '=', worldId)
            .where(inside('cellX', 'cellY'))
            .$if(featureIds !== undefined, (q) => q.where('featureId', 'in', featureIds!))
            .$if(excludeWoodlands, (q) => q.where('resourceCode', '!=', 'wood')),
      )
      // Each deposit keeps its own columns: joined back by identity, the planner may scan the whole
      // list again for every feature.
      .with('featureLocations', (eb) =>
        eb
          .selectFrom('projectedDeposits')
          .select(['worldId', 'featureId', 'cellX', 'cellY', ...DEPOSIT_COLUMNS])
          .$castTo<FeatureLocation>()
          .unionAll(
            eb
              .selectFrom('worldCellOccupancies')
              .select(['worldId', 'featureId', 'cellX', 'cellY'])
              .select(DEPOSIT_COLUMNS.map((column) => sql<null>`null`.as(column)))
              .where('worldId', '=', worldId)
              .where('featureId', 'is not', null)
              .$if(featureIds !== undefined, (q) => q.where('featureId', 'in', featureIds!))
              .where(inside('cellX', 'cellY'))
              // Reading only identifiers lets PostgreSQL prune all economic projections.
              .where(
                sql<boolean>`not exists(select 1 from resource_deposits rd where rd.world_id=world_cell_occupancies.world_id and rd.feature_id=world_cell_occupancies.feature_id)`,
              )
              .$castTo<FeatureLocation>(),
          ),
      )
      .selectFrom('featureLocations')
      // A new world's statistics may estimate a single row. Keep both identity
      // keys in a bounded lookup instead of rescanning that world's features.
      .innerJoinLateral(
        (eb) =>
          eb
            .selectFrom('worldFeatures')
            .select(['worldId', 'id', 'featureTypeCode', 'variantSeed', 'state'])
            .whereRef('worldFeatures.worldId', '=', 'featureLocations.worldId')
            .whereRef('worldFeatures.id', '=', 'featureLocations.featureId')
            .limit(1)
            .as('worldFeatures'),
        (j) => j.onTrue(),
      )
      .select([
        'worldFeatures.id',
        'worldFeatures.featureTypeCode',
        'worldFeatures.variantSeed',
        'worldFeatures.state as featureState',
        'featureLocations.cellX',
        'featureLocations.cellY',
        'featureLocations.initialAmount',
        'featureLocations.remainingAmount',
        'featureLocations.reservedAmount',
        'featureLocations.revision',
        'featureLocations.updatedAt',
        'featureLocations.resourceCode',
        'featureLocations.cleared',
        'featureLocations.blocksCell',
        'featureLocations.cutAmount',
      ])
      .$if(withTrees, (q) =>
        q.select(
          sql<RawWoodlandTreeState[] | null>`case when ${sql.ref('featureLocations.resourceCode')}='wood'
            and not ${sql.ref('featureLocations.cleared')} then ${woodlandTreeStatesSql(
              sql.ref('featureLocations.worldId'),
              sql.ref('featureLocations.featureId'),
            )} end`.as('trees'),
        ),
      )
      .where('worldFeatures.worldId', '=', worldId)
      .$if(excludeWoodlands, (q) => q.where('worldFeatures.featureTypeCode', '!=', 'woodland'))
  );
}

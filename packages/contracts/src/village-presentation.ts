import './formats.js';
import { Type, type Static, type TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { BuildingFootprintSchema, PathSourceSchema, VillageStateSchema, type VillageState } from './villages.js';
import { MarketStateSchema } from './market.js';
import type { SyncV2Change } from './sync-v2.js';

const id = Type.String({ format: 'uuid' }),
  digest = Type.String({ pattern: '^[a-f0-9]{64}$' });
/** Presentation geometry absent from every V2 stream: placement aids, the
 * village terrain window and market configuration. It is a separate,
 * versioned read refreshed on invalidation, never per economic change.
 * Whole form, for the clients that do not read it by layers
 * (`VillagePresentationLayersSchema`). */
export const VillagePresentationSchema = Type.Object(
  {
    protocol: Type.Literal(2),
    worldId: id,
    villageId: id,
    /** Content digest: equal versions carry identical presentations. */
    version: digest,
    observedAt: Type.String({ format: 'date-time' }),
    // Same presence rule as the historical village cells: buildable or occupied.
    cells: Type.Array(
      Type.Object(
        {
          cellX: Type.Integer({ minimum: 0 }),
          cellY: Type.Integer({ minimum: 0 }),
          canBuild: Type.Boolean(),
          footprint: Type.Union([BuildingFootprintSchema, Type.Null()]),
          // The cell that displays its logical building: a merged garden has one,
          // although every member keeps an anchor role in its footprint.
          displaysBuilding: Type.Boolean(),
        },
        { additionalProperties: false },
      ),
    ),
    // Always empty: the browser draws the routes (`automaticRouteDrawer`). Kept for the clients
    // whose schema requires it.
    travelRoutes: VillageStateSchema.properties.travelRoutes,
    // Which paths the client draws (slice T3c). Omitted for the historical network, which keeps
    // the digest of the presentation unchanged; `desire` only when the server asks for it.
    pathSource: Type.Optional(PathSourceSchema),
    // Terrain window around the footprints, with its features and deposits.
    // Spatial chunk subscriptions are the eventual target for this data. Its
    // own digest lets a client that already holds it receive null instead:
    // placing a building changes cells and routes, rarely this window.
    regionVersion: digest,
    region: Type.Union([VillageStateSchema.properties.region, Type.Null()]),
    market: Type.Pick(MarketStateSchema, ['unlocked', 'deliveryMs', 'commissionPercent', 'resources'], {
      additionalProperties: false,
    }),
  },
  { additionalProperties: false },
);
export type VillagePresentation = Static<typeof VillagePresentationSchema>;
/** A presentation whose omitted region was restored from the client's copy. */
export type ResolvedVillagePresentation = VillagePresentation & { region: VillageState['region'] };
export const villagePresentationIsValid = (value: unknown): value is VillagePresentation =>
  Value.Check(VillagePresentationSchema, value);

/** One layer: its content digest, and its content unless the client named that very digest. */
const layer = <T extends TSchema>(data: T) =>
  Type.Object({ version: digest, data: Type.Union([data, Type.Null()]) }, { additionalProperties: false });
/** The presentation by what makes it change, so that a cut tree does not send the cells and the
 * ground again: `ground` when the land is shaped, `resources` (trees and deposits) at every cut or
 * regrowth, `cells` when a footprint, the ground or an obstacle changes. */
export const PRESENTATION_LAYERS = ['ground', 'resources', 'cells'] as const;
export type PresentationLayerName = (typeof PRESENTATION_LAYERS)[number];
/** The layers a client holds, by version. */
export type PresentationVersions = Partial<Record<PresentationLayerName, string>>;
export const PresentationVersionsSchema = Type.Object({
  ground: Type.Optional(digest),
  resources: Type.Optional(digest),
  cells: Type.Optional(digest),
});
export const VillagePresentationLayersSchema = Type.Object(
  {
    protocol: Type.Literal(2),
    worldId: id,
    villageId: id,
    observedAt: Type.String({ format: 'date-time' }),
    ground: layer(Type.Omit(VillageStateSchema.properties.region, ['features'])),
    resources: layer(VillageStateSchema.properties.region.properties.features),
    cells: layer(VillagePresentationSchema.properties.cells),
    // A few values, always sent.
    market: VillagePresentationSchema.properties.market,
    pathSource: Type.Optional(PathSourceSchema),
  },
  { additionalProperties: false },
);
export type VillagePresentationLayers = Static<typeof VillagePresentationLayersSchema>;
export const villagePresentationLayersIsValid = (value: unknown): value is VillagePresentationLayers =>
  Value.Check(VillagePresentationLayersSchema, value);

/** What a village is shown from, whichever form it was read in. */
export type PresentedVillage = Omit<ResolvedVillagePresentation, 'version' | 'regionVersion'>;
/** A client's copy, with the version of each layer it may name in its next read. A layer the client
 * changed by itself (a footprint shown before its read) has none. */
export interface HeldPresentation {
  presentation: PresentedVillage;
  versions: PresentationVersions;
}
/** The copy after a read. A layer that did not change keeps its very object, so that nothing derived
 * from it is computed again. Null when the read omits a layer the client no longer holds in that
 * version: it must be read whole. */
export function heldPresentation(
  previous: HeldPresentation | null,
  read: VillagePresentationLayers,
): HeldPresentation | null {
  const kept = (name: PresentationLayerName) =>
    previous && previous.versions[name] === read[name].version ? previous.presentation : null;
  const ground = kept('ground')?.region ?? read.ground.data,
    resources = kept('resources')?.region.features ?? read.resources.data,
    cells = kept('cells')?.cells ?? read.cells.data;
  if (!ground || !resources || !cells) return null;
  return {
    presentation: {
      protocol: 2,
      worldId: read.worldId,
      villageId: read.villageId,
      observedAt: read.observedAt,
      cells,
      travelRoutes: previous?.presentation.travelRoutes ?? [],
      region:
        ground === previous?.presentation.region && resources === previous.presentation.region.features
          ? previous.presentation.region
          : { ...ground, features: resources },
      market: read.market,
      ...(read.pathSource ? { pathSource: read.pathSource } : {}),
    },
    versions: { ground: read.ground.version, resources: read.resources.version, cells: read.cells.version },
  };
}

/** Private-stream components whose change can alter the presentation:
 * footprints (hence the terrain window), construction state and Town Hall
 * level, pending extensions, extractions (deposit amounts),
 * roads and terrain edits. Economic counters
 * (stocks, cohorts, orders, plot yields) never require a new read.
 * Changes made by other villages are not on this stream: a reconnection or
 * resynchronization rereads the presentation as well. */
export const VILLAGE_PRESENTATION_COMPONENTS = [
  'buildings',
  'buildingExpansions',
  'extractions',
  'infrastructure',
  'installation',
] as const satisfies readonly SyncV2Change['component'][];

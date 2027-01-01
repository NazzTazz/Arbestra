import type { ColumnType, Generated, JSONColumnType } from 'kysely';
import type {
  BuildingVisualLayout,
  GardenHarvestStop,
  TravelCell,
  ExploitationRequest,
  InfrastructurePlan,
  InfrastructureQuote,
  RoadCellGauge,
  RoadCellSurface,
  RoadCellsResult,
  DemolitionResult,
  TerrainEditsResult,
  RoadAccessoriesResult,
  RoadAccessoryKind,
  TerrainBuildingExterior,
} from '@arbestra/contracts';

/** `none`: the village had emptied the corner. */
export type RoadAnchorAccessory = RoadAccessoryKind | 'none';
type Timestamp = ColumnType<Date, Date | string, Date | string>;

export interface AccountsTable {
  id: Generated<string>;
  email: string;
  passwordHash: string;
  createdAt: Generated<Timestamp>;
  /** Last release-notes version acknowledged (081); NULL until known. */
  lastSeenRelease: string | null;
}

export interface WorldsTable {
  terrainModel: Generated<'terraces' | 'vertices'>;
  id: Generated<string>;
  slug: string;
  name: string;
  topology: 'torus';
  widthCells: number;
  heightCells: number;
  chunkSize: number;
  seed: ColumnType<string, number | string, number | string>;
  generationVersion: Generated<number>;
  generationStatus: Generated<'pending' | 'generating' | 'ready' | 'failed'>;
  generatedAt: Timestamp | null;
  isOpen: Generated<boolean>;
  openedAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  createdAt: Generated<Timestamp>;
}

export interface WorldGenerationCandidatesTable {
  worldId: string;
  commandId: string;
  ownerAccountId: string;
  parameters: JSONColumnType<
    import('@arbestra/contracts').GeneratorParameters,
    import('@arbestra/contracts').GeneratorParameters
  >;
  status: Generated<'pending' | 'running' | 'ready' | 'failed'>;
  attempt: Generated<number>;
  revision: Generated<number>;
  recipeRevision: Generated<number>;
  heartbeatAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  startedAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  finishedAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  checksum: Generated<string | null>;
  error: Generated<string | null>;
  retainedAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  durationMs: Generated<number | null>;
  createdAt: ColumnType<Date, Date | string | undefined, Date | string>;
  metrics: ColumnType<
    import('@arbestra/contracts').GeneratedLandscape['metrics'] | null,
    import('@arbestra/contracts').GeneratedLandscape['metrics'] | null | undefined,
    import('@arbestra/contracts').GeneratedLandscape['metrics'] | null
  >;
  artifact: ColumnType<
    import('@arbestra/contracts').GeneratedLandscape | null,
    import('@arbestra/contracts').GeneratedLandscape | null | undefined,
    import('@arbestra/contracts').GeneratedLandscape | null
  >;
}
export interface WorldMembershipsTable {
  accountId: string;
  worldId: string;
  playerName: string;
  createdAt: Generated<Timestamp>;
}

export interface VillagesTable {
  id: Generated<string>;
  worldId: string;
  ownerAccountId: string;
  name: string;
  anchorCellX: number;
  anchorCellY: number;
  economyActivatedAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  createdAt: Generated<Timestamp>;
}

export interface BuildingsTable {
  quarterTurns: Generated<number>;
  id: Generated<string>;
  worldId: string;
  villageId: string;
  buildingType: string;
  level: number;
  targetLevel: number | null;
  status: 'under-construction' | 'completed';
  constructionStartedAt: Timestamp | null;
  constructionCompletesAt: Timestamp | null;
  completedAt: Timestamp | null;
  createdAt: Generated<Timestamp>;
  visualLayout: ColumnType<
    BuildingVisualLayout | null,
    BuildingVisualLayout | null | undefined,
    BuildingVisualLayout | null
  >;
}

export interface BuildingCommandReceiptsTable {
  worldId: string;
  villageId: string;
  commandId: string;
  commandType: 'construct' | 'upgrade' | 'expand';
  request: ColumnType<unknown, string, string>;
  buildingId: string | null;
  createdAt: Generated<Timestamp>;
}

export interface ResourceTypesTable {
  code: string;
  displayName: string;
  iconKey: string;
}

export interface BuildingTypesTable {
  code: string;
  displayName: string;
  progressionMode: 'vertical' | 'spatial' | 'fixed-footprint';
  productionMode: 'none' | 'direct' | 'buffered' | 'processing';
  instanceLimitPerVillage: number | null;
  visualKey: string;
  buildable: boolean;
}

export interface BuildingTypeLevelsTable {
  buildingTypeCode: string;
  level: number;
  constructionDurationSeconds: number;
  additionalCellsRequired: number;
  visualVariant: string;
}

export interface BuildingLevelCostsTable {
  buildingTypeCode: string;
  level: number;
  resourceCode: string;
  amount: ColumnType<string, number | string, number | string>;
}

export interface BuildingLevelProductionTable {
  buildingTypeCode: string;
  level: number;
  resourceCode: string;
  ratePerHour: ColumnType<string, number | string, number | string>;
  capacity: ColumnType<string | null, number | string | null, number | string | null>;
}

export interface VillageResourcesTable {
  worldId: string;
  villageId: string;
  resourceCode: string;
  amount: ColumnType<string, number | string, number | string>;
}

export interface VillageResourceFlowsTable {
  worldId: string;
  villageId: string;
  resourceCode: string;
  baseRatePerHour: ColumnType<string, number | string, number | string>;
  remainder: ColumnType<string, number | string, number | string>;
  productionUpdatedAt: Timestamp;
}

export interface TerrainTypesTable {
  code: number;
  slug: string;
  buildable: boolean;
}

export interface WorldChunksTable {
  worldId: string;
  chunkX: number;
  chunkY: number;
  generationVersion: number;
  terrainCodes: number[];
  elevations: number[];
  createdAt: Generated<Timestamp>;
}

export interface WorldClearingsTable {
  id: string;
  worldId: string;
  centerCellX: number;
  centerCellY: number;
  innerRadius: number;
  transitionRadius: number;
  status: 'protected' | 'claimed';
  claimedVillageId: string | null;
  createdAt: Generated<Timestamp>;
}

export interface WorldFeatureTypesTable {
  code: string;
  blocksConstruction: boolean;
}

export interface WorldFeaturesTable {
  id: string;
  worldId: string;
  featureTypeCode: string;
  state: 'available' | 'reserved' | 'depleted';
  variantSeed: number;
  createdAt: Generated<Timestamp>;
  updatedAt: Generated<Timestamp>;
}

export interface WorldCellOccupanciesTable {
  worldId: string;
  cellX: number;
  cellY: number;
  buildingId: string | null;
  featureId: string | null;
  pendingExpansionId: string | null;
  role: 'anchor' | 'extension' | 'body';
  createdAt: Generated<Timestamp>;
}

export interface BuildingExpansionsTable {
  id: Generated<string>;
  worldId: string;
  villageId: string;
  buildingId: string;
  status: 'under-construction' | 'completed';
  startedAt: Timestamp;
  completesAt: Timestamp;
  completedAt: Timestamp | null;
  createdAt: Generated<Timestamp>;
}

export interface BuildingResourceBuffersTable {
  worldId: string;
  villageId: string;
  buildingId: string;
  resourceCode: string;
  storedAmount: ColumnType<string, number | string, number | string>;
  remainder: ColumnType<string, number | string, number | string>;
  productionUpdatedAt: Timestamp;
}

export interface ScheduledTasksTable {
  id: Generated<string>;
  worldId: string;
  taskType: string;
  subjectId: string;
  payload: JSONColumnType<Record<string, unknown>, Record<string, unknown>, Record<string, unknown>>;
  dueAt: Timestamp;
  availableAt: Timestamp;
  attempts: Generated<number>;
  lastError: string | null;
  completedAt: Timestamp | null;
  createdAt: Generated<Timestamp>;
}

export interface VillagePopulationsTable {
  worldId: string;
  villageId: string;
  initializedAt: Generated<Timestamp>;
  nextArrivalAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  growthStartedAt: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface PopulationCohortsTable {
  pendingRelease: ColumnType<
    'idle' | 'resting' | null,
    'idle' | 'resting' | null | undefined,
    'idle' | 'resting' | null
  >;
  avoidWorksiteId: ColumnType<string | null, string | null | undefined, string | null>;
  id: Generated<string>;
  worldId: string;
  villageId: string;
  originVillageId: string;
  memberCount: number;
  activity: 'idle' | 'working' | 'resting';
  energy: number;
  energyProgress: number;
  energyUpdatedAt: Timestamp;
  restingSince: Timestamp | null;
  foodUsedSinceRest: number;
  harvestId: string | null;
  extractionId: string | null;
  scienceActivityId: ColumnType<string | null, string | null | undefined, string | null>;
  processingLotId: ColumnType<string | null, string | null | undefined, string | null>;
  levelingJobId: ColumnType<string | null, string | null | undefined, string | null>;
  tradeJourneyId: ColumnType<string | null, string | null | undefined, string | null>;
  cartographer: ColumnType<boolean, boolean | undefined, boolean>;
  restBuildingId: ColumnType<string | null, string | null | undefined, string | null>;
  createdAt: Generated<Timestamp>;
}

export interface StoneDepositsTable {
  worldId: string;
  featureId: string;
  cellX: number;
  cellY: number;
  initialAmount: ColumnType<string, number | string, number | string>;
  remainingAmount: ColumnType<string, number | string, number | string>;
  reservedAmount: ColumnType<string, number | string, number | string>;
  revision: ColumnType<string, number | string, number | string>;
  updatedAt: Timestamp;
}

export interface DepositExtractionsTable {
  worksiteId: ColumnType<string | null, string | null | undefined, string | null>;
  resourceCode: ColumnType<'stone' | 'wood', 'stone' | 'wood' | undefined, 'stone' | 'wood'>;
  woodDebitedAt: ColumnType<Date | null, Date | null | undefined, Date | null>;
  id: Generated<string>;
  worldId: string;
  villageId: string;
  featureId: string;
  commandId: string;
  status: 'in-progress' | 'completed';
  startedAt: Timestamp;
  completesAt: Timestamp;
  completedAt: Timestamp | null;
  workerCount: number;
  reservedAmount: ColumnType<string, number | string, number | string>;
  transportMs: ColumnType<number, number | undefined, number>;
  pathCells: ColumnType<
    Array<{ cellX: number; cellY: number }> | null,
    Array<{ cellX: number; cellY: number }> | null | undefined,
    Array<{ cellX: number; cellY: number }> | null
  >;
  /** Tree of the cell this wood lot aims at (064); null for stone and history. */
  treeIndex: ColumnType<number | null, number | null | undefined, number | null>;
}

export interface ExtractionWorksitesTable {
  poolResource: ColumnType<'wood' | 'stone' | null, 'wood' | 'stone' | null | undefined, 'wood' | 'stone' | null>;
  exploitationOrderId: ColumnType<string | null, string | null | undefined, string | null>;
  id: Generated<string>;
  worldId: string;
  villageId: string;
  commandId: string;
  requestedFeatureIds: string[];
  requestedWorkerCap: number;
  resourceCode: 'stone' | 'wood';
  mode: 'extract' | 'cut' | 'clear';
  status: ColumnType<
    'running' | 'paused' | 'stopping' | 'stopped' | 'completed',
    'running' | 'paused' | 'stopping' | 'stopped' | 'completed' | undefined,
    'running' | 'paused' | 'stopping' | 'stopped' | 'completed'
  >;
  workerCap: number;
  deliveredAmount: ColumnType<string, number | string | undefined, number | string>;
  waitReason: string | null;
  nextWakeAt: Timestamp | null;
  wakeVersion: Generated<number>;
  lastDepartureAt: Timestamp | null;
  createdAt: Generated<Timestamp>;
  updatedAt: Timestamp;
}

export interface ExtractionWorksiteTargetsTable {
  worksiteId: string;
  worldId: string;
  villageId: string;
  featureId: string;
  ordinal: number;
  status: ColumnType<
    'pending' | 'completed' | 'external' | 'abandoned',
    'pending' | 'completed' | 'external' | 'abandoned' | undefined,
    'pending' | 'completed' | 'external' | 'abandoned'
  >;
  admittedAt: Timestamp | null;
  thresholdReachedAt: Timestamp | null;
  completedAt: Timestamp | null;
  reason: string | null;
  /** Wakes spent on a search that reached its node budget (084, T2b); reset on admission. */
  budgetWakes: ColumnType<number, number | undefined, number>;
  /** Designated trees of a wood target (064); null = every tree, RC1 order. */
  treeIndices: ColumnType<number[] | null, number[] | null | undefined, number[] | null>;
  /** Trees of a wood target to clear (068); null = none. */
  clearTreeIndices: ColumnType<number[] | null, number[] | null | undefined, number[] | null>;
  /** Share of each gesture in a wood target (068), dated since 096; null on a stone target or an old finished one. */
  designations: ColumnType<
    import('@arbestra/contracts').QueueDesignation[] | null,
    string | null | undefined,
    string | null
  >;
}

export interface ExtractionWorksiteCommandsTable {
  worldId: string;
  villageId: string;
  commandId: string;
  worksiteId: string;
  action: 'pause' | 'resume' | 'stop' | 'set-cap';
  workerCap: number | null;
}

export interface BuildingHiddenSuppliesTable {
  worldId: string;
  villageId: string;
  buildingId: string;
  resourceCode: string;
  amount: ColumnType<string, number | string, number | string>;
  claimedAt: Timestamp | null;
}

export interface GardenHarvestsTable {
  exploitationOrderId: ColumnType<string | null, string | null | undefined, string | null>;
  stops: ColumnType<GardenHarvestStop[], GardenHarvestStop[] | undefined, GardenHarvestStop[]>;
  returnPathCells: ColumnType<TravelCell[] | null, TravelCell[] | null | undefined, TravelCell[] | null>;
  id: Generated<string>;
  worldId: string;
  villageId: string;
  buildingId: string;
  commandId: string;
  status: 'in-progress' | 'completed';
  startedAt: Timestamp;
  completesAt: Timestamp;
  completedAt: Timestamp | null;
  workerCount: number;
  reservedCarrots: ColumnType<string, number | string, number | string>;
  plotCellX: ColumnType<number | null, number | null | undefined, number | null>;
  plotCellY: ColumnType<number | null, number | null | undefined, number | null>;
  transportMs: ColumnType<number, number | undefined, number>;
  pathCells: ColumnType<
    Array<{ cellX: number; cellY: number }> | null,
    Array<{ cellX: number; cellY: number }> | null | undefined,
    Array<{ cellX: number; cellY: number }> | null
  >;
}

export interface GardenPlotsTable {
  worldId: string;
  villageId: string;
  buildingId: string;
  cellX: number;
  cellY: number;
  storedAmount: ColumnType<string, number | string, number | string>;
  remainder: ColumnType<string, number | string, number | string>;
  productionUpdatedAt: Timestamp;
}

export interface PopulationCommandReceiptsTable {
  worldId: string;
  villageId: string;
  commandId: string;
  commandType: 'feed' | 'rest';
  memberCount: number;
  createdAt: Generated<Timestamp>;
}

export interface VillageAccomplishmentsTable {
  worldId: string;
  villageId: string;
  code: string;
  completedAt: Timestamp;
}

export interface PlayerJourneyEventsTable {
  id: string;
  worldId: string;
  villageId: string;
  accountId: string;
  source: 'command' | 'client';
  type: string;
  occurredAt: Timestamp;
  clientAt: Timestamp | null;
  commandId: string | null;
  intentId: string | null;
  outcome: 'accepted' | 'pending' | 'rejected' | 'error' | 'interrupted' | 'observed';
  code: string | null;
  statusCode: number | null;
  subject: string | null;
  tool: string | null;
  attempts: Generated<number>;
}

export interface SessionsTable {
  id: Generated<string>;
  tokenHash: string;
  accountId: string;
  expiresAt: Timestamp;
  createdAt: Generated<Timestamp>;
}

export interface Database {
  extractionPools: {
    worldId: string;
    villageId: string;
    resourceCode: 'wood' | 'stone';
    siteCount: number;
    workerCap: number;
  };
  hudWorkforceReceipts: {
    worldId: string;
    villageId: string;
    commandId: string;
    request: JSONColumnType<Record<string, unknown>>;
    affected: number;
    carrots: number;
  };
  levelingJobs: {
    id: Generated<string>;
    worldId: string;
    villageId: string;
    featureId: string;
    commandId: string;
    request: JSONColumnType<
      import('@arbestra/contracts').LevelingCommand | import('@arbestra/contracts').TerraformCommand
    >;
    quote: JSONColumnType<import('@arbestra/contracts').LevelingQuote>;
    path: JSONColumnType<TravelCell[]>;
    workerCount: number;
    startedAt: Timestamp;
    completesAt: Timestamp;
    completedAt: Timestamp | null;
  };
  tradeOffers: {
    id: Generated<string>;
    worldId: string;
    villageId: string;
    requestedResource: string;
    requestedAmount: number;
    offeredResource: string;
    offeredAmount: number;
    maxTravelSeconds: number;
    status: 'open' | 'cancelled' | 'accepted' | 'oracle';
    createdAt: Timestamp;
    oracleAt: Timestamp;
    oracleEligible: boolean;
  };
  tradeJourneys: {
    id: Generated<string>;
    worldId: string;
    villageId: string;
    destinationVillageId: string;
    offerId: string;
    workerCount: number;
    path: JSONColumnType<import('@arbestra/contracts').TravelCell[]>;
    startedAt: Timestamp;
    arrivesAt: Timestamp;
    returnsAt: Timestamp;
  };
  tradeDeliveries: {
    id: Generated<string>;
    worldId: string;
    villageId: string;
    journeyId: string;
    resourceCode: string;
    amount: number;
    dueAt: Timestamp;
    completedAt: Timestamp | null;
    releaseWorkers: boolean;
  };
  tradeReceipts: {
    worldId: string;
    villageId: string;
    commandId: string;
    request: JSONColumnType<import('@arbestra/contracts').TradeCommand>;
  };
  expeditionSubmissions: {
    worldId: string;
    villageId: string;
    accountId: string;
    commandId: string;
    request: JSONColumnType<import('@arbestra/contracts').ExpeditionIntent>;
    receipt: JSONColumnType<import('@arbestra/contracts').ExpeditionReceipt>;
    receivedOrder: Generated<string>;
    createdAt: ColumnType<Date, Date | string | undefined, Date | string>;
    expiresAt: ColumnType<Date, Date | string | undefined, Date | string>;
    attempt: Generated<number>;
    attemptToken: Generated<string | null>;
    leaseUntil: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  };
  villageSyncChanges: {
    worldId: string;
    transactionId: ColumnType<string, string, string>;
    navigationChanged: Generated<boolean>;
  };
  harvestSubmissions: {
    worldId: string;
    villageId: string;
    commandId: string;
    accountId: string;
    request: JSONColumnType<import('@arbestra/contracts').HarvestIntent>;
    receipt: JSONColumnType<import('@arbestra/contracts').HarvestReceipt | null, string | null, string | null>;
    createdAt: Generated<Timestamp>;
  };
  harvestIntents: {
    worldId: string;
    villageId: string;
    commandId: string;
    request: JSONColumnType<import('@arbestra/contracts').HarvestIntent>;
    receipt: JSONColumnType<import('@arbestra/contracts').HarvestReceipt>;
    orderId: string | null;
    createdAt: Timestamp;
  };
  harvestIntentCancellations: {
    worldId: string;
    villageId: string;
    commandId: string;
    receipt: JSONColumnType<import('@arbestra/contracts').HarvestCancelReceipt>;
    createdAt: Generated<Timestamp>;
  };
  villageStarterInstallations: {
    worldId: string;
    villageId: string;
    accountId: string;
    commandId: string;
    request: JSONColumnType<import('@arbestra/contracts').SpawnPoseRequest>;
    kit: JSONColumnType<import('@arbestra/contracts').StarterKit>;
    remaining: JSONColumnType<string[]>;
    anchorX: number;
    anchorY: number;
    quarterTurns: number;
    referenceHeight: number;
    createdAt: Generated<Timestamp>;
  };
  starterPoseReceipts: {
    worldId: string;
    villageId: string;
    commandId: string;
    request: JSONColumnType<import('@arbestra/contracts').StarterPoseRequest>;
    buildingId: string;
  };
  worldTerrainVertices: { worldId: string; vertexX: number; vertexY: number; height: number };
  worldSpawnTerraces: { worldId: string; villageId: string; cellX: number; cellY: number; height: number };
  villageTravelNetworks: {
    worldId: string;
    villageId: string;
    fingerprint: string;
    routes: Buffer;
    computedAt: ColumnType<Date, Date | undefined, Date>;
  };
  worldRc1Resources: {
    worldId: string;
    featureId: string;
    sourceKey: string;
    treeIndices: JSONColumnType<number[]>;
    removedIndices: JSONColumnType<number[]>;
  };
  worldAtlasPresentations: { worldId: string; title: string; slogan: string };
  villageSpawnTerritories: {
    worldId: string;
    villageId: string;
    points: JSONColumnType<import('@arbestra/contracts').SpawnPoint[]>;
  };
  buildingVariantCosts: {
    buildingTypeCode: string;
    level: number;
    variant: 'stone' | 'logs' | 'beams';
    resourceCode: string;
    amount: ColumnType<string, number | string, number | string>;
    replacesResourceCode: Generated<string | null>;
  };
  processingRecipes: ProcessingRecipesTable;
  oracleMarketResources: { resourceCode: string; valueUnits: number };
  marketExchanges: {
    id: Generated<string>;
    worldId: string;
    villageId: string;
    commandId: string;
    request: JSONColumnType<Record<string, unknown>, string, string>;
    offeredResource: string;
    requestedResource: string;
    offeredAmount: ColumnType<string, number | string, number | string>;
    receivedAmount: ColumnType<string, number | string, number | string>;
    startedAt: Timestamp;
    completesAt: Timestamp;
    completedAt: Timestamp | null;
  };
  processingOrders: ProcessingOrdersTable;
  processingLots: ProcessingLotsTable;
  processingCommandReceipts: ProcessingCommandReceiptsTable;
  villageInfrastructure: { worldId: string; villageId: string; plan: JSONColumnType<InfrastructurePlan> };
  infrastructureReceipts: {
    worldId: string;
    villageId: string;
    commandId: string;
    sessionId: string;
    request: JSONColumnType<object>;
    beforePlan: JSONColumnType<InfrastructurePlan>;
    afterPlan: JSONColumnType<InfrastructurePlan>;
    quote: JSONColumnType<InfrastructureQuote>;
    undone: Generated<boolean>;
    createdAt: Generated<Timestamp>;
  };
  worldFactorySettings: { worldId: string; enabled: boolean };
  roadCells: {
    worldId: string;
    villageId: string;
    cellX: number;
    cellY: number;
    surface: RoadCellSurface;
    sidewalks: boolean;
    gauge: Generated<RoadCellGauge>;
    revision: Generated<number>;
    createdAt: ColumnType<Date, Date | string | undefined, Date | string>;
    updatedAt: ColumnType<Date, Date | string | undefined, Date | string>;
  };
  roadCellReceipts: {
    worldId: string;
    villageId: string;
    commandId: string;
    request: JSONColumnType<object>;
    result: JSONColumnType<RoadCellsResult>;
    createdAt: Timestamp;
  };
  roadAccessories: {
    worldId: string;
    villageId: string;
    quarterX: number;
    quarterY: number;
    accessoryKey: ColumnType<string, never, never>;
    accessory: RoadAccessoryKind;
    quarterTurns: number;
    revision: Generated<number>;
    createdAt: ColumnType<Date, Date | string | undefined, never>;
  };
  roadAccessoryReceipts: {
    worldId: string;
    villageId: string;
    commandId: string;
    request: JSONColumnType<object>;
    result: JSONColumnType<RoadAccessoriesResult>;
    createdAt: Timestamp;
  };
  /** Accessories of the cell corners: unread since 098, but by its way back and the conversion 076. */
  roadAnchors: {
    worldId: string;
    villageId: string;
    vertexX: number;
    vertexY: number;
    anchorKey: ColumnType<string, never, never>;
    accessory: RoadAnchorAccessory;
    quarterTurns: Generated<number>;
    revision: Generated<number>;
    createdAt: ColumnType<Date, Date | string | undefined, Date | string>;
    updatedAt: ColumnType<Date, Date | string | undefined, Date | string>;
  };
  /** Rollback trace of the legacy road conversion (076), one row per converted village. */
  roadConversionBackups: {
    worldId: string;
    villageId: string;
    plan: JSONColumnType<InfrastructurePlan>;
    createdCells: JSONColumnType<Array<{ cellX: number; cellY: number }>>;
    anchors: JSONColumnType<Array<{ vertexX: number; vertexY: number; before: RoadAnchorAccessory | null }>>;
    stoneCredit: number;
    report: JSONColumnType<object>;
    convertedAt: Generated<Timestamp>;
  };
  terrainEditReceipts: {
    worldId: string;
    villageId: string;
    commandId: string;
    request: JSONColumnType<object>;
    result: JSONColumnType<TerrainEditsResult>;
    createdAt: Timestamp;
  };
  demolitionReceipts: {
    worldId: string;
    villageId: string;
    commandId: string;
    request: JSONColumnType<object>;
    result: JSONColumnType<DemolitionResult>;
    createdAt: Timestamp;
  };
  exploitationOrders: {
    id: Generated<string>;
    worldId: string;
    villageId: string;
    commandId: string;
    request: ColumnType<ExploitationRequest, string, string>;
    workerCap: number;
    confirmedAt: Timestamp;
    deadline: Timestamp | null;
    cohortId: string | null;
    initialRemaining: number;
    gardenStatus: 'pending' | 'active' | 'completed' | 'closed';
    gardenPlan: ColumnType<
      { stops: Array<Omit<GardenHarvestStop, 'reservedCarrots'>>; returnPath: TravelCell[]; durationMs: number } | null,
      string | null,
      string | null
    >;
    nextWakeAt: Timestamp | null;
  };
  playerScience: {
    worldId: string;
    accountId: string;
    observationsSince: Timestamp | null;
    solarReport: JSONColumnType<Record<string, unknown> | null, string | null, string | null>;
    /** Neighbours no way was found to, and when (095). */
    lostSmokes: JSONColumnType<Record<string, string>, string | undefined, string>;
  };
  sciencePrograms: {
    worldId: string;
    accountId: string;
    code: string;
    discipline: 'mathematics' | 'geography' | 'astronomy';
    level: number;
    workDoneMs: ColumnType<string, string | number | undefined, string | number>;
    paused: ColumnType<boolean, boolean | undefined, boolean>;
    acquiredAt: Timestamp | null;
    createdAt: Timestamp;
    workerCap: number;
  };
  scienceContributions: {
    worldId: string;
    villageId: string;
    buildingId: string;
    accountId: string;
    programCode: string;
    workerCap: number;
    requestedAt: Timestamp;
    lastStartedAt: Timestamp | null;
  };
  scienceActivities: {
    id: Generated<string>;
    worldId: string;
    villageId: string;
    accountId: string;
    buildingId: string | null;
    programCode: string | null;
    kind: 'research' | 'training' | 'survey' | 'exploration';
    status: 'in-progress' | 'completed';
    workerCount: number;
    workMs: ColumnType<string, string | number, string | number>;
    startedAt: Timestamp;
    completesAt: Timestamp;
    completedAt: Timestamp | null;
    pathCells: ColumnType<TravelCell[], TravelCell[], TravelCell[]>;
    surveyCells: ColumnType<TravelCell[], TravelCell[], TravelCell[]>;
    /** One-way duration of a survey or exploration, fixed at its admission (083); null before. */
    transportMs: ColumnType<number | null, number | null | undefined, number | null>;
    /** Carried by the cartographer, debited at the departure (091). */
    offering: JSONColumnType<import('@arbestra/contracts').Offering | null, string | null | undefined, never>;
    /** Carrots left to eat on the way (092). */
    provisions: Generated<number>;
    /** Next instant at which the traveller tires or wakes (092). */
    stageAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    rests: JSONColumnType<Array<{ startsAt: string; endsAt: string }>, string | undefined, string>;
    /** The neighbour whose smoke is followed (095). Never sent to the player. */
    smokeVillageId: Generated<string | null>;
  };
  /** The one stop of an expedition near another village (091). */
  scienceVisits: {
    id: Generated<string>;
    worldId: string;
    /** The traveller's village. */
    villageId: string;
    accountId: string;
    activityId: string;
    hostVillageId: string | null;
    campCellX: number;
    campCellY: number;
    status: Generated<'planned' | 'arrived' | 'passed' | 'recalled'>;
    arrivesAt: Timestamp;
    leavesAt: Timestamp | null;
    /** The host's welcome (093). */
    lodgedAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    lodgedBuildingId: Generated<string | null>;
    answer: Generated<'meal' | 'dismissed' | null>;
    answeredAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    offeringGivenAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    seenAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    /** Told over the meal (094). */
    rumour: JSONColumnType<import('@arbestra/contracts').Rumour | null, string | null | undefined, string | null>;
    /** The traveller's village has taken the departure into account. */
    settledAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  };
  sciencePlaces: {
    worldId: string;
    accountId: string;
    cellX: number;
    cellY: number;
    terrainCode: number;
    elevation: number;
    observedAt: Timestamp;
    surveyed: boolean;
    sourceActivityId: string | null;
  };
  scienceVillageReports: {
    worldId: string;
    accountId: string;
    villageId: string;
    name: string;
    anchorCellX: number;
    anchorCellY: number;
    observedAt: Timestamp;
    blocks: JSONColumnType<
      Array<{
        x: number;
        y: number;
        width: number;
        depth: number;
        garden: boolean;
        underConstruction?: boolean;
        exterior?: TerrainBuildingExterior;
      }>
    >;
  };
  extractionWorksites: ExtractionWorksitesTable;
  extractionWorksiteTargets: ExtractionWorksiteTargetsTable;
  extractionWorksiteCommands: ExtractionWorksiteCommandsTable;
  woodlandDeposits: StoneDepositsTable & {
    regrowthPeriodMs: ColumnType<string, number | string | undefined, number | string>;
    regrowthUpdatedAt: Timestamp;
    cleared: ColumnType<boolean, boolean | undefined, boolean>;
    /** Wood ever cut: raised by each debit of a returned lot (062). */
    cutAmount: ColumnType<string, number | string | undefined, number | string>;
  };
  /** A tree from its first lot on (064); absent = standing, full. */
  woodlandTrees: {
    worldId: string;
    featureId: string;
    treeIndex: number;
    remainingAmount: number;
    reservedAmount: ColumnType<number, number | undefined, number>;
    felledAt: Timestamp;
    stumpRemovedAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    revision: ColumnType<string, number | string | undefined, number | string>;
    updatedAt: ColumnType<Date, Date | string | undefined, Date | string>;
    /** Latest deadline of the lots of the current crop (096); null reads as `updatedAt`. */
    workedAt: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    /** Times the tree grew back and was felled again (096). */
    generation: ColumnType<number, number | undefined, number>;
  };
  /** Queued trees whose order lost its object: one row per case, gesture, reason and command of an admission (096). */
  woodDroppedRequests: {
    id: Generated<string>;
    worldId: string;
    villageId: string;
    featureId: string;
    /** Never empty, ascending. */
    treeIndices: number[];
    gesture: import('@arbestra/contracts').WoodMode;
    reason: import('@arbestra/contracts').DropReason;
    commandId: string | null;
    droppedAt: Timestamp;
  };
  resourceDeposits: StoneDepositsTable & {
    resourceCode: 'stone' | 'wood';
    cleared: boolean;
    blocksCell: boolean;
    /** Stored cut plus the lots returned but not yet debited; 0 for stone. */
    cutAmount: string;
  };
  accounts: AccountsTable;
  worlds: WorldsTable;
  worldGenerationCandidates: WorldGenerationCandidatesTable;
  worldMemberships: WorldMembershipsTable;
  villages: VillagesTable;
  buildings: BuildingsTable;
  buildingCommandReceipts: BuildingCommandReceiptsTable;
  terrainTypes: TerrainTypesTable;
  worldChunks: WorldChunksTable;
  worldClearings: WorldClearingsTable;
  worldFeatureTypes: WorldFeatureTypesTable;
  worldFeatures: WorldFeaturesTable;
  worldCellOccupancies: WorldCellOccupanciesTable;
  buildingExpansions: BuildingExpansionsTable;
  resourceTypes: ResourceTypesTable;
  buildingTypes: BuildingTypesTable;
  buildingTypeLevels: BuildingTypeLevelsTable;
  buildingLevelCosts: BuildingLevelCostsTable;
  buildingLevelProduction: BuildingLevelProductionTable;
  villageResources: VillageResourcesTable;
  villageResourceFlows: VillageResourceFlowsTable;
  buildingResourceBuffers: BuildingResourceBuffersTable;
  scheduledTasks: ScheduledTasksTable;
  /** Passages per cell edge, owned by the ground (085). Direction 0: eastward, 1: southward, 2: south-eastward, 3: south-westward (087). */
  worldDesireEdges: {
    worldId: string;
    cellX: number;
    cellY: number;
    direction: 0 | 1 | 2 | 3;
    passages: number;
    lastPassageAt: Timestamp;
  };
  /** Missions already counted in `worldDesireEdges`, by source (085); pruned beyond the margin. */
  worldDesireMissions: {
    worldId: string;
    source: 'deposit' | 'garden' | 'science';
    missionId: string;
    startedAt: Timestamp;
  };
  /** Where counting started for a world, and the lower bound of the next window (085). */
  worldDesireState: {
    worldId: string;
    countingFrom: Timestamp;
    watermark: Timestamp;
  };
  villageEconomyCatchups: {
    worldId: string;
    villageId: string;
    generation: string;
    targetThrough: Timestamp;
    completedThrough: Timestamp | null;
    lastTransitionAt: Timestamp | null;
    transitions: ColumnType<string, number | string | undefined, number | string>;
    status: 'active' | 'complete';
    updatedAt: Generated<Timestamp>;
  };
  villagePopulations: VillagePopulationsTable;
  populationCohorts: PopulationCohortsTable;
  buildingHiddenSupplies: BuildingHiddenSuppliesTable;
  gardenHarvests: GardenHarvestsTable;
  gardenPlots: GardenPlotsTable;
  populationCommandReceipts: PopulationCommandReceiptsTable;
  villageAccomplishments: VillageAccomplishmentsTable;
  stoneDeposits: StoneDepositsTable;
  depositExtractions: DepositExtractionsTable;
  sessions: SessionsTable;
  playerJourneyEvents: PlayerJourneyEventsTable;
}

export interface ProcessingRecipesTable {
  buildingTypeCode: string;
  level: number;
  version: number;
  inputResource: string;
  inputAmount: number;
  outputResource: string;
  outputAmount: number;
  workMs: number;
  workerCap: number;
}
export interface ProcessingOrdersTable {
  id: Generated<string>;
  worldId: string;
  villageId: string;
  buildingId: string;
  status: 'running' | 'pause-requested' | 'cancel-requested' | 'paused' | 'blocked' | 'completed' | 'cancelled';
  blockedReason: 'missing-input' | 'missing-workers' | null;
  requestedLots: number;
  completedLots: Generated<number>;
  workerCount: number;
  workerIds: JSONColumnType<string[], string, string>;
  createdAt: Timestamp;
  finishedAt: Timestamp | null;
}
export interface ProcessingLotsTable {
  id: Generated<string>;
  worldId: string;
  villageId: string;
  orderId: string;
  lotNumber: number;
  recipeVersion: number;
  inputResource: string;
  inputAmount: number;
  outputResource: string;
  outputAmount: number;
  workerCount: number;
  startedAt: Timestamp;
  completesAt: Timestamp;
  completedAt: Timestamp | null;
}
export interface ProcessingCommandReceiptsTable {
  worldId: string;
  villageId: string;
  commandId: string;
  request: JSONColumnType<Record<string, unknown>, string, string>;
  orderId: Generated<string | null>;
  commandTime: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
}

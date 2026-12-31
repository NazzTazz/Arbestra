import { observationCameraReader } from '../observation';
import type { ObservationPose } from '@arbestra/contracts';
import type { SceneTransport } from './scene-transport';
import type { StarterGhost } from '../spawn-map/starter-controller';
import type { InfrastructureGesture } from './infrastructure-renderer';
import type { InfrastructureOperation, RoadAccessoryKind, SubPoint } from '@arbestra/contracts';
import type { RepresentativeInfo } from './village-workers';
import type { InhabitantCameraMode } from './inhabitant-camera';
import type { VillageArrival } from './village-arrival';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { CosmologyDebug } from './CosmologyDebug';
import { createPortal } from 'react-dom';
import { VillageSolarPreview } from './VillageSolarPreview';
import type { InitialLoadProgress } from './initial-village-load';

import type { NaturalFeature, StoneDeposit, VillageState } from '@arbestra/contracts';

import {
  BabylonVillageScene,
  type GroveTreeRow,
  type HarvestTree,
  type TerrainStatus,
  type TerrainViewMode,
} from './BabylonVillageScene';
import type { CompassReading } from './region-compass';
import type { PanEdge } from './region-pan';
import { loadingBar } from './loading-bar';
import type { ScreenAnchor } from '../ui/WorldContextMenu';
import type { AreaPreview, Cell } from './construction-selection';
import type { HarvestMode } from './halo-marker';
import type { ActiveWorldMode } from '../ui/world-mode';
import type { DemolitionTarget } from '../ui/demolition-selection';

const NO_TREES: readonly HarvestTree[] = [];
interface VillageSceneProps {
  transport?: SceneTransport | undefined;
  observationPose?: ObservationPose | null | undefined;
  onManualCamera?: (() => void) | undefined;
  onInitialLoad?: ((progress: InitialLoadProgress) => void) | undefined;
  preparing?: boolean;
  starterGhost?: StarterGhost | null;
  onStarterManual?: (() => void) | undefined;
  worldMode: ActiveWorldMode;
  populationFocus?: string | null;
  populationFilter?: string;
  noclip?: boolean;
  state: VillageState;
  serverOffsetMs: number;
  terrainRef: Ref<TerrainHandle>;
  pendingHarvestCells: Cell[];
  /** Trees a harvest gesture designated, waiting for their receipt (a validation halo each). */
  pendingHarvestTrees?: readonly HarvestTree[];
  /** Wood tool mode: halos show « Onde » to cut, « Satellites » to clear. */
  harvestWoodMode?: HarvestMode;
  /** A long press asks to switch cutting and clearing; false when it does not apply. */
  onWoodModeToggle?: (point: { x: number; y: number }) => boolean;
  highlightedSiteIds: string[];
  constructionMode?: boolean;
  showTravelPaths?: boolean;
  selectedRouteId?: string | null;
  cosmologyDebug?: boolean;
  paletteOpen?: boolean;
  devOpen?: boolean;
  constructionType?: string | null;
  constructionQuarterTurns?: number;
  constructionHouseVariant?: 'stone' | 'logs' | 'beams';
  constructionAction?: 'build' | 'upgrade' | 'extend' | null;
  onBuildingHover?: (id: string | null) => void;
  selectingArea: boolean;
  preview: AreaPreview | null;
  previewInvalid: boolean;
  onAreaGesture: (first: Cell, last: Cell, commit: boolean) => void;
  onGardenHarvest: (cell: Cell | null, newGesture?: boolean, previewOnly?: boolean, tree?: HarvestTree) => void;
  onWorldGestureCancelled?: () => void;
  onSiteSelected: (siteId: string, anchor: ScreenAnchor, inspect?: boolean) => void;
  onFeatureSelected?: (featureId: string, anchor: ScreenAnchor) => void;
  onVisitorSelected?: (visitorId: string, anchor: ScreenAnchor) => void;
  /** The visitor whose sheet is open: it comes to its tent. */
  calledVisitorId?: string | null;
  /** Smoke of a neighbour never met, in sixteenths of a turn. */
  smokeDirection?: number | null;
  /** Once per smoke: the view walked towards it and lost it. */
  onSmokeLost?: () => void;
  /** Trees of this grove changed stage with time alone, no new data received: `groveTrees` already gives them. */
  onWoodStage?: ((featureId: string) => void) | undefined;
  onCameraMoved: () => void;
  onArrivalActive?: (active: boolean) => void;
  onEyesFound?: () => void;
  onViewChanged?: (mode: TerrainViewMode) => void;
}
export interface TerrainHandle {
  terrainVertexHeight: (x: number, y: number) => number | null;
  /** Pose de la caméra, et sa pose visée (un quart du chemin par appel) : la campagne de mesures. */
  observationPose: () => ObservationPose | null;
  applyObservationPose: (pose: ObservationPose) => void;
  measureEnvironment: () => { rain: number; clock: string | null } | null;
  /** The 3 × 3 terraforming brush at its future heights; null hides it. */
  terraformBrush: (
    brush: { cell: Cell; heights: Float64Array; tone: import('./terraform-brush').BrushTone } | null,
  ) => void;
  /** Marks one swept demolition target; cleared all at once. */
  demolitionMark: (kind: DemolitionTarget, id: string) => void;
  demolitionClear: () => void;
  /** Road cell gesture preview: cells added once each, a tone, cleared at once. */
  roadCellsPreviewAdd: (cells: readonly Cell[], refused?: boolean) => void;
  roadCellsPreviewTone: (tone: 'place' | 'remove' | 'invalid') => void;
  roadCellsPreviewClear: () => void;
  roadAnchorMarkers: (
    vertices: readonly { vertexX: number; vertexY: number }[] | null,
    removing?: boolean,
    snapped?: { vertexX: number; vertexY: number } | null,
  ) => void;
  roadAnchorGhost: (
    point: { x: number; y: number } | null,
    snapped: { vertexX: number; vertexY: number } | null,
    accessory?: { kind: RoadAccessoryKind; quarterTurns: number },
  ) => void;
  roadAnchorPreviewAdd: (vertices: readonly { vertexX: number; vertexY: number }[], refused?: boolean) => void;
  roadAnchorPreviewTone: (tone: 'place' | 'remove' | 'invalid') => void;
  roadAnchorPreviewClear: () => void;
  focusCell: (cell: Cell, towards?: { x: number; y: number }, horizon?: boolean) => void;
  /** Close and low camera over a cell (the Oracle's « Inspecter »). */
  inspectCell: (cell: Cell) => void;
  /** « Inspecter » on a terraforming refusal: the camera, and three red pulses of the obstacle. */
  inspectObstacle: (cell: Cell, obstacle: 'road' | 'fixture' | 'building' | 'nature' | null) => void;
  /** A terraforming prediction on the displayed ground; returns the held chunks. */
  predictTerrain: (vertices: readonly { vertexX: number; vertexY: number; height: number }[]) => string[];
  /** The server answered the prediction holding these chunks. */
  releaseTerrain: (keys: readonly string[]) => void;
  viewCenter: () => Cell | null;
  naturalFeatures: () => NaturalFeature[];
  ready: () => boolean;
  infrastructureTool: (handler: ((gesture: InfrastructureGesture) => void) | null) => void;
  infrastructurePreview: (
    operation: InfrastructureOperation | null,
    invalid?: boolean,
    preparedPlan?: import('@arbestra/contracts').InfrastructurePlan,
    preparedSurface?: ReadonlyMap<string, import('@arbestra/contracts').RoadPixel>,
  ) => void;
  equipmentAt: (
    point: SubPoint,
    pickedId?: string,
  ) => { id: string; version: number; position: SubPoint; quarterTurns: number } | null;
  selectRepresentative: (id: string | null) => void;
  representativeInfo: (id: string) => RepresentativeInfo | null;
  projectRepresentative: (id: string) => ScreenAnchor | null;
  representativeCamera: (mode: 'pov' | 'follow' | 'village') => void;
  representativeCameraMode: () => InhabitantCameraMode;
  cancelGesture: () => void;
  resetCosmology: () => void;
  renderLab: () => import('./render-lab').RenderLab | null;
  /** Light column above the town hall for market deliveries that just credited the village. */
  marketBeacon: (deliveries?: number) => void;
  projectPopulation: (id: string) => ScreenAnchor | null;
  featuresAt: (cell: Cell) => NaturalFeature[];
  /** A grove's trees for its sheet, as drawn (state, queue). */
  groveTrees: (featureId: string) => GroveTreeRow[] | null;
  acceptDeposit: (deposit: StoneDeposit) => void;
  showVillage: () => void;
  showRegion: () => void;
  /** While set, a tap on the village or region view chooses a place. */
  pickDestination: (pick: ((cell: Cell, anchor: ScreenAnchor) => void) | null) => void;
  markDestination: (cell: Cell | null) => void;
  watchCompass: (listener: ((reading: CompassReading) => void) | null) => void;
  /** Scrolls the region view towards an edge, until told null. */
  panRegion: (towards: PanEdge | null) => void;
  projectCell: (cell: Cell) => ScreenAnchor | null;
  /** The screen point above one rendered tree of a grove, or null. */
  projectTree: (featureId: string, treeIndex: number) => ScreenAnchor | null;
  setWorldMode: (mode: ActiveWorldMode) => void;
}

export function VillageScene({
  transport,
  observationPose,
  onManualCamera,
  onInitialLoad,
  preparing = false,
  starterGhost = null,
  onStarterManual,
  worldMode,
  noclip = false,
  populationFocus = null,
  populationFilter = 'all',
  state,
  serverOffsetMs,
  terrainRef,
  pendingHarvestCells,
  pendingHarvestTrees = NO_TREES,
  harvestWoodMode = 'cut',
  onWoodModeToggle,
  highlightedSiteIds,
  constructionMode = false,
  showTravelPaths = false,
  selectedRouteId = null,
  cosmologyDebug = false,
  devOpen = false,
  paletteOpen = true,
  constructionAction = null,
  constructionType = null,
  constructionQuarterTurns = 0,
  constructionHouseVariant = 'stone',
  onBuildingHover,
  selectingArea,
  preview,
  previewInvalid,
  onAreaGesture,
  onGardenHarvest,
  onWorldGestureCancelled,
  onSiteSelected,
  onCameraMoved,
  onFeatureSelected,
  onVisitorSelected,
  calledVisitorId = null,
  smokeDirection = null,
  onSmokeLost,
  onWoodStage,
  onViewChanged,
  onArrivalActive,
  onEyesFound,
}: VillageSceneProps) {
  const [arrival, setArrival] = useState<VillageArrival | null>(null);
  const callbacks = useRef({
    onArrivalActive,
    onEyesFound,
    onWorldGestureCancelled,
    onInitialLoad,
    onSmokeLost,
    onWoodStage,
  });
  callbacks.current = {
    onArrivalActive,
    onEyesFound,
    onWorldGestureCancelled,
    onInitialLoad,
    onSmokeLost,
    onWoodStage,
  };
  const [devTarget, setDevTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setDevTarget(devOpen ? document.getElementById('dev-cosmology-slot') : null);
  }, [devOpen, cosmologyDebug]);
  const [loading, setLoading] = useState<TerrainStatus>(null);
  const [viewMode, setViewMode] = useState<TerrainViewMode>('village');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<BabylonVillageScene | null>(null);
  const getScene = useCallback(() => sceneRef.current, []);
  const selectionHandlerRef = useRef(onSiteSelected);
  const featureHandlerRef = useRef(onFeatureSelected);
  featureHandlerRef.current = onFeatureSelected;
  const visitorHandlerRef = useRef(onVisitorSelected);
  visitorHandlerRef.current = onVisitorSelected;
  const cameraHandlerRef = useRef(onCameraMoved);
  const viewHandlerRef = useRef(onViewChanged);
  const areaHandlerRef = useRef(onAreaGesture);
  const harvestHandlerRef = useRef(onGardenHarvest);
  selectionHandlerRef.current = onSiteSelected;
  cameraHandlerRef.current = onCameraMoved;
  viewHandlerRef.current = onViewChanged;
  areaHandlerRef.current = onAreaGesture;
  harvestHandlerRef.current = onGardenHarvest;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setArrival(null);
    let reported = '';
    const scene = new BabylonVillageScene(
      canvas,
      (siteId, anchor, inspect) => selectionHandlerRef.current(siteId, anchor, inspect),
      () => cameraHandlerRef.current(),
      (first, last, commit) => areaHandlerRef.current(first, last, commit),
      (featureId, anchor) => featureHandlerRef.current?.(featureId, anchor),
      (cell, newGesture, previewOnly, tree) => harvestHandlerRef.current(cell, newGesture, previewOnly, tree),
      () => callbacks.current.onWorldGestureCancelled?.(),
      setLoading,
      (mode) => {
        setViewMode(mode);
        viewHandlerRef.current?.(mode);
      },
      (value) => {
        if (!value && document.activeElement?.closest('.village-arrival')) canvas.focus();
        setArrival(value);
        callbacks.current.onArrivalActive?.(value !== null);
      },
      () => callbacks.current.onEyesFound?.(),
      (progress) => {
        loadingBar.set(progress.fraction);
        // The bar alone moved: nothing else on the page depends on it.
        const key = JSON.stringify({ ...progress, fraction: null });
        if (key === reported) return;
        reported = key;
        callbacks.current.onInitialLoad?.(progress);
      },
      transport,
    );
    sceneRef.current = scene;
    scene.setVisitorHandler((id, anchor) => visitorHandlerRef.current?.(id, anchor));
    scene.setSmokeLostHandler(() => callbacks.current.onSmokeLost?.());
    scene.onWoodStage = (featureId) => callbacks.current.onWoodStage?.(featureId);
    const stopObservation = transport?.readOnly ? () => {} : observationCameraReader(() => scene.observationPose());
    return () => {
      stopObservation();
      callbacks.current.onArrivalActive?.(false);
      scene.dispose();
      sceneRef.current = null;
    };
  }, [state.world.id, state.world.generationVersion, state.village.id, BabylonVillageScene, transport]);

  useEffect(() => {
    // React's development mount probe is disposed before the next frame. Do not
    // manufacture an entire campus for that discarded scene (or a stale snapshot).
    const frame = requestAnimationFrame(() => {
      sceneRef.current?.setPreparation(preparing);
      sceneRef.current?.update(state, highlightedSiteIds, constructionMode, showTravelPaths, selectedRouteId);
      sceneRef.current?.updateAreaSelection(selectingArea, preview, previewInvalid);
      sceneRef.current?.setStarterGhost(starterGhost, onStarterManual ?? null);
      sceneRef.current?.updateConstructionGhost(
        selectingArea ? constructionType : null,
        preview,
        previewInvalid,
        constructionQuarterTurns,
        constructionHouseVariant,
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [state, preparing, highlightedSiteIds, constructionMode, showTravelPaths, selectedRouteId, BabylonVillageScene]);

  const followed = useRef(observationPose);
  followed.current = observationPose;
  useEffect(() => {
    if (!transport?.readOnly) return;
    let frame = 0;
    const tick = () => {
      if (followed.current) sceneRef.current?.applyObservationPose(followed.current);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [transport]);

  useImperativeHandle(
    terrainRef,
    () => ({
      ready: () => Boolean(sceneRef.current),
      infrastructureTool: (handler) => sceneRef.current?.infrastructureTool(handler),
      infrastructurePreview: (op, invalid, preparedPlan, preparedSurface) =>
        sceneRef.current?.infrastructurePreview(op, invalid, preparedPlan, preparedSurface),
      equipmentAt: (p, pickedId) => sceneRef.current?.equipmentAt(p, pickedId) ?? null,
      selectRepresentative: (id) => sceneRef.current?.selectRepresentative(id),
      representativeInfo: (id) => sceneRef.current?.representativeInfo(id) ?? null,
      projectRepresentative: (id) => sceneRef.current?.projectRepresentative(id) ?? null,
      representativeCamera: (mode) => sceneRef.current?.representativeCamera(mode),
      representativeCameraMode: () => sceneRef.current?.representativeCameraMode ?? 'village',
      cancelGesture: () => sceneRef.current?.cancelGesture(),
      resetCosmology: () => {
        sceneRef.current?.setCosmologyPhase(null);
        sceneRef.current?.setCosmologyPeriod(28800);
      },
      featuresAt: (cell) => sceneRef.current?.featuresAt(cell) ?? [],
      groveTrees: (featureId) => sceneRef.current?.groveTrees(featureId) ?? null,
      renderLab: () => sceneRef.current?.renderLab() ?? null,
      marketBeacon: (deliveries) => sceneRef.current?.marketBeacon(deliveries),
      acceptDeposit: (deposit) => sceneRef.current?.acceptDeposit(deposit),
      projectPopulation: (id) => sceneRef.current?.projectPopulation(id) ?? null,
      showVillage: () => sceneRef.current?.showVillage(),
      showRegion: () => sceneRef.current?.showRegion(),
      pickDestination: (pick) => sceneRef.current?.setDestinationPick(pick),
      markDestination: (cell) => sceneRef.current?.markDestination(cell),
      watchCompass: (listener) => sceneRef.current?.watchCompass(listener),
      panRegion: (towards) => sceneRef.current?.panRegion(towards),
      projectCell: (cell) => sceneRef.current?.projectCell(cell) ?? null,
      projectTree: (featureId, treeIndex) => sceneRef.current?.projectTree(featureId, treeIndex) ?? null,
      focusCell: (cell, towards, horizon) => sceneRef.current?.focusCell(cell, towards, horizon),
      inspectCell: (cell) => sceneRef.current?.inspectCell(cell),
      inspectObstacle: (cell, obstacle) => sceneRef.current?.inspectObstacle(cell, obstacle),
      predictTerrain: (vertices) => sceneRef.current?.predictTerrain(vertices) ?? [],
      releaseTerrain: (keys) => sceneRef.current?.releaseTerrain(keys),
      viewCenter: () => sceneRef.current?.viewCenter() ?? null,
      naturalFeatures: () => sceneRef.current?.naturalFeatures() ?? [],
      terrainVertexHeight: (x, y) => sceneRef.current?.terrainVertexHeight(x, y) ?? null,
      observationPose: () => sceneRef.current?.observationPose() ?? null,
      applyObservationPose: (pose) => sceneRef.current?.applyObservationPose(pose),
      measureEnvironment: () => sceneRef.current?.measureEnvironment() ?? null,
      terraformBrush: (brush) => sceneRef.current?.terraformBrush(brush),
      demolitionMark: (kind, id) => sceneRef.current?.demolitionMark(kind, id),
      demolitionClear: () => sceneRef.current?.demolitionClear(),
      roadCellsPreviewAdd: (cells, refused) => sceneRef.current?.roadCellsPreviewAdd(cells, refused),
      roadCellsPreviewTone: (tone) => sceneRef.current?.roadCellsPreviewTone(tone),
      roadCellsPreviewClear: () => sceneRef.current?.roadCellsPreviewClear(),
      roadAnchorMarkers: (vertices, removing, snapped) =>
        sceneRef.current?.roadAnchorMarkers(vertices, removing, snapped),
      roadAnchorGhost: (point, snapped, accessory) => sceneRef.current?.roadAnchorGhost(point, snapped, accessory),
      roadAnchorPreviewAdd: (vertices, refused) => sceneRef.current?.roadAnchorPreviewAdd(vertices, refused),
      roadAnchorPreviewTone: (tone) => sceneRef.current?.roadAnchorPreviewTone(tone),
      roadAnchorPreviewClear: () => sceneRef.current?.roadAnchorPreviewClear(),
      setWorldMode: (mode) => sceneRef.current?.setWorldMode(mode),
    }),
    [],
  );
  useEffect(() => {
    sceneRef.current?.setWorldMode(worldMode);
  }, [worldMode, state.world.id, BabylonVillageScene]);
  useEffect(() => {
    sceneRef.current?.callVisitor(calledVisitorId);
  }, [calledVisitorId, state.world.id, BabylonVillageScene]);
  useEffect(() => {
    sceneRef.current?.setSmoke(smokeDirection);
  }, [smokeDirection, state.world.id, BabylonVillageScene]);
  useEffect(() => {
    sceneRef.current?.setNoclip(noclip);
  }, [noclip, state.world.id, BabylonVillageScene]);
  useEffect(() => {
    sceneRef.current?.setPopulationFocus(populationFocus, populationFilter);
  }, [populationFocus, populationFilter, state.world.id, BabylonVillageScene]);

  useEffect(() => {
    sceneRef.current?.updateHarvestPending(pendingHarvestCells, pendingHarvestTrees);
  }, [state, pendingHarvestCells, pendingHarvestTrees]);
  const woodToggleRef = useRef(onWoodModeToggle);
  woodToggleRef.current = onWoodModeToggle;
  useEffect(() => {
    sceneRef.current?.setWoodModeToggle((point) => woodToggleRef.current?.(point) ?? false);
  }, [state.world.id, state.world.generationVersion, state.village.id, BabylonVillageScene, transport]);
  useEffect(() => {
    sceneRef.current?.setHarvestWoodMode(harvestWoodMode);
  }, [harvestWoodMode, state.world.id, BabylonVillageScene]);

  useEffect(() => {
    sceneRef.current?.updateAreaSelection(selectingArea, preview, previewInvalid);
  }, [selectingArea, preview, previewInvalid]);
  useEffect(() => {
    sceneRef.current?.setStarterGhost(starterGhost, onStarterManual ?? null);
    sceneRef.current?.updateConstructionGhost(
      selectingArea ? constructionType : null,
      preview,
      previewInvalid,
      constructionQuarterTurns,
      constructionHouseVariant,
    );
  }, [
    starterGhost,
    onStarterManual,
    constructionType,
    selectingArea,
    preview,
    previewInvalid,
    constructionQuarterTurns,
    constructionHouseVariant,
  ]);
  useEffect(() => {
    sceneRef.current?.setConstructionAction(constructionAction, (id) => onBuildingHover?.(id));
  }, [constructionAction, onBuildingHover]);
  useEffect(() => {
    sceneRef.current?.setCosmologyDebug(cosmologyDebug);
  }, [cosmologyDebug, state.world.id]);
  useEffect(() => {
    sceneRef.current?.setServerOffset(serverOffsetMs);
  }, [serverOffsetMs, state.world.id, state.world.generationVersion]);

  const keyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (worldMode === 'terraform' && ['+', '-', '=', '_', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    onManualCamera?.();
    if (event.key === 'Escape' && viewMode === 'world') {
      sceneRef.current?.showRegion();
      event.preventDefault();
    }
    if (event.key === '+' || event.key === '=') {
      if (viewMode === 'world') sceneRef.current?.showRegion();
      else sceneRef.current?.showVillage();
      event.preventDefault();
    }
    if (event.key === '-' || event.key === '_') {
      if (viewMode === 'village') sceneRef.current?.showRegion();
      else sceneRef.current?.showWorld();
      event.preventDefault();
    }
    if (viewMode === 'world' && event.key.startsWith('Arrow')) {
      sceneRef.current?.rotateWorld(
        event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0,
        event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0,
      );
      event.preventDefault();
    }
    if (viewMode === 'world' && event.key === 'Enter') {
      sceneRef.current?.selectWorldCenter();
      event.preventDefault();
    }
  };

  return (
    <>
      <canvas
        ref={canvasRef}
        className="village-canvas"
        data-testid="village-canvas"
        aria-label="Vue stratégique du village"
        tabIndex={0}
        onPointerDownCapture={() => {
          if (transport?.readOnly) canvasRef.current?.focus({ preventScroll: true });
          onManualCamera?.();
        }}
        onWheelCapture={() => onManualCamera?.()}
        onKeyDown={keyDown}
        data-view-mode={viewMode}
      />
      {arrival && (
        <div
          className="village-arrival"
          role="dialog"
          aria-label={`Arrivée à ${arrival.name}`}
          onClick={(event) => {
            event.stopPropagation();
            sceneRef.current?.skipArrival(true);
          }}
          onWheel={(event) => {
            event.stopPropagation();
            sceneRef.current?.zoomDuringArrival(event.deltaY);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              sceneRef.current?.skipArrival(true);
            }
          }}
        >
          <div className="village-arrival-veil" style={{ backdropFilter: `blur(${arrival.veil * 1.15}px)` }} />
          {arrival.time === 'Nuit' && <div className="village-arrival-mist" style={{ opacity: arrival.veil * 0.12 }} />}
          <div className="village-arrival-black" style={{ opacity: arrival.black }} />
          <div className="village-arrival-title" style={{ opacity: arrival.title }}>
            <strong>{arrival.name}</strong>
            <span>({arrival.time})</span>
          </div>
          <button autoFocus type="button" onClick={() => sceneRef.current?.skipArrival(true)}>
            Passer
          </button>
        </div>
      )}
      {cosmologyDebug && devOpen && devTarget && createPortal(<CosmologyDebug scene={getScene} />, devTarget)}
      {worldMode === 'exploration' && viewMode === 'village' && !arrival && !cosmologyDebug && paletteOpen && (
        <VillageSolarPreview scene={getScene} onChoose={() => {}} />
      )}
      {loading && viewMode !== 'world' ? (
        <div className="terrain-loading" role="status">
          {loading === 'retry' ? 'Terrain : connexion interrompue' : 'Chargement du terrain…'}
          {loading === 'retry' ? <button onClick={() => sceneRef.current?.retryTerrain()}>Réessayer</button> : null}
        </div>
      ) : null}
    </>
  );
}

import { randomUUID } from '../random-uuid';
import { useEffect, useMemo, useReducer, useRef, useState, useId, type RefObject } from 'react';
import {
  ROAD_ACCESSORY_PRICES,
  ROAD_CELLS_PER_COMMAND,
  RoadAccessorySlots,
  allBuildingAccesses,
  type RoadAccessoriesRequest,
  type RoadAccessoriesResult,
  type RoadAccessoryKind,
  type RoadAccessory,
  type RoadCellSurface,
  type RoadCellsPreview,
  type RoadCellsPreviewRequest,
  type RoadCellsRequest,
  type RoadCellsResult,
  type VillageState,
} from '@arbestra/contracts';
import type { TerrainHandle } from '../scene/VillageScene';
import type { InfrastructureGesture } from '../scene/infrastructure-renderer';
import { roadCellLinks } from '../scene/road-cell-links';
import { InfrastructureThumbnail } from './InfrastructureThumbnail';
import { RoadVariantMenu } from './RoadVariantMenu';
import { subPointCell } from './demolition-selection';
import { inRoadCellCore } from './road-cell-line';
import { RoadCellGesture, skippedLabel } from './road-cell-gesture';
import { RoadAccessoryTool } from './road-accessory-tool';
import './harvest-feedback.css';
/** Road cells commands of the V2 village session; null while V2 is not ready. */
export interface RoadCellsApi {
  command: (request: RoadCellsRequest) => Promise<RoadCellsResult>;
  preview: (body: RoadCellsPreviewRequest) => Promise<RoadCellsPreview>;
}
/** Road accessories command of the V2 village session; null while V2 is not ready. */
export interface RoadAccessoriesApi {
  command: (request: RoadAccessoriesRequest) => Promise<RoadAccessoriesResult>;
}
const NO_ACCESSORY: readonly RoadAccessory[] = [];
// Removal is the Détruire tool's (Tristan, 31 October): no « Pas de route » here.
const materials = [
  ['earth', 'Terre'],
  ['stone-1', 'Petite Pierre'],
  ['stone-2', 'Grands Pavés'],
] as const;
type Surface = RoadCellSurface | 'none';
const surfaceCost = (surface: Surface) => (surface === 'stone-1' || surface === 'stone-2' ? 4 : 0);
const costLabel = (surface: Surface, sidewalks: boolean) => {
  const stone = surfaceCost(surface) + (sidewalks ? 2 : 0);
  return stone ? `◆ ${stone} / case` : 'Gratuit';
};
const accessories: ReadonlyArray<[RoadAccessoryKind, string]> = [
  ['brazier', 'Brasero'],
  ['bush-cube', 'Haie'],
  ['bush-quarter', 'Haie arrondie'],
  ['bush-round', 'Buisson rond'],
  ['planter-low', 'Bac bas'],
  ['planter-low-quarter', 'Bac bas arrondi'],
  ['planter-high', 'Bac haut'],
  ['planter-high-quarter', 'Bac haut arrondi'],
  ['bench', 'Banc'],
];
const amounts = ({ stone, wood }: { stone: number; wood: number }, sign = '') =>
  [stone && `${sign}◆ ${stone}`, wood && `${sign}▰ ${wood}`].filter(Boolean).join(' · ');
export function InfrastructureTools({
  state,
  scene,
  active,
  roadCells,
  roadAccessories,
  onWorkshop,
}: {
  state: VillageState;
  scene: RefObject<TerrainHandle | null>;
  active: boolean;
  roadCells: RoadCellsApi | null;
  roadAccessories: RoadAccessoriesApi | null;
  onWorkshop: () => void;
}) {
  const [family, setFamily] = useState('Voirie'),
    [surface, setSurface] = useState<Surface>('earth'),
    [sidewalks, setSidewalks] = useState(false),
    [accessory, setAccessory] = useState<RoadAccessoryKind>('brazier');
  const [menu, setMenu] = useState<{ code: 'earth' | 'stone-1' | 'stone-2'; anchor: HTMLButtonElement } | null>(null),
    menuId = useId();
  const latest = useRef({ state, family, menu, roadCells, roadAccessories });
  const price = useRef<HTMLSpanElement>(null);
  latest.current = { state, family, menu, roadCells, roadAccessories };
  // Road cell gesture (docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md §4.2), one per village.
  const [, render] = useReducer((n: number) => n + 1, 0);
  const road = useMemo(
    () =>
      new RoadCellGesture({
        world: { widthCells: state.world.widthCells, heightCells: state.world.heightCells },
        uuid: randomUUID,
        preview: (body) => {
          const api = latest.current.roadCells;
          return api ? api.preview(body) : Promise.reject(Error('Synchronisation indisponible.'));
        },
        command: (request) => {
          const api = latest.current.roadCells;
          return api ? api.command(request) : Promise.reject(Error('Synchronisation indisponible.'));
        },
        added: (cells) => scene.current?.roadCellsPreviewAdd(cells),
        refused: (cells) => scene.current?.roadCellsPreviewAdd(cells, true),
        cleared: () => scene.current?.roadCellsPreviewClear(),
        tone: (tone) => scene.current?.roadCellsPreviewTone(tone),
        changed: render,
      }),
    [state.world.id, state.world.widthCells, state.world.heightCells, state.village.id, scene],
  );
  useEffect(() => {
    // Strict mode remounts effects: the same controller is resumed.
    road.resume();
    return () => {
      road.dispose();
      scene.current?.roadCellsPreviewClear();
    };
  }, [road, scene]);
  useEffect(() => {
    road.setMode(surface === 'none' ? { action: 'remove' } : { action: 'place', style: { surface, sidewalks } });
  }, [road, surface, sidewalks]);
  // Accessories beside the roads (§5), one tool per village.
  const world = useMemo(
    () => ({ widthCells: state.world.widthCells, heightCells: state.world.heightCells }),
    [state.world.widthCells, state.world.heightCells],
  );
  const furnishing = useMemo(
    () =>
      new RoadAccessoryTool({
        world,
        uuid: randomUUID,
        command: (request) => {
          const api = latest.current.roadAccessories;
          return api ? api.command(request) : Promise.reject(Error('Synchronisation indisponible.'));
        },
        shown: (items) => scene.current?.roadAccessoriesDraft(items),
        markers: (places) => scene.current?.roadAccessoryMarkers(places),
        ghost: (ghost) => scene.current?.roadAccessoryGhost(ghost),
        changed: render,
      }),
    [state.world.id, world, state.village.id, scene],
  );
  useEffect(() => () => furnishing.dispose(), [furnishing]);
  const standing = state.roadAccessories ?? NO_ACCESSORY;
  useEffect(() => furnishing.setVillage(standing), [furnishing, standing]);
  // The places are worked out while the tool is in hand only.
  const furnishable = active && family === 'Accessoires' && !!roadAccessories;
  const slots = useMemo(
    () =>
      furnishable
        ? new RoadAccessorySlots(state.roadCells ?? [], world, allBuildingAccesses(state), roadCellLinks(state).masks)
        : null,
    [furnishable, state.roadCells, state.travelRoutes, state.cells, world],
  );
  useEffect(() => furnishing.setSlots(slots), [furnishing, slots]);
  const roadQuote = family === 'Voirie' && road.quoteCurrent ? road.quote : null;
  const accessoryQuote = family === 'Accessoires' ? furnishing.quote : null;
  useEffect(() => {
    if (!active) return;
    // Move the label directly: pointer motion must not schedule extra React renders.
    const move = (e: PointerEvent) => {
      const node = price.current;
      if (!node) return;
      const canvas = e.target instanceof Element && e.target.closest('.village-canvas');
      node.style.visibility = canvas ? 'visible' : 'hidden';
      if (canvas) {
        node.style.left = e.clientX + 'px';
        node.style.top = e.clientY - 38 + 'px';
      }
    };
    // Canvas gestures stop propagation: observe the pointer before canvas capture.
    window.addEventListener('pointermove', move, { capture: true });
    return () => window.removeEventListener('pointermove', move, { capture: true });
  }, [active]);
  const handler = useRef<(e: InfrastructureGesture) => void>(() => {});
  handler.current = (e) => {
    const c = latest.current;
    if (e.kind === 'cancel') {
      setMenu(null);
      if (c.family === 'Voirie') road.cancel();
      else furnishing.cancel();
      return;
    }
    if (e.kind === 'right') {
      // Right click drops the gesture in progress; the pointer is released too.
      scene.current?.cancelGesture();
      if (c.family === 'Voirie') road.cancel();
      else furnishing.right(e.point, e.equipmentId);
      return;
    }
    const shape = { widthCells: c.state.world.widthCells, heightCells: c.state.world.heightCells };
    if (c.family === 'Voirie') {
      const cell = e.point && subPointCell(e.point, shape);
      if (!cell) return;
      if (e.kind === 'down') road.down(cell);
      // A drag designates a cell from its core only: at about 45° it lays the diagonal cells alone.
      else if (e.kind === 'hover') {
        if (inRoadCellCore(e.point!)) road.move(cell);
      } else if (e.kind === 'up') road.up(inRoadCellCore(e.point!) ? cell : null);
      return;
    }
    if (e.kind === 'down') furnishing.down(e.point);
    else if (e.kind === 'up') furnishing.up(e.point);
    else furnishing.move(e.point);
  };
  useEffect(() => {
    if (!active) {
      handler.current({ kind: 'cancel', point: null });
      scene.current?.infrastructureTool(null);
      return;
    }
    let frame = 0,
      stopped = false;
    const register = () => {
      if (stopped) return;
      if (scene.current?.ready()) scene.current.infrastructureTool((e) => handler.current(e));
      else frame = requestAnimationFrame(register);
    };
    register();
    const context = (e: MouseEvent) => {
      if (active && e.target instanceof Element && e.target.closest('.village-canvas')) e.preventDefault();
    };
    const key = (e: KeyboardEvent) => {
      if (
        !active ||
        (e.target instanceof Element && e.target.closest('input,select,textarea,[contenteditable="true"]'))
      )
        return;
      if (
        e.key.toLowerCase() === 'r' &&
        latest.current.family === 'Accessoires' &&
        furnishing.turns &&
        !e.repeat &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        furnishing.turn();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && furnishing.remove()) {
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        e.preventDefault();
        if (latest.current.menu) {
          latest.current.menu.anchor.focus();
          setMenu(null);
          return;
        }
        scene.current?.cancelGesture();
        handler.current({ kind: 'cancel', point: null });
      }
    };
    window.addEventListener('contextmenu', context);
    window.addEventListener('keydown', key, true);
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      scene.current?.infrastructureTool(null);
      window.removeEventListener('contextmenu', context);
      window.removeEventListener('keydown', key, true);
    };
  }, [active, scene, furnishing, state.world.id, state.village.id]);
  function chooseFamily(value: string) {
    handler.current({ kind: 'cancel', point: null });
    setFamily(value);
  }
  const chooseStyle = (next: Surface, nextSidewalks: boolean) => {
    setSurface(next);
    setSidewalks(nextSidewalks);
  };
  const roadStatus = road.drawing
    ? `${road.cells.size} ${road.cells.size > 1 ? 'cases' : 'case'}${
        road.limited ? ` · ${ROAD_CELLS_PER_COMMAND} au plus par geste` : ''
      }${
        roadQuote && !roadQuote.valid
          ? ` · ${roadQuote.message ?? 'Pose impossible.'}`
          : roadQuote?.skipped.length
            ? ` · ${skippedLabel(roadQuote.skipped)}`
            : ''
      }`
    : road.busy
      ? 'Commande en cours…'
      : road.error
        ? road.error
        : !roadCells
          ? 'Synchronisation en cours…'
          : (road.notice ??
            (surface === 'none'
              ? 'Glissez sur les cases à retirer · sans remboursement'
              : 'Glissez de case en case, droit ou en biais · clic droit ou Échap : annuler le geste'));
  const turning = furnishing.turns ? ' · R : tourner' : '';
  const accessoryStatus = furnishing.carrying
    ? `Déplacement gratuit · cliquez pour poser${turning} · Suppr : retirer, sans remboursement · clic droit : remettre`
    : (furnishing.error ??
      (!roadAccessories
        ? 'Synchronisation en cours…'
        : (furnishing.notice ?? `Glissez le long d’une route${turning} · clic droit sur un accessoire : le déplacer`)));
  return (
    <>
      <nav className="construction-categories" aria-label="Familles d’infrastructures">
        {['Voirie', 'Accessoires'].map((f) => (
          <button key={f} aria-pressed={family === f} onClick={() => chooseFamily(f)}>
            {f}
          </button>
        ))}
      </nav>
      <section className="construction-showroom infrastructure-showroom" aria-label={`Infrastructure · ${family}`}>
        {family === 'Voirie'
          ? materials.map(([code, name]) => (
              <button
                type="button"
                className="showroom-model"
                key={code}
                aria-pressed={code === 'earth' ? surface === 'earth' || surface === 'rubble' : surface === code}
                aria-expanded={menu?.code === code}
                aria-controls={menu?.code === code ? menuId : undefined}
                onClick={(e) => {
                  const anchor = e.currentTarget;
                  setMenu((current) => (current?.code === code ? null : { code, anchor }));
                }}
              >
                <strong>{name}</strong>
                <InfrastructureThumbnail code={code === 'earth' && surface === 'rubble' ? 'rubble' : code} />
                <span className="resource-costs">
                  {(code === 'earth' ? surface === 'earth' || surface === 'rubble' : surface === code)
                    ? costLabel(surface, sidewalks) + (sidewalks ? ' · trottoirs' : '')
                    : costLabel(code, false)}
                </span>
              </button>
            ))
          : // Accessories are removed with the Détruire tool (Tristan, 31 October).
            accessories.map(([kind, name]) => (
              <button
                type="button"
                className="showroom-model"
                key={kind}
                aria-pressed={accessory === kind}
                onClick={() => {
                  setAccessory(kind);
                  furnishing.choose(kind);
                }}
              >
                <strong>{name}</strong>
                <InfrastructureThumbnail code={kind} />
                <span className="resource-costs">{amounts(ROAD_ACCESSORY_PRICES[kind])}</span>
              </button>
            ))}
        {import.meta.env.DEV && state.factoryEnabled && (
          <button className="showroom-model workshop-launcher" onClick={onWorkshop}>
            <strong>Créer un bâtiment</strong>
            <InfrastructureThumbnail code="workshop" />
            <span className="resource-costs">Atelier Infrastructure</span>
          </button>
        )}
      </section>
      {active && menu && (
        <RoadVariantMenu
          anchor={menu.anchor}
          id={menuId}
          label={
            menu.code === 'earth'
              ? 'Textures de terre'
              : menu.code === 'stone-1'
                ? 'Variantes Petite Pierre'
                : 'Variantes Grands Pavés'
          }
          onClose={() => setMenu(null)}
        >
          {(menu.code === 'earth' ? (['earth', 'rubble'] as const) : [menu.code]).flatMap((code) =>
            [false, true].map((withSidewalks) => (
              <button
                type="button"
                key={code + ':' + withSidewalks}
                aria-pressed={surface === code && sidewalks === withSidewalks}
                onClick={() => {
                  chooseStyle(code, withSidewalks);
                  menu.anchor.focus();
                  setMenu(null);
                }}
              >
                <strong>{code === 'earth' ? 'Terre battue' : code === 'rubble' ? 'Gravats' : 'Chaussée'}</strong>
                <small>
                  {withSidewalks ? 'Avec trottoirs' : 'Sans trottoir'} · {costLabel(code, withSidewalks)}
                </small>
              </button>
            )),
          )}
        </RoadVariantMenu>
      )}
      <div className="harvest-feedback infrastructure-price">
        <span
          ref={price}
          hidden={
            !active || (family === 'Voirie' ? !road.drawing || !roadQuote?.valid || !roadQuote.stone : !accessoryQuote)
          }
          className="harvest-feedback--stone"
          title="Débit prévisionnel"
        >
          {family === 'Voirie'
            ? roadQuote
              ? '−' + roadQuote.stone.toLocaleString('fr-FR')
              : ''
            : accessoryQuote
              ? amounts(accessoryQuote, '−')
              : ''}
        </span>
      </div>
      {active && family === 'Voirie' && (
        <aside className="construction-feedback infrastructure-feedback" aria-label="Action Voirie">
          <span role="status">{roadStatus}</span>
          {road.uncertain && (
            <button disabled={road.busy} onClick={() => road.retry()}>
              Vérifier la même commande
            </button>
          )}
        </aside>
      )}
      {active && family === 'Accessoires' && (
        <aside className="construction-feedback infrastructure-feedback" aria-label="Action Accessoires">
          <span role="status">{accessoryStatus}</span>
          {furnishing.turns && <button onClick={() => furnishing.turn()}>Pivoter</button>}
          {furnishing.uncertain && (
            <button disabled={furnishing.busy} onClick={() => furnishing.retry()}>
              Vérifier la même commande
            </button>
          )}
        </aside>
      )}
    </>
  );
}

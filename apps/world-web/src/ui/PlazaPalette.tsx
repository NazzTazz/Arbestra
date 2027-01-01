import { useState, type ReactNode } from 'react';
import {
  plazaSide,
  PLAZA_TINTS,
  PLAZA_ELEMENT_PRICES,
  type PlazaElementKind,
  type PlazaRecipe,
  type PlazaSurface,
  type PlazaTint,
} from '@arbestra/contracts';
import { AccessoryCosts } from './AccessoryCosts';
import { ROAD_ACCESSORY_CATALOG } from './accessory-catalog';
import { InfrastructureThumbnail } from './InfrastructureThumbnail';
import './plaza-palette.css';

/** What the left button does on the square. */
export type PlazaTool =
  | { kind: 'floor'; surface: PlazaSurface }
  | { kind: 'tint'; tint: PlazaTint }
  | { kind: 'element'; element: PlazaElementKind }
  | { kind: 'erase' };
export type PlazaMode = 'floor' | 'elements' | 'models';
export interface PlazaView {
  night: boolean;
  routes: boolean;
  anchors: boolean;
}
export const PLAZA_TINT_NAMES: Record<PlazaTint, string> = {
  natural: 'Naturel',
  light: 'Clair',
  dark: 'Sombre',
  ochre: 'Ocre',
  brick: 'Brique',
  moss: 'Mousse',
  slate: 'Ardoise',
  plum: 'Prune',
};
const MODES = [
  { id: 'floor', label: 'Sol', icon: '✎' },
  { id: 'elements', label: 'Éléments', icon: '❀' },
  { id: 'models', label: 'Modèles', icon: '▦' },
] as const;
const FLOORS = [
  ['grass', 'Herbe'],
  ['earth', 'Terre'],
  ['rubble', 'Gravats'],
  ['stone-1', 'Petite Pierre'],
  ['stone-2', 'Grands Pavés'],
] as const;
const GREEN = /^(bush|planter)/;
const FAMILIES = ['Végétation', 'Mobilier'] as const;
type Family = (typeof FAMILIES)[number];
/** The accessories of the roads under their own names, then what stands on squares only. */
const ELEMENTS: ReadonlyArray<[PlazaElementKind, string]> = [
  ...ROAD_ACCESSORY_CATALOG,
  ['well', 'Puits'],
  ['fountain', 'Fontaine'],
];
const sameTool = (a: PlazaTool, b: PlazaTool) => JSON.stringify(a) === JSON.stringify(b);

/** A patch of the meadow, cut like the samples of the other floors. */
const GrassSample = () => (
  <span className="building-thumbnail" aria-hidden="true">
    <svg className="plaza-grass" viewBox="0 0 110 50">
      <path d="M0 25 27 5 57 22 82 0 109 10 69 49Z" />
      <path className="is-blade" d="M24 20l2-6 2 6M44 29l2-6 2 6M68 24l2-6 2 6M84 12l2-6 2 6M64 40l2-6 2 6" />
    </svg>
  </span>
);

/** A square seen from above: its tinted floor, and what stands on it. */
export function PlazaPlan({
  recipe,
  swatch,
}: {
  recipe: PlazaRecipe;
  swatch: (surface: PlazaSurface, tint: PlazaTint) => string;
}) {
  const side = plazaSide(recipe.size);
  return (
    <svg className="plaza-plan" viewBox={`0 0 ${side} ${side}`} aria-hidden="true">
      {recipe.floor.map((surface, index) => (
        <rect
          key={index}
          x={index % side}
          // North, the high rows, is at the top.
          y={side - 1 - Math.floor(index / side)}
          width={1.02}
          height={1.02}
          fill={swatch(surface, recipe.tints[index]!)}
        />
      ))}
      {recipe.anchors.map(({ column, row, span, element }) => (
        <rect
          key={`${column}:${row}`}
          className={element ? (GREEN.test(element.kind) ? 'is-green' : `is-${element.kind}`) : 'is-empty'}
          x={column + 0.08}
          y={side - row - span + 0.08}
          width={span - 0.16}
          height={span - 0.16}
          rx={span * 0.2}
        />
      ))}
    </svg>
  );
}

/** The workshop of the squares, in the catalogue of the « Constructions » mode: same rail, tabs and cards. */
export function PlazaPalette({
  mode,
  tool,
  view,
  models,
  status,
  closed,
  canUndo,
  swatch,
  onMode,
  onTool,
  onView,
  onModel,
  onUndo,
}: {
  mode: PlazaMode;
  tool: PlazaTool;
  view: PlazaView;
  models: ReadonlyArray<{ name: string; recipe: PlazaRecipe }>;
  status: string;
  /** Something closes the way between two entrances. */
  closed: boolean;
  canUndo: boolean;
  swatch: (surface: PlazaSurface, tint: PlazaTint) => string;
  onMode: (mode: PlazaMode) => void;
  onTool: (tool: PlazaTool) => void;
  onView: (view: PlazaView) => void;
  onModel: (recipe: PlazaRecipe) => void;
  onUndo: () => void;
}) {
  const [family, setFamily] = useState<Family>('Végétation'),
    // The tints are shown on the surface last taken: what the brush will really give there.
    [surface, setSurface] = useState<PlazaSurface>('stone-1');
  const card = (next: PlazaTool, name: string, picture: ReactNode, detail?: ReactNode) => (
    <button
      type="button"
      className="showroom-model"
      key={name}
      aria-pressed={sameTool(tool, next)}
      onClick={() => {
        if (next.kind === 'floor') setSurface(next.surface);
        onTool(next);
      }}
    >
      <strong>{name}</strong>
      {picture}
      {detail && <span className="resource-costs">{detail}</span>}
    </button>
  );
  return (
    <>
      <nav className="world-mode-bar" aria-label="Modes de l’atelier">
        {MODES.map(({ id, label, icon }) => (
          <button key={id} type="button" aria-pressed={mode === id} onClick={() => onMode(id)}>
            <span aria-hidden="true">{icon}</span>
            <b>{label}</b>
          </button>
        ))}
      </nav>
      {mode === 'floor' && (
        <section className="command-palette construction-palette" aria-label="Teinte du sol">
          <div className="plaza-tints" role="group" aria-label="Teintes">
            {PLAZA_TINTS.map((tint) => (
              <button
                key={tint}
                type="button"
                title={PLAZA_TINT_NAMES[tint]}
                aria-label={PLAZA_TINT_NAMES[tint]}
                aria-pressed={tool.kind === 'tint' && tool.tint === tint}
                style={{ background: swatch(surface, tint) }}
                onClick={() => onTool({ kind: 'tint', tint })}
              />
            ))}
          </div>
        </section>
      )}
      {/* Always there: it carries the tabs when there are some, and closes the panel when there are none. */}
      <div className="construction-categories plaza-row">
        {mode === 'elements' && (
          <nav aria-label="Familles de l’atelier">
            {FAMILIES.map((name) => (
              <button key={name} type="button" aria-pressed={family === name} onClick={() => setFamily(name)}>
                {name}
              </button>
            ))}
          </nav>
        )}
        <span role="status" title={status} className={closed ? 'is-closed' : undefined}>
          {status}
        </span>
        {mode === 'elements' && (
          <button
            type="button"
            className="plaza-action"
            title="Suppr"
            aria-pressed={tool.kind === 'erase'}
            onClick={() => onTool({ kind: 'erase' })}
          >
            Détruire
          </button>
        )}
        <button type="button" className="plaza-action" disabled={!canUndo} title="Ctrl+Z" onClick={onUndo}>
          Annuler
        </button>
        {(
          [
            ['night', 'Nuit'],
            ['routes', 'Trajets'],
            ['anchors', 'Emplacements'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className="plaza-action"
            aria-pressed={view[key]}
            onClick={() => onView({ ...view, [key]: !view[key] })}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === 'floor' && (
        <section className="construction-showroom plaza-showroom" aria-label="Sols">
          {FLOORS.map(([code, name]) =>
            card(
              { kind: 'floor', surface: code },
              name,
              code === 'grass' ? <GrassSample /> : <InfrastructureThumbnail code={code} />,
            ),
          )}
        </section>
      )}
      {mode === 'elements' && (
        <section className="construction-showroom plaza-showroom is-wide" aria-label={family}>
          {ELEMENTS.filter(([kind]) => GREEN.test(kind) === (family === 'Végétation')).map(([kind, name]) =>
            card(
              { kind: 'element', element: kind },
              name,
              <InfrastructureThumbnail code={kind} />,
              <AccessoryCosts costs={PLAZA_ELEMENT_PRICES[kind]} />,
            ),
          )}
        </section>
      )}
      {mode === 'models' && (
        <section className="construction-showroom plaza-showroom is-wide" aria-label="Modèles de places">
          {models.map(({ name, recipe }) => (
            <button type="button" className="showroom-model" key={name} onClick={() => onModel(recipe)}>
              <strong>{name}</strong>
              <span className="building-thumbnail">
                <PlazaPlan recipe={recipe} swatch={swatch} />
              </span>
              <span className="resource-costs">
                {recipe.size} × {recipe.size}
              </span>
            </button>
          ))}
        </section>
      )}
    </>
  );
}

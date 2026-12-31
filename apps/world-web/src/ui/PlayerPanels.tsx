import {
  BUILD_REACH,
  caseWood,
  type Building,
  type BuildingTypeDefinition,
  type DepositDetails,
  type VillageState,
} from '@arbestra/contracts';
import type { GroveTreeRow } from '../scene/BabylonVillageScene';
import { woodQueueCounts } from '../scene/wood-queue';
import type { CartographerOffer } from './cartographer';
import { dayText } from './harvest-forecast';
import type { ReactNode } from 'react';

/** Each stage, for one tree and for several, in the order of the sheet. */
const TREE_STATES: Record<GroveTreeRow['state'], [one: string, many: string]> = {
  standing: ['debout', 'debout'],
  felled: ['abattu', 'abattus'],
  rotten: ['tronc pourri', 'troncs pourris'],
  stump: ['souche', 'souches'],
  sapling: ['jeune plant', 'jeunes plants'],
  shrub: ['arbuste', 'arbustes'],
  removed: ['retiré', 'retirés'],
};
/** Grove sheet rows shown before « et N autres ». */
const SHEET_TREES = 12;
/** The trees of a grove, by state: « 3 debout · 1 abattu · 2 souches ». */
export function groveTreeSummary(trees: readonly GroveTreeRow[]): string {
  return Object.entries(TREE_STATES)
    .map(([state, [one, many]]) => ({ n: trees.filter((t) => t.state === state).length, one, many }))
    .filter(({ n }) => n > 0)
    .map(({ n, one, many }) => `${n} ${n > 1 ? many : one}`)
    .join(' · ');
}
/** One tree of the grove sheet: « Arbre 2 · abattu, 300 bois · pourrit le 3 janvier · en file pour le défrichage ». */
export function groveTreeLine(tree: GroveTreeRow): string {
  const state =
    TREE_STATES[tree.state][0] +
    (tree.state === 'felled' ? `, ${tree.remaining} bois` : '') +
    (tree.rotsAt !== null ? ` · pourrit le ${dayText(tree.rotsAt)}` : '') +
    (tree.adultAt !== null ? ` · adulte le ${dayText(tree.adultAt)}` : '');
  const queued =
    tree.queued === 'clear' ? ' · en file pour le défrichage' : tree.queued === 'cut' ? ' · en file pour la coupe' : '';
  return `Arbre ${tree.slot + 1} · ${state}${queued}`;
}
/** The wood queue of a worksite: « 4 arbres à couper · 2 à défricher ». */
export function woodQueueLine(counts: { cut: number; clear: number; wholeCases: number }): string {
  return [
    counts.cut ? `${counts.cut} arbre${counts.cut > 1 ? 's' : ''} à couper` : '',
    counts.clear ? `${counts.clear} à défricher` : '',
    counts.wholeCases
      ? `${counts.wholeCases} bosquet${counts.wholeCases > 1 ? 's' : ''} entier${counts.wholeCases > 1 ? 's' : ''}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

const format = (value: number) => Math.floor(value).toLocaleString('fr-FR');
const secondsUntil = (iso: string, now: number) => Math.max(0, Math.ceil((Date.parse(iso) - now) / 1_000));

export function BuildingPanel({
  mode,
  building,
  definition,
  serverNow,
  pending,
  pendingHarvestKeys = new Set<string>(),
  readyCarrots,
  availableWorkers,
  onUpgrade,
  onPrepareGardens,
  onDiscover,
}: {
  mode: 'exploitation' | 'construction' | 'population';
  building: Building;
  definition: BuildingTypeDefinition;
  serverNow: number;
  pending: boolean;
  pendingHarvestKeys?: Set<string>;
  readyCarrots: number;
  availableWorkers: number;
  onUpgrade: () => void;
  onPrepareGardens: () => void;
  onDiscover: () => void;
}) {
  const garden = building.garden;
  const current = definition.levels.find((level) => level.level === building.level);
  const next = definition.levels.find((level) => level.level === building.level + 1);
  const upgradeCost = next?.costs.find((cost) => cost.resourceCode === 'wood')?.amount;
  const extensionCost = current?.costs.find((cost) => cost.resourceCode === 'wood')?.amount ?? 0;
  const details = (
    <div className="building-details">
      <span>{definition.displayName}</span>
      <strong>
        Niveau {building.level}
        {building.targetLevel ? ` → ${building.targetLevel}` : ''}
      </strong>
      {building.type === 'town-hall' ? (
        building.hiddenSuppliesAvailable ? (
          <>
            <p>Un vieux coffre est dissimulé dans les réserves.</p>
            {mode === 'exploitation' && (
              <button disabled={pending} type="button" onClick={onDiscover}>
                Fouiller les réserves
              </button>
            )}
          </>
        ) : (
          <p>Réserves fouillées · le coffre est vide.</p>
        )
      ) : null}
      {current?.processing && <p>{current.processing.workerCap} poste(s) de fabrication.</p>}
      {garden ? (
        <>
          <p>
            {garden.activeCellCount} parcelle{garden.activeCellCount > 1 ? 's' : ''} active
            {garden.activeCellCount > 1 ? 's' : ''}
            {garden.pendingCellCount ? ` · ${garden.pendingCellCount} en chantier` : ''}
          </p>
          {garden.harvest ? (
            <>
              <p className="construction-status">
                Récolte en cours · retour dans {secondsUntil(garden.harvest.completesAt, serverNow)} s
              </p>
              <p>
                {garden.harvest.workerCount} récolteurs · {format(garden.harvest.reservedCarrots)} carottes en transit
              </p>
            </>
          ) : (
            <p>
              Prêtes : {format(readyCarrots)} / {garden.capacity} carottes
            </p>
          )}
          <p>Production : +{garden.productionPerHour}/h</p>
          {(garden.expansions ?? (garden.expansion ? [garden.expansion] : [])).map((expansion) => (
            <p key={expansion.id} className="construction-status">
              Extension · {expansion.cells.length} parcelle(s) — {secondsUntil(expansion.completesAt, serverNow)} s
            </p>
          ))}
          {availableWorkers < 1 ? <p className="error">Aucun habitant disponible et reposé.</p> : null}
          {mode === 'exploitation' && (
            <>
              <div className="garden-plot-actions" aria-label="Parcelles du Jardin">
                {garden.plots.map((plot) => (
                  <span key={`${plot.cellX}:${plot.cellY}`}>
                    Parcelle {plot.cellX}, {plot.cellY} ·{' '}
                    {pendingHarvestKeys.has(`${plot.cellX}:${plot.cellY}`)
                      ? 'sélectionnée'
                      : plot.harvest
                        ? 'en cours'
                        : `${format(plot.storedCarrots)} carottes`}
                  </span>
                ))}
              </div>
              <button
                type="button"
                disabled={
                  pending ||
                  building.status !== 'completed' ||
                  Boolean(garden.harvest) ||
                  readyCarrots < 1 ||
                  availableWorkers < 1
                }
                onClick={onPrepareGardens}
              >
                Préparer une tournée dans le monde
              </button>
            </>
          )}
          {mode === 'construction' && (
            <button
              type="button"
              disabled={pending || building.status !== 'completed' || garden.expansion !== null}
              onClick={onUpgrade}
            >
              Étendre — {extensionCost} bois / case
            </button>
          )}
        </>
      ) : null}
      {building.status === 'under-construction' ? (
        <p className="construction-status">Chantier — {secondsUntil(building.constructionCompletesAt!, serverNow)} s</p>
      ) : null}
      {mode === 'construction' && upgradeCost !== undefined ? (
        <button type="button" disabled={pending || building.status !== 'completed'} onClick={onUpgrade}>
          Améliorer — {upgradeCost} bois
        </button>
      ) : null}
    </div>
  );
  return mode === 'exploitation' && building.type === 'town-hall' && building.level >= 2 ? (
    <details className="market-hall-details">
      <summary>Hôtel de ville et réserves</summary>
      {details}
    </details>
  ) : (
    details
  );
}

/** Sends a cartographer in one click, or says what is missing and where to find it. */
export function CartographerLine({
  offer,
  invitation,
  action = 'Envoyer un cartographe',
  options,
  pending,
  onSend,
  onCancel,
  onUniversity,
}: {
  offer: CartographerOffer;
  action?: string;
  invitation?: string;
  options: ReactNode;
  pending: boolean;
  onSend: (command: Extract<CartographerOffer, { kind: 'ready' }>['command']) => void;
  onCancel: (commandId: string) => void;
  onUniversity: () => void;
}) {
  if (offer.kind === 'ready')
    return (
      <>
        {invitation && <p>{invitation}</p>}
        {options}
        {offer.later && <p>{offer.later}</p>}
        <button type="button" disabled={pending} onClick={() => onSend(offer.command)}>
          {action}
        </button>
      </>
    );
  return (
    <>
      <p>{offer.message}</p>
      {offer.kind === 'engaged' && offer.cancel && (
        <button type="button" onClick={() => onCancel(offer.cancel!)}>
          Annuler ce départ
        </button>
      )}
      {offer.kind === 'missing' && offer.university && (
        <button type="button" onClick={onUniversity}>
          Ouvrir l’Université
        </button>
      )}
    </>
  );
}

export function DepositPanel({
  details,
  trees = null,
  unmapped = false,
  cartographer = null,
  travelOptions = null,
  serverNow,
  loading,
  pending,
  onPrepare,
  onSend = () => {},
  onCancel = () => {},
  onUniversity = () => {},
}: {
  details: DepositDetails | null;
  /** The grove's trees as drawn, with what the village's queue does with them. */
  trees?: GroveTreeRow[] | null;
  unmapped?: boolean;
  /** What a cartographer can do for a resource that is unknown or too far; null when none is needed. */
  cartographer?: CartographerOffer | null;
  /** Choices of the departure, shown when one is possible. */
  travelOptions?: ReactNode;
  /** The wood of a grove changes with time alone. */
  serverNow: number;
  loading: boolean;
  pending: boolean;
  onPrepare: (family: 'wood' | 'stone', woodMode?: 'cut' | 'clear') => void;
  onSend?: (command: Extract<CartographerOffer, { kind: 'ready' }>['command']) => void;
  onCancel?: (commandId: string) => void;
  onUniversity?: () => void;
}) {
  if (unmapped)
    return (
      <div className="building-details">
        <strong>Ressource non relevée</strong>
        {cartographer && (
          <CartographerLine
            offer={cartographer}
            options={travelOptions}
            invitation="Un cartographe peut aller la reconnaître."
            pending={pending}
            onSend={onSend}
            onCancel={onCancel}
            onUniversity={onUniversity}
          />
        )}
      </div>
    );
  if (loading && !details)
    return (
      <div className="building-details">
        <strong>Ressource naturelle</strong>
        <p>Inspection…</p>
      </div>
    );
  if (!details)
    return (
      <div className="building-details">
        <strong>Ressource naturelle</strong>
        <p>Détails indisponibles.</p>
      </div>
    );
  const wood = details.deposit.resourceCode === 'wood';
  const access = details.eligibility.inRange && !details.eligibility.protected && details.eligibility.onBoundary;
  const tooFarToClear = access && !details.deposit.cleared && details.eligibility.inBuildReach === false;
  const available = wood ? caseWood(details.deposit, serverNow).available : details.deposit.availableAmount;
  // Too far: nothing can be prepared here before the survey, so the sheet says only that.
  if (cartographer)
    return (
      <div className="building-details">
        <span>Ressource naturelle</span>
        <strong>{wood ? 'Bosquet' : 'Gisement de pierre'}</strong>
        <p>{format(available)} disponibles</p>
        <CartographerLine
          offer={cartographer}
          options={travelOptions}
          invitation="C’est trop loin. Un cartographe peut relever ce lieu, pour que vos habitants y travaillent."
          pending={pending}
          onSend={onSend}
          onCancel={onCancel}
          onUniversity={onUniversity}
        />
      </div>
    );
  return (
    <div className="building-details">
      <span>Ressource naturelle</span>
      <strong>{wood ? 'Bosquet' : 'Gisement de pierre'}</strong>
      {wood ? (
        <p>
          Bois disponible : {format(available)} · Bois coupé : {format(details.deposit.cutAmount ?? 0)}
        </p>
      ) : (
        <p>
          {format(available)} disponibles · {format(details.deposit.remainingAmount)} restantes
        </p>
      )}
      <p>Le trajet s’ajoute au temps de travail. Les paramètres de la prochaine mission restent dans la palette.</p>
      {!access && <p className="error">Ce gisement est hors de portée, protégé ou inaccessible.</p>}
      {wood ? (
        <>
          {details.deposit.cleared && <p>Bosquet défriché</p>}
          {!details.deposit.cleared && trees?.length ? (
            <div className="grove-trees">
              <p>Arbres : {groveTreeSummary(trees)}</p>
              <ul>
                {trees.slice(0, SHEET_TREES).map((tree) => (
                  <li key={tree.slot} data-queued={tree.queued ?? undefined}>
                    {groveTreeLine(tree)}
                  </li>
                ))}
              </ul>
              {trees.length > SHEET_TREES && <small>et {trees.length - SHEET_TREES} autres</small>}
            </div>
          ) : null}
          <button
            type="button"
            disabled={pending || !access || details.deposit.cleared}
            onClick={() => onPrepare('wood', 'cut')}
          >
            Préparer une coupe
          </button>
          {tooFarToClear && (
            <p>Trop loin pour défricher : il faut un de vos bâtiments à {BUILD_REACH} cases ou moins.</p>
          )}
          <button
            type="button"
            disabled={pending || !access || tooFarToClear || details.deposit.cleared}
            onClick={() => onPrepare('wood', 'clear')}
          >
            Préparer un défrichage
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={pending || !access || details.deposit.remainingAmount < 1}
          onClick={() => onPrepare('stone')}
        >
          Préparer l’extraction
        </button>
      )}
    </div>
  );
}

export function WorksitePanel({
  worksites,
  orders = [],
  serverNow = Date.now(),
  pending,
  onAction,
}: {
  worksites: VillageState['village']['worksites'];
  orders?: NonNullable<VillageState['village']['exploitationOrders']>;
  serverNow?: number;
  pending: boolean;
  onAction: (id: string, action: 'pause' | 'resume' | 'stop' | 'set-cap', cap?: number) => void;
}) {
  const waitLabels: Record<string, string> = {
    'stock-reserved': 'bois réservé ailleurs',
    access: 'accès bloqué',
    'workers-resting': 'équipe au repos',
    'route-too-long': 'trajet trop long pour une équipe reposée',
    'navigation-busy': 'calcul des trajets occupé',
    'navigation-budget': 'trajet difficile à calculer, nouvel essai dans une minute',
    waiting: 'en attente',
  };
  // Targets given up by the worksite, by reason (T2b, decision §8.8).
  const abandonLabels: Record<string, string> = {
    unreachable: 'sans chemin',
    budget: 'trajet introuvable après plusieurs essais',
  };
  const abandoned = (site: (typeof worksites)[number]) => {
    const counts = new Map<string, number>();
    for (const t of site.targets)
      if (t.status === 'abandoned' && t.reason && abandonLabels[t.reason])
        counts.set(t.reason, (counts.get(t.reason) ?? 0) + 1);
    return [...counts].map(([reason, n]) => `${n} ${abandonLabels[reason]}`).join(' · ');
  };
  return (
    <div className="worksite-panel">
      <strong>Chantiers</strong>
      {orders
        .filter((o) => o.status !== 'completed')
        .map((o) => (
          <div className="exploitation-orders" key={o.id}>
            <p>
              Geste commun · {o.mobilized}/{o.workerCap} habitants ·{' '}
              {o.status === 'waiting' ? 'en attente' : o.status === 'returning' ? 'retours engagés' : 'en activité'}
            </p>
            <small>
              {o.deadline
                ? serverNow >= Date.parse(o.deadline)
                  ? 'Fenêtre fermée · aucun nouveau départ'
                  : `Fenêtre : ${secondsUntil(o.deadline, serverNow)} s restantes`
                : 'Jusqu’à l’objectif'}{' '}
              · Jardins :{' '}
              {o.gardenStatus === 'pending'
                ? 'en attente'
                : o.gardenStatus === 'active'
                  ? 'tournée engagée'
                  : 'terminés'}
            </small>
          </div>
        ))}
      {worksites.length === 0 ? (
        <p>Aucun chantier.</p>
      ) : (
        worksites.map((site) => {
          const done = site.targets.filter((target) => target.status !== 'pending').length;
          // The common wood queue mixes cutting and clearing: it counts its trees (slice 2e).
          const queue = site.resourceCode === 'wood' ? woodQueueLine(woodQueueCounts(site)) : '';
          return (
            <div className="worksite-card" key={site.id}>
              <strong>
                {site.mode === 'extract'
                  ? 'Pierre'
                  : site.poolResource === 'wood'
                    ? 'Bois'
                    : site.mode === 'clear'
                      ? 'Défrichage'
                      : 'Coupe'}{' '}
                · {done}/{site.targets.length}
              </strong>
              {queue && <p>File : {queue}</p>}
              <p>
                {site.status === 'running'
                  ? site.waitReason
                    ? `En attente : ${waitLabels[site.waitReason] ?? site.waitReason}`
                    : 'En activité'
                  : site.status === 'paused'
                    ? site.activeExtraction
                      ? 'Pause demandée · retour en cours'
                      : 'En pause'
                    : site.status === 'stopping'
                      ? 'Arrêt demandé · retour en cours'
                      : site.status === 'completed'
                        ? 'Terminé'
                        : 'Arrêté'}
              </p>
              {abandoned(site) && <p>Abandonnés : {abandoned(site)}</p>}
              <p>
                {format(site.deliveredAmount)} {site.resourceCode === 'wood' ? 'bois' : 'pierre'} livrés
                {site.activeExtraction
                  ? ` · ${site.activeExtraction.workerCount} habitants · retour dans ${secondsUntil(site.activeExtraction.completesAt, serverNow)} s`
                  : ''}
              </p>
              {site.status === 'running' || site.status === 'paused' ? (
                <>
                  <label>
                    Plafond{' '}
                    <select
                      aria-label="Plafond du chantier"
                      disabled={pending}
                      value={site.workerCap}
                      onChange={(event) => onAction(site.id, 'set-cap', Number(event.target.value))}
                    >
                      {Array.from({ length: 10 }, (_, index) => (
                        <option key={index + 1} value={index + 1}>
                          {index + 1} habitant{index ? 's' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    disabled={pending}
                    onClick={() => onAction(site.id, site.status === 'running' ? 'pause' : 'resume')}
                  >
                    {site.status === 'running' ? 'Pause' : 'Reprendre'}
                  </button>
                  <button disabled={pending} onClick={() => onAction(site.id, 'stop')}>
                    Arrêter
                  </button>
                </>
              ) : null}
            </div>
          );
        })
      )}
    </div>
  );
}

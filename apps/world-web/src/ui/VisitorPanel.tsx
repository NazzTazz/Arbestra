import { VISITOR_MEAL_CARROTS, type VillageState, type Visitor, type VisitorCommand } from '@arbestra/contracts';
import {
  DISMISSED_TALE,
  LODGED_TALE,
  lookoutOf,
  type Lookout,
  mealTale,
  OFFERING_TALE,
  offeringText,
  waits,
} from './visitors';

const hours = (ms: number) => {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.ceil(minutes / 60)} h`;
};

/** The sheet of a visitor, and what its host may do for it. */
export function VisitorPanel({
  visitor,
  resources,
  serverNow,
  pending,
  error,
  onCommand,
  onLook,
  onClose,
}: {
  visitor: Visitor;
  resources: VillageState['village']['resources'];
  serverNow: number;
  pending: boolean;
  error: string | null;
  onCommand: (action: Exclude<VisitorCommand['action'], 'seen'>) => void;
  onLook: (lookout: Lookout) => void;
  onClose: () => void;
}) {
  const lookout = lookoutOf(visitor);
  const here = waits(visitor, serverNow),
    offering = offeringText(visitor.offering, resources),
    carrots = resources.find((resource) => resource.code === 'carrot')?.amount ?? 0;
  return (
    <div className="building-details visitor-sheet">
      <span>{here ? (visitor.lodgedBuildingId ? 'Hébergé chez vous' : 'Campe près de chez vous') : 'Reparti'}</span>
      <strong>Un voyageur</strong>
      {visitor.answer === 'meal' ? (
        <p>{mealTale(visitor.rumour)}</p>
      ) : visitor.answer === 'dismissed' ? (
        <p>{DISMISSED_TALE}</p>
      ) : visitor.lodgedAt ? (
        <p>{LODGED_TALE}</p>
      ) : (
        <p>Un voyageur a posé son sac près de chez vous. Il a l’air d’avoir des choses à raconter.</p>
      )}
      {visitor.offeringReceived ? (
        <p>
          {OFFERING_TALE} <em>(+ {offering})</em>
        </p>
      ) : (
        here && offering && <p>Son sac contient {offering}, pour qui l’accueillera.</p>
      )}
      {here && (
        <>
          <p>Il repart dans {hours(Date.parse(visitor.leavesAt) - serverNow)}.</p>
          {!visitor.lodgedAt && (
            <button type="button" disabled={pending} onClick={() => onCommand('lodge')}>
              L’héberger
              <small>Il reste, et repartira reposé.</small>
            </button>
          )}
          <button type="button" disabled={pending || carrots < VISITOR_MEAL_CARROTS} onClick={() => onCommand('meal')}>
            Offrir un repas · {VISITOR_MEAL_CARROTS} carottes
            <small>Il raconte sa route, puis s’en va.</small>
          </button>
          <button type="button" disabled={pending} onClick={() => onCommand('dismiss')}>
            Le laisser repartir
            {offering && !visitor.offeringReceived && <small>Il remporte son sac.</small>}
          </button>
        </>
      )}
      {lookout && (
        <button type="button" onClick={() => onLook(lookout)}>
          Regarder par là
        </button>
      )}
      {error && <p className="error">{error}</p>}
      <button type="button" className="visitor-close" aria-label="Fermer" onClick={onClose}>
        ×
      </button>
    </div>
  );
}

/** Stays on screen as long as somebody waits for an answer. */
export function VisitorBadge({
  visitors,
  serverNow,
  onOpen,
}: {
  visitors: readonly Visitor[];
  serverNow: number;
  onOpen: (visitor: Visitor) => void;
}) {
  const waiting = visitors.filter((visitor) => waits(visitor, serverNow));
  if (!waiting.length) return null;
  return (
    <div className="visitor-badges" role="region" aria-label="Visiteurs">
      {waiting.map((visitor) => (
        <button type="button" key={visitor.id} onClick={() => onOpen(visitor)}>
          <span aria-hidden="true">⛺</span>
          {visitor.lodgedBuildingId ? 'Un voyageur loge chez vous' : 'Un voyageur campe près de chez vous'}
        </button>
      ))}
    </div>
  );
}

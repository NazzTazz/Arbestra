import type { ReactNode } from 'react';
import type { CartographerOffer } from './cartographer';
import { CartographerLine } from './PlayerPanels';
import { SMOKE_TALE } from './visitors';

/** Smoke on the horizon, and what its player may do about it. */
export function SmokePanel({
  offer,
  options,
  pending,
  onSend,
  onLook,
  onUniversity,
  onClose,
}: {
  offer: CartographerOffer;
  options: ReactNode;
  pending: boolean;
  onSend: (command: Extract<CartographerOffer, { kind: 'ready' }>['command']) => void;
  onLook: () => void;
  onUniversity: () => void;
  onClose: () => void;
}) {
  return (
    <div className="building-details visitor-sheet">
      <span>À l’horizon</span>
      <strong>De la fumée</strong>
      <p>{SMOKE_TALE}</p>
      <button type="button" onClick={onLook}>
        Regarder par là
      </button>
      <CartographerLine
        offer={offer}
        invitation="Un cartographe peut aller voir. Personne ne sait si c’est loin."
        action="Suivre la fumée"
        options={options}
        pending={pending}
        onSend={onSend}
        onUniversity={onUniversity}
      />
      <button type="button" className="visitor-close" aria-label="Fermer" onClick={onClose}>
        ×
      </button>
    </div>
  );
}

/** Shown until its sheet has been opened once; the Grimoire keeps the way to it. */
export function SmokeBadge({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="visitor-badges smoke-badge" role="region" aria-label="Horizon">
      <button type="button" onClick={onOpen}>
        Il y a de la fumée au loin
      </button>
    </div>
  );
}

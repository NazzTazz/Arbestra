import { useEffect, useRef } from 'react';
import type { PanEdge } from '../scene/region-pan';

const EDGES: ReadonlyArray<{ edge: PanEdge; label: string; path: string }> = [
  { edge: 'up', label: 'Défiler vers le haut', path: 'M4 15L20 6L36 15' },
  { edge: 'down', label: 'Défiler vers le bas', path: 'M4 6L20 15L36 6' },
  { edge: 'left', label: 'Défiler vers la gauche', path: 'M15 4L6 20L15 36' },
  { edge: 'right', label: 'Défiler vers la droite', path: 'M6 4L15 20L6 36' },
];

export const Chevron = ({ edge }: { edge: PanEdge }) => (
  <svg viewBox={edge === 'up' || edge === 'down' ? '0 0 40 21' : '0 0 21 40'} aria-hidden="true">
    <path d={EDGES.find((each) => each.edge === edge)!.path} />
  </svg>
);

/** A mouse on its way to a button crosses the chevron without moving the map. */
const HOVER_DELAY_MS = 200;

/** Four chevrons on the edges of the region view: hovered by the mouse, held by a finger or a key, the map scrolls. */
export function RegionEdges({ onPan }: { onPan: (edge: PanEdge | null) => void }) {
  const timer = useRef(0),
    latest = useRef(onPan);
  latest.current = onPan;
  const stop = () => {
    window.clearTimeout(timer.current);
    latest.current(null);
  };
  const start = (edge: PanEdge) => {
    window.clearTimeout(timer.current);
    latest.current(edge);
  };
  // Leaving the view or the window takes the chevron away without a pointerleave.
  useEffect(() => {
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('blur', stop);
      stop();
    };
  }, []);
  return (
    <>
      {EDGES.map(({ edge, label }) => (
        <button
          key={edge}
          type="button"
          className={`region-edge is-${edge}`}
          aria-label={label}
          onPointerEnter={(event) => {
            if (event.pointerType !== 'mouse' || event.buttons) return;
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => latest.current(edge), HOVER_DELAY_MS);
          }}
          onPointerDown={(event) => event.button === 0 && start(edge)}
          onPointerUp={(event) => event.pointerType !== 'mouse' && stop()}
          onPointerCancel={stop}
          onPointerLeave={stop}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            if (!event.repeat) start(edge);
          }}
          onKeyUp={stop}
          onBlur={stop}
          onContextMenu={(event) => event.preventDefault()}
        >
          <Chevron edge={edge} />
        </button>
      ))}
    </>
  );
}

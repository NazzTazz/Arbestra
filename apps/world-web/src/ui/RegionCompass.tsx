import { useEffect, useRef } from 'react';
import type { CompassReading } from '../scene/region-compass';

/** Two rings, one turning world: no name until the university knows its shape (#154). */
export function RegionCompass({
  named,
  watch,
}: {
  named: boolean;
  watch: (listener: ((reading: CompassReading) => void) | null) => void;
}) {
  const dial = useRef<SVGGElement>(null),
    needle = useRef<SVGGElement>(null),
    place = useRef<SVGCircleElement>(null),
    latest = useRef(watch);
  latest.current = watch;
  // Written straight to the drawing: the camera moves at every frame, React has nothing to compare.
  useEffect(() => {
    let first = true;
    latest.current((reading) => {
      // It opens the right way round, and only swings when an equator is crossed.
      if (needle.current) needle.current.style.transition = first ? 'none' : '';
      first = false;
      dial.current?.setAttribute('visibility', 'visible');
      dial.current?.setAttribute('transform', `rotate(${reading.turn.toFixed(1)})`);
      needle.current?.classList.toggle('is-reversed', !reading.ahead);
      place.current?.setAttribute('cy', (27 - 51 * reading.place).toFixed(1));
    });
    return () => latest.current(null);
  }, []);
  return (
    <figure className="region-compass" data-testid="region-compass">
      <svg
        viewBox="-50 -50 100 100"
        role="img"
        aria-label={named ? 'Boussole : grand équateur et petit équateur' : 'Boussole aux deux anneaux'}
      >
        <circle r="48" className="compass-dial" />
        {/* Hidden until the first reading: it would show a wrong way. */}
        <g ref={dial} visibility="hidden">
          <path d="M-33 0H33M28 -4L33 0L28 4" className="compass-turning" />
          <g ref={needle} className="compass-needle">
            <path d="M0 -24V29" />
            <circle cy="-33" r="9" />
            <circle cy="33" r="4" />
            <circle ref={place} r="3.4" className="compass-place" />
          </g>
        </g>
      </svg>
      {named && (
        <figcaption>
          <span className="is-great">Grand équateur</span>
          <span className="is-small">Petit équateur</span>
        </figcaption>
      )}
    </figure>
  );
}

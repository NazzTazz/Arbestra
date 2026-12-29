import { useState } from 'react';
import { OFFERING_MAX_AMOUNT, PROVISIONS_MAX_AMOUNT, type VillageState } from '@arbestra/contracts';
import { fitLuggage, type Luggage } from './visitors';

/** Choices of a departure: stop at the neighbours, an offering, carrots for the way. */
export function TravelOptions({
  luggage,
  resources,
  onChange,
}: {
  luggage: Luggage;
  resources: VillageState['village']['resources'];
  onChange: (luggage: Luggage) => void;
}) {
  const [open, setOpen] = useState(false);
  const change = (next: Partial<Luggage>) => onChange(fitLuggage({ ...luggage, ...next }, resources));
  // Nothing to give from an empty stock.
  const offered = resources.filter((resource) => resource.amount >= 1);
  const carried = Object.values(luggage.gifts).reduce((sum, amount) => sum + amount, 0);
  return (
    <div className="travel-options">
      <label className="travel-stop">
        <input type="checkbox" checked={luggage.stop} onChange={(e) => change({ stop: e.target.checked })} />
        S’arrêter chez les voisins
      </label>
      {luggage.stop && <small>S’il en croise un, il campe jusqu’à 48 h et rentre d’autant plus tard.</small>}
      <button type="button" className="travel-luggage" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '▾' : '▸'} Son sac
        {luggage.stop && carried ? ` · offrande ${carried}` : ''}
        {luggage.carrots ? ` · ${luggage.carrots} carottes` : ''}
      </button>
      {open && (
        <div className="travel-fields">
          {luggage.stop && (
            <fieldset>
              <legend>
                Offrande · {carried}/{OFFERING_MAX_AMOUNT}
              </legend>
              {offered.map((resource) => (
                <label key={resource.code}>
                  {resource.displayName}
                  <input
                    type="number"
                    min="0"
                    max={OFFERING_MAX_AMOUNT}
                    step="10"
                    value={luggage.gifts[resource.code] ?? 0}
                    onChange={(e) => change({ gifts: { ...luggage.gifts, [resource.code]: Number(e.target.value) } })}
                  />
                </label>
              ))}
              <small>Pour l’hôte qui l’accueille. Sinon, il la rapporte.</small>
            </fieldset>
          )}
          <label>
            Carottes de route
            <input
              type="number"
              min="0"
              max={PROVISIONS_MAX_AMOUNT}
              value={luggage.carrots}
              onChange={(e) => change({ carrots: Number(e.target.value) })}
            />
          </label>
          <small>Il en mange quand il fatigue, avant de planter sa tente. Il rapporte le reste.</small>
        </div>
      )}
    </div>
  );
}

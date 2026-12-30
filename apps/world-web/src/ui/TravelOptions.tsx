import { OFFERING_MAX_AMOUNT, type VillageState } from '@arbestra/contracts';
import { BuildingThumbnail } from './BuildingThumbnail';
import { canOffer, type Luggage } from './visitors';

/** Two columns: nothing and carrots, then each material raw and worked. */
const GIFTS = ['carrot', 'wood', 'timber', 'stone', 'cut-stone'];

/** Choices of a departure: stop at the neighbours, and one resource to offer them, or nothing. */
export function TravelOptions({
  luggage,
  resources,
  onChange,
}: {
  luggage: Luggage;
  resources: VillageState['village']['resources'];
  onChange: (luggage: Luggage) => void;
}) {
  const chosen = resources.find((r) => r.code === luggage.gift);
  return (
    <div className="travel-options">
      <label className="travel-stop">
        <input
          type="checkbox"
          checked={luggage.stop}
          onChange={(e) => onChange({ ...luggage, stop: e.target.checked })}
        />
        Camper chez les voisins (48 h max)
      </label>
      {luggage.stop && (
        <fieldset className="travel-gifts">
          <legend>Offrande · {chosen ? `${OFFERING_MAX_AMOUNT} ${chosen.displayName.toLowerCase()}` : 'rien'}</legend>
          <button
            type="button"
            className="travel-gift"
            aria-label="Rien"
            title="Rien"
            aria-pressed={!luggage.gift}
            onClick={() => onChange({ ...luggage, gift: null })}
          >
            <svg className="travel-nothing" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M5.6 18.4 18.4 5.6" />
            </svg>
          </button>
          {GIFTS.map((code) => {
            const r = resources.find((resource) => resource.code === code);
            if (!r) return null;
            const enough = canOffer(r.code, resources);
            return (
              <button
                key={r.code}
                type="button"
                className="travel-gift"
                aria-label={r.displayName}
                title={enough ? r.displayName : `${r.displayName} : il n’y en a pas assez`}
                disabled={!enough}
                aria-pressed={luggage.gift === r.code}
                onClick={() => onChange({ ...luggage, gift: r.code })}
              >
                <BuildingThumbnail code={`resource:${r.code}`} />
              </button>
            );
          })}
        </fieldset>
      )}
    </div>
  );
}

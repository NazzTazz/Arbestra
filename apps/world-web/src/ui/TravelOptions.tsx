import { OFFERING_MAX_AMOUNT, type VillageState } from '@arbestra/contracts';
import { BuildingThumbnail } from './BuildingThumbnail';
import { inMarketOrder } from './resource-order';
import { canOffer, type Luggage } from './visitors';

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
        S’arrêter chez les voisins
      </label>
      {luggage.stop && (
        <>
          <small>S’il en croise un, il campe jusqu’à 48 h et rentre d’autant plus tard.</small>
          <fieldset className="travel-gifts">
            <legend>Offrande · {chosen ? `${OFFERING_MAX_AMOUNT} ${chosen.displayName.toLowerCase()}` : 'rien'}</legend>
            <button
              type="button"
              className="travel-gift"
              aria-pressed={!luggage.gift}
              onClick={() => onChange({ ...luggage, gift: null })}
            >
              Rien
            </button>
            {inMarketOrder(resources).map((r) => {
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
        </>
      )}
    </div>
  );
}

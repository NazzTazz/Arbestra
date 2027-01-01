import { ACCESSORY_RESOURCES, type RoadAccessoriesQuote } from '@arbestra/contracts';
import { HUD_RESOURCES } from './resource-feedback';

/** A price with the icons of the bar at the bottom of the screen. */
export function AccessoryCosts({ costs, sign = '' }: { costs: RoadAccessoriesQuote; sign?: string }) {
  return ACCESSORY_RESOURCES.filter((code) => costs[code]).map((code) => (
    <span key={code} className="accessory-cost" title={HUD_RESOURCES.find((r) => r.code === code)?.label}>
      {code === 'stone' ? (
        <span aria-hidden="true">◆</span>
      ) : (
        <span className={`resource-icon resource-icon--${code}`} aria-hidden="true" />
      )}
      {sign}
      {costs[code]!.toLocaleString('fr-FR')}
    </span>
  ));
}

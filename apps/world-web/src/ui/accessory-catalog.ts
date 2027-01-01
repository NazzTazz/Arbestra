import type { RoadAccessoryKind } from '@arbestra/contracts';

/** Names of the catalogue, in its order. */
export const ROAD_ACCESSORY_CATALOG: ReadonlyArray<[RoadAccessoryKind, string]> = [
  ['brazier', 'Brasero'],
  ['bush-cube', 'Haie'],
  ['bush-quarter', 'Haie arrondie'],
  ['bush-round', 'Buisson rond'],
  ['planter-low', 'Bac bas'],
  ['planter-low-quarter', 'Bac bas arrondi'],
  ['planter-high', 'Bac haut'],
  ['planter-high-quarter', 'Bac haut arrondi'],
  ['bench', 'Banc'],
];
export const accessoryAmounts = ({ stone, wood }: { stone: number; wood: number }, sign = '') =>
  [stone && `${sign}◆ ${stone}`, wood && `${sign}▰ ${wood}`].filter(Boolean).join(' · ');

/** The works that have an animated model, by the name of their asset. */
export const WORKS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'town-hall-2', label: 'Hôtel de ville · niveau 2' },
  { key: 'dwelling-1', label: 'Maison de pierre · niveau 1' },
  { key: 'dwelling-2', label: 'Maison de pierre · niveau 2' },
  { key: 'dwelling-logs-1', label: 'Maison de rondins · niveau 1' },
  { key: 'dwelling-logs-2', label: 'Maison de rondins · niveau 2' },
  { key: 'dwelling-beams-1', label: 'Maison de madriers · niveau 1' },
  { key: 'dwelling-beams-2', label: 'Maison de madriers · niveau 2' },
  { key: 'sawmill-1', label: 'Scierie · niveau 1' },
  { key: 'sawmill-2', label: 'Scierie · niveau 2' },
  { key: 'sawmill-3', label: 'Scierie · niveau 3' },
  { key: 'stonemason-1', label: 'Tailleur de pierre' },
  { key: 'university-1', label: 'Université · niveau 1' },
  { key: 'university-2', label: 'Université · niveau 2' },
  { key: 'university-3', label: 'Université · niveau 3' },
];

export const clampSeconds = (seconds: number, total: number) =>
  Math.max(0, Math.min(total, Number.isFinite(seconds) ? seconds : 0));

/** Minutes, seconds and tenths, cut rather than rounded. */
export function clockLabel(seconds: number): string {
  const tenths = Math.floor(seconds * 10 + 1e-6),
    minutes = Math.floor(tenths / 600);
  return `${minutes}:${String(Math.floor((tenths % 600) / 10)).padStart(2, '0')},${tenths % 10}`;
}

/** The step under way; -1 before the first. */
export const phaseAt = (phases: ReadonlyArray<{ at: number }>, seconds: number) =>
  phases.reduce((found, phase, i) => (phase.at <= seconds ? i : found), -1);

const PHASES: Readonly<Record<string, string>> = {
  ceiling: 'Plafond',
  clock: 'Horloge',
  covering: 'Couverture',
  digging: 'Terrassement',
  finishing: 'Finitions',
  floor: 'Plancher',
  footings: 'Fondations',
  'frame removal': 'Dépose de la charpente',
  frame: 'Charpente',
  garden: 'Jardin',
  laths: 'Lattes',
  piers: 'Piliers',
  plinth: 'Socle',
  portico: 'Portique',
  rafters: 'Chevrons',
  removal: 'Dépose',
  'roof removal': 'Dépose du toit',
  roofing: 'Toiture',
  sails: 'Ailes',
  stocks: 'Réserves',
  tower: 'Tour',
  tripod: 'Trépied',
  'upper walls': "Murs de l'étage",
  walls: 'Murs',
};
export const phaseName = (label: string) => PHASES[label] ?? label;

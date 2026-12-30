import type { VillageAccomplishment, WoodDroppedRequest } from '@arbestra/contracts';
import { droppedRequestPages } from './dropped-requests';
import type { GrimoirePage, Lookout } from './visitors';

const entries: Record<string, { title: string; description: string }> = {
  'first-woodcut': {
    title: 'La première coupe',
    description: 'Un premier lot de bois a rejoint les réserves du village.',
  },
  'first-harvest': {
    title: 'Première récolte',
    description: 'Les premières carottes du Jardin ont rejoint les réserves du village.',
  },
  'cat-eyes': {
    title: 'Les yeux dans les yeux',
    description: 'Deux reflets dans le noir. L’Oracle cherchait son chat.',
  },
  'town-hall-supplies': {
    title: 'Les anciennes réserves',
    description: "2 000 carottes découvertes dans l'Hôtel de ville.",
  },
};

const NO_PAGES: readonly GrimoirePage[] = [];
const NO_REQUESTS: readonly WoodDroppedRequest[] = [];
/** Accomplishments, recent visits and dropped wood orders, the latest first. */
export function OracleJournal({
  accomplishments,
  visits = NO_PAGES,
  dropped = NO_REQUESTS,
  onLook,
  onPlace,
  onSmoke,
}: {
  accomplishments: VillageAccomplishment[];
  visits?: readonly GrimoirePage[];
  dropped?: readonly WoodDroppedRequest[];
  onLook?: ((lookout: Lookout) => void) | undefined;
  /** Shows the place a page speaks of. */
  onPlace?: ((place: NonNullable<GrimoirePage['place']>) => void) | undefined;
  /** Opens the sheet of the smoke seen from the village, while there is one. */
  onSmoke?: (() => void) | undefined;
}) {
  const pages: GrimoirePage[] = [
    ...visits,
    ...droppedRequestPages(dropped),
    ...accomplishments.map((accomplishment) => ({
      id: accomplishment.code,
      ...(entries[accomplishment.code] ?? {
        title: 'Accomplissement',
        description: 'Une nouvelle page a été écrite.',
      }),
      at: accomplishment.completedAt,
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return (
    <div className="oracle-journal">
      <span>L'Oracle</span>
      <strong>Grimoire du village</strong>
      {onSmoke && (
        <button type="button" onClick={onSmoke}>
          Il y a de la fumée au loin
        </button>
      )}
      {pages.length === 0 && !onSmoke ? (
        <p>Le grimoire ne porte encore aucune trace.</p>
      ) : (
        <ol>
          {pages.map((page) => (
            <li key={page.id}>
              <strong>{page.title}</strong>
              <p>{page.description}</p>
              {page.lookout && onLook && (
                <button type="button" onClick={() => onLook(page.lookout!)}>
                  Regarder par là
                </button>
              )}
              {page.place && onPlace && (
                <button type="button" onClick={() => onPlace(page.place!)}>
                  Voir l’endroit
                </button>
              )}
              <time dateTime={page.at}>
                {new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(
                  new Date(page.at),
                )}
              </time>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

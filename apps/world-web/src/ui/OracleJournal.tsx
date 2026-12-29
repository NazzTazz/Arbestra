import type { VillageAccomplishment } from '@arbestra/contracts';
import type { GrimoirePage } from './visitors';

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
/** Accomplishments and recent visits, the latest first. */
export function OracleJournal({
  accomplishments,
  visits = NO_PAGES,
}: {
  accomplishments: VillageAccomplishment[];
  visits?: readonly GrimoirePage[];
}) {
  const pages = [
    ...visits,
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
      {pages.length === 0 ? (
        <p>Le grimoire ne porte encore aucune trace.</p>
      ) : (
        <ol>
          {pages.map((page) => (
            <li key={page.id}>
              <strong>{page.title}</strong>
              <p>{page.description}</p>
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

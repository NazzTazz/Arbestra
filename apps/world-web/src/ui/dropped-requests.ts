import type { WoodDroppedRequest } from '@arbestra/contracts';
import type { GrimoirePage } from './visitors';

/** The Oracle on young trees to remove, adult before anyone came: they stay. */
export const grownTale = (trees: number): string =>
  trees > 1
    ? `Vous vouliez faire place nette. Vos habitants ont traîné, et ${trees} arbres ont grandi. Ils sont adultes maintenant : ils restent.`
    : 'Vous vouliez faire place nette. Vos habitants ont traîné, et un arbre a grandi. Il est adulte maintenant : il reste.';
/** The Oracle on trunks to cut, rotted before anyone came. */
export const rottedTale = (trees: number): string =>
  trees > 1
    ? `Il y avait là ${trees} troncs à finir de couper. Ils ont attendu, et ce ne sont plus que des troncs pourris. Leur bois est perdu. J’ai goûté. Ne goûtez pas.`
    : 'Il y avait là un tronc à finir de couper. Il a attendu, et ce n’est plus qu’un tronc pourri. Son bois est perdu. J’ai goûté. Ne goûtez pas.';

/** The wood orders dropped, as pages of the Grimoire: one per case, reason and
 * day, however many gestures named its trees. */
export function droppedRequestPages(requests: readonly WoodDroppedRequest[]): GrimoirePage[] {
  const pages = new Map<string, { last: WoodDroppedRequest; trees: Set<number> }>();
  for (const request of requests) {
    const id = `${request.featureId}:${request.reason}:${new Date(request.droppedAt).toDateString()}`,
      page = pages.get(id) ?? { last: request, trees: new Set<number>() };
    for (const index of request.treeIndices) page.trees.add(index);
    if (Date.parse(request.droppedAt) > Date.parse(page.last.droppedAt)) page.last = request;
    pages.set(id, page);
  }
  return [...pages].map(([id, { last, trees }]) => ({
    id,
    ...(last.reason === 'grown'
      ? { title: 'La forêt a gagné la course', description: grownTale(trees.size) }
      : { title: 'Du bois oublié', description: rottedTale(trees.size) }),
    at: last.droppedAt,
    place: { cellX: last.cellX, cellY: last.cellY },
  }));
}

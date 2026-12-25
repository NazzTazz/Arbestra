# Contre-revue : trajets entre villages

Dépôt public `NazzTazz/Arbestra`, branche `docs/trajets-entre-villages`. Une étude à relire, aucun code modifié :

```sh
git fetch origin docs/trajets-entre-villages
git switch --detach origin/docs/trajets-entre-villages
```

## Contexte

Arbestra est un jeu de villages sur un monde torique de 512 × 256 cases. Quand un joueur consulte une offre du marché, le serveur calcule le trajet exact entre deux villages. Ce calcul prend de 0,2 à 29 s selon la paire. La spec propose de contrôler le sol une seule fois pour tout le monde, de garder le résultat, puis de chercher sur une grille en mémoire où les bâtiments sont un masque.

## À lire d'abord

1. `docs/SPEC-TRAJETS-ENTRE-VILLAGES-2026-12-25.md` : la proposition. **Vérifie ses affirmations contre le code**, ne les tiens pas pour acquises.
2. `AGENTS.md`, « Invariants techniques à préserver ».
3. Le calcul actuel : `packages/contracts/src/route-planner.ts`, `hierarchical-route.ts`, `chunk-navigation-mesh.ts` ; `apps/api/src/modules/navigation/compute-worker.ts`, `context.ts`, `route-cache.ts`, `compute.ts`.
4. La recherche à réutiliser : `packages/contracts/src/village-search.ts`.
5. Les appelants : `apps/api/src/modules/villages/trade-service.ts`, `apps/api/src/modules/science/expeditions.ts`.
6. L'invalidation : migrations `046`, `048`, `060`, `069` et `082` dans `apps/api/src/database/migrations/`.

## Ce que je cherche

- **Un cas où la grille répond faux.** Un passage praticable aujourd'hui qui devient fermé, ou l'inverse : porte étroite, passage plus fin qu'une case, tronc au centre d'une case, couture du tore, accessoire de route.
- **Une invalidation oubliée.** Un écrivain du sol qui ne remettrait pas ses passages à « inconnu », ou une transaction validée dans le désordre qui laisserait une grille périmée. La séparation entre sol et emprises est le point le plus risqué.
- **Un interblocage** créé par la nouvelle écriture, compte tenu de l'ordre village → zones → gisements (`docs/VERROUS-2026-11-04.md`).
- **Une course** entre le calcul et l'admission d'un convoi ou d'une expédition, surtout si les expéditions passent de la version unique du monde aux versions par secteur.
- **Une solution plus simple.** Par exemple : livrer la grille de base toute faite, puisque tous les mondes partagent la même géographie ; ou se passer de stockage en base. Dis ce qu'elle coûte et ce qu'elle perd.
- **La table `journeys`** : un champ qui manquerait à coup sûr pour les apprentis, les convois d'alliance ou les escortes ; ou un champ de trop aujourd'hui.

## Hors sujet

Les règles du jeu (jardins, diagonales) sont tranchées par Tristan. Les trajets à l'intérieur d'un village sont dessinés par le navigateur et ne changent pas. Pas de proposition de combat ni d'interception.

## Réponse attendue

En français. Pour chaque point : l'affirmation, le fichier et la ligne, un scénario concret qui échoue, sa gravité, et ta confiance. Sépare ce que tu as vérifié dans le code de ce que tu supposes. Termine par une phrase : tranche 1 à coder telle quelle, à corriger d'abord, ou à repenser. « Rien trouvé » est une réponse valable.

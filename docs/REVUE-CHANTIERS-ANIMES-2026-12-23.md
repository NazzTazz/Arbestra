# Revue de code : chantiers animés des maisons

Dépôt `NazzTazz/Arbestra`, branche `wip/chantiers-animes`, poussée. Code à relire : `5d53773..a565827` (les commits suivants ne touchent que la documentation). CI verte, déployé sur staging (`staging-2026.12.23.1`), pas sur l'alpha, pas encore validé par Tristan.

```sh
git diff 5d53773..a565827 --stat -- apps scripts ':!*.abmesh.gz'
```

## Contexte

Pendant les travaux d'une maison, les pièces se posent une à une, avec deux bâtisseurs, des porteurs, un tailleur et des stocks placés selon les cases libres. Tout est visuel : aucun habitant mobilisé, aucun changement serveur, contrat, migration ou donnée. Résultat attendu, décisions, architecture et preuves : [spec](SPEC-CHANTIERS-ANIMES-2026-12-23.md). La spec dit ce que l'auteur croit avoir fait : **vérifie-la contre le code**.

## Ordre de lecture

1. `AGENTS.md`, section « Performance » : budgets et règles des chemins chauds.
2. Contrat partagé : `construction-format.ts` (horloge, encodage des trajets).
3. Exécuté dans le jeu, à lire en priorité : `construction-sites.ts` (scène, 723 lignes), `crew-figures.ts` (dessin unique des équipes), `construction-shader.ts`, `construction-yard.ts` (placement des stocks), puis le diff de `BabylonVillageScene.ts` et de `building-assets.ts`.
4. Hors ligne, exécuté seulement à la compilation des modèles : `construction-plan.ts` (1 484 lignes), `construction-bake.ts`, `scripts/bake-buildings.mjs`, `timber-thatch.ts`. Une erreur ici se voit dans les six fichiers produits, pas à l'exécution.
5. Tests : `construction-*.test.ts`, `crew-figures.test.ts`.

`a565827` (dessin unique) est le code le plus récent et n'a été relu que par son auteur.

## Points à examiner

Repérés par l'auteur à la relecture. Aucun n'a été reproduit : à confirmer ou à écarter.

- **Achèvement.** `publish` retire les dates dès que le bâtiment n'est plus en travaux, et `nominalSeconds` rend 0 sans dates. Si la racine du chantier survit quelques images avant son remplacement, la maison ne se vide-t-elle pas un instant ? À l'écran, l'achèvement s'est bien passé, sans mesure image par image.
- **Recentrage du repère.** `#wrapCamera` déplace les bâtiments avant `animate`, mais `#sees` lit les plans de champ du dernier rendu. À l'image du recentrage (80 m), toutes les équipes peuvent manquer, puis repartir sans lissage (`fresh`). Le test de rebasage ne couvre pas les plans de champ.
- **Rouge de démolition.** `follow` garde les copies teintées jusqu'au prochain appel ou à la fin du chantier ; `#setClock` les parcourt en testant `isDisposed`. Vérifier la fin de la teinte, et une teinte posée avant que le modèle soit chargé.
- **Libérations.** `CrewFigures.dispose` libère le matériau cloné **et ses textures** : rien de partagé avec les villageois ? Les fichiers `chantier` et les modèles finis préchargés restent-ils en mémoire plus longtemps que voulu ?
- **Placement.** `refresh` marque tous les chantiers à chaque publication, à chaque changement de sol et de chemins. La signature (25 cases) évite-t-elle vraiment tout recalcul inutile ? Et l'inverse : un changement qui compte, mais qui n'entre pas dans la signature ? Limite connue : un arbre abattu à côté ne déplace pas un stock.
- **Budget de placement.** `YARD_MS` (2 ms) borne le nombre d'étapes, pas la durée d'une étape. Une étape peut-elle être longue en forêt dense, où `free` passe par `#stageFree` ?
- **Matériau des chantiers.** `prepareConstruction` s'attache-t-il aux seuls matériaux des fichiers `chantier`, même si une texture ou un matériau est partagé entre fichiers ?

## Ce que je cherche aussi

- État faux ou figé après : rechargement, changement de vue, annulation, démolition, amélioration enchaînée, visite d'un autre village, couture du monde (tore).
- Coût par image : allocations, appels à `height` et `free`, travail fait pour un chantier hors du champ.
- Tests qui passent pour une mauvaise raison, en particulier la borne d'appels par image et le contrôle de collision.
- Code devenu inutile depuis `a565827` : le `TransformNode` de chaque figurine et celui de chaque équipe servent-ils encore à autre chose qu'aux tests ?

## Hors sujet

- Style, nommage, refactors généraux.
- Autres bâtiments, ombres portées, scierie : tranches suivantes. `construction-plan.ts` prend en charge plusieurs corps (université) exprès.
- La fluidité sur le poste i7-1065G7 / MX230 : elle reste à constater par Tristan (spec §8), une lecture de code n'y répondra pas.

## Vérifications

Tests ciblés (environ 30 s, sans base de données) ; suites complètes, lint et typecheck sur la CI.

```sh
corepack pnpm exec vitest run apps/world-web/src/scene/construction- apps/world-web/src/scene/crew-figures.test.ts apps/world-web/src/scene/worker-figure.test.ts
```

Pour juger l'animation en local, lancer l'API avec `CONSTRUCTION_DURATION_MS` vide : la valeur de `.env` joue tout le chantier en 3 s. Mesures et contrôles à l'écran : sur le PC portable du travail, pas sur le poste de Tristan.

## Format attendu

Du plus grave au moins grave : gravité (bloquant, à corriger, remarque), scénario concret, fichiers et lignes au SHA `a565827`, niveau de certitude (lu, déduit, reproduit). Si rien n'est bloquant, le dire et lister ce qui a été vérifié.

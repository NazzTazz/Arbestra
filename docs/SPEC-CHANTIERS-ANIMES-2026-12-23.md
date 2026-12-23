# Chantiers animés — les maisons se construisent pièce par pièce

- **Date / base relue** : 23 décembre 2026, branche `wip/chantiers-animes`, partie de `5d53773`.
- **Statut** : en cours d'implémentation.
- **Périmètre** : client `apps/world-web` et compilateur de modèles (`scripts/bake-buildings.mjs`). Aucun changement serveur, contrat d'API, migration ou donnée.
- **Demande** : Tristan, 23 décembre : « franchement très réussi, ça me va. lance l'implémentation ingame, avec adaptation de l'emplacement des stocks de matériaux en fonction des cases disponibles dans les villages. on ne mobilise pas d'habitants. »
- **Remplace**, pour les maisons seulement, la règle « une seule étape `travaux`, mesh fixe » de [SPEC-FACTORY-BATIMENTS](SPEC-FACTORY-BATIMENTS.md).

## 1. Résultat joueur

Pendant les travaux d'une maison (pierre, rondins, madriers ; construction et passage au niveau 2), les pierres, poutres, lattes et planches se posent une à une, dans l'ordre d'un vrai chantier. Deux bâtisseurs montent l'échafaudage étage par étage, posent, couvrent le toit, redescendent et démontent. Des porteurs vont et viennent entre les stocks et le chantier, un tailleur travaille à côté. Les stocks diminuent. Pour une amélioration, le toit est déposé avant que les murs montent.

Le chantier suit les dates du serveur : un rechargement reprend au même point, et tous les joueurs voient la même chose.

## 2. Décisions

**Validé** (Tristan, 23 décembre) : la maquette interactive ; bâtisseurs purement visuels, aucun habitant mobilisé ; stocks placés selon les cases libres autour du bâtiment.

**Choix techniques de la tranche** :
- tout ce qui ne dépend pas du village est précalculé dans un fichier par transition ; seul le placement des stocks et des porteurs se calcule dans la page ;
- les chantiers n'ont qu'un niveau de détail : ils sont peu nombreux et leur géométrie est celle d'une maison finie ;
- au plus 6 équipes animées à la fois, les plus proches de la vue ; au-delà, la maison monte sans bâtisseurs.

**Hors tranche** : hôtel de ville, tailleur de pierre, université, scierie, jardin ; ombres portées ; toute durée ou règle de construction.

## 3. Faits relevés

- Aucune limite serveur au nombre de chantiers simultanés : un joueur peut poser une rangée de maisons d'un coup.
- Maison : murs à ±0,84 ; toit à ±1,13 en x et ±0,92 en z ; case de ±1,25. Le mur d'un voisin direct commence donc à **1,66** du centre.
- Voisinage réel (base de dev) : façade bâtie 0 maison sur 113 ; arrière bâti 13 sur 59 (Bressuire) et 27 sur 54 (Clairière) ; aucune maison sans case libre parmi ses huit voisines.
- La maquette déborde jusqu'à 1,90 en z (paliers et échelles) : l'échelle arrière entrerait dans le mur du voisin. **À resserrer à 1,66** (§5, lot A).
- Durées : maison 60 s, niveau 2 120 s. `CONSTRUCTION_DURATION_MS` peut les changer : le fichier porte des secondes nominales, la scène les met à l'échelle.

## 4. Architecture

```
construction-plan.ts    compilateur (hors ligne)  ordre de pose, échafaudage, trajets
construction-bake.ts    compilateur (hors ligne)  modèle + dates → fichier `<code>-<niveau>-chantier`
construction-format.ts  contrat partagé (écrit)   types, encodage des trajets, horloge nominale
construction-shader.ts  scène                     place ou cache chaque pièce dans la carte graphique
construction-yard.ts    scène, fonctions pures    stocks et chemins des porteurs selon les cases libres
construction-sites.ts   scène                     chargement, horloge par chantier, bâtisseurs
```

- **Format** : `construction-format.ts` fait foi. Le code du compilateur n'est jamais importé par le jeu.
- **Une horloge par chantier** : les instances d'un même modèle partagent leur géométrie et leur matériau. L'heure du chantier est un tampon d'instance (`registerInstancedBuffer('constructionNow', 1)`), pas un uniforme : le matériau peut être figé et deux chantiers du même modèle restent indépendants.
- **Shader réutilisable** : tout le mouvement des pièces tient dans une fonction GLSL unique, exportée, pour pouvoir la rejouer plus tard dans une passe d'ombre.
- **Fin des travaux** : seul le serveur termine. L'horloge du client s'arrête à la dernière image du chantier, qui est la maison finie. Le modèle fini est préchargé pendant les travaux pour que le remplacement ne laisse pas de trou.

## 5. Lots

Chaque lot : code et commentaires en anglais, comme le dépôt ; Prettier du dépôt ; aucun `any` hors tests ; commentaires seulement là où la raison n'est pas évidente. Pas de commit : l'intégrateur relit et commite.

### Lot A — compilateur et fichiers

Source validée : la maquette (`plan.ts`, `main.ts`), à porter, pas à réinventer. Le comportement vu par Tristan ne change pas, sauf le resserrement.

1. `timber-thatch.ts` : option `recordPieces` (fausse par défaut). Vraie, chaque mesh fusionné reçoit la liste `{ name, count }` de ses pièces, relevée **avant** la fusion, qui modifie la première pièce. Aucun changement pour le jeu.
2. `construction-plan.ts` : `category`, `bodiesOf`, `Lane`, `compile`. Le cas de plusieurs corps (université) reste pris en charge : il servira aux tranches suivantes.
3. Resserrement : pour une maison, aucun élément d'échafaudage ni aucun corps de bâtisseur (demi-largeur 0,19, demi-épaisseur 0,115) ne dépasse **1,66** du centre, en x comme en z.
4. `construction-bake.ts` : `bakeConstruction(code, level)`. Modèle fini au détail maximal ; pour le niveau 2, plus les pièces retirées du niveau 1 ; meshes d'échafaudage ; deux meshes de stock centrés sur leur origine ; données de racine. Nombres arrondis au millimètre.
5. Script : phase `chantier` pour `dwelling`, `dwelling-logs`, `dwelling-beams` (niveaux 1 et 2), à la place de `works`, et une option pour ne compiler que cette phase. Les fichiers des autres bâtiments et des modèles finis ne changent pas d'un octet. Les 18 fichiers `works` des maisons disparaissent.
6. Tests sur les **six** transitions :
   - contrôle de collision porté de la maquette : zéro contact entre un bâtisseur et les pièces présentes, sur toute la durée, au pas de 0,1 s ;
   - débordement ≤ 1,66 ;
   - chaque pièce du modèle fini est présente à la fin, aucune pièce retirée ni aucun échafaudage ne reste ;
   - la somme des `count` égale le nombre de sommets de chaque mesh ;
   - compilation déterministe.

### Lot B — placement dans le village (`construction-yard.ts`)

Fonctions pures, dans le repère du bâtiment. Entrées : emprise au sol et points de livraison du chantier, `free(x, z, rayon)`, `path(x, z)`, `height(x, z)`. Sorties : place et orientation des stocks, poste du tailleur, chemins des porteurs.

1. **Recherche** : grille de 0,25 jusqu'à deux cases autour du chantier. Parcours en largeur depuis les points de livraison accessibles, rayon de corps 0,2, hors emprise du chantier.
2. **Choix** : la place libre la plus proche à pied, avec malus sur une route ou un sentier et sur un sol inégal ; la place entière du stock doit être libre, marge comprise. Palette de pierre 0,62 × 0,50 ; bois 0,75 × 1,20, dans les deux sens. Le résultat est déterministe.
3. **Porteurs** : un trajet par porteur, vers deux points de livraison différents. Le décalage est choisi pour qu'ils restent à au moins 0,42 l'un de l'autre ; sinon un seul porteur.
4. **Tailleur** : debout contre un stock, hors des trajets ; il va de la pierre au bois par un chemin libre.
5. **Repli** : si rien ne convient, pas de stock, pas de porteur, pas de tailleur. Le chantier continue avec ses deux bâtisseurs. Un stock de bois sans place n'empêche pas celui de pierre, et inversement.
6. **Chantiers mitoyens** : deux chantiers côte à côte partagent le même passage. `sharedSides` désigne les bâtisseurs à masquer, chez le chantier le plus récent, pour qu'un seul travaille entre les deux murs.
7. **Tests** : façade libre ; façade sur route ; une seule case libre à l'arrière, sur le côté, en diagonale ; rien de libre ; deux chantiers voisins ; terrain en pente ; mêmes entrées, mêmes sorties.

### Lot C — scène

1. `construction-shader.ts` : extension de matériau. Attributs par sommet `constructionFrom`, `constructionTime`, développés au chargement depuis `metadata.construction.pieces`. Attachée aux seuls matériaux des fichiers `chantier`.
2. `construction-sites.ts`, classe `ConstructionSites` : reçoit la racine créée par la scène, charge le fichier, place les stocks, anime l'équipe. Figures construites avec `buildWorkerFigure`, en instances partagées par pièce et par teinte, avec les teintes du village.
3. `BabylonVillageScene.ts` : une maison en travaux dont le plan est celui d'un fichier `chantier` passe par `ConstructionSites` ; sinon, l'affichage actuel reste. Dates lues à chaque publication, sans reconstruire le mesh.
4. Sol : aux pieds de l'échafaudage et pour les porteurs, la hauteur suit le terrain affiché ; elle s'efface dès qu'un bâtisseur monte.
5. Le placement n'est recalculé que si le voisinage immédiat ou le sol change, au plus un chantier par image.
6. Rebasage du repère, changement de vue, démolition, annulation, visite d'un autre village : rien ne reste en scène.
7. **Tests** : horloge (rechargement au milieu, fin atteinte sans confirmation), deux chantiers du même modèle à des instants différents, libération complète, **borne d'appels par image** : avec 10 chantiers et 200 images, `free` n'est jamais appelé après le placement, `height` au plus une fois par figure et par image, 6 équipes au plus.

## 6. Performance

Mesure sur Bressuire (71 bâtiments), client compilé en production, API et base locales, avant (`5d53773`) et après, mêmes chantiers en cours : temps jusqu'au village prêt, images de plus de 200 ms pendant le chargement, images longues pendant 60 s de jeu, coût par image des bâtisseurs. Budgets d'[AGENTS.md](../AGENTS.md).

Résultats : §8.

## 7. Critères d'acceptation

- Six transitions jouées en jeu, de près et de loin, sans bâtisseur dans un mur, un échafaudage ou un voisin.
- Stocks sur une case libre dans chaque situation du lot B, jamais sur une route s'il existe une autre place.
- Rechargement au milieu d'un chantier : même état.
- Achèvement sans disparition de la maison.
- Budgets de performance tenus ou écart expliqué.
- CI verte, déploiement sur staging, puis recette de Tristan.

## 8. Preuves

À compléter.

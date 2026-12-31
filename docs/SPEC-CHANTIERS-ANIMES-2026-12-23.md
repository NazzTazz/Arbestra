# Chantiers animés — maisons, scierie, hôtel de ville, tailleur de pierre et université se construisent pièce par pièce

> **Document figé** le 29 décembre 2026 : livré avec `alpha-2026.12.26.1`. Il explique les choix de l’époque ; ses statuts et ses chiffres peuvent être périmés. État actuel : le code et le [catalogue de bâtiments](architecture/building-catalog.md).

- **Date / base relue** : 23 décembre 2026, branche `wip/chantiers-animes`, partie de `5d53773`.
- **Statut** : **validée le 23 décembre** (recette visuelle de Tristan sur dev) ; preuves et mesures §8 ; code `5d53773..a565827`, [brief de revue](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/REVUE-CHANTIERS-ANIMES-2026-12-23.md). **Scierie et moulin au vent : validés le 23 décembre** (§9). **Hôtel de ville : validé le 23 décembre** (§10). **Tailleur de pierre : validé le 24 décembre** (§11). **Université : validée le 24 décembre** (§12).
- **Périmètre** : client `apps/world-web` et compilateur de modèles (`scripts/bake-buildings.mjs`). Aucun changement serveur, contrat d'API, migration ou donnée.
- **Demande** : Tristan, 23 décembre : « franchement très réussi, ça me va. lance l'implémentation ingame, avec adaptation de l'emplacement des stocks de matériaux en fonction des cases disponibles dans les villages. on ne mobilise pas d'habitants. »
- **Remplace**, pour les maisons seulement, la règle « une seule étape `travaux`, mesh fixe » de [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md).

## 1. Résultat joueur

Pendant les travaux d'une maison (pierre, rondins, madriers ; construction et passage au niveau 2), les pierres, poutres, lattes et planches se posent une à une, dans l'ordre d'un vrai chantier. Deux bâtisseurs montent l'échafaudage étage par étage, posent, couvrent le toit, redescendent et démontent. Des porteurs vont et viennent entre les stocks et le chantier, un tailleur travaille à côté. Les stocks diminuent. Pour une amélioration, le toit est déposé avant que les murs montent.

Le chantier suit les dates du serveur : un rechargement reprend au même point, et tous les joueurs voient la même chose.

## 2. Décisions

**Validé** (Tristan, 23 décembre) : la maquette interactive ; bâtisseurs purement visuels, aucun habitant mobilisé ; stocks placés selon les cases libres autour du bâtiment.

**Choix techniques de la tranche** :
- tout ce qui ne dépend pas du village est précalculé dans un fichier par transition ; seul le placement des stocks et des porteurs se calcule dans la page ;
- les chantiers n'ont qu'un niveau de détail : ils sont peu nombreux et leur géométrie est celle d'une maison finie ;
- au plus 6 équipes animées à la fois, les plus proches de la vue ; au-delà, la maison monte sans bâtisseurs.

**Hors tranche** : tailleur de pierre, université, jardin (scierie : §9 ; hôtel de ville : §10) ; ombres portées ; toute durée ou règle de construction.

## 3. Faits relevés

- Aucune limite serveur au nombre de chantiers simultanés : un joueur peut poser une rangée de maisons d'un coup.
- Maison : murs à ±0,84 ; toit à ±1,13 en x et ±0,92 en z ; case de ±1,25. Le mur d'un voisin direct commence donc à **1,66** du centre.
- Voisinage réel (base de dev) : façade bâtie 0 maison sur 113 ; arrière bâti 13 sur 59 (Bressuire) et 27 sur 54 (Clairière) ; aucune maison sans case libre parmi ses huit voisines.
- La maquette déborde jusqu'à 1,90 en z (paliers et échelles) : l'échelle arrière entrerait dans le mur du voisin. **À resserrer à 1,66** (§5, lot A).
- Durées : maison 60 s, niveau 2 120 s. `CONSTRUCTION_DURATION_MS` peut les changer : le fichier porte des secondes nominales, la scène les met à l'échelle.

## 4. Architecture

```
construction-plan.ts    compilateur (hors ligne)  équipe, échafaudage, trajets ; ordre de pose des maisons
construction-sawmill.ts compilateur (hors ligne)  ordre de pose et de démontage de la scierie
construction-town-hall.ts compilateur (hors ligne) ordre de pose de l'hôtel de ville, qui reste en service
construction-bake.ts    compilateur (hors ligne)  modèle + dates → fichier `<code>-<niveau>-chantier`
construction-format.ts  contrat partagé (écrit)   types, encodage des trajets, horloge nominale
construction-shader.ts  scène                     place ou cache chaque pièce dans la carte graphique
construction-yard.ts    scène, fonctions pures    stocks et chemins des porteurs selon les cases libres
construction-sites.ts   scène                     chargement, horloge par chantier, bâtisseurs
crew-figures.ts         scène                     toutes les équipes en un seul dessin, membres pliés par la carte graphique
```

- **Format** : `construction-format.ts` fait foi. Le code du compilateur n'est jamais importé par le jeu.
- **Une horloge par chantier** : les instances d'un même modèle partagent leur géométrie et leur matériau. L'heure du chantier est un tampon d'instance (`registerInstancedBuffer('constructionNow', 1)`), pas un uniforme : le matériau peut être figé et deux chantiers du même modèle restent indépendants.
- **Shader réutilisable** : tout le mouvement des pièces tient dans une fonction GLSL unique, exportée, pour pouvoir la rejouer plus tard dans une passe d'ombre.
- **Équipes en un seul dessin** : un mesh unique contient toutes les pièces qu'un bâtisseur peut porter ; chaque bâtisseur est une instance avec sa place, ses angles et ses teintes. Dessinées comme les villageois, pièce par pièce, six équipes ajoutaient 28 dessins par image, et c'est le processeur qui limite la cadence. La fonction de mouvement (`crewMotionGlsl`) est exportée, elle aussi, pour une passe d'ombre.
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
3. **Porteurs** : un trajet par porteur, vers deux points de livraison différents. Le décalage est choisi pour qu'ils restent à au moins 0,42 l'un de l'autre ; sinon un seul porteur. **De la pierre au bois** (maisons de pierre) : après sa dernière livraison, chaque porteur marche jusqu'au bois et y attend son tour. Qui prend quel trajet, et quand, est choisi pour qu'ils ne se frôlent pas, au plus tôt. Sans passage entre les deux stocks, il disparaît après sa livraison et réapparaît au bois.
4. **Tailleur** : debout contre un stock, hors des trajets ; il va de la pierre au bois par un chemin libre, en contournant les trajets des porteurs s'il a la place, et part quand la voie est libre.
5. **Repli** : si rien ne convient, pas de stock, pas de porteur, pas de tailleur. Le chantier continue avec ses deux bâtisseurs. Un stock de bois sans place n'empêche pas celui de pierre, et inversement.
6. **Chantiers mitoyens** : deux chantiers côte à côte partagent le même passage. `sharedSides` désigne les bâtisseurs à masquer, chez le chantier le plus récent, pour qu'un seul travaille entre les deux murs.
7. **Tests** : façade libre ; façade sur route ; une seule case libre à l'arrière, sur le côté, en diagonale ; rien de libre ; deux chantiers voisins ; terrain en pente ; mêmes entrées, mêmes sorties.

### Lot C — scène

1. `construction-shader.ts` : extension de matériau. Attributs par sommet `constructionFrom`, `constructionTime`, développés au chargement depuis `metadata.construction.pieces`. Attachée aux seuls matériaux des fichiers `chantier`.
2. `construction-sites.ts`, classe `ConstructionSites` : reçoit la racine créée par la scène, charge le fichier, place les stocks, anime l'équipe. Figures aux formes de `buildWorkerFigure` et aux teintes du village, dessinées par `crew-figures.ts`.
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

Relevées le 23 décembre 2026 sur le dev local (Bressuire, base de dev), chantiers lancés par les vraies commandes.

**Compilateur.** Six transitions, aucun contact entre un bâtisseur et une pièce présente (pas de 0,01 s) ; échafaudage et bâtisseurs à 1,654 m au plus du centre, le mur voisin est à 1,66 ; fichiers de 339 à 446 Ko, à la place de 18 modèles `works`. Écarts avec la maquette : paliers d'échelle en porte-à-faux, sans poteau extérieur ; porteurs à la pierre jusqu'à la fin des murs au niveau 2.

**À l'écran.** Les trois styles, niveau 1 et passage au niveau 2 ; maisons tournées ; rang de trois maisons construites ensemble entre deux ateliers ; maison entre deux jardins, stock de l'autre côté de la rue ; maison encerclée ; achèvement sans disparition.

**Corrigé grâce à ces essais.**

- Les stocks étaient placés avant que les chemins automatiques soient connus : une pile pouvait tomber sur un chemin.
- La maison du milieu d'un rang n'avait aucun stock alors qu'il restait de l'herbe à deux mètres.
- Deux chantiers à angle droit gardaient chacun leur bâtisseur dans le même passage.
- Un placement prenait jusqu'à 308 ms en une image (poste chargé) : il est étalé, environ 2 ms par image.
- Les équipes hors du champ étaient animées et dessinées : elles ne le sont plus, ni les figurines hors du champ d'une équipe visible.
- Les équipes à l'écran coûtaient 28 dessins et jusqu'à 3,1 ms de calcul par image : un seul dessin désormais (§4).

**Mesure avant (`5d53773`) et après**, clients compilés en production, vrai Chrome d'un portable à 16 cœurs logiques et carte Intel intégrée (fenêtre 1536 × 735), servi par le PC de dev à travers le Wi-Fi ; mêmes huit chantiers en cours, de nuit ; deux passages par version, dans l'ordre après, avant, après, avant :

| | Avant | Après |
| --- | --- | --- |
| Village prêt, premier chargement | 11,1 s | 12,7 s |
| Village prêt, caches chauds | 3,3 s | 3,4 s |
| Tâches de plus de 200 ms pendant ce chargement | 3 | 2 |
| Vue par défaut (12 et 10 s) : cadence | 60,0 et 59,9 i/s | 59,9 et 50,3 i/s |
| Vue par défaut : processeur par image, médiane | 9,6 et 9,2 ms | 10,4 et 9,1 ms |
| Chantiers à l'écran (20, 30 et 30 s) : cadence | 59,7, 59,8 et 59,9 i/s | 59,7, 58,9 et 59,9 i/s |
| Chantiers à l'écran : processeur par image, médiane | 11,8, 11,0 et 11,0 ms | 11,3, 11,3 et 13,2 ms |
| Chantiers à l'écran : processeur par image, 95e centile | 18,4, 18,3 et 18,0 ms | 18,6, 17,6 et 19,7 ms |
| Image la plus longue en jeu | 67 ms | 83 ms |
| Images de plus de 100 ms en jeu | 0 | 0 |

Calcul des équipes, 24 bâtisseurs à l'écran, client de dev, même portable : médiane 0,2 ms par image, 95e centile 0,4 ms, maximum 0,9 ms. Budgets tenus sur ce portable.

Limites de cette mesure : au premier chargement, le client d'avant avait déjà été ouvert quelques secondes, ce qui l'avantage. L'écran plafonne à 60 images par seconde, la cadence cache donc un petit écart, que le temps processeur laisse voir (0 à 2 ms). Le passage à 50,3 i/s en vue par défaut n'est pas expliqué ; son temps processeur est pourtant le plus bas des quatre.

**Poste moins puissant** (i7-1065G7, MX230). La version livrée n'y a pas de mesure valable : le poste servait à autre chose et l'onglet était en arrière-plan. Les versions intermédiaires y perdaient nettement, chantiers à l'écran : 46,8 contre 33,2 i/s sur 60 s de jour (équipes dessinées pièce par pièce, une image isolée de 632 ms non expliquée), puis 6 à 8 ms de processeur de plus par image de nuit (calcul allégé, encore une trentaine de dessins). Le dessin unique vise cet écart ; son effet sur ce type de machine **reste à constater**. Les maisons en travaux elles-mêmes gardent environ 26 dessins, et leurs stocks 4.

**Dessin unique contrôlé** : sur 600 points tirés au hasard, la position et la normale calculées par la carte graphique s'écartent de moins de 0,000 001 m de celles de la figurine articulée d'origine. À l'écran, de près et de loin, de nuit : bâtisseurs sur les échafaudages, tailleur, porteur de madrier, porteur de pierre (à moitié caché par un mur) ; ils suivent le recentrage du repère et disparaissent avec la vue de loin.

**Corrigé après la revue de code** (23 décembre, au-dessus de `a565827`) :

- Au recentrage du repère (tous les 80 m), toutes les équipes disparaissaient pendant une image : la visibilité était jugée avec les plans de champ d'avant le déplacement. Ils sont déplacés avec le repère. Reproduit sur une scène rendue : 5 bâtisseurs, 0, puis 5 ; désormais 5, 5, 5.
- Au passage de la pierre au bois, les deux porteurs sautaient de 2 à 3 m. Ils y vont à pied (§5, lot B). Sur 400 villages tirés au hasard, 296 ont des porteurs aux deux stocks : aucun saut ; 16 n'ont pas de passage entre les stocks. Dans les 280 autres, deux porteurs passent à moins de 0,32 l'un de l'autre dans 8 cas, le tailleur et un porteur dans 14 (197 avant).
- Coût du placement sur 300 de ces villages : 1,9 puis 2,6 ms au total (médiane), étalées sur plusieurs images ; aucune étape au-dessus de 2 ms (1,5 ms au pire).

**Contrôlé à l'écran** le même jour (Bressuire, client de dev, vrai Chrome du portable à 16 cœurs logiques), par un relevé à chaque image pendant quatre passages au niveau 2 de maisons de pierre : huit recentrages provoqués, 16 bâtisseurs dessinés avant et pendant chacun, aucune image vide ; aucun saut de porteur ni de tailleur de la pierre au bois.

**Mesure avant (`a565827`) et après**, clients compilés en production, même portable en Wi-Fi, de nuit, vue d'arrivée, six chantiers à l'écran, 45 s par passage, dans l'ordre avant, après, avant, après :

| | Avant | Après |
| --- | --- | --- |
| Village prêt, caches chauds | 3,1 et 4,0 s | 6,3 et 2,1 s |
| Images de plus de 200 ms pendant ce chargement | 0 et 0 | 1 et 0 |
| Cadence | 60 et 60 i/s | 60 et 60 i/s |
| Processeur par image, médiane | 4,4 et 3,9 ms | 4,1 et 4,0 ms |
| Processeur par image, 95e centile | 6,0 et 5,5 ms | 5,7 et 5,6 ms |
| Image la plus longue en jeu | 17 et 18 ms | 33 et 17 ms |

Aucun écart net. Le tout premier chargement, juste après un redémarrage de l'API, a pris 23 s avec le client d'avant ; cause non mesurée.

**Durée des travaux en dev** : `CONSTRUCTION_DURATION_MS=3000` dans `.env` joue tout le chantier en 3 s, vingt fois trop vite. Lancer l'API avec cette variable vide pour juger l'animation.

**Non vérifié à l'écran** : dessin unique des équipes en plein jour (la version précédente l'a été), démolition d'une maison en chantier, visite du village d'un autre joueur, terrain en forte pente. Limites connues : une pièce pas encore posée reste cliquable à sa place finale ; un arbre abattu à côté ne déplace pas un stock.

## 9. Scierie et moulin au vent

**Validés par Tristan le 23 décembre** (« la recette est ok »).

**Demandé** par Tristan le 23 décembre, après sa recette de la nouvelle scierie : « lance le chantier animé de la scierie. j'aimerais aussi que le niveau 3, le moulin tourne en fonction de la force du vent ».

**Chantier.** Durées du serveur inchangées : 60, 120 et 240 s.

| Niveau | Déroulé |
| --- | --- |
| 1 | terre battue, fosse, chèvre à trois perches, tas de bois, scie |
| 2 | la fosse est démontée ; socles, poteaux, charpente et toit de la halle, puis bardage, scie et piles |
| 3 | la halle est démontée depuis son échafaudage ; murs de pierre, jupe sur ses étais, puis la tour qu'elle porte, chapeau, puis les quatre ailes hissées entières, par paires opposées ; la cour se garnit en dernier |

- Un niveau en remplace un autre en entier : rien n'est commun, sauf la terre battue, qui reste. Les pierres et les poutres viennent des mêmes stocks que pour les maisons.
- `construction-plan.ts` porte l'équipe commune (`Crew`) ; l'ordre des maisons et celui de la scierie sont deux classes au-dessus. Les six chantiers de maisons recompilés avec ce découpage sont identiques aux fichiers validés, identifiants aléatoires mis à part : ces fichiers n'ont pas changé.
- Les trois modèles `works` et leurs variantes lointaines (9 fichiers) laissent la place à 3 fichiers `sawmill-<niveau>-chantier` de 138, 327 et 427 Ko. En vue Régions, une scierie en travaux montre déjà son modèle fini.
- La scierie occupe toute sa case (±1,25). Bâtisseurs et échafaudage vont jusqu'à 1,66 : libre contre une maison, mais **contre une autre scierie ils traversent sa pile de planches**. Limite connue, à juger à la recette.

**Vent.** Le jeu n'en avait pas. `windAt` (`weather.ts`) en calcule un, de 0 à 1, à partir de la météo déjà affichée : une brise portée avec les nuages, renforcée par eux et surtout par la pluie. C'est un **affichage seul** : aucun effet sur la production, rien au serveur ; deux joueurs qui regardent le même endroit au même moment ont le même vent. Les ailes sont un mesh à part (`windmill-sails.ts`) : à l'arrêt sous 0,08, un tour en 4 s par vent maximal, avec 4 s d'inertie ; elles tournent que la scierie produise ou non. Réglage à la main : curseur « Vent » du laboratoire cosmologique, dans le tiroir DEV.

**Horloge corrigée au passage.** L'écart entre l'heure du serveur et celle du poste était recalculé à chaque réaffichage du village sur le **dernier message reçu**, qui pouvait avoir 30 s (lecture différée de la présentation). L'heure du village reculait d'autant : chantiers et trajets en retard, puis fin d'un coup. Constaté à l'écran : une vingtaine de secondes de retard sur un chantier de 240 s. L'écart est désormais mesuré à l'arrivée de chaque message, et la mesure la plus haute est gardée, puisqu'un message arrive toujours après l'instant qu'il porte (`server-clock.ts`).

**Preuves** (23 décembre, dev local, Bressuire).

- Compilateur : aucun contact entre un bâtisseur et une pièce présente ; débordement 1,657 m au plus ; toute pièce est datée, l'ancien niveau est entièrement démonté.
- Raccord : dernière image du chantier et modèle fini comparés pixel par pixel aux trois niveaux, 0 écart (témoin : 0).
- En jeu, par les vraies commandes, dans Chrome sur le portable : construction, passages au niveau 2 et au niveau 3 ; scieries tournées ; aucune image vide à l'achèvement. Après la correction de l'horloge, les niveaux 1 et 2 finissent à l'heure, et l'écart reste entre 17,8 et 17,9 s (vrai écart de ce portable : 18 s).
- Vent, vitesse des ailes : 0 par calme naturel, 0,46 rad/s à 0,3, 1,38 rad/s au maximum ; les trois niveaux de détail au même angle.
- Corrigé grâce à ces essais : à la verticale, une aile entrait de 3 cm dans le toit bas (ailes avancées de 6 cm) ; une partie des ailes était datée avec la cour.

**Mesure avant (`1f5af17`) et après**, clients compilés en production, même portable en Wi-Fi, de nuit, vue reculée avec deux moulins et le chantier 2 → 3 en cours, 28 s par passage, dans l'ordre avant, après, avant, après :

| | Avant | Après |
| --- | --- | --- |
| Village prêt, premier chargement | 10,6 s | 10,9 s |
| Village prêt, caches chauds | 4,9 et 5,2 s | 5,2 et 4,3 s |
| Images de plus de 200 ms pendant ce chargement | 3 et 3 | 4 et 4 |
| Cadence | 59,2 et 59,5 i/s | 58,7 et 59,6 i/s |
| Processeur par image, médiane | 12,0 et 11,6 ms | 12,3 et 13,6 ms |
| Processeur par image, 95e centile | 16,3 et 15,6 ms | 17,2 et 17,7 ms |
| Image la plus longue en jeu | 200 et 117 ms | 117 et 50 ms |
| Images de plus de 100 ms en jeu | 1 et 1 | 1 et 0 |

Coût : 0,3 à 2 ms de processeur par image avec un chantier et deux moulins à l'écran, sans effet sur la cadence. Le budget « aucune image de plus de 100 ms » est dépassé une fois par passage, avant comme après, juste après le recul de la vue ; cause non mesurée. Sur le client de dev, l'achèvement d'un niveau 2 ou 3 coûte une image de 136 à 137 ms ; non mesuré en production.

**Reste à voir** : scène de jour ; fluidité sur le poste de Tristan.

## 10. Hôtel de ville

**Demandé** par Tristan le 23 décembre, après sa recette de la scierie : « lance le chantier animé de l'hôtel de ville ».

**Un seul chantier** : le passage au niveau 2, 600 s au serveur, inchangées. Le niveau 1 est donné à la fondation du village, il n'est jamais construit.

**Récrit le 30 décembre 2026** : l'hôtel de ville devient une « maison commune » aux deux niveaux (ticket #104). Le premier chantier, celui de la halle du marché, est remplacé avec son modèle ; sa description et ses mesures restent dans l'historique de ce fichier.

**L'hôtel de ville reste en service pendant ses travaux** (couchages, portée, allées et venues des habitants) : les murs du rez-de-chaussée sont conservés d'un niveau à l'autre, et l'échafaudage laisse libre le passage devant la porte. Déroulé, en secondes :

| Début | Étape |
| --- | --- |
| 13 | échafaudage dressé, puis dépose du toit et du pignon |
| 92 | dépose de la charpente et du porche |
| 136 | quatre piliers de façade |
| 199 | dalle, poutres et plancher |
| 255 | murs de l'étage |
| 387 | charpente, puis lattes |
| 449 | couverture |
| 532 | pignon et cadran de l'horloge |
| 573 | dépose de l'échafaudage, bancs, porte élargie |

**Choix de l'implémentation** :

- vitrages et aiguilles n'apparaissent qu'à l'achèvement : ils sont réfléchissants ou animés, donc hors du modèle de chantier ;
- pas de brasero propre au bâtiment (décision de Tristan, 30 décembre) ; ceux des rues restent ;
- la porte ne s'élargit qu'à la fin : jusque-là, les habitants passent un par un par l'ancienne ;
- pendant cette dernière étape, un habitant peut traverser les bâtisseurs ;
- la porte est en retrait de 0,56 m sous le porche, aux deux niveaux : les habitants entrent jusqu'au mur.

**Code.** `town-hall-common-house.ts` construit les deux niveaux, `construction-town-hall.ts` porte l'ordre de pose, `roof-opening.ts` l'ouverture du toit.

**Preuves** (30 décembre, dev local).

- Compilateur : 2 896 pièces, aucun contact entre un bâtisseur et une pièce présente ; débordement 1,660 m et 2,910 m, dans les limites ; 2,46 m/s au plus.
- Aucune pièce en l'air, contrôlé deux fois par seconde (test permanent). Un premier contrôle, plus espacé, avait laissé passer quinze pièces, en l'air environ une demi-seconde : l'ordre de pose a été corrigé.
- Passages : la géométrie réelle est sondée sur la largeur d'un habitant, à l'entrée et à la sortie, aux deux niveaux ; dix bûcherons sortent pendant que douze jardiniers entrent sans attente à la porte.
- En jeu, à Bressuire, dans Chrome, à six instants du chantier : l'état « en travaux » était substitué dans la page, sans commande ni changement en base. **Non joués** : la commande réelle et l'achèvement en jeu ; le passage d'habitants à la porte n'a pas été observé à l'écran.

| Fichiers | Avant | Après |
| --- | --- | --- |
| Niveau 1, trois distances | 1,02 Mo | 0,99 Mo |
| Niveau 2, trois distances | 6,09 Mo | 1,20 Mo |
| Chantier | 3,47 Mo | 0,71 Mo |

**Mesures avant et après**, clients compilés en production, portable sur secteur (MX230), même vue de nuit sur l'hôtel de ville :

| | Avant | Après |
| --- | --- | --- |
| Village prêt, première ouverture (une série) | 15,7 s | 12,3 s |
| Village prêt, caches chauds, en alternance | 9,4 et 8,9 s | 8,9 et 8,6 s |
| Durée médiane d'une image, 49 s | 34 et 33 ms | 36 et 31 ms |
| 95e centile | 51 et 50 ms | 63 et 43 ms |
| Image la plus longue | 134 et 125 ms | 130 et 88 ms |
| Images de plus de 100 ms | 3 et 2 | 2 et 0 |

Les cadences se valent, aux variations près. Le dépassement des 100 ms existait avant ce changement.

**Atelier des chantiers.** `/factory-preview.html?domain=construction` montre tous les chantiers avec le moteur du village, un curseur sur leur durée, la lecture à sept vitesses et un accès direct à chaque étape. L'adresse garde le chantier et l'instant (`works`, `t`).

## 11. Tailleur de pierre

**Demandé** par Tristan le 23 décembre, après sa recette de l'hôtel de ville : « lance le chantier animé du tailleur de pierre, en prenant en compte que le tag sur la facade arrière devrait etre fait en dernier, par un villageois rebelle ».

**Un seul chantier** : la construction, 60 s au serveur, inchangées. Jusqu'ici, un tailleur en travaux s'affichait comme une simple caisse en bois. Déroulé, en secondes :

| Début | Étape |
| --- | --- |
| 2 | échafaudage et murs, étage par étage ; un cintre en bois porte chaque arche jusqu'à sa dernière pierre |
| 22 | charpente |
| 27 | couverture |
| 41 | dépose de l'échafaudage, puis bancs et pierres de la cour ; un tréteau reste « oublié » derrière |
| 47 | tout est posé : l'équipe range ses outils, les porteurs s'arrêtent à leur stock |
| 48 à 59 | **le tag** : un sixième villageois (béret, foulard rouge, pinceau et pot) sort de sous le toit, vérifie que personne ne regarde, saute sur le tréteau, peint le noir dans un sens et les couleurs au retour, lève les bras et repart se cacher |

**Choix de l'implémentation, à juger à la recette** : le costume du rebelle, le tréteau oublié, les deux couches, les bras levés. Comme les autres bâtisseurs, ce villageois est un affichage : aucun habitant n'est mobilisé.

**Code.** `construction-stonemason.ts` porte l'ordre de pose et le trajet du rebelle. Le modèle de chantier gagne deux données facultatives, `rebel` (un troisième trajet) et `rest` (la fin du travail de l'équipe), et un rôle de mesh, `paint` : le tag est découvert dans le shader, coup de pinceau après coup de pinceau, sous le pinceau. Les trois modèles fixes `stonemason-1-works*` (0,59 Mo) laissent la place à `stonemason-1-chantier` (0,75 Mo). Les dix chantiers des maisons, de la scierie et de l'hôtel de ville, recalculés avec le code d'avant et celui d'après, sont identiques.

**Preuves** (23 décembre, dev local).

- Compilateur : 1 148 pièces, aucun contact entre un villageois et une pièce présente ; débordement 2,705 m et 2,786 m du centre pour un mur voisin à 2,91 m ; 3,56 m/s au plus (le saut sur le tréteau) ; tag commencé près de trois secondes après la dernière pièce ; le résultat a exactement les sommets du modèle fini, tag compris.
- Raccord : dernière image du chantier et modèle fini, quatre vues, 0, 19, 80 et 3 pixels d'écart sur 1,2 million (témoin : 0).
- En jeu, à Bressuire, dans Chrome sur le portable, de nuit : murs, tag en cours, puis la fin en temps réel ; le rebelle est présent 12 s, puis toute l'équipe s'efface. L'état « en travaux » était substitué par un serveur de contrôle, sans commande ni changement en base. **Non joués** : la commande réelle et la scène de jour.

**Mesure avant (client de l'hôtel de ville) et après**, clients compilés en production, portable en Wi-Fi, même cadre, 60 s qui couvrent les finitions et le tag. « Avant », le chantier était la caisse en bois :

| | Avant | Après |
| --- | --- | --- |
| Village prêt, première ouverture | 4,9 s | 6,7 s |
| Village prêt, caches chauds, deux séries | 4,2 – 4,5 s | 5,0 – 4,5 s |
| Cadence | 59,9 – 59,9 i/s | 59,9 – 60,0 i/s |
| Processeur par image, médiane | 12,6 – 12,2 ms | 13,6 – 12,6 ms |
| Processeur par image, 95e centile | 16,5 – 16,1 ms | 17,5 – 16,4 ms |
| Image la plus longue pendant les 60 s | 67 – 33 ms | 34 – 33 ms |
| Images de plus de 200 ms au chargement | 4 | 4 |

- **Budget dépassé avant comme après** : dans les cinq secondes qui suivent « village prêt », hors des 60 s mesurées, deux images de 117 et 150 ms (budget : 100 ms). La tranche n'y change rien.
- Le portable était nettement plus lent que lors de la mesure du §10 (3,2 ms de médiane) : cause non mesurée. Seul l'écart entre les deux clients se lit ici.
- Le calcul des équipes n'a pas été mesuré à part ; il compte une figurine de plus pendant 12 s, et un test borne ses lectures du terrain.

**Recette de Tristan** : validée le 24 décembre sur dev. **Reste à voir** : la fluidité sur son poste.

## 12. Université

**Demandé** par Tristan le 24 décembre, après sa recette du tailleur de pierre : « lance le chantier animé de l'université ».

**Trois chantiers**, durées du serveur inchangées : construction 600 s, niveau 2 en 1 200 s, niveau 3 en 2 400 s. **Trois équipes de deux bâtisseurs travaillent en même temps**, une par département, chacune occupée jusqu'au bout. Comme à l'hôtel de ville, un niveau ne démonte que ce qui change… et ce que plus rien ne porterait : le perron des mathématiques monte à chaque niveau, donc ce département est presque entièrement repris (92 %). Médecine et géographie gardent l'essentiel : 20 % déposés au plus.

| Département | Niveau 1 | Niveau 2 | Niveau 3 |
| --- | --- | --- | --- |
| Médecine | murs et toit plat du corps principal, puis trois arbres | trois arbres déracinés, façade percée, deux ailes, arbres replantés | toit déposé, étage posé en gardant les ailes |
| Géographie | trois modules côte à côte, puis trois arbres | un arbre déraciné, toit du module central déposé, second étage, arbre replanté | étage du module nord, puis troisième étage du module central |
| Mathématiques | perron et escalier, corps, salle vitrée et sa charpente, portique, un arbre | tout déposé de haut en bas, perron relevé et avancé, murs et étage de plus, salle vitrée et portique remontés | de même, avec les deux annexes |

**Choix de l'implémentation, à juger à la recette** :

- les stocks, les deux porteurs et le tailleur de blocs occupent **la pelouse du campus**, à des places fixes : ni les voisins ni la forêt ne les déplacent ;
- le mur ouest de la médecine est au bord de l'emprise : de ce côté, les planches tiennent sur des consoles, sans poteau, et les bâtisseurs restent face au mur ;
- les vitrages, les braseros du niveau 3 et les monuments scientifiques n'apparaissent qu'à l'achèvement, comme avant.

**Code.** `construction-university.ts` porte l'ordre de pose. Ses bâtisseurs suivent des parcours libres (`Path`), là où ceux des maisons font le demi-tour d'un rectangle ; les deux répondent à la même interface, `Walkway`. Le modèle de chantier gagne deux données facultatives : `crews` (les équipes de plus) et `yard` (des stocks et des porteurs déjà placés à la compilation, donc aucune recherche en jeu). Les trajets de l'université gardent une position sur deux (0,1 s). Les neuf modèles `university-*-works*` (3,72 Mo) laissent la place à trois `university-*-chantier` (0,79, 1,24 et 1,75 Mo). Les onze chantiers des autres bâtiments, recalculés avec le code d'avant et celui d'après, sont identiques.

**Preuves** (24 décembre).

- Compilateur : 3 890, 7 481 et 11 537 pièces ; aucun contact entre un bâtisseur et une pièce présente ; aucun échafaudage dans un arbre ; 2,9 m/s au plus, aucun saut ; plus de 80 % du temps de chaque bâtisseur au travail ; le résultat a exactement les sommets du modèle fini, vitrages à part.
- Débordement : 6,73 m et 7,93 m du centre, pour un mur voisin à 6,66 m et 7,91 m. L'épaule d'un bâtisseur qui se tourne peut donc traverser de sept centimètres un mur collé à l'ouest. Laissé tel quel.
- **Défaut trouvé à l'écran et corrigé** : aux niveaux 2 et 3, 440 et 639 pierres des mathématiques restaient en l'air pendant une bonne partie du chantier. Elles coïncidaient par hasard avec celles du niveau suivant, mais leur assise partait. `construction-support.ts` cherche désormais ce qui tient au sol de proche en proche ; le reste est déposé, puis reposé. Un test le vérifie à 120 instants par niveau ; il échouait avant la correction. Il tolère quelques morceaux de corniche pendant les deux ou trois secondes où leur dalle s'en va.
- **En jeu**, sur le portable du travail, à Bressuire : les trois niveaux regardés à une vingtaine d'instants, presque toujours sous le même angle. La dernière image du chantier se superpose au modèle fini ; seuls les vitrages s'ajoutent.
- **Vraies améliorations** 1 → 2 et 2 → 3, lancées depuis la palette avec des travaux ramenés à une minute : chantier, notification, puis modèle fini sans une image vide. Au lancement, le campus disparaît pendant 0,14 s, le temps de charger le modèle de chantier. Laissé tel quel.

**Mesures** (portable du travail, client de production avant `84f3bdf` et après, trois universités au niveau 3 en chantier à la fois, même vue, 60 s).

| | Avant | Après |
| --- | --- | --- |
| Village prêt à froid, adresses neuves | 3,6 – 2,9 s | 3,2 – 3,2 s |
| Village prêt, caches chauds | 2,5 s | 2,8 s |
| Cadence | 60,0 i/s | 60,0 i/s |
| Processeur par image, médiane | 7,7 ms | 8,0 ms |
| Processeur par image, 95e centile | 11,9 ms | 12,2 ms |
| Image la plus longue pendant les 60 s | 33 ms | 34 ms |

- Le tout premier chargement de la séance, avec le client d'après, a pris 9,4 s ; les suivants, sur des adresses jamais ouvertes, 3,2 s. Cause non mesurée.
- Amélioration 2 → 3 complète en une minute, client de production : 59,7 i/s, image la plus longue 89 ms, à l'achèvement. En version de développement, cette image atteint 120 ms.
- Le calcul des équipes n'a pas été mesuré à part.

**Recette de Tristan** : validée en l'état le 24 décembre sur dev. **Reste à voir** : la fluidité sur son poste. C'était le dernier bâtiment à animer : les jardins n'ont pas de construction à proprement parler, Tristan les laisse en l'état (24 décembre). Tous les chantiers animés sont sur staging (`staging-2026.12.24.1`) et dans `main`.

## 13. Aucune pièce en l'air

**Demandé** par Tristan le 30 décembre, après la correction de l'hôtel de ville : des chantiers physiquement crédibles, sans lévitation. **À valider** : recette de Tristan dans l'atelier des chantiers.

**Relevé avant**, à chaque date de pose ou de dépose :

| Chantier | En l'air |
| --- | --- |
| Scierie 3 | la tour du moulin et son chapeau, montés avant la jupe qui les porte : jusqu'à 122 pièces, 70 s |
| Scierie 2 et 3 | guides de la scie, à la pose puis à la dépose (1,7 s au plus) ; deux pierres du premier rang des murs du moulin |
| Six chantiers de maisons | montants de fenêtre, une cheville de charpente, une pierre, un madrier ou un rondin : 1 ou 2 à la fois, 0,7 s au plus |
| Tailleur de pierre | deux claveaux, une cheville, des clous posés avant leur planche (0,1 s) ; les pierres brutes, voir plus bas |

**Correction.**

- **Moulin** : les murs, la jupe sur quatre étais, puis la tour et son chapeau. L'échafaudage de la tour a ses poteaux hors de l'avant-toit ; son premier plancher est au-dessus de la jupe. Les étais partent avec cet échafaudage.
- **Partout ailleurs** : `settle` (`construction-support.ts`) relit l'ordre de pose de chaque étape. Une pièce que rien ne porte encore cède son tour à la suivante qui tient ; une dépose est lue à l'envers. Les dates de pose et les trajets des bâtisseurs restent en place. L'hôtel de ville et l'université n'y passent pas : leurs fichiers ne changent pas.

**Pierres brutes du tailleur.** Ce n'est pas seulement une tolérance du contrôle : dans le modèle fini, leur point le plus bas est 3 à 5 cm au-dessus de la cour, et 5,5 cm au-dessus du banc. L'aspect fini étant hors du périmètre, l'ordre de pose et le test les considèrent posées 6 cm plus bas (`seated`).

**Preuves** (30 et 31 décembre).

- Tests permanents, dix fois par seconde, sur les six chantiers de maisons, les trois scieries et le tailleur : 0 pièce en l'air. Vérifié aussi à chaque date de pose et de dépose. Contacts, débordement, vitesse et modèle fini : mêmes tests qu'avant, tous verts.
- Durées inchangées. Dans les fichiers recalculés, la géométrie est la même ; seules changent les dates des pièces et la direction du regard des bâtisseurs. Exception : la scierie 3, dont l'échafaudage et les trajets suivent le nouvel ordre. La scierie 1, déjà juste, garde son fichier.
- À l'écran, dans l'atelier des chantiers : le moulin à sept instants, puis une maison de pierre, une maison de rondins, la scierie 2 et le tailleur. **Non joué** : un chantier lancé dans le jeu.
- Aucun code exécuté en jeu n'a changé : pas de mesure de cadence.

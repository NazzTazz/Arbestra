# Trajets entre villages : contrôler le sol une fois, chercher sur une grille

25 décembre 2026, base relue : `e71f3ea`. Ticket [nᵒ 26](https://github.com/NazzTazz/Arbestra/issues/26). Statut : **décisions du §2 validées par Tristan le 25 décembre ; tranche 1 codée le même jour, recette à faire** (§9). Conception (§5) corrigée après une contre-revue (§8).

Suite de R3d ([trajets à 8 directions](SPEC-TRAJETS-8-DIRECTIONS-2026-11-22.md), §8 et §9) et de C4 ([feuille de route 2027](ROADMAP-2027.md), §3). Les trajets à l'intérieur d'un village n'en font pas partie : ils ont [leur spec](SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md).

## 1. Résultat pour le joueur

1. Le temps de trajet d'une offre s'affiche en moins d'une demi-seconde, au lieu de plusieurs secondes. C'est un objectif, à mesurer (§6).
2. Un village entouré de jardins peut encore commercer et explorer.
3. Quand il n'existe vraiment aucun chemin, le jeu le dit. Aujourd'hui il répond « occupé, réessayez », sans fin.

## 2. Décisions

**Déjà validé, inchangé** (décision 25, 30 novembre) : entre deux villages, le serveur calcule un trajet exact et déterministe, une seule fois, à la préparation. Les convois sont visibles de tous.

**Validé le 25 décembre** :

- **Décision 30. Un convoi ou une expédition peut traverser un jardin, en dernier recours.** Aujourd'hui, une parcelle l'arrête comme un mur, alors que les habitants du village la traversent. Même prix que pour les habitants (×30 dans la recherche) : le convoi contourne les jardins dès qu'un autre passage existe. Ce prix ne sert qu'à choisir le chemin ; la durée reste celle de la distance.
- **Décision 31. Les convois et les expéditions coupent en diagonale**, comme les habitants. Sur les trois paires mesurées, le trajet est 9 à 16 % plus court, donc les convois arrivent plus tôt. Une expédition découvre les cases de son chemin : elle en découvrira un peu moins, et pas exactement les mêmes.
- **Décision 32. Le calcul (tranche 1) passe à l'étape 1** de la feuille de route. La table des voyages (tranche 3) reste à l'étape 3.

**Sans changement** : une route posée raccourcit le trajet (0,7), le temps maximum choisi par l'annonce reste la règle, un voyage déjà parti garde son chemin et ses heures.

## 3. Ce qui prend du temps aujourd'hui

### 3.1 La mesure

Base locale `arbestra_load`, géographie de l'alpha, quatre gros villages de bots, poste de Tristan. Étapes d'un devis, par le vrai worker :

| Villages | Distance directe | Temps dans le worker | dont recherche | Résultat |
|---|---|---|---|---|
| 0 → 1, premier devis | 256 | 0,56 s | 0,18 s | 277 cases |
| 0 → 2 | 112 | **17,9 s** | 17,9 s | 665 cases |
| 1 → 2 | 240 | **14,3 s** | 14,1 s | 402 cases |
| 0 → 3 | 192 | **28,8 s** | 28,7 s | aucune réponse, limite atteinte |

À cela s'ajoutent 0,06 à 0,5 s de lectures en base. Lire et vérifier la géographie au premier devis prend 0,35 s : ce n'est pas la cause.

Sur staging, le même devis a pris 2 s en médiane à 10 bots et jusqu'à 74 s sous charge ([test de charge](TEST-DE-CHARGE.md), §16).

### 3.2 Les causes

- **Chaque pas fait contrôler le sol** (eau, pente, rochers, troncs) sur plusieurs points. Un contrôle coûte environ 0,1 ms. Quand un fleuve sépare deux villages, la recherche visite 45 000 à 55 000 cases avant de trouver le tour.
- **Le résultat de ces contrôles se perd trop vite.** Il est gardé par secteur de 32 cases, mais les bâtiments y sont mélangés au sol : poser une maison ou une parcelle périme le secteur et ses voisins, alors que le sol n'a pas bougé.
- **La recherche ne sait pas conclure « aucun chemin ».** Elle recommence au huitième de case, jusqu'à 262 144 points, puis renonce. Le marché traduit ce renoncement par `TRADE_PREPARATION_BUSY`.
- **Une expédition est refaite dès que quoi que ce soit change dans le monde** : `finaliseExpedition` compare une version unique pour tout le monde, là où le marché ne regarde que les secteurs traversés. Lu dans le code, effet non mesuré.

### 3.3 Les villages enfermés

La paire 0 → 3 n'est pas lente, elle est impossible : l'hôtel de ville du village 3 n'atteint que 12 cases, le reste est fermé par ses jardins. En rendant les jardins traversables, les quatre villages atteignent tous les mêmes 87 703 cases.

| Monde | Hôtels de ville | Enfermés aujourd'hui | Enfermés si les jardins se traversent |
|---|---|---|---|
| Base locale de charge | 4 | 1 | 0 |
| Dev (`rc1-dev`) | 6 | 1 | 0 |
| Staging, copie de l'alpha du 10 décembre | 8 | 0 | 0 |
| Staging, villages de bots | 50 | 0 | 0 |

Les deux relevés de staging ignorent l'eau et les pentes : un village fermé à la fois par ses jardins et par un fleuve leur échapperait. L'alpha actuelle n'a pas été relevée.

## 4. L'essai

Même monde, mêmes villages. Le sol de toutes les cases est contrôlé une fois, puis la recherche se fait sur une grille en mémoire, où les bâtiments sont un simple masque.

| Villages | Aujourd'hui | Grille, 4 directions | Grille, 8 directions |
|---|---|---|---|
| 0 → 1 | 0,18 s, 277 cases | 0,06 s, 266 | 0,06 s, 232 |
| 0 → 2 | 17,9 s, 665 | 0,18 s, 636 | 0,25 s, 580 |
| 1 → 2 | 14,1 s, 402 | 0,10 s, 396 | 0,12 s, 364 |
| 0 → 3 | 28,7 s, sans réponse | 0,14 s, **aucun chemin** | 0,46 s, **aucun chemin** |

Recherche seule, sans lecture en base. Les longueurs de la grille partent de la case devant la porte, celles d'aujourd'hui de la porte : quelques cases d'écart viennent de là.

- **Contrôler tout le monde une fois** : 524 288 passages entre cases voisines, 47 à 75 s de calcul sur un cœur.
- **Après un trait de terraformation** de 10 sommets : 144 passages à revoir, 16 ms.
- **Une seule recherche donne la distance vers tous les villages** : 0,08 à 0,36 s.

Un petit prototype, un seul monde, trois paires avec un chemin. Les verdicts n'ont pas été comparés à grande échelle avec la recherche actuelle : c'est un critère de la tranche 1.

### 4.1 Second essai : une grille livrée toute faite

Proposé par la contre-revue (§8), puis essayé. Tous les mondes en service partagent la même géographie, imposée par `context.ts`. La grille du sol nu est donc calculée une fois pour toutes, et chaque monde ne recontrôle que les cases qu'il a modifiées.

| Monde | Modifications | Cases recontrôlées | Temps | Écarts avec la grille calculée en entier |
|---|---|---|---|---|
| Base locale de charge | 80 sommets, 3 arbres | 514 | 0,6 s | **0 sur 131 072** |
| Dev (`rc1-dev`) | 896 sommets, 12 terrasses, 353 arbres | 2 501 | 1,7 s | **0 sur 131 072** |

Le fichier pèse 131 Ko, 19 Ko compressé. Ce temps ne se paie qu'une fois par démarrage du serveur ; ensuite, seules les nouvelles modifications comptent.

## 5. Conception

### 5.1 La grille du sol

- **Contenu** : pour chaque case, ses passages vers l'est, le sud-est, le sud et le sud-ouest, de centre à centre ; un octet par case. Même contrôle qu'aujourd'hui (`canWalkSpawnSegment`), sur le sol seul : eau, pente, rochers, troncs. Ni bâtiment, ni parcelle, ni route.
- **Base livrée dans le dépôt**, produite par un script. Un test de la CI vérifie son empreinte, celle de la géographie et celle des règles du sol : si la physique change sans que le fichier soit refait, la CI échoue.
- **Écarts d'un monde** : à chaque calcul, le worker reçoit déjà les sommets, les terrasses et les arbres modifiés, lus dans un seul instantané de la base. Il les compare à ceux du calcul précédent et oublie les cases autour de ce qui diffère. Une case oubliée est recontrôlée quand une recherche la rencontre, une seule fois.
- **Ni migration, ni table, ni déclencheur** : ce qui périme la grille est la donnée elle-même, donc aucun écrivain du sol ne peut être oublié.
- **Autres mondes** (anciens mondes de test, relief en terrasses) : aucune case connue au départ, chacune est contrôlée à la première rencontre. Aucun monde en ligne n'est dans ce cas (relevé de l'alpha et de staging, 25 décembre).

### 5.2 Le masque

Relu à chaque calcul : emprises et chantiers (fermés), jardins en service (prix ×30, décision 30), jardins en travaux (fermés, comme pour les habitants), accessoires de route (fermés), cases de route (0,7).

Coût mesuré avec 1 062 cases occupées : au plus 0,5 s, pour un chargement qui lit bien davantage. À remesurer avec 25 000 cases, soit une centaine de gros villages.

### 5.3 La recherche

- **Une fonction neuve et courte** pour le marché et les expéditions, dans `packages/contracts` : elle va de centre de case en centre de case, dans 8 directions, sans passer entre deux coins. `village-search.ts` ne convient pas : une seule case d'arrivée, une cible occupée toujours admise, et des points décalés que l'octet ne contient pas.
- **Départ et arrivée** : par les portes des hôtels de ville, plusieurs possibles de chaque côté. Près des extrémités, un raccord fin (huitième de case, 3 cases de rayon) pour une porte étroite ou une cible coincée entre des arbres, seulement si une case proche reste inaccessible autrement.
- **Cible d'une expédition** : refusée si sa case est occupée ou si son centre est pris, comme aujourd'hui.
- **Déterminisme** : mêmes entrées, même chemin ; les égalités se tranchent par coordonnées.
- **Trois réponses** : un chemin, aucun chemin, ou une erreur technique. « Occupé » ne sert plus que pour une vraie attente.
- **« Aucun chemin » veut dire : aucun chemin de case en case.** Un passage plus fin qu'une case, loin des extrémités, n'est plus vu. Sur le dev, 1 459 cases sur 89 135 sont isolées par la grille ; la recherche fine actuelle en atteint 27 sur 150 essayées, à 7 cases au plus, ce que le raccord doit couvrir.
- **Validité** : un chemin trouvé garde les versions de ses secteurs, revérifiées à l'admission, comme aujourd'hui. Les expéditions adoptent cette règle. Un « aucun chemin » n'a pas de secteurs : il est revérifié avec la version du monde, et recalculé si elle a bougé.
- **Clé du cache** : l'empreinte de la grille de base y remplace `HIERARCHICAL_ROUTE_VERSION`.

### 5.4 Ce que les expéditions doivent changer

- `finaliseExpedition` refuse aujourd'hui tout pas en diagonale : sans correction, la décision 31 ferait échouer toutes les expéditions concernées.
- Le rappel d'une expédition mesure le chemin parcouru en pas droits ; il doit compter une diagonale pour √2, sinon le demi-tour est mal placé.
- L'accès à un gisement relevé suit les cases visitées en pas droits, et refuse tout jardin : il doit suivre les diagonales et admettre un jardin en service, sinon le gisement resterait inaccessible après une expédition réussie.
- La fin des travaux d'un jardin ne change pas la version du monde : le contexte gardé en mémoire doit en tenir compte.

### 5.5 Ce qui disparaît

`hierarchical-route.ts`, la recherche au huitième de case à travers le monde, la réparation d'un ancien chemin, le second essai `preferShortest`, les tables `navigation_chunk_crossings` et `navigation_chunk_meshes`. Jusqu'à 900 lignes hors tests, dont quelques fonctions encore utiles à garder.

La tranche C des trajets de village peut supprimer `village-search.ts` : les deux suppressions se font dans le même ticket ([nᵒ 10](https://github.com/NazzTazz/Arbestra/issues/10)).

### 5.6 Le voyage, indépendant de son motif (C4)

Aujourd'hui, `trade_journeys` exige une annonce, et une expédition vit dans `science_activities`. La cible est une table `journeys` :

| Champ | Rôle |
|---|---|
| monde, village propriétaire | qui l'envoie |
| départ, arrivée | un village, ou une case pour une expédition |
| motif, référence | marché, expédition ; plus tard apprenti, convoi d'alliance, escorte |
| nombre d'habitants | qui marche |
| chemin, heure de départ, heure d'arrivée | figés à l'admission |
| départ du retour, retour | facultatifs : un apprenti séjourne, ou reste sur place |
| fin du voyage | toujours remplie : c'est elle qui protège le passage contre une construction |

- Le motif et sa cargaison restent privés ; la position reste publique. C'est la règle actuelle des convois, à confirmer motif par motif.
- Le marché passe le premier. Les expéditions gardent leur stockage actuel tant qu'aucun besoin ne les pousse à en changer : elles n'utilisent que le calcul.
- Rien pour l'interception, l'attaque ou le demi-tour : ces règles n'existent pas encore.
- `population_cohorts.trade_journey_id` rejoint l'affectation unique (C2, étape 2) : C4 vient après.

## 6. Tranches

| Tranche | Contenu | Quand |
|---|---|---|
| **1. Calcul** | Grille livrée, masque, recherche unique, « aucun chemin » dit clairement, expéditions en diagonale ; décisions 30 et 31 | **Étape 1** (décision 32), avant la prochaine mesure sous charge |
| **2. Suppression** | §5.5 | Après la prochaine alpha, avec la tranche C des trajets de village ([nᵒ 10](https://github.com/NazzTazz/Arbestra/issues/10) ; accord de Tristan, 26 décembre) |
| **3. Voyage (C4)** | Table `journeys`, marché déplacé | Étape 3, comme prévu |

**Critères de la tranche 1** :

- **Grille** : reconstituée à partir de la base, elle est identique à la grille calculée en entier, sur un monde modifié (sommets, terrasses, souches, bosquets, défrichage). Une case modifiée ne recontrôle que ses voisines ; une maison ou une parcelle, rien.
- **Chemin chaud** : aucun contrôle du sol pendant une recherche hors des raccords, test déterministe exécuté par la CI.
- **Comparaison** avec la recherche actuelle sur au moins 200 paires tirées au hasard, plus des passages étroits construits exprès : tout trajet trouvé aujourd'hui l'est encore et n'est jamais plus long, hors jardins ; chaque écart est expliqué.
- **Cas à part** : couture du tore, porte étroite, plusieurs portes, village enfermé, jardin en travaux puis terminé, cible occupée, expédition en diagonale puis rappelée, deux calculs identiques.
- **Mémoire** du worker relevée : son tas est limité à 256 Mo.
- **Charge** : §16 du test refait à l'identique, avec les mêmes villages. Objectif, non acquis : devis sous 0,5 s (p95) à 10 bots, sous 1 s à 20. Les lectures en base peuvent devenir la première dépense.

**Idée pour plus tard** : une seule recherche donne la distance à tous les villages. La liste du marché pourrait afficher le temps de trajet de chaque offre sans devis. À décider séparément.

## 7. Limites de l'étude

- Temps relevés sur le poste de Tristan, une fois par paire, avec le serveur de dev en marche. Des ordres de grandeur, pas des valeurs fines.
- Reconstitution vérifiée sur deux mondes, et sur leur état d'un instant : la mise à jour au fil des modifications n'est pas prototypée.
- Le raccord fin aux extrémités et le masque des routes ne sont pas dans le prototype.
- Recherche fine sur les cases isolées : 150 essais tirés au hasard, chacun limité à 6 000 points. Une limite atteinte ne prouve pas qu'il n'y a pas de chemin.

## 8. Contre-revue du 25 décembre

Relecture par un agent neuf, sur [brief](modeles/CONTRE-REVUE-TRAJETS-ENTRE-VILLAGES-2026-12-25.md). Verdict : principe bon, conception à corriger avant de coder. Constats vérifiés dans le code, puis repris ici :

| Constat | Suite |
|---|---|
| La mise à jour par déclencheurs oubliait des écrivains du sol (bosquets de départ, souches, sommets) et demandait des marques par case, à replier et à purger | Abandonnée pour la grille livrée (§4.1, §5.1) |
| `village-search.ts` ne s'étend pas au monde en changeant sa région | Recherche neuve et plus courte (§5.3) |
| Les expéditions refusent les diagonales et mesurent leur rappel en pas droits | §5.4 |
| Un « aucun chemin » ne peut pas être revérifié par secteurs | Version du monde (§5.3) |
| « Aucun chemin » était présenté comme une preuve absolue | Formulation corrigée, passages étroits ajoutés aux tests |
| Rien ne périmait la grille si les règles du sol changent | Empreintes vérifiées par la CI (§5.1) |
| Un voyage sans retour échappait à la protection des passages | Fin du voyage toujours remplie (§5.6) |

## 9. Tranche 1 : ce qui est livré

Code : `grid-route.ts` (recherche), `ground-state.ts` (écarts d'un monde), `navigation-field.ts` (masque), `rc1-ground-grid.ts` (grille livrée, produite par `scripts/build-ground-grid.ts`). Aucune migration.

**Devis complet** en local, par le vrai worker : lecture en base, recherche, et publication sur le monde de charge.

| Monde | Avant (recherche seule) | Après (devis complet) |
|---|---|---|
| Monde de charge, 4 gros villages | 0,2 à 29 s | médiane 0,19 s, maximum 0,29 s |
| Dev, 6 villages | non mesuré | médiane 0,31 s, maximum 0,80 s |
| Premier devis après un démarrage | non mesuré | 0,6 et 1,4 s |

**Comparaison** avec l'ancienne recherche : 203 paires avec le code final, sur deux mondes : 200 ont un chemin pour les deux recherches, 3 pour aucune. Aucun trajet perdu, aucun plus long ; la durée médiane baisse de 16 à 20 %. S'y ajoutent 835 cibles isolées par la grille, près d'un arbre ou d'un rocher : les 69 que l'ancienne recherche atteignait le sont encore, à la même longueur ou moins.

**Mémoire** : 154 et 157 Mo au plus après trente recherches par état du sol, pour une limite de 256 Mo.

**Grille** : un changement des règles de marche ou de la taille des troncs fait échouer la CI. Vérifié en modifiant les deux.

**Reste à faire** : recette de Tristan en local, puis §16 du test de charge sur staging.

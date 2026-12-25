# Trajets entre villages : contrôler le sol une fois, chercher sur une grille

25 décembre 2026, base relue : `e71f3ea`. Ticket [nᵒ 26](https://github.com/NazzTazz/Arbestra/issues/26). Statut : **décisions du §2 validées par Tristan le 25 décembre, rien n'est codé**. La conception (§5) est en contre-revue ; la tranche 1 commence après.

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

Un prototype de 150 lignes, un seul monde, trois paires avec un chemin. Les verdicts n'ont pas été comparés à grande échelle avec la recherche actuelle : c'est la première tâche de la tranche 1.

## 5. Conception

### 5.1 La grille du sol

- **Contenu** : pour chaque case, ses passages vers l'est, le sud-est, le sud et le sud-ouest ; un octet par case, soit 131 Ko pour le monde. C'est le format actuel de `ChunkNavigationCache`, avec les mêmes contrôles (`canWalkSpawnSegment`) : on marche exactement là où l'on marche aujourd'hui.
- **Physique seulement** : eau, pente, rochers, troncs. Aucun bâtiment, aucune parcelle.
- **Rangement** : une ligne par secteur en base, relue par le worker, gardée en mémoire. Le remplissage se fait en tâche de fond, secteur par secteur (environ une demi-seconde chacun), après le déploiement et à la création d'un monde. Tant qu'un passage n'est pas connu, la recherche le contrôle elle-même : le jeu fonctionne pendant le remplissage, à la vitesse d'aujourd'hui.
- **Mise à jour** : seuls les changements du sol (sommets, terrasses, arbres abattus, souches retirées) remettent leurs passages à « inconnu », autour des cases touchées. Les déclencheurs de la migration 046 connaissent déjà ces cases ; il faut y séparer le sol des emprises. À écrire en ajout seul, comme les versions actuelles, pour ne pas créer d'interblocage avec les gisements.

### 5.2 Le masque

Lu à chaque calcul : emprises et chantiers de nivellement (fermés), parcelles (prix ×30, décision 30), accessoires de route (fermés), cases de route (0,7). Les bâtiments de départ et d'arrivée ouvrent leur porte, comme aujourd'hui.

Coût mesuré aujourd'hui avec 1 062 cases occupées : au plus 0,5 s, pour un chargement qui lit bien davantage. À remesurer avec 25 000 cases, soit une centaine de gros villages.

### 5.3 La recherche

- Une seule fonction pour le marché et les expéditions, dans `packages/contracts`, à partir de la recherche à la case de `village-search.ts` (8 directions, pas de passage entre deux coins, point libre dans une case boisée), étendue de la région au monde entier.
- Mêmes entrées, même chemin : les égalités se tranchent par coordonnées.
- Trois réponses : un chemin, aucun chemin (prouvé, toutes les cases accessibles ont été vues), ou une erreur technique. « Occupé » n'est plus utilisé que pour une vraie attente.
- Le chemin trouvé reste gardé avec les versions de ses secteurs, et revérifié à l'admission, comme aujourd'hui. Les expéditions adoptent cette règle à la place de la version unique du monde.

### 5.4 Ce qui disparaît

`hierarchical-route.ts`, la recherche au huitième de case de `route-planner.ts`, la réparation d'un ancien chemin, le second essai `preferShortest`, les tables `navigation_chunk_crossings` et `navigation_chunk_meshes`. Jusqu'à 900 lignes hors tests, dont quelques fonctions encore utiles à garder.

**Attention à l'ordre avec la [tranche C](https://github.com/NazzTazz/Arbestra/issues/10) des trajets de village** : elle doit garder `village-search.ts`, dont cette spec a besoin.

### 5.5 Le voyage, indépendant de son motif (C4)

Aujourd'hui, `trade_journeys` exige une annonce, et une expédition vit dans `science_activities`. La cible est une table `journeys` :

| Champ | Rôle |
|---|---|
| monde, village propriétaire | qui l'envoie |
| départ, arrivée | un village, ou une case pour une expédition |
| motif, référence | marché, expédition ; plus tard apprenti, convoi d'alliance, escorte |
| nombre d'habitants | qui marche |
| chemin, départ, arrivée, retour | figés à l'admission ; retour facultatif (un apprenti reste sur place) |

- Le motif et sa cargaison restent privés ; la position reste publique. C'est la règle actuelle des convois, à confirmer motif par motif.
- Le marché passe le premier. Les expéditions gardent leur stockage actuel tant qu'aucun besoin ne les pousse à en changer : elles n'utilisent que le calcul.
- Rien pour l'interception, l'attaque ou le demi-tour : ces règles n'existent pas encore. Le chemin et ses heures suffisent à les ajouter.
- `population_cohorts.trade_journey_id` rejoint l'affectation unique (C2, étape 2) : C4 vient après.

## 6. Tranches

| Tranche | Contenu | Quand |
|---|---|---|
| **1. Calcul** | Grille, masque, recherche unique, « aucun chemin » dit clairement ; décisions 30 et 31 | **Étape 1** (décision 32), avant la prochaine mesure sous charge |
| **2. Suppression** | §5.4, après une semaine sans retour en arrière | À la suite |
| **3. Voyage (C4)** | Table `journeys`, marché déplacé | Étape 3, comme prévu |

Le ticket prévoyait tout le code à l'étape 3. La mesure du 25 décembre change la donne pour la tranche 1 : le devis de trajet est le premier frein du serveur avec de gros villages, et l'équilibrage de l'étape 1 compte sur un marché qui se régule seul.

**Critères de la tranche 1** :

- comparaison avec la recherche actuelle sur au moins 200 paires tirées au hasard : tout trajet trouvé aujourd'hui l'est encore, jamais plus long hors jardins ; chaque écart est expliqué ;
- aucun contrôle du sol pendant une recherche sur un secteur déjà rempli (test déterministe, exécuté par la CI) ;
- poser une maison ou une parcelle ne périme aucun passage du sol ; un trait de terraformation ne périme que ses voisins ;
- trajets par la couture du tore, porte étroite, village enfermé, deux calculs identiques ;
- §16 du test de charge refait à l'identique, avec les mêmes villages. Objectif : devis sous 0,5 s (p95) à 10 bots, sous 1 s à 20.

**Idée pour plus tard** : une seule recherche donne la distance à tous les villages. La liste du marché pourrait afficher le temps de trajet de chaque offre sans devis. À décider séparément.

## 7. Limites de l'étude

- Temps relevés sur le poste de Tristan, une fois par paire, avec le serveur de dev en marche. Des ordres de grandeur, pas des valeurs fines.
- Aucun prototype de la mise à jour après terraformation, ni du remplissage en tâche de fond.
- Mémoire du worker non mesurée ; la grille elle-même est petite (131 Ko par monde).
- Vieux mondes sans relief (`legacy`) : ils gardent la règle d'une case de destination occupée ; à traiter ou à retirer dans la tranche 1.

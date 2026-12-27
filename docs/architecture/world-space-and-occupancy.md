# Espace mondial et occupation

Statut : **spécification autoritaire implémentée**.

## But

PostgreSQL doit pouvoir décider si une cellule canonique `(world_id, cell_x, cell_y)` est libre, occupée et constructible. Cette vérité est commune aux bâtiments, chantiers et éléments exploitables du monde.

Une cellule vide est implicite : aucune ligne SQL ne doit être créée uniquement pour déclarer de l’herbe libre.

## Coordonnées

- Toutes les entrées sont normalisées modulo `width_cells` et `height_cells` avant lecture ou écriture.
- Distances et voisinages utilisent les plus courts écarts sur le tore.
- `CELL_SIZE` reste exclusivement une échelle Babylon.

## Modèle

### `world_feature_types`

Catalogue minimal : `code`, `blocks_construction`. Les premiers codes seront ajoutés par la génération du monde.

### `world_features`

Une feature est une entité mondiale persistante : `id`, `world_id`, `feature_type_code`, `state`, `variant_seed`, timestamps. Une feature peut occuper plusieurs cellules.

### `world_cell_occupancies`

Empreinte universelle et clairsemée :

- `world_id`, `cell_x`, `cell_y` : clé primaire ;
- `building_id` nullable ;
- `feature_id` nullable ;
- `role` : `anchor`, `extension` ou `body` ;
- contrainte : exactement une référence parmi `building_id` et `feature_id` ;
- clés étrangères garantissant que l’occupant appartient au même monde.

La clé primaire est l’arbitre final : deux transactions ne peuvent jamais réserver la même cellule.

`world_cell_occupancies` remplace `building_cells`. `village_cells` et les cellules libres précréées sont retirées après migration de leurs données.

## Invariants métier

- Toute l’emprise d’un bâtiment est réservée dès le début de sa construction.
- L’extension d’un bâtiment est réservée dans la même transaction que son coût et sa tâche différée.
- Une construction terminée conserve les mêmes occupations ; seul son état métier change.
- Une transaction qui échoue ne laisse ni coût débité, ni tâche, ni occupation.
- Une feature bloquante interdit construction et extension.
- Le client ne décide jamais qu’une cellule est libre.

## Zone constructible d’un village

Une cellule est candidate si :

1. sa distance de Chebyshev torique à au moins une cellule d’emprise d’un bâtiment **terminé** du village est inférieure ou égale à 5 ;
2. son terrain autorise la construction ;
3. aucune occupation n’existe ;
4. elle n’appartient pas à une clairière protégée non attribuée.

Les chantiers occupent leur emprise mais n’étendent pas encore la zone. La zone est dérivée à la lecture et n’est pas persistée.

Le client ne dessine la grille interactive que pour les cellules exposées par cette dérivation. La région de terrain reçue n’est pas implicitement constructible et un clic hors d’une géométrie interactive ne sélectionne aucune cellule.

Grille, voile et plaques des cellules libres sont visibles uniquement en mode construction, sur les cellules `canBuild`. Le fondu Village/Région multiplie l'opacité de base des plaques ; il ne doit pas les rendre visibles hors de ce mode ni remplacer leur transparence par celle des bâtiments.

## Commandes et contrats

- Construire : `POST /api/worlds/:slug/villages/:villageId/buildings` avec `{ buildingType, cellX, cellY }`.
- Améliorer spatialement : le corps contient `{ extensionCellX, extensionCellY }` lorsque requis.
- Les anciennes commandes adressées par `cellId` sont retirées.
- Les cellules exposées au client sont identifiées par leurs coordonnées canoniques ; une clé UI peut être `${cellX}:${cellY}`.

La commande de construction recalcule la zone, vérifie le terrain et tente les occupations dans sa transaction autoritative. Un conflit de clé devient une erreur métier `CELL_OCCUPIED`.

## Migration

1. Créer features et occupations.
2. Copier chaque `building_cell` en occupation avec ses coordonnées actuelles.
3. Faire lire et écrire les services via les occupations.
4. Modifier les contrats et le client.
5. Supprimer `building_cells`, `village_cells` et `buildings.anchor_cell_id` devenus inutiles.

La migration conserve strictement les bâtiments et extensions existants.

## Validation ciblée

- normalisation et distance aux jointures du tore ;
- conflit atomique bâtiment/bâtiment et bâtiment/feature ;
- réservation atomique d’une empreinte multizone ;
- rayon de 8 calculé depuis toute l’emprise des bâtiments en place, améliorations comprises (18 octobre et 27 décembre 2026) ;
- premier chantier non influent mais déjà occupant ;
- Jardin niveau 2 toujours jointif et réservé une seule fois.

## Hors scope

Extraction, terrassement, rendements des gisements, territoire politique, quêtes, spawn, streaming et rendu 3D du tore.


## Pierre épuisée (012)

La position persiste dans `stone_deposits` après suppression de l’occupation. Le snapshot conserve la feature depleted comme trace, qui ne bloque pas `canBuild`. La cellule libérée reste soumise au terrain et aux autres règles de construction. Les commandes recherchent le UUID dans le monde, jamais dans la fenêtre 64×64. Les rochers sont invalidés individuellement par ID/révision, indépendamment du terrain.

## Case de bois occupée jusqu'au défrichage (065)

Depuis l'arbre comme unité de récolte ([spec](../SPEC-BOIS-ARBRE-UNITE.md)), une case de bois reste occupée, donc non constructible, tant qu'il y reste un arbre ou une souche ; seul le retrait de la dernière souche la libère et retire ses troncs de la navigation. Plus de seuil de 10 % ni de repousse ; la conversion 065 réoccupe la case des bosquets libérés sous l'ancien seuil quand elle est encore libre. La section suivante décrit l'ancien modèle.

## Bosquet libéré et défriché (017) — historique

La position persiste dans `woodland_deposits`, même sans occupation. À stock physique ≤10 % du stock initial, l'occupation feature est supprimée ; au-dessus, la repousse réoccupe une case inutilisée. Les chunks en lecture seule projettent cette occupation sans déclencher l'économie des villages. Le booléen autoritatif `blocksCell` conserve la précision du seuil malgré les fractions de repousse.

Une construction autorisée réserve la case puis arrête la repousse sous le même verrou du bosquet. Le défrichage supprime uniquement le bois non réservé et stoppe durablement la repousse ; les missions déjà engagées gardent leur lot. Les protections, terrains, emprises et périmètre historique de construction restent applicables. La propriété future par hôtel de ville le plus proche n'est pas une nouvelle autorisation ni une partition persistante implémentée ici.

## Navigation RC1 dans les bosquets

Décision produit du 11 octobre 2026 : une occupation de bosquet pour la construction n'interdit plus toute sa cellule aux piétons RC1. readRc1Ground() construit un index des troncs naturels non supprimés et des arbres ajoutés ; woodlandTrees() partage la disposition des bosquets ajoutés avec BabylonVillageScene. woodlandPassage() fournit les collisions toriques et les cellules qui nécessitent la grille fine. Les enveloppes adultes restent conservatives pendant récolte/repousse ; retraits persistés, défrichements et terrasses entrent dans la révision géométrique, isolée par monde.

buildTravelNetwork() et refineTravelRoute() reconnaissent ce champ via TravelGround.woodedCells. Sans ce champ, les règles historiques de cellule boisée persistent. Le guide grossier reste une préférence ; l'absence de chemin jusqu'à une ancre locale occupée par son propre bâtiment ne dispense plus de tester sa porte avec le planificateur fin existant. Les refus du planificateur fin restent autoritaires. Les requêtes d'état et les commandes d'exploitation utilisant ce terrain partagent ces capacités. Les occupations SQL et règles de construction ne sont pas relâchées par ce raccord.

Depuis R1 ([trajets à 8 directions](../SPEC-TRAJETS-8-DIRECTIONS-2026-11-22.md) §3 et §6), les chemins des missions de village (bois, pierre, souches, jambes de jardin, science locale) ne passent plus par refineTravelRoute() : planVillageRoute() et planVillageLeg() (`contracts/src/village-search.ts`) cherchent à la case, en 8 directions, sur le maillage par chunk de la physique du sol ; un tronc posé sur le centre d'une case déplace son nœud vers le point libre le plus proche, au huitième. refineTravelRoute() ne sert plus qu'au réseau d'affichage « tous buts », jusqu'à son retrait (R3).

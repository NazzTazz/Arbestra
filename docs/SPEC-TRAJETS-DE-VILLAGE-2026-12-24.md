# Trajets de village : le navigateur dessine, le serveur compte

24 décembre 2026, base relue : `d5820f1`. Statut : **décisions du §2 validées par Tristan** (30 novembre et 24 décembre) ; la conception (§4, §5) est la cible technique, à vérifier contre le code par chaque tranche. **Tranches A et B validées par Tristan le 24 décembre** (recette commune sur le dev local, §5) ; C non commencée, sur son accord.

Cette spec remplace R3 de la [spec des trajets à 8 directions](SPEC-TRAJETS-8-DIRECTIONS-2026-11-22.md) (§8 et §9) pour les trajets de village. Les tranches A et B partent avec la prochaine alpha ; **la tranche C passe après** (Tristan, 26 décembre), pour garder un retour en arrière facile.

## 1. Résultat pour le joueur

1. Les routes automatiques relient l'hôtel de ville aux bâtiments, comme sur l'alpha actuelle.
2. Une récolte, un chantier de bois ou de pierre part toujours : plus de refus « sans chemin ». Si aucun chemin n'est visible, l'habitant va tout droit ou disparaît discrètement et réapparaît sur place.
3. La durée d'un trajet dépend seulement de la distance. Par rapport à l'alpha actuelle, elle est égale ou plus courte (l'alpha compte les pas droits, `travelDuration` = |dx| + |dy| sur son chemin).
4. Les habitants sortent des maisons : un ordre de récolte peut mobiliser quelqu'un qui est chez soi. Après le travail, l'équipe rapporte sa charge à l'hôtel de ville.
5. Les commandes et l'ouverture du village n'attendent plus de calcul de trajet. Le gain se mesure (§6), il n'est pas promis : le SQL a aussi sa part dans la lenteur des commandes.

## 2. Décisions

**Validé le 30 novembre** (décision 25) : les *trajets de village* (récoltes, chantiers, souches, jardins) relèvent de l'affichage, sans vérification d'accessibilité ; les *trajets économiques* (deux villages distincts : convois, expéditions, missions géologiques, combat) restent calculés une fois par le serveur, exacts et déterministes. La voirie est décorative.

**Validé le 24 décembre** :

- **Décision 26. Les sentiers de passage sont abandonnés.** Le navigateur trace les routes automatiques de l'hôtel de ville vers chaque bâtiment, comme sur l'alpha actuelle. Aucun script n'est à lancer sur les données des joueurs.
- **Décision 27. Durée** : une seconde par case à vol d'oiseau, diagonales comprises (un pas en diagonale compte √2), sans effet des routes ni du relief.
- **Décision 28. Pierre** : seul le refus « inaccessible » (`DESTINATION_UNREACHABLE`) disparaît. Hors de portée, clairière protégée et case intérieure restent refusés ; les rendre exploitables sera une tranche à part.
- **Décision 29. Départ des maisons.** Une mission de village ne part pas forcément de l'hôtel de ville : à l'écran, elle peut mobiliser un habitant qui est dans une maison. Après la récolte, il va à l'hôtel de ville.

**Conséquences annoncées** : des douves n'empêchent plus ses propres récoltes ; on peut construire sur le passage d'une équipe partie récolter.

## 3. Existant vérifié

- **Présentation** : `presentation.ts` calcule le réseau « tous buts » à chaque capture dont l'empreinte a changé, même quand le dev affiche les sentiers (`TRAVEL_ROUTES_LEGACY=0`). L'empreinte contient toutes les retouches de terrain du monde. Ce calcul sature dès 5 bots (p95 de 5,5 à 6,8 s, [test de charge](TEST-DE-CHARGE.md) §13).
- **Missions** : `stoneTravelPath` et `commandVillageLegs` cherchent un chemin pour chaque aperçu, chaque admission et chaque fiche de gisement, pendant que la transaction tient le village et ses zones.
- **Navigateur** : il reçoit déjà ce qu'il faut (emprises, codes de terrain, hauteurs, gisements, cases de route), sauf la physique fine du sol. Tous les lecteurs des routes passent par `state.travelRoutes` : fournir la même liste par une autre source ne change ni les braseros, ni les raccords, ni les promenades.
- **Habitants** : le serveur ne rattache un habitant à une maison que pendant son repos (`restBuildingId`) ; un habitant libre n'a pas de maison connue. Les promenades (`idle-tour.ts`) relient déjà deux maisons en suivant leur tronc commun depuis l'hôtel de ville, portes comprises. Le retour à l'hôtel de ville existe déjà.
- **Aspect** : le pavé automatique ne connaît que quatre directions (`road-profile.ts`, `roadTileRects`).
- **Science locale** : le chemin d'un relevé décide des cases découvertes (`travelledCells`). C'est une règle du jeu, pas de l'affichage.
- **Mesure d'un prototype** (24 décembre, Node, grille synthétique, poste de Tristan) : un seul parcours depuis l'hôtel de ville donne le chemin vers toutes les cases en 11 ms (région de 96 cases de côté), 18 ms (128) et 77 ms (256) en médiane, jusqu'à 125 ms au pire. À confirmer sur un vrai village et une machine lente.

## 4. Conception

### 4.1 Un seul réseau pour tout le village

Une fonction pure de `packages/contracts` (`automatic-routes.ts`) fait grandir un réseau depuis la porte de l'hôtel de ville. Les buts sont pris l'un après l'autre, du plus proche au plus lointain ; chacun est raccordé au réseau déjà tracé par le chemin le moins cher. Suivre une route existante coûte 0,7 case, ce qui rassemble les routes en troncs communs. Le résultat est un arbre : deux routes partagent leurs cases jusqu'à l'endroit où elles se séparent.

L'idée de départ, lire toutes les routes dans un seul parcours de la région, a été essayée et écartée : elle dessine des routes parallèles à une case d'écart là où l'alpha n'en a qu'une.

- **Obstacles** : emprises de bâtiment, eau, gisements, hors région, et marche plus raide que la pente piétonne du serveur (`SPAWN_MAX_PEDESTRIAN_SLOPE`), lue sur les hauteurs de la région. Un jardin en service se traverse, au prix fort (`GARDEN_CROSSING_COST`).
- **Déterminisme** : à entrées égales, routes égales pour tous les spectateurs, quel que soit l'ordre des cases reçues ; les égalités se tranchent par coordonnées.
- **Borne** : un tracé par changement réel, jamais par image ni par villageois. Une publication qui ne change ni emprise, ni parcelle, ni gisement, ni terrain, ni route rend le même tableau, après une simple comparaison.
- **Exécution** : dans le fil principal, au moment où l'état est publié. Le Web Worker prévu est abandonné : le coût mesuré (§5) ne le justifie pas, et il imposerait des routes qui arrivent après le village.
- **Bosquets** : une case de bosquet debout coûte 4. La route la contourne si le détour est court, sinon elle la traverse : le navigateur n'a pas la position exacte des troncs, que le serveur utilisait.

### 4.2 Routes automatiques

Tracé en quatre directions, à cause du pavé. Mêmes buts et mêmes aspects que l'alpha : pavé vers les bâtiments ; terre vers les parcelles, la pierre disponible et les bois en cours d'exploitation. Le résultat remplit `state.travelRoutes`. Un but sans chemin n'a pas de route.

Les braseros gardent leur règle et leur identifiant (`auto:X:Y:…`, lié à la case). Une route tracée une case plus loin déplace donc ses braseros : l'écart avec l'alpha se compte dans la tranche A.

### 4.3 Chemins des villageois

Second parcours, en huit directions, qui préfère les cases de route (posées ou automatiques, facteur 0,7) : c'est visuel, la durée n'en dépend pas.

- Le chemin se lit une fois, au départ de l'équipe, pas à chaque image.
- L'allure se cale sur la durée du serveur, comme aujourd'hui. Au-delà d'une allure plafond, l'habitant disparaît en route et réapparaît sur place.
- **Départ d'une maison** (décision 29) : récoltes, bois, pierre et souches. Le navigateur choisit une maison terminée à partir de l'identifiant de la mission : tous les spectateurs voient la même, et un rechargement la retrouve. Une équipe part par paires, une maison par paire. Le chemin remonte de la maison vers le tronc commun, puis redescend vers la cible, sans nouvelle recherche.
- **Départ de l'hôtel de ville** dans les autres cas : aucune maison terminée, maison trop loin pour arriver à l'heure sans dépasser l'allure plafond, ou lot suivant d'un même chantier : l'équipe vient d'y déposer sa charge, ce que le navigateur voit à la quantité déjà livrée (`deliveredAmount`).
- **Heure d'arrivée** : la durée reste celle de la décision 27, comptée depuis l'hôtel de ville. L'habitant sort dès l'ordre donné ; si sa maison est proche, il marche tranquillement et attend sur place au besoin.
- **Jardins** : entre deux parcelles voisines, tout droit ; sinon une recherche courte et bornée ; à défaut, tout droit.
- **Cible hors région** (pierre reconnue au loin) : chemin jusqu'au bord de la région, puis tout droit.
- **Nouvelle construction sur le passage** : l'équipe finit son trajet ; devant une case devenue occupée, elle disparaît et réapparaît après l'obstacle. Le trajet suivant prend le nouveau chemin.

### 4.4 Côté serveur

- Une fonction partagée (`villageTripMs`) donne la durée, sur le tore : `max(|dx|, |dy|) + (√2 − 1) × min(|dx|, |dy|)` secondes, arrondie à la milliseconde, de l'ancre du village à la case cible. C'est aussi la case de l'hôtel de ville dans tous les vrais villages ; seul le village de test « aube » a une case d'écart. Une tournée de jardin additionne ses étapes, 60 s de travail par parcelle et le retour. Aperçu, fiche et admission utilisent la même.
- Les nouvelles missions de village n'enregistrent plus de chemin (`path_cells`, `return_path_cells` et chemins des étapes vides) et ne prennent aucune zone : la ligne du gisement suffit ([verrous](VERROUS-2026-11-04.md) §12).
- Un gisement lointain reste réservé à qui l'a relevé (`hasRecognizedDepositAccess`) ; l'itinéraire n'est plus recherché.
- Le refus « une équipe utilise encore cette emprise » (`ENGAGED_PASSAGE`) ne protège plus que les convois et la science. Depuis le 30 décembre, il ne protège plus que les convois : une expédition ne bloque aucun travail ([spec visiteur](SPEC-VISITEUR-2026-12-29.md), §5).

## 5. Tranches

Chacune est livrable seule, mesurée avant et après, et montrée à Tristan sur le dev.

### Tranche A : routes tracées par le navigateur

- Fonction du §4.1, routes du §4.2 ; la présentation envoie `travelRoutes: []` et ne calcule plus rien. Le NOC, qui utilise la même scène, trace lui aussi ses routes.
- `TRAVEL_ROUTES_LEGACY` et l'affichage des sentiers sortent du parcours ; le comptage des passages s'arrête.
- **Tests** : mêmes routes avec des entrées mélangées ; passage de la couture du tore ; un seul parcours par changement et aucun sur un changement de stock ; but enfermé sans route et sans nouvel essai ; la présentation n'appelle plus le calcul de trajets.
- **Critère visuel** : sur la copie de l'alpha, compter les cases de route et les braseros qui diffèrent de l'affichage actuel, puis recette de Tristan.

**Livré et validé le 24 décembre.**

- Navigateur : `automaticRouteDrawer` est appelé par `applySnapshot` (`App.tsx`) et par `ObservationEntry.tsx`. Ligne « Tracé des routes automatiques » dans les statistiques du tiroir de dev.
- Serveur : `VillagePresentationReader` n'a plus ni exécuteur ni cache de réseaux ; `state(…, 'none')` ne lit plus la voirie de navigation. `TRAVEL_ROUTES_LEGACY` est ignoré.
- Sentiers : le client ne s'abonne plus au flux `desire`. Aucun monde n'inscrit plus la tâche de comptage ; celles qui attendent sont soldées sans rien compter ni se réinscrire. Le script de départ (`desire-start`) est supprimé, il lisait les routes du serveur.
- **Écart avec les routes du serveur**, relevé en lecture seule sur les villages du dev (sans les cases de route posées par les joueurs) :

| Village | Routes (nouveau / serveur) | Cases visibles | dont communes | Braseros | dont communs |
| --- | --- | --- | --- | --- | --- |
| Bressuire | 128 / 128 | 238 / 305 | 166 | 184 / 234 | 155 |
| Clairière | 91 / 91 | 153 / 162 | 150 | 136 / 162 | 120 |
| Essai V2 | 9 / 9 | 46 / 42 | 22 | 12 / 15 | 7 |
| Les Collines | 6 / 4 | 41 / 39 | 20 | 10 / 6 | 2 |
| Test Spawn | 12 / 12 | 78 / 78 | 30 | 14 / 15 | 6 |

  Les buts sont les mêmes, sauf deux bâtiments des Collines que le serveur ne desservait pas. Les cases différentes sont surtout de longues routes isolées, de même longueur mais passant de l'autre côté. Le cœur des villages est presque inchangé, avec moins de routes en double.
- **Coût du tracé** (Node, poste de Tristan à 1,3 GHz) : Bressuire 38 ms la première fois, 14 ms ensuite ; village synthétique de 700 bâtiments, 35 à 50 ms ; publication sans changement, 0,2 ms.
- **Mesures navigateur** (portable du travail, vrai Chrome, Bressuire, clients de production, même API). « Avant » : client précédent, avec les routes que le serveur envoyait.

| | Avant | Après |
| --- | --- | --- |
| Village prêt, caches chauds | 4,8 – 4,4 s | 4,6 – 5,2 s |
| Cadence | 59,9 i/s | 59,7 i/s |
| Processeur par image, médiane (35 s, même fenêtre) | 10,0 ms | 10,2 ms |
| Processeur par image, 95e centile | 16,5 ms | 17,5 ms |
| Image la plus longue pendant 60 s | 50 ms | 50 ms |
| Tracé des routes au chargement | – | 13,7 ms |
| Tracé des routes, publication suivante | – | 0,3 ms |

- **Tests** : écrits par un sous-agent, relus et complétés. Ils ont trouvé deux défauts des routes de bois (une route passant deux fois sur la porte de l'hôtel, une case atteinte par deux côtés) ; la relecture en a trouvé un troisième (une coupe pouvait déplacer une route permanente). Cause commune : la coupe visait les voisines du bosquet. Elle vise maintenant sa case et s'arrête à la première route rencontrée. Sur 20 000 petits villages tirés au hasard, plus aucun cas ; l'ancien code en avait 80 sur 4 000.
- **À l'écran** : les routes aboutissent aux portes et les promeneurs les suivent. Le NOC n'a pas été regardé dans un navigateur. Le gain sur la présentation se mesurera sous charge, sur staging (§6).

### Tranche B : missions sans recherche

- Durée du §4.4 dans tous les aperçus, fiches et admissions ; chemins des villageois et départ des maisons du §4.3.
- Lecteurs à reprendre : `worldActivePaths` (construction, ancrages, conversion des routes), requête des segments de `construction.ts`, `terrain-edits.ts`, `spawn-state.ts`, `remoteTrips` (`reconcile-economy.ts`), `auditTerrainVertices` (il signale aujourd'hui une extraction sans chemin comme un défaut).
- Les motifs `unreachable`, `navigation-budget` et `navigation-busy` ne sont plus produits pour ces missions ; leurs libellés restent pour les chantiers déjà abandonnés.
- **Tests** : durée exacte et identique entre aperçu et admission ; même maison et même position après un rechargement en cours de trajet ; départ de l'hôtel de ville sans maison terminée et au lot suivant d'un chantier ; dépôt toujours à l'hôtel de ville ; récolte acceptée derrière des douves ; refus de pierre conservés ; construction acceptée sur un passage de récolte et toujours refusée sur celui d'un convoi ; mission engagée avant la tranche terminée à son échéance ; nombre de lectures de chemin par image borné à zéro hors départ.

**Livré et validé le 24 décembre.**

- Serveur : durées dans `village-trips.ts` ; aucun chemin cherché ni enregistré pour une récolte, un bois ou une pierre. Le code de recherche reste en place, sans appelant pour ces missions, jusqu'à la tranche C.
- Navigateur : `village-walks.ts` parcourt la région une fois par changement du village, seulement si une équipe en a besoin ; chaque chemin se lit ensuite dans ce parcours. Quatre maisons au plus sont essayées par paire ; au-delà de 1,75 case par seconde, l'habitant réapparaît à son poste à l'heure du serveur.
- **Couverture des maisons**, sur les états du dev : à Bressuire, les 46 cibles ont au moins une maison qui arrive à l'heure ; à Clairière, les 51.
- **Mesures navigateur** (portable du travail, vrai Chrome, Bressuire, clients de production, même API, huit récoltes lancées d'affilée puis une minute de jeu) :

| | Tranche A | Tranche B |
| --- | --- | --- |
| Village prêt, caches chauds | 4,6 s | 4,1 s |
| Images de plus de 200 ms pendant le chargement | 2 (417 ms au plus) | 4 (417 ms au plus) |
| Cadence | 58,2 i/s | 59,1 i/s |
| Processeur par image, médiane et 95e centile | 11,5 et 18,3 ms | 11,2 et 18,2 ms |
| Image la plus longue | 117 ms | 100 ms |
| Personnages et eau, 95e centile par image (relevé du tiroir de dev) | 1,5 ms | 1,0 à 1,2 ms |

- **À surveiller** : au tout premier essai de la B, une image a duré 467 ms, une seconde après huit récoltes. Elle ne s'est pas reproduite en trois essais du même geste, dont deux avec un profil du processeur ; sa cause n'est pas connue. De même, un relevé de la B sur deux donnait une image médiane de 19 ms, contre 13 ms pour la A et pour l'autre relevé de la B.
- **Pas encore vu à l'écran** : une équipe de bois ou de pierre partant par paires (le bassin de pierre du village de dev est en pause). Le parcours vu est celui des jardins. Les temps de commande se mesureront sur staging (§6).

### Tranche C : suppression, après la prochaine alpha

- Sentiers : `desire-paths.ts`, `desire-start.ts` et son script, `desire-routes.ts`, `sync-v2-desire*`, flux `desire`, `pathSource`. Environ 1 200 lignes de code et 2 600 de tests.
- Réseau : `buildTravelNetwork`, `refineTravelRoute`, `network-job.ts`, `network-store.ts`, recherche des étapes de jardin et bancs de mesure associés, dans la mesure où plus rien ne les appelle.
- `village-search.ts` **reste** tant que la science locale l'utilise.
- Migration, au prochain numéro libre : tables des sentiers, `village_travel_networks` et tâche par monde. Les colonnes de chemin des récoltes partent plus tard, une fois passé le délai de retour arrière de l'alpha.

## 6. Mesures avant et après

| Mesure | Où | Attendu |
| --- | --- | --- |
| Présentation à froid et sous charge (2, 5, 10 bots) | staging | aucun calcul de trajet, p95 rapporté |
| Récolte, chantier de bois, chantier de pierre : p50 et p95 | staging | aucun appel au calcul de trajets, p95 rapporté |
| Durée du tracé sur Bressuire | portable du travail, vrai Chrome | aucune image de plus de 100 ms ajoutée |
| Village prêt, images longues sur 60 s, coût des villageois | portable du travail, vrai Chrome | budgets d'AGENTS.md, pas de recul |

**Sur staging, mesuré le 25 décembre 2026** (A et B déployées, [test de charge](TEST-DE-CHARGE.md) §14) : aucun calcul de trajet sur 727 requêtes. Au palier de 10 bots, p95 de la présentation **0,46 s**, contre 5,46 à 6,78 s le 15 novembre. Récolte : médiane 45 ms, p95 123 ms. Sites d'extraction, bois et pierre confondus : médiane 83 ms, p95 313 ms. Mesuré avec des villages neufs.

## 7. Déploiement

- **Onglet resté ouvert** : l'ancien client exige le champ `travelRoutes`, qui reste donc présent et vide jusqu'à la tranche C. Il perd ses routes automatiques jusqu'au rechargement.
- **Missions en cours** : elles gardent leur durée et leur échéance ; le navigateur ignore leur ancien chemin.
- **Alpha** : les migrations 085 à 087, déjà passées en dev et sur staging, s'y appliqueront avec la prochaine version. La migration de la tranche C les nettoiera dans une version suivante.

## 8. Proposé, non tranché

1. **Science locale** (relevés et explorations autour du village) : garder tel quel le chemin du serveur, puisqu'il décide des découvertes. Recommandé.
2. **Villageois dessinés comme les bâtisseurs** (un seul dessin pour tous, membres pliés par la carte graphique) : tranche à part après B, si la mesure le justifie.
3. **Choix de la maison, paires et allure** (§4.3) : proposition technique, à juger à la recette de la tranche B.
4. **Mobiliser aussi un promeneur** là où il se trouve dans la rue : plus tard, si le départ des maisons ne suffit pas.

## 9. Hors périmètre

Trajets économiques (calcul inchangé), zones d'exclusion, carte d'itinéraire, panneau de préférences, gisements refusés pour une autre raison que l'accès, écran de chargement.

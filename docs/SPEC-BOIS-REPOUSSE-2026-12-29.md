# Bois : repousse sur place et fin de la bascule de défrichage

29 décembre 2026. Ticket [#119](https://github.com/NazzTazz/Arbestra/issues/119). Statut : **validé par Tristan le 29 décembre ; tranche A codée le 30 décembre, dans `main` et sur staging depuis le 31 décembre, à valider par sa recette ; tranche B non commencée**. Livraison décidée le 30 décembre : la tranche A part dans une alpha à elle, juste après celle des visiteurs et de la fumée ([#94](https://github.com/NazzTazz/Arbestra/issues/94)).

Le joueur qui revient voit que la forêt a bougé sans lui. Il n'a plus qu'un geste pour couper, un seul outil pour enlever, et ne rencontre plus de souche éternelle.

Cette spec remplace la ligne « Repousse : aucune » et la bascule coupe/défrichage de [SPEC-BOIS-ARBRE-UNITE.md](SPEC-BOIS-ARBRE-UNITE.md). Le reste demeure : arbre de 500, lots de 100, abattage du vrai arbre.

Le texte a été confronté au code le 29 décembre, par lecture seulement : aucun test ni mesure de performance. Le bois de l'alpha a été relevé le même jour (§8).

## 1. Ce qui est décidé

**Décidé par Tristan le 28 décembre** : le bois se renouvelle, lentement ; la pierre ne se renouvelle pas.

**Validé par Tristan le 29 décembre** : les choix du §11. Le reste du document en tire les conséquences techniques ; les rares précisions encore **proposées** sont signalées sur place.

Ces choix remplacent des décisions antérieures :

| Ancienne décision | Nouvelle décision |
|---|---|
| 28 octobre : un arbre coupé ne repousse pas | Il repousse au même emplacement |
| 28 octobre : appui long pour basculer entre coupe et défrichage ([gestes](SPEC-GRAMMAIRE-GESTUELLE.md)) | La bascule disparaît ; les souches s'enlèvent avec l'outil « Détruire » |
| 29 décembre, plus tôt : bouton « Libérer cette case » | Remplacé par « Détruire » |
| 2 octobre : n'importe quel village peut défricher une case à sa portée ([monde](DECISIONS-MONDE.md), [village](DECISIONS-VILLAGE.md)) | La coupe reste ouverte à tous ; le retrait définitif est limité à la portée de construction |

## 2. Règles de jeu

1. **Un seul geste** en mode Exploitation : couper. La bascule par appui long disparaît.
2. **Repousse sur place.** Un arbre épuisé laisse une souche, qui repousse au même emplacement (même gisement, même indice d'arbre). Aucun arbre n'apparaît ailleurs.
3. **Étapes**, comptées depuis l'épuisement du tronc :

   | Âge | Étape | Bois |
   |---|---|---|
   | moins de 2 jours | souche | 0 |
   | de 2 à 8 jours | plant | 0 |
   | de 8 à 28 jours | arbuste | 0 |
   | 28 jours et plus | adulte | 500 |

   Ces durées viennent du relevé (§8) ; la première hypothèse était 2, 6 et 14 jours.

4. **Seul l'adulte se coupe.** Un refus sur une souche, un plant ou un arbuste dit que l'arbre pousse, et quand il sera adulte.
5. **Un tronc abandonné pourrit.** Trois jours après la dernière coupe, un tronc entamé n'est plus du bois : un tronc pourri, une flaque brune, prend sa place. Il ne se coupe pas, et le bois restant est perdu pour tous. Deux jours plus tard, il disparaît et laisse la souche ; la repousse se compte à partir de là.
   - Tant que le tronc n'a pas pourri, tout nouveau lot, de n'importe quel village, relance le délai de trois jours, compté depuis la fin de ce lot.
   - Un lot en route protège le tronc ; un ordre encore en file ne le protège pas.
   - Le pourrissement ne s'arrête plus une fois commencé.
6. **Le retrait est définitif.** Une souche, un plant ou un arbuste détruit ne repousse plus. **Validé par Tristan le 31 décembre** : le tronc pourri se détruit aussi, avec sa souche, puisqu'il ne contient plus de bois. Coût inchangé : un habitant, une minute, plus le trajet.
7. **Un retrait commencé aboutit toujours.** Dès que l'habitant est parti, l'emplacement n'est plus récoltable, même s'il devient adulte pendant le trajet.
8. **Droit de retrait** : l'emplacement doit être dans la portée de construction du village (8 cases), hors clairière protégée. La coupe garde sa portée actuelle (16 cases et gisements reconnus par une expédition).
9. **Construire.** L'occupation d'un bosquet est levée quand tous ses emplacements sont retirés. La case est alors constructible, sauf si un arbre ou une souche d'un bosquet voisin la touche encore. Le refus désigne l'arbre en cause.
10. Une case libérée ne redevient jamais boisée, même après une construction puis une démolition.

## 3. Tranches, gestes et fiches

Deux tranches, pour livrer d'abord ce que les joueurs attendent.

### Tranche A : la repousse

Serveur, synchronisation et rendu : étapes, pourrissement, droit de retrait. La bascule coupe/défrichage reste en place.

- En coupe, troncs pourris, souches, plants et arbustes sont ignorés.
- En défrichage, ils sont désignables comme les souches aujourd'hui. Au-delà de 8 cases, ils n'ont ni cercle ni réaction au toucher (Tristan, 30 décembre) ; la fiche du bosquet dit pourquoi.
- **Cercles de coupe** (Tristan, 30 décembre) : couleur habituelle à portée, ou sur un lieu relevé par un cartographe ; **bleu clair** sur un lieu connu mais trop loin, à faire relever (Géographie 1) ; aucun cercle ni réaction en terres inconnues. Un clic sur un arbre bleu ouvre la fiche du bosquet, qui propose le cartographe. Un glissé n'ouvre jamais de fiche : il coupe les arbres à portée et passe sur les bleus ; s'il n'a croisé que des bleus, une étiquette « Trop loin » flotte sur le premier.
- La fiche du bosquet indique l'étape de chaque emplacement, et la date à laquelle un tronc entamé pourrira.

### Tranche B : « Détruire » enlève les souches

L'outil **Détruire** du mode Construction ([démolition](SPEC-DEMOLITION.md)) désigne aussi les souches, les troncs pourris, les plants et les arbustes. Il remplace la bascule et « Préparer un défrichage ».

- **Cercle d'action** de 0,7 case de diamètre, dessiné au sol autour du curseur. Tout emplacement dont le pied entre dans le cercle est désigné, sur tout le trajet du balayage et pas seulement aux positions relevées du pointeur. La désignation utilise le point au sol non arrondi, celui du cercle dessiné, et examine aussi les cases voisines en diagonale : le point actuel de l'outil est arrondi au huitième de case, et la recherche actuelle ne lit que les quatre voisines directes.
- **Le cercle ne vaut que pour les souches et les jeunes arbres.** Bâtiments, jardins, routes et braseros restent désignés par la case sous le curseur : sinon, longer un mur démolirait la maison voisine.
- **La coupe garde sa portée de 0,15 case** (`WOOD_FOOT_REACH`). Elle avait été réduite de 0,35 à 0,15 le 29 octobre parce qu'un toucher prenait trois arbres ; ici, prendre plusieurs souches est l'effet voulu, et le cercle le montre.
- **Arbres adultes et troncs encore en bois sont épargnés**, et la fiche de l'outil le dit. Vider une forêt demande deux passages : couper, puis détruire les souches.
- **Portée** : au-delà de 8 cases du village, ou en clairière protégée, un emplacement n'est pas marqué et l'outil dit pourquoi.
- **Fiche de l'outil** : elle compte les souches, troncs pourris et jeunes arbres à part, et rappelle qu'un habitant doit venir les retirer.
- **Bornes** : un retrait porte au plus sur 64 bosquets, et la file du bois du village sur 64 bosquets en attente, coupes comprises. L'outil ne marque pas au-delà de la place restante et le dit ; aucun emplacement marqué n'est laissé de côté en silence.
- **Emplacement sans indice serveur** : jamais désigné, car le retrait porterait alors sur tout le bosquet.
- **Même délai d'annulation de 10 s**, mêmes boutons « Annuler » et « Confirmer » que la démolition. Au terme, les bâtiments disparaissent aussitôt ; les souches restent marquées jusqu'au passage de l'habitant. Leur marque est la teinte rouge de l'instance, pas celle de la démolition : après l'envoi, elle reste jusqu'au reçu, puis vient de la file du village. « Annuler » ou un refus l'efface. Ce délai remplace, pour ces retraits, l'annulation de 15 s après le geste, qui reste propre à la coupe.
- La sélection mêle deux commandes du serveur, la démolition et le retrait. Seules les commandes non vides partent, chacune avec son identifiant ; un refus de l'une n'empêche pas l'autre. La démolition répond aussitôt. Le retrait passe par la file des intentions de récolte, et ses refus, arbre par arbre, s'affichent à l'arrivée du reçu.
- **En Exploitation, toucher une souche ou un jeune arbre** dit seulement quand il sera adulte ; toucher un tronc pourri dit que le bois est perdu. Aucune fiche d'emplacement n'est ajoutée.

À supprimer du client : l'appui long, son badge, sa bulle, le cadre rouge du mode et « Préparer un défrichage ».

## 4. Rendu

- Un emplacement montre une seule étape à la fois : le plant remplace la souche. Seule exception, un arbre abattu montre son tronc couché, ou le tronc pourri qui le remplace, **et** sa souche.
- **Tronc pourri** : une flaque brune, plate et irrégulière, à l'endroit et dans l'axe du tronc couché. C'est un modèle à créer, partagé par tous les bosquets et dessiné en instances ; son aspect est validé par Tristan (31 décembre). Il n'a ni halo de coupe ni collision.
- Modèles déjà présents dans le kit : `souche-a`, `souche-b`, `pousse-plant` (0,36), `pousse-arbuste` (0,96) et les adultes. Le client n'utilise pas encore les deux pousses.
- L'étape ne se traduit jamais par un adulte réduit. La variation de taille propre à chaque emplacement s'applique à tous les modèles.
- **Essence et rotation** : la génération 0 garde le calcul actuel (graine du bosquet et ordre dessiné), donc exactement l'apparence d'aujourd'hui. À partir de la génération 1, elles viennent d'un hachage (identifiant du gisement, indice serveur de l'arbre, génération affichée) : même vue pour tous, stable après F5.
- **Pas de décalage de position.** Il séparerait l'arbre visible de son obstacle, de son halo et de sa hauteur de sol.
- **Génération affichée** : `generation` pour l'arbre, son tronc, entier ou pourri, et sa souche ; `generation + 1` dès le stade plant. L'essence change donc quand le plant apparaît, jamais quand l'arbre tombe.
- Les pièces d'un bosquet sont figées à sa construction. Il est reconstruit à l'arrivée d'une première souche (comme aujourd'hui), d'un premier tronc pourri, d'un premier jeune arbre, ou quand la génération affichée d'un emplacement change ; les autres étapes ne modifient que des instances.

## 5. Serveur

### Données

Migration additive sur `woodland_trees` :

- `worked_at` : la plus tardive échéance des lots de la génération en cours ;
- `generation` : entier, 0 par défaut.

Et dans la file :

- chaque part de `designations` porte la date de son geste. La migration crée les parts manquantes, date toutes les parts existantes de la livraison et les marque comme antérieures ;
- une table synchronisée des demandes tombées : village, emplacement, geste, raison, date.

L'état « retiré » reste `stump_removed_at`, pour un plant ou un arbuste comme pour une souche. Pas de colonne `removed` ; `removed_indices` ne concerne que l'installation d'un village.

### Dates déduites de `worked_at`

- **Tronc vidé** : épuisé à `worked_at`.
- **Tronc entamé, sans lot en cours** : tronc pourri à `worked_at` + 3 jours, bois disponible nul dès cet instant ; souche à `worked_at` + 5 jours. Cette seconde date est sa date d'épuisement.
- L'âge d'une étape se compte depuis la date d'épuisement.

Les villages débitent leurs lots séparément, parfois en retard ou dans le désordre : chaque débit garde la plus tardive des échéances, jamais la dernière écrite. À la lecture, les lots dus mais pas encore débités comptent comme coupés, avec leur propre échéance. Un emplacement ne redevient récoltable, et ne peut être retiré, qu'après leur débit : tant que `reserved_amount` n'est pas nul, le retrait attend. Une ligne sans `worked_at` est datée de `updated_at` : ce repli ne sert qu'aux cas imprévus, car la migration date toutes les lignes existantes (§7).

### Étape

Une fonction pure de `packages/contracts` donne l'étape, tronc pourri compris, et le bois disponible à partir de l'arbre et d'un instant. Le serveur l'appelle avec la borne économique de la transaction. La lecture n'écrit rien et aucune tâche planifiée n'est ajoutée.

### Réservation d'un arbre repoussé

Dans la même transaction, sous le verrou de la case, le premier lot :

1. vérifie que la case n'est pas libérée (`cleared`), que l'arbre est adulte, n'est pas retiré et n'a aucun retrait en cours, quel que soit le village ;
2. remet l'arbre à 500, ajoute 1 à `generation` et met `felled_at` et `worked_at` à l'instant du lot ;
3. **ajoute au `remaining_amount` de la case ce que l'arbre regagne**, puis y réserve le lot : 500, ou 500 moins le bois perdu si le tronc avait pourri, car la case le comptait encore.

La case garde la somme de ses arbres : sans l'étape 3, une case épuisée refuserait le lot et la transaction échouerait. `initial_amount` ne change pas ; `cut_amount` continue de croître.

### Bois perdu par pourrissement

Rien n'est écrit quand un tronc pourrit, ni quand le tronc pourri disparaît. Son reste sort des comptes à la première action suivante :

- la réservation de l'arbre repoussé, ci-dessus ;
- le départ d'un retrait : il met d'abord l'arbre à 0, avance `worked_at` à la date d'épuisement déduite (`worked_at` + 5 jours, sans dépasser l'instant du départ) et retire ce reste de la case. Un tronc pourri devient donc une souche dès le départ de l'habitant. Le débit d'un retrait exige en effet un arbre à 0 et échouerait sinon.

Ce bois n'est crédité à personne et n'entre pas dans `cut_amount`. Une réservation sur un tronc pourri est refusée comme sur une souche, sous le verrou de la case.

### Vue `resource_deposits`

Elle retire le reste des troncs pourris, dès leur pourrissement, diminué de leurs lots dus non débités, que la vue soustrait déjà, et ajoute 500 par arbre repoussé, avec les mêmes exclusions que la réservation et la même horloge que les lots dus. Elle doit garder la forme aplatie de la migration 067 : une sous-requête scalaire, pas une jointure de plus. L'`EXPLAIN` avant/après va dans la PR.

### Verrous et navigation

- Ordre inchangé : village, gisements par UUID, arbres.
- Le réseau de trajets ne change qu'au retrait d'un emplacement. La repousse ne l'invalide pas.

### Files et mode `clear`

- `clear` reste le mécanisme du serveur, pour la bascule en tranche A, puis pour « Détruire » en tranche B.
- Les ordres déjà en file à la livraison vont à leur terme, y compris hors de la nouvelle portée : la marque « antérieure » vaut à l'admission comme au départ.
- Un `clear` envoyé par un ancien client suit les nouvelles règles de droit.
- **Arbre désigné un par un en `clear`** : son étape à la date du geste décide.
  - S'il portait du bois (bascule de la tranche A, ordres déjà en file), il est coupé puis sa souche est retirée ; s'il a pourri entre-temps, il est seulement retiré.
  - **Validé par Tristan le 30 décembre** (tranche A) : si le village n'a pas ou plus le droit de le retirer, l'ordre vaut une coupe. L'arbre coupé quitte la file quand il est de nouveau adulte, sans ligne au Grimoire ; sinon il serait recoupé tous les 28 jours, sans fin.
  - S'il était tronc pourri, souche, plant ou arbuste et qu'il est devenu adulte, la demande tombe et l'arbre reste. **Décidé par Tristan le 31 décembre** : l'Oracle le dit au joueur dans une bulle, à partir de la table des demandes tombées. Une phrase par raison (bois pourri, arbres devenus adultes), quel que soit le nombre de bosquets, puis rien pour ce qui tombe dans les 24 heures. Rien ne va au Grimoire, réservé à l'historique important du village.
- **Ordre sur la case entière** : il coupe les arbres puis retire leurs souches.
- **En tranche B**, le serveur refuse tout nouveau `clear` sur un adulte ou un tronc encore en bois à sa réception, et tout `clear` qui ne nomme pas ses arbres. Un arbuste devenu adulte pendant les 10 s n'est donc jamais coupé par « Détruire ».
- **Coupe en file sur un tronc qui a pourri** : la demande tombe aussi, avec la même ligne.
- **Coupe en file** : elle vaut pour les arbres présents au moment du geste. Un arbre épuisé après ce geste n'est pas recoupé quand il repousse. La file doit pour cela retenir la date du geste, qu'elle ne garde pas aujourd'hui.

## 6. Synchronisation

Le journal ne signale que des écritures, et une étape change sans écriture. Le serveur envoie donc des dates, pas des étapes :

- chaque arbre reçoit `workedAt` et `generation`, et l'indication d'un lot ou d'un retrait en cours ;
- le client calcule l'étape avec la fonction partagée et l'heure du serveur, qu'il connaît déjà ;
- il recalcule aussi le bois disponible de la case : sinon ni halo, ni toucher, ni fiche ne proposeraient un arbre repoussé ;
- il programme une seule échéance, étape ou pourrissement, la prochaine parmi les bosquets chargés, sans parcours à chaque image.

Le schéma actuel refuse les champs inconnus : client et serveur se livrent ensemble, et le comportement d'un onglet resté ouvert sur l'ancienne version est à vérifier.

## 7. Alpha

- **La migration écrit `worked_at` sur toutes les lignes existantes**, souches et troncs : date de livraison, plus 0 à 3 jours selon un hachage de l'emplacement. Sans cela, les souches d'octobre seraient adultes dès la livraison, et les troncs entamés auraient déjà pourri. L'étalement évite que toute la forêt change le même jour.
- Les joueurs ont donc au moins trois jours après la livraison pour finir les troncs entamés actuels.
- Un test sur une base copiée de l'alpha le prouve avant la livraison.
- Aucun stock de village n'est modifié.
- Le changelog annonce que les souches laissées dans les villages redeviendront des arbres, et qu'un tronc abandonné pourrit en trois jours, bois perdu.

## 8. Équilibrage

Relevé de l'alpha du 29 décembre 2026, en lecture seule, huit villages :

| | |
|---|---|
| Bois restant | 5,82 millions sur 7,52 (77 %) |
| Souches | 3 030, et 296 emplacements retirés |
| Arbres par bosquet | 7,6 en moyenne |
| Troncs entamés | 121, pour 25 300 bois ; aucun touché depuis le 29 octobre, date de la conversion en arbres |
| Coupe, semaine record (octobre) | 104 000 bois par jour, cinq villages |
| Coupe moyenne d'un village, les semaines où il coupe | 11 400 bois par jour |
| Pierre restante | 36 600 sur 90 400 ; 38 gisements épuisés sur 60 |

Bois rendu si chaque souche actuelle était recoupée dès qu'elle est adulte :

| Adulte à | Monde entier, par jour |
|---|---|
| 7 jours | 216 000 |
| 14 jours | 108 000 |
| 28 jours | 54 000 |

- À 14 jours, la repousse suivrait même la semaine record : le bois serait illimité en pratique. D'où le choix de 28 jours, soit environ 18 bois par jour et par arbre.
- L'ancienne repousse rendait déjà 500 par arbre en 14 jours sur les mondes RC1, dont l'alpha. La comparaison à 300 par case ne valait que pour les anciens mondes procéduraux.
- Le plant et l'arbuste arrivent tôt : la forêt bouge vite à l'écran, le bois revient lentement.

Les durées sont des constantes de `packages/contracts`, recopiées dans la vue SQL : les revoir demande aussi une migration de la vue. Le plafond de 8 chantiers se traite dans le ticket [#40](https://github.com/NazzTazz/Arbestra/issues/40), dont l'argument « le bois ne repousse pas » ne tiendrait plus.

## 9. Tests

- Souche à J+1, plant à J+3, arbuste à J+9, adulte à J+28, sans aucune écriture.
- Coupe refusée sur souche, plant et arbuste ; acceptée sur un adulte repoussé.
- Case entièrement épuisée, repoussée, recoupée jusqu'aux souches, sur deux générations : le total de la case égale toujours la somme de ses arbres.
- Deux villages réservent le même arbre repoussé, avec barrière et attente PostgreSQL observée.
- Retrait commencé avant J+28 et fini après, pendant qu'un autre village tente de couper : la coupe est refusée, le retrait aboutit.
- Trois lots de villages différents débités dans le désordre : la date d'épuisement est la plus tardive échéance.
- Tronc entamé : bois à J+2, tronc pourri à J+4, souche à J+6, arbre adulte 28 jours après la disparition du tronc pourri, sans aucune écriture.
- Coupe refusée sur un tronc pourri, et bois disponible de la case réduit dès J+3.
- Tronc recoupé à J+2 : le délai repart de la fin du lot ; un lot parti à J+2 et fini après J+3 est livré en entier.
- Tronc pourri détruit, et tronc pourri puis repoussé et recoupé : le total de la case reste juste, le bois perdu n'est crédité à personne.
- Retrait d'une souche ou d'un tronc pourri qui porte un lot dû et non débité d'un autre village : il attend le débit, puis aboutit.
- Tronc pourri qui porte un lot dû non débité : total de la case exact, jamais négatif.
- La vue et la fonction partagée donnent le même bois juste avant et juste après chaque échéance.
- Coupe d'un tronc à l'instant où il pourrit, contre le retrait d'un autre village, avec barrière.
- Migration sur une copie de l'alpha : aucune souche adulte, aucun tronc pourri à la livraison.
- Emplacement retiré, puis case construite et démolie : aucune repousse.
- Retrait refusé au-delà de 8 cases ; coupe toujours permise à 16.
- `clear` en file avant la migration : il se termine.
- Retrait en file devenu sans objet, et coupe en file qui ne reprend pas un arbre repoussé.
- Client connecté sans nouvelle donnée du serveur : étape, halo, toucher et fiche à jour à J+28, et tronc abandonné pourri à J+3.
- « Détruire » : le cercle prend toutes les souches à 0,35 case du trajet et aucune au-delà, y compris dans une case voisine en diagonale, au bord du tore et sur un balayage rapide ; il épargne adultes et troncs en bois, et ne désigne jamais un bâtiment d'une case voisine.
- « Détruire » annulé avant 10 s : aucune des deux commandes n'est envoyée. Une commande refusée n'empêche pas l'autre.
- « Détruire » sur un arbuste reçu adulte par le serveur : refusé, arbre intact.
- « Détruire » sur 65 bosquets, et avec une file du bois presque pleine : aucune marque perdue en silence.
- Adulte désigné par la bascule en tranche A : coupé puis retiré, y compris s'il était en file à la livraison.
- Nombre borné d'emplacements examinés par échantillon de balayage.
- Même essence du plant jusqu'à la fin de l'abattage, et entre deux clients.
- Nombre borné de bosquets redessinés par image quand beaucoup d'étapes tombent ensemble.

Vérification navigateur du parcours et mesures avant/après selon [AGENTS.md](../AGENTS.md), avec un passage d'étape simultané sur une forêt dense. À la livraison, [le guide du joueur](GUIDE-DU-JOUEUR.md) et [l'économie](architecture/economy.md) sont mis à jour.

## 10. Hors de cette tranche

- **Construire directement sur une case boisée** : tranche suivante, avec sa propre spec. Aujourd'hui, un bâtiment est payé et démarre dès la pose, et la terraformation est instantanée et sans villageois : il n'existe aucune phase de préparation à réutiliser. Cette spec devra régler le moment du paiement, la réservation des cases, les lots des autres villages, les pentes, l'annulation, et séparer bâtiment, route et jardin. Les places dépendent du ticket [#37](https://github.com/NazzTazz/Arbestra/issues/37).
- **Colonnes de l'ancienne repousse** (`regrowth_period_ms`, `regrowth_updated_at`) : migration séparée, après cette tranche. Elles entrent encore dans la signature des mondes générés. D'ici là, la nouvelle règle ne les lit pas.
- **Pierre** : elle ne se renouvelle pas. Décidé par Tristan le 29 décembre : des carrières disséminées sur le monde neuf de la bêta ([#151](https://github.com/NazzTazz/Arbestra/issues/151)), et 250 pierres réservées aux débutants chez l'Oracle ([#119](https://github.com/NazzTazz/Arbestra/issues/119)).
- Forêt qui gagne des cases vides, effet de la météo et du soleil, bois partiel sur les jeunes arbres.

## 11. Choix validés par Tristan le 29 décembre

| Choix | Décision |
|---|---|
| Repousse sur place et fin de la bascule | Oui |
| Construire sur une case boisée | Tranche suivante, avec sa propre spec |
| Droit de retrait définitif | Portée de construction, 8 cases |
| Retrait en file sur un arbre devenu adulte | La demande tombe, l'arbre reste |
| Tronc abandonné | Après 3 jours sans coupe, il n'est plus du bois : tronc pourri (flaque brune), non coupable, pendant 2 jours, puis souche |
| Durées des étapes | 2, 8 et 28 jours |
| Enlever les souches | Outil « Détruire », avec un cercle de 0,7 case ; pas de pinceau « Défricher » |
| Arbres adultes et troncs en bois | Épargnés par « Détruire » |
| Livraison | Deux tranches, la repousse d'abord |
| Moment de la livraison (décidé le 30 décembre) | Tranche A dans une alpha à elle, juste après celle des visiteurs et de la fumée ; la place de la tranche B n'a pas été rediscutée |

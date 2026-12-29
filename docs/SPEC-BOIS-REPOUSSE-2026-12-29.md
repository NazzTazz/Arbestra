# Bois : repousse sur place et fin de la bascule de défrichage

29 décembre 2026. Ticket [#119](https://github.com/NazzTazz/Arbestra/issues/119). Statut : **choix principaux validés par Tristan le 29 décembre, rien n'est codé**.

Le joueur qui revient voit que la forêt a bougé sans lui. Il n'a plus qu'un geste pour le bois, et ne rencontre plus de souche éternelle.

Cette spec remplace la ligne « Repousse : aucune » et la bascule coupe/défrichage de [SPEC-BOIS-ARBRE-UNITE.md](SPEC-BOIS-ARBRE-UNITE.md). Le reste demeure : arbre de 500, lots de 100, abattage du vrai arbre.

Le texte a été confronté au code le 29 décembre, par lecture seulement : aucun test ni mesure de performance. Le bois de l'alpha a été relevé le même jour (§8).

## 1. Ce qui est décidé

**Décidé par Tristan le 28 décembre** : le bois se renouvelle, lentement ; la pierre ne se renouvelle pas.

**Validé par Tristan le 29 décembre** : les choix du §11, dont le pourrissement des troncs abandonnés.

Le reste de ce document est **proposé**, notamment les nouvelles durées, les deux tranches et le pinceau « Défricher » (§12).

Ces choix remplacent des décisions antérieures :

| Ancienne décision | Nouvelle décision |
|---|---|
| 28 octobre : un arbre coupé ne repousse pas | Il repousse au même emplacement |
| 28 octobre : appui long pour basculer entre coupe et défrichage ([gestes](SPEC-GRAMMAIRE-GESTUELLE.md)) | La bascule disparaît ; le retrait passe par une fiche |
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

   Ces durées sont **proposées** d'après le relevé (§8) ; la première hypothèse était 2, 6 et 14 jours.

4. **Seul l'adulte se coupe.** Un refus sur une souche, un plant ou un arbuste dit que l'arbre pousse, et quand il sera adulte.
5. **Un tronc abandonné pourrit** (Tristan, 29 décembre). Trois jours après la dernière coupe, un tronc entamé pourrit ; deux jours plus tard, il disparaît et laisse sa souche. Le bois restant est perdu pour tous, et la repousse part de cette disparition. Proposé pour préciser la règle :
   - un tronc pourri se coupe encore pendant ces deux jours, au même rendement ;
   - tout nouveau lot, de n'importe quel village, arrête le pourrissement ; le délai de trois jours repart de la fin de ce lot ;
   - un lot en route protège le tronc ; un ordre encore en file ne le protège pas.
6. **Le retrait est définitif.** Une souche, un plant ou un arbuste retiré ne repousse plus. Coût inchangé : un habitant, une minute, plus le trajet.
7. **Un retrait commencé aboutit toujours.** Dès que l'habitant est parti, l'emplacement n'est plus récoltable, même s'il devient adulte pendant le trajet.
8. **Droit de retrait** : l'emplacement doit être dans la portée de construction du village (8 cases), hors clairière protégée. La coupe garde sa portée actuelle (16 cases et gisements reconnus par une expédition).
9. **Construire.** L'occupation d'un bosquet est levée quand tous ses emplacements sont retirés. La case est alors constructible, sauf si un arbre ou une souche d'un bosquet voisin la touche encore. Le refus désigne l'arbre en cause.
10. Une case libérée ne redevient jamais boisée, même après une construction puis une démolition.

## 3. Tranches, gestes et fiches

**Proposé** : deux tranches, pour livrer d'abord ce que les joueurs attendent.

### Tranche A : la repousse

Serveur, synchronisation et rendu : étapes, pourrissement, droit de retrait. La bascule coupe/défrichage reste en place.

- En coupe, souches, plants et arbustes sont ignorés.
- En défrichage, ils sont désignables comme les souches aujourd'hui. Au-delà de 8 cases, le refus est expliqué.
- La fiche du bosquet indique l'étape de chaque emplacement, et la date de disparition d'un tronc abandonné.

### Tranche B : la fin de la bascule

- **Pinceau « Défricher »** en mode **Construction**, comme celui des routes : balayer des cases met en file la coupe de leurs arbres puis le retrait de leurs souches. Rendre un terrain constructible est un acte de construction ; le mode Exploitation garde son geste unique. Le pinceau remplacerait « Libérer cette case », validé plus tôt : ce bouton n'agissait que sur un bosquet, alors que la bascule en balaie jusqu'à 64.
- **Toucher une souche, un plant ou un arbuste** en Exploitation ouvre la fiche de cet emplacement : son étape, la date à laquelle il sera adulte et « Retirer définitivement ».
- **« Annuler »** pendant 15 s et la teinte rouge restent, pour ces deux actions.

La fiche d'un emplacement est du **travail nouveau** : il n'existe qu'une fiche de bosquet, ouverte par Maj + clic, donc inaccessible au doigt.

À supprimer du client : l'appui long, son badge, sa bulle, le cadre rouge du mode et « Préparer un défrichage ».

## 4. Rendu

- Un emplacement montre une seule étape à la fois : le plant remplace la souche. Seule exception, un arbre abattu montre son tronc couché **et** sa souche.
- Un tronc qui pourrit se distingue d'un tronc frais par sa teinte, sans nouveau modèle ; l'aspect est à valider en recette.
- Modèles déjà présents dans le kit : `souche-a`, `souche-b`, `pousse-plant` (0,36), `pousse-arbuste` (0,96) et les adultes. Le client n'utilise pas encore les deux pousses.
- L'étape ne se traduit jamais par un adulte réduit. La variation de taille propre à chaque emplacement s'applique à tous les modèles.
- **Essence et rotation** viennent d'un hachage (identifiant du gisement, indice serveur de l'arbre, génération affichée) : même vue pour tous, stable après F5. La génération 0 garde exactement l'apparence actuelle.
- **Pas de décalage de position.** Il séparerait l'arbre visible de son obstacle, de son halo et de sa hauteur de sol.
- **Génération affichée** : `generation` pour l'arbre, son tronc et sa souche ; `generation + 1` dès le stade plant. L'essence change donc quand le plant apparaît, jamais quand l'arbre tombe.
- Les pièces d'un bosquet sont figées à sa construction. Il est reconstruit à l'arrivée d'un premier jeune arbre ou d'une nouvelle génération ; les autres étapes ne modifient que des instances.

## 5. Serveur

### Données

Migration additive sur `woodland_trees` :

- `worked_at` : la plus tardive échéance des lots de la génération en cours ;
- `generation` : entier, 0 par défaut.

L'état « retiré » reste `stump_removed_at`, pour un plant ou un arbuste comme pour une souche. Pas de colonne `removed` ; `removed_indices` ne concerne que l'installation d'un village.

### Dates déduites de `worked_at`

- **Tronc vidé** : épuisé à `worked_at`.
- **Tronc entamé, sans lot en cours** : pourri à `worked_at` + 3 jours, disparu à `worked_at` + 5 jours. Cette disparition est sa date d'épuisement.
- L'âge d'une étape se compte depuis la date d'épuisement.

Les villages débitent leurs lots séparément, parfois en retard ou dans le désordre : chaque débit garde la plus tardive des échéances, jamais la dernière écrite. À la lecture, les lots dus mais pas encore débités comptent comme coupés, avec leur propre échéance. Un emplacement ne redevient récoltable qu'après leur débit. Une ligne sans `worked_at` est datée de `updated_at` : ce repli ne sert qu'aux cas imprévus, car la migration date toutes les lignes existantes (§7).

### Étape

Une fonction pure de `packages/contracts` donne l'étape, tronc pourri compris, et le bois disponible à partir de l'arbre et d'un instant. Le serveur l'appelle avec la borne économique de la transaction. La lecture n'écrit rien et aucune tâche planifiée n'est ajoutée.

### Réservation d'un arbre repoussé

Dans la même transaction, sous le verrou de la case, le premier lot :

1. vérifie que l'arbre est adulte, n'est pas retiré et n'a aucun retrait en cours, quel que soit le village ;
2. remet l'arbre à 500, ajoute 1 à `generation` et met `felled_at` et `worked_at` à l'instant du lot ;
3. **ajoute au `remaining_amount` de la case ce que l'arbre regagne**, puis y réserve le lot : 500, ou 500 moins le bois perdu si le tronc avait pourri, car la case le comptait encore.

La case garde la somme de ses arbres : sans l'étape 3, une case épuisée refuserait le lot et la transaction échouerait. `initial_amount` ne change pas ; `cut_amount` continue de croître.

### Bois perdu par pourrissement

Rien n'est écrit quand un tronc disparaît. Son reste sort des comptes à la première action suivante :

- la réservation de l'arbre repoussé, ci-dessus ;
- le départ d'un retrait : il met d'abord l'arbre à 0 et retire ce reste de la case. Le débit d'un retrait exige en effet un arbre à 0 et échouerait sinon.

Ce bois n'est crédité à personne et n'entre pas dans `cut_amount`. Une réservation sur un tronc disparu est refusée comme sur une souche, sous le verrou de la case.

### Vue `resource_deposits`

Elle retire le reste des troncs disparus et ajoute 500 par arbre repoussé, avec les mêmes exclusions que la réservation et la même horloge que les lots dus. Elle doit garder la forme aplatie de la migration 067 : une sous-requête scalaire, pas une jointure de plus. L'`EXPLAIN` avant/après va dans la PR.

### Verrous et navigation

- Ordre inchangé : village, gisements par UUID, arbres.
- Le réseau de trajets ne change qu'au retrait d'un emplacement. La repousse ne l'invalide pas.

### Files et mode `clear`

- `clear` reste le mécanisme du serveur, pour la bascule en tranche A, puis pour « Retirer » et le pinceau en tranche B.
- Les ordres déjà en file à la livraison vont à leur terme, y compris hors de la nouvelle portée.
- Un `clear` envoyé par un ancien client suit les nouvelles règles de droit.
- **Retrait encore en file quand l'arbre devient adulte** : la demande tombe et l'arbre reste. Une ligne du Grimoire le dit au joueur. Un ordre qui portait sur la case entière, lui, coupe l'arbre puis retire sa souche.
- **Coupe en file sur un tronc disparu** : la demande tombe aussi, avec la même ligne.
- **Coupe en file** : elle vaut pour les arbres présents au moment du geste. Un arbre épuisé après ce geste n'est pas recoupé quand il repousse. La file doit pour cela retenir la date du geste, qu'elle ne garde pas aujourd'hui.

## 6. Synchronisation

Le journal ne signale que des écritures, et une étape change sans écriture. Le serveur envoie donc des dates, pas des étapes :

- chaque arbre reçoit `workedAt` et `generation`, et l'indication d'un lot ou d'un retrait en cours ;
- le client calcule l'étape avec la fonction partagée et l'heure du serveur, qu'il connaît déjà ;
- il recalcule aussi le bois disponible de la case : sinon ni halo, ni toucher, ni fiche ne proposeraient un arbre repoussé ;
- il programme une seule échéance, étape ou pourrissement, la prochaine parmi les bosquets chargés, sans parcours à chaque image.

Le schéma actuel refuse les champs inconnus : client et serveur se livrent ensemble, et le comportement d'un onglet resté ouvert sur l'ancienne version est à vérifier.

## 7. Alpha

- **La migration écrit `worked_at` sur toutes les lignes existantes**, souches et troncs : date de livraison, plus 0 à 3 jours selon un hachage de l'emplacement. Sans cela, les souches d'octobre seraient adultes dès la livraison, et les troncs entamés disparaîtraient aussitôt. L'étalement évite que toute la forêt change le même jour.
- Les troncs entamés actuels ont donc au moins trois jours avant de pourrir, et cinq avant de disparaître.
- Un test sur une base copiée de l'alpha le prouve avant la livraison.
- Aucun stock de village n'est modifié.
- Le changelog annonce que les souches laissées dans les villages redeviendront des arbres, et qu'un tronc abandonné pourrit.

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

- À 14 jours, la repousse suivrait même la semaine record : le bois serait illimité en pratique. D'où la proposition de 28 jours, soit environ 18 bois par jour et par arbre.
- L'ancienne repousse rendait déjà 500 par arbre en 14 jours sur les mondes RC1, dont l'alpha. La comparaison à 300 par case ne valait que pour les anciens mondes procéduraux.
- Le plant et l'arbuste arrivent tôt : la forêt bouge vite à l'écran, le bois revient lentement.

Les durées sont des constantes : le code de la tranche A n'attend pas leur choix, la livraison sur l'alpha oui. Le plafond de 8 chantiers se traite dans le ticket [#40](https://github.com/NazzTazz/Arbestra/issues/40), dont l'argument « le bois ne repousse pas » ne tiendrait plus.

## 9. Tests

- Souche à J+1, plant à J+3, arbuste à J+9, adulte à J+28, sans aucune écriture.
- Coupe refusée sur souche, plant et arbuste ; acceptée sur un adulte repoussé.
- Case entièrement épuisée, repoussée, recoupée jusqu'aux souches, sur deux générations : le total de la case égale toujours la somme de ses arbres.
- Deux villages réservent le même arbre repoussé, avec barrière et attente PostgreSQL observée.
- Retrait commencé avant J+28 et fini après, pendant qu'un autre village tente de couper : la coupe est refusée, le retrait aboutit.
- Trois lots de villages différents débités dans le désordre : la date d'épuisement est la plus tardive échéance.
- Tronc entamé : frais à J+2, pourri à J+4, souche à J+6, arbre adulte 28 jours après sa disparition, sans aucune écriture.
- Tronc pourri recoupé à J+4 : le délai repart de la fin du lot ; un lot en route à J+5 est livré en entier.
- Tronc disparu puis retiré, et tronc disparu puis repoussé et recoupé : le total de la case reste juste, le bois perdu n'est crédité à personne.
- Coupe d'un tronc à l'instant de sa disparition, contre le retrait d'un autre village, avec barrière.
- Migration sur une copie de l'alpha : aucune souche adulte, aucun tronc disparu à la livraison.
- Emplacement retiré, puis case construite et démolie : aucune repousse.
- Retrait refusé au-delà de 8 cases ; coupe toujours permise à 16.
- `clear` en file avant la migration : il se termine.
- Retrait en file devenu sans objet, et coupe en file qui ne reprend pas un arbre repoussé.
- Client connecté sans nouvelle donnée du serveur : étape, halo, toucher et fiche à jour à J+28, et tronc abandonné disparu à J+5.
- Même essence du plant jusqu'à la fin de l'abattage, et entre deux clients.
- Nombre borné de bosquets redessinés par image quand beaucoup d'étapes tombent ensemble.

Vérification navigateur du parcours et mesures avant/après selon [AGENTS.md](../AGENTS.md), avec un passage d'étape simultané sur une forêt dense. À la livraison, [le guide du joueur](GUIDE-DU-JOUEUR.md) et [l'économie](architecture/economy.md) sont mis à jour.

## 10. Hors de cette tranche

- **Construire directement sur une case boisée** : tranche suivante, avec sa propre spec. Aujourd'hui, un bâtiment est payé et démarre dès la pose, et la terraformation est instantanée et sans villageois : il n'existe aucune phase de préparation à réutiliser. Cette spec devra régler le moment du paiement, la réservation des cases, les lots des autres villages, les pentes, l'annulation, et séparer bâtiment, route et jardin. Les places dépendent du ticket [#37](https://github.com/NazzTazz/Arbestra/issues/37).
- **Colonnes de l'ancienne repousse** (`regrowth_period_ms`, `regrowth_updated_at`) : migration séparée, après cette tranche. Elles entrent encore dans la signature des mondes générés. D'ici là, la nouvelle règle ne les lit pas.
- **Pierre** : le secours quand elle s'épuise reste à trancher dans le ticket #119. Le relevé le rend plus pressant : la plupart des villages n'ont plus de pierre à portée.
- Forêt qui gagne des cases vides, effet de la météo et du soleil, bois partiel sur les jeunes arbres.

## 11. Choix validés par Tristan le 29 décembre

| Choix | Décision |
|---|---|
| Repousse sur place et fin de la bascule | Oui |
| Construire sur une case boisée | Tranche suivante, avec sa propre spec |
| Droit de retrait définitif | Portée de construction, 8 cases |
| Retrait en file sur un arbre devenu adulte | La demande tombe, l'arbre reste |
| Tronc abandonné | Pourrit après 3 jours sans coupe, disparaît 2 jours plus tard |

## 12. À trancher par Tristan

| Choix | Recommandation |
|---|---|
| Durées des étapes | 2, 8 et 28 jours, au lieu de 2, 6 et 14 |
| Pinceau « Défricher » en mode Construction | Oui, à la place de « Libérer cette case » |
| Livrer en deux tranches | Oui, la repousse d'abord |
| Tronc pourri, avant sa disparition | Encore coupable, et un nouveau lot relance le délai |

# Bois : repousse sur place et fin de la bascule de défrichage

29 décembre 2026. Ticket [#119](https://github.com/NazzTazz/Arbestra/issues/119). Statut : **choix principaux validés par Tristan le 29 décembre, rien n'est codé**.

Le joueur qui revient voit que la forêt a bougé sans lui. Il n'a plus qu'un geste pour le bois, et ne rencontre plus de souche éternelle.

Cette spec remplace la ligne « Repousse : aucune » et la bascule coupe/défrichage de [SPEC-BOIS-ARBRE-UNITE.md](SPEC-BOIS-ARBRE-UNITE.md). Le reste demeure : arbre de 500, lots de 100, abattage du vrai arbre.

Le texte a été confronté au code le 29 décembre, par lecture seulement : aucun test, aucune mesure, aucun relevé de l'alpha.

## 1. Ce qui est décidé

**Décidé par Tristan le 28 décembre** : le bois se renouvelle, lentement ; la pierre ne se renouvelle pas.

**Validé par Tristan le 29 décembre** : les cinq choix du §11. Les durées restent à confirmer après le relevé de l'alpha.

Le reste de ce document est **proposé**, notamment le sort des coupes et des défrichages déjà en file (§5) et l'étalement des souches de l'alpha (§7).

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
   | de 2 à 6 jours | plant | 0 |
   | de 6 à 14 jours | arbuste | 0 |
   | 14 jours et plus | adulte | 500 |

4. **Seul l'adulte se coupe.** Un refus sur une souche, un plant ou un arbuste dit que l'arbre pousse, et quand il sera adulte.
5. **Un tronc entamé ne repousse pas.** Tant qu'il lui reste du bois, il reste au sol et peut être fini par n'importe quel village à portée.
6. **Le retrait est définitif.** Une souche, un plant ou un arbuste retiré ne repousse plus. Coût inchangé : un habitant, une minute, plus le trajet.
7. **Un retrait commencé aboutit toujours.** Dès que l'habitant est parti, l'emplacement n'est plus récoltable, même s'il passe ses 14 jours pendant le trajet.
8. **Droit de retrait** : l'emplacement doit être dans la portée de construction du village (8 cases), hors clairière protégée. La coupe garde sa portée actuelle (16 cases et gisements reconnus par une expédition).
9. **Construire.** L'occupation d'un bosquet est levée quand tous ses emplacements sont retirés. La case est alors constructible, sauf si un arbre ou une souche d'un bosquet voisin la touche encore. Le refus désigne l'arbre en cause.
10. Une case libérée ne redevient jamais boisée, même après une construction puis une démolition.

## 3. Gestes et fiches

- **Glisser** : coupe les adultes et finit les troncs entamés. Souches, plants et arbustes sont ignorés.
- **Toucher un adulte ou un tronc** : le coupe, comme aujourd'hui.
- **Toucher une souche, un plant ou un arbuste** : ouvre la fiche de cet emplacement, avec son étape, la date à laquelle il sera adulte et « Retirer définitivement ».
- **« Libérer cette case »**, sur la fiche du bosquet : coupe tous les arbres puis retire toutes les souches, en un seul ordre. Cette action remplace « Préparer un défrichage » ; elle suit le droit de retrait du §2 et évite de dégager une case souche par souche.
- **« Annuler »** pendant 15 s et la teinte rouge restent, pour ces deux actions.

La fiche d'un emplacement est du **travail nouveau** : il n'existe qu'une fiche de bosquet, ouverte par Maj + clic, donc inaccessible au doigt. La fiche du bosquet doit aussi pouvoir s'ouvrir au doigt, par exemple depuis celle d'un emplacement ou d'un arbre.

À supprimer du client : l'appui long, son badge, sa bulle et le cadre rouge du mode.

## 4. Rendu

- Un emplacement montre une seule étape à la fois : le plant remplace la souche. Seule exception, un arbre abattu montre son tronc couché **et** sa souche.
- Modèles déjà présents dans le kit : `souche-a`, `souche-b`, `pousse-plant` (0,36), `pousse-arbuste` (0,96) et les adultes. Le client n'utilise pas encore les deux pousses.
- L'étape ne se traduit jamais par un adulte réduit. La variation de taille propre à chaque emplacement s'applique à tous les modèles.
- **Essence et rotation** viennent d'un hachage (identifiant du gisement, indice serveur de l'arbre, génération affichée) : même vue pour tous, stable après F5. La génération 0 garde exactement l'apparence actuelle.
- **Pas de décalage de position.** Il séparerait l'arbre visible de son obstacle, de son halo et de sa hauteur de sol.
- **Génération affichée** : `generation` pour l'arbre, son tronc et sa souche ; `generation + 1` dès le stade plant. L'essence change donc quand le plant apparaît, jamais quand l'arbre tombe.
- Les pièces d'un bosquet sont figées à sa construction. Il est reconstruit à l'arrivée d'un premier jeune arbre ou d'une nouvelle génération ; les autres étapes ne modifient que des instances.

## 5. Serveur

### Données

Migration additive sur `woodland_trees` :

- `depleted_at` : date d'épuisement, vide tant qu'il reste du bois ;
- `generation` : entier, 0 par défaut.

L'état « retiré » reste `stump_removed_at`, pour un plant ou un arbuste comme pour une souche. Pas de colonne `removed` ; `removed_indices` ne concerne que l'installation d'un village.

### Date d'épuisement

C'est la **plus tardive échéance** des lots du tronc. Les villages débitent leurs lots séparément, parfois en retard ou dans le désordre : chaque débit conserve la plus tardive des échéances déjà vues, et le dernier l'écrit dans `depleted_at`.

- Un tronc vidé par des lots dus mais pas encore débités se lit comme une souche, datée de la plus tardive de ces échéances. Il ne redevient récoltable qu'après leur débit.
- Une ligne à 0 sans `depleted_at` est datée de `updated_at`.

### Étape

Une fonction pure de `packages/contracts` donne l'étape et le bois disponible à partir de l'arbre et d'un instant. Le serveur l'appelle avec la borne économique de la transaction. La lecture n'écrit rien et aucune tâche planifiée n'est ajoutée.

### Réservation d'un arbre repoussé

Dans la même transaction, sous le verrou de la case, le premier lot :

1. vérifie que l'arbre a 14 jours, n'est pas retiré et n'a aucun retrait en cours, quel que soit le village ;
2. remet l'arbre à 500, vide `depleted_at`, ajoute 1 à `generation` et met `felled_at` à l'instant du lot ;
3. **ajoute 500 au `remaining_amount` de la case**, puis y réserve le lot.

La case garde la somme de ses arbres : sans l'étape 3, une case épuisée refuserait le lot et la transaction échouerait. `initial_amount` ne change pas ; `cut_amount` continue de croître.

### Vue `resource_deposits`

Elle ajoute 500 par arbre repoussé, avec les mêmes exclusions que la réservation et la même horloge que les lots dus. Elle doit garder la forme aplatie de la migration 067 : une sous-requête scalaire, pas une jointure de plus. L'`EXPLAIN` avant/après va dans la PR.

### Verrous et navigation

- Ordre inchangé : village, gisements par UUID, arbres.
- Le réseau de trajets ne change qu'au retrait d'un emplacement. La repousse ne l'invalide pas.

### Files et mode `clear`

- `clear` reste le mécanisme du serveur pour « Retirer » et « Libérer cette case ». Seule la bascule du client disparaît.
- Les ordres déjà en file à la livraison vont à leur terme, y compris hors de la nouvelle portée.
- Un `clear` envoyé par un ancien client suit les nouvelles règles de droit.
- **Retrait encore en file quand l'arbre devient adulte** : la demande tombe et l'arbre reste. « Libérer cette case », elle, le coupe puis retire sa souche.
- **Coupe en file** : elle vaut pour les arbres présents au moment du geste. Un arbre épuisé après ce geste n'est pas recoupé quand il repousse. La file doit pour cela retenir la date du geste, qu'elle ne garde pas aujourd'hui.

## 6. Synchronisation

Le journal ne signale que des écritures, et une étape change sans écriture. Le serveur envoie donc des dates, pas des étapes :

- chaque arbre reçoit `depletedAt` et `generation`, et l'indication d'un retrait en cours ;
- le client calcule l'étape avec la fonction partagée et l'heure du serveur, qu'il connaît déjà ;
- il recalcule aussi le bois disponible de la case : sinon ni halo, ni toucher, ni fiche ne proposeraient un arbre repoussé ;
- il programme une seule échéance, la prochaine parmi les bosquets chargés, sans parcours à chaque image.

Le schéma actuel refuse les champs inconnus : client et serveur se livrent ensemble, et le comportement d'un onglet resté ouvert sur l'ancienne version est à vérifier.

## 7. Alpha

- **Relevé préalable**, en lecture seule : bois et pierre restants, arbres à portée de chaque village, bois coupé par jour.
- La repousse de chaque souche existante démarre entre 0 et 3 jours après la livraison, selon un hachage de son emplacement. Sans cet étalement, toute la forêt changerait d'étape au même instant.
- Aucun stock de village n'est modifié.

## 8. Équilibrage

Les durées 2, 6 et 14 jours sont une **hypothèse**, à confirmer par le relevé du §7.

- Un arbre recoupé dès qu'il est adulte rend 500 en 14 jours, soit environ 36 bois par jour.
- L'ancien réglage rendait 300 par case en 14 jours, soit environ 21 par jour pour la case entière.

La décision se prend sur le bois renouvelé par jour et par village à 7, 14 et 28 jours. Le plafond de 8 chantiers se traite dans le ticket [#40](https://github.com/NazzTazz/Arbestra/issues/40), dont l'argument « le bois ne repousse pas » ne tiendrait plus.

## 9. Tests

- Souche à J+1, plant à J+3, arbuste à J+7, adulte à J+14, sans aucune écriture.
- Coupe refusée sur souche, plant et arbuste ; acceptée sur un adulte repoussé.
- Case entièrement épuisée, repoussée, recoupée jusqu'aux souches, sur deux générations : le total de la case égale toujours la somme de ses arbres.
- Deux villages réservent le même arbre repoussé, avec barrière et attente PostgreSQL observée.
- Retrait commencé avant J+14 et fini après, pendant qu'un autre village tente de couper : la coupe est refusée, le retrait aboutit.
- Trois lots de villages différents débités dans le désordre : la date d'épuisement est la plus tardive échéance.
- Tronc entamé : toujours au sol après 14 jours.
- Emplacement retiré, puis case construite et démolie : aucune repousse.
- Retrait refusé au-delà de 8 cases ; coupe toujours permise à 16.
- `clear` en file avant la migration : il se termine.
- Retrait en file devenu sans objet, et coupe en file qui ne reprend pas un arbre repoussé.
- Client connecté sans nouvelle donnée du serveur : étape, halo, toucher et fiche à jour à J+14.
- Même essence du plant jusqu'à la fin de l'abattage, et entre deux clients.
- Nombre borné de bosquets redessinés par image quand beaucoup d'étapes tombent ensemble.

Vérification navigateur du parcours et mesures avant/après selon [AGENTS.md](../AGENTS.md), avec un passage d'étape simultané sur une forêt dense. À la livraison, [le guide du joueur](GUIDE-DU-JOUEUR.md) et [l'économie](architecture/economy.md) sont mis à jour.

## 10. Hors de cette tranche

- **Construire directement sur une case boisée** : tranche suivante, avec sa propre spec. Aujourd'hui, un bâtiment est payé et démarre dès la pose, et la terraformation est instantanée et sans villageois : il n'existe aucune phase de préparation à réutiliser. Cette spec devra régler le moment du paiement, la réservation des cases, les lots des autres villages, les pentes, l'annulation, et séparer bâtiment, route et jardin. Les places dépendent du ticket [#37](https://github.com/NazzTazz/Arbestra/issues/37).
- **Colonnes de l'ancienne repousse** (`regrowth_period_ms`, `regrowth_updated_at`) : migration séparée, après cette tranche. Elles entrent encore dans la signature des mondes générés. D'ici là, la nouvelle règle ne les lit pas.
- **Pierre** : le secours quand elle s'épuise reste à trancher dans le ticket #119.
- Forêt qui gagne des cases vides, effet de la météo et du soleil, bois partiel sur les jeunes arbres.

## 11. Choix validés par Tristan le 29 décembre

| Choix | Décision |
|---|---|
| Repousse sur place et fin de la bascule | Oui, avec « Libérer cette case » |
| Durées des étapes | 2, 6 et 14 jours, **à confirmer** après le relevé de l'alpha |
| Construire sur une case boisée | Tranche suivante, avec sa propre spec |
| Droit de retrait définitif | Portée de construction, 8 cases |
| Retrait en file sur un arbre devenu adulte | La demande tombe, l'arbre reste |

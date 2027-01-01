# Équilibrage économique : jardins, repas automatiques, Oracle à réserves

24 décembre 2026, base relue : `1e677a5` (`main`). Statut : **direction et réglages du §2.1 validés par Tristan le 24 décembre ; points du §2.2 proposés ; rien n'est codé.** Le 26 décembre, Tristan a décidé que la tranche A passe **après** la prochaine alpha (§6).

Cette spec remplace, une fois livrée, le tarif fixe de la [spec du marché Oracle](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-ORACLE.md), qui ne reste valable qu'au guichet (E10), et la reprise automatique des annonces de la [spec du marché entre joueurs](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-JOUEURS.md). Le reste de ces deux specs est conservé.

## 1. Problème

Aujourd'hui, un Jardin et l'Oracle créent des matières sans limite.

| Fait | Valeur | Source |
|---|---|---|
| Coût d'une parcelle | 50 bois | catalogue `building_level_costs` |
| Production, capacité | 60 carottes/h, 600 | catalogue `building_level_production` |
| Vente à l'Oracle | 60 carottes → 10,5 bois, immédiat, sans plafond | `trade-economy.ts`, `directOracle` ; `market.ts`, `oracleCost` |
| Remboursement d'une parcelle | 4 h 46 | calcul |
| Travail | parcelle pleine : 105 bois par minute d'habitant ; coupe : 10 (hors trajet) | `garden-harvest.ts`, `stone-extractions.ts` |
| Consommation d'un habitant | moins de 3 carottes par jour (deux repas manuels par cycle) | `population/energy.ts` |

Une parcelle produit 1 440 carottes par jour et nourrit environ 500 habitants. Les repas ne peuvent donc rien absorber tant que la production n'est pas réduite.

**Ce qui n'est pas en cause** : l'audit du 24 décembre n'a trouvé ni duplication, ni stock négatif (achats concurrents, annulations contre acceptation, ordres aléatoires concurrents, sur PostgreSQL). Le calcul est exact ; ce sont les règles qui créent de la valeur.

### 1.1 Relevé de l'alpha

24 décembre 2026, lecture seule, villages numérotés. « Carottes » additionne le stock et les parcelles, toutes pleines. « Réserve » compte 9 carottes par jour et par habitant (E2, habitants oisifs), sans nouvelle récolte.

| Village | Carottes | Parcelles | Habitants | Groupes | Réserve |
|---|---|---|---|---|---|
| 1 | 4 359 924 | 524 | 645 | 540 | 751 jours |
| 2 | 4 039 924 | 602 | 2 282 | 1 050 | 197 jours |
| 3 | 1 026 842 | 263 | 167 | 100 | 683 jours |
| 4 | 757 852 | 217 | 602 | 281 | 140 jours |
| 5 | 467 366 | 90 | 642 | 521 | 81 jours |
| 6 | 16 262 | 19 | 57 | 37 | 32 jours |
| 7 | 3 666 | 2 | 20 | 7 | 20 jours |
| 8 | 1 250 | 2 | 40 | 26 | 3 jours |
| **Total** | **10 673 086** | **1 719** | **4 455** | **2 562** | |

- **Les stocks échappent à E1** : au tarif fixe, ils valent encore 1,87 million de bois, sans limite de vente. Annoncer le changement donne à chacun une raison de vendre avant la tranche B ; le guichet (§3.4) borne ces ventes.
- **Les repas n'absorbent pas le surplus** : après E1, les parcelles existantes peuvent produire 247 536 carottes par jour, pour 40 095 à 71 280 mangées. Seul le village 8 connaîtrait la pénurie (E3).
- **Beaucoup de repas à traiter** : au rythme d'un par coucher et par groupe (§4.1), le village 2 en compterait 933 à 1 680 par jour. Une commande rattrape au plus 64 transitions.

## 2. Décisions

### 2.1 Validé par Tristan

| N° | Sujet | Décision |
|---|---|---|
| E1 | Jardins | Production **6 carottes/h** par parcelle, capacité **60**. Une parcelle se remplit toujours en 10 h. |
| E2 | Repas automatiques | Un habitant mange **une carotte par point d'énergie récupéré au repos**. |
| E3 | Pénurie | Sans carotte, le repos dure **deux fois plus longtemps**. Personne ne meurt, ne part ni n'est bloqué. |
| E4 | Prix de l'Oracle | Les taux suivent l'offre et la demande, par des **réserves finies communes au monde**. L'Oracle ne vend que ce qu'il possède. |
| E5 | Réglages de départ | Réserve cible de **20 000 bois** et valeur équivalente pour chaque ressource ; commission **10 %** ; retour vers la cible de **10 % de l'écart par jour** (« caravanes »). |
| E6 | Excès | L'Oracle **refuse d'acheter** une ressource dont il déborde. **Aucun prix plancher.** Ces deux règles ne valent qu'au-delà du guichet (E10). |
| E7 | Annonces | La reprise automatique par l'Oracle après dix minutes est **supprimée**. |
| E8 | Livraison | E1 part seul, en premier ; repas et marché partent ensemble. |
| E9 | Priorité en pénurie | **Les habitants mangent avant les chevaux.** |
| E10 | Guichet | Chaque village peut toujours échanger avec l'Oracle l'équivalent de **400 bois par jour** au tarif actuel (commission 30 %), quel que soit l'état du marché. Le quota se cumule sur **3 jours**. Au-delà, c'est le marché commun. |

**Décidé par Tristan le 28 décembre 2026, à intégrer aux sections 4 et 5 avant de coder :**

- **Un seul repas par jour et par village**, au lieu d'un par coucher et par groupe. E2 et E3 gardent leur intention ; la quantité et l'heure du repas sont à réécrire au §4.
- **Un grenier limite le stock**, et s'améliore ([nᵒ 117](https://github.com/NazzTazz/Arbestra/issues/117)). Les carottes ne pourrissent pas.
- **Les réglages E1, E5 et E10 seront vérifiés** avec une page « ce qui entre, ce qui sort » ([nᵒ 115](https://github.com/NazzTazz/Arbestra/issues/115)).
- **La bêta part sur un monde neuf** : les stocks de l'alpha n'y suivent pas ([nᵒ 22](https://github.com/NazzTazz/Arbestra/issues/22)).

Conservés : le coffre de 2 000 carottes, les 20 carottes par cheval et par jour (D5 de la [spec du transport attelé](SPEC-TRANSPORT-ATTELE-ROUTES-USURE.md)), les stocks déjà accumulés.

### 2.2 Proposé, appliqué par défaut sauf avis contraire

| N° | Sujet | Proposition |
|---|---|---|
| P1 | Seuil de refus | Une vente est refusée si elle porte la réserve au-delà de **4 fois** sa cible. |
| P2 | Parcelles au-dessus de 60 lors du passage à E1 | L'excédent est **versé au stock du village**, sans récolte. Sans cela, le plafonnement à la lecture le détruirait. |
| P3 | Échanges entre joueurs | Rapport de valeur borné entre **1/3 et 3** fois le prix moyen de l'Oracle sur 24 h, vérifié à la publication et à l'acceptation. L'intervalle est élargi s'il le faut pour contenir la valeur de référence (§5.4). |
| P4 | Tolérance de prix | L'interface propose par défaut **2 %** d'écart entre le devis et l'exécution. |
| P5 | Repas manuels | Conservés à l'identique pour les groupes libres et au travail ; retirés pour un groupe au repos, qui a déjà mangé. |
| P6 | Application de E9 | Le prélèvement quotidien des chevaux laisse au village **un jour de repas** pour ses habitants ; les chevaux que le reste ne couvre pas sont affamés. |
| P7 | Guichet dès la tranche A | Livré avec E1, que E8 prévoyait seul. Jusqu'à la tranche B, il borne **seulement la vente de carottes** : 1 600 par jour, 4 800 cumulées. Une nouvelle annonce offrant des carottes n'est plus reprise par l'Oracle : E7, avancé pour cette ressource (§3.4). |

## 3. Tranche A : jardins

### 3.1 Règle

`building_level_production` (`garden`, niveau 1, `carrot`) : `rate_per_hour` 60 → 6, `capacity` 600 → 60. Coût, durée de construction et temps de récolte inchangés.

| | Avant | Après |
|---|---|---|
| Par parcelle et par jour | 1 440 | 144 |
| Remboursement, au prix de départ | 4 h 46 | 48 h |
| Parcelle pleine, bois par minute d'habitant | 105 | 10,5 |
| Chevaux nourris | 72 | 7 |

La récolte d'un jardin rejoint le rendement de la coupe, hors trajet.

### 3.2 Migration

**Ce n'est pas un simple `UPDATE` du catalogue.** La production est calculée à la lecture, depuis `production_updated_at`, avec le taux courant : changer le taux seul réécrirait aussi les heures déjà écoulées. Dans une seule transaction, API et worker arrêtés :

1. solder chaque ligne de `garden_plots` à l'ancien taux et à l'ancienne capacité, jusqu'à une borne commune ;
2. verser au stock `carrot` du village la part au-dessus de 60 (P2), et laisser 60 dans la parcelle, reste à zéro ; inscrire ce versement au [registre des ressources](SPEC-REGISTRE-RESSOURCES-2027-01-01.md) (§5.5, motif `garden-overflow`) ;
3. passer le catalogue à 6 et 60.

Les récoltes en cours gardent leur `reserved_carrots`. Le remplissage initial d'un nouveau jardin vaut un tiers de la capacité lue au catalogue : il passe de 200 à 20 sans changer le code.

Le numéro de migration est le prochain libre au moment du code (088 aujourd'hui, aussi visé par la tranche C des [trajets de village](SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md)).

### 3.3 Tests

- Parcelle vide, partielle, pleine, et remplie depuis plus de 10 h : total parcelle + stock identique avant et après.
- Aucune heure passée comptée au nouveau taux ; une heure après la migration ajoute 6 carottes.
- Récolte engagée avant, terminée après : crédit de la quantité réservée.
- Seconde exécution impossible ou sans effet ; rollback complet sur erreur injectée après l'étape 2.

### 3.4 Le guichet de l'Oracle (E10), d'abord pour les carottes (P7)

**Pourquoi** : le marché de la tranche B peut refuser une ressource à tout le monde, débutants compris (§5.2). Le guichet leur garde toujours un accès. Livré dès la tranche A, il empêche aussi les stocks du §1.1 de se convertir en bois au tarif fixe. Personne ne perd son stock.

**Règle** :

| | Par jour | Cumul, 3 jours |
|---|---|---|
| Valeur offerte | 400 | 1 200 |
| soit en bois ou pierre bruts | 400 | 1 200 |
| soit en bois d'œuvre ou pierre taillée | 266 | 800 |
| soit en carottes | 1 600 | 4 800 |
| Valeur reçue, au plus | 280 | 840 |

- Le quota est **commun à toutes les ressources**, identique pour tous les villages, et se recharge en continu. Un nouveau village commence plein.
- Le tarif est celui d'aujourd'hui (`oracleCost`, coefficient 7/10).
- **Tranche A** : seules les ventes de carottes le consomment. Au-delà, elles sont refusées avec `ORACLE_COUNTER_EMPTY`, la quantité encore acceptée et l'heure où le guichet sera plein. Les autres ventes restent comme aujourd'hui. Le surplus de carottes au-delà de 11 parcelles ne se vend donc plus qu'entre joueurs jusqu'à la tranche B.
- **Tranche B** : toutes les ressources le consomment, et le surplus passe au marché commun (§5.1).

**Conception** :
- **Une seule colonne**, `villages.oracle_counter_full_at` : l'instant où le guichet sera de nouveau plein. La valeur se compte dans l'unité entière du catalogue (carotte 1, brut 4, raffiné 6) : 1 600 unités par jour, soit exactement 54 secondes par unité.
- Dépenser `u` unités à la borne `H` : `plein' = max(plein, H) + u × 54 s`, accepté si `plein' − H ≤ 3 jours`. Pas de reste à conserver, pas de tâche planifiée, et aucun verrou de plus : la ligne du village est déjà prise.
- **Les annonces doivent être couvertes aussi.** Aujourd'hui, l'Oracle reprend après dix minutes une annonce à son tarif, et un village peut en ouvrir vingt : le quota serait contourné. Dès la tranche A, une nouvelle annonce qui offre des carottes n'est donc plus éligible à cette reprise.
- Les annonces déjà ouvertes gardent leurs conditions figées et ne consomment pas le guichet : au plus dix minutes de ventes.
- **Migration** : la colonne rejoint la migration du §3.2 ; tous les guichets commencent pleins.

**Tests** : dernière unité acceptée, une de plus refusée ; recharge après 54 secondes, après un jour, et jamais au-delà de 3 jours ; deux ventes concurrentes du même village ; rejeu d'une commande sans double débit ; refus sans débit du stock ni du guichet ; annonce de carottes non reprise après dix minutes, annonce ancienne honorée.

**Limite assumée** : des comptes complices multiplient le quota.

## 4. Tranche B1 : repas automatiques

### 4.1 Règle

- **Quand** : à chaque **entrée au repos**, volontaire ou par épuisement.
- **Combien** : `ceil(points manquants jusqu'à 10)` carottes par habitant, prélevées d'un coup sur le stock du village.
- **Effet** : les points payés se récupèrent à la vitesse actuelle (10 points en 5 h) ; les autres à la moitié.
- **Stock insuffisant** : le groupe reçoit `floor(stock / membres)` carottes par habitant ; le reste demeure en stock. Les groupes sont servis dans l'ordre d'entrée au repos, puis par ID.
- Une récolte arrivée pendant un repos affamé ne le raccourcit pas : elle sert au suivant.

| Village | Oisif (9 par jour et habitant) | Travail continu (16) | Parcelles |
|---|---|---|---|
| 15 habitants | 133 | 240 | 1 à 2 |
| 50 habitants | 444 | 800 | 4 à 6 |
| 100 habitants | 889 | 1 600 | 7 à 12 |

Le coffre de 2 000 carottes nourrit un village de départ pendant 8 à 15 jours.

### 4.2 Conception

- **État** : `population_cohorts.rest_fed_to`, niveau d'énergie (dans l'unité entière de `energy.ts`) jusqu'auquel le repos est payé. `advanceEnergy` reste une fonction pure du temps : vitesse 44 jusqu'à ce niveau, 22 ensuite. `nextActivityChangeAt` et `millisecondsUntilRested` suivent la même règle.
- **Entrée au repos : une transition économique datée.** Elle dépend du stock à cet instant. Elle rejoint donc `readDueVillageTransitions` et l'ordre commun échéance, ID, type : une récolte créditée une minute avant nourrit, une minute après non.
- **`advanceEnergy` ne franchit plus seule la limite travail ou oisiveté → repos** lors d'une écriture ; elle s'y arrête et la transition prend le relais. C'est le point délicat : un village absent plusieurs jours enchaîne plusieurs cycles, et chacun doit payer son repas dans l'ordre. Chaque cycle insère son successeur, comme les lots d'atelier.
- **Un seul point de passage** pour toutes les entrées au repos : `beginRest`, `releaseWorkers`, geste HUD, fins de chantier. Aucune ne passe plus un groupe au repos sans régler son repas.
- **Réveil** : `population.energy` existe et vise déjà le prochain changement d'activité. Pas de nouvelle tâche.
- **Projections en lecture seule** : elles n'écrivent ni ne débitent. Au-delà d'une entrée au repos non encore réglée, elles supposent un repos lent et ne promettent donc jamais un habitant trop tôt.
- **Groupes** : une scission recopie `rest_fed_to` ; seuls des groupes oisifs fusionnent, leur valeur est nulle.
- **Migration** : les groupes déjà au repos gardent leur vitesse actuelle jusqu'au réveil (`rest_fed_to` au maximum), sans débit rétroactif.

### 4.3 Interface

La fiche Population affiche la consommation par jour, l'autonomie estimée (« 6 jours de carottes ») et l'état **« repos difficile »** des groupes non nourris. Le HUD signale une autonomie inférieure à un jour.

### 4.4 Tests

- Repos complet, partiel et sans carotte : durées exactes de 5 h, intermédiaire et 10 h depuis 0.
- Récolte et entrée au repos à la même minute, dans les deux ordres.
- Dix jours d'absence : même résultat en une réconciliation ou en cent.
- Deux groupes et un stock pour un seul ; stock jamais négatif sous commandes concurrentes.
- Budget de réconciliation atteint au milieu des cycles : reprise exacte, aucun repas payé deux fois.
- Scission pendant un repos payé : conservation des membres et des carottes.

## 5. Tranche B2 : Oracle à réserves

### 5.1 Règle

Chaque monde possède une réserve `R` et une cible `T` par ressource négociable.

| Ressource | Valeur actuelle | Cible de départ |
|---|---|---|
| Bois brut, pierre brute | 1 | 20 000 |
| Bois d'œuvre, pierre taillée | 1,5 | 13 333 |
| Carotte | 0,25 | 80 000 |

Les réserves commencent à leur cible : le premier prix, avant commission, est celui d'aujourd'hui.

**Vendre `q` de A contre B**, en entiers exacts :

```
reçu = floor( R_B × q × 90 / (R_A × 100 + q × 90) )
```

**Acheter exactement `n` de B avec A** (`n < R_B`) :

```
coût = ceil( R_A × n × 100 / ((R_B − n) × 90) )
```

Puis `R_A` augmente de la quantité payée entière, commission comprise, et `R_B` diminue de la quantité livrée. Les arrondis favorisent toujours l'Oracle.

**Guichet et marché commun** (E10) : pour un achat de `n`, le serveur en prend `g` au guichet et `n − g` au marché, en choisissant le `g` qui coûte le moins, dans la limite du quota. Hors arrondis, ce coût est convexe : une dichotomie entière sur le prix marginal suffit (au plus une unité d'écart avec la recherche exhaustive sur 3 850 ordres tirés au sort). Le quota n'est donc entamé que s'il fait mieux que le marché. Le guichet ne touche pas aux réserves.

**Propriétés attendues du marché commun**, à garder comme tests :
- l'Oracle ne peut jamais livrer toute une réserve ;
- aucun cycle d'échanges n'est gagnant et découper un ordre ne rapporte rien (100 000 tirages, commission nulle pour les cycles) ;
- un échange ne crée rien : ce que le village reçoit sort de la réserve.

**Refus** (P1) : si la part du marché commun porte la réserve au-delà de `4 × T_A`, la vente est refusée avec `ORACLE_SATURATED` : « L'Oracle ne veut plus de carottes pour le moment. » La réponse donne la quantité encore acceptée, guichet compris.

**Caravanes** : à chaque heure pleine, chaque réserve se rapproche de sa cible de `ceil(|T − R| / 240)`. **C'est la seule création de matière du marché commun**, bornée et réglable. Ne pas la retirer : une économie entièrement fermée se vide quand les joueurs stockent, comme dans les débuts d'Ultima Online. Le guichet crée aussi de la matière : au plus 280 de valeur par jour et par village, contre 400 offerts.

### 5.2 Effet simulé

Bois obtenu par jour par un seul vendeur qui écoule tout, chaque heure, avec les réglages ci-dessus.

| Vendeur | Tarif actuel (30 %) | Jour 1 | Jour 2 | Jour 7 | Jour 30 |
|---|---|---|---|---|---|
| 100 parcelles, après E1 | 2 520 | 2 772 | 2 125 | 1 068 | 744 |
| 500 parcelles, après E1 | 12 600 | 8 909 | 3 680 | 594 | 792 |
| 100 parcelles, sans E1 | 25 200 | 12 351 | 3 020 | 635 | 799 |

En régime durable, inonder le marché rapporte environ 800 bois par jour **quelle que soit la taille du jardin**. Le modèle suppose un seul vendeur et personne d'autre au marché : ce sont des ordres de grandeur, à confronter à l'alpha.

**Limite assumée** : un gros vendeur dégrade le prix pour tous. Marché saturé, 1 000 carottes ne valent plus qu'une trentaine de bois, contre 222 au départ ; si les ventes cessent, le retour à la normale prend environ un mois. Les réglages E5 et P1 se modifient sans changer la règle.

**Avec les villages de l'alpha et un débutant.** [`scripts/simulate-oracle-market.py`](../scripts/simulate-oracle-market.py) rejoue les villages du §1.1 après E1 et P2, repas déduits. Après dix jours de marché, un débutant qui n'a que du bois achète à la suite de quoi faire l'université 1 (300 pierres), une maison 2 (300 bois d'œuvre), puis les universités 2 et 3 (600 et 1 200 pierres). Le tableau donne le jour où il réunit les 1 200 dernières pierres.

| Ce que font les autres | Réserves seules | + 1 000 carottes au plus par jour | + guichet (E10) |
|---|---|---|---|
| Rien, ou ils vendent leurs carottes | 1 | 1 | 1 |
| Un bûcheron par gros village, qui suit les prix | 1 | 1 | 1 |
| Un bûcheron par gros village, qui vend à n'importe quel prix | jamais (> 60) | jamais (> 60) | **8** |
| Rien, mais 100 autres débutants offrent chacun 300 bois par jour contre de la pierre | jamais (> 60) | jamais (> 60) | 1 |

- **Le marché se règle seul quand les joueurs suivent les prix.** Il se bloque quand tous vont dans le même sens : l'Oracle déborde de bois et le refuse à tout le monde (E6). Un seul habitant coupe jusqu'à 9 600 bois par jour hors trajet, soit la moitié d'une réserve : le cas n'a rien d'extrême.
- **Limiter les carottes ne protège donc pas les débutants** ; cette première proposition est abandonnée. Sans limite, et avec un bûcheron au plus par gros village, le premier vendeur obtient 10 000 à 16 000 de valeur le premier jour, moins de deux jours de travail d'un habitant.
- **Taille du guichet**, dans le pire cas ci-dessus :

| Guichet par jour, cumul 3 jours | Université 1 | Maison 2 | Université 2 | Université 3 |
|---|---|---|---|---|
| 200 | 1 | 4 | 9 | 17 |
| **400** | **1** | **1** | **4** | **8** |
| 800 | 1 | 1 | 1 | 3 |

- **Le cumul sert à ceux qui jouent peu** : présent un jour sur trois, le débutant finit en 10 jours, contre 28 sans cumul.
- **La carotte reste vers 20 % de son prix de départ** tant que les gros stocks se vendent. Se nourrir coûte alors peu. Si les ventes cessent, elle remonte à 50 % en 12 jours et à 80 % en 26.

**Écarté** : des réserves propres à chaque village. À 8 000 de valeur chacune, elles protègent aussi bien le débutant (université 3 en 5 jours), mais le prix ne dépendrait plus de ce que font les autres joueurs, contrairement à E4.

**Limites assumées** :
- acheter au guichet et revendre au marché commun rapporte environ 600 à 1 100 de valeur par jour quand le marché est déséquilibré, et davantage avec des comptes complices. Ces reventes ramènent les prix vers l'équilibre ;
- le marché ouvre à l'hôtel de ville niveau 2 (500 bois d'œuvre, 120 pierres taillées) : avant, un débutant n'a pas accès à l'Oracle ;
- les comportements sont des hypothèses. La simulation compare des règles, elle ne prédit pas les prix.

### 5.3 Conception

- **Tables** : `oracle_reserves` (monde, ressource, réserve, cible, dernière heure appliquée) et `oracle_price_history` (monde, ressource, heure, réserve ; 30 jours conservés). Réglages par monde. Un nouveau monde reçoit ses réserves à sa création.
- **Pas de tâche planifiée** : les heures dues sont appliquées à la première écriture qui les rencontre ; une lecture les projette sans écrire. Le résultat ne dépend pas du moment du calcul.
- **Verrous** : les réserves sont **communes à tous les villages**. Elles se prennent en dernier rang économique : village, zones, gisements, lignes locales, **réserves (par code de ressource)**, puis flux V2. Jamais pendant la réconciliation, une recherche de trajet ou une attente. Reporter ce rang dans la [carte des verrous](VERROUS-2026-11-04.md).
- **Guichet** : la colonne du §3.4 sert pour toutes les ressources. Elle est lue et écrite sous le verrou du village, avant les réserves.
- **Commande** : l'action `oracle` remplace `expectedCost` (égalité stricte) par `maxCost`. Le serveur recalcule sous verrou, débite le coût réel, et refuse avec `MARKET_QUOTE_CHANGED` au-delà. Le reçu enregistre le coût appliqué et la part prise au guichet ; un rejeu renvoie ce résultat.
- **Lecture** : réserves, prix, historique et heure de guichet plein servis à l'ouverture du marché et après chaque commande. Pas de flux temps réel dans cette tranche.
- **Fonctions pures partagées** dans `packages/contracts/src/market.ts` : le client affiche le devis, le serveur décide.
- **Ancien troc différé** (`commandMarket`, livraison en 10 minutes) : plus appelé par les routes HTTP. Ses échanges engagés se terminent ; sa création est retirée, sinon elle contournerait les réserves.

### 5.4 Annonces entre joueurs

- Les nouvelles annonces ne sont plus éligibles à l'Oracle (E7) : ni échéance, ni tâche `trade.wake` de type `offer`. Elles restent ouvertes jusqu'à acceptation ou annulation.
- **Migration** : une annonce dont l'échéance est déjà passée est honorée une dernière fois à ses conditions figées ; les autres perdent leur éligibilité et restent ouvertes.
- **Bornes** (P3) : comparaison par produits entiers, sans flottant. L'intervalle contient toujours la valeur de référence (1, 1,5 et 0,25) : sinon, avec une carotte à 20 % de son prix, les joueurs ne pourraient pas s'offrir entre eux le tarif du guichet. Une annonce sortie des bornes ne peut plus être acceptée ; son auteur peut toujours l'annuler et récupérer sa réserve.
- **Limite** : un complice peut encore céder jusqu'à trois fois la valeur. Les bornes ralentissent le transfert entre comptes, elles ne détectent pas les comptes multiples.

### 5.5 Interface

- Prix courant, tendance et courbe sur 7 jours par ressource.
- Devis avec quantité, prix moyen obtenu, commission et effet de l'ordre sur le prix.
- Message de saturation avec la quantité encore acceptée.
- Guichet : quantité restante dans la ressource offerte, heure de recharge complète, et part de l'ordre qui y passe. En tranche A, seulement pour les carottes.
- La mention de la reprise après dix minutes disparaît.

### 5.6 Tests

- Formules : valeurs connues, limites, grands nombres sans perte de précision, propriétés du §5.1.
- Deux villages achètent en même temps : exécution en série, second prix recalculé, `maxCost` respecté, attente PostgreSQL observée.
- Achats croisés A → B et B → A : aucun interblocage.
- 1 heure ou 200 heures sans activité : mêmes réserves en une ou plusieurs applications.
- Rollback après débit du village et après écriture des réserves : tout revient.
- Conservation : pour toute suite d'échanges sans caravane ni guichet, stocks + réserves constants par ressource.
- Guichet : ordre servi par le marché seul, par le guichet seul, puis partagé, à une unité près du coût d'une recherche exhaustive ; ressource saturée encore acceptée au guichet ; quota commun à deux ressources ; réserves inchangées par la part du guichet.
- Refus de saturation à la limite exacte ; isolation entre mondes.
- Annonce échue avant et après la migration ; annonce hors bornes refusée puis annulée.

## 6. Livraison

| Tranche | Contenu | Dépend de |
|---|---|---|
| **A** | Jardins (§3.1) ; guichet, pour les carottes seulement (§3.4) | rien |
| **B** | Repas (§4) et Oracle (§5), livrés ensemble ; développables en deux commits | A |
| Plus tard | Entretien des chevaux, 20 carottes par jour | B et transport attelé |

Avec E1 et le guichet, les carottes ne donnent plus que 280 bois par jour et par village. **Les autres échanges restent au tarif fixe, sans limite, jusqu'à la tranche B** : ne pas laisser un long délai entre les deux.

**Quand** (Tristan, 26 décembre) : après la prochaine alpha. Sans la tranche B, le surplus de carottes au-delà de 11 parcelles ne se vendrait plus à l'Oracle, et les joueurs qui reviennent ne doivent pas être accueillis par une baisse de production. Le registre des ressources passe d'abord. A et B se développent pendant ses deux semaines d'observation, puis se livrent de façon rapprochée ([feuille de route](ROADMAP-2027.md), §4). Jusque-là, les stocks de carottes continuent de grossir : le relevé et la simulation à refaire avant la livraison en tiendront compte.

**Avant l'alpha** : relevé fait le 24 décembre (§1.1) et simulation rejouée (§5.2) ; refaire les deux juste avant la livraison, car les stocks auront bougé. Annoncer le changement aux joueurs dans les nouveautés.

**Après** : suivre par semaine les réserves, les refus de saturation, la part des échanges passée au guichet, les heures de repos difficile et la part de matière apportée par les caravanes.

## 7. Hors périmètre

- Satisfaction, mécontentement et départs d'habitants ([direction produit](DIRECTION-PRODUIT.md)).
- Détection des comptes multiples.
- Dotation de départ et coûts de construction, hors jardins.
- `CONSTRUCTION_DURATION_MS`, accepté en production par `config.ts` : à refuser dans un correctif séparé.

## 8. Habitants et chevaux

E9 s'applique avec le transport attelé, pas avant. Les deux prélèvements n'ont pas le même rythme : les habitants paient à chaque coucher, les chevaux une fois par jour. Servir les habitants d'abord à la même échéance ne suffirait donc pas : l'écurie pourrait vider le stock une heure avant le coucher. D'où la réserve d'un jour (P6), calculée sur la consommation affichée au §4.3.

Un cheval non nourri suit la proposition O2 de la [spec du transport attelé](SPEC-TRANSPORT-ATTELE-ROUTES-USURE.md) : indisponible pour une nouvelle mission, sans mourir ni s'enfuir.

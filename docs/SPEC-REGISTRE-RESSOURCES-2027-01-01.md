# Registre des ressources (C1)

1er janvier 2027. Ticket [nᵒ 18](https://github.com/NazzTazz/Arbestra/issues/18). Base lue : `def491c`. Statut : **proposé, rien n'est codé**. Cette page remplace, pour le registre seulement, le §6 de la [refonte navigation et économie](SPEC-REFONTE-NAVIGATION-ECONOMIE.md). Le recensement complet est dans l'[inventaire des écritures de stock](INVENTAIRE-STOCKS-2027-01-01.md) ; les numéros W01, W02… y renvoient.

## 1. Résultat attendu

Pour chaque ressource d'un village, on sait dire d'où elle vient et où elle est partie. Et on sait repérer toute écriture qui échappe au journal. Le joueur ne voit aucun changement.

**Ce que prouve un écart nul** : aucune écriture faite hors du registre pendant la période. Il ne prouve pas que chaque montant est juste : c'est le rôle des tests et du contrôle des pièces (§6.3). Et il ne dit rien d'une action que personne n'a jouée, d'où le relevé des motifs au §8.

## 2. Ce qui est décidé, proposé, ouvert

| Statut | Point |
|---|---|
| **Validé** | Un point d'écriture unique, un journal, un détenteur typé (village ou Oracle), un contrôle de l'écart (ticket 18, feuille de route). |
| **Validé** | Fini quand l'écart est nul sur l'alpha pendant deux semaines. Les nᵒ 17, 19 et 20 se développent pendant ce temps et se livrent ensuite (Tristan, 26 décembre). |
| **Proposé** | Tout le reste de cette page : conception, lots, conservation de 35 jours, mesures. Ce sont des choix techniques, appliqués sauf avis contraire. |
| **Validé** | Les deux règles du §9, en cas d'écart (Tristan, 1er janvier 2027). |
| **Ouvert** | La règle du §5.5 est une règle de travail : l'accord de Tristan pour fusionner cette page la valide. |
| **Hors scope** | §10. |

Aucune règle de jeu ne change : ni coût, ni production, ni remboursement.

## 3. Ce que montre le recensement

147 écritures réelles et 25 sites d'appel, dont une bonne part dans les migrations et les outils. Quatre recherches indépendantes, puis quatre relectures ; la dernière n'a trouvé aucun oubli.

- **Le stock dépensable tient en une colonne**, `village_resources.amount`. Le jeu l'écrit en 15 endroits : W01 à W17, sauf W02 et W04, qui ne tiennent que les fractions et l'heure du dernier calcul. Deux d'entre eux (W09, W15) ne créent que des lignes à zéro. S'y ajoutent la dotation de départ (W61, W66) et deux triggers qui créent des lignes à zéro (W80, W81).
- **La construction est à part** (W03) : elle pose une valeur absolue, et elle est le seul paiement qui n'applique pas d'abord les échéances dues. L'ordre d'écriture n'est donc pas l'ordre économique.
- **Deux crédits peuvent se perdre en silence** si la ligne de stock manque : sortie d'atelier (W07) et réserve cachée (W08).
- **Une même commande peut écrire plusieurs fois la même ressource**, et un rejeu peut solder des échéances sans rapport avec lui. `command_id` n'identifie donc pas un mouvement.
- **La production continue du village est nulle** depuis l'activation de son économie. Seules les parcelles de jardin produisent au temps écoulé.
- **L'Oracle n'a aucun stock** aujourd'hui : il crée et détruit.

## 4. Conceptions comparées

| | A. Fonction unique | B. Trigger en base | C. Partie double |
|---|---|---|---|
| Principe | une fonction écrit stock et mouvement dans la même instruction | un trigger inscrit tout changement du stock | chaque mouvement a une origine et une destination |
| Écriture oubliée | **visible** : le journal ne suit plus | invisible dans l'écart : le journal suit toujours le stock | visible |
| « Écart nul » prouve | qu'aucun écrivain joué n'a contourné le registre | presque rien | comme A, plus les transits |
| Objets en base | 1 table | 2 tables, 1 colonne, 2 triggers | 4 tables |
| Volume par village actif, tout le bois étant scié | environ 1 100 lignes par jour de coupe | le même | un peu plus |

**Retenu : A.** B garantit que rien n'échappe au journal, mais rend le critère du ticket vide de sens. C coûte quatre tables pour suivre des quantités déjà figées dans leurs propres lignes (annonce, livraison, lot). A reprend des deux autres le contrôle des pièces (§6.3) et la réouverture (§6.4).

## 5. Conception

### 5.1 Ce qui est compté

**Dans le registre** : `village_resources.amount`, en entiers. Les réserves de l'Oracle y entreront avec le nᵒ 20.

**Hors registre**, avec leur trace au moment où la matière touche le stock :

| Stock secondaire | Où il vit | Trace |
|---|---|---|
| Parcelles et tournées | `garden_plots`, `garden_harvests` | au retour (`harvest`) |
| Lots d'atelier | `processing_lots` | au départ et à la sortie |
| Annonces et convois | `trade_offers`, `trade_deliveries` | à la mise de côté, au chargement, à l'arrivée |
| Offrande et carottes de route | `science_activities` | au départ, au retour, à la remise |
| Gisements et arbres | `stone_deposits`, `woodland_*` | à la livraison (`extraction`) |
| Réserve cachée | `building_hidden_supplies` | à la découverte |

Une démolition qui détruit une récolte ou un lot n'écrit rien au registre : cette matière n'était plus, ou pas encore, dans le stock. Les fractions restent dans `village_resource_flows` et `garden_plots`.

### 5.2 Table

Migration au premier numéro libre (099 si 097 et 098 sont fusionnées).

```sql
create table resource_movements (
  id            bigint generated always as identity primary key,
  recorded_at   timestamptz not null default statement_timestamp(), -- écriture
  at            timestamptz not null,           -- heure de la commande (H) ou échéance
  world_id      uuid not null,
  village_id    uuid,                           -- nul si le détenteur n'est pas un village
  source_id     uuid,                           -- lot, annonce, bâtiment… sinon commande
  delta         bigint not null,
  balance       bigint not null check (balance >= 0),               -- stock après
  holder        text not null check (holder in ('village', 'oracle')),
  resource_code text not null,
  reason        text not null check (reason ~ '^[a-z][a-z-]{0,31}$'),
  check (delta <> 0 or reason = 'opening'),
  check ((holder = 'village') = (village_id is not null)),
  foreign key (world_id, village_id) references villages (world_id, id) on delete cascade
);
create index resource_movements_stock on resource_movements (village_id, resource_code, id);

insert into resource_movements
  (at, world_id, village_id, delta, balance, holder, resource_code, reason)
select statement_timestamp(), world_id, village_id, amount, amount, 'village', resource_code, 'opening'
from village_resources order by world_id, village_id, resource_code;
```

- **Le solde après chaque mouvement** fait du journal une chaîne : solde précédent + delta = solde. Elle reste vérifiable après une purge, sans table de cumuls.
- **L'ordre est celui de `id`**, jamais celui de `at`. Le village est verrouillé avant chaque écriture : pour un même stock, les `id` suivent l'ordre des validations.
- **Détenteur** : `oracle` est accepté par le schéma, mais aucune ligne n'est écrite avant le nᵒ 20, qui ajoutera l'index et la clé étrangère vers le monde, et étendra à l'Oracle les requêtes du §6.1 et la purge. Un entrepôt d'alliance demandera une petite migration : une valeur et une colonne de plus.
- **Suppression** : le journal part avec le village.
- **Pas de clé étrangère sur la ressource** : `village_resources` garantit déjà le code, et elle ferait verrouiller les mêmes lignes de catalogue par toutes les commandes.
- **Synchronisation** : la table n'est pas suivie. Le stock reste écrit avant `game_sync_publish()`, comme aujourd'hui.

### 5.3 Point d'écriture

Un fichier, `modules/villages/resource-movements.ts` :

```ts
type Cause = { reason: MovementReason; at: Date; sourceId?: string; refusal?: HttpError };

/** Fragment SQL : met à jour le stock et inscrit le mouvement. `source` : un SELECT (code, delta),
 *  codes distincts, deltas non nuls. C'est le seul texte du serveur qui modifie `amount`. */
function movementCtes(village: VillageKey, source: RawBuilder<unknown>, cause: Cause): RawBuilder<unknown>;

/** L'appelant tient le village. Rend les nouveaux soldes. */
async function moveResources(tx, village: VillageKey, moves: { code: string; delta: number }[], cause: Cause)
  : Promise<Map<string, number>>;
```

```sql
wanted as materialized (<source>),
moved as (
  update village_resources r set amount = r.amount + w.delta from wanted w
  where r.world_id = $world and r.village_id = $village and r.resource_code = w.code
    and r.amount + w.delta between 0 and 9007199254740991
  returning r.resource_code, w.delta, r.amount),
journal as (
  insert into resource_movements
    (at, world_id, village_id, source_id, delta, balance, holder, resource_code, reason)
  select $at, $world, $village, $source, delta, amount, 'village', resource_code, $reason from moved)
```

- Un delta nul n'écrit rien (une souche, un coût à zéro). Un code en double ou un nombre non entier est une erreur.
- Avec `moveResources`, chaque mouvement demandé doit modifier une ligne. Sinon la fonction lève `refusal` s'il est fourni, ou une erreur interne ; la transaction ou le savepoint de l'appelant annule tout.
- Avec `movementCtes`, l'appelant compare lui-même le nombre de lignes de `moved` au nombre de deltas non nuls, et lève le refus ou l'erreur. Cela vaut aussi pour W01 : aujourd'hui, le curseur avancerait même si le stock n'était pas modifié.
- Aucun verrou nouveau, aucune horloge nouvelle : `at` est la borne H de la commande, lue après le verrou, ou l'échéance de la transition.
- **Garde statique** : un test refuse toute autre insertion ou modification de `village_resources` dans `apps`, `scripts` et `ops`. Exceptions nommées : la création de lignes à zéro ; les migrations antérieures à celle du registre et le code de la conversion 076 ; `seed.ts` et `reset-e2e.ts` ; les fichiers `*.test.ts` et `*.fixture.ts`. Un test qui pose un stock à la main passe par un utilitaire qui rouvre ce stock (§6.4) avant de lire le contrôle. Le test cherche `updateTable`, `insertInto` et `mergeInto` sur `villageResources`, et `update`, `insert into` et `merge into` sur `village_resources` ; une simple lecture ou mention passe.

### 5.4 Sort de chaque écriture

| Écriture | Changement | Motif | `source_id` |
|---|---|---|---|
| W01 | `balance` devient le fragment ; reste et curseur (W02) inchangés | `production` | aucun |
| **W03** | `paid` devient le fragment, **dans la même instruction** ; curseur (W04) inchangé | `construction` | bâtiment |
| W05a, W05b | `debit()` : solde préalable, puis un seul `moveResources` | `expansion`, `upgrade` | bâtiment |
| W05c, W05d | idem | `road`, `road-accessory` | commande |
| W06, **W07** | `moveResources` ; l'UUID du lot est créé avant le débit | `workshop-input`, `workshop-output` | lot |
| **W08** | `moveResources` | `hidden-supply` | bâtiment |
| W09, W15, W80, W81 | inchangées : lignes à zéro, aucun mouvement | | |
| W10a | `tradeCredit` : ligne à zéro et solde comme aujourd'hui, puis `moveResources` | `trade-escrow-return` | annonce |
| W10b, W10c | idem | `oracle-purchase` | annonce |
| W10d | idem | `trade-delivery` | livraison |
| W10e, W10f | idem | `offering-return`, `provisions-return` | expédition |
| W10g | idem, sur le village de l'hôte | `offering-received` | expédition |
| W11a, W11b, W11c | `tradeDebit` devient solde puis `moveResources` ; l'UUID de l'annonce est créé avant | `trade-escrow`, `oracle-sale`, `trade-load` | annonce |
| W11d, W11e, W11f | idem | `offering-load`, `provisions-load`, `visitor-meal` | expédition, puis visite |
| W12, W13 | `moveResources` | `extraction`, `harvest` | lot, tournée |
| W14 | `moveResources`, même refus qu'aujourd'hui | `meal` | commande |
| W16, W17 | `moveResources`, jusqu'au retrait de l'ancien troc | `barter-out`, `barter-in` | échange |
| W61, W66 | lignes à zéro, puis un mouvement | `grant` | aucun |

- **W03** garde son nombre d'instructions. Les deltas nuls sont exclus de la source. La garde `r.amount = p.stored` disparaît : le village est verrouillé avant la lecture du stock. Le delta vaut « nouveau solde moins ancien » : pour un village dont l'économie n'a jamais été activée, il contient aussi un reste de production de bois. Compter ces villages sur une copie de l'alpha avant la livraison ; zéro attendu, non vérifié.
- **W07 et W08** : une ligne de stock absente devient une erreur au lieu d'un crédit perdu. D'après le code, chaque village a toutes ses lignes dès sa création. Le vérifier quand même sur la copie, car une échéance en erreur bloquerait le rattrapage du village.
- **Rejeu** : les échéances soldées au passage portent leur propre source, jamais la commande rejouée.
- **Outils** : à partir du lot B, le seed inscrit une ouverture pour les seules lignes qu'il crée, et `reset-e2e` efface le journal du monde puis le rouvre, dans la même transaction ; les outils de charge (W129, W131) inscrivent la différence avec le motif `load-test`, pour ne pas gonfler les dotations des joueurs.
- **Accessoires** : la PR [187](https://github.com/NazzTazz/Arbestra/pull/187) remplace `road-anchors.ts` par `road-accessories.ts`, qui appelle aussi `debit()`. Refaire la recherche des écrivains sur `main` avant de coder.

### 5.5 Règle pour les migrations et les réparations

**Toute migration ou réparation manuelle qui modifie un stock inscrit ses mouvements**, dans la même transaction. Une réparation verrouille le village et porte le motif `ops-repair`.

Le nᵒ 17 sera le premier cas : il est proposé qu'il verse au stock les carottes au-dessus de 60 par parcelle. Il devra inscrire ce versement avec le motif `garden-overflow` ; sinon, le contrôle signalera un écart dans chaque village concerné.

Une migration écrit son propre SQL, sans importer `moveResources`. À partir de celle du registre, la garde statique n'accepte une migration qui modifie `village_resources` que si elle écrit aussi dans `resource_movements`. Aucune garde ne couvre une réparation à la main : à la livraison du lot B, ajouter cette règle aux invariants d'`AGENTS.md`.

## 6. Contrôle

### 6.1 Requêtes

```sql
-- Tête : le stock vaut-il le dernier solde ?
select r.world_id, r.village_id, r.resource_code, r.amount, m.balance
from village_resources r
left join lateral (
  select balance from resource_movements
  where village_id = r.village_id and resource_code = r.resource_code
  order by id desc limit 1) m on true
where r.amount <> coalesce(m.balance, 0)
limit 100;

-- Chaîne : chaque solde suit-il le précédent, depuis la dernière ouverture ?
select id, world_id, village_id, resource_code, previous, delta, balance
from (
  select m.*,
    lag(balance) over (partition by village_id, resource_code order by id) as previous,
    max(id) filter (where reason = 'opening') over (partition by village_id, resource_code) as opened
  from resource_movements m where holder = 'village') c
where id > coalesce(opened, 0) and coalesce(previous, 0) + delta <> balance
  and (previous is not null or recorded_at > statement_timestamp() - interval '35 days')
order by id limit 100;
```

La tête seule ne suffit pas : une écriture hors registre suivie d'un mouvement la remet d'accord. La chaîne, elle, garde la rupture. Chaque requête est une seule instruction, donc un seul instantané : pas de fausse alerte pendant le jeu, pas de verrou.

La dernière condition prépare la purge (§7). Après elle, la plus ancienne ligne gardée n'a plus de précédent, et c'est normal ; elle a toujours plus de 35 jours. Une ligne récente sans précédent doit, elle, partir de zéro. La requête est donc la même avant et après la purge. Les deux lisent la même constante de 35 jours.

### 6.2 Quand et où

L'API lance les deux requêtes au démarrage puis toutes les 6 heures. Elles ne font que lire : aucun verrou. **Chaque passe écrit une ligne** au journal de l'API, sinon un contrôle en panne ressemblerait à un écart nul :

- `RESOURCE_CHECK` : stocks et mouvements lus, écarts, durée ;
- `RESOURCE_CHECK_FAILED` en cas d'erreur ;
- `RESOURCE_GAP` pour chaque écart, avec des identifiants techniques seulement.

S'il y a des écarts, la passe crée **un seul** incident dans l'écran d'administration, avec leur nombre : cette liste est limitée à 100, un incident par écart chasserait tous les autres. Il vit en mémoire : il disparaît au redémarrage, puis le contrôle du démarrage le recrée.

Le contrôle ne corrige rien et ne bloque aucun joueur.

### 6.3 Contrôle des pièces

Le contrôle précédent ne voit pas un lot crédité deux fois par la bonne fonction. Or les lots, livraisons et récoltes terminés gardent leur quantité. Une requête les compare donc au journal, dans les deux sens :

| Motif | Pièce et quantité |
|---|---|
| `workshop-input`, `workshop-output` | `processing_lots.input_amount`, `output_amount` |
| `extraction` | `deposit_extractions.reserved_amount` |
| `harvest` | `garden_harvests.reserved_carrots` |
| `trade-delivery` | `trade_deliveries.amount` |
| `trade-escrow`, `trade-escrow-return` | `trade_offers.offered_amount` |
| `offering-load`, `offering-return`, `offering-received` | `science_activities.offering`, par ressource |

Les autres motifs n'y sont pas : un bâtiment s'améliore plusieurs fois, et les carottes de route diminuent en chemin.

- **Du mouvement vers la pièce** : un seul mouvement par triplet (`source_id`, motif, ressource), avec la quantité de la pièce si elle existe encore. Une offrande est remise **ou** rapportée, jamais les deux. Une annonce est rendue, livrée **ou** reprise par l'Oracle : une seule de ces fins.
- **De la pièce vers le mouvement** : pour les quatre premières lignes du tableau, chaque pièce a son mouvement. Pour les sorties d'atelier, les extractions (hors souches), les récoltes et les livraisons, on prend les pièces **soldées** (état ou date de fin) dont l'échéance suit l'ouverture ; une pièce due mais pas encore soldée ne compte pas. Pour les entrées d'atelier, tous les lots partis après l'ouverture, finis ou non : un lot déjà en cours à l'ouverture a payé avant.

Elle sert dans les tests, puis à la main aux jours 1, 7 et 14 de l'observation.

Après la purge, ce second sens se limite aux 35 derniers jours.

Deux limites : une pièce effacée par une démolition n'est plus vérifiable ; un crédit absent n'est pas vu si la pièce était due avant l'ouverture et soldée après, car `completed_at` est l'échéance, pas l'heure d'écriture.

### 6.4 En cas d'écart

1. Trouver l'écrivain grâce au premier maillon rompu, livrer le correctif et son test.
2. **Rouvrir** le stock concerné, village verrouillé : une ligne `opening` dont le solde est le stock actuel et le delta la différence, même nulle. Le stock du joueur ne bouge pas.
3. Appliquer la règle du §9 aux deux semaines.

### 6.5 Ce que le contrôle ne voit pas

- un mauvais montant ou un mauvais motif, inscrit tel quel ;
- une perte ou un double départ dans un stock secondaire, hors des pièces du §6.3 ;
- une erreur dans une action que personne n'a jouée ;
- un crédit oublié en même temps que son mouvement, sauf pour les pièces du §6.3 ;
- deux écritures hors registre qui se compensent entre deux contrôles.

## 7. Volume et conservation

Constantes du code : 100 unités par lot de coupe ; 25 unités par lot d'atelier, soit deux mouvements. Relevé de l'alpha : 11 400 bois par jour pour un village qui coupe, et 104 000 pour cinq villages pendant la semaine record, soit 20 800 en moyenne ([repousse](SPEC-BOIS-REPOUSSE-2026-12-29.md), §8). Un gros village peut dépasser ce chiffre. Le nombre de lignes et les tailles sont **calculés, pas mesurés**, en supposant que tout le bois est scié.

| Par village qui coupe et par jour | Semaine de coupe moyenne | Semaine record |
|---|---|---|
| Coupe | 114 | 208 |
| Atelier | 912 | 1 664 |
| Pierre, récoltes, commerce, commandes, repas manuels (estimation) | 100 | 150 |
| **Total** | **environ 1 100** | **environ 2 000** |

Avec environ 230 octets par ligne, index compris : 2 Mo par jour pour huit villages actifs, environ 70 Mo sur 35 jours. Pour cent villages, 0,9 à 1,6 Go. Un déploiement avec migration copie la base et garde l'ancienne : cette taille compte au moins deux fois sur le disque. **À revoir avant la bêta.**

**Conservation : 35 jours.** Elle couvre les deux semaines d'observation et un mois du futur tableau de bord ([nᵒ 23](https://github.com/NazzTazz/Arbestra/issues/23)). La purge avance par `id`, par paquets répétés jusqu'à épuisement. Pour chaque stock, elle garde la dernière ligne de plus de 35 jours : c'est le point d'ancrage de la chaîne, et un stock qui ne bouge plus garde ainsi son solde. L'âge se lit sur `recorded_at` : avec `at`, un rattrapage après une longue absence serait effacé aussitôt.

**Coût par commande** : une ligne et deux entrées d'index par mouvement. Aucune instruction de plus pour une construction ; une de moins par ressource au-delà de la première pour un coût multiple ; une de plus à la création d'un village.

## 8. Lots

| Lot | Contenu | Visible | Retour arrière |
|---|---|---|---|
| **A. Point d'écriture** | `movementCtes` et `moveResources` sans journal ; tous les écrivains du jeu et les outils de charge y passent avec leur motif ; garde statique | non | oui, aucune migration |
| **B. Journal et contrôle** | migration, ouverture, insertion dans le fragment, seed et `reset-e2e`, requêtes, contrôle périodique, contrôle des pièces | non | vers l'avant seulement |
| **C. Purge** | purge seule ; après l'observation et avant la bêta | non | oui |

- **A est le gros du travail et ne change aucune donnée.** B n'ajoute l'insertion des mouvements du jeu qu'à un seul endroit.
- **A et B partent dans deux alphas différentes.** Une erreur dans le point d'écriture bloquerait toutes les commandes économiques. Tant que A est seul, on peut revenir au tag précédent ; après la migration de B, on ne peut plus.
- **Avant A**, sur une copie de l'alpha : compter les villages jamais activés et les lignes de stock manquantes. C'est A qui transforme une ligne absente en erreur.
- **Avant l'observation**, sur staging : écrire une fois un stock hors du registre, voir l'écart arriver jusqu'à l'écran d'administration, puis rouvrir.
- **A vient après les nᵒ [116](https://github.com/NazzTazz/Arbestra/issues/116) et [10](https://github.com/NazzTazz/Arbestra/issues/10)**, selon la feuille de route, et après la PR 187, qui déplace un des appels à `debit()`.
- **Ouverture sans course** : le déploiement arrête les services avant de copier et migrer la base. En dev, arrêter l'API avant la migration, sinon le contrôle signalera un faux écart.
- **Après B, un ancien tag ne se redéploie pas** : la migration manquerait au code. C'est déjà vrai de toute migration. Un correctif urgent part du tag en ligne, qui la contient.
- **L'observation commence** à la première ligne `RESOURCE_CHECK` sans écart sur l'alpha. Elle se termine par une autre, au moins quatorze jours plus tard, sans `RESOURCE_GAP` ni trou de plus de 12 heures entre les deux, et avec un contrôle des pièces vide. Vérifier avant le départ que le journal de l'API est conservé au moins quinze jours.
- **Relevé des motifs** : aux jours 1, 7 et 14, compter les mouvements par motif. Avant de clore, jouer une fois sur l'alpha, avec un village de test, chaque action dont le motif n'est jamais apparu. L'ancien troc, sans appelant, et `production`, nulle, sont exemptés.

**Ce que les suivants y trouvent** : le nᵒ 17 son motif de migration ; le nᵒ 19 un mouvement de repas par jour et par village, avec son propre motif si les repas manuels restent ; le nᵒ 20 le détenteur `oracle`, avec deux mouvements de même source (village, puis réserve, dans l'ordre des verrous) ; le nᵒ 117 une seule fonction où plafonner les crédits.

## 9. En cas d'écart : décidé par Tristan le 1er janvier 2027

**1. Si un écart apparaît pendant les deux semaines, repartent-elles de zéro ?** **Oui**, dès que le correctif est livré, même pour un petit écart. Sinon « nul pendant deux semaines » ne veut plus rien dire, et l'équilibrage s'appuierait sur des comptes douteux. Une alpha livrée entre-temps sans écart ne relance rien.

**2. Si cet écart a changé le stock d'un joueur, que fait-on ?** **On rend ce qui a été perdu, on laisse ce qui a été reçu en trop.** Le joueur n'y est pour rien. La restitution est une réparation (`ops-repair`), faite avec l'accord de Tristan.

## 10. Hors scope

- L'abstraction `processes`, les reçus communs et les départs à l'heure logique de l'ancien §6.
- Un journal montré au joueur, le tableau de bord, les réserves de l'Oracle, le grenier.
- Le suivi des parcelles, gisements et transits dans le registre.
- Le retrait du code sans appelant relevé par l'inventaire, et ses deux défauts de l'outil de nettoyage des bots.

## 11. Tests et mesures

**Tests.** Le lot A livre les tests 1, 3, 4 et 13, plus les suites existantes, qui vérifient déjà les stocks ; un test y contrôle aussi le motif, l'heure et la source transmis par chaque appelant. Le lot B livre les autres, le lot C le test 12.

1. Fonction : débit exact ; une unité de trop refusée sans trace ; code en double ; delta nul ; ligne absente ; deux mondes isolés.
2. Chaque motif du §5.4 : montant, `at`, source ; tête, chaîne et pièces vides ensuite.
3. Construction : delta égal au coût ; village jamais activé, y compris quand le delta est nul ; nombre d'instructions inchangé (`construction.integration.test.ts` : 15, 10, 15).
4. Worker : plafonds inchangés (`scheduled-tasks-cost.integration.test.ts` : 7, 8, 28).
5. Rejeu d'une extension avec une échéance due : l'échéance a sa source, aucun second paiement.
6. Rattrapage en une fois ou par petits budgets : mêmes mouvements, même ordre.
7. Concurrence forcée par barrière, attente PostgreSQL observée : deux débits du même stock, un seul refus, chaîne intacte. Même chose pour l'acceptation d'une annonce entre deux villages.
8. Erreur injectée après le mouvement : constater l'écriture, puis stock, journal et pièces identiques à avant.
9. Pièces : un lot parti avant l'ouverture et terminé après ne donne aucune alerte ; un tailleur de pierre (deux ressources), un bâtiment amélioré deux fois et un lot dû mais pas encore soldé non plus ; un double crédit, une offrande remise puis rapportée en donnent une.
10. Contrôle : une erreur laisse sa ligne ; cent écarts ne créent qu'un incident. Une écriture brute est vue par la tête ; suivie d'un mouvement, par la chaîne, au bon maillon ; la réouverture l'efface sans toucher au stock.
11. Migration : ouverture, suppression d'un village et d'un monde, retour arrière.
12. Purge : chaîne encore valide, point d'ancrage gardé, stock dormant compris ; une écriture brute avant le tout premier mouvement d'un stock reste visible.
13. Garde statique : elle échoue si l'on ajoute une écriture directe.

**Mesures, dans la PR**, avant et après, sur une copie chargée :

- durée d'une construction, d'une fin de lot et d'un rattrapage de 64 transitions ;
- octets réels par ligne, durée de la tête et de la chaîne sur 35 jours simulés. Si la chaîne dépasse 2 s, la lancer une fois par jour ;
- lots terminés par jour sur une copie de l'alpha, espace disque libre ; avant A, villages jamais activés et lignes de stock manquantes.

## 12. Vérification de cette page

Lecture du code et des documents à `def491c`. Aucun test lancé, aucune base consultée, aucune requête de cette page exécutée. Trois conceptions ont été écrites séparément, puis jugées sur la justesse et sur le coût. La page a ensuite été attaquée sous quatre angles (invariants, SQL, écrivains, périmètre) et chaque constat a été contre-vérifié ; les défauts confirmés sont corrigés ici. Dernière relecture d'ensemble par un agent neuf (Fable) : conception confirmée, contrôle des pièces, critère de fin et répartition par lot corrigés.

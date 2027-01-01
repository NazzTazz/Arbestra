# Architecture : index

Index court, mis à jour le 2 décembre 2026. Il dit où lire, pas où en est chaque chantier : l'état courant est dans la [reprise](../../SESSION-HANDOFF.md), les versions déployées dans le [changelog](../CHANGELOG-ALPHA.md). L'ancien index, avec ses paragraphes datés de septembre à novembre, est [archivé](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/old/INDEX-ARCHITECTURE-2026-11-04.md).

Une spec décrit une cible à sa date, le code prouve l'existant. Beaucoup d'en-têtes de documents portent encore un statut d'époque (« implémenté dans le worktree », « à valider ») : ne pas s'y fier sans vérifier.

## Par où commencer

- [Guide développeur](../GUIDE-DEVELOPPEUR.md) : carte des modules, cycle d'une commande, synchronisation V2, « où trouver… ».
- [Parcours de lecture](../APPRENDRE.md) : le même code, expliqué pas à pas à un débutant.
- [AGENTS.md](../../AGENTS.md) et [workflow des tranches](../AGENT-WORKFLOW.md) : invariants à préserver, vérification, clôture.
- [Dette technique](../DETTE-TECHNIQUE.md) et [feuille de route 2027](../ROADMAP-2027.md) (ordre validé le 24 décembre).

## Le système en bref

Arbestra est un monolithe modulaire TypeScript :

- `apps/api` porte les règles métier, les sessions opaques et le worker ;
- `apps/play-web` gère compte, lobby et sélection du monde ;
- `apps/world-web` sépare React (état et interface) de Babylon.js (rendu et interactions spatiales) ;
- `apps/admin-web` est la console d'observation (NOC) ; `apps/load-test` l'outil de test de charge ;
- `packages/contracts` contient les contrats JSON et la géométrie déterministe partagée entre serveur et rendu ;
- PostgreSQL 17 est la source de vérité, avec `world_id` dans chaque agrégat de monde.

HTTP JSON porte les commandes. Le client se synchronise par le protocole V2 : journal de changements par flux, lots SSE réveillés par `NOTIFY`, reprise par snapshot. Le protocole V1 est retiré depuis le 1er novembre 2026. Ni WebSocket, ni Redis, ni file externe.

## Références de ce dossier

Règles durables du code livré. Chaque document garde en tête des paragraphes datés ; le corps fait référence.

- [Monde et grille](./world-grid.md), [espace mondial et occupation](./world-space-and-occupancy.md), [génération d'un monde](./world-generation.md).
- [Catalogue de bâtiments](./building-catalog.md), [construction spatiale et Jardin surfacique](./spatial-construction.md).
- [Économie](./economy.md) : verrous, réconciliation, récoltes et chantiers d'exploitation, matières, marché, repos.
- [Temps serveur et actions différées](./server-time.md).
- [Synchronisation du village](./village-synchronization.md) : la tête décrit la V2 en service (réveil par `NOTIFY`) ; le reste du document date du protocole V1 retiré. Pour la V2, lire aussi le guide développeur §5 et la [spec des commandes bornées](../SPEC-COMMANDES-BORNEES-SYNCHRONISATION-CIBLEE.md).
- [Université et science](./science.md).
- [NOC : observation et exploitation](./operations.md).

## Specs en cours ou prévues

- **Trajets** : [dans le village](../SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md) (reste la tranche C), [entre villages](../SPEC-TRAJETS-ENTRE-VILLAGES-2026-12-25.md) (reste la tranche 2), [transport attelé et usure](../SPEC-TRANSPORT-ATTELE-ROUTES-USURE.md).
- **Économie** : [équilibrage](../SPEC-EQUILIBRAGE-ECONOMIQUE-2026-12-24.md), [repousse du bois](../SPEC-BOIS-REPOUSSE-2026-12-29.md) (validée, à coder), [registre des ressources](../SPEC-REGISTRE-RESSOURCES-2027-01-01.md) (proposé, à coder), [calcul hors verrou](../SPEC-REFONTE-NAVIGATION-ECONOMIE.md) (§5 seulement).
- **Village** : [cases de route, places et accessoires](../SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md).
- **Monde et découverte** : [université, sciences et expéditions](../SPEC-UNIVERSITE-SCIENCES-DECOUVERTE.md), [vues village, région et carte](../SPEC-VUES-TERRAIN-REGION-MONDE-TORIQUE.md), [karma et voisinage](../ETUDE-KARMA-VOISINAGE.md) (étude), [combat](../combat-engine/README.md) (emplacement réservé).
- **Technique** : [fin du retrait de la synchronisation V1](../INVENTAIRE-LOT-I-2026-11-01.md), [observabilité des parcours](../DESIGN-OBSERVABILITE-PARCOURS.md).

## Décisions

Pourquoi les choses sont ainsi, mot pour mot et daté : [économie](../DECISIONS-ECONOMIE.md), [village](../DECISIONS-VILLAGE.md), [monde](../DECISIONS-MONDE.md), [rendu](../DECISIONS-RENDU.md), [interface](../DECISIONS-INTERFACE.md), [technique](../DECISIONS-TECHNIQUE.md), [navigation](../DECISIONS-NAVIGATION-2026-10-31.md), [démolition](../DECISIONS-DEMOLITION-2026-10-30.md), [terraformation](../DECISIONS-TERRAFORMATION-2026-10-31.md). Les intentions générales sont dans la [direction produit](../DIRECTION-PRODUIT.md) et le [lore TRY](../../docs-lore/TRY-SAMSARA.md). Les idées restées en route sont dans les [pistes jamais livrées](../PISTES-NON-LIVREES.md).

## Documents livrés que le code cite

Figés, avec un bandeau en tête ; le code renvoie à leurs paragraphes.

- **Synchronisation** : [commandes bornées](../SPEC-COMMANDES-BORNEES-SYNCHRONISATION-CIBLEE.md) (seule description complète du protocole V2), [pagination](../DESIGN-PAGINATION-SNAPSHOT-V2.md), [inventaire V2](../INVENTAIRE-SYNC-V2-2026-10-29.md).
- **Verrous et charge** : [verrous](../VERROUS-2026-11-04.md) (lire d'abord le §12), [test de charge](../TEST-DE-CHARGE.md).
- **Trajets** : [8 directions](../SPEC-TRAJETS-8-DIRECTIONS-2026-11-22.md), [refonte](../SPEC-REFONTE-TRAJETS-2026-11-10.md).
- **Terrain et construction** : terraformation ([instantanée](../SPEC-TERRAFORMATION-INSTANTANEE.md), [outil](../SPEC-TERRAFORMATION-OUTIL.md)), [démolition](../SPEC-DEMOLITION.md), chantiers animés ([pièce par pièce](../SPEC-CHANTIERS-ANIMES-2026-12-23.md), [séquences](../SPEC-CHANTIERS-ANIMES-SEQUENCES.md)).
- **Bois** : [arbre comme unité](../SPEC-BOIS-ARBRE-UNITE.md), [plan serveur](../PLAN-BOIS-ARBRE-TRANCHE-2.md), [souches](../SPEC-BOSQUETS-SOUCHES-REPOUSSE.md), [gestes](../SPEC-GRAMMAIRE-GESTUELLE.md).
- **Interface et rendu** : [nouveautés de l'Oracle](../SPEC-NOUVEAUTES-ORACLE.md), [objets triés](../SPEC-RENDU-P5-OBJETS-TRIES-2026-12-10.md).

## Exploitation et contribution

[Déploiements](../DEPLOIEMENT-VPS.md), [dette technique](../DETTE-TECHNIQUE.md), [bons premiers tickets](../BONS-PREMIERS-TICKETS.md), [étiquettes GitHub](../ETIQUETTES-GITHUB.md), [inventaire des licences](../INVENTAIRE-LICENCES-2026-11-04.md), modèles de contre-revue ([verrous](../modeles/CONTRE-REVUE-VERROUS-2026-11-04.md), [trajets](../modeles/CONTRE-REVUE-TRAJETS-ENTRE-VILLAGES-2026-12-25.md)).

## Documents retirés

Sortis de `main` le 29 décembre 2026 et toujours lisibles : [specs, études et audits livrés](https://github.com/NazzTazz/Arbestra/tree/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs) au commit `a84c786` ; [rapports, incidents et anciens handoffs](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/old/README.md) au commit `54d3002`.

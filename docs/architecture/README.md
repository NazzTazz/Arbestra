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
- Historiques, conservés pour référence : [brief Exploitation](./Sol-Brief-exploit.md) (cadrage de septembre, pas une architecture livrée), [notes](./Notes.md).

## Specs et études par domaine

Le premier lien de chaque domaine est le point d'entrée actuel.

**Trajets et navigation.** [Trajets de village](../SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md) (tranches A et B livrées le 24 décembre), [trajets entre villages](../SPEC-TRAJETS-ENTRE-VILLAGES-2026-12-25.md) (tranche 1 codée le 25 décembre, recette à faire), [trajets à 8 directions](../SPEC-TRAJETS-8-DIRECTIONS-2026-11-22.md) (§9 : réorientation du 30 novembre), [refonte des trajets](../SPEC-REFONTE-TRAJETS-2026-11-10.md), [décisions de navigation](../DECISIONS-NAVIGATION-2026-10-31.md), [diagnostic](../DIAGNOSTIC-NAVIGATION-2026-10-31.md), [navigation et économie](../SPEC-REFONTE-NAVIGATION-ECONOMIE.md), [pathfinding hiérarchique](../SPEC-PATHFINDING-HIERARCHIQUE.md), expéditions asynchrones ([spec](../SPEC-EXPEDITIONS-RC1-ASYNCHRONES.md), [preuves](../IMPLEMENTATION-EXPEDITIONS-RC1-ASYNCHRONES.md)), [étude économie, trajets et responsabilités](../ETUDE-COHERENCE-ECONOMIE-TRAJETS-RESPONSABILITES-2026-11-01.md), [transport attelé et usure](../SPEC-TRANSPORT-ATTELE-ROUTES-USURE.md).

**Synchronisation et commandes.** [Commandes bornées et synchronisation ciblée](../SPEC-COMMANDES-BORNEES-SYNCHRONISATION-CIBLEE.md), [inventaire V2](../INVENTAIRE-SYNC-V2-2026-10-29.md), [lot I, retrait de la V1](../INVENTAIRE-LOT-I-2026-11-01.md), [pagination du snapshot](../DESIGN-PAGINATION-SNAPSHOT-V2.md), [audit de justesse](../AUDIT-SYNC-V2-2026-10-23.md), [réponses de construction incrémentales](../IMPLEMENTATION-CONSTRUCTION-INCREMENTALE-2026-10-11.md).

**Verrous, charge et concurrence.** [Verrous du serveur](../VERROUS-2026-11-04.md), [test de charge](../TEST-DE-CHARGE.md), [audit de concurrence économique](../AUDIT-CONCURRENCE-ECONOMIE-2026-10-23.md), [revue d'architecture](../REVUE-ARCHITECTURE-2026-10-23.md), [audit global](../AUDIT-GLOBAL-2026-11-22.md).

**Voirie, construction et terrain du village.** [Voirie à la case, ancrages et places](../SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md), [ancienne voirie et atelier](../SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md) (tracés remplacés par les cases le 31 octobre), démolition ([spec](../SPEC-DEMOLITION.md), [décisions](../DECISIONS-DEMOLITION-2026-10-30.md)), terraformation ([instantanée](../SPEC-TERRAFORMATION-INSTANTANEE.md), [outil](../SPEC-TERRAFORMATION-OUTIL.md), [décisions](../DECISIONS-TERRAFORMATION-2026-10-31.md)), [terrain à sommets partagés](../SPEC-TERRAIN-SOMMETS-PARTAGES.md), [extension du village](../SPEC-EXTENSION-VILLAGE.md).

**Économie, population et exploitation.** [Équilibrage économique](../SPEC-EQUILIBRAGE-ECONOMIQUE-2026-12-24.md) (cible du 24 décembre, rien de codé), [Matières brutes et transformation](../SPEC-ECONOMIE-MATIERES-TRANSFORMATION.md), habitants et récolte ([spec](../SPEC-TERRA-2026-09-05-habitants-et-recolte.md), [version product owner](../PO-CAFE-CLOPE-2026-09-05-habitants-et-recolte.md)), [croissance de population](../SPEC-CROISSANCE-POPULATION.md), [jardins par parcelle](../SPEC-JARDINS-PARCELLES-FUSION.md), pierre ([spec](../SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS.md), [appels React](../API-EXPLOITATION-GISEMENTS.md), [chantiers persistants](../SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)), bois ([arbre comme unité](../SPEC-BOIS-ARBRE-UNITE.md), [plan serveur](../PLAN-BOIS-ARBRE-TRANCHE-2.md), [étude du modèle](../ETUDE-BOIS-MODELE-SERVEUR-2026-10-28.md), [souches et repousse](../SPEC-BOSQUETS-SOUCHES-REPOUSSE.md), [première coupe](../SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)), marché ([Oracle](../SPEC-MARCHE-ORACLE.md), [entre joueurs](../SPEC-MARCHE-JOUEURS.md)), [université et sciences](../SPEC-UNIVERSITE-SCIENCES-DECOUVERTE.md).

**Monde, génération et installation.** [World generator](../SPEC-WORLD-GENERATOR-ALPHA.md), [géographie du monde](../GEOGRAPHIE-MONDE-2026-10-08.md), [monde témoin T1](../TERRAIN-TEMOIN-T1.md), [kit de terrain](../KIT-TERRAIN-PROTOTYPE.md), carte d'arrivée ([spec](../SPEC-CARTE-SPAWN-RC1.md), [cadrage de l'atlas](../CADRAGE-CARTE-ATLAS-RC1.md), [atlas](../IMPLEMENTATION-ATLAS-RC1.md), [installation](../IMPLEMENTATION-INSTALLATION-RC1.md)), [onboarding](../SPEC-ONBOARDING-JOUEUR.md), [ouverture des mondes RC1](../SPEC-OUVERTURE-RC1.md).

**Rendu, vues et animation.** [Vues Village, Région et Monde](../SPEC-VUES-TERRAIN-REGION-MONDE-TORIQUE.md), [cosmologie](../SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT.md), [streaming du terrain](../SPEC-STREAMING-TERRAIN.md), audits de performance ([rendu en mouvement](../AUDIT-RENDU-MOUVEMENT-2026-11-11.md), [mécanismes natifs de Babylon](../AUDIT-BABYLON-NATIF-2026-10-31.md), [rendu des bâtiments](../SPEC-OPTIMISATION-RENDU-BATIMENTS.md)), factory ([bâtiments](../SPEC-FACTORY-BATIMENTS.md), [matières](../SPEC-FACTORY-MATIERES.md)), villageois et chantiers ([déplacements](../SPEC-DEPLACEMENTS-ET-ANIMATION-CHANTIERS.md), [séquences](../SPEC-CHANTIERS-ANIMES-SEQUENCES.md), [grammaire gestuelle](../SPEC-GRAMMAIRE-GESTUELLE.md)), passes graphiques de septembre ([côte](../SPEC-COTE-EN-RELIEF.md), [tuiles](../SPEC-TUILES-TERRAIN-JARDIN.md), [prise en main](../SPEC-PASSE-GRAPHIQUE-PRISE-EN-MAIN.md)).

**Interface et récit.** [HUD et modes](../SPEC-GUI-HUD-MODES.md), [coffre et journal de l'Oracle](../SPEC-COFFRE-JOURNAL-ORACLE.md), [nouveautés de l'Oracle](../SPEC-NOUVEAUTES-ORACLE.md), [direction produit](../DIRECTION-PRODUIT.md), [lore TRY](../../docs-lore/TRY-SAMSARA.md), cadrages de septembre ([réveil des cohortes](../DESIGN-SOL-2026-09-06-REVEIL-COHORTES-POUR-ASTRA.md), [première quête](../HANDOFF-SOL-2026-09-06-QUETES-JOUEUR-POUR-ASTRA.md)).

**Exploitation et observation.** [Déploiements](../DEPLOIEMENT-VPS.md), NOC ([V1](../SPEC-NOC-V1.md), [diagnostic HTTP](../SPEC-NOC-V1-1-DIAGNOSTIC-HTTP.md), observation d'un village : [spec](../SPEC-NOC-OBSERVATION-VILLAGE.md) et [dossier](../IMPLEMENTATION-NOC-OBSERVATION-VILLAGE-2026-10-17.md)), [observabilité des parcours](../DESIGN-OBSERVABILITE-PARCOURS.md).

**Karma et combat (études, rien d'implémenté).** [Karma et voisinage](../ETUDE-KARMA-VOISINAGE.md), [emplacement réservé au moteur de combat](../combat-engine/README.md).

**Projet et contribution.** [Bons premiers tickets](../BONS-PREMIERS-TICKETS.md), [étiquettes GitHub](../ETIQUETTES-GITHUB.md), [inventaire des licences](../INVENTAIRE-LICENCES-2026-11-04.md), [brief de contre-revue des verrous](../modeles/CONTRE-REVUE-VERROUS-2026-11-04.md).

## Historique

Sortis de `main` le 29 décembre 2026 ; tout reste lisible au commit `54d3002`. Rapports, incidents, contre-recettes, anciens handoffs et specs remplacées : [index de `docs/old/`](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/old/README.md). Détail des tranches jusqu'au 30 octobre : [archive du 30 octobre](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/HANDOFF-ARCHIVE-2026-10-30.md) et [celle du 23](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/HANDOFF-ARCHIVE-2026-10-23.md).

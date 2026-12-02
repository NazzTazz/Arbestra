# Reprise — état au 2 décembre 2026

Index court : une ligne par chantier, le détail est dans la spec ou l'inventaire liés. Preuves, mesures et incidents des tranches : [archive du 30 octobre](docs/HANDOFF-ARCHIVE-2026-10-30.md) (et [celle du 23](docs/HANDOFF-ARCHIVE-2026-10-23.md)). Changelog des versions alpha : [docs/CHANGELOG-ALPHA.md](docs/CHANGELOG-ALPHA.md). Rapports, incidents et specs clos : [docs/old/](docs/old/README.md).

## Environnements

- **Pause** : développement en pause depuis le 24 novembre, reprise prévue en 2027. Aucune tranche n'est engagée ; d'ici là, seulement de petits travaux demandés par Tristan.
- **À la reprise** : Tristan choisit la suite, rien ci-dessous n'est un ordre. Candidats : R3 à redessiner ([spec des trajets](docs/SPEC-TRAJETS-8-DIRECTIONS-2026-11-22.md) §9), écran de chargement ([mesure](docs/AUDIT-RENDU-MOUVEMENT-2026-11-11.md) en fin d'audit), recettes en attente ci-dessous.
- **Branche** `wip/v2-commandes-bornees`, poussée, en avance sur `main` (resté à `alpha-2026.11.05.1`, 5 novembre).
- **Alpha** : `alpha-2026.11.05.1` (5 novembre : routes en pente, verrous par zone, R3 et R1 des verrous ; migrations jusqu'à 081 ; [changelog](docs/CHANGELOG-ALPHA.md)).
- **Staging** : `staging-2026.11.15.1` (15 novembre, tag posé sur la branche de travail : T1 et T2 des trajets, migrations jusqu'à 084) ; village Test forgé à 4 509 cohortes et bots du test de charge, à garder ; campagne de mesures dans le tiroir de dev ([guide](docs/GUIDE-DEVELOPPEUR.md) §6).
- **Dev local** : API lancée avec `JOURNEY_ENABLED=1` (journal des parcours actif) ; pour une recette, script `dev:recette` de l'API (sans surveillance de fichiers, donc sans redémarrage intempestif) ; `TRAVEL_ROUTES_LEGACY=0` ; migrations du dépôt jusqu'à 087 (prochain numéro libre : 088) ; `rc1-dev` converti en sommets partagés le 31 octobre comme l'alpha (sauvegarde préalable dans `../arbestra-backups/`).
- **Poste de secours (PC de Marie, à partir du 9 novembre)** : installation par `scripts/dev-setup-windows.ps1` ([guide](docs/GUIDE-DEVELOPPEUR.md) §9) ; base dev du 9 novembre dans `../arbestra-backups/dev-2026-11-09-pc-marie.dump` (39 Mo, hors dépôt, à copier à la main ; option `-Dump`) ; études herbe et scierie poussées sur `etude/tuiles-herbe` et `etude/scierie-factory`.

## Backlog (après l'alpha du 31 octobre)

Ordre proposé et dépendances : [feuille de route](docs/ROADMAP.md) (4 novembre).

- **Test de charge** : deux passages sur staging le 15 novembre (2, 5, 10 bots), avant et après T1 et T2 (`staging-2026.11.15.1`) : commandes, verrou de navigation et scheduler nettement mieux, la présentation (réseau « tous buts ») reste saturée dès 5 bots ; bots laissés en place ; [résultats](docs/TEST-DE-CHARGE.md) §12 et §13, décisions §9.

- **Voirie** (S5 et S6 après l'alpha, décision du 3 novembre) : S5 (factory : buissons, tonneau, modèles de placette 2 × 2 et de place 3 × 3 avec leurs ancrages ; Tristan modélise les éléments dans Blender), S6 (achat des places dans le HUD), un accessoire manuel peut remplacer un brasero automatique (souhait validé).
- **Synchro V2** ([inventaire](docs/INVENTAIRE-SYNC-V2-2026-10-29.md)) : installation en V2 faite et validée le 1er novembre, lot I ([inventaire du 1er novembre](docs/INVENTAIRE-LOT-I-2026-11-01.md), décisions de Tristan du 1er novembre ; ordre : reçus V2, I.1 et I.2 (validés), I.3 (validée le 3 novembre), I.4 (faite, à valider), migrations ensuite ; retrait de la V1, 426, migrations de nettoyage ; ancienne voirie, nivellement et terraformation différés retirés le 1er novembre, composante `levelingJobs` retirée ; table `leveling_jobs` et type `leveling-site` à la migration de nettoyage), pagination des snapshots de trafic et spatial, couverture de connaissance (1 024 ancres). Proposé, non tranché : tri des autres appels à `state()` (construction, marché, présentation).
- **Audit global et audit des trajets** (22 novembre, [rapport](docs/AUDIT-GLOBAL-2026-11-22.md)) : suppressions sans décision faites (§3.B) ; filets de sécurité et processus **proposés**.
- **Trajets à 8 directions et recherche à la case** ([spec](docs/SPEC-TRAJETS-8-DIRECTIONS-2026-11-22.md), décisions 23 et 24) : R1, R2a et R2b **validées le 23 novembre** (recette de Tristan sur dev, mode 0 : sentier battu 0,9, seuil de 3 passages et braseros aux carrefours acceptés tels que vus) ; **R3 suspendue, à redessiner** (réorientation du 30 novembre, §9 : trajets de village côté affichage, trajets économiques côté serveur ; l'ordre du §8 ne s'applique plus tel quel) ; « diagonales propres » livrée le 24 novembre, **à valider** (bord droit des sentiers en biais, raccord entre cases de route coin à coin, promenades alignées sur les missions, pinceau de voirie en biais ; commits `6c9142e`, `6de9b4f`, `f50bbf7`) ; remplace T5.
- **Réactivité des missions** (diagnostic du 22 novembre, spec trajets 8 directions §6) : passes du planificateur indépendantes et journal `scheduler.slow-task` **validés le 23 novembre** ; préchauffage écarté (les missions lentes de la recette suivent toutes un redémarrage de l'API, spec §7) ; admission dans la transaction de l'intention **proposée**.
- **Refonte des trajets** ([spec](docs/SPEC-REFONTE-TRAJETS-2026-11-10.md), décisions 7 à 22 dans les [décisions de navigation](docs/DECISIONS-NAVIGATION-2026-10-31.md)) : T0 faite (§12 ; navigateur à refaire, staging en attente de [TEST-DE-CHARGE](docs/TEST-DE-CHARGE.md) §9) ; **T1, T2a et T2b validées le 15 novembre** (recette de Tristan sur dev ; seul le cas rare d'abandon après 3 réveils `budget` n'a pas été vu ; sur staging depuis `staging-2026.11.15.1`, §13 à §15) ; **T3 validée le 23 novembre** ([plan §17](docs/SPEC-REFONTE-TRAJETS-2026-11-10.md) : passages comptés par une tâche par monde, flux V2 `desire`, rendu derrière `TRAVEL_ROUTES_LEGACY`, script de départ T3d appliqué sur dev seulement ; migrations 085 et 086 sur dev) ; T4 = R3 des trajets à 8 directions.
- **Économie / trajets / responsabilités — étude rendue, propositions en cadrage, mesures à valider** : [complément du 1er novembre](docs/ETUDE-COHERENCE-ECONOMIE-TRAJETS-RESPONSABILITES-2026-11-01.md).
- **Sortir le worker du processus de l'API** (décision du 29 octobre) : service à part, sans pool. Idée : jauge de retard par village façon RCI.
- **Observabilité des parcours** ([conception](docs/DESIGN-OBSERVABILITE-PARCOURS.md)) : A et C validés ; restent B (présence par minute, prochain numéro de migration libre : 088) et D (événements client) ; purge des `sessions` expirées, flux V2 dans la télémétrie du NOC. Activation sur alpha : feu vert de Tristan.
- **Défrichage plus rapide** : le plafond de 8 chantiers contraint le défrichage arbre par arbre.
- **Performance du rendu** ([audit du rendu en mouvement](docs/AUDIT-RENDU-MOUVEMENT-2026-11-11.md)) : bosquets sans clone ni copie de géométrie (pics de la première rotation) **validé le 11 novembre** ; braseros validés ; **P1, P2 et hystérésis LOD à valider** ; prochaine tranche : P3 (rebasage), puis LOD lointains décimés ; écran de chargement mesuré le 30 novembre (Bressuire, dev : 28 à 38 s pour un budget de 15 s, répartition par étape en fin d'audit ; diagnostic du 2 décembre à la suite : processeur bridé d'un facteur 3 dès que le jeu charge, production à 9,8 s caches chauds, pistes classées), **à traiter**.
- **Vue Régions comme carte du monde** (orientation du 3 novembre, [spec](docs/SPEC-VUES-TERRAIN-REGION-MONDE-TORIQUE.md) en tête) : tore inchangé ; prochaine tranche visuelle après la V2 : Régions détaillée (brume, villageois en transit), HUD monde, expéditions depuis la carte ; cinématique Astronomie 1 proposée.
- **Étude karma, territoire et combat** : [docs/ETUDE-KARMA-VOISINAGE.md](docs/ETUDE-KARMA-VOISINAGE.md), arbitrages ouverts au §5.

## À valider (recette de Tristan)

- **Campagne de mesures dans le tiroir de dev** (3 novembre, staging et alpha, [guide](docs/GUIDE-DEVELOPPEUR.md) §6) : à lancer par Tristan (MX230) et sur la machine d'un ami ; comparer les JSON.

Validés le 5 novembre et déployés sur l'alpha : verrous par zone, R3 et R1 ([carte](docs/VERROUS-2026-11-04.md), relus deux fois en contre-revue ; R2 lié à la refonte des trajets) ; sur staging, routes manuelles qui suivent le terrain, pierre comprise, et jonction avec les routes automatiques ([spec voirie §4.6](docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md)). Validés le 3 novembre sur dev : outil de terraformation (§7 à §7.14, correctifs de rendu et vue régionale compris), serveur sans V1 et 426 (I.3), défrichage à une minute par souche, flux V2 réveillé par NOTIFY (080), nouveautés de l'Oracle (081), marché relu par l'index des offres, retour immédiat des labels de récolte.

Validés le 1er novembre sur dev : HUD des habitants au contrat V2 (I.1), client sans V1 (I.2, écran de connexion après environ une minute), reçus d'expédition et de récolte par le flux V2 (migration 079), NOC sur les lecteurs V2 (récolte en cours et villageois visibles), installation en V2, installation plus rapide (plan hors du verrou mondial ; le reste des poses du kit est dans la [dette technique](docs/DETTE-TECHNIQUE.md)).

Validés le 30 octobre sur staging : pagination du snapshot privé, énergie et repos par le worker. Validés le 30 octobre sur dev : routes à la case S1, S2a-d, ancrages S4a-b, conversion des routes S3 (076), exploitation des jardins sans `state()` (5a), image longue après publication V2 et réconciliation paresseuse, journal des parcours et page « Parcours » du NOC (A, C).

## Règles et repères durables

- Pas de remboursement par défaut (retrait, style moins cher, démolition, conversion). Les accessoires bloquent le passage.
- Migrations strictement ordonnées (pas d'`allowUnorderedMigrations`). Prettier seulement sur ses fichiers ; `.claude/` est ignoré.
- Agents en parallèle sur la branche : `git commit -- <fichiers>`, jamais deux suites qui réinitialisent `arbestra_test` en même temps.
- Chaîner commit, push et tag avec `&&`, jamais `;`. Tests sensibles à l'ordre des lignes : toujours un `ORDER BY`.
- Diagnostic : `localStorage['arbestra:timing']='1'` (Server-Timing V2), `localStorage['arbestra:dev']='1'` (laboratoire de rendu en production), source maps publiées, profil JS sur les pages monde. VPS : session PuTTY `VPS` via `plink`.
- Suite complète en CI (4 tranches) ; les déploiements rejouent la suite sur le commit taggé.

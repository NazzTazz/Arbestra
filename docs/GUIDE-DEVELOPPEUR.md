# Guide développeur

Présentation courte du code : qui gère quoi, où trouver une fonction, comment une commande circule. Les règles métier détaillées vivent dans [docs/architecture](architecture/README.md) ; les règles de travail dans [AGENTS.md](../AGENTS.md) ; l'état courant dans [SESSION-HANDOFF.md](../SESSION-HANDOFF.md).

Nouveau venu : le [guide de contribution](../CONTRIBUTING.md) explique l'installation et la façon de proposer un changement, et le [parcours de lecture](APPRENDRE.md) raconte l'architecture pas à pas.

État au 24 octobre 2026. Les numéros de ligne bougent vite : chercher les noms de fonctions.

## 1. Vue d'ensemble

Monolithe TypeScript (Node 24, pnpm), une base PostgreSQL 17 source de vérité.

| Paquet | Rôle |
|---|---|
| `apps/api` | Fastify : routes HTTP, règles métier, sessions, worker de tâches planifiées, flux SSE V2. Tout ce qui décide (ressources, droits, durées). |
| `apps/world-web` | Client du monde : React (état, panneaux, HUD) + Babylon.js (rendu 3D, sélection spatiale). N'invente aucune valeur économique. |
| `apps/play-web` | Compte, lobby, choix du monde. |
| `apps/admin-web` | Console NOC : supervision, diagnostic HTTP, observation d'un village. |
| `packages/contracts` | Contrats JSON partagés (schémas TypeBox + types) et calculs déterministes communs au serveur et au client : emprises, coûts, trajets, terrain RC1, application des lots V2. |

Pas de Redis ni de file externe : les tâches différées sont des lignes `scheduled_tasks` consommées par le worker intégré à l'API.

Toute entité de monde porte `world_id`. Les coordonnées vivent sur un tore ; le viewport du client n'est jamais une frontière d'autorité.

## 2. Démarrer

```sh
corepack pnpm install
corepack pnpm db:up             # PostgreSQL local (docker compose)
corepack pnpm db:migrate        # migrations sur la base de développement
corepack pnpm dev               # api + clients en parallèle
```

- Tests : `corepack pnpm test` (vitest, fichiers en série) ; ciblé : `corepack pnpm exec vitest run <fichier> -t '<cas>'`. Les tests DB visent `TEST_DATABASE_URL` (suffixe `_test` obligatoire). **Jamais deux suites DB en parallèle** sur la même base.
- CI : `.github/workflows/test.yml` rejoue toute la suite à chaque push sur `main` et `wip/**`, en 4 tranches (`vitest --shard`) sur 4 machines avec chacune son PostgreSQL 17, plus un job format/lint/typecheck : environ 4 minutes, contre 30 en local. Résultats : `gh run list --workflow test.yml`.
- Parallélisme local (facultatif) : `ARBESTRA_TEST_WORKERS=3` clone la base de test par worker (`database/test-workers.ts`, le rôle doit avoir `CREATEDB`). Sur le portable, le gain est faible et les tests de concurrence chronométrés décrochent : la valeur par défaut reste 1.
- Navigateur : `corepack pnpm test:e2e` (Playwright).
- Qualité : `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm format` (Prettier, 120 colonnes, guillemets simples). Le reformatage de masse `102c5f4` est ignoré par `git blame` via `.git-blame-ignore-revs` (`git config blame.ignoreRevsFile .git-blame-ignore-revs`).
- Fixtures de scénario : `villages/legacy-commands.fixture.ts` regroupe d'anciens gestes unitaires (récolte d'une parcelle, extraction directe, chantier, défrichage) sans route HTTP, réservés aux tests. Ne pas les importer depuis le code de production.
- Ne jamais réinitialiser la base de développement : `db:setup` re-seed, `db:test:setup` vise la base de test.

## 3. Serveur (`apps/api/src`)

### Points d'entrée

| Fichier | Contenu |
|---|---|
| `server.ts` | Processus de production : construit l'app, démarre le worker (`startScheduledTaskWorker` avec la table `jobs/task-handlers.ts`) et la purge du journal V2. |
| `app.ts` | `buildApp` : plugins, instrumentation (télémétrie, minutage `dev-timing`, observation NOC), enregistrement de toutes les routes, traduction `HttpError` → réponse. |
| `config.ts` | `loadConfig` : variables d'environnement. `JOURNEY_ENABLED` (`0` par défaut, `1` pour activer) : journal des parcours joueur ([conception](DESIGN-OBSERVABILITE-PARCOURS.md)). `TRAVEL_ROUTES_LEGACY` (`1` par défaut, `0` pour les sentiers de désir, strict 0 ou 1) : ce que le client dessine, le réseau « tous buts » ou les sentiers observés ([spec](SPEC-REFONTE-TRAJETS-2026-11-10.md) §17, T3c). |
| `database/` | `connection.ts` (pools, `jit=off`), `migrate.ts` (liste ordonnée des migrations), `migrations/NNN_*.ts` (additives, jamais réécrites après déploiement), `schema.ts` (types Kysely, colonnes en camelCase), `seed.ts`, `reset-e2e.ts`. |
| `jobs/scheduled-tasks.ts` | Boucle du worker : prend une tâche due en `SKIP LOCKED`, appelle son handler dans une transaction, réessaie avec délai progressif. `jobs/task-handlers.ts` : la table des handlers par type de tâche, que les tests utilisent aussi. |
| `security/` | Mots de passe, sessions opaques, limitation des tentatives. |
| `errors.ts` | `HttpError(status, code, message)` : seule erreur transmise telle quelle au client. |

### Modules (`modules/`)

| Module | Gère |
|---|---|
| `auth` | Connexion, `authenticate` (cookie → compte). |
| `onboarding` | Carte de spawn, atlas, installation RC1 d'un nouveau village (`installation.ts`), kit de départ. |
| `villages` | Cœur du jeu : construction, économie, exploitation, marché, atelier, voirie, nivellement, synchronisation V2 (la V1 est retirée). Voir ci-dessous. |
| `population` | Cohortes d'habitants : énergie (`energy.ts`), affectations et fusion (`work.ts`), croissance (`growth.ts`), logement (`housing.ts`), gestes (`gestures.ts`), récolte des Jardins et tournées (`garden-harvest.ts`, `garden-tour.ts`), projections (`projection.ts`). |
| `deposits` | Gisements : pierre (`stone-extractions.ts`), bois (`woodland.ts`), chantiers (`worksites.ts`), réserves communes d'extraction (`extraction-pools.ts`). |
| `science` | Université : programmes, connaissances, expéditions asynchrones et leur worker. |
| `navigation` | Calcul de trajets hors transaction (pool de workers CPU `compute.ts`), cache de routes, réseau RC1. |
| `worlds` | Génération et lecture du terrain, sol RC1, vues d'ensemble, routes `/terrain`. |
| `world-generator` | Générateur de mondes (opérateur), candidats, ouverture RC1. |
| `admin` | NOC : authentification séparée, lectures de supervision, observation d'un village en direct, journal des parcours joueur (`journey-journal.ts`, alimenté par le crochet `observation-actions.ts`). |
| `operations` | Télémétrie, journalisation HTTP, minutage `Server-Timing`, sonde base. |

### Le module `villages` en détail

| Fichier | Gère |
|---|---|
| `routes.ts` | Toutes les routes de commande d'un village (`POST /api/worlds/:worldSlug/villages/:villageId/...`). Toute commande exige l'en-tête `x-arbestra-protocol: 2` (`client-protocol.ts`) : sans lui, `426 CLIENT_UPGRADE_REQUIRED` avant toute exécution. `GET /village` et `/events` répondent aussi `426`. |
| `service.ts` | Le gros des services historiques : `ownedVillage`, `state` (état complet du village, appelé par la présentation V2), `villageCommandResult`, constructions, améliorations, science, atelier, exploitation, population, découvertes. |
| `reconcile-economy.ts` | `beginVillageEconomy` (verrou village puis verrous métier, borne temporelle), `reconcileVillageEconomy` (rattrape les transitions dues). |
| `construction.ts` / `complete-construction.ts` | Pose d'un bâtiment (`placeBuilding`) ; fins de chantier et la plupart des handlers du worker (`completeConstruction`, `arrivePopulation`, `completeGardenHarvest`…). |
| `processing*.ts` | Atelier : lots, dépendances, contrat V2. |
| `trade-*.ts`, `market.ts` | Marché joueurs, convois, Oracle. |
| `infrastructure.ts` | Voirie et équipements. |
| `leveling.ts` | Nivellement et terraformation. |
| `harvest-intents.ts`, `harvest-submissions.ts` | Récoltes au geste : intention reçue, traitée par le worker, reçu. |
| `exploitation-budget.ts`, `worksite-admission.ts` | Ordres d'exploitation mixtes, plafonds, admissions. |
| `client-protocol.ts` | Refus `426` des clients sans le protocole V2 et des routes V1 retirées. |
| `legacy-commands.fixture.ts` | **Tests seulement** : anciennes commandes à réponse « état complet » (`constructBuilding`, `getVillageState`, `commandPlayerMarket`…) que les scénarios de test continuent d'utiliser. Jamais importé par le code de production. |
| `sync-v2-*.ts`, `command-v2.ts`, `construction-v2.ts` | **V2** : voir §5. |

## 4. Cycle d'une commande

1. **Route** (`routes.ts`) : le crochet `requireProtocolV2` refuse d'abord (426) une requête sans `x-arbestra-protocol: 2`, puis le schéma TypeBox est validé et `authenticate` s'exécute.
2. **Service** : ouvre une transaction, `ownedVillage` vérifie le propriétaire et le monde, puis `beginVillageEconomy` prend le verrou du village **avant** tout verrou métier. La borne `statement_timestamp()` est lue après l'acquisition ; commande et réponse partagent cette borne.
3. **Règles** : lectures sous verrou, refus par `HttpError` (4xx = refus métier, rien n'est écrit), écritures. Les commandes idempotentes stockent un reçu par `commandId`.
4. **Finalisation** : `villageCommandResult` → `finalizeVillageEconomy` (admissions, réveils) et `reconcileRestHousing`.
5. **Réponse** : `publishPrivateEffects` publie le journal en **dernière** opération de la transaction et renvoie les effets privés (`ConstructionConfirmationV2`, `ProcessingConfirmationV2`, `VillageCommandConfirmationV2`). Toute écriture métier après la publication est refusée.

Ordre des verrous (voir l'[audit de concurrence](AUDIT-CONCURRENCE-ECONOMIE-2026-10-23.md)) : tâche planifiée → village(s) triés par UUID → verrou consultatif `infrastructure:<world>` → gisements par UUID → lignes locales → flux V2. Ne jamais prendre un village après un gisement.

## 5. Synchronisation V2

Spec : [commandes bornées et synchronisation ciblée](SPEC-COMMANDES-BORNEES-SYNCHRONISATION-CIBLEE.md).

- **Collecte** : des triggers PostgreSQL (migrations 051–061) observent chaque table métier et notent les entités touchées dans `game_sync_pending`. Aucun service n'a à « penser » à publier.
- **Publication** : `game_sync_publish()` regroupe les touches en une révision par flux (`game_sync_streams`, `game_sync_changes`, lots dans `game_sync_batches`).
- **Flux** : `village` (privé), connaissance, manifeste, chunks spatiaux, `traffic` (convois publics).
- **Lecture** : `sync-v2-capture.ts` (`captureSyncV2`) lit le journal (`sync-v2-journal.ts`) puis les entités par composant (`sync-v2-readers.ts`, `-shared-`, `-spatial-`, `-traffic-readers.ts`). Delta si possible, sinon snapshot.
- **Routes** (`sync-v2-routes.ts`, préfixe `/api/worlds/:worldSlug/villages/:villageId`) : `bootstrap` (aussi `/api/worlds/:worldSlug/village/bootstrap` au premier chargement), `sync/read`, `sync/stream` (SSE), `presentation` (versionnée).
- **Réveil du flux** (migration 080) : `game_sync_publish()` émet un `NOTIFY arbestra_sync_v2` par monde et par transaction (identifiants seulement), délivré au commit ; `sync-v2-wakeups.ts` (`SyncV2Wakeups`) tient une connexion `LISTEN` par processus et réveille les seuls flux concernés ; `sync-v2-stream.ts` relit alors le journal (au plus une lecture par 50 ms et par flux). Le contrôle périodique (30 s) reste en secours ; sans source de réveil (tests), il revient à 2 s.
- **Rétention** : `sync-v2-retention.ts` purge au-delà de 7 jours ou 10 000 entrées par flux, une transaction de rétention à la fois pour tous les processus (verrou consultatif essayé, jamais attendu), puis balaie par tranches bornées les vecteurs `game_sync_batches` qu'aucune ligne ne référence plus.
- **Client** : `packages/contracts/src/sync-v2.ts` (`applySyncV2Batch`, application pure et idempotente), `world-web/src/api/sync-v2-session.ts`, `sync-v2-transport.ts` (requêtes, flux, réouverture d'epoch, gestes), `processing-v2.ts` (hook `useVillageSyncV2`).

Ajouter une table métier lisible en V2 : trigger de collecte dans une migration, composant et lecteur dans `sync-v2-readers.ts`, application côté contrat.

## 6. Client monde (`apps/world-web/src`)

| Emplacement | Contenu |
|---|---|
| `App.tsx` | Orchestration : état du village, mode (construction, exploitation, population…), commandes (`runAction`, `executeConstruction`, `submitExploitation`) par le transport V2. |
| `api/client.ts` | Lectures et reçus (aperçus, marché, reçus d'expédition et de récolte). |
| `api/sync-v2-*.ts`, `api/processing-v2.ts` | Transport V2 et hook React. |
| `api/sse-reader.ts`, `reconnect.ts`, `initial-village.ts` | Lecture du flux SSE V2, reprises espacées, premier chargement du village. |
| `ui/` | Panneaux React : construction, exploitation, marché, science, HUD, voirie, nivellement, terraformation. |
| `scene/BabylonVillageScene.ts` | Scène Babylon : terrain, bâtiments, sélection, caméras. |
| `scene/*-factory.ts`, `building-*.ts` | Modèles procéduraux des bâtiments, niveaux de détail, miniatures. |
| `scene/village-workers.ts`, `worker-*.ts` | Habitants animés (représentation, aucun crédit économique). |
| `scene/terrain-*.ts`, `rc1-terrain.ts` | Terrain, streaming par chunks, drapé. |
| `scene/village-roads.ts`, `infrastructure-*.ts` | Voirie et équipements. |
| `spawn-map/` | Carte de spawn et installation. |

Option locale utile : `localStorage['arbestra:timing']='1'` (en-têtes `Server-Timing`, aussi en production).
`localStorage['arbestra:dev']='1'` ouvre le laboratoire (bouton DEV) sur un build déployé, sur cet appareil seulement : overlay de statistiques (dont temps GPU), inspection des routes, section Rendu (interrupteurs Babylon, familles de meshes masquables, `scene/render-lab.ts`). Ateliers et laboratoire cosmologique restent réservés au développement. Les pages monde autorisent aussi le profileur JS (`Document-Policy: js-profiling`, source maps publiées).

### Campagne de mesures

Pour faire mesurer le jeu par un tiers sur sa machine, sans extension ni script : activer `localStorage['arbestra:dev']='1'`, recharger, ouvrir **DEV → Campagne de mesures** une fois le village prêt, puis **Lancer**. Le tiroir se replie ; une bannière en haut de l'écran donne la progression (« C2 · trait lent · 18 s / 30 s · ne touchez à rien ») et le bouton **Arrêter**. À la fin, le tiroir montre le JSON de résultats : **Copier** ou **Télécharger** (`arbestra-mesures-<date>.json`, sans réseau).

- Code : `dev/measure-campaign.ts` (format, état, zone, vérification du terrain), `dev/measure-runner.ts` (gestes et scénarios), `ui/MeasureCampaign.tsx` (section et bannière). Rien ne tourne hors campagne.
- Entrée : `{ "name", "scenarios": [...] }`, chaque scénario `{ "id", "kind", ... }` : `load` (`repeat` 1–10, `settleSeconds` 0–120 ; recharge la page), `idle` (`seconds`), `hover` (`tool: "terraform"`, `seconds`), `stroke` (`speed: "slow"` ≈ 4 cases/s ou `"fast"` ≈ 20 cases/s, `seconds`, `undo`), `undo` (`cells` 4–144). Durées de 5 à 600 s. Un champ inconnu est refusé.
- Sortie : `campaign`, `status` (`done`, `stopped`, `failed`), `startedAt`, `finishedAt`, `release` (dernière note de version connue du client), `environment` (renderer WebGL, navigateur, fenêtre, `dpr`, bundle, monde, village, pluie, heure du village), `zone`, `camera`, `scenarios`, `terrainRestored`, `error`. Chaque scénario porte `valid`, `incidents`, `report` (`statisticsReport()` pris à la fin de sa fenêtre), `frames` (intervalles d'images et Long Animation Frames) et ses mesures : `readyMs`, `longestFrameMs`, `lastFrameOver200Ms` pour un chargement ; `strokes`, `cells`, `undone`, `restored` pour un trait ; `undoShownMs` (terrain affiché revenu) et `undoMs` (revenu et confirmé) pour une annulation.
- Déroulement : l'état est persisté (`arbestra.dev.measure-campaign`) et la campagne reprend seule après le rechargement d'un scénario `load`. Les statistiques sont activées pendant la campagne puis rétablies, comme le mode et la caméra. Les gestes sont des `PointerEvent` sur le canvas et des `KeyboardEvent` sur la page, qui passent par les gestionnaires du jeu. La zone des traits est la plus proche du village dont chaque case est libre avec son anneau (zone libre d'au moins 8 × 8), sans refus prévu (`unitRefusal`) ni eau, et peu accidentée ; la caméra s'y place de façon déterministe.
- Garde-fous : chaque trait est annulé par Ctrl+Z, seulement s'il est encore le dernier de la pile ; « Arrêter » annule les traits faits avant de rendre la main. Après chaque scénario de trait, les hauteurs des sommets de la zone sont relues dans le `TerrainStore` une fois les modifications confirmées ; un écart arrête la campagne avec les sommets concernés. Les refus de l'Oracle sont notés et fermés par « Compris ». Un onglet en arrière-plan, une fenêtre redimensionnée ou un geste du joueur invalident le scénario en cours.

## 7. Où trouver…

| Je cherche | Fichier / fonction |
|---|---|
| L'état complet d'un village (présentation V2, tests) | `villages/service.ts` → `state` |
| Le verrou et la borne économique | `villages/reconcile-economy.ts` → `beginVillageEconomy` |
| La pose d'un bâtiment | `villages/construction.ts` → `placeBuilding` ; V2 : `construction-v2.ts` |
| Ce qui se passe à la fin d'un chantier | `villages/complete-construction.ts` → `completeConstruction` |
| La liste des tâches du worker | `jobs/task-handlers.ts` (table des handlers) |
| L'énergie d'un habitant | `population/energy.ts` → `advanceEnergy` |
| La fusion et l'affectation des cohortes | `population/work.ts` → `mergeCohorts`, `materializeCohorts`, `workingTeam` |
| Les coûts et emprises de bâtiments | `packages/contracts/src/building-costs.ts`, `building-footprint.ts` |
| Le calcul d'un trajet | `packages/contracts/src/route-planner.ts`, `travel-paths.ts` ; côté serveur `modules/navigation/` |
| Une erreur métier renvoyée au joueur | rechercher son code (`'EXPLOITATION_EMPTY'`…) : il est unique |
| Le contrat d'une réponse | `packages/contracts/src/<domaine>.ts`, schéma `…Schema` |
| Les requêtes SQL | pas de fichier central : chaque module de `apps/api/src/modules/` écrit les siennes avec Kysely (`db.selectFrom('populationCohorts')…`, ou un gabarit `sql` pour le SQL brut) ; types des tables dans `database/schema.ts`. Pour une table, rechercher son nom en camelCase entre apostrophes : `population_cohorts` en base s'écrit `'populationCohorts'` dans le code |
| Pourquoi une requête est lente en prod | activer `arbestra:timing`, lire `arb_*`, `arbsql_n` dans `Server-Timing` ; [operations.md](architecture/operations.md) |
| Pourquoi le rendu saccade en prod | activer `arbestra:dev`, overlay (temps GPU, phases), section Rendu pour couper une couche et comparer |
| Les nouveautés racontées au joueur (modale de l'Oracle) | `packages/contracts/src/release-notes.ts` (contenu), `releases.ts` (logique) ; [SPEC-NOUVEAUTES-ORACLE.md](SPEC-NOUVEAUTES-ORACLE.md) |
| Déployer | tags `staging-*` / `alpha-*` sur `main` : la suite est rejouée et doit passer avant le déploiement ; [DEPLOIEMENT-VPS.md](DEPLOIEMENT-VPS.md) |

## 8. Pièges connus

- Un gros village peut dépasser les plafonds V2 (4 096 références par snapshot, 1 024 identifiants par composant pour la plupart des lecteurs) : l'échec donne un 500, puis l'écran « Connexion au village impossible » du client (plus de repli V1). Voir l'[audit sync V2](AUDIT-SYNC-V2-2026-10-23.md).
- Les triggers par ligne coûtent cher sur les écritures en masse : préférer une instruction unique (voir 058, 060, 061).
- Les migrations déployées ne se modifient pas ; une correction est une nouvelle migration.
- Un test qui partage une transaction de fixture ne peut pas publier puis écrire : la publication V2 est terminale.
- Le rôle applicatif de production n'a pas accès à `kysely_migration` : tester une disponibilité par le catalogue (`to_regclass`), pas par la table des migrations.

## 9. Poste de développement : réseau local et poste de Tristan

Cette section regroupe ce qui sortait du README parce que cela dépend de la machine. Les trois premières sous-sections servent à tout le monde ; la dernière décrit le poste de Tristan et ne s'applique pas à ta machine.

### Tester sur le réseau local (téléphone, autre PC)

`corepack pnpm dev` écoute aussi en IPv4 sur le réseau local pour les deux interfaces web (5173/5174). Depuis un appareil connecté au même réseau, ouvrir `http://<IPv4-du-PC>:5173`, puis choisir le monde. Les liens entre lobby et monde conservent automatiquement cet hôte ; les variables `VITE_WORLD_CLIENT_URL` et `VITE_LOBBY_URL`, si définies, restent prioritaires. L'API reste sur `127.0.0.1:3000`, accessible aux clients par les proxys web. Le mode e2e reste limité à localhost.

L'adresse du PC peut changer avec le DHCP. Garder le serveur lancé et le PC éveillé. Utiliser le réseau principal, sans isolation des clients Wi-Fi. Les réglages DEV/LOD sont locaux à chaque navigateur et à chaque origine : ceux de `localhost` ne sont pas repris automatiquement sur l'adresse IP.

Le pare-feu doit autoriser Node.js en entrée pour ces ports depuis le réseau local ; aucune redirection de port sur la box n'est nécessaire. Ce serveur HTTP de développement est destiné au réseau de confiance, pas à une exposition Internet. Les UUID de commandes utilisent `getRandomValues` lorsque le navigateur réserve `randomUUID` aux contextes HTTPS/localhost.

### Installation rapide sur un autre PC Windows

Pour un poste vide, installé par Claude du début à la fin : [INSTALLATION-POSTE-WINDOWS](INSTALLATION-POSTE-WINDOWS.md).

`scripts/dev-setup-windows.ps1` enchaîne les étapes du [guide de contribution](../CONTRIBUTING.md#installer-le-projet-en-local) : vérification de Node 24 et de PostgreSQL 17 (natif, ou `-Docker`), `pnpm install`, copie des `.env`, création du rôle `arbestra` et des bases `arbestra` et `arbestra_test`, puis migrations et seed. `-Dump <fichier>` restaure une sauvegarde `pg_dump -Fc` à la place du seed, puis applique les migrations manquantes ; `-Start` lance `corepack pnpm dev`. Le script est réexécutable et ne vide jamais une base déjà remplie.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\dev-setup-windows.ps1 -Dump D:\dev-2026-11-09-pc-marie.dump -Start
```

### Monde de développement par défaut

Sans paramètre, `http://localhost:5174/village` ouvre le monde par défaut local ; `http://localhost:5174/village?world=aube` ouvre le monde historique. Pour viser un autre monde par défaut sur ta machine, `apps/world-web/.env.local` peut définir `VITE_DEFAULT_WORLD_SLUG`. Ce fichier n'est pas versionné.

### Poste de Tristan

Ces points décrivent la machine de Tristan (Windows) ; ils sont consignés ici pour ne pas les perdre, pas pour être reproduits.

- **Copie RC1 locale.** Une copie du monde RC1 vit dans la base de développement de Tristan, sous le slug `rc1-dev` : <http://localhost:5174/village?world=rc1-dev>. `apps/world-web/.env.local` y définit `VITE_DEFAULT_WORLD_SLUG=rc1-dev`. Cette configuration et ces données locales ne sont pas versionnées. Les sauvegardes avant conversion vont dans `../arbestra-backups/`, hors du dépôt.
- **Test sur téléphone.** Le PC est joignable en Wi-Fi à son adresse IPv4 locale (lobby sur le port 5173, monde sur le 5174, chemin `/village`). Une règle de pare-feu Node.js existe déjà sur ce PC pour autoriser les ports du réseau local. L'adresse change avec le DHCP : la relever avec `ipconfig` au moment du test, elle n'est pas consignée ici.
- **La base de tests** reste séparée (`arbestra_test`) de la base de développement.

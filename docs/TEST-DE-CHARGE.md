# Test de charge

4 novembre 2026. Étape 1 de la [feuille de route](ROADMAP.md). Outil livré et validé en local (§8) ; mise à niveau opérateur du 4 novembre (livraison sur un serveur déployé, ouverture de monde, cible dédiée). Passages sur staging : 15 novembre (§12, §13) et 25 décembre 2026 (§14 à 10 bots, §15 jusqu'à 50 bots, **§16 avec de gros villages, le plus représentatif ; §17, la même campagne avant et après la présentation par calques**). **Vue d'ensemble de toutes les campagnes : §18.** Aucun script n'a visé l'alpha ; la machine dédiée (§10) n'a pas servi.

## 1. À quoi sert l'outil

Mesurer combien de joueurs actifs un serveur unique tient, et **ce qui casse en premier** : pool PostgreSQL de l'API, verrous (village, navigation du monde, verrou mondial des poses), worker de trajets, scheduler économique, CPU de l'API. Le résultat éclaire la taille du monde, le nombre de joueurs par monde et l'ordre des chantiers structurants (trajets, verrous mondiaux, worker hors de l'API).

Le paquet `apps/load-test` (`@arbestra/load-test`) contient cinq scripts et aucune dépendance nouvelle (Node, `fetch`, `kysely` déjà présent dans l'API). En développement ils tournent par `tsx` ; sur un serveur déployé, par leur version compilée (`corepack pnpm --filter @arbestra/load-test build`, sortie `apps/load-test/dist/`, installée par `ops/deploy/load-test.py`, §7.1) :

| Script | Rôle | Touche la base |
|---|---|---|
| `provision.ts` | crée N comptes et villages de bots par le code réel du jeu | oui, comptes et villages des bots |
| `grow.ts` | fait grandir les villages des bots jusqu'à la taille d'un village établi, par le code réel du jeu (§3) | oui, les villages des bots |
| `run.ts` | fait jouer les bots par paliers via l'API HTTP réelle, écrit les résultats | non (passe par l'API) |
| `sampler.ts` | échantillonne le serveur en lecture seule ; lancé par `run.ts` dans un processus à part, ou seul (`nohup` possible : il ne s'arrête que sur SIGINT/SIGTERM, ou sur la fermeture de son stdin si `--stop-on-stdin-close`, que passe `run.ts`) | lecture seule |
| `cleanup.ts` | supprime les seuls bots ; essai à blanc par défaut | oui, avec `--apply` |
| `local-api.ts` | lance une API locale dédiée (port libre, base dédiée, worker compris) avec une sonde CPU/mémoire | non |
| `bench-navigation.ts` | mesures ciblées de la refonte des trajets sur une copie d'un monde : présentation à froid et à chaud, après une retouche distante, aperçu d'exploitation de jardin ([spec](SPEC-REFONTE-TRAJETS-2026-11-10.md) §12) | oui, la copie : une session par propriétaire, un sommet distant relevé puis rétabli |

Les résultats et les identifiants des bots vont dans `apps/load-test/out/`, ignoré par Git (ou dans le dossier donné par la variable `LOAD_OUT_DIR`, ce que fait `load-test.py` sur un serveur).

## 2. Les bots

- **Marquage** : e-mail `bot-NNN@load.arbestra.test` (3 à 5 chiffres), joueur et village `Bot NNN`. Aucun champ existant ne marque un compte de test : le motif d'e-mail suffit, sans migration. Le nettoyage ne sélectionne que les comptes qui vérifient exactement ce motif.
- **Mots de passe** générés au provisionnement (18 octets aléatoires), écrits avec le jeton de session dans `out/bots-<cible>-<monde>.json` (mode 600), jamais commités. Les bots se présentent avec ce jeton de session (cookie `arbestra_session`) : pas de connexion HTTP à chaque lancement, donc pas de limiteur de tentatives (60 connexions par IP et par quart d'heure, `attempt-limiter.ts`) à contourner.
- **Protocole** : les bots utilisent le transport V2 du client lui-même (`apps/world-web/src/api/sync-v2-transport.ts`, importé tel quel) : `bootstrap`, présentation, flux SSE `POST /sync/stream`, commandes avec `x-arbestra-protocol: 2`, `x-arbestra-generation` et `x-arbestra-command`, mêmes corps. Les intentions de récolte et les expéditions reprennent `client.ts`. Au chargement, un bot lit aussi le terrain des 3 × 3 chunks autour de son village, comme la scène. Chaque requête porte `x-arbestra-dev-timing: 1` (phases serveur `Server-Timing`, disponibles en production sur demande ; `--no-server-timing` les retire).
- **Choix des actions** (`actions.ts`, pur, testé) : tirage pondéré parmi les seules actions que l'état reçu permet, comme le HUD. Une action impossible n'est pas tirée.

| Action | Requête | Possible si |
|---|---|---|
| `reload` | rechargement complet (bootstrap, présentation, terrain) | toujours |
| `harvest` | intention de récolte : 1 ou 2 parcelles de jardin avec carottes, un bois disponible parmi les 6 plus proches, parfois une pierre | habitants disponibles |
| `hud-pool` | `extraction-pools` : sites ou effectifs +/− (bois, pierre), dans les bornes du HUD, au plus 3 sites | au moins un réglage valide |
| `hud-population` | `population/gestures` : repos, libération, nourrir | selon les effectifs et les carottes |
| `build` | maison en rondins, jardin d'une case ou scierie sur une case libre et plane dont l'anneau est libre | ressources suffisantes |
| `upgrade` | bâtiment au niveau suivant (coût attendu : la variante la plus chère) | ressources suffisantes |
| `terraform` | trait d'une case, un quart au-dessus de son coin le plus haut | case libre dans la région |
| `terrain-restore` | geste inverse du dernier trait (`terrain-restore`, hauteurs d'avant, sommets intacts) | un trait de plus de 3 s |
| `market-publish` / `market-cancel` | offre de 50 (bois, carottes, pierre) ; annulation d'une offre ouverte | marché débloqué (hôtel de ville niveau 2) |
| `market-accept` | parcourt les offres, devis du trajet (`trade-preview`), acceptation | marché débloqué ; **seulement l'offre d'un autre bot** |
| `expedition` | relevé d'un point à 20 cases | un cartographe |
| `processing` | une heure de fabrication dans un atelier libre, équipe complète | profil `established` ; atelier libre, matière et habitants disponibles |

Mélange par défaut : `reload 0.3, harvest 3, hud-pool 1.5, hud-population 1.5, build 1, upgrade 1, terraform 1, terrain-restore 1, market-publish 1, market-cancel 0.5, market-accept 0.5, expedition 0.5`. 

**Profils** (`--profile`). `new`, par défaut : le mélange ci-dessus, celui des mesures du 4 novembre au 25 décembre. `established`, pour les villages de `grow.ts` : récoltes au pinceau (jusqu'à 20 parcelles, 5 arbres et 3 pierres par geste), 8 sites d'extraction par ressource, plus de chantiers, ateliers en marche ; poids `harvest 4, build 2, upgrade 2, processing 1`, le reste inchangé. Ces bots relisent aussi la présentation comme le vrai jeu : dès qu'un chantier s'ouvre ou se retire, et au plus toutes les 30 s quand seules des extractions avancent (`presentation-reads.ts`, comparé au client par un test).

`--mix harvest=5,build=0` modifie des poids ; `--mix only:terraform=1,terrain-restore=1` n'en garde que certains. Le rythme est un temps de réflexion exponentiel autour de `--pace-seconds` (8 s par défaut), borné entre 0,2 et 5 fois cette moyenne.

Le calcul de trajets est sollicité par la lecture de la présentation (routes du village), les sites d'extraction, les récoltes de bois, le devis et l'acceptation d'une offre et, indirectement, par chaque trait de terraformation (identité du sol du monde entier, voir la [dette](DETTE-TECHNIQUE.md) « Trajets »).

Un village neuf n'atteint ni le marché (hôtel de ville niveau 2 : 500 bois d'œuvre et 120 pierres taillées) ni les expéditions pendant un test. L'option `--grant` du provisionnement relève les stocks des bots (`--grant wood=5000,timber=700,cut-stone=200,stone=600`), sous le verrou économique de chaque village bot et jamais d'un autre : c'est une **accélération non réaliste**, à signaler dans les résultats.

## 3. Provisionner et nettoyer

Pré-requis : `corepack pnpm install`, puis `corepack pnpm --filter @arbestra/contracts build`. La base est donnée par `--database-url` ou `LOAD_DATABASE_URL`, jamais affichée (les journaux ne montrent que l'hôte et le nom).

```sh
cd apps/load-test
# Ouvre un monde RC1 canonique en sommets partagés s'il n'existe pas (local uniquement), puis 20 bots.
npx tsx src/provision.ts --target local --world charge --create-world --count 20
# Un deuxième monde, villages répartis sur tout le tore, stocks relevés.
npx tsx src/provision.ts --target local --world charge-b --create-world --count 20 --start 21 --layout spread --grant wood=5000,timber=700
```

- **Code réel** : inscription `register()`, session `login()`, installation `installVillage()` comme le bouton « Installer » (mode `grouped` par défaut ; `--mode manual` pose l'hôtel de ville puis chaque élément du kit par `poseRemainingStarter()`, le chemin du verrou mondial des poses). Aucun INSERT à la main.
- **Emplacements** : `--layout cluster` (défaut : spirale autour de `--center x,y`, centre du monde par défaut) ou `--layout spread` (grille sur tout le tore, ordre pseudo-aléatoire reproductible, `--seed`). Avant d'envoyer un point, le script applique le contrôle de terrain que l'atlas fait avant que le joueur puisse cliquer (même inspecteur que le plan du serveur) ; un point refusé par le serveur passe au suivant. Le jeu exige plus de 50 cases entre deux villages : **un monde RC1 (512 × 256) tient environ 21 villages** (mesuré : 21 au premier monde, plein ensuite). Au-delà, le script s'arrête proprement (« monde plein ») et on provisionne un autre monde ; `run.ts --world charge,charge-b` répartit alors les bots de chaque palier entre les mondes.
- **Idempotent** : un bot existant garde son compte, sa session valide et son village ; un village absent est installé. Si le fichier d'identifiants a été perdu, un nouveau mot de passe est généré pour le seul compte bot.
- **Villages établis** : `grow.ts` (ci-dessous).
- **Mesure** : chaque inscription, connexion, installation (acceptée ou refusée) et pose est chronométrée dans `out/provision-*.json`. `--concurrency 2..4` installe en parallèle, pour mesurer l'attente du verrou mondial `infrastructure:<monde>`.

**Faire grandir les villages.** Un village neuf pèse bien moins qu'un village de joueur. `grow.ts` amène ceux des bots à un profil établi : par défaut 48 maisons de niveau 2, 200 parcelles, hôtel de ville 2, scierie 3, université et tailleur de pierre si le terrain le permet, et environ 600 habitants en autant de groupes (les villages 1 et 5 du [relevé de l'alpha](SPEC-EQUILIBRAGE-ECONOMIQUE-2026-12-24.md) §1.1 en ont 645 et 642).

```sh
npx tsx src/grow.ts --target local --world charge --count 10   # --start 1 --houses 48 --plots 200 --concurrency 1
```

- **Code réel** : poses et améliorations par les commandes V2 du jeu, fins de chantier par la réconciliation, habitants par les arrivées. Deux accélérations : les chantiers durent zéro seconde et l'horloge des arrivées est reculée. Une case refusée par le jeu est passée.
- **Écrits directement** : stocks (200 000 bois et carottes, 40 000 bois d'œuvre et pierres, 20 000 pierres taillées), parcelles mûres, trois cartographes si l'université est posée.
- **Bots seulement**, reconnus par le motif exact de leur e-mail ; relancer complète un village inachevé.
- Environ une minute par village, surtout dans PostgreSQL. Lancer `analyze` après une création massive de villages : sans statistiques à jour, c'est près de deux fois plus long.

```sh
npx tsx src/cleanup.ts --target local --world charge          # essai à blanc : table par table
npx tsx src/cleanup.ts --target local --world charge --apply  # suppression, puis vérification
```

- Refus si aucun compte ne vérifie le motif.
- Liste tirée du schéma (migrations jusqu'à 081) : presque tout part en cascade de `villages` et `accounts`. Sont supprimés explicitement, dans cet ordre et dans une seule transaction : les notifications `scheduled_tasks` des bots (sans clé étrangère : sujet ou charge utile désignant une ligne bot), `population_cohorts` (clé RESTRICT vers les extractions), `deposit_extractions` (RESTRICT vers les chantiers), `harvest_submissions` (`village_id` sans clé), les villages, les flux privés V2 `game_sync_streams` des villages bots (après les villages, dont la suppression écrit encore dans ces flux), puis les comptes (sessions, adhésions, journaux de parcours en cascade).
- Verrous pris dans l'ordre du jeu : villages bots `FOR UPDATE` par identifiant, puis le verrou spatial `infrastructure:<monde>`.
- **Bloquant, jamais supprimé** : une ligne d'un vrai joueur qui pointe vers un bot (cohorte née dans un village bot, convoi vers une offre bot, clairière réservée par un bot). Les bots n'acceptent que les offres d'autres bots.
- **Restent** : les données du monde que les bots ont changées (hauteurs de terrain aplanies ou terraformées, arbres abattus, gisements entamés, ressources de départ ajoutées au monde). D'où la recommandation d'un **monde dédié** au test (§7).
- Après suppression, l'inventaire est recompté ; s'il reste une ligne, la transaction est annulée.

## 4. Lancer

```sh
# Terminal 1 : API dédiée sur 3300, sur la base dédiée, avec son worker et la sonde CPU/mémoire.
npx tsx src/local-api.ts --target local --port 3300
# Terminal 2 : paliers de 10 puis 30 bots, deux minutes chacun.
npx tsx src/run.ts --target local --base-url http://127.0.0.1:3300 --world charge,charge-b \
  --stages 10,30 --stage-seconds 120 --api-probe-file out/api-probe-3300.json
```

Chaque palier démarre ses nouveaux bots sur `--ramp-seconds` (20 s) ; les bots restent connectés d'un palier au suivant. Le résumé d'un palier couvre sa partie stable (après la rampe). `run.ts` lance l'échantillonneur si la base est connue (`LOAD_DATABASE_URL`), dans un processus séparé.

**Mesures côté bots** : latence de chaque requête par type (p50, p95, p99), refus métier (409, 422) comptés à part des erreurs (400, 401, 429, 5xx, délais dépassés), délai entre la confirmation HTTP d'une commande et l'arrivée de son effet par le flux SSE (révision du flux privé portée par la confirmation, ou mention de la commande pour les intentions asynchrones de récolte et d'expédition), ouvertures et reconnexions du flux, phases serveur `Server-Timing` (attente de connexion `pool`, verrous `village_lock` et `navigation_lock`, file et calcul des trajets, réconciliation, SQL), et retard de la boucle d'événements du processus des bots (au-delà de 200 ms, la machine des bots fausse la mesure).

**Mesures côté serveur** (`sampler.ts`, toutes les 2 s, lecture seule : session `default_transaction_read_only`, délais de requête et de verrou du pool d'observation du NOC) : santé `/api/health` ; notifications dues et âge de la plus ancienne (retard du scheduler), intentions de récolte et d'expédition en attente ; connexions PostgreSQL par état, attentes de verrou (`pg_stat_activity`, `pg_locks`, verrous consultatifs à part), plus longues transaction et requête, événements d'attente, validations et annulations par seconde, interblocages ; CPU et mémoire du processus de l'API (sonde de `local-api.ts`, ou `/proc/<pid>` sous Linux avec `--api-pid`) ; charge de l'hôte et mémoire disponible (`MemAvailable` de `/proc/meminfo` sous Linux : `os.freemem()` ne donne que `MemFree`, trop bas sur un VPS sain).

**Sortie** : `out/run-<cible>-<date>/result.json` (toutes les requêtes, effets, échantillons, échecs) et `summary.md` : un tableau par palier, les seuils dépassés et **la première ressource saturée** avec sa preuve chiffrée.

## 5. Seuils

**Arrêt automatique**, vérifié toutes les 5 s sur les 30 dernières secondes (avec au moins 20 commandes pour juger latence et erreurs) :

| Seuil | Défaut | Option |
|---|---|---|
| p95 des commandes | 5 000 ms | `--max-p95-ms` |
| taux d'erreur des commandes | 5 % | `--max-error-rate` |
| santé : p95 de `/api/health` | 2 000 ms | `--max-health-ms` |
| santé : échecs consécutifs | 3 | — |
| charge de l'hôte (load 1 min) par cœur ; échantillonneur lancé par `run.ts` | 1 (au-delà du nombre de cœurs) ; 0 désactive | `--max-host-load-per-core` |
| mémoire disponible de l'hôte, en % du total ; échantillonneur lancé par `run.ts` | 15 ; 0 désactive | `--min-free-mem-percent` |

**Ressource saturée** (`report.ts`) : pour chaque palier, chaque ressource est comparée à son seuil ; la première ressource saturée est le plus fort dépassement du premier palier qui en a un.

| Ressource | Seuil |
|---|---|
| pool PostgreSQL de l'API (8 connexions, `connection.ts`) | attente de connexion `pool` p95 > 100 ms |
| verrou village, verrou de navigation du monde | attente p95 > 500 ms |
| verrous PostgreSQL | plus de 3 sessions en attente simultanée |
| file du worker de trajets / calcul de trajets | attente p95 > 500 ms / calcul p95 > 2 s |
| scheduler économique | échéance due depuis plus de 10 s |
| traitement des récoltes | intention en attente depuis plus de 15 s |
| CPU de l'API / boucle d'événements | p95 > 90 % d'un cœur / retard p99 > 200 ms |
| santé de l'API | p95 > 1 s ou un échec |
| requête PostgreSQL longue | requête active depuis plus de 5 s |

## 6. Garde-fous de cible

`target.ts` (pur, testé) refuse de tourner :

- sans `--target local`, `--target staging` ou `--target dedicated` ;
- si la base, l'URL de l'API ou le monde contient `alpha` (même encodé), ou si l'API est sur le port 3100 (API alpha du VPS) ;
- en local : base hors de 127.0.0.1, ou dont le nom ne finit pas par `_load` (la base de développement `arbestra` et les bases `_test` sont refusées) ; API hors de 127.0.0.1, ou sur 3000 (le `pnpm dev` du PO) ou 3200 (staging) ;
- en staging : sans le drapeau `--confirm-staging` **et** la variable `ARBESTRA_LOAD_STAGING` nommant le monde visé (un slug, ou **plusieurs séparés par des virgules** : `charge-1,charge-2` pour `run.ts --world charge-1,charge-2` ; chaque monde du test doit y figurer) ; base autre que `arbestra_staging` ; API autre que `https://staging.arbestra.fr` ou `http://127.0.0.1:3200` ;
- en cible dédiée (machine de test louée, §10) : sans le drapeau `--confirm-dedicated` **et** la variable `ARBESTRA_LOAD_DEDICATED_HOST` égale à l'hôte de l'API visée ; si la base, l'API, le monde ou cette variable désigne l'alpha **ou le staging** (nom, domaines publics `arbestra.world` et `arbestra.fr`, ports 3100, 3200 et 3000) ; si la base n'est pas locale à la machine ou ne finit pas par `_load`.

Un monde ne peut être créé par `provision.ts` qu'en local ; sur staging ou une machine dédiée, il est ouvert par l'opérateur (§7, §10).

## 7. Procédure staging proposée (à valider par Tristan)

Le staging partage le VPS (2 cœurs, 3,8 Go) avec l'alpha, qui a de vrais joueurs : la procédure protège d'abord l'alpha. **Rien n'est lancé tant que Tristan ne l'a pas validée et n'a pas fixé le créneau.** Si l'alpha ne doit pas être approchée du tout, préférer la machine dédiée (§10).

Les commandes d'opérateur ci-dessous tournent sur le VPS, en root, depuis les scripts de `ops/deploy/` relus et transférés. Le monde de staging s'appelle `staging` (et non plus `beta-rc1`, depuis le 24 octobre) ; les mondes de test sont `charge-1` et `charge-2` (un monde RC1 tient environ 21 villages).

### 7.1 Préparation, avant le jour J

1. **Release staging contenant l'outil.** Déployer sur staging, par le workflow habituel, le commit qui contient l'outil et `--shared-vertices`. La release elle-même ne livre que `api/` et `web/` ; l'outil vient d'une archive séparée, **optionnelle**, jamais installée par un déploiement : `bash ops/deploy/build.sh staging` (sur Linux : poste Linux, WSL ou exécuteur CI, **au même commit** que la release déployée) produit `release.tar.gz` et `load-test.tar.gz`. L'archive de l'outil ne contient que le JavaScript compilé par `tsc` (`apps/load-test/tsconfig.build.json`) : pas de `tsx`, pas de dépendance ajoutée, elle utilise `kysely`, `pg` et `@arbestra/contracts` de la release.
2. **Transférer** `load-test.tar.gz` sur le VPS par un canal chiffré (`scp`), en vérifiant sa somme `sha256sum`.
3. **Installer l'outil** (le script refuse l'alpha, ne s'accepte que pour `staging` ou `load`, vérifie que l'archive a la même révision que `current`, extrait sous l'UID `arbestra-staging`, relie `node_modules` à celui de la release et n'écrit rien dans `current`) :

   ```sh
   sudo python3 ops/deploy/load-test.py install staging load-test.tar.gz
   ```

   L'outil est dans `/srv/arbestra/staging/load-test/<révision>/` (lien `current`), ses résultats et identifiants de bots dans `/srv/arbestra/staging/load-test/out/` (propriété du service, mode 700). Il doit être réinstallé après chaque déploiement de staging.
4. **Ouvrir les mondes de test**, avec les sommets partagés comme l'alpha et staging (conversion du 19 octobre). `open-rc1-world.py` sauvegarde d'abord la base (`/var/backups/arbestra/staging-open-rc1-<slug>-<date>.dump`, vérifiée par `pg_restore --list`), puis exécute le code applicatif (`activateTerrainVertices`) sous le même UID et le même rôle PostgreSQL que l'ouverture habituelle. Un monde `charge-*` est **refusé sur l'alpha** par le script lui-même.

   ```sh
   sudo python3 ops/deploy/open-rc1-world.py staging --owner-account-id UUID --slug charge-1 --name "Charge 1" --shared-vertices
   sudo python3 ops/deploy/open-rc1-world.py staging --owner-account-id UUID --slug charge-2 --name "Charge 2" --shared-vertices
   ```

   `--slug` et `--name` valent par défaut `staging` et « Arbestra Bêta », `alpha` et « Arbestra Alpha » pour l'alpha ; `--shared-vertices` est facultatif et sans effet sur un monde déjà converti. L'UUID est celui d'un compte existant du staging (compte auteur, sans droit particulier). Le monde `staging` et le village Test ne sont pas touchés.
5. **Lecture à blanc** : `cleanup` doit répondre « aucun compte ne correspond » avant le provisionnement (voir 7.3).
6. **Prévenir les testeurs**, qui jouent aussi sur staging. Pour comparer deux passages, redémarrer l'API cinq minutes avant chacun (18.9).

### 7.2 Qui lance quoi

Une commande de l'outil sur le VPS s'écrit toujours sous la même forme. `--staging-worlds` donne la valeur de `ARBESTRA_LOAD_STAGING` (les mondes du test) ; l'outil tourne sous l'UID `arbestra-staging`, avec l'environnement du service (`/etc/arbestra/staging.env`) : sa base lui arrive dans `LOAD_DATABASE_URL`, renommée depuis `DATABASE_URL`, jamais en argument ni affichée.

```sh
sudo python3 ops/deploy/load-test.py run staging --staging-worlds charge-1,charge-2 SCRIPT -- ARGUMENTS DU SCRIPT
```

`SCRIPT` vaut `provision`, `grow`, `run`, `sampler` ou `cleanup`. Les arguments du script sont ceux du §3 et du §4, avec `--target staging --confirm-staging`.

- **Provisionnement et nettoyage** (écrivent dans `arbestra_staging`, rôle applicatif du staging : DML, sans DDL, sans accès à `arbestra_alpha`).
- **Échantillonneur** : sur le VPS, même rôle, session en lecture seule ; `--api-pid` = PID de `arbestra-api@staging`.
- **Bots** (`run.ts`) : **depuis une autre machine** (le PC de Tristan), contre `https://staging.arbestra.fr`, pour que leur CPU ne s'ajoute pas à celui de l'alpha. Les identifiants sont copiés du VPS vers cette machine par un canal chiffré, puis effacés après le test. Les bots présentent un jeton de session : le nom du cookie de staging doit être donné, `--cookie-name __Secure-arbestra_staging`.

### 7.3 Déroulé

```sh
# a. À blanc (doit répondre qu'aucun compte ne correspond) :
sudo python3 ops/deploy/load-test.py run staging --staging-worlds charge-1 cleanup -- --target staging --confirm-staging --world charge-1
# b. Bots : 10 par monde, villages répartis (un monde RC1 tient environ 21 villages).
sudo python3 ops/deploy/load-test.py run staging --staging-worlds charge-1,charge-2 provision -- --target staging --confirm-staging --world charge-1 --count 10 --layout spread
sudo python3 ops/deploy/load-test.py run staging --staging-worlds charge-1,charge-2 provision -- --target staging --confirm-staging --world charge-2 --count 10 --start 11 --layout spread
# c. Échantillonneur (arrière-plan, il ne s'arrête plus sur la fermeture de son stdin ; arrêt : SIGINT/SIGTERM).
nohup sudo python3 ops/deploy/load-test.py run staging --staging-worlds charge-1 sampler -- --target staging --confirm-staging --base-url http://127.0.0.1:3200 --world charge-1 --out samples-j.jsonl --api-pid "$(systemctl show -p MainPID --value arbestra-api@staging)" > /dev/null 2>&1 &
# d. Copier les identifiants vers la machine des bots (canal chiffré), puis, sur cette machine, dans apps/load-test :
ARBESTRA_LOAD_STAGING=charge-1,charge-2 npx tsx src/run.ts --target staging --confirm-staging --base-url https://staging.arbestra.fr \
  --world charge-1,charge-2 --credentials bots-staging-charge-1.json,bots-staging-charge-2.json --cookie-name __Secure-arbestra_staging \
  --stages 2,5,10 --stage-seconds 180
```

La tâche provisionnement écrit d'abord les chunks du monde : la première installation d'un monde neuf peut durer plusieurs minutes (§8.1) et pèse sur le CPU du VPS : la lancer hors de l'heure de pointe de l'alpha, et surveiller la charge.

**Paliers.** Le VPS est petit : **2, puis 5, puis 10 bots**, 3 minutes chacun, arrêt automatique par défaut. On ne monte (20, 30) qu'après relecture des résultats et de l'alpha, dans une nouvelle exécution. Au-delà de 30, la machine dédiée (§10) est le bon endroit.

### 7.4 Seuils d'arrêt

Les seuils du §5 s'appliquent (p95, erreurs, santé de l'API). S'y ajoutent deux seuils **de l'hôte**, explicites et réglables, pensés pour un VPS partagé :

| Seuil | Défaut | Option |
|---|---|---|
| charge de l'hôte (load 1 min) par cœur | 1 (soit 2 sur 2 cœurs) ; `0` désactive | `--max-host-load-per-core` |
| mémoire **disponible** (MemAvailable) sous X % du total | 15 ; `0` désactive | `--min-free-mem-percent` |

La mémoire est celle de `MemAvailable` (`/proc/meminfo`) : `os.freemem()` ne donne que `MemFree`, que le cache de pages maintient à 4–10 % sur un VPS sain, ce qui arrêterait tout dès le départ. Hors Linux, repli sur `os.freemem()`.

`run.ts` applique ces deux seuils à chaque vérification (5 s) **lorsqu'il lance lui-même l'échantillonneur**, donc quand il tourne sur le serveur testé (§10). Avec des bots sur une autre machine (le cas staging), l'échantillonneur du VPS ne peut pas arrêter les bots : il écrit une `ALERTE HÔTE` sur sa sortie d'erreur (visible si lancé sans `nohup`, ou en redirigeant sa sortie d'erreur vers un fichier surveillé), et l'opérateur arrête les bots (Ctrl+C). Les options des mêmes noms existent sur `sampler.ts`.

### 7.5 Surveillance de l'alpha pendant le test

- Avant : relevé de référence de l'alpha (santé `/api/health` publique, latence d'une page, charge de l'hôte, `journalctl -u arbestra-api@alpha`).
- Pendant : santé de l'alpha toutes les 10 s depuis la machine des bots (un simple `curl`, hors de l'outil de charge qui refuse toute URL alpha), charge de l'hôte et mémoire disponible dans l'échantillonneur, console NOC de l'alpha ouverte.
- **Arrêt immédiat** (Ctrl+C sur `run.ts` ; les bots ferment leurs flux) si la santé de l'alpha dépasse 1 s, si la charge de l'hôte dépasse le nombre de cœurs, si la mémoire disponible passe sous 15 %, ou sur une plainte d'un joueur.

### 7.6 Après

- `cleanup` à blanc, relu, puis `--apply` (même forme de commande que 7.3 a, avec `--world charge-1` puis `--world charge-2`).
- Résultats (`summary.md`) relus avec Tristan ; **aucun identifiant de bot conservé** : effacer `/srv/arbestra/staging/load-test/out/` et la copie sur la machine des bots.
- Les mondes `charge-*` restent en base (traces de terrain) : ils sont sans villages et peuvent être laissés ou supprimés par une opération d'opérateur séparée, sur décision de Tristan.

## 8. Validation locale du 4 novembre 2026

Machine : le PC de Tristan, déjà chargé (dev du PO actif sur 5173 à 5175, PostgreSQL 17 natif partagé). **Les chiffres absolus ne valent rien** : ils valident l'outil et montrent des tendances, pas une capacité.

Base dédiée `arbestra_load` : créée, migrée (`db:migrate`) et semée (`db:seed`) avec les commandes du dépôt ; API dédiée sur 3300 par `local-api.ts` (durées de construction de 3 s, comme le `.env.example` de développement). Le `pnpm dev` du PO n'a pas été touché.

### 8.1 Provisionnement

| Mesure | Monde `charge` (`cluster`) | Monde `charge-b` (`spread`, `--grant`) |
|---|---|---|
| Villages installés avant « monde plein » | 21 | 18 |
| Première installation d'un monde neuf | 224 s (elle écrit les chunks jouables du monde entier) | environ 87 s |
| Installation suivante, p50 / p95 | 22 à 48 s (3 premières) | 16,5 s / 87 s |
| Point refusé par le serveur malgré le contrôle de terrain | 10 refus, environ 10 s chacun | 46 refus, p50 7,8 s |
| Inscription p50 | 0,58 s | 0,16 s |

Le refus coûte presque une installation : le plan complet (ressources de départ, place disponible) tourne avant de dire non. Une relance du provisionnement sur des bots existants ne fait rien d'autre que vérifier les sessions (3,8 s pour 21 bots).

### 8.2 Paliers 10 puis 30 bots (deux mondes, rythme 8 s)

Seuils d'arrêt relâchés pour observer jusqu'à 30 (`--max-p95-ms 30000 --max-error-rate 25 --max-health-ms 10000`) : avec les seuils par défaut, l'essai s'arrête dès 10 bots.

| Essai | Bots | Commandes p50 / p95 | Présentation p95 | Effet SSE p50 / p95 | Retard scheduler max | Attente pool p95 | `navigation_lock` p95 | CPU API p95 | Boucle API p99 |
|---|---|---|---|---|---|---|---|---|---|
| À froid (premier chargement de chaque village) | 10 | arrêt à 35 s : santé `/api/health` p95 2,6 s | 8,9 s, `NAVIGATION_BUSY` ×5 sur 9 | — | 7,9 s | 885 ms | 2,4 s | 293 % | 1,3 s |
| Mélange complet, à chaud | 10 | 159 ms / 4,8 s | 12,3 s | 43 ms / 694 ms | 21 s | 402 ms | 3,6 s (terraformation) | 234 % | 253 ms |
| Mélange complet, à chaud | 30 | 7,2 s / 17,8 s | 22,2 s, `NAVIGATION_BUSY` ×73 sur 151 | 1,3 s / 5,2 s | 97 s | **9,9 s** | 11,3 s | 339 % | 1,5 s |
| Sans terraformation | 10 | 148 ms / 2,3 s | 2,4 s | 55 ms / 626 ms | 14 s | 541 ms | 0,7 s | 266 % | 964 ms |
| Sans terraformation | 30 | 2,0 s / 9,5 s | 12,3 s, `NAVIGATION_BUSY` ×84 sur 179 | 504 ms / 3,2 s | 79 s | 4,7 s | 12,1 s (amélioration) | 408 % | 1,6 s |

À 30 bots, quatre commandes HUD sur 34 dépassent le délai de 15 s du client (`TIMEOUT`). Les récoltes restent en file jusqu'à 97 s. La boucle d'événements des bots atteint 483 ms à 30 bots sans terraformation : à ce palier, la machine des bots elle-même fausse un peu la mesure.

### 8.3 Ce que l'essai local laisse deviner

Réserve : machine chargée, un seul PostgreSQL partagé avec le dev du PO. Les mécanismes, eux, se lisent dans les phases serveur et ne dépendent pas de la machine.

1. **Le verrou mondial `infrastructure:<monde>` sérialise le monde** (traité le 4 novembre, à valider : [verrous](VERROUS-2026-11-04.md)). Toute commande économique le prend en partage (`beginVillageEconomy`) ; terraformation, construction, amélioration et installation le prennent en exclusif. Un écrivain exclusif bloque tous les villages du monde, et les lecteurs partagés s'accumulent derrière lui : `navigation_lock` p95 de 3,6 s dès 10 bots, 11 à 16 s à 30. Les attentes PostgreSQL les plus vues sont `Lock/advisory`.
2. **Le pool de 8 connexions de l'API s'épuise en conséquence.** Les transactions qui attendent le verrou gardent leur connexion ; les autres requêtes attendent une connexion (9,9 s p95 à 30 bots), le scheduler aussi, puisqu'il partage ce pool : 97 s de retard sur les échéances et les récoltes.
3. **Le worker de trajets est la première file saturée.** Chaque trait de terraformation change l'identité du sol du monde entier, et chaque présentation recalcule alors le réseau de son village : file de 9,3 s p95 dès 10 bots, refus `NAVIGATION_BUSY` en masse à 30 ([dette](DETTE-TECHNIQUE.md) « Trajets »). Sans terraformation, la présentation tombe de 12,3 s à 2,4 s à 10 bots ; à 30, la file sature quand même (32 s p95), sous l'effet des constructions et des améliorations.
4. **Le chargement à froid simultané de 10 villages suffit à dégrader la santé de l'API** (CPU à 290 %, boucle d'événements à 1,3 s) : une rentrée de joueurs après un redémarrage ou un déploiement est un cas à mesurer sur staging.
5. **Un monde RC1 tient 18 à 21 villages** (plus de 50 cases entre deux villages). Cent joueurs demandent environ cinq mondes RC1, ou un monde plus grand.

Ordre suggéré, à confirmer sur staging : portée du verrou mondial et invalidation globale des trajets (les deux premiers maillons de la chaîne), puis un pool séparé ou un worker hors de l'API (le scheduler ne doit plus attendre derrière les commandes).

### 8.4 Nettoyage et état final

- `cleanup.ts` à blanc a listé 35 tables (1 238 notifications, 250 bâtiments, 39 flux privés, entre autres), puis `--apply` a supprimé 40 comptes et 39 villages.
- **Défaut trouvé et corrigé** au premier nettoyage : les suppressions mettent en file des changements des flux privés, publiés au commit par un déclencheur différé, qui recréaient les 39 flux supprimés. Le script publie désormais explicitement (`game_sync_publish()`) avant de supprimer les flux, puis recompte après validation. Les 39 flux résiduels de ce premier passage ont été retirés à la main de la base locale. Le nettoyage corrigé a été revalidé sur 3 bots neufs (provisionnement, jeu, suppression, aucune ligne restante après validation).
- **Limite constatée** : réinstaller un village au même endroit qu'un bot supprimé échoue (erreur 500, `stone_deposits_world_id_cell_x_cell_y_key`) : les gisements ajoutés au monde par l'installation restent. Dans un monde déjà nettoyé, il faut provisionner ailleurs (`--layout spread --seed N`) ou dans un nouveau monde. Le même cas pourrait toucher un vrai joueur si un village était un jour supprimé : à signaler.
- État final de `arbestra_load` : aucun compte bot, un seul village (Clairière, du seed), aucune notification ni flux privé dans les mondes `charge` et `charge-b`, qui restent ouverts (sans villages) avec leurs traces de terrain. L'API dédiée sur 3300 est arrêtée.

## 9. Points à décider par Tristan

- Valider la procédure staging (§7), le créneau et les paliers du premier passage.
- Mondes dédiés au test sur staging (`charge-1`, `charge-2`) : ouverture par l'opérateur (`open-rc1-world.py --slug ... --shared-vertices`, §7.1) ; `provision.ts --create-world` reste refusé hors local.
- VPS partagé de 2 cœurs ou machine dédiée louée (§10) ? Paliers de départ proposés en staging : 2, 5, 10.
- `--grant` (stocks relevés pour atteindre le marché) : acceptable en staging, ou mélange sans marché.
- Mélange par défaut des actions et rythme (8 s) : représentatifs de l'alpha ? Le journal des parcours pourrait les calibrer.
- Seuils d'arrêt par défaut (5 s, 5 %) : ils arrêtent l'essai local dès 10 bots.

## 10. Machine de test dédiée

Un serveur cloud **temporaire**, loué pour l'essai, évite de toucher l'alpha et son VPS. Il est générique : tout hébergeur Linux convient. La cible `--target dedicated` y applique ses propres garde-fous (§6) : refus de l'alpha et du staging (noms, domaines publics, ports), drapeau `--confirm-dedicated`, variable `ARBESTRA_LOAD_DEDICATED_HOST` égale à l'hôte de l'API, base locale suffixée `_load`.

**Dimensionnement.** Pour que la mesure soit utile, la machine doit ressembler au serveur de production visé, pas à celui de l'alpha : indiquer dans les résultats ses cœurs et sa mémoire. Point de départ : 4 vCPU, 8 Go, 40 Go de disque, Debian 13 (PostgreSQL 17 dans le dépôt) ou Ubuntu 24.04 (PostgreSQL 17 par le dépôt PGDG), x86-64. Les bots tournent **sur une autre machine** (le PC de Tristan) ; sinon leur CPU fausse la mesure (voir la boucle d'événements dans `summary.md`).

### 10.1 Installer une release sur une machine neuve

`bootstrap.py` est propre au VPS audité (passerelle Caddy dans Docker, domaines, deux environnements) : il n'est pas utilisé. On réutilise le reste de `ops/deploy/` : le gabarit de service `arbestra-api@.service` (instance `load`), `open-rc1-world.py` et `load-test.py` (environnement `load`) et la fonction `application` du contrôleur `deploy.py`, installé tel quel.

Sur un poste **Linux** (WSL, exécuteur CI), au commit à tester :

```sh
bash ops/deploy/build.sh load        # release.tar.gz et load-test.tar.gz ; aucun domaine, les pages web ne sont pas servies
sha256sum release.tar.gz load-test.tar.gz
scp release.tar.gz load-test.tar.gz ops/deploy/{arbestra-api@.service,deploy.py,open-rc1-world.py,load-test.py} root@HÔTE:/root/
```

Sur la machine, en root :

```sh
# 1. Paquets et Node 24 (version épinglée du bootstrap, vérifiée par SHASUMS256.txt de nodejs.org).
apt-get update && apt-get install -y --no-install-recommends postgresql-17 postgresql-client-17 ca-certificates curl xz-utils
NODE=24.22.0; cd /tmp
curl -fsSLO https://nodejs.org/dist/v$NODE/node-v$NODE-linux-x64.tar.xz
curl -fsSL https://nodejs.org/dist/v$NODE/SHASUMS256.txt | grep " node-v$NODE-linux-x64.tar.xz" | sha256sum -c -
tar -xJf node-v$NODE-linux-x64.tar.xz -C /opt && ln -s /opt/node-v$NODE-linux-x64/bin/node /usr/local/bin/node && cd /root

# 2. Compte de service, dossiers.
useradd --system --create-home --home-dir /var/lib/arbestra-load --shell /usr/sbin/nologin arbestra-load
mkdir -p /srv/arbestra/load/releases /etc/arbestra /var/backups/arbestra /usr/local/lib/arbestra
chmod 700 /var/backups/arbestra
install -m 755 deploy.py /usr/local/sbin/arbestra-deploy
install -m 644 'arbestra-api@.service' /etc/systemd/system/

# 3. Base : un seul rôle (machine jetable, sans donnée réelle) ; mot de passe tiré au hasard, jamais affiché.
PW=$(openssl rand -hex 32)
runuser -u postgres -- psql -v ON_ERROR_STOP=1 -c "CREATE ROLE arbestra_load LOGIN PASSWORD '$PW'" -c "CREATE DATABASE arbestra_load OWNER arbestra_load"
install -m 600 /dev/null /etc/arbestra/load.env
printf 'DATABASE_URL=postgresql://arbestra_load:%s@127.0.0.1:5432/arbestra_load\nNODE_ENV=production\nHOST=127.0.0.1\nPORT=3400\nCOOKIE_NAME=arbestra_session\nTRUSTED_PROXY_CIDRS=127.0.0.1\nEXPEDITION_WORKERS=1\nSCHEDULED_TASK_POLL_INTERVAL_MS=1000\n' "$PW" > /etc/arbestra/load.env
unset PW

# 4. Release : extraction sous l'UID du service, lien courant, migrations.
REV=$(tar -xzOf release.tar.gz revision)
install -d -o arbestra-load -g arbestra-load -m 755 /srv/arbestra/load/releases/$REV
cp release.tar.gz /tmp/release.tar.gz && chmod 644 /tmp/release.tar.gz
runuser -u arbestra-load -- tar -xzf /tmp/release.tar.gz --no-same-owner -C /srv/arbestra/load/releases/$REV && rm /tmp/release.tar.gz
ln -sfn /srv/arbestra/load/releases/$REV /srv/arbestra/load/current
systemd-run --wait --collect --pipe -p User=arbestra-load -p EnvironmentFile=/etc/arbestra/load.env \
  -p WorkingDirectory=/srv/arbestra/load/current/api /usr/local/bin/node dist/database/migrate.js

# 5. Service API (gabarit de ops/deploy, instance « load »). Sur une machine plus grande, relever les limites mémoire :
#    systemctl edit arbestra-api@load  ->  [Service] MemoryHigh=3G, MemoryMax=4G
systemctl daemon-reload && systemctl enable --now arbestra-api@load
curl -fsS http://127.0.0.1:3400/api/health
```

Les migrations créent le schéma seulement ; **jamais `db:seed`** ici non plus. Le compte auteur du monde s'inscrit par l'API (`POST /api/auth/register`, corps `{"email":"...","password":"..."}` ; non rejoué depuis cette procédure, à vérifier au premier passage), puis son identifiant est lu : `runuser -u postgres -- psql arbestra_load -Atc "select id from accounts where email = '...'"`.

Ouvrir un monde, convertir en sommets partagés, installer l'outil (même commandes que sur staging, environnement `load`, monde `charge-1` par défaut) :

```sh
python3 open-rc1-world.py load --owner-account-id UUID --shared-vertices
python3 load-test.py install load load-test.tar.gz
```

### 10.2 Exécuter l'outil en cible dédiée

L'API écoute sur `127.0.0.1:3400` : aucun port public. Les bots l'atteignent par un **tunnel SSH** depuis leur machine (`ssh -N -L 3400:127.0.0.1:3400 root@HÔTE`), donc `--base-url http://127.0.0.1:3400` et `ARBESTRA_LOAD_DEDICATED_HOST=127.0.0.1` ; le tunnel ajoute un peu de latence, à signaler dans les résultats. Autre option : ouvrir le port 3400 au seul pare-feu de l'hébergeur pour l'adresse de la machine des bots, `HOST=0.0.0.0`, `--base-url http://ADRESSE:3400` et `ARBESTRA_LOAD_DEDICATED_HOST=ADRESSE` ; le trafic est alors en clair, ce qui reste acceptable pour des comptes de bots jetables, jamais pour de vrais comptes.

Sur la machine de test, mêmes formes de commande que sur staging (§7.2), avec `--dedicated-host` au lieu de `--staging-worlds` et `--target dedicated --confirm-dedicated` au lieu de `--target staging --confirm-staging` :

```sh
python3 load-test.py run load --dedicated-host 127.0.0.1 provision -- --target dedicated --confirm-dedicated --world charge-1 --count 20 --layout spread
nohup python3 load-test.py run load --dedicated-host 127.0.0.1 sampler -- --target dedicated --confirm-dedicated --base-url http://127.0.0.1:3400 --world charge-1 --out samples.jsonl --api-pid "$(systemctl show -p MainPID --value arbestra-api@load)" > /dev/null 2>&1 &
```

Sur la machine des bots (tunnel ouvert) :

```sh
ARBESTRA_LOAD_DEDICATED_HOST=127.0.0.1 npx tsx src/run.ts --target dedicated --confirm-dedicated --base-url http://127.0.0.1:3400 \
  --world charge-1 --credentials bots-dedicated-charge-1.json --stages 10,30,60 --stage-seconds 180
```

Un monde RC1 tient environ 21 villages : pour plus de bots, ouvrir `charge-2`, `charge-3` (`open-rc1-world.py load --slug charge-2 --name "Charge 2" --shared-vertices`) et donner la liste à `--world`.

Les seuils d'hôte du §7.4 s'appliquent ; leur valeur par défaut (charge égale au nombre de cœurs) est faite pour le VPS partagé : sur une machine dédiée, le but est de **trouver** la saturation, relever `--max-host-load-per-core` (par exemple 2) est légitime, à écrire dans le compte rendu.

### 10.3 Détruire la machine

1. Rapatrier les résultats utiles (`/srv/arbestra/load/load-test/out/run-*/summary.md` et `result.json`) ; **ne pas** rapatrier `bots-*.json` (identifiants jetables).
2. Fermer le tunnel SSH, effacer les identifiants sur la machine des bots (`apps/load-test/out/bots-dedicated-*.json`).
3. **Détruire l'instance** chez l'hébergeur (suppression, pas arrêt : un serveur arrêté est encore facturé, ainsi que son disque, ses instantanés et son adresse IP fixe) ; supprimer aussi volumes, instantanés et adresses réservées.
4. Vérifier dans la console de l'hébergeur que plus aucune ressource ne court, et révoquer la clé SSH ou l'accès créés pour l'occasion.

## 11. Relevé de l'alpha du 11 novembre 2026 (lecture seule)

But : un premier ordre de grandeur, et de quoi caler le mélange des bots avant de louer une machine.

**Machine.** VPS de 2 vCPU et 3,8 Go, partagé par l'alpha, le staging, la passerelle Caddy et la démo Waar. Charge moyenne de 0,3 à 0,5 ; 2,4 Go de mémoire utilisés.

**Consommation.** Moyenne sur la durée de vie des processus :

| Processus | CPU moyen | Mémoire |
|---|---|---|
| API de l'alpha (depuis le 5 novembre ; inclut le worker) | 9 573 s en 6,9 jours, soit **1,6 % d'un cœur** | 608 Mo (pic à 672 Mo) |
| PostgreSQL 17 (depuis le 16 octobre ; alpha, staging et autres bases) | 71 138 s en 26 jours, soit 3,2 % d'un cœur | 584 Mo |
| API du staging | — | 120 Mo |

**Activité.**
- 7 villages pour 7 comptes ; 1 à 2 villages actifs par jour sur les 7 derniers jours.
- 100 à 300 missions lancées par jour et par village actif (récoltes, extractions, constructions).
- Heure la plus chargée : 107 missions pour un seul village, soit environ 1,8 par minute.
- Le journal des parcours n'est pas activé sur l'alpha (`player_journey_events` vide). Une mission n'est pas une commande : une commande peut lancer plusieurs missions, et le scheduler en relance.

**Retard du worker (24 dernières heures).** Délai entre la disponibilité d'une tâche et son achèvement :
- médiane sous 1 s pour tous les types ;
- p95 de 36 s pour `harvest.intent` et de 12 s pour `deposit.worksite.wake`.

Sur 7 jours, ces retards viennent d'une dizaine d'épisodes, tous des rafales d'un seul joueur. Exemple : le 10 novembre à 21 h 56 UTC, une vingtaine d'intentions de récolte soumises en quelques secondes ont été traitées l'une après l'autre, à raison d'environ 0,5 à 0,7 s chacune. La dernière est passée après 53 s, et les réveils de chantier ont attendu derrière elle. Autres épisodes : 6 novembre à 23 h 56 (60 tâches, 66 s au plus), 9 novembre à 18 h 45 (11 tâches, 45 s au plus).

**Lecture.**
- Avec un ou deux joueurs, la charge moyenne est négligeable. On ne peut donc pas extrapoler le coût par joueur à partir de l'alpha.
- La limite visible n'est ni le CPU ni la mémoire : c'est le **worker séquentiel**. Une intention de récolte occupe environ 0,5 s, essentiellement en calcul de trajets sous verrou. Le worker traite donc 1,5 à 2 intentions par seconde pour **tout** le serveur, et une rafale d'un seul joueur retarde déjà tous les autres de dizaines de secondes.
- C'est exactement ce que visent T2 (tournées de jardin sans réseau complet) et T6 (calcul hors verrou) de la [refonte des trajets](SPEC-REFONTE-TRAJETS-2026-11-10.md), ainsi que la sortie du worker du processus de l'API.

**Pour les bots.** Une action toutes les 8 s par bot, soit 7,5 par minute, dépasse l'heure la plus chargée d'un vrai joueur (environ 1,8 mission par minute). Le mélange par défaut est donc pessimiste, ce qui convient à un premier passage. À mesurer en priorité : le retard du worker (p95 par type de tâche), avant le CPU.

## 12. Premier passage sur staging, 15 novembre 2026

Lancé sur demande de Tristan (« commence les tests de charge sur staging »), dimanche de 8 h 47 à 9 h 10 UTC, hors pointe. Release staging `367c12e` (`staging-2026.11.05.3`), donc **avant T1 et T2** : c'est la mesure de référence T0 sur staging de la [refonte des trajets](SPEC-REFONTE-TRAJETS-2026-11-10.md). Procédure du §7, paliers par défaut (2, 5, 10 bots, 3 minutes, rythme 8 s), sans `--grant`.

**Préparation.** Mondes `charge-1` et `charge-2` ouverts (sommets partagés, sauvegarde préalable par le script), 10 bots par monde en `spread` (environ 1 min par monde). Deux défauts d'outillage corrigés en chemin (`b69a065`) :
- `open-rc1-world.py` cherchait `--shared-vertices` dans le JS compilé, qui déclare l'option sans tirets : toute release était refusée.
- l'archive de l'outil ne contenait pas `spawn-compute-worker.js` (chargé par `new Worker(URL)`, donc ignoré par `tsc`) : chaque installation échouait en `SPAWN_COMPUTE_FAILED`. Le worker de navigation est ajouté pour la même raison.

**Résultats** (`run.ts` depuis le PC de Tristan, échantillonneur sur le VPS) :

| Palier | Commandes | Erreurs | p95 commandes | p95 présentation | Attente worker de trajets p95 | Charge hôte p95 | CPU API staging p95 | Retard scheduler max | Santé alpha (publique) max |
|---|---|---|---|---|---|---|---|---|---|
| 2 | 47 | 0 | 338 ms | 1,08 s | — | 1,34 | 98 % | 2,0 s | 0,58 s (sur tout le passage) |
| 5 | 83 | 0 | 398 ms | 4,92 s | 3,28 s | 1,82 | 127 % | 7,4 s | |
| 10 | 178 | 0 | 735 ms | 5,46 s | 3,97 s | **4,37** | 132 % | 6,5 s | |

Mémoire disponible au plus bas : 841 Mo (22 %). Aucun refus de verrou, aucune erreur ; refus métier ponctuels (`ENGAGED_PASSAGE`, `POPULATION_*`).

**Lecture.**
- **Première ressource saturée : le worker de trajets de la présentation**, dès 5 bots : file p95 3,3 s puis 4 s, calcul p95 3,7 puis 4,5 s. C'est le réseau « tous buts » que T4 retire ; T2 l'a déjà sorti des tournées de jardin, mais pas de la présentation.
- À 10 bots, la **charge de l'hôte dépasse le seuil de 2** (alertes de l'échantillonneur de 9 h 05 à la fin) : le VPS de 2 cœurs ne tient pas 10 bots pessimistes à côté de l'alpha. L'alpha est resté sain (santé publique ≤ 0,58 s, contrôlée toutes les 10 s par le PC des bots).
- Après l'arrêt des bots, la charge est restée vers 3 pendant quelques minutes : les villages des bots continuent de tourner par le scheduler (staging à 15 à 60 % d'un cœur), et l'API de l'alpha consommait au même moment 25 à 95 % d'un cœur, avec 3 connexions établies. Hypothèse : un joueur actif sur l'alpha, sans lien avec le test (les bots ne visent que staging). **Non vérifié** : les sessions de l'alpha n'ont pas été lues.
- Les colonnes serveur du résumé (`summary.md`) sont vides quand l'échantillonneur tourne sur une autre machine que les bots ; les chiffres serveur ci-dessus viennent de `samples-j.jsonl`, agrégé à la main.

**État laissé.** 20 bots et leurs villages en place dans `charge-1` et `charge-2` (pour un passage après T1 et T2) ; outil installé pour `367c12e` ; échantillonneur arrêté ; copie locale des identifiants effacée ; identifiants et échantillons dans `/srv/arbestra/staging/load-test/out/`. Nettoyage (§7.6) à faire après le passage de comparaison.

**Suite proposée.** Ne pas monter au-delà de 10 bots sur ce VPS. Déployer T1 et T2 sur staging, puis rejouer les mêmes paliers pour l'avant/après T0 → T2 ; les paliers 20 et 30 et la décision sur la taille du monde demandent la machine dédiée (§10).

## 13. Deuxième passage sur staging, après T1 et T2 (15 novembre 2026)

Release `9667c4b` (`staging-2026.11.15.1` : T1, T2a, T2b, migrations 082 à 084), de 12 h 05 à 12 h 15 UTC. Mêmes 20 bots, mêmes paliers, même rythme. **Différences de contexte** : les villages des bots ont trois heures de plus (plus de bâtiments et de chantiers), et c'est la mi-journée sur l'alpha au lieu du matin.

| Palier 10 bots | T0 (§12) | T1 + T2 |
|---|---|---|
| Commandes / erreurs | 178 / 0 | 172 / 1 (`NAVIGATION_BUSY` sur une présentation) |
| p95 des commandes | 735 ms | **570 ms** |
| p95 `upgrade` / `terraform` | 1 630 / 2 596 ms | **711 / 665 ms** |
| Attente du verrou de navigation du monde p95 (max par type) | 575 ms (`upgrade`) | 287 ms (`terraform`) |
| p95 présentation | 5,46 s | 6,78 s |
| Attente du worker de trajets p95 (présentation) | 3,97 s | 4,17 s |
| Charge de l'hôte p95 | 4,37 | **2,5** (7 alertes au lieu de 20) |
| Retard du scheduler max (5 bots / 10 bots) | 7,4 s / 6,5 s | **1,3 s / 2,8 s** |
| CPU de l'API staging p95 | 132 % | 128 % |

**Lecture.**
- Ce que T1 et T2 visaient s'améliore : commandes plus rapides, moins d'attente sur le verrou de navigation du monde, scheduler deux à cinq fois moins en retard, hôte nettement moins chargé.
- **La présentation reste la première ressource saturée**, dès 5 bots, et n'est pas meilleure : elle construit toujours le réseau « tous buts ». C'est l'objet de T3 puis T4 ; la mesure confirme l'ordre de la spec.
- Alpha : santé publique sous 0,7 s, sauf **une mesure isolée à 2,6 s** à 12 h 10 UTC (palier 5, charge de l'hôte vers 1,4). La garde arrêtait les bots après deux mesures consécutives au-dessus de 1 s : elle ne s'est pas déclenchée. Cause non identifiée.

**État laissé.** Bots et villages en place ; outil installé pour `9667c4b` ; échantillonneur arrêté ; copie locale des identifiants effacée. Nettoyage (§7.6) sur décision de Tristan.

## 14. Troisième passage sur staging, trajets de village dans le navigateur (25 décembre 2026)

Lancé sur demande de Tristan, de 12 h 42 à 12 h 52 UTC, sans arrêt automatique. Release `12e4383` (`staging-2026.12.24.2`), qui contient les tranches A et B des [trajets de village](SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md) : le serveur ne calcule plus aucun chemin à l'intérieur d'un village. Mêmes paliers, même rythme et même mélange qu'en novembre, 20 bots neufs dans deux mondes neufs (`charge-1`, `charge-2`), bots sur le PC de Tristan.

| Palier 10 bots | T0, 15 nov. (§12) | T1 + T2, 15 nov. (§13) | 25 déc. |
|---|---|---|---|
| Commandes / erreurs | 178 / 0 | 172 / 1 | **192 / 0** |
| p95 présentation | 5,46 s | 6,78 s | **0,46 s** |
| Attente du worker de trajets p95 (présentation) | 3,97 s | 4,17 s | **aucun appel** |
| p95 des commandes | 735 ms | 570 ms | **313 ms** |
| p95 `upgrade` / `terraform` | 1 630 / 2 596 ms | 711 / 665 ms | 788 / **1 374 ms** |
| Retard du scheduler max | 6,5 s | 2,8 s | **0,6 s** |
| Charge de l'hôte p95 (2 cœurs) | 4,37 | 2,5 | **1,3** |
| CPU de l'API staging p95 | 132 % | 128 % | **44 %** |

| 25 décembre, par palier | 2 bots | 5 bots | 10 bots |
|---|---|---|---|
| Commandes / erreurs / refus métier | 46 / 0 / 0 | 89 / 0 / 2 | 192 / 0 / 1 |
| p95 des commandes | 194 ms | 312 ms | 313 ms |
| Présentation, médiane / p95 | 161 / 481 ms | 175 / 454 ms | 161 / 460 ms |
| Récolte, médiane / p95 | 47 / 96 ms | 49 / 151 ms | 45 / 123 ms |
| Sites et effectifs d'extraction, médiane / p95 | 89 / 161 ms | 75 / 112 ms | 83 / 313 ms |
| Retard du scheduler max | 0,9 s | 0,9 s | 0,6 s |
| Machine entière, CPU moyen / p95 | 17 / 28 % | 21 / 33 % | 29 / 43 % |
| dont API staging, fil principal (moyenne, % d'un cœur) | 5 % | 8 % | 13 % |
| dont PostgreSQL pour staging (moyenne, % d'un cœur) | 6 % | 9 % | 18 % |
| Mémoire disponible au plus bas | 1 325 Mo | 1 250 Mo | 1 204 Mo |

**Lecture.**
- **Le verrou de novembre a sauté.** La présentation reste au même niveau de 2 à 10 bots. Sur 727 requêtes, aucune n'a de phase de calcul de trajets, et les workers de l'API sont restés à 0 % de CPU.
- **Aucune ressource n'est saturée à 10 bots**, au sens des seuils du §5. La règle « pas plus de 10 bots sur ce VPS » (§12) ne tient donc plus.
- **Premier poste de coût : PostgreSQL**, devant le fil principal de l'API. C'est lui qui croît le plus vite avec le nombre de bots, sans attente de verrou notable.
- **La terraformation est le point faible.** Médiane de 158 ms, mais 4 traits sur 35 dépassent 1,1 s, dont environ 1 s en SQL. Cause non recherchée.
- Alpha : santé publique sous 0,42 s sur 58 contrôles, tous réussis.
- Aucune erreur 503 pendant le passage.

**Limites.**
- **Les villages sont neufs** : peu de bâtiments, d'habitants et de missions en cours. Ils se comparent au §12 (villages neufs aussi), moins au §13. Le coût d'un village développé n'est pas mesuré ici.
- **Marché et expéditions non sollicités** (hôtel de ville niveau 2 et cartographe absents). Leurs trajets sont encore calculés par le serveur.
- D'autres changements que les trajets de village sont arrivés depuis novembre : l'écart mesure l'ensemble. Seule l'absence de calcul de trajets est attribuable à la tranche A.
- Le palier où la machine sature n'est pas connu. L'augmentation est d'environ 1,6 point de CPU de la machine par bot ; la prolonger au-delà de 10 bots serait une hypothèse, pas une mesure.
- La présentation compte aussi les réponses « rien de changé » (304), comme en novembre : 43 sur 141 à 10 bots. Sans elles, la médiane est de 173 ms et le p95 de 0,53 s.
- Les deux premières présentations, au démarrage et hors fenêtre stable, ont pris 1,5 et 1,7 s.

**État laissé.** Mondes, 20 bots et villages en place ; outil installé pour `12e4383` ; relevés arrêtés ; copie locale des identifiants effacée. Identifiants et échantillons dans `/srv/arbestra/staging/load-test/out/` (fichiers de novembre gardés, préfixe `novembre-` pour les identifiants). Deux sauvegardes de la base avant l'ouverture des mondes. Nettoyage (§7.6) après le passage suivant.

**Suite proposée.** Palier de 20 bots avec ceux déjà créés, puis mondes supplémentaires jusqu'à trouver la limite de ce VPS. La machine dédiée (§10) n'est plus un préalable. Un passage avec `--grant` ou des villages développés, marché compris, donnerait un chiffre plus proche de vrais joueurs.

## 15. De 20 à 50 bots, villages neufs (25 décembre 2026)

Suite du §14 sur demande de Tristan, de 13 h 05 à 13 h 17 UTC : même release, mêmes gestes, même rythme (un geste toutes les 8 s en moyenne par bot), paliers de 180 s, seuils de l'hôte désactivés. 50 bots dans cinq mondes (`charge-1` à `charge-5`, 10 bots chacun).

| Bots | 20 | 30 | 40 | 50 |
|---|---|---|---|---|
| Commandes / erreurs / refus métier | 380 / 0 / 2 | 543 / 0 / 13 | 682 / 0 / 11 | 847 / 0 / 24 |
| Commandes, médiane / p95 | 110 ms / 518 ms | 128 ms / 697 ms | 248 ms / 1,61 s | 560 ms / 2,22 s |
| Présentation, médiane / p95 | 266 ms / 708 ms | 372 ms / 984 ms | 622 ms / 1,81 s | 1,01 s / 2,53 s |
| Lectures de présentation | 270 | 387 | 488 | 593 |
| Récolte | 51 ms / 181 ms | 59 ms / 220 ms | 79 ms / 545 ms | 202 ms / 1,00 s |
| Construction | 131 ms / 459 ms | 158 ms / 539 ms | 375 ms / 1,52 s | 643 ms / 1,51 s |
| Amélioration | 447 ms / 824 ms | 310 ms / 806 ms | 820 ms / 3,59 s | 1,28 s / 3,62 s |
| Terraformation | 268 ms / 1,50 s | 329 ms / 1,92 s | 555 ms / 2,72 s | 1,24 s / 3,02 s |
| Extraction (HUD) | 99 ms / 448 ms | 136 ms / 564 ms | 290 ms / 1,42 s | 598 ms / 2,13 s |
| Attente de connexion PostgreSQL p95 (pire type) | 0 ms | 0 ms | 1,44 s | 1,84 s |
| Retard du scheduler max | 1,45 s | 1,9 s | 9,98 s | 22,3 s |
| Machine entière, CPU moyen / p95 | 49 / 65 % | 63 / 85 % | 79 / 94 % | 90 / 95 % |
| API, fil principal | 29 % | 37 % | 48 % | 55 % |
| API, ramasse-miettes et compilation | 12 % | 17 % | 24 % | 30 % |
| API, workers de trajets | 0 % | 0 % | 0 % | 0 % |
| PostgreSQL pour staging | 33 % | 45 % | 60 % | 69 % |
| Charge de l'hôte p95 | 1,9 | 2,7 | 4,8 | 6,7 |
| Mémoire disponible au plus bas | 1313 Mo | 1252 Mo | 1176 Mo | 1131 Mo |
| Santé publique de l'alpha max | 0,19 s | 0,20 s | 0,22 s | 0,17 s |

Les pourcentages de l'API et de PostgreSQL sont des parts **d'un cœur** ; la machine en a deux, partagés avec l'alpha.

**Lecture.**
- **50 bots passent sans aucune erreur**, mais la machine est alors à 90 % en moyenne.
- **Confortable jusqu'à 30 bots.** À 40, les requêtes commencent à attendre une connexion PostgreSQL (seuil du §5 dépassé) et le scheduler prend du retard.
- **La limite est le processeur**, partagé entre PostgreSQL et l'API. L'attente de connexions en est au moins en partie la conséquence : des requêtes plus lentes gardent leur connexion plus longtemps. Agrandir le pool n'a pas été essayé.
- **La présentation prend 50 à 59 % du temps de traitement** des requêtes, à tous ces paliers.
- Aucun calcul de trajet.

## 16. De 2 à 50 bots, gros villages (25 décembre 2026)

Lancé sur demande de Tristan, de 13 h 41 à 14 h 03 UTC, avec les mêmes bots et les mêmes mondes. Entre-temps, `grow.ts` a porté chaque village à 48 maisons, environ 200 parcelles de jardin et 615 habitants en 570 à 600 groupes, soit la taille des plus gros villages de l'alpha. Profil `established` (§3) : récoltes au pinceau, constructions, améliorations, ateliers, marché, et relecture de la présentation au même rythme que le vrai jeu. Arrêt automatique relevé à 10 s de p95 : avec le seuil par défaut (5 s), le palier de 50 bots aurait été interrompu.

| Bots | 2 | 5 | 10 | 20 | 30 | 40 | 50 |
|---|---|---|---|---|---|---|---|
| Commandes / erreurs / refus métier | 43 / 0 / 0 | 92 / 0 / 0 | 187 / 0 / 3 | 357 / 0 / 7 | 445 / 0 / 7 | 592 / 1 / 29 | 563 / 2 / 23 |
| Commandes, médiane / p95 | 94 ms / 238 ms | 93 ms / 385 ms | 110 ms / 477 ms | 212 ms / 2,23 s | 798 ms / 3,48 s | 1,21 s / 4,74 s | 3,85 s / 8,43 s |
| Présentation, médiane / p95 | 226 ms / 348 ms | 319 ms / 668 ms | 333 ms / 622 ms | 462 ms / 4,01 s | 1,36 s / 4,31 s | 1,78 s / 4,22 s | 5,39 s / 8,65 s |
| Lectures de présentation | 21 | 36 | 72 | 171 | 214 | 259 | 272 |
| Récolte | 43 ms / 123 ms | 43 ms / 194 ms | 48 ms / 197 ms | 98 ms / 884 ms | 203 ms / 1,08 s | 495 ms / 1,88 s | 2,42 s / 3,81 s |
| Construction | 97 ms / 186 ms | 104 ms / 385 ms | 127 ms / 940 ms | 202 ms / 2,34 s | 807 ms / 2,88 s | 1,23 s / 2,66 s | 3,12 s / 4,91 s |
| Amélioration | 238 ms / 247 ms | 203 ms / 230 ms | 222 ms / 400 ms | 228 ms / 4,17 s | 1,25 s / 2,66 s | 1,68 s / 5,58 s | 4,22 s / 8,00 s |
| Terraformation | — | 184 ms / 841 ms | 217 ms / 1,05 s | 560 ms / 3,22 s | 1,66 s / 3,66 s | 2,91 s / 5,67 s | 7,30 s / 10,37 s |
| Extraction (HUD) | 89 ms / 108 ms | 82 ms / 310 ms | 89 ms / 477 ms | 211 ms / 2,96 s | 971 ms / 3,11 s | 1,78 s / 4,22 s | 5,74 s / 8,04 s |
| Atelier | 143 ms / 151 ms | 93 ms / 109 ms | 126 ms / 977 ms | 207 ms / 1,17 s | 558 ms / 2,20 s | 1,66 s / 3,88 s | 3,51 s / 4,97 s |
| Attente de connexion PostgreSQL p95 (pire type) | 26 ms | 40 ms | 30 ms | 714 ms | 2,57 s | 5,13 s | 16,68 s |
| Retard du scheduler max | 0,92 s | 1,13 s | 1,1 s | 2,95 s | 30,56 s | 64,2 s | 193,77 s |
| Machine entière, CPU moyen / p95 | 19 / 29 % | 24 / 40 % | 36 / 49 % | 57 / 86 % | 92 / 98 % | 96 / 99 % | 94 / 99 % |
| API, fil principal | 6 % | 10 % | 18 % | 31 % | 41 % | 46 % | 49 % |
| API, ramasse-miettes et compilation | 1 % | 4 % | 7 % | 16 % | 35 % | 35 % | 35 % |
| API, workers de trajets | 0 % | 0 % | 2 % | 8 % | 37 % | 30 % | 19 % |
| PostgreSQL pour staging | 8 % | 12 % | 21 % | 34 % | 48 % | 56 % | 57 % |
| Charge de l'hôte p95 | 1,6 | 1,6 | 1,5 | 3,2 | 5,8 | 6,6 | 6,6 |
| Mémoire disponible au plus bas | 1403 Mo | 1341 Mo | 1092 Mo | 1023 Mo | 862 Mo | 837 Mo | 846 Mo |
| Santé publique de l'alpha max | 0,22 s | 0,24 s | 0,28 s | 0,42 s | 0,25 s | 0,18 s | 0,25 s |

**Lecture.**
- **Confortable jusqu'à 10 bots, limite vers 20, saturé à 30.** À 20 bots la médiane reste bonne (0,21 s), mais une commande sur vingt dépasse 2,2 s. À 30, la machine est à 92 %.
- **À 50 bots, le serveur ne suit plus** : il traite un peu moins de commandes qu'à 40 (563 contre 592) et le scheduler a jusqu'à 3 min 14 s de retard : des fins de chantier ou de récolte peuvent donc arriver en retard.
- **Il ne tombe pas** : 3 commandes en erreur sur 2 279, toutes des 503 « réessayez », plus 9 devis de trajet refusés faute de place (`TRADE_PREPARATION_BUSY`).
- **Des villages sans joueur connecté ne coûtent presque rien.** Avant l'arrivée des bots, la machine était à 16 % avec les 50 gros villages, contre 13 à 17 % avec des villages neufs.
- **Les devis de trajet du marché sont le nouveau point faible.** Accepter une offre demande au serveur le trajet exact entre deux villages : 2 s en médiane à 10 bots, 21 s à 30 bots, 74 s au pire. À 30 bots, 17 devis occupent 40 % du temps de traitement cumulé, et les workers de trajets 37 % d'un cœur.
- **La présentation reste le premier poste hors devis** : 0,33 s en médiane à 10 bots, contre 0,16 s pour un village neuf.
- **La mémoire de l'API passe de 471 à 667 Mo** au plus haut, et le ramasse-miettes avec la compilation à 35 % d'un cœur. Le lien avec la taille des présentations ou les calculs de trajets n'a pas été cherché.
- Alpha : santé publique sous 0,42 s, tous les contrôles réussis.

**Limites, pour les §15 et §16.**
- **Un bot n'est pas un joueur** : il agit toutes les 8 s sans pause. Un vrai joueur lit, réfléchit, laisse l'onglet ouvert. Le nombre de joueurs connectés que tient le serveur est sans doute plus élevé que le nombre de bots, dans un rapport non mesuré.
- **Le §16 change trois choses à la fois** : la taille des villages, les gestes joués et le rythme de relecture. L'écart avec le §15 mesure l'ensemble, pas la taille seule.
- **Les paliers s'enchaînent sans pause** : le retard accumulé à 30 bots pèse sur 40, puis sur 50.
- **Au §16, le PC des bots a gêné la mesure à 20, 30 et 50 bots** (vu après coup, en écrivant le §18) : leur boucle a pris jusqu'à 2,5 s de retard à 20 bots. Côté serveur, le p95 des gestes y est de 1,00 s, contre 2,23 s vus par les bots.
- Les villages ont grandi d'un coup : carrés de jardins, peu de routes, stocks remplis. Un village de joueur est moins régulier.
- **Aucune expédition** : une erreur de `grow.ts` a empêché la pose des universités, donc pas de cartographe. Leur coût n'est pas mesuré. L'outil est corrigé depuis et vérifié en local (université de niveau 2, 3 cartographes) ; les 50 villages de staging n'en ont pas.
- Un seul passage par palier ; 4 à 17 devis de trajet selon le palier, des chiffres à prendre comme un ordre de grandeur.
- Serveur partagé avec l'alpha, 2 cœurs. Rien ici ne dit ce que donnerait une machine plus grande.

**État laissé sur staging.** Cinq mondes `charge-1` à `charge-5`, 50 bots et leurs gros villages, une sauvegarde de la base avant l'ouverture de chaque monde. Nettoyage (§7.6) à confirmer par Tristan.

**Suite proposée**, par gain attendu : les devis de trajet entre villages, puis le coût de la présentation, puis la sortie du scheduler hors de l'API. Refaire ensuite le §16 à l'identique, avec les mêmes villages.

## 17. Avant et après la présentation par calques (25 décembre 2026)

Même campagne qu'au §16 (mêmes bots, mêmes mondes, mêmes paliers), jouée trois fois dans la même journée, chaque fois cinq minutes après le redémarrage de l'API :

| Heure UTC | Version | Contenu | Résultat |
|---|---|---|---|
| 18 h 10 | `staging-2026.12.25.1` (`f5adaa6`) | référence : trajets entre villages accélérés, présentation inchangée | arrêt après 27 s à 50 bots |
| 19 h 51 | `staging-2026.12.25.2` (`7c02033`) | présentation par calques (PR #52) | **API à court de mémoire à l'arrivée de 30 bots** |
| 20 h 30 | `staging-2026.12.25.3` (`ba42555`) | la même, fuite corrigée (PR #56) | arrêt après 45 s à 50 bots |

**La fuite.** Chaque retouche de terrain ou arbre coupé laissait en mémoire l'ancien sol de la fenêtre, environ 1 Mo. Le tas de Node, limité à 368 Mo sur ce serveur, était plein au bout de 17 minutes. Un test vérifie maintenant que ces sols sont libérés, et `AGENTS.md` demande de mesurer la mémoire de tout nouveau cache pendant que les données changent. L'alpha n'a jamais eu cette version.

**Durées mesurées par le serveur**, médiane / p95, avant → après :

| Bots | Présentation | Part du temps de traitement | Gestes des joueurs | Temps de traitement cumulé, par seconde |
|---|---|---|---|---|
| 10 | 302 / 646 ms → **78 / 232 ms** | 43 % → 20 % | 70 / 316 ms → 67 / 381 ms | 0,36 s → 0,26 s |
| 20 | 390 ms / 1,08 s → **83 / 268 ms** | 45 % → 17 % | 130 / 840 ms → 81 / 644 ms | 1,14 s → 0,73 s |
| 30 | 793 ms / 1,79 s → **121 / 566 ms** | 33 % → 15 % | 355 ms / 1,87 s → 158 ms / 1,29 s | 3,26 s → 1,77 s |
| 40 | 1,45 / 3,25 s → 753 ms / **4,31 s** | 31 % → 20 % | 975 ms / 3,71 s → **1,18 / 5,92 s** | 9,19 s → 10,02 s |

**Vu par les bots et par la machine**, avant → après :

| Bots | 10 | 20 | 30 | 40 |
|---|---|---|---|---|
| Commandes traitées | 187 → 187 | 358 → 359 | 480 → 536 | 635 → 613 |
| Commandes en erreur | 0 → 0 | 0 → 0 | 1 → 0 | 2 → 6 |
| Commandes, médiane | 110 → 108 ms | 229 → 126 ms | 856 → 217 ms | 1,20 → 1,39 s |
| Commandes, p95 | 373 → 430 ms | 1,11 s → 690 ms | 3,18 → 1,37 s | 4,00 → 6,75 s |
| Présentation, médiane | 359 → 138 ms | 516 → 142 ms | 1,15 s → 192 ms | 1,70 s → 976 ms |
| Machine entière, CPU moyen | 37 → 34 % | 56 → 50 % | 76 → 70 % | 91 → 90 % |
| API, fil principal | 19 → 15 % | 33 → 25 % | 44 → 37 % | 54 → 45 % |
| API, ramasse-miettes et compilation | 8 → 6 % | 14 → 10 % | 23 → 22 % | **31 → 41 %** |
| PostgreSQL pour staging | 22 → 23 % | 38 → 38 % | 53 → 51 % | 65 → 61 % |
| Attente de connexion PostgreSQL p95 (pire type) | 39 → 1 ms | 57 → 83 ms | 971 → 674 ms | 4,85 → 8,29 s |
| Retard du scheduler max | 0,94 → 0,91 s | 1,87 → 1,95 s | 9,06 → 6,77 s | 29,2 → 43,0 s |

**Lecture.**
- **Jusqu'à 30 bots, le gain est net.** La présentation est 4 à 6,5 fois plus rapide côté serveur et n'est plus la première dépense. Les autres gestes en profitent : à 30 bots, leur médiane est divisée par deux.
- **30 bots deviennent jouables** : 217 ms en médiane, une commande sur vingt au-delà de 1,4 s. C'est à peu près ce que donnait le palier de 20 bots avant les calques.
- **À 40 bots, c'est moins bien qu'avant.** Les bots attendent plus longtemps et six commandes échouent, au lieu de deux. Le ramasse-miettes occupe 41 % d'un cœur, puis 55 % à 50 bots : l'API manque sans doute de mémoire. Le cache y contribue peut-être, avec 1,4 Mo gardés par village, dont 1 Mo évitable ; la part exacte n'est pas mesurée. Suite : #58.
- **La charge de PostgreSQL ne baisse pas**, alors que les présentations passent 3 à 5 fois moins de temps à attendre leurs requêtes. L'explication n'a pas été cherchée. Le gain visible est dans l'API.
- Alpha : tous les contrôles de santé réussis pendant les trois passages, 0,33 s au plus.

**Limites.**
- Pendant la référence, un contrôle de types tournait sur le PC des bots aux paliers de 20 et 30 : leur boucle a pris jusqu'à 1,6 s de retard, contre 0,1 s au dernier passage. Les temps vus par les bots à ces paliers sont donc un peu trop favorables à la nouvelle version. Au dernier passage, cette boucle a eu un seul retard, de 1,5 s, à 40 bots. **Les durées du serveur, premier tableau, ne dépendent pas du PC.** Le §16, lui aussi gêné par le PC, donnait côté serveur des durées de présentation proches de la référence (329 ms à 20 bots, 1,05 s à 30).
- Un seul passage par version. Les villages ont un peu grandi d'une campagne à l'autre.
- Le palier de 50 bots a été interrompu dans les deux cas, trop tôt pour être comparé.
- Staging porte six mondes dans une seule API, l'alpha un seul : la mémoire y est plus sollicitée.

## 18. Récapitulatif des campagnes, du 4 novembre au 25 décembre 2026

Huit campagnes sur staging, numérotées C1 à C8, et des passages locaux. Les campagnes de décembre sont recalculées ici avec une seule méthode à partir des relevés bruts. Pour C1 et C2, il reste les relevés du serveur et le résumé des bots ; leurs requêtes détaillées sont perdues.

**En bref**
- À 10 bots, petits villages : la présentation est passée de 0,85 à 0,16 s en médiane entre le 15 novembre et le 25 décembre.
- À 30 bots, gros villages : le p95 des gestes côté serveur est passé de 2,21 à 1,29 s dans la journée du 25 décembre, et le processeur de 92 à 70 %.
- La prochaine limite se trouve entre 30 et 40 gros villages actifs.

### 18.1 Les campagnes sur staging

Heures UTC, début du premier palier (ajouter une heure pour Paris). Toutes visent le même VPS de 2 cœurs, partagé avec l'alpha. **Les bots tournaient toujours sur le PC de Tristan**, un geste toutes les 8 s en moyenne par bot.

| | Date et heure | Tag (commit) | Livré depuis la précédente | Villages | Profil | Paliers | Détail |
|---|---|---|---|---|---|---|---|
| **C1** | 15 nov., 8 h 58 | `staging-2026.11.05.3` (`367c12e`) | première campagne sur staging ; contient déjà les verrous réduits et le scheduler à trois passes | petits, créés juste avant | `new` | 2, 5, 10 | §12 |
| **C2** | 15 nov., 12 h 05 | `staging-2026.11.15.1` (`9667c4b`) | trajets T1 (durée selon le coût du chemin) et T2 (tournées de jardin sans réseau complet) ; allègements du rendu, sans effet sur le serveur | les mêmes, trois heures plus tard | `new` | 2, 5, 10 | §13 |
| **C3** | 25 déc., 12 h 42 | `staging-2026.12.24.2` (`12e4383`) | **trajets de village dessinés par le navigateur** (A et B), et 5 semaines de travail : chemins désirés, trajets en 8 directions, passes du scheduler indépendantes, réconciliation simplifiée, chantiers animés, nouvelle scierie | petits, neufs | `new` | 2, 5, 10 | §14 |
| **C4** | 25 déc., 13 h 05 | le même | rien ; 30 bots de plus | petits, neufs | `new` | 20, 30, 40, 50 | §15 |
| **C5** | 25 déc., 13 h 41 | le même | rien ; villages agrandis et bots plus actifs | **gros** : 48 maisons, environ 200 parcelles, 615 habitants | `established` | 2 à 50 | §16 |
| **C6** | 25 déc., 18 h 10 | `staging-2026.12.25.1` (`f5adaa6`) | trajets entre villages, tranche 1 (PR #51) | les mêmes gros villages | `established` | 2 à 50 | §17 |
| **C7** | 25 déc., 19 h 51 | `staging-2026.12.25.2` (`7c02033`) | présentation par calques (PR #52) | les mêmes | `established` | 2 à 30, **plantage** | §17 |
| **C8** | 25 déc., 20 h 30 | `staging-2026.12.25.3` (`ba42555`) | fuite de mémoire corrigée (PR #56) | les mêmes | `established` | 2 à 50 | §17 |

- **Profil `new`** : gestes simples, une ou deux parcelles par récolte, pas de marché, faute d'hôtel de ville au niveau 2. **Profil `established`** : récoltes au pinceau, plus de chantiers, ateliers, marché, et présentation relue au rythme du vrai jeu (§2).
- Les gros villages ont continué à grandir : environ 55 maisons en moyenne après C8.
- **Toutes n'ont pas le même départ.** C6, C7 et C8 commencent cinq minutes après un redémarrage de l'API. C5 commence sur l'API qui venait de jouer C3 et C4, sans redémarrage. Pour C1 et C2, l'état de départ n'a pas été noté.

| Au départ | C5 | C6 | C8 |
|---|---|---|---|
| Temps de calcul déjà passé par l'API (fil principal) | 1 652 s | 5 s | 12 s |
| Mémoire de l'API | 362 Mo | 201 Mo | 185 Mo |
| Mémoire au début du palier de 10 bots | 438 Mo | 582 Mo | 594 Mo |
| Mémoire au début du palier de 20 bots | 602 Mo | 661 Mo | 641 Mo |

### 18.2 Ce qui se compare, et ce qui ne se compare pas

| Comparaison | Verdict |
|---|---|
| C6 et C8 | **Oui** : mêmes villages, mêmes bots, mêmes paliers, même départ. |
| C5 avec C6 ou C8 | **Oui, avec réserve** : mêmes villages, bots et paliers, mais C5 partait d'une API déjà chaude (18.1). L'effet de cette différence n'est pas mesuré. À 50 bots, seule C5 est allée au bout. |
| C1, C2, C3 | **Oui, avec réserve** : même profil et petits villages. Mais ceux de C2 ont trois heures de plus, et C3 tourne sur une autre base (copie de l'alpha du 10 décembre, autres mondes, autres bots). |
| C4 | **Avec aucune autre** : seule campagne de petits villages au-delà de 10 bots. |
| Petits villages (C1 à C4) et gros villages (C5 à C8) | **Non.** La taille des villages, les gestes et le rythme de relecture changent tous les trois. |
| C7 | **Non** : faussée par la fuite, voir 18.5. |
| Passages locaux | **Non**, ni avec staging ni entre eux, sauf les avant/après d'une même séance (18.6). |

### 18.3 Petits villages, profil `new`

Dans toutes les tables : « bots », temps vu par les bots, réseau compris ; « serveur », temps de traitement mesuré par l'API ; « — », non mesuré.

**10 bots**

| | C1, 15 nov. | C2, 15 nov. | C3, 25 déc. |
|---|---|---|---|
| Présentation, bots, médiane / p95 | 846 ms / 5,46 s | 993 ms / 6,78 s | **161 / 460 ms** |
| Présentation, serveur, médiane / p95 | — / 5,37 s | — / 6,22 s | 111 / 396 ms |
| Commandes, bots, p95 | 735 ms | 570 ms | **313 ms** |
| Commandes, serveur, p95 | — | — | 236 ms |
| Devis de trajet | aucun | aucun | aucun |
| Retard du scheduler, max | 6,5 s | 2,8 s | **0,6 s** |
| Processeur du VPS, moyen / p95 | — | — | 29 / 43 % |
| Charge de l'hôte, p95 (2 cœurs) | 4,37 | 2,5 | **1,3** |
| Mémoire de l'API, max | 662 Mo | 667 Mo | **419 Mo** |
| Commandes / en erreur | 178 / 0 | 172 / 0 | 192 / 0 |
| Autres requêtes en erreur | 0 | 1 (présentation) | 0 |

Le processeur du VPS n'était pas relevé en novembre ; la charge de l'hôte en tient lieu.

**20, 30 et 50 bots** : une seule campagne, donc rien à quoi la comparer.

| C4, 25 déc. | 20 bots | 30 bots | 50 bots |
|---|---|---|---|
| Présentation, bots, médiane / p95 | 266 / 708 ms | 372 / 984 ms | 1,01 / 2,53 s |
| Présentation, serveur, médiane / p95 | 214 / 611 ms | 312 / 880 ms | 937 ms / 2,39 s |
| Commandes, bots, p95 | 518 ms | 697 ms | 2,22 s |
| Commandes, serveur, p95 | 472 ms | 596 ms | 2,10 s |
| Devis de trajet | aucun | aucun | aucun |
| Retard du scheduler, max | 1,5 s | 1,9 s | 22,3 s |
| Processeur du VPS, moyen / p95 | 49 / 65 % | 63 / 85 % | 90 / 95 % |
| Mémoire de l'API, max | 424 Mo | 438 Mo | 471 Mo |
| Commandes / en erreur | 380 / 0 | 543 / 0 | 847 / 0 |

### 18.4 Gros villages, profil `established`

**10 bots**

| | C5 | C6, trajets entre villages | C8, calques |
|---|---|---|---|
| Présentation, bots, médiane / p95 | 333 / 622 ms | 359 / 718 ms | **138 / 295 ms** |
| Présentation, serveur, médiane / p95 | 267 / 552 ms | 302 / 646 ms | **78 / 232 ms** |
| Commandes, bots, p95 | 477 ms | 373 ms | 430 ms |
| Commandes, serveur, p95 | 294 ms | 316 ms | 381 ms |
| Devis de trajet, médiane (nombre) | 2,04 s (4) | 1,72 s (6) | 904 ms (6) |
| Retard du scheduler, max | 1,1 s | 0,9 s | 0,9 s |
| Processeur du VPS, moyen / p95 | 36 / 49 % | 37 / 66 % | 34 / 51 % |
| Mémoire de l'API, max | 659 Mo | 645 Mo | 673 Mo |
| Commandes / en erreur | 187 / 0 | 187 / 0 | 187 / 0 |

**20 bots**

| | C5 | C6, trajets entre villages | C8, calques |
|---|---|---|---|
| Présentation, bots, médiane / p95 | 462 ms / 4,01 s ⚠ | 516 ms / 1,28 s | **142 / 363 ms** |
| Présentation, serveur, médiane / p95 | 329 ms / 1,22 s | 390 ms / 1,08 s | **83 / 268 ms** |
| Commandes, bots, p95 | 2,23 s ⚠ | 1,11 s | 690 ms |
| Commandes, serveur, p95 | 1,00 s | 840 ms | **644 ms** |
| Devis de trajet, médiane (nombre) | 5,76 s (5) | 2,71 s (6) | 2,86 s (7) |
| Retard du scheduler, max | 3,0 s | 1,9 s | 2,0 s |
| Processeur du VPS, moyen / p95 | 57 / 86 % | 56 / 82 % | 50 / 83 % |
| Mémoire de l'API, max | 654 Mo | 661 Mo | 669 Mo |
| Commandes / en erreur | 357 / 0 | 358 / 0 | 359 / 0 |

**30 bots**

| | C5 | C6, trajets entre villages | C8, calques |
|---|---|---|---|
| Présentation, bots, médiane / p95 | 1,36 / 4,31 s ⚠ | 1,15 / 4,25 s ⚠ | **192 / 730 ms** |
| Présentation, serveur, médiane / p95 | 1,05 / 2,15 s | 793 ms / 1,79 s | **121 / 566 ms** |
| Commandes, bots, p95 | 3,48 s ⚠ | 3,18 s ⚠ | **1,37 s** |
| Commandes, serveur, p95 | 2,21 s | 1,87 s | **1,29 s** |
| Devis de trajet, médiane (nombre) | 21,5 s (17) | **3,38 s (20)** | 2,72 s (16) |
| Retard du scheduler, max | 30,6 s | 9,1 s | **6,8 s** |
| Processeur du VPS, moyen / p95 | 92 / 98 % | 76 / 91 % | **70 / 92 %** |
| Mémoire de l'API, max | 666 Mo | 658 Mo | 668 Mo |
| Commandes / en erreur | 445 / 0 | 480 / 1 | 536 / 0 |
| Autres requêtes en erreur | 4 devis | 0 | 0 |

**50 bots.** C6 et C8 ont été arrêtées par leurs seuils après 27 et 45 s. **Aucune comparaison n'est possible à ce palier** ; les chiffres sont là pour mémoire.

| | C5, complet (162 s) | C6, interrompu (27 s) | C8, interrompu (45 s) |
|---|---|---|---|
| Présentation, bots, médiane / p95 | 5,39 / 8,65 s ⚠ | 3,84 / 9,85 s ⚠ | 3,69 / 10,64 s |
| Présentation, serveur, médiane / p95 | 5,11 / 7,39 s | 2,64 / 4,16 s | 3,57 / 10,52 s |
| Commandes, bots, p95 | 8,43 s ⚠ | 8,29 s ⚠ | 10,00 s |
| Commandes, serveur, p95 | 7,94 s | 5,76 s | 9,89 s |
| Devis de trajet, médiane (nombre) | 15,8 s (12) | 9,04 s (2) | 8,49 s (6) |
| Retard du scheduler, max | 193,8 s | 28,5 s | 89,0 s |
| Processeur du VPS, moyen / p95 | 94 / 99 % | 90 / 91 % | 89 / 95 % |
| Mémoire de l'API, max | 663 Mo | 646 Mo | 663 Mo |
| Commandes / en erreur | 563 / 2 | 83 / 1 | 132 / 2 |
| Autres requêtes en erreur | 3 devis | 0 | 0 |

- **⚠ : chiffre gonflé par le PC des bots**, dont la boucle a pris plus d'une demi-seconde de retard au moins deux fois pendant le palier. Lire alors la ligne « serveur ».
- **La mémoire ne départage rien** : elle plafonne vers 670 Mo dès 10 bots, à peu près la limite douce du service (`MemoryHigh=640M`).
- La médiane des devis compte toutes les demandes, refus et échecs compris.
- L'erreur de C6 à 30 bots est un interblocage dans la base entre une offre acceptée et le journal des parcours (#61). Les autres commandes en erreur de ces tables sont des « réessayez » (503).
- Les paliers de 2, 5 et 40 bots sont aux §16 et §17.

### 18.5 Chiffres écartés

| Chiffres | Pourquoi |
|---|---|
| **C7, à partir de 20 bots** | Une fuite de mémoire de la présentation par calques gardait environ 1 Mo à chaque retouche de terrain ou arbre coupé. À 20 bots, le ramasse-miettes prenait déjà 46 % d'un cœur et le p95 des commandes montait à 2,30 s. **À 30 bots, l'API s'est arrêtée faute de mémoire** (20 h 03 UTC) ; le service l'a relancée en 5 s. Sur 26 commandes, 16 ont échoué. |
| C7, à 2, 5 et 10 bots | Présentation proche de C8 (143 ms en médiane à 10 bots, contre 138). Écartée quand même, puisque la fuite était déjà active. |
| Temps vus par les bots marqués ⚠ | Retards de plus d'une demi-seconde de la boucle des bots, relevée toutes les 2 s : C5, 10 fois à 20 bots (2,5 s au pire), 7 à 30 (1,7 s), 6 à 50 (1,1 s) ; C6, 21 fois à 30 bots (1,6 s), 2 à 50 (0,9 s). Pour C6, un contrôle de types tournait sur le PC. Pour C5, la cause n'est pas connue. |
| C6 et C8 à 50 bots | Interrompues trop tôt. |
| Devis à 10 et 20 bots | 4 à 7 demandes par palier : la médiane bouge avec une seule d'entre elles. À 20 bots, C5 passe de 5,76 à 1,48 s si on ne compte que les devis aboutis. |
| Passages locaux | Les bots, l'API et la base se partageaient le même PC. |
| Relevé de l'alpha du 11 novembre (§11) | Lecture de l'activité réelle, sans bots : ce n'est pas une campagne. |

### 18.6 Passages locaux de novembre

Tout sur le PC de Tristan : bots, API et base. Petits villages, la moitié avec des stocks relevés, profil `new`, paliers de 10 et 30 bots, constructions de 3 s. Seuls les avant/après d'une même séance se comparent.

| Date | Code | Ce qui était mesuré | Résultat à 30 bots |
|---|---|---|---|
| 4 nov. (heure non gardée) | `63d678f` | validation de l'outil, 5 essais (§8) | verrou mondial, connexions et trajets saturés |
| 4 nov., 17 h 41 et 19 h 55 UTC | `63d678f`, puis le correctif | verrou mondial réduit ([verrous](VERROUS-2026-11-04.md), §7) | p95 des commandes de 66 à 17 s, erreurs de 34 à 6,5 % |
| 5 nov., 12 h 04 et 12 h 11 UTC | `827425f`, puis `688c420` | scheduler à trois passes ([verrous](VERROUS-2026-11-04.md), §11.3) | retard du scheduler de 86 à 67 s |
| 10 nov., 20 h 16 à 23 h 18 UTC | `e3e6894`, puis T1 | référence, puis T1 en cours ([spec](SPEC-REFONTE-TRAJETS-2026-11-10.md), §12 et §13) | **écarté** : la base et le PC avaient changé d'état entre les passages |
| 11 nov., 18 h 09 à 18 h 57 UTC | `5ca53c9` et `0ead322`, en alternance | T2, deux passages de chaque ([spec](SPEC-REFONTE-TRAJETS-2026-11-10.md), §16) | deux fois plus de commandes, p95 divisé par 3 |

### 18.7 Ce que chaque livraison a apporté

- **T1 et T2 (C1 → C2, 10 bots).** Commandes de 735 à 570 ms au p95, retard du scheduler de 6,5 à 2,8 s, charge de l'hôte de 4,4 à 2,5. **Rien sur la présentation.** L'alternance locale du 11 novembre confirme le gain de T2 sur les commandes et le scheduler.
- **Trajets de village dans le navigateur (C2 → C3, 10 bots).** Présentation de 993 à 161 ms en médiane et de 6,78 s à 460 ms au p95. Mémoire de l'API de 667 à 419 Mo. Le serveur ne calcule plus aucun chemin de village. L'écart comprend aussi cinq semaines d'autres travaux et un changement de base.
- **Trajets entre villages, tranche 1 (C5 → C6).** Net à 30 bots seulement, avec la réserve du départ différent (18.2) : devis de 21,5 à 3,4 s en médiane et de 55 à 8 s au pire, plus aucun devis refusé faute de place. Les workers de trajets passent de 37 à 7 % d'un cœur, la machine de 92 à 76 %, le retard du scheduler de 31 à 9 s. En local, les premiers devis après un démarrage sont plus lents que les suivants (0,6 et 1,4 s, contre 0,2 à 0,3 s) : le départ à froid de C6 a donc plutôt dû la pénaliser. C'est une déduction, pas une mesure sur staging.
- **Présentation par calques (C6 → C8).** Présentation 4 à 6,5 fois plus rapide côté serveur de 10 à 30 bots. À 30 bots, les autres gestes en profitent : p95 de 1,87 à 1,29 s. **À 40 bots, c'est moins bien** : 5,92 s contre 3,71.
- **Correction de la fuite (C7 → C8).** Ne rend rien plus rapide : elle empêche l'API de tomber. La campagne complète est passée sans redémarrage.

### 18.8 Ce qui n'est pas démontré

- **La marge d'erreur.** Aucune version n'a été mesurée deux fois sur staging. Les écarts de quelques dizaines de pour cent peuvent être du hasard, par exemple le p95 des commandes à 10 bots (477, 373, 430 ms).
- **L'effet de l'état de départ.** C5 partait d'une API chaude, C6 et C8 d'une API redémarrée. L'écart entre C6 et C8, donc le gain des calques, n'est pas concerné. L'écart entre C5 et les deux autres l'est, surtout aux petits paliers, où la mémoire de l'API diffère encore.
- **Le devis rapide.** L'objectif de la tranche 1 était un p95 sous 0,5 s à 10 bots et sous 1 s à 20. C8 donne 2,2 et 6,6 s, sur 6 et 7 devis : **il n'est pas atteint**. À 10 bots, la base prend environ un tiers du temps ; le reste n'a pas été cherché.
- **La cause du recul à 40 bots.** La mémoire est le suspect principal, parce que le ramasse-miettes passe de 31 à 41 % d'un cœur. Le contenu de la mémoire n'a pas été relevé.
- **Le nombre de vrais joueurs.** Un bot agit toutes les 8 s sans jamais s'arrêter ; un joueur, non. Le rapport entre les deux n'est pas mesuré.
- **Les expéditions**, jamais jouées pendant une campagne.
- **L'alpha.** Staging porte six mondes dans une seule API, l'alpha un seul. Les réponses de l'alpha sont restées bonnes pendant les tests, mais sa propre capacité n'est pas mesurée.
- **Une machine plus grande.** Rien ici ne permet d'extrapoler.

### 18.9 La prochaine limite

**Entre 30 et 40 gros villages actifs, le VPS n'a plus de réserve.** À 30 bots, le processeur est à 70 % en moyenne et une commande sur vingt dépasse 1,3 s côté serveur. À 40, tout se dégrade ensemble : processeur à 90 %, ramasse-miettes à 41 % d'un cœur, attente d'une connexion à la base de 8,3 s au p95, scheduler en retard de 43 s.

Ordre proposé :
1. **La mémoire de l'API** (#58) : relever ce qui la remplit, puis retirer ce qui ne sert pas. C'est le seul poste qui a empiré avec la dernière livraison.
2. **Les devis de trajet**, encore à 2,7 s en médiane à 30 bots : chercher où passe le temps.
3. **Le scheduler hors de l'API**, si son retard persiste une fois la mémoire réglée.

Avant la campagne suivante :
- **jouer deux fois la même version, depuis le même état**, pour connaître la marge d'erreur : redémarrer l'API avant chaque passage, puis attendre cinq minutes ;
- lancer les bots depuis une machine au repos ;
- **prévenir les testeurs**, qui jouent aussi sur staging.

## 19. Le palier de 40 bots, 27 décembre 2026 (C9)

`staging-2026.12.27.5` (commit `1b17c0a`), premier palier à 22 h 48 UTC. Mêmes bots, mêmes réglages et même PC qu'en C8, cinq minutes après un redémarrage de l'API. La campagne s'arrête à 40 bots. Staging tournait sur une copie de `arbestra_staging_old_20261226`, migrée jusqu'à 088 ; sa base normale a été remise ensuite.

| C8 → C9 | 10 bots | 20 bots | 30 bots | 40 bots |
|---|---|---|---|---|
| Commandes traitées | 187 → 190 | 359 → 372 | 536 → 563 | 613 → **730** |
| Commandes en erreur | 0 → 0 | 0 → 0 | 0 → 0 | 6 → **0** |
| Commandes, bots, médiane | 108 → 122 ms | 126 → 115 ms | 217 → 139 ms | 1,39 s → **267 ms** |
| Commandes, bots, p95 | 430 → 379 ms | 690 → 405 ms | 1,37 s → 694 ms | 6,75 → **1,23 s** |
| Présentation, serveur, médiane | 78 → 83 ms | 83 → 81 ms | 121 → 90 ms | 753 → **124 ms** |
| Présentation, serveur, p95 | 232 → 270 ms | 268 → 165 ms | 566 → 308 ms | 4,31 s → **511 ms** |
| Gestes, serveur, p95 | 381 → 337 ms | 644 → 320 ms | 1,29 s → 582 ms | 5,92 → **1,05 s** |
| Devis de trajet, médiane (nombre) | 1,28 (6) → 1,82 s (7) | 2,75 (7) → 1,71 s (9) | 3,04 (16) → 2,14 s (17) | 7,52 (18) → 2,92 s (25) |
| Retard du scheduler, max | 0,9 → 0,8 s | 2,0 → 1,0 s | 6,8 → 4,4 s | 43,0 → **3,7 s** |
| Attente de connexion PostgreSQL p95 (pire type) | 1 → 5 ms | 83 → 31 ms | 674 → 173 ms | 8,29 s → **249 ms** |
| API, ramasse-miettes et compilation | 6 → 5 % | 10 → 7 % | 22 → 14 % | 41 → **16 %** |
| Machine entière, CPU moyen | 34 → 33 % | 50 → 44 % | 70 → 62 % | 90 → 80 % |
| PostgreSQL pour staging | 23 → 18 % | 38 → 32 % | 51 → 46 % | 61 → 68 % |
| Mémoire de l'API, max | 673 → 592 Mo | 669 → 664 Mo | 668 → 646 Mo | 666 → 664 Mo |

**Lecture.**
- **40 bots deviennent jouables** : c'est à peu près ce que donnait le palier de 30 bots deux jours plus tôt. Le serveur traite 19 % de commandes en plus et garde une petite réserve.
- **À 10 bots, rien ne bouge** au-delà du hasard : le gain apparaît quand la mémoire manque.
- **La mémoire maximale ne baisse pas à partir de 20 bots** : Node occupe la place qu'on lui laisse. Le progrès se lit dans le ramasse-miettes.
- **PostgreSQL devient le premier poste** à 40 bots, 68 % d'un cœur.
- Aucune erreur dans le journal de l'API, aucun redémarrage. Alpha : 107 contrôles sur 107 réussis, 0,26 s au plus.

**Limites.**
- **Le gain n'appartient pas à la seule mémoire.** Depuis C8 sont arrivés aussi les lectures du terrain et de la présentation des grands villages (#88 à #90) et le marquage des alentours à chaque amélioration (#97). Leur part n'est pas séparée.
- Un seul passage. La marge d'erreur reste inconnue, mais les écarts à 40 bots (commandes au p95 divisées par 5) la dépassent nettement.
- Les villages sortaient de 36 heures de sommeil ; les échéances en retard étaient résorbées avant le redémarrage.
- La boucle des bots a pris jusqu'à 0,3 s de retard, sous le seuil d'une demi-seconde du §18.4.
- 50 bots non joués.

## 20. Moins de requêtes par tâche, 28 décembre 2026 (C10 écartée, C11)

`staging-2026.12.28.1` (commit `55e2771`). Depuis C9 : tâches de fond réveillées par PostgreSQL au lieu d'une interrogation permanente (#100), fiches de gisement et jardins lus en lot (#105, #106), moins de requêtes par tâche (#111). Même protocole qu'en C9, sur une copie neuve des mêmes mondes, migrée jusqu'à 089.

**C10 (12 h 48 UTC) est écartée** pour les temps vus par les bots. Le programme des bots manquait de processeur sur le PC : sa boucle a pris jusqu'à 1,9 s de retard dès 20 bots, au-delà du seuil du §18.4, et l'arrêt automatique a coupé le palier de 40. La cause sur le PC n'est pas établie. **C11 (13 h 14 UTC)** est rejouée après fermeture des autres programmes, avec un relevé du PC toutes les 10 s : 14 % utilisés au plus, boucle à 0,13 s de retard au pire.

| C9 → C11 | 10 bots | 20 bots | 30 bots | 40 bots |
|---|---|---|---|---|
| Commandes traitées | 190 → 192 | 372 → 374 | 563 → 561 | 730 → 739 |
| Commandes en erreur | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |
| Commandes, bots, médiane | 122 → 108 ms | 115 → 112 ms | 139 → 133 ms | 267 → **192 ms** |
| Commandes, bots, p95 | 379 → 275 ms | 405 → 396 ms | 694 → 526 ms | 1,23 s → **905 ms** |
| Présentation, serveur, p95 | 270 → 209 ms | 165 → 188 ms | 308 → 255 ms | 511 → 471 ms |
| Gestes, serveur, p95 | 337 → 240 ms | 320 → 310 ms | 582 → 464 ms | 1,05 s → **834 ms** |
| Devis de trajet, médiane (nombre) | 1,82 (7) → 1,88 s (7) | 1,71 (9) → 1,80 s (9) | 2,14 (17) → 2,42 s (17) | 2,92 (25) → 2,73 s (25) |
| Retard du scheduler, max | 0,8 → 0,2 s | 1,0 → 0,6 s | 4,4 → 0,9 s | 3,7 → **1,7 s** |
| Machine entière, CPU moyen | 33 → 30 % | 44 → 43 % | 62 → 59 % | 80 → 77 % |
| PostgreSQL pour staging | 18 → 16 % | 32 → 31 % | 46 → 44 % | 68 → **65 %** |

Au banc local (4 gros villages, même scénario avant et après #111), une tâche de fond passe de 35 à 21 requêtes en moyenne ; une fin de construction, de 27 à 7 en médiane.

**Lecture.**
- **PostgreSQL ne descend que de 2 à 3 points** : le nombre de requêtes des tâches n'était pas l'essentiel de son travail. Il reste le premier poste, à 65 % d'un cœur.
- **Les tâches de fond sont plus ponctuelles** à tous les paliers.
- **À 40 bots, les gestes répondent plus vite**, y compris mesurés sur le serveur.
- Aucune erreur dans le journal de l'API, aucun redémarrage. Alpha : 107 contrôles sur 107 réussis, 0,34 s au plus.

**Limites.**
- Un seul passage valable. L'écart de PostgreSQL est petit et peut relever en partie du hasard ; il va dans le même sens aux quatre paliers.
- Les quatre PR sont mesurées ensemble, leur part n'est pas séparée.
- En C9, la boucle des bots avait pris jusqu'à 0,3 s de retard : une petite part du gain vu par les bots vient du PC.
- Le détail par requête sur le serveur manque : `pg_stat_statements` n'y est pas installé.

## 21. Où passe le temps de PostgreSQL, puis moins de verrous, 28 décembre 2026 (C13, C14)

**C13 (14 h 30 UTC)** rejoue C11 sur la même version, avec `pg_stat_statements` activé. **C14 (17 h 31 UTC)** mesure `staging-2026.12.28.2` (commit `aac6cec`, PR #113) : références de synchro des habitants notées une fois par instruction, verrou du village allégé, plus de zones pour l'économie ordinaire ([verrous](VERROUS-2026-11-04.md) §12). Même protocole, copie neuve des mêmes mondes, paliers de 10, 30 et 40 bots. C12 est écartée : les 40 bots étaient partis d'un coup après un redémarrage.

| À 40 bots | C11 | C13 | C14 |
|---|---|---|---|
| Commandes traitées / en erreur | 739 / 0 | 737 / 0 | 746 / 0 |
| Commandes, bots, médiane | 192 ms | 171 ms | **156 ms** |
| Commandes, bots, p95 | 905 ms | 867 ms | **657 ms** |
| Extraction (HUD), serveur, p95 | 838 ms | 704 ms | 374 ms |
| Habitants (HUD), serveur, p95 | 710 ms | 637 ms | 267 ms |
| Construction, serveur, p95 | 641 ms | 672 ms | 464 ms |
| Terraformation, serveur, p95 | 1,20 s | 1,07 s | 0,95 s |
| Retard du scheduler, max | 1,7 s | 3,0 s | **1,2 s** |
| PostgreSQL pour staging | 65 % | 58 % | **52 %** |

À 30 bots, le p95 passe de 526 (C11) et 421 ms (C13) à 356 ms.

| Temps d'exécution SQL, 40 bots, 160 s | C13 | C14 |
|---|---|---|
| Total | 115,4 s | **68,7 s** |
| Mise à jour des habitants | 20,7 s | **1,6 s** |
| Attente et prise du verrou du village | 14,2 s | 7,7 s |
| Verrous de zone | 7,5 s, 1,18 s au pire | **moins de 0,1 s** |
| Journal des parcours | 4,4 s | 0,2 s |
| Fin de construction | 9,0 s | 7,7 s |
| Empreinte du sol | 6,7 s | 6,5 s |

**Lecture.**
- **Le temps d'exécution SQL baisse de 40 %** pour le même nombre d'appels (107 043 puis 106 517).
- **La planification coûte 31,9 s de plus**, mesurée pour la première fois en C14 : près d'un tiers du temps de PostgreSQL ([nᵒ 124](https://github.com/NazzTazz/Arbestra/issues/124)). Cette mesure a elle-même un petit coût, absent de C13.
- **Toutes les attentes de verrou relevées en C14 portent sur la ligne du village**, 17 en 291 relevés, contre 46 toutes sortes confondues en C13. Le plus souvent, la transaction qui bloque attend l'API ([nᵒ 28](https://github.com/NazzTazz/Arbestra/issues/28)).
- **Suites** : fin de construction ([nᵒ 126](https://github.com/NazzTazz/Arbestra/issues/126)), empreinte du sol et relecture du monde ([nᵒ 125](https://github.com/NazzTazz/Arbestra/issues/125)), limite de mémoire de l'API ([nᵒ 127](https://github.com/NazzTazz/Arbestra/issues/127)).
- Alpha : tous les contrôles réussis, 0,30 s au plus.

**Limites.**
- Un seul passage par version. **Le gain au p95 n'est pas établi** : deux passages de plus sur la même version donnent 615 puis 959 ms (§22). Celui du temps d'exécution SQL se confirme.
- Les trois changements sont mesurés ensemble.
- **Le palier de 10 bots de C14 est écarté** : le PC était occupé jusqu'à 62 % et la boucle des bots a pris 0,8 s de retard. À 30 et 40 bots, le retard reste sous 0,25 s.
- Un premier départ de C14 n'a envoyé aucun bot (identifiants et outil de relevé non installés). Il ne compte pas.

## 22. L'écart normal entre deux passages, et la planification, 28 décembre 2026 (C15, C16)

**C15 (18 h 06 UTC)** et **C16 (18 h 22 UTC)** rejouent C14 à l'identique : même version (`staging-2026.12.28.2`), copie neuve des mêmes mondes à chaque fois, `track_planning` activé puis retiré. Aucune commande en erreur ; dans C16, un devis de trajet sur les 73 demandés à 40 bots en C14, C15 et C16 a été abandonné après 5 s (503 `TRADE_PREPARATION_BUSY`, [nᵒ 64](https://github.com/NazzTazz/Arbestra/issues/64)) ; PC à 19 % au plus, boucle des bots sous 0,12 s de retard.

| À 40 bots, même code | C14 | C15 | C16 |
|---|---|---|---|
| Commandes, bots, médiane | 156 ms | 130 ms | 150 ms |
| Commandes, bots, p95 | 657 ms | 615 ms | **959 ms** |
| Retard du scheduler, max | 1,2 s | 0,6 s | 1,5 s |
| PostgreSQL pour staging | 52 % | 50 % | 51 % |
| Exécution SQL, 160 s | 68,7 s | 64,8 s | 73,2 s |
| Planification, 160 s | 31,9 s | **29,9 s** | **31,8 s** |
| Dépassements de la limite de mémoire souple | 113 | 36 | 159 |

**Lecture.**
- **Le p95 varie de plus de 50 % à code égal.** Un seul passage ne permet pas de juger un gain au p95. Le temps SQL, la planification et la part de PostgreSQL sont bien plus stables : ce sont eux qu'il faut comparer.
- **La planification pèse environ 30 s à chaque fois**, soit près d'un cinquième d'un cœur. Douze textes sur 640 en font la moitié.
- Le passage au plus mauvais p95 est aussi celui où l'API a le plus dépassé sa limite de mémoire. Trois points ne prouvent pas un lien ([nᵒ 127](https://github.com/NazzTazz/Arbestra/issues/127)).

### 22.1 Requêtes préparées

Dix lectures fréquentes portent une marque (`apps/api/src/database/prepared.ts`) et partent sous un nom : PostgreSQL peut alors garder un plan commun. Il choisit après cinq appels sur chaque connexion, d'après des **coûts estimés**, pas des temps mesurés : ce choix n'est pas une garantie pour un village très différent des autres.

Vérification sur une copie locale de l'alpha, quatre villages de 129 à 7 357 extractions, en alternant du plus petit au plus gros. Temps au village géant, planification comprise :

| Requête | Plan à chaque appel | Plan commun |
|---|---|---|
| Cibles à envoyer d'un groupe (234 en attente) | 2,3 ms | 1,2 ms |
| Échéances dues | 1,8 ms | 0,5 ms |
| Ressources du village | 2,1 ms | 0,6 ms |
| Gisement | 1,3 ms | 0,3 ms |
| Accès au village | 0,5 ms | 0,1 ms |
| Équipes au travail | 0,7 ms | 0,1 ms |

- **Un état écrit en paramètre rend le plan commun dangereux** : il ne peut plus utiliser un index partiel. « Équipes au travail » passait de 0,04 à 12,3 ms au village géant, plan commun forcé ; en choix automatique, PostgreSQL gardait le plan sur mesure (36 fois sur 36). Les états de ces requêtes sont donc écrits en toutes lettres dans le SQL ; un test exécute le plan commun sur 5 000 lignes terminées et vérifie qu'il ne les lit pas.
- **Les parcelles de jardin sont restées comme avant** : le plan commun est deux fois plus lent pour un petit village.
- **Chaque requête marquée liste ses colonnes.** Avec `*`, une migration qui ajoute une colonne la fait échouer sur toute connexion déjà ouverte (« cached plan must not change result type »). Le déploiement arrête l'API avant de migrer et la redémarre après, donc staging et l'alpha n'y sont pas exposés ; un serveur local qui tourne pendant une migration l'était.
- Pour marquer une autre requête, suivre les règles en tête de `prepared.ts`.
- **À rejouer quand les données changent de forme**, en particulier sur le monde de la bêta : `PLAN_CHECK_DATABASE_URL=… corepack pnpm --filter @arbestra/api db:check-plans`, sur une copie locale. Le script compare les deux plans du plus petit au plus gros village, et signale aussi les requêtes dont il ne prouve rien, faute de lignes.

### 22.2 Avec les requêtes préparées (C17, C18)

**C17 (19 h 07 UTC)** et **C18 (19 h 24 UTC)** suivent le même protocole sur `staging-2026.12.28.3` (commit `056d726`, PR #129), `track_planning` activé. Zéro erreur, l'alpha a répondu 200 à chaque relevé. Les colonnes explicites (PR #130) sont arrivées après : elles ne sont pas mesurées ici.

| À 40 bots | C14 | C15 | C16 | **C17** | **C18** |
|---|---|---|---|---|---|
| Planification, 160 s | 31,9 s | 29,9 s | 31,8 s | **15,9 s** | **15,6 s** |
| Exécution SQL, 160 s | 68,7 s | 64,8 s | 73,2 s | **62,5 s** | **57,9 s** |
| PostgreSQL pour staging | 52 % | 50 % | 51 % | **43 %** | **43 %** |
| Commandes, bots, médiane | 156 ms | 130 ms | 150 ms | 118 ms | 121 ms |
| Commandes, bots, p95 | 657 ms | 615 ms | 959 ms | 488 ms | 502 ms |
| Dépassements de la limite de mémoire souple | 113 | 36 | 159 | 52 | 59 |

- **La planification est divisée par deux**, comme prévu (15 à 18 s attendues). Les dix lectures préparées ne coûtent plus que 0,4 s à planifier ; ensemble, elles s'exécutent en 2,3 s. Aucun plan commun ne se montre mauvais.
- **Exécution et planification réunies : 100 s avant, 76 s après**, en moyenne des passages.
- **La médiane et le p95 sont meilleurs que dans les trois passages précédents, sans que ce soit une preuve** : deux passages contre trois, avec un p95 qui varie de plus de 50 % à code égal.
- Les 15,7 s de planification restantes sont dispersées : le texte le plus coûteux en prend moins de 1 s. **L'optimisation SQL s'arrête ici.**

## 23. Une seule géographie par worker de trajets, 28 décembre 2026 (C19, C20)

**C19 (20 h 13 UTC)** et **C20 (20 h 29 UTC)** mesurent `staging-2026.12.28.4` (commit `2578119`, PR #130 et #132), même protocole que C17 et C18. Chaque worker rangeait la géographie par monde et n'en gardait que deux ; tous les mondes ont la même. Elle est maintenant gardée une seule fois. Aucune erreur pendant les paliers ; l'alpha a répondu 200 à chaque relevé.

| Devis de trajet | C17 et C18 | **C19 et C20** |
|---|---|---|
| 10 bots, médiane / p95 | 1 442 / 2 153 ms (14 devis) | **512 / 2 140 ms** (14 devis) |
| 30 bots, médiane / p95 | 1 280 / 3 461 ms (26 devis) | **595 / 1 131 ms** (27 devis) |
| 40 bots, médiane / p95 | 1 675 / 3 090 ms (48 devis) | **583 / 977 ms** (48 devis) |

| À 40 bots | C17 | C18 | **C19** | **C20** |
|---|---|---|---|---|
| Mémoire de l'API, au plus | 672 Mo | 663 Mo | **498 Mo** | **533 Mo** |
| Dépassements de la limite de mémoire souple | 52 | 59 | **0** | **0** |
| Processeur de l'API | 53 % | 53 % | **47 %** | **47 %** |
| Exécution SQL, 160 s | 62,5 s | 57,9 s | 51,6 s | 53,3 s |
| Commandes, bots, p95 | 488 ms | 502 ms | 454 ms | 426 ms |

**Lecture.**
- **Les devis sont environ trois fois plus rapides à 40 bots**, bien au-delà de l'écart entre deux passages.
- **L'API ne dépasse plus sa limite de mémoire souple**, et son occupation baisse d'environ 150 Mo. Les géographies chargées en double en étaient donc la cause principale dans ces campagnes.
- **Le p95 à 10 bots ne bouge pas** : c'est le premier devis après le redémarrage de l'API, qui charge encore la géographie (1,9 et 2,1 s). Les douze autres prennent de 0,3 à 0,9 s.
- **Un monde seul profitera moins de ce gain** : avec deux mondes ou moins, la géographie restait déjà en mémoire après le premier devis.
- L'objectif du [nᵒ 64](https://github.com/NazzTazz/Arbestra/issues/64) (p95 sous 0,5 s à 10 bots) n'est pas atteint.

### 23.1 La géographie chargée au démarrage (C21, C22)

**C21 (21 h 07 UTC)** et **C22 (21 h 23 UTC)** mesurent `staging-2026.12.28.5` (commit `b97bac0`, PR #135), même protocole. Les workers de trajets chargent la géographie avant que l'API n'écoute. Aucune erreur pendant les paliers ; l'alpha a répondu 200 à chaque relevé.

| Devis de trajet | C19 et C20 | **C21 et C22** |
|---|---|---|
| Premier devis après le redémarrage | 1 873 et 2 140 ms | **762 et 836 ms** |
| 10 bots, médiane / p95 | 512 / 2 140 ms (14 devis) | 578 / **852 ms** (14 devis) |
| 30 bots, médiane / p95 | 595 / 1 131 ms (27 devis) | 585 / 992 ms (26 devis) |
| 40 bots, médiane / p95 | 583 / 977 ms (48 devis) | 603 / 921 ms (48 devis) |

- **Le premier devis n'est plus à part.** Les devis courants ne changent pas, comme attendu.
- L'API démarre en 5 s environ (trois redémarrages : 4,8, 5,0 et 5,3 s). La durée d'avant n'a pas été relevée.
- Mémoire au plus : 572 et 524 Mo, aucun dépassement de la limite souple.
- **Objectif du nᵒ 64** (p95 sous 0,5 s à 10 bots, sous 1 s à 20) : manqué à 10 bots. À 20, palier non mesuré ; le p95 reste juste sous 1 s à 30 et à 40 bots.
- **Ce qui reste d'un devis courant** est un coût fixe, qui grandit avec le monde : voir §23.2.

### 23.2 Le coût fixe d'un devis, staging au repos

Même calcul que l'API, sur le VPS, en lecture seule et sans aucun bot, le 28 décembre vers 22 h 16 UTC. Le premier devis de chaque série est écarté. Le monde de staging est une copie de celui de l'alpha (8 villages).

| Devis, un worker | Total, médiane | Lecture du monde en base | Préparation du sol | Recherche du trajet |
|---|---|---|---|---|
| Copie de l'alpha, 13 devis à la suite | **624 ms** | 234 à 470 ms | 122 à 246 ms | 15 à 661 ms |
| Un monde de campagne, 3 devis à la suite | 327 ms | 176 à 199 ms | 0 à 5 ms | 41 à 360 ms |
| Cinq mondes de campagne en alternance, 15 devis | 397 ms | 129 à 322 ms | 7 à 136 ms | 28 à 451 ms |

- **Ce n'est ni la charge, ni le nombre de mondes.** Alterner cinq mondes ajoute une cinquantaine de millisecondes de préparation du sol.
- **La copie de l'alpha est la plus lente**, même au repos et sans rien changer entre deux devis : chaque devis relit tout ce qui a été bâti, coupé et nivelé dans le monde, puis en refait la liste. Ce coût suit ce que les joueurs ont changé (déduit du code et de ces mesures), et grandira avec la surface.
- Un devis sur l'alpha devrait donc prendre environ 0,6 s aussi.
- Objectif initial du nᵒ 64 manqué, et accepté : c'est une action rare. La suite est au [nᵒ 125](https://github.com/NazzTazz/Arbestra/issues/125).
- Le p95 d'une douzaine de devis n'est que le plus lent d'entre eux : ne pas en faire un seuil.

# Rendu P5 — moins d'objets triés par image

> **Document figé** le 29 décembre 2026 : livré avec `alpha-2026.12.26.1`. Il explique les choix de l’époque ; ses statuts et ses chiffres peuvent être périmés. État actuel : le code et le [changelog](CHANGELOG-ALPHA.md).

- **Date / base relue** : 10 décembre 2026, branche `wip/v2-commandes-bornees` à `d3424da` (déployée sur staging, `staging-2026.12.10.1`).
- **Statut** : implémentée le 10 décembre (`6461a3a`), revue faite, **à valider** : relevé de cadence du 22 décembre fait (§10 : gain mesuré, épisodes d'images longues présents sur les deux versions) ; reste la recette visuelle de Tristan (§6).
- **Périmètre** : client `apps/world-web` seulement. Aucun changement serveur, contrat, migration ou donnée.
- **Demande** : Tristan, 10 décembre : « une petite tranche pour réduire le nombre d'objets triés par image ».
- **Décisions ouvertes** : aucune ne bloque. Deux propositions sont hors tranche (§7).
- **Suite de** : [audit du rendu en mouvement](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/AUDIT-RENDU-MOUVEMENT-2026-11-11.md) (P1 à P4, diagnostic du 2 décembre).

## 1. Résultat attendu

Le joueur ne voit aucune différence à l'écran. Le moteur parcourt moins d'objets à chaque image, donc l'image coûte moins de temps de processeur dans un grand village.

## 2. Constat mesuré (10 décembre, village Catmark, 328 bâtiments, fenêtre 1920 × 863, de nuit)

Même base de données sur les deux environnements (copie de l'alpha sur staging), même protocole, onglet visible.

| Par image | Alpha `52c6092` | Staging `d3424da` |
|---|---|---|
| Sélection des meshes (CPU) | 15,7 à 18,7 ms | 17,6 à 18,1 ms |
| Callback complet | 34 à 41 ms | 31 à 32 ms |
| GPU | 14,2 à 14,4 ms | 19,1 à 20,2 ms |
| Objets résidents / actifs | 11 515 / 501 | 11 745 / 548 |
| Appels de dessin | 305 | 121 |
| Cadence immobile, 30 s | 28,1 i/s | 27,9 i/s |
| Cadence en déplacement, 19 s | 17,8 i/s | 18,7 i/s |

La sélection des meshes est le premier poste et P1 à P4 ne l'ont pas réduite. Elle suit le nombre d'objets **activés** de la scène : `selectEnabledCandidates` (`scene/enabled-candidates.ts`) écarte déjà les objets désactivés, mais tout objet activé est évalué à chaque image, même invisible ou hors champ.

Deux familles d'objets sont activées sans servir à la vue courante :

1. **Plaques de sélection des emplacements libres** (`site-<id>`, `scene/available-site-plate.ts`). Une par emplacement constructible. Hors du mode Constructions elles sont invisibles (`isVisible = false`, `visibility = 0`) mais restent activées. Mesuré le 2 décembre à Bressuire : 1 426 plaques, 37 % des meshes, 16 % du temps de sélection. Le nombre à Catmark n'est pas relevé.
2. **Villages voisins** (`scene/regional-villages.ts`). Activés dans toutes les vues sauf la carte du monde (`BabylonVillageScene.ts`, `#setMode` : `visible(mode !== 'world')`), sans test de champ. À Catmark : 1 406 objets pour 7 villages, tous activés, alors que la vue village n'en montre presque aucun. Babylon écarte chaque objet un par un au test de champ, après l'avoir évalué.

## 3. Changements

### 3.1 Plaques de sélection : activées seulement quand elles servent

Une plaque d'emplacement libre (ni bâtiment ni emprise) est activée si et seulement si elle est visible, c'est-à-dire `constructionMode && site.canBuild`. La condition existe déjà pour `isVisible` dans la boucle de synchronisation du village (`BabylonVillageScene.ts`, autour de la ligne 2391) : l'état activé se pose au même endroit, à chaque passage, y compris pour une plaque recréée par changement de signature. La bordure enfant suit sa plaque.

### 3.2 Villages voisins : désactivés hors du champ de la caméra

Chaque village voisin porte une sphère englobante (centre et rayon tirés de ses blocs, hauteur des bâtiments comprise, avec une marge). Sa racine est activée si et seulement si la vue l'autorise (`visible(...)`, inchangé) **et** que la sphère coupe le champ de la caméra. Un village hors champ n'est de toute façon pas dessiné : rien ne change à l'écran.

- Le test se fait une fois par image et par village (au plus 32 villages, plafond du serveur), dans le passage existant de `RegionalVillages.update` ou à côté de lui.
- `setEnabled` n'est appelé que lorsque l'état change.
- La sphère est recalculée quand la position de la racine change (rebasage, nouvel échantillon), pas à chaque image.
- La marge couvre le retard d'une image des plans de champ et évite le clignotement en bord d'écran. Valeur au choix de l'implémenteur, nommée par une constante.
- La file d'attache des modèles lointains n'est pas modifiée (§7).

## 4. Invariants à préserver

- **Aucun changement visuel** dans les vues village, région et monde, de jour comme de nuit.
- **Sélection en mode Constructions** : les prédicats de picking exigent déjà `isEnabled() && isVisible && isPickable` ; une plaque constructible reste sélectionnable, survolable et surlignable exactement comme avant. Vérifier tous les lecteurs des plaques (`#selectableMeshes`, `selectSite`, marqueur de sélection, emplacements surlignés, terraformation) avant de les désactiver.
- **Vue monde** : `visible(false)` l'emporte toujours sur le test de champ.
- **Hiérarchies figées** : `freezeStaticHierarchy` et `refreshStaticHierarchy` restent valides ; désactiver une racine ne touche pas aux matrices.
- **Chemin chaud** (AGENTS.md, Performance) : le test par image est en O(nombre de villages). Il ne parcourt ni les blocs ni les meshes d'un village et n'alloue rien quand rien ne change.
- Aucune cible de rendu ni génération d'ombres n'utilise ces objets dans la scène du village (vérifié le 10 décembre : seules occurrences dans `cosmology-world.ts`). À revérifier si le code a bougé.

## 5. Tests exigés

Tests déterministes, moteur `NullEngine`, exécutés par la CI.

1. **Plaques** : hors mode Constructions, N emplacements libres n'ajoutent aucun candidat à `scene.getActiveMeshCandidates()` (après `selectEnabledCandidates`). En mode Constructions, une plaque constructible est activée, visible et sélectionnable ; une plaque non constructible reste désactivée.
2. **Villages voisins, champ** : un village hors du champ ne fournit aucun candidat ; ramené dans le champ, sa racine et ses enfants redeviennent candidats ; `visible(false)` les garde désactivés même dans le champ.
3. **Villages voisins, borne du chemin chaud** : sur des images successives sans changement de caméra ni de données, aucun appel à `setEnabled` et au plus un test de champ par village et par image.
4. Les tests existants de `regional-villages.test.ts`, `enabled-candidates.test.ts` et `static-transforms.test.ts` restent verts, adaptés seulement là où ils supposaient un village toujours activé.

## 6. Critères d'acceptation

- Tests du §5 verts, format vérifié (`corepack pnpm format`).
- Mesure navigateur avant/après sur le banc staging (copie de l'alpha, village Catmark), par le relecteur, avec le protocole du 10 décembre : sélection des meshes, callback complet, cadence immobile et en déplacement, nombre de candidats. Les chiffres « avant » sont ceux du §2. Écart assumé à la règle « mesure sur le dev local » : le village de référence n'existe que sur ce banc.
- Recette visuelle de Tristan : vues village, région et monde identiques ; mode Constructions utilisable.
- Statut **à valider** tant que la mesure et la recette ne sont pas faites.

## 7. Hors tranche (proposé, non tranché)

- **Seuil de distance en vue village** pour les villages voisins (idée de Tristan du 10 décembre : ne garder que les plus proches). Écarté ici parce qu'il change l'image : un voisin visible à l'horizon disparaîtrait. À rediscuter si le test de champ ne suffit pas.
- **Attache différée des modèles lointains** tant que leur village est désactivé. Hypothèse non mesurée : les attaches (deux par image, avec regel de toute la hiérarchie du village à chacune) pèsent sur les images longues qui suivent le chargement.
- **Un seul mesh par bâtiment et par niveau de détail**, plaques créées à la demande, nœuds vides en `TransformNode` : gains plus larges, refactors plus lourds.
- **Hausse du GPU** entre alpha et staging (14 → 19 à 20 ms). D'après Tristan : braseros automatiques plus nombreux et rentrés vers l'intérieur des parcelles (ils coupent les coins des jardins). Non mesuré.

## 8. Mise en œuvre (10 décembre)

- **§3.1** : `showAvailableSitePlate` (`scene/available-site-plate.ts`) pose visibilité de la plaque et de sa bordure, et l'état activé, à la création et dans la boucle de synchronisation de `BabylonVillageScene`. Lecteurs relus : prédicats de picking (tous exigent `isEnabled() && isVisible`), `selectSite`/`#selectableMeshes` (carte, pas d'état activé), marqueur de sélection (lit la position), boucle de visibilité, rebasage et sol des bâtiments (positions et matrices, valables sur un mesh désactivé). Le script manuel `tests/browser/onboarding.mjs` compte les `siteId` activés : les emplacements libres n'y comptent plus hors mode Constructions, les bâtiments suffisent à son seuil.
- **§3.2, écart assumé** : le test de champ ne se fait pas dans `update()` mais dans un observateur `onBeforeActiveMeshesEvaluationObservable` de `RegionalVillages`, avec `scene.frustumPlanes` de l'image en cours (après la mise à jour de la caméra, avant la collecte des candidats). Aucun retard d'une image, donc pas de village qui surgit au rebasage ou lors d'un mouvement rapide. Sphère : emprises des blocs (côté max, décalage de l'extérieur compris), sol de chaque bloc, `VILLAGE_BUILDING_HEIGHT = 40` unités au-dessus, `VILLAGE_FRUSTUM_MARGIN = 10` unités. Recalculée seulement dans le passage existant des positions (nouvel échantillon, rebasage, sol).
- **Tests** : `available-site-plate.test.ts` (§5.1) et `regional-villages.test.ts` (§5.2, §5.3 : 30 images, aucun `setEnabled`, aucun `getChildMeshes`, exactement un test par village et par image via le compteur `frustumTests`). Échec constaté par mutations isolées : plaque jamais désactivée, observateur retiré, `setEnabled` sans garde, `visible(true)` sans le champ.
- **Restent** : mesure staging et recette du §6.

## 9. Revue et mesure du relecteur (10 décembre, soir)

**Revue du commit `6461a3a`** : aucune réserve bloquante. Vérifié en plus du rapport de l'implémenteur : ordre d'exécution dans Babylon 8.56.2 (plans de champ calculés, puis observateur, puis collecte des candidats), test de sphère identique à celui de Babylon, aucune autre écriture de l'état activé des plaques ou des villages voisins dans la scène. Dimensions des 24 modèles lointains précalculés : le plus haut fait 7,4 unités, aucun ne dépasse son emprise ; la réserve de 40 unités est large, sans risque de disparition en bord d'écran. Non mesurés : les modèles construits à la volée (scierie, jardin). Tests ciblés relancés : 4 fichiers, 11 tests verts. Déployé sur staging (`staging-2026.12.10.2`, suite complète verte sur la CI).

**Ce qui est établi** (Catmark, onglet visible, vue par défaut après chargement, mesures alternées alpha puis staging à quelques minutes d'écart) :

| Par image | Alpha `52c6092` | Staging `6461a3a` |
|---|---|---|
| Sélection des meshes, paire 1 | 18,8 à 21,4 ms | 15,3 à 17,8 ms |
| Sélection des meshes, paire 2 | 16,2 à 17,2 ms | 13,6 à 14,3 ms |
| Callback complet, paire 2 | 35,2 à 37,1 ms | 31,8 à 33,1 ms |
| GPU, paire 2 | 15,0 à 16,0 ms | 29,7 à 30,2 ms |
| Villages voisins activés | 1 406 sur 1 406 | aucun dans les vues relevées |

La sélection coûte 16 à 18 % de moins sur staging que sur l'alpha au même moment, alors qu'elle était au même niveau avant la tranche (§2, autre position de caméra). Ordre de grandeur : 3 ms par image.

**Ce qui n'est pas établi** :

- Aucun gain de cadence n'est démontré. Dans la vue par défaut le GPU de staging est à 30 ms, deux fois celui de l'alpha : c'est lui qui borne l'image, pas le processeur (§7, hausse du GPU).
- Des épisodes d'images très longues à l'arrêt sont apparus sur staging pendant la séance : une image de 1,2 s dans un relevé, puis 6 à 7 images par seconde pendant plus d'une minute (images de 500 ms dont 35 ms de script), avant un retour à 36,7 images par seconde sur la même page. Les relevés alpha voisins n'en montrent pas (26 à 28 images par seconde, pire image 83 ms). Cause non identifiée : le poste ralentissait globalement à ce moment (l'alpha aussi était 20 % plus lente dans la paire 1), et il n'existe aucun relevé de staging avant la tranche au même délai après chargement. **Une régression due à la tranche n'est pas exclue.**
- Le déplacement n'est pas comparable : 13 à 14 images par seconde sur deux passages pris pendant ces épisodes, contre 18,7 avant la tranche.

**Pour trancher** : relevé de cadence toutes les 30 s pendant 4 minutes après chargement, sur staging à `d3424da` puis à `6461a3a`, poste au repos ; profil JavaScript pendant un épisode si l'un d'eux se reproduit (l'API de profilage est ouverte sur les hôtes de monde).

**Statut** : à valider. Ne pas porter sur l'alpha en l'état.

## 10. Relevé de cadence qui départage (22 décembre, nuit)

Demandé par Tristan. Protocole du §9 « Pour trancher », étendu : staging redéployé à `d3424da` (`staging-2026.12.22.1`), puis remis à `6461a3a` (`staging-2026.12.22.2`), avec des passes sur `6461a3a` avant et après. Catmark (298 bâtiments, 7 villages voisins), même portable, fenêtre de 1 920 × 863, onglet visible, vue par défaut, personne au clavier. Chaque passe : rechargement, puis relevé par tranches de 30 s pendant 4 minutes après « village prêt ».

Sondes : dans la page, intervalles entre images, durée du callback d'animation par image (`requestAnimationFrame` enveloppé) et Long Animation Frames ; à côté, compteurs Windows toutes les 2 s (« pourcentage de performances du processeur », charge, et pour les dernières passes cœurs utilisés par Chrome et par le plus gros autre processus). L'overlay de statistiques du jeu est resté éteint : le GPU n'est pas mesuré ici.

### Régime établi (tranches de 30 s à 240 s, hors épisodes)

| Passe | Version | Cadence | Callback par image (médiane) | Vitesse du processeur |
|---|---|---|---|---|
| B1 | `d3424da` | 26,5 à 27,7 i/s | 35,1 à 35,4 ms | 90 à 92 % |
| B2 | `d3424da` | 25,0 à 27,6 i/s | 35,3 à 38,0 ms | 89 à 95 % |
| A5 | `6461a3a` | 29,8 à 31,4 i/s | 27,4 à 32,0 ms | 85 à 91 % |
| A6 | `6461a3a` | 29,5 à 32,0 i/s | 28,6 à 32,4 ms | 86 à 91 % |
| A4 (sonde légère) | `6461a3a` | 31,4 à 32,0 i/s | 23,0 à 26,0 ms | 95 à 102 % |
| A1 (sonde légère, callback non relevé) | `6461a3a` | 31,6 à 32,9 i/s | — | 88 à 97 % |

À sondes égales (B1, B2, A5, A6), le callback par image passe de 35 à 36 ms à 31 à 32 ms en médiane, soit 3 à 5 ms de moins, et la cadence à l'arrêt de 26,5 à 27,5 à environ 30,5 images par seconde. Le callback tourne autour de 33,3 ms, la durée de deux rafraîchissements d'écran : quelques millisecondes font basculer une image de 33 à 50 ms, d'où la sensibilité de la cadence.

### Épisodes d'images longues

Ils apparaissent **sur les deux versions** :

- `6461a3a`, passe A2 : 13 à 18 images par seconde pendant les 90 premières secondes, puis 30 à 31. Sur la même période le compteur de vitesse du processeur est à 55 à 59 % et la charge à 52 à 57 % ; ensuite 83 à 88 % et 33 à 35 %.
- `6461a3a`, passe A4 : 31,5 images par seconde pendant 3 minutes, puis 22,5 (callback médian de 24 à 42 ms). Compteur de vitesse de 100 à 64 %, charge de 21 à 54 %.
- `d3424da`, passe B1 : 22 images par seconde entre 30 et 90 s. Sur la même minute, `svchost` puis `explorer` consomment jusqu'à 1,3 puis 3 cœurs, Chrome reste à 1,8 cœur, compteur de vitesse à 78 à 80 %.

Chaque épisode coïncide avec une baisse du compteur de vitesse du processeur et une hausse de la charge de la machine. Pour B1 les processus en cause sont relevés et ce n'est pas Chrome ; pour A2 et A4 la sonde ne distinguait pas encore les processus, le consommateur n'est pas identifié. Pendant les épisodes, les images longues sont du temps de script (passe A3 : 95 s de script pour 97 s d'images longues).

**Une image longue isolée revient toutes les 100 s environ** (vers 95 à 102 s, puis 195 à 206 s après « prêt »), sur les deux versions : 404 et 695 ms (B1), 556 et 262 ms (B2), 281 et 294 ms (A5), 502 et 381 ms (A6). Avec la sonde légère (A1, A4) rien ne dépasse 100 ms à ces instants ; il n'y a pas de passe `d3424da` avec la sonde légère. Profil d'une de ces images sur `d3424da` (431 ms) : 22 échantillons sur 25 sans pile JavaScript alors que le callback d'animation est en cours, donc ni du calcul du jeu ni de Babylon en JavaScript (ramasse-miettes ou appel natif bloquant) ; non identifié.

### Conclusion

- Les épisodes vus le 10 décembre ne sont pas une régression de la tranche : la version d'avant en montre aussi, et ils suivent l'état de la machine.
- La tranche apporte un gain mesuré à l'arrêt : 3 à 5 ms de callback par image, environ 3 à 4 images par seconde à Catmark sur ce portable.
- La réserve « ne pas porter sur l'alpha en l'état » du §9 reposait sur le soupçon de régression : levée proposée. Reste la recette visuelle de Tristan (§6).

### Limites

- Une seule machine, un seul village, à l'arrêt seulement : le déplacement n'est pas remesuré, le GPU non plus (§7, hausse du GPU entre alpha et staging toujours ouverte).
- Deux passes par version à sondes égales. La passe à sonde légère (A4) est plus rapide de 5 à 8 ms de callback que A5 et A6, avec un processeur plus rapide au même moment (95 à 102 %) : la part de la sonde par processus dans cet écart n'est pas isolée.
- Passe A3 écartée : une première sonde par processus (`Get-Process` toutes les 2 s) occupait 0,6 cœur et tenait la cadence à 22 images par seconde.
- Hors sujet de la tranche, relevé au passage : village prêt en 23 à 39 s sur staging (budget 15 s) et, sur les deux versions, des images de plus de 100 ms après « prêt » (les 5 premières secondes, puis l'image isolée ci-dessus). Voir l'[audit du rendu](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/AUDIT-RENDU-MOUVEMENT-2026-11-11.md), écran de chargement.

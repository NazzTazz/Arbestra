# Rendu P5 — moins d'objets triés par image

- **Date / base relue** : 10 décembre 2026, branche `wip/v2-commandes-bornees` à `d3424da` (déployée sur staging, `staging-2026.12.10.1`).
- **Statut** : implémentée le 10 décembre, **à valider** : mesure staging et recette du §6 restantes (§8).
- **Périmètre** : client `apps/world-web` seulement. Aucun changement serveur, contrat, migration ou donnée.
- **Demande** : Tristan, 10 décembre : « une petite tranche pour réduire le nombre d'objets triés par image ».
- **Décisions ouvertes** : aucune ne bloque. Deux propositions sont hors tranche (§7).
- **Suite de** : [audit du rendu en mouvement](AUDIT-RENDU-MOUVEMENT-2026-11-11.md) (P1 à P4, diagnostic du 2 décembre).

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

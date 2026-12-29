# Terraformation instantanée — 31 octobre 2026

> **Document figé** le 29 décembre 2026 : livré avec `alpha-2026.10.31.1`. Il explique les choix de l’époque ; ses statuts et ses chiffres peuvent être périmés. État actuel : geste et délai remplacés par l’[outil de terraformation](SPEC-TERRAFORMATION-OUTIL.md) ; [construction spatiale](architecture/spatial-construction.md).

Statut : **à valider** par Tristan en recette sur le dev (§8). Remplace, pour les nouveaux gestes, le chantier de nivellement de [SPEC-TERRAFORMATION-LIBRE.md](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/old/SPEC-TERRAFORMATION-LIBRE.md) et de [SPEC-NIVELLEMENT-PLACEMENT.md](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/old/SPEC-NIVELLEMENT-PLACEMENT.md). Décisions : [DECISIONS-TERRAFORMATION-2026-10-31.md](DECISIONS-TERRAFORMATION-2026-10-31.md). Statuts : **validé** (Tristan), **proposé** (recommandation dans le cadre validé), **hors périmètre**.

## 1. Validé

- Terraformation libre et nivellement d'emprise : **instantanés, gratuits, sans villageois, sans confirmation**.
- Lot côté client : chaque geste s'ajoute au lot, montré en aperçu ; **Annuler N s** en haut à droite ; le décompte repart à **10 s** à chaque geste ; au terme, le lot part et s'applique ; Annuler abandonne tout le lot.

## 2. Commande (proposé)

`POST /worlds/:slug/villages/:villageId/terrain-edits`, V2 seulement, idempotente par `commandId` (table `terrain_edit_receipts`, migration 078, forme de `demolition_receipts`).

```
{ commandId, gestures: [
    { buildingType: 'terrain', anchor, cells, height }          // terraformation libre
  | { buildingType: <bâtiment>, anchor, quarterTurns }           // nivellement d'emprise
  | { buildingType: 'terrain-restore', cells: [{ cellX, cellY, corners, expected }] }  // restauration (2 novembre)
] }
```

- Restauration (ajout du 2 novembre, [outil §7.10](SPEC-TERRAFORMATION-OUTIL.md#710-annulation-par-geste-inverse-2-novembre)) : chaque coin de chaque case reprend sa hauteur `corners` **seulement s'il est encore à la hauteur `expected`** (celle que le trait annulé a laissée, au 1e-6 des hauteurs stockées ; sinon il garde sa hauteur actuelle, décision du serveur sous le verrou du village) ; une case sans coin intact est sans effet, pas un refus ; `expected` est obligatoire et fait partie de la forme canonique de l'idempotence ; c'est le geste inverse d'un trait (Ctrl+Z). Une case = une unité, admise aux règles d'une case peinte ; compte une case par case restaurée.

- Au plus 32 gestes et 1 024 cases au total ; au moins un geste.
- Les gestes s'appliquent **dans l'ordre** : un sommet partagé prend la hauteur du dernier geste qui le touche. Chaque geste est validé contre le terrain laissé par les précédents.
- ~~**Tout ou rien**~~ — **remplacé le 2 novembre** ([outil §7](SPEC-TERRAFORMATION-OUTIL.md#7-effet-immédiat-refus-partiel-et-pages-de-loracle-2-novembre)) : l'unité de refus est la **case peinte** d'un geste libre (avec son 3 × 3), ou l'emprise entière d'un nivellement ; une unité refusée n'écrit rien, les autres s'appliquent. Les unités se traitent dans l'ordre du lot (gestes dans l'ordre, cases peintes dans l'ordre canonique de `terraformCells`), chacune sur le terrain laissé par les unités acceptées avant elle.
- Un geste sans effet (terrain déjà à cette hauteur, emprise déjà plane) n'est pas un refus : il est compté `unchanged`.
- Réponse : `{ protocol: 2, worldId, villageId, commandId, status: 'applied', commandTime, result: { gestures, unchanged, vertices, refused? }, effects? }`. `gestures` : gestes dont au moins une unité a écrit ; `unchanged` : gestes sans écriture ni refus ; `refused` (absent si aucun) : `[{ gesture, cell, code, at }]`, `cell` la case peinte (l'ancre d'une emprise), `at` la case de l'obstacle. Le reçu 078 garde ce résultat tel quel (rejeu identique, pas de migration).
- Refus total (rien d'écrit et au moins un refus) : **409** comme avant, code et `gesture` du premier refus, et la même liste : `{ code, message, gesture, refused }`. Un client antérieur lit toujours `code` et `gesture` ; il ignore `refused` dans une réponse 200 (sa validation ne lit que les trois compteurs). Pas de changement d'en-tête de protocole ni de 426.

## 3. Admission (proposé)

1. Rejeu du reçu hors transaction ; `ownedVillage` ; `beginVillageEconomy(…, true)` (verrou de navigation exclusif, `statement_timestamp()` après acquisition) ; rejeu concurrent.
2. Par geste, dans l'ordre, sur le champ courant (sol RC1 plus les sommets des gestes précédents) : monde RC1 ; sélection valide ; limite d'instances (emprise) ; `assertBuildableCells` sur les cases puis sur l'anneau des cases touchées ; eau (surface et raccords) ; fondations voisines inchangées (`LEVELING_FOUNDATION`, lecture des fondations bornée au voisinage). Depuis le 2 novembre, par unité et non plus par geste, avec une seule lecture des refus par case pour tout le lot (`buildableCellRefusals`, forme par case de `assertBuildableCells`).
3. Une fois tous les gestes appliqués en mémoire : **accès** — aucun bâtiment existant ne perd son accès, et une emprise nivelée reste accessible (`LEVELING_ACCESS`). Le contrôle « pendant les travaux », le chemin des villageois, les durées, le devis et sa signature disparaissent.
4. **Sans `state()`** (étape 5b) : géométrie de commande `readInfrastructureSpatialState`, voirie de navigation, voisins comme obstacles dans la fenêtre de la région.
5. Écritures : hauteurs des sommets (`world_terrain_vertices`), terrasses pour un monde sans sommets partagés (nivellement d'emprise seulement) ; reçu ; `villageCommandResult` et publication V2. Les triggers existants invalident la navigation et publient le sol partagé.

## 4. Chantiers existants (proposé)

Les routes `/leveling` et `/terraform` et les chantiers en cours restent intacts jusqu'au lot I : un chantier admis avant la mise à jour se termine normalement (`completeLevelingAt`, protections `LEVELING_NEARBY`). Le nouveau client ne les appelle plus. Retrait des routes, de la table et du composant `levelingJobs` après vérification qu'aucun chantier n'est en cours sur alpha.

## 5. Client (proposé)

- Lot tenu par l'App (comme la démolition) : survit aux changements de mode du HUD ; un changement de village l'abandonne.
- Terraformation : un trait relâché, valide localement, s'ajoute au lot ; plus de choix d'habitants ni de devis. Aperçu de tous les gestes du lot (le dernier l'emporte sur un sommet partagé).
- Nivellement d'emprise (université, tailleur de pierre sur une pente) : le geste s'ajoute au lot sans fenêtre ; le bâtiment se place une fois le lot appliqué.

## 6. Vérifications

Tests d'intégration : lot appliqué dans l'ordre (sommet partagé), tout ou rien avec index du geste, geste sans effet, nivellement d'emprise, rejeu et `COMMAND_REUSED`, effets V2 (sol), rollback après écritures constatées, concurrence avec une construction voisine. Navigateur : traits successifs, décompte remis à 10 s, Annuler, application, nivellement d'emprise puis placement ; mesure du temps de commande sur Bressuire.

## 7. État au 31 octobre, nuit (reprise)

Fait :
- Serveur : `terrainEditsCommandV2` (`apps/api/src/modules/villages/terrain-edits.ts`), route `POST …/terrain-edits`, migration 078 (`terrain_edit_receipts`, appliquée à la base de dev), contrat `packages/contracts/src/terrain-edits.ts`. Sans `state()` (géométrie `readInfrastructureSpatialState`). Les routes `/leveling` et `/terraform` restent intactes (§4).
- Tests : `terrain-edits.integration.test.ts`, 5 verts sur la base de test (ordre et sommet partagé, geste sans effet, tout ou rien avec index, nivellement d'emprise, rollback) ; mutation « le premier geste l'emporte » rouge. `tsc` API et client verts.
- Client : lot tenu par l'App (`ui/PendingTerrain.tsx`, 10 s remis à zéro par geste, bouton « Annuler N s » empilé avec celui de la démolition via `CountdownCancelButton`) ; `TerraformPanel` réécrit (hauteur prélevée au premier trait puis conservée, ↑ ↓, Échap) ; nivellement d'emprise ajouté au lot sans fenêtre (`footprintTerraformVisual`) ; `LevelingPanel` supprimé ; aperçu fusionné (`mergeTerraformVisuals`).

Constaté dans le navigateur :
- Sur `rc1-dev` (Bressuire), lot envoyé au terme du décompte, refusé `LEVELING_UNAVAILABLE` : ce monde est au modèle **terrasses**, la terraformation libre exige les sommets partagés (limite antérieure, l'ancien chantier refusait aussi). Seul `recette-sommets` (« Les Collines », même compte) est au modèle sommets. Aperçu et décompte fonctionnaient.

À faire demain :
1. ~~Vérifier eslint et les tests du client~~ : eslint sans erreur, `tsc` client vert, tests `apps/world-web/src` 127 fichiers verts (fin de session, après le commit `64378a0`).
2. Recette navigateur sur `?world=recette-sommets` : traits, décompte remis à 10 s, Annuler, application et rafraîchissement du sol, nivellement d'emprise puis placement. Mesurer le temps de la commande.
3. ~~Modèle du monde alpha~~ : **sommets partagés** (Tristan, 31 octobre), rien à convertir. Recette en dev : sur `recette-sommets`, ou après conversion de `rc1-dev` (`activateTerrainVertices`, sauvegarde `pg_dump` avant) pour la faire sur Bressuire comme sur l'alpha.
4. Le refus serveur n'est montré que par une notification brève : envisager de garder l'aperçu en rouge.
5. Commit final, handoff « à valider ».

## 8. Recette préparée le 31 octobre (midi)

- `rc1-dev` converti au modèle à sommets partagés, comme l'alpha (`activateTerrainVertices` : audit sans obstacle, 186 sommets, écart maximal des fondations 5·10⁻⁷). Sauvegarde préalable de la base de dev : `../arbestra-backups/dev-2026-10-31-before-rc1-vertices.dump` (`pg_dump -Fc`).
- Défaut trouvé en navigateur et corrigé : la validation locale ignorait les cases de route (elle ne lisait que l'ancien plan, vidé par 076) ; un trait dont le raccord touche une route partait au serveur et revenait refusé (`INFRASTRUCTURE_OCCUPIED`). Régression `ui/terraform-draft.test.ts` (4 tests, rouge sans le correctif), qui couvre aussi la fusion des aperçus et l'aperçu d'emprise.
- Navigateur, Bressuire : trait refusé localement près d'une route (message affiché, rien envoyé) ; trait accepté sur l'herbe : aperçu, « Annuler 9 s », envoi au terme, réponse `applied` (1 geste, 6 sommets), relief visible avant et après rechargement.
- Non vérifié en navigateur : nivellement d'emprise (université, tailleur de pierre sur une pente) suivi du placement ; mesure du temps de commande.

## 9. Nivellement transparent (Tristan, 31 octobre, validé)

- Le nivellement d'emprise est **transparent** : poser une université ou un tailleur de pierre sur une pente nivelle puis construit, d'un seul clic. L'aperçu reste valide (« Le terrain sera nivelé automatiquement, sans coût. ») ; au clic, la commande `terrain-edits` part **sans délai**, puis la construction sur sa confirmation. Un refus du nivellement s'affiche dans la fiche et rien n'est construit. Remplace le passage par le lot de 10 s pour l'emprise (§5).
- L'aperçu vérifie aussi l'**anneau** de cases dont les sommets changent (le serveur l'exige constructible et sans route) et le signale avant le clic.
- Le placement lit les hauteurs vivantes de la scène (`previewArea`, paramètre `vertexHeight`) : l'instantané de la région n'est pas rafraîchi par une retouche.
- Terraformation libre : notification « Terrain modifié. » à l'application du lot.
- Vérifié : tests `construction-selection` (anneau, route dans l'anneau, sol vivant ; rouges sans les correctifs) ; navigateur, refus d'un nivellement dont l'anneau touche une route (message dans la fiche, aucune construction) ; en base de dev, nivellement (42 sommets) à 16:18:40 suivi de l'université de Bressuire à 16:18:51, posée par Tristan.
- Lenteur signalée par Tristan : commande serveur ~0,35 s à chaud, 3,3 s à froid, 1,9 s observée au clic ; hypothèse non vérifiée : la construction qui suit reconstruit le réseau de trajets invalidé par le nouveau relief (5 à 7 s sur Bressuire). À mesurer.

## 10. Plus de contrôle d'accès (31 octobre, invariants de navigation)

- Conformément aux [invariants du 31 octobre](DECISIONS-NAVIGATION-2026-10-31.md) et à la direction 1 du [diagnostic](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/DIAGNOSTIC-NAVIGATION-2026-10-31.md), la retouche est **purement géométrique** : le contrôle `LEVELING_ACCESS` (deux réseaux complets du village, sur le fil principal, sous le verrou exclusif du monde) est retiré de `terrainEditsCommandV2`. Une retouche peut isoler un bâtiment (douves) ; l'inaccessibilité est constatée à la demande de trajet (`DESTINATION_UNREACHABLE`, exclusions `unreachable`). Remplace le point 3 du §3.
- Restent : sélection, limites d'instances, cases constructibles et anneau, eau, fondations voisines. L'ancien chantier `/leveling` garde son contrôle jusqu'au lot I.
- Non traité, décision de game design ouverte : sort d'un trajet engagé dont le passage devient impraticable (diagnostic §7).
- Preuves : test « accepts an edit that cuts a building off » (douves autour d'une maison), rouge avec l'ancien code (`Ces retouches couperaient l’accès d’un bâtiment.`) ; suite `terrain-edits` 6/6. Mesure en dev (écritures annulées, geste libre) : 3,3 s → 1,5 s au premier appel du processus, ~0,35 s → ~0,15 s à chaud ; plus aucun calcul de réseau dans la commande. L'invalidation mondiale des réseaux de village à la lecture suivante demeure ([dette](DETTE-TECHNIQUE.md)).

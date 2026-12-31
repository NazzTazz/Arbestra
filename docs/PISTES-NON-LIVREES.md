# Pistes jamais livrées

Idées relevées dans les specs, études et audits retirés de `main` le 29 décembre 2026, recopiées mot pour mot. **Ce ne sont ni des décisions ni un programme** : le travail prévu est dans les [tickets](https://github.com/NazzTazz/Arbestra/issues) et la [feuille de route](ROADMAP-2027.md). Certaines ont déjà un ticket.

Une piste reprise reçoit un ticket et sort de cette page.

## Jeu

**[SPEC-MARCHE-ORACLE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-ORACLE.md)**

- Extensions futures demandées : champignons forestiers ramassés pendant la coupe des arbres, poisson pêché, pommes ramassées. Leurs productions et barèmes ne font pas partie de la tranche initiale. (l. 16)
- À terme, elle proviendra des mines et des ventes et servira à acheter l’armée ; support matériel, émission, ventes monétaires, mines et armée restent hors tranche. (l. 20)
- Commerce joueur futur : offres libres, stockage/revente et circuits triangulaires proposés, non encore spécifiés ni implémentés. (l. 51)
- Origine des Anneaux, intention rappelée par Tristan le 31 décembre 2026 : la monnaie du jeu, accessible après la forge, par extraction du fer contenu dans les pierres. Jamais implémentée.
- Support matériel des Anneaux, moment de leur émission ; ventes monétaires à l’Oracle ou aux joueurs, cours, mines et règles d’achat de l’armée à spécifier ultérieurement. (l. 57)

**[SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)**

- Les futures voies inter-villages pourront nécessiter la coupe/défrichage : intention validée pour préserver cette possibilité, pas un système de routes inter-villages à implémenter ici. Stock, missions et concurrence ont été acceptés séparément ; portée de 8 cases encore proposée. La future passe métier globale ne demande aucun moteur générique de missions dans cette tranche. (l. 112)
- Tristan rappelle que la météo et l'ensoleillement devront à terme agir sur les gisements renouvelables et leur repousse. (l. 132)

**[SPEC-ECONOMIE-MATIERES-TRANSFORMATION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ECONOMIE-MATIERES-TRANSFORMATION.md)**

- Les icônes « Inactif » et « Rupture de stocks » au-dessus des artisans sont prévues pour plus tard, hors de cette tranche. (l. 15)
- Qualifications et apprentissage artisanal, Université transmettant un savoir-faire, commerce/importations, entrepôts et logistique, files d’ordres, production perpétuelle avec réveil automatique, nouvelles ères, usure, transformation automatique des maisons historiques, autres différenciations de coûts par matériau, nouveaux niveaux du tailleur et reconception graphique de la scierie. L’ajout validé de 10 pierres taillées à la maison en pierre fait partie de cette tranche. (l. 156)

**[PO-CAFE-CLOPE-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/PO-CAFE-CLOPE-2026-09-05-habitants-et-recolte.md)**

- Même attente pour la caserne, les prisonniers nostalgiques, les naissances et le maire avec un prénom. (l. 58)

**[SPEC-CROISSANCE-POPULATION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CROISSANCE-POPULATION.md)**

- Hors scope : satisfaction, repas automatiques, mortalité, départs, transferts entre villages, nouveau système d'identités individuelles et animation dédiée d'immigration. Ces évolutions demandent leurs propres décisions. (l. 17)

**[DESIGN-SOL-2026-09-06-REVEIL-COHORTES-POUR-ASTRA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/DESIGN-SOL-2026-09-06-REVEIL-COHORTES-POUR-ASTRA.md)**

- Le bouton population du HUD doit signaler un sommeil en cours sans devenir anxiogène : petite lune ou `zzz`, puis texte court tel que `800 dorment · prochain réveil 59 min`. (l. 24)
- une phrase principale : `136 habitants se réveillent dans 58 min` ; (l. 28)
- Donner ultérieurement un effet réel au manque de couchages. Ne pas le coupler à cette tranche d'affichage sans arbitrage gameplay explicite. (l. 85)

**[HANDOFF-SOL-2026-09-06-QUETES-JOUEUR-POUR-ASTRA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/HANDOFF-SOL-2026-09-06-QUETES-JOUEUR-POUR-ASTRA.md)**

- Suite narrative possible, uniquement comme piste : construire une Habitation, améliorer une Habitation au niveau 2, puis accueillir de nouveaux habitants lorsque cette mécanique aura été décidée. (l. 55)

**[SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)**

- Plus tard, un panneau d’options du HUD permettra de choisir le nombre d’habitants concernés par un geste. Le panneau n’entre pas dans cette première tranche ; le sens des gestes reste identique. (l. 13)
- Options de quantité par geste, priorités joueur entre métiers, repas automatiques et nouveau barème alimentaire. (l. 34)

**[ETUDE-COHERENCE-ECONOMIE-TRAJETS-RESPONSABILITES-2026-11-01](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/ETUDE-COHERENCE-ECONOMIE-TRAJETS-RESPONSABILITES-2026-11-01.md)**

- \| **Mission engagée coupée par une modification physique** \| Réévaluer lorsqu'un segment restant est touché ; suivre un détour praticable, sinon mission en attente explicite. Cela demande de fixer ensemble le report d'échéance, la fatigue pendant l'attente et la conservation/libération des réservations. Recommandation : garder la réservation, ne pas inventer un crédit à travers l'obstacle, et rendre l'attente visible. Ne pas transformer ce choix en interdiction de creuser des douves. \| (l. 134)
- \| **Effet d'un bâtiment inaccessible sur ses activités internes** \| Conserver les productions/recherches internes actuelles ; exiger l'accès pour une mission qui déplace réellement des habitants. Aucun arrêt général d'économie à ajouter implicitement au retrait de `LEVELING_ACCESS`. Une future exigence de ravitaillement serait une autre mécanique. \| (l. 138)

## Monde

**[SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)**

- Élever ou abaisser son terrain et modifier les reliefs est une intention future, sans commandes, coûts ni autorisations à implémenter maintenant. (l. 48)
- Chute nette d’une unité = petite cascade ; deux unités = cascade plus marquée ; succession de petits seuils = rapides. Hauteurs supérieures à deux possibles comme relief, mais règle de chute/succession à arbitrer. (l. 57)
- Cascade non franchissable par les futurs bateaux ; ports de part et d’autre comme possibilité future, sans réservation de bâtiments. (l. 58)
- Conserver les informations de profondeur, largeur, connexion et rupture pour une future navigation. Aucun itinéraire bateau n’est livré. Cascades bloquantes, vitesse selon le courant, tirant d’eau et périodes de franchissement restent des propositions de gameplay à valider dans leur tranche. (l. 193)

**[GEOGRAPHIE-MONDE-2026-10-08](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/GEOGRAPHIE-MONDE-2026-10-08.md)**

- Marées, cascades et chenaux maritimes r5 restent à réintégrer dans cette nouvelle géographie. Le curseur des chenaux est désactivé et expliqué dans l’interface. (l. 193)
- Terraformation future : principe énergie/pierre validé, aucune commande ou économie ajoutée. (l. 196)

**[SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT.md)**

- Les règles exactes de passage du libellé matin au crépuscule, le traitement des passages très courts et la durée lisible du libellé Midi restent des réglages à préciser à partir du graphe, sans déplacer les événements lumineux réels. (l. 60)
- La chaîne future reste : monde partagé → chunks voisins → implantations visibles → marché → transport/cohortes → interaction/interception/combat léger. Elle guide la compatibilité, pas le périmètre de ce prototype. (l. 156)
- Calendriers régionaux, écologies, plantes, rythmes sociaux, mythologies du second lever et conséquences sur agriculture, production ou commerce sont des champs futurs. Aucun de ces systèmes n'est à implémenter dans cette tranche. (l. 183)

**[KIT-TERRAIN-PROTOTYPE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/KIT-TERRAIN-PROTOTYPE.md)**

- L'intégration au streamer/village reste en tranche D. (l. 20)

## Bâtiments et décor

**[SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)**

- Préparer trois niveaux sans livrer l'éditeur complet : **pièce** graphique réutilisable ; **mini-bloc** plaçable avec emprise/pivot/accès ; **méta-bloc** futur, références de mini-blocs avec positions et quarts de tour, couvrant une ou plusieurs cases. Composition orientée et accès hérités, sans décider maintenant des coûts groupés ni d'une économie des plans. (l. 244)
- La durabilité future différenciera les revêtements, notamment sous chevaux/carrioles ; aucun effet d'usure ni de vitesse n'est simulé ici. (l. 250)

**[SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)**

- \| Végétation \| Arbre, bosquet ou haie décorative, forme \| Placement ou peinture selon la recette, distincts d'un gisement exploitable. \| (l. 392)
- \| Monuments \| Monument acquis, socle, variante autorisée, orientation ; plaque si disponible \| Préparation dans la palette puis placement ; acquisition scientifique et coût revalidés. \| (l. 394)

**[SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)**

- Première variante proposée : balcon droit à partir du premier étage au-dessus du rez-de-chaussée, appuyé sur deux consoles, garde-corps simple, porte d'accès dédiée sur la face choisie. Pas de balcon d'angle ni de PNJ animés sur le balcon dans la première réalisation éventuelle. (l. 234)
- L'accès animé aux étages/balcons, escaliers et navigation verticale restent ouverts. Le rendu statique est réalisable indépendamment ; leur simulation n'est pas autorisée par la seule présence du mesh. (l. 238)
- Pour chaque transition prise en charge, prévoir trois représentations : état acquis, état de travaux, état cible achevé. Le contrat de transition identifie les recettes source/cible et une liste ordonnée d'étapes visuelles ; cette liste contient **une seule étape `travaux`** pour l'instant. (l. 254)

**[SPEC-FACTORY-MATIERES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-MATIERES.md)**

- Recette produit restante : Tristan choisit les silhouettes, teintes et proportions finales. (l. 35)

## Technique

**[AUDIT-CONCURRENCE-ECONOMIE-2026-10-23](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/AUDIT-CONCURRENCE-ECONOMIE-2026-10-23.md)**

- Sortir le relevé initial de `admitScience` de l'achèvement de bâtiment vers sa propre tâche `science.wake` (déjà existante), pour que `building.complete` ne porte plus 4 096 insertions. (l. 58)
- `finaliseExpedition` : `lock_timeout` ≥ la durée partagée attendue, ou `navigationWrite = false` si cette finalisation n'écrit pas le terrain (à vérifier à [expeditions.ts:282](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/apps/api/src/modules/science/expeditions.ts#L282)). (l. 60)

**[AUDIT-GLOBAL-2026-11-22](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/AUDIT-GLOBAL-2026-11-22.md)**

- Aucun test n'instancie `BabylonVillageScene` [D]. (l. 25)
- `BabylonVillageScene.ts` : 5 716 lignes, environ 250 champs privés, une boucle d'image de 390 lignes, 12 clés d'invalidation [D]. État mutable partagé et ordre implicite : une feature lit l'état d'une autre au mauvais moment. (l. 30)
- `App.tsx` : un composant de 2 450 lignes, 54 `useState` [D]. (l. 31)
- `villages/service.ts` : 3 051 lignes, `state()` à 8 paramètres positionnels [D]. (l. 32)

**[AUDIT-BABYLON-NATIF-2026-10-31](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/AUDIT-BABYLON-NATIF-2026-10-31.md)**

- **Sol** : un `Mesh` par unité de 4 × 4 cases (`rc1-terrain.ts:137-159`), jusqu'à ~576 maillages avant culling ; **[Inférence]** grosse source d'appels de dessin, non mesurée par couche. Natif : `Mesh.MergeMeshes` par chunk, refait au chunk modifié, ou mise à jour de sous-plage (`VertexBuffer.updateDirectly`). Coût moyen. (l. 33)
- **Teinte de démolition** (`demolition-tint.ts:56-157`) : clones de maillages et de matériaux, dégel, originaux masqués. Natif : `renderOverlay` + `overlayColor`/`overlayAlpha` (pulse en O(1)), `HighlightLayer` (stencil déjà actif, `:1338`) ou `SelectionOutlineLayer`. ~170 lignes en moins ; aspect différent (rouge superposé et non multiplié) ; `renderOverlay` sur `InstancedMesh` à vérifier ; recette visuelle requise. (l. 44)
- Assets : format AB01 maison (JSON `.babylon` + tampons gzip, 11,1 Mo pour 40 variantes) ; glTF avec `EXT_meshopt_compression` ou Draco (**[Inférence]** octets ÷ 3 à 5) ; coût moyen. (l. 63)
- **VAT des villageois** : gain fort, coût élevé. (l. 75)

**[AUDIT-RENDU-MOUVEMENT-2026-11-11](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/AUDIT-RENDU-MOUVEMENT-2026-11-11.md)**

- **Correction bornée** : une racine commune déplacée seule au rebasage, sans regel de chaque hiérarchie ; ou relance voirie, braseros et jardins étalée sur plusieurs images ; ou pas de rebasage plus grand. (l. 37)
- étaler la création des meshes de terrain et le calcul des chemins automatiques, avec un budget par image ; (l. 130)

**[ETUDE-COHERENCE-ECONOMIE-TRAJETS-RESPONSABILITES-2026-11-01](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/ETUDE-COHERENCE-ECONOMIE-TRAJETS-RESPONSABILITES-2026-11-01.md)**

- \| 1 — transversal, faible \| **Retirer le balayage de visibilité inchangée**, `W/scene/BabylonVillageScene.ts:1736–1748` : `getChildMeshes()` et parcours des meshes terrain à chaque image. Le test avant assignation évite une écriture inutile, pas le parcours/allocation. Ajout à l'audit : `free`, appelé par des placements/connecteurs, parcourt aussi les routes/segments si `allowRoads=false` (`:1536–1549`). Borner/indexer ces appels et prouver leurs comptes avant toute migration de moteur. \| (l. 112)
- \| 2 — nuit, faible à moyen \| **Un seul lot de flammes pour un sous-ensemble de braseros**. Un `ParticleSystem` de capacité 24 par feu et `emitRate` à chaque image restent réels (`village-braziers.ts:424,549`), y compris avec la nouvelle voirie. Le nombre de feux et la part des `bufferSubData` n'ont pas été mesurés : retirer « bonne part des 300 » des faits. Un système GPU par feu ne supprime pas les appels de dessin. Valider culling, émissions et lumière séparément. \| (l. 113)
- \| 3 — population dense, moyen \| **Instances pour une seule famille de pièces de villageois**, même aspect/picking/fondu. Clones confirmés (`village-workers.ts:711,729`). Corriger « gain CPU nul » et « ~15 draw calls » : la soumission CPU peut baisser, les gestes/transformations restent ; le nombre final dépend des matériaux, passes et contours. Les instances partagent le matériau ; les couleurs/alphas par instance demandent un matériau qui les consomme, pas seulement `registerInstancedBuffer` ([documentation native](https://doc.babylonjs.com/features/featuresDeepDive/mesh/copies/instances/)). \| (l. 114)
- \| 5 — sol, moyen, gain à établir \| **Mesurer puis grouper un chunk**, pas tout le terrain. Mesh par unité confirmé (`rc1-terrain.ts:137–150`) ; le chiffre de 576 et sa contribution GPU ne sont pas reproduits. Fusion : moins d'appels mais culling plus grossier, reconstruction potentiellement plus chère ; préserver streaming, picking et raccords. \| (l. 116)

**[REVUE-ARCHITECTURE-2026-10-23](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/REVUE-ARCHITECTURE-2026-10-23.md)**

- Cible : store externe (Zustand ou `useSyncExternalStore`), scène abonnée par tranche sans passer par React. (l. 29)
- **Un seul processus** porte HTTP, scheduler, rétention, coordinateur d'expéditions et navigation, sur 4 Go partagés entre deux environnements. Isoler scheduler et navigation. (l. 53)
- Rattrapage des départs automatiques perdus pendant une indisponibilité du scheduler. (l. 117)

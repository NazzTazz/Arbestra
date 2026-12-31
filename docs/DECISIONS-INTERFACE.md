# Décisions : Interface et récit

Décisions recopiées mot pour mot depuis les specs livrées, avant leur retrait de `main` le 29 décembre 2026. Elles disent **pourquoi** ; le code et [`architecture/`](architecture/README.md) disent **comment c'est** aujourd'hui, et le [changelog](CHANGELOG-ALPHA.md) quand c'est arrivé.

- **°** : le document n'attribue pas explicitement la décision à Tristan.
- Les dates sont celles des documents. En cas de désaccord, la décision la plus récente l’emporte.
- Le classement (en vigueur, à vérifier, remplacée) vient d’une relecture du 29 décembre 2026 ; chaque règle n’a pas été vérifiée dans le code.

## En vigueur

**2026-09-06**, [HANDOFF-SOL-2026-09-06-QUETES-JOUEUR-POUR-ASTRA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/HANDOFF-SOL-2026-09-06-QUETES-JOUEUR-POUR-ASTRA.md)

- Le coffre est désormais acté comme première quête implicite, découverte librement avec indice Oracle en cas de blocage. (l. 5)
- **Visibilité après complétion — désormais actée.** Tristan valide un journal persistant, éventuellement présenté en trophées. (l. 71)

**2026-09-06**, [SPEC-COFFRE-JOURNAL-ORACLE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COFFRE-JOURNAL-ORACLE.md)

- Le joueur découvre librement le coffre de l'Hôtel de ville. L'ouverture accomplit la première quête implicite et verse les 2 000 carottes une seule fois. L'Oracle célèbre l'accomplissement ; une trace durable reste consultable dans un journal. Tristan valide le stockage de l'accomplissement dans PostgreSQL : « le maître c'est l'Oracle, et son grimoire c'est Postgres ». (l. 11)
- Pas de liste d'objectifs révélant le coffre avant sa découverte. **°** (l. 13)
- La célébration n'est pas un écran bloquant. Vérifier navigation clavier, affichage tactile et absence d'interception involontaire des clics de la scène. Aucun asset généré n'est requis. **°** (l. 46)

**2026-09-07**, [SPEC-COFFRE-JOURNAL-ORACLE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COFFRE-JOURNAL-ORACLE.md)

- Tristan valide le déclencheur proposé : après 90 secondes dans l'onglet visible, si le coffre reste fermé et qu'aucune action de gameplay n'a réussi, afficher un indice une seule fois par session. Le temps caché ne compte pas. (l. 50)
- Explorer la carte et ouvrir les panneaux ne coupent pas le délai. Une commande refusée n'annule pas l'aide ; une commande en cours diffère son affichage jusqu'au résultat. (l. 50)
- Texte validé : « L’ancien chef avait caché des provisions dans l’Hôtel de ville. Une mesure remarquablement efficace, puisque personne ne les a retrouvées. » Les 90 secondes restent un réglage de POC à ajuster en jouant. (l. 52)

**2026-10-01**, [SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT.md)

- **Suite narrative validée :** découvrir ce regard accomplit une quête cachée et inscrit **« Les yeux dans les yeux »** au journal. L’Oracle, qui cherchait son chat, demande alors au joueur s’il l’a aperçu, sans possibilité de répondre. (l. 21)
- Afficher `H:MM`, de `0:00` à `11:59`, puis revenir à `0:00` au début du huit suivant. Le compteur ne repart pas de zéro à chaque lever local ou à l'entrée au village. Toute date de référence est commune au monde ; changer de vue, de fuseau horaire ou recharger l'onglet ne réinitialise ni compteur ni phase. Le temps continue à s'écouler pendant l'écran-titre et son assombrissement temporaire. (l. 54)
- **Libellés locaux validés :** chaque région possède son propre graphe d'ensoleillement ; employer « 1er matin », « 2nd matin » lorsque le graphe comporte plusieurs passages, et distinguer les crépuscules correspondants. Certaines régions connaissent deux matins et deux crépuscules. Ne pas fabriquer deux passages partout, ni déduire le matin d'une simple plage globale `H < 6`. (l. 56)
- **Midi** désigne le milieu temporel de la trajectoire de 12 h : **6 h écoulées, 6 h restantes**. Ce repère d'horloge n'est pas nécessairement le maximum d'éclairement local. **La nuit affiche uniquement « Nuit », sans heure** ; elle reste prioritaire si la région est sombre à la mi-trajectoire. (l. 58)
- Exemples de forme, sans imposer leur phase à toutes les régions : `(1er matin 1:24)`, `(2nd matin 8:10)`, `(Midi 6:00)`, `(2nd crépuscule 10:45)`, `(Nuit)`. **°** (l. 58)
- Tristan demande une cinématique Région → Village : fondu au noir, titre village/heure, atterrissage caméra, révélation avec flou très fin, restauration lumineuse sur 3 s, puis disparition du titre ; brume nocturne discrète pendant la séquence. (l. 134)
  - **Remplacé le 31 décembre 2026** : la séquence se joue une seule fois, après l'écran de chargement. Le retour de Régions au village est direct. Le survol (V), demandé par le joueur, garde son atterrissage.

**2026-10-02**, [SPEC-CHANTIERS-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)

- Tristan demande une exploitation jusqu'à disparition du gisement, une mission plus longue, des roulements lorsque les habitants sont fatigués, et une sélection de zone pour exploiter ou défricher plusieurs bosquets. Arbitrage suivant : concentrer les habitants sur un bosquet accessible, puis passer au suivant. Le dropdown actuel « X habitants Y minutes » ne convient pas à la livraison publique. (l. 9)

**2026-10-02**, [SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)

- À la première récolte positive terminée, le joueur retrouve un accomplissement « Première récolte » dans le Grimoire et reçoit un retour bref de l'Oracle. Les seules ressources reçues sont celles de la récolte normale. Pas de nouvelle modale obligatoire ni de quête révélant le coffre avant sa découverte. **°** (l. 75)
- Tristan souhaite ensuite sélectionner par swipe/drag plusieurs parcelles de bosquets, choisir une durée d'exploitation et laisser les habitants organiser des rotations d'équipes. Chaque lot coupé donnera lieu à un transport visible vers le village. (l. 118)

**2026-10-04**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- Recliquer le mode actif replie le HUD : seul ce mode reste visible, ses paramètres sont conservés et son outil monde est suspendu. Recliquer le rouvre. Vue libre démarre repliée ; **°** (l. 108)
- Quatre entrées en colonne, à gauche de la palette : **Vue libre**, **Constructions**, **Population**, **Exploitation**. Les anciennes entrées racines Aménagement et Armée ne sont plus affichées. (l. 109)
- Construction contextuelle : sélectionner une recette puis viser une emprise de même type prépare son amélioration ; un tracé Jardin commençant sur un Jardin existant prépare son extension. Le point de départ détermine le Jardin, jamais un voisin rencontré ensuite. Les extensions restent limitées aux Jardins, seule capacité spatiale existante. Aucun sélecteur Construire/Améliorer/Étendre. (l. 111)
- **La barre prépare. Le monde exécute.** Le joueur règle son intention dans une palette compacte, voit ses conséquences dans le monde, puis exécute par clic ou relâchement. Une rangée de boutons ouvrant des formulaires ne satisfait pas cette spec. **°** (l. 126)
- \| Palette maintenue ouverte, repli manuel \| Après succès, conserver l'outil et ses préférences pour répéter l'action ; effacer uniquement le geste terminé. \| (l. 134)
- \| Exécution au relâchement \| Récolte, coupe, extraction et construction ordinaires n'ouvrent aucun formulaire après le geste. \| (l. 136)
- \| Deux cas opérationnels obligatoires \| Exploitation et Construction utilisent réellement le même shell et la même grammaire. \| **°** (l. 139)
- \| Séparation joueur et DEV \| Aperçu d'éclairage en Exploration ; laboratoire cosmologique, métriques et visualisations techniques dans le drawer DEV. \| (l. 141)

**2026-10-05**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- Décision de recette du 5 octobre : aucun sélecteur LOD dans le HUD, ni miniature ni accès texte Village/Région/Monde. Navigation par zoom/dézoom ; les contrôles et transitions de caméra existants restent en place. (l. 115)

**2026-10-06**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- **Ajustement validé le 6 octobre :** Construire → Habitat montre directement Maison en troncs, Maison en madriers et Maison en pierre dans le showroom. Chaque modèle a sa miniature et son coût ; son clic choisit simultanément la recette et la variante. Le sélecteur préalable de matériau est supprimé. (l. 98)

**2026-10-06**, [SPEC-MARCHE-ORACLE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-ORACLE.md)

- Tristan autorise la plomberie et un prototype d’interface ; il conserve la réflexion sur présentation et UX. (l. 5)

**2026-10-07**, [SPEC-COFFRE-JOURNAL-ORACLE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COFFRE-JOURNAL-ORACLE.md)

- **Présentation révisée à la demande de Tristan le 7 octobre 2026** : overlay centré, texte agrandi et bouton **Masquer**. Aucun délai de fermeture automatique ; le message reste visible sur la page jusqu'à son masquage. (l. 54)

**2026-10-07**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Inspection du monde avant ouverture, avec fumée désactivable. (l. 44)
- Six tirettes : pourcentage d’eau en aire au sol, amplitude du relief, relief moyen, largeur des canaux maritimes, densité d’arbres, influence de l’éclairement sur cette densité. (l. 45)
- Panneau avec seed reproductible, génération déclenchée explicitement, valeurs demandées et obtenues, monde retenu sauvegardé avant ouverture ; cette proposition a reçu « c’est parfait ». (l. 46)
- Ne pas dépendre du panneau DEV ni de l’acquisition scientifique d’un joueur. Ne pas créditer accomplissement, coffre, observation du Chat ou autre progression depuis le preview. **°** (l. 203)

**2026-10-08**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Après audit web, priorité validée à la fiabilité de l'inspection et des indicateurs. (l. 267)

**2026-10-10**, [CADRAGE-CARTE-ATLAS-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/CADRAGE-CARTE-ATLAS-RC1.md)

- Deux textes indépendants, dynamiques et éditables, fournis par la configuration de présentation. (l. 13)
- Le titre et le slogan sont rendus par l'interface, séparément du fond cartographique. Aucune inscription définitive dans l'image utilisée comme fond, dans les tuiles ou dans le décor. (l. 14)
- Modifier l'un de ces textes ne demande ni génération d'image ni reconstruction du terrain. (l. 15)
- `ARBESTRA` et `Choisissez où commencer votre cité` sont les valeurs illustrées par le concept, pas des chaînes figées dans le moteur de carte. (l. 16)
- Conserver une typographie d'atlas et une mise en page adaptée aux différentes longueurs de texte et aux petits écrans. Les textes restent sélectionnables et accessibles. (l. 17)

**2026-10-10**, [IMPLEMENTATION-INSTALLATION-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/IMPLEMENTATION-INSTALLATION-RC1.md)

- La scène de pose séparée a été retirée après le rappel de Tristan. (l. 90)
- R tourne une fois par pression ; clic gauche pose ; clic droit / Échap sélectionne le placement manuel, HDV en premier. **°** (l. 92)

**2026-10-10**, [SPEC-CARTE-SPAWN-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CARTE-SPAWN-RC1.md)

- Présenter une carte du monde à plat avec villages, relief, eau, arbres et roches. (l. 23)
- Au survol d'un village : nom du joueur et population, sans cartouche ni toast. (l. 24)
- Afficher sous le curseur ce disque en surbrillance discrète, au-dessus du terrain, avec les arêtes de grille incompatibles en rouge ; changer le curseur lorsque l'emplacement est admissible. (l. 26)
- Le premier clic sur la carte ouvre un panneau de zone avec bouton « Choisir cet emplacement ». L'ensoleillement prend la forme d'une courbe de luminosité sur 24 h, avec un soleil dessiné sur le premier sommet et une lune sur le premier creux. Humidité, température, vent et précipitations portent « En attente d'instrumentation ». Toutes ces informations sont descriptives et ne bloquent pas le choix d'emplacement. (l. 27)
- Après choix, cible du parcours complet : vue Village vide et starter-kit transparent, manipulé comme un méta-bâtiment. Clic gauche pose l'ensemble ; clic droit passe en pose manuelle ; R tourne l'ensemble de 90° par pression. Échap passe également en manuel, selon la demande initiale. (l. 28)
- Afficher « Zone pauvre en ressources » s'il manque du bois exploitable à moins de 15 cases de trajet depuis l'hôtel de ville candidat **ou** de la pierre naturelle exploitable à 40 cases maximum de trajet. Évaluer avant ajout de la dotation. Cet avertissement ne bloque ni le choix ni le spawn à lui seul. (l. 38)
- Ces informations sont descriptives : aucun seuil de luminosité, humidité, température, vent ou précipitations ne participe à l'admissibilité. Ne pas afficher l'indice procédural d'humidité comme une mesure instrumentée ; les quatre rubriques en attente ne reçoivent ni valeur estimée ni unité physique fictive. **°** (l. 114)
- Avant HDV, seuls **Village initial** et **Hôtel de ville** sont disponibles dans Construire. **°** (l. 164)

**2026-10-10**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- En mode Exploitation, clic gauche maintenu + balayage désigne les ressources. Le simple survol et les mouvements de caméra ne sélectionnent rien. Le relâchement transmet le geste sans formulaire ni confirmation d'effectif. (l. 80)
- Après validation, un bref « +quantité » flotte au-dessus de la ressource : vert pour les Jardins, marron clair pour le bois, gris clair pour la pierre, contour noir de 1 px. Cette quantité désigne l'objectif confié à la récolte, jamais un crédit immédiat. Les stocks augmentent au retour des habitants. (l. 83)
- Le HUD Exploitation reprend le showroom de Constructions. Deux catégories : **Exploiter** (Jardins, Bois brut figuré par un bosquet, Pierre brute figurée par un gisement) et **Artisanat** (Scierie, Tailleur de pierre, modèles factory existants). « Tout » et les rappels textuels de gestes disparaissent. Un accès aux chantiers reste disponible. Les catégories de Constructions restent inchangées. (l. 85)

**2026-10-16**, [SPEC-STREAMING-TERRAIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-STREAMING-TERRAIN.md)

- L'illustration fournie par Tristan (`public/arbestra-loading.png`, copie inchangée du PNG 1920 × 1080) couvre le chargement dès le HTML initial. (l. 7)
- Le shell du jeu reste invisible, `inert` et caché aux technologies d'assistance jusqu'à la préparation des tuiles **de la vue initiale**, des éléments naturels demandés, des bâtiments principaux, des routes et d'une première image Babylon prête. **°** (l. 9)
- Une erreur ne révèle jamais une scène partielle. Le chargement propose retour aux mondes et reprise en cas d'erreur. **°** (l. 9)
- Une fois le village révélé, les déplacements reprennent le streaming et son indicateur discret, sans nouvel écran plein cadre. Le monde entier et les variantes LOD optionnelles ne sont pas une condition de révélation. **°** (l. 9)

**2026-10-17**, [IMPLEMENTATION-NOC-OBSERVATION-VILLAGE-2026-10-17](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/IMPLEMENTATION-NOC-OBSERVATION-VILLAGE-2026-10-17.md)

- Demande explicite de Tristan : ouvrir la scène « joueur » avec un jeton dans le lien. (l. 64)

**2026-10-17**, [SPEC-MARCHE-JOUEURS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-JOUEURS.md)

- Le joueur entre au marché pour chercher une ressource. Le marché propose trois onglets : **Consulter les offres**, **Publier une offre**, **Mes offres**. (l. 8)
- Le parcours de publication est orienté besoin, avec une ressource recherchée contre une ressource offerte. Pas de paiement composé de plusieurs ressources dans cette première version. (l. 14)
- Choisir la ressource recherchée parmi les représentations factory : bois brut, bois d’œuvre, pierre brute, pierre taillée et carottes. La sélection est la seule action de cet écran ; toucher une ressource avance. **°** (l. 16)
- Afficher le récapitulatif avec le paramètre **Temps de trajet maximum** et les boutons **Retour** et **Valider**. Valider publie l’annonce ; ce n’est pas une recherche suivie d’une sélection automatique d’offre. (l. 19)
- Les quantités utilisent de grands boutons tactiles aux paliers **50, 100, 250, 500, 1 000, 2 500, 5 000 et 10 000**. La sélection apparaît en grand avec le visuel factory et une courte animation. Les boutons **− / +** parcourent les mêmes paliers. Pour la contrepartie offerte, les paliers dépassant le stock disponible sont désactivés et **Tout mon stock** sélectionne le montant exact disponible. Ce choix peut donc être hors des paliers. Aucun clavier nécessaire. Le temps de trajet utilise une tirette crantée ; ses valeurs restent à fixer. Ces contrôles tactiles ont été explicitement acceptés par Tristan. (l. 21)
- Les offres permanentes de l’Oracle apparaissent dans la consultation, avec des quantités variées : 50, 100, 250, 1 000, 2 500, 5 000, etc. (l. 39)

**2026-10-17**, [SPEC-NOC-OBSERVATION-VILLAGE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-NOC-OBSERVATION-VILLAGE.md)

- **Validé par la demande :** entrée depuis l’administration, lien vers le village ciblé, observation du village, de la caméra et des actions en direct. Les invariants existants restent applicables : permissions serveur, séparation des sessions, monolithe, préservation des mondes. (l. 11)
- **Correction utilisateur du 17 octobre :** « Observer » ouvre la scène du client joueur via un lien d’autorisation. Ce choix remplace la première proposition de renderer hébergé dans le NOC. Le client monde réutilise `VillageScene`, le HUD, le chargement et les assets du jeu, avec un transport d’observation strictement en lecture seule. (l. 13)
- Le joueur voit « Assistance : observation administrative active » tant qu’au moins un bail valide vise ce village. Aucun enregistrement antérieur de caméra n’est récupéré. Cette information n’ajoute pas de confirmation bloquante dans le parcours joueur ; ce choix fait partie du périmètre autorisé à l’implémentation. **°** (l. 55)

**2026-10-18**, [SPEC-ECONOMIE-MATIERES-TRANSFORMATION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ECONOMIE-MATIERES-TRANSFORMATION.md)

- **Interface validée et implémentée :** fiche commune Scierie/Tailleur avec grande représentation factory de la matière produite, durées tactiles 1 h / 3 h / 12 h, boutons 1/2/3 habitants selon les postes du bâtiment, quantité raffinée et besoin brut recalculés à chaque sélection. À durée choisie constante, l’effectif détermine le nombre de lots. (l. 11)
- **Disposition affinée par Tristan :** image de la ressource, puis trois durées côte à côte, puis trois effectifs côte à côte, y compris sur mobile. Aucun cadre autour des groupes de choix ; les boutons conservent leur sélection visible. Quantité produite, durée et besoin brut apparaissent ensuite dans un récapitulatif sans encadré. (l. 13)
- **Allègement et attente validés par Tristan :** supprimer la ligne technique « Par lot… Débit au démarrage… » et la vérification périodique des moyens dans la fiche. Valider sans matière première crée une commande en attente, sans débit ni affectation, avec reprise explicite conservée après réapprovisionnement. Les icônes « Inactif » et « Rupture de stocks » au-dessus des artisans sont prévues pour plus tard, hors de cette tranche. (l. 15)

**2026-10-18**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- Le clic ou toucher sur l’hôtel de ville ouvre sa fiche et le marché, sur la scierie ou le tailleur de pierre ouvre la fabrication, et sur l’université ouvre directement l’arbre des connaissances. Le joueur reste en Vue libre ; les commandes de ces panneaux conservent les validations serveur existantes. Les déplacements de caméra ne déclenchent pas l’ouverture d’un panneau. Cette décision remplace l’interdiction historique d’inspection métier en Exploration ci-dessous pour ces quatre bâtiments. **°** (l. 72)

**2026-10-18**, [SPEC-MARCHE-JOUEURS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-JOUEURS.md)

- Tirette : 30 s, 1, 2, 5, 10, 20, 30 et 60 minutes, valeur initiale dix minutes, borne aller simple. Quantités Oracle : mêmes paliers que la saisie tactile. **°** (l. 62)

**2026-10-19**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- Les variations de stock confirmées s’affichent au-dessus du compteur concerné : `+652` au retour d’une coupe, `−25` bois d’œuvre et `−10` pierres taillées pour une maison en pierre. Même échappement ascendant que les retours de récolte, couleur propre à chaque ressource, contour noir, puis disparition après 2,4 secondes. Les cinq ressources du HUD sont couvertes, gains et dépenses compris : récoltes, fabrication, construction, échanges, réservations ou remboursements dès leur apparition dans le stock autoritaire. **°** (l. 54)
- Supprimer les messages génériques « Récolte livrée » et « +quantité bois/pierre livrés ». Conserver les notifications métier distinctes et les messages de l’Oracle. **°** (l. 58)

**2026-10-20**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- **Présentation Exploitation validée :** une représentation illustrée d’un chantier d’arbres, puis quatre boutons en deux lignes et deux colonnes. Première colonne **Chantiers**, boutons + et −, pas d’un chantier ; deuxième colonne **Habitants**, boutons + et −, pas de **cinq habitants par appui**. Les deux compteurs décrivent l’ensemble de la coupe, pas une fiche par équipe. Illustrations et lecture immédiate privilégiées ; aucun long formulaire métier. La répartition de l’effectif entre chantiers relève de l’organisation du village. (l. 8)
- **Même présentation pour l’extraction de roche**, demandée par Tristan après validation du format : illustration dédiée de carriers au travail, colonnes Chantiers/Habitants et quatre boutons avec les mêmes pas. Les réglages portent sur les chantiers et l’effectif total de cette ressource. Les illustrations de coupe et de roche partagent un style cohérent. (l. 9)
- Simplifier la vue Population à trois KPI : **Au repos, Disponibles, Actifs**, présentés par des miniatures de groupes d’habitants et leurs effectifs. Les cohortes techniques, leurs identifiants, leurs découpages et leurs curseurs ne constituent pas une intention à exposer au joueur. (l. 10)
- **Finition Population demandée le 20 octobre :** quatre entrées de même taille, Au repos, Disponibles, Actifs et Carottes. Retirer le titre Population, le bouton Connaissances et le rappel permanent des quantités par geste. Le haut de la carte reste au moins dix pixels sous celui du sélecteur de mode. Pendant le glisser-déposer, une botte de carottes suit le curseur jusqu’au relâchement ; un léger halo souligne la miniature de la cible valide survolée. (l. 15)

**2026-10-28**, [ETUDE-BOIS-MODELE-SERVEUR-2026-10-28](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/ETUDE-BOIS-MODELE-SERVEUR-2026-10-28.md)

- Problème principal vu en jeu : **le groupement des arbres**. Un clic sur un arbre en fait récolter 2, 3 ou 4, et le joueur ne choisit pas lesquels (**décidé**, constat de Tristan). (l. 13)

## Décidé, pas livré

**2026-09-06**, [DESIGN-SOL-2026-09-06-REVEIL-COHORTES-POUR-ASTRA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/DESIGN-SOL-2026-09-06-REVEIL-COHORTES-POUR-ASTRA.md)

- Le joueur doit pouvoir savoir quand les cohortes se réveillent. **°** (l. 69)

## État à vérifier

**2026-10-01**, [SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT.md)

- Pour le titre d'un village, la référence proposée est sa cellule d'ancrage canonique, afin qu'un petit déplacement du cadrage ne change pas son libellé. **°** (l. 56)

**2026-10-02**, [SPEC-CHANTIERS-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)

- **Validé** : rectangle par glissement, puis clics pour ajouter ou retirer des bosquets avant confirmation. La peinture libre est hors de cette première tranche. (l. 77)

**2026-10-06**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- **Prototype Marché du 6 octobre :** clic ordinaire sur l’hôtel de ville en Exploitation ouvre sa fiche et le marché. Au niveau 1, bouton d’amélioration avec coût 500 bois d’œuvre + 120 pierres taillées ; au niveau 2 achevé, choix des ressources et de la quantité, devis Oracle serveur, confirmation et suivi des livraisons. Les cinq ressources sont issues du catalogue négociable. Solde des Anneaux affiché à zéro, usages monétaires futurs. Formulaire provisoire explicitement demandé ; présentation et UX finales restent à Tristan. (l. 96)

**2026-10-16**, [SPEC-STREAMING-TERRAIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-STREAMING-TERRAIN.md)

- Pas de pourcentage ni d'étapes serveur simulées : le GET village ne fournit pas de progression interne. **°** (l. 7)

## Remplacées depuis

**2026-10-02**, [SPEC-CHANTIERS-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)

- **Dernier tour validé** : sélection rectangulaire puis ajustements au clic ; reprise selon l'état actuel des cibles restantes ; sélection limitée aux bosquets accessibles dans la portée de 8 cases, exclusions expliquées ; réservations adverses mises en attente ; défrichage direct des cibles déjà sous le seuil. (l. 63) *Remplacée par : Chantiers et mode Exploitation ; docs/SPEC-BOIS-ARBRE-UNITE.md pour le bois (portée 16, seuil supprimé)*

**2026-10-04**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- Dernier ajustement validé : Bâtiments/Infrastructure deviennent deux icônes verticales exclusives (maison factory niveau 1 ; carrefour avec brasero). Le bloc ne contient que ces icônes ; devis et erreurs restent visibles dans une fiche séparée. Changer de domaine annule l'outil courant ; les outils Infrastructure restent à venir. (l. 106) *Remplacée par : outils Infrastructure livrés (SPEC-INFRASTRUCTURE-CASES-ET-PLACES)*
- \| Maximum automatique contextuel \| Auto est le défaut ; mémoriser cette stratégie, jamais le nombre calculé pour une ancienne sélection. \| (l. 135) *Remplacée par : récolte par intention du 10 octobre (lignes 76-88)*
- \| Exception de défrichage \| L'irréversibilité justifie une confirmation compacte dans la palette, sans modale. \| (l. 137) *Remplacée par : récolte par intention du 10 octobre (lignes 76-88)*

**2026-10-04**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- Le modèle d'interaction précédent « clic droit annule la création d'un équipement déjà posé » est remplacé par cet arbitrage. L'annulation des portions de route reste distincte **°** (l. 110) *Remplacée par : SPEC-INFRASTRUCTURE-CASES-ET-PLACES (cases de route, 30 octobre)*

**2026-10-11**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- **Palette Voirie du 11 octobre, demandée par Tristan :** la carte permanente « Largeur utile », son slider et « Retirer une voie » disparaissent. « Pas de route » utilise la suppression existante. Petite Pierre (stone-1) et Grands Pavés (stone-2) proposent chacun quatre variantes : largeur 4 ou 6 subdivisions, avec ou sans trottoirs. Terre propose Terre battue ou Gravats, gratuits, largeur 4 sans trottoirs ; les gravats sont gris clair sur la géométrie légèrement relevée de la terre. (l. 24) *Remplacée par : SPEC-INFRASTRUCTURE-CASES-ET-PLACES (cases de route, 30 octobre)*

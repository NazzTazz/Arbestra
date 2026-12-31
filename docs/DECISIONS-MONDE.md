# Décisions : Monde, terrain et arrivée

Décisions recopiées mot pour mot depuis les specs livrées, avant leur retrait de `main` le 29 décembre 2026. Elles disent **pourquoi** ; le code et [`architecture/`](architecture/README.md) disent **comment c'est** aujourd'hui, et le [changelog](CHANGELOG-ALPHA.md) quand c'est arrivé.

- **°** : le document n'attribue pas explicitement la décision à Tristan.
- Les dates sont celles des documents. En cas de désaccord, la décision la plus récente l’emporte.
- Le classement (en vigueur, à vérifier, remplacée) vient d’une relecture du 29 décembre 2026 ; chaque règle n’a pas été vérifiée dans le code.

## En vigueur

**2026-09-05**, [SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS.md)

- L'intention déjà exprimée de travailler de l'extérieur vers l'intérieur ne doit pas être oubliée. **°** (l. 99)
- **Validé :** I/R/S/disponible publics pour une feature adressée dans le monde, sans identité des exploitants adverses. (l. 276)

**2026-09-05**, [Sol-Brief-exploit](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/architecture/Sol-Brief-exploit.md)

- Un bosquet représenté par douze arbres ne doit pas devenir douze stocks PostgreSQL simplement parce que Babylon dessine douze arbres. **°** (l. 175)

**2026-10-01**, [SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT.md)

- Tristan précise la géométrie : le plan du soleil contient l'axe de révolution ; les deux sections du tore sont encerclées par les deux boucles du huit, avec passage au-dessus et en dessous, à vitesse linéaire constante. (l. 5)
- Il demande ensuite de désynchroniser les deux mouvements, afin que chaque point du grand équateur soit éclairé au moins une fois sur leur cycle combiné. Ce critère remplace le critère de calibration d'un seul jour extérieur par rotation. (l. 5)
- Arbestra est physiquement un tore habitable. Dans le lore réel, il s'agit d'un donut appartenant à l'Oracle, tombé au sol puis poussé sous un meuble par son chat. La vie s'est développée sur sa surface. Les habitants ignorent généralement cette origine et ont construit leurs mythologies autour de l'Oracle, du monde annulaire et d'une entité assimilable au Chat. (l. 9)
- Le gameplay local reste sérieux et le monde crédible depuis sa surface. (l. 11)
- Le tore tourne autour de son axe de révolution. Un soleil local suit une trajectoire de type lemniscate autour du centre du tore. Rotation, mouvement solaire et auto-occultation produisent des régimes lumineux différents selon la position. L'intention initiale d'environ un/deux cycles lumineux extérieur/intérieur par rotation est affinée par la demande courante : **désynchroniser les mouvements pour éclairer chaque point du grand équateur au moins une fois par cycle combiné**. Les comptes intérieurs et intermédiaires restent mesurés, sans imposer silencieusement le ratio initial. Seconds jours courts, doubles crépuscules et occultations partielles sont compatibles avec cette intention. (l. 17)
- La cohérence requise est géométrique et déterministe dans les règles d'Arbestra. Aucun réalisme orbital terrestre n'est requis. Ne pas rouvrir ces axiomes sauf contradiction technique réellement bloquante. (l. 19)
- Si un huit strict ne donne pas les régimes voulus, conserver l'intention et rechercher le plus petit ajustement de courbe nécessaire. (l. 19)
- Cette complétion persistante est la seule extension narrative autorisée ici ; elle ne change pas les ressources ou les cycles lumineux. (l. 21)
- **Validé par Tristan, implémenté dans le worktree pour recette :** une trajectoire solaire complète (les deux lobes du huit) dure **12 heures réelles en production**. Le temps affiché est le temps réellement écoulé depuis le début de cette trajectoire, et non l'heure civile du joueur, le temps de connexion ou une horloge fictive de 24 heures compressée en 12 heures. Ces durées sont également actives par défaut en développement ; le debug permet une accélération temporaire, remise au temps normal à sa fermeture. (l. 35)
- **Précision ultérieure validée : périodes distinctes**, issues d'une époque commune. Réglage accéléré du prototype : tore 120 s, huit solaire 180 s ; cycle combiné 360 s, soit trois rotations et deux huit. La production adopte les durées 8 h / 12 h / 24 h ci-dessus. (l. 66)
- Tristan précise ensuite que la **vitesse linéaire doit être constante sur toute la trajectoire**. (l. 115)
- Aucun décentrage, torsion hors du plan, relèvement des lobes ou variation de vitesse linéaire n'est permis pour résoudre le critère d'éclairage. **°** (l. 124)
- La trajectoire, les phases, la fonction `illumination()`, les comptes de levers et le temps serveur continuent ; aucune éclipse astronomique ou conséquence économique n'est introduite. **°** (l. 134)

**2026-10-01**, [SPEC-STREAMING-TERRAIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-STREAMING-TERRAIN.md)

- **Autorisé par Tristan le 1er octobre :** navigation libre du terrain avec les éléments naturels déjà visibles dans le snapshot, sans nouveau mécanisme de découverte. (l. 63)

**2026-10-07**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Bateaux, ports, transport, commerce, érosion dynamique, simulation de fluides et effets météo sur l’économie restent hors implémentation alpha initiale. La géographie doit permettre leur intégration future sans leur inventer dès maintenant des règles métier. **°** (l. 33)
- Plusieurs plateaux à différentes hauteurs, avec fonds négatifs submergés, vallées, rivières et canaux susceptibles de relier des régions du tore. (l. 40)
- Répartition des arbres cohérente avec l’éclairement et la météo. (l. 42)

**2026-10-08**, [GEOGRAPHIE-MONDE-2026-10-08](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/GEOGRAPHIE-MONDE-2026-10-08.md)

- Tranche exploratoire autorisée après accord sur deux océans reliés et rappel de l'accès terrestre à la colonisation. (l. 3)
- Tranche autorisée par « allons y » après la demande de consommer `cosmology.ts` et de corriger également les berges. (l. 46)
- Ce choix donne le roulement demandé ; ce n'est pas une loi de gravitation déduite des masses. **°** (l. 50)
- Décision de Tristan : la valeur de relief représente une borne positive **et** une borne négative. (l. 136)
- Les nouveaux candidats utilisent **r7**. Les artefacts r6 restent inchangés et régénérables avec leur ancienne recette. (l. 150)
- Tristan rejette la répartition r6, trop uniforme et encore liée aux cellules. (l. 210)
- Points spécifiques Arbestra : positions continues indépendantes des cellules ; éclairement moyen, humidité et relief ; clairières et lisières irrégulières ; distances et densités tenant compte de l’aire réelle du tore, pour éviter de surcharger sa face intérieure. **°** (l. 218)

**2026-10-08**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Décision r11 : **deux bassins océaniques reliés et une terre principale permettant la colonisation à pied**. Première tranche dans les candidats fermés : deux lobes sur une même boucle maritime non séparante, deux resserrements, plateaux et inspection conjointe mer/terre. Les bassins intérieur/extérieur ne sont pas deux ceintures complètes autour du tore : cette disposition couperait les continuités terrestres avec des détroits transversaux. Les sites proposés sont exclusivement dans la même composante sèche à marée haute. **°** (l. 6)
- Les autres terres restent hors sites proposés ; aucune autorisation de déplacement ou de spawn n'est ajoutée. **°** (l. 6)
- Tristan demande cet aperçu avant tout spawn : relief/eau en volumes réels, arbres orientés sur le tore et inspection locale du même descripteur. (l. 11)
- Complément forêt r7 : dispersion de graines et compétition adoptées. Positions continues persistées, habitat boisé distinct du nombre d'arbres, métrique torique et deux lots partagés. **°** (l. 24)
- Décision r8 : relief **±16 unités par défaut** (−16 à +16, une unité = ¼ de case), et non 16 unités d'écart total. Minimum de réglage opérateur ±8. Moyenne ajustée par la distribution, sans réduire silencieusement les deux bornes. **°** (l. 26)
- Demande validée : distinguer substrat rocheux, affleurements continus, blocs détachés et éboulis ; exposition préférentielle sur pente forte, crête, rupture de pente et sol mince. (l. 263)

**2026-10-09**, [TERRAIN-TEMOIN-T1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/TERRAIN-TEMOIN-T1.md)

- Le 9 octobre 2026, Tristan valide la version actuelle comme **candidate pour la sortie du week-end**. (l. 5)
- Une unité de hauteur vaut ¼ de case. Le reste du sol est exactement plat à +1 unité avant les seules formes locales. **°** (l. 30)
- Demande : conserver +12, approfondir vers −6 avec des rides étroites. (l. 52)
- Tristan confirme le massif intérieur au grand coude E3/F3, autorise son extension avec replats à +12 et demande des montées plus abruptes. (l. 82)
- Tristan demande un accès en pente au plateau, depuis F3/F4 vers son coude intérieur. (l. 94)
- Tristan demande ensuite une mer étendue sur H3/A3/B3/C3 et H2/A2/B2/C2 jusqu'à A1. (l. 111)
- Les sommets de C2 restent émergents, conformément à son arbitrage. (l. 111)
- Demande : afficher le découpage serveur sans coordonnées sur le tore et préparer une alpha 512×256. (l. 142)
- Correction demandée par Tristan : la règle précédente « toute plaine à moins de 24 cases » surpeuplait le monde de massifs posés. (l. 165)
- La variante 512 utilise désormais `terrain-study-chunk-stone.ts` : géologie affleurante d'abord, compléments seulement pour les accès manquants des chunks terrestres habitables. Les chunks entièrement maritimes n'ont pas de complément. **°** (l. 165)
- Tristan confirme explicitement la couverture des seules terres habitables, avec pierre dans le chunk (éventuellement partagée), sans compter une autre rive ou une falaise comme un accès. (l. 174)

**2026-10-10**, [IMPLEMENTATION-INSTALLATION-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/IMPLEMENTATION-INSTALLATION-RC1.md)

- Décision produit du 10 octobre : RC1 512 × 256 retenu pour le parcours alpha, ouverture visée le 11 au soir sous validation explicite. (l. 25)

**2026-10-10**, [SPEC-CARTE-SPAWN-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CARTE-SPAWN-RC1.md)

- Conserver la géographie alpha 512 × 256 RC1. (l. 22)

**2026-10-16**, [SPEC-OUVERTURE-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-OUVERTURE-RC1.md)

- Tristan autorise un monde ouvert en alpha et un en staging, utilisant la géométrie RC1 approuvée, avec inscription et installation des nouveaux joueurs. Les comptes et données restent indépendants. (l. 5)
- Aucun village local n'est importé. (l. 5)
- Le garde d'ouverture générale v3 reste inchangé. Aucune génération d'un nouveau relief, modification du kit de départ ou recherche automatique d'un emplacement n'est ajoutée. **°** (l. 11)

**2026-10-18**, [SPEC-EXTENSION-VILLAGE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-EXTENSION-VILLAGE.md)

- Le rectangle initial de 64 × 64 cases devient un minimum de présentation, sans plafond d’extension. (l. 7)
- La connaissance locale s’étend à 16 cases des emprises terminées appartenant au joueur dans le monde, en plus de la zone initiale et des lieux reconnus. (l. 9)

**2026-10-18**, [SPEC-MARCHE-JOUEURS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-JOUEURS.md)

- Trajet d’hôtel de ville à hôtel de ville, à **1 case par seconde**. (l. 27)

**2026-10-18**, [SPEC-TERRAIN-SOMMETS-PARTAGES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRAIN-SOMMETS-PARTAGES.md)

- Un coin déplacé modifie les surfaces de toutes les cases qui le partagent. Le sol visible, le placement, le nivellement, les accès et la hauteur des habitants utilisent la même surface triangulée. Les limites de chunks et la couture du tore ne créent aucune marche artificielle. **°** (l. 7)

**2026-10-19**, [SPEC-TERRAIN-SOMMETS-PARTAGES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRAIN-SOMMETS-PARTAGES.md)

- Le niveau d’eau reste inchangé. Vérifier les intersections avec l’eau sur les triangles affectés, pas uniquement au centre des cases. Conserver les refus actuels de nivellement en eau et de relief qui ferait entrer l’eau. Les règles de pente et les coûts de déplacement existants s’appliquent à la nouvelle surface commune. **°** (l. 43)

**2026-10-28**, [ETUDE-BOIS-MODELE-SERVEUR-2026-10-28](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/ETUDE-BOIS-MODELE-SERVEUR-2026-10-28.md)

- **Seuls les troncs bloquent le passage.** Le seuil de 10 % ne change pas la navigation (**décidé**). Le code est d'accord : en RC1, le planificateur ignore le blocage de case des bosquets (`travel-paths.ts:375` et `:541`, avec `woodedCells`) et n'utilise que les troncs (géométrie fine, `removedIndices`). (l. 11)

## Décidé, pas livré

**2026-10-02**, [SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)

- Les futures voies inter-villages pourront nécessiter la coupe/défrichage : intention validée pour préserver cette possibilité, pas un système de routes inter-villages à implémenter ici. Stock, missions et concurrence ont été acceptés séparément ; portée de 8 cases encore proposée. La future passe métier globale ne demande aucun moteur générique de missions dans cette tranche. (l. 112)
- Tristan rappelle que la météo et l'ensoleillement devront à terme agir sur les gisements renouvelables et leur repousse. (l. 132)

**2026-10-07**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Marées d’amplitude **modérée** ; influence de la masse/position du soleil sur les courants comme direction de jeu. (l. 41)
- Cascades intégrées à la cible, notamment aux chutes de **1 ou 2 unités** entre tronçons d’eau. (l. 47)
- Dénivelé total maximal de **1 unité par escalier naturel**, réparti en petites marches dans l’emprise maximale de 2 × 5 cases. Pour franchir davantage, plusieurs escaliers séparés par de vrais paliers plats sont nécessaires. (l. 51)

**2026-10-08**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Décision de cette passe : marée exploratoire bornée à ±0,25 unité, cascades permanentes de 1/2 unités, rejet des tracés nécessitant plus. **°** (l. 15)
- La règle exploratoire validée le 8 octobre utilise la phase et la position solaire pour moduler niveaux marins et courants de chenaux. Son amplitude demeure modérée ; ±0,25 est validé pour cette première recette visuelle. Une tirette de masse solaire, une simulation gravitationnelle et un débit réaliste ne sont pas demandés. (l. 187)

## État à vérifier

**2026-09-05**, [Notes](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/architecture/Notes.md)

- occupation mondiale clairsemée et atomique ; **°** (l. 3)
- suppression progressive des cellules libres persistées ; **°** (l. 4)
- rayon constructible de Chebyshev 5 depuis toute l’emprise terminée ; **°** (l. 5)
- terrain persistant par chunks 32×32 ; **°** (l. 6)
- génération déterministe, transactionnelle et versionnée ; **°** (l. 7)
- prairie, eau et terrain rocheux ; **°** (l. 8)
- 600 clairières protégées ; **°** (l. 9)
- cellules boisées et affleurements rocheux ; **°** (l. 10)
- distinction stricte entre features serveur et décor cosmétique ; **°** (l. 11)
- compatibilité avec le monde de développement existant. **°** (l. 12)

**2026-09-30**, [SPEC-STREAMING-TERRAIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-STREAMING-TERRAIN.md)

- Hors scope : génération à la volée, modification du terrain, niveaux de détail, vue planète, WebSocket, cache persistant, brouillard de guerre, colonisation, bâtiments des autres villages et extension du calcul des chemins. Aucun changement de vitesse, durée de travail, crédit économique ou constructibilité. **°** (l. 57)

**2026-10-02**, [SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)

- \| Travail simultané \| Validé : une mission active par village et par bosquet. Plusieurs villages peuvent travailler sur le même bosquet ; chaque mission réserve son lot dans la transaction serveur sous verrou du bosquet. Refuser une deuxième mission active du même village sur cette cible et tout lot dépassant le stock disponible non réservé. \| (l. 107)
- N'importe quel joueur peut défricher une case éligible ; ne pas réserver la commande au propriétaire de la case et ne pas imposer l'attente de toutes les missions actives comme condition produit. Le propriétaire de la case est le village dont l'hôtel de ville est le plus proche, dans le même monde et en respectant les coutures toriques. (l. 122) *Limitée le 29 décembre 2026 : la coupe reste ouverte à tous, le retrait définitif demande un bâtiment du village à 8 cases ou moins (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md)*

**2026-10-08**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Décision complémentaire de Tristan : ouvertures et lits de rivière de **5 à 8 cases réellement creusées**, avec des cascades de même largeur. La recette r4 fixe une largeur déterministe par rivière ; le front de chute couvre toutes les cases du lit. (l. 17)
- Décision du 8 octobre, audit géographique : **des reliefs adoucis peuvent créer de nouveaux passages ; les plateaux restent nécessaires pour implanter les joueurs**. **°** (l. 21)
- Continuité terrestre : plateaux plats reliés par des escaliers naturels localisés vers chaque zone terrestre jouable d’une même terre ; falaises et cascades localisées et contournables. Aucune liaison à pied obligatoire entre des îles séparées par la mer. Ce besoin ne valide ni ponts, ni nage, ni escalade. (l. 49)
- Conserver des plateaux pour implanter les joueurs ; les reliefs adoucis peuvent créer des passages praticables. Les escaliers naturels restent possibles, sans exclusivité. Pente maximale et largeur utile restent à arbitrer avant intégration. (l. 50)

## Remplacées depuis

**2026-09-05**, [SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS.md)

- **Validé :** portée8 depuis toute emprise terminée ; au moins un voisin cardinal sans pierre non épuisée ; protection des clairières non attribuées conservée. (l. 272) *Remplacée par : Portée 16 cases (10 octobre 2026, architecture/economy.md) ; le front de taille et les clairières restent*

**2026-10-01**, [SPEC-STREAMING-TERRAIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-STREAMING-TERRAIN.md)

- **Ouvert, distinct de cette tranche :** visibilité des bâtiments des autres joueurs. **°** (l. 65) *Remplacée par : vue régionale et implantations voisines (SPEC-VUES)*

**2026-10-02**, [SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)

- \| Accès \| Validé : portée torique de 8 cases depuis une emprise terminée ; mêmes protections de clairières que la pierre, sans sa règle de front de taille. Aucun niveau de scierie requis dans cette première tranche. \| (l. 106) *Remplacée par : Portée 16 cases (10 octobre)*
- Décision suivante de Tristan : les cases hors du périmètre historique de la grille-village restent non constructibles pour cette tranche. (l. 128) *Remplacée par : SPEC-EXTENSION-VILLAGE (18 octobre)*

**2026-10-07**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Plage initiale d’altitude **−8 à +8** ; **0 = niveau moyen de l’eau**, **+1 = plateau de base**. Pour cette première passe exploratoire, **1 unité verticale = 1/4 de la largeur d’une case** ; un escalier peut donc franchir au plus un quart de case en hauteur. (l. 39) *Remplacée par : r8 : bornes ±16 par défaut (l.26) ; l'unité = ¼ de case reste en vigueur*

**2026-10-08**, [GEOGRAPHIE-MONDE-2026-10-08](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/GEOGRAPHIE-MONDE-2026-10-08.md)

- Les `stoneSites` persistés dans l'artefact sont des **sites géologiques de prévisualisation**, sans stock économique attribué. **°** (l. 140) *Remplacée par : RC1 : 2 000 pierres par formation stoneSite (SPEC-CARTE-SPAWN-RC1 l.51)*

**2026-10-09**, [TERRAIN-TEMOIN-T1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/TERRAIN-TEMOIN-T1.md)

- Cette validation géographique ne vaut pas ouverture du monde ni qualification de la projection métier et des spawns. Aucun univers ouvert par cette passe. **°** (l. 7) *Remplacée par : ouverture RC1 du 16 octobre (SPEC-OUVERTURE-RC1)*
- Tristan demande un tore initialement plat, sans eau, avec une forêt cohérente, deux petites chaînes et des creux. (l. 9) *Remplacée par : variante avec mer occidentale et eau au niveau 0 (l.111, l.126)*
- Tristan valide deux bassins à −3, encore secs, avec modification de la chaîne B en F3. (l. 62) *Remplacée par : tracé révisé l.72 puis mer étendue l.111*
- Tristan valide cette version pour le monde alpha. Copie exacte distincte `t1-alpha.json`, manifeste avec SHA256 `3b718b97e644ad3024f43dfc1cecca95b95fb3c5f7cafe97203a21f6435d75af` et niveau d'eau visuel 0. Le générateur n'écrit pas cette copie. URL `/terrain-study?world=t1-alpha&water=1&view=map` ; entrée « Monde alpha validé ». Il s'agit d'une référence artistique sauvegardée, pas d'un univers persistant ouvert. (l. 133) *Remplacée par : agrandissement 512 × 256 (l.142) puis RC1 (l.5)*

**2026-10-16**, [SPEC-OUVERTURE-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-OUVERTURE-RC1.md)

- Noms retenus pour cette opération : **Arbestra Alpha**, slug `alpha-rc1` ; **Arbestra Bêta**, slug `beta-rc1`. (l. 5) *Remplacée par : slugs actuels `alpha` et `staging` (DEPLOIEMENT-VPS l.87)*

**2026-10-19**, [SPEC-CHANTIERS-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)

- \| Distribution en zone \| **Validé le 19 octobre 2026** : première cible la plus proche de l'HDV, puis progression depuis la dernière ressource exploitée. \| Distance géographique euclidienne torique, égalités par ordre initial puis UUID. Tester dans cet ordre et s'arrêter au premier chemin accessible ; ne plus comparer tous les temps de trajet. Une réservation de stock conserve la cible en attente. Une absence de chemin retire la cible de cette file ; une erreur technique ou une limite de recherche ne la retire pas. \| (l. 52) *Remplacée par : Cibles à vol d’oiseau sans « unreachable » (décision 27, worksites.ts:567) ; arbres désignés (docs/SPEC-BOIS-ARBRE-UNITE.md)*

**2026-10-28**, [ETUDE-BOIS-MODELE-SERVEUR-2026-10-28](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/ETUDE-BOIS-MODELE-SERVEUR-2026-10-28.md)

- La bascule autour de 10 % décide seulement **si l'on peut construire sur la case** et **si l'on peut la défricher**. Ces cas sont assez rares pour rester hors du cache des trajets (**décidé**). (l. 12) *Remplacée par : Seuil de 10 % supprimé (docs/SPEC-BOIS-ARBRE-UNITE.md)*
- Recommandation : **A pour l'instant.** La coupe est l'événement le plus fréquent du bois : la rendre gratuite pour la navigation protège les performances. B reste possible plus tard, avec un calcul incrémental du réseau. **°** (l. 101) *Remplacée par : Souches traversables (migration 069, docs/SPEC-BOIS-ARBRE-UNITE.md)*

**2026-11-01**, [ETUDE-COHERENCE-ECONOMIE-TRAJETS-RESPONSABILITES-2026-11-01](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/ETUDE-COHERENCE-ECONOMIE-TRAJETS-RESPONSABILITES-2026-11-01.md)

- Les lignes de désir **observées**, l'absence de garantie globale de connectivité et le caractère non autoritaire du client sont déjà cadrés. **°** (l. 140) *Remplacée par : DECISIONS-NAVIGATION 25-26 (sentiers abandonnés)*

# Décisions : Village et habitants

Décisions recopiées mot pour mot depuis les specs livrées, avant leur retrait de `main` le 29 décembre 2026. Elles disent **pourquoi** ; le code et [`architecture/`](architecture/README.md) disent **comment c'est** aujourd'hui, et le [changelog](CHANGELOG-ALPHA.md) quand c'est arrivé.

- **°** : le document n'attribue pas explicitement la décision à Tristan.
- Les dates sont celles des documents. En cas de désaccord, la décision la plus récente l’emporte.
- Le classement (en vigueur, à vérifier, remplacée) vient d’une relecture du 29 décembre 2026 ; chaque règle n’a pas été vérifiée dans le code.

## En vigueur

**2026-09-05**, [PO-CAFE-CLOPE-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/PO-CAFE-CLOPE-2026-09-05-habitants-et-recolte.md)

- Une carotte aide à tenir, mais ce n'est pas une autorisation de supprimer le sommeil : deux points alimentaires maximum, puis cinq heures de vrai repos continu pour remettre ce quota à zéro. (l. 25)
- Rien ne mangera automatiquement le stock sans qu'on ait décidé cette règle. **°** (l. 27)

**2026-09-05**, [SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS.md)

- Un représentant incarné visualise une fraction d'une cohorte ; il n'est pas la source autoritative de son état démographique ou économique. **°** (l. 32)

**2026-09-05**, [SPEC-TERRA-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRA-2026-09-05-habitants-et-recolte.md)

- Le village commence avec **15 habitants**, chacun à **10 d'énergie**. Ils sont représentés collectivement par des cohortes, pas par quinze identités serveur. (l. 17)
- L'Hôtel de ville terminé offre **30 couchages** ; chaque maison actuelle terminée en offre **5**. Les chantiers n'en offrent pas. Construire une maison ne crée personne. (l. 18)
- L'origine désigne le village de naissance/création dans la simulation ; elle est durable. Le village de rattachement actuel est une information distincte. Initialement, les deux sont le village de départ. (l. 20)
- L'énergie a onze niveaux, de **0 à 10**. Idle : −1 point toutes les **2 h 12** (10 → 0 en 22 h). Working : −1/h. Resting : +2/h. Fighting : −4/h, documenté seulement ; aucun combat à implémenter. (l. 21)
- Sans affectation, un habitant reposé est idle. À 0 il commence automatiquement à se reposer, jusqu'à 10. Il reprend ensuite son affectation si elle subsiste, sinon redevient idle. Le repos anticipé est autorisé ; son interface exacte est à fermer en section 12. (l. 22)
- Seuls les habitants capables de tenir la minute peuvent partir. La progression énergétique exacte est conservée entre deux niveaux affichés. Repas et repos sont des commandes collectives manuelles : pas d'alimentation automatique. (l. 28)

**2026-09-06**, [DESIGN-SOL-2026-09-06-REVEIL-COHORTES-POUR-ASTRA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/DESIGN-SOL-2026-09-06-REVEIL-COHORTES-POUR-ASTRA.md)

- Le manque de couchages ne doit pas être présenté comme la cause du sommeil avec les règles actuelles. **°** (l. 72)

**2026-09-07**, [DESIGN-SOL-2026-09-06-REVEIL-COHORTES-POUR-ASTRA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/DESIGN-SOL-2026-09-06-REVEIL-COHORTES-POUR-ASTRA.md)

- Arbitrage ultérieur du 7 septembre : un repos se termine dès que l'énergie exacte atteint 10 ; les cinq heures continues servent uniquement à restaurer le quota alimentaire. (l. 16)
- Un réveil manuel avant énergie 10 reste hors scope ; le réveil automatique dès 10 est désormais acté le 7 septembre, sans remise à zéro du quota alimentaire si le repos a duré moins de cinq heures. (l. 84)

**2026-09-07**, [PO-CAFE-CLOPE-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/PO-CAFE-CLOPE-2026-09-05-habitants-et-recolte.md)

- Arbitrage du 7 septembre : ils se réveillent dès qu'ils atteignent dix d'énergie ; ceux qui sont exactement pleins restent disponibles. Une sieste courte ne restaure pas le quota alimentaire : il faut cinq heures continues pour cela. Pas de repas automatiques pour cette première version. (l. 52)

**2026-09-07**, [SPEC-JARDINS-PARCELLES-FUSION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-JARDINS-PARCELLES-FUSION.md)

- Une parcelle est récoltable dès qu'elle contient au moins une carotte entière. Un symbole au-dessus d'une parcelle pleine signale la saturation ; il ne conditionne pas la récolte. (l. 24)
- Deux Jardins du même village contigus par un côté fusionnent automatiquement. Les diagonales seules ne fusionnent pas. Une construction ou extension ne relie les Jardins qu'à l'achèvement de ses parcelles ; les trajets déjà partis continuent normalement. (l. 27)
- Lors d'un agrandissement, le rectangle peut recouvrir des parcelles de Jardin existantes du même village. Elles sont conservées sans être refacturées ni reconstruites. Seules les nouvelles cases constituent le chantier. Les bâtiments d'un autre type, arbres, gisements et possessions étrangères restent des obstacles. (l. 28)
- L'aperçu distingue les parcelles existantes, les ajouts et les obstacles ; coût et surface à construire concernent seulement les ajouts. Exemple : passer d'une case à un rectangle de 3 × 2 ajoute cinq cases et coûte 250 bois avec le catalogue actuel. (l. 29)

**2026-09-07**, [SPEC-TERRA-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRA-2026-09-05-habitants-et-recolte.md)

- Arbitrage du 7 septembre : le repos volontaire se termine dès l'énergie exacte 10, sans durée minimale ; un habitant exactement plein n'est pas éligible. L'affichage arrondi à 10 peut masquer une petite fatigue, donc permettre une courte sieste. (l. 28)

**2026-10-01**, [SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT.md)

- Une cohorte simulée peut être représentée par quelques PNJ Babylon. Les personnages visibles ne deviennent pas automatiquement des individus persistants. (l. 70)

**2026-10-01**, [SPEC-STREAMING-TERRAIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-STREAMING-TERRAIN.md)

- Un terrain nouvellement chargé n'est pas implicitement constructible. **°** (l. 67)

**2026-10-02**, [SPEC-CHANTIERS-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)

- \| Relève et repos \| **Validé** : repos automatique pour une équipe relevée si son énergie ne suffit plus au prochain lot aller/travail/retour, remplacement disponible, retour possible après repos. \| Aucun repas automatique ajouté ; attente si personne n'est prêt. Aucun seuil supplémentaire de 2/10. \| (l. 50)
- \| Pause et arrêt \| **Validé** : finir les lots engagés et leurs retours ; aucun nouveau départ. Pause conserve le chantier, arrêt ferme les cibles restantes. \| Pas de perte/bonus de ressources, ni libération instantanée d'habitants encore en transport. \| (l. 53)
- \| Plusieurs chantiers du village \| **Validé** : un tour de départ par chantier, en alternance. \| Après les commandes manuelles (A3) ; alternance des départs, sans partage égal permanent des habitants ni rappel d'une équipe engagée. \| (l. 55)
- \| Commandes manuelles A3 \| **Validé** : solder le passé engagé, appliquer la commande, puis admettre les nouveaux départs automatiques à la même borne. \| Pause avant relance ; Jardin/repas/repos peuvent utiliser les personnes libérées, sans rappeler une équipe déjà partie ni garantir la priorité sur une transaction déjà passée. \| (l. 59)
- \| Modification d'effectif A4 \| **Validé** : appliquer le nouveau plafond aux prochains départs ; ne jamais retirer un membre d'un lot engagé. \| Une baisse peut afficher temporairement « 10 mobilisés, objectif 5 » jusqu'au retour. \| (l. 60)
- \| Pause et chevauchement A5 \| **Validé** : pause conserve l'affectation des cibles à ce chantier pour ce village ; arrêt la libère après les lots engagés. \| Aucun droit exclusif sur les autres villages. L'aperçu doit indiquer le chantier qui retient la cible et proposer d'y revenir. \| (l. 61)
- Le chantier conserve une liste finie d'identifiants de bosquets sélectionnés au lancement : pas d'extension automatique aux nouveaux bosquets ni d'entretien perpétuel d'une zone. **°** (l. 81)
- **Garde-fou de portée** : le repos automatique validé s'applique aux membres de l'équipe revenante relevés faute d'énergie. Un chantier n'envoie pas dormir tous les habitants libres qui seraient inéligibles à son trajet. (l. 95)

**2026-10-02**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- Les choix 1 × 2 et entrée sur grand côté sont validés. (l. 283)

**2026-10-02**, [SPEC-JARDINS-PARCELLES-FUSION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-JARDINS-PARCELLES-FUSION.md)

- Le transport prend une seconde par case sur le réseau de chemins existant, avec passage direct entre les parcelles sélectionnées qui partagent un côté, couture torique incluse. Aucun retour intermédiaire ni crédit anticipé. Un clic simple crée la même mission avec une seule parcelle ; un geste annulé ne lance rien. (l. 9)
- Si une cible est vide, inaccessible ou déjà engagée, la commande entière est refusée ; aucun départ partiel. **°** (l. 11)

**2026-10-02**, [SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)

- Le temps est central : allonger un trajet allonge uniquement le transport, jamais le travail sur place. Vitesse provisoire actuelle : une seconde par case ; chemins orthogonaux, détours possibles. (l. 19)
- Pierre et bois sont deux découvertes parallèles, sans obligation de terminer l'une pour essayer l'autre. (l. 22)

**2026-10-03**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- **Caserne validée : modèle et catalogue seulement.** Emprise 2 × 5, deux pavillons 2 × 1, cour 2 × 3, murets de trois assises. Préau descendant vers le muret, croix de Saint-André au fond et aux deux extrémités, quatre poteaux côté tireurs entre les trois cibles et huit côté muret. Cibles circulaires sur trépieds : deux pieds avant, un pied central arrière. Aucun coût, recrutement ni entraînement simulé ; catalogue non constructible et sans niveaux métier pour l'instant. (l. 129)

**2026-10-04**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- **Validé** : Infrastructure est le second domaine de Constructions. La barre prépare, le monde exécute. Livrer les voies éditables, leurs bordures, les braseros automatiques et manuels, les raccordements aux accès, leur incidence sur les déplacements, l'atelier Infrastructure, et la rotation R des placements de bâtiments et équipements. Réalisation immédiate après paiement et validation serveur, sans chantier ni travailleur mobilisé. **°** (l. 30)

**2026-10-06**, [SPEC-ECONOMIE-MATIERES-TRANSFORMATION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ECONOMIE-MATIERES-TRANSFORMATION.md)

- Maintenir une instance de tailleur par village et le seul niveau 1 ; supprimer la limite d’instances des scieries, y compris l’index unique historique. **°** (l. 111)

**2026-10-07**, [SPEC-ONBOARDING-JOUEUR](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ONBOARDING-JOUEUR.md)

- Le joueur s’inscrit dans le lobby, choisit un monde ouvert, nomme son personnage et son village, puis entre en vue Village. Recharger avant la création conserve le compte ; réessayer après une réponse perdue retrouve le village créé. Cette tranche permet le premier village par compte et monde. (l. 8)

**2026-10-07**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Génération d’un paysage naturel, puis clairière aménagée localement à l’arrivée d’un joueur, plutôt que clairières préaménagées et réservées. (l. 43)
- Trajets toujours secs, y compris aux plus hautes eaux : les berges découvertes seulement à marée basse restent hors trajet. Aucune mission ne dépend d’une fenêtre de marée. (l. 52)

**2026-10-10**, [CADRAGE-CARTE-ATLAS-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/CADRAGE-CARTE-ATLAS-RC1.md)

- Le dernier arbitrage conserve le choix libre du joueur avec un cercle de rayon 8, et remplace la piste des trois propositions. (l. 3)

**2026-10-10**, [IMPLEMENTATION-ATLAS-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/IMPLEMENTATION-ATLAS-RC1.md)

- Composition conçue et validée par Tristan, exportée en lecture seule depuis Départ : un HDV, deux maisons, deux jardins d’une case ; aucune voirie ni équipement ajouté. (l. 21)
- La géographie approuvée et les stocks initiaux restent inchangés. **°** (l. 21)

**2026-10-10**, [IMPLEMENTATION-INSTALLATION-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/IMPLEMENTATION-INSTALLATION-RC1.md)

- La consolidation couvre atlas, installation, construction et première exploitation bois/pierre. **°** (l. 25)
- **16 cases** validées par Tristan, distance de Chebyshev depuis les cellules terminées ; aucune exemption starter. (l. 46)
- Le parcours reste obligatoire et les gros gisements peuvent demander une extension du village. **°** (l. 46)

**2026-10-10**, [SPEC-CARTE-SPAWN-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CARTE-SPAWN-RC1.md)

- **Arbitrage du 10 octobre 2026 :** atlas stylisé, titre/slogan dynamiques et éditables, sélection libre par cercle de **8 cases**. La piste des trois propositions est remplacée par ce choix libre. Nettoyage limité aux emprises du starter-kit, bande **±2 niveaux**, arbres sous emprise retirés sans crédit de bois ; eau et rochers préservés. (l. 3)
- Les territoires tracés interdisent également l'installation. (l. 3)
- Les gros gisements éloignés peuvent demander de développer le village vers eux. Le rayon du disque de diagnostic reste 8 cases. (l. 8)
- Une zone libre exige une distance euclidienne torique strictement supérieure à 50 cases entre centres-villes. La position finale du centre-ville est recontrôlée à la pose. Le disque de rayon 8 cases est une zone de diagnostic : il peut contenir de l'eau, des roches et du relief incompatible hors des emprises choisies par le joueur. Les disques peuvent se chevaucher et ne réservent aucun territoire. (l. 25)
- « Choisir cet emplacement » ouvre la préparation ; retour libre à la carte avant pose. Aucune réservation pendant cette préparation. La pose du centre-ville crée le village et engage l'installation ; le mode manuel impose de poser le centre-ville en premier, puis conserve les éléments restant à poser après déconnexion. (l. 29)
- Le serveur recontrôle la disponibilité à la pose. Si un voisin s'est installé entre-temps, il refuse la pose sans consommer le kit et permet au joueur de déplacer son projet. (l. 31)
- L'altitude du terrain au point de pose du centre-ville est la référence commune du terrassement initial, et non celle du centre du disque de diagnostic. Elle est conservée pour la pose manuelle des autres éléments du kit. (l. 32)
- Les irrégularités de maximum ±2 niveaux autour de cette référence peuvent être terrassées gratuitement, uniquement dans les emprises des éléments effectivement posés. Un niveau vaut ¼ de case en hauteur. Aucun aplanissement de tout le disque. (l. 33)
- Cette bande ±2 suffit pour la qualification du relief des emprises : aucun seuil supplémentaire de pente ou de rupture locale n'est ajouté. La praticabilité des accès piétons est contrôlée séparément, sans assimiler une emprise terrassable à un passage franchissable. (l. 34)
- Accès piétons RC1 : seuil validé pendant l’implémentation, au maximum un niveau (¼ de case verticale) par case horizontale parcourue, contrôlé le long du passage sec. Ce seuil ne s’applique pas aux emprises terrassables et ne modifie pas la règle historique des autres mondes (altitude identique ou escalier explicite). (l. 35)
- Les arbres sous ces emprises sont retirés gratuitement lors de la pose, sans crédit de bois. Les arbres hors emprise sont conservés. (l. 36)
- Roches et eau interdisent la pose sur leurs surfaces ; le joueur ajuste le kit pour les éviter. Ni suppression des roches ni remblai de l'eau ne sont autorisés. (l. 37)
- Si tous les compléments requis ne peuvent pas être placés dans les limites prévues sur des emplacements sûrs et accessibles, signaler le manque de place pour la dotation et laisser déplacer le projet. Aucun village créé, aucun kit consommé, aucun arbre retiré et aucun terrain modifié. La pauvreté naturelle reste non bloquante ; l'impossibilité d'aménager la dotation impose d'ajuster l'implantation. (l. 42)
- En mode manuel, la référence pour placer les compléments est l'emprise du starter-kit complet dans son orientation au passage en manuel, ancrée sur la position finale de l'hôtel de ville. Elle sert à mesurer les marges et à éviter les compléments dans l'espace prévu pour les éléments restants ; elle ne réserve pas de terrain. (l. 43)
- Territoires, arbitrage validé le 10 octobre : un contour simple par village, contenant son HDV et intégralement compris dans le disque torique de rayon **30 cases** autour de celui-ci. Aucun chevauchement avec un autre territoire ; le contour inclut sa frontière. Seul le propriétaire peut le remplacer ou l'effacer. Ces tracés interdisent un nouvel HDV à l'intérieur, sans réserver ressources ni constructions. La distance historique **strictement supérieure à 50 cases** entre HDV reste conservée ; le territoire n'en réduit jamais la marge. La portée 30 est actuellement incluse dans cette exclusion de voisinage, mais les deux règles restent explicites et vérifiées séparément. (l. 47)
- **Le joueur trouve son emplacement et choisit l'orientation du kit.** Le diagnostic contrôle ce projet précis aux coordonnées et dans l'orientation demandées, selon la section 5 ; il ne recherche pas d'autre implantation dans le disque et ne déplace ni ne tourne le kit à sa place. (l. 92)
- Une réussite ouvre la préparation locale avec le kit transparent, sans créer le village ni garantir la disponibilité future. **°** (l. 122)
- La richesse naturelle n'est pas une condition d'installation. Le panneau avertit « Zone pauvre en ressources » selon le diagnostic local ; le joueur peut poursuivre. La pose effective de l'hôtel de ville déclenche une dotation spatiale limitée pour permettre de développer la cité vers les ressources naturelles **°** (l. 180)
- Ne pas réduire la dotation, étendre silencieusement les distances ou altérer le terrain pour la faire tenir. **°** (l. 198)

**2026-10-10**, [SPEC-ONBOARDING-JOUEUR](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ONBOARDING-JOUEUR.md)

- Tristan a reconstruit puis validé le modèle compact sur `start@arbestra.world` le 10 octobre 2026. La recette relative est exportée dans `apps/api/src/modules/onboarding/starter-village.ts` : mairie niveau 1 sur deux cellules, deux maisons en troncs niveau 1 et deux Jardins niveau 1 d’une parcelle chacun. Aucun tracé de chaussée ni équipement ajouté ; orientations conservées. Six cellules occupées dans un rectangle de 3 × 4 cases, offsets X −2 à 0 et Y −1 à 2 autour de l’ancre HDV. Cette composition remplace le modèle précédent à trois maisons, trois parcelles, 35 tracés et 15 éclairages. Les modifications ultérieures du compte de conception ne changent pas implicitement les créations. (l. 10)

**2026-10-11**, [SPEC-CARTE-SPAWN-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CARTE-SPAWN-RC1.md)

- Tristan valide le contournement des arbres réels à l'intérieur d'une case boisée sur RC1. (l. 260)
- Le blocage piéton porte sur les troncs, avec une marge conservative de passage et d'échantillonnage ; la canopée n'est pas un obstacle. Les emprises et règles d'occupation pour la construction restent celles des bosquets. (l. 260)

**2026-10-12**, [SPEC-EXPEDITIONS-RC1-ASYNCHRONES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-EXPEDITIONS-RC1-ASYNCHRONES.md)

- L'ordre validé porte sur les expéditions asynchrones du même village. Il ne leur donne aucune priorité ni réservation vis-à-vis d'une récolte, d'une recherche ou d'une autre activité. Le premier demandeur peut donc être refusé si ses moyens ont été mobilisés entre-temps. (l. 13)
- Le FIFO et l'absence de réservation validés ici restent **propres aux expéditions**. Leur application aux armées ou aux stocks échangés n'est pas présumée. (l. 33)
- Une expédition mobilise un cartographe disponible et assez reposé pour la durée entière. La préparation ne réserve ni cohorte ni énergie. L'attente technique ne compte pas dans le budget de mission. **°** (l. 86)
- Le budget actuel couvre aller + relevé de 60 secondes + retour. Il peut borner l'expédition à un lieu intermédiaire réellement accessible, comme aujourd'hui. Le reçu admis expose la cible demandée et la cible effectivement retenue ; aucune arrivée à l'objectif initial n'est prétendue. **°** (l. 88)
- Connaissances et rapports sont intégrés seulement au retour. Aucun nœud exploré par A*, trajet candidat ou refus ne crée de connaissance, ne révèle des stocks ni n'actualise des voisins. **°** (l. 96)
- La cible n'est pas une exemption pour pénétrer une emprise, un rocher ou l'eau. Un objectif physiquement bloqué reçoit un refus explicite ; inventer une distance de relevé ou déplacer la cible sur une berge est hors scope. **°** (l. 255)

**2026-10-16**, [SPEC-CROISSANCE-POPULATION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CROISSANCE-POPULATION.md)

- Décision de Tristan du 16 octobre 2026 : la population vise 50 % des logements ; cadence confirmée de **1 habitant par minute et par village**, avec rattrapage des anciens villages. (l. 3)
- La cible est `floor(capacité disponible / 2)`, HDV compris. Les capacités existantes restent 30 pour l'HDV, 5 pour une maison de niveau 1, 25 au niveau 2. Un chantier neuf ne compte qu'à son achèvement. Une amélioration conserve la capacité du niveau déjà construit jusqu'à son échéance. Les habitants au-dessus de la cible sont conservés : aucun départ ou décès ajouté. **°** (l. 5)
- Le temps passé à la cible ne s'accumule pas pour une future maison. **°** (l. 7)

**2026-10-16**, [SPEC-TERRA-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRA-2026-09-05-habitants-et-recolte.md)

- Évolution validée le 16 octobre 2026 : la règle historique d'effectif fixe et les maisons sans arrivées sont remplacées par la [croissance progressive vers 50 % des couchages](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CROISSANCE-POPULATION.md), à un habitant par minute. (l. 5)

**2026-10-18**, [SPEC-EXTENSION-VILLAGE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-EXTENSION-VILLAGE.md)

- La construction reste progressive, avec une portée de **8 cases** (distance maximale sur les deux axes du tore) depuis chaque case d’un bâtiment terminé. Toute l’emprise du nouveau bâtiment doit être à portée. (l. 5)
- Les extensions encore en chantier ne donnent pas de portée supplémentaire ; le HDV en amélioration conserve sa portée. Le kit de départ partage ce rayon. (l. 5)

**2026-10-19**, [SPEC-JARDINS-PARCELLES-FUSION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-JARDINS-PARCELLES-FUSION.md)

- Les emprises de Jardin **actives** sont traversables pour les trajets locaux du village, même si leurs parcelles ne sont pas sélectionnées pour la récolte. **°** (l. 5)

**2026-10-19**, [SPEC-TERRAIN-SOMMETS-PARTAGES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRAIN-SOMMETS-PARTAGES.md)

- La portée de huit cases demeure. Le déplacement des habitants s’ajoute au travail. Les chantiers déjà engagés conservent leur échéance enregistrée. (l. 11)

**2026-10-20**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- Un glisser-déposer Disponibles → Au repos envoie les habitants concernés se reposer. Actifs → Au repos demande leur relève, puis leur repos ; Actifs → Disponibles demande leur relève, puis leur libération. Les lots et retours engagés sont honorés avant le changement d’état. (l. 11)
- **10 habitants par geste** pour ces transferts. Dix swipes permettent de demander le transfert de 100 habitants. Le dernier geste prend le reste s’il y a moins de dix habitants concernés. Les gestes rapides s’additionnent sans sélectionner deux fois les mêmes sortants ; les KPI montrent l’état réel et une indication distincte montre les changements demandés, par exemple « 30 habitants à relever ». (l. 12)
- Montrer dans Population le **stock de carottes disponible**, avec la miniature déjà employée au marché. Glisser les carottes sur un groupe, ou le groupe sur les carottes, exprime la même intention de repas. **Un geste nourrit tout le groupe visé parmi les habitants éligibles**, selon le coût et le quota alimentaires ; le pas de dix habitants des transferts ne s’applique pas aux repas. (l. 14)
- Les repas concernent aussi les **habitants actifs**, afin de prolonger leur activité avant le repos, sans changer la mission ou son échéance. (l. 16)

**2026-12-23**, [REVUE-CHANTIERS-ANIMES-2026-12-23](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/REVUE-CHANTIERS-ANIMES-2026-12-23.md)

- Tout est visuel : aucun habitant mobilisé, aucun changement serveur, contrat, migration ou donnée. **°** (l. 11)

## Décidé, pas livré

**2026-10-16**, [SPEC-CROISSANCE-POPULATION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CROISSANCE-POPULATION.md)

- Hors scope : satisfaction, repas automatiques, mortalité, départs, transferts entre villages, nouveau système d'identités individuelles et animation dédiée d'immigration. Ces évolutions demandent leurs propres décisions. **°** (l. 17)

## État à vérifier

**2026-09-06**, [HANDOFF-SOL-2026-09-06-QUETES-JOUEUR-POUR-ASTRA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/HANDOFF-SOL-2026-09-06-QUETES-JOUEUR-POUR-ASTRA.md)

- Traiter les premières quêtes comme un **fil d'apprentissage scénarisé du village**, avec quelques jalons structurants. Éviter pour cette tranche les missions répétitives ou quotidiennes du type « récolter 100 carottes ». **°** (l. 17)

**2026-09-06**, [SPEC-COFFRE-JOURNAL-ORACLE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COFFRE-JOURNAL-ORACLE.md)

- Première récolte comme quête, TRY et conservation du village, inscription, personnages, coupe de bois, humeur, croissance, combat, karma, trophées universels et récompenses supplémentaires. **°** (l. 72)

**2026-09-30**, [SPEC-STREAMING-TERRAIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-STREAMING-TERRAIN.md)

- **Validé dans la session précédente :** temps de transport séparé du travail, 1 seconde par case ; autorité serveur sur les occupations et autorisations ; tore canonique. (l. 61)

**2026-10-04**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- Les braseros intégrés à une recette de bâtiment (ex. campus) restent des composants de ce bâtiment, pas des équipements éditables détachables. Les règles ci-dessus concernent l'éclairage de voirie. **°** (l. 122)
- Les choix produit ci-dessus et la réserve prépayée sont **validés**. Représentation versionnée des parcours, unités 1/256, invalidation prudente de pile et ordre de réalisation sont des **recommandations techniques** pour obtenir les garanties, adaptables si une solution plus simple les conserve. Les identifiants exacts d'API/tables ne sont pas imposés. **°** (l. 285)

**2026-10-05**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- **Arbitrage du 5 octobre 2026, validé par Tristan :** les rebords deviennent des trottoirs bas, larges de **2 subdivisions (¼ de case) par côté**, traversables partout. Aucune encoche ni modification spécifique au croisement d'une sortie de bâtiment : les surfaces restent continues. Cet arbitrage remplace les anciennes mentions de bordures bloquantes, de demi-subdivision et d'ouvertures aux portes ci-dessous. Les tarifs linéaires restent inchangés ; aucune facturation rétroactive. Le champ persistant `border` est conservé pour les plans existants. (l. 18)

**2026-10-06**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- Tristan l’a placé dans Clairière ; rendu observé dans son onglet Chrome et persistance confirmée sur quatre cases. **°** (l. 45)

**2026-10-19**, [SPEC-TERRAIN-SOMMETS-PARTAGES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRAIN-SOMMETS-PARTAGES.md)

- Le devis refuse toute modification d’une fondation occupée, d’un accès protégé, d’un passage engagé ou d’une réservation concurrente. **°** (l. 41)
- Conserver les refus actuels de nivellement en eau et de relief qui ferait entrer l’eau. **°** (l. 43)

## Remplacées depuis

**2026-09-05**, [PO-CAFE-CLOPE-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/PO-CAFE-CLOPE-2026-09-05-habitants-et-recolte.md)

- Une maison terminée ajoute cinq places, mais personne ne surgit spontanément du plâtre frais. L'arrivée de nouveaux habitants attendra une autre tranche. **°** (l. 9) *Remplacée par : SPEC-CROISSANCE-POPULATION*

**2026-09-05**, [SPEC-TERRA-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRA-2026-09-05-habitants-et-recolte.md)

- La croissance démographique, les morts et les transferts sont hors scope. L'effectif total reste 15 dans le parcours normal de cette tranche. (l. 19) *Remplacée par : Croissance vers 50 % des couchages (SPEC-CROISSANCE-POPULATION, 16 octobre)*

**2026-09-07**, [SPEC-JARDINS-PARCELLES-FUSION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-JARDINS-PARCELLES-FUSION.md)

- La parcelle, soit une cellule de la grille, devient l'unité de récolte. Un habitant éligible est envoyé par parcelle récoltée. Balayer quatre parcelles mobilise quatre habitants ; les autres continuent de produire. (l. 23) *Remplacée par : Tournée à un seul villageois (2 octobre)*
- Un clic sur une première parcelle, puis maintien du clic et déplacement, lance les récoltes des parcelles traversées dans l'ordre du passage. Une parcelle n'est comptée qu'une fois par geste. (l. 25) *Remplacée par : Tournée à un seul villageois (2 octobre)*
- Si les habitants éligibles viennent à manquer, les départs déjà acceptés continuent et les parcelles suivantes restent intactes. Un retour discret explique le manque. Aucun départ différé automatique lorsque des habitants se libèrent. (l. 26) *Remplacée par : Commande de tournée entière ou refusée (2 octobre)*

**2026-10-02**, [SPEC-CHANTIERS-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)

- **Validé** : le défrichage lié à la dernière coupe engagée est une partie de ce lot en mode Défrichage. Pause/arrêt laissent finir ce lot et son défrichage prévu, mais n'autorisent pas de nouvelles opérations sur les cibles non engagées. (l. 123) *Remplacée par : Défrichage arbre par arbre et souche par souche (docs/SPEC-BOIS-ARBRE-UNITE.md)*

**2026-10-02**, [SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)

- **Arbitrages B2 fermés le 2 octobre 2026.** Tristan valide la portée de 8 cases et le défrichage pendant des missions, avec conservation des lots déjà réservés. Défrichage public, instantané, sans gain, à ≤10 % ; les missions existantes se terminent normalement. (l. 7) *Remplacée par : docs/SPEC-BOIS-ARBRE-UNITE.md (portée 16, plus de seuil), puis docs/SPEC-BOIS-REPOUSSE-2026-12-29.md (coupe à 16, retrait à 8)*
- Défrichage validé : instantané, sans gain de bois, disponible seulement à ≤10 %, arrêt durable de repousse ; case inutilisée rebloquée si repousse >10 %. (l. 112) *Remplacée par : docs/SPEC-BOIS-ARBRE-UNITE.md*
- Confirmation suivante : honorer les lots réservés pendant/après le défrichage est validé. Conserver le bois engagé dans les missions jusqu'à leur livraison ; supprimer uniquement le reliquat non engagé et arrêter toute repousse. (l. 126) *Remplacée par : docs/SPEC-BOIS-ARBRE-UNITE.md*

**2026-10-04**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- Une place dessinée librement et l'éditeur d'assemblages ne sont **pas** nécessaires à cette livraison : la frontière ultérieurement validée prévaut sur les premières propositions de discussion. **°** (l. 32) *Remplacée par : places et placettes (CASES-ET-PLACES §2)*
- Le revêtement n'apporte **aucun bonus de vitesse**. Le tracé peut raccourcir un déplacement. Travail sur place inchangé. **°** (l. 145) *Remplacée par : DECISIONS-NAVIGATION décisions 8 puis 25 et 27*

**2026-10-07**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Aucun outil de terraformation pour le joueur en alpha. Élever ou abaisser son terrain et modifier les reliefs est une intention future, sans commandes, coûts ni autorisations à implémenter maintenant. L’aménagement automatique et borné au spawn reste distinct. (l. 48) *Remplacée par : terraformation libre du 31 octobre (DECISIONS-TERRAFORMATION-2026-10-31)*

**2026-10-12**, [SPEC-EXPEDITIONS-RC1-ASYNCHRONES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-EXPEDITIONS-RC1-ASYNCHRONES.md)

- Segments extérieurs cardinaux ; virages à 90°, coutures toriques et connecteurs continus. Une compression enlève seulement des points collinéaires sans modifier la géométrie. **°** (l. 247) *Remplacée par : décision 23 du 22 novembre : trajets à 8 directions (SPEC-TRAJETS-8-DIRECTIONS-2026-11-22)*

**2026-10-18**, [SPEC-TERRAIN-SOMMETS-PARTAGES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRAIN-SOMMETS-PARTAGES.md)

- Un outil de sculpture libre, une simulation d’écoulement d’eau, les murs de soutènement et une refonte du générateur régional sont hors scope. **°** (l. 9) *Remplacée par : outil de terraformation livré ensuite (DECISIONS-TERRAFORMATION-2026-10-31, SPEC-TERRAFORMATION-OUTIL)*

**2026-10-19**, [SPEC-TERRAIN-SOMMETS-PARTAGES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRAIN-SOMMETS-PARTAGES.md)

- **Décisions déjà validées :** terrain défini par ses coins ; chantier distinct avant construction ; hauteur automatique équilibrant déblais et remblais ; une minute de travail par case et quart d’unité déplacé, divisée par l’effectif (barème réduit de cinq à une minute le 19 octobre) ; pas de coût en pierres sur pelouse/terre. (l. 11) *Remplacée par : terraformation instantanée et gratuite, sans villageois ni durée (31 octobre) ; le terrain défini par ses coins reste*
- Le déplacement des habitants s’ajoute au travail. Les chantiers déjà engagés conservent leur échéance enregistrée. (l. 11) *Remplacée par : terraformation instantanée (31 octobre)*

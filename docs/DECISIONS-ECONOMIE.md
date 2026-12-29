# Décisions : Économie, récoltes et marché

Décisions recopiées mot pour mot depuis les specs livrées, avant leur retrait de `main` le 29 décembre 2026. Elles disent **pourquoi** ; le code et [`architecture/`](architecture/README.md) disent **comment c'est** aujourd'hui, et le [changelog](CHANGELOG-ALPHA.md) quand c'est arrivé.

- **°** : le document n'attribue pas explicitement la décision à Tristan.
- Les dates sont celles des documents. En cas de désaccord, la décision la plus récente l’emporte.
- Le classement (en vigueur, à vérifier, remplacée) vient d’une relecture du 29 décembre 2026 ; chaque règle n’a pas été vérifiée dans le code.

## En vigueur

**2026-09-05**, [PO-CAFE-CLOPE-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/PO-CAFE-CLOPE-2026-09-05-habitants-et-recolte.md)

- Une seule fois. Ouvrir dix onglets ne transforme pas la mairie en distributeur de légumes. Les carottes déjà présentes dans la partie sont conservées ; la réserve cachée vient en plus. **°** (l. 33)

**2026-09-05**, [SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS.md)

- Le lot accepté est garanti, crédité uniquement au retour. Plusieurs villages peuvent exploiter le même gisement s'il reste de la matière disponible ; aucun propriétaire ni exclusivité de gisement. **°** (l. 30)
- Refuser le reliquat obligerait à prévoir comment épuiser une quantité inférieure au lot, et proportionner sa durée ajouterait une autre règle de coût énergétique. **°** (l. 268)

**2026-09-05**, [SPEC-TERRA-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRA-2026-09-05-habitants-et-recolte.md)

- Une carotte consommée restaure un point, sans dépasser 10. Chaque habitant peut récupérer au maximum **2 points par alimentation entre deux repos qualifiants**. Le quota est réinitialisé après **5 heures continues de repos**. Arbitrage du 7 septembre : atteindre 10 réveille immédiatement ; un repos plus court conserve le quota consommé. Une micro-sieste ne réinitialise rien. (l. 23)
- L'Hôtel de ville contient **2 000 carottes cachées**, à découvrir explicitement dans son menu. La réserve se récupère une seule fois ; elle est distincte du stock utilisable. (l. 24)
- **Préserver les carottes ordinaires existantes**, y compris les 50 du seed : les 2 000 cachées s'ajoutent uniquement lors de la découverte. **°** (l. 160)

**2026-09-05**, [Sol-Brief-exploit](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/architecture/Sol-Brief-exploit.md)

- Deux commandes concurrentes ne peuvent pas extraire deux fois la même quantité disponible. **°** (l. 70)
- Une quantité produite par exploitation ne peut être créée que par une transition métier autorisée côté serveur. **°** (l. 72)
- Je ne veux pas d’un framework abstrait de récolte universelle. **°** (l. 117)

**2026-09-06**, [SPEC-TERRA-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRA-2026-09-05-habitants-et-recolte.md)

- la minute de récolte ci-dessous est une durée de POC, pas une cible de rythme définitive. **°** (l. 7)

**2026-09-07**, [SPEC-JARDINS-PARCELLES-FUSION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-JARDINS-PARCELLES-FUSION.md)

- Conserver les valeurs actuelles : 50 bois par ajout, 60 carottes/h et capacité 600 par parcelle active, un habitant capable de tenir le trajet de 60 secondes. Ce sont les réglages actuels du POC, pas un nouvel arbitrage d'équilibrage. **°** (l. 46)

**2026-10-01**, [SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT.md)

- Aucun effet économique de la lumière pendant cette première passe. Aucune modification des durées de travail, des crédits ou du transport à une seconde par case. (l. 69)

**2026-10-02**, [SPEC-CHANTIERS-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)

- Exploitation des bosquets successivement en concentrant l'effectif sur le plus proche accessible ; travail des petits lots proportionnel à la quantité ; pause/arrêt terminent et livrent les lots engagés, sans nouveau départ. Validé également : relève faute d'énergie pour le prochain lot complet, alternance des départs après commandes manuelles et maximum 10 habitants par chantier. (l. 11)
- Les rendre plus fréquentes exigerait un arbitrage économique distinct ; ne pas changer silencieusement l'énergie ou les durées pour produire une animation. **°** (l. 29)
- \| Effectif choisi \| **Validé** : plafond simultané du chantier, transports inclus ; personnes au repos libérées de ce plafond. Aucune réservation d'avance d'une future relève. \| Le chantier peut durer avec un effectif réel inférieur ; les autres activités gardent accès aux habitants non affectés. \| (l. 49)
- \| Dernier petit lot \| **Validé** : durée de travail proportionnelle à la quantité récoltée. \| Formule : `ceil(600000 × quantité / (100 × effectif))` ms ; transport inchangé. Lot toujours strictement positif. \| (l. 51)
- \| Plafond maximal \| **Validé** : maximum 10 habitants mobilisés par chantier pour cette première tranche. \| Aucune équipe parallèle supplémentaire sur la même cible ; préserver l'unicité village/bosquet actuelle. \| (l. 56)
- \| Instant du débit physique A2 \| **Validé** : débit du gisement au retour, simultané au crédit local lorsque notre village traite le lot. \| Le retour fixe la date de franchissement des 10 % ; la projection physique mondiale peut être matérialisée avant le crédit du village, mais ne le déclenche pas. \| (l. 58)

**2026-10-02**, [SPEC-JARDINS-PARCELLES-FUSION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-JARDINS-PARCELLES-FUSION.md)

- Cet amendement remplace les anciennes règles de départ par parcelle ci-dessous. Un geste de sélection multiple crée **une mission avec un seul villageois** au relâchement du pointeur. Il sort de l'hôtel de ville, visite les parcelles dans l'ordre du geste, travaille 60 secondes sur chacune, puis rapporte toute la récolte en un seul retour. (l. 9)

**2026-10-02**, [SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)

- La première récolte récompense par les carottes effectivement récoltées, sans bonus économique supplémentaire. (l. 21)
- La coupe de bois doit être une activité distincte de la production passive de la scierie et permettre de dégager le terrain. (l. 23)

**2026-10-04**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- \| Passage nu / terre \| 0 \| **°** (l. 169)
- \| Pierre 1 / Pierre 2 \| 4 pierres par case de **surface** réellement modifiée \| **°** (l. 170)
- \| Bordure \| 1 pierre par longueur d'un côté de case, par côté \| **°** (l. 171)
- \| Brasero neuf \| 2 pierres + 1 bois \| **°** (l. 172)
- \| Suppression ordinaire \| Aucun remboursement \| **°** (l. 174)

**2026-10-06**, [SPEC-ECONOMIE-MATIERES-TRANSFORMATION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ECONOMIE-MATIERES-TRANSFORMATION.md)

- Le complément du 6 octobre réserve le bois brut aux maisons en troncs, construction et amélioration. **°** (l. 3)
- **Demandé par Tristan :** une tranche économie distinguant bois et pierre bruts, bois d’œuvre et pierre taillée, intégrant le tailleur de pierres. Son apparence et son intégration décorative dans Construire → Production sont déjà validées. Cela ne valide pas les rendements, les coûts ou une mécanique de travail. (l. 19)
- \| Bois gratuit \| Arrêter le revenu naturel de 60 bois/h et la production passive des scieries à la bascule. La coupe des bosquets devient la source renouvelable. \| (l. 28)
- \| Premiers usages \| Appliquer les substitutions de la section 5 aux nouvelles habitations et améliorations de scierie ; conserver les coûts de voirie pour cette tranche. \| (l. 29)
- \| Transition du village existant \| Garder les stocks bruts ; commencer les stocks raffinés à zéro ; activer le tailleur déjà posé sans paiement rétroactif, sans travail automatique. \| (l. 30)
- \| Nombre de scieries \| Plusieurs scieries autorisées dans chaque village, sans limite d’instances propre au type. \| (l. 31)
- \| Construire la scierie niveau 1 \| 50 bois bruts, coût actuel conservé \| 60 s, durée actuelle conservée \| **°** (l. 100)
- \| Construire le tailleur niveau 1 \| 50 bois bruts + 25 pierres brutes \| 60 s \| **°** (l. 101)
- \| Améliorer la scierie niveau 2 / 3 \| Remplacer le bois du coût catalogue par du bois d’œuvre, quantité inchangée (actuellement 75 / 113) \| Durées catalogue conservées \| **°** (l. 102)
- \| Construire une habitation \| Troncs : 25 bois bruts ; madriers : 25 bois d’œuvre ; pierre : 25 bois d’œuvre + 10 pierres taillées \| Durée catalogue conservée \| **°** (l. 103)
- \| Améliorer une habitation \| Troncs : 300 bois bruts ; madriers/pierre : 300 bois d’œuvre au niveau 2 ; pas de supplément pierre ajouté à cette amélioration \| Durée catalogue conservée \| **°** (l. 104)
- \| Jardin, autres bâtiments, infrastructure et braseros \| Recettes actuelles conservées \| Règles actuelles conservées \| **°** (l. 105)
- Conserver les dotations initiales actuelles, dont le bois brut ; pas de cadeau raffiné. **°** (l. 109)
- L’ajout validé de 10 pierres taillées à la maison en pierre fait partie de cette tranche. (l. 156)

**2026-10-06**, [SPEC-MARCHE-ORACLE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-ORACLE.md)

- La place de marché ouvre au second étage de l’hôtel de ville, au niveau 2. Elle n’est pas un bâtiment autonome à construire. (l. 11)
- L’amélioration vers l’hôtel de ville niveau 2 coûte **500 bois d’œuvre et 120 pierres taillées** et dure **10 minutes**. (l. 12)
- L’Oracle peut se substituer aux joueurs pour permettre les échanges lorsque le commerce entre joueurs ne suffit pas. Barème validé : valeur de référence 1 pour bois brut/pierre brute, 1,5 pour bois d’œuvre/pierre taillée ; commission de 30 %, réception arrondie à l’unité inférieure. (l. 13)
- Le troc convient à Tristan ; sa présence ne supprime pas la future monnaie. (l. 14)
- Les carottes doivent être achetables et vendables au marché dès cette tranche, en plus des quatre matières. Leur valeur Oracle est **0,25**, validée séparément. (l. 15)
- Les échanges doivent être définis par ressource cataloguée, sans liste de quatre matières figée dans le mécanisme. Extensions futures demandées : champignons forestiers ramassés pendant la coupe des arbres, poisson pêché, pommes ramassées. Leurs productions et barèmes ne font pas partie de la tranche initiale. (l. 16)
- L’Oracle dispose de **capacités illimitées** : aucun plafond de stock ou de volume commercial de sa part. Les stocks réellement détenus par le joueur restent nécessaires pour payer l’échange. (l. 18)
- L’Oracle vit à l’intérieur du tore et emprunte cet intérieur pour livrer rapidement. Cette explication de monde accompagne le délai fixe ; elle n’impose pas une simulation de trajet intérieur. (l. 19)
- La monnaie s’appelle **Anneaux**. Elle est cataloguée (`rings`) avec un stock initial nul. À terme, elle proviendra des mines et des ventes et servira à acheter l’armée ; support matériel, émission, ventes monétaires, mines et armée restent hors tranche. (l. 20)
- Les services actuels de l’hôtel de ville restent accessibles pendant son amélioration. Les échanges Oracle ne mobilisent aucun habitant, peuvent être simultanés et sont définitifs après confirmation ; règles explicitement validées. (l. 21)

**2026-10-07**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Aucun effet nouveau sur production agricole, consommation, économie ou missions n’est autorisé par cette cible visuelle. **°** (l. 171)

**2026-10-10**, [IMPLEMENTATION-INSTALLATION-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/IMPLEMENTATION-INSTALLATION-RC1.md)

- Première projection naturelle : **2 000 pierres par formation `stoneSite`** (28 formations, pas 177 rochers décoratifs). Bois à 500 par arbre, stock regroupé par agrégats de 4 × 4 cases ; pas d’entité persistante par arbre décoratif. **°** (l. 99)

**2026-10-10**, [SPEC-CARTE-SPAWN-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CARTE-SPAWN-RC1.md)

- **Portée d’exploitation validée le 10 octobre 2026 : 16 cases** depuis une cellule d’emprise de bâtiment terminé (distance de Chebyshev torique historique), pour le bois et la pierre, avec trajet praticable obligatoire. Cette règle commune remplace 8 cases ; aucune exemption propre aux ressources du starter. (l. 8)
- La pose réussie de l'hôtel de ville démarre l'économie avec les habitants et stocks initiaux validés. Seuls les bâtiments effectivement posés fonctionnent ; les éléments encore dans le kit ne produisent aucun effet. L'économie n'attend pas la fin de la pose manuelle et le kit restant est conservé jusqu'à sa pose. (l. 30)
- Au spawn effectif (pose réussie de l'hôtel de ville), placer deux mini-gisements de 150 pierres brutes chacun à proximité : au moins 10 cases du bord des emprises du starter-kit, avec un trajet piéton depuis l'hôtel de ville de 20 cases maximum. Placer aussi deux gros gisements de 2 000 pierres brutes chacun, à plus de 20 et jusqu'à 40 cases de trajet depuis l'hôtel de ville. Ce mécanisme intervient à l'installation, pas pendant l'inspection. (l. 39)
- Si aucun arbre exploitable n'est accessible à moins de 15 cases de trajet piéton depuis l'hôtel de ville, ajouter quelques arbres exploitables dans cette portée pour permettre le développement vers les ressources naturelles. Vérifier cette condition sur l'état après dégagement des emprises effectivement posées. (l. 40)
- Le complément bois, uniquement si nécessaire, est composé de deux bosquets de trois arbres chacun. Un arbre représente 500 bois bruts : chaque bosquet porte 1 500 bois, soit 3 000 bois au total, à exploiter. (l. 41)
- **Validé le 10 octobre 2026 : chaque gisement naturel RC1 possède 2 000 pierres**, par formation (`stoneSite`), indépendamment du nombre de blocs décoratifs qui la composent. Ce barème concerne sa première projection économique ; aucune redotation aux connexions ou aux poses suivantes. (l. 51)
- Les compléments restent à 150, 150, 2 000 et 2 000 pierres. (l. 51)
- Conserver les stocks et la population initiale validés dans la spec d'onboarding : 15 habitants, 2 000 bois brut, 50 carottes et zéro autre ressource ; coffre non ouvert de l'hôtel de ville avec 2 000 carottes. (l. 166)
- Le Jardin conserve sa dotation initiale validée au tiers de la capacité de chaque parcelle lors de sa pose. (l. 168)
- Les formations rocheuses naturelles RC1 portent chacune **2 000 pierres**, selon l’arbitrage du 10 octobre. Une formation correspond à un `stoneSite`, pas à chaque rocher décoratif de son maillage. (l. 176)

**2026-10-10**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- Les plafonds, cohortes et durées ne sont plus demandés pour ce geste. Le balayage coupe le bois avec repousse ; il ne défriche pas définitivement. (l. 87)

**2026-10-10**, [SPEC-ONBOARDING-JOUEUR](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ONBOARDING-JOUEUR.md)

- État initial explicitement validé : **15 habitants disponibles, 2 000 bois brut, 50 carottes, zéro autre ressource ; coffre de mairie non ouvert avec 2 000 carottes ; chaque parcelle de Jardin au tiers de sa capacité**. Les 999999 du compte de conception, ses missions, son historique, ses identifiants et ses accomplissements ne sont pas copiés. (l. 12)

**2026-10-17**, [SPEC-MARCHE-JOUEURS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-JOUEURS.md)

- Une annonce joueur bénéficie de **10 minutes de priorité aux joueurs**. Ensuite l’Oracle l’accepte automatiquement si elle satisfait au moins son taux de change, avec **livraison instantanée**. (l. 41)
- Le barème existant reste la référence : valeurs 1 pour les matières brutes, 1,5 pour les matières transformées, 0,25 pour les carottes, avec commission Oracle de 30 %. (l. 43)
- Préserver l’accès via hôtel de ville niveau 2 et les ressources du catalogue. Pas de monnaie, marché monétaire, armée, qualification commerciale ou système de transport général préventif. **°** (l. 82)

**2026-10-18**, [SPEC-ECONOMIE-MATIERES-TRANSFORMATION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ECONOMIE-MATIERES-TRANSFORMATION.md)

- **Validé par Tristan, implémentation autorisée jusqu’à sa recette visuelle :** la durée devient le choix principal de production ; le plafond de 20 lots est supprimé. La durée désigne du **travail prévu** : une commande de 12 h n’expire pas après 12 h réelles si elle rencontre des attentes ; celles-ci repoussent sa fin. L’objectif exprimé est de transformer les stocks de matière première disponibles au fil d’une commande longue et de relancer moins souvent les artisans. (l. 9)
- La commande reste finie, à hauteur de la quantité correspondant à la durée et à l’effectif choisis. (l. 9)
- **Périmètre retenu :** reprise explicite conservée après un manque de ressources/habitants ; pas de nouvelle mécanique de reprise automatique. Pause/annulation prennent toujours effet après le lot payé. (l. 17)

**2026-10-18**, [SPEC-MARCHE-JOUEURS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-JOUEURS.md)

- Tristan a autorisé l’implémentation après confirmation de la réservation à la publication, de la restitution par annulation avant acceptation et de l’acceptation entière par un seul joueur. (l. 4)
- Mobilisation de **1 habitant pour 250 ressources** transportées ; l’effectif doit couvrir les ressources à faire transiter à l’aller et au retour. (l. 28)
- Le joueur qui accepte fournit les porteurs et effectue l’aller-retour : il part avec la ressource recherchée par l’auteur de l’annonce, puis revient avec la contrepartie offerte. Les habitants sont mobilisés pendant toute cette boucle. Décision explicitement confirmée le 18 octobre. (l. 31)
- L’effectif utilise la **charge maximale** des deux trajets, avec capacité réutilisée au retour : `ceil(max(quantité aller, quantité retour) / 250)`. Décision explicitement confirmée le 18 octobre. (l. 33)
- Réservation intégrale à la publication et restitution par annulation avant acceptation : **validé explicitement**. (l. 58)
- Acceptation entière par un seul joueur, sans fractionnement : **validé explicitement**. (l. 59)
- Le maximum choisi devient la quantité exacte affichée au récapitulatif et publiée. Le lot est accepté entier au prix annoncé, y compris par l’Oracle s’il est éligible ; pas de contre-proposition ou de remboursement d’un écart au tarif de référence. **°** (l. 60)
- Les offres permanentes Oracle demandent une confirmation explicite : tarif exact arrondi au supérieur, débit et livraison immédiats, sans habitants. La priorité de dix minutes concerne les annonces publiées par les joueurs. **°** (l. 61)
- Annonces ouvertes jusqu’à acceptation ou annulation ; plafond technique de vingt annonces ouvertes par village. Consultation paginée par cinquante, historique dans Mes offres. **°** (l. 63)
- Pas d’acceptation par le village auteur ; les autres villages d’un même compte ne reçoivent pas d’exception commerciale particulière. **°** (l. 64)

**2026-10-20**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- Conserver une liste commune de bosquets désignés par les balayages et permettre d’ajouter plusieurs chantiers de coupe qui y prennent du travail. Le réglage retenu porte sur le **nombre de chantiers et la masse totale d’habitants déployés**, avec **1 à 10 habitants par chantier**. Un changement d’effectif s’applique **au prochain départ**, sans modifier l’équipe ou l’échéance d’un lot engagé. (l. 7)
- **Zéro chantier met la ressource en pause et conserve les cibles**, décision explicite de Tristan ; une remise à un chantier reprend cette liste. Les missions engagées reviennent normalement. (l. 17)

## Décidé, pas livré

**2026-10-04**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- Les capacités émergent des ressources accessibles localement ou par commerce. Pierre brute → tailleur qualifié → blocs utilisables. Importer des blocs permet de construire sans tailleur local, mais ne transmet pas sa compétence. Le premier artisan peut apprendre par la pratique puis transmettre à l'Université. Connaissances joueur/monde ; capacité de production et stock locaux. Une pénurie ne fait pas régresser une ère ni changer les murs existants. **°** (l. 248)

**2026-10-18**, [SPEC-MARCHE-JOUEURS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-JOUEURS.md)

- Monnaie, contre-propositions et fractionnement restent hors scope. **°** (l. 66)

## État à vérifier

**2026-09-05**, [SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS.md)

- **Validé :** `stoneDepositInitialAmountMin=750`, `stoneDepositInitialAmountMax=1250`, avec tirage entier uniforme inclusif stable par seed/feature. Le lot reste jusqu'à100, N choisi de1 à10, durée ceil(600000/N) ms, dernier lot partiel accepté à durée identique. (l. 268)

**2026-09-05**, [Sol-Brief-exploit](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/architecture/Sol-Brief-exploit.md)

- Attention : **si durée, régénération, possession, exclusivité ou épuisement ne sont pas déjà décidés, ne les invente pas.** **°** (l. 137)

**2026-10-02**, [SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)

- \| Lot et temps \| Validé par Tristan pour cette première tranche : 100 bois par mission, 10 minutes de travail divisées par 1 à 10 travailleurs ; dernier lot plafonné au restant disponible. Transport ajouté séparément, selon les règles actuelles. Réglage provisoire avant une future passe métier globale sur toutes les missions. \| (l. 104)

**2026-10-04**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- \| Jardins inchangés \| Une tournée, un villageois, plusieurs parcelles successives, un seul retour. \| **°** (l. 138)
- L'exemple « 7 parcelles, 7 travailleurs » n'autorise pas sept récolteurs : l'interface doit ici afficher une tournée de sept parcelles à **un** villageois. **°** (l. 145)

**2026-10-04**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- \| Déplacement d'équipement \| 0 \| **°** (l. 173)
- Pour cette tranche, Pierre brute est explicitement le matériau provisoire des recettes routières. Prévoir les références à des produits économiques, sans ajouter maintenant les blocs taillés, artisans, commerce, ères ni convertir les maisons. La durabilité future différenciera les revêtements, notamment sous chevaux/carrioles ; aucun effet d'usure ni de vitesse n'est simulé ici. **°** (l. 250)

**2026-10-05**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- **Validé pour cette passe** : coûts existants identiques pour les trois choix ; aucune ressource bois d'œuvre ajoutée et production passive de la scierie inchangée. Déblocages durables par approvisionnement, artisanat, coûts différenciés et conversion économique de la scierie restent la tranche suivante, pas une économie fictive ajoutée au HUD. (l. 71)

**2026-10-18**, [SPEC-PATHFINDING-HIERARCHIQUE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-PATHFINDING-HIERARCHIQUE.md)

- Maximum commercial aller simple, porteurs `ceil(max(aller, retour) / 250)`, réservations, énergie, crédits et échéances restent inchangés. L'Oracle instantané n'utilise pas ce calcul. **°** (l. 45)

## Remplacées depuis

**2026-09-05**, [SPEC-TERRA-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRA-2026-09-05-habitants-et-recolte.md)

- Une récolte de Jardin dure **60 secondes au total**, trajet et retour compris. Un habitant est mobilisé par cellule active : dix cellules demandent dix habitants. Les cellules d'extension encore en chantier sont exclues. (l. 25) *Remplacée par : Tournées de récolte à un habitant (2 octobre)*
- La récolte est entière : elle refuse de partir si tous les habitants nécessaires ne sont pas disponibles, réserve le buffer entier au départ et ne s'annule pas pendant sa minute. (l. 28) *Remplacée par : Récolte par parcelle puis tournées (SPEC-JARDINS-PARCELLES-FUSION)*

**2026-10-02**, [SPEC-CHANTIERS-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)

- Validé par Tristan : Coupe termine à stock physique ≤10 % du stock initial et conserve la repousse ; l'effectif est un plafond simultané avec transports inclus, relève disponible sans réservation d'avance ; les équipes relevées faute d'énergie vont automatiquement au repos, puis peuvent revenir au chantier. Aucun repas automatique ajouté. (l. 11) *Remplacée par : Seuil de 10 % et repousse supprimés (docs/SPEC-BOIS-ARBRE-UNITE.md, 28 octobre) ; effectif et relève restent*
- \| Fin de Coupe bois \| **Validé** : stock physique ≤10 % du stock initial pour chaque cible, puis fin définitive de ce chantier ; repousse conservée. \| La végétation résiduelle/repousse reste possible ; ne pas promettre un défrichage définitif. Une cible terminée ne se réactive pas après repousse. \| (l. 47) *Remplacée par : docs/SPEC-BOIS-ARBRE-UNITE.md*

**2026-10-02**, [SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)

- \| Cible et épuisement \| Un bosquet = une feature exploitable persistante et renouvelable. Décision Tristan : case pouvant être reclaimed à partir de 90 % d'épuisement, donc stock restant ≤ 10 % du stock initial. Le stock initial est la référence fixe ; les coupes cumulées ne suffisent pas si le stock a repoussé. Aucun arbre décoratif persistant individuel. \| (l. 102) *Remplacée par : docs/SPEC-BOIS-ARBRE-UNITE.md (500 par arbre, lot de 100, aucune repousse)*
- \| Régénération \| Décision Tristan : chaque bosquet possède un coefficient de repousse de base persisté lors de la création du monde. Référence retenue : retour de 0 à 100 % en deux semaines réelles (14 jours / 336 h). Ce coefficient n'existe pas encore dans le code/schema relu ; ajouter aussi une initialisation conservatrice des bosquets existants. Formule précise et dispersion entre bosquets restent à cadrer. \| (l. 103) *Remplacée par : docs/SPEC-BOIS-ARBRE-UNITE.md (500 par arbre, lot de 100, aucune repousse)*
- \| Réserve initiale \| Réglage de la proposition missions accepté : 300 bois par bosquet, indépendant du nombre de meshes décoratifs, centralisé côté serveur. La future passe métier pourra revoir cette valeur. \| (l. 105) *Remplacée par : docs/SPEC-BOIS-ARBRE-UNITE.md (arbre = 500)*
- \| Scierie \| Sa production passive actuelle reste inchangée ; ne pas supprimer une source de revenus existante sous couvert d'ajouter la coupe. \| (l. 108) *Remplacée par : Scierie = atelier de transformation, plus de production passive (SPEC-ECONOMIE-MATIERES-TRANSFORMATION)*

**2026-10-04**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- **Arbitrage validé après lecture du code : réserve de matière prépayée par village.** Stocks généraux inchangés, entiers. Coût exact c, réserve disponible r : consommer la réserve puis débiter le minimum d'unités entières nécessaire ; conserver le surplus en réserve. Par ressource : débit `max(0, ceil(c - r))`, nouvelle réserve `r + débit - c`. Cette réserve ne se confond pas avec le reliquat de production. (l. 180) *Remplacée par : conversion 076 : réserve vidée ; barème à la case (CASES-ET-PLACES)*

**2026-10-06**, [SPEC-ECONOMIE-MATIERES-TRANSFORMATION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ECONOMIE-MATIERES-TRANSFORMATION.md)

- \| Travail et cadence \| Commandes de 1 à 20 lots ; 25 matières brutes → 20 raffinées ; 10 minutes de travail par lot avec un habitant, réparties entre les habitants ; sans qualification obligatoire. \| (l. 27) *Remplacée par : Plafond de 20 lots supprimé, choix par durée (18 octobre)*

**2026-10-06**, [SPEC-MARCHE-ORACLE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-ORACLE.md)

- Le délai de livraison de l’Oracle est fixe : **10 minutes**. Ce délai ne dépend pas d’une distance vers un village fictif. (l. 17) *Remplacée par : Étals permanents livrés immédiatement et reprise d’annonce instantanée (SPEC-MARCHE-JOUEURS, 18 octobre) ; 10 min reste pour les anciens trocs*
- Recourir à l’Oracle explicitement est recommandé ; pas de conversion automatique d’une annonce joueur en échange défavorable sans accord préalable. **°** (l. 49) *Remplacée par : Reprise automatique après dix minutes (SPEC-MARCHE-JOUEURS)*

**2026-10-08**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Terraformation joueur validée pour une tranche ultérieure : **dépenser de l'énergie ; excaver produit de la pierre, remblayer en consomme**. (l. 23) *Remplacée par : DECISIONS-TERRAFORMATION-2026-10-31 : instantanée et gratuite, sans coût d'énergie ni pierre produite*

**2026-10-18**, [SPEC-PATHFINDING-HIERARCHIQUE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-PATHFINDING-HIERARCHIQUE.md)

- Distance géométrique, coût de recherche et durée sont trois valeurs distinctes. Conserver la préférence actuelle pour la voirie ; conserver `travelDuration()` pour la durée commerciale à une case par seconde. Ne pas transformer le facteur de préférence 0,7 en bonus de vitesse. **°** (l. 44) *Remplacée par : SPEC-TRAJETS-ENTRE-VILLAGES-2026-12-25.md (route 0,7 raccourcit le trajet)*

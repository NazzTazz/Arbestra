# Décisions : Rendu et direction artistique

Décisions recopiées mot pour mot depuis les specs livrées, avant leur retrait de `main` le 29 décembre 2026. Elles disent **pourquoi** ; le code et [`architecture/`](architecture/README.md) disent **comment c'est** aujourd'hui, et le [changelog](CHANGELOG-ALPHA.md) quand c'est arrivé.

- **°** : le document n'attribue pas explicitement la décision à Tristan.
- Les dates sont celles des documents. En cas de désaccord, la décision la plus récente l’emporte.
- Le classement (en vigueur, à vérifier, remplacée) vient d’une relecture du 29 décembre 2026 ; chaque règle n’a pas été vérifiée dans le code.

## En vigueur

**2026-09-05**, [SPEC-TERRA-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRA-2026-09-05-habitants-et-recolte.md)

- Des personnages provisoires visibles donnent vie au village et à la récolte. Ils ne constituent pas des personnes persistantes distinctes des cohortes. (l. 26)

**2026-09-07**, [SPEC-JARDINS-PARCELLES-FUSION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-JARDINS-PARCELLES-FUSION.md)

- La direction graphique générale prend Age of Empires IV comme référence. Les marqueurs de saturation et le geste de récolte prennent Elvenar comme référence d'UX. Cette tranche adapte les Jardins à ces intentions ; elle n'engage pas une refonte artistique générale ni la copie d'assets. (l. 31)

**2026-09-23**, [SPEC-COTE-EN-RELIEF](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COTE-EN-RELIEF.md)

- Direction validée dans la discussion avec Tristan : la planche JMP est l'idéal graphique futur ; cette passe assume des textures simples et garde les primitives Babylon. (l. 3)

**2026-09-23**, [SPEC-PASSE-GRAPHIQUE-PRISE-EN-MAIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-PASSE-GRAPHIQUE-PRISE-EN-MAIN.md)

- La planche fournie par Tristan sert de direction de couleur et de composition, pas de promesse de reproduction fidèle. (l. 7)

**2026-09-23**, [SPEC-TUILES-TERRAIN-JARDIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TUILES-TERRAIN-JARDIN.md)

- Direction : planche JMP fournie par Tristan, sans objectif de reproduction fidèle en une passe. (l. 3)
- Tristan et Marie valident l'herbe ; Tristan juge le Jardin suffisant. Les huit overlays de bordure décrits ci-dessous ont été écartés et remplacés par la [côte en faux relief](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COTE-EN-RELIEF.md). (l. 5)

**2026-10-01**, [SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT.md)

- **Décision visuelle ultérieure de Tristan, 1er octobre 2026 :** retirer de la scène le meuble/table, le modèle corporel du Chat (tête, silhouette et patte), le sol de la pièce et ses poussières. Leur révélation au dézoom n'est plus un critère de cette tranche ; le lore ci-dessus reste conservé. (l. 11)
- La vue Monde présente un fond noir étoilé et un voile nuageux sur le tore, relié à une traversée nuageuse plus épaisse. (l. 11)
- Précision ultérieure validée : un regard isolé peut flotter discrètement dans le noir, son tapetum perceptible seulement sous un alignement favorable avec le soleil et la caméra. (l. 13)
- Il faut le chercher : aucun marqueur, cadrage automatique ou bouton de révélation. Cette exception visuelle est détaillée dans la spec des vues ; elle ne rétablit ni le corps du Chat, ni sa patte, ni le décor de la pièce. Le reflet est une présentation déterministe sans effet sur l’éclairage du monde. (l. 13)
- Les étoiles gardent des directions fixes dans le repère non tournant contenant le plan solaire XY. Elles ne sont ni coplanaires au huit, ni attachées au soleil mobile, au tore ou à l'écran. **°** (l. 15)

**2026-10-02**, [SPEC-DEPLACEMENTS-ET-ANIMATION-CHANTIERS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-DEPLACEMENTS-ET-ANIMATION-CHANTIERS.md)

- \| Circulation \| **Validé** : supprimer les grappes, organiser des files ou des groupes de deux, gérer simplement les collisions et des priorités sur les itinéraires. Pas de moteur de foule. \| (l. 21)
- \| Apparences \| **Validé** : 3 teintes de peau, 5 couleurs de vêtements, 3 couleurs de cheveux, soit 45 combinaisons. \| (l. 22)
- \| Bois seul \| **Validé** : une personne attaque l'arbre à la hache. \| (l. 23)
- \| Bois à deux \| **Validé** : deux personnes tiennent chacune un côté d'une grande scie. \| (l. 24)
- \| Bois à partir de trois \| **Validé** : des binômes scient les arbres et les autres débitent les troncs tombés. La table de répartition ci-dessous est validée. \| (l. 25)
- \| Pierre à dix \| **Validé** : 5 piocheurs, 3 débiteurs et 2 manutentionnaires. Les derniers déplacent les blocs vers les débiteurs puis remplissent les paniers de graviers. \| (l. 26)
- \| Pierre à effectif réduit \| **Validé** : table progressive ci-dessous jusqu'à 5/3/2 à dix. \| (l. 27)
- \| Effectifs visibles \| **Validé** : conserver les participants du chantier observé ; réduire d'abord le détail des animations éloignées. \| (l. 28)
- **Validé par Tristan** : préserver les dates serveur et accepter un décalage de présentation sur toute la séquence : attente de sortie → aller → installation → travail → chargement → retour → entrée. Un personnage n'effectue pas un geste de travail avant son arrivée visuelle. Le temps de geste montré peut être plus court que le travail métier lorsque l'aller a pris du retard ; ce raccourcissement visuel ne change ni énergie ni production. Le crédit peut précéder l'entrée des derniers représentants. Le panneau expose toujours l'état serveur. (l. 134)
- **Répartition validée**, conservant au moins une personne au débitage à partir de trois : (l. 148)
- \| 1 \| 1 à la hache \| Gestes alternés par cette personne \| (l. 152)
- \| 2 \| 1 binôme à la scie \| Gestes alternés ensuite par le binôme \| (l. 153)
- \| 3 \| 1 binôme \| 1 personne \| (l. 154)
- \| 4 \| 1 binôme \| 2 personnes \| (l. 155)
- \| 5 \| 2 binômes \| 1 personne \| (l. 156)
- \| 6 \| 2 binômes \| 2 personnes \| (l. 157)
- \| 7 \| 2 binômes \| 3 personnes \| (l. 158)
- \| 8 \| 3 binômes \| 2 personnes \| (l. 159)
- \| 9 \| 3 binômes \| 3 personnes \| (l. 160)
- \| 10 \| 3 binômes \| 4 personnes \| (l. 161)
- **Répartition validée pour les autres effectifs** : (l. 173)
- \| 1 \| 1, alternant les trois tâches \| 0 \| 0 \| (l. 177)
- \| 2 \| 1 \| 1, assurant aussi le transport \| 0 \| (l. 178)
- \| 3 \| 1 \| 1 \| 1 \| (l. 179)
- \| 4 \| 2 \| 1 \| 1 \| (l. 180)
- \| 5 \| 2 \| 2 \| 1 \| (l. 181)
- \| 6 \| 3 \| 2 \| 1 \| (l. 182)
- \| 7 \| 3 \| 2 \| 2 \| (l. 183)
- \| 8 \| 4 \| 2 \| 2 \| (l. 184)
- \| 9 \| 4 \| 3 \| 2 \| (l. 185)
- \| 10 \| 5 \| 3 \| 2 \| (l. 186)
- **Garantie validée par Tristan** : conserver tous les participants du chantier observé, notamment la composition pierre 5/3/2. (l. 208)
- Réduire le nombre de figures requiert un nouvel accord produit explicite ; ce n'est pas une réponse automatique à une baisse de fluidité. (l. 208)
- **Effectifs visibles validés** : conserver tous les participants du chantier observé, dégrader d'abord le détail des animations éloignées ; aucune réduction automatique de la composition 5/3/2. (l. 246)
- **Répartitions des rôles validées** : les deux tables sont retenues, notamment bois à quatre = un binôme et deux débiteurs, bois à dix = trois binômes et quatre débiteurs, pierre à dix = 5/3/2. Les rotations sur les postes sont une adaptation technique proposée lorsque l'espace manque ; elles conservent les rôles et doivent rester lisibles en recette. (l. 247)

**2026-10-02**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- Ouvertures, décision révisée en recette : tapées/linteaux en pierre, utilisant la même géométrie chanfreinée que les blocs de maçonnerie. Chaque fenêtre reçoit en façade un encadrement de fines planchettes en bois sur les deux montants et le haut ; la tablette en bois ferme le cadre en bas et déborde dedans/dehors comme précédemment. Pas de tablette bloquant les portes. Fil du bois des planchettes tourné de 90°. Parquet intérieur au rez-de-chaussée, planches à joints décalés, fusionné au lot bois et limité au volume intérieur des murs. **°** (l. 121)
- **Validé par Tristan** : dimensions multiples des pierres, calepinage cohérent aux angles, toiture adaptative ; hôtel de ville sur 1 × 2 cellules avec entrée sur le grand côté. La factory doit prendre en compte l'emprise, la taille relative aux cellules, le placement dans celles-ci, le nombre de modules L × l, la face d'entrée, le nombre d'étages, les fenêtres par étage et les murets de bordure avec ouverture alignée sur l'entrée. La faisabilité des balcons est à étudier. (l. 137)
- Le toit à deux pans, les fermes ouvertes, la charpente, le plafond plat et le foin ont été validés visuellement. La factory reprend ces éléments et leurs proportions, pas leurs dimensions absolues. Pierre claire aux coins légèrement adoucis ; porte de bois à renfort Z ; fenêtres ouvertes ; aucun piédestal ni préau. **°** (l. 139)

**2026-10-02**, [SPEC-JARDINS-PARCELLES-FUSION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-JARDINS-PARCELLES-FUSION.md)

- Animation validée et implémentée : sur chaque parcelle, le jardinier parcourt les trois rangs en S, avec deux demi-tours arrondis. Le parcours reste contenu dans la parcelle, commence et finit au centre pour raccorder les trajets. (l. 15)

**2026-10-03**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- Intégration du campus acceptée le 3 octobre : `buildUniversity` compose désormais les trois départements validés, le terrain herbeux 5 × 6 (grain/mipmaps), sept arbres et les monuments scientifiques existants, aussi bien en atelier que dans le jeu. (l. 85)
- L'Université de recette d'Aube a été agrandie puis retirée sur demande de Tristan : l'emplacement ne convenait pas aux chemins. Les 30 cases sont libérées, connaissances conservées ; modèle disponible en atelier et pour les prochaines constructions, pas de réimplantation automatique. Validation graphique du placement en jeu différée, aucun test exécuté pendant cette passe. **°** (l. 85)

**2026-10-06**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- **Direction validée** : deux niveaux, séparation longitudinale de l’étage entre un long balcon couvert en bois et une salle en petites pierres. Rez-de-chaussée sur 1 × 2 cases ; (l. 7)
- À l’étage : aucune porte, baies étroites et hautes des Mathématiques avec verre dépoli ; plafond abaissé de 1,68 à 1,26. **°** (l. 9)
- Dernière direction demandée : salle à toit plat ; terrasse seule couverte par trois demi-fermes utilisant la géométrie et les sections du kit, avec entrait, arbalétrier, montant et contrefiche. Tasseaux transversaux très sombres, espacés, posés au-dessus ; (l. 11)
- Sur la dalle de la salle, Tristan demande finalement la salle vitrée des Mathématiques avec son toit. (l. 13)
- Tristan valide la vitrine sur toute la façade arrière du RDC, prolongée dans l’angle arrondi. (l. 25)
- Apparence validée et intégrée au village pour le niveau 2, avec ou sans layout factory, ainsi que dans les miniatures. Le générateur procédural local conserve horloge et braseros animés ; niveau 1 et capacités économiques inchangés. Les mentions « factory uniquement » ci-dessus décrivent les étapes historiques de la maquette. (l. 27)
- **Demandé** par Tristan : atelier ouvert sur 2 × 2 cases, mur rectangulaire au fond et charpente habituelle du kit, pignon côté ouvert. (l. 33)

**2026-10-06**, [SPEC-OPTIMISATION-RENDU-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-OPTIMISATION-RENDU-BATIMENTS.md)

- **Validé par la demande** : perte de qualité des reflets du dépoli autorisée ; simplification géométrique et regroupement autorisés par « commit push puis fais les optimisations ». L'introduction automatique à la connexion est retirée à la demande suivante. (l. 15)

**2026-10-07**, [SPEC-OPTIMISATION-RENDU-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-OPTIMISATION-RENDU-BATIMENTS.md)

- **Validé le 7 octobre** : le verre transparent à léger voile (alpha .22) est accepté. Tristan autorise ensuite des optimisations ciblées et mesurées. La tranche conserve ce rendu, la géométrie et la résolution : instances natives pour les sols, surfaces par stade et marqueurs des jardins ; regroupement des pièces statiques de chaque scierie par matériau. Chaque parcelle et bâtiment conserve son identité, sa sélection et son cycle de vie. Aucun gel global de scène/matériaux, nouveau LOD ni changement de moteur. (l. 21)
- Cette extension, autorisée par Tristan, remplace le seuil propre au campus de la section 6. Les réglages restent **dans le Laboratoire DEV**, avec sauvegarde locale, conformément à sa réponse explicite. (l. 125)

**2026-10-08**, [GEOGRAPHIE-MONDE-2026-10-08](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/GEOGRAPHIE-MONDE-2026-10-08.md)

- Suite au « ouep on part là dessus », tranche bornée sur le rendu des candidats r9 existants. (l. 245)

**2026-10-08**, [KIT-TERRAIN-PROTOTYPE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/KIT-TERRAIN-PROTOTYPE.md)

- La référence du 8 octobre remplace les essais de pavés, cubes, joints et rochers par case. La grille reste logique ; elle ne définit plus le contour visuel des roches. **°** (l. 3)
- Pas de murs verticaux ou plateformes carrées générés automatiquement aux limites des cases. **°** (l. 12)

**2026-10-08**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Les plateaux restent plats. Le rendu et les règles de marée/cascade restent partagés. Les aperçus r4 déjà prêts sont conservés. **°** (l. 19)
- Tranche autorisée : améliorer la lecture des berges et des formations en préservant les récifs appréciés. (l. 272)

**2026-10-09**, [TERRAIN-TEMOIN-T1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/TERRAIN-TEMOIN-T1.md)

- À la demande de Tristan, la variante s'ouvre avec une eau au niveau 0. (l. 126)

**2026-10-10**, [CADRAGE-CARTE-ATLAS-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/CADRAGE-CARTE-ATLAS-RC1.md)

- **Direction artistique validée ; atlas interactif recetté, installation jouable encore à raccorder.** (l. 3)
- Image produite avec l'outil intégré imagegen, à partir d'une capture du terrain RC1. Parchemin clair, eau bleu délavé, contours à l'encre brune, relief hachuré, bosquets de symboles et petits bourgs. Les villages et repères numérotés de cette illustration sont des exemples de composition, pas des positions validées par le serveur. La reconstruction géographique part du JSON RC1 approuvé. **°** (l. 9)
- La carte d'accueil vise un affichage 2D léger. **°** (l. 28)

**2026-10-11**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- Retouche du 11 octobre demandée par Tristan : le tailleur achevé porte le tag transparent « Perlin! » avec le chat rouge sur la face extérieure du mur du fond (+Z local, opposée à la cour ouverte). (l. 31)

**2026-10-11**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- **Comparaison visuelle courante du 11 octobre 2026 :** après validation visuelle des raccords pavés par Tristan, le réseau automatique passe en **terre, sans trottoirs**, largeur **4 subdivisions** conservée. La terre est légèrement surélevée (+0,015 unité Babylon au-dessus du terrain, base enfouie) pour évoquer un chemin compacté. Tristan valide ce léger relevé le 11 octobre : il est conservé. (l. 22)
- Le profil pavé ci-dessus reste disponible pour la voirie manuelle ; la refonte en surfaces texturées reste différée. **°** (l. 22)

**2026-10-12**, [SPEC-DEPLACEMENTS-ET-ANIMATION-CHANTIERS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-DEPLACEMENTS-ET-ANIMATION-CHANTIERS.md)

- \| Conséquences des attentes \| **Validé, révisé le 12 octobre** : décalage visuel accepté, économie inchangée ; une attente active ne reconstruit plus les représentants observés. Retrait borné des missions obsolètes et reconstruction initiale/après absence longue, sans double incarnation. \| (l. 31)
- **Temps visuel validé, révisé le 12 octobre** : décalage accepté, attente visible sans repositionnement en scène suivie, retrait borné des fins obsolètes, économie inchangée et aucune double incarnation. (l. 245)

**2026-10-12**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- rondins avec écorce confirmés, apparences finales à valider. Aucun stock ou mécanisme économique ajouté. (l. 3)

**2026-10-12**, [SPEC-FACTORY-MATIERES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-MATIERES.md)

- Tristan demande de réutiliser la factory pour designer Pierre brute, Pierre taillée, Bois brut, Rondins et Bois d’œuvre. Il confirme les **rondins avec écorce**. (l. 9)

**2026-10-18**, [SPEC-MARCHE-JOUEURS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-JOUEURS.md)

- Les villageois sont **visibles pendant leur déplacement**. Leur représentation suit la mission serveur ; l’animation ne déclenche aucun transfert économique. (l. 29)

**2026-10-19**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- Les repères des ressources exploitables sont des traits circulaires très fins aux bords adoucis : gris pour la pierre, bruns pour le bois, orange pour les carottes. À la sélection, le même halo passe progressivement de sa couleur au blanc en **500 ms**, puis son opacité décroît jusqu’à zéro pendant **1 000 ms**. **°** (l. 64)

**2026-11-11**, [AUDIT-RENDU-MOUVEMENT-2026-11-11](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/AUDIT-RENDU-MOUVEMENT-2026-11-11.md)

- **Braseros fantômes (`61f14f9`) : validé par Tristan le 11 novembre.** Les flammes restent dans les niches du marché et sur le tailleur de pierre après un déplacement de plusieurs chunks. (l. 135)

**2026-12-23**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- **Demandé** par Tristan : intercaler la nouvelle scierie avant l'hôtel de ville ; les trois niveaux de l'[étude du 28 octobre](https://github.com/NazzTazz/Arbestra/tree/etude/scierie-factory/blender-elements/scierie) lui paraissaient trop proches. Neuf modèles en trois familles ont été proposés dans l'atelier (commit `99dba00`). **Choisi par Tristan** : « B1 C2 B3 ». Les six autres sont retirés du code. (l. 49)
- **Intégré au jeu, validé** (recette de Tristan, 23 décembre) : village, aperçu de pose, vignettes et vue Régions. Apparence seule : coûts, production, durées, emprise d'une case et données inchangés ; les scieries existantes prennent la nouvelle apparence de leur niveau. (l. 57)
- Les travaux sont animés et les ailes du moulin tournent selon le vent, **validés le 23 décembre** ([chantiers animés](SPEC-CHANTIERS-ANIMES-2026-12-23.md) §9). Pas d'ombre de contact, qui dessinait un disque sur la cour. (l. 57)

## État à vérifier

**2026-09-23**, [SPEC-PASSE-GRAPHIQUE-PRISE-EN-MAIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-PASSE-GRAPHIQUE-PRISE-EN-MAIN.md)

- Conserver la grille hors construction telle que corrigée par Tristan ; elle n'est pas un chantier de cette passe. (l. 15)

**2026-10-02**, [SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)

- Dernier retour humain : grille parasite disparue ; après correction terre/jardins, Tristan dit « C'est beaucoup mieux ». Cela valide une amélioration, pas une absence universelle de défauts. (l. 54)

**2026-10-08**, [GEOGRAPHIE-MONDE-2026-10-08](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/GEOGRAPHIE-MONDE-2026-10-08.md)

- Une prochaine recette doit rendre les domaines/niveaux d'eau continus et donner aux affleurements des formes dominantes plus marquées, en conservant les récifs appréciés. **°** (l. 276)

**2026-10-08**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Correction organique r5 : remplacer les corridors rectilignes par des courbes réellement creusées, avec largeur progressive dans l’intervalle 5–8 cases et têtes arrondies. **°** (l. 19)

**2026-10-12**, [SPEC-FACTORY-MATIERES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-MATIERES.md)

- Les autres formes ci-dessous constituent une première proposition visuelle, pas une validation produit acquise. **°** (l. 9)

## Remplacées depuis

**2026-10-02**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- **Ajout validé par Tristan** : la factory propose des représentations intermédiaires de travaux entre les niveaux métier d'un bâtiment, destinées plus tard à animer les investissements. Cette première tranche fournit un seul état intermédiaire par transition prise en charge, en plus des états achevés de départ et d'arrivée. Aucun nouveau mécanisme économique d'investissement n'est introduit. (l. 143) *Remplacée par : chantiers animés du 23 décembre (ligne 250)*

**2026-10-06**, [SPEC-FACTORY-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-FACTORY-BATIMENTS.md)

- **Aspect validé par Tristan**, puis intégré au village comme bâtiment décoratif. (l. 43) *Remplacée par : bâtiment de transformation constructible (migration 031)*

**2026-10-07**, [SPEC-OPTIMISATION-RENDU-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-OPTIMISATION-RENDU-BATIMENTS.md)

- **Nouvelle tranche autorisée le 7 octobre : LOD du campus en Village.** Deux représentations pour les niveaux 1–3, achevés/travaux ; détail existant conservé, maçonnerie distante simplifiée et pièces regroupées par matériau. Critère de bascule : diamètre projeté de la sphère du campus sous 320 pixels de rendu. Voir le choix technique ci-dessous et le [rapport de mesures](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/old/AUDIT-RENDU-3D-2026-10-07.md#lod-du-campus-dans-la-vue-village). (l. 23) *Remplacée par : section 7 (LOD généralisé, seuils 45/28)*

**2026-10-08**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Sites de pierre plus prononcés en volumes facettés, visibles dans le preview ; gisements exploitables/quantités à intégrer ultérieurement. **°** (l. 26) *Remplacée par : formations intégrées au terrain (r9) puis gisements RC1 de 2 000 pierres*

**2026-10-11**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- **Arbitrage du 11 octobre 2026, validé par Tristan :** toutes les routes automatiques utilisent désormais **Pierre 1** (comparaison visuelle demandée après Pierre 2), chaussée de **4 subdivisions**, trottoirs/bordures activés (2 subdivisions par côté). Cela comprend les branches de ressources. (l. 20) *Remplacée par : terre sans trottoirs (ligne 22)*

# Décisions : Technique et exploitation

Décisions recopiées mot pour mot depuis les specs livrées, avant leur retrait de `main` le 29 décembre 2026. Elles disent **pourquoi** ; le code et [`architecture/`](architecture/README.md) disent **comment c'est** aujourd'hui, et le [changelog](CHANGELOG-ALPHA.md) quand c'est arrivé.

- **°** : le document n'attribue pas explicitement la décision à Tristan.
- Les dates sont celles des documents. En cas de désaccord, la décision la plus récente l’emporte.
- Le classement (en vigueur, à vérifier, remplacée) vient d’une relecture du 29 décembre 2026 ; chaque règle n’a pas été vérifiée dans le code.

## En vigueur

**2026-09-05**, [SPEC-TERRA-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRA-2026-09-05-habitants-et-recolte.md)

- Les capacités de qualifications, captivité et incarnation future restent documentées seulement. Ne pas créer des tables vides « au cas où ». **°** (l. 202)

**2026-09-05**, [Sol-Brief-exploit](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/architecture/Sol-Brief-exploit.md)

- Le client peut demander une action ; il ne décide jamais de la quantité restante, du rendement, de la distance autorisée ou de l’identité du gisement. **°** (l. 76)

**2026-09-07**, [SPEC-COFFRE-JOURNAL-ORACLE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COFFRE-JOURNAL-ORACLE.md)

- **Statut : clôturée.** Coffre, crédit unique, accomplissement PostgreSQL, journal et célébration sont validés et publiés dans `38b801a` **°** (l. 5)

**2026-10-01**, [SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-COSMOLOGIE-TORE-SOLEIL-CHAT.md)

- La grille conserve sa métrique conventionnelle de gameplay, même si les longueurs physiques sur le tore varient entre extérieur et intérieur. Aucun calcul de gravitation n'est demandé. **°** (l. 101)

**2026-10-01**, [SPEC-STREAMING-TERRAIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-STREAMING-TERRAIN.md)

- Les requêtes exigent une session et un accès au monde via un village possédé. **°** (l. 63)
- Utiliser un navigateur à cadence normale : le mode automatisé actuel limité à 5 FPS ne prouve pas la fluidité. **°** (l. 187)

**2026-10-02**, [SPEC-CHANTIERS-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)

- \| Absence du joueur et retard serveur A1 \| **Validé** : continuité pendant déconnexion ; seuls les lots déjà engagés ont des échéances rattrapables, les nouveaux départs sont admis au temps serveur réel. \| Un retard serveur ralentit les nouveaux départs ; aucun droit au stock n'est inventé dans le passé. Aucun rattrapage rétroactif des départs pendant une panne. \| (l. 57)

**2026-10-02**, [SPEC-DEPLACEMENTS-ET-ANIMATION-CHANTIERS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-DEPLACEMENTS-ET-ANIMATION-CHANTIERS.md)

- Hors scope : physique rigide, navigation libre mondiale, moteur de foule, nouveau pathfinder, individus en DB, qualifications, économie des outils, accidents, combat, transport inter-villages et refonte des routes. Aucun colis décoratif ne devient une entité métier autonome. **°** (l. 76)

**2026-10-02**, [SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-SOL-2026-10-02-CLOTURE-RECOLTE-BOIS.md)

- Ordre accepté par Tristan : finir et livrer proprement le lot graphique actuel, puis compléter la première récolte et ajouter la coupe de bois. Ne pas ouvrir marché, TRY, population/humeur, combat ou effets agricoles de la météo dans cette tranche. (l. 17)
- Les cohortes sont les entités simulées ; les personnages Babylon restent des représentants visuels. (l. 24)

**2026-10-05**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- Une **case à cocher dans le drawer DEV** active les deux ateliers (correction explicite de Tristan pendant l’implémentation, 5 octobre 2026). Le réglage est conservé côté serveur par monde, modifiable par un membre authentifié uniquement sur le serveur de développement. (l. 232)

**2026-10-07**, [SPEC-GUI-HUD-MODES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-GUI-HUD-MODES.md)

- Correctif du 7 octobre, après contre-recette : **cible validée par Tristan : départ en moins de 1 000 ms après le relâchement**, hors délais voulus par le gameplay. (l. 275)

**2026-10-07**, [SPEC-WORLD-GENERATOR-ALPHA](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-WORLD-GENERATOR-ALPHA.md)

- Après ouverture, interdire remplacement/régénération globale. Les tranches initiales exposent les aménagements locaux du spawn serveur. **°** (l. 125)
- Pour Aube et les autres mondes habités, préserver terrain, villages, stocks, gisements et autorisations. **°** (l. 127)

**2026-10-09**, [TERRAIN-TEMOIN-T1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/TERRAIN-TEMOIN-T1.md)

- Référence de données : `apps/world-web/public/studies/t1-alpha512-rc1.json`, manifeste et couverture homonymes ; SHA256 `de165c395c26eb70572a4370d9a537661e9eaf78b477e1694cfda283418702a4`. Copie exacte de la variante après correction de pierre (28 groupes / 177 rochers, 15 029 arbres). Eau de preview : niveau 0. Les scripts de régénération ne ciblent pas RC1. **°** (l. 5)

**2026-10-10**, [IMPLEMENTATION-INSTALLATION-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/IMPLEMENTATION-INSTALLATION-RC1.md)

- Lecture d’arrivée : compte authentifié, monde RC1 ouvert/prêt, géographie et modifications locales publiques ; dépôts sérialisés à null, occupations dynamiques vides. **°** (l. 52)
- Le diagnostic spécialisé adapte les règles RC1 (nettoyage gratuit, voisins, territoires) à cet aperçu ; il ne possède ni caméra ni moteur de scène. **°** (l. 90)

**2026-10-11**, [SPEC-INFRASTRUCTURE-VOIRIE-ATELIER](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-INFRASTRUCTURE-VOIRIE-ATELIER.md)

- **Repère de réactivité demandé le 11 octobre :** environ **500 ms** entre relâchement et portion visible. Tristan précise ensuite que ce chiffre donne un ordre de grandeur : les optimisations SQL et de trafic suffisent pour la présente livraison, sans en faire un seuil bloquant ni une garantie acquise en production. (l. 3)

**2026-10-12**, [SPEC-EXPEDITIONS-RC1-ASYNCHRONES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-EXPEDITIONS-RC1-ASYNCHRONES.md)

- **Validé par Tristan :** garder l'API légère et réactive, déléguer les calculs coûteux à des workers asynchrones et transmettre le résultat au client par SSE. Pour les expéditions d'un même village : **ordre de réception, sans réservation de cartographe pendant le calcul ; disponibilité vérifiée au départ réel**. (l. 9)
- **Choix techniques de cette spec :** pool CPU TypeScript persistant et borné, intentions/reçus PostgreSQL, calcul hors transaction et admission transactionnelle courte, réveil SSE par LISTEN/NOTIFY avec rattrapage durable. Rust reste une optimisation ultérieure soumise à mesure. **°** (l. 11)
- La navigation a vocation à être utilisée ensuite pour rejoindre un combat et acheminer des ressources entre joueurs. **La première intégration métier est l'expédition ; le moteur géométrique ne dépend pas de la science.** Cette séparation fait partie des critères de livraison de la tranche. **°** (l. 19)

**2026-10-15**, [SPEC-NOC-V1-1-DIAGNOSTIC-HTTP](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-NOC-V1-1-DIAGNOSTIC-HTTP.md)

- **Validé dans la session :** monolithe Fastify/PostgreSQL, contrats partagés, accès par UUID de compte, consultation uniquement, aucune donnée fictive, préservation des mondes. La demande « implémente la spec » autorise cette tranche bornée. (l. 11)
- **Périmètre retenu :** diagnostic HTTP local au processus, seuil initial de lenteur de 2 secondes, conservation bornée en mémoire et journalisation corrélée disponible en développement comme en production. Les valeurs et règles ci-dessous définissent la cible acceptée ; leur vérification demeure distincte de cette acceptation. Aucun arbitrage de gameplay ni choix produit bloquant n’est identifié. **°** (l. 13)
- **Les règles de statut V1 restent conservées.** Une réponse 5xx suffit actuellement à dégrader la fenêtre. Le seuil de lenteur proposé sélectionne des observations ; il ne devient pas un nouvel objectif de disponibilité ou une règle de dégradation implicite. **°** (l. 55)

**2026-10-15**, [SPEC-NOC-V1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-NOC-V1.md)

- Console `admin.arbestra.world`, intégrée au monolithe : React dans `apps/admin-web`, endpoints Fastify dans `modules/admin`, contrats partagés. Consultation de toute l'installation et navigation monde → village/compte → activité → diagnostic. Aucun changement de ressources, bâtiments, monde ou activité depuis le NOC. Les quatre espaces sont Infrastructure/Overview, Mondes, Comptes/support et Administration future. (l. 7)
- Liste explicite `ADMIN_ACCOUNT_IDS` d'UUID de comptes préexistants maîtrisés ; vide signifie refus par défaut. Aucune élévation par adresse email. **°** (l. 21)

**2026-10-16**, [SPEC-OUVERTURE-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-OUVERTURE-RC1.md)

- Aucun privilège n'est attribué à l'auteur, aucune autorisation par email et aucun endpoint de création publique n'est ajouté. **°** (l. 9)
- Le compte existant de Tristan sera utilisé en alpha ; Tristan choisit de s'inscrire lui-même en staging. (l. 11)
- Aucun reset de base. **°** (l. 13)

**2026-10-17**, [SPEC-NOC-OBSERVATION-VILLAGE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-NOC-OBSERVATION-VILLAGE.md)

- **Périmètre retenu par le feu vert d’implémentation :** consultation uniquement, caméra libre ou suivie, fil de commandes serveur, collecte éphémère pendant une observation active, information visible du joueur. (l. 15)
- **Hors scope :** prise de contrôle, connexion sous l’identité du joueur, replay vidéo, partage public, enregistrement permanent des déplacements, capture du DOM ou du clavier, copie des menus et du curseur, réparation économique et refonte des sciences. **°** (l. 17)

**2026-10-18**, [SPEC-ECONOMIE-MATIERES-TRANSFORMATION](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ECONOMIE-MATIERES-TRANSFORMATION.md)

- **Recette visuelle acceptée par Tristan le 18 octobre ; commit, push et publication alpha/staging autorisés. (l. 11)

**2026-10-18**, [SPEC-MARCHE-JOUEURS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-MARCHE-JOUEURS.md)

- Le devis commercial privilégie un témoin de passage sur la grille de centres de cases, certifié segment par segment avec les règles physiques existantes, puis conserve la recherche au huitième de case pour les passages fins. Cette première recherche est dirigée vers le but ; elle ne garantit pas le trajet globalement le moins coûteux. **°** (l. 25)

**2026-10-19**, [SPEC-CHANTIERS-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)

- Tristan autorise l'optimisation des lectures et des recherches, avec caches géométriques. La tranche conserve les trajets physiques, quantités, seuils, coûts, permissions et ordre des verrous. Aucun cache de stock, d'énergie, de droits ou de réponse village ; aucun changement de schéma. (l. 35)

**2026-10-19**, [SPEC-TERRAIN-SOMMETS-PARTAGES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRAIN-SOMMETS-PARTAGES.md)

- **Déployée sur alpha/staging, recette Tristan acceptée.** Release terrain `317cc93`, puis conversion `51755ac` et tags `alpha-2026.10.19.2` / `staging-2026.10.19.2`. Migration additive 048 appliquée dans les deux environnements. Monde alpha converti sous sauvegarde : six comptes, six villages et empreintes de 72 tables métier conservés. Staging était déjà vide : activation directe, compte conservé, sans reset. L’extension progressive à huit cases accompagne la publication. Résultats opératoires et limites de recette dans le handoff. (l. 3)
- Le traitement des plateformes historiques incompatibles reste une décision distincte ; aucun déplacement de bâtiment ni changement de fondation n’est implicitement autorisé. **°** (l. 13)
- Pour la conversion alpha demandée le 19 octobre, conserver la hauteur d’appui réelle des bâtiments : le rendu prend le maximum des centres de leur emprise. Les universités et tailleurs existants reçoivent une plateforme plane à cette hauteur inchangée ; **°** (l. 61)
- aucune conversion implicite au démarrage ni à la lecture. **°** (l. 63)

**2026-10-28**, [ETUDE-BOIS-MODELE-SERVEUR-2026-10-28](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/ETUDE-BOIS-MODELE-SERVEUR-2026-10-28.md)

- Demandée par Tristan : « re-spécifier si besoin le bois ; il y a beaucoup de problèmes avec les arbres, s'il faut modifier quelque chose autant le faire dès maintenant ». (l. 5)

**2026-11-10**, [DIAGNOSTIC-NAVIGATION-2026-10-31](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/DIAGNOSTIC-NAVIGATION-2026-10-31.md)

- **Décisions de game design** (tranchées le 10 novembre, [décisions 7 à 11](DECISIONS-NAVIGATION-2026-10-31.md#décisions-de-game-design-du-10-novembre-2026)) : sort d'un trajet engagé devenu impraticable (continuer, se re-router, s'arrêter, échouer) ; les routes accélèrent-elles ou attirent-elles seulement ; lignes de désir observées ou calculées ; effet économique d'un bâtiment inaccessible ; profils par entité (piéton, charrette, convoi, armée). **°** (l. 90)

**2026-12-03**, [IMPLEMENTATION-ATLAS-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/IMPLEMENTATION-ATLAS-RC1.md)

- Mise à jour du 3 décembre 2026 : ces deux fichiers et `periodic-lines.ts` ont été supprimés sur décision de Tristan ([dette technique](DETTE-TECHNIQUE.md)). (l. 44)

**2026-12-25**, [SPEC-PATHFINDING-HIERARCHIQUE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-PATHFINDING-HIERARCHIQUE.md)

- **Remplacé le 25 décembre 2026** par la [grille du sol](SPEC-TRAJETS-ENTRE-VILLAGES-2026-12-25.md) : le serveur n'appelle plus cette recherche. Son code et ses tables seront supprimés par la tranche 2. **°** (l. 3)

## Décidé, pas livré

**2026-10-15**, [SPEC-NOC-V1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-NOC-V1.md)

- CRUD administratif, sanctions, invitations, maintenance et mutations de monde ; collecte multi-hôtes, historique longue durée, alerting externe, refonte des mécanismes de synchronisation. Les espaces futurs expliquent leur indisponibilité sans boutons simulant une action. **°** (l. 60)

## État à vérifier

**2026-09-05**, [SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS.md)

- La validation visuelle reste à Tristan selon sa demande explicite ; ne pas lancer Playwright pour valider les animations. (l. 26)

**2026-09-05**, [Sol-Brief-exploit](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/architecture/Sol-Brief-exploit.md)

- Ne construis pas de système général de streaming mondial. **°** (l. 260)

**2026-09-23**, [SPEC-PASSE-GRAPHIQUE-PRISE-EN-MAIN](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-PASSE-GRAPHIQUE-PRISE-EN-MAIN.md)

- Aucun changement de génération, de base de données, de contrat, de constructibilité ou de règle économique. Pas de nouvelle eau inventée autour de la clairière, pas d'entités décoratives persistantes, pas de refonte des bâtiments ni du contenu du HUD. **°** (l. 20)

**2026-10-02**, [SPEC-CHANTIERS-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-CHANTIERS-EXPLOITATION-GISEMENTS.md)

- Les règles de gameplay marquées « validé » sont figées ; les modalités visuelles proposées attendent sa recette. (l. 3)
- Les détails visuels restent à recetter et les bornes techniques à définir ; aucun feu vert d'implémentation n'est déduit de ces arbitrages. (l. 63)
- Pas d’e2e pour l’instant selon Tristan, recette visuelle humaine ; suite générale avant commit selon instruction courante. (l. 197)

**2026-10-06**, [SPEC-OPTIMISATION-RENDU-BATIMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-OPTIMISATION-RENDU-BATIMENTS.md)

- **Hors scope** : économie, gameplay, migrations, changement d'emprises/ouvertures, réduction de la couverture terrain, nouvelle mécanique, refonte du streamer, modification des effets du tore. **°** (l. 27)
- Critère de fluidité conservé : plafond normal 45 FPS et objectif de P95 ≤ 40 ms du parcours stabilisé sur matériel de référence. **°** (l. 104)

**2026-10-12**, [IMPLEMENTATION-EXPEDITIONS-RC1-ASYNCHRONES](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/IMPLEMENTATION-EXPEDITIONS-RC1-ASYNCHRONES.md)

- Aucun nouveau HUD, Rust, combat, commerce ni foule. **°** (l. 9)

**2026-10-16**, [SPEC-OUVERTURE-RC1](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-OUVERTURE-RC1.md)

- Hors périmètre : back-office de création de mondes, qualification générale des terrains v3, accès opérateur au générateur ou au NOC, import du monde de développement et augmentation des capacités du VPS. **°** (l. 15)

**2026-10-18**, [SPEC-EXTENSION-VILLAGE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-EXTENSION-VILLAGE.md)

- Aucun déploiement alpha/staging demandé dans cette clôture. **°** (l. 3)

**2026-10-18**, [SPEC-PATHFINDING-HIERARCHIQUE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-PATHFINDING-HIERARCHIQUE.md)

- Une mission engagée conserve son chemin complet et ses échéances dans les données métier, indépendamment de toute éviction du cache. Aucun recalcul de cache ne téléporte ses habitants ni ne déplace ses crédits. **°** (l. 46)

## Remplacées depuis

**2026-09-05**, [SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-ASTRA-2026-09-05-EXPLOITATION-GISEMENTS.md)

- **React reste à Tristan.** Fournir les types/callbacks, adaptateur API et une doc de branchement : sélectionner → GET détail → choisir N parmi options → POST → remplacer état village et cible → refresh échéance. Menu minimal : Pierre, disponible/engagé, N, durée, bouton Exploiter, motif refus, travaux en cours. L'agent ne dessine ni ne réécrit les composants/HUD sans instruction ultérieure. La boucle visible complète est acceptée lorsque Tristan a branché cette interface et validé le rendu ; ne pas appeler la seule livraison serveur « parcours joueur complet validé ». (l. 191) *Remplacée par : L'interface est depuis réalisée par les agents*

**2026-09-05**, [SPEC-TERRA-2026-09-05-habitants-et-recolte](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-TERRA-2026-09-05-habitants-et-recolte.md)

- Le product owner réalise l'UI React/HUD. Ne pas modifier `App.tsx`, les composants React ou les styles hors Babylon dans cette tranche. Fournir à la place [le mock-up et le contrat d'intégration](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/old/UI-MOCKUP-2026-09-05-habitants-et-recolte.md) : états, textes indicatifs, commandes HTTP et transitions de snapshot. Le backend, les contrats et la scène Babylon restent dans le périmètre de l'implémentation. (l. 196) *Remplacée par : L'interface est depuis réalisée par les agents*

**2026-10-11**, [IMPLEMENTATION-CONSTRUCTION-INCREMENTALE-2026-10-11](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/IMPLEMENTATION-CONSTRUCTION-INCREMENTALE-2026-10-11.md)

- Direction acceptée par Tristan : commencer par la construction et partager les trames SSE. (l. 5) *Remplacée par : protocole V2 (SPEC-COMMANDES-BORNEES, lot I)*

**2026-10-18**, [SPEC-PATHFINDING-HIERARCHIQUE](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-PATHFINDING-HIERARCHIQUE.md)

- Statut : **implémentation validée localement et déployée en staging et alpha**, autorisée explicitement par Tristan le 18 octobre après rédaction de cette spec. Aucun changement de règle de transport. (l. 7) *Remplacée par : SPEC-TRAJETS-ENTRE-VILLAGES-2026-12-25.md*
- **Orientations demandées en session :** cache évolutif HDV–HDV, persistance PostgreSQL, réutilisation des zones non modifiées, réparation des zones touchées. (l. 15) *Remplacée par : SPEC-TRAJETS-ENTRE-VILLAGES-2026-12-25.md*

**Sans date**, [API-EXPLOITATION-GISEMENTS](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/API-EXPLOITATION-GISEMENTS.md)

- Les menus, le polling React et la validation visuelle restent à Tristan. **°** (l. 3) *Remplacée par : L'interface est livrée par les agents (chantiers, mode Exploitation)*

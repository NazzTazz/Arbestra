# Guide du joueur

Rédigé le 28 décembre 2026 à partir du code. Statut : **proposé, à relire par Tristan**.

C'est la source des réponses de « Demander à l'Oracle » ([spec](SPEC-ORACLE-AIDE-2026-12-28.md)). Il dit seulement ce que le jeu fait aujourd'hui, sans la voix de l'Oracle : l'Oracle met le ton, le guide donne les faits. Une règle qui change dans le code change ici dans la même PR.

## 1. Commencer

- Vous choisissez un emplacement sur la carte du monde, puis vous posez le kit de départ : un hôtel de ville, deux maisons en troncs et deux jardins d'une parcelle.
- Le village commence avec 15 habitants, 2 000 bois brut et 50 carottes.
- L'hôtel de ville se pose en premier. Population et Exploitation s'ouvrent ensuite.
- Pour poser un élément du kit : clic gauche pour poser, R pour tourner. Un kit laissé en route se reprend avec « Kit initial restant ».
- Le village continue quand vous êtes déconnecté : cultures, travaux, repos, recherches et convois avancent sans vous.

Un bon début : récolter les jardins, désigner des arbres et de la pierre, puis construire une scierie et un tailleur de pierres.

## 2. L'écran

- **En haut** : le nom du village, les ressources, les habitants (présents / couchages) et le **Grimoire**, qui garde les moments marquants du village.
- **Les modes** :
  - **Vue libre** : regarder, et ouvrir la fiche d'un bâtiment ;
  - **Constructions** : bâtir, améliorer, tracer des routes, modeler le terrain, détruire ;
  - **Population** : nourrir, faire se reposer, relever les habitants ;
  - **Exploitation** : récolter, couper, extraire, fabriquer, ouvrir le marché.
- **Caméra** : clic droit ou Espace + glisser, molette pour zoomer. Au doigt, deux doigts. V lance un survol, Échap annule l'action en cours.

## 3. Les ressources

| Ressource | D'où elle vient | À quoi elle sert |
|---|---|---|
| Carottes | Jardins | Nourrir les habitants, échanger |
| Bois brut | Arbres | Construire, faire du bois d'œuvre |
| Pierre brute | Gisements | Construire, paver, faire de la pierre taillée |
| Bois d'œuvre | Scierie | Maisons, améliorations |
| Pierre taillée | Tailleur de pierres | Maisons en pierre, hôtel de ville niveau 2 |

Les stocks du village n'ont pas de plafond. Seule une parcelle de jardin est limitée, à 600 carottes.

## 4. Les habitants

- **Arrivées** : le village vise un nombre d'habitants égal à la moitié de ses couchages. Tant qu'il en manque, un habitant arrive chaque minute. Pour grandir, il faut donc des couchages.
- **Couchages** : hôtel de ville 30, maison niveau 1 : 5, maison niveau 2 : 25. Une maison en cours d'amélioration garde ses couchages actuels.
- **Énergie** : de 0 à 10. Une énergie pleine dure 10 heures de travail, ou 22 heures sans rien faire.
- **Repos** : à 0, l'habitant va se reposer tout seul. Un repos complet prend 5 heures, et il ne retravaille qu'une fois l'énergie pleine.
- **Repas** : une carotte rend 1 point d'énergie. Un habitant mange au plus deux fois entre deux repos.
- Un habitant ne part que s'il a assez d'énergie pour toute la mission, retour compris.

En mode Population, trois groupes : **Disponibles**, **Actifs**, **Au repos**. On glisse d'un groupe à l'autre :

- les **carottes** sur un groupe : tous ceux qui peuvent manger mangent, une carotte chacun ;
- **Disponibles** vers **Au repos** : dix habitants au plus vont se reposer ;
- **Actifs** vers **Disponibles** ou **Au repos** : dix habitants au plus seront relevés, à la fin de leur mission en cours.

## 5. Récolter et extraire

Tout se passe en mode Exploitation, onglet **Exploiter** : choisissez Jardins, Bois brut ou Pierre brute, puis touchez une cible ou glissez sur plusieurs. Les ressources sont créditées au retour des habitants.

**Portée** : les arbres et la pierre s'exploitent jusqu'à 16 cases d'un bâtiment du village. Construire plus loin étend cette portée ; le niveau du bâtiment n'y change rien.

**Trajets** : une seconde par case à vol d'oiseau, dans chaque sens. Les routes n'accélèrent pas ces trajets, seulement ceux des convois et des cartographes.

### Jardins
- Une parcelle donne 60 carottes par heure et s'arrête à 600, soit 10 heures.
- Un seul habitant fait la tournée des parcelles choisies, une minute par parcelle.

### Bois
- Un arbre donne 500 bois, par lots de 100. Un lot demande 10 minutes à un habitant, 1 minute à dix.
- **Un arbre coupé ne repousse pas.** Il laisse une souche.
- Un **appui long** bascule entre **coupe** et **défrichage**. Le défrichage prend le bois, puis retire la souche : un habitant, une minute par souche.
- Pour construire sur une case boisée, il faut la défricher entièrement.
- « Annuler » reste affiché 15 secondes après le geste.

### Pierre
- Même rythme que le bois : lots de 100, 10 minutes à un habitant, jusqu'à 10 habitants par lot. Un gisement s'épuise.

### Chantiers
Le bouton **Chantiers** règle les équipes du bois et de la pierre : 8 chantiers au plus dans tout le village, 10 habitants au plus par chantier. Chaque ressource commence avec un chantier de 5 habitants. Un réglage s'applique au prochain départ.

### « Rien ne se passe »
Causes fréquentes : aucun habitant disponible, énergie trop basse, cible hors de portée, aucun chantier ouvert, ou équipe encore en trajet.

## 6. Fabriquer

En Exploitation, onglet **Artisanat**, ou en touchant l'atelier.

| Atelier | Recette | Postes |
|---|---|---|
| Scierie | 25 bois brut → 20 bois d'œuvre | 1, 2 ou 3 selon le niveau |
| Tailleur de pierres | 25 pierre brute → 20 pierre taillée | 3 |

- Un lot demande 10 minutes à un habitant, deux fois moins à deux, trois fois moins à trois.
- On choisit une durée (1, 3 ou 12 heures) et un nombre d'habitants.
- S'il manque de la matière ou des bras, la commande attend. On peut la mettre en pause ou l'annuler ; le lot en cours se termine d'abord.
- On peut avoir plusieurs scieries, mais un seul tailleur de pierres.

## 7. Construire

En mode Constructions, onglet **Bâtiments** : Habitat, Production, Savoir ou Administration. Choisissez un modèle, puis une case.

| Bâtiment | Taille | Niveau 1 | Niveau 2 | Niveau 3 |
|---|---|---|---|---|
| Maison en troncs | 1 case | 25 bois brut · 1 min | 300 bois brut · 2 min | |
| Maison en madriers | 1 case | 25 bois d'œuvre · 1 min | 300 bois d'œuvre · 2 min | |
| Maison en pierre | 1 case | 25 bois d'œuvre, 10 pierre taillée · 1 min | 300 bois d'œuvre · 2 min | |
| Jardin | par parcelle | 50 bois brut · 1 min | | |
| Scierie | 1 case | 50 bois brut · 1 min | 75 bois d'œuvre · 2 min | 113 bois d'œuvre · 4 min |
| Tailleur de pierres | 2 × 2 | 50 bois brut, 25 pierre brute · 1 min | | |
| Université | 5 × 6 | 500 bois brut, 300 pierre brute · 10 min | 1 000 et 600 · 20 min | 2 000 et 1 200 · 40 min |
| Hôtel de ville | 1 × 2 | kit de départ | 500 bois d'œuvre, 120 pierre taillée · 10 min | |

- **Améliorer** : choisissez le même modèle, puis touchez le bâtiment existant. L'hôtel de ville s'améliore depuis sa fiche, en Exploitation.
- **Agrandir un jardin** : choisissez Jardin et glissez depuis un jardin existant.
- **Distance** : à 8 cases au plus d'un bâtiment du village.
- **Refus courants** : case occupée, route à retirer d'abord, arbre ou rocher, terrain en pente, clairière protégée, équipe de passage, ressources insuffisantes.
- L'université et le tailleur de pierres nivellent eux-mêmes leur terrain, gratuitement.
- Les travaux ne mobilisent aucun habitant : les bâtisseurs visibles sont là pour le spectacle.

### Routes et braseros
Onglet **Infrastructure**. Terre battue et gravats sont gratuits. Les pavés coûtent 4 pierre brute par case, et les trottoirs 2 de plus. Convois et cartographes vont plus vite sur une route : 0,7 seconde par case au lieu d'une. Un brasero coûte 2 pierre brute et 1 bois brut. On glisse de case en case, droit ou en biais. Des chemins et des braseros apparaissent aussi tout seuls.

### Terraformation
Onglet **Outils**. Gratuite et immédiate. On prélève une hauteur, on la règle par quart de case, puis on peint. Ctrl+Z ou « Annuler » remet le terrain comme avant. Le terrain ne bouge pas sous un bâtiment, une route, un arbre, un rocher, ni trop loin du village.

### Détruire
Onglet **Outils**. On balaie ce qu'il faut démolir, puis « Démolir ». Dix secondes permettent d'annuler. **Rien n'est remboursé**, et ce que contenait le bâtiment est perdu. L'hôtel de ville ne se démolit pas.

## 8. Le marché

Il ouvre avec l'hôtel de ville niveau 2 : en Exploitation, touchez l'hôtel de ville.

**Entre joueurs**
- Une offre dit ce que vous cherchez, ce que vous donnez et le trajet maximum accepté. Ce que vous offrez est réservé ; annuler avant acceptation vous le rend.
- Une offre s'accepte entière. Vingt offres ouvertes au plus par village.
- **Celui qui accepte fournit les porteurs** : un habitant pour 250 ressources, à une seconde par case (moins sur une route), aller puis retour. L'auteur est livré à l'arrivée du convoi, celui qui accepte est servi à son retour.
- Après 10 minutes sans preneur, l'Oracle reprend l'offre si elle est au moins à son tarif, avec livraison immédiate.

**Chez l'Oracle**
- Échange immédiat et définitif, sans habitants, avec 30 % de commission.
- Valeurs : carotte 0,25 ; bois et pierre bruts 1 ; bois d'œuvre et pierre taillée 1,5. Pour 100 bois brut, l'Oracle donne 70 pierre brute.
- Fabriquer rapporte plus que d'échanger : 100 bois brut donnent 80 bois d'œuvre à la scierie, 46 chez l'Oracle.

## 9. L'université et les cartographes

- Niveaux 1, 2 et 3 : 1, 2 ou 3 programmes en même temps, avec 5, 10 ou 15 habitants.
- Le savoir appartient au joueur dans ce monde ; il ne se perd pas avec le bâtiment.
- Une recherche ne coûte aucune ressource, seulement du temps d'habitants.

| Programme | Travail (à une personne) | Conditions | Ce qu'il apporte |
|---|---|---|---|
| Mathématiques 1 | 10 min | | ouvre Mathématiques 2 |
| Géographie 1 | 10 min | | former des cartographes, relever un lieu connu mais trop loin |
| Mathématiques 2 | 20 min | Mathématiques 1 | ouvre Géographie 2 et Mathématiques 3 |
| Géographie 2 | 20 min | Géographie 1, Mathématiques 2, deux relevés | explorer les terres inconnues |
| Mathématiques 3 | 40 min | Mathématiques 2, deux relevés | |

- Sans les deux relevés, le programme s'arrête à 75 % et reprend quand ils sont rapportés.
- **Former un cartographe** : 10 minutes, avec Géographie 1.
- **L'envoyer** : touchez une ressource inconnue ou trop lointaine, puis « Envoyer un cartographe ». Il lui faut une seconde par case (moins sur une route) et 60 secondes de relevé. Les nouvelles arrivent avec lui, à son retour. S'il est rappelé, il ne rapporte que ce qu'il a vu.

## 10. Les autres villages

On voit leurs bâtiments de l'extérieur et leurs convois. On ne voit ni leurs stocks ni leurs habitants. Le commerce est le seul échange possible entre joueurs.

## 11. Ce qui n'existe pas encore

Armée et combat, monnaie, messages entre joueurs, repousse des arbres, second village, remboursement d'une démolition. L'Oracle répond que cela n'existe pas aujourd'hui, sans promettre de date.

## 12. Ce que l'Oracle ne révèle pas

Il peut taquiner, jamais donner la réponse :

- ce que cache l'hôtel de ville au début de la partie ;
- les yeux dans le noir ;
- ce qui vient après Mathématiques 3 et Géographie 2, et la forme du monde.

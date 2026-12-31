# Guide du joueur

Rédigé le 28 décembre 2026 à partir du code ; interface revue dans le jeu le 29 décembre. Statut : **validé par Tristan le 29 décembre 2026**.

C'est la source des réponses de « Demander à l'Oracle » ([spec](SPEC-ORACLE-AIDE-2026-12-28.md)). Il dit seulement ce que le jeu fait aujourd'hui, sans la voix de l'Oracle : l'Oracle met le ton, le guide donne les faits. Une règle qui change dans le code change ici dans la même PR.

## 1. Commencer

- Vous choisissez un emplacement sur la carte du monde, puis vous posez le kit de départ : un hôtel de ville, deux maisons en troncs et deux jardins d'une parcelle.
- Le village commence avec 15 habitants, 2 000 bois brut et 50 carottes.
- Deux façons de poser le kit : **Village initial** pose tout d'un coup ; **Hôtel de ville** pose d'abord la mairie, puis chaque élément où vous voulez. Vous choisissez aussi votre nom et celui du village.
- Population et Exploitation s'ouvrent une fois l'hôtel de ville posé.
- Pour poser un élément du kit : clic gauche pour poser, R pour tourner. Un kit laissé en route se reprend avec « Kit initial restant ».
- Le village continue quand vous êtes déconnecté : cultures, travaux, repos, recherches et convois avancent sans vous.

Un bon début : récolter les jardins, désigner des arbres et de la pierre, puis construire une scierie et un tailleur de pierre.

## 2. L'écran

- **Barre du bas**, toujours visible, de gauche à droite : le nom du monde et du village ; le bois brut, le bois d'œuvre, les carottes, la pierre brute et la pierre taillée ; les habitants (présents / couchages, et combien sont libres) ; le **Grimoire**, qui garde les moments marquants du village. Toucher les habitants ouvre le mode Population.
- **Les modes**, juste au-dessus, en bas à gauche. En Vue libre, le menu est replié et ne montre que « Vue libre » : touchez-le pour voir les autres. Toucher le mode en cours replie ou déplie son panneau.
  - **Vue libre** : regarder, et toucher l'hôtel de ville, une scierie, le tailleur de pierre ou l'université pour ouvrir sa fiche ;
  - **Constructions** : bâtir, améliorer, tracer des routes, modeler le terrain, détruire ;
  - **Population** : nourrir, faire se reposer, relever les habitants ;
  - **Exploitation** : récolter, couper, extraire, fabriquer, ouvrir le marché.
- **Caméra** : en Vue libre, glisser au clic gauche tourne la vue, au clic droit la déplace, et la molette zoome. Quand un outil se sert du clic, gardez Espace enfoncé pour bouger la caméra. Au doigt, deux doigts pour zoomer et déplacer. En vue région, la carte suit le pointeur ; les chevrons des quatre bords la font aussi défiler, au survol de la souris ou sous un doigt maintenu.
- **Touches** : B ouvre ou quitte Constructions, R tourne un bâtiment à poser, V lance un survol, Échap annule ou ferme.
- **Jour et nuit** : le soleil fait son tour en 12 heures réelles. En Vue libre, menu déplié, une réglette montre le village à une autre heure ; elle ne change que l'éclairage affiché.

## 3. Les ressources

| Ressource | D'où elle vient | À quoi elle sert |
|---|---|---|
| Carottes | Jardins | Nourrir les habitants, échanger |
| Bois brut | Arbres | Construire, faire du bois d'œuvre |
| Pierre brute | Gisements | Construire, paver, faire de la pierre taillée |
| Bois d'œuvre | Scierie | Maisons, améliorations |
| Pierre taillée | Tailleur de pierre | Maisons en pierre, hôtel de ville niveau 2 |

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

Tout se passe en mode Exploitation, onglet **Exploiter** : choisissez Jardins, Bois brut ou Pierre brute, et la caméra va à la cible la plus proche. Touchez ensuite une cible ou glissez sur plusieurs. Les ressources sont créditées au retour des habitants.

**Portée** : les arbres et la pierre s'exploitent jusqu'à 16 cases d'un bâtiment du village. Construire plus loin étend cette portée ; le niveau du bâtiment n'y change rien.

**Trajets** : une seconde par case à vol d'oiseau, dans chaque sens. Les routes n'accélèrent pas ces trajets, seulement ceux des convois et des cartographes.

### Jardins
- Une parcelle donne 60 carottes par heure et s'arrête à 600, soit 10 heures.
- Un seul habitant fait la tournée des parcelles choisies, une minute par parcelle.

### Bois
- Un arbre donne 500 bois, par lots de 100. Un lot demande 10 minutes à un habitant, 1 minute à dix.
- **Un arbre coupé repousse au même endroit.** Son tronc vidé laisse une souche, qui devient un plant après 2 jours, un arbuste après 8 jours, puis un arbre adulte de 500 bois après 28 jours. Seul l'adulte se coupe.
- **Un tronc abandonné pourrit.** Trois jours après la dernière coupe, son bois est perdu pour tout le monde. Deux jours plus tard, il ne reste que la souche, et la repousse commence. Un nouveau lot fait repartir les trois jours ; un ordre qui attend encore n'y change rien.
- La fiche du bosquet donne l'étape de chaque arbre, le jour où un tronc pourrira et celui où un arbre sera adulte.
- Un **appui long** bascule entre **coupe** et **défrichage**. Le défrichage prend le bois, puis retire la souche : un habitant, une minute par souche. Il retire aussi les troncs pourris, les plants et les arbustes. **Rien ne repousse à cet endroit.**
- On coupe jusqu'à 16 cases d'un bâtiment du village, mais on ne défriche que jusqu'à 8 cases. Sans cercle au pied, un arbre est hors d'atteinte.
- En coupe, un **cercle bleu** marque un arbre trop loin : il faut d'abord qu'un cartographe relève le lieu (Géographie 1). Touchez-le pour l'y envoyer.
- Un plant ou un arbuste promis au défrichage qui devient adulte avant l'arrivée des habitants reste debout. L'Oracle vous le dit une fois, comme pour un tronc qui a pourri avant d'être fini.
- Pour construire sur une case boisée, il faut la défricher entièrement.
- « Annuler » reste affiché 15 secondes après le geste.

### Pierre
- Même rythme que le bois : lots de 100, 10 minutes à un habitant, jusqu'à 10 habitants par lot. Un gisement s'épuise.

### Chantiers
Les équipes se règlent dans un petit panneau, qui s'ouvre en choisissant Bois brut ou Pierre brute. Le bouton **Chantiers**, à droite de l'onglet Exploiter, montre les deux à la fois : 8 chantiers au plus dans tout le village, 10 habitants au plus par chantier. Chaque ressource commence avec un chantier de 5 habitants. Les boutons + et − changent d'un chantier ou de cinq habitants à la fois ; le nombre d'habitants vaut pour tous les chantiers de la ressource. Un réglage s'applique au prochain départ.

### « Rien ne se passe »
Causes fréquentes : aucun habitant disponible, énergie trop basse, cible hors de portée, aucun chantier ouvert, ou équipe encore en trajet.

## 6. Fabriquer

Touchez l'atelier, en Vue libre ou en Exploitation. L'onglet **Artisanat** d'Exploitation amène la caméra au plus proche.

| Atelier | Recette | Postes |
|---|---|---|
| Scierie | 25 bois brut → 20 bois d'œuvre | 1, 2 ou 3 selon le niveau |
| Tailleur de pierre | 25 pierre brute → 20 pierre taillée | 3 |

- Un lot demande 10 minutes à un habitant, deux fois moins à deux, trois fois moins à trois.
- On choisit une durée (1, 3 ou 12 heures) et un nombre d'habitants, puis « Produire ».
- S'il manque de la matière ou des bras, la commande attend. On peut la mettre en pause ou l'annuler ; le lot en cours se termine d'abord.
- On peut avoir plusieurs scieries, mais un seul tailleur de pierre.

## 7. Construire

En mode Constructions, trois icônes à gauche ouvrent Bâtiments (la maison), Infrastructure (la route) et Outils (tout en bas). **Bâtiments** a quatre onglets : Habitat, Production, Savoir et Administration. Choisissez un modèle, puis une case.

| Bâtiment | Taille | Niveau 1 | Niveau 2 | Niveau 3 |
|---|---|---|---|---|
| Maison en troncs | 1 case | 25 bois brut · 1 min | 300 bois brut · 2 min | |
| Maison en madriers | 1 case | 25 bois d'œuvre · 1 min | 300 bois d'œuvre · 2 min | |
| Maison en pierre | 1 case | 25 bois d'œuvre, 10 pierre taillée · 1 min | 300 bois d'œuvre · 2 min | |
| Jardin | par parcelle | 50 bois brut · 1 min | | |
| Scierie | 1 case | 50 bois brut · 1 min | 75 bois d'œuvre · 2 min | 113 bois d'œuvre · 4 min |
| Tailleur de pierre | 2 × 2 | 50 bois brut, 25 pierre brute · 1 min | | |
| Université | 5 × 6 | 500 bois brut, 300 pierre brute · 10 min | 1 000 et 600 · 20 min | 2 000 et 1 200 · 40 min |
| Hôtel de ville | 1 × 2 | kit de départ | 500 bois d'œuvre, 120 pierre taillée · 10 min | |

- **Améliorer** : choisissez le même modèle, puis touchez le bâtiment existant. L'hôtel de ville s'améliore depuis sa fiche, en Vue libre ou en Exploitation.
- **Agrandir un jardin** : choisissez Jardin et glissez depuis un jardin existant.
- **Distance** : à 8 cases au plus d'un bâtiment du village.
- **Refus courants** : case occupée, route à retirer d'abord, arbre ou rocher, terrain en pente, clairière protégée, équipe de passage, ressources insuffisantes.
- L'université et le tailleur de pierre nivellent eux-mêmes leur terrain, gratuitement.
- Les travaux ne mobilisent aucun habitant : les bâtisseurs visibles sont là pour le spectacle.

### Routes et braseros
Icône **Infrastructure**, onglets **Voirie** et **Éclairage**. Trois modèles de route : **Terre** (terre battue ou gravats, gratuits), **Petite Pierre** et **Grands Pavés** (4 pierre brute par case). Toucher un modèle ouvre ses variantes, avec ou sans trottoirs ; les trottoirs coûtent 2 pierre brute de plus par case. Convois et cartographes vont plus vite sur une route : 0,7 seconde par case au lieu d'une. Un brasero coûte 2 pierre brute et 1 bois brut ; il se pose sur un emplacement en surbrillance au bord d'une route. On glisse de case en case, droit ou en biais. Des chemins et des braseros apparaissent aussi tout seuls.

### Terraformation
Icône **Outils**. Gratuite et immédiate. On prélève une hauteur en touchant le sol ou avec la pipette (P), on la règle par quart de case avec + et − ou les flèches, puis on peint. Ctrl+Z ou « Annuler » remet le terrain comme avant. Le terrain ne bouge pas sous un bâtiment, une route, un arbre, un rocher, ni trop loin du village.

### Détruire
Icône **Outils**. On balaie ce qu'il faut détruire, puis « Démolir ». Pendant dix secondes, on peut « Annuler », ou « Confirmer » pour ne pas attendre. **Rien n'est remboursé**, et ce que contenait le bâtiment est perdu. L'hôtel de ville ne se démolit pas.

## 8. Le marché

Il ouvre avec l'hôtel de ville niveau 2. Touchez l'hôtel de ville, en Vue libre ou en Exploitation. Trois onglets : « Consulter les offres », « Publier une offre », « Mes offres ».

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

En Vue libre, touchez l'université : l'**Arbre des connaissances** s'ouvre. Choisissez un nombre d'habitants, puis « Démarrer le programme ».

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
- **L'envoyer n'importe où** (Géographie 2) : à l'université, « Envoyer un cartographe » ouvre la carte. Touchez l'endroit voulu : la fiche donne la distance et la durée minimale, puis vous confirmez.
- **L'envoyer vers une ressource** : en Exploitation, avec Bois brut ou Pierre brute choisi, touchez une ressource inconnue ou trop lointaine, puis « Envoyer un cartographe ». Il lui faut une seconde par case (moins sur une route) et 60 secondes de relevé. Les nouvelles arrivent avec lui, à son retour. S'il est rappelé, il ne rapporte que ce qu'il a vu.
- **Son sac** : une offrande de 200 unités d'une seule ressource, ou rien, et 20 carottes de route (moins si le stock est plus bas). Fatigué, il en mange, puis il dort cinq heures sous sa tente avant de repartir. Il rapporte ce qui reste.
- **Personne d'éveillé ?** L'ordre est enregistré : un cartographe part dès qu'il est réveillé et libre, sans prendre d'autre travail d'ici là. L'université dit combien sont prêts, endormis ou en mission, et permet d'annuler un départ en attente. Le sac se remplit au départ : si l'offrande manque alors, il ne part pas et vous êtes prévenu.
- **Camper chez les voisins (48 h max)** (coché d'avance) : s'il passe à 16 cases ou moins d'un village, il y campe jusqu'à 48 heures et rentre d'autant plus tard. Son hôte peut l'héberger, le nourrir ou le laisser repartir ; il reçoit l'offrande dans les deux premiers cas. Le Grimoire raconte l'accueil à son retour.
- **Recevoir un visiteur** : une étiquette en haut de l'écran l'annonce ; touchez-la, ou touchez la tente. Un repas coûte 2 carottes et peut vous apprendre où se trouve un gisement. Vous ne saurez jamais d'où il vient.

## 10. Les autres villages

On voit leurs bâtiments de l'extérieur et leurs convois. On ne voit ni leurs stocks ni leurs habitants. Les échanges entre joueurs passent par le commerce et par les visites des cartographes.

## 11. Ce qui n'existe pas encore

Armée et combat, monnaie, messages entre joueurs, second village, remboursement d'une démolition. L'Oracle répond que cela n'existe pas aujourd'hui, sans promettre de date.

## 12. Ce que l'Oracle ne révèle pas

Il peut taquiner, jamais donner la réponse :

- ce que cache l'hôtel de ville au début de la partie ;
- les yeux dans le noir ;
- ce qui vient après Mathématiques 3 et Géographie 2, et la forme du monde.

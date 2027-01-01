# Feuille de route 2027

24 décembre 2026, revue le 28 et le 30 décembre. Statut : **ordre des quatre étapes validé par Tristan ; les règles de jeu marquées « proposé » restent à trancher dans la spec de leur tranche.** Rien n'est codé, sauf mention contraire.

Ce document donne le cap et les connexions entre les étapes. L'avancement se suit dans les [jalons GitHub](https://github.com/NazzTazz/Arbestra/milestones), l'état des environnements dans la [reprise](../SESSION-HANDOFF.md). Il remplace l'ordre de la [feuille de route du 4 novembre](ROADMAP.md), dont les dépendances et les questions ouvertes restent utiles.

## Ce qui change le 28 décembre

Décidé par Tristan, après un audit du code, de l'économie et de cette page :

- **La découverte passe devant.** Attendre le récit d'une expédition donne une raison de revenir le lendemain.
- **L'intendant sort de 2027.** Il automatiserait des actions qui manquent encore au jeu. Il viendra quand il y aura assez de choses à lui confier.
- **Le jeu gagne en profondeur** : coûts et niveaux au-delà du niveau 3, bois qui repousse lentement, pierre rare, grenier qui limite les stocks sans rien abîmer.
- **La brume et la carte sortent ensemble** : on ne cache pas les voisins sans donner le moyen de les trouver.
- **La bêta part sur un monde neuf**, d'au moins 16 fois la taille actuelle, pour 100 joueurs. Les stocks de l'alpha n'y suivent pas.

## Ce qui change le 30 décembre

Décidé par Tristan : **la repousse du bois passe devant.** Sa tranche A ([nᵒ 119](https://github.com/NazzTazz/Arbestra/issues/119), [spec](SPEC-BOIS-REPOUSSE-2026-12-29.md)) part dans une alpha à elle, juste après celle des visiteurs et de la fumée ([nᵒ 94](https://github.com/NazzTazz/Arbestra/issues/94)). La tranche B (« Détruire » enlève les souches) garde sa place dans l'étape 2 : elle n'a pas été rediscutée, pas plus que le reste de l'ordre.

Le 31 décembre, Tristan fixe la suite : l'alpha `2026.12.31.1` part sans la repousse, qui attend sur staging pour l'alpha d'après ; vient ensuite le chantier des places, avec fontaine et buissons ([nᵒ 37](https://github.com/NazzTazz/Arbestra/issues/37)).

## Frise

**Les largeurs sont indicatives** : la frise montre l'ordre et ce qui avance en même temps, pas un calendrier. Le numéro devant un chantier est celui de son ticket ; les liens sont dans la liste qui suit. L'avancement, lui, se lit dans les tickets.

```mermaid
gantt
    title Arbestra 2027
    dateFormat YYYY-MM-DD
    axisFormat T%q
    tickInterval 3month
    todayMarker off

    section Après l'alpha des visiteurs
    ★ 119 · Le bois repousse, tranche A :a0, 2027-01-04, 12d

    section 1 · Économie saine
    ★ 103, 93 · Jardins plus beaux :b0, 2027-01-04, 14d
    64 · Devis de trajet                        :b2, 2027-01-04, 12d
    116 · Écrire moins d'habitants              :b1, after b2, 10d
    10 · Supprimer l'ancien code des trajets    :b3, after b1, 10d
    115 · Page « ce qui entre, ce qui sort »    :b10, 2027-01-04, 14d
    18 · Registre des ressources                :b5, after b3, 14d
    Observation du registre sur l'alpha         :b6, after b5, 14d
    17, 19, 20, 117 · Développement de l'équilibrage :b7, after b5, 14d
    ★ 17 · Livraison des jardins et du guichet :b8, after b7, 6d
    ★ 19, 20, 117 · Repas, Oracle et grenier :b9, after b8, 8d
    ★ 37 · Places, buissons et fontaines :b4, 2027-01-18, 45d

    section 2 · Découvrir
    ★ 118 · Coûts et niveaux au-delà du 3 :c1, 2027-04-01, 16d
    ★ 119 · Détruire les souches, tranche B :c2, after c1, 12d
    ★ 23 · Tableau de bord :c9, after c2, 14d
    ★ 104 · Vue région refaite :c3, 2027-04-01, 28d
    ★ 94, 120, 104 · Brume et carte :c4, after c2, 30d
    26 · Voyages indépendants de leur motif     :c5, after c4, 18d
    ★ 94 · Expéditions, vivres et choix :c6, after c5, 24d
    ★ 101 · Bonne humeur :c7, after c6, 18d
    ★ 94 · Cartographe perdu :c8, after c7, 10d

    section 3 · Se relier
    Bêta, monde neuf (à confirmer)              :milestone, e0, after c8, 0d
    23 · Affectation unique et métiers          :d1, after c8, 26d
    24 · Liens entre joueurs et karma           :e1, after d1, 18d
    ★ 24 · Jumelage de deux villages :e2, after e1, 22d

    section 4 · S'allier
    ★ 25 · Alliances :f0, after e2, 30d
    ★ 25 · Entrepôt, convois, si l'année le permet :f1, after f0, 24d

    section En parallèle
    22, 30 · Mesurer le grand monde, paginer    :g1, 2027-02-01, 60d
    27 · Worker hors de l'API                   :g2, after g1, 60d
    ★ 3D, modèles, villageois :g3, 2027-01-04, 2027-12-31
```

★ : ce que le joueur voit arriver. Losange : une livraison ou une décision.

### Les tickets, dans l'ordre

| Étape | Chantier | Ticket |
|---|---|---|
| **Après l'alpha des visiteurs** | ★ Le bois repousse (tranche A), dans une alpha à elle | [119](https://github.com/NazzTazz/Arbestra/issues/119) |
| **1. Une économie saine** | ★ Jardins : couleur, niveau de détail, pente | [103](https://github.com/NazzTazz/Arbestra/issues/103), [93](https://github.com/NazzTazz/Arbestra/issues/93) |
|  | Devis de trajet entre villages | [64](https://github.com/NazzTazz/Arbestra/issues/64) |
|  | Ne plus réécrire tous les habitants à chaque commande | [116](https://github.com/NazzTazz/Arbestra/issues/116) |
|  | Supprimer l'ancien code des trajets | [10](https://github.com/NazzTazz/Arbestra/issues/10) |
|  | Page « ce qui entre, ce qui sort » et progression visée | [115](https://github.com/NazzTazz/Arbestra/issues/115) |
|  | Registre des ressources (C1), puis deux semaines d'observation | [18](https://github.com/NazzTazz/Arbestra/issues/18) |
|  | ★ Jardins ÷10 et guichet, développés pendant l'observation | [17](https://github.com/NazzTazz/Arbestra/issues/17) |
|  | ★ Repas automatiques, Oracle à réserves et grenier | [19](https://github.com/NazzTazz/Arbestra/issues/19), [20](https://github.com/NazzTazz/Arbestra/issues/20), [117](https://github.com/NazzTazz/Arbestra/issues/117) |
|  | ★ Places, buissons et fontaines, à intercaler | [37](https://github.com/NazzTazz/Arbestra/issues/37) |
|  | Refuser la durée de construction forcée en production, à intercaler | [21](https://github.com/NazzTazz/Arbestra/issues/21) |
| **2. Découvrir** | ★ Coûts et niveaux au-delà du niveau 3 | [118](https://github.com/NazzTazz/Arbestra/issues/118) |
|  | ★ « Détruire » enlève les souches (tranche B) ; la pierre reste rare | [119](https://github.com/NazzTazz/Arbestra/issues/119) |
|  | ★ Tableau de bord : stocks, débits, autonomie | [23](https://github.com/NazzTazz/Arbestra/issues/23) |
|  | ★ Vue région refaite | [104](https://github.com/NazzTazz/Arbestra/issues/104) |
|  | ★ Brume et carte, livrées ensemble, avec le nouvel écran d'arrivée | [94](https://github.com/NazzTazz/Arbestra/issues/94), [104](https://github.com/NazzTazz/Arbestra/issues/104), [120](https://github.com/NazzTazz/Arbestra/issues/120) |
|  | Voyages indépendants de leur motif (C4) | [26](https://github.com/NazzTazz/Arbestra/issues/26) |
|  | ★ Expéditions : vivres, choix en route, messages | [94](https://github.com/NazzTazz/Arbestra/issues/94) |
|  | ★ Bonne humeur, refus et départs | [101](https://github.com/NazzTazz/Arbestra/issues/101) |
|  | ★ Cartographe perdu | [94](https://github.com/NazzTazz/Arbestra/issues/94) |
| **3. Se relier** | Affectation unique (C2) et métiers des habitants (C3) | [23](https://github.com/NazzTazz/Arbestra/issues/23) |
|  | Liens entre joueurs (C5) et karma enregistré | [24](https://github.com/NazzTazz/Arbestra/issues/24) |
|  | ★ Jumelage de deux villages | [24](https://github.com/NazzTazz/Arbestra/issues/24) |
| **4. S'allier** | ★ Alliances | [25](https://github.com/NazzTazz/Arbestra/issues/25) |
|  | ★ Entrepôt commun | [25](https://github.com/NazzTazz/Arbestra/issues/25) |
|  | ★ Convois attaquables et escortes | [25](https://github.com/NazzTazz/Arbestra/issues/25) |
| **Après 2027** | ★ Intendant | [122](https://github.com/NazzTazz/Arbestra/issues/122) |

Les étapes 3 et 4 n'ont qu'un ticket d'ensemble : ceux des tranches s'ouvrent quand leur spec commence.

**L'étape 4 est la première à glisser en 2028** si l'année prend du retard : elle demande un monde peuplé, donc la bêta.

**Placé par une condition, pas par l'ordre**
- Taille du monde : cible choisie, à confirmer par des mesures avant de ranger le terrain connu de la brume : [22](https://github.com/NazzTazz/Arbestra/issues/22).
- Sortir le worker de l'API : avant la bêta : [27](https://github.com/NazzTazz/Arbestra/issues/27).
- Paginer le trafic et la carte : avant d'agrandir le monde ([22](https://github.com/NazzTazz/Arbestra/issues/22)) : [30](https://github.com/NazzTazz/Arbestra/issues/30).
- Discussion entre joueurs et sa modération : la discussion vient avec les messages des expéditions ([94](https://github.com/NazzTazz/Arbestra/issues/94)), la modération avant la bêta publique. Ticket à ouvrir quand la spec commence.
- Présentation par secteurs : seulement si le gain vaut le chantier : [60](https://github.com/NazzTazz/Arbestra/issues/60).

**Au fil de l'eau, sans place dans l'ordre**
- Mobile : [4](https://github.com/NazzTazz/Arbestra/issues/4), [5](https://github.com/NazzTazz/Arbestra/issues/5), [6](https://github.com/NazzTazz/Arbestra/issues/6).
- Fluidité et mesures : [7](https://github.com/NazzTazz/Arbestra/issues/7), [28](https://github.com/NazzTazz/Arbestra/issues/28), [34](https://github.com/NazzTazz/Arbestra/issues/34), [35](https://github.com/NazzTazz/Arbestra/issues/35), [36](https://github.com/NazzTazz/Arbestra/issues/36), [42](https://github.com/NazzTazz/Arbestra/issues/42), [46](https://github.com/NazzTazz/Arbestra/issues/46).
- Jeu et interface : [40](https://github.com/NazzTazz/Arbestra/issues/40), [41](https://github.com/NazzTazz/Arbestra/issues/41), [43](https://github.com/NazzTazz/Arbestra/issues/43).
- Tests : [32](https://github.com/NazzTazz/Arbestra/issues/32), [33](https://github.com/NazzTazz/Arbestra/issues/33), [55](https://github.com/NazzTazz/Arbestra/issues/55).
- Nettoyage : [29](https://github.com/NazzTazz/Arbestra/issues/29), [31](https://github.com/NazzTazz/Arbestra/issues/31), [39](https://github.com/NazzTazz/Arbestra/issues/39), [53](https://github.com/NazzTazz/Arbestra/issues/53).
- Observation des parcours : [38](https://github.com/NazzTazz/Arbestra/issues/38). Installation : [8](https://github.com/NazzTazz/Arbestra/issues/8).

## 1. Cap

**Chacun doit pouvoir trouver son plaisir : avec ou sans combat, avec ou sans commerce, avec ou sans construction de ville.**

D'où un critère de tri : chaque façon de jouer se suffit à elle-même **et** sert aux autres.

| Profil | Ce qu'il apporte aux autres |
|---|---|
| Bâtisseur | matières raffinées, places à l'Université |
| Savant | habitants formés, cartes, connaissances |
| Marchand | convois, matières là où elles manquent |
| Guerrier | escortes, protection |

L'alliance est l'endroit où ces profils se rencontrent.

## 2. Méthode

1. **Une étape laisse toujours un jeu jouable**, même si la suivante n'arrive jamais.
2. **Préparer la prise, pas l'appareil.** Une fondation accepte l'extension prévue ; elle ne l'implémente pas.
3. **Un seul chantier structurant à la fois**, solidifié et validé avant le suivant.
4. **Alterner l'invisible et le visible.**
5. L'ordre compte, pas les dates. En cas de retard, couper par la fin.
6. **Compter en recettes** (proposé). Le temps rare est celui de Tristan devant l'écran, pas celui des agents : deux livraisons « à valider » au plus en même temps.

## 3. Connexions à préparer

| Connexion | Aujourd'hui | Cible | Posée | Réutilisée par |
|---|---|---|---|---|
| **C1. Registre des ressources** | Chaque module écrit le stock ; `resource_movements` est spécifié, absent des migrations | Un seul point d'écriture et un journal, avec un **détenteur** typé | étape 1 | Oracle, tableau de bord, entrepôt d'alliance, combat |
| **C2. Affectation des habitants** | Une colonne par activité et une contrainte `num_nonnulls` à réécrire | Une affectation unique : type et référence | étape 3 | apprenti, escorte, intendant |
| **C3. Qualifications** | Le booléen `cartographer` | Un métier par groupe d'habitants | étape 3 | apprentis, puis autres métiers, dont l'intendant |
| **C4. Voyages** | `trade_journeys` exige une annonce | Un trajet indépendant de son motif | étape 2 | expéditions, apprentis, convois d'alliance, escortes, armées |
| **C5. Liens entre joueurs** | Rien | Une structure commune, datée, avec type et état | étape 3 | jumelage, pactes, griefs, alliance |

Précisions :

- **C1** : voir la [spec du registre](SPEC-REGISTRE-RESSOURCES-2027-01-01.md) (proposée), qui remplace le §6 de la [refonte navigation et économie](SPEC-REFONTE-NAVIGATION-ECONOMIE.md). Les détenteurs livrés sont le village et l'Oracle ; l'entrepôt s'ajoutera plus tard par une petite migration. L'abstraction `processes` du même §6 n'est pas un préalable.
- **C2** se fait avant d'ajouter la première nouvelle activité, pas après.
- **C4** garde la règle actuelle : entre deux villages, le serveur calcule un trajet exact.
- **C5** ne doit pas supposer que tout lien est amical : un grief en est un aussi ([étude karma](ETUDE-KARMA-VOISINAGE.md)).

## 4. Étapes

### Étape 1 : une économie saine

**Pour le joueur** : les missions partent sans attendre, les carottes ont une vraie utilité et les prix vivent.

**Livré dans l'alpha du 27 décembre** : le chargement plus court ([nᵒ 12](https://github.com/NazzTazz/Arbestra/issues/12)), les trajets de village et le calcul des trajets entre villages. La mémoire de l'API ([nᵒ 58](https://github.com/NazzTazz/Arbestra/issues/58)) est réglée.

**Ensuite, dans cet ordre** :

1. **Tenir la charge** : les devis de trajet entre villages ([nᵒ 64](https://github.com/NazzTazz/Arbestra/issues/64)), puis l'écriture des habitants à chaque commande ([nᵒ 116](https://github.com/NazzTazz/Arbestra/issues/116)), qui doit passer avant les repas automatiques.
2. **Supprimer l'ancien code des trajets** ([nᵒ 10](https://github.com/NazzTazz/Arbestra/issues/10)) : tranche C des trajets de village et tranche 2 des trajets entre villages, ensemble (accord de Tristan, 26 décembre). À finir avant toute nouvelle expédition.
3. **Une page « ce qui entre, ce qui sort »** ([nᵒ 115](https://github.com/NazzTazz/Arbestra/issues/115)) : ce qu'un joueur s'offre en un jour, une semaine, un mois. Les réglages de l'équilibrage en découlent. Elle s'écrit pendant les points 1 et 2.
4. **C1, registre des ressources** ([nᵒ 18](https://github.com/NazzTazz/Arbestra/issues/18)).
5. **L'[équilibrage économique](SPEC-EQUILIBRAGE-ECONOMIQUE-2026-12-24.md)**, en livraisons rapprochées : jardins ÷10 et guichet ([nᵒ 17](https://github.com/NazzTazz/Arbestra/issues/17)), puis repas automatiques ([nᵒ 19](https://github.com/NazzTazz/Arbestra/issues/19)), Oracle à réserves ([nᵒ 20](https://github.com/NazzTazz/Arbestra/issues/20)) et grenier ([nᵒ 117](https://github.com/NazzTazz/Arbestra/issues/117)). Développement pendant les deux semaines d'observation du registre, livraison ensuite (décidé par Tristan le 26 décembre).

**À intercaler** : les places ([nᵒ 37](https://github.com/NazzTazz/Arbestra/issues/37)). Les points 1 à 4 ne se voient presque pas en jeu ; les places et les jardins ([nᵒ 103](https://github.com/NazzTazz/Arbestra/issues/103), [nᵒ 93](https://github.com/NazzTazz/Arbestra/issues/93)) donnent quelque chose à montrer pendant ce temps.

**Étape finie quand** : l'écart entre journal et stocks est nul sur l'alpha pendant deux semaines, et aucune activité ne se rembourse d'elle-même à l'infini.

**Prise laissée** : le détenteur typé de C1.

### Étape 2 : découvrir

**Pour le joueur** : des choses à viser au-delà de la première soirée, un monde qu'il ne connaît pas encore, et des récits à attendre.

1. **Donner à faire** : coûts et niveaux au-delà du niveau 3 ([nᵒ 118](https://github.com/NazzTazz/Arbestra/issues/118)), suite de la repousse du bois (tranche B du [nᵒ 119](https://github.com/NazzTazz/Arbestra/issues/119) ; la tranche A est livrée avant l'étape 1), et un **tableau de bord** en lecture : stocks, débits, autonomie ([nᵒ 23](https://github.com/NazzTazz/Arbestra/issues/23)). Proposé : ouvert par Mathématiques 1.
2. **Brume et carte, livrées ensemble** ([nᵒ 94](https://github.com/NazzTazz/Arbestra/issues/94), [nᵒ 104](https://github.com/NazzTazz/Arbestra/issues/104)) : ce que le joueur ne connaît pas n'est plus envoyé par le serveur, et la carte garde ce qu'il a relevé. L'écran d'arrivée suit la même règle ([nᵒ 120](https://github.com/NazzTazz/Arbestra/issues/120)). La vue région est refaite avant, en parallèle du point 1.
3. **C4, voyages** ([nᵒ 26](https://github.com/NazzTazz/Arbestra/issues/26)) : une expédition est un voyage.
4. **Expéditions** ([nᵒ 94](https://github.com/NazzTazz/Arbestra/issues/94)) : vivres, choix en route, messages.
5. **Bonne humeur** ([nᵒ 101](https://github.com/NazzTazz/Arbestra/issues/101)) : habitants ronchons, refus des métiers durs, départs. C'est elle qui donne leur enjeu aux jardins et aux repas.
6. **Cartographe perdu** ([nᵒ 94](https://github.com/NazzTazz/Arbestra/issues/94)), avec le mécanisme de départ du point 5.

**Avant de commencer** : la taille du monde ([nᵒ 22](https://github.com/NazzTazz/Arbestra/issues/22)) est confirmée par des mesures, et la carte est paginée ([nᵒ 30](https://github.com/NazzTazz/Arbestra/issues/30)).

**Étape finie quand** : un joueur trouve son premier voisin en l'ayant cherché, aucune réponse du serveur ne montre un village inconnu, et il lui reste des objectifs après un mois de jeu.

**Prise laissée** : un voyage utilisable par n'importe quel motif, et des observations datées, prêtes pour l'espionnage.

### Étape 3 : se relier

**Pour le joueur** : le voisin devient un partenaire, et ses actes laissent une trace.

**Avant de commencer** : la bêta, sur son monde neuf (moment proposé, à confirmer). Un jumelage ne se teste pas à huit villages.

1. **C2 et C3** ([nᵒ 23](https://github.com/NazzTazz/Arbestra/issues/23)) : une affectation unique, puis un métier par groupe d'habitants. Sans changement visible, mais un apprenti en a besoin.
2. **C5 et karma enregistré** : l'historique existe avant le combat.
3. **Jumelage de deux villages.** Validé dans son principe : un village envoie un habitant se former chez son partenaire, **même sans posséder la science requise**.

Proposé pour le jumelage :
- la connaissance reste au joueur, la qualification suit l'habitant ;
- l'apprenti part à pied et **emporte ses provisions** : un repas ne touche jamais deux villages dans une même transaction ;
- l'hôte reçoit une contrepartie, par exemple du temps de recherche ;
- deux jumelages au plus, délai avant rupture ;
- une rupture renvoie les apprentis chez eux, sains et saufs, sans diplôme ;
- aucun avantage commercial.

**Étape finie quand** : rupture, absence prolongée et disparition d'un partenaire se terminent toujours sans habitant perdu ni bloqué.

**Prise laissée** : liens et voyages utilisables à plus de deux, et une qualification portée par l'habitant, donc transportable d'un village à l'autre.

### Étape 4 : s'allier

**Pour le joueur** : un groupe où chaque profil compte, et les premiers risques de la route.

1. **Alliance** : membres, rôles, invitations, départ.
2. **Marché coopératif privé**, proposé sous la forme d'un **entrepôt commun** : dépôts et retraits par droits, journal issu de C1, livraisons par convoi.
3. **Convois attaquables et escortes** : premier usage du combat. Validé dans l'étude karma : un convoi n'est jamais protégé, l'attaquer coûte du karma.

Proposé contre les comptes complices : retrait lié à l'apport, période d'essai des nouveaux membres.

**Étape finie quand** : un membre malveillant ne peut pas vider l'entrepôt, et un joueur pacifique joue sans subir de combat dans son village.

### Après 2027

- **L'intendant** ([nᵒ 122](https://github.com/NazzTazz/Arbestra/issues/122)). Sorti de l'année par Tristan le 28 décembre : il automatiserait des actions qui manquent encore au jeu. **À reprendre quand** les joueurs répètent souvent les mêmes gestes, ce que le journal des parcours ([nᵒ 38](https://github.com/NazzTazz/Arbestra/issues/38)) peut montrer. Restent valables : il est formé, occupé à plein temps, pilote les ateliers, n'utilise pas l'Oracle et ne commande ni coupe ni extraction. Proposé : objectifs de stock, réserves intouchables, priorités, prévisions avec Mathématiques 3. Fini quand un joueur peut s'absenter trois jours sans que ses ateliers s'arrêtent faute d'ordre, et sans que son bois réservé soit consommé.
- **La guerre entre villages.** Elle repose sur tout ce qui précède, et sur les arbitrages ouverts du §5 de l'étude karma.

## 5. Piste parallèle : 3D, modèles, villageois

Tristan la mène en continu, au rythme de l'envie. Elle ne bloque aucune étape et aucune étape ne l'attend : une mécanique sort avec un visuel simple si le modèle n'est pas prêt.

| Étape | Ce qu'elle peut inspirer |
|---|---|
| 1 | habitants à table, repos difficile, étal de l'Oracle plus ou moins garni |
| 2 | vue région, jeunes arbres, bâtiments de niveau supérieur, cartographe chargé de vivres, habitants ronchons, piles d'atelier selon le stock |
| 3 | apprentis en chemin avec leur baluchon, signe du jumelage dans le village |
| 4 | entrepôt commun, convois, escortes, bannières |

Pour que les deux pistes ne se gênent pas :

- **branches séparées**, fusionnées souvent ; une tranche de jeu ne refond pas la scène, une tranche visuelle ne change ni contrat ni migration ;
- l'animation suit les états et les horaires du serveur, elle ne déclenche aucun crédit ;
- les budgets de performance d'[AGENTS.md](../AGENTS.md) valent pour les deux.

## 6. À intercaler

- Sortir le worker du processus de l'API ([nᵒ 27](https://github.com/NazzTazz/Arbestra/issues/27)) : chantier structurant, à placer avant la bêta.
- Migrations de nettoyage de la V2.
- Voirie S5 et S6, les places ([nᵒ 37](https://github.com/NazzTazz/Arbestra/issues/37)) : pendant l'étape 1.
- Un parcours navigateur minimal en CI ([audit du 22 novembre](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/AUDIT-GLOBAL-2026-11-22.md), §3.C) : les parcours se jouent sur GitHub depuis le 25 décembre, sans être encore obligatoires ([nᵒ 32](https://github.com/NazzTazz/Arbestra/issues/32)).

**Non placé** : [transport attelé](SPEC-TRANSPORT-ATTELE-ROUTES-USURE.md) et entretien des chevaux. Naturel après C4, donc à partir de la fin de l'étape 2.

## 7. Décisions à prendre, au plus tard

| Avant | Décision |
|---|---|
| Équilibrage | Progression visée ([nᵒ 115](https://github.com/NazzTazz/Arbestra/issues/115)) ; ce que limite le grenier ([nᵒ 117](https://github.com/NazzTazz/Arbestra/issues/117)) |
| Étape 2 | Bâtiments qui dépassent le niveau 3 ([nᵒ 118](https://github.com/NazzTazz/Arbestra/issues/118)) ; taille exacte du monde ([nᵒ 22](https://github.com/NazzTazz/Arbestra/issues/22)) ; questions ouvertes de la brume ([nᵒ 94](https://github.com/NazzTazz/Arbestra/issues/94)) et de l'humeur ([nᵒ 101](https://github.com/NazzTazz/Arbestra/issues/101)) |
| Étape 3 | Date et contenu de la bêta ; karma initial ; contrepartie de l'hôte |
| Étape 4 | Taille maximale d'une alliance ; rôles ; droits de retrait ; combat minimal pour les convois |

## 8. Révision

Mettre cette page à jour à chaque décision qui change l'ordre ou ajoute un chantier : trois jours ont suffi à la dépasser fin décembre. La relire aussi à la fin de chaque étape : retirer ce qui n'a plus de sens, vérifier que les prises ont servi. Une prise inutilisée deux étapes plus tard est un signe de conception préventive.

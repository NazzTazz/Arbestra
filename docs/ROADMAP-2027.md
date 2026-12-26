# Feuille de route 2027

24 décembre 2026, étape 1 revue le 26 décembre. Statut : **ordre des quatre étapes validé par Tristan ; les règles de jeu marquées « proposé » restent à trancher dans la spec de leur tranche.** Rien n'est codé, sauf mention contraire.

Ce document donne le cap et les connexions entre les étapes. L'avancement se suit dans les [jalons GitHub](https://github.com/NazzTazz/Arbestra/milestones), l'état des environnements dans la [reprise](../SESSION-HANDOFF.md). Il remplace l'ordre de la [feuille de route du 4 novembre](ROADMAP.md), dont les dépendances et les questions ouvertes restent utiles.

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
5. Les trimestres donnent l'ordre, pas des dates. En cas de retard, couper par la fin.

## 3. Connexions à préparer

| Connexion | Aujourd'hui | Cible | Posée | Réutilisée par |
|---|---|---|---|---|
| **C1. Registre des ressources** | Chaque module écrit le stock ; `resource_movements` est spécifié, absent des migrations | Un seul point d'écriture et un journal, avec un **détenteur** typé | étape 1 | Oracle, intendant, entrepôt d'alliance, combat |
| **C2. Affectation des habitants** | Une colonne par activité et une contrainte `num_nonnulls` à réécrire | Une affectation unique : type et référence | étape 2 | intendant, apprenti, escorte |
| **C3. Qualifications** | Le booléen `cartographer` | Un métier par groupe d'habitants | étape 2 | intendant, puis autres métiers |
| **C4. Voyages** | `trade_journeys` exige une annonce | Un trajet indépendant de son motif | étape 3 | apprentis, convois d'alliance, escortes, armées |
| **C5. Liens entre joueurs** | Rien | Une structure commune, datée, avec type et état | étape 3 | jumelage, pactes, griefs, alliance |

Précisions :

- **C1** reprend le §6 de la [refonte navigation et économie](SPEC-REFONTE-NAVIGATION-ECONOMIE.md). Les détenteurs livrés sont le village et l'Oracle ; l'entrepôt s'ajoutera plus tard sans changer le journal. L'abstraction `processes` du même §6 n'est pas un préalable.
- **C2** se fait avant d'ajouter la première nouvelle activité, pas après.
- **C4** garde la règle actuelle : entre deux villages, le serveur calcule un trajet exact.
- **C5** ne doit pas supposer que tout lien est amical : un grief en est un aussi ([étude karma](ETUDE-KARMA-VOISINAGE.md)).

## 4. Étapes

### Étape 1 (premier trimestre) : une économie saine

**Pour le joueur** : les missions partent sans attendre, les carottes ont une vraie utilité et les prix vivent.

**D'abord, la prochaine alpha**, avec le moins possible. Elle emporte ce qui est déjà dans `main`, dont les [trajets de village](SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md) (tranches A et B) et le calcul des [trajets entre villages](SPEC-TRAJETS-ENTRE-VILLAGES-2026-12-25.md) (tranche 1, avancée de l'étape 3). La liste est dans [nᵒ 16](https://github.com/NazzTazz/Arbestra/issues/16).

**Décidé par Tristan le 26 décembre : deux chantiers passent après cette alpha.**
- **La tranche C des trajets de village** ([nᵒ 10](https://github.com/NazzTazz/Arbestra/issues/10)), pour garder un retour en arrière facile. Elle n'est donc plus un préalable.
- **Les jardins ÷10 et le guichet** ([nᵒ 17](https://github.com/NazzTazz/Arbestra/issues/17)). Sans l'Oracle à réserves, le surplus de carottes des grands villages ne se vendrait plus, et les joueurs qui reviennent ne doivent pas être accueillis par une baisse de production.

**Ensuite, dans cet ordre** (proposé le 26 décembre) :

1. **Tenir la charge** : la mémoire de l'API ([nᵒ 58](https://github.com/NazzTazz/Arbestra/issues/58)), puis les devis de trajet entre villages, encore lents ([nᵒ 64](https://github.com/NazzTazz/Arbestra/issues/64)).
2. **Supprimer l'ancien code des trajets** ([nᵒ 10](https://github.com/NazzTazz/Arbestra/issues/10)) : tranche C des trajets de village et tranche 2 des trajets entre villages, ensemble (accord de Tristan, 26 décembre).
3. **C1, registre des ressources** ([nᵒ 18](https://github.com/NazzTazz/Arbestra/issues/18)).
4. **L'[équilibrage économique](SPEC-EQUILIBRAGE-ECONOMIQUE-2026-12-24.md)**, en livraisons rapprochées : jardins ÷10 et guichet ([nᵒ 17](https://github.com/NazzTazz/Arbestra/issues/17)), puis repas automatiques ([nᵒ 19](https://github.com/NazzTazz/Arbestra/issues/19)) et Oracle à réserves ([nᵒ 20](https://github.com/NazzTazz/Arbestra/issues/20)) ensemble. Développement pendant les deux semaines d'observation du registre, livraison ensuite (décidé par Tristan le 26 décembre).

**À intercaler** : les places ([nᵒ 37](https://github.com/NazzTazz/Arbestra/issues/37)). Les points 1 à 3 ne se voient presque pas en jeu ; les places donnent quelque chose à montrer pendant ce temps.

**Étape finie quand** : l'écart entre journal et stocks est nul sur l'alpha pendant deux semaines, et aucune activité ne se rembourse d'elle-même à l'infini.

**Prise laissée** : le détenteur typé de C1.

### Étape 2 (deuxième trimestre) : déléguer

**Pour le joueur** : une vue d'ensemble de sa production, puis un habitant qui s'en charge.

1. **C2, affectation unique**, sans changement visible.
2. **Tableau de bord** en lecture : stocks, débits, autonomie. Proposé : ouvert par Mathématiques 1.
3. **C3 et intendant.** Validé : formé, et **occupé à plein temps**. Il pilote la scierie et le tailleur de pierre. Proposé : objectifs de stock, réserves intouchables, priorités ; prévisions avec Mathématiques 3.
4. **Carte du monde** : Régions détaillées, HUD monde ([orientation](SPEC-VUES-TERRAIN-REGION-MONDE-TORIQUE.md)). La taille du monde et le nombre de joueurs se décident avant.

**Étape finie quand** : un joueur peut s'absenter trois jours sans que ses ateliers s'arrêtent faute d'ordre, et sans que son bois réservé soit consommé.

**Prise laissée** : une qualification portée par l'habitant, donc transportable d'un village à l'autre.

**Hors étape** : l'intendant n'utilise pas l'Oracle et ne commande ni coupe ni extraction.

L'intendant sert aussi le cap « sans construction de ville » : il permet à un marchand ou à un explorateur de passer rarement chez lui.

### Étape 3 (troisième trimestre) : se relier

**Pour le joueur** : le voisin devient un partenaire, et ses actes laissent une trace.

1. **Brouillard de renseignement** sur la carte, quand ses règles sont prêtes.
2. **C5 et karma enregistré** : l'historique existe avant le combat.
3. **C4, voyages.**
4. **Jumelage de deux villages.** Validé dans son principe : un village envoie un habitant se former chez son partenaire, **même sans posséder la science requise**.

Proposé pour le jumelage :
- la connaissance reste au joueur, la qualification suit l'habitant ;
- l'apprenti part à pied et **emporte ses provisions** : un repas ne touche jamais deux villages dans une même transaction ;
- l'hôte reçoit une contrepartie, par exemple du temps de recherche ;
- deux jumelages au plus, délai avant rupture ;
- une rupture renvoie les apprentis chez eux, sains et saufs, sans diplôme ;
- aucun avantage commercial.

**Étape finie quand** : rupture, absence prolongée et disparition d'un partenaire se terminent toujours sans habitant perdu ni bloqué.

**Prise laissée** : liens et voyages utilisables à plus de deux.

### Étape 4 (quatrième trimestre) : s'allier

**Pour le joueur** : un groupe où chaque profil compte, et les premiers risques de la route.

1. **Alliance** : membres, rôles, invitations, départ.
2. **Marché coopératif privé**, proposé sous la forme d'un **entrepôt commun** : dépôts et retraits par droits, journal issu de C1, livraisons par convoi.
3. **Convois attaquables et escortes** : premier usage du combat. Validé dans l'étude karma : un convoi n'est jamais protégé, l'attaquer coûte du karma.

Proposé contre les comptes complices : retrait lié à l'apport, période d'essai des nouveaux membres.

**Étape finie quand** : un membre malveillant ne peut pas vider l'entrepôt, et un joueur pacifique joue sans subir de combat dans son village.

**Hors 2027** : la guerre entre villages. Elle repose sur tout ce qui précède, et sur les arbitrages ouverts du §5 de l'étude karma.

## 5. Piste parallèle : 3D, modèles, villageois

Tristan la mène en continu, au rythme de l'envie. Elle ne bloque aucune étape et aucune étape ne l'attend : une mécanique sort avec un visuel simple si le modèle n'est pas prêt.

| Étape | Ce qu'elle peut inspirer |
|---|---|
| 1 | habitants à table, repos difficile, étal de l'Oracle plus ou moins garni |
| 2 | silhouette et bureau de l'intendant, piles d'atelier selon le stock |
| 3 | apprentis en chemin avec leur baluchon, signe du jumelage dans le village |
| 4 | entrepôt commun, convois, escortes, bannières |

Pour que les deux pistes ne se gênent pas :

- **branches séparées**, fusionnées souvent ; une tranche de jeu ne refond pas la scène, une tranche visuelle ne change ni contrat ni migration ;
- l'animation suit les états et les horaires du serveur, elle ne déclenche aucun crédit ;
- les budgets de performance d'[AGENTS.md](../AGENTS.md) valent pour les deux.

## 6. À intercaler

- Sortir le worker du processus de l'API ([nᵒ 27](https://github.com/NazzTazz/Arbestra/issues/27)) : chantier structurant, à placer une fois connu le résultat de [nᵒ 58](https://github.com/NazzTazz/Arbestra/issues/58), au plus tard avant l'étape 4.
- Migrations de nettoyage de la V2.
- Voirie S5 et S6, les places ([nᵒ 37](https://github.com/NazzTazz/Arbestra/issues/37)) : pendant l'étape 1.
- Un parcours navigateur minimal en CI ([audit du 22 novembre](AUDIT-GLOBAL-2026-11-22.md), §3.C) : les parcours se jouent sur GitHub depuis le 25 décembre, sans être encore obligatoires ([nᵒ 32](https://github.com/NazzTazz/Arbestra/issues/32)).

**Non placé** : [transport attelé](SPEC-TRANSPORT-ATTELE-ROUTES-USURE.md) et entretien des chevaux. Naturel après C4, donc à partir de l'étape 3.

## 7. Décisions à prendre, au plus tard

| Avant | Décision |
|---|---|
| Étape 2 | Taille du monde et nombre de joueurs ; niveau de science de l'intendant ; durée de sa formation |
| Étape 3 | Règles du brouillard ; karma initial et cas des villages existants ; contrepartie de l'hôte |
| Étape 4 | Taille maximale d'une alliance ; rôles ; droits de retrait ; combat minimal pour les convois |

## 8. Révision

Relire cette page à la fin de chaque étape : retirer ce qui n'a plus de sens, vérifier que les prises ont servi. Une prise inutilisée deux étapes plus tard est un signe de conception préventive.

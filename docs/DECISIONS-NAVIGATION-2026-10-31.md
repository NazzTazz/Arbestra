# Navigation — invariants de gameplay du 31 octobre 2026

Décisions de Tristan (validées). Elles cadrent l'enquête d'architecture sur les trajets ; aucun code de navigation n'est modifié tant que le diagnostic n'est pas rendu.

1. **Le moteur garantit la cohérence physique du monde, pas la pertinence des décisions du joueur.** Un joueur peut légitimement rendre son village, ses bâtiments ou ses exploitations inaccessibles par terraformation (exemple : des douves défensives). La terraformation garantit la validité géométrique et la cohérence du terrain, **pas la connectivité**.
2. **Tout terrain physiquement praticable est navigable**, qu'une route existe ou non. Les routes sont magnétiques : elles attirent les itinéraires (coût moindre), sans être obligatoires. Les lignes de désir émergent des déplacements et peuvent guider le joueur, mais ne sont jamais une source de vérité sur l'accessibilité physique.
3. Notions à distinguer : praticabilité physique ; connectivité et accessibilité des destinations ; coûts et préférences d'itinéraire ; déplacements réellement effectués ; lignes de désir observées.
4. Une destination peut devenir inaccessible après une modification du terrain ; la navigation le constate quand c'est pertinent (demande de déplacement), et un trajet engagé peut être réévalué si son passage devient impraticable. Cela ne justifie pas, en soi, une vérification globale de connectivité à chaque modification.
5. Conséquence identifiée : le contrôle d'accès de la retouche de terrain (`LEVELING_ACCESS`, deux réseaux complets du village) impose une garantie non demandée. Il n'est ni optimisé ni remplacé tant que l'enquête n'a pas établi quels calculs restent nécessaires.
6. Méthode : supprimer une responsabilité injustifiée plutôt qu'optimiser indéfiniment son exécution. Besoins à prendre en compte sans les supposer communs à toutes les entités : convois, charrettes, gabarits, rayons de braquage, routes préférentielles, usure, déplacements militaires.

## Décisions de game design du 10 novembre 2026

Réponses de Tristan aux questions ouvertes du [diagnostic](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/DIAGNOSTIC-NAVIGATION-2026-10-31.md) §7 (validées). Elles cadrent la méthode de la refonte des trajets.

7. (réduite aux trajets économiques et à la science par la décision 25, puis aux seuls convois le 30 décembre 2026 : une expédition ne bloque plus aucun travail, voir la [spec visiteur](SPEC-VISITEUR-2026-12-29.md)) **Trajet engagé** : on garde le refus actuel. Une modification de terrain, de route, d'ancrage ou de construction qui couperait le passage d'une équipe en route est refusée (`ENGAGED_PASSAGE`). Un trajet engagé n'est donc jamais réévalué : il reste praticable jusqu'à son terme.
8. (remplacée par la décision 27 pour les trajets de village) **Les routes accélèrent** : la durée d'un trajet suit le coût de son chemin, une case de route comptant 0,7 s au lieu de 1 s (même facteur que la recherche, `ROAD_STEP_COST`). La pente n'entre pas dans la durée. Les durées restent figées au départ de la mission. Effet attendu : tournées plus courtes, équilibrage à vérifier.
9. (remplacée par la décision 26) **Lignes de désir observées** : les routes automatiques naissent des trajets réellement effectués, pas d'un réseau calculé vers tous les buts du village. Sans usure pour l'instant. Les routes automatiques existantes sont conservées comme état de départ. Le réseau « tous buts » n'a plus de responsabilité dans la simulation.
10. (réduite aux trajets économiques et à la science par la décision 25) **Lieu inaccessible** : seules les missions qui doivent s'y rendre sont refusées, au moment de la demande (`DESTINATION_UNREACHABLE`). Le bâtiment continue de produire ; aucun contrôle global d'accessibilité.
11. **Profils de déplacement** (piéton, charrette, convoi, armée) : reportés à l'arrivée des convois. La refonte garde le seul profil piéton cardinal, avec des caches qui pourront être indexés par profil.

Propositions du §8 de la [spec de la refonte](SPEC-REFONTE-TRAJETS-2026-11-10.md), validées telles quelles le 10 novembre :

12. **Seuil d'un sentier** : une arête devient un sentier à 3 passages ; un passage = une mission admise.
13. **Sentiers et bâtiments** : un bâtiment vers lequel aucune mission ne va n'a pas de sentier ni de promenade de loisir ; les routes automatiques existantes sont gardées ; le joueur pose une route s'il en veut une.
14. **Aspect** : tous les sentiers sont en terre ; seules les cases de route posées par le joueur sont pavées.
15. **Sentiers partagés** : une arête appartient au sol ; un village voit les sentiers de ses voisins (ni quantités ni stocks).
16. **Commerce et expéditions** ne laissent pas de sentier pour l'instant ; à revoir avec les convois.
17. **Équilibrage** : la baisse des durées sur route (jusqu'à 30 %) est livrée telle quelle, jugée sur le rapport de T1.
18. **Parcelle inaccessible** : seule la parcelle est écartée de la tournée, les autres partent.
19. **Chantier en attente `budget` répétée** : abandonné après 3 réveils, motif affiché dans la fiche du chantier.

## Décisions de game design du 15 novembre 2026

Tranchées par Tristan pour T3 ([plan](SPEC-REFONTE-TRAJETS-2026-11-10.md) §17).

20. **Exploration** : une exploration compte comme un passage, comme un relevé (marche locale).
21. **Pas de rattrapage** : les missions antérieures à T3 ne comptent pas ; l'état de départ est l'affichage du jour (décision 9) et le comptage commence à la migration 085.
22. **Promenades** (mode sentiers) : un habitant se promène vers sa maison dès qu'un sentier ou une case de route rejoint sa case ou une case libre voisine ; une maison qu'aucun sentier ne rejoint n'a pas de promenade.

## Décisions de game design du 22 novembre 2026

23. **Diagonales.** Les trajets à pied vont dans 8 directions. Un pas en diagonale coûte √2 fois un pas droit, en coût comme en durée (la décision 8 est conservée). Remplace le « piéton cardinal » de la décision 11.
24. **Refonte du cœur de recherche maintenant**, par remplacement, avec une seule recette sur le résultat final. Spec : [trajets à 8 directions](SPEC-TRAJETS-8-DIRECTIONS-2026-11-22.md).

## Décisions de game design du 30 novembre et du 24 décembre 2026

Spec : [trajets de village](SPEC-TRAJETS-DE-VILLAGE-2026-12-24.md). Tant que ses tranches ne sont pas livrées, le code suit encore les décisions précédentes.

25. **Deux familles de trajets** (30 novembre). Trajets de village (récoltes, chantiers, souches, jardins) : affichage, sans vérification d'accessibilité. Trajets économiques (deux villages distincts) : calculés une fois par le serveur, exacts et déterministes. La voirie est décorative.
26. **Sentiers de passage abandonnés** (24 décembre). Le navigateur trace les routes automatiques de l'hôtel de ville vers chaque bâtiment, comme sur l'alpha du 5 novembre. Remplace les décisions 9, 12 à 16 et 20 à 22.
27. **Durée d'un trajet de village** (24 décembre) : une seconde par case à vol d'oiseau, un pas en diagonale comptant √2, sans effet des routes ni du relief. Remplace les décisions 8 et 17 pour ces trajets.
28. **Pierre** (24 décembre) : seul le refus « inaccessible » disparaît. Hors de portée, clairière protégée et case intérieure restent refusés, à traiter dans une tranche à part. Avec la décision 25, les décisions 18 et 19 n'ont plus d'objet.
29. **Départ des maisons** (24 décembre). À l'écran, une mission de village peut mobiliser un habitant qui est dans une maison, au lieu de toujours partir de l'hôtel de ville ; après la récolte, il va à l'hôtel de ville. La durée reste celle de la décision 27.

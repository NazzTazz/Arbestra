# Le visiteur : un cartographe s'arrête chez le voisin

29 décembre 2026. Se rattache au ticket [#94](https://github.com/NazzTazz/Arbestra/issues/94). Statut : **spec proposée, rien n'est codé, la feuille de route n'est pas modifiée**.

## 1. Intention

Donner une raison de revenir : **quelqu'un est chez toi, et il attend ta réponse**. De l'autre côté, le voyageur attend un récit qu'un autre joueur a contribué à écrire.

**Idée de Tristan (29 décembre)** : un cartographe en expédition traverse le village d'un voisin, qui peut cliquer dessus et interagir.

**Déjà validé (28 décembre, [spec Université](SPEC-UNIVERSITE-SCIENCES-DECOUVERTE.md) §7)** : le village visité est prévenu du passage d'un inconnu, sans découvrir pour autant le village du visiteur. Le cartographe peut porter un message.

**Décidé par Tristan le 29 décembre** :

- le visiteur campe **48 heures** au plus ;
- il peut **emmener des ressources en offrande**, dans la limite de ce que porte un cartographe : **250**.

Le reste de cette page est **proposé**.

## 2. Ce qui existe aujourd'hui

- Une expédition est une activité du village de départ. Son trajet et ses heures sont fixés au départ ; le retour refait l'aller en sens inverse.
- Ses découvertes n'arrivent qu'au retour. Un rappel fait revenir le cartographe avec ce qu'il a déjà vu.
- Les autres joueurs ne la voient pas : le trafic public ne contient que les convois marchands.
- Le trajet passe au plus à une seconde par case. Un village serait donc traversé en moins d'une minute : **sans arrêt, il n'y a pas de rencontre**.

## 3. Le parcours

### Le voyageur

1. À l'envoi, une case cochée d'avance : **« S'arrêter chez les voisins »**. Elle annonce le retard possible, 48 heures au plus.
   Une **offrande** facultative : jusqu'à 250 unités en tout, prises dans son stock au départ. C'est la règle des convois, un habitant pour 250.
2. Si le trajet aller passe à 16 cases ou moins d'un bâtiment d'un autre joueur, le cartographe y campe. Un seul arrêt par expédition, chez le premier village rencontré.
3. Le joueur sait que son cartographe campe quelque part, sans savoir chez qui. Il peut le rappeler à tout moment.
4. Au retour, le récit raconte l'accueil reçu, dans la voix de l'Oracle.

### L'hôte

1. Une notification, puis un repère qui reste tant que le visiteur est là : « Un voyageur a posé son sac près de chez vous. Il a l'air d'avoir des choses à raconter. »
2. Dans le village, un personnage près d'un feu de camp, visible de jour comme de nuit. On le touche pour ouvrir sa fiche.
3. Un seul geste par visite :

| Geste | Pour l'hôte | Pour le voyageur |
|---|---|---|
| **Offrir un repas** (10 carottes) | un récit qui contient **une vraie information** : la direction et la distance approximative d'un lieu vu en route | son cartographe revient l'énergie pleine |
| **Comparer les cartes** | les cases vues en route par le voyageur, dans la limite du §4 | les cases connues de l'hôte à 48 cases autour du camp |
| **Le laisser repartir** | rien, l'offrande repart avec lui | il reprend sa route aussitôt |

4. Le visiteur repart dès la réponse. Sans réponse, il lève le camp après **48 heures**, sans reproche ni pénalité.
5. **L'offrande** est visible sur sa fiche. L'hôte la reçoit avec son repas ou sa comparaison de cartes, sans avoir à choisir entre les deux.

Quarante-huit heures, pour qu'un joueur absent une journée entière trouve encore son visiteur.

## 4. Règles

- **Personne ne peut nuire.** Pas de vol, de capture ni de retard volontaire. L'hôte ne peut que donner ou laisser partir.
- **L'origine reste secrète.** L'hôte ne voit ni le nom du joueur, ni son village, ni sa destination. La carte partagée exclut les cases à moins de 32 cases du village du voyageur, et ne dit pas d'où vient le trajet.
- **Le voyageur apprend qui l'a reçu** : au retour, le village hôte figure dans ses rapports, daté.
- **Camper ne fatigue pas** : l'énergie du cartographe ne bouge pas. Il reste indisponible pour son village.
- **Un repas ne touche qu'un seul village** : les carottes viennent de l'hôte, rien n'est écrit chez le voyageur dans la même transaction.
- **Une offrande n'est jamais perdue ni créée.** Elle quitte le stock au départ. Si personne ne la reçoit (aucun village croisé, refus, pas de réponse, rappel), le cartographe la rapporte. Rapporter ce qu'il porte n'est pas un remboursement.
- **L'offrande est un cadeau** : aucun retour n'est promis, et l'hôte ne sait pas de qui elle vient.
- **Trois visiteurs au plus** campent à la fois dans un village. Au-delà, le suivant passe sans s'arrêter.
- **Pas d'aller-retour entre complices** : un même joueur ne s'arrête chez un même hôte qu'une fois par 24 heures.
- **Pas de message libre dans cette tranche** : il demande une modération, déjà prévue avant la bêta publique.

## 5. Le risque : ne jamais se croiser

À huit villages dans un grand monde, un trajet passe rarement près de quelqu'un. Une mécanique que personne ne rencontre ne sert à rien.

**Mesuré le 29 décembre sur l'alpha**, en lecture seule :

- 24 expéditions en tout, la dernière le 11 novembre ; aucune depuis la version du 26 décembre, qui les facilite ;
- 3 sont passées à 16 cases ou moins d'un bâtiment d'un autre joueur, aucune à 16 cases ou moins d'une mairie ;
- les 21 autres sont restées à 38 cases ou plus de tout voisin : ce sont de courtes sorties ;
- 2 de ces 3 passages sont de grands voyages, lancés le même jour par le même joueur ; chacun est passé près de trois villages ;
- aucun joueur n'a encore de rapport sur un village voisin.

L'échantillon est petit, mais il va dans le même sens : **les courtes sorties ne croisent personne, les grands voyages croisent du monde**. Laisser faire le hasard ne suffit pas.

Limites : seuls les bâtiments encore debout sont comptés ; les villages ont des constructions jusqu'à une centaine de cases de leur mairie, donc un camp se place près du bâtiment croisé, pas près de la mairie.

**Proposé pour provoquer la rencontre** : l'Oracle signale une fumée. « On voit de la fumée vers l'est. Quelqu'un fait cuire quelque chose, ou brûle sa maison. » Le joueur peut envoyer un cartographe **« Suivre la fumée »** : il va vers le voisin le plus proche qu'il n'a pas encore rencontré. Le joueur n'en connaît que la direction, jamais les coordonnées. Géographie 2 est nécessaire, comme pour toute reconnaissance aujourd'hui.

Cela garde l'esprit de la brume : l'existence d'un voisin se devine, son village se découvre.

## 6. Technique, en bref

- **Une table de visites** (migration additive, prochain numéro libre) : monde, activité, village hôte, lieu du camp, arrivée, départ prévu, réponse et date. L'arrêt est choisi à l'admission de l'expédition, le trajet étant déjà connu.
- **Échéance** : l'activité réserve dès le départ la durée maximale du camp.
- **Deux villages, jamais dans la même transaction.** La réponse prend le village hôte, débite les carottes et enregistre le geste, puis réveille une tâche du village voyageur. Cette tâche prend son propre village et avance l'heure du retour.
- **Offrande** : ressource et quantité sont inscrites sur l'activité, débitées avec le départ. L'hôte est crédité dans la transaction de sa réponse ; sinon, le voyageur l'est au retour. Un seul des deux crédits est possible, à prouver par test. Ces mouvements entreront dans le registre des ressources ([#18](https://github.com/NazzTazz/Arbestra/issues/18)) quand il existera.
- **Relecture des conditions à l'arrivée** : si le village hôte a disparu, s'est éloigné ou est complet, le voyageur continue sans s'arrêter.
- **Réponse et rappel en même temps** : le premier enregistré l'emporte, l'autre reçoit une explication claire. À tester avec un entrelacement forcé.
- **Visibilité** : la visite est publiée dans le flux du village hôte, pas dans le trafic public. Aucun identifiant de compte ou de village d'origine ne part vers le client de l'hôte, y compris dans les identifiants techniques.
- **Découvertes** : celles de l'hôte sont acquises à sa réponse, celles du voyageur au retour. Le partage est borné et enregistré par lot.
- **Hors connexion** : tout avance sans aucun des deux joueurs.

## 7. Tranches

1. **Suivre la fumée** : sans elle, les rencontres seraient trop rares (§5).
2. **Une rencontre complète** : offrande, camp, repère, fiche, repas, récit. Une dizaine de récits, relus par Tristan.
3. **Comparer les cartes.**

Les tranches 1 et 2 sont livrées ensemble : suivre une fumée sans rencontre au bout serait une promesse vide.

Plus tard : messages, choix en route, cartographe perdu qui s'installe chez l'hôte (déjà validés dans #94).

## 8. Exemples de récits

- *Pour l'hôte, après un repas* : « Il a mangé pour trois. Entre deux bouchées, il a parlé d'un gros rocher gris, à une centaine de cases au nord. Il avait l'air sérieux. Il avait surtout de la soupe dans la barbe. »
- *Pour le voyageur, bien reçu* : « Votre cartographe est rentré. Un village inconnu lui a offert à dîner. Il demande pourquoi, ici, on ne fait jamais ça. »
- *Pour le voyageur, sans réponse* : « Il a campé deux jours devant un village endormi. Il en a profité pour compter les étoiles. Il s'est trompé. »
- *Pour l'hôte, avec une offrande* : « Il a posé un sac devant la porte, puis il a regardé ailleurs, très fort. Je crois que c'est pour vous. »

## 9. Fini quand

- Sur le dev local, avec deux comptes, l'hôte trouve un visiteur après une absence, répond, et le voyageur lit la conséquence au retour.
- Des tests prouvent que l'origine du voyageur ne sort jamais du serveur, qu'aucun cartographe ne reste bloqué et qu'aucune ressource, repas ou offrande, n'est débitée ou créditée deux fois.
- Après deux semaines d'alpha, on sait combien de visites ont eu lieu et combien ont reçu une réponse. Trop peu de visites : revoir la fumée. Trop peu de réponses : revoir les gestes.

## 10. À trancher par Tristan

| Question | Recommandation |
|---|---|
| L'arrêt est-il au choix du voyageur ? | oui, coché d'avance |
| L'hôte apprend-il d'où vient le visiteur ? | non, comme déjà validé |
| Que devient une offrande que personne n'a reçue ? | le cartographe la rapporte |
| Suivre la fumée | oui, et en premier : la mesure montre que les croisements sont rares |

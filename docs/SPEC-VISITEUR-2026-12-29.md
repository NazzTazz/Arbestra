# Le visiteur : un cartographe s'arrête chez le voisin

29 décembre 2026. Se rattache au ticket [#94](https://github.com/NazzTazz/Arbestra/issues/94). Statut : **décisions du §1 et découpage du §7 validés par Tristan ; tranches 1 à 3 fusionnées ; règles de la tranche 4 (suivre la fumée) validées le 29 décembre, à valider en local ; la tranche 5 est proposée**.

## 1. Intention

Donner une raison de revenir : **quelqu'un est chez toi, et il attend ta réponse**. De l'autre côté, le voyageur attend un récit qu'un autre joueur a contribué à écrire.

**Idée de Tristan (29 décembre)** : un cartographe en expédition traverse le village d'un voisin, qui peut cliquer dessus et interagir.

**Déjà validé (28 décembre, [spec Université](SPEC-UNIVERSITE-SCIENCES-DECOUVERTE.md) §7)** : le village visité est prévenu du passage d'un inconnu, sans découvrir pour autant le village du visiteur. Le cartographe peut porter un message.

**Décidé par Tristan le 29 décembre** :

- le visiteur campe **48 heures** au plus ;
- il peut **emmener une ressource en offrande**, **200** unités, et **20 carottes pour la route** (choix simplifié le 30 décembre, voir §3) ;
- un cartographe fatigué **fait étape** : il pose sa tente, dort, et repart quand il a retrouvé son énergie ;
- une expédition qui s'est arrêtée chez un voisin **ne bloque plus les constructions** sur son trajet ;
- si l'hôte ne s'est pas connecté pendant le camp, **un message dans le Grimoire** : « Un visiteur s'est présenté dans votre village, mais vous n'étiez pas là. » Le jeu note la présence de l'hôte quand son écran a montré le visiteur ; une visite manquée reste connue sept jours ;
- une offrande que personne n'a reçue **revient avec le cartographe** ;
- l'arrêt chez les voisins est **au choix du voyageur, coché d'avance** ;
- le visiteur campe dans **une petite tente**, que Tristan modélise ;
- l'hôte peut choisir de **l'héberger dans une maison en dur** ; le jeu choisit la maison, la plus proche qui a un lit libre ;
- **le jour, le voyageur se promène** dans le village, à huit cases au plus de sa tente ; quand l'hôte la touche, **il arrive en courant** ;
- **la nuit, il dort dans sa tente**, couché, visible par l'entrée, un feu de camp allumé devant ; quand l'hôte la touche, **il sort** ;
- toucher un bâtiment pour y envoyer un cartographe choisit **la case libre la plus proche** ;
- **aucun point cardinal dans les textes** : la carte tourne et le monde est un tore. Le récit du repas donne la distance, et un bouton « Regarder par là » descend la caméra près du campement et la tourne vers l'horizon, dans la bonne direction.

Le reste de cette page est **proposé**.

## 2. Ce qui existe aujourd'hui

- Une expédition est une activité du village de départ. Son trajet et ses heures sont fixés au départ ; le retour refait l'aller en sens inverse.
- Ses découvertes n'arrivent qu'au retour. Un rappel fait revenir le cartographe avec ce qu'il a déjà vu.
- Les autres joueurs ne la voient pas : le trafic public ne contient que les convois marchands.
- Le trajet passe au plus à une seconde par case. Un village serait donc traversé en moins d'une minute : **sans arrêt, il n'y a pas de rencontre**.

## 3. Le parcours

### Le voyageur

1. À l'envoi, une case cochée d'avance : **« Camper chez les voisins (48 h max) »** (libellé de Tristan, 31 décembre). L'offrande se choisit dessous, sur deux colonnes : rien et carottes, puis bois et pierre, bruts et taillés.
   Une **offrande** facultative : une seule ressource, choisie parmi les icônes du marché, toujours 200 unités ; sinon rien. Et **20 carottes de route**, embarquées d'office. Le tout est pris dans son stock au départ (décision de Tristan, 30 décembre ; avant, quantités libres jusqu'à 200 et 50). Une ressource dont le stock est insuffisant est grisée ; avec moins de 20 carottes, il part avec ce qu'il y a. Une offrande de carottes demande donc 220 carottes.
2. Si le trajet aller passe à 16 cases ou moins d'un bâtiment d'un autre joueur, le cartographe y campe. Un seul arrêt par expédition, chez le premier village rencontré.
3. Le joueur sait que son cartographe campe quelque part, sans savoir chez qui. Il peut le rappeler à tout moment.
4. Au retour, le récit raconte l'accueil reçu, dans la voix de l'Oracle.

### L'hôte

1. Une notification, puis un repère qui reste tant que le visiteur est là : « Un voyageur a posé son sac près de chez vous. Il a l'air d'avoir des choses à raconter. »
2. Dans le village, une petite tente, visible de jour comme de nuit. On la touche pour ouvrir la fiche du voyageur, qui la rejoint tant que la fiche est ouverte.
3. **L'héberger**, s'il reste une place dans une maison : la tente est repliée et le visiteur s'installe. Ce n'est pas la réponse finale : il reste jusqu'au geste suivant, ou jusqu'à la fin des 48 heures. Il repart l'énergie pleine.
4. Un seul de ces gestes par visite, hébergé ou non :

| Geste | Pour l'hôte | Pour le voyageur |
|---|---|---|
| **Offrir un repas** (2 carottes) | un récit qui contient **une vraie information** : la direction et la distance approximative d'un lieu vu en route (la direction se montre, elle ne s'écrit pas) | son cartographe récupère 2 points d'énergie, comme pour deux repas |
| **Comparer les cartes** | les cases vues en route par le voyageur, dans la limite du §4 | les cases connues de l'hôte à 48 cases autour du camp |
| **Le laisser repartir** | rien, l'offrande repart avec lui | il reprend sa route aussitôt |

5. Le visiteur repart dès la réponse. Sans réponse, il lève le camp après **48 heures**, sans reproche ni pénalité.
6. **L'offrande** est visible sur sa fiche. L'hôte la reçoit au premier accueil : hébergement, repas ou comparaison de cartes.

Quarante-huit heures, pour qu'un joueur absent une journée entière trouve encore son visiteur.

## 4. Règles

- **Personne ne peut nuire.** Pas de vol, de capture ni de retard volontaire. L'hôte ne peut que donner ou laisser partir.
- **L'origine reste secrète.** L'hôte ne voit ni le nom du joueur, ni son village, ni sa destination. La carte partagée exclut les cases à moins de 32 cases du village du voyageur, et ne dit pas d'où vient le trajet.
- **Le voyageur apprend qui l'a reçu** : au retour, le village hôte figure dans ses rapports, daté.
- **Camper ne fatigue pas** : l'énergie du cartographe ne bouge pas. Il reste indisponible pour son village.
- **Les étapes** (détails proposés) : à bout de forces, le cartographe mange d'abord une carotte de route, qui lui rend 1 point, avec la limite de deux repas entre deux repos. Sinon il dort cinq heures, là où il est, et repart l'énergie pleine. Le temps choisi à l'envoi est du temps de marche et de relevé ; les nuits s'y ajoutent. Les carottes non mangées reviennent. Rappelé pendant son sommeil, il finit sa nuit avant de rentrer.
- **Partir fatigué devient possible** : il faut un cartographe éveillé, plus l'énergie de tout le trajet. Le plus reposé part le premier.
- **Personne d'éveillé : l'ordre attend** (validé par Tristan, 30 décembre 2026). Le reçu reste `pending`, avec `waiting: true` : il n'expire pas, compte dans les quatre départs du village et se retire par la commande `cancel`. Le coordinateur reprend le plus ancien dès qu'un cartographe du village est éveillé et libre, et recalcule son trajet. Tant qu'un départ n'est pas parti, aucun travail ordinaire ne prend un cartographe. Le sac est rempli au départ ; si l'offrande manque alors, le départ est refusé et le joueur en est averti.
- **Un repas ne touche qu'un seul village** : les carottes viennent de l'hôte, rien n'est écrit chez le voyageur dans la même transaction.
- **Une offrande n'est jamais perdue ni créée.** Elle quitte le stock au départ. Si personne ne la reçoit (aucun village croisé, refus, pas de réponse, rappel), le cartographe la rapporte. Rapporter ce qu'il porte n'est pas un remboursement.
- **L'offrande est un cadeau** : aucun retour n'est promis, et l'hôte ne sait pas de qui elle vient.
- **Héberger ne prive personne.** Le visiteur prend un couchage libre dans une maison, jamais à l'hôtel de ville. Il ne compte pas dans la population de l'hôte et ne freine pas les arrivées. Si la maison est démolie, il ressort sa tente.
- **La tente ne gêne pas.** Elle occupe une case libre près du bâtiment croisé, sans la réserver. Si l'hôte construit dessus, elle se déplace.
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

**Proposé pour provoquer la rencontre** : l'Oracle signale une fumée. « On voit de la fumée vers l'est. Quelqu'un fait cuire quelque chose, ou brûle sa maison. » Le joueur peut envoyer un cartographe, par le bouton **« Explorer la zone »** : il va vers le voisin le plus proche qu'il n'a pas encore rencontré. Le joueur n'en connaît que la direction, jamais les coordonnées. Géographie 2 est nécessaire, comme pour toute reconnaissance aujourd'hui.

**Validé par Tristan le 29 décembre (tranche 4)** :

- une seule fumée à la fois, vers le voisin le plus proche jamais rencontré ; l'Oracle la signale, « Regarder par là » la montre ;
- la voir est ouvert à tous, la suivre demande Géographie 2 ;
- **la fumée se voit du village** (décision de Tristan, 30 décembre, recette validée le même jour) : elle part de l'hôtel de ville dans sa direction et s'efface quand la vue s'éloigne du village, entière jusqu'à 32 cases au-delà du dernier bâtiment, disparue à 64. À mi-chemin, l'Oracle dit une fois par fumée : « On ne rattrape pas une fumée avec les yeux. Un cartographe, lui, a des jambes. » Avancer la vue vers elle ne mène donc nulle part : seul un cartographe la rejoint ;
- avant le départ, le client ne reçoit qu'une direction approximative (un seizième de tour) : ni nom, ni distance, ni lieu. Une fois le cartographe parti, son trajet se voit comme celui de toute expédition ;
- **la fumée réserve la rencontre, pas le lieu** (décision de Tristan, 30 décembre) : le rapport sur le voisin, son entrée dans les villages connus et la fumée suivante ne s'obtiennent qu'en arrivant à sa porte. Le lieu n'est pas un secret aujourd'hui : la vue Régions montre les villages voisins, et le trajet du cartographe se voit dès son départ, y compris s'il est rappelé aussitôt. Rien n'est donc caché de ce trajet. Le jour où la brume cachera les villages jamais rencontrés, la fin du trajet d'une fumée, son lieu d'arrivée et sa durée devront l'être dans le même chantier (reçu de l'ordre, état scientifique, synchronisation, dessin du cartographe) ;
- le voisin n'est prévenu de rien avant l'arrivée du voyageur ;
- au retour, le voisin est connu, même s'il n'a pas pu recevoir le voyageur, et la fumée suivante apparaît. Rappelé en route, le cartographe ne rapporte rien ;
- si aucun trajet n'est trouvé, la fumée se dissipe et celle du voisin suivant apparaît. Elle peut revenir sept jours plus tard (durée proposée). Une recherche qui manque seulement de temps (serveur chargé) ne dissipe rien, pas plus qu'un village dont la propre sortie est bouchée par ses bâtiments : l'envoi échoue, la fumée reste ;
- le budget d'une fumée est celui du serveur, le plus long possible, quel que soit celui de la demande. Un cartographe qui a fait demi-tour avant le voisin ne le rencontre pas : le rapport n'est écrit que si le relevé s'est fait à sa porte ;
- **aucun travail n'est refusé en travers du trajet d'une expédition**, kit de départ et installation d'un village compris (décision de Tristan, 30 décembre) : suivre une fumée l'amène à six cases de l'hôtel de ville du voisin, dont les constructions seraient bloquées pendant tout l'aller-retour. Les convois gardent leur passage.

Cela garde l'esprit de la brume : l'existence d'un voisin se devine, son village se découvre.

## 6. Technique, en bref

- **Une table de visites** (migration additive, prochain numéro libre) : monde, activité, village hôte, lieu du camp, arrivée, départ prévu, réponse et date. L'arrêt est choisi à l'admission de l'expédition, le trajet étant déjà connu.
- **Échéance** : l'heure du retour est repoussée de 48 heures à l'arrivée au camp, pas au départ. Annoncée dès le départ, elle dirait au joueur que quelqu'un habite sur sa route.
- **Offrande sans voisin** : elle est débitée même si aucun village n'est sur le trajet, pour la même raison.
- **Réveils** : une expédition peut avoir plusieurs échéances en attente (arrivée, retour, retour après le camp). La base n'en gardait qu'une par expédition ; la migration 091 l'autorise.
- **Deux villages, jamais dans la même transaction.** La réponse prend le village hôte, débite les carottes et enregistre le geste, puis réveille une tâche du village voyageur. La ligne de la visite, verrouillée, départage la réponse et le rappel. Cette tâche prend son propre village et avance l'heure du retour.
- **Offrande** : ressource et quantité sont inscrites sur l'activité, débitées avec le départ. L'hôte est crédité dans la transaction de sa réponse ; sinon, le voyageur l'est au retour. Un seul des deux crédits est possible, à prouver par test. Ces mouvements entreront dans le registre des ressources ([#18](https://github.com/NazzTazz/Arbestra/issues/18)) quand il existera.
- **Relecture des conditions à l'arrivée** : si le village hôte a disparu, s'est éloigné ou est complet, le voyageur continue sans s'arrêter.
- **Réponse et rappel en même temps** : le premier enregistré l'emporte, l'autre reçoit une explication claire. À tester avec un entrelacement forcé.
- **Visibilité** : la visite est publiée dans le flux du village hôte, pas dans le trafic public. Aucun identifiant de compte ou de village d'origine ne part vers le client de l'hôte, y compris dans les identifiants techniques.
- **Découvertes** : celles de l'hôte sont acquises à sa réponse, celles du voyageur au retour. Le partage est borné et enregistré par lot.
- **Hors connexion** : tout avance sans aucun des deux joueurs.

- **Trajet protégé** : on ne peut pas construire sur le trajet d'une expédition en cours. Dès qu'elle s'est arrêtée chez un voisin, cette protection tombe. Son heure de retour ne change pas ; au pire, on la verra passer à travers un bâtiment neuf.

## 7. Découpage proposé

Une PR par tranche. Rien ne change pour les joueurs avant la tranche 3 : le serveur n'arrête un cartographe que si le client le demande.

1. **Serveur, le voyage** : table des visites, offrande débitée au départ et rapportée, choix de l'arrêt, camp de 48 heures, rappel. Preuves : conservation des ressources, aucun cartographe bloqué.
   **Suite du voyage** : étapes de sommeil, carottes de route, constructions débloquées. Demandées par le client elles aussi (`restOnTheWay`), donc sans effet avant la tranche 3.
2. **Serveur, l'accueil** : héberger, offrir un repas, laisser repartir ; retour avancé par une tâche du village voyageur ; visite publiée chez l'hôte sans l'origine. Le passage reste enregistré quand l'hôte était absent. Preuves : réponse et rappel simultanés, deux réponses simultanées, maison démolie.
3. **Ce que l'on voit** : tente et personnage, repère, fiche du visiteur, case « Camper chez les voisins », choix de l'offrande et des carottes, étapes, récits, message du Grimoire à l'hôte absent. Recette de Tristan avec deux comptes, textes compris. Côté serveur, elle ajoute le lieu raconté pendant le repas et le récit du retour.
4. **Suivre la fumée** : l'indice de l'Oracle et l'envoi vers le voisin inconnu le plus proche.
5. **Comparer les cartes**, après les premiers retours.

**Les tranches 1 à 4 vont ensemble sur l'alpha** : sans la fumée, presque personne ne se croiserait (§5).

Plus tard : messages, choix en route, cartographe perdu qui s'installe chez l'hôte (déjà validés dans #94).

## 8. Exemples de récits

- *Pour l'hôte, après un repas* : « Il a mangé pour trois. Entre deux bouchées, il a parlé d'un gros rocher gris, à une centaine de cases, « par là-bas ». Il avait l'air sérieux. Il avait surtout de la soupe dans la barbe. »
- *Pour le voyageur, bien reçu* : « Votre cartographe est rentré. Un village inconnu lui a offert à dîner. Il demande pourquoi, ici, on ne fait jamais ça. »
- *Pour le voyageur, sans réponse* : « Il a campé deux jours devant un village endormi. Il en a profité pour compter les étoiles. Il s'est trompé. »
- *Pour l'hôte, quand il l'héberge* : « Il a plié sa tente en quatre secondes. Il a mis une heure à la faire rentrer dans son sac. »
- *Pour l'hôte, avec une offrande* : « Il a posé un sac devant la porte, puis il a regardé ailleurs, très fort. Je crois que c'est pour vous. »

## 9. Fini quand

- Sur le dev local, avec deux comptes, l'hôte trouve un visiteur après une absence, répond, et le voyageur lit la conséquence au retour.
- Des tests prouvent que l'origine du voyageur ne sort jamais du serveur, qu'aucun cartographe ne reste bloqué et qu'aucune ressource, repas ou offrande, n'est débitée ou créditée deux fois.
- Après deux semaines d'alpha, on sait combien de visites ont eu lieu et combien ont reçu une réponse. Trop peu de visites : revoir la fumée. Trop peu de réponses : revoir les gestes.

## 10. À trancher par Tristan

| Question | Recommandation |
|---|---|
| L'hôte apprend-il d'où vient le visiteur ? | non, comme déjà validé |
| Que gagne-t-on à héberger ? | le voyageur repart l'énergie pleine ; le repas n'en rend que 2 points |
| Suivre la fumée | oui, et en premier : la mesure montre que les croisements sont rares |

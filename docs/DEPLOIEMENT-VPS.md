# Déploiements natifs OVH : alpha et staging

**2 janvier 2027 — accessoires au bord des routes :** `alpha-2027.01.02.1` (commit `7b024fa`, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/53237062399)), migrations 097 et 098, après la recette de Tristan sur `staging-2027.01.02.1` et sur son accord. Base copiée en 1,7 s, migrée en 1,3 s ; la reprise des accessoires de coin en a déplacé 71 et n'en a laissé aucun de côté. Trois services actifs, [contrôles publics verts](https://github.com/NazzTazz/Arbestra/actions/runs/53237792270) en alpha. Ancienne base gardée : `arbestra_alpha_old_20270102024536`. Pas vérifié : l'alpha dans un navigateur, avec un compte de joueur.

**2 janvier 2027 — accessoires au bord des routes et atelier des places, staging seul :** `staging-2027.01.02.1` (commit `63e98dc`, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/53229670285)), migrations 097 et 098. Base copiée en 1,5 s, migrée en 1,2 s ; la reprise des accessoires de coin en a déplacé 71 et n'en a laissé aucun de côté. Trois services actifs, [contrôles publics verts](https://github.com/NazzTazz/Arbestra/actions/runs/53230459061) en staging. Ancienne base gardée : `arbestra_staging_old_20270102013537`. L'alpha n'a pas été touchée. Pas vérifié : staging dans un navigateur, avec un compte de joueur.

**Nuit du 31 décembre 2026 au 1er janvier 2027 — le bois repousse :** `alpha-2027.01.01.1` (commit `2bd5515`, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/53049414826)), migration 096. Répétée juste avant sur une copie du jour, supprimée ensuite : 1,8 s, aucun stock ni village modifié. Bois avant, sur la copie et après la livraison : 5 822 800 sur 1 990 cases, 121 troncs entamés, 3 030 souches ; aucune case en écart avec la somme de ses arbres, aucun tronc pourri ni souche adulte. Sur la copie, le bois vu par le jeu ne change pas à la livraison, à 48 h ni à 71 h. `db:check-plans` : aucun plan partagé plus lent, mais cinq requêtes sans ligne renvoyée, donc non prouvées. Contrôle public vert ; ancienne base gardée : `arbestra_alpha_old_20261231224155`.

**31 décembre 2026 — mot de passe oublié, en urgence :** `staging-2026.12.31.6` (commit `e8484f5`, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/53043125265)), puis `alpha-2026.12.31.2` (commit `e2c9cd4`, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/53044710696)), parti du tag alpha précédent avec ce seul correctif. Aucune migration. Boîte d'envoi réglée avant la livraison. Sur staging, un vrai mail est arrivé en boîte de réception Gmail et son lien a changé le mot de passe. Contrôles publics verts en staging et en alpha.

**31 décembre 2026 — scies des chantiers et gains qui suivent le geste, staging seul :** `staging-2026.12.31.5` (commit `4edf685`, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/53034507925)). Aucune nouvelle migration. Contrôles publics verts en staging et en alpha. L'alpha n'a pas été touchée.

**31 décembre 2026 — tronc couché et équipes prioritaires, staging seul :** `staging-2026.12.31.4` (commit `86f0b7a`, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/53025511327)). Aucune nouvelle migration. Contrôles publics verts en staging et en alpha. L'alpha n'a pas été touchée.

**31 décembre 2026 — trajets entre accessoires, staging seul :** `staging-2026.12.31.3` (commit `85053c8`, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/53011079633)). Aucune nouvelle migration. Trois services actifs, contrôles publics verts en [staging](https://github.com/NazzTazz/Arbestra/actions/runs/53012305197) et en [alpha](https://github.com/NazzTazz/Arbestra/actions/runs/53012312115). L'alpha n'a pas été touchée.

**31 décembre 2026 — repousse du bois, staging seul :** `staging-2026.12.31.2` (commit `93496f6`, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/52881300829)). Migration 096 : base copiée en 1,4 s, migrée en 2,1 s. Le bois restant de chacune des 506 cases entamées égale celui de ses arbres, avant comme après ; total inchangé. Comptes, villages et bâtiments en même nombre ; trois services actifs ; aucune erreur dans le journal de l'API ; [contrôles publics verts](https://github.com/NazzTazz/Arbestra/actions/runs/52882161890). L'alpha n'a pas été touchée.

**31 décembre 2026 — hôtel de ville, départ au réveil, vue Régions :** `staging-2026.12.31.1` ([déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/52878940217)), puis `alpha-2026.12.31.1` ([déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/52880208735)), sur le même commit `8078dde`. Aucune migration. Comptes, villages et bâtiments en même nombre avant et après ; trois services actifs ; aucune erreur dans le journal de l'API juste après la livraison ; contrôles publics verts sur [staging](https://github.com/NazzTazz/Arbestra/actions/runs/52879904491) et sur [l'alpha](https://github.com/NazzTazz/Arbestra/actions/runs/52881116421). Village chargé et vue Régions parcourue sur staging ; aucun parcours navigateur authentifié sur l'alpha.

**30 décembre 2026 — visiteurs, fumée et croix de fermeture :** `staging-2026.12.30.3` (commit `c9040ed`, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/52787523415)), puis `alpha-2026.12.30.1` (commit `db3022b`, même contenu, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/52793644471)). Sur l'alpha, migrations 088 à 095 : base copiée en 1,9 s, migrée en 1,3 s. Comptes, villages et bâtiments en même nombre avant et après ; trois services actifs ; aucune erreur dans le journal de l'API juste après la livraison ; [contrôles publics verts](https://github.com/NazzTazz/Arbestra/actions/runs/52794845119). Aucun parcours navigateur authentifié sur l'alpha.

**29 décembre 2026 — correctif de fluidité :** `alpha-2026.12.29.1` (commit `1d522c6`, [nᵒ 159](https://github.com/NazzTazz/Arbestra/pull/159), [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/52604135128)), pris sur la version en ligne. Sans migration.

**27 décembre 2026 — chargement et barre :** `staging-2026.12.27.1` (commit `d31c5c3`, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/52037609321)), puis `alpha-2026.12.27.1` (commit `3c6a97f`, qui ajoute les textes de l'Oracle et le changelog, [déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/52038500013)). Client seulement, sans migration. Premier essai de l'alpha arrêté avant le serveur par un test sensible au temps ([nᵒ 83](https://github.com/NazzTazz/Arbestra/pull/83)) ; vert à la relance. Version et trois services de l'alpha vérifiés sur le VPS, contrôles publics verts sur les deux. Aucun parcours navigateur authentifié.

**26 décembre 2026 — première livraison par copie et inversion des bases :** commit `174827e`, tags `staging-2026.12.26.2` puis `alpha-2026.12.26.1`. Nouveau script installé sur le VPS, essai réel sur staging depuis une copie de l'alpha, puis alpha. Migrations 082 à 087.

| | [Staging](https://github.com/NazzTazz/Arbestra/actions/runs/51965308687) | [Alpha](https://github.com/NazzTazz/Arbestra/actions/runs/51966402976) |
|---|---|---|
| Copie de la base | 1,3 s | 1,9 s |
| Migrations | 1,2 s | 1,2 s |

Sur les deux : comptes, villages, bâtiments et cases de route identiques avant et après ; les huit villages lus sans erreur par le code déployé ; contrôles publics verts. Aucun parcours navigateur authentifié. Le retour automatique à l'ancienne base est couvert par les tests, il n'a pas servi en réel.

**21 octobre 2026 — audit et optimisations des coûts serveur :** release `a3ae90d5953e9e26313cbd2d143a6722d7f5de43`, tags `staging-2026.10.21.3` et `alpha-2026.10.21.3`. [Déploiement staging](https://github.com/NazzTazz/Arbestra/actions/runs/39629365750), puis [alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39629711139) réussis, builds complets CI compris. Six contrôles publics réussis sur [staging](https://github.com/NazzTazz/Arbestra/actions/runs/39629610533) et [alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39630051094). Même révision, trois services actifs, santé API et sauvegarde pré-déploiement vérifiés directement sur le VPS. Aucune migration nouvelle, aucun seed/reset ni changement de configuration. Mesures, preuves locales et priorités restantes dans le [rapport d'audit](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/old/AUDIT-COUTS-SERVEUR-2026-10-21.md) ; aucune nouvelle recette métier authentifiée distante pendant cette publication.

**20 octobre 2026 — HUD et mise à jour complète des deux environnements :** release `a32c1fe40e02f0a10cb1e11d26fbceab19934469`, tags `staging-2026.10.20.2` et `alpha-2026.10.20.2`. [Déploiement staging](https://github.com/NazzTazz/Arbestra/actions/runs/39489685116), puis [alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39489994869) réussis, builds complets CI compris. HUD Population accepté, gestes et équipes d’exploitation, correctifs de file et de navigation. **La terraformation est désormais publiée en alpha aussi**, sur confirmation explicite de Tristan.

Migration 050 réussie en staging ; 049 puis 050 en alpha. Sauvegardes pré-migration, liens courants et SHA, trois services actifs par environnement, registre des migrations et assets du HUD vérifiés directement sur le VPS en lecture seule. [Six contrôles publics staging](https://github.com/NazzTazz/Arbestra/actions/runs/39489920267) et [six contrôles publics alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39490301816) verts. Aucun seed/reset distant ni changement de configuration. Recette fonctionnelle finale locale : deux parcours navigateur souris/tactile réussis ; pas de nouvelle session joueur authentifiée distante ni de garantie de latence sous charge. Preuves et limites dans le [handoff](../SESSION-HANDOFF.md).

**20 octobre 2026 — hotfix alpha Petibonom :** release `6283fb8`, tag `alpha-2026.10.20.1`, branche `hotfix/alpha-petibonom-navigation`, issue directement de l'ancienne alpha `14c6bed`. [Déploiement](https://github.com/NazzTazz/Arbestra/actions/runs/39472131445) et [six contrôles publics](https://github.com/NazzTazz/Arbestra/actions/runs/39472485694) réussis. Correction limitée aux caches de terrain, aucune nouvelle migration ni publication du HUD ou de la terraformation de staging. Lecture serveur complète de Petibonom vérifiée en 11,7 s ; retour navigateur joueur attendu. [Rapport et limites](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/old/INCIDENT-ALPHA-PETIBONOM-2026-10-20.md).

Deux installations indépendantes partagent le VPS et sa passerelle Caddy existante. Aucune image Docker Arbestra, aucune base dans un conteneur. Les projets déjà présents ne sont pas déplacés. PostgreSQL 17 et Node 24.22.0 tournent sur l'hôte ; le build est effectué sur GitHub, avec pnpm 10.15.1 et le lockfile.

| Environnement GitHub | Lobby | Jeu | NOC | Tag |
| --- | --- | --- | --- | --- |
| `alpha` | `play.arbestra.world` | `alpha.arbestra.world` | `noc.arbestra.world` | `alpha-*` |
| `staging` | `play.arbestra.fr` | `staging.arbestra.fr` | `noc.arbestra.fr` | `staging-*` |

Les six enregistrements A doivent pointer vers le VPS (anciens hôtes `play-beta`, `beta` et `noc-beta.arbestra.world` : redirections, voir `ops/deploy/sites.py`). Ne pas publier d'AAAA vers une autre machine. Les comptes, mondes, villages et sessions ne sont jamais copiés automatiquement entre les bases.

## Terraformation et jardins — première publication en staging, 20 octobre 2026

Release **`8f31f55870a42a51c98848235a7253ec9eceb279` déployée en staging** : tag `staging-2026.10.20.1`, [workflow réussi](https://github.com/NazzTazz/Arbestra/actions/runs/39401794254). Pinceau de terraformation, devis avec tolérance de durée de 10 %, protection des nouvelles fondations sur les flancs et accès aux jardins enclavés. Migration 049 (effectif jusqu’à 50) via la procédure existante de sauvegarde/migration ; trois services actifs et SHA de release confirmés. Aucun seed/reset, conversion de monde ou changement de configuration.

[Six contrôles publics staging verts](https://github.com/NazzTazz/Arbestra/actions/runs/39402101523). Recette utilisateur positive et preuves locales dans le [handoff](../SESSION-HANDOFF.md) ; aucun nouveau parcours métier authentifié distant réalisé lors de la publication. **Alpha conservé sur `14c6bed…`**, sans nouveau tag ou lancement de déploiement, conformément à la demande.

## Optimisations serveur et chantiers — 19 octobre 2026

Release **`14c6bed932f373e28f3fc38fd385e1652a3aaabb` déployée** : `staging-2026.10.19.5` / [workflow staging](https://github.com/NazzTazz/Arbestra/actions/runs/39289553238), puis `alpha-2026.10.19.5` / [workflow alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39289943898), tous deux réussis. Progression géographique des chantiers, lectures groupées, caches géométriques bornés et raffinement individuel dans les workers partagés. Trois services actifs et SHA de release confirmés pour chaque environnement. Aucune nouvelle migration ni modification de configuration.

Contrôles publics indépendants verts en [staging](https://github.com/NazzTazz/Arbestra/actions/runs/39289853988) et [alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39290266776). Vérifications métier et mesures locales dans le [handoff](../SESSION-HANDOFF.md). Certaines nouvelles destinations restent coûteuses à froid sur le terrain historique de développement ; aucune garantie de latence métier alpha ni nouvelle recette authentifiée distante n'est déduite de ces contrôles publics.

## Halos et fluidité du rendu — 19 octobre 2026

Release **`72531dbd720c5428fa84e1d55afae6ad73bc9607` déployée** : `staging-2026.10.19.4` / [workflow staging](https://github.com/NazzTazz/Arbestra/actions/runs/39269202331), puis `alpha-2026.10.19.4` / [workflow alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39269723533), tous deux réussis. Halos fins ancrés au relief, index des collisions des habitants, arrêt des recherches vers un poste occupé et horloge du HUD isolée. Trois services actifs et SHA de release confirmés dans chaque journal. Aucune nouvelle migration ni modification de configuration.

Contrôles publics indépendants verts en [staging](https://github.com/NazzTazz/Arbestra/actions/runs/39269548659) et [alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39270057020). Vérifications locales, mesures de performance et limites de recette dans le [handoff](../SESSION-HANDOFF.md). Aucun parcours authentifié distant ajouté lors de cette publication ; la réussite des contrôles publics ne certifie pas une cadence constante de rendu.

## Attente du worker pour les devis commerciaux — 18 octobre 2026

Release **`6f44bd1fb138558b6abaae823a2faa7a8be91863` déployée** : `staging-2026.10.18.4` / [workflow staging](https://github.com/NazzTazz/Arbestra/actions/runs/39145978408), puis `alpha-2026.10.18.4` / [workflow alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39146175131), tous deux réussis. Le marché rejoint la file bornée des projections lorsque le worker est occupé au lieu d'échouer immédiatement. Aucun changement de migration ou configuration ; trois services actifs et SHA vérifié dans chaque environnement.

55 tests locaux verts, build API et lint ciblé verts. Contrôles publics [staging](https://github.com/NazzTazz/Arbestra/actions/runs/39146134574) et [alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39146351865) verts. Sonde avec les modules alpha publiés et les données Pinkystan–Catmark, worker isolé volontairement occupé, PostgreSQL en lecture seule : demande mise en attente puis trajet trouvé en 21,421 s. Aucun échange distant accepté, aucune ressource modifiée ; cette sonde ne remplace pas une nouvelle tentative HTTP utilisateur sur le worker partagé vivant. Détails et limites dans le handoff.

## Pathfinding commercial et cache durable du 18 octobre 2026

Release **`20f8f2abdccb8e98139a81c2b9e6157f1f8b6267` déployée dans les deux environnements** : `staging-2026.10.18.3` / [workflow staging réussi](https://github.com/NazzTazz/Arbestra/actions/runs/39142607278), puis `alpha-2026.10.18.3` / [workflow alpha réussi](https://github.com/NazzTazz/Arbestra/actions/runs/39142776283). Cache durable HDV–HDV, index physique par chunk, réparation locale et raccord fin des accès. Migration additive 046 réussie, trois services actifs et SHA de release confirmé dans chaque journal. Sauvegarde pré-migration par le contrôleur existant ; aucun seed/reset ni modification de configuration opérateur.

Contrôles publics indépendants verts en [staging](https://github.com/NazzTazz/Arbestra/actions/runs/39142746232) et [alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39142915426). Validations métier et navigateur locales, puis confirmation utilisateur sur l'échange Test commerce. Aucun échange économique distant ni mesure de charge ajouté pendant cette publication ; mesures et limites dans la [spec](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-PATHFINDING-HIERARCHIQUE.md) et le handoff.

## Correctif des devis commerciaux du 18 octobre 2026

Release **`a641cd640c547e203f81ee65f133b08012acbf97` déployée dans les deux environnements** : `staging-2026.10.18.2` / [workflow staging réussi](https://github.com/NazzTazz/Arbestra/actions/runs/39127081661), puis `alpha-2026.10.18.2` / [workflow alpha réussi](https://github.com/NazzTazz/Arbestra/actions/runs/39127268070). Correction du budget de recherche des trajets commerciaux lointains et conservation du code `TRADE_PREPARATION_BUSY` dans le NOC. Aucun changement de migration ni de configuration opérateur. Trois services actifs et SHA de release confirmés.

Contrôles publics indépendants verts en [staging](https://github.com/NazzTazz/Arbestra/actions/runs/39127215044) et [alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39127408119). Calcul alpha réel vérifié avec les modules déployés, PostgreSQL imposé en lecture seule et worker isolé : trajet trouvé en 20,736 s à froid puis 0,311 s à chaud ; aucune acceptation d’offre ni session de diagnostic créée. Cette mesure ponctuelle ne garantit pas la latence sous charge. Preuves et limites dans le handoff.

## Publication marché et ateliers du 18 octobre 2026

Release **`bd95b870ef4d6da089d538f9fba78e6c52dd0e2c` déployée dans les deux environnements** : `staging-2026.10.18.1` / [workflow staging réussi](https://github.com/NazzTazz/Arbestra/actions/runs/39123247402), puis `alpha-2026.10.18.1` / [workflow alpha réussi](https://github.com/NazzTazz/Arbestra/actions/runs/39123484116). Marché entre joueurs, transport visible, accès aux bâtiments en Vue libre et productions artisanales par durée. Migrations 044 et 045 appliquées avec succès, trois services actifs et SHA de release confirmé dans chaque log. Sauvegarde pré-migration par le contrôleur existant ; aucun seed/reset ni modification de configuration opérateur.

Contrôles publics indépendants verts en [staging](https://github.com/NazzTazz/Arbestra/actions/runs/39123373893) et en [alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39123605667). Les trois PNG d’habitants sont également accessibles en HTTPS dans chaque environnement. Aucun parcours authentifié ni échange économique distant ajouté pour cette publication ; validations métier et navigateur locales, limites et état Git dans le handoff.

## Publication NOC du 17 octobre 2026

Release applicative **`74d33e2e193b9f068bec11aef6a07a6f4e3e9b62` déployée dans les deux environnements** : `staging-2026.10.17.1` / [workflow staging réussi](https://github.com/NazzTazz/Arbestra/actions/runs/39040381712), `alpha-2026.10.17.1` / [workflow alpha réussi](https://github.com/NazzTazz/Arbestra/actions/runs/39042854587). Liens `current`, trois services par environnement et catalogues des sauvegardes vérifiés. `WORLD_ORIGIN` ajouté aux deux environnements avec sauvegarde root des configurations ; aucun bootstrap ni seed relancé, aucune nouvelle migration applicative.

Un épisode SSH/TLS intermittent et une charge de 28,65 ont retardé la promotion ; cause non déterminée, sans OOM ni redémarrage des API observé. Le [premier contrôle public](https://github.com/NazzTazz/Arbestra/actions/runs/39041215202) avait échoué. Après rétablissement (charge 0,93 à 14:56 UTC), contrôles indépendants verts en [staging](https://github.com/NazzTazz/Arbestra/actions/runs/39042788127) et [alpha](https://github.com/NazzTazz/Arbestra/actions/runs/39042987423). Aucun redémarrage du VPS ni intervention sur les autres projets. Le parcours authentifié complet est vérifié en staging ; en alpha, projection et terrain validés via un pool PG forcé en lecture seule sur un village existant, sans session ni fixture créée. Le handoff détaille les preuves et les limites.

Le workflow manuel **Verify public deployment** accepte `environment=staging|alpha` et ne modifie rien : TLS, pages publiques, barrière HTTP NOC, santé API, refus des routes administratives sur l’hôte joueur et refus d’observation anonyme. Il n’utilise aucun secret et ne remplace ni les contrôles métier ni la recette authentifiée.

## État historique vérifié le 16 octobre 2026

Les deux environnements sont installés et leurs six domaines répondent en HTTPS avec certificats publics valides. Commit applicatif déployé : `dd7cce76ada482104200cbdeabd4558bcd5eb3a0`.

- [Staging : workflow manuel réussi](https://github.com/NazzTazz/Arbestra/actions/runs/38947615341).
- [Alpha : workflow par tag réussi](https://github.com/NazzTazz/Arbestra/actions/runs/38947998042), tag `alpha-2026.10.16.2`.
- Chaque base contient ses 43 migrations et un [monde RC1 ouvert](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-OUVERTURE-RC1.md), `beta-rc1` ou `alpha-rc1` (aujourd'hui `staging` et `alpha`). Comptes inscrits normalement, aucun compte/monde de développement importé.
- Recette HTTPS réelle : compte éphémère staging, session du lobby reconnue sur le jeu, cookies Secure/HttpOnly, identifiants et cookie refusés par alpha, jeton joueur refusé par le NOC. Compte et sessions de diagnostic supprimés.
- Lobby et formulaire NOC des deux environnements contrôlés dans Chromium, sans erreur JavaScript relevée ; captures staging inspectées. Aucune recette d'un monde habité ni mesure de charge réalisée.
- Sauvegarde quotidienne déclenchée et restaurée dans une nouvelle base temporaire `arbestra_restore_probe_test` : 43 migrations vérifiées, base de recette ensuite supprimée. Refus DDL et connexions à l'autre base vérifiés pour les deux rôles applicatifs.
- Ouverture RC1 : inscription et pose réelle du village vérifiées sur des mondes de diagnostic distincts dans les deux environnements, puis nettoyage de ces seuls mondes/comptes. Parcours navigateur staging vérifié jusqu'à la préparation 3D du kit, sans modification du terrain réel. Les inscriptions joueur passent directement par le formulaire du lobby ; la barrière HTTP reste limitée au NOC.

La copie locale ignorée des identifiants HTTP est `test-results/deployment-credentials/private-access.json`. Leur source reste le fichier root du VPS. Les copies locales des clés SSH privées de déploiement ont été supprimées après configuration des secrets GitHub.

## Déclencher

Depuis un commit de `main` vérifié :

```sh
git tag staging-2026.10.16.1 <commit>
git push origin staging-2026.10.16.1
# Après recette du même commit :
git tag alpha-2026.10.16.1 <commit>
git push origin alpha-2026.10.16.1
```

Avant un tag `alpha-*` qui change quelque chose pour les joueurs, ajouter en tête de `packages/contracts/src/release-notes.ts` l'entrée « Nouveautés » de la version (identifiant = nom exact du tag, voix de l'Oracle ; [procédure](SPEC-NOUVEAUTES-ORACLE.md#procédure-au-tag)).

Les workflows **Deploy staging** et **Deploy alpha** acceptent aussi `workflow_dispatch` sur `main`. Un tag désigne une version immuable ; ne pas déplacer/réutiliser un tag déjà déployé. La promotion utilise le même commit, avec les URL de l'environnement compilées dans les frontends. Les déploiements d'un environnement sont sérialisés côté GitHub ; un verrou serveur sérialise aussi les migrations/sauvegardes des deux environnements.

GitHub Environments contient `VPS_HOST` (variable), `VPS_HOST_KEY` (entrée known_hosts épinglée) et `VPS_DEPLOY_KEY` (secret différent par environnement). Les clés n'autorisent ni shell, ni forwarding, ni accès à l'autre environnement : uniquement `deploy <SHA> <SHA256>`. Les actions externes sont épinglées par SHA ; les permissions du workflow se limitent à la lecture du dépôt. Restreindre les environnements à `main` et leurs tags respectifs. Un reviewer alpha peut être ajouté si souhaité.

## Installation et services

`ops/deploy/bootstrap.py` est une procédure initiale **spécifique au VPS audité**, à exécuter comme root après revue. Elle refuse de remplacer une installation marquée existante. Elle suppose la passerelle `wai-gateway-caddy-1` sur `wai-edge`, adresse `172.18.0.3` et hôte `172.18.0.1`. Ces adresses sont à vérifier après toute recréation de la passerelle. Le binaire Caddy existant est copié pour les deux serveurs web internes natifs ; aucune nouvelle image n'est créée ou téléchargée. `ops/deploy/configure-gateway.py` ajoute les seuls blocs Arbestra à la configuration publique avec sauvegarde, validation et reload ; les directives des autres projets sont conservées. La passerelle publique ne fait que terminer TLS et relayer les trois domaines de chaque environnement vers le serveur natif correspondant.

- API : `arbestra-api@alpha` / `@staging`, localhost 3100 / 3200. Scheduler et workers navigation/expéditions existants inclus.
- Génération : `arbestra-generator@alpha` / `@staging`, worker natif séparé.
- Web : `arbestra-web@alpha` / `@staging`, interface privée Docker-hôte 3101 / 3201, filtrée par UFW à l'IP de la passerelle. Aucun port API/PostgreSQL public.
- Releases : `/srv/arbestra/<environnement>/releases/`, lien `current`, trois versions conservées.
- Configuration : `/etc/arbestra/<environnement>.env`, migration séparée `*-migration.env`, secrets root uniquement.
- Mot de passe oublié : `sudo python3 ops/deploy/configure-mail.py` demande l'adresse d'envoi et son mot de passe, vérifie la connexion, puis complète les deux environnements (`LOBBY_ORIGIN`, `PASSWORD_RESET_SECRET`, `SMTP_*`, `MAIL_FROM`), lus au démarrage de l'API. Sans ces valeurs, le lobby répond que l'envoi est indisponible. L'adresse doit appartenir à un domaine dont le SPF autorise le serveur d'envoi. Si le mail n'arrive pas, `dist/password-reset-link.js`, lancé dans `current/api` avec l'environnement de l'API, demande l'adresse du compte et donne son lien (une heure, un seul usage), à ne remettre qu'à la personne connue comme propriétaire du compte.
- PostgreSQL : `arbestra_alpha` / `arbestra_staging`. Propriétaire de migration séparé du rôle applicatif, sans superuser ; le rôle applicatif n'a aucun droit DDL et ne peut pas se connecter à l'autre base.
- Logs : `journalctl -u arbestra-api@staging`, `-u arbestra-generator@staging`, `-u arbestra-web@staging`. Ne pas publier les fichiers env ou les mots de passe.

Les workflows mettent à jour les releases applicatives, pas le contrôleur root, les unités systemd ni la configuration Caddy. Toute évolution de ces fichiers d'exploitation est appliquée séparément sur le VPS après revue ; ne pas relancer le bootstrap sur l'installation existante. Le binaire Caddy natif doit également suivre les mises à jour de sécurité de la passerelle.

Les cookies joueur portent des noms distincts par environnement, `Secure`, `HttpOnly`, `SameSite=Lax`. Le partage lobby/jeu impose ici le domaine `.arbestra.world` : le navigateur transmet donc les deux cookies aux sous-domaines frères, mais chaque API ne reconnaît que le sien et sa propre base. Tous ces sous-domaines doivent rester sous contrôle de confiance. Les cookies administrateur restent limités à leur hôte et `/api/admin`, avec vérification de l'origine et des UUID autorisés à chaque appel. Le proxy rejette les origines étrangères et n'expose pas `/api/admin` sur les hôtes joueur.

Les lobbies et clients jeu sont accessibles sans authentification HTTP préalable : les joueurs utilisent uniquement le formulaire applicatif de connexion/inscription. Les endpoints métier conservent leur authentification serveur. L'authentification HTTP Caddy supplémentaire est limitée aux deux hôtes NOC, en plus des permissions administratives applicatives. Ses identifiants aléatoires sont conservés dans `/etc/arbestra/private-access.json` (root, 0600) ; ils ne sont pas stockés dans GitHub ni dans le dépôt. Cette protection du NOC n'est pas un système d'invitations individuelles pour le jeu.

## Séquence et récupération

Le contrôleur root installé depuis le dépôt n'exécute aucun script uploadé comme root. Il vérifie checksum, identité, contenu et chemins de l'archive ; l'extraction et les migrations tournent sous l'UID applicatif. Il arrête API et générateur, sauvegarde la base en format custom, vérifie le catalogue de sauvegarde, applique les migrations compilées (sur une copie de la base s'il y en a de nouvelles, voir ci-dessous), accorde les droits DML, commute le lien et redémarre. Les vérifications portent sur le démarrage API/workers, une requête SQL réelle avec le rôle applicatif et les services. La recette navigateur reste nécessaire pour accepter une version de jeu ; `/api/health` seul ne prouve pas la fluidité ni la santé métier complète.

### Migrations : copie puis inversion des bases

Décidé par Tristan le 26 décembre 2026. Dès que la version apporte une migration, services arrêtés et sauvegarde faite :

1. la base est copiée (`arbestra_<env>_next_<date>`, `CREATE DATABASE … TEMPLATE`), avec son propriétaire et ses droits d'accès ;
2. les migrations et les droits du rôle applicatif s'appliquent à la copie ;
3. les deux noms sont échangés dans une seule transaction : la copie devient `arbestra_<env>`, l'ancienne base `arbestra_<env>_old_<date>` ;
4. les services redémarrent sur la nouvelle version.

| Échec | Ce que fait le script |
|---|---|
| Copie ou migration | supprime la copie, relance l'ancienne version ; la base d'origine n'a pas été touchée |
| Démarrage ou contrôles de la nouvelle version | échange de nouveau les noms, relance l'ancienne version ; la base migrée reste sous `arbestra_<env>_failed_<date>`, avec les éventuelles actions de joueurs faites entre-temps |

- **Rien n'est supprimé automatiquement** en dehors d'une copie ratée. Les bases `_old_` et `_failed_` se suppriment à la main, après accord. Chacune occupe la place d'une base entière.
- Revenir à l'ancienne base une fois les joueurs revenus ferait perdre tout ce qu'ils ont fait depuis.
- Refus avant tout arrêt : s'il n'y a pas la place d'une copie en plus de 1,5 Gio, ou si un réglage est attaché à la base (`ALTER DATABASE … SET`), car une copie ne le garde pas.
- Une connexion restée ouverte sur la base fait échouer la copie : fermer les sessions `psql` avant de livrer.
- Une version sans nouvelle migration ne copie rien.
- Tests : `ops/deploy/test_deploy.py`, sur un PostgreSQL jetable, exécutés par la CI.
- **Installation** : le VPS exécute `/usr/local/sbin/arbestra-deploy`, copie de `ops/deploy/deploy.py`. Fusionner ce fichier ne change rien sur le VPS tant que cette copie n'est pas remplacée à la main.

En cas d'échec, l'ancien code est rétabli automatiquement **seulement si la liste des migrations n'a pas changé** et qu'une ancienne release existe. Sinon les services restent arrêtés : examiner logs, schéma et sauvegarde avant réparation. Aucun rollback SQL ni reset automatique. Pour une migration appliquée partiellement hors transaction, même une liste identique demande une revue avant réutilisation ; les migrations doivent rester transactionnelles et conservatrices.

Sauvegardes avant déploiement : `/var/backups/arbestra/<environnement>-*.dump`, trois dernières par environnement. `arbestra-backup.timer` ajoute une sauvegarde quotidienne, sept jours conservés. Ce sont des copies locales : une copie hors VPS et sa restauration doivent être organisées avant de considérer une reprise après perte du VPS comme couverte. Pour restaurer, utiliser `pg_restore --exit-on-error` vers une **nouvelle base explicitement dédiée**, jamais écraser un monde actif pendant un test. Les secrets de rôles restent dans les fichiers env root.

Le déploiement refuse moins de 1,5 Gio libres. Sur ce VPS partagé de 4 Go, les limites systemd bornent les processus ; elles ne prouvent pas la capacité à servir deux mondes chargés simultanément. Surveiller mémoire, swap, disque, workers et latence via le NOC avant d'augmenter les invitations.

## Première ouverture

La migration crée le schéma uniquement. **Aucun `db:seed` ni `db:setup` en production** : ces commandes contiennent le compte et les données de développement. Aucun monde local n'est importé. Créer un compte depuis le lobby, puis attribuer explicitement son UUID vérifié dans `ADMIN_ACCOUNT_IDS` et redémarrer l'API. Les droits ne doivent jamais être accordés sur la seule base d'une adresse email déclarative. La création/publication d'un monde et l'activation d'opérateurs de génération demandent leur recette propre ; déployer l'application ne signifie pas qu'un monde jouable est déjà initialisé.

La [commande RC1 dédiée](https://github.com/NazzTazz/Arbestra/blob/a84c7865d0521c8b2338a147d04dc22c029ef5d8/docs/SPEC-OUVERTURE-RC1.md) prépare le premier monde depuis la géométrie approuvée, sans ouvrir les autres candidats v3. Après déploiement d'une release qui contient la commande et création du compte auteur, un opérateur disposant de l'accès serveur exécute `sudo python3 ops/deploy/open-rc1-world.py staging --owner-account-id UUID`, ou `alpha`, depuis les scripts relus transférés sur le VPS. Elle sauvegarde la base, puis exécute le code applicatif sous son UID et son rôle PostgreSQL habituels. Les slugs par défaut sont `staging` et `alpha` ; `--slug`, `--name` et `--shared-vertices` (conversion en sommets partagés juste après l'ouverture, par le code applicatif `activateTerrainVertices`) permettent d'ouvrir un autre monde, par exemple un monde de test `charge-1` ; un slug `charge-*` est refusé pour l'alpha. Une relance ne remplace pas les villages ni la présentation existante. Le compte auteur n'obtient aucun droit administratif par cette opération. L'ouverture n'est jamais exécutée automatiquement par un déploiement ou une migration.

Références : [GitHub Environments](https://docs.github.com/en/actions/concepts/workflows-and-actions/deployment-environments), [ordre explicite des routes Caddy](https://caddyserver.com/docs/caddyfile/directives/route), [sauvegardes PostgreSQL](https://www.postgresql.org/docs/17/backup-dump.html).

## Outil de test de charge

La release ne livre que `api/` et `web/`. `bash ops/deploy/build.sh <alpha|staging|load>` produit aussi `load-test.tar.gz` (JavaScript compilé de `apps/load-test`, sans dépendance propre) : le workflow ne l'envoie pas et un déploiement ne l'installe jamais. L'opérateur l'installe à côté de la release (`/srv/arbestra/<environnement>/load-test/`), pour `staging` seulement, par `sudo python3 ops/deploy/load-test.py install staging load-test.tar.gz`, puis l'exécute sous l'UID du service avec son environnement par `load-test.py run staging ...`. Le script n'a aucun chemin pour l'alpha. Procédures et garde-fous : [TEST-DE-CHARGE.md](TEST-DE-CHARGE.md) §7 (staging) et §10 (machine dédiée).

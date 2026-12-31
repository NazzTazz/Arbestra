# Reprise — état au 31 décembre 2026

Ce fichier décrit les environnements et les repères durables. **Le travail à faire, à valider et à trancher est dans les tickets GitHub.** Le détail d'avant ce passage est [archivé](https://github.com/NazzTazz/Arbestra/blob/54d3002418f8680b53be3bc879bb1a6d4fb0e103/docs/HANDOFF-ARCHIVE-2026-12-25.md).

## Où suivre le travail

| Question | Où |
|---|---|
| Qu'est-ce qui vient ensuite ? | [Jalons](https://github.com/NazzTazz/Arbestra/milestones), un par étape de la feuille de route |
| Qu'est-ce qui est en cours ? | [Pull requests ouvertes](https://github.com/NazzTazz/Arbestra/pulls) |
| Qu'est-ce que Tristan doit regarder ? | Étiquette [`à valider`](https://github.com/NazzTazz/Arbestra/issues?q=is%3Aopen+label%3A%22%C3%A0+valider%22) |
| Qu'est-ce que Tristan doit décider ? | Étiquette [`à trancher par Tristan`](https://github.com/NazzTazz/Arbestra/issues?q=is%3Aopen+label%3A%22%C3%A0+trancher+par+Tristan%22) |
| Qu'est-ce qui est livré aux joueurs ? | [Changelog des versions alpha](docs/CHANGELOG-ALPHA.md) |
| Comment travailler ici ? | [AGENTS.md](AGENTS.md), « Tickets et pull requests » |

## Point de reprise (31 décembre, après la livraison de l'alpha)

- **Alpha `2026.12.31.1` livrée** le 31 décembre : maison commune et nouvel hôtel de ville, cartographes qui partent au réveil, vue Régions qui défile, sac d'offrande simplifié, favicon ([changelog](docs/CHANGELOG-ALPHA.md)).
- **Alpha suivante** : la repousse du bois ([nᵒ 119](https://github.com/NazzTazz/Arbestra/issues/119)), déjà dans `main` et sur staging. L'étiquette Git `next-alpha-release` marque son commit de fusion (`93496f6`). Recette validée par Tristan le 31 décembre ; la livraison attend son accord. **Un correctif urgent de l'alpha part donc du tag `alpha-2026.12.31.2`, pas de `main`.**
- **À reprendre en premier** : les places, avec fontaine et buissons ([nᵒ 37](https://github.com/NazzTazz/Arbestra/issues/37), [spec](docs/SPEC-INFRASTRUCTURE-CASES-ET-PLACES.md) §6).

## Environnements

- **Alpha** : `alpha-2026.12.31.2` (commit `e2c9cd4` : `alpha-2026.12.31.1` et le seul mot de passe oublié, PR 198 ; migrations jusqu'à 095). Mails envoyés par `noreply@arbestra.world` (OVH), pour les deux environnements. Deux anciennes bases gardées sur le VPS, à supprimer à la main avec l'accord de Tristan : `arbestra_alpha_old_20261230164433` (avant les migrations 088 à 095) et `arbestra_alpha_old_20261226151819`. Y revenir ferait perdre ce que les joueurs ont fait depuis, dont les offrandes et les carottes en route.
- **Staging** : `staging-2026.12.31.6` (commit `e8484f5`, en avance sur l'alpha de la repousse du bois et des PR 186, 193, 195 et 196 ; dates de coupe des arbres reculées de 32 jours au total le 31 décembre pour la recette, copies dans `/var/lib/postgresql/arbestra-recette` ; migrations jusqu'à 096) ; base **copiée de l'alpha le 26 décembre** (monde renommé « Copie Alpha », sessions vidées : il faut se reconnecter, avec son compte de l'alpha). Bases gardées sur le VPS : `arbestra_staging_old_20261231015342` (staging avant la migration 096), `arbestra_staging_old_20261230122810` (staging avant les migrations 091 à 095), `arbestra_staging_old_20261228170249` (staging avant la migration 090), `arbestra_staging_old_20261228124125` (staging avant la migration 089), `arbestra_staging_old_20261227224139` (staging avant la migration 088), `arbestra_staging_old_20261226` (celle d'avant l'essai, avec le village Debug garni et les mondes `charge-1` à `charge-5`), `arbestra_staging_old_20261226150932` (la copie avant migrations) et `arbestra_staging_old_20261210` (village Test forgé à 4 509 cohortes). Campagne de mesures dans le tiroir de dev ([guide](docs/GUIDE-DEVELOPPEUR.md) §6).
- **Déploiement** : le VPS exécute depuis le 26 décembre le script qui migre une copie puis inverse les bases ([procédure](docs/DEPLOIEMENT-VPS.md#migrations--copie-puis-inversion-des-bases)). L'ancien script est gardé dans `/root/arbestra-deploy.avant-20261226`.
- **Dev local** : API lancée avec `JOURNEY_ENABLED=1` (journal des parcours actif) ; pour une recette, script `dev:recette` de l'API (sans surveillance de fichiers, donc sans redémarrage intempestif) ; migrations du dépôt jusqu'à 096 (prochain numéro libre : 097), toutes passées sur la base de dev ; `rc1-dev` converti en sommets partagés le 31 octobre comme l'alpha (sauvegarde préalable dans `../arbestra-backups/`).
- **Poste de secours (PC de Marie, à partir du 9 novembre)** : installation par `scripts/dev-setup-windows.ps1` ([guide](docs/GUIDE-DEVELOPPEUR.md) §9) ; base dev du 9 novembre dans `../arbestra-backups/dev-2026-11-09-pc-marie.dump` (39 Mo, hors dépôt, à copier à la main ; option `-Dump`) ; études herbe et scierie poussées sur `etude/tuiles-herbe` et `etude/scierie-factory`.

## Règles et repères durables

- Pas de remboursement par défaut (retrait, style moins cher, démolition, conversion). Les accessoires bloquent le passage.
- Migrations strictement ordonnées (pas d'`allowUnorderedMigrations`). Prettier seulement sur ses fichiers ; `.claude/` est ignoré.
- Agents en parallèle sur la branche : `git commit -- <fichiers>`, jamais deux suites qui réinitialisent `arbestra_test` en même temps.
- Chaîner commit, push et tag avec `&&`, jamais `;`. Tests sensibles à l'ordre des lignes : toujours un `ORDER BY`.
- Diagnostic : `localStorage['arbestra:timing']='1'` (Server-Timing V2), `localStorage['arbestra:dev']='1'` (laboratoire de rendu en production), source maps publiées, profil JS sur les pages monde. VPS : session PuTTY `VPS` via `plink`.
- Suite complète en CI (4 tranches) ; les déploiements rejouent la suite sur le commit taggé.

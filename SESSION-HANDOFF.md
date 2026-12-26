# Reprise — état au 26 décembre 2026

Ce fichier décrit les environnements et les repères durables. **Le travail à faire, à valider et à trancher est dans les tickets GitHub.** Le détail d'avant ce passage est [archivé](docs/HANDOFF-ARCHIVE-2026-12-25.md).

## Où suivre le travail

| Question | Où |
|---|---|
| Qu'est-ce qui vient ensuite ? | [Jalons](https://github.com/NazzTazz/Arbestra/milestones), un par étape de la feuille de route |
| Qu'est-ce qui est en cours ? | [Pull requests ouvertes](https://github.com/NazzTazz/Arbestra/pulls) |
| Qu'est-ce que Tristan doit regarder ? | Étiquette [`à valider`](https://github.com/NazzTazz/Arbestra/issues?q=is%3Aopen+label%3A%22%C3%A0+valider%22) |
| Qu'est-ce que Tristan doit décider ? | Étiquette [`à trancher par Tristan`](https://github.com/NazzTazz/Arbestra/issues?q=is%3Aopen+label%3A%22%C3%A0+trancher+par+Tristan%22) |
| Qu'est-ce qui est livré aux joueurs ? | [Changelog des versions alpha](docs/CHANGELOG-ALPHA.md) |
| Comment travailler ici ? | [AGENTS.md](AGENTS.md), « Tickets et pull requests » |

## Point de reprise (nuit du 25 au 26 décembre)

- **À reprendre en premier** : la recette de « Envoyer un cartographe » ([nᵒ 63](https://github.com/NazzTazz/Arbestra/issues/63), [PR 67](https://github.com/NazzTazz/Arbestra/pull/67)). CI et e2e verts ; la fusion attend l'accord de Tristan.
- **Pour la servir** : `corepack pnpm dev` dans le dépôt principal, puis, dans `../Arbestra-trajets-b/apps/world-web` (branche `feat/envoyer-cartographe`), `corepack pnpm exec vite --port 5184 --strictPort --mode development` ; page `http://localhost:5184/?world=rc1-dev`. Le village Bressuire a reçu Mathématiques 2 et Géographie 2 en base locale.
- **Ensuite** : la prochaine alpha ([nᵒ 16](https://github.com/NazzTazz/Arbestra/issues/16)), puis l'ordre de la [feuille de route](docs/ROADMAP-2027.md), §4.
- Serveurs de dev arrêtés le 26 décembre.

## Environnements

- **Alpha** : `alpha-2026.11.05.1` (migrations jusqu'à 081). `main` a beaucoup d'avance, dont les migrations 082 à 087 : un correctif d'urgence part donc de ce tag, pas de `main`.
- **Staging** : `staging-2026.12.25.3` (25 décembre, commit `ba42555`, trajets entre villages accélérés et présentation par calques, en plus des trajets de village A et B, des chantiers animés, de la nouvelle scierie et du moulin au vent ; migrations jusqu'à 087 ; mesures sous charge [faites le 25 décembre](docs/TEST-DE-CHARGE.md), §14 à §17 ; `main` a depuis reçu la correction d'un interblocage, [PR 66](https://github.com/NazzTazz/Arbestra/pull/66), pas encore sur staging ; mondes `charge-1` à `charge-5` avec 50 bots aux gros villages) ; sa base est une **copie de l'alpha du 10 décembre** (banc de mesure du rendu : monde renommé « Copie Alpha », sessions vidées) ; l'ancienne base (village Test forgé à 4 509 cohortes, bots du test de charge) est conservée sur le VPS sous `arbestra_staging_old_20261210` ; campagne de mesures dans le tiroir de dev ([guide](docs/GUIDE-DEVELOPPEUR.md) §6).
- **Dev local** : API lancée avec `JOURNEY_ENABLED=1` (journal des parcours actif) ; pour une recette, script `dev:recette` de l'API (sans surveillance de fichiers, donc sans redémarrage intempestif) ; migrations du dépôt jusqu'à 087 (prochain numéro libre : 088) ; `rc1-dev` converti en sommets partagés le 31 octobre comme l'alpha (sauvegarde préalable dans `../arbestra-backups/`).
- **Poste de secours (PC de Marie, à partir du 9 novembre)** : installation par `scripts/dev-setup-windows.ps1` ([guide](docs/GUIDE-DEVELOPPEUR.md) §9) ; base dev du 9 novembre dans `../arbestra-backups/dev-2026-11-09-pc-marie.dump` (39 Mo, hors dépôt, à copier à la main ; option `-Dump`) ; études herbe et scierie poussées sur `etude/tuiles-herbe` et `etude/scierie-factory`.

## Règles et repères durables

- Pas de remboursement par défaut (retrait, style moins cher, démolition, conversion). Les accessoires bloquent le passage.
- Migrations strictement ordonnées (pas d'`allowUnorderedMigrations`). Prettier seulement sur ses fichiers ; `.claude/` est ignoré.
- Agents en parallèle sur la branche : `git commit -- <fichiers>`, jamais deux suites qui réinitialisent `arbestra_test` en même temps.
- Chaîner commit, push et tag avec `&&`, jamais `;`. Tests sensibles à l'ordre des lignes : toujours un `ORDER BY`.
- Diagnostic : `localStorage['arbestra:timing']='1'` (Server-Timing V2), `localStorage['arbestra:dev']='1'` (laboratoire de rendu en production), source maps publiées, profil JS sur les pages monde. VPS : session PuTTY `VPS` via `plink`.
- Suite complète en CI (4 tranches) ; les déploiements rejouent la suite sur le commit taggé.

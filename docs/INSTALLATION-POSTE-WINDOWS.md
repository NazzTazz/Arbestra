# Installer Arbestra sur un poste Windows, avec Claude

Ce fichier s'adresse à Claude, ouvert dans l'application de bureau (onglet Code) sur un poste Windows neuf. Il décrit l'installation complète, du poste vide au jeu qui tourne. Il s'appuie sur `scripts/dev-setup-windows.ps1`, qui fait l'essentiel.

## À coller dans Claude pour démarrer

> Installe l'environnement de développement d'Arbestra sur ce PC. Vérifie que Git est installé (sinon `winget install -e --id Git.Git`), clone `https://github.com/NazzTazz/Arbestra.git` dans `%USERPROFILE%\PhpstormProjects\Arbestra`, sur la branche `wip/chantiers-animes`, puis suis `docs/INSTALLATION-POSTE-WINDOWS.md` étape par étape.

## Règles pour Claude

- Suivre les étapes dans l'ordre. Après chacune, lancer la vérification indiquée et ne continuer que si elle passe.
- Ne rien réinstaller de ce qui est déjà présent dans la bonne version.
- **Mots de passe et connexions : c'est la personne qui les saisit**, dans sa propre fenêtre. Ne jamais les demander dans la conversation. Même chose pour les fenêtres d'autorisation de Windows.
- Si le port 5432 est déjà pris ou si un autre PostgreSQL existe, s'arrêter et demander.
- Ne jamais relancer `db:setup` sur une base qui contient déjà une partie.

## 1. Outils

| Outil | Commande | Vérification (dans un terminal rouvert) |
| --- | --- | --- |
| Git | `winget install -e --id Git.Git` | `git --version` |
| Node.js 24 | `winget install -e --id OpenJS.NodeJS.24` | `node --version` donne `v24…` et `corepack --version` répond |
| PostgreSQL 17 | `winget install -e --id PostgreSQL.PostgreSQL.17 --interactive` | `& 'C:\Program Files\PostgreSQL\17\bin\psql.exe' --version` |
| GitHub CLI | `winget install -e --id GitHub.cli` | `gh --version` |

- **Node : prendre la version 24, pas `OpenJS.NodeJS` ni `OpenJS.NodeJS.LTS`.** Au 23 décembre 2026, ces deux paquets installent Node 26, livré sans Corepack, dont toutes les commandes du projet ont besoin.
- **PostgreSQL** : l'installateur demande un mot de passe pour le compte `postgres`. La personne le choisit et le garde, il sert à l'étape 3. Laisser le port 5432 ; Stack Builder est inutile.
- Pas de droits d'administrateur sur le poste ? Si Docker Desktop est déjà là, il remplace PostgreSQL (étape 3, option `-Docker`). Sinon, s'arrêter et le dire.

## 2. Code

Déjà cloné si tu lis ce fichier depuis le dépôt. Vérifier : `git status` donne la bonne branche, sans modification.

Pour pouvoir pousser, la personne lance elle-même `gh auth login`, puis `gh auth setup-git`. Lui demander ensuite le nom et l'adresse à utiliser pour ses commits, et les régler **pour ce dépôt seulement** :

```powershell
git config user.name "…"
git config user.email "…"
```

Vérification : `gh auth status`.

## 3. Dépendances, configuration et bases

La personne lance cette commande dans **sa** fenêtre Windows PowerShell, à la racine du dépôt : le script lui demande le mot de passe de `postgres`, et cette question n'a pas de réponse possible depuis Claude.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\dev-setup-windows.ps1
```

Avec Docker, aucun mot de passe : Claude peut lancer la commande, avec `-Docker` à la fin.

Le script installe les dépendances, crée les fichiers `.env`, le rôle et les deux bases, puis charge les données de départ. Il peut être relancé sans risque : il saute ce qui est fait et ne vide jamais une base remplie. Il se termine par « Prêt. ».

Si l'installation des dépendances échoue sur un problème de certificat ou de connexion, le poste passe sans doute par un proxy d'entreprise : s'arrêter et le dire. Ne pas désactiver la vérification des certificats.

## 4. Premier lancement

```powershell
corepack pnpm dev
```

Vérifications :

- <http://localhost:5174/village> affiche le village. Compte local : `player@arbestra.local` / `arbestra`.
- <http://localhost:5173> affiche le lobby.
- Le pare-feu de Windows peut demander une autorisation pour Node.js : elle ne sert qu'à tester depuis un téléphone, on peut refuser.

**Durée des constructions.** `.env` contient `CONSTRUCTION_DURATION_MS=3000` : tout chantier dure 3 secondes. Pratique pour tester, trompeur pour juger une animation. Pour les durées réelles, vider la valeur (`CONSTRUCTION_DURATION_MS=`) et relancer.

## 5. Tests

```powershell
corepack pnpm --filter @arbestra/contracts build
corepack pnpm exec vitest run apps/world-web/src/scene/construction-plan.test.ts
```

Vérification : le fichier passe en entier. La suite complète tourne sur GitHub à chaque envoi ; il est inutile de la lancer ici.

Pour les tests de navigateur, une fois : `corepack pnpm exec playwright install chromium`.

## 6. Claude

- Lire `AGENTS.md`, puis la tête de `SESSION-HANDOFF.md`, avant tout travail.
- Installer l'extension Claude in Chrome, connectée au même compte : elle sert à regarder le jeu et à le mesurer.
- La mémoire de Claude ne suit pas le dépôt. Pour la garder, la personne copie elle-même le dossier `memory` de l'ancien poste (`%USERPROFILE%\.claude\projects\<dossier du projet>\memory`) vers le même endroit ici. Le nom du dossier dépend du chemin du clone.

## 7. Ce qui reste volontairement sur le poste principal

- **La base de développement** : elle contient une copie locale du monde RC1. Ce poste part d'une base neuve.
- **Les fichiers `.env`** : ceux créés ici suffisent.
- **L'accès au serveur** : les déploiements passent par GitHub, aucune clé n'est nécessaire.
- **Les mesures de fluidité** : les budgets de `AGENTS.md` se vérifient sur la machine la plus lente.

## Fin

Donner à la personne un bilan court : versions installées, résultat de chaque vérification, et ce qui n'a pas pu être fait.

# Ticket 53 : petites corrections d'affichage de l'extension

Vues aux contrôles de Yusuf du 15/12/2026 (PR #114, ticket 52). Branche `ya-53-affichage`, depuis `main` = `4a8de4264`.

Ce document donne le constat et le plan, sans code.

## 1. Bouton d'envoi collé à « Medium » quand la fenêtre s'agrandit

### Constat

La barre sous la saisie est une ligne flex (`extensions/vscode/webview/ya-screen.css:454-460`). Dans l'ordre (`extensions/vscode/webview/Composer.tsx:487-562`) : la puce d'images, le modèle, l'effort (« Medium »), la puce rapide, un espaceur (`:528`), puis le bouton Stop ou Envoyer.

Deux règles se combinent :
- les puces à texte (modèle, effort) grandissent (`flex: 1 1 0`), jusqu'à leur largeur de contenu (`max-width: max-content`, `ya-screen.css:475-480`) ;
- l'espaceur n'a qu'un facteur de croissance de 0,001 (`flex: 0.001 1 0`, `ya-screen.css:470-473`), pour que les puces passent avant lui en panneau étroit.

Quand la fenêtre est large, les puces atteignent leur largeur de contenu et sont gelées. Seul l'espaceur reste à faire grandir. Or la spécification flexbox dit que, si la somme des facteurs de croissance encore actifs est inférieure à 1, seule cette fraction de l'espace libre est distribuée (CSS Flexible Box Layout, §9.7, « Resolving Flexible Lengths », étape 4.b). L'espaceur reçoit donc 0,1 % de l'espace libre. Le reste n'est attribué à personne, et le bouton d'envoi reste collé derrière « Medium ».

En panneau étroit, les puces ne sont pas gelées et la somme dépasse 1 : le défaut ne se voit pas, ce qui explique qu'il soit passé au contrôle du 12/12.

### Origine

- Commit `5aee6f922` (« PR B, bouton rond entier dans la saisie en panneau étroit… », 12/12/2026), PR **#103** (ticket 48, PR B).
- Avant ce commit, l'espaceur avait `flex: 1` (`git show 3d535361d:extensions/vscode/webview/ya-screen.css`, `:391-393`) : le bouton était calé à droite.
- Le commit a fixé `flex: 0.001 1 0` pour corriger le défaut 1 du contrôle du 12/12 (le bouton rond sortait de la boîte en panneau étroit).

### Plan

Remplacer la croissance de l'espaceur par une marge automatique (`margin-left: auto`, `flex: none`).
- Les marges automatiques reçoivent l'espace libre qui reste une fois les longueurs flexibles résolues (même spécification, §9.5 et §8.1). En fenêtre large, les puces atteignent leur largeur de contenu, puis la marge pousse Stop ou Envoyer contre le bord droit.
- En panneau étroit, il ne reste pas d'espace libre : les puces se resserrent comme aujourd'hui, et le comportement de la PR #103 (bouton rond dans la boîte, passage à la ligne) est gardé.
- Un seul fichier, de l'extension (fork) : `extensions/vscode/webview/ya-screen.css`, la règle `.composer-spacer`. Pas de fichier upstream.

### Test

Les tests de l'extension tournent sous Node, sans moteur de mise en page (`extensions/vscode/package.json:104`, `test/unit`). Aucun test automatique ne peut mesurer la position du bouton.
- Test unitaire statique, vu rouge d'abord : la feuille de style ne donne pas à `.composer-spacer` un facteur de croissance inférieur à 1, et lui donne `margin-left: auto`. C'est un garde-fou contre le retour de la règle, pas une preuve de la mise en page.
- La preuve est le contrôle manuel de Yusuf, en sombre et en clair : fenêtre large (bouton contre le bord droit), fenêtre étroite (bouton rond dans la boîte, comme au 12/12), et entre les deux.

## 2. Étape d'une commande arrêtée par l'utilisateur affichée « error »

### Constat

L'étape vue est celle de la cellule qui lit le résultat de la commande arrêtée (par exemple `h.poll()` au contrôle du 15/12, `BashResult(exit_code=-15, …, duration=139.18…)`). Son détail « error · 2 min 19 s » vient de la durée du `bash()` lu par la cellule (`extensions/vscode/src/ya/steps.ts:139-145`, `:188-189`).

L'état vient de `stepState` (`extensions/vscode/src/ya/steps.ts:102-112`) : une cellule finie dont un `bash()` lu a un code de sortie non nul est « error » (`failedRun`, `:110-112`). Arrêtée par un signal, la commande a le code `-15`.

L'état « stopped » existe déjà :
- pour une cellule tuée par le Stop du tour (`tool.stopped`, `steps.ts:104`, libellé « stopped » en `:346`) ;
- dans la liste « Running servers », pour une commande arrêtée par la croix (`killed`, `extensions/vscode/webview/Kernel.tsx:34`, `:55-56`).

**L'extension ne sait pas qu'un `bash()` lu a été arrêté par l'utilisateur.** Le champ `stoppedByUser` du ticket 52 n'est que dans l'avis `bash.completed`, qui va au modèle, pas dans les données de la cellule. Les `bash()` lus par une cellule suivent ce chemin, et aucun maillon ne porte l'arrêt :

1. le kernel émet un enregistrement `application/vnd.yusagent.bash-run+json` : commande, code de sortie, sortie, durée (`prime-agent-runtime/src/rlm/bash.py:207-222`, appelé en `:865`) ;
2. le gestionnaire du kernel le lit (`crates/pa-core/src/kernel/manager/events.rs:250`, `crates/pa-core/src/kernel/shared.rs:195-216`, `KernelBashRun`) ;
3. le tool le met dans les `details.bashRuns` du résultat, jamais dans le texte du modèle (`crates/pa-core/src/tools/ipython.rs:481-491`) ;
4. le pont le copie tel quel sous `_meta` `_yus/bashRuns` (`crates/pa-daemon/src/acp/ya_cell_display.rs:72-79`) ;
5. l'extension le lit (`extensions/vscode/src/ya/cells.ts:29-43`, type `BashRun`, `extensions/vscode/src/protocol.ts:261`).

La liste « Running servers » ne peut pas servir : ses lignes n'ont pas de pid, disparaissent quelques secondes après la fin de la commande (`Kernel.tsx:25`), et n'existent pas au rejeu.

### Plan (option A, recommandée) : un champ `stoppedByUser` dans l'enregistrement du `bash()` lu

Le kernel sait déjà qu'un handle a été arrêté par l'utilisateur (`ya_user_stop.stopped`, `prime-agent-runtime/src/rlm/ya_user_stop.py:40-42`).

| Maillon | Fichier | Statut | Changement |
|---|---|---|---|
| 1 | `prime-agent-runtime/src/rlm/bash.py` | upstream | `_emit_run` reçoit le handle (signature `:207` et appel `:865` modifiés) et ajoute `**ya_user_stop.run_fields(handle)` (1 ligne ajoutée). `_emit_run` est du code du fork (ticket 24) dans un fichier upstream. |
| 1 | `prime-agent-runtime/src/rlm/ya_user_stop.py` | fork | `run_fields(handle)` : `{"stoppedByUser": True}` pour un arrêt par l'utilisateur, `{}` sinon. |
| 2 | `crates/pa-core/src/kernel/shared.rs` | upstream | Champ `stopped_by_user: bool` de `KernelBashRun` (1 ligne, plus 1 de commentaire), lu dans `parse_ya_bash_run_display` (1 ligne). `KernelBashRun` est du code du fork (ticket 24) dans un fichier upstream. |
| 3 | `crates/pa-core/src/tools/ipython.rs` | upstream | Clé `stoppedByUser` dans `details.bashRuns`, seulement si vraie (1 ligne). |
| 4 | `crates/pa-daemon/src/acp/ya_cell_display.rs` | fork | Rien : le pont copie déjà l'enregistrement tel quel. |
| 5 | `extensions/vscode/src/protocol.ts`, `src/ya/cells.ts`, `src/ya/steps.ts` | fork | `BashRun.stoppedByUser`. Dans `stepState`, un `bash()` arrêté par l'utilisateur ne compte pas comme un échec ; une cellule finie dont le seul « échec » est un tel arrêt est « stopped ». Le détail dit « stopped », comme un tour arrêté (`detailText`, `steps.ts:346`). |

**Lignes upstream** (estimation avant le code) : 3 fichiers, 2 lignes modifiées et environ 5 ajoutées (`bash.py` 2 et 1, `shared.rs` 0 et 3, `ipython.rs` 0 et 1). Tout est listé dans `docs/fork-changes.md`.

**Effet sur le préfixe envoyé au modèle** : aucun. Les `details` d'un résultat de tool ne vont pas au modèle (`crates/pa-core/src/tools/ipython.rs:75`). Le prompt système, les tools et le texte des résultats ne changent pas.

**Rejeu** : les `details.bashRuns` sont écrits dans le fichier de session. Une conversation rouverte montre donc « stopped » aussi. Les sessions d'avant ce ticket n'ont pas le champ et gardent « error ».

### Option B, écartée sauf avis contraire : décider sur le code de sortie

L'extension seule traiterait tout code de sortie négatif (un signal) comme « stopped ». Ce serait sans fichier upstream, mais un `kill()` du modèle ou une limite de temps (`timeout`) dirait aussi « stopped », alors que le ticket demande « stopped » pour un arrêt par l'utilisateur.

### Tests, vus rouges puis verts

- **Runtime (R6)**, dans `prime-agent-runtime/test/test_ya_user_stop.py` : une commande arrêtée par la croix puis lue par une cellule (`h.poll()`) donne un enregistrement `bash-run` avec `stoppedByUser: true`.
- **Runtime, garde (R7)** : une commande arrêtée par un `kill()` du modèle, puis lue, n'a pas le champ.
- **Rust** : `parse_ya_bash_run_display` lit le champ, absent par défaut (`shared.rs`) ; `details.bashRuns` ne porte la clé que si elle est vraie (`ipython.rs`).
- **Extension** (`test/unit/steps.test.ts`) :
  - une cellule finie dont le `bash()` lu a `stoppedByUser` est « stopped », détail « stopped » ;
  - garde : `exitCode: -15` sans le champ reste « error » ;
  - garde : un autre `bash()` en échec dans la même cellule garde « error ».
- **e2e** (`crates/pa-cli/tests/ya_acp_kernel_e2e.rs`, T49) : arrêt par le panneau, puis une cellule lit le résultat ; le `tool_call_update` de cette cellule porte `_yus/bashRuns` avec `stoppedByUser: true`.

## 3. Contrôle par Yusuf, avant le merge

En sombre et en clair :
1. bouton d'envoi : fenêtre large, étroite et intermédiaire, pendant un tour (Stop) et au repos (Envoyer) ;
2. commande arrêtée par la croix, puis lue par le modèle : l'étape dit « stopped » ; une commande qui échoue d'elle-même dit toujours « error » ;
3. conversation rouverte depuis l'historique : la même étape dit encore « stopped ».

## 4. Décisions demandées

1. Option A pour le point 2, avec les 3 fichiers upstream du tableau (`bash.py`, `shared.rs`, `ipython.rs`) ?
2. Pour le point 1, le test statique de la feuille de style plus ton contrôle manuel suffisent-ils, faute de moteur de mise en page dans les tests ?

## 5. Code et clôture (16/12/2026)

- **Décisions de Yusuf** :
  - option A pour le point 2 (`bash.py`, `shared.rs`, `ipython.rs`) ; blame vérifié : ce sont des lignes du fork du ticket 24 (`8c6d8d85d`) ;
  - pour le point 1, test statique de la feuille de style et contrôle manuel ;
  - écarts acceptés : la clé `stoppedByUser` est toujours présente (booléen) dans `details.bashRuns` ; pas de test unitaire Rust séparé (T49 couvre la chaîne) ; `min-width: 0` retiré de l'espaceur.
- **Tests seuls** (`716c1c1e8`), rouges en CI sur leur assertion :
  - ya-extension 49749050875 : les 3 tests du ticket 53 rouges, 180 verts ;
  - ci 49749050924 : R6 rouge, R7 vert ; T49 rouge (`ya_acp_kernel_e2e.rs:1552`).
- **Code** (`f264882d6`, doc `01ef4e08a`) : ci 49751290008 vert, ya-extension 49751290007 vert ; 17/17 checks requis verts.
- **Build de branche** 49751279982 :
  - 1er essai annulé sans runner (job 153263066492, 08:14:39 → 08:29:39 UTC) ; relance du job seul avec l'accord de Yusuf, notée en PR, verte (job 153275551040) ;
  - `install-bin.sh 49751279982 01ef4e08a…` lancé par Claude : somme OK, `--version` = `0.10.2-continuous.01ef4e08a…` ;
  - le build des tests seuls (49749017893) avait aussi été annulé sans runner.
- **.vsix** : `install-vsix.sh 49751290007` lancé par Claude dans un dossier isolé : 351 100 octets, sha256 `118d3d8f…`, `main.css` installé identique au .vsix (`20d9a051…`), règle `.composer-spacer{flex:none;margin-left:auto}`.
- **Contrôle de Yusuf** (16/12/2026), en sombre et en clair : conforme.
  - bouton d'envoi calé à droite en fenêtre large, et dans la boîte en panneau étroit ;
  - étape d'une commande arrêtée par la croix puis lue par `h.poll()` : « stopped », en gris ;
  - garde `bash("false")` : « error », en rouge.
- **Merge** : PR #115 fusionnée le 16/12/2026 à 08:56:03 UTC, commit de merge, `--match-head-commit 01ef4e08ab5c1a9cf267834a9158fcb0fda555b9` ; `main` = `f1b6bb73729225b118fae1d3d13cc657f8c44575`.
- **Build macOS de `main`** : run 49758312343 (`workflow_dispatch`) sur `f1b6bb737`, vert (job 153286599393). `install-bin.sh 49758312343 f1b6bb737…` lancé par Claude : somme OK, installé dans `~/.cache/yusagent-bin/f1b6bb73729225b118fae1d3d13cc657f8c44575`, `--version` = `0.10.2-continuous.f1b6bb737…`.

Ticket 53 clos.

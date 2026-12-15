# Ticket 48 : passe de design de l'extension VS Code (constat et plan)

Demande de Yusuf du 12/12/2026. Le CLI fera l'objet d'un ticket à part, plus tard. Branche `ya-48-design`, depuis `main` à `0e920445a`. Premier commit : report de `ya-43-doc-a-reporter-4` (`9bfafc082`, §Q.16 du ticket 43) par cherry-pick, en `4635f0358`.

Sections 0 à 8 : constat et plan du 12/12/2026, écrits avant tout code. Les décisions ci-dessous les remplacent quand elles diffèrent.

## Décisions de Yusuf sur le constat (12/12/2026)

- **Maquettes** : exportées dans `docs/design/design-mixed/` et commitées avec le ticket (§0.1).
- **Q1, bloc d'état** : comme les maquettes. Même en-tête en Details.
  - Working : surtitre « Working », titre = étape en cours, détail « Step N · m:ss ».
  - Paused : « Waiting for your OK », « Nothing runs until you answer ».
  - Done : « Finished in N seconds », « N steps · N file(s) changed ».
- **Q2** : Providers, Settings et New conversation gardés, en icônes, à droite de l'historique.
- **Q3, Q4** : titres Read / Ran / Changed / Created / Searched / Viewed. Symboles : `{ }` pour une autre cellule, loupe pour search, image pour view.
- **Q5** : dans l'extension, « Acts without asking · no sandbox » / « Asks before each action », comme les maquettes. **Écart à C1 B du ticket 30** (étiquette courte comme celle du TUI), noté ici. Le CLI garde « auto · no sandbox ».
- **Q6** : polices embarquées dans le `.vsix` : woff2 réduits au latin, licence OFL, notice de licence. CSP inchangée.
- **Q7** : écrans pas dessinés dérivés directement dans le code, dans le style Mixed ; `History.dc.html` sert de base à l'historique.
- **Q8** : PR D et E dans ce ticket, après A à C. E commence par un test rouge qui prouve la cause.
- **Captures** sous xvfb en CI : d'accord.

## 0. Sources et limites

- **Direction validée le 23/11/2026**, résumée par Yusuf dans sa demande : vue Simple par défaut, Details à la demande ; en-tête, bloc d'état, trait d'état, fil en ligne de métro, saisie en verre, lueur ; couleurs d'état ; fonds par `--vscode-*` ; polices Inter, Geist, JetBrains Mono ; carte de permission en verre.
- **Maquettes non lues** au moment du constat (lues depuis, §0.1). `https://claude.ai/artifact/PS41aWcM17KfpbqJ3rJGJj` (rangées « Thème design mixed » et « Thème design mixed · Details ») :
  - `read_artifact` répond « not found » pour ce compte ;
  - la page servie (`…frame.claudeusercontent.com/_f/current/`) répond HTTP 403.
  - Ce constat repose donc sur le résumé seul. Tailles, textes exacts et contenu du bloc d'état sont à relire sur les maquettes (question Q0).
- **Unharnessed** : clone jetable dans le scratchpad de la session, à `93b4baf62` (lecture seule, rien exécuté). Chemins préfixés `uh:`.

### 0.1 Maquettes exportées (ajout du 12/12/2026)

- **Fichiers** : `docs/design/design-mixed/`.
  - Sources : `MixedWorking`, `MixedDone`, `MixedPermission`, chacune en Simple et en `…Details`, plus `History`.
  - Variantes `…Light` : elles appellent le même écran avec `theme="light"` ; couleurs dans `.mx.light`.
  - `canvas.json` liste aussi des planches non exportées (`Main`, `Permission`, `States`, `Ligne*`, `Cli*`).
  - Le script `support.js` qu'elles chargent n'est pas fourni : elles ne s'affichent pas seules. Elles se lisent comme sources.
- **Ce qu'elles fixent en plus du résumé** (valeurs de `MixedWorking.dc.html` sauf mention) :
  - fond `#181818` / `#FFFFFF`. Selon la direction, il est remplacé par `--vscode-sideBar-background` ; textes, filets et verre en dérivent ;
  - en-tête de 48 px : orbe de deux sphères de 15 px dans 22 px, qui bougent pendant le travail (3,2 s) ; « yusAgent » en Geist 14,5 px/600 ; bascule en onglets soulignés de 12,5 px ; boutons de 32 px ;
  - surtitre de 11,5 px/600, capitales espacées, reflet animé en Working (2,4 s) ; titre en Geist 28 px/600 ; détail de 12,5 px ;
  - trait de 2 px : segment de 38 % qui court (1,6 s) en Working, plein en Paused et Done ;
  - lueur : disque de 400 px à `top/right: -170px`, couleur d'état à 16 % (sombre) / 10 % (clair) ;
  - stations de 18 px. Faite : remplie couleur du texte, symbole de 11 px. Erreur : anneau de 2 px. Attente : anneau couleur d'état. En cours : carré de 26 px, rayon 8 px, grille 3×3 de points de 3 px dont 8 tournent (1,2 s), centre éteint. Rail de 2 px, tireté animé sous l'étape en cours ;
  - titres d'étape de 14,5 px/500, détail de 12,5 px. Exemples : « Lines 30 to 60 », « The whole file », « Ended with an error · 2 s », « +2 −1 lines | See changes Undo », « 0:14 so far | Show output » ;
  - Done (Simple) : pastille « See the N steps » avec mini-ligne, la réponse, puis une carte en verre par fichier changé (See / Undo) ;
  - Details : appels en mono 12 px (`read("src/parser.py", 30, 60)`, `$ pytest … -q`), `exit 1` en badge, durée en mono 10,5 px, sortie et diff en bloc ; sortie en direct de la commande en cours ; reçu « 5 cells · 1 edit · 38.2s · 61k↑ 1.2k↓ · cache 99% » (`MixedDoneDetails.dc.html`) ;
  - carte de permission : bord teinté par l'état ; « Allow yusAgent to run this command? » ; « It runs on your computer, with your access. There is no sandbox. » (Details : « `bash()` in cell 2 · your user rights · no sandbox ») ; commande en mono ; Allow / Decline de 40 px ; touches « ⏎ allow · esc decline » ; saisie à 60 % d'opacité dessous ;
  - saisie en verre, rayon 18 px ; chips de 26 px (modèle avec point d'état, « high ») ; bouton rond de 32 px ;
  - ligne de 10,5 px : icône de bouclier (barrée en auto) + texte du mode ; jauge de 40 × 3 px + « 37% · 370k/1M » ; « Cache 99% ». Le titre au survol dit « used by the last request » ;
  - historique (`History.dc.html`) : menu en verre à `left/right: 12px` sous l'en-tête ; recherche ; groupes Today / Yesterday / Last week ; « current » ; corbeille ; touches ↑ ↓ ⏎ esc.
- **Écarts relevés, à trancher à la PR concernée** :
  - **touches de la carte de permission** : la maquette dit « ⏎ allow · esc decline ». Aujourd'hui, c'est `y` / `n` ou Esc, Entrée ne fait jamais rien (e2e « boîte de permission … jamais Entrée », `test/e2e/suite.ts:302`), et les touches attendent un délai de calme. Je garde le comportement actuel et j'affiche ses touches, sauf décision contraire (PR B) ;
  - **reçu du tour** (jetons ↑↓, cache) et **ligne de 10,5 px** : il faut `_meta.usage` (PR D). Jusque-là, ils ne s'affichent pas ;
  - **sortie en direct de la commande en cours** (Details) : rien ne montre que le pont l'envoie avant la fin de la cellule (§2). Montrée quand elle existe ;
  - **état d'erreur et tour arrêté** : pas de planche. Dérivés (Q7) : surtitre « Failed » / « Stopped », couleurs d'erreur.

## 1. Ce qui existe

### 1.1 Feuilles

| Feuille | Origine | Portée | Couleurs |
|---|---|---|---|
| `webview/styles.css` (447 lignes) | Feuille minimale provisoire du fork (ticket 24, PR I : `styles.css:1-5`) | Chat, saisie, menus, cartes de cellule, permission, historique | Variables `--vscode-*` |
| `webview/ya-settings.css` (799) | Règles d'Unharnessed reprises telles quelles (ticket 31) | `.ya-settings` | Valeurs fixes : `--ya-bg: #1a1a1b`, `--ya-accent: #86defc`… (`ya-settings.css:37-67`), variantes claire et contraste élevé (`:72-93`) |
| `webview/ya-providers.css` (196) | Unharnessed (ticket 40) | Providers, SignIn | Mêmes valeurs fixes |
| `webview/ya-kernel.css` (570) | Unharnessed, `93b4baf62` (ticket 43, PR 4) | Panneau du kernel, `.dock` | Valeurs fixes (`ya-kernel.css:37-51`, claires `:56-62`) |
| `webview/ya-restore.css` (69) | Fork (ticket 43, PR 3b) | « Revenir à ce message » | — |

Chargement : `webview/main.tsx:5-9`. Aucune police chargée : `esbuild.mjs:3` (« sans … les polices »), et `.vscodeignore` n'embarque que `main.js` et `main.css`. La CSP permet déjà les polices du paquet (`font-src ${webview.cspSource}`, `src/view.ts:493`) : en ajouter ne la change pas.

### 1.2 Classes sans règle

Mesure : classes littérales des `.tsx` du chat, absentes de nos feuilles (script en annexe A). Le décompte comprend un peu de bruit (chaînes qui ne sont pas des classes).

| Composant | Sans règle chez nous | Dont règle chez Unharnessed |
|---|---|---|
| `Chat.tsx` | 75 sur 96 | 67 (`work-head`, `call-head`, `call-verb`, `call-target`, `sep`, `thought-*`, `to-end`, `turn-end`, `user-message`…) |
| `Composer.tsx` | 44 sur 56 | 39 (`composer-shell`, `composer-bar`, `send`, `queue*`, `usage`…) |
| `Effort.tsx` | 29 sur 31 | 27 |
| `Usage.tsx` | 18 sur 18 | 18 |
| `Goal.tsx` | 18 sur 19 | 17 |
| `History.tsx` | 8 sur 21 | 7 (`history-menu`, `history-when`, `menu-title`…) |
| `Kernel.tsx` | 0 (vraies classes) | — |

Ce trou explique les défauts connus : les en-têtes posent le verbe et la cible dans des `span` voisins, sans espace ni `gap`.

### 1.3 Composants

- **En-tête** (`Status.tsx:75-132`) : `Wordmark`, puis Providers, Settings, History et New conversation. Pas d'orbe, pas de bascule.
- **Orbe** : `ya-orb.tsx:4-6` est un bouchon du paquet `thinking-orbs`, un point de 8 px (`styles.css:229-235`). `Chat.tsx:501-538` lit `--ya-accent-rgb`, qui n'est défini que dans `ya-kernel.css`/`ya-settings.css`.
- **Fil** :
  - `TurnView` (`Chat.tsx:236-316`) : bulle (`UserMessage`, `:319-355`), annonces, `WorkRun` (repli « Worked for 2m 14s · N cells », `:661-694`), `CallRun` (« Ran N Python cells », `:715-758`), `ToolCall` (carte d'une cellule, `:780-853`), `CallSheet` (code, `bash()`, diffs, sortie, `:861-911`) ;
  - fin de tour : « Working » (`:303-309`), « Stopped » (`:310`), erreur (`:312-313`).
- **Types de cellule** : `KINDS` (`Chat.tsx:761-769`), avec sept genres devinés du code (`src/cell.ts`) : `edit`, `write`, `view`, `read`, `search`, `shell`, `python`. Chacun a son icône et ses verbes (`Editing`/`Edited`, `Running`/`Ran`…).
- **Saisie** (`Composer.tsx:383-575`) : `.dock` > `KernelTray` > `.composer-shell` > `.composer`. On y trouve :
  - la barre : pièces jointes, `ModelButton`, `EffortPicker` (jauge en barres + libellé, `Effort.tsx:60-86`), `FastToggle`, `PermissionsMenu`, `UsageRing` ;
  - Stop / Send (`send is-stop`, `send`).
- **Contexte** : anneau `UsageRing` et carte au survol (`Usage.tsx:21-154`), « Cache N% » compris (`:146-151`). Affiché seulement si `chat.usage` existe (`Composer.tsx:536`).
- **Permission** :
  - boîte `PermissionBox` (`ya-permission.tsx:96-121`) : titre « Allow this Python cell to run? », code, Allow / Reject ;
  - libellés venus du pont (`crates/pa-daemon/src/acp/ya_permissions.rs:270-271`).
- **Mode de permissions** : étiquette `auto · no sandbox` / `manual` (`ya-permissions-menu.tsx:18`), dont le menu reprend les noms du pont (`ya_permissions.rs:347-348`).
- **Historique** : `HistoryMenu` (`History.tsx:23-109`), un menu sous l'en-tête.
- **Panneau du kernel** : `Kernel.tsx`, avec la feuille d'Unharnessed (§1.1).
- **État gardé par la webview** : le brouillon seul (`vscode.ts:15-20`, `setState`).

## 2. Point par point : ce qui manque, d'où viennent les données

« Trame » : ce que l'extension reçoit déjà, du pont ou de son hôte.

| Point | Existe | Manque | Données |
|---|---|---|---|
| Bascule Simple / Details | — | Bouton dans l'en-tête ; classe `is-simple` / `is-details` sur `.screen` ; mémoire dans `setState` de la webview (à côté du brouillon) | Aucune. **Jamais envoyée à l'hôte** : ni `WebviewMessage`, ni prompt, ni tools, ni `yaRequest` |
| En-tête : orbe, « yusAgent », historique | Wordmark, History | Orbe dessinée (CSS, teintée par l'état), bascule ; place de Providers, Settings, New (Q2) | — |
| Bloc d'état : surtitre WORKING / PAUSED / DONE, titre, détail | — | Composant neuf au-dessus du fil | `chat.busy`, `turn.state`, outil `pending` (attente), `turn.ms`, nombre d'étapes. Contenu du titre et du détail : Q1 |
| Trait d'état de 2 px, lueur en haut à droite | `.composer-glow` masqué (`styles.css:155-157`) | CSS sur l'état courant | Même état que le bloc |
| Bulle de l'utilisateur | `.user-text` (fond de saisie) | Forme de bulle | — |
| Ligne de métro (stations, symboles) | Cartes `ToolCall`, icônes `IconEye`, `IconPencil`, `IconTerminal`, `IconPython` (`Chat.tsx:761-769`) | Rail, stations remplies, symbole `>_` pour bash, `{ }` pour une autre cellule (Q4) | `tool.status`, `tool.cell.kind`, `tool.declined` |
| Étape en cours : carré arrondi de 26 px, 8 points de 3 px, 1,2 s par tour | — | CSS + 8 éléments ; immobile si `prefers-reduced-motion` (`webview/motion.ts`) | `status === "running"` |
| Erreur rouge, attente ambre | États `is-failed`, `is-waiting` sur `.call` | Couleurs d'état | `failed`, `pending` |
| Titres des étapes en Simple | Verbe + cible (`Chat.tsx:814-835`) | Une fonction pure `stepTitle(tool)` : « Read a.ts », « Ran npm test », « Changed a.ts » (Q3) | `cell.files`, `cell.command` (deviné), `runs[].command` (réel, à la fin) |
| Fin de tour repliée en « See the N steps » | `WorkRun` replie en « Worked for… » (`Chat.tsx:661-694`) | Libellé et forme en Simple ; « Worked for… » gardé en Details ? (Q1) | `answerAt` (`:648-653`) |
| « Show output » à côté du minuteur, sans encadré | Sortie dans `CallSheet` | Lien + minuteur par étape | Sortie : `tool.output`, posée par `tool_call_update` (`src/chat.ts:962-970`). Elle n'arrive peut-être qu'à la fin (à vérifier sur une capture). **Heure de début d'une étape : absente**, à poser par l'hôte à l'arrivée de `tool_call` (extension seule, rien en rejeu, comme les durées de réflexion `src/chat.ts:909`) |
| Details : vrais appels, durée, exit N, sortie, diff | `CallSheet`, `BashRuns` (`ya-cells.tsx:29-80`), `FileEdits` | Mise en page ; durée de l'étape (même source que le minuteur) | `tool.input`, `runs` (`durationMs`, `exitCode`), `edits`, `output` |
| Reçu du tour (Details) | « Worked for · N cells +a −b » | Contenu à fixer : durée, étapes, lignes, coût et cache du tour ? | Durée, étapes, lignes : déjà là. Coût et jetons : voir `usage`, qui manque (§4) |
| Saisie en verre : modèle, effort « high », bouton rond | Chips, Stop/Send | Verre (`backdrop-filter`), effort en libellé seul sans jauge (lecture de « high seul » à confirmer), bouton rond | `session.config` |
| Ligne de 10,5 px : mode, « N% · Xk/1M », « Cache N% » | Étiquette de mode ; anneau et carte (`Usage.tsx`) | Ligne neuve sous la saisie ; textes du mode (Q5) | Fenêtre : `ModelChoice.contextWindow`, déjà là. **Contexte utilisé et cache : aucune trame** (§4) |
| Carte de permission en verre, Allow / Decline, commande en mono | Boîte provisoire | Verre ; « Decline » ; commande en mono | Libellé tiré de `option.kind` (`reject_once` → « Decline ») côté webview, sans toucher au pont ; commande : `tool.cell.command` sinon le code |
| Couleurs d'état sombre / clair | — | Jetons `--ya-state-*` sur `body.vscode-light` / sombre ; contraste élevé non spécifié, je propose les valeurs du thème de même luminosité | — |
| Fonds, textes, bordures par `--vscode-*` | `styles.css` oui ; les trois feuilles reprises non | Une feuille de jetons (`ya-tokens.css`) : `--ya-bg` = `--vscode-sideBar-background`, etc. ; palettes fixes retirées de `ya-settings.css`, `ya-providers.css` et `ya-kernel.css` | — |
| Polices Inter, Geist, JetBrains Mono | — | Embarquer les fichiers (Q6) | — |
| Panneau du kernel accordé au reste | Feuille d'Unharnessed | Jetons, verre, couleurs d'état ; règles gardées | — |

## 3. Défauts connus, cause et correction

| Défaut | Cause | Correction prévue |
|---|---|---|
| « Workedfor » | `Chat.tsx:670-671` : deux `span` sans espace ; `.work-head` sans règle | `gap` sur les en-têtes (la règle d'Unharnessed sert de base) |
| « Ranls » | `Chat.tsx:815-819` puis `:834` : `call-verb` et `call-target` voisins | Idem |
| « Ran2 Python cells » | `Chat.tsx:728-731` | Idem |
| Menu de l'historique plus large que le chat (ticket 28, `:553`), titres illisibles (ticket 39, `:1090`) | `.menu` : `min-width: 200px`, `position: absolute` ; en-tête : `right: 0` (`styles.css:207-227`). Aucune largeur bornée par le panneau | Largeur du panneau moins ses marges (`left` et `right` fixés), titre sur deux lignes au plus, titre complet au survol. Ou bien un écran d'historique (Q7) |
| Étiquette des permissions resserrée | `.ya-auto-badge` : `padding: 1px 6px` (`styles.css:94-105`) | Repris dans la ligne de 10,5 px (§2) |
| Bouton « Latest » sans style | `.to-end` (`Chat.tsx:195`) sans règle ; `uh:vscode/webview/styles.css:2982-3014` non repris | Bouton rond flottant au-dessus de la saisie, d'après ces règles, aux jetons |
| Tour arrêté sans trace au rejeu (ticket 39, `:1091`) | **Pont, hypothèse non prouvée.** Au rejeu, un message `user` qui arrive pendant que `run_open` est vrai ferme le tour comme un message envoyé pendant un tour (steer), donc « done » (`crates/pa-daemon/src/acp/ya_history.rs:303-308`). Un Stop pendant une cellule laisse `run_open` vrai : la réponse s'arrête sur `toolUse` (`:512-516`) et aucun `aborted` n'est écrit ensuite. Le tour suivant le ferme alors en « done », d'où « Worked·1 cell ». Les tests de `ya_history_tests.rs:165-187` couvrent `aborted` et le tour coupé en fin de fichier, pas ce cas | D'abord un test rouge qui rejoue « Stop pendant une cellule, puis un nouveau prompt » ; puis le correctif dans le pont (§4). L'extension affiche déjà « Stopped » pour `cancelled` (`Chat.tsx:310`) |
| Couleurs de `ya-settings.css` (ticket 31, `:925-938`) | Palette fixe (`ya-settings.css:37-93`) | Jetons (§2) |
| « New skill » au style provisoire (ticket 31, `:601`, `:721`) | `.button` (`SettingsSkills.tsx:46`, `styles.css:140-153`) | Bouton aux jetons, commun au chat et aux réglages |
| Base d'Unharnessed (ticket 32, `:214-222`) | Onglet Instructions retiré ; base relisible à `085d06962` | Rien à faire : l'onglet ne revient pas (il toucherait au préfixe) |

Hors périmètre, à noter :
- texte « The turn is over » pendant un réveil (ticket 39, `:1088`) : texte du pont, journal seulement ;
- sens du ✓ (ticket 47) : à revoir à l'écran une fois le panneau du kernel restylé.

## 4. Trames ACP et pont

**Ce qui suffit sans toucher au pont** :
- bascule ;
- bloc et couleurs d'état ;
- ligne de métro et titres des étapes ;
- « See the N steps » et Details (appels, `bash()`, diffs, sorties) ;
- carte de permission (« Decline » posé par la webview selon `kind`) ;
- tous les défauts sauf le rejeu du tour arrêté.

**Extension seule, hors webview** : heure de début d'une étape, posée par l'hôte (`src/chat.ts`, `tool_call`). Le type `tool` de `src/protocol.ts:300` gagne un champ `started?`, comme `thought.started`. Rien en rejeu.

**Ce qui demande le pont** (estimations, pas des mesures) :

1. **`_meta.usage`, pour « N% · Xk/1M » et « Cache N% ».**
   - Aucune production aujourd'hui : `grep -rn "cacheReusable\|cache_reusable" crates/` est vide. L'agent factice n'en envoie pas non plus.
   - L'hôte sait déjà la lire (`src/chat.ts:729-733`) au format d'Unharnessed (`Usage`, `src/protocol.ts:441-459`).
   - Unharnessed : `uh:crates/uh-daemon/src/acp/usage.rs` (84 lignes) publie un `session_info_update` à chaque changement, d'après `SessionUsage` (`uh:crates/uh-core/src/session_engine/compaction.rs:336-352`).
   - Notre cœur a `calculate_context_tokens` et `compaction_threshold` (`crates/pa-core/src/session_engine/compaction.rs:50`, `:160`), mais pas `session.usage()` ni `branch_cache`.
   - **Écart à noter** : le CDC veut le cache « de la dernière requête » (`docs/yusAgent-cdc.md:18`), alors qu'Unharnessed fait le cumul de la branche. Je suis le CDC : `cache_read` sur l'entrée totale de la dernière réponse.
   - Estimation : un module du fork `ya_usage.rs` d'environ 120 lignes, plus 80 de tests ; une structure dans `acp/meta.rs`, environ 15 lignes ; l'accroche dans un fichier upstream du pont (`acp/daemon.rs` ou `wire_events.rs`), 5 à 10 lignes. Aucun changement du cœur si `crates/pa-core` donne déjà les jetons de la dernière réponse au pont (à vérifier). Sinon, quelques lignes dans le cœur, hors couche providers.
   - Sans cette PR, la ligne du bas montre le mode seul, et la fenêtre si on veut.
2. **Tour arrêté au rejeu** : `ya_history.rs` (fork). Estimation : 5 à 15 lignes, plus un test d'environ 30 lignes, si l'hypothèse du §3 se vérifie.

**Préfixe** : inchangé dans tous les cas. Rien ne touche au prompt système ni aux définitions de tools : la bascule reste dans la webview, et `_meta.usage` voyage du pont vers le client seulement.

## 5. Découpage en PR

Une PR à la fois. Chacune touche `extensions/vscode/` (job `ya-extension`), plus le job `real-binary` quand son périmètre le demande.

| PR | Contenu | Fichiers |
|---|---|---|
| **A. Jetons et défauts** | `ya-tokens.css` (fonds, textes, bordures par `--vscode-*`, couleurs d'état sombre/clair/contraste) ; palettes fixes retirées des trois feuilles reprises ; polices embarquées (Q6) ; espaces des en-têtes ; menu de l'historique borné au panneau (`left/right: 12px`) ; « Latest » ; « New skill ». **Changé le 12/12** : l'étiquette des permissions passe à la PR B, remplacée par la ligne de 10,5 px ; la mise en page de l'historique (groupes, touches) aussi | `webview/*.css`, `esbuild.mjs`, `.vscodeignore`, polices et leur licence (OFL) sous `media/fonts/` |
| **B. Écran** | En-tête (orbe, bascule) ; bloc d'état ; trait de 2 px ; lueur ; bulle ; saisie en verre et ligne de 10,5 px (étiquette des permissions comprise) ; carte de permission en verre ; historique d'après `History.dc.html` ; panneau du kernel accordé | `Status.tsx`, `Composer.tsx`, `ya-orb.tsx`, `ya-permission.tsx`, `ya-permissions-menu.tsx`, `Effort.tsx`, nouveau `ya-state.tsx`, CSS |
| **C. Ligne de métro** | Stations, symboles, étape en cours, erreur, attente ; titres des étapes ; « See the N steps » ; « Show output » + minuteur ; Details (appels, durée, exit, sortie, diff, reçu) ; heure de début posée par l'hôte | `Chat.tsx`, `ya-cells.tsx`, nouveau `ya-steps.tsx`, `src/chat.ts`, `src/protocol.ts` |
| **D. Pont : `_meta.usage`** (si accepté) | §4.1, puis la ligne de 10,5 px branchée | `crates/pa-daemon/src/acp/ya_usage.rs`, accroche, agent factice |
| **E. Pont : rejeu du tour arrêté** | Test rouge, puis correctif (§4.2) | `ya_history.rs`, `ya_history_tests.rs` |

D et E sont indépendantes de A à C ; elles peuvent devenir des tickets à part. A d'abord : elle pose les jetons dont B et C dépendent.

## 6. Tests

- **Unitaires** (`test/unit`, avant chaque push, test d'identité compris) :
  - fonctions pures `stepTitle` (titres par genre de cellule), `stepState` (fait, erreur, attente, en cours), `turnState` (WORKING / PAUSED / DONE / erreur) ;
  - reçu du tour ;
  - libellé « Decline » selon `kind`.
- **e2e, agent factice** (`test/e2e/suite.ts`, CI) : un test par défaut, chacun fixe son état de départ (leçon §5 de la passation). La sonde mesure ce qui se voit (géométrie, styles calculés), pas la présence dans le DOM :
  - écart d'au moins 4 px entre verbe et cible dans « Worked », « Ran » et une carte ;
  - menu de l'historique contenu dans le panneau (`getBoundingClientRect`) ;
  - « Latest » à l'écran, d'au moins 24 px, cliquable (`elementFromPoint`) ;
  - fond calculé de `.ya-settings` et du panneau du kernel égal à `--vscode-sideBar-background` ;
  - couleur du trait et de la station selon l'état, en thème sombre et en thème clair (`workbench.colorTheme` du profil de test) ;
  - étape en cours : carré de 26 px, 8 points de 3 px, `animation-duration` de 1,2 s ;
  - Simple : aucun encadré de sortie, « Show output » présent ; Details : sortie, `exit N`, diff ;
  - bascule : les trames reçues par l'agent factice sont identiques octet pour octet en Simple et en Details sur le même scénario ;
  - permission : « Decline » refuse (`reject_once`), boutons grisés pendant leur délai comme aujourd'hui.
- **e2e, vrai binaire** (`suite-real.ts`) : un parcours Simple puis Details sur une cellule `bash()` réelle ; PR E : rejeu d'un tour arrêté pendant une cellule, « Stopped » affiché.
- **Captures de la webview** : rien n'existe aujourd'hui.
  - Proposition : dans le job `ya-extension`, captures de la fenêtre VS Code sous xvfb, prises par la suite e2e à des états fixés (WORKING, PAUSED, DONE, erreur, permission, Simple, Details), en thèmes sombre et clair, mises en artefact de CI.
  - Outil de capture à vérifier sur le runner (ImageMagick `import -window root` ou `ffmpeg -f x11grab`) ; rien d'installé de lourd.
  - Comparaison à l'œil avec les maquettes. Pas de comparaison au pixel : le rendu des polices varie d'un runner à l'autre.
  - Le script qui les rassemble est d'abord lancé par Claude Code (règle 13).
- **e2e en local** : toujours impossible (passation, §5) ; tout passe par la CI.

## 7. Fichiers upstream

- PR A à C : aucun. `extensions/vscode/` est du code du fork ou repris d'Unharnessed.
- PR D : une accroche dans un fichier upstream du pont (5 à 10 lignes, estimation), à lister dans `docs/fork-changes.md`.
- PR E : fichiers du fork seulement.

## 8. Questions à Yusuf

- **Q0** : maquettes illisibles pour moi (§0). Pouvez-vous les exporter (HTML ou captures) dans le scratchpad ou dans `docs/` ?
- **Q1** : bloc d'état. Que portent le grand titre et la ligne de détail, en WORKING, PAUSED et DONE ? Ma proposition : titre = étape en cours (en DONE, « Worked for 2m 14s ») ; détail = nombre d'étapes et minuteur. En Details, la fin de tour garde-t-elle « Worked for… » ?
- **Q2** : en-tête. Providers, Settings et New conversation n'apparaissent pas dans le résumé. Je propose de les garder, en icônes, à droite de l'historique.
- **Q3** : titres des étapes en Simple : read → « Read a.ts », bash → « Ran npm test », edit → « Changed a.ts » ? Je propose aussi write → « Created a.ts », search → « Searched … », view → « Viewed image.png ».
- **Q4** : symbole `{ }` pour une autre cellule Python ? Je propose aussi la loupe pour search et l'image pour view.
- **Q5** : textes sous la saisie : « Acts without asking · no sandbox » / « Asks before each action ». C'est un écart à C1 B du ticket 30 (étiquette courte comme celle du TUI). La mention « no sandbox » reste.
- **Q6** : polices. Faut-il embarquer Inter, Geist et JetBrains Mono dans le `.vsix` (woff2 latin, licence OFL, CSP inchangée), ou seulement les citer en tête de pile (affichées si elles sont installées) ?
- **Q7** : écrans pas dessinés (historique, accueil, sélecteur de permissions). Faut-il que je les dessine d'abord en maquette sur la même base, ou que je les dérive directement dans le code ?
- **Q8** : PR D (`_meta.usage`, pont) et PR E (rejeu, pont) : dans ce ticket, ou en tickets à part ?

## Annexe A. Décompte des classes sans règle (§1.2)

Commande, lancée depuis `extensions/vscode/webview`, avec `uh-styles.css` = `git show 93b4baf62:vscode/webview/styles.css` du clone d'Unharnessed :

```python
import re,glob
ours="".join(open(f).read() for f in glob.glob("*.css"))
uh=open("uh-styles.css").read()
defined=lambda css:set(re.findall(r"\.([a-zA-Z][\w-]*)",re.sub(r"/\*.*?\*/","",css,flags=re.S)))
od,ud=defined(ours),defined(uh)
skip={"Settings.tsx","SettingsMcp.tsx","SettingsSkills.tsx","Providers.tsx","SignIn.tsx","Local.tsx"}
for f in sorted(set(glob.glob("*.tsx"))-skip):
    src=open(f).read(); toks=set()
    for m in re.findall(r'className=\{?[`"]([^`"]+)[`"]',src)+re.findall(r'"((?:is-|ya-|call|work|thought|turn|orb|composer|kernel|queue|usage|ring|effort|chip|send|menu|history|pick|goal|compaction|seam|letter|to-end|agent|restart|user|working|notice|spinner|dock|splash|wordmark|icon)[\w-]*)"',src):
        for t in re.split(r"[\s$]+",m):
            t=t.strip("{}`'\" ")
            if re.fullmatch(r"[a-zA-Z][\w-]*",t): toks.add(t)
    miss=sorted(t for t in toks if t not in od)
    print(f, len(toks), len(miss), len([t for t in miss if t in ud]))
```

## 9. PR A (PR #102)

### 9.1 Push 1 : tests seuls, rouges

- **Commit** `bf9573ac7` (plus le fragment du changelog `3aeb8a584`). Six cas e2e « ticket 48 (PR A) » (`test/e2e/suite.ts`).
- **Sonde** : `Probe.looks` (boîtes, enfants affichés, styles calculés, couleurs de variables résolues en `rgb(…)`), `Probe.fonts` (`document.fonts`), `Probe.theme` (classes de `body`), `ProbeInput.toTop` et `loadFonts`.
- **Agent factice** : scénario « en-têtes » (deux cellules puis la réponse), `scenario.sessions` pour `session/list`.
- **Run `ya-extension` 48993055406**, job `extension` : `e2e : 27/33 réussis`. Les seuls échecs sont les six cas, chacun sur son assertion :
  - en-têtes : « Worked » puis « for 1s » écartés de 0.0 px (3 au moins) ;
  - historique : bord gauche du menu à -223.5 px du panneau (8 à 16) ; le menu déborde du panneau (ticket 28) ;
  - « Latest » : jamais à l'écran (délai dépassé) ;
  - couleurs : `--ya-bg` absente sur la page, attendue `rgb(24, 24, 24)` (fond de la barre latérale de Default Dark Modern) ;
  - polices : aucune déclarée (`document.fonts` vide) ;
  - « New skill » : fond `rgba(134, 222, 252, 0.13)` (cyan d'Unharnessed, `ya-providers.css:43-60`), attendu `rgb(204, 204, 204)` (texte du thème).
- Job `e2e vrai binaire` : vert. Les autres checks requis sont sautés en brouillon.

### 9.2 Push 2 : le code

- **`webview/ya-tokens.css`** (nouveau, chargé en premier) :
  - fonds, textes et filets tirés de `--vscode-*`, sur `body` ; voiles, surfaces et verre en `color-mix` ;
  - couleurs d'état sombre et claire ; contraste élevé sur `--vscode-contrastBorder` ;
  - `@font-face` des trois polices.
- **Polices** : `media/fonts/` (woff2 variables réduits au latin, notices OFL, sources et sha256 dans `media/fonts/README.md`). Copiées par esbuild (`loader` `.woff2`, `esbuild.mjs`) ; embarquées (`.vscodeignore`). `.vsix` de 332 449 octets avec `npm run package`.
- **Feuilles reprises** :
  - `ya-settings.css` et `ya-kernel.css` : palettes fixes retirées ;
  - `rgb(var(--…-rgb) / a)` devient `color-mix(…)` dans les trois feuilles reprises ;
  - `ya-providers.css` : bouton principal plein (le texte du thème en fond).
- **`styles.css`** :
  - police et couleurs des jetons ;
  - en-têtes en flex espacés (`.work-head`, `.call-head`, `.call-lead`, `.sep`) ;
  - `.button` plein ;
  - menu de l'historique à 12 px des bords ;
  - « Latest » rond et centré (règles d'Unharnessed, `uh:vscode/webview/styles.css:2982-3014`, aux jetons).
- **`--ya-accent`** (focus d'un réglage, interrupteur allumé) : la couleur du travail. Il n'y a plus de cyan.

### 9.3 Run du push 2 et correctif

- **Run `ya-extension` 48993581714** (`4dc22ffeb`) : `e2e : 32/33 réussis`. Les cinq autres cas de la PR A passent, ainsi que tous les anciens.
- **Seul échec** : « bord gauche du menu à 32.0 px du panneau (8 à 16) ».
  - Le menu est bien à 12 px de l'en-tête, mais VS Code pose `padding: 0 20px` sur le `body` des webviews.
  - Unharnessed le retirait (`uh:vscode/webview/styles.css:115-117`), la feuille provisoire du ticket 24 non : tout le panneau était en retrait de 20 px de chaque côté depuis le ticket 24.
  - **Défaut de plus, trouvé par le test** : `padding: 0` sur `body` (`styles.css`). Les écrans gagnent 40 px de large.
- `ci.yml` sur `4dc22ffeb` : tous les checks requis verts, sauf `extension`.
- **Run vert du push 3** : `ya-extension` 48995067829 (`ee24df99f`), `e2e : 33/33 réussis` ; les 17 checks requis sont verts (`gh pr checks 102 --required`).

### 9.4 Contrôle de Yusuf du 12/12 (`.vsix` du run 48995067829)

Bons : le thème clair, les réglages (plus de cyan, interrupteurs à la couleur du travail). Non conformes : menu de l'historique, espaces des en-têtes, « Searched ls », « New skill ».

**Cause commune des points 1, 2 et 4 : le VS Code de ce Mac n'exécute pas ce `.vsix`.**
- `~/.vscode/extensions/yusagent.yusagent-0.1.0/dist/webview/` date de 15:18 (heure locale), avant le push 1 (15:43 UTC, soit 16:43).
  - Il ne contient que `main.css` (28 900 octets, sha256 `d9e8be81…bd71b`) et `main.js` : aucune police, aucune occurrence de `--ya-on-ink`.
  - Le `main.css` du `.vsix` 48995067829 fait 32 388 octets (sha256 `072e3b9d…a8c5`).
- **Cause trouvée** : `extensions/vscode/scripts/install-vsix.sh` (liste blanche, `:32` avant correctif) refusait les polices et les notices OFL ajoutées par la PR A. Il sortait sur « ÉCHEC : fichiers inattendus » avant `code --install-extension` : rien n'était installé. Prouvé sur l'artefact 49012155267, dans un dossier isolé : six fichiers inattendus, aucun dossier d'extensions créé.
  - Corrigé : polices et notices attendues. Le script affiche le sha256 du `main.css` du `.vsix` et celui du `main.css` installé, et échoue s'ils diffèrent.
  - Lancé par Claude Code (règle 13) : `install-vsix.sh 49012155267 <scratchpad>/ext-isole-48`. Résultat : 332 551 octets, sha256 `129bce26…96b7`, 15 fichiers, `main.css` `1fba8d2d…6d5f` dans le `.vsix` et installé, `yusagent.yusagent@0.1.0`, « installé ».
- Hypothèse écartée avant la cause : Hypothèse « même version 0.1.0, `code --install-extension` sans `--force` ne remplace rien » **infirmée** : essayée dans un dossier d'extensions jetable (`code --extensions-dir …`), l'installation sans `--force` remplace bien `main.css`. Étapes de contrôle : installer avec `--force`, recharger la fenêtre, comparer le sha256 du `main.css` installé à celui du `.vsix`.
- Ce que montre l'ancien build, c'est exactement ce qui a été vu, et ce que les tests du push 1 avaient mesuré rouge :
  - menu à -223,5 px du bord gauche ;
  - écart de 0,0 px entre « Worked » et « for 1s » ;
  - fond `rgba(134, 222, 252, 0.13)` pour « New skill », la pilule cyan de `ya-providers.css:43-60` à `main`.

**Ce que mesurait le test des en-têtes** : l'écart entre les boîtes affichées des enfants (`getBoundingClientRect`), pas le texte. Il est juste sur ce qu'il mesure (6 px). Mais les espaces n'existaient que dans la mise en page, pas dans le texte :
- ce qui se copie, ce que lit un lecteur d'écran, ce qui s'affiche sans la feuille donne « Workedfor 1s·2 cells » ;
- renforcé : la sonde rend aussi le `textContent` (`Look.content`) et le débordement (`Look.clipped`) ; le test exige « Worked for … · 2 cells », « Ran 2 Python cells », « Ran ls » ;
- run 49009855077 : rouge, « texte de l'en-tête du tour : « Workedfor 1s·2 cells » ».

**« Searched ls »** : `readCell` (`src/cell.ts:19`, `:89-90`, repris d'Unharnessed) classait en recherche toute cellule dont les commandes commencent par `ls`, `rg`, `grep`, `find`, `tree`, `git ls-files`… ; `cellOfRuns` (`src/ya/cells.ts:114`) gardait ce classement après le vrai `bash()`.
- Q3 : une cellule `bash()` se titre « Ran <commande> » ; « Searched » ne reste que pour la recherche en Python (`glob`, `os.walk`…).
- Test unitaire `cells.test.ts`, rouge : `{ kind: 'search', files: [], command: 'ls' }`.

**Menu de l'historique** : attendu désormais sous son icône, aligné à droite, aussi large que ses titres, titre long à la ligne, rien de coupé. C'est un écart à `History.dc.html` (12 px de chaque bord), à la demande de Yusuf.
- Run 49009855077, rouge : « titre long coupé dans sa boîte de 141 px » ; « menu de 265 px dans un panneau de 289 px ».

**« New skill »** : dans le `.vsix` 48995067829, c'est déjà le bouton plein des maquettes.
- Maquette : Allow a `background: var(--ink); color: var(--on-ink)` (`MixedPermission.dc.html:104`), coins de 12 px (`:60`).
- Notre build : fond `--ya-ink` (le texte du thème), texte `--ya-on-ink` (son fond), coins de 10 px (`ya-providers.css`). Le test e2e mesure ces couleurs calculées et passe.
- Pas de maquette des réglages. Aucun test rouge possible sur ce build : le défaut vu est celui de l'ancien build.

**« Latest »**, rouge dans le run 49009855077 sans changement de son code : le test ne défilait en haut qu'une fois, peut-être avant la mise en page du long message. Il défile maintenant jusqu'à ce que le bouton paraisse.

### 9.5 Contrôle de Yusuf conforme, notes pour la PR B

- **Contrôle conforme** sur le `.vsix` du run 49012155267 (`main.css` `1fba8d2d…`), thèmes clair et sombre :
  - « Worked for 3s · 1 cell » et « Ran ls » avec espaces ;
  - chat bord à bord, polices ;
  - menu de l'historique dans le panneau ;
  - « New skill » plein.
- **À traiter en PR B** :
  - « Worked · N cells » sans durée sur un tour rejoué : attendu, la durée n'est pas rejouée ;
  - le texte d'un tour lancé par l'agent est en retrait par rapport aux autres réponses.

## 10. PR B (écran)

### 10.1 Push 1 : tests seuls, rouges

- **e2e** (`test/e2e/suite.ts`, « ticket 48 (PR B) ») :
  - en-tête de 48 px : orbe de 22 px, « yusAgent » en Geist 14,5 px/600, bascule Simple / Details, puis History, Providers, Settings, New conversation en icônes de 32 px (Q2) ;
  - bascule : classe `is-simple` / `is-details` sur `.screen`, aucune trame vers l'agent qui la mentionne ;
  - bloc d'état Working (scénario `travaille` : une cellule `bash('pytest -q')` qui tourne jusqu'à Stop) : surtitre de 11,5 px/600 en capitales à `--ya-work-text`, titre en Geist 28 px « Running pytest -q », détail « Step 1 · 0:ss », trait de 2 px dont le segment de 38 % court en 1,6 s, lueur de 400 px en haut à droite ; « Stopped » après Stop ;
  - Paused (scénario `lent`) : « Waiting for your OK », « Nothing runs until you answer », trait plein à `--ya-wait` ; carte de permission en verre (flou, coins ≥ 14 px), titre « Allow yusAgent to run this Python cell? », note de la maquette, code en JetBrains Mono, Allow / Decline de 40 px, Allow plein, touches « y allow · n or esc decline » ;
  - Done (scénario `carte`) : « Finished in N seconds », « 1 step · 2 files changed », trait plein à `--ya-done` ;
  - saisie en verre (coins de 18 px, flou), bouton rond de 32 px, puces de 26 px, effort sans jauge ; ligne de 10,5 px sous la saisie, « Acts without asking · no sandbox » en auto, « Asks before each action » en manuel (Q5) ;
  - bulle de l'utilisateur à droite, coins 14 / 14 / 4 / 14 px, à la largeur de son texte ;
  - texte d'un tour sans cellule (lancé par l'agent ou non) aligné sur la réponse d'un tour avec cellules (note de Yusuf, §9.5) ;
  - historique d'après `History.dc.html` : groupes Today / Yesterday / Last week, « current », touches affichées, ↓ d'une ligne à l'autre ;
  - panneau du kernel : pastilles de 26 px bordées, liste ouverte en verre (coins de 16 px).
- **Tests existants adaptés** aux décisions : `BOX` (titre de la carte), `AUTO_BADGE` (Q5), « Reject » devient « Decline » (`suite.ts`, `suite-real.ts`).
- **Cause du retrait** relevé par Yusuf (§9.5), trouvée en lisant le code : un tour sans cellule n'a pas de réponse à part (`answerAt`, `webview/Chat.tsx:648-653`). Tout son contenu reste donc dans `WorkRun` à plat, où la règle `.work-list { padding-left: 8px }` de la PR A (`styles.css`) le décale de 8 px. Un tour lancé par l'agent a rarement une cellule.
- **Défauts d'avant la PR A, relevés en passant** :
  - `--ya-accent-rgb`, lue par `readInk` (`webview/Chat.tsx:531-538`) pour l'orbe de travail, n'a jamais été définie sur `body` (seulement sous `.ya-settings`, jusqu'à la PR A) ;
  - `--ya-mark` (`ya-settings.css`, logos des fournisseurs) n'est définie nulle part.
  - Corrigés dans le push du code.
- **Run `ya-extension` 49019942381** (`ff66e7e6a`) :
  - e2e factice : 28 sur 45 réussis. Les 11 cas de la PR B sont rouges, chacun sur son assertion ou sur l'élément que le code pose. Exemples : « en-tête de 37 px (48) » ; « saisie : coins de 18 px » ; « coins de la bulle » ; « « lancé » à 8.0 px de la réponse d'un tour avec cellules » ; « pastille bordée ».
  - Rouges aussi, les tests existants qui attendent les nouveaux textes : carte de permission, ligne de Q5.
  - Deux tests du réveil (ticket 25) suivent « Arrêter », resté sans carte : à revoir au run du code.
  - e2e vrai binaire : 15 sur 22, les 7 échecs sur les mêmes textes.

### 10.2 Push 2 : le code

- **`src/ya/turn-state.ts`** (nouveau, fonctions pures, tests `test/unit/turn-state.test.ts`) :
  - `stepTitle` : « Read parser.py », « Running pytest -q », « Changed a.ts » (Q3) ;
  - `turnState` : Working, Paused, Done, Stopped, Failed (Q1, Q7) ;
  - textes dérivés, sans planche : un tour fini sans fichier changé dit les étapes seules ; un tour rejoué « Finished » sans durée ; Stopped « Stopped after N seconds » ; Failed « Ended with an error » et la première ligne de l'erreur.
- **`webview/ya-state.tsx`** (nouveau) : orbe de l'en-tête, bascule (gardée dans `setState` de la webview, `vscode.ts`, jamais envoyée), bloc d'état, trait. Le minuteur part quand la webview voit le tour.
- **`webview/ya-screen.css`** (nouveau, chargée en dernier) :
  - couleur d'état par `data-tone` sur l'écran du chat ;
  - lueur, en-tête, bloc, trait, bulle ;
  - saisie en verre et ligne de 10,5 px ;
  - carte de permission ;
  - historique ;
  - pastilles et liste du kernel ;
  - le retrait d'un tour sans cellule annulé.
- **En-tête en panneau étroit** : les maquettes sont dessinées à 420 px, avec l'historique seul. Avec les trois icônes de Q2, l'en-tête complet demande environ 390 px ; le panneau de la CI en fait 289.
  - Sous 381 px, le nom s'efface (l'orbe reste ; la barre de titre de VS Code dit « yusAgent ») ;
  - sous 301 px, icônes de 28 px ;
  - le test vérifie que rien ne sort du panneau.
- **Composants** :
  - `Status.tsx` : ordre de Q2 ;
  - `Composer.tsx` : le mode passe dans `.ya-under` ;
  - `Effort.tsx` : puce sans jauge ;
  - `ya-permission.tsx` : titre, note, « Decline » par le genre de l'option ;
  - `ya-permissions-menu.tsx` : textes de Q5 et écusson ;
  - `History.tsx` : groupes, « current », ↑ ↓.
- **Correctifs d'avant la PR A** : `readInk` lit `--ya-work` ; `--ya-mark: 1` dans les jetons.
- **Agent factice** : `sessionId: "$current"` devient l'id de la conversation ouverte. « current » suit l'id affiché (`src/history.ts:48`), inconnu avant le lancement.
- **Run `ya-extension` 49021195403** (`22da3f949`) : e2e factice 42 sur 45, e2e vrai binaire 21 sur 22, tests unitaires 104 sur 104. Les échecs restants viennent des tests, sauf celui de l'historique :
  - « étiquette manual » (factice et vrai binaire) : les tests des tickets 30 et 31 attendaient encore le texte « manual » ; ils lisent désormais « Asks before each action » (Q5).
  - « pastille de 24.7 px (26) » : la pastille était mesurée pendant `ya-pill-pop`, une animation d'échelle de 360 ms ; le test attend désormais la fin de l'animation.
  - « menu de 261 px dans un panneau de 289 px » (test de la PR A sur les titres courts) : la ligne des touches imposait sa largeur au menu. Elle prend maintenant celle des titres et passe à la ligne si besoin (`ya-screen.css`).

### 10.3 Contrôle de Yusuf du 12/12 sur le .vsix du run 49021848222 : deux défauts

- **Run vert précédent** : 17 checks requis verts sur `3030ccdab`. e2e factice 45 sur 45, e2e vrai binaire 22 sur 22.
- **Contrôle** : conforme sur l'en-tête, Simple / Details, Working, Done, Paused, la carte, la bulle, la saisie, les textes sous la saisie et l'historique.
- **Défaut 1 : bouton rond coupé à droite en panneau étroit.**
  - Cause : les puces gardaient leur largeur de texte (`white-space: nowrap`, sans minimum), et rien ne les resserrait.
  - Test rouge (run 49025374888, `074ca5234`) : « bouton rond de 262 à 294 px, boîte de 12 à 277 px », déjà dans le panneau de 289 px de la CI.
  - La sonde prend `width` (`max-width` du `body`), qui simule un panneau de 420 à 180 px.
  - Correctif (`ya-screen.css`) :
    - le bouton rond, les icônes et l'anneau gardent leur taille ;
    - les puces à texte se resserrent jusqu'à 48 px (72 px pour le modèle et son logo), texte coupé d'une ellipse ;
    - plus étroit encore, ce qui ne tient pas passe à la ligne, dans la boîte.
- **Défaut 2 : la ligne des touches de la carte était cachée.**
  - Cause : les pastilles du kernel et leur fondu sont posés en absolu au-dessus du dock (`bottom: 100%`), donc sur le bas de la carte.
  - Test rouge : « ligne des touches (bas à 596 px) au-dessus des pastilles et de leur fondu ». Le fondu se lit par `pseudo: "::before"` dans la sonde.
  - Correctif : pendant une demande d'accord, les pastilles et leur fondu s'effacent ; ils reviennent après la réponse (vérifié par le test).
- **Notes pour la suite, hors PR B** :
  - PR C : symboles de la ligne de métro et vue Details des maquettes (icônes des étapes et Details jugés pauvres).
  - Ticket à ouvrir : carte de question structurée de l'agent (options A, B, C, D), indépendante du mode de permissions. Elle demande un nouvel outil : préfixe et cache à mesurer.
  - Logo de l'en-tête fait à part ; l'orbe reste en attendant.

## 11. PR C : les étapes dans le fil (constat et plan, 12/12)

Référence : `docs/design/design-mixed/` (MixedWorking, MixedDone, MixedPermission et leurs variantes Details). Les variantes Light importent la même planche avec `theme="light"` (`MixedWorkingLight.dc.html:17`).

### 11.1 Ce que montrent les maquettes

- **Ligne (`.stop`, `.seg`, `.node`, `MixedWorking.dc.html:41-48`)** :
  - chaque étape est en retrait de 34 px, avec 20 px d'écart sous chacune ;
  - le symbole fait 18 px, posé à gauche ;
  - le segment fait 2 px, à 8 px du bord, à partir de 20 px du haut ;
  - entre deux étapes finies, il est plein (`--line`) ; vers l'étape en cours, il est en pointillés de 5 px à la couleur d'état, qui défilent (0,6 s).
- **Symboles** :
  - finie : disque plein à l'encre, icône de 11 px en `--on-ink` ;
  - en erreur : anneau de 2 px `--red-ring`, icône `--red` ;
  - en cours : carré de 26 px à coins de 8 px, bordé de la couleur d'état, avec un halo et une matrice de 3 × 3 points qui tourne (`.dm`, 1,2 s) ;
  - en attente d'accord : disque bordé de la couleur d'état, avec un halo (`.node.now`).
  - icônes : œil (lecture), terminal (commande), crayon (modification), accolades (cellule Python, `MixedDoneDetails`).
- **Textes (Simple)** :
  - titre de 14,5 px (500), détail de 12,5 px en `--mute` ;
  - liens de 12,5 px (500) à la couleur d'état, séparés par un « | » en `--line` ;
  - « Read parser.py » / « Lines 30 to 60 » ; « Read package.json » / « The whole file » (MixedPermission) ;
  - « Ran pytest » / « Ended with an error · 2 s » (« Ended with an error » en rouge, 600) ;
  - « Changed parser.py » / « +2 −1 lines | See changes Undo » ;
  - en cours : « Running pytest » / « 0:14 so far | Show output » ;
  - en attente : « Run npm » / « Waiting for you » à la couleur d'état.
  - Le titre ne garde que le programme (« pytest ») ; la commande entière est dans Details.
- **Tour fini (MixedDone)** :
  - les étapes se replient en une pastille de 32 px « See the 5 steps » ›, avec un point de 8 px par étape relié par des traits de 7 px ;
  - points : encre pour une étape finie, anneau rouge pour une erreur ; le dernier à la couleur d'état avec une lueur ;
  - puis la réponse (14,5 px, interligne 1,65) ;
  - puis une carte en verre par fichier modifié : icône, « parser.py », « +2 −1 lines », See, Undo.
- **Details (MixedWorkingDetails, MixedDoneDetails)** : la même ligne et les mêmes symboles, mais chaque étape montre son code :
  - `read("src/parser.py", 30, 60)` ; `$ pytest tests/test_parser.py -q` ; `edit src/parser.py` ; `print(summary)` ;
  - à droite, la durée en mono de 10,5 px (« 0.3s ») ;
  - une pastille « exit 1 » en rouge ;
  - le bloc de sortie d'une commande en erreur, avec « FAILED » en rouge ;
  - le diff en ligne sous la modification, avec « diff » et « undo » ;
  - l'étape en cours a sa durée à la couleur d'état et sa sortie qui arrive ;
  - en attente d'accord : « cell 2 », « awaiting permission » et le code.
  - Tour fini : pas de repli. Après les étapes, une ligne de bilan « 5 cells · 1 edit · 38.2s · 61k↑ 1.2k↓ · cache 99% », puis la réponse, puis la carte du fichier avec son diff.

### 11.2 Ce qui existe déjà, élément par élément

| Élément | Où | État |
|---|---|---|
| Type d'action | `Cell.kind` (`src/protocol.ts:242-243`), deviné du code (`src/cell.ts:36-97`) | Existe. Les titres de Q3 sont dans `stepTitle` (`src/ya/turn-state.ts:20-31`), écrit en PR B et encore inutilisé dans le fil : `KINDS` dit toujours « Edited », « Wrote » (`webview/Chat.tsx:770-778`). |
| État d'une étape | `status`, `declined`, `error` (`src/protocol.ts:309-330`) ; code de sortie des `bash()` (`webview/ya-cells.tsx:24-27`) | Existe. Une commande qui sort en erreur dans une cellule qui réussit (le « Ran pytest » de la maquette) se lit par `runs[].exitCode`. |
| Durée d'une commande | `BashRun.durationMs` (`src/protocol.ts:259`), du pont (`crates/pa-core/src/tools/ipython.rs:482-490`) | Existe, en direct comme au rejeu. Le rejeu passe par le même `wire_updates` (`crates/pa-daemon/src/acp/ya_history.rs:341-353`). |
| Durée d'une cellule | `details.durationMs` dans le résultat (`crates/pa-core/src/tools/ipython.rs:458-459`) | **Manque côté extension** : le pont ne l'envoie pas (`crates/pa-daemon/src/acp/wire_events.rs:175-199`, seuls diffs et `_yus/bashRuns`). En direct, l'extension peut la mesurer elle-même ; au rejeu, il faut le pont. |
| Lignes lues | `read(path, offset=1, limit=2000)` (`prime-agent-runtime/src/rlm/read.py:32`) ; l'extension ne lit que le chemin (`src/cell.ts:278-281`) | **Manque, mais calculable dans l'extension** à partir des arguments littéraux. Sans pont, la fin réelle (fichier plus court) reste inconnue. |
| +/− par fichier | `FileEdit.added` / `removed` par cellule et par fichier (`src/protocol.ts:265-276`), vrais diffs du pont | Existe. Pour la carte de fin de tour, il faut sommer par fichier sur le tour. |
| Voir les changements | par cellule : `yaOpenDiff` (`webview/ya-cells.tsx`) ; par tour : `restoreDiff`, le fichier avant le message contre maintenant (`src/chat.ts:1063-1080`, `_yus/session/restore_preview` avec `path`, `crates/pa-daemon/src/acp/ya_turns/checkpoints/restore.rs:104-134`) | Existe des deux façons. |
| Undo par fichier | par cellule : « Rejeter » (`src/ya/reverts.ts`) ; refusé pendant un tour (`src/ya/reverts.ts:94`) et pour une cellule d'une session précédente (`src/ya/reverts.ts:95`, C13) | Existe par cellule. Pour la carte de fin de tour, voir 11.3. |
| Sortie de commande | `BashRun.output`, plafonnée à 8 000 caractères (`crates/pa-daemon/src/acp/ya_cell_display.rs:8-9`) ; `output` de la cellule à la fin | Existe une fois l'étape finie. |
| Sortie pendant l'étape | le cœur envoie les morceaux de sortie d'une cellule en cours (`crates/pa-core/src/tools/ipython.rs:407-415`, `tool_execution_update`) | **Manque côté pont** : `tool_execution_update` n'est pas traduit (`crates/pa-daemon/src/acp/wire_events.rs:116`). Même transmis, ce n'est que ce que la cellule imprime : la sortie d'un `bash()` n'arrive qu'à son retour. |
| Bilan de Details (jetons, cache) | — | Manque : c'est le `_meta.usage` de la PR D (Q8). |
| Vue Simple / Details | `.screen.is-simple` / `.is-details` (PR B) | La classe existe, mais rien ne change encore d'une vue à l'autre. |

### 11.3 Ce qui manque : propositions, sans code

1. **Durée des étapes en direct**
   - L'extension note l'heure de passage à `running` et à la fin, comme pour la réflexion (`src/chat.ts:909-934`).
   - Au rejeu, sans durée : « Ended with an error » seul, pas de temps (comme « Worked · N cells »).
   - Ni pont ni prompt.
2. **Durée au rejeu (option, pont)**
   - Le pont ajouterait `details.durationMs` dans le `_meta` de la mise à jour, à côté de `_yus/bashRuns`, par une fonction de `ya_cell_display.rs`.
   - Une ligne changerait dans `wire_events.rs`, fichier d'upstream déjà listé dans `docs/fork-changes.md:1256`.
   - C'est de l'affichage seul : rien dans le texte du modèle, préfixe inchangé.
   - PR à part, si tu la veux.
3. **Lignes lues**
   - Calculées dans l'extension à partir des arguments littéraux de `read()` :
     - « Lines 30 to 89 » pour `read(p, 30, 60)` (offset 30, limit 60) ;
     - « From line 30 » sans limite ;
     - « The whole file » sans argument.
   - Écart avec la maquette : elle écrit « Lines 30 to 60 » pour `read(…, 30, 60)`, ce qui ne suit pas la signature réelle (`limit` est un nombre de lignes). Je propose la vraie plage, à valider.
4. **Sortie pendant l'étape (« Show output », bloc en cours de Details)**
   - Sans pont : « Show output » n'apparaît qu'une fois l'étape finie, et ouvre la sortie (onglet existant `openCell`).
   - Avec pont : traduire `tool_execution_update` en `tool_call_update` `in_progress` ; ce serait une modification d'un fichier upstream. Gain limité, puisque la sortie d'un `bash()` n'arrive qu'à la fin.
   - Je propose sans pont dans la PR C.
5. **Undo par fichier, carte de fin de tour**
   - Le fichier est remis tel qu'il était avant le message, à partir de l'instantané du ticket 43 (`restore_preview` avec `path`, déjà utilisé par `restoreDiff`) ; l'écriture se fait dans l'extension.
   - Gardes reprises de « Rejeter » : pas pendant un tour, et refus si le fichier a changé depuis la fin du tour.
   - Le modèle est prévenu par le texte fixe `[user-reverted] <chemin>` en tête du message suivant (mécanisme existant, C11). C'est du contenu de conversation, pas le préfixe.
   - Sans instantané (tour d'un agent précédent : `rewindTo` absent, `src/protocol.ts:363`), repli sur « Rejeter » cellule par cellule, en ordre inverse.
   - Ni pont ni prompt.
6. **Undo pendant le tour (maquette Working)** : « Rejeter » est refusé pendant un tour (garde-fou 1). Je propose de garder la garde et d'afficher « Undo » grisé, avec l'infobulle « After the turn ». À trancher (Q-C3).
7. **Bilan de Details** : en PR C, le bilan dit « 5 cells · 1 edit · 38.2s ». Jetons et cache s'ajoutent avec la PR D, sans retoucher la PR C.

Rien dans la PR C ne touche le prompt, les définitions d'outils, le pont ou le daemon. Seules les options 2 et 4 toucheraient le pont, en affichage seul.

### 11.4 Découpage

- **C1 : ligne et symboles (Simple)**
  - modèle pur des étapes dans `src/ya/steps.ts` : symbole, état, titre (`stepTitle` élargi : programme seul, impératif en attente), détail, durée, lignes lues ;
  - rendu de la ligne : nœuds, segments pleins et en pointillés, carré en cours avec matrice, liens See changes, Undo et Show output ;
  - « Edited » et « Wrote » deviennent « Changed » et « Created ».
  - Remplace, en Simple, le regroupement « Ran N Python cells » et l'en-tête « Worked for … » pendant le tour.
- **C2 : repli et cartes de fichier (Simple, tour fini)** :
  - pastille « See the N steps » avec ses points (elle rouvre la ligne) ;
  - réponse ;
  - une carte par fichier modifié, sommée sur le tour, avec See (`restoreDiff`) et Undo (11.3, point 5).
- **C3 : Details** : la même ligne avec le code de chaque étape, la durée, « exit N », la sortie d'une commande en erreur, le diff en ligne, le bilan, et la carte de fichier avec son diff.
- **Option, pont** (11.3, points 2 et 4) : PR à part, si tu la demandes.

Chaque PR suit le même ordre : tests rouges d'abord, puis le code, la CI verte, un nouveau .vsix, et ton contrôle en sombre et en clair face aux maquettes.

### 11.5 Tests prévus (rouges avant le code)

- **Unitaires (`test/unit/steps.test.ts`)** :
  - titre, détail et symbole pour chaque type d'action et chaque état (finie, erreur par exception, erreur par code de sortie, refusée, en attente, en cours) ;
  - plage de `read()` ;
  - somme par fichier sur un tour ;
  - points de la pastille.
- **e2e (agent factice, scénarios avec `_yus/bashRuns` et diffs)** :
  - nœuds et classes (fini, erreur, en cours, en attente), segments plein puis en pointillés jusqu'à l'étape en cours ;
  - titres et détails de la maquette ;
  - tailles : nœud de 18 px, carré de 26 px, segment de 2 px à 8 px, retrait de 34 px ;
  - couleurs d'erreur et d'état lues sur les jetons, en sombre et en clair ;
  - pastille et nombre de points, cartes de fichier, See et Undo (fichier remis, `[user-reverted]` dans le message suivant) ;
  - Details : code, durée, « exit 1 », bloc de sortie, diff, bilan ;
  - bascule sans trame vers l'agent.

### 11.6 Questions

- **Q-C1, textes intermédiaires et réflexion** : la maquette n'en montre aucun entre deux étapes. Proposition :
  - en Simple, un texte de l'agent entre deux étapes reste dans le fil, sur la ligne, comme une étape sans symbole, et la réflexion est masquée ;
  - en Details, la réflexion se montre repliée, comme aujourd'hui.
- **Q-C2, détail d'une commande réussie** : la maquette Simple ne montre que l'erreur. Proposition : la durée seule (« 2 s »), sans texte.
- **Q-C3, Undo pendant le tour** : grisé avec « After the turn » (proposé), ou absent jusqu'à la fin.
- **Q-C4, dernier point de la pastille** : je le lis comme « dernière étape, à la couleur d'état du tour » (vert pour Done, rouge pour Failed). À confirmer.
- **Q-C5, plage de `read()`** : vraie plage (« Lines 30 to 89 ») ou texte de la maquette ?
- **Q-C6, options du pont** (durée au rejeu, sortie en direct) : maintenant en PR à part, plus tard, ou pas du tout ?

### 11.7 Réponses de Yusuf (12/12) et plan arrêté

- **Q-C1** : un texte de l'agent entre deux étapes est une étape sans symbole, sur la ligne. La réflexion est masquée en Simple et repliée en Details.
- **Q-C2** : pour une commande réussie, la durée seule.
- **Q-C3** : pas d'Undo pendant le tour, ni grisé ni visible, jusqu'à la fin du tour.
- **Q-C4** : le dernier point de la pastille prend la couleur d'état du tour, la même que le bloc d'état de la PR B (Done, Failed, Stopped…).
- **Q-C5** : la plage vient de la sortie de `read()`, par les numéros de la première et de la dernière ligne rendues, pas des arguments. Fichier vide ou offset au-delà de la fin : pas de plage.
  - Conséquence : sans sortie numérotée (le texte rangé dans une variable sans `print`), pas de plage non plus. Avec plusieurs `read()` dans la cellule, pas de plage (on ne sait pas à quel fichier sont les numéros).
- **Q-C6** : options du pont hors PR C, notées au ticket 49 (`docs/tickets/49-pont-etapes.md`). Au rejeu, mieux vaut aucune durée de cellule qu'une valeur fausse.
  - La durée mesurée par l'extension ne vaut donc que pour une cellule vue en direct (`loading` faux, `src/chat.ts:151`).
  - Une commande garde sa durée vraie au rejeu : celle des `bash()` (`BashRun.durationMs`), que le pont rejoue.
- **Undo par fichier (C2)** :
  - seulement si le fichier est identique à l'instantané `fin` de ce tour ; sinon, pas d'Undo sur la carte (ancien tour, fichier changé depuis par un tour suivant ou à la main). Ce cas sera testé en rouge d'abord ;
  - un fichier créé pendant le tour part à la corbeille, comme « Rejeter » ;
  - instantanés coupés (pas de git, plafonds) : pas d'Undo ;
  - le texte `[user-reverted]` existant est gardé.
- **C1 détaillé**, sur la vue Simple seulement : la vue Details garde le rendu actuel jusqu'à C3, ce qui laisse le code et la sortie accessibles entre-temps.
  - **Modèle pur `src/ya/steps.ts`** :
    - les étapes d'un tour : cellules, plus les textes et notices placés avant la dernière cellule ; ce qui suit la dernière cellule est la réponse, hors de la ligne ;
    - pour chaque étape : symbole, état (fini, erreur, en cours, en attente, refusé, jamais lancé), titre, détail, liens.
  - **Titres** (Q3) :
    - passé quand l'étape est finie, présent quand elle tourne, impératif quand elle attend (« Run npm ») ;
    - pour une commande, le programme seul (« pytest »), sans préfixe `VAR=…` ni `cd … &&` ;
    - « Edited » et « Wrote » deviennent « Changed » et « Created ».
  - **Détails** :
    - « Lines A to B » ;
    - « Ended with an error » (cellule en erreur, ou un `bash()` au code de sortie non nul), plus la durée si on la connaît ;
    - « N s » pour une commande réussie ;
    - « +2 −1 lines | See changes Undo », avec Undo seulement une fois le tour fini et « Rejeter » possible ;
    - « 0:14 so far » pour l'étape en cours ;
    - « Waiting for you » à la couleur d'état ;
    - « Declined » ; « Not run ».
  - **Show output** : seulement une fois l'étape finie, quand elle a une sortie. Il ouvre l'onglet existant (`openCell`).
  - **Jetons de la maquette** :
    - `--line` → `--ya-line-strong`, `--border` → `--ya-line`, `--hair` → `--ya-hair` ;
    - `--red-ring` → `--ya-error`, `--red` → `--ya-error-text`, `--green` → `--ya-done-text` ;
    - couleur d'état → `--ya-st` / `--ya-st-text` de l'écran (PR B).

### 11.8 C1 : tests rouges, puis le code

- **§Q.16 du ticket 43** : déjà reporté. Le cherry-pick `4635f0358` (premier commit de la PR A, dans `main`) a le même patch-id que `9bfafc082` de `ya-43-doc-a-reporter-4` (`git patch-id --stable` : `0d23cd77…` pour les deux). La branche locale n'existe plus.
- **Run rouge `ya-extension` 49029845292** (`fc075a275`) : e2e factice 47 sur 49. Les deux cas de C1 sont rouges sur leur assertion : « 5 « .turn ol.ya-steps > li.ya-step » à l'écran » et « 4 « .ya-step .ya-step-title » à l'écran ». e2e vrai binaire 22 sur 22.
- **Scénarios de l'agent factice** `métro` et `métro fini`, le tour des maquettes :
  - `read()` à sortie numérotée de 30 à 60 ;
  - un texte de l'agent ;
  - `pytest` sorti en 1 en 2,1 s ;
  - une modification +2 −1 ;
  - puis une commande en cours, ou `pytest -q` réussi en 31,8 s et la réponse.
- **Code** :
  - `src/ya/steps.ts` (modèle pur, `test/unit/steps.test.ts`) et `webview/ya-steps.tsx` (la ligne) ;
  - `ViewContext` (`webview/ya-state.tsx`) : `TurnView` rend la ligne en Simple et l'ancien rendu en Details ;
  - durée d'une cellule mesurée par l'hôte en direct seulement (`started`, `ms` de l'appel, `src/chat.ts`) ;
  - CSS dans `ya-screen.css`.
- **« See changes » n'apparaît qu'une fois l'avant de la cellule retrouvé**, comme le diff de la carte (`opensDiff`, `webview/ya-cells.tsx`). Le test e2e l'attend avant de lire les détails.
  - « Undo » fait passe à « Undone ».
  - « Show output » ouvre la sortie sous l'étape (chaque `bash()` puis l'impression de la cellule), puis devient « Hide output ».
- **Anciens tests e2e en Details jusqu'à C3** (helper `inDetails`) : ils cliquaient sur « Worked », les cartes ou « Revert », qui n'existent plus en Simple.
  - Factice : diffs (PR 3, étape 4) ; cartes (PR 3, étape 2) ; boîte de permission (PR 3, étape 3) ; en-têtes de la PR A.
  - Vrai binaire : cellule avec `bash()` ; `edit()` et Revert ; suppression après un emoji.
- **Run `ya-extension` 49030552360** (`602ca02c0`) : e2e factice 45 sur 49, vrai binaire 22 sur 22, unitaires 111 sur 111. Les deux cas de C1 passent.
  - Échec réel : « Arrêter » attendait « Awaiting permission », le texte de l'ancienne carte. En Simple, l'étape dit « Waiting for you » ; le test l'attend désormais.
  - Les trois autres échecs en découlent : le tour de « Arrêter » est resté ouvert, avec sa demande d'accord (deux tests du réveil, puis la boîte de permission, qui lisait l'ancienne demande).

### 11.9 Contrôle de C1 par Yusuf (13/12) : retours et écarts à la maquette

- **CI de `3cf57ce6b`** : shards 1/8 et 4/8 en échec dans `ci.yml` 49031319542, puis verts à la relance demandée par Yusuf (tentative 2). Ces deux cas seront notés comme instables dans `docs/fork-changes.md` au premier commit de C2 (accord de Yusuf) :
  - `scripts/check_launch_env.py` : `[Errno 3] No such process` ;
  - `tui_two_back_to_back_submits_reach_the_daemon_in_order` (`interactive_daemon_e2e.rs:5160`).
- **Run rouge `ya-extension` 49095383202** (`ea12e3b23`) : 6 cas rouges sur leur assertion. Par exemple : « surtitre (11,5 px de la maquette) : 11.5px (maquette 11.5 px → 10.31 px) » et « dark : code en ligne à la couleur du texte ». La valeur 10,31 confirme `--vscode-font-size` à 13 px dans le VS Code des tests.

#### Point 1 : tailles de texte à l'échelle de VS Code (écart à la maquette validé par Yusuf)

- Unité `--ya-u: calc(var(--vscode-font-size, 13px) / 14.5)` (`ya-tokens.css:81`) : 14,5 px de la maquette valent `--vscode-font-size`. Une taille N de la maquette s'écrit `calc(var(--ya-u) * N)`. Facteur 13 / 14,5 ≈ 0,897 avec la police par défaut ; la colonne « Avec 13 px » est ce calcul.
- Les tailles relatives de `styles.css` et `ya-restore.css` (0,88 à 0,92 em) suivaient déjà la police de VS Code (`styles.css:22`) : inchangées.
- Inchangés : bordures, rayons, la ligne de 2 px, les points de la matrice (3 px, sous le pixel une fois réduits), les espacements hors étapes.

Tailles de police (55 lignes, dont le code en ligne du point 3) :

| Fichier:ligne | Règle | Maquette | Avec 13 px |
|---|---|---|---|
| `ya-screen.css:78` | `.topbar .wordmark` | 14,5 px | 13 px |
| `ya-screen.css:201` | `.ya-view button` | 12,5 px | 11,21 px |
| `ya-screen.css:230` | `.ya-state-eyebrow` | 11,5 px | 10,31 px |
| `ya-screen.css:261` | `.ya-state .ya-state-title` | 28 px | 25,1 px |
| `ya-screen.css:273` | `.ya-state .ya-state-detail` | 12,5 px | 11,21 px |
| `ya-screen.css:369` | `.composer-input, .composer-mirror` | 13,5 px | 12,1 px |
| `ya-screen.css:451` | `.composer-bar .chip` | 12 px | 10,76 px |
| `ya-screen.css:498` | `.ya-under` | 10,5 px | 9,41 px |
| `ya-screen.css:570` | `.ya-permission .ya-permission-title` | 16 px | 14,34 px |
| `ya-screen.css:578` | `.ya-permission .ya-permission-note` | 12,5 px | 11,21 px |
| `ya-screen.css:592` | `.ya-permission .ya-permission-code` | 12 px | 10,76 px |
| `ya-screen.css:606` | `.ya-permission-actions .button` | 13,5 px | 12,1 px |
| `ya-screen.css:614` | `.ya-permission .ya-permission-keys` | 11 px | 9,86 px |
| `ya-screen.css:631` | `kbd` | 10,5 px | 9,41 px |
| `ya-screen.css:652` | `.history-menu .history-group` | 11 px | 9,86 px |
| `ya-screen.css:676` | `.history-menu .history-keys` | 11 px | 9,86 px |
| `ya-screen.css:835` | `.ya-step-title` | 14,5 px | 13 px |
| `ya-screen.css:848` | `.ya-step-detail` | 12,5 px | 11,21 px |
| `ya-screen.css:882` | `.ya-step-link` | 12,5 px | 11,21 px |
| `ya-screen.css:906` | `.ya-step-output` | 11 px | 9,86 px |
| `ya-screen.css:914` | `.ya-step.is-text .md` | 13,5 px | 12,1 px |
| `ya-screen.css:944` | `.md :not(pre) > code` | 12 px | 10,76 px |
| `ya-kernel.css:153` | `.kernel-title` | 12,5 px | 11,21 px |
| `ya-kernel.css:171` | `.kernel-pill` | 12 px | 10,76 px |
| `ya-kernel.css:317` | `.kernel-cmd, .kernel-vname` | 11,5 px | 10,31 px |
| `ya-kernel.css:341` | `.kernel-port` | 11 px | 9,86 px |
| `ya-kernel.css:356` | `.kernel-time` | 11,5 px | 10,31 px |
| `ya-kernel.css:414` | `.kernel-vtype` | 11,5 px | 10,31 px |
| `ya-kernel.css:424` | `.kernel-vmeta` | 11 px | 9,86 px |
| `ya-kernel.css:454` | `.kernel-tail` | 11 px | 9,86 px |
| `ya-providers.css:54` | `.ya-settings .button` | 12,5 px | 11,21 px |
| `ya-providers.css:104` | `.ya-settings .intro h1` | 18 px | 16,14 px |
| `ya-providers.css:116` | `.ya-settings .step-title` | 13,5 px | 12,1 px |
| `ya-providers.css:124` | `.ya-settings .row-warning` | 11,5 px | 10,31 px |
| `ya-providers.css:165` | `.ya-settings .code` | 20 px | 17,93 px |
| `ya-providers.css:172` | `.ya-settings .error` | 11,5 px | 10,31 px |
| `ya-providers.css:181` | `.ya-settings .link` | 12 px | 10,76 px |
| `ya-settings.css:87` | `.ya-settings .section-label` | 12 px | 10,76 px |
| `ya-settings.css:94` | `.ya-settings .note` | 12 px | 10,76 px |
| `ya-settings.css:170` | `.ya-settings .row-meta` | 12 px | 10,76 px |
| `ya-settings.css:245` | `.ya-settings .input` | 12,5 px | 11,21 px |
| `ya-settings.css:264` | `.ya-settings .input::placeholder` | 12 px | 10,76 px |
| `ya-settings.css:304` | `.ya-settings .badge .logo.is-letter` | 11 px | 9,86 px |
| `ya-settings.css:338` | `.ya-settings .setting-help` | 12 px | 10,76 px |
| `ya-settings.css:437` | `.ya-settings .number-unit` | 12 px | 10,76 px |
| `ya-settings.css:455` | `.ya-settings .setting-value` | 12,5 px | 11,21 px |
| `ya-settings.css:530` | `.ya-settings .tab` | 12,5 px | 11,21 px |
| `ya-settings.css:558` | `.ya-settings .form-label` | 12 px | 10,76 px |
| `ya-settings.css:564` | `.ya-settings .form-help` | 11,5 px | 10,31 px |
| `ya-settings.css:571` | `.ya-settings .input.is-mono` | 12 px | 10,76 px |
| `ya-settings.css:587` | `.ya-settings .choice-option` | 12 px | 10,76 px |
| `ya-settings.css:621` | `.ya-settings .row-meta.is-mono` | 11 px | 9,86 px |
| `ya-settings.css:631` | `.ya-settings .skill-description` | 12 px | 10,76 px |
| `ya-settings.css:644` | `.ya-settings .location` | 11 px | 9,86 px |
| `ya-settings.css:681` | `.ya-settings .skill-body:hover .skill-open, .ya-settings .skill-body:focus-visible /* A path: a folder icon, .ya-settings then the path, .location` | 11 px | 9,86 px |

Tailles liées au texte des étapes (`ya-screen.css`) :

| Ligne | Ce qui | Maquette | Avec 13 px |
|---|---|---|---|
| `:708` | retrait de l'étape (`.ya-step`, padding gauche) | 34 px | 30,48 px |
| `:747-748` | symbole (`.ya-step-node`) | 18 px | 16,14 px |
| `:756-757` | icône du symbole (`.ya-step-node svg`, attribut `width=11` de `ya-steps.tsx:14`) | 11 px | 9,86 px |
| `:783-784` | carré en cours (`.is-running`) | 26 px | 23,31 px |
| `:781-782` | carré en cours, décalage haut et gauche (centré sur le symbole) | −2 px, −4 px | −1,59 px, −3,59 px |
| `:718` | haut du segment (`.ya-step-seg`) : sous le symbole | 20 px | 18,14 px |
| `:720` | gauche du segment : milieu du symbole moins 1 px | 8 px | 7,07 px |

Le test vérifie le centrage du segment sous le symbole à 0,5 px près, et non une valeur fixe.

#### Point 2 : surfaces en clair

- En clair (`body.vscode-light`, `body.vscode-high-contrast-light`), `--ya-surface: var(--vscode-input-background, #ffffff)` (`ya-tokens.css:106`). `--ya-glass` et la nouvelle `--ya-bubble` en dérivent.
- Ce qui prend cette surface :
  - la bulle (`ya-screen.css:335`) ;
  - la saisie (`.composer`) ;
  - la carte de permission ;
  - la pile du kernel (même `--ya-glass`).
- Ces éléments gardent leur bordure fine de 1 px.
- **Écart à la maquette** : son dégradé de verre clair (`#FFFFFF` vers `#FCFCFD`) devient un aplat, la couleur des champs de VS Code (blanc en Light Modern).
- Sombre inchangé : bulle sur `--ya-tint`, verre en dégradé.

#### Point 3 : code en ligne des réponses

- **Correction du 13/12 (§11.13)** : cette phrase est fausse. MixedDone montre du code en ligne dans la réponse (`MixedDone.dc.html:95`, `parse()` : mono de 12 px, fond `--soft`, bordure `--border`, rayon de 5 px, `padding: 1px 5px`) ; je l'avais manqué en cherchant. Le style retenu est le même, sauf le padding, passé à `0 4px` sur consigne de Yusuf (§11.11).
- ~~La maquette ne montre pas de code en ligne dans une réponse.~~ Le style reprend ses éléments les plus proches, selon la consigne de Yusuf (texte, fond --soft, petit rayon, mono) :
  - `.kbd` (`MixedDone.dc.html:61`) : rayon de 5 px, fond `--soft`, bordure `--border` ;
  - `.code` (`MixedDone.dc.html:63`) : JetBrains Mono de 12 px, couleur `--ink`.
- Règle `.md :not(pre) > code` (`ya-screen.css:937-945`) :
  - padding 1 px 5 px ;
  - bordure `--ya-line` ;
  - rayon de 5 px ;
  - texte `--ya-text` ;
  - fond `--ya-tint` ;
  - mono de 12 px de la maquette.
- La couleur venait de la feuille par défaut des webviews de VS Code (`--vscode-textPreformat-foreground`), qu'aucune règle du design ne remplaçait.

#### Point 4 : saisie haute, l'invite en bas (constat, sans code)

- **Cause** : l'invite « Ask yusAgent » n'est pas le `placeholder` de la zone de texte. C'est un composant `Placeholder` (`webview/Composer.tsx:943-953`), un `<span class="composer-placeholder">` placé après le `<textarea rows={3}>` (`Composer.tsx:453-472`).
- **Aucune règle CSS ne vise `.composer-placeholder`** : `grep -rn composer-placeholder webview/*.css` ne trouve rien.
  - La règle d'Unharnessed (sa `styles.css`) n'a pas été importée : 622b4293e importe le code « sans styles.css », et la feuille minimale vient de bdf7a2a05.
  - Le `<span>` passe donc dans le flux, sur une ligne sous la zone de texte.
- **La saisie empile ainsi** :
  - trois lignes vides (`rows={3}`) ;
  - puis l'invite.
- **Estimation d'après le CSS, avec 13 px** :
  - 3 × 1,5 × 12,1 + 4 ≈ 58,5 px pour la zone, plus une ligne de ≈ 18 px pour l'invite, soit ≈ 76,6 px ;
  - la maquette : `<textarea rows="2" placeholder="Ask yusAgent">` (`MixedDone.dc.html:107`), soit 2 × 1,5 × 13,5 + 4 = 44,5 px, ≈ 39,9 px à l'échelle.
- **Depuis quand** : le décalage existe depuis l'import. Avant la PR B, la zone de texte avait sa propre bordure (`styles.css:185-194`), et l'invite tombait visiblement sous cette boîte. La PR B (3d535361d) a retiré cette bordure et mis le fond transparent (`ya-screen.css:373-378`). L'ensemble se lit désormais comme une seule boîte haute, avec un vide au-dessus de l'invite.
- **En sombre aussi** : rien ne dépend du thème, le rendu est le même.
- **Correction proposée** (test rouge d'abord) :
  - poser l'invite sur la première ligne de la zone : `position: absolute`, même padding et même police que la zone, `pointer-events: none` ; elle garde son animation au focus ;
  - `rows={2}` comme la maquette.
- **Test** :
  - saisie vide : le haut de l'invite à 1 px près du haut de la zone de texte ;
  - hauteur de la zone égale à 2 lignes plus son padding ;
  - en sombre puis en clair.

#### Point 5 : titre d'une commande (constat et règle proposée, sans code)

- **Constat** :
  - Le titre vient de `cell.command`. Une fois les `bash()` connus, `cellOfRuns` (`src/ya/cells.ts:109-116`) choisit le premier run en échec, sinon le **premier** run, puis sa première ligne.
  - Avant les runs, `withCommand` (`src/cell.ts:112-116`) prend la première ligne de la commande.
  - `program()` (`src/ya/steps.ts`) garde le premier programme après les `cd`, `export`, `source` et les préfixes `sudo`, `env`, `time`, `VAR=`.
  - Pour `cat calc.py`, puis `sleep 8; python3 test_calc.py`, cela donne « Ran cat ».
- **Règle proposée** :
  1. Run retenu : le premier en échec s'il y en a un (l'étape dit « Ended with an error »), sinon le **dernier** run de la cellule.
  2. Dans sa commande, découpée sur `;`, `&&`, `||` et les retours à la ligne : le **dernier** segment qui n'est pas de la mise en place.
     - Mise en place : `cd`, `export`, `source`, `.`, `set`, `sleep`, `wait`, `true`, `:`, `echo`.
     - Si tous les segments en sont, le premier.
  3. Dans un pipe, le **premier** programme (`pytest | tail` donne pytest).
  4. Préfixes inchangés : `sudo`, `env`, `time`, `exec`, `nohup`, `VAR=` ; `python -m X` et `npx X` donnent X.
- **Exemple** : la cellule ci-dessus donne « Ran python3 ».
- **Variante à trancher** : un interpréteur suivi d'un fichier (`python3 test_calc.py`, `node x.js`, `bash run.sh`) donnerait le nom du fichier, soit « Ran test_calc.py ».
- **Portée** : la même règle sert aux en-têtes de la vue Details (`cellOfRuns`) et au titre avant les runs (`withCommand`, sur la commande entière et pas seulement sa première ligne).
- **Tests unitaires prévus** (rouges d'abord) :
  - le cas `cat` puis `sleep 8; python3 test_calc.py` ;
  - `cd x && pytest -q; echo done` donne pytest ;
  - `pytest | tail -5` donne pytest ;
  - un run en échec au milieu est retenu ;
  - `sleep 3` seul donne sleep.

### 11.10 Points 4 et 5 (accord de Yusuf du 13/12)

- **Run rouge `ya-extension` 49096619388** (`d9b48bfa9`) :
  - unitaires : 4 cas en échec sur 115 (les cas du point 5) ;
  - e2e factice : 50 sur 51 ; le cas du point 4 est rouge : « dark : invite en haut de la zone (699.0 contre 637.5) », soit l'invite 61,5 px sous le haut de la zone ;
  - vrai binaire : 22 sur 22.

#### Point 4 : saisie

- `.composer-placeholder` (`ya-screen.css`) :
  - en position absolue en haut de `.composer-field` ;
  - même padding (2 px 0), même taille et même hauteur de ligne que la zone (règle partagée avec `.composer-input` et `.composer-mirror`) ;
  - police héritée, comme la zone ;
  - `pointer-events: none`, ellipse si le panneau est étroit ;
  - couleur `--ya-faint` (le `--faint` de `input::placeholder` dans la maquette).
- `rows={2}` (`Composer.tsx`), comme la maquette. `.composer-input` passe en `display: block`, ce qui supprime l'espace de ligne de base sous la zone.
- **Écart à ma proposition** : j'avais écrit que l'invite « garde son animation au focus ». Aucune animation n'existe : la classe `is-streaming` et les délais par lettre (`Composer.tsx:943-953`) n'ont pas de règle CSS (même cause que l'invite, §11.9). Rien n'est ajouté ici.

#### Point 5 : titre d'une commande

- **`cellOfRuns`** (`src/ya/cells.ts`) : le premier run en erreur, sinon le **dernier**, avec sa commande entière (plus seulement sa première ligne).
- **`readCell`** (`src/cell.ts`), avant les runs : la dernière commande littérale de la cellule, entière.
  - Une recherche (`ls`, `rg`) n'est plus écartée, pour que le titre ne change pas quand les runs arrivent.
  - `SH_SEARCH`, devenu inutile, est retiré.
- **`program()`** (`src/ya/steps.ts`), la règle arrêtée :
  - le dernier segment hors mise en place ;
  - le premier programme d'un pipe ;
  - un interpréteur suivi d'un fichier donne le nom du fichier sans chemin ; suivi d'une option, l'interpréteur.
- **Précisions sur `deno` et `bun`** :
  - `deno run x.ts` et `bun run x.ts` donnent x.ts ;
  - `bun` ne donne un fichier que si l'argument en a l'air (un `.` ou un `/`), sans quoi `bun install` donnerait « Ran install » ; il garde alors « bun ».
- **Ancien test modifié** (`test/unit/cells.test.ts`, « les vraies données remplacent la supposition ») : il attendait la première ligne (`make all`). Il attend désormais la commande entière (`make all\nmake check`).
- **Vue Details** : l'en-tête d'une carte (`.call-target`, `white-space: nowrap`) montre la commande entière sur une ligne, coupée d'une ellipse.
- **Cas de Yusuf** : `cat calc.py`, puis `sleep 8; python3 test_calc.py`, donne « Ran test_calc.py » (test `stepTitle` de `test/unit/steps.test.ts`).

### 11.11 Contrôle du .vsix 49096990107 : pastilles de code qui se touchaient

- **Constat de Yusuf** : points 4 et 5 conformes, tailles et surfaces claires conformes. Défaut du point 3 : dans une réponse de plusieurs lignes, les pastilles de code en ligne d'une ligne touchent celles de la ligne suivante, en sombre et en clair (pastille ≈ 20 px pour une ligne ≈ 18 px).
- **Test rouge** :
  - la réponse du scénario `code en ligne` passe sur deux lignes, avec un saut de ligne forcé et du code en ligne sur chacune ;
  - le test vérifie `padding: 0 4px`, l'interligne de 1,6 × la taille du texte, et que le bas de la pastille de la ligne 1 ne dépasse pas le haut de celle de la ligne 2 ;
  - run `ya-extension` 49100198099 (`690de42e2`) : rouge sur « dark : padding 0 4px », e2e factice 50 sur 51.
- **Correction** (`ya-screen.css`) : `.md { line-height: 1.6 }`, et la pastille passe à `padding: 0 4px`, bordure et rayon gardés. Le texte entre deux étapes garde son interligne de 1,5 (`.ya-step.is-text .md`, plus précis).
- **Écart signalé** : la consigne dit 1,6, « comme dans la maquette ». Or les paragraphes de la réponse de MixedDone ont `line-height: 1.65` (`MixedDone.dc.html`, « Blank lines were kept… » et « I ran the whole suite again… »). La valeur appliquée est 1,6, celle de la consigne.

### 11.12 Variante A des étapes (changement de design validé par Yusuf le 13/12)

- **Référence** : `docs/design/etapes-variantes-dark.html` et `-light.html`, panneau du milieu (classes `.va`, `.r`, `.ic`, `.pulse`). Ces fichiers ne sont pas suivis ni commités.
- **Écart à MixedWorking**, voulu :
  - une ligne par étape au lieu de deux ;
  - une icône seule au lieu du rond plein ;
  - un filet de 1 px au lieu de la ligne de 2 px et des pointillés ;
  - un point qui pulse au lieu du carré à matrice ;
  - des liens courts à droite au lieu de « | See changes Undo » sous le titre.
- **Run rouge `ya-extension` 49102324859** (`ab5ad2880`) : unitaires 1 en échec, e2e factice 44 sur 51, vrai binaire 22 sur 22.
  - Rouges sur leur assertion : les deux cas de la variante A (« délai dépassé : 1 « .ya-step .ya-step-links See » à l'écran », « commande réussie : sa durée seule (Q-C2) ») ; l'interligne (« dark : interligne de 1,65 comme MixedDone (20.8px pour 13px) ») ; « Arrêter » (« waiting for you »).
  - Trois échecs en découlent : le tour de « Arrêter » reste ouvert avec sa demande d'accord (même enchaînement qu'au run 49030552360, §11.8).
- **Interligne des réponses** : 1,65, comme les paragraphes de la réponse de MixedDone (décision de Yusuf, §11.11), dans le CSS et dans le test.

Règles appliquées (`ya-screen.css`, `webview/ya-steps.tsx`, textes dans `src/ya/steps.ts`) :

| Élément | Référence (px de la maquette) | Ici |
|---|---|---|
| ligne (`.r`) | min-height 28, 13 px, interligne 1,35, écart 8 px | `.ya-step-row` : `calc(var(--ya-u) * 28)`, `* 13`, 1,35, 8 px |
| icône (`.ic`) | 13 × 13, `--faint`, fond du panneau et ombre de 3 px qui coupent le filet | `.ya-step-icon` : `* 13`, `--ya-faint`, `--ya-bg` ; erreur `--ya-error`, attente `--ya-wait-text` |
| filet (`.va::before`) | 1 px, `--hair`, à 6 px, du milieu de la première ligne à celui de la dernière | `.ya-step-seg`, un par étape sauf la dernière : du milieu de son icône (`* 14`) au milieu de la suivante (hauteur de l'étape), centré sous l'icône (`* 6.5 - 0.5px`) |
| étape en cours (`.pulse`) | point de 7 px, couleur d'état, halo de 3 px à 18 % qui pulse jusqu'à 5 px à 6 % en 1,2 s | `.ya-step-pulse` : `* 7`, `--ya-st`, même halo |
| titre (`.t`) | `--ink2`, une ligne ; en cours `--ink` | `.ya-step-title` : `--ya-text-2` (nouveau jeton, `--ya-text` à 86 %), ellipse avant le détail ; en cours `--ya-text` |
| détail (`.d`) | `--faint`, 12 px ; erreur `--red`, poids 500 | `.ya-step-detail` : `--ya-faint`, `* 12` ; erreur `--ya-error-text`, 500 ; « +2 −1 » aux couleurs de C1 (`--ya-done-text`, `--ya-error-text`, 600) |
| liens (`.acts`, `.lk`) | à droite, écart 10 px, 12 px, `--faint` ; en cours couleur d'état | `.ya-step-links` (`margin-left: auto`, `white-space: nowrap`), `.ya-step-link` `* 12`, 500, `--ya-faint` ; en cours `--ya-st-text` |

- **Textes** (`detailText`, `stepLinks`) :
  - « lines 30 to 60 », « error · 2 s », « +2 −1 » (« +42 » pour un fichier créé), « 2 s » pour une commande réussie ;
  - durée seule pour l'étape en cours (« 0:14 », sans « so far »), « waiting for you » en attente d'accord ;
  - liens : « See », « Undo » puis « Undone », « Output » puis « Hide ».
- **Choix de ma part**, la consigne et la référence n'en disaient rien :
  - « declined », « not run » et « stopped » passent en minuscules comme les autres détails. Le test « Arrêter » attend « not run ».
  - « waiting for you » prend la couleur d'attente, comme l'icône.
  - Un texte de l'agent entre deux étapes est aligné sur les titres (retrait de l'icône plus 8 px, 5 px au-dessus et au-dessous). Le filet passe à sa gauche.
  - La sortie ouverte par « Output » s'affiche sous la ligne, alignée sur le titre.
  - Les liens sont séparés par une espace dans le texte (« See Undo »), en plus de l'écart de mise en page, pour la même raison que les en-têtes de la PR A.
- **Inchangé** : les textes de l'agent entre deux étapes, la règle des titres, les données (pas d'« Output » pour l'étape en cours tant que le bridge n'envoie pas la sortie partielle, ticket 49), la vue Details (C3), Undo absent pendant le tour.
- **Tailles du point 1 (§11.9) remplacées** : symbole de 18 px, carré de 26 px, icône de 11 px, retrait de 34 px et segment de 2 px n'existent plus. Les tailles de texte des étapes passent de 14,5 et 12,5 px à 13 et 12 px de la maquette (11,66 et 10,76 px avec 13 px).

## 12. PR C2 : tour fini en Simple (constat et plan, 13/12, sans code)

C1 est mergée (PR #104, merge `d7375f193`). C2 suit le style de la variante A (§11.12), pas les formes de MixedDone : pas de pastille pleine ni de carte en verre. Elle reprend seulement ce que MixedDone met en place.

### 12.1 Ce que montre MixedDone, et ce que la variante A en garde

- **Après le message, trois blocs** (`MixedDone.dc.html:89-102`) :
  1. une pastille « See the 5 steps › » de 32 px (fond `--soft`, bordure `--border`), avec un point de 8 px par étape relié par des traits de 7 px × 2 px en `--line`. Points : encre pour une étape finie, anneau `--red-ring` pour une erreur, le dernier à la couleur d'état avec une lueur (Q-C4) ;
  2. la réponse ;
  3. une carte en verre par fichier modifié : icône de fichier de 15 px, « parser.py » de 13,5 px (500), « +2 −1 lines » de 12 px, liens « See » et « Undo ».
- **Ce que la variante A garde** : l'ordre (repli, réponse, fichiers), les textes courts (« See », « Undo »), le point final à la couleur d'état du tour.
- **Ce qu'elle change** : pas de fond plein ni de bordure de pastille, pas de verre. Des lignes de 28 px de la maquette, une icône seule en `--faint`, un filet `--hair`, des liens courts à droite en `--faint`.

### 12.2 Ce qui existe déjà, élément par élément

| Élément | Donnée ou code existant | État |
|---|---|---|
| Étapes d'un tour fini | `turnSteps` (`src/ya/steps.ts`) ; `SimpleWork` les affiche toujours dépliées, puis la réponse (`webview/Chat.tsx:654-665`) | Existe. Le repli manque. |
| État de chaque étape (pour les points) | `stepState` : `done`, `error`, `declined`, `unrun`, `stopped` (`src/ya/steps.ts`) | Existe. |
| Couleur d'état du tour (dernier point, Q-C4) | `turnState` : `done`, `error`, `idle` (Stopped), `work`, `wait` (`src/ya/turn-state.ts:79-97`) ; l'écran ne pose `--ya-st` que pour le dernier tour (PR B, `.screen[data-tone]`) | Existe. Pour un tour plus ancien, la couleur viendra de son propre état (`--ya-done`, `--ya-error`…), pas de `--ya-st`. |
| Fichiers modifiés par le tour | `tool.edits` (`FileEdit` : `path`, `shown`, `created`, `added`, `removed`, `revert`), par cellule, en direct et au rejeu (`src/protocol.ts:265-276`) | Existe par cellule. La somme par fichier sur le tour reste à écrire (calcul pur). |
| See du fichier sur tout le tour | `restoreDiff(id, path)` : le fichier avant le message (`_yus/session/restore_preview` avec `path`) contre son état actuel (`src/chat.ts:1069-1088`) | Existe. Demande `turn.rewindTo`. |
| Fichier avant le message (pour Undo) | même appel : `{ before, binary }` ; `before: null` si le fichier n'existait pas (`crates/pa-daemon/src/acp/ya_turns/checkpoints/restore.rs:104-134`) | Existe. |
| Instantané `fin` | **Un seul par session** : `refs/ya/<session>/fin`, déplacé à chaque fin de tour (`checkpoints.rs:266-276`). Il n'y a pas d'instantané de fin pour chaque tour. | Existe pour le dernier tour seulement. |
| « Changé hors de l'agent depuis la fin du dernier tour » | l'aperçu sans `path` rend `modifiedOutside` : `diff-tree` de `fin` à maintenant (`restore.rs:41-57`, `:93-99`) | Existe. |
| Écriture d'un fichier, mise à la corbeille | `DiffFiles.write`, `remove` (`useTrash: true`, `src/ya/diff-files-vscode.ts:62`) ; garde « pas pendant un tour » et texte `[user-reverted] <chemin>` au message suivant (`src/ya/reverts.ts:93-120`, `src/chat.ts:585-590`) | Existe pour « Rejeter ». À réutiliser. |
| Point de retour d'un tour | `turn.rewindTo`, posé par le `turnStart` d'un message de cette session (`src/chat.ts:810`, `:867`) ; absent au rejeu et retiré quand l'agent redémarre (`src/chat.ts:188-192`) | Existe pour les tours vus en direct seulement. |
| Instantanés coupés | aperçu `available: false` avec la raison (pas de git, plafonds) (`restore.rs:62-64`) | Existe. |

Rien de C2 ne demande de toucher au pont, au daemon ou au prompt : tout passe par les appels existants.

### 12.3 Propositions (sans code)

1. **Repli du tour fini (« See the N steps »)**
   - Le tour fini replie sa ligne en une seule rangée du même gabarit qu'une étape (28 px de la maquette) :
     - une chaîne de points de 5 px reliés par un filet horizontal de 1 px en `--ya-hair`, rappel du filet vertical ;
     - points : `--ya-faint` pour une étape finie, `--ya-error` pour une erreur, `--ya-faint` creux pour une étape refusée ou jamais lancée ; le dernier, de 7 px, à la couleur d'état du tour, sans pulsation (Q-C4) ;
     - puis « See the 5 steps » en `--ya-text-2` et une flèche ›.
   - Un clic déplie la ligne de C1 sous la rangée ; le texte devient « Hide the 5 steps », flèche vers le bas.
   - N compte les étapes de cellule, sans les textes de l'agent.
   - **Au-delà de 12 points**, je propose de garder les 11 premiers et le dernier, avec « … » entre eux (Q-C2-2).
   - Pendant le tour, rien ne change (ligne de C1 dépliée). Le repli se fait à la fin du tour, quel qu'il soit (Done, Failed, Stopped).
   - **État du repli** : gardé par tour dans le webview (pas dans l'hôte), replié par défaut, y compris au rejeu.
2. **Réponse** : inchangée ; elle suit le repli (interligne de 1,65).
3. **Fichiers modifiés, une rangée par fichier, sous la réponse**
   - Gabarit d'une étape :
     - icône de fichier de 13 px en `--ya-faint` ;
     - nom du fichier en `--ya-text-2` (le chemin en infobulle), coupé d'une ellipse ;
     - détail « +2 −1 » (« +42 » pour un fichier créé) ;
     - liens à droite : « See », « Undo », puis « Undone ».
   - Les rangées sont séparées de la réponse par un filet `--ya-hair` au-dessus du groupe. Pas de verre ni de carte.
   - **+/−** : somme des `added` et `removed` des cellules du tour pour ce chemin. Elle peut compter deux fois une ligne modifiée par deux cellules. Le vrai diff net demanderait une lecture par fichier à chaque affichage (Q-C2-3).
   - **Fichier créé** : il est créé si sa première modification du tour l'a créé.
   - **See** :
     - avec un point de retour (`rewindTo`) et des instantanés actifs : `restoreDiff`, le fichier avant le message contre maintenant ;
     - sinon (tour rejoué, agent redémarré, instantanés coupés) : les diffs de cellule existants (`yaOpenDiff`), pour les cellules du tour dont l'avant est connu ;
     - sinon, pas de « See ».
4. **Undo par fichier depuis l'instantané d'avant le message** (règles de Yusuf, §11.7)
   - **Conditions d'affichage** : le tour est fini et aucun tour ne tourne (Q-C3), il a un `rewindTo`, l'aperçu dit `available: true`, et le fichier est identique à la fin de ce tour.
   - **« Identique à la fin de ce tour »** : le seul `fin` est celui du dernier tour (12.2).
     - **Dernier tour** : le chemin n'est pas dans `modifiedOutside` de l'aperçu (sans `path`) de ce tour.
     - **Tour plus ancien** : pas d'instantané de fin à lui. Je propose de comparer le fichier actuel à son état au début du message suivant (`restore_preview { to: rewindTo du tour suivant, path }`). Si les deux sont égaux, le fichier n'a pas changé depuis.
       - Limite : une modification à la main faite entre la fin du tour et le message suivant compterait comme « fin du tour », et Undo l'effacerait aussi.
       - Sans `rewindTo` au tour suivant : pas d'Undo.
     - **Option plus simple** : Undo sur les fichiers du dernier tour seulement (Q-C2-1).
   - **Vérification** :
     - elle se fait à la fin de chaque tour, pour les rangées affichées ;
     - elle est refaite au clic : si le fichier a changé entre-temps, rien n'est écrit, et une ligne le dit, comme « Rejeter » (« the file changed since this turn »).
   - **Écriture** :
     - l'extension relit `before` (`restore_preview` avec `path`), puis écrit le fichier, ou le met à la corbeille si `before` est `null` (fichier créé pendant le tour) ;
     - un fichier binaire ou trop gros (`binary: true`) n'a pas d'Undo.
   - **Ensuite** :
     - la rangée affiche « Undone » ;
     - `[user-reverted] <chemin>` part en fin du message suivant (mécanisme existant, contenu de conversation, pas le préfixe) ;
     - les « Undo » de cellule de ce fichier, dans la ligne dépliée, seront refusés au clic (fichier changé depuis la cellule), comme aujourd'hui.
   - **Effet de bord** : après un Undo, le fichier diffère de `fin`. Une restauration du ticket 43 le listera donc « changé hors de l'agent », jusqu'à l'instantané de fin du tour suivant. C'est exact (c'est une modification de l'utilisateur) ; la boîte de confirmation existante s'applique.
   - **Instantanés coupés, tour rejoué ou agent redémarré** : pas d'Undo sur la rangée (règle de Yusuf). Le « Undo » de cellule (« Rejeter ») reste dans la ligne dépliée, avec ses propres gardes.
5. **Cellule qui modifie un fichier puis relance une commande** (constat de Yusuf au contrôle de C1)
   - **Constat** : une cellule qui fait `edit()` puis `bash()` devient une cellule « edit ». `cellOfEdits` passe après `cellOfRuns` et remplace la carte (`src/chat.ts:998-1004`, `src/ya/cells.ts:86-97`). L'étape s'appelle donc « Changed … », et la relance n'apparaît pas en Simple. Si la relance échoue, l'étape passe en erreur (`stepState`), sans dire quelle commande a échoué.
   - **Proposition** : une telle cellule donne deux étapes, « Changed parser.py » puis « Ran pytest ».
     - L'ordre suit le code de la cellule (position du premier `edit(` et du premier `bash(`).
     - L'état de chaque étape vient de sa part : les modifications pour la première, les runs pour la seconde (erreur, durée, « Output »).
     - Une exception de la cellule va à la dernière étape.
     - Les deux étapes gardent la même cellule pour Details (C3) et pour « Undo » (Rejeter).
     - N de « See the N steps » et du bloc d'état (« 5 steps · … », `stepsLine`, `src/ya/turn-state.ts:67-75`) compte alors les étapes et non plus les cellules, pour rester d'accord avec la ligne.
   - **Alternative** : une seule étape « Changed parser.py », avec le détail « +2 −1 · ran pytest 2 s » (Q-C2-4).

### 12.4 Tests prévus (rouges avant le code)

- **Unitaires** (`src/ya/steps.ts` et un nouveau modèle pur des fichiers du tour) :
  - somme par fichier, avec un fichier créé, un fichier modifié par deux cellules et un chemin relatif ;
  - points du repli : états, dernier point à la couleur du tour, plafond de 12 ;
  - découpage d'une cellule `edit()` + `bash()` en deux étapes, dans l'ordre du code ; erreur de la relance sur la seconde.
- **e2e** (agent factice, sombre puis clair) :
  - `métro fini` :
    - rangée repliée « See the 4 steps » avec 4 points, le dernier à `--ya-done` ;
    - clic : ligne dépliée, « Hide the 4 steps » ;
    - réponse ;
    - rangée « parser.py · +2 −1 · See Undo ».
  - **See** : l'hôte demande `_yus/session/restore_preview` avec `path: src/parser.py`, et le diff s'ouvre.
  - **Undo** : le fichier reprend `restoreBefore`, la rangée affiche « Undone », et le message suivant porte `[user-reverted] src/parser.py`.
  - **Fichier changé depuis** (rouge exigé par Yusuf) :
    - `modifiedOutside` contient `src/parser.py` : pas d'Undo sur la rangée ;
    - même cas au clic, fichier modifié après l'affichage : rien n'est écrit, une ligne le dit.
  - **Fichier créé** : Undo le met à la corbeille.
  - **Instantanés coupés** (`available: false`) : pas d'Undo ; « See » par les diffs de cellule.
  - **Tour plus ancien** (si Q-C2-1 = comparer au message suivant) : Undo absent quand le tour suivant a changé le fichier.
  - **Stopped et Failed** : dernier point aux couleurs de ces états.
  - **Cellule `edit()` puis `bash()`** : deux étapes, « Changed parser.py » et « Ran pytest ».

### 12.5 Ce que C2 ne touche pas

Vue Details (C3), règle des titres, données du pont, prompt et préfixe : aucun impact attendu, puisque tout se fait dans l'extension.

### 12.6 Questions

- **Q-C2-1, Undo d'un tour plus ancien** : comparer le fichier à son état au début du message suivant (avec la limite de 12.3, point 4), ou Undo sur le dernier tour seulement ?
- **Q-C2-2, repli** : le gabarit proposé (chaîne de points de 5 px sur un filet, « See the N steps › », sans fond), et le plafond de 12 points, conviennent-ils ?
- **Q-C2-3, +/− d'une rangée de fichier** : somme des cellules du tour (simple, peut compter deux fois), ou diff net avant le message contre maintenant (exact, une lecture par fichier) ?
- **Q-C2-4, cellule qui modifie puis relance** : deux étapes (proposé), ou une étape au détail allongé ?
- **Q-C2-5, rangées de fichier** : sous la réponse, séparées par un filet, sans carte (proposé), ou dans un cadre bordé fin, sans verre ?

### 12.7 Réponses de Yusuf (13/12)

- **Q-C2-1** : Undo sur le dernier tour seulement. Le fichier doit être identique à `fin` et absent de `modifiedOutside`, vérifié au chargement et au clic. Pas d'Undo sur les tours plus anciens : leurs rangées gardent « See ».
- **Q-C2-2** : gabarit accepté ; « … » au-delà de 12 points.
- **Q-C2-3** : vrai diff, borné au tour : avant du message contre fin du tour. Pour le dernier tour, la fin est `fin` ; pour un tour plus ancien, c'est le début du message suivant. Pas de somme des cellules, pas de comparaison avec l'état actuel.
- **Q-C2-4** : deux étapes, « Changed … » puis « Ran … », dans l'ordre du code.
- **Q-C2-5** : rangées sans cadre, séparées par un filet.

### 12.8 Tests rouges

- Commit `ecd2bd41f`, run `ya-extension` [49108154221](https://github.com/YusufByn/yusagent/actions/runs/49108154221) : e2e 49/55, vrai binaire 22/22.
- **Les 6 échecs sont attendus** :
  - les 4 tests de C2 (repli et rangée de fichier, Undo sous condition, fichier créé et instantanés coupés, cellule qui modifie puis relance) ;
  - les deux tests de C1 qui ouvrent maintenant le repli avant de lire la ligne (`métro fini`, « Arrêter »).
- **Unitaires** : 6 rouges sur 121 (découpage, `foldDots`, `turnFilePaths`, `fileCounts`, `fileRows`, `stepsLine`).
- **Sonde** : nouvelle option `within`. Elle limite `userClick` aux boutons sous un sélecteur, pour distinguer l'« Undo » d'une étape de celui d'une rangée de fichier (`webview/ya-probe.ts`, `src/protocol.ts`).

### 12.9 Ce qui est codé

- **Découpage d'une cellule `edit()` + `bash()`** : `cellParts` (`src/ya/steps.ts`).
  - Il ne concerne qu'une cellule finie, non refusée, qui a des `edits` et des `runs`. Sinon, la cellule reste une seule étape.
  - L'ordre est celui du premier `edit(` et du premier `bash(` dans le code.
  - La part « run » est titrée comme une cellule de commande : premier run en erreur, sinon le dernier.
  - Une exception de la cellule va à la dernière part.
  - Les deux parts gardent l'id de la cellule. La clé React ajoute `part`.
  - `stepsLine` compte les parts (`src/ya/turn-state.ts`).
- **Repli** : `foldDots` (`src/ya/steps.ts`), `StepFold` (`webview/ya-steps.tsx`) et `SimpleWork` (`webview/Chat.tsx`).
  - Le tour fini est replié par défaut ; l'état reste local au webview.
  - Points :
    - `is-done` en `--ya-faint` ;
    - `is-error` en `--ya-error` ;
    - `is-hollow` (refusée, non lancée, arrêtée) ;
    - `is-last` de 7 px, en `--ya-done`, en `--ya-error` (Failed) ou en `--ya-line-strong` (Stopped).
- **Fichiers du tour**, en trois parties :
  - modèle pur `src/ya/turn-files.ts` :
    - chemins dans l'ordre, sans les cellules refusées ni les chemins hors du dossier ;
    - `fileCounts` : plus longue suite commune de lignes, avec un repli approché au-delà de 4 000 000 cases ;
  - hôte (`src/chat.ts`) :
    - `yaTurnFiles` à la fin d'un tour vu en direct ;
    - `yaEndCounts` quand le message suivant reçoit son point de retour ;
    - `yaUndoFile` (message webview `yaUndoFile`) ;
    - `yaUndoOnLastOnly` au départ de chaque tour ;
  - rangées : `webview/ya-files.tsx` et la CSS dans `webview/ya-screen.css`.
- **Undo d'une rangée** :
  - il écrit `before`, ou met le fichier à la corbeille si `before` est `null` (`DiffFiles.write` ou `remove`) ;
  - `[user-reverted] <chemin>` part avec le message suivant (`Reverts.note`, `src/ya/reverts.ts`) ;
  - refus au clic (tour en cours, tour plus ancien, instantanés coupés, fichier dans `modifiedOutside`, fichier binaire) : rien n'est écrit, la ligne « Not undone: <chemin> changed since this turn. » s'affiche, et l'Undo quitte la rangée.
- **See d'une rangée** :
  - avec les données de l'hôte, `restoreDiff` : avant le message contre maintenant, l'appel existant du ticket 43 ;
  - sinon, les diffs des cellules dont l'avant est connu (`yaOpenDiff`) ;
  - sinon, pas de See.

### 12.10 Écarts et limites

- **Tour rejoué, ou agent redémarré** (pas de `rewindTo`) : la rangée n'affiche ni chiffres ni Undo. Elle garde « See » par les diffs de cellule s'ils existent. Les chiffres demandent l'instantané d'avant le message, qui n'est connu que des tours vus en direct.
- **Dernier tour dont le fichier a changé depuis la fin du tour** (`modifiedOutside`) : pas de chiffres, ni d'Undo. `fin` n'est pas lisible par chemin, et le fichier actuel n'est plus la fin du tour. Les chiffres arrivent au message suivant, avec le début de ce message comme fin du tour (Q-C2-3).
- **Modification à la main entre deux messages** : elle compte dans le tour d'avant. Cela ne touche que l'affichage des chiffres de ce tour, jamais l'Undo (Q-C2-3).
- **See** montre l'avant du message contre maintenant, l'appel existant du ticket 43, et non contre la fin du tour : l'API ne rend pas `fin` par chemin. Les chiffres, eux, sont bornés au tour.
- **Repli** : pas de pastille ni de lueur au dernier point (variante A, §12.1).

### 12.11 Premier run du code et corrections

- Commit `ebc4bf569`, run [49108733570](https://github.com/YusufByn/yusagent/actions/runs/49108733570) : e2e 53/55, vrai binaire 22/22.
- **Échec 1, attendu, test de PR B (« Done »)** : la cellule du scénario `carte` lance `bash()` puis modifie deux fichiers. Elle compte maintenant pour deux étapes (Q-C2-4). L'attendu passe de « 1 step · 2 files changed » à « 2 steps · 2 files changed ».
- **Échec 2, vrai défaut : rangée « +0 −0 » au lieu de « +2 −1 »**.
  - Cause : la fin du tour était lue par `readCurrent`, qui préfère l'éditeur ouvert. Le document laissé ouvert par le « Rejeter » du test précédent n'avait pas encore rechargé le fichier réécrit par l'agent.
  - Correction : la fin du tour est lue sur disque (`readDisk`), comme `fin`.
- **Ajout au refus de l'Undo d'une rangée** : il est refusé aussi si le fichier a des modifications non enregistrées dans l'éditeur. `modifiedOutside` compare `fin` au disque, et l'écriture les aurait écrasées.

### 12.12 Contrôle de Yusuf (.vsix 49109186358) : quatre retours

Conformes : repli, rangées de fichier, Undo et Undone, `[user-reverted]`, refus d'Undo (fichier enregistré et non enregistré), tour arrêté en gris, deux étapes pour `edit()` puis `bash()`.

Tests rouges : commit `b256572e5`, run [49116343098](https://github.com/YusufByn/yusagent/actions/runs/49116343098) : 5 unitaires et 3 e2e rouges (e2e 54/57), un par retour, plus « Arrêter » qui clique « See 1 step ». Chaque retour a son test unitaire et son test e2e, avec trois nouveaux scénarios dans l'agent factice : `réécrit à l'identique`, `ajoute des lignes`, `commande arrêtée`.

1. **Fichier sans changement net** : une cellule qui réécrit un fichier à l'identique donnait « calc.py +0 −0 » avec See et Undo, et comptait dans « 1 file changed ».
   - Correction : `noChange` (`src/ya/turn-files.ts`) repère un fichier qui existait avant, sans ligne ajoutée ni retirée.
   - Il est écarté à deux niveaux :
     - modification à l'identique (`FileEdit` à 0/0) ;
     - diff du tour vide (`Turn.files` de l'hôte à 0/0).
   - Ce fichier n'a pas de rangée (`turnFilePaths`, `fileRows`) et ne compte pas (`changedFiles`, `src/ya/turn-state.ts`).
   - Un fichier créé vide reste un changement.
2. **Commande arrêtée par Stop** : « Ran sleep · error · 4 s » s'affichait en rouge.
   - Correction : au Stop, l'hôte note les cellules qui tournent. À la fin du tour arrêté, celle qui a fini en erreur (statut `failed` ou run au code non nul) reçoit `stopped: true`. L'étape affiche alors « stopped » en couleur neutre, icône comprise, avec un point creux dans le repli.
   - Une vraie erreur, finie avant le Stop, reste rouge.
   - Code : `src/chat.ts`, `cancel` et `yaMarkStopped` ; `stepState` dans `src/ya/steps.ts`.
   - Pour une cellule qui modifie puis relance, seule la part commande est arrêtée.
   - **Limites** :
     - vu en direct seulement : au rejeu, la commande tuée reste « error », car le pont ne dit pas qu'elle a été tuée par l'arrêt ;
     - une mise à jour de la cellule arrivée après la fin du tour n'est pas marquée.
3. **Jamais un côté à zéro** : « +2 », « −3 », « +2 −1 », dans les étapes comme dans les rangées. Code : `lineParts`, `linesText` et le composant `LineCounts`.
4. **Singulier** : « See 1 step » et « Hide 1 step ». Le pluriel garde « See the N steps » (`foldText`).

## 13. PR C3 : retours du contrôle de C2, puis vue Details (constat et plan, 13/12)

PR #105 (C2) mergée sur l'ordre de Yusuf, après les 17 checks requis verts sur `78fe79008`. Merge `3fc719540`.

### 13.1 Retours du contrôle de C2 (points 2 à 4, tests rouges puis code)

- **2. Un seul Undo par changement** : une fois le tour fini, les étapes dépliées ne gardent que « See ». L'Undo reste sur les rangées de fichier.
  - Code : `stepDetail` ne pose plus `undo` ; le lien « Undo » de l'étape est retiré (`src/ya/steps.ts`, `webview/ya-steps.tsx`).
  - « Undone » reste, pour un « Rejeter » fait ailleurs.
- **3. Étape d'édition à l'identique** : elle garde son titre (« Changed calc.py ») et affiche « no change », sans See ni Undo. La condition : toutes ses modifications sont à 0/0 et aucune ne crée de fichier (`detail.noChange`).
- **4. Durée sous la seconde** : « <1 s » (`shortTime`).
- **Tests rouges** : commit `693d1a1d3`, run [49119218735](https://github.com/YusufByn/yusagent/actions/runs/49119218735) : 4 unitaires et 3 e2e rouges (e2e 55/58), un ou plusieurs par retour. Unitaires dans `test/unit/steps.test.ts` ; e2e dans le test « ligne d'un tour fini » (C1), le test « réécrit à l'identique » et un nouveau test sur le scénario `outil`.

### 13.2 Point 1 : « Read a Python cell » au lieu de « Read calc.py » (constat, règle proposée, pas de code)

- **Ce qu'a fait le modèle**, d'après les sessions du contrôle (`~/.yusagent/sessions/01a26fb1-….jsonl`, 13/12 vers 15 h). Il a lu le fichier par `read()`, mais à travers une variable, sur la même ligne :
  - `p='calc.py'; print(read(p))` : titre « Read a Python cell », détail « lines 1 to 2 » ;
  - `p='calc.py'; s=read(p); print(repr(s))` : titre « Read a Python cell », sans détail.
- **Pourquoi** : `assignments` (`src/cell.ts`) ne lit qu'une affectation par ligne (`/^\s*(\w+)\s*=(?!=)\s*(.+?)\s*$/`).
  - Avec `;`, la valeur lue pour `p` est `'calc.py'; print(read(p))`, qui n'est pas un littéral. `p` reste donc inconnu, et `read(p)` ne nomme pas de fichier.
  - La plage, elle, vient de la sortie (`cat -n`, `readRange`), d'où « lines 1 to 2 » sans le fichier.
  - Avec `repr(s)`, la sortie tient sur une ligne : pas de plage.
- **Vérification** : `readCell` lancé sur les cellules réelles, par un script esbuild hors du dépôt :

  | Cellule | Résultat |
  |---|---|
  | `p='calc.py'; print(read(p))` | `{kind: read, files: []}`, « Read a Python cell » |
  | `p='calc.py'\nprint(read(p))` | `files: ["calc.py"]`, « Read calc.py » |
  | `p = 'calc.py'; print(open(p).read())` | `files: []` |

  Le défaut touche donc toute affectation suivie d'un `;` : `read`, `open`, `edit`, `Path`.
- **Les autres lectures du contrôle** sont déjà reconnues :
  - `open('calc.py').read()` donne « Read calc.py » ;
  - `Path('calc.py').read_text()`, et `p=Path('calc.py')` puis `p.read_text()` sur deux lignes, aussi ;
  - `bash('cat calc.py')` donne « Ran cat » (règle des commandes, Q3).
- **Règle proposée** : une affectation d'un littéral à un nom vaut pour la suite de la cellule, qu'elle soit seule sur sa ligne ou séparée des autres instructions par `;`.
  - On coupe chaque ligne sur les `;` hors chaînes. Les chaînes sont déjà masquées par `skeleton`, donc un `;` dans une chaîne ne coupe pas.
  - Le fichier lu par `read(p)` devient « Read calc.py ».
  - La plage reste celle de la sortie, quand elle existe.
- **Repli possible**, à ta décision (Q-C3-0b) : quand le fichier reste inconnu, « Read a file » plutôt que « Read a Python cell ».
- **Tests rouges prévus** : les deux cellules réelles ci-dessus, plus `open(p)` et `edit(p, …)` après `;`.

### 13.3 Vue Details aujourd'hui (constat)

- **Code** : la vue Details reste celle d'avant le ticket 48 (`webview/Chat.tsx:298-310`).
  - Le travail du tour est replié en « Worked for … · N cells » (`WorkRun`, `:696`).
  - Les cellules qui se suivent sont groupées en « Ran N Python cells » (`CallRun`).
  - Chaque cellule est une carte `ToolCall` : icône, verbe, cible (fichier ou commande), méta (diff, exception, `exit N`, images), puis un chevron.
  - Ouverte, la carte montre une feuille `CallSheet` : le code Python coloré, la sortie, les `bash()` lus (`BashRuns`) et les diffs (`FileEdits`) avec « Rejeter » (`webview/ya-cells.tsx`).
  - La réflexion s'affiche (`Thought`).
- **Maquettes** `MixedWorkingDetails` et `MixedDoneDetails` : le contenu à garder.
  - **Une étape par cellule, son code en mono de 12 px** (`.code`) : `read("src/parser.py", 30, 60)`, `$ pytest tests/test_parser.py -q`, `edit src/parser.py`, `print(summary)`.
  - **Sa durée à droite**, en mono de 10,5 px (`.tm`) : « 0.3s », « 31.8s » ; en cours, « 0:14 ».
  - **« exit 1 »** pour une commande en erreur (pastille `--red` sur un fond à 12 %).
  - **Sortie en erreur, ouverte pendant le tour** (`.blk`, mono de 11 px) : `F.......`, `FAILED …`, `AssertionError …`.
  - **Diff en ligne sous l'étape d'édition** pendant le tour (`.dl`, lignes − et + teintées), avec « +2 −1 », « diff » et « undo ».
  - **Commande en cours** : sa sortie en direct, ouverte.
  - **Ligne de bilan** entre deux filets, en mono de 10,5 px : « 5 cells · 1 edit · 38.2s · 61k↑ 1.2k↓ · cache 99% ».
  - **Tour fini** (`MixedDoneDetails`) :
    - la liste reste dépliée, sans repli ;
    - les blocs sont fermés, et l'erreur ne garde que « exit 1 » ;
    - après la réponse, une carte de fichier avec son diff en ligne.
- **Ce que la variante A change** : le même habillage qu'en Simple.
  - Lignes de 28 px de la maquette, icône de 13 px en `--ya-faint`, filet de 1 px, point qui pulse pour l'étape en cours.
  - Liens courts à droite.
  - Pas de nœud plein de 18 px, pas de trait de 2 px, pas de pastille ni de verre.

### 13.4 Plan (sans code)

1. **Le gabarit de la variante A, avec le code pour titre.**
   - Même ligne qu'en Simple : rangée de 28 px de la maquette, icône de 13 px, filet de 1 px, point de 7 px qui pulse.
   - Le titre est le code de l'étape, en mono de 12 px de la maquette, couleur `--ya-text-2`, coupé d'une ellipse.
   - Code pour le titre :
     - commande : `$ <commande>` (celle de l'étape : premier run en erreur, sinon le dernier) ;
     - édition : `edit <chemin>` ;
     - lecture et cellule Python : la première ligne utile du code, comme `read("src/parser.py", 30, 60)` ou `print(summary)`.
   - Une cellule qui modifie puis relance donne deux étapes, comme en Simple (Q-C2-4).
2. **Détail à droite du titre**, dans le style de la variante A (texte, sans pastille) :
   - durée en mono, en `--ya-faint` : « <1 s », « 2 s », « 0:14 » en cours ;
   - « exit 1 » en `--ya-error-text`, sans fond (la pastille de la maquette devient du texte, comme « error » en Simple) ;
   - « +2 −1 » pour une édition ;
   - « waiting for you », « declined », « not run », « stopped », comme en Simple.
3. **Liens à droite** :
   - « Code » : le code entier de la cellule, coloré, sous la ligne, avec l'ouverture dans un onglet existante (`OpenTab`) ;
   - « Output » ou « Hide » ;
   - « See » pour un diff ;
   - **pas d'Undo sur les étapes**, comme en Simple (retour 2). Le « Rejeter » de cellule ne serait plus atteignable, voir Q-C3-3.
4. **Blocs sous la ligne**, alignés sur le titre, avec le style existant de `.ya-step-output` (fond `--ya-well`, filet `--ya-line`, mono de 11 px) :
   - **pendant le tour** : la sortie d'une commande en erreur, le diff en ligne d'une édition (lignes − et + teintées) et la sortie en direct de la commande en cours sont ouverts ;
   - **tour fini** : tout est fermé ; « Output », « See » et « Code » rouvrent ;
   - l'état ouvert ou fermé reste local au webview.
5. **Pas de repli en Details** : la liste reste dépliée, tour fini compris (`MixedDoneDetails`). Le repli « See the N steps » est propre à Simple.
6. **Texte de l'agent entre deux étapes** : comme en Simple, sans icône.
7. **Réflexion** : je propose de l'afficher en Details, repliée en une ligne de la variante A (« Thought for 6 s », sans icône), sous la forme d'une étape-texte (Q-C3-2).
8. **Ligne de bilan**, après la liste, entre deux filets `--ya-hair`, en mono de 10,5 px de la maquette, en `--ya-faint`. Par exemple : « 5 cells · 1 edit · 38 s · cache 99% ».
   - Les cellules, les éditions et la durée du tour (`turn.ms`) sont connues.
   - **Jetons ↑↓ du tour** : aucune donnée par tour (`Usage`, `src/protocol.ts:462`, est cumulé sur la session, sans jetons d'entrée et de sortie). Il faudrait toucher au pont. Je propose de les omettre (Q-C3-1).
   - **Cache du tour** : différence de `cacheReused` et `cacheReusable` entre le début et la fin du tour, calculée par l'hôte.
9. **Après la réponse** : les rangées de fichier de C2, à l'identique. En Details, chaque rangée a en plus son diff en ligne :
   - le vrai diff du tour, calculé par l'hôte comme les chiffres (`fragmentLines(before, end)`) ;
   - ouvert par « See » (Q-C3-4).
10. **Code** : un module à part, `webview/ya-details.tsx`, avec un modèle pur dans `src/ya/steps.ts` (titre de code, détail).
    - `Chat.tsx`, fichier hérité d'upstream, ne change que d'un aiguillage.
    - `WorkRun`, `CallRun` et `ToolCall` ne servent plus en Details ; je propose de les laisser en place (Q-C3-5).

### 13.5 Tests prévus (rouges avant le code)

- **Unitaires** :
  - titre de code : commande, édition, `read(…)`, Python sur plusieurs lignes (première ligne utile), cellule découpée ;
  - détail : « exit 1 », durée, « 0:14 » ;
  - ligne de bilan, avec et sans cache connu.
- **e2e** (agent factice, sombre puis clair) :
  - `métro` en Details :
    - quatre lignes de 28 px, titres en mono (`print(read("src/parser.py", 30, 31))`, `$ pytest tests/test_parser.py -q`, `edit src/parser.py`, `$ pytest -q`) ;
    - « exit 1 » en `--ya-error-text` ;
    - sortie de l'erreur ouverte, diff en ligne ouvert, sortie en direct de la commande en cours ;
    - point qui pulse ;
  - `métro fini` en Details : liste dépliée, blocs fermés, « Output », « See » et « Code » qui rouvrent, ligne de bilan, rangée de fichier avec son diff ;
  - bascule Simple / Details sur le même tour : repli en Simple, liste en Details ;
  - aucune étape avec Undo en Details.

### 13.6 Ce que C3 ne touche pas

- Pont, daemon, prompt et préfixe : aucun impact attendu.
- Vue Simple : rien ne change, en dehors des retours 13.1.

### 13.7 Questions

- **Q-C3-0 (point 1)** : la règle de 13.2, affectation valable après un `;`, convient-elle ?
- **Q-C3-0b** : un repli « Read a file » quand le fichier reste inconnu ?
- **Q-C3-1** : jetons ↑↓ omis de la ligne de bilan (pas de donnée par tour sans toucher au pont), ou ticket à part pour le pont ?
- **Q-C3-2** : réflexion affichée en Details (repliée, « Thought for 6 s »), ou masquée comme en Simple ?
- **Q-C3-3** : sans Undo sur les étapes, le « Rejeter » de cellule ne sera plus atteignable une fois Details passée en variante A (il ne vit aujourd'hui que dans les cartes `ToolCall` de Details). Le retirer du code, ou le garder pour plus tard ?
- **Q-C3-4** : diff en ligne sous la rangée de fichier en Details (vrai diff du tour, ouvert par « See »), ou rangée identique à Simple, « See » ouvrant l'éditeur de diff ?
- **Q-C3-5** : laisser `WorkRun`, `CallRun` et `ToolCall` dans `Chat.tsx` (diff upstream plus petit), ou les retirer ?

### 13.8 Réponses de Yusuf, run rouge, code (13/12)

Réponses : la règle de 13.2 vaut aussi pour `open()` et `edit()` (Q-C3-0) ; « Read a file » (Q-C3-0b) ; bilan sans jetons ni cache, ce sera la PR D (`_meta.usage`), jamais un chiffre de session présenté comme celui du tour (Q-C3-1) ; réflexion repliée (Q-C3-2) ; « Rejeter » retiré, l'Undo par fichier gardé (Q-C3-3) ; rangées de fichier identiques à Simple (Q-C3-4) ; `WorkRun`, `CallRun`, `ToolCall` retirés (Q-C3-5, `Chat.tsx` vient d'Unharnessed).

**Run rouge** : run 49122264311, commit 8629cfe49 (tests seuls). Tests unitaires : 6 échecs sur 133, les six nouveaux (n° 57, 120 à 124 : `readCell` après `;`, « Read a file », `codeTitle`, `detailsText`, `turnSummary`, réflexion dans `turnSteps`). e2e (agent factice) : 17 échecs sur 61 (`gh run view 49122264311 --log-failed | grep -c "not ok - "`). Les tests de C1 et C2 en Simple y tombent en cascade : celui de C1 passe en Details puis échoue sans revenir en Simple.

**Code** :
- `src/cell.ts` : `assignments` coupe la cellule aux fins de ligne et aux `;` (un `;` dans une chaîne ne fait que rater l'affectation, sans faux titre).
- `src/ya/steps.ts` : « Read a file » ; `codeTitle`, `detailsText`, `turnSummary` ; `turnSteps(turn, { thoughts })` ; `StepDetail.exit`.
- `webview/ya-details.tsx` (nouveau) : `DetailsWork`, `DetailsStep`, `ThoughtStep`, le code coloré et son bouton d'onglet (repris de `Chat.tsx`). `Chat.tsx` ne change que son aiguillage.
- `webview/ya-steps.tsx` : `StepSymbol`, `Clock`, `outputText`, `Detail` (option `details`), `LinkRow` exportés pour Details.
- CSS (`ya-screen.css`) : titre mono 12, détail mono 10,5, blocs code, diff et sortie alignés sur le titre, réflexion, ligne de bilan entre filets, couleurs py-k, py-s et py-c dans `.ya-step-code`.

**Retiré (Q-C3-3, Q-C3-5)** :
- Hôte : `Reverts.revert`, le message `yaRevert`, son traitement (`chat.ts`) et son cas (`view.ts`) ; les états `refused` et `reverted` de `RevertStatus`. Gardés pour l'Undo par fichier et les diffs d'étape : `record`, `status`, `openDiff`, `expire`, `note`, `takeNotices` (`[user-reverted]`) et les vérifications de `yaUndoFile`.
- `src/ya/steps.ts` : `StepDetail.undone` et le lien « Undone ».
- `webview/ya-cells.tsx` supprimé : `Revert`, `RevertNote`, `opensDiff`, `FileEdits`, `BashRuns`, `exitMeta`, `SEP`, `YaBusyContext` (et son fournisseur dans `Status.tsx`, qui ne servait qu'à griser « Revert »).
- `webview/Chat.tsx` : `WorkRun`, `CallRun`, `ToolCall`, `CallSheet`, `Thought`, `pieces`, `Piece`, `first`, `answerAt`, `KINDS`, `YA_VERBS`, `Changed`, `changes`, `base`, `gist`, `Seconds`, `took`, `THOUGHT_MAX_PX`, `THOUGHT_FADE_PX`, `FOLD_BEAT_MS` ; `OpenTab`, `PY` et `highlight` sont déplacés dans `ya-details.tsx`.
- CSS (`styles.css`, `ya-screen.css`) : les règles `.call-*`, `.work-*`, `.ya-run-*`, `.ya-edit*`, `.ya-revert*` sans usage. `.call-meta` et `.call-code` restent, car la boîte de permission s'en sert.
- Tests : les aides e2e `workedToggles`, `workedCount`, `openNewWork` (`suite.ts`, `suite-real.ts`). Le test « Rejeter » de l'hôte devient un test de l'Undo de rangée (`agent.test.ts`). Les tests `Reverts` de `diffs.test.ts` portent sur le diff et sur `note`. `suite-real.ts` : Undo de la rangée pour `[user-reverted]`, et avant octet pour octet de l'emoji lu dans le diff ouvert par « See ».

**Écarts au plan 13.4** :
- En Details, le lien qui ouvre le diff en ligne s'appelle « Diff » ; « See » ouvre l'éditeur de diff comme en Simple (le plan prévoyait que « See » rouvre le diff en ligne).
- Une fois ouverts, les liens se lisent « Hide code », « Hide diff », « Hide output ».
- Pendant la réflexion, la ligne indique « Thinking 0:03 » ; après, « Thought for N s ».

**Limites** : le diff en ligne d'une cellule qui touche plusieurs fichiers les met bout à bout, séparés par « … », sans leur nom (la ligne de titre les nomme). Un diff deviné du code n'est montré qu'une fois la cellule finie.

**Premier run du code** (run 49123413193, commit 418d141a2) : deux échecs, tous deux venant des tests. « See » ouvre un onglet de diff par fichier de la cellule ; le test des diffs lisait le premier onglet venu (`neuf.txt`, créé, donc avec un avant vide) au lieu de celui de `a.txt`. Le test bash() sur le vrai binaire cherchait un saut de ligne dans un texte dont `look` normalise les espaces. Même commit : en Details, la réflexion d'un tour encore sans cellule, ou qui n'en a pas eu, s'affiche aussi (repliée), au lieu de manquer.

**Deuxième run** (run 49123996243, commit 0be7b7976) : vrai binaire vert ; un échec avec l'agent factice, qui révèle un défaut de l'extension. `showDiff` ouvre chaque diff en aperçu (`preview: true`, `extensions/vscode/src/ya/diff-files-vscode.ts:65-71`). Quand « See » ouvre les diffs des deux fichiers d'une étape, le second remplace le premier, et seul le dernier fichier reste ouvert. C'est déjà le cas en Simple depuis C1, pour une étape à plusieurs fichiers. Corriger toucherait l'ouverture de tous les diffs côté hôte, hors du plan de C3 : **point ouvert** (proposition : sans aperçu quand une étape a plusieurs fichiers, ou « See » propre à chaque fichier). Le test vérifie l'onglet qui reste, avec l'avant et l'après de son fichier.

## 14. Contrôle de C3 (13/12) : retours, constats, tests rouges

Conformes : Details pendant et après le tour, titres (point 1), repli en Simple, rangées de fichier, bilan. Six retours, à corriger dans la PR #106, un test rouge chacun.

### 14.1 Constats

- **Retour 1, compteur « Step 3 · 7:07 »** : le compteur du bloc Working part de `startedAt`, une table de la webview indexée par le seul numéro du tour (`extensions/vscode/webview/ya-state.tsx:14`). Elle est remplie à la première vue d'un numéro (`ya-state.tsx:27`). Or les numéros viennent d'un compteur propre à chaque conversation, qui repart de 1 (`extensions/vscode/src/chat.ts:124`, un `Chat` par conversation, `extensions/vscode/src/conversations.ts:43`). Le premier tour d'une nouvelle conversation reprend donc l'heure du tour de même numéro vu plus tôt dans une autre. Un rechargement de la webview fait, à l'inverse, repartir le compteur de zéro au milieu d'un tour. Le run rouge 49122264311 l'a montré en CI : `détail : Step 1 · 1:03`, après un `newChat`. Correction : l'hôte pose `started` sur le tour (même heure que `began`), et le bloc d'état en part.
- **Retour 2, ligatures** : JetBrains Mono active ses ligatures par défaut, et aucune règle ne les coupe.
- **Retour 3, Output en double** : `outputText` met bout à bout la sortie des `bash()` et ce que la cellule imprime (`extensions/vscode/webview/ya-steps.tsx:142-146`). Une cellule qui réimprime `r.stdout` puis `r.exit_code` montre donc la trace deux fois, puis « 1 ».
- **Retour 4, « +1 -1 »** : le texte est le même partout, `−` (U+2212, `extensions/vscode/src/ya/steps.ts:291`, `webview/ya-steps.tsx:173`). Mais dans la JetBrains Mono embarquée, le glyphe `minus` a exactement le dessin de `hyphen` (boîte 140–460 × 290–370 sur 1000, lue avec fontTools dans `media/fonts/jetbrains-mono-latin-wght.woff2`). Inter et Geist dessinent un moins plus large que leur tiret. Le détail de Details étant en mono, « −1 » s'y lit « -1 ». Correction : le compte de lignes de Details dans la police de Simple.
- **Retour 5, blocs ```** : `.md-code` vient d'Unharnessed (622b4293e) sans aucune règle CSS. L'en-tête (langue, copie) s'affiche donc en ligne au-dessus d'un `pre` nu.
- **Retour 6** : option 1. Plus d'onglet d'aperçu quand une étape touche plusieurs fichiers (`preview` dans le message `yaOpenDiff`, jusqu'à `showDiff`).

**Run rouge** : run 49128092001, commit ae208befc (tests seuls). Tests unitaires : 4 échecs sur 137 (les quatre nouveaux). e2e : 4 échecs sur 64, chacun avec le symptôme du retour : deux onglets de diff introuvables (aperçu remplacé), `détail : Step 1 · 1:03 (le tour vient de partir)`, `dark : fond --well`, `Simple : la sortie de la commande, une fois`. Le vrai binaire passe.

### 14.2 Code

- **Retour 1** : l'hôte pose `turn.started` à chaque `began.set` (`extensions/vscode/src/chat.ts`, quatre endroits), et `turnState` en part (`src/ya/turn-state.ts`). La table `startedAt` de la webview est retirée (`webview/ya-state.tsx`).
- **Retour 2** : `font-variant-ligatures: none` sur chaque règle en `--ya-mono` (12 règles dans `styles.css`, `ya-screen.css`, `ya-settings.css`), base `pre, code` comprise. Le code en ligne, les blocs, les titres et détails en code, les sorties et les diffs sont donc couverts.
- **Retour 3** : `stepOutput` et `cellPrint` (`src/ya/steps.ts`). Output d'une étape de commande : la sortie de ses `bash()` seule. Ce que la cellule imprime va sous le code, dans le bloc Code de Details, après un filet. Une cellule sans commande garde ce qu'elle imprime dans Output. Le lien Output n'apparaît que s'il y a une sortie à montrer.
- **Retour 4** : en Details, `.add` et `.del` du détail sont dans la police de Simple (`--ya-font`, Inter).
- **Retour 5** : CSS de `.md-code` (fond `--ya-well`, bordure de 1 px `--ya-line`, rayon de 10 px, mono de 12 px de la maquette ; copie en haut à droite, visible au survol et au focus clavier).
- **Retour 6** : `preview` dans `yaOpenDiff`, jusqu'à `vscode.diff` (`src/protocol.ts`, `src/view.ts`, `src/chat.ts`, `src/ya/reverts.ts`, `src/ya/diff-files*.ts`). « See » d'une étape à plusieurs fichiers ouvre chaque diff dans son onglet (`openDiffs`, `webview/ya-steps.tsx`).

**Écarts et choix à contrôler** :
- Une étape qui lance plusieurs `bash()` : Output précède chaque sortie de sa ligne « $ commande », pour les distinguer. Une seule commande : sa sortie seule.
- En Simple, il n'y a pas de bloc Code : ce que la cellule d'une étape de commande imprime n'y est plus montré.
- La langue des blocs ``` n'est plus affichée (aucune ligne au-dessus du code, comme demandé).
- La rangée de fichier suit la même règle que « See » d'une étape : quand son diff vient de plusieurs cellules, chacun s'ouvre dans son onglet (le second remplaçait aussi le premier).
- En Details, « +3 −1 » est en Inter, au milieu d'un détail en mono (« exit 1 · 2 s » reste en mono).

**Premier run des retours** (run 49128506540, commit 5fb4f2691) : 63 e2e sur 64 avec l'agent factice, et un échec sur le vrai binaire. Les deux échecs viennent des tests, pas de l'affichage. Le test bash() du vrai binaire attendait encore l'ancienne sortie mise bout à bout ; il vérifie maintenant `lu` dans Output et `LU 0` sous le code. Le test du bloc Code lisait `textContent`, qui colle les deux `pre` (`print(r.exit_code)Traceback`) ; il lit maintenant `innerText`.

**Contrôle du .vsix 49129496944 (13/12)** : compteur, ligatures, Output et Code d'une commande, signe moins, blocs de code des réponses, « See » sur plusieurs fichiers : conformes, en sombre et en clair. Relance du shard 8/8 (`rpc_fork_messages_and_fork_swap`, run 49129496914) : réussie à la tentative 2 (job 151134614122), notée dans la PR #106. L'instabilité sera ajoutée à `docs/fork-changes.md` au premier commit de doc après le merge.

## 15. Contrôle du .vsix 49129496944 : quatre retours

### 15.1 Constats

- **Retour 1, trace coupée sous le code** : les données sont entières. Le `toolResult` de la session (`~/.yusagent/sessions/01a2702d-….jsonl`, ligne 22) finit par `AttributeError: 'BashResult' object has no attribute 'stdout'`. Le pont le transmet entier (`crates/pa-daemon/src/acp/wire_events.rs:432-457`), et l'hôte ne coupe qu'au-delà de 20 000 caractères (`extensions/vscode/src/chat.ts:40`). La coupure est à l'affichage : le bloc Code est limité à 240 px de haut et défile depuis le haut (`webview/ya-screen.css`, `.ya-step-code`). La fin de la trace est donc sous le bord, et la barre de défilement de macOS n'apparaît qu'au survol. Output a la même limite.
- **Retour 2, repr du retour d'`edit()`** : la cellule `await edit('mul.py', …)` se termine sur la valeur d'`edit()`. Le REPL l'affiche donc en `repr` (`'Edited …/mul.py\n     1\tdef mul…'`), et cette valeur devient la sortie de la cellule. En Details, le lien Output apparaissait dès qu'il y avait une sortie, quel que soit le genre de la cellule. La TUI d'upstream masque déjà la confirmation d'`edit()` (`crates/pa-tui/src/tool_card/ipython_details.rs:161-173`).
- **Retour 3** : `diffLines` mettait les fichiers bout à bout, séparés par « … » (§13.8, limites).
- **Retour 4, mon exemple de contrôle** : `BashResult` a `exit_code`, `output` et `duration` (avec la propriété `running`), mais pas de `stdout` (`prime-agent-runtime/src/rlm/bash.py:326-336`, identique dans le kernel installé). Mon scénario factice « trace » et un test unitaire du retour 3 de §14 utilisaient aussi `r.stdout`. Un test lit désormais les champs de `BashResult` dans sa définition et refuse tout autre attribut dans les cellules de nos scénarios et tests (`test/unit/bash-api.test.ts`).

**Run rouge** : run 49133983580, commit 17edbd8eb (tests seuls).
- Tests unitaires : 3 échecs sur 141, les trois nouveaux.
- e2e, tentative 1 : arrêtée par une panne réseau au téléchargement de VS Code (`connect ETIMEDOUT 150.171.109.119:443`), avant l'exécution des tests. Le job a été relancé une fois, seul et sans push, et la relance est notée dans la PR #106.
- e2e, tentative 2 : 3 échecs sur 66, chacun avec le symptôme de son retour : en-têtes `.ya-diff-file` introuvables, `Simple, Output : la dernière ligne à l'écran (0 + 254 / 503)` (le bloc défile depuis le haut, la moitié du contenu est sous le bord), `Details : pas d'Output`.
- Vrai binaire : il passe.

### 15.2 Code

- **Retour 1** : `EndPre` (`webview/ya-steps.tsx`) ouvre une sortie sur sa fin, comme un terminal : à l'ouverture et à chaque ajout, le bloc défile jusqu'à sa dernière ligne. Il sert à Output, en Simple comme en Details, et à ce que la cellule imprime sous le code. Le bloc Code ne coupe plus son contenu : le code défile dans 240 px, l'impression dans 160 px (`webview/ya-screen.css`).
- **Retour 2** : `fromRepr` remet en texte normal une valeur affichée en `repr`, seulement quand c'est une chaîne entière qui contient un échappement. Les retours d'`edit()` (« Edited <chemin> » et ses lignes numérotées) sont retirés de la sortie d'une cellule qui modifie des fichiers. Sans autre sortie, il n'y a pas d'Output (`src/ya/steps.ts`). Une cellule d'édition qui imprime autre chose a son Output, en Simple aussi.
- **Retour 3** : `diffBlocks` (`src/ya/steps.ts`) donne un bloc par fichier, avec un en-tête (nom, +a −b) quand l'étape en touche plusieurs. Le « … » est retiré. L'en-tête est en `--ya-faint`, dans la police de Simple (le moins de JetBrains Mono a le dessin du tiret), séparé du bloc précédent par un filet.
- **Retour 4** : le scénario « trace » et le test unitaire du retour 3 de §14 lisent `r.output`. `test/unit/bash-api.test.ts` empêche qu'un autre attribut y revienne.

**Choix à contrôler** :
- Toute sortie s'ouvre sur sa fin, pas seulement celle d'une erreur. Pendant une commande en cours, Output suit les nouvelles lignes.
- L'impression sous le code est limitée à 160 px, sous un code limité à 240 px.

## 16. Après le merge de la PR #106 (13/12)

- Contrôle de Yusuf du .vsix 49134685294 : conforme, en sombre et en clair (fin de trace, fin d'Output, pas d'Output pour le retour d'`edit()`, en-têtes du diff). La PR #106 est fusionnée (`b969de540`), avec les 17 checks requis verts sur `895af356e`.
- Instabilité du shard 8/8 pendant la PR (`rpc_fork_messages_and_fork_swap`) : notée dans `docs/fork-changes.md`.

### 16.1 Note pour la PR « finitions »

- **Copie depuis le bloc Code de Details** : copier une sélection donne un bloc par ligne, et le code comme la trace arrivent morcelés. Une sélection copiée doit donner le texte brut, ligne après ligne. Le bloc Output, lui, se copie bien. Cause à établir (constat d'abord) : le bloc Code est le seul à colorer le code (un `span` par mot-clé, chaîne et commentaire) et à mettre deux `pre` l'un sous l'autre (le code, puis ce que la cellule imprime).
- **Icône de retour en arrière** : sous chaque bulle, elle n'apparaît qu'au survol (demande de Yusuf du 13/12).
- **En-tête allégé** : à préciser au constat (demande de Yusuf du 13/12).

### 16.2 Ordre de la suite (validé par Yusuf le 13/12)

PR logo, PR E (rejeu d'un tour arrêté), PR D (`_meta.usage`), réflexion visible, logos des fournisseurs, finitions.

### 16.3 Réflexion visible : intention de Yusuf (13/12)

- Pendant le tour, en Simple comme en Details, le texte de réflexion reçu défile en gris sous la dernière étape, comme dans les apps Claude (« l'utilisateur demande… », « je vois que… »).
- À la fin du tour, il se replie en « Thought for N s », dépliable.
- On n'affiche que ce qui est reçu. Sans texte : rien en Simple, et « Thought for N s » en Details.
- Le constat dira ce que le pont reçoit, fournisseur par fournisseur. Si un texte supplémentaire doit être demandé au fournisseur, on mesure d'abord le coût (tokens, latence, cache).

## 17. PR logo

### 17.1 Constat (13/12)

- `docs/design/logo/` (validé le 12/12, « Satellite mignon, C · Système ») n'était pas commité.
  - Le dessin de `logo.svg` et de `logo-small.svg` tient en 1,3 Ko environ par fichier. Le reste (environ 7 Ko) est un manifeste C2PA dans `<metadata>`.
  - Les deux fichiers nomment leur dégradé `ya-logo-orb` : deux logos dans la même page entreraient en collision.
- En-tête : `HeadOrb` (`webview/ya-state.tsx:52-54`), deux sphères CSS de 22 px qui bougent pendant le travail (`ya-screen.css:137-175`), puis `Wordmark` (`webview/Wordmark.tsx`), un bouche-trou qui n'écrit que le texte.
  - L'écart entre l'orbe et le mot est le `gap: 10px` de `.topbar` (`ya-screen.css:65`).
  - `LogoGlyph` renvoie `null` et ne sert nulle part.
- Icônes de VS Code : `media/icon.svg` est un chevron de terminal, utilisé par la commande `yusagent.open` et par le conteneur de la barre latérale secondaire (`package.json:29,45`).
  - VS Code les dessine de deux façons différentes. Constat dans `workbench.desktop.main.js` de VS Code 1.146 :
    - icône d'un conteneur de vues : un masque (`.uri-icon`), coloré par `background-color` avec la couleur de premier plan du thème. Seule la forme compte : `currentColor` convient.
    - icône d'une commande dans le titre de l'éditeur : une image de fond (`this.element.style.backgroundImage = … Xc(i.dark) : Xc(i.light)`). `currentColor` y vaut le noir par défaut, y compris en sombre.
- L'orbe de la ligne « Working » dans le fil (`Chat.tsx:283,369-383`) n'est pas dans l'en-tête.
- La CSP ne permet que `img-src ${cspSource}` (`src/view.ts:494`) : un SVG écrit dans le JSX n'en dépend pas.

### 17.2 Réponses de Yusuf (13/12)

- **Q-L1** : logo fixe. L'orbe animé de la ligne « Working » reste l'indicateur d'état (décision du 12/12) et ne change pas.
- **Q-L2** : la silhouette du logo en une couleur (orbe et anneau) remplace le chevron, pour la barre latérale et la commande. Rendu vérifié à 16 et 24 px, en sombre et en clair. Pas d'icône PNG de place de marché avant la publication (YA-16).
- **Q-L3** : le manifeste C2PA reste dans les sources commitées seulement, jamais dans le bundle.
- **Q-L4** : en-tête seul.

### 17.3 Plan

- `webview/ya-logo-shapes.ts` : les formes des deux fichiers, recopiées telles quelles (sans `<metadata>`), en données.
- `webview/ya-logo.tsx` : `Logo({ size })` les dessine en SVG. Logo complet à 20 px et plus, simple en dessous. Id de dégradé unique (`useId`). Couleurs fixes. `aria-hidden`.
- En-tête : logo de 26 px à la place de `HeadOrb`, puis le mot en texte (Geist 600), à 8 px du logo. Sous 381 px, le mot s'efface et le logo reste.
- Retirés : `HeadOrb`, le CSS `.ya-head-orb*` et le bouche-trou `LogoGlyph`.
- Icônes :
  - `media/icon.svg` (conteneur, masque) : orbe et anneau en `currentColor`.
  - Commande : `media/icon-dark.svg` et `media/icon-light.svg`, la même silhouette en couleur fixe, parce que VS Code dessine l'icône d'une commande en image (17.1). Couleurs : `icon.foreground` des thèmes Dark Modern (#CCCCCC) et Light Modern (#3B3B3B).
- Préfixe de prompt : aucun impact.

**Run rouge** : run 49139331745 (`ya-extension`), commit 7e7d91884 (tests seuls).
- Tests unitaires : 3 échecs sur 145, les trois nouveaux (formes du logo, icônes dans `package.json`, silhouette). Le test du manifeste C2PA passait déjà.
- e2e (agent factice) : 65 réussis sur 67. Deux échecs, chacun avec le symptôme attendu : `plus d'orbe dans l'en-tête` (`1 !== 0`) et `délai dépassé : 1 « .topbar svg.ya-logo » à l'écran`.
- Commande : `gh run view 49139331745 --log-failed | grep "not ok - "`.

### 17.4 Code (13/12)

- Formes du logo : `extensions/vscode/webview/ya-logo.json`, tirées de `logo.svg` et de `logo-small.svg` par le même découpage que le test (`test/unit/logo.test.ts`). 17 éléments pour le logo complet (le dégradé, ses 4 arrêts, 12 formes) et 13 pour le simple.
- `webview/ya-logo.tsx` : `Logo({ size })` reconstruit le dégradé dans `<defs>` et préfixe son id par `useId`.
- En-tête (`webview/Status.tsx`) : `.ya-brand` (logo puis nom, écart `calc(var(--ya-u) * 8)`) à la place de `HeadOrb`.
- Icônes : un petit jour sépare l'anneau de l'orbe (l'anneau est masqué par un disque de rayon 33 autour de l'orbe de rayon 27). Rendu comparé dans Chrome, à la façon de VS Code (masque pour le conteneur, image pour la commande) : sans ce jour, l'orbe et l'anneau se confondent à 16 px. Trait de l'anneau : 6,5 unités du logo, soit 1,5 px à 24 px et 1 px à 16 px.

### 17.5 Contrôle de Yusuf (13/12)

En-tête, logo fixe, panneau étroit et icônes : conformes en sombre et en clair (.vsix du run 49139770364). Les 17 checks requis sont verts sur `83eebde3f`.

### 17.6 Note pour la PR « finitions »

- **« 0 steps »** dans le bloc d'état, pour un tour sans étape (relance automatique après une commande d'arrière-plan) : ne rien afficher dans ce cas. La ligne vient de `stepsLine` (`extensions/vscode/src/ya/turn-state.ts:76-80`), reprise par Done, Stopped et Failed (`:100-106`).

## 18. PR logo, ajout : logo animé selon l'état (demande de Yusuf du 13/12)

Référence : `docs/design/logo/animations.html`, le prototype de Yusuf (mêmes formes et couleurs que `logo.svg`), commité avec la PR. Les animations CSS sont reprises de ce prototype et affinées.

### 18.1 Constat

- **Ligne « Working »** (`extensions/vscode/webview/Chat.tsx:281-287`) : elle s'affiche en fin de tour, seulement pendant une pause (`working = running && !busy`, `:240-251`). Une pause, c'est le modèle qui écrit une cellule, sans réflexion, sans cellule en cours ni texte qui arrive. Son orbe `Orb` (`:369-385`) dessine le bouche-trou `ThinkingOrb` (`webview/ya-orb.tsx`), un `span.orb` vide. Après le tour, rien ne reste : la ligne disparaît.
- **États connus de l'extension**, par tour (`src/protocol.ts:367`) : `running`, `done`, `cancelled`, `failed`. Pendant le tour, le dernier élément dit ce qui se passe :
  - réflexion en cours : un `thought` sans durée (`ms === undefined`). La réflexion est donc distinguée d'une étape, **seulement si le fournisseur envoie du texte de réflexion** ;
  - étape : une cellule `running` (ou `pending`, en attente d'accord) ;
  - réponse en cours : un `text` qui grandit ; compaction en cours ;
  - pause : rien de tout cela.
- **Conversation vide** : `Transcript` (`Chat.tsx:111-185`) n'affiche rien quand `chat.entries` est vide ; seule l'invite de la saisie parle.
- **Animation réduite** : la webview suit le réglage du système (`prefers-reduced-motion`), que la CI ne peut pas basculer pendant les tests e2e.

### 18.2 Plan

- `Logo({ size, state })` : sans `state`, logo fixe (en-tête, inchangé). Avec `state`, les formes sont regroupées comme dans le prototype : le corps (anneau, orbe, reflet, yeux, joues, lune verte), la lune bleue, les étoiles. Ces groupes portent des classes d'animation. Les formes et couleurs restent celles de `ya-logo.json`. Seule la goutte (Oups) vient du prototype.
- **Dans le fil** : le logo ouvre la réponse de l'agent, dans une rangée à lui, juste sous le message de l'utilisateur, à 18 px de la maquette (`--ya-u`), donc en logo simple (README : sous 20 px). Il reste après le tour, à côté de la réponse. La ligne « Working » garde son texte et perd son orbe ; `ya-orb.tsx` est retiré.
- **États** (classe `is-<état>` sur le logo) :
  - `is-think` : réflexion en cours (dernier élément : `thought` sans durée) ;
  - `is-work` : tout le reste du tour en cours (étape, attente d'accord, pause, réponse qui s'écrit, compaction) ;
  - `is-wink` : tour fini (`done`) vu en direct, une fois (0,9 s), puis `is-still` ;
  - `is-oops` : tour en échec vu en direct, une fois (1,6 s), puis `is-still` ;
  - `is-stopped` : tour arrêté, yeux fermés, fixe ;
  - `is-still` : immobile, yeux ouverts (tour fini chargé de l'historique, ou après le clin d'œil ou l'oups).
- **Une seule lecture** : clin d'œil et oups ne jouent qu'au passage de `running` à `done` ou `failed` sous les yeux de l'utilisateur. Un minuteur de la durée de l'animation fait ensuite passer le logo à `is-still`, y compris quand l'animation est coupée. Un tour rechargé, ou une bascule Simple / Details, ne les rejoue pas.
- **Conversation vide** : le logo complet au centre du chat, à 72 px de la maquette. `is-hello` à l'apparition (1,3 s : il se penche, la lune verte fait signe), puis `is-idle` (clignement de temps en temps, étoiles lentes). Pas de texte. Il disparaît au premier message.
- **Animation réduite** : aucune animation (`animation: none` sur tout le logo). Logo fixe, yeux ouverts ; yeux fermés pour Arrêté (une transformation fixe, pas une animation).
- **Réflexion à 18 px** : la bulle « … » du prototype ferait environ 5 × 3 px, avec des points de 0,6 px : illisible. **Variante proposée** : les yeux montent dans le logo, et trois points animés suivent le logo, en texte, à la couleur discrète du fil. La bulle reste dans le dessin pour les grandes tailles.
- **Tests rouges** :
  - e2e (agent factice), une classe d'état par situation : `travaille` (étape), un nouveau scénario `réfléchit` (réflexion qui dure), `bonjour` (clin d'œil puis immobile), `échoue` (oups puis immobile), Stop (arrêté) ;
  - une seule lecture : `animation-iteration-count` à 1 ; le logo est immobile après coup, et le reste après une bascule Simple / Details et un second tour ;
  - conversation vide : logo de 72 px au centre, salut puis attente, et disparition au premier message ;
  - en-tête : toujours fixe ;
  - animation réduite : test unitaire sur la feuille de style (bloc `prefers-reduced-motion` : `animation: none` sur le logo ; yeux fermés d'Arrêté hors animation), faute de pouvoir basculer le réglage en e2e.
- Préfixe de prompt : aucun impact.

### 18.3 Run rouge et code (13/12)

**Run rouge** : run 49143071816 (`ya-extension`), commit `ba534663a` (tests seuls).
- Tests unitaires : 1 échec sur 146, le nouveau (feuille `ya-logo.css` absente).
- e2e (agent factice) : 67 réussis sur 72. Les cinq échecs sont les cinq nouveaux tests, chacun parce que le logo du fil (`is-work`, `is-think`, `is-wink`, `is-oops`) ou la conversation vide (`.ya-empty`) n'existe pas.
- Commande : `gh run view 49143071816 --log-failed | grep "not ok - "`.

**Code** :
- `webview/ya-agent.tsx` (nouveau) : `AgentMark` (la rangée qui ouvre la réponse, avec sa machine d'états `useTurnLogo`) et `EmptyChat`.
- `webview/ya-logo.tsx` : `Logo({ size, state })`, formes regroupées (corps, lune bleue, étoiles) ; `webview/ya-logo.css` (nouveau) : les animations.
- `webview/Chat.tsx` : `AgentMark` sous le message de l'utilisateur, `EmptyChat` quand la conversation est vide. `Orb`, `useInk` et `readInk` sont retirés, ainsi que `webview/ya-orb.tsx` et la règle `.orb` (`styles.css`).

**Affinements par rapport au prototype** :
- Le prototype pose `transform-box: fill-box; transform-origin: center` sur toutes les formes (`svg *`). L'anneau, le reflet et les étoiles ont déjà leur propre attribut `transform`, que ces deux propriétés décalent. Elles ne vont donc qu'aux formes animées qui n'en ont pas, et chaque étoile s'anime dans son propre groupe.
- La lune bleue tourne sur l'anneau (l'ellipse), redressée à chaque instant, au lieu d'un cercle autour de l'orbe qui la sortait du cadre. Elle est dessinée juste après l'anneau, derrière l'orbe comme lui : elle passe derrière en tournant. Au repos, le logo est inchangé.
- Bulle « … » : aucun logo ne réfléchit en grand (seul celui de la conversation vide est grand, et il ne réfléchit pas). La bulle n'est donc pas dessinée ; à 18 px, la variante des trois points la remplace.
- Contrôle visuel : chaque état rendu par le vrai composant (`react-dom/server`) avec `ya-logo.css`, à 130 et 18 px, animations figées à plusieurs instants dans Chrome.

**Premier run du code** (run 49143631442, commit `ab1713b19`) : e2e factice 70/72, vrai binaire 20/22.
- Factice, « yeux fermés après Stop » : la sonde ne compte un élément à l'écran qu'à partir de 1 px de haut (`webview/ya-probe.ts:144-153`). Des yeux fermés (×0,15) sur un logo de 18 px font 0,3 px. Correction du test : il lit les yeux sans ce filtre (`lookAll`).
- Factice, clin d'œil jamais vu : `bonjour` se termine en 20 ms environ. La webview reçoit le tour déjà fini, sans l'avoir vu en cours, et le logo reste immobile. Correction : un tour fini compte comme vu en direct s'il a commencé moins de 5 s avant l'affichage de son logo (`turn.started`, posé par l'hôte, absent d'un tour rejoué). Limite : un rechargement de la webview dans ces 5 s rejoue le clin d'œil.
- Vrai binaire : « refus » (`texte fixe à la fin du message, dans la session`), puis « Stop pendant une cellule » (`carte call-slow en attente d'accord`). Ce symptôme n'apparaît dans aucun des 15 runs `ya-extension` en échec précédents, et il n'est pas listé comme instable : pas de relance. On regarde s'il revient sur le commit suivant.

**Run du correctif** (run 49144445293, commit `a85d79b1b`) : vert. Tests unitaires 146/146, e2e factice 72/72, vrai binaire 22/22. L'échec du vrai binaire du run 49143631442 n'est pas revenu.

### 18.4 Contrôle de Yusuf et changements demandés (13/12)

- Stop conforme. Mouvement réduit non contrôlé à la main (couvert par les tests).
- L'échec unique du vrai binaire (run 49143631442) vient de nos tests, pas d'upstream : rien dans `fork-changes.md`, la note du §18.3 suffit. S'il revient : constat, puis test rendu déterministe.
- **Taille** : logo du fil à 22 px de la maquette, donc le logo complet avec ses étoiles. Conversation vide : 112 px au lieu de 72.
- **Nom** : le logo du fil est suivi de « yusAgent » (Geist 600, le style du nom de l'en-tête), sur la ligne qui ouvre la réponse. Les animations restent sur le logo. Les trois points de la réflexion suivent le nom : la bulle reste illisible à 22 px (environ 7 × 4 px).
- **Bloc de réponse** : le texte final de l'agent (pas les étapes) va dans un bloc à gauche, de la surface de la saisie et du panneau « Agent's REPL variables ». Les étapes restent entre la ligne du nom et le bloc. Les rangées de fichier restent sous le bloc. Le texte entre deux étapes reste tel quel.

**Constat** : la saisie (`.composer`, `ya-screen.css:308-317`), la liste du kernel (`.kernel-stack`, `:658-665`) et la carte de permission recopient chacune les mêmes déclarations (`--ya-line`, `--ya-glass`, `--ya-glass-shadow`, flou de 16 px). Il n'y a pas de classe commune. Les rayons diffèrent : 18 px pour la saisie, 16 px pour la liste du kernel et pour la carte de permission.

**Plan** :
- Une seule règle de verre, partagée par `.composer`, `.kernel-stack` et `.ya-answer` : leurs déclarations recopiées sont retirées.
- Rayon du bloc : 16 px, celui de la liste du kernel et de la carte (on ne peut pas prendre à la fois 18 et 16).
- Bloc : `width: fit-content`, jusqu'à 100 %. Avec un bloc de code, toute la largeur.
- Nom : le composant `Wordmark` de l'en-tête, avec la même règle que `.topbar .wordmark`, partagée et non recopiée.
- Tests rouges :
  - e2e : logo de 22 px avec ses trois étoiles en travail ; ligne « logo + yusAgent », même style calculé que l'en-tête ; bloc de réponse en sombre et en clair, en Simple et en Details, sur `métro fini` (surface égale à celle de la saisie, rayon de 16 px, étapes au-dessus, texte entre deux étapes hors du bloc, fichiers dessous) ; bloc de code à 100 % (`bloc de code`) ; conversation vide à 112 px ;
  - unitaire : une seule règle de verre pour les trois surfaces.

**Run rouge** : run 49148153188, commit `a3fea8b01` (tests seuls).
- Tests unitaires : 1 échec sur 147, le nouveau (règle de verre partagée).
- e2e factice : 70 réussis sur 75. Les cinq échecs ont le symptôme attendu : logo du fil de 16,1 px au lieu de 19,7 (22 px de la maquette) ; logo de la conversation vide de 64,5 px au lieu de 100,4 (112 px) ; pas de `.ya-agent .wordmark` ; pas de `.ya-answer` (deux tests).

**Code** (`1d2257fbc`) :
- `ya-screen.css` : une règle de verre pour `.composer`, `.kernel-stack` et `.ya-answer` (copies retirées) ; `.ya-answer` (rayon de 16 px, à la largeur du texte, 100 % avec un bloc de code) ; une règle de nom pour `.topbar .wordmark` et `.ya-agent .wordmark`.
- `ya-agent.tsx` : logo de 22 px suivi de `Wordmark` ; logo de la conversation vide à 112 px ; `answerTexts` et `AnswerBlock`.
- `Chat.tsx` (Simple) et `ya-details.tsx` (Details) : les textes de la réponse finale dans `AnswerBlock`, sous les étapes et au-dessus de `FileRows`.

**Premier run du code** (run 49148557992, commit `1d2257fbc`) : tests unitaires 147/147, vrai binaire 22/22, e2e factice 73/75. Les deux échecs viennent des tests : le nom de l'en-tête est masqué dans le panneau de la CI (moins de 381 px), et son style se lit maintenant sans filtre de visibilité ; en Simple, le texte entre deux étapes est replié avec elles, et le test ne le cherche plus qu'en Details.

**Run du correctif** (run 49148946761, commit `cd4ec2b6f`) : vert. Tests unitaires 147/147, e2e factice 75/75, vrai binaire 22/22.

### 18.5 Contrôle de Yusuf : mise en page « bulle 2b » (13/12)

Retour : le logo et « yusAgent » au-dessus des étapes sont trop loin de la réponse ; on ne comprend pas que la bulle est la sienne. Mise en page choisie par Yusuf sur prototype : `docs/design/logo/bulle.html`, panneau « 2b. Étoiles » (commité avec la PR, référence de design).

1. Plus de ligne « logo + yusAgent » au-dessus des étapes : les étapes suivent directement la bulle de l'utilisateur.
2. Réponse façon messagerie : le logo à 32 px de la maquette (logo complet) dans une colonne à gauche, aligné en haut ; à sa droite, « yusAgent » (Geist 600), puis la bulle en dessous.
3. Bulle : la surface en verre actuelle, avec une teinte de bleu et une bordure bleutée ; coins de 4 px en haut à gauche (côté logo), 16 px ailleurs. Sur son bord : deux petites étoiles dorées (#E8C27A, 9 et 6 px, en haut à droite) et la lune verte (#86D3A3, 7 px, en bas à droite), fixes et décoratives. Largeur jusqu'à 100 % moins la colonne du logo, blocs de code compris.
4. Pendant le tour : la ligne logo animé + « yusAgent » se place après la dernière étape et la suit. Quand le texte final arrive, la bulle s'affiche sous le nom. Les états animés et la conversation vide ne changent pas.
5. Rangées de fichier : sous la bulle, alignées sur elle. Texte entre deux étapes : inchangé, sans bulle.

**Plan** :
- `AgentReply` (`ya-agent.tsx`) : une grille, avec la colonne du logo (32 px) et la colonne du nom (et des trois points), de la bulle et des rangées de fichier. Elle suit les étapes, en Simple comme en Details. La machine d'états du logo reste dans `TurnView`, pour qu'une bascule Simple / Details ne rejoue rien.
- Teinte et bordure : les valeurs du panneau 2b. En sombre, le bleu du logo (#9DB8FF) à 7 % et sa bordure à 28 %. En clair, le prototype prend le bleu de travail (#2B45FF) à 5 %, avec une bordure à 22 %. Ce sont deux jetons, `--ya-answer-tint` et `--ya-answer-line`. La règle de verre partagée reste ; la bulle ajoute la teinte par-dessus `--ya-glass`.
- Étoiles et lune : un groupe décoratif (`aria-hidden`), placé comme dans le prototype, en unités `--ya-u`.
- Tests rouges (e2e) :
  - pendant le tour, la ligne logo + nom suit la dernière étape ;
  - logo de 32 px, nom à droite et en haut, du même style que l'en-tête ; bulle sous le nom, dans sa colonne ;
  - plus de `.ya-agent` au-dessus des étapes ;
  - bulle, en sombre et en clair, en Simple et en Details : ombre, bordure et flou de la saisie ; teinte puis verre ; bordure bleutée ; coins 4 / 16 / 16 / 16 ; étoiles (9 et 6 px, dorées) et lune (7 px, verte) sur le bord ;
  - étapes juste sous la bulle de l'utilisateur ; fichiers sous la bulle, alignés sur elle ;
  - bloc de code : la bulle va jusqu'au bord, moins la colonne du logo.

**Run rouge** : run 49151543926, commit `d3afd0f44` (tests seuls). e2e factice : 68 réussis sur 75. Les sept échecs ont le symptôme attendu : pas de `.turn .ya-reply svg.ya-logo` (six tests), et pas de teinte sur la bulle (`dark, Simple : teinte bleue d'abord`). Tests unitaires et vrai binaire inchangés.

**Code** :
- `ya-agent.tsx` : `AgentReply`, une grille avec le logo de 32 px dans sa colonne, puis le nom (et les points), la bulle avec ses étoiles et sa lune (`aria-hidden`), et les rangées de fichier. `useTurnLogo` est exporté et appelé par `TurnView`.
- `Chat.tsx` et `ya-details.tsx` : `AgentReply` après les étapes, à la place de `AgentMark` (au-dessus des étapes) et de `AnswerBlock`.
- `ya-tokens.css` : `--ya-answer-tint` et `--ya-answer-line`, en sombre et en clair.
- `ya-screen.css` : `.ya-answer` teintée, coins 4 / 16 px, étoiles et lune. `ya-logo.css` : `.ya-reply`.
- Rendu vérifié avant le push : le vrai composant et la CSS compilée, en sombre et en clair, comparés au panneau 2b.

**Premier run du code** (run 49151932654, commit `46c890454`) : tests unitaires 147/147, vrai binaire 22/22, e2e factice 74/75. Le seul échec vient du test : la rangée du bouton de retour en arrière (`ya-restore.tsx:12`), sous la bulle de l'utilisateur, comptait dans l'écart mesuré jusqu'aux étapes. Le test mesure maintenant à partir de cette rangée quand elle est présente.

## 19. PR E : rejeu d'un tour arrêté (constat et plan, 13/12, sans code)

### 19.1 Constat : l'hypothèse du §3 se vérifie dans le code

Ce qu'un Stop pendant une cellule écrit dans le transcript :
1. **La cellule finit en `aborted`.** À la fin d'une exécution, le kernel passe le statut à `Aborted` si le signal d'arrêt du tour est levé (`crates/pa-core/src/kernel/manager/execution.rs:185-192`). Le résultat porte alors `details.status: "aborted"` (`crates/pa-core/src/tools/ipython.rs:451-455`), avec `isError: true` (`:541`).
2. **La boucle s'arrête sans message `aborted`.** Après les résultats des outils, si le signal est levé, la boucle émet `AgentEnd` et rend la main (`crates/pa-agent/src/agent_loop/run.rs:118-123`). Aucun message d'assistant `aborted` n'est écrit : ce message ne vient que d'un arrêt pendant la réponse du modèle (`agent_loop/response.rs:28`).
3. **Le transcript finit donc sur** `assistant (toolUse)` puis `toolResult (details.status = "aborted")`, et rien d'autre.

Ce qu'en fait le rejeu (`crates/pa-daemon/src/acp/ya_history.rs`) :
- `run_open` reste vrai, puisque la réponse a fini sur `toolUse` (`:511`), et `tool_result` ne lit pas le statut de la cellule (`:519-531`).
- **Si un tour suit**, son message `user` est pris pour un message envoyé pendant le tour (steer) : `run_open` est remis à faux (`:303-308`), et `finish` ferme le tour en `done` (`:400-416`). D'où « Worked · 1 cell » au lieu de « Stopped ».
- **Si c'est le dernier tour du fichier**, `finish` voit `run_open` et le ferme déjà en `cancelled` (`:407`). Le défaut ne se voit qu'avec un tour après.
- **Second symptôme, du même code** : un réveil après le tour arrêté (fin d'une commande de fond, `custom`) n'ouvre pas de tour, car `run_open` est vrai (`:329`). Sa réponse s'ajoute alors au tour arrêté.
- Les tests actuels couvrent `aborted` sur la réponse du modèle et le tour coupé en fin de fichier (`ya_history_tests.rs:161-189`), pas ce cas.

Le message d'un vrai steer suit aussi un `toolResult`, mais d'une cellule finie normalement (`ok` ou `error`). C'est le statut `aborted` qui distingue les deux cas.

### 19.2 La limite du §12.12 (commande tuée : « error » au rejeu)

La PR E peut la lever, avec le même signal. Au rejeu, le pont sait que la cellule a été tuée par l'arrêt (`details.status: "aborted"`). Il peut le dire à l'extension par un `_meta` `_yus/stopped: true` sur le `tool_call_update` rejoué. L'extension pose alors `tool.stopped`, comme le fait en direct `yaMarkStopped` (`extensions/vscode/src/chat.ts:715-724`). `stepState` affiche déjà « stopped » pour `tool.stopped` (`src/ya/steps.ts:102`). Une cellule qui modifie puis relance garde sa part édition « done » (`steps.ts:300`).

**Reste hors de la PR E** : la seconde limite du §12.12, une mise à jour de cellule arrivée après la fin du tour. Le même `_yus/stopped`, envoyé aussi en direct, la lèverait, mais il faudrait toucher `wire_events.rs` (upstream, 1 à 3 lignes) et changer le direct. Je propose de ne pas le faire ici.

### 19.3 Le logo animé au rejeu

Un tour rejoué n'a pas de `started` : la branche `loading` de `begin` ne le pose pas (`src/chat.ts:835-841`). Son logo n'est donc jamais « vu en direct », et ne joue ni clin d'œil ni oups.
- Aujourd'hui, le tour arrêté revient en `done` : logo immobile, yeux ouverts (`still`), et « Worked · 1 cell ».
- Après la PR E, il revient en `cancelled`. Le logo prend l'état `stopped` (`webview/ya-agent.tsx:40`) : yeux fermés, fixe, sans animation. La fin du tour affiche « Stopped » (`webview/Chat.tsx:291`), et l'étape de la commande « stopped » en gris.

### 19.4 Plan

**Tests rouges d'abord** (un push, tests seuls) :
1. **Rust, `ya_history_tests.rs`** : le transcript `user`, `assistant (cellule, toolUse)`, `toolResult (status aborted, isError)`, `user`, `assistant (stop)`.
   - Rouge aujourd'hui : le premier tour finit en `done` ; attendu `cancelled`, et le second tour en `done`.
   - Le `tool_call_update` rejoué porte `_yus/stopped: true`.
   - Réveil après l'arrêt : `custom` (fin d'une commande de fond) puis `assistant` donnent un tour de réveil à part. Rouge aujourd'hui : ils s'ajoutent au tour arrêté.
   - Contre-tests, verts avant et après le correctif :
     - steer après une cellule `ok` : le tour reste `done` ;
     - cellule `aborted` suivie d'une réponse du modèle (la boucle a continué) : le tour reste `done` ;
     - cellule `error` : pas de `_yus/stopped`.
2. **Extension, `test/unit/cells.test.ts`** : `_yus/stopped` est lu sur le `_meta`.
3. **e2e vrai binaire (`suite-real.ts`)** : une cellule `bash("sleep 30")`, Stop, un second message, plantage du pont, Restart. Après le rechargement, on attend :
   - le premier tour `cancelled`, « Stopped » affiché ;
   - la cellule `stopped: true`, l'étape « stopped » et non « error » ;
   - le logo du tour en `is-stopped` ;
   - le second tour `done`.
   - Aujourd'hui, ce test est rouge sur l'état du premier tour.

**Correctif** :
- `ya_history.rs`, dans `tool_result` : si `details.status` vaut `aborted`, `run_open = false`, `last_stop = Some("aborted")`, et `_yus/stopped` est ajouté au `_meta` de la mise à jour. Une réponse du modèle qui suit remet `last_stop` (`:511-517`) : un arrêt de cellule sans arrêt du tour ne change rien.
- `ya_cell_display.rs` : la constante `STOPPED_META = "_yus/stopped"`, avec les autres clés `_yus/*`.
- Extension : `isStopped(meta)` dans `src/ya/cells.ts`. Dans `toolDone` (`src/chat.ts:985`), une ligne pose `tool.stopped`. Le commentaire de `stopped` change (`src/protocol.ts:330-333` : « en direct, ou au rejeu par le pont »).

**Fichiers touchés** (estimations, pas des mesures) :
- Pont, fichiers du fork seulement : `ya_history.rs` (environ 15 lignes), `ya_cell_display.rs` (environ 5), `ya_history_tests.rs` (environ 70).
- Extension : `src/ya/cells.ts` (environ 5), `src/chat.ts` (1 à 2), `src/protocol.ts` (commentaire), `test/unit/cells.test.ts` (environ 15), `test/e2e/suite-real.ts` (environ 35, avec le script du fournisseur factice).
- Docs : `docs/fork-changes.md` (une ligne par fichier du fork, et la clé `_yus/stopped`), ce ticket.
- **Lignes upstream : aucune** (0 fichier, 0 ligne). `wire_events.rs` n'est pas touché.

**Préfixe** : aucun impact. Seules changent les trames ACP envoyées au client pendant `session/load`. Rien n'entre dans les requêtes au modèle, ni dans le prompt système ou les définitions de tools.

### 19.5 Contrôle de Yusuf

- Le binaire de la branche est construit en CI (`ya-build-macos-arm64.yml`, environ 8 min) et installé par `bash bench/smoke/tools/install-bin.sh <run> <sha>`. L'extension est installée par `extensions/vscode/scripts/install-vsix.sh <run>`, avec `yusagent.binaryPath` sur le binaire installé.
- Parcours :
  - demander une commande longue (`bash("sleep 30")`), Stop pendant qu'elle tourne, puis envoyer un second message ;
  - recharger la conversation (Restart, ou fermer puis rouvrir depuis l'historique) ;
  - le premier tour affiche « Stopped », son étape « stopped » en gris, le logo yeux fermés ;
  - le second tour est inchangé.
- Contre-contrôle : un tour fini normalement, rechargé, garde « Worked » et son logo immobile, yeux ouverts.
- Je lancerai d'abord le même parcours sur le binaire construit, par l'e2e vrai binaire en CI (provider factice). Je joindrai sa sortie au livrable.

### 19.6 Plan validé (13/12) et tests rouges

Validé par Yusuf, avec deux précisions :
- le correctif couvre aussi le second défaut : un réveil après un tour arrêté ouvre son propre tour au rejeu ;
- la seconde limite du §12.12 reste hors de la PR E. Elle est notée au ticket 49 (point 3).

Tests rouges (push sans code) :
- Rust, `ya_history_tests.rs` :
  - `a_turn_stopped_during_a_cell_replays_cancelled_before_the_next_prompt` (rouge) ;
  - `a_cell_stopped_by_the_stop_says_so_and_an_error_does_not` (rouge) ;
  - `a_wake_after_a_stopped_turn_opens_its_own_turn` (rouge) ;
  - `a_steer_or_a_cell_aborted_in_a_run_that_went_on_stays_done` (contre-test, vert).
- Extension, `cells.test.ts` : `isStopped` (rouge ; la fonction est cherchée dynamiquement, pour que le push compile).
- e2e vrai binaire, `suite-real.ts` : « rejeu d'un tour arrêté », en dernier (rouge attendu sur l'état du premier tour rejoué).

**Runs rouges** (commit `ce81b6e10`, tests seuls) :
- `ci.yml` 49156280193, shard 3/8 : exactement les trois tests attendus échouent (1276 réussis, 3 en échec) :
  - `a_turn_stopped_during_a_cell_replays_cancelled_before_the_next_prompt` (`ya_history_tests.rs:651`) ;
  - `a_cell_stopped_by_the_stop_says_so_and_an_error_does_not` (`:665`) ;
  - `a_wake_after_a_stopped_turn_opens_its_own_turn` (`:695`, « the wake is a turn of its own »).
  - Le contre-test passe.
- `ya-extension` 49156280180 :
  - unitaires 147/148 (`isStopped` absente) ;
  - e2e factice 75/75 ;
  - vrai binaire 22/23. L'échec est le nouveau test, avec `le tour arrêté revient arrêté : [["commande longue","done"],["ensuite","done"]]`. La cause du §19.1 est prouvée sur le vrai binaire.

**Code** :
- `ya_history.rs` (`tool_result`) : une cellule `aborted` met `run_open = false` et `last_stop = "aborted"`, et pose `_yus/stopped` sur le `tool_call_update`.
- `ya_cell_display.rs` : `STOPPED_META`.
- Extension : `isStopped` (`src/ya/cells.ts`) ; `yaCellData` pose `tool.stopped` (`src/chat.ts`) ; commentaire de `stopped` (`src/protocol.ts`). Le test unitaire importe maintenant `isStopped` directement.
- Docs : section PR E de `docs/fork-changes.md`, fragment `.changes/ya-48-rejeu.md`.

### 19.7 Runs du correctif, contrôle et merge (13/12 et 14/12)

- **Correctif** (`2f372505f`) :
  - `ya-extension` 49157737618 : unitaires 148/148, e2e factice 75/75, vrai binaire 23/23. Le test du rejeu donne `[["commande longue","cancelled"],["ensuite","done"]], commande failed stopped=true` ; sur le run rouge, c'était `done`.
  - `ci.yml` : shards Rust verts, les trois tests rouges du pont compris.
  - Binaire macOS de la branche : `ya-build-macos-arm64` 49157732425, installé par `install-bin.sh 49157732425 2f372505f1f11e9974a47a48bac13816e3cb7900`, sha256 du binaire `fcb800df…6325`.
  - .vsix : sha256 `002e92dc…9214`.
- **Contrôle de Yusuf** : conforme après rechargement. Le tour arrêté pendant une cellule affiche « stopped » en gris, le logo yeux fermés et « Stopped » ; le tour suivant est normal.
- **Merge** : PR #109 mergée (`ef0fd8e5f`), sur 17 checks requis verts vérifiés avec `gh pr checks`.
- **Binaire de `main`** : `ya-build-macos-arm64` 49272693174, lancé à la main (le workflow ne suit que les branches `ya-*`). Installé par `install-bin.sh 49272693174 ef0fd8e5ffd15e2f943f4ca115e3666eec06b450`, version `0.10.2-continuous.ef0fd8e5f…`, sha256 `d83a461a…984e`.

## 20. PR D : jetons et cache par tour (constat et plan, 14/12, sans code)

But : jetons d'entrée et de sortie, et cache, par tour, dans la ligne de bilan de Details (C3), et dans la ligne sous la saisie (maquette : « 37% · 370k/1M », « Cache 99% »).

### 20.1 Ce qui existe

- **Le cœur, pour chaque réponse du modèle.** Le message d'assistant porte `usage` : `input`, `output`, `cacheRead`, `cacheWrite`, `totalTokens`, `reasoning?` (`crates/pa-types/src/ai/mod.rs:423-445`). Les quatre premiers sont des `u64` qui valent 0 par défaut : un champ absent chez le fournisseur ne se distingue pas d'un vrai 0.
- **Même découpage chez tous les fournisseurs.** `input` ne compte ni les jetons lus du cache, ni ceux écrits ; `cacheRead` et `cacheWrite` sont à part :
  - Anthropic (`providers/anthropic/stream.rs:305-307`) ;
  - OpenAI Responses (`openai_responses_stream.rs:868-878`, « OpenAI includes cached tokens in input_tokens; subtract them ») ;
  - Chat Completions et compatibles (`openai_completions/convert.rs:422-443`) ;
  - Google (`google_stream.rs:264-266`).
  - **Mistral met `cacheRead` et `cacheWrite` à 0** (`mistral/stream.rs:520-523`) : rien n'y distingue « pas de cache » de « non renvoyé ».
  - Le fournisseur factice (tests) estime ses chiffres (`providers/faux/mod.rs:376-424`).
- **En direct, le pont reçoit ces chiffres sans les lire.** `message_end` porte le message entier, `usage` compris (`crates/pa-core/src/session_engine/session_events.rs:120-122`, `:155-158`). Le pont ne s'en sert pas : son `message_end` ne rend aucune mise à jour (`crates/pa-daemon/src/acp/wire_events.rs:119-129`).
- **Au rejeu, les chiffres sont dans le transcript mais pas dans le message rejoué.** Les lignes `assistant` portent `usage`, mais le rejeu fabrique un `message_end` sans lui (`ya_history.rs`, fonction `assistant`, `json!({ "type": "message_end", "message": role })`).
- **L'extension sait lire un autre `usage`**, celui d'Unharnessed, de niveau session : contexte, coût cumulé, cache cumulé de la branche (`src/protocol.ts:459-482`, `src/chat.ts:756-760`). Elle l'affiche dans l'anneau `UsageRing` (`webview/Usage.tsx`).
  - Personne ne l'envoie chez nous : l'anneau ne s'affiche jamais (`Composer.tsx:527`, `chat.usage` reste `null`).
  - C'est un chiffre de session : il ne doit pas servir pour un tour.
- **La ligne de bilan** dit « N cells · N edits · durée » (`src/ya/steps.ts:383-392`). **La ligne sous la saisie** ne montre que le mode (`webview/Composer.tsx:563-573`).
- **La fenêtre du modèle** est déjà connue de l'extension : `ModelChoice.contextWindow` (`src/protocol.ts:111`), lu du catalogue des modèles.

### 20.2 Chaque chiffre : définition, source, absence

Un tour peut faire plusieurs requêtes au modèle (une par cellule et une pour la réponse finale). La source unique est l'`usage` de chaque réponse d'assistant, tel que le fournisseur le renvoie et que la couche providers le normalise (§20.1). Rien n'est estimé.

| Affiché | Où | Définition exacte | Quand on n'affiche rien |
| --- | --- | --- | --- |
| `61k↑` | Bilan de Details | Σ sur les requêtes du tour de (`input` + `cacheRead` + `cacheWrite`) : tous les jetons d'entrée envoyés pendant le tour, lus du cache compris (Q-D1) | Aucune requête du tour n'a d'`usage` non nul ; ou une réponse du tour arrêtée ou en erreur (Q-D2) |
| `1.2k↓` | Bilan de Details | Σ sur les requêtes du tour de `output` (raisonnement compris : les fournisseurs l'incluent, `openai_completions/convert.rs:436`) | Comme ci-dessus |
| `cache 99%` | Bilan de Details | Σ `cacheRead` / Σ (`input` + `cacheRead` + `cacheWrite`), sur les requêtes du tour | Σ (`cacheRead` + `cacheWrite`) du tour vaut 0 : le fournisseur n'a rien dit du cache (Mistral, ou un compatible qui ne le renvoie pas). Une absence de cache réelle sans écriture tombe aussi dans ce cas (Q-D4) |
| `37% · 370k/1M` et la barre | Sous la saisie | `input` + `cacheRead` + `cacheWrite` de la **dernière requête** (« tokens used by the last request », maquette), sur `contextWindow` du modèle | Aucune requête dans la conversation. Fenêtre inconnue (0) : « 370k » seul, sans % ni barre |
| `Cache 99%` | Sous la saisie | `cacheRead` / (`input` + `cacheRead` + `cacheWrite`) de la **dernière requête** (CDC, décision du 31/10 : « Cache XX % de la dernière requête », `docs/yusAgent-cdc.md:18`) | `cacheRead` + `cacheWrite` de cette requête valent 0 |

- **Pas de chiffre de session pour un tour.** Le bilan ne somme que les requêtes du tour. La ligne sous la saisie ne parle que de la dernière requête, et son survol le dit (« … used by the last request »).
- **Écart au cœur, voulu.** Pour la compaction, le contexte du cœur compte aussi la sortie (`totalTokens`, ou la somme des quatre, `session_engine/compaction.rs:47-56`). La barre suit la maquette : l'entrée de la dernière requête. Le pourcentage de la barre n'est donc pas exactement celui qui déclenche la compaction.
- **`totalTokens` n'est pas utilisé**, parce que sa définition change selon le fournisseur.

### 20.3 Le pont : une trame par réponse du modèle

- **Forme.** Un `session_info_update` dont `_meta["_yus/usage"]` vaut `{ input, output, cacheRead, cacheWrite }`, et `stopReason`, pour Q-D2. C'est le modèle de `_yus/notice` (`ya_notice.rs:15`). Le pont ne fait aucun calcul : la somme par tour et les pourcentages sont faits dans l'extension.
- **Direct.** Un module du fork `ya_usage.rs` lit l'`usage` du `message_end` d'assistant. L'accroche suit celle des annonces dans `daemon.rs` (`:409-410`).
- **Rejeu.** `ya_history.rs` (fork) passe l'`usage` de la ligne `assistant` au même module. Aucune ligne upstream pour le rejeu.
- **Coût en direct** : une trame de plus par réponse du modèle, pas par morceau de texte. Taille mesurée sur la trame proposée, construite par un script Python (forme du `correlate` de `producer.rs:138-176`) : **320 octets** avec de petits nombres, **338 octets** avec des nombres à six chiffres. À titre de repère, un seul `agent_message_chunk` de 7 caractères fait 336 octets, et une réponse en envoie un par morceau de texte. La mesure porte sur la forme proposée, pas sur le binaire (il n'existe pas encore).
- **Préfixe : inchangé.** La trame va du pont au client seulement. Rien n'entre dans le prompt système, les définitions de tools ou les requêtes au modèle.

### 20.4 Lignes upstream (avant tout code)

| Fichier | Lignes | Nombre |
| --- | --- | --- |
| `crates/pa-daemon/src/acp/daemon.rs` | après `:410` (accroche des annonces) : un commentaire `// yusAgent (YA-10, ticket 48, PR D): …` et `updates.extend(super::ya_usage::updates(&event));` | 2 |
| `crates/pa-daemon/src/acp/mod.rs` | après `:23` : un commentaire et `mod ya_usage;`, comme les autres modules `ya_*` (`:12-23`) | 2 |

**Total : 4 lignes ajoutées dans 2 fichiers upstream**, aucune modifiée. C'est sous l'estimation de 5 à 10 lignes du §4. `wire_events.rs` n'est pas touché, ni la couche providers, ni le cœur.

### 20.5 Plan

**Tests rouges d'abord** (un push sans code) :
- Rust, `ya_usage` : un `message_end` d'assistant donne `_yus/usage` avec les quatre chiffres et `stopReason`. Ni un message utilisateur ni un résultat d'outil n'en donnent.
- Rust, rejeu (`ya_history_tests.rs`) : chaque ligne `assistant` rejouée porte son `_yus/usage`.
- Extension, unitaire (`src/ya/usage.ts`) :
  - somme du tour ;
  - pourcentages ;
  - rien quand aucun `usage` n'est reçu ;
  - rien pour le cache sans `cacheRead` ni `cacheWrite` ;
  - rien pour un tour avec une réponse arrêtée ou en erreur ;
  - format « 61k↑ 1.2k↓ · cache 99% ».
- Extension, `turnSummary` : le bilan complet, et le bilan sans jetons quand ils manquent.
- e2e, agent factice : un scénario qui envoie `_yus/usage`. On vérifie le bilan de Details, puis la ligne sous la saisie (barre, « 37% · 370k/1M », « Cache 99% », survol), en sombre et en clair, et rien quand le scénario n'envoie rien.
- e2e, vrai binaire : après un tour, la ligne sous la saisie et le bilan affichent les chiffres du fournisseur factice, et ils reviennent au rejeu.

**Code** :
- Pont : `ya_usage.rs` (environ 60 lignes et 60 de tests, estimation), plus les 4 lignes upstream. `ya_history.rs` passe l'`usage` au rejeu (environ 5 lignes).
- Extension :
  - `src/ya/usage.ts` : lecture, somme, formats ;
  - `src/chat.ts` : `usage` par requête, posé sur le tour, et la dernière requête de la conversation ;
  - `src/protocol.ts` : champs du tour et du chat ;
  - `turnSummary` complété ;
  - la ligne sous la saisie : barre et textes de la maquette.
- Docs : `docs/fork-changes.md` (les 4 lignes upstream, la clé `_yus/usage`), et un fragment de changelog.

**Questions** :
- **Q-D1** : `↑` est la somme des entrées de toutes les requêtes du tour (proposé : c'est ce que le tour a consommé). L'autre choix est l'entrée de la dernière requête seulement. L'exemple de la maquette (« 5 cells · … · 61k↑ ») ressemble à une seule requête ; avec la somme, un tour de 5 cellules à 60k afficherait environ 300k↑.
- **Q-D2** : un tour avec une réponse arrêtée ou en erreur n'affiche ni jetons ni cache dans son bilan (proposé). Les chiffres d'une réponse coupée sont partiels : Anthropic envoie l'entrée au début et la sortie à la fin.
- **Q-D3** : l'anneau `UsageRing` d'Unharnessed (session, jamais affiché chez nous) est remplacé par la barre de la maquette et retiré dans cette PR (proposé). Sinon, le garder pour plus tard.
- **Q-D4** : sans `cacheRead` ni `cacheWrite`, pas de « cache N% » (proposé, « rien plutôt qu'une estimation »). Limite : chez un fournisseur qui renvoie le cache, une requête sans lecture ni écriture (rare) n'affichera rien au lieu de « 0% ».

### 20.6 Contrôle de Yusuf (prévu)

- Binaire de la branche construit en CI, installé par `install-bin.sh <run> <sha>` ; .vsix par `install-vsix.sh <run>`.
- Parcours sur un vrai modèle, à la main par Yusuf (aucun appel à un vrai modèle par Claude, règle 6) :
  - un tour de plusieurs cellules ;
  - en Details, le bilan avec ↑, ↓ et le cache ;
  - sous la saisie, la barre, « N% · Xk/fenêtre » et « Cache N% » de la dernière requête ;
  - recharger la conversation : les mêmes chiffres reviennent.
- Contre-contrôle : avant tout tour, rien sous la saisie à droite. Avec un fournisseur sans cache (Mistral), pas de « Cache ».

### 20.7 Réponses de Yusuf (14/12), écart au constat, tests rouges

**Réponses** :
- **Q-D1** : `↑` est la somme des entrées (`input` + `cacheRead` + `cacheWrite`) de toutes les requêtes du tour. La barre sous la saisie reste la dernière requête. La part jetons du bilan a une infobulle qui le dit : « 378,100 tokens sent over 3 requests, 1,220 received; 97% read from the cache ».
- **Q-D2** : rien pour un tour avec une réponse arrêtée ou en erreur.
- **Q-D3** : l'anneau `UsageRing` et son code sont retirés, remplacés par la barre de la maquette.
- **Q-D4** : « cache N% » n'est masqué que pour les fournisseurs qui ne renvoient jamais le cache. Ils sont dans une liste explicite de `ya_usage.rs` (`NO_CACHE_PROVIDERS`). Partout ailleurs, `cacheRead = 0` donne « cache 0% » : un miss, l'information qu'on surveille. Les deux cas sont testés.

**Q-D4, liste d'après le constat** :
- Le code ne prouve qu'un fournisseur qui ne renvoie jamais le cache : **Mistral** (`mistral-conversations`), dont la couche met `cacheRead` et `cacheWrite` à 0 quoi qu'il arrive (`mistral/stream.rs:520-523`). La liste contient donc `mistral`.
- **Compatibles OpenAI** (`openai-completions`) : `cerebras`, `cloudflare-workers-ai`, `deepseek`, `groq`, `huggingface`, `moonshotai`, `moonshotai-cn`, `openrouter`, `prime-inference`, `xai`, `zai`, et une partie de `github-copilot`, `opencode` et `opencode-go`.
  - La couche lit `prompt_tokens_details.cached_tokens`, sinon `prompt_cache_hit_tokens` (DeepSeek), puis met 0 si les deux manquent (`openai_completions/convert.rs:409-415`).
  - Le code ne dit pas lesquels n'envoient jamais ces champs : c'est le comportement de chaque fournisseur. Je ne peux pas le vérifier sans appel réel (règle 6).
  - Proposition : ne pas les mettre dans la liste sans preuve. Ils affichent donc « cache 0% » quand le champ manque. Pour en ajouter un, il faudra une capture de sa réponse (relevé de Yusuf) ou sa documentation.
- Les autres familles lisent un champ de cache du fournisseur : Anthropic, OpenAI Responses et Codex, Azure, Google, Vertex, Bedrock (`bedrock/events.rs:410-418`).

**Écart au constat (§20.1), signalé** : la fenêtre du modèle n'est pas connue de l'extension.
- `ModelChoice.contextWindow` vaut toujours 0 : le pont ne donne pas les détails du modèle (`src/session.ts:178-183`, ticket 32). Le §20.1 disait le contraire, à tort.
- Correction : le pont ajoute `window` à `_yus/usage`. C'est la fenêtre du modèle qui a répondu (`provider` et `model` du message), lue dans les modèles de la session (`HostedConfig.models`, `wire_config.rs:23-27`, remplis à l'ouverture, `daemon.rs:1317-1321`). Elle vaut 0 si le modèle n'y est pas.
- Conséquence sur upstream : l'accroche du direct reçoit `&current.config`, et l'appel du rejeu (`daemon.rs:1399-1405`, lignes ajoutées par le fork au ticket 28) reçoit `&hosted.config`, soit une ligne de plus.
- Estimation : **5 lignes dans 2 fichiers upstream** (2 dans `mod.rs`, 3 dans `daemon.rs`), au lieu de 4. C'est toujours dans l'estimation de 5 à 10. Le décompte exact sera relevé sur le diff du code.

**Tests rouges** (push sans code, avec des squelettes qui compilent) :
- Rust :
  - `ya_usage_tests.rs` : les quatre chiffres, `stopReason`, `cache` (faux pour Mistral), `window` (0 pour un modèle inconnu) ; aucune trame pour un message utilisateur, un `message_start`, un résultat d'outil, ou un message sans `usage`.
  - `ya_history_tests.rs` : chaque réponse rejouée porte son `_yus/usage` ; une ligne sans `usage` n'en porte pas.
  - Squelettes : `ya_usage.rs` (fonctions vides, `allow(dead_code)`), `replay_turns_in`, et les 2 lignes de `mod.rs`.
- Extension, unitaires :
  - `usage.test.ts` : lecture ; somme du tour ; Q-D2 ; Q-D4 dans les deux cas ; `tokenCount` ; infobulle ; cache arrondi vers le bas (100 % seulement si tout est lu du cache) ; contexte avec ou sans fenêtre.
  - `steps.test.ts` : `turnTally`.
  - Squelettes : `src/ya/usage.ts`, `turnTally`, et le type `RequestUsage` dans `src/protocol.ts`.
- e2e factice, avec les scénarios `jetons`, `jetons sans cache` et `jetons miss` de l'agent factice :
  - bilan et infobulle, contexte, barre à 37 %, « Cache 99% », en sombre et en clair ;
  - rien avant le premier tour, ni après une nouvelle conversation ; plus d'anneau ;
  - Mistral : ni « cache » ni « Cache » ;
  - un miss donne « cache 0% » et « Cache 0% » ;
  - un tour sans trame : rien d'inventé.
  - La sonde lit maintenant les attributs (`attrs`, pour les infobulles).
- e2e vrai binaire : le serveur `anthropic-messages` local renvoie un `usage` connu (une cellule, puis la réponse).
  - On attend « 8.1k↑ 70↓ · cache 46% » (sent over 2 requests), « 2% · 4.1k/200k » et « Cache 92% », en direct puis après Restart.
  - Chaque requête est comparée champ par champ aux chiffres du fournisseur.

### 20.8 Décisions de Yusuf (14/12), limite, code

- **5 lignes upstream** (fenêtre lue par le pont) : accordé.
- **Liste sans cache** : Mistral seul.
- **Limite** : chez un compatible OpenAI (`openai-completions`) qui n'enverrait jamais `cached_tokens` (ni `prompt_cache_hit_tokens`), « cache 0% » serait un faux miss. La première fois qu'on utilise un de ces fournisseurs, on le vérifie sur une capture de sa réponse ou dans sa documentation, et on l'ajoute à `NO_CACHE_PROVIDERS` si besoin. La limite est aussi notée dans `docs/fork-changes.md` (section PR D).

**Run rouge** (`09e393e35`, `ya-extension` 49287735603) :
- unitaires : 8 en échec sur 157 ;
- e2e factice : 76/78. Les deux tests des jetons échouent ; « un tour sans trame » passe déjà, et c'est normal ;
- vrai binaire : 23/24, avec `en direct : les chiffres du fournisseur, requête par requête : undefined`.

**Code** :
- Pont :
  - `ya_usage.rs` : `updates` (direct, avec les modèles de la session), `of_event` et `of_message` ;
  - `ya_history.rs` : `replay_turns_in` ; la trame se place après `message_end`, avant les appels d'outils, comme en direct ;
  - lignes upstream, relevées sur le diff : `acp/mod.rs` +2 (après `:23`) et `acp/daemon.rs` +3 (`:411-412`, `:1407`), soit **5 lignes ajoutées, aucune modifiée**.
- Extension :
  - `src/ya/usage.ts` ;
  - `turnTally` (`src/ya/steps.ts`), rendu dans `ya-details.tsx` avec l'infobulle ;
  - `webview/ya-context.tsx`, qui remplit la ligne sous la saisie ;
  - `src/chat.ts` : `turn.requests` et `lastRequest` ;
  - retirés : `Usage`, `meta.usage`, `usageText`, l'anneau (`webview/Usage.tsx`) et l'étape `usage` de `BAR_STEPS` ;
  - `count` passe dans `Chat.tsx`.

**Run rouge, côté Rust** (`ci.yml` 49287735447, shard 3/8) : 1281 tests réussis, 2 en échec, ceux attendus :
- `each_replayed_reply_carries_its_tokens_and_the_window_of_its_model` (`ya_history_tests.rs:808`) ;
- `an_assistant_reply_gives_its_counts_the_window_of_its_model_and_whether_the_cache_is_known` (`ya_usage_tests.rs:47`).
- Les tests négatifs (aucune trame hors réponse d'assistant, Mistral dans la liste) passent déjà, et c'est normal. Clippy est vert sur les squelettes.

### 20.9 Premier run du code (`717da98f2`), deux correctifs

- **ya-extension** 49290203716 : vert (unitaires 157/157, e2e factice 78/78, vrai binaire 24/24 ; `jetons : [{"input":1000,…,"stopReason":"toolUse"},{"input":200,…,"stopReason":"stop"}]`). **ya-build-macos-arm64** 49290193701 : vert.
- **ci** 49290203720 : deux échecs.
  1. `check + clippy (workspace)` : `error: function replay_turns is never used` (`ya_history.rs:293`). Le pont n'appelle plus que `replay_turns_in` ; `replay_turns` (sans modèles) passe sous `#[cfg(test)]`.
  2. `test shard 3/8` : le test upstream `acp_daemon_attached_cancels_mid_turn` (`crates/pa-cli/tests/acp_mode_e2e.rs:911`) exige qu'aucune trame ne parte après un `session/cancel`, hors le `turnStart`. Le `message_end` publié pendant l'annulation donnait une trame `_yus/usage` (`{"input":120,"output":8,…,"stopReason":null,"window":0}`, le moteur scripté). Correctif, sans toucher au test upstream : l'accroche du direct ne publie pas la trame pendant l'annulation (`current.cancelling`).
- **Conséquence pour l'extension (Q-D2)** : la réponse arrêtée d'un tour peut n'avoir pas de trame. Il ne reste alors que les premières réponses, et leur somme serait partielle. `turnTally` exige donc un tour `done`, et un tour arrêté ou en échec n'a pas de jetons au bilan. Test unitaire ajouté : rouge sans le correctif (156/157), vert avec (157/157). La ligne sous la saisie garde la dernière requête reçue avant l'arrêt.
- **Lignes upstream** : `daemon.rs` +4 (`:411-413`, `:1408`), `mod.rs` +2, soit **6 lignes ajoutées**, aucune modifiée. C'est une de plus que les 5 accordées au §20.8, et c'est signalé à Yusuf.
- **Troisième échec du même run** : `test shard 2/8`, `a_resumed_session_replays_its_turns_then_takes_a_prompt` (`crates/pa-cli/tests/ya_acp_resume_e2e.rs:348`, test du fork, ticket 28). Il comparait la liste exacte des trames du rejeu, et le rejeu porte maintenant la trame des jetons de chaque réponse : `left: [… "user_message_chunk", "session_info_update", "tool_call", …, "agent_message_chunk", "session_info_update", "end:done"]`. C'est le comportement voulu. La liste attendue nomme ces trames `usage` (deux), et l'index du `tool_call` passe de 2 à 3.
- `windows cross-check + clippy` : même erreur `replay_turns is never used`.
- **Décision de Yusuf (14/12)** : les 6 lignes upstream sont gardées, avec la garde d'annulation, et `acp_daemon_attached_cancels_mid_turn` n'est pas modifié. L'écart au plan est accepté : un tour arrêté n'a pas de jetons au bilan, ce qui est conforme à Q-D2, et la barre affiche la dernière requête reçue.
- **Runs de `996eb2672`** :
  - `ci` 49293379810 : vert ;
  - `ya-extension` 49293379765 : vert (unitaires 157/157, e2e factice 78/78, vrai binaire 24/24) ;
  - `ya-build-macos-arm64` 49293367555 : vert ;
  - 17 checks requis en succès (`gh pr checks 110 --required`).

### 20.10 Contrôle de Yusuf et merge (14/12)

- **Contrôle conforme** : étapes 1 à 9, en sombre et en clair. Les chiffres sont recoupés : le cache du tour 2 correspond à celui de la dernière requête.
- **Merge** : PR #110, commit `1da3ee99b`, après 17 checks requis verts sur `485737885`.
- **Build macOS de `main`** : run 49299412421.
- **Règle de méthode** : aucun commit de doc sur la branche d'une PR prête à merger, comme `485737885`. Les notes restent en local et vont dans le premier commit de doc suivant, ici celui-ci.
- ~~Note pour la PR « finitions »~~ : l'espacement entre deux tours est traité dans la PR « réflexion visible » (§21.10).
- **Ticket à part** : `docs/tickets/50-cache-miss-direct.md` (constat). Les misses de cache chez OpenAI se voient en direct depuis la PR D.

## 21. Réflexion visible (constat et plan, 14/12, sans code)

L'intention de Yusuf est notée au §17.
- **Pendant le tour**, en Simple comme en Details, le texte de réflexion reçu défile en gris sous la dernière étape.
- **À la fin du tour**, il se replie en « Thought for N s », dépliable.
- **On n'affiche que ce qu'on reçoit.** Sans texte, rien en Simple, et « Thought for N s » en Details.

### 21.1 Ce que le pont reçoit, par fournisseur

Chaque fournisseur range sa réflexion dans un bloc `thinking`. Le moteur transmet trois événements au pont, dans `message_update` / `assistantMessageEvent` (`crates/pa-daemon/src/agent_engine/turn/run_once.rs:496-500`) :
- `thinking_start` ;
- `thinking_delta`, qui porte le texte ;
- `thinking_end`.

Le pont n'en traduit qu'un : `thinking_delta` devient `agent_thought_chunk` (`crates/pa-daemon/src/acp/wire_events.rs:108-111`). Un événement sans texte ne donne rien (`:100-102`). Aucun fournisseur ne renvoie de durée de réflexion. On ne reçoit que le nombre de jetons de raisonnement dans l'usage (Anthropic `stream.rs:707-717`).

**openai-codex (`gpt-6-luna`, le réglage de Yusuf)**
- Le provider demande `reasoning: {effort, summary: "auto"}` (`crates/pa-ai/src/providers/openai_codex_responses/mod.rs:700-711`, `:97-103`). Il demande aussi le raisonnement chiffré (`"include": ["reasoning.encrypted_content"]`, `:667`).
- Notre réglage `reasoningSummary` retire ce `summary` du corps (`crates/pa-core/src/session_engine/ya_request.rs:4-15`, `:579-595`, `:619-625`). Il vaut « off » par défaut depuis la décision du CDC du 15/11 (journal, lignes 64-65), sur le verdict de l'A/B YA-09.
- **Aujourd'hui, on ne reçoit donc aucun texte.** Les items `reasoning` arrivent avec un résumé vide (`openai_responses_stream.rs:556-606`). Le bloc garde l'item chiffré comme signature, pour le renvoyer au modèle.
- En direct, le pont reçoit `thinking_start` et `thinking_end` sans `thinking_delta`, et n'envoie rien.
- Le texte brut (`response.reasoning_text.delta`, `:340-361`) est lu par la couche. Rien ne montre que `gpt-6-luna` l'envoie : dans le bras « auto » du run du 15/11 (mesure plus bas), aucun bloc n'a de texte hors résumé.

**Anthropic (`anthropic-messages`)**
- Dès que l'effort n'est pas « off », la réflexion est activée (`crates/pa-ai/src/providers/anthropic/mod.rs:477-491`).
- La couche demande **toujours** `display: "summarized"`, par défaut (`params.rs:106-129`, `AnthropicThinkingDisplay::Summarized` à `:109-111`). Elle ne prend donc pas le défaut des modèles récents, qui est `"omitted"`.
- **Le texte arrive** par `thinking_delta` (`stream.rs:474-486`). Le pont l'envoie déjà en `agent_thought_chunk`.
- D'après la référence de l'API (compétence `claude-api`, « Thinking display »), `display` ne change que la visibilité. Le raisonnement a lieu et est facturé de la même façon quel que soit le réglage, et la chaîne de pensée brute n'est jamais exposée.
- Un bloc `redacted_thinking` ne produit aucun delta en direct. Il est pourtant gardé dans le transcript avec le texte « [Reasoning redacted] » (`stream.rs:380-395`).
- **À vérifier sur une capture** (un appel réel demande ton accord) : sur Opus 5.5 et Sonnet 5.5, le texte entre deux appels d'outils revient en blocs `thinking` de suivi, vides par défaut d'après la référence. On ne sait pas encore s'ils arrivent résumés quand `display` vaut « summarized ».

**Autres familles** : non regardées en détail. Elles passent par le même `thinking_delta` quand elles ont du texte. Par exemple, les Responses d'OpenAI et d'Azure suivent le même réglage `reasoningSummary` (`ya_request.rs:87`, `RESPONSES_APIS`).

### 21.2 Le résumé d'openai-codex : ce qu'il donne et ce qu'il coûte

**Effet sur la requête : déjà mesuré**, par l'A/B YA-09 du 15/11 (`bench/smoke/ab/ya09-summary-20261115.md`, `gpt-6-luna`, effort high, 60 bras). Pour « auto » contre « off » :
- latence fixe par appel avec raisonnement : **+2,92 s** [+2,24 ; +3,81] ;
- phase agent : **+35 %** (−26,1 % pour « off ») ;
- coût à cache théorique : non distinguable ;
- résolution : non distinguable ;
- taux de cache : 92,4 % contre 92,8 % ;
- préfixe : le prompt système et les tools sont identiques dans les deux bras (`crates/pa-core/tests/prefix_stability.rs:1051`, `:1069`). Seul change le champ `reasoning.summary` du corps de la requête.

**Ce que le résumé donne : mesuré aujourd'hui**, sans appel au modèle, sur les sessions du même run (bras A en « auto », bras B en « off »).

Commande :
```
python3 -I bench/smoke/ab/ya48-reflexion-mesures.py bench/smoke/runs/ab-20261115T153500Z
```
Sortie :
```
bras A (30 lancements) :
  réponses d'assistant 654, dont avec un bloc de réflexion 514
  blocs de réflexion 532, dont avec texte 500
  caractères du texte, blocs avec texte : médiane 29, p90 57, max 114
  parties de résumé par bloc (item chiffré) : médiane 1, p90 2, max 3
  exemple : "**J’inspecte le code.**"
  exemple : "**Inspecting function beginning**"
  exemple : "**Gathering output handle**"
  exemple : "**Awaiting lint notification**"
  exemple : "**Analyzing extracted data**"
  exemple : "**Checking edge dedupe/resolve functions**"
bras B (30 lancements) :
  réponses d'assistant 720, dont avec un bloc de réflexion 555
  blocs de réflexion 576, dont avec texte 0
  caractères du texte, blocs avec texte : —
  parties de résumé par bloc (item chiffré) : médiane 0, p90 0, max 0
```
- Recoupement : les 514 réponses du bras A qui ont un bloc de réflexion correspondent aux 514 réponses du rapport de l'A/B avec `reasoning_tokens` > 0.
- **Avec `gpt-6-luna`, « auto » ne donne qu'un titre court en gras par bloc** : 29 caractères en médiane, 114 au plus. Ce n'est pas le texte qui défile des apps Claude (« l'utilisateur demande… »). En échange, chaque appel avec raisonnement est 2,9 s plus lent.
- Portée : `gpt-6-luna` seulement, sur les 10 tâches du banc du 15/11. Le constat ne vaut pas forcément pour un autre modèle Codex.

**Anthropic** : rien à demander ni à mesurer, le résumé est déjà demandé (§21.1). Son effet sur la latence n'est pas mesuré ici, puisqu'on ne le change pas.

### 21.3 Au rejeu

- **Le texte est dans le transcript.** Chaque bloc `thinking` est gardé avec son texte (résumé Anthropic, ou titre Codex en « auto ») et sa signature. Le rejeu le renvoie en `agent_thought_chunk` (`crates/pa-daemon/src/acp/ya_history.rs:493-496`).
- En « off » chez Codex, le texte est vide : le rejeu n'envoie rien, comme en direct.
- **La durée n'est pas dans le transcript.** Aucun champ ne la porte : le message n'a qu'un `timestamp`, et estimer la durée à partir de lui violerait la règle « rien d'estimé ». Au rejeu, un bloc ne peut donc pas avoir de « Thought for N s ».
- Écart entre direct et rejeu : un bloc `redacted_thinking` ressort « [Reasoning redacted] » au rejeu (`ya_history.rs:493-496` lit son texte), alors qu'il ne montre rien en direct.

### 21.4 L'extension aujourd'hui

- `src/chat.ts:937-972` :
  - `agent_thought_chunk` devient un élément `thought`. Son horloge part au premier morceau de texte ;
  - `settle()` fixe sa durée (`ms`) quand vient l'élément suivant (`:684`, `:902`, `:977`).
- **Pour la réflexion sans texte**, le code repris d'Unharnessed sait ouvrir un bloc avant ses mots (`think()`, « A reasoning block opens: it shows at once, before its words ») et le fermer. Il est appelé sur `meta.thinking {state: "start" | "end", messageId}` (`src/chat.ts:74`, `:1350-1351`), mais notre pont n'envoie jamais cette méta. Ce chemin ne sert donc pas.
- **Details** : `ThoughtStep` (`webview/ya-details.tsx:158-179`) affiche « Thinking 0:03 » pendant la réflexion et « Thought for 6 s » après. La ligne est repliée et s'ouvre au clic, s'il y a du texte. Le texte ne défile pas pendant le tour.
- **Simple** : la réflexion est masquée (`src/ya/steps.ts:274`, `thoughts` absent).

### 21.5 Plan proposé

1. **Pont, début et fin de réflexion** (`_yus/thinking`, module `ya_thinking`, nouveau) :
   - une trame `session_info_update` avec `_meta["_yus/thinking"] = {state: "start" | "end", messageId}` au premier événement de réflexion d'un bloc, puis à `thinking_end` ;
   - le pont en est la source pour tous les fournisseurs, avec ou sans texte ;
   - `thinking_end` part sans attente (`crates/pa-daemon/src/worker/turn.rs:744-747`) ;
   - `thinking_start` est mis en attente par le coalesceur, puis émis au tick (50 ms, `crates/pa-daemon/src/streaming.rs:17`). Si un delta suit dans le même tick, il le remplace (`streaming.rs:71-104`). Le premier événement reçu, start ou delta, marque donc le début, à 50 ms près ;
   - **test rouge d'abord** : avec le provider factice, prouver que `thinking_start` sans delta arrive bien au pont.
2. **Pont, rejeu** : pas de trame start/end, faute de durée. On saute le texte des blocs `redacted` (`ya_history.rs`, fichier du fork), pour que le rejeu montre la même chose que le direct.
3. **Extension, pendant le tour** (Simple et Details) :
   - sous la dernière étape, le texte reçu défile en gris, dans une zone de quelques lignes qui suit la fin du texte ;
   - sans texte : en Details, « Thinking 0:03 » sur `_yus/thinking` start ; en Simple, rien.
   - L'horloge part sur la trame start, et non plus au premier morceau de texte. La durée s'arrête sur la trame end.
4. **Extension, à la fin** : « Thought for N s », dépliable s'il y a du texte. Au rejeu, sans durée, la ligne dit « Thought », et un bloc sans texte n'affiche rien (Q-R4).
5. **Pas de changement de défaut chez openai-codex** sans ta décision (Q-R1). Avec « off », Codex donnera « Thinking 0:03 », puis « Thought for N s » en Details, sans texte.

### 21.6 Lignes upstream, préfixe, coût en direct

- **Lignes upstream, estimation : 4.**
  - `crates/pa-daemon/src/acp/daemon.rs` : +2, un commentaire et l'appel `ya_thinking`, dans le bloc des accroches `ya_*` (`:411-413`), avec la même garde d'annulation que les jetons ;
  - `crates/pa-daemon/src/acp/mod.rs` : +2, la déclaration du module ;
  - aucune dans la couche providers ;
  - si tu choisis « auto » à la Q-R1 : aucune ligne upstream en plus. Le défaut est dans `ya_request.rs`, un fichier du fork.
- **Préfixe : inchangé.** Les trames vont du pont au client seulement. Anthropic demande déjà le résumé. Pour Codex en « off », rien ne change. Avec « auto », seul change le champ `reasoning.summary` du corps de la requête : le prompt et les tools restent identiques (§21.2). Ce serait un changement de requête, signalé comme tel.
- **Coût en direct, estimation** à mesurer sur la forme finale, comme à la PR D :
  - 2 trames par bloc de réflexion, de 250 à 300 octets chacune (comparable à la trame de la PR D, de 320 à 338 octets) ;
  - le bras B du 15/11 compte 576 blocs pour 720 réponses, soit environ 1,6 trame par réponse.

### 21.7 Questions

- **Q-R1, openai-codex** : on garde « off » (pas de texte ; en Details « Thinking » puis « Thought for N s »), ou on passe à « auto » (des titres de 29 caractères en médiane, pour 2,9 s de plus par appel avec raisonnement, mesuré) ? **Je propose de garder « off.** Un interrupteur par session dans l'extension (piste du CDC du 15/11) peut aller dans la PR « finitions ».
- **Q-R2, Simple à la fin du tour** : la réflexion qui avait du texte se replie-t-elle aussi en « Thought for N s » dans Simple, ou disparaît-elle avec les étapes repliées (« See the N steps ») ? **Je propose qu'elle disparaisse** : Simple reste une vue de résultat, et Details garde le détail.
- **Q-R3, plusieurs blocs dans un tour** (environ un par requête avec raisonnement) : une ligne par bloc en Details, entre les cellules comme aujourd'hui, ou une seule ligne qui fait la somme ? **Je propose une ligne par bloc.** Pendant le tour, la zone qui défile ne montre que le bloc en cours.
- **Q-R4, rejeu** : sans durée connue, un bloc avec texte se rejoue « Thought », dépliable, et un bloc sans texte n'affiche rien. D'accord ?
- **Q-R5, mise en forme** : les titres de Codex sont en `**gras**`, et les résumés Anthropic peuvent contenir du Markdown. On affiche du texte brut sans les `**`, ou un Markdown réduit (gras et italique) ? **Je propose le texte brut sans les marques.**

### 21.8 Réponses de Yusuf (14/12) et tests rouges

- **Q-R1** : « off » est gardé chez openai-codex. La mesure du 15/11 donne +2,9 s par appel et +35 % de durée, pour des titres de 29 caractères. Un interrupteur viendra peut-être plus tard, pas dans cette PR.
- **Q-R2** : rien ne disparaît. En Simple, à la fin du tour, chaque réflexion avec texte va dans le repli « See the N steps », à sa place parmi les étapes, en une ligne « Thought for N s » dépliable. Pendant le tour, le texte défile en gris sous la dernière étape.
  - Le compte du repli ne change pas : il ne compte que les cellules (`webview/ya-steps.tsx:103`).
  - Un bloc avec texte après la dernière cellule va en fin de repli.
  - Un tour sans cellule n'a pas de repli, donc pas de ligne de réflexion en Simple.
- **Q-R3** : une ligne par bloc en Details.
- **Q-R4** : accordé. Au rejeu, un bloc avec texte s'affiche « Thought », dépliable, et un bloc sans texte n'affiche rien.
- **Q-R5** : texte brut, sans les marques.
- **Capture réelle Anthropic** : sautée, faute de clé API Anthropic. Yusuf verra les blocs au contrôle manuel, avec sa propre connexion du panneau des fournisseurs, à laquelle Claude ne touche pas. Le script `bench/tools/capture/ya48_thinking_capture.py` reste dans le dépôt pour plus tard. Il a été lancé une fois sans clé : sortie 1 et `Unknown provider "anthropic"`, sans appel réseau.
- **Écart au §21.5** (signalé) : la trame n'a pas de `messageId`. Seul `wire_events` (fichier upstream) connaît l'identifiant des morceaux de texte. L'extension rattache donc au bloc ouvert le premier texte qui suit le début. Le module `ya_thinking` reste sans état. La garde d'annulation est passée en argument (`updates(&event, current.cancelling)`), pour que l'accroche tienne en 2 lignes.

**Tests rouges** (ce commit) :
- **Pont** (Rust) :
  - `ya_thinking_tests.rs` : début et fin d'un bloc ; rien pour un autre événement ; rien pendant une annulation ;
  - `ya_history_tests.rs` : au rejeu, le texte seul, sans les blocs masqués et sans trame de bord ;
  - e2e `ya_acp_resume_e2e.rs` (h) : en direct, un bloc vide donne exactement `start` puis `end` jusqu'au client, et un bloc avec texte donne ses morceaux puis `end` ; rien au rejeu.
- **Extension** :
  - unitaires `test/unit/thinking.test.ts` : `thinkingEdge`, `plainThought`, `liveThought`, et `turnSteps` avec `thoughts: "text"` ;
  - e2e de l'agent factice :
    - pendant le tour, le texte défile en gris sous la dernière étape (Simple et Details) ; un bloc vide ne montre rien en Simple, et « Thinking 0:0N » en Details ;
    - tour fini : une ligne par bloc en Details (le bloc vide ne s'ouvre pas, texte sans marques) ; les blocs avec texte dans le repli de Simple ;
    - « métro fini » : la réflexion est maintenant dans le repli de Simple ;
  - e2e du vrai binaire, provider factice, trois blocs dont un vide entre deux cellules : en direct, puis au rejeu après Restart.
- **Lignes upstream à ce stade** : `crates/pa-daemon/src/acp/mod.rs` +2. Le code ajoutera `daemon.rs` +2, soit 4 au total.

### 21.9 Premier run du code (b14bcd8ca) : deux correctifs, dont un de la PR D

Run `ci` 49307671118 et `ya-extension` 49307671812. Tests unitaires et e2e de l'agent factice verts. Trois échecs :

1. **Début perdu d'un bloc vide** (cette PR) :
   - **Symptôme** : le test du pont h reçoit `["end"]` au lieu de `["start","end"]` (`crates/pa-cli/tests/ya_acp_resume_e2e.rs:718`). L'e2e du vrai binaire échoue pour la même raison : sans début, l'extension ne crée pas le bloc, et Details n'a que 4 lignes.
   - **Cause** : pour un bloc vide, le fournisseur factice envoie un `thinking_delta` vide (`crates/pa-ai/src/providers/faux/mod.rs:442-444`, `:563-585`). Dans le coalesceur, ce delta remplace le `thinking_start` en attente, parce que les deux événements ne sont pas du même genre (`crates/pa-daemon/src/streaming.rs:90-99`).
   - **Correctif**, dans `ya_thinking.rs`, sans ligne upstream : un `thinking_delta` sans texte donne aussi `start`. L'extension ignore un début quand un bloc est ouvert. Le test h compte un début répété une fois.
2. **`acp_daemon_attached_cancels_mid_turn`, correctif de la PR D** :
   - **Symptôme** : une trame `_yus/usage` part après le cancel (`stopReason: null`). C'est le symptôme du §20.9, que la garde de la PR D devait empêcher.
   - **Cause** : la garde lisait `cancelling`. Ce drapeau retombe à la fin de l'arrêt (`crates/pa-daemon/src/acp/daemon.rs:948`), parfois avant que la fin de la réponse arrêtée soit traitée. Le test passe ou non selon l'ordre d'arrivée, d'où le vert de la PR D.
   - **Correctif** : la garde lit `turn.cancelled`. Ce drapeau est posé en même temps que `cancelling` (`:887`, `:901`, `:2050-2052`) et reste vrai jusqu'à la libération du tour (`:1556`, `:1563-1584`), juste avant la réponse au prompt. La même garde couvre les jetons et les bords de réflexion.
   - **Lignes upstream** : aucune en plus. Le bloc du fork passe de 5 à 5 lignes, et la PR reste à 4 lignes nettes.
   - **Décision de Yusuf (14/12)** : garde sur le tour seul, sans test rouge déterministe. La garde est écrite en ligne dans la boucle d'événements de `run_daemon_attached_acp_mode`, et aucun test ne peut y forcer l'ordre sans un démon réel. Une fonction du fork testable aurait coûté une ligne upstream de plus.
   - **Preuve** : le test upstream, inchangé, et le nouveau test i (`ya_acp_resume_e2e.rs`). Celui-ci vérifie qu'aucun jeton n'est publié entre le cancel et la réponse, et que le tour suivant, normal, garde les siens.
3. **Rouge du pont** : les 8 shards de tests du run rouge (49306463091, 435210ddb) avaient été annulés par le push du code. Ils ont été relancés une fois, sans push, après la fin du `ci` de b14bcd8ca. La relance est notée sur la PR #111.

Diagnostic de l'e2e du vrai binaire (test seulement) : en cas d'échec, le message donne les lignes affichées et les éléments du tour.

### 21.10 Contrôle de Yusuf (14/12) et deux corrections

**Conformes** :
- le texte qui défile pendant le tour (Opus) ;
- « Thought for N s », dépliable sur le texte brut ;
- les lignes sans texte chez Luna, entre les étapes ;
- Stop pendant une réflexion ;
- le rejeu ;
- le correctif de la PR D.

**Corrections**, avec un test rouge chacune :

1. **Réflexion faite après la dernière cellule** :
   - **Constat** : en Details, elle s'affichait sous la ligne de bilan, entre le bilan et la bulle, parce que `turnSteps(…, { thoughts: true })` s'arrêtait à la dernière cellule. Elle reste maintenant dans la liste des étapes, au-dessus du bilan, comme les autres.
   - **Simple** : elle était déjà dans le repli, en dernière étape. Le test le vérifie, au-dessus de la bulle de l'agent.
   - **Tour sans cellule** : rien ne change. Il n'a ni liste ni bilan, et sa réflexion reste visible à part.
   - **Tests** : unitaire `test/unit/thinking.test.ts` ; e2e « tour fini » (une seule liste, dernière réflexion au-dessus du bilan, puis au-dessus de la bulle en Simple).
2. **Espacement**, sorti de la note « finitions » du §20.10 :
   - **Constat** : la lune de la bulle de l'agent dépasse de 4u sous la bulle (`ya-screen.css`, `.ya-answer-moon`, `bottom: -4u`), et la réponse n'a que 4u de marge basse (`ya-logo.css`, `.ya-reply`). La bulle utilisateur suivante touchait donc presque la lune.
   - **Correctif** : un tour qui suit un autre tour prend 22u de padding haut. C'est la hauteur de la ligne du nom de l'agent, déjà dans le design. Il reste 22u sous la lune et 26u sous la bulle ou les rangées de fichier.
   - **Premier essai** (a5b9541b7) : une marge haute de 22u. Elle fusionnait avec les 4u de marge basse de la réponse, au lieu de s'y ajouter. Après un tour sans fichier, la lune n'avait plus que 17,1 px au-dessus du message suivant, pour 17,9 px attendus (run `ya-extension` 49324351546). D'où le padding.
   - **Test rouge** (c9a7a1970) : e2e, au moins 20 px de la maquette (rapportés à la police de VS Code) entre la fin d'un tour (bulle, lune et rangées de fichier comprises) et la bulle utilisateur suivante, après un tour avec fichiers et après un tour sans, en Simple et en Details. Il était rouge avec 3,6 px (run 49323298577).
   - **Preuve de l'écart : le contrôle manuel de Yusuf** (exception à la méthode, décision du 14/12). Le test mesuré n'a pas tenu : avec le padding, les rangées de fichier du premier tour sortent de la vue (« délai dépassé : 1 « .turn .ya-files » à l'écran », run 49346491054). Le test est gardé pour ce qu'il vérifie : trois tours à la suite, le premier avec ses rangées de fichier, chacun avec sa bulle et sa lune, en Simple et en Details. Il ne mesure pas l'écart.
   - **Même run (`ci` 49346491006)** : `a_rewind_then_a_prompt_continues_from_before_the_prompt` a échoué, sans lien avec cette PR (message `[python-skills-unavailable]` dans une seule des requêtes). Le constat est au ticket 51. Le push suivant sert de relance unique, par décision de Yusuf.

**Merge** (14/12) : contrôle de Yusuf conforme (réflexion après la dernière cellule à sa place, en Details et dans le repli de Simple ; espacement entre les tours, en sombre et en clair). La PR #111 est fusionnée (`7aba4d53a`), avec les 17 checks requis verts sur `d85023428`.

## 22. Logos des fournisseurs : constat et plan (sans code)

### 22.1 Où s'affiche le bouche-trou aujourd'hui

`webview/logos.tsx:1-51` est un bouchon du ticket 24 (PR I). Les exports sont ceux du fichier d'Unharnessed, mais rien n'est dessiné : chaque composant affiche l'initiale du nom en gras (`styles.css:235`), et `McpLogo` le texte « MCP ».

| Endroit | Composant | Ce qui s'affiche |
| --- | --- | --- |
| Pastille du modèle, sous la saisie (`Composer.tsx:1004`) | `ProviderLogo` | « A » ou « C »… avant le nom du modèle ; la pastille garde 72 px au moins avec son logo (`ya-screen.css:451`) |
| Settings, modèle par défaut (`Settings.tsx:573`) | `ProviderLogo` | l'initiale avant le nom du modèle |
| Menu des modèles (`models.tsx:93`) | `ProviderAvatar` (`model-badge`) | l'initiale du fournisseur sur chaque ligne |
| Providers, serveur local (`Providers.tsx:259`) et fournisseurs (`:346`) | `ProviderAvatar` (`badge`, rond de 28 px, `ya-settings.css:208-218`) | l'initiale, avec le point vert « connecté » (`is-on`) |
| Settings, MCP : services (`SettingsMcp.tsx:249`), serveurs (`:487`), en-tête (`:423`) | `ServiceAvatar`, `McpLogo` | l'initiale, ou « MCP » |

Des styles attendent déjà une marque : `.badge.is-brand .logo` (14 px × `--ya-mark`, `ya-settings.css:309-313`), `.logo.is-letter` (`:304-307`) et `--ya-mark: 1` (`ya-tokens.css:81-82`).

**Écart avec la maquette** : dans `docs/design/design-mixed/MixedDone.dc.html`, la pastille du modèle montre un point d'état de 6 px puis le nom (« gpt-6-luna »), sans marque de fournisseur.

**Défaut du bouche-trou** : l'initiale trompe. « ChatGPT Plus/Pro (Codex Subscription) » donne « C », comme Claude le ferait, et « Anthropic (Claude Pro/Max) » donne « A ».

### 22.2 Les fournisseurs du catalogue

La liste du panneau vient de `crates/pa-cli/src/provider_login.rs` :
- **4 connexions par abonnement** (`:18-23`) : anthropic (Claude Pro/Max), github-copilot, openai-codex (ChatGPT Plus/Pro), xai.
- **31 fournisseurs par clé** (`:26-63`) : anthropic, amazon-bedrock, azure-openai-responses, cerebras, cloudflare-ai-gateway, cloudflare-workers-ai, deepseek, fireworks, google, google-vertex, groq, huggingface, kimi-coding, mistral, minimax (et -cn), moonshotai (et -cn), opencode, opencode-go, openai, openrouter, prime-agent-traces, prime-inference, vercel-ai-gateway, xai, zai, xiaomi et ses trois plans.
- **Autres lignes** : les serveurs locaux (Ollama et autres) et les services MCP.

### 22.3 Règles des marques (pages officielles lues le 14/12, rien téléchargé)

| Fournisseur | Source officielle | Usage par un tiers dans une interface | Recoloration en une couleur (`currentColor`) |
| --- | --- | --- | --- |
| OpenAI | [openai.com/brand](https://openai.com/brand/) ; fichiers par un lien « Download logos » ; demandes à partnercomms@openai.com | « Use the logo only when it directly relates to OpenAI services », mais « Use the logo without permission » figure dans les interdits : il faut une permission. Interdit aussi de laisser croire à un partenariat, et la marque ne doit pas dominer celle de l'app. | « Use the logo exactly as provided », « DON'T add any colors to the Blossom ». La version monochrome n'est pas traitée explicitement : seuls les fichiers fournis sont sûrs. |
| Anthropic | [anthropic.com/legal/trademark-guidelines](https://www.anthropic.com/legal/trademark-guidelines) ; l'image est fournie par Anthropic sur demande | « only in materials we approve beforehand » : approbation préalable obligatoire. Pas de relation sous-entendue. | **Interdite** : « No alterations of our trademarks (changes to color, font, proportion, or otherwise) ». |
| GitHub (Copilot) | [brand.github.com](https://brand.github.com/foundations/logo) | « without GitHub's prior written permission », avec un cas « Show integration » mal délimité | noir, blanc (parfois gris ou vert) seulement, et « Do not modify… changing the color » ; le logo Copilot seul est déprécié |
| Mistral | [mistral.ai/brand](https://mistral.ai/brand) ; kit `Mistral_Brandkit_2026.zip` (non téléchargé) | « Partners and collaborators are welcome to use our brand » ; aucune approbation demandée, mais l'usage dans un logiciel n'est pas cité | variantes noire et blanche officielles ; « Do not recolor », « Do not use a frame » (le rond des badges pourrait compter comme cadre) |
| Google (Gemini) | page de marque derrière une inscription ([partnermarketinghub.withgoogle.com](https://partnermarketinghub.withgoogle.com/brands/google/overview/)) | règles non lisibles sans compte | non lisible |
| xAI | x.ai refuse la lecture automatique (403) | non vérifié | non vérifié |
| DeepSeek, OpenRouter | aucune page de marque trouvée (deepseek.com, son organisation GitHub, openrouter.ai) | rien d'écrit | rien d'écrit |
| Autres (Groq, Cerebras, Fireworks, Moonshot, MiniMax, Z.ai, Xiaomi, passerelles…) | non cherchés à ce stade | à faire fournisseur par fournisseur | idem |

**Simple Icons** (SVG sous CC0) ne règle pas la question. CC0 couvre le dessin, pas la marque, et son avertissement le dit : « We ask that our users seek the correct permissions to use the icons relevant to their project » ([DISCLAIMER.md](https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md)). La présence des icônes de ces marques n'a pas pu être vérifiée (le site se rend en JavaScript, et le fichier de données a répondu 404).

**Conclusion** : aucune page ne permet clairement à une extension tierce, non affiliée, d'afficher ces logos. Un rendu en `currentColor` est interdit chez Anthropic, et contraire à « exactly as provided » chez OpenAI et à « Do not recolor » chez Mistral et GitHub.

### 22.4 Plan proposé

1. **Pas de marque tierce dans cette PR.** Des icônes neutres dessinées à la main remplacent l'initiale, selon les règles de `webview/icons.tsx:1-3` : grille 24, trait 1,25, bouts ronds, sans remplissage, `currentColor`, et pas de clichés d'IA. Elles suivent le type de ligne, pas la marque :
   - fournisseur hébergé : un glyphe neutre, à dessiner ;
   - serveur local : `IconComputer` (existe) ;
   - service ou serveur MCP : `IconPlug` (existe) ;
   - le nom du fournisseur reste écrit en texte partout où il l'est déjà, ce qui est l'usage nominatif.
2. **Rendu** :
   - monochrome en `currentColor`, en `--ya-text-2` dans la pastille et le menu, en `--ya-text` dans les ronds de 28 px ;
   - 13u dans la pastille du modèle, à côté du nom : la taille des icônes d'étape de la variante A, pour une pastille de 26 px au texte de 12u ;
   - 14 px × `--ya-mark` dans les ronds de Providers et Settings (le style existe) ;
   - sombre et clair suivent la couleur du texte, sans fichier par thème.
3. **Plus tard, pour les marques** : seulement avec une permission écrite, que Yusuf demande (OpenAI : partnercomms@openai.com ; Anthropic : marketing@anthropic.com), et avec les fichiers officiels tels quels (noir en clair, blanc en sombre), jamais recolorés.
4. **Tests** (rouges d'abord) :
   - unitaires : le glyphe de chaque type de ligne, et aucune initiale ;
   - e2e factice : la pastille du modèle, le menu, Providers et MCP montrent un SVG en `currentColor`, aux tailles ci-dessus, en sombre et en clair, sans initiale.

### 22.5 Préfixe

Aucun impact. Seule la webview change (`logos.tsx`, styles). Rien ne change dans le pont, le prompt système, les définitions de tools ou les requêtes au modèle.

### 22.6 Note pour la publication (YA-16)

Avant de distribuer l'extension, il faudra revérifier :
- **les pages de marque** du §22.3, qui changent (dates de lecture à refaire) ;
- **les glyphes** (décision du 14/12, §22.8) : pictogrammes originaux, aucun logo ni dérivé. Avant publication, revérifier qu'aucun ne ressemble à un logo existant (celui du fournisseur ou un autre), et que les couleurs, choisies proches des marques, ne sont pas des couleurs déposées ; sinon, les écarter ;
- **les permissions écrites** de chaque marque si des logos tiers ont été ajoutés entre-temps (aucun à ce jour) ;
- **une notice** dans le README et la page du Marketplace : « Les noms de fournisseurs et de modèles sont des marques de leurs propriétaires ; yusAgent n'est ni affilié ni approuvé par eux » ;
- **les règles de nommage** : ni « GPT » ni nom de modèle dans le nom de l'extension, de l'éditeur ou des captures du Marketplace (règle d'OpenAI) ; pas de « Claude » dans le nom ;
- **les captures d'écran** du Marketplace : aucune marque tierce mise en avant ;
- **la provenance** des icônes livrées dans le .vsix : toutes dessinées à la main (`icons.tsx`, et les glyphes de `docs/design/fournisseurs/glyphes.html`) ; si une icône vient un jour d'un paquet, sa licence et sa notice vont dans le .vsix.

### 22.7 Questions

- **Q-L1** : neutre pour tous dans cette PR (je le propose), les marques plus tard avec permission ? Ou les fichiers officiels d'OpenAI et de Mistral dès maintenant, tels quels, un par thème ? Dans ce cas, OpenAI demande quand même une permission.
- **Q-L2** : les glyphes par type de ligne (hébergé, local, MCP) ? Ou un glyphe distinct par famille d'accès (abonnement, clé, passerelle) ?
- **Q-L3** : la pastille du modèle : un glyphe neutre de 13u avant le nom, comme tu le demandes ? Ou le point d'état de 6 px de la maquette ?

### 22.8 Décisions de Yusuf (14/12)

- **Q-L1** : pas de logos de marque. Chaque fournisseur a son propre glyphe, original, dans l'univers d'Uydu. La planche validée fait référence : `docs/design/fournisseurs/glyphes.html`, commitée avec la PR, qui donne le SVG et la couleur de chaque glyphe.
  - Le trait : contour 1,6, remplissage léger, grille de 24.
  - Une seule couleur par fournisseur, adoucie, proche de la marque ; « encre » désigne la couleur du texte du thème.
  - Les glyphes : Anthropic (Terre), OpenAI et openai-codex (Lune pleine), Mistral (comète), Google (étoile binaire), DeepSeek (galaxie), Kimi et Moonshot (fusée et Lune), xAI (trou noir), GitHub Copilot (vaisseaux en formation), OpenRouter (station relais), serveurs locaux (planète au drapeau), MCP (constellation).
  - Un fournisseur sans glyphe prend la station relais, en encre.
- **Q-L2** : remplacée par Q-L1 (un glyphe par fournisseur, plus les deux génériques, local et MCP).
- **Q-L3** : dans la pastille du modèle, le glyphe du fournisseur à 13u avant le nom, à la place de l'initiale.
- Le §22.4 (icônes neutres par type de ligne) est donc remplacé par ce qui suit.

**Correspondance entre identifiants et glyphes** (identifiants de `crates/pa-cli/src/provider_login.rs:18-63`) :

| Glyphe | Identifiants | Couleur (planche) |
| --- | --- | --- |
| Terre | `anthropic` | `#E0896B` |
| Lune pleine | `openai`, `openai-codex` | encre |
| Comète | `mistral` | `#F2A93B` |
| Étoile binaire | `google`, `google-vertex` | `#7AA7F5` |
| Galaxie | `deepseek` | `#6F86FF` |
| Fusée et Lune | `moonshotai`, `moonshotai-cn`, `kimi-coding` | `#4FBDE3` |
| Trou noir | `xai` | encre |
| Vaisseaux | `github-copilot` | encre |
| Station relais | `openrouter` | encre |
| Planète au drapeau | tout serveur local (`Provider.local`) | encre |
| Constellation | les services et serveurs MCP, et l'en-tête MCP | encre |
| Repli | tous les autres (`azure-openai-responses`, `amazon-bedrock`, `groq`, `cerebras`, `fireworks`, `zai`, `minimax`, `xiaomi*`, passerelles, `prime-inference`…) | encre |

**Points relevés sur la planche** (à trancher, Q-L4 et Q-L5) :
- **Le repli est identique à OpenRouter.** La station relais en encre est aussi le glyphe d'OpenRouter : un fournisseur inconnu se lirait « OpenRouter ». Proposition : un repli à part, dans le même trait, par exemple un satellite simple (un corps et deux panneaux ; *uydu* veut dire satellite), en encre. Je le dessine sur la planche pour validation avant de le coder.
- **Contraste en thème clair.** Mesuré avec la formule de luminance WCAG (commande Python, couleur contre fond, `#1f1f1f` sombre, `#ffffff` clair) :

  | Glyphe | Sombre | Clair |
  | --- | --- | --- |
  | Anthropic | 6,25 | 2,64 |
  | Mistral | 8,25 | 2,00 |
  | Google | 6,81 | 2,42 |
  | DeepSeek | 5,13 | 3,22 |
  | Kimi | 7,63 | 2,16 |

  En clair, quatre des cinq couleurs sont sous 3:1. Le nom du fournisseur est toujours écrit à côté, et le glyphe est décoratif (`aria-hidden`), donc le critère WCAG 1.4.11 ne s'applique pas strictement. Mais la comète de Mistral, à 2:1 sur blanc, pâlit. Proposition : en thème clair, la même teinte assombrie (`color-mix` avec l'encre, par exemple 25 %). Sans validation, je garde les couleurs de la planche telles quelles dans les deux thèmes.

**Tailles** :
- 13u dans la pastille du modèle (Q-L3) ;
- 16 px dans le menu des modèles ;
- 17 px dans les ronds de 28 px de Providers et MCP, comme sur la planche. Le style `is-brand` (14 px × `--ya-mark`, `ya-settings.css:309-313`) passe à 17 px.

### 22.9 Favoris : constat (sans code)

**D'où vient la liste du sélecteur**
- **Le pont** construit l'option ACP `model` à partir de tous les modèles « disponibles » (`crates/pa-daemon/src/acp/config_options.rs:94-136`), sans aucun filtre de pertinence. Le modèle courant est toujours ajouté (`:116-120`), et le nom envoyé est `"{nom} ({fournisseur})"` (`:133`).
- **« Disponibles »** veut dire tous les modèles du registre dont le fournisseur a une authentification (`crates/pa-core/src/models/registry.rs:214-226`, appelé par `crates/pa-daemon/src/state_getters.rs:270-285`).
- **Le registre** lit le catalogue vivant de Prime : `MODEL_CATALOG_URL`, `crates/pa-models/src/fetch.rs:9-10`, mis en cache dans `~/.yusagent/models/provider-model-catalog.v1.json`.
- **Le cache local** (récupéré le 14/12 à 19:04 UTC) compte 1 369 modèles. Exemples : openai-codex 20 (de `gpt-5.1` à `gpt-6.2-sol`), openai 48 (jusqu'à `gpt-4`, `o1`), anthropic 18, github-copilot 43, openrouter 326. Commande : lecture du cache en Python, aucun accès réseau.
- **L'extension** lit l'option telle quelle (`src/session.ts:154-185`, `choice()` `:178-182`). Elle passe ensuite par un seul composant, `ModelList` (`webview/models.tsx:12-127`), qui affiche tous les choix triés par fournisseur, celui du modèle courant en premier (`:163-182`), avec une recherche.

**Ce que ça touche**
- **Composer** : `ModelMenu` (`webview/Composer.tsx:1031-1054`), le sélecteur de la pastille.
- **Settings** : `ModelRow` (`webview/Settings.tsx:531-600`), le réglage `auxiliaryModel`, qui utilise le même `ModelList`.
- **Le pont : rien.** La liste complète reste envoyée, et le filtrage se fait dans la webview. Pas de nouveau binaire.
- **Upstream** : aucun fichier touché (webview, `package.json` et tests de l'extension sont du fork).
- **Préfixe : aucun impact.** La liste du sélecteur n'entre ni dans le prompt système ni dans les définitions de tools. Choisir un modèle passe toujours par le même `session/set_config_option`.

**À ne pas réutiliser : `enabledModels`** (réglage upstream, `crates/pa-core/src/settings/types.rs:366`). C'est le « scope » des modèles : il est résolu à la création de la session (`crates/pa-daemon/src/worker/create.rs:398-424`), puis passé à `configure_startup_scope`, et il change donc le comportement de l'agent. Les favoris doivent rester un réglage d'interface, séparé.

**Proposition**
1. **Le sélecteur affiche les favoris disponibles**, groupés par fournisseur.
   - Un en-tête par groupe : glyphe et nom du fournisseur. Le groupe du modèle courant vient en premier.
   - Sous les groupes, une ligne « All models… ».
   - Le modèle courant est toujours là, même s'il n'est pas favori, dans le groupe de son fournisseur.
   - Le nom affiché perd le suffixe ` (fournisseur)`, devenu redondant sous l'en-tête. C'est un changement d'affichage seulement : la valeur envoyée ne change pas.
2. **« All models… »** ouvre, dans le même menu, tout le catalogue avec la recherche actuelle et une étoile par ligne.
   - Cliquer l'étoile ajoute ou retire le favori sans fermer le menu ; cliquer la ligne choisit le modèle.
   - Un retour (← ou Échap) revient aux favoris.
   - Une recherche tapée dans la vue des favoris cherche dans tout le catalogue, sinon un non-favori serait introuvable sans passer par « All models… ».
3. **Serveurs locaux** : leurs modèles sont toujours affichés. L'utilisateur les a ajoutés lui-même, et ils sont peu nombreux.
4. **Settings** (`auxiliaryModel`) : même composant, donc même comportement (favoris, puis « All models… »).
5. **Stockage (Q-F1)** : je propose un réglage VS Code `yusagent.favoriteModels`, une liste de `fournisseur/id` (la même clé que `Settings.tsx:556`), en portée utilisateur.
   - Absent, il vaut la liste par défaut. Dès la première étoile, la liste entière est écrite.
   - Inconvénient : un utilisateur qui a modifié ses favoris ne reçoit plus les nouveaux défauts d'une version future.
   - Autre choix : une clé dans les réglages globaux de l'agent, avec la liste du pont (`crates/pa-daemon/src/acp/ya_resources/settings.rs:53-71`). Il faudrait alors un nouveau type et un binaire, pour un réglage que l'agent n'utilise pas.
6. **Favoris par défaut (Q-F2)** : une liste explicite dans le fork (`src/ya/favorites.ts`), avec les identifiants du catalogue du 14/12.

| Fournisseur | Favoris par défaut |
| --- | --- |
| `anthropic` | `claude-haiku-5-5`, `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5` (ta liste) |
| `openai-codex` | `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6-luna` (le dernier de chaque famille) |
| `openai` | les mêmes quatre |
| `github-copilot` | `claude-opus-5.5`, `claude-sonnet-5.5`, `claude-haiku-5.5`, `claude-fable-5.2`, `gpt-6.2-sol`, `gpt-6.2-astra` |
| `google` | `gemini-4-argon`, `gemini-4-carbon`, `gemini-4-hydrogen`, `gemini-4-neon`, `gemini-3.8-flash` |
| `mistral` | `mistral-large-4`, `mistral-medium-3.5`, `devstral-2512` |
| `deepseek` | `deepseek-v4-pro`, `deepseek-v4-flash` |
| `moonshotai` | `kimi-k3.1-pro`, `kimi-k3` |
| `kimi-coding` | `k3.1-pro`, `kimi-for-coding` |
| `xai` | `grok-4.7`, `grok-build-0.1` |
| `zai` | `glm-5.3`, `glm-5.3-flash` |
| `openrouter` | les alias qui suivent les sorties : `~anthropic/claude-opus-latest`, `~anthropic/claude-sonnet-latest`, `~openai/gpt-latest`, `~google/gemini-pro-latest` |
| autres | aucun : leurs modèles passent par « All models… » |

   Un favori absent du catalogue (modèle retiré, fournisseur non connecté) ne s'affiche pas et reste dans la liste.

**Tests rouges prévus** (après validation)
- **Unitaires** : les favoris par défaut ; le filtrage, avec le modèle courant non favori gardé ; le groupement par fournisseur ; la recherche sur tout le catalogue ; l'étoile qui écrit `yusagent.favoriteModels` ; un favori inconnu ignoré.
- **e2e factice** : le sélecteur ne montre que les favoris et « All models… » ; l'étoile ajoute un favori, qui apparaît au retour ; le modèle courant non favori reste visible.
- **Glyphes** :
  - unitaires : la correspondance du tableau du §22.8, le repli, aucune initiale ;
  - e2e : un SVG dans la pastille (13u), le menu et Providers, sans initiale, avec la couleur de la planche ou l'encre, en sombre et en clair.

### 22.10 Questions

- **Q-L4** : le repli à part, un satellite en encre dessiné sur la planche avant le code ? Ou la station relais, identique à OpenRouter ?
- **Q-L5** : en thème clair, assombrir les cinq couleurs (`color-mix` avec l'encre, 25 %) ? Ou les garder telles quelles ?
- **Q-F1** : les favoris dans un réglage VS Code (`yusagent.favoriteModels`, sans binaire), ou dans les réglages de l'agent (pont et binaire) ?
- **Q-F2** : la liste des favoris par défaut ci-dessus, à corriger ou à valider ?
- **Q-F3** : Settings (`auxiliaryModel`) : le même sélecteur à favoris ? Ou tout le catalogue, comme aujourd'hui ?

### 22.11 Décisions du 14/12 (suite) et code

**Réponses de Yusuf au §22.10** :
- **Q-L4** : un repli à part, mais pas un satellite, qu'on confondrait avec Uydu : une étoile simple en encre, dans le style de la planche. Elle est ajoutée à la planche et sera validée au contrôle.
- **Q-L5** : en thème clair, chaque couleur reçoit 25 % d'encre, avec au moins 3:1 sur blanc.
- **Q-F1** : réglage VS Code `yusagent.favoriteModels`, sans binaire. Il ne garde que les ajouts et les retraits par rapport aux défauts, pour que les nouveaux défauts d'une version suivante arrivent quand même.
- **Q-F2** : le principe est validé.
- **Q-F3** : le même sélecteur à favoris pour `auxiliaryModel`.

**Couleurs claires (Q-L5)** :
- Elles sont figées en hexadécimal, calculées avec l'encre de la planche (`#0E0E10`). Contraste sur blanc, avec la formule de luminance WCAG ; commande Python, et le test `test/unit/glyphs.test.ts`, qui refait le calcul :

  | Glyphe | Sombre | Clair | Contraste sur blanc |
  | --- | --- | --- | --- |
  | Anthropic | `#E0896B` | `#AC6A54` | 4,25 |
  | Mistral | `#F2A93B` | `#B98230` | 3,33 |
  | Google | `#7AA7F5` | `#5F81BC` | 3,93 |
  | DeepSeek | `#6F86FF` | `#5768C3` | 5,03 |
  | Kimi | `#4FBDE3` | `#3F91AE` | 3,57 |

- **Écart signalé** : un `color-mix` avec l'encre du thème aurait suivi le thème, mais avec l'encre de Light Modern (`#3B3B3B`), Mistral tombe à 2,89. D'où les valeurs figées.
- Le fond du panneau de VS Code en clair n'est pas forcément blanc (Light Modern : `#F8F8F8` pour la barre latérale) ; la mesure demandée est sur blanc.

**Favoris par défaut, liste finale (Q-F2)** (`src/ya/favorites.ts`, catalogue du 14/12) :

| Fournisseur | Favoris |
| --- | --- |
| `anthropic` | `claude-haiku-5-5`, `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5` |
| `openai-codex` | `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6-luna` |
| `openai` | `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6-luna` |
| `github-copilot` | `claude-opus-5.5`, `claude-sonnet-5.5`, `claude-haiku-5.5`, `claude-fable-5.2`, `gpt-6.2-sol`, `gpt-6.2-astra` |
| `google` | `gemini-4-argon`, `gemini-4-carbon`, `gemini-4-hydrogen`, `gemini-4-neon`, `gemini-3.8-flash` |
| `mistral` | `mistral-large-4`, `mistral-medium-3.5`, `devstral-2512` |
| `deepseek` | `deepseek-v4-pro`, `deepseek-v4-flash` |
| `moonshotai` | `kimi-k3.1-pro`, `kimi-k3` |
| `kimi-coding` | `k3.1-pro`, `kimi-for-coding` |
| `xai` | `grok-4.7`, `grok-build-0.1` |
| `zai` | `glm-5.3`, `glm-5.3-flash` |
| `openrouter` | `~anthropic/claude-opus-latest`, `~anthropic/claude-sonnet-latest`, `~openai/gpt-latest`, `~google/gemini-pro-latest` |

**Tests rouges** (commit `18eb8595d`, run `ya-extension` 49370268727) :
- **Unitaires** : les 11 nouveaux tests en échec sur leurs assertions (`not ok 82` à `92`). Le test Q-L5, qui passait à vide avec le bouchon, a été rendu exigeant avant le commit : il doit trouver les cinq couleurs.
- **e2e** : les 3 nouveaux tests en échec. Glyphes : `'A' !== ''` (initiale dans la pastille). Favoris : les 6 modèles avec leur suffixe au lieu des 4 favoris. Settings : même constat.
- **Un quatrième échec, collatéral** : `authentification (ticket 40, X5, test 12)`. Ce test réutilise la conversation laissée par le test précédent ; avec le scénario `catalogue`, le fournisseur est Anthropic et non Capture. Les trois nouveaux tests remettent maintenant le scénario par défaut en sortant (`defaultScenario`).

**Code** :
- `src/ya/glyphs.ts`, généré depuis la planche ; `webview/logos.tsx` (le glyphe, en `currentColor`) ; `webview/ya-models.css` (couleurs, tailles, menu).
- `src/ya/favorites.ts` (défauts, changements, groupes, nom sans suffixe) ; `src/ya/favorite-settings.ts` (réglage, écritures en file) ; `webview/ya-favorites.ts` (état de la page) ; `webview/models.tsx` (le sélecteur).
- `src/protocol.ts` et `src/view.ts` : messages `yaFavorites` et `yaFavorite`. `package.json` : le réglage, en portée `application`.
- Webview `icons.tsx` : `IconStar`, l'étoile des lignes, dessinée à la main.

**Écarts au plan, signalés** :
- **Glyphe des lignes.** Dans la vue des favoris, le glyphe est dans l'en-tête du fournisseur et n'est plus répété sur chaque ligne, pas plus que le nom du fournisseur. Les deux restent sur les lignes de « All models… » et de la recherche. Le test e2e des glyphes, écrit au commit rouge, a été ajusté en conséquence : il vérifie les en-têtes, puis les badges de « All models… ».
- **Nom sans suffixe.** Le nom sans ` (fournisseur)` s'applique aussi à la pastille du modèle et à la ligne du réglage dans Settings, pas seulement au menu.
- **Recherche.** La recherche dans tout le catalogue n'a pas de test e2e (la sonde ne tape que dans la zone de message). Elle réutilise la recherche existante (`matching`).

Préfixe : aucun impact, confirmé. Pas de changement du pont, ni du prompt système, ni des définitions de tools ; aucun fichier upstream.

### 22.12 Contrôle du 14/12 (.vsix 49372230479)

**Conformes** : les glyphes dans la pastille et dans Providers, les groupes par fournisseur.

**Corrections, avec un test rouge** (e2e, commit `6579e8cbb`) :
1. **Glyphe sur chaque ligne.** Le glyphe revient sur chaque ligne de modèle, aussi dans la vue des favoris, en plus de l'en-tête du groupe. L'écart au plan du §22.11 est annulé.
2. **Modalités.** Défaut corrigé : « Claude Fable 5.2Input ⊤ 🖼 », le libellé « Input » collé au nom.
   - Les petites icônes de modalités restent, en gris (`--ya-faint`), à 8 px du nom.
   - « Input: text, image » n'est plus à l'écran : c'est l'infobulle, l'attribut natif `title`, faute de rendu pour `data-tip` dans la page, et un texte réservé aux lecteurs d'écran (`.ya-sr-only`).

**Rappel de Yusuf** : toute relance d'un job demande son accord, même pour une panne de runner (relance de `secret guard (macos-15)`, run 49372230425). Cette relance attendait encore un runner quand le push du test rouge l'a annulée.

**Contrôle de Yusuf du 15/12** (.vsix 49378943509, commit `b10a877fd`) : conforme. Glyphe sur chaque ligne et dans les en-têtes, modalités grises sans « Input » visible (infobulle), étoile dans « All models… », recherche dans tout le catalogue, sélecteur de Settings, thème clair.
- **Preuve du rouge des modalités : par ce contrôle manuel** (décision de Yusuf du 15/12). Le run rouge du commit `6579e8cbb` s'est arrêté à sa première assertion (glyphe des lignes) : les assertions des modalités n'y ont pas tourné.
- CI : `secret guard (macos-15)` sans runner sur `b10a877fd` (run 49378943430, job 151971985691, 0 étape, annulé après 15 min). Relance unique autorisée par Yusuf, notée dans la PR : verte. 17 checks requis verts, PR #112 fusionnée (`bc7ee1ffd`).
- Build macOS de `main` relancé : run 49506403711, vert, binaire `0.10.2-continuous.bc7ee1ffd…` (`install-bin.sh 49506403711 bc7ee1ffd7fe75efe825ebe000c04a526874273e`).

## 23. PR « finitions » : constat et plan (15/12, sans code)

Dernière PR du ticket 48. Branche `ya-48-finitions`, depuis `main` à `bc7ee1ffd`.

### 23.1 Retour en arrière sous la bulle : visible au survol

- **Aujourd'hui** : le bouton (horloge, `IconHistory`) est toujours affiché sous chaque message de l'utilisateur qui peut être repris (`webview/ya-restore.tsx:11-25`, posé par `webview/Chat.tsx:273`). Sa ligne `.ya-restore-row` n'a aucune règle de survol (`webview/ya-restore.css:2-6`).
- Le bouton est un frère de la bulle, pas son enfant (`Chat.tsx:264-273`). Une règle sur `.user-message:hover` seule le cacherait dès que le pointeur quitte la bulle pour aller vers lui.
- **Plan** :
  - un conteneur `.ya-prompt` autour de la bulle et de la ligne du bouton ;
  - la ligne à `opacity: 0` au repos ; visible sur `.ya-prompt:hover` et `.ya-prompt:focus-within`. L'opacité, pas `display` ni `visibility` : le bouton reste dans l'ordre de tabulation, et Tab le fait paraître ;
  - `@media (hover: none)` : toujours visible (écran sans survol) ;
  - le panneau ouvert (`RestorePanel`) reste affiché, comme aujourd'hui.
- **Test rouge (e2e)** : au repos, opacité calculée 0 et bouton toujours atteignable au clavier ; après `focus()`, opacité 1. Le survol à la souris ne se déclenche pas depuis la sonde : la règle `:hover` est vérifiée dans la feuille (CSSOM), le geste lui-même au contrôle manuel.

### 23.2 En-tête allégé

- **Aujourd'hui** (`webview/Status.tsx:81-145`) : logo et nom, bascule Simple / Details, puis quatre icônes de 32 px : History, Providers, Settings, New conversation (Q2, §8). L'en-tête complet demande environ 390 px (§10) ; le panneau de la CI en fait 289.
- **Fréquence d'usage** : History et New conversation servent à chaque conversation ; Providers et Settings, une fois par réglage.
- **Proposition** (à décider, Q-FI1) :
  - icônes gardées : **History** et **New conversation** ;
  - un menu « … » (`IconMore`, même style que le menu de l'historique, touches ↑ ↓ ⏎ esc) : **Providers**, **Settings** ;
  - chaque entrée garde son état actuel : masquée si le pont ne sert pas la méthode (`features.providers`, `features.settings`), grisée tant que l'agent n'est pas prêt ;
  - le « … » disparaît si ses deux entrées sont masquées.
  - Gain : deux icônes de 32 px, soit environ 70 px avec les écarts (estimation d'après les largeurs du CSS, non mesurée).
- **Test rouge (e2e)** : l'en-tête a trois boutons (History, « … », New conversation) ; le « … » ouvre Providers et Settings, qui ouvrent leurs écrans ; Échap referme et rend le focus au « … ».

### 23.3 « 0 steps » pour un tour sans étape

- **Cause** : `stepsLine` (`extensions/vscode/src/ya/turn-state.ts:76-82`) écrit toujours « N steps », même pour 0. Done, Stopped et Failed sans erreur la reprennent (`:100-106`). `StateBlock` affiche la ligne sans condition (`webview/ya-state.tsx:72`).
- **Plan** : `stepsLine` rend une chaîne vide pour 0 étape et 0 fichier ; `StateBlock` n'écrit pas de `p.ya-state-detail` vide.
- **Test rouge (unitaire)** : un tour terminé sans étape donne `detail === ""` ; Stopped et Failed sans erreur aussi. Un tour d'une étape garde « 1 step ».

### 23.4 Copie depuis le bloc Code de Details (§16.1)

- **Aucun gestionnaire de copie dans la page** (recherche de `copy`, `clipboardData`, `user-select` dans `webview/`) : le texte copié est celui que Chromium tire de la sélection, d'après la mise en page.
- **Mesure, hors de VS Code** : la feuille du build (`dist/webview/main.css`) chargée dans Chrome sans tête, sur un DOM qui reprend le rendu de `ya-details.tsx:113-155`. Texte de la sélection (`Selection.toString()`, même algorithme que la copie en texte brut dans Chromium) :

| Sélection | Texte obtenu |
|---|---|
| le `pre` du code coloré seul | juste : les lignes, sans coupure en plus |
| le bloc Code entier | le code, puis l'impression, puis « ↗ » (le bouton « Open the code ») |
| la ligne de l'étape (`.ya-step-row`, `display: flex`) | « ✓ », le code, la durée et « Output », **chacun sur sa ligne** |
| le diff en ligne (`.ya-diff-line`, `display: flex`) | le signe sur une ligne, le texte sur la suivante |

  Commande : page et script jetables dans le scratchpad de Claude Code (`copy-repro/index2.html`), `Google Chrome --headless=new --dump-dom`.
- **Ce qui est établi** : tout enfant d'un conteneur `flex` est un bloc pour la copie, d'où une ligne par élément dans la ligne d'une étape et dans le diff. La trace copiée arrive donc morcelée. Le bouton du bloc Code entre aussi dans la copie.
- **Ce qui ne l'est pas** : le `pre` du code seul se copie juste en texte brut dans Chrome. Le défaut vu sur le code vient donc soit de VS Code (copie par sa commande, autre chemin), soit du texte HTML de la copie, que lisent les applications riches (une ligne de `pre` en `pre-wrap` peut y devenir un paragraphe). La question Q-FI2 tranche entre les deux.
- **Plan** :
  1. **Test rouge (e2e, dans VS Code)** : sélectionner le contenu du bloc Code d'une étape, copier par la commande de VS Code, lire `vscode.env.clipboard.readText()` côté hôte. Attendu : exactement `tool.input`. Même test pour une sélection de deux étapes : une ligne par étape, sans coupure entre l'icône, le code et la durée.
  2. **Correctif** : un gestionnaire `copy` sur la trace qui écrit le texte brut seul (`text/plain`) : le texte des `pre` tel quel, une ligne par étape et par ligne de diff, sans le texte des boutons (`aria-hidden` et `.ya-step-tab` retirés). Pas de `text/html`, ce qui supprime aussi le découpage des applications riches.
  - Le bloc Output et l'impression, qui se copient bien, ne changent pas.

### 23.5 Couleurs de `ya-settings.css` et bouton « Latest »

- **Aujourd'hui** : plus aucune valeur fixe (PR A, §9). Mais l'accent des réglages est la couleur du travail : `--ya-accent: var(--ya-work-text)` (`webview/ya-tokens.css:88`), soit `#9db8ff` en sombre et `#2b45ff` en clair (`:70-71`, `:118-119`). Elle colore :
  - les interrupteurs allumés (`ya-settings.css:384-391`) ;
  - le point « connecté » des badges, avec un halo (`:220-232`) ;
  - le texte d'état des lignes (`:196-198`) ;
  - le contour de focus de plusieurs champs (`:150`, `:399`, `:548`, `:615`, `ya-providers.css:197`) ;
  - le curseur des champs (`:251`) et la bordure du code d'appareil (`ya-providers.css:145`).
- Dans les maquettes, les couleurs d'état ne servent qu'aux états du tour ; les commandes sont neutres (encre, verre), et il n'y a pas de halo hors de la lueur d'état.
- **« Latest »** (`webview/styles.css:446-466`) : rond de 32 px sur `--ya-raised-2`, survol en accent (donc bleu travail). Les maquettes n'ont pas ce bouton ; il flotte au-dessus de la saisie, qui est en verre (`ya-screen.css:317-318`).
- **Proposition** (Q-FI3, Q-FI4) :
  - interrupteur allumé : pouce `--ya-ink`, piste `--ya-tint-strong` ;
  - point « connecté » : `--ya-done`, sans halo ;
  - texte d'état : `--ya-muted` (« connected »), `--ya-error-text` pour une erreur, qui garde sa couleur ;
  - focus : `--ya-focus` (le contour du thème), partout ;
  - curseur : celui du thème ; code d'appareil : `--ya-line-strong` ;
  - « Latest » en verre comme la saisie (`--ya-glass`, `--ya-glass-shadow`, flou), icône `--ya-text`, survol `--ya-tint-strong` au lieu de l'accent.
  - Vu en passant, hors de la liste : le panneau de retour en arrière (`ya-restore.css:8-14`) garde une bordure `--vscode-panel-border` et des coins de 6 px. Je propose `--ya-line` et 10 px, comme les blocs de Details.
- **Test rouge (e2e)** : couleurs calculées en sombre et en clair (interrupteur, point, focus, fond de « Latest »), aucune égale à `--ya-work-text`.

### 23.6 Points renvoyés par les tickets 24, 28, 31, 32 et 39

| Point | Origine | État |
|---|---|---|
| Menu de l'historique plus large que le chat | ticket 28, `28-reprise-historique.md:553` | Fait (PR A et B, §3) ; contrôle conforme (§10) |
| Titre d'une conversation illisible en panneau étroit | ticket 39, `39-message-pendant-un-tour.md:1090` | Fait (PR B, historique d'après `History.dc.html`) |
| Tour arrêté sans trace au rejeu (« Worked·1 cell ») | ticket 39, `:1091` | Fait (PR E, §19) |
| « The turn is over » pendant un réveil | ticket 39, `:1088` | **Ouvert**, hors périmètre : texte du pont (`crates/pa-daemon/src/acp/ya_turns/steer.rs`, `OVER`) |
| Couleurs fixes de `ya-settings.css` | ticket 31, `31-skills-mcp-reglages.md:930` | Fait (PR A) ; l'accent reste à aligner (§23.5) |
| « New skill » au style provisoire | ticket 31, `:601`, `:721` | Fait (PR A : bouton plein des maquettes, §9) |
| « connected » pour un serveur stdio jamais lancé | ticket 31, `:600` | **Ouvert**, libellé : veut dire « utilisable ». Proposition : « ready » (un mot, sans toucher au pont). À décider (Q-FI5) |
| Jeton MCP (`_yus/mcp/set_token`) sans écran ; serveur HTTP sans identifiant non annoncé | ticket 31, `:597`, `:599` | **Ouvert**, hors design : ticket du login (C4) |
| Origine perdue d'un prompt du TUI après une annonce | ticket 31, `:598` | **Ouvert**, hors design : pont |
| Onglet Instructions d'Unharnessed | ticket 32, `32-identite-yusagent.md:218-221` | Clos : ne revient pas (il toucherait au préfixe, §3) |
| Raisonnement visible, interrupteur `reasoningSummary` | ticket 24, `24-ya10-extension-minimal.md:134` | Fait en partie (réflexion visible, §21). Interrupteur par session pour openai-codex : proposé pour cette PR au §21 (Q-R1), non demandé dans la liste ; **ouvert** |
| Terminal, Windows/WSL, Zed, clés dans `SecretStorage`, `.vsix` par plateforme | ticket 24, `:144-149`, `:640` | **Ouverts**, hors design (YA-16 et suivants) |
| Sens du ✓ du panneau du kernel | ticket 47, cité au §3 | **Ouvert** : à revoir à l'écran, le panneau étant restylé. Je propose de le joindre au contrôle de cette PR |

### 23.7 Préfixe

Aucun impact attendu : seule la webview change (CSS, `Status.tsx`, `Chat.tsx`, `ya-state.tsx`, `turn-state.ts`, `ya-details.tsx`). Rien dans le pont, le prompt système, les définitions de tools ni les requêtes au modèle. Aucun fichier upstream.

### 23.8 Questions

- **Q-FI1, en-tête** : History et New conversation en icônes, Providers et Settings dans un « … » ? Ou une autre répartition.
- **Q-FI2, copie** : où colles-tu le code copié quand il arrive en un bloc par ligne (éditeur de VS Code, saisie de yusAgent, autre application) ? Le test rouge du §23.4 le mesure dans VS Code de toute façon.
- **Q-FI3, réglages** : accent neutre (encre), point « connecté » vert sans halo, focus du thème ?
- **Q-FI4, « Latest »** : en verre comme la saisie ?
- **Q-FI5** : « connected » remplacé par « ready » pour un service utilisable mais pas joint ? Ou laissé.


### 23.9 Décisions de Yusuf (15/12) et code

**Réponses** : Q-FI1 oui ; Q-FI2 collé dans le chat de claude.ai, qui lit la version HTML (seconde hypothèse du §23.4) : texte brut seul, sans le bouton, test e2e rouge qui lit le presse-papiers ; Q-FI3 oui, panneau de retour en arrière aligné aussi ; Q-FI4 oui ; Q-FI5 « Ready » ; le ✓ du panneau du kernel (ticket 47) au contrôle de Yusuf.

**Tests rouges** (commit `43da6ce64`, PR #113) :
- unitaires : 8 sur 180 en échec, chacun sur son assertion (`plainText`, bouchon ; `stepsLine` donnait « 0 steps ») ;
- e2e, run 49518887489 : 83 sur 89. Cinq rouges sur leur assertion (« Latest » : `background-image` ; en-tête : « trois boutons » et `aria-label="More"` absent ; retour en arrière : `.ya-prompt .ya-restore-row` absent ; réglages : « pouce à l'encre »). La copie, rouge pour une autre raison : presse-papiers vide après la commande Copier de VS Code.
- **Écart, signalé : le test de copie ne lit pas le vrai presse-papiers.** Deux essais :
  - par la commande Copier de VS Code (`editor.action.clipboardCopyAction`, la vue ayant reçu le focus) : presse-papiers inchangé (run 49518887489) ;
  - par `document.execCommand("copy")` dans la page, l'appel que fait cette commande dans une webview : refusé, `false` (run 49519740502, commit `29b614a9f`). Chromium refuse d'écrire dans le presse-papiers sans geste de l'utilisateur ; chez l'utilisateur, la touche Cmd+C dans la page en donne un.
  - Le test joue donc l'événement `copy` de la page avec son propre presse-papiers (`DataTransfer`) et lit ce que la page y écrit : types et texte, ce que le navigateur copie. Sans gestionnaire, le texte de la sélection (`toString()`). Run 49520649531 (commit `7c026ab77`) : rouge, mais sur le sélecteur du test (`.ya-step-code pre` prenait aussi le `pre` de l'impression) ; corrigé (`> pre:first-child`), rouge repris au commit `4ca93901e` (run 49521367852 : `types: []`, copie non empêchée, sur l'assertion « texte brut seul »). Dans ce run, les six tests e2e sont rouges, chacun sur son assertion. Le collage réel (chat de claude.ai) reste au contrôle manuel.
  - Piste pour lire le vrai presse-papiers en CI : une vraie frappe Ctrl+C sous xvfb (`xdotool`), qui demande de changer `ya-extension.yml`. Non fait, à décider.

**Code** :
- §23.1 : `.ya-prompt` autour de la bulle et de son bouton (`webview/Chat.tsx`) ; `ya-restore.css` : opacité 0 au repos, 1 au survol de `.ya-prompt` et quand le focus y est, toujours 1 sans survol (`hover: none`). Le panneau aux couleurs des blocs de Details (bordure `--ya-line`, coins de 10 px, fond `--ya-well`), titres en `--ya-muted`, alerte en `--ya-wait-text`, chemins en mono.
- §23.2 : `webview/ya-more.tsx` (nouveau, menu « … » d'après celui de l'historique : `Popover`, ↑ ↓, focus sur la première entrée, rendu à « … » à Échap), `IconMore`, `Status.tsx`. Chaque entrée garde son état (masquée sans la méthode du pont, grisée tant que l'agent n'est pas prêt) ; « … » disparaît si les deux le sont.
- §23.3 : `stepsLine` vide sans étape ni fichier ; `StateBlock` n'écrit pas de ligne vide.
- §23.4 : `src/ya/copy-text.ts` (`plainText`, sur le DOM cloné de la sélection) et `webview/ya-copy.ts` (gestionnaire `copy` du document). Une sélection dans la trace (`.ya-steps`, Simple ou Details) donne le texte brut seul : texte des `pre` tel quel, une ligne par bloc, rien des boutons ni de ce qui est `aria-hidden`. Vérifié aussi dans Chrome sans tête sur le DOM de la mesure du §23.4.
- §23.5 : réglages sans la couleur du travail (`ya-settings.css`, `ya-providers.css`) : focus `--ya-focus`, état d'une ligne `--ya-muted`, point « connecté » `--ya-done` sans halo, curseur du thème. « Latest » dans la règle du verre de la saisie (`ya-screen.css`), survol teinté.
- Q-FI5 : `SettingsMcp.tsx`, « Ready » pour tout service utilisable.

**Écarts au plan, signalés** :
- **Piste de l'interrupteur allumé** : l'encre à 30 %, pas `--ya-tint-strong`, qui est déjà la piste de l'interrupteur éteint (le test du ticket 31 exige deux fonds différents). Le test e2e des finitions vérifie une piste différente de celle de l'éteint, et le pouce à l'encre.
- **Constat corrigé** : `ya-providers.css:145` est la bordure de l'indicateur d'attente des réglages, pas celle du code d'appareil. Passée en `--ya-muted`.
- **« Ready » partout** : le pont ne dit jamais si un serveur a été lancé (`connected` = utilisable, `crates/pa-daemon/src/acp/ya_resources.rs:429-450`). Un service du catalogue avec identifiant enregistré (jeton, OAuth) affiche donc aussi « Ready », au lieu de « Connected ». Un serveur déclaré sans identifiant affichait déjà « Ready ».
- **Copie d'un diff** : le moins de l'écran (U+2212) se copie en « - », une ligne de contexte avec son espace en tête (`data-copy`), comme un diff unifié.
- **Portée de la copie** : seule une sélection tout entière dans la trace est réécrite. Une sélection qui en sort (bulle, réponse) garde la copie du navigateur.
- **Tests existants** : les clics sur Providers et Settings passent par « … » (`fromHeader` dans `test/e2e/suite.ts`, `suite-real.ts`).

Préfixe : aucun impact. Webview seulement ; pas de changement du pont, du prompt système ni des définitions de tools ; aucun fichier upstream.

### 23.10 Suite de la CI et contrôle (15/12)

- Run 49522259768 (`9449a96e6`, code poussé) : e2e 88/89, vrai binaire 25/25. Seul échec : le test « Ready » lisait `content` (`textContent`), où le nom et l'état sont collés (« ZoomReady ») ; il lit maintenant le texte affiché (`text`), commit `4fdee6a9f`. Le code n'a pas changé.
- Run 49523166331 (`4fdee6a9f`) : e2e 88/89, vrai binaire 25/25. Seul échec : le test du point « sans halo » lisait mal l'ordre des longueurs de `box-shadow` (valeur juste : `… 0px 0px 0px 2px`, un anneau sans flou) ; il vérifie maintenant une seule ombre, de flou nul, commit `dd3ef17bc`. Le code n'a pas changé.
- Run 49523878158 (`dd3ef17bc`) : e2e 89/89, vrai binaire 25/25, unitaires 180/180. .vsix de 351 066 octets, sha256 `021902c968cd5d864fa65829588a2a2922e7311e0c15679b5219ff1b4f63d093`, installé par `install-vsix.sh 49523878158` dans un dossier isolé (« successfully installed », même sha256 du `main.css` dans le .vsix et installé).
- **Décision de Yusuf** : pas de `xdotool` ni de changement de `ya-extension.yml` pour lire le vrai presse-papiers en CI ; le collage réel se vérifie au contrôle. Écarts du §23.9 acceptés.
- **Contrôle de Yusuf : conforme.** Horloge au survol, en-tête (History, « … », New conversation), copie en texte brut (vérifiée en collant dans claude.ai), réglages, « Latest » en verre, « Ready », pas de « 0 steps », en sombre et en clair.
- PR #113 fusionnée (`9daa47d50`), avec les 17 checks requis verts sur `dd3ef17bc`, vérifiés par `gh pr checks 113 --required`.

## 24. Clôture du ticket 48 (15/12)

**Le ticket 48 est clos.** Ses PR, toutes fusionnées avec les checks requis verts sur leur dernier commit :

| PR | Branche | Contenu | Fusion |
|---|---|---|---|
| #102 | `ya-48-design` | PR A : jetons du thème, couleurs d'état, polices, défauts connus (§9) | `a53985ead`, 12/12 |
| #103 | `ya-48-design-b` | PR B : écran (en-tête, bloc d'état, saisie en verre, carte de permission, historique) (§10) | `3021af480`, 12/12 |
| #104 | `ya-48-design-c` | PR C1 : la ligne des étapes (Simple) | `d7375f193`, 13/12 |
| #105 | `ya-48-design-c2` | PR C2 : le tour fini en Simple (repli, fichiers du tour, Undo) | `3fc719540`, 13/12 |
| #106 | `ya-48-design-c3` | PR C3 : vue Details en variante A | `b969de540`, 13/12 |
| #107 | `ya-48-doc-c3` | doc après C3 | `09aa9eccf`, 13/12 |
| #108 | `ya-48-logo` | PR logo : logo de l'en-tête, icônes de VS Code (§17, §18) | `412dc03ed`, 13/12 |
| #109 | `ya-48-rejeu` | PR E : rejeu d'un tour arrêté pendant une cellule (§19) | `ef0fd8e5f`, 14/12 |
| #110 | `ya-48-usage` | PR D : jetons et cache par tour (§20) | `1da3ee99b`, 14/12 |
| #111 | `ya-48-reflexion` | réflexion visible (§21) | `7aba4d53a`, 14/12 |
| #112 | `ya-48-logos` | glyphes des fournisseurs, modèles favoris (§22) | `bc7ee1ffd`, 15/12 |
| #113 | `ya-48-finitions` | finitions (§23) | `9daa47d50`, 15/12 |

Source : `gh pr list --repo YusufByn/yusagent --state merged --json number,headRefName,mergedAt,mergeCommit` ; contenus d'après le titre de chaque PR (`gh pr view <n> --json title`).

**Préfixe de prompt** : inchangé par tout le ticket. Seuls la webview, l'hôte de l'extension et des trames du pont vers le client ont changé (PR D, PR E) ; rien n'entre dans le prompt système, les définitions de tools ou les requêtes au modèle.

**Restent ouverts, hors du ticket 48** (§23.6) :
- « The turn is over » pendant un réveil : texte du pont (`crates/pa-daemon/src/acp/ya_turns/steer.rs`, `OVER`) ;
- jeton MCP sans écran et serveur HTTP sans identifiant : ticket du login (C4) ;
- origine perdue d'un prompt du TUI après une annonce : pont ;
- interrupteur de réflexion par session pour openai-codex (§21, Q-R1) : non demandé ;
- terminal, Windows/WSL, Zed, clés dans `SecretStorage`, `.vsix` par plateforme : YA-16 et suivants ;
- sens du ✓ du panneau du kernel (ticket 47, branche `ya-47-coche-commande`) : non mentionné au contrôle du 15/12, reste ouvert ;
- vus au contrôle du 15/12 : arrêt d'une commande d'arrière-plan par l'utilisateur pris pour un plantage, et serveur relancé avec `nohup` hors de « Running servers » : ticket 52.

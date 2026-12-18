# Ticket 56 : refonte visuelle du CLI (YA-10, constat et plan)

Demande de Yusuf du 17/12/2026. **Constat et plan seulement, pas de code.** Décisions de Yusuf : section suivante. Branche `ya-56-cli`, depuis `main` à `58b85b036`. Premier commit (`6a3c61ca6`) : notes de clôture du ticket 55 et maquettes `docs/design/cli/`. Rien compilé, aucun appel de modèle, `auth.json` non ouvert, aucun appel réseau.

Décision de référence : `docs/yusAgent-cdc.md:37` (08/11/2026) : refonte de l'affichage du CLI après l'extension, sur le modèle de ce que l'extension affiche, sans casser `-p` ni les options de `bench/smoke/run.py`.

Références lues : `docs/design/cli/README.md` et ses 8 images, `uydu-pixels.json`, `docs/tickets/19-ya16-cli-yusagent.md`, `docs/tickets/48-design.md` (§11.12 variante A, §17-18 logo).

## Décisions de Yusuf sur le constat (17/12/2026)

Elles remplacent les propositions du constat qui les contredisent. Numéros des questions du §9.

1. **Point de coupe** : autour de `render_frame` (option B), `frame.rs` non touché. La largeur passée est `width - 37` (34 de panneau et 3 d'écart). `render_frame_text` (`app.rs:320`) reste sans panneau, pour ne pas changer les dumps upstream ; nos tests passent par la nouvelle fonction.
2. **Ordre des PR** : (1) thème, barres et ligne sous la saisie (direction C) ; (2) panneau avec Uydu fixe ; (3) quota ; (4) Uydu animé et accueil ; (5) étapes et diff ; (6) accord et modèles.
3. **Définitions** :
   - a) Contexte : celle de l'extension (entrée de la dernière requête, cache compris, sur la fenêtre du modèle), comme dans le CDC. Après une compaction, ligne absente jusqu'à la requête suivante.
   - b) Fichiers : somme des `edit()` déjà reçus, sous le nom « Edited » (pas « Changed »). Pas d'instantanés ajoutés au TUI.
   - c) « ↑ » : cache compris, comme l'extension.
4. **Thème** : détection automatique, repli sombre, réglage pour forcer. Un thème déjà choisi par l'utilisateur est gardé. La requête OSC 11 part une fois au démarrage, avec un délai court ; une réponse tardive ne doit jamais arriver dans la saisie (test). Texte courant : couleur du terminal là où le fond n'est pas peint, couleurs du README sur les fonds peints.
5. **Éléments absents des maquettes** :
   - nom de session : barre du haut, en gris après le dossier et la branche, coupé par une ellipse ; le chemin disparaît en premier si la place manque. Le coût quitte cette barre ;
   - « Collapsed mode » et « ← manage » : retirés de l'affichage, touches inchangées, rappelées sur l'accueil et dans `/hotkeys` ;
   - dock : gardé sous la saisie, sans les groupes à 0, absent si tout est à 0 ;
   - ligne de vitesse : inchangée, seulement quand `/speed` est actif.
6. **`/panel`** : dans la liste commune, en exécution Client, comme `/permissions` (ticket 20). Vérifier que `-p`, RPC et ACP n'en voient rien de nouveau ; sinon s'arrêter. Pas de raccourci clavier. Le choix est gardé d'une session à l'autre.
7. **Accord** : touches actuelles gardées (la maquette était fausse). Libellés : « y allow once », « n / esc decline », « ctrl+c stop the turn ». Le délai d'une seconde et son message restent.
8. **Favoris** : pas d'étoile ni de touche `f` dans ce ticket. Ticket à part.
9. **Codex** : d'accord pour 5 à 10 lignes dans pa-ai pour `codex.rate_limits`. Pas de test réel possible (plus d'abonnement ChatGPT) : provider factice, format d'événement pris dans le code public de Codex CLI et cité en source. Sans format trouvé, Codex est laissé de côté, et c'est dit.
10. **Abonnement Claude** : son quota entre dans le ticket. Exception ajoutée à la règle 7 de `CLAUDE.md`.
    - Source : les en-têtes qui arrivent déjà à `on_response` (`crates/pa-ai/src/providers/anthropic/stream.rs:247`). Aucune requête en plus, aucun point d'accès d'usage appelé.
    - En-têtes attendus, non documentés par Anthropic : `anthropic-ratelimit-unified-5h-utilization` et `-5h-reset`, `anthropic-ratelimit-unified-7d-utilization` et `-7d-reset`. Valeur : part utilisée (0 à 1) ; heure : secondes Unix.
    - Affichage : le restant, borné entre 0 et 100 %. Absent ou illisible : pas de ligne. Heure de remise passée : ligne retirée jusqu'à la réponse suivante. Clé API : pas de ligne.
    - Seules ces quatre valeurs sont gardées, en mémoire. Aucun autre en-tête écrit sur le disque ni dans un journal.
    - Pas d'appel à un vrai modèle : tests avec le provider factice. Yusuf confirmera les vrais en-têtes au contrôle de cette PR ; prévoir comment voir leurs noms seulement.
    - `-p`, RPC et ACP inchangés. Si le passage du worker au TUI modifie une trame existante, s'arrêter.
11. **Uydu au repos et en attente d'accord** : première image de `moon_frames`, immobile. En attente : visage du travail, texte en couleur d'attente. La lune ne tourne que pendant le travail et la réflexion.
12. **Onboarding** : dans la PR 4, fond fixe, plus de redessin sans fin. Lignes upstream à donner avant.
13. **Replis** : sans couleur, version d'une ligne. Repli ASCII d'accord, avec deux corrections :
    - `▀ ▄ █ ─ │ ●` sont aussi ambigus : le réglage bascule tout l'affichage du fork (panneau, jauges, symboles d'étapes), pas seulement le visage ;
    - déclenchement automatique seulement si la locale est définie et sans UTF-8. Une locale absente compte comme UTF-8.
14. **`/update` et `/traces on`** : refus immédiat, avec les textes existants (déjà refusés depuis le ticket 19, seulement plus tard). Les commandes restent dans la liste, avec « disabled in yusAgent » dans leur description.
15. **Seuil** : 120 colonnes, 34 de large (28 utiles), écart 3.

## Résultats en bref

- **Le TUI est en plein écran seulement** (écran alternatif, rien dans le scrollback pendant la session). Un panneau à droite est donc possible sans conflit avec l'historique du terminal (§2).
- **Le meilleur point de coupe n'est pas dans `view/frame.rs`** mais juste avant lui : `app.rs:268` appelle `view.render_frame(width, height)`. Une fonction du fork appelée à sa place compose le cadre à `width - 34` et ajoute le panneau à chaque ligne. `frame.rs` n'est pas touché. Estimation : **5 à 10 lignes upstream** pour le panneau (§2.8).
- **Les données du panneau sont presque toutes déjà reçues par le TUI**, ou à une commande du démon qui existe (§3). Seul le **quota restant** demande du code hors du TUI (pa-core, et pa-ai pour Codex en WebSocket) (§4).
- **Aucun fournisseur n'est lu pour le quota aujourd'hui.** Le hook `on_response` reçoit déjà tous les en-têtes HTTP, et pa-core les jette (`crates/pa-core/src/session_engine/request_timing.rs:386-393`). Pour Codex en WebSocket (transport par défaut), la réponse du handshake et l'événement `codex.rate_limits` sont jetés dans pa-ai (§4).
- **Uydu en demi-blocs** : 240 cellules (panneau) ou 510 (accueil). Pendant le travail, la lune change de 1 à 13 cellules par image (moyenne 7) : environ 1,2 Ko/s à 5 images par seconde (estimation). Le spinner existant redessine déjà toutes les 80 ms pendant un tour (§5).
- **Thème** : aucune détection du fond clair ou sombre. Le fond du terminal n'est jamais peint aujourd'hui, et le texte courant suit déjà la couleur du terminal (`"text": ""`) (§6).
- **Découpage en 6 PR**, la première sans le panneau (thème et barres), la deuxième avec le panneau et Uydu fixe (§8).

## Méthode

Lecture du code à `6a3c61ca6`, sans exécution. Fichiers du fork dans `pa-tui` :

```sh
git diff --stat c83ac68b3 HEAD -- crates/pa-tui   # c83ac68b3 = merge-base avec upstream/main
```

51 fichiers, 1 786 lignes ajoutées et 139 retirées. Tout fichier absent de cette liste est upstream tel quel.

Coût des images de Uydu, et passage en 256 couleurs (scripts dans le scratchpad, non commités, reproduits en annexe B) :

```sh
python3 -I uydu_cost.py docs/design/cli/uydu-pixels.json
python3 -I q256.py docs/design/cli/uydu-pixels.json
```

Largeurs des caractères : tables d'`unicode-width` 0.2.0 (`Cargo.lock:3002-3003`), lues dans `~/.cargo/registry`.

Contraintes vérifiées :
- **`bench/smoke/run.py`** lance `<binaire> -p --mode json --provider … --model … --thinking … <prompt>` (`bench/smoke/run.py:394-395`), `--version` (`:838`), `--no-websocket` (`:1779`), `--read-probe-path` (`:893`). Aucune de ces options ne passe par `pa-tui`.
- **Mode RPC** : `get_session_stats` est servi aussi au RPC (`crates/pa-daemon/src/rpc/session_commands.rs`). Lui ajouter un champ changerait la sortie RPC. Les ajouts passent donc par les actions du fork (`DaemonCommand::YaPermissions`, `crates/pa-daemon/src/ya_permissions.rs:360-365`), comme `kernel_variables`.
- **Préfixe envoyé au modèle** : aucun changement prévu. Tout se passe dans le TUI. Le quota ne lit que des en-têtes de réponse. La liste des commandes slash (`crates/pa-types/src/slash_commands.rs`) n'est lue que par le TUI, le CLI et le démon pour reconnaître une commande, pas par le prompt.

## 1. Écart par écran

Aucun widget `Block`/`Borders` de ratatui dans `crates/pa-tui/src` : les cadres actuels sont des filets `─` tracés à la main et des fonds de couleur. Le cadre est un `Vec<Line>` de spans, peint en un seul `Text` (`crates/pa-tui/src/app.rs:285-288`).

Tests « golden » au sens strict : seulement `crates/pa-tui/src/onboarding.rs:568` (`trace_question_render_is_unchanged`, spans en dur), `src/code_preview/golden_tests.rs` et `tests/golden/preview.json` (aperçu de code). Les autres tests du rendu comparent des chaînes ou des styles de cellules.

### 1.1 Conversation

| | Aujourd'hui | Cible |
|---|---|---|
| Message de l'utilisateur | Bloc sur `UserMessageBg`, une ligne de fond vide au-dessus et au-dessous, retrait de 2, **pas de `›`**, pleine largeur (`crates/pa-tui/src/chat.rs:320-372`, fond `:326`, lignes vides `:332-333`). Appelé par `src/view/rows.rs:116-130`. | Une bande de fond d'une ligne (sans lignes vides), `› ` en couleur de travail. |
| Texte de l'agent | Markdown, marge d'une colonne (`chat.rs:399-456`, `:460-478`). Réflexion en `dim`, masquée en Overview (`chat.rs:37-39`, `:481-507`). | Inchangé sur le fond ; noms de fichiers et identifiants en couleur de travail (déjà le style `mdCode`/`mdLink` du thème). |
| Ligne de bilan du tour (« ● 5 steps 38s ») | **N'existe pas.** Pendant le tour, un chargeur `⠋ activité · 12s · ↑ 1.2k tokens` (`chat.rs:511-530`, libellé `:220-240`), effacé à la fin. Seul un abandon laisse « Operation aborted · 12s » (`chat.rs:185-197`). | Une ligne par tour fini : pastille d'état, nombre d'étapes, durée ; les étapes du tour fini sont repliées dessous. |

- Fork ou upstream : upstream. Le fork n'ajoute que l'activité « Awaiting permission » (`crates/pa-tui/src/session_ui/ya_permissions.rs:29-31`).
- Tests touchés si l'on change ces rendus : `src/chat/tests.rs:117` (`user_block_renders_box_rows`, 3 lignes), `:162`, `:189`, `:210`, `:244`, `:264`, `:298` ; `src/view/tests.rs:1060` (`tool_card_after_user_message_keeps_ts_two_blank_seam`) ; chargeur : `chat/tests.rs:778`, `:797`, `:822`, `:845`, `tests/loader_quiet_turn_headless.rs:229`, `tests/loader_anchor_headless.rs:285`.

### 1.2 Étapes

- **Répartition** : `src/tool_card/mod.rs:120-136`. `python_repl` va vers `ipython::render`, l'outil `bash` vers `tool_card/bash.rs`, le reste vers `generic.rs`. `bash()` et `edit()` sont des fonctions du kernel : ils modifient la carte de leur cellule, sans carte à eux.
- **Carte `python_repl` repliée** (`src/tool_card/ipython.rs:222-361`) : symbole `✓` / `✗` / `◇◈◆` animé / `◇` (`:251-260`), puis, séparés par ` · `, le langage (`python`, `bash`, `bash · python`, `:241-249`), l'aperçu du code ou de la première commande `+N more` (`:268-282`), `↑ N ↓ M lines` (`:404-455`), la durée collée au texte (`:287-304`), l'erreur, `exit N`. Pas de verbe (« Ran », « Read »), pas de durée à droite.
- **Carte dépliée** (niveau All, `ipython.rs:201-218`) : code derrière la gouttière `╰─ ` (`:486-542`), sortie préfixée ` › ` (`src/tool_card/ipython/output.rs:96-104`).
- **Cartes génériques et outil bash** : panneau sur `ToolPanelBg`, en-tête « nom · done/error » (`tool_card/mod.rs:168-206`), « Elapsed / Took » (`:233-251`).
- **Commande `!` de l'utilisateur** : filets `─` en haut et en bas (`src/bash_card.rs:139-140`, `:245`).
- **Cible (variante A, `docs/tickets/48-design.md:831-868`)** : une ligne par étape, symbole, verbe au passé ou au présent, cible, détail discret, durée à droite ; l'étape en cours en gras avec un point de couleur d'état. Les verbes et titres sont calculés aujourd'hui **dans l'extension**, en TypeScript (`extensions/vscode/src/ya/steps.ts:52-60`, titres `:118`), à partir des `details` de la cellule (`details.diffs`, `details.bashRuns`, sortie de `read()`). Le TUI lit déjà ces `details` (`src/tool_card/ipython_details.rs:123-127`). Il faut **porter les règles de `steps.ts` en Rust**, dans un fichier `ya_*` du TUI.
- Fork ou upstream : upstream.
- Tests touchés : `src/tool_card/ipython/tests.rs:35` (`done_cell_summary_line`, chaîne exacte « ✓ python · print(...) · ↑ 1 ↓ 1 lines · 2ms »), `:56`, `:73`, `:222`, `:238`, `:253`, `:286`, `:326`, `:456` ; `chat/tests.rs:411` ; `tests/tool_card_live_timer_headless.rs:487`, `:578`, `:655`, `:721`, `:803` (« Elapsed » / « Took ») ; fork : `tests/ya_permission_card_headless.rs:462`, `:468`, `:474` (`✓` / `✗` sur la ligne de la carte). Si le rendu de la variante A passe par une fonction `ya_*` appelée depuis `tool_card/mod.rs`, les tests unitaires d'`ipython.rs` qui appellent `ipython::render` directement restent valides ; ceux qui passent par la vue changent.

### 1.3 Diff

- Aujourd'hui (`src/tool_card/ipython/diffs.rs`) : une ligne par fichier `    ╰─ <chemin> +N -M` toujours affichée (`:13`, `:88-109`) ; en Details et All, lignes numérotées « ` 10 - x = 1` » sur `ToolDiffAddedBg` / `ToolDiffRemovedBg` en pleine largeur (`:137-233`) ; séparateur ` ⋮` (`:111-121`) ; pas de « N more lines » ; en 256 couleurs, la couleur du texte remplace le fond (`:168-172`).
- **Aucune liste des fichiers modifiés en fin de tour.**
- Cible (`Diff.png`) : contexte en clair, lignes retirées puis ajoutées sur leur fond, « … 14 more lines », puis sous la réponse la liste des fichiers du tour avec `+N -M` alignés à droite.
- Écart connu : le retour d'`edit()` du fork n'est plus reconnu par `is_edit_confirmation` (`src/tool_card/ipython_details.rs:161-171`, `docs/fork-changes.md:257`) ; la carte affiche alors le texte entier.
- Fork ou upstream : upstream.
- Tests touchés : `ipython/tests.rs:536` (`edit_diffs_collapse_to_a_file_summary_line_in_overview`), `:557` (`edit_diffs_expand_to_numbered_rows_in_details`, lignes et fond exacts).

### 1.4 Accord (fork)

- Aujourd'hui : panneau posé sur les dernières lignes de la fenêtre de transcription (`src/view/frame.rs:275-287`, ajout du fork). Titre « Permission » en gras Warning, « · python_repl · N lines of code » (`src/ya_permission_panel.rs:287-302`), code derrière la gouttière `│ ` (`:35`, `:330-336`), défilement (`:337-349`). Touches : « y allow once · n or Esc deny · Ctrl+C withdraw » (`:304-308`), ou « pause typing to answer… » pendant la fenêtre de calme (`:310-313`).
- Cible (`Permission.png`) : « Allow yusAgent to run this command? » en couleur d'attente, la commande, « in ~/Desktop/api », puis `y allow once   n decline   esc stop the turn`, sur le fond de la saisie, à la place de la saisie ; dans le fil, « ● Waiting for your approval   6s ».
- **Écart de fonctionnement dans la maquette** : `esc stop the turn` alors qu'aujourd'hui `Esc` refuse (`n or Esc deny`) et `Ctrl+C` retire la demande. On ne change pas le fonctionnement : question 7.
- Fork : **oui** (`ya_permission_panel.rs`, `session_ui/ya_permissions.rs`, bloc de `frame.rs`). Restyle sans ligne upstream.
- Tests touchés : `ya_permission_panel.rs:584`, `:611` ; `tests/ya_permission_card_headless.rs` (cherche `"Permission · python_repl"`, `:27-28`) ; `crates/pa-cli/tests/ya_permissions_tui_pty_e2e.rs:399`, `:510` (cherchent « auto · no sandbox », « Permission · python_repl », « y allow once », `:46-50`).

### 1.5 Sélecteur de modèle et d'effort

- Aujourd'hui `/model` (`src/model_picker/render.rs:23-110`) : champ « Search models » entre deux filets `─` (`src/menu_panel.rs:240-256`), une ligne par modèle avec `›` et fond de sélection (`menu_panel.rs:96-132`), **effort déjà en ligne** en carrés `■□` avec `← →` (`render.rs:114-211`), à droite « current », « require sign in » et le fournisseur (`src/model_picker/mod.rs:778-788`), bloc de prix (`render.rs:214`), aide (`:290-315`). **Pas de favoris.** `/effort` est un autre sélecteur (« Thinking Level », cases `[x]`, `src/config_selector.rs:405-475`). Les deux remplacent l'éditeur dans la zone du bas (`frame.rs:47-71`).
- Cible (`Modeles.png`) : « Model  type to filter », colonne du fournisseur, niveaux d'effort écrits en mots sur la ligne choisie (le niveau courant en gras), étoile des favoris, aide `↑↓ model  ←→ effort  f favorite  enter use  esc close`. Pas de filets.
- **Favoris** : l'extension les garde dans un réglage VS Code (`extensions/vscode/src/ya/favorite-settings.ts:1-8`, `yusagent.favoriteModels`), que le CLI ne peut pas lire. Ajouter `f favorite` est une fonction nouvelle : question 8.
- Fork ou upstream : upstream (le fork n'ajoute que la variante Permissions, `choice_picker.rs`, `config_selector.rs`).
- Tests touchés : `model_picker/tests.rs:242` (`renders_the_ts_inline_panel_shape`), `:442`, `:477`, `:596` ; `choice_picker.rs:198` ; `config_selector.rs:751` ; `tests/model_picker_provider_headless.rs:299`.

### 1.6 Accueil

- Aujourd'hui : conversation vide = splash (`src/view/layout.rs:277-279` vers `src/chrome.rs:363-465`). Zone de logo de 7 lignes **remplie d'espaces** (`chrome.rs:16-24`, YA-16), puis « yusAgent v… », « model … », « cwd … » (`:385-430`). Pas de branche, pas de sessions récentes, pas de ligne d'aide. Premier lancement : `onboarding.rs:268-358` (champ de points animé, zone de logo vide, « Welcome to **yusAgent** »).
- Cible (`Accueil.png`) : Uydu en grand (34 × 30 pixels), « yusAgent », dossier et branche, la saisie centrée (« What are we building? »), modèle et mode, « Recent » (3 sessions avec leur âge), ligne d'aide en bas.
- Données : la **branche git** n'est lue nulle part dans le TUI (aucun résultat pour `branch` hors `src/branch.rs`, qui est la gouttière des cartes). Lecture proposée : `.git/HEAD` du dossier de travail, dans un fichier `ya_*`, sans lancer `git`. Les **sessions récentes** : le TUI a un `roster` (`src/session_ui.rs:287`) dont chaque entrée porte `created`, `modified`, `first_message` (`crates/pa-daemon/src/worker/summary.rs:599-601`) ; les sessions enregistrées viennent du catalogue de la vue Agents (non vérifié en détail).
- Fork ou upstream : fichiers upstream modifiés par le fork (YA-16).
- Tests touchés : `src/chrome/tests.rs:795` (`splash_renders_logo_version_model_and_cwd`), `onboarding.rs:568` (golden) et `:870`, `tests/chat_open_first_frame_headless.rs:288`, `:313`, `:335`, `view/tests.rs:807`, et les e2e pty de `pa-cli` qui cherchent `yusAgent` dans le premier cadre (`docs/fork-changes.md:1082`).

### 1.7 Saisie

- Aujourd'hui (`src/view/editor_surface.rs:39-191`) : fond `UserMessageBg`, une ligne de fond vide au-dessus et au-dessous (`:66`, `:181`), invite `> ` (ou `! `, `!! `, `:54`), curseur en vidéo inversée, « ↑ N more » (`:63`, `:175`). **Pas de texte d'attente** (`None` passé par `src/view/panels.rs:111-118`). Au-dessus, ligne « Collapsed mode (ctrl+o to expand) » alignée à droite (`chrome.rs:470-506`). Autocomplétion ouverte sur un filet `─` (`editor_surface.rs:210`).
- Cible : même fond, `› ` en couleur de travail, texte d'attente « Ask yusAgent ». La ligne du mode de détail n'est dans aucune maquette : question 5.
- Fork ou upstream : upstream.
- Tests touchés : `view/tests.rs:133`, `:188`, `:1426` ; `chrome/tests.rs:979`.

### 1.8 Barre d'état et barre du haut

- **Barre du haut** (ligne 0, toujours affichée, `frame.rs:146-148`) : nom de la session centré, puis `$0.00` en Dim (`chrome.rs:334-358`). Cible : dossier en gras et branche à gauche, chemin à droite. Le coût passe dans le panneau (ou la ligne). Le nom de la session disparaît des maquettes : question 5.
- **Barre du bas** (`chrome.rs:519-596`), ordre de la zone (`view/panels.rs:15-72`) : file des messages, ligne du mode de détail, éditeur, barre, dock d'activité, ligne de vitesse.
  - À gauche : `tray_override` ou `← manage` (`chrome.rs:532-544`).
  - À droite, séparés par ` · ` : **fork** `auto · no sandbox` (`:546-552`) ; modèle `:effort` (`:553-563`, `:601-615`) ; `fast` (`:564-574`) ; contexte « 6.1k (5%) » (`:575-587`).
  - Dock : filet `─` (`chrome.rs:749`), « ◆ N subagents · ◷ N heartbeats · ▸ N shells · ⚙ N factory ».
  - Vitesse « N tok/s · avg M » avec `/speed on` (`chrome.rs:1032-1036`).
- Cible : « GPT-6 Luna · medium » à gauche ; « acts without asking · no sandbox » (auto) ou « asks before each action » (manuel) à droite. Le dock n'apparaît dans aucune maquette : question 5.
- Tests touchés : `chrome/tests.rs:816` (`top_bar_centers_name_with_cost`), `:830` (`tray_left_and_right_labels`, « faux-1 · 6.1k (5%) »), `:850`, `:876`, `:921`, `:965`, `:755`, tests du dock (`:3`-`:723`, `:997`) ; `tests/effort_tray_label_headless.rs:322`, `:355`, `:384` ; `speed_footer_headless.rs:305` ; `service_tier_headless.rs:296` ; `dock_arrows_headless.rs`, `dock_click_headless.rs` ; `pa-cli/tests/ya_permissions_tui_pty_e2e.rs` (« auto · no sandbox »).

### 1.9 Filets et cadres à retirer

`menu_panel.rs:240-256` (recherche des menus), `chrome.rs:749` (dock), `editor_surface.rs:210` (autocomplétion), `bash_card.rs:139-140` (commande `!`), `view/panels.rs:134-179` (boîtes de `/share` et `/reload`), `ya_permission_panel.rs:35` (gouttière `│`), gouttières `╰─` des cartes et des diffs (`src/branch.rs:10`).

## 2. Panneau : où couper la largeur

### 2.1 Écran alternatif seulement

- La session est en plein écran seulement : « the surface is fullscreen-only » (`src/view/frame.rs:146-147`). L'écran alternatif est armé à `src/interactive/render.rs:186-190` et entré au premier dessin (`src/app.rs:254-258`).
- Rien n'est écrit dans le scrollback pendant la session ; le défilement est virtuel (`src/view.rs:667-683`).
- Le scrollback n'est écrit qu'à la sortie et à la suspension, par `flush_to_main_screen` (`render.rs:372-390`), qui relit la pleine largeur (`render.rs:383`) et écrit splash, entrées et dock sans barre du haut (`src/view/flush.rs:23-53`).
- **Conséquence** : le panneau ne vit que dans le cadre de l'écran alternatif, jamais dans l'historique écrit à la sortie. Rien à faire de ce côté.

### 2.2 Point de coupe

La largeur n'est lue qu'une fois par dessin : `app.rs:264-268` (`terminal.size()` puis `view.render_frame(width, height)`). Elle n'est pas gardée sur la vue. En headless : `app.rs:319-320` (`render_frame_text`).

- **Option A, dans `frame.rs`** : une `content_width` après le retour de l'onboarding (`frame.rs:36-42`), reportée à `:183`, `:191`, `:194`, `:233-234`, `:243`, `:267`, `:278`, `:283`, puis l'ajout du panneau. 12 à 18 lignes dans un fichier déjà modifié par le fork (estimation).
- **Option B, autour de `render_frame` (proposée)** : `app.rs:268` appelle `crate::ya_side_panel::frame(view, width, height)`, qui :
  1. décide si le panneau s'affiche (largeur ≥ seuil, réglage, pas d'onboarding ni de vue plein dock) ;
  2. appelle `view.render_frame(width - 34, height)` ;
  3. tronque chaque ligne à cette largeur (`pad_row` complète mais ne tronque pas, `frame.rs:356-363` ; `slice_line_by_column_strict`, `src/width.rs:523`), ferme un lien OSC 8 ouvert (comme le toast, `src/toast/mod.rs:156-160`) et ajoute les colonnes du panneau.
- Pourquoi B : le contenu reste aligné à gauche, donc curseur (`frame.rs:293-315`), clics et sélection gardent leurs coordonnées. Toasts (`toast/mod.rs:150-151`), indice « follow » (`frame.rs:367-386`) et panneau d'accord se recalent seuls sur la largeur reçue. La barre du haut, la saisie et la barre du bas suivent aussi la colonne de gauche, comme dans `Main.png`. `frame.rs` n'est pas touché.

### 2.3 Repli et caches

- `prepare_layout` vide hauteurs, mises en page et caches markdown dès que la largeur change (`src/view/layout.rs:330-362`, `:341-356`). Afficher ou cacher le panneau équivaut à un redimensionnement : correct, une repasse complète.
- Une fenêtre en pause dont la largeur change relance `resolve_sparse_geometry`, une passe O(entrées) (`src/view/lazy.rs:393-400`), et garde l'offset absolu : le contenu visible dérive comme lors d'un redimensionnement.
- Le handoff vers la vue Agents a pour clé `(width, options)` (`src/view/handoff.rs:10-12`) : une largeur différente perd les packs (coût, pas d'erreur).
- À la sortie, le flush en pleine largeur invalide les caches, et le retour d'une suspension aussi (`render.rs:338-361`) : deux repasses, déjà le cas sur un redimensionnement.
- Deux textes sont mis en forme à la largeur du terminal : statut du goal (`src/session_ui/notes.rs:31`) et `/tree` (`src/session_ui/commands.rs:657`), via `terminal_columns()` (`src/session_ui/sessions_fork.rs:460-462`). Avec le panneau, ils peuvent se replier une ligne de plus.

### 2.4 Défilement

- La molette ne regarde pas la colonne (`src/session_ui/keys.rs:110-116`) : au-dessus du panneau, elle fait défiler la conversation. Acceptable, ou interceptée (2.5).
- `page_size` dépend des lignes seulement (`view.rs:711-713`).

### 2.5 Sélection et clics

- **Sélection de texte : sans risque.** Seule la ligne est vérifiée (`src/selection.rs:393-408`), la surbrillance s'arrête à la ligne (`selection.rs:73-76`) et le texte copié vient des lignes de la conversation re-rendues, pas du cadre (`selection.rs:283-304`, `:505-525`). **Le texte du panneau n'est jamais copié.**
- **Clics et survol : à intercepter.** `click_target_at` ignore la colonne sur les lignes de la conversation (`src/view/click.rs:164-225`, `:276-295`) : un clic dans le panneau en face d'une carte la déplierait (`src/click_dispatch.rs:50-53`), le survol éclaircit toute la ligne (`frame.rs:204-209`), un clic en face de l'éditeur place le curseur hors du texte (`click.rs:219-224`).
- Remède : `SessionUi::handle_mouse` (`keys.rs:83-196`, fichier déjà modifié par le fork). Une ligne après le calcul de `row`/`col` (`keys.rs:101-102`) passe l'événement au module du fork, qui consomme appui, survol et molette sur les colonnes du panneau. 2 à 3 lignes.

### 2.6 Vue Agents et autres vues

- **Vue Agents** : surface et rendu à part (`src/agents_view/render.rs:11-25`, `:1100-1158`), sans `render_frame`. Le panneau en est absent sans code.
- **Vues qui prennent le dock** (factory, bash, mcp, info, heartbeats, goal, sélecteurs : `frame.rs:50-145`) : elles partagent le cadre. Le module du fork lit les mêmes champs que `frame_cursor` (`frame.rs:294-309`), publics dans la crate (`view.rs:81-111`), pour décider. 0 ligne upstream.
- **Onboarding** : `view.onboarding.is_some()` (`frame.rs:36`) ; `app::draw` sert aussi à l'onboarding (`src/interactive/onboarding.rs:173`). Panneau caché.

### 2.7 Images

Le cadre plein écran force le repli textuel des images (`frame.rs:19-23`, `src/image_component.rs:18-34`). Kitty et iTerm2 ne sont détectés que pour le flush de sortie (`src/terminal_image.rs:15-22`) ; pas de Sixel. **Aucun conflit** avec le panneau.

### 2.8 Lignes upstream estimées (estimation, option B)

| Fichier | Lignes | Changement |
|---|---|---|
| `src/app.rs` | 1 (`:268`) | appel du module du fork |
| `src/session_ui/keys.rs` | 2-3 | souris sur le panneau |
| `src/lib.rs` | 1-2 | déclaration des modules |
| `src/view.rs` | 0-3 | état du panneau sur `AgentView`, comme `ya_permission` (`view.rs:107-108`) |
| `src/view/frame.rs` | 0 | |

**5 à 10 lignes.** Les données (§3) ajoutent 2 à 4 lignes dans `session_ui/apply.rs`.

### 2.9 Tests exposés

- Non touchés : tests de vue à 37, 60, 80 colonnes (`view/tests.rs`, `layout_tests.rs`, `lazy_tests.rs`, `handoff_tests.rs`, `prepend_tests.rs`), qui appellent `render_frame` directement ; tests headless du chat, tous à 100 colonnes, sous le seuil.
- Exposés, si le panneau va aussi dans `render_frame_text` : `tests/ya_permission_card_headless.rs:382` (120 colonnes, fork ; assertions `!line.contains('✓')` à `:438`, `:492`). E2e pty de `pa-cli` à 120 colonnes : `ya_permissions_tui_pty_e2e.rs:45`, `exit_backfill_pty_e2e.rs:275`.
- Proposition : `render_frame_text` (headless) sans panneau, sauf dans les tests `ya_*` du panneau ; seuil ou réglage qui le cache dans les e2e existants.

## 3. Données du panneau

Le TUI et le pont ACP sont **deux clients du même démon, par le même protocole interne** (`src/daemon_client.rs:1-4`, `:60-109` ; pont : `crates/pa-daemon/src/acp/daemon.rs:60-81`, `:362-365`). Les trames `_yus/*` sont fabriquées par le pont à partir des événements que le TUI reçoit aussi. Le TUI n'a donc pas à « s'abonner » à `_yus` : un module du fork lit les mêmes événements, branché sur `session_ui/apply.rs:220-223`.

| Donnée | Le TUI reçoit déjà | Le démon a sans l'envoyer | Manque |
|---|---|---|---|
| **Contexte** | `ChromeState.context` (`src/chrome.rs:66`), de `get_session_stats.contextUsage` à chaque fin de tour (`src/session_ui/lifecycle.rs:729-751`, `src/interactive/run.rs:1380-1384`). Affiché « 6.1k (5%) » (`chrome.rs:575-587`). Calcul : `totalTokens` de la dernière réponse, sortie comprise, plus une estimation chars/4 des messages suivants (`crates/pa-daemon/src/session_stats.rs:177-234`). | `window` dans `_yus/usage` (`crates/pa-daemon/src/acp/ya_usage.rs:67-70`). | « left » : `window - tokens`. **Deux définitions** : l'extension prend l'entrée de la dernière requête, sans la sortie (`extensions/vscode/src/ya/usage.ts:83-91`). Question 3. |
| **Cache par requête** | Chaque `message_end` de l'agent avec son `usage` complet (input, output, cacheRead, cacheWrite, cost) (`crates/pa-tui/src/snapshot/decoder.rs:218-240` → `session_ui/apply.rs:699-741`). Seul `usage.output` est lu (`apply.rs:716-740`). | `<session>.usage.ndjson`, une ligne par appel (`crates/pa-core/src/session_engine/usage_log.rs:595-686`), sans commande pour le lire. | L'historique des 25 dernières requêtes : un anneau dans le module du fork, alimenté au `message_end`, avec la formule de l'extension `cacheRead / (input + cacheRead + cacheWrite)` (`usage.ts:83-91`, arrondi vers le bas `:65-67`) et la liste `NO_CACHE_PROVIDERS` (`ya_usage.rs:26`). Au rattachement : relire les messages du snapshot (présence de `usage` probable, non vérifiée). |
| **Tokens, coût, durée** | `chrome.cost_usd`, coût de la session et de ses sous-agents (`src/session_ui/panels.rs:91`, affiché dans la barre du haut `chrome.rs:353-356`). `roster` : `usage{inputTokens (cache compris), outputTokens, cost}` et `created` par session (`crates/pa-daemon/src/session_usage.rs:21-27`, `worker/summary.rs:599`). `inputTokens`/`outputTokens` ne sont lus nulle part dans `pa-tui`. | — | Durée : maintenant − `created`. Tout est reçu. |
| **Fichiers modifiés** | `ToolExecutionEnd` avec `details.diffs` (`apply.rs:440-453`), déjà compté par cellule « `╰─ path +N -M` » (`src/tool_card/ipython/diffs.rs:58-65`). | Instantanés git par tour, pris seulement pour les tours de l'extension (`crates/pa-daemon/src/acp/ya_turns/checkpoints.rs:1-23`). | L'agrégat de session. Cumul par chemin des `details.diffs` : approché (somme des modifications, pas un diff net), ignore `apply_patch` (`details: None`, `crates/pa-core/src/tools/ya_apply_patch.rs:68`) et les écritures de `bash()`. L'extension compte autrement : état avant le tour contre le disque (`extensions/vscode/src/ya/turn-files.ts:33-45`). Question 3. |
| **Serveurs** | `ListKernelBash` sondé toutes les 2 s (`src/session_ui/bash.rs:196-224`, `run.rs:1936-1951`) : commande, pid, état, `persistent` (`src/bash_view.rs:45-104`). Le champ `background` est ignoré. | Ports par `lsof` sur les groupes de processus, pour l'extension seulement (`crates/pa-daemon/src/acp/ya_turns/kernel.rs:675-731`), et filtre `background` (`:618-636`). | Les ports. Soit un `lsof` dans le module du TUI (même machine), soit `listening_ports`/`parse_lsof` déplacés dans un module partagé du fork. |
| **Variables Python** | Rien. | Action `kernel_variables` (`crates/pa-daemon/src/ya_permissions.rs:363-364`), réponse `{variables:[{name, type, rev, …}]}` (`prime-agent-runtime/src/rlm/ya_variables.py:1-12`), appelée par le pont à la fin d'une cellule (`acp/ya_turns/kernel.rs:557-592`). | L'appel côté TUI, par le canal `YaPermissions` qu'il utilise déjà (`session_ui/ya_permissions.rs:215`). Gérer « Kernel is not running ». |
| Modèle, effort, mode | `model_id`, `model_provider` (`chrome.rs:53-56`), suffixe d'effort (`chrome.rs:601-615`), booléen `ya_auto_no_sandbox` (`chrome.rs:94`, posé par `session_ui/ya_permissions.rs:163-167`). | — | — |

Coût de « 12 min » : un redessin par minute au repos si la durée est affichée. Proposition : la mettre à jour au prochain redessin seulement (pas de minuterie à elle).

## 4. Quota restant

### 4.1 Ce qui existe

- **Hook commun** : `OnResponseHook` (`crates/pa-ai/src/types.rs:64-65`) reçoit `ProviderResponse { status, headers }` (`crates/pa-types/src/ai/mod.rs:187-193`), noms en minuscules (`crates/pa-ai/src/utils_inner/http.rs:309`).
- **pa-core le jette** : l'enveloppe ne fait que `mark_first_byte()` (`crates/pa-core/src/session_engine/request_timing.rs:386-393`).
- **Limite atteinte seulement** : `retry-after` / `retry-after-ms` (`crates/pa-ai/src/utils_inner/stream_failure/http_retry.rs:15-45`), `resets_at` pour Codex (`crates/pa-ai/src/providers/openai_codex_responses/errors.rs:274-299`), mise en attente de la session (`crates/pa-core/src/session_engine/provider_park.rs:125-127`, marge de 30 s `:12`), message « Session is parked until … » (`crates/pa-daemon/src/agent_engine/turn/quota.rs:160`). C'est le comportement que décrit le README.
- **Aucun endpoint de quota** dans le dépôt (`api/oauth/usage`, `wham/usage` absents). Afficher le quota avant la première requête demanderait **un appel réseau en plus** : non proposé.

### 4.2 Par fournisseur

| Fournisseur | Ce que la réponse porte | Preuve | Jeté aujourd'hui |
|---|---|---|---|
| openai-codex (abonnement ChatGPT), **WebSocket** (défaut, `openai_codex_responses/mod.rs:224-231`) | Événement `codex.rate_limits` : fenêtre `primary` 5 h et `secondary` semaine, `used_percent`, remise. | Hors du code de yusAgent : `bench/smoke/ab/ya14-codex-plan.md:120-128` (relevé du 14/11 sur Codex CLI, qui cite `codex-api/src/endpoint/responses_websocket.rs:976`) ; `bench/smoke/codex_arm.py:395-416`. | Réponse du handshake (`let (stream, _response)`, `openai_codex_responses/websocket.rs:215`) ; l'événement tombe dans `_ => {}` (`crates/pa-ai/src/providers/openai_responses_stream.rs:984`). |
| openai-codex, SSE (`--no-websocket`) | En-têtes `x-codex-primary-used-percent`, `x-codex-secondary-*`, remises : **non vérifié, aucune trace dans le dépôt**. | `on_response` appelé (`openai_codex_responses/mod.rs:330-339`). | Tous les `x-codex-*`. |
| Anthropic, abonnement OAuth | En-têtes `anthropic-ratelimit-unified-*` (5 h, 7 j, remise) : **connus hors du dépôt, noms non vérifiés**. | `on_response` (`providers/anthropic/stream.rs:247-256`) ; seul `request-id` est lu (`:257-261`). | Tous. **Règle 7** : ce login est à retirer par Yusuf ; lire des en-têtes dans pa-core ne le touche pas. |
| Anthropic, clé API | `anthropic-ratelimit-*-remaining/reset` : limites par minute de l'organisation, pas un forfait (non vérifié). | Idem. | Tous. Pas de « Plan left » : la ligne disparaît. |
| OpenAI / Azure Responses | `x-ratelimit-*` par minute (non vérifié). | `openai_responses.rs:327-336`, `azure_openai_responses.rs:365-374` (seul `x-request-id`). | Tous. Pas de forfait. |
| Prime Inference, Bedrock, Google, Mistral, autres | Rien de connu dans le dépôt. | `openai_completions/stream.rs:611-618`, `bedrock/mod.rs:642-657`, `google.rs:291-307`. | — Pas de « Plan left ». |

### 4.3 Chemin proposé

1. **pa-core** : un module `ya_quota` qui chaîne `on_response`, lit les en-têtes connus par fournisseur et garde un instantané (pourcentages, remises, heure). Branché dans la chaîne de `session_engine/engine.rs:920-936`, sur le modèle de `usage_log.rs:967-976`. 1 à 3 lignes upstream (estimation).
2. **pa-ai, Codex WebSocket seulement** : relayer les en-têtes du handshake à `on_response` et/ou un hook pour les événements inconnus au `_ => {}`, sur le modèle d'`on_usage` (YA-13, `openai_responses_stream.rs:849-850`). 5 à 10 lignes dans la couche providers (règle 3, estimation).
3. **pa-daemon** : une action du fork (`YaPermissions{action:"quota"}`), pas un champ de `get_session_stats` (servi au RPC). 
4. **pa-tui** : lecture à la fin de chaque tour, comme `refresh_stats`.

Points ouverts : le quota est celui du compte, l'instantané celui de la session (deux sessions peuvent montrer des âges différents) ; noms exacts des en-têtes à confirmer sur une réponse interceptée. Proposition : une capture par `bench/tools/capture` lors d'un run que Yusuf lance, en relevant les noms d'en-têtes seulement (pas de valeurs de jetons). Questions 9 et 10.

## 5. Uydu en demi-blocs

### 5.1 Données

- `uydu-pixels.json` : `24x20` (panneau) et `34x30` (accueil), chacun 5 états (`working`, `thinking`, `done`, `failed`, `stopped`) et 14 `moon_frames`. Les états contiennent 10 couleurs, **sans la lune** (`#9DB8FF`), qui n'est que dans les images de lune.
- Les images de lune sont des grilles entières à superposer. Elles masquent déjà la lune derrière l'orbe (images 5 et 12 vides) et se posent sur des pixels de l'anneau (jusqu'à 11 pixels par image). Le README ne dit pas **quelle image de lune montrer au repos** : question 11.
- Une cellule porte deux pixels : `▀` (haut en couleur du texte, bas en couleur de fond) ou `▄`. Deux pixels de couleurs quelconques tiennent toujours dans une cellule : le dessin est exact. Pixel `null` : fond `Reset`, donc le fond du terminal (accueil) ou le fond du panneau.

### 5.2 Coût des redessins (estimation, annexe B)

| Taille | Cellules | Non vides | Cellules changées par image de lune | Octets par image (estimation) | À 5 images/s |
|---|---|---|---|---|---|
| 24 × 20 (panneau) | 24 × 10 = 240 | 91 | 1 à 13, moyenne 7,1 | moyenne 243, max 422 | ~1,2 Ko/s |
| 34 × 30 (accueil) | 34 × 15 = 510 | 167 | 1 à 21, moyenne 13 | moyenne 424, max 758 | ~2,1 Ko/s |

L'estimation compte une couleur de texte et une de fond complètes par cellule changée, plus un déplacement du curseur ; le moteur réel n'écrit les couleurs que quand elles changent.

- ratatui ne réécrit que les cellules modifiées (`ratatui-0.29.0/src/terminal/terminal.rs:198-201`), chaque dessin est encadré en sortie synchronisée DEC 2026 (`src/app.rs:276-279`, `:308`). Mais `render_frame` recompose toutes les lignes à chaque dessin (`app.rs:267`).
- Pendant un tour, le spinner tourne déjà à 80 ms (`src/interactive/run.rs:21`, `:31-38`) et ne redessine que si sa phase change (`run.rs:1985-2003`). La lune à 200 ms se cale sur cette échéance : **aucun dessin de plus pendant un tour**.
- **Arrêt au repos** : le spinner s'arrête hors tour (`run.rs:2004-2007`). Uydu suit la même règle. Le clin d'œil de `done` : une seule fois, puis immobile (README).
- Exception à corriger : le fond animé de l'**onboarding** redessine toutes les 120 ms sans jamais s'arrêter (`src/interactive/onboarding.rs:169-185`, `:286-288`). Il n'est pas dans les maquettes : question 12.

### 5.3 tmux, SSH, 256 couleurs, sans couleur

- **tmux** : le truecolor est gardé (`src/theme.rs:302-307`). Les demi-blocs sont du texte : aucun passthrough. Le support de DEC 2026 par tmux n'est pas vérifié ; sans lui, les deux séquences sont ignorées.
- **SSH** : rien de propre au rendu (`SSH_*` ne sert qu'au clavier et au presse-papiers, `src/enhanced_keys.rs:212-213`, `src/clipboard.rs:168`). ~1 à 2 Ko/s pendant un tour.
- **256 couleurs** : le repli est automatique (`detect_color_mode`, `theme.rs:283-309` ; `rgb_to_256`, `:216-275`). Les 11 couleurs de Uydu donnent 11 index distincts (233, 60, 103, 115, 147, 146, 189, 195, 180, 217, 231), **aucune collision** (annexe B). Le dessin reste lisible en 256 couleurs. `Apple_Terminal` et `TERM=linux` passent en 256 (`theme.rs:296-301`).
- **Sans couleur** : `NO_COLOR` est ignoré volontairement (`run.rs:196-197`, « match TS »). Il n'y a pas de mode monochrome. Proposition : sans couleur, la version d'une ligne. Question 13.

### 5.4 Largeur de `(•‿•)°` et repli ASCII

`unicode-width` 0.2.0, sans traitement des ambigus (`src/width.rs` ne corrige que tabulations, jamos, émoji, `:76-99`, `:270-332`) :

| Car. | Largeur calculée | Ambigu (EAW = A) |
|---|---|---|
| `•` U+2022 | 1 | oui |
| `‿` U+203F | 1 | non |
| `˙` U+02D9 | 1 | oui |
| `°` U+00B0 | 1 | oui |
| `×` U+00D7 | 1 | oui |
| `▀` U+2580, `▄` U+2584 | 1 | oui |

- `(•‿•)°` fait 6 colonnes pour le code. Un terminal réglé en « ambigus larges » (locales CJK, option de certains terminaux) en affiche plus et décale la ligne ; il casse aussi les demi-blocs du dessin. Les glyphes actuels (`◇◈◆`, `·`, `─`) ont déjà ce risque.
- Repli ASCII proposé : `(o_o)` travail, `(^_^)` réflexion, `(o_-)` fini, `(x_x)` échec, `(-_-)` arrêté, sans `°`. Déclenché par le réglage, ou par une locale sans UTF-8 (`LC_ALL`, `LC_CTYPE`, `LANG`). Question 13.

### 5.5 Interrupteur

Aucun réglage d'animation aujourd'hui (`src/settings_menu/mod.rs:150-344`). Proposition : un réglage du fork dans `settings.json`, avec une ligne dans `/settings`, et une variable d'environnement pour les tests :
- `animation` : on / off (off = Uydu fixe, lune au repos) ;
- `uydu` : `pixels` / `line` / `ascii` / `auto` (auto : pixels si UTF-8 et couleur, sinon ligne).

Ajouter une ligne à `/settings` touche `settings_menu/mod.rs` (upstream, 3 à 6 lignes, estimation). Sans elle : réglage dans `settings.json` seulement.

## 6. Thème

### 6.1 Aujourd'hui

- 49 rôles de texte (`ThemeColor`, `src/theme.rs:10-61`) et 9 fonds (`ThemeBg`, `:119-146`). Couleurs en hex, index 256 ou `""` (`Reset`) (`:158-214`).
- Thèmes intégrés `prime`, `dark`, `light`, embarqués (`crates/pa-types/src/themes.rs:7-23`). Défaut `prime` (`theme.rs:784-788`). Choix par `/settings` (« Theme », `src/settings_menu/mod.rs:335-344`), limité aux intégrés. Pas de commande `/theme`.
- **Thèmes utilisateur non branchés** : `load_theme_from_path` (`theme.rs:795`) n'a pas d'appelant, `--theme` est lu mais inutilisé (`crates/pa-cli/src/args.rs:357-360`).
- Dans les trois thèmes, `"text": ""` : **le texte courant suit déjà la couleur du terminal** (`crates/pa-types/themes/prime.json:40`).

### 6.2 Couleurs du README

| Rôle du README | Rôle existant | Remarque |
|---|---|---|
| Texte | `text` | Aujourd'hui `Reset`. Le garder `Reset` évite un texte sombre sur un fond inattendu : question 4. |
| Texte doux | `muted` | |
| Discret | `dim` | |
| Filet, jauge vide | `borderMuted` | |
| Fond du panneau | **aucun** | Nouveau : dans le module du fork (palette du panneau). |
| Fond de la saisie et du message | `userMessageBg` | |
| Travail | `accent`, `bashMode` | |
| Attente | `warning` | |
| Fini | `success` | |
| Erreur | `error` | |
| Ajout, Retrait | `toolDiffAdded`, `toolDiffRemoved` | |
| Fond ajout, Fond retrait | `toolDiffAddedBg`, `toolDiffRemovedBg` | |
| Jauge pleine | **aucun** | Nouveau, comme le fond du panneau. |

Proposition : deux thèmes intégrés `yusagent-dark` et `yusagent-light` (nouveaux fichiers JSON dans `crates/pa-types/themes/`), plus 3 à 4 lignes dans `crates/pa-types/src/themes.rs` (upstream : la liste et le `match`). Les deux rôles nouveaux restent dans un `ya_palette.rs` du TUI, choisi par le nom du thème : aucun rôle ajouté à l'enum upstream.

### 6.3 Couleurs écrites en dur ailleurs

- Hors `theme.rs` (calculs et conversions), seulement `ansi.rs` (sérialiseur SGR, `:74-85`) et `onboarding.rs` (surlignage, `:498-505`).
- Visibles : carrés d'effort `Rgb(0xa7,0x8b,0xfa)` quel que soit le thème (`theme.rs:492`) ; fonds par défaut `(16,16,16)` et `(255,255,255)` du surlignage de l'onboarding (`onboarding.rs:498-505`).
- `Modifier::REVERSED` (indépendant du thème) : `menu_panel.rs:274`, `:325`, `:388`, `prompt_highlight.rs:455`, `:458`, `:468`, `selection.rs:83`, `view/frame.rs:261`, `:377`, `view/editor_surface.rs:107`.

### 6.4 Fond clair ou sombre

- **Aucune détection** : pas de requête OSC 11, pas de `COLORFGBG`. Le code le dit (`theme.rs:487-489`, `:501-502`). Seul l'export HTML lit `COLORFGBG` (`crates/pa-core/src/export_html/theme.rs:214-233`).
- Options, sans rien de propre à un terminal :
  - (a) réglage explicite (`yusagent-dark` / `yusagent-light`) ;
  - (b) `auto` : requête OSC 11 (couleur de fond, standard xterm) au démarrage, délai court, repli sombre ; `COLORFGBG` si présent. Réponse de Warp, de tmux (qui répond lui-même) et en SSH : **non vérifiée**.
- Recommandation : (b) avec (a) pour forcer. Question 4.

### 6.5 Le fond du terminal

Jamais peint aujourd'hui : un seul `Text` sur la zone (`app.rs:287-289`), un `Clear(All)` au montage seulement (`app.rs:256-261`), les fonds posés span par span (`theme.rs:471-485`). Les cellules sans fond restent `Reset`. La refonte garde cette règle ; seuls le panneau, la saisie, la bande du message et les lignes de diff ont un fond.

## 7. Fonctions affichées mais coupées chez nous

Rien n'est retiré. Proposition d'affichage seulement.

| Fonction | Où elle apparaît | Comment elle est coupée | Ce que voit l'utilisateur | Proposition |
|---|---|---|---|---|
| Sous-agents | Groupe « ◆ subagents » du dock, toujours affiché (`src/chrome.rs:191-196`, `:907-922`) ; `/rlm-max-depth` ; `/context` cite « sub-agents » (`crates/pa-types/src/slash_commands.rs:60`) | `RLM_MAX_DEPTH = 0` (`crates/pa-core/src/settings/fork_defaults.rs:33`) | « ◆ 0 subagents » en permanence | Groupe caché à 0 ; `/rlm-max-depth` inchangé. |
| Heartbeats | `/heartbeat`, `/heartbeats`, groupe « ◷ » (`chrome.rs:924-930`) | **Pas coupés** (`fork_defaults.rs:26`) | Fonctionnent | Groupe caché à 0. |
| Factory | `/factory` ; groupe « ⚙ » si le démon l'annonce (`chrome.rs:197-199`) | Réglage `factory.enabled`, off **déjà upstream** | « The factory is disabled (off by default)… » (`src/session_ui/commands.rs:483-486`) | Rien. |
| Partage de traces | `/traces`, description « Preview, upload, or configure Prime Agent traces » (`slash_commands.rs:58`) | `TRACE_SHARING = false` (`crates/pa-core/src/agent_traces/ya_sharing_off.rs:11`, `:14`), `on` refusé (`crates/pa-cli/src/client_traces.rs:120-130`) | Panneau « Automatic uploads: Disabled » avec l'endpoint (`src/traces.rs:74-91`) ; `/traces on` sans identifiant lance d'abord un login (`src/session_ui/share.rs:136-141`) puis échoue | Description « (disabled in yusAgent) », comme `/update`. Le login avant refus est un défaut de fonctionnement : question 14. |
| `/update` | Menu « Self-update (disabled in yusAgent) » (`slash_commands.rs:62`) | `SELF_UPDATE = false` (`crates/pa-cli/src/ya_update_off.rs:12-16`) | Confirmation « Update Prime Agent … restart prime-agent » (`commands.rs:541-544`), puis « Updating — downloading… » (`share.rs:57-60`), puis l'erreur (`share.rs:78-79`) | Refus direct, sans confirmation ni « downloading » : question 14. |
| `/nightly` | `slash_commands.rs:63`, « Switch Prime Agent updates… » | Sans effet (dépend de `/update`) | Écrit `updateChannel`, suggère « Run /update » (`commands.rs:360`, `:378`) | Description « (disabled in yusAgent) ». |
| Télémétrie | `/telemetry` | Off et envoi coupé (`crates/pa-telemetry/src/sinks/analytics.rs:22`, `:103`) | « Telemetry is off (disabled in yusAgent). » | Rien. |
| `/refine` | `/refine`, ligne `harness-refinements` de `/settings` (`settings_menu/mod.rs:198`) | `HARNESS_REFINEMENTS = false` (`fork_defaults.rs:8-14`) | « Harness refinements are disabled in /settings » | Rien. |

Les descriptions de commandes sont dans `crates/pa-types/src/slash_commands.rs`, fichier upstream (une ligne par commande).

## 8. Découpage en PR

Chaque PR est utilisable seule. Tous les ajouts vont dans des fichiers `ya_*` ; les lignes upstream sont des estimations, à recompter dans chaque PR et à lister dans `docs/fork-changes.md`. Préfixe de prompt inchangé dans toutes.

| PR | Contenu | Lignes upstream (estimation) | Tests rouges prévus |
|---|---|---|---|
| **1. Thème et barres** | Thèmes `yusagent-dark` / `-light` et défaut ; détection du fond (§6.4) ; barre du haut (dossier, branche, chemin) ; barre du bas (modèle · effort, mode en clair) ; saisie (`›`, « Ask yusAgent ») ; bande du message ; filets retirés. | `pa-types/src/themes.rs` 3-4 ; `chrome.rs` 4-8 (appel des rendus du fork) ; `view/panels.rs` 1-2 ; `chat.rs` 2-3 ; `menu_panel.rs`, `editor_surface.rs`, `bash_card.rs` 1-2 chacun. **15 à 25.** | Thème résolu sans `Reset` pour les fonds du README, en sombre et en clair ; détection OSC 11 simulée (clair, sombre, pas de réponse) ; barre du haut et du bas (chaînes) ; message « › » sur une ligne ; aucun `─` dans un cadre de référence. Tests upstream adaptés : `chrome/tests.rs:816`, `:830`, `chat/tests.rs:117`, `view/tests.rs:188`. |
| **2. Panneau et ligne** | Panneau à droite (option B), Uydu **fixe**, contexte, cache (anneau de 25), session, fichiers, serveurs, variables ; ligne sous la saisie quand la largeur manque ou le panneau est caché ; `/panel` ; perte des blocs quand la hauteur manque (README). | `app.rs` 1 ; `keys.rs` 2-3 ; `lib.rs` 1-2 ; `view.rs` 0-3 ; `apply.rs` 2-4 ; `/panel` 1-3 (question 6). **8 à 16.** | Largeur 125 : panneau à droite, conversation à 91 ; 119 : ligne ; clic dans le panneau sans effet sur la carte d'en face ; texte copié sans le panneau ; anneau de cache (25 requêtes, formule de l'extension, Mistral sans part) ; cumul des fichiers ; variables après une cellule ; « Plan left » absent ; hauteur réduite (ordre du README). |
| **3. Uydu animé et accueil** | Lune à 5 images/s pendant travail et réflexion, clin d'œil une fois, arrêt au repos ; accueil (Uydu 34 × 30, saisie centrée, Recent, aide) ; version d'une ligne et ASCII ; interrupteur. | `run.rs` 3-6 (échéance de la lune sur celle du spinner) ; `layout.rs` 1-2 (accueil) ; `settings_menu/mod.rs` 3-6 si ligne dans `/settings`. **7 à 14.** | Image de lune selon le temps ; aucune échéance au repos ; clin d'œil joué une fois ; état par situation (étape, réflexion, fini, échec, arrêté) ; `animation off` ; repli ligne et ASCII ; accueil (chaînes). |
| **4. Étapes, bilan, diff** | Variante A en Rust (règles de `steps.ts`) ; « ● N steps durée » ; diff avec contexte et « N more lines » ; fichiers du tour sous la réponse. | `tool_card/mod.rs` 2-3 ; `view/rows.rs` 2-4. **4 à 7.** | Titres par cas de `steps.ts` (lecture, commande, modification, création, recherche, cellule) ; durée à droite ; bilan d'un tour fini, arrêté, en échec ; diff tronqué ; fichiers du tour. Tests upstream adaptés : `ipython/tests.rs:35` et suivants, `tool_card_live_timer_headless.rs`, `ya_permission_card_headless.rs:462-474`. |
| **5. Accord et modèles** | Restyle du panneau d'accord (fork) ; sélecteur de modèle (colonnes, effort en mots, aide). | `ya_permission_panel.rs` : 0 (fork) ; `model_picker/render.rs` 2-3. **2 à 3** (plus les favoris si question 8). | Chaînes du panneau d'accord (touches inchangées) ; sélecteur (fournisseur, effort en mots, niveau courant en gras). Tests adaptés : `ya_permission_panel.rs:584`, `model_picker/tests.rs:242`, pty `ya_permissions_tui_pty_e2e.rs`. |
| **6. Quota** | `ya_quota` dans pa-core ; Codex WebSocket ; action du démon ; « Plan left » dans le panneau et la ligne. | pa-core 1-3 ; pa-ai 5-10 (couche providers) ; pa-daemon 1. **7 à 14.** | En-têtes et événement simulés (fixtures, jamais de vrai appel) : pourcentages et remise lus ; fournisseur sans forfait → ligne absente ; instantané via l'action du démon. |

Ordre proposé : 1, 2, 3, 4, 5, 6. La PR 2 peut passer avant la 1 si Yusuf préfère voir le panneau d'abord : elle ne dépend pas du thème (palette du panneau dans le fork).

## 9. Questions à Yusuf

1. **Point de coupe** : option B (`app.rs:268`, autour de `render_frame`, `frame.rs` non touché) plutôt que A (dans `frame.rs`) ?
2. **Ordre des PR** : thème et barres d'abord (1), ou panneau d'abord (2) ?
3. **Définitions** :
   - (a) Contexte : celle de l'extension (entrée de la dernière requête) ou celle du TUI (sortie comprise, plus une estimation des messages suivants) ? Les deux écrans afficheraient sinon des valeurs différentes.
   - (b) Fichiers modifiés : cumul des `edit()` de la session (approché, sans `apply_patch` ni `bash()`), ou un vrai diff contre l'état de début de session (nouvel instantané, plus cher) ?
   - (c) « ↑ 412k » : entrées cache compris (ce que le roster donne) ?
4. **Thème** : détection automatique du fond par OSC 11 avec repli sombre, et réglage pour forcer ? Le texte courant reste-t-il `Reset` (couleur du terminal) ou prend-il `#D9DADF` / `#1F2026` ?
5. **Éléments absents des maquettes** : que deviennent le nom de la session (barre du haut aujourd'hui), la ligne « Collapsed mode (ctrl+o to expand) », le dock d'activité (sous-agents, heartbeats, shells, factory, interactif au clavier et à la souris), `← manage` et la ligne de vitesse ? Proposition : dock gardé sous la saisie, groupes à 0 cachés ; nom de la session dans la barre du haut à la place du dossier quand il existe ; ligne du mode de détail dans l'aide de l'accueil.
6. **`/panel`** : l'ajouter à la liste des commandes (`slash_commands.rs`, upstream, aussi lue par `-p` et le RPC pour reconnaître une commande) ou la traiter dans le TUI seulement, sans autocomplétion ? Ou un raccourci clavier ?
7. **Accord** : la maquette montre `esc stop the turn`, alors qu'aujourd'hui `Esc` refuse et `Ctrl+C` retire la demande. On garde les touches actuelles et on change seulement leurs libellés ?
8. **Favoris** du sélecteur de modèle : hors de « l'apparence seulement ». Les ajouter (où les garder : `settings.json` de yusAgent ?) ou retirer l'étoile de la maquette ?
9. **Quota, couche providers** : d'accord pour 5 à 10 lignes dans pa-ai pour Codex en WebSocket (événement `codex.rate_limits`) ? Sans elles, « Plan left » n'existe qu'en SSE (`--no-websocket`).
10. **Quota, vérification** : d'accord pour une capture d'en-têtes (noms seulement) lors d'un run que tu lances, pour Codex et pour l'abonnement Claude ? Ou l'abonnement Claude reste hors du ticket (règle 7) ?
11. **Uydu au repos** : quelle image de lune pour `done`, `failed`, `stopped` et pendant l'attente d'un accord (la 0 ?) ? La lune tourne-t-elle pendant `Waiting` ?
12. **Onboarding** : son fond animé redessine toutes les 120 ms sans fin. Le remplacer par Uydu (accueil) dans ce ticket, ou plus tard ?
13. **Replis** : sans couleur (`NO_COLOR`, aujourd'hui ignoré), version d'une ligne ? Repli ASCII déclenché par le réglage et par une locale sans UTF-8 ? Le texte proposé (`(o_o)`, `(^_^)`, `(o_-)`, `(x_x)`, `(-_-)`) te convient ?
14. **Fonctions coupées** : `/update` refusé tout de suite (sans confirmation ni « downloading ») et `/traces on` refusé sans login, ce qui change un peu leur fonctionnement : d'accord, ou libellés seulement ?
15. **Seuil** : panneau à partir de 120 colonnes, 34 de large (28 utiles), 3 d'écart, comme le README le propose ?

## 10. Contrôle de la PR 1 (PR #119, 17/12/2026)

Contrôle de Yusuf : clair et sombre conformes dans Warp, quatre corrections, un test vu rouge puis vert pour chacune. Tests rouges : commits `15a57273a`, `df7ba44e2`, `4d7ac3028`, `b099bbb69`, run `ci` 50072749804 (shard 5/8 : `ya_cli::tests::paint`, `top_bar`, `band`, `view` ; shard 7/8 : `ya_agents_view_theme_pty_e2e`, « timeout waiting for the background query »). Le shard 4/8 de ce run a aussi échoué sur `saved_session_wake_e2e.rs:228` (pa-daemon, « condition never became true »), comme sur `main` au run 50036467412 : hors de cette PR.

1. **Texte sur les fonds peints.** Fonds dont le texte gardait la couleur du terminal (relevé avant correction) : saisie (`view/editor_surface.rs:47`, texte `prompt_highlight.rs:410`, curseur `editor_surface.rs:106-109`, sélection en inversé) ; commandes slash (`chat_slash.rs:38`, `Span::raw` en `:70`, `:82`) ; lignes sélectionnées (`chrome.rs:958`, `menu_panel.rs:143`, `mcp_view.rs:625`, `heartbeats_picker/render.rs:200`, `:227`, `bash_view/render.rs:116`, `:142`, `tree_list/render.rs:36`, `agents_view/render.rs:889`) ; diff (`tool_card/ipython/diffs.rs:192`, `custom_message/refinement/layout.rs:31`, `:62`, `:93`). Déjà en couleur : `chat.rs:326`, `side_question.rs:188`, `ya_cli/band.rs:23`, `view/panels.rs:105`, `tool_card/mod.rs:168`. Correction : un passage sur l'image finie (`ya_cli/paint.rs`) au lieu d'une retouche par site, 9 lignes upstream (`view/frame.rs`, `view/flush.rs`, `agents_view/render.rs`). Tout span sans couleur (ou `Reset`) sur un fond peint prend `userMessageText`. Sous `prime`, `dark` et `light`, `userMessageText` est vide : le passage ne fait rien.
2. **Vue Agents ouverte en premier.** `detect_at_startup` prend le thème à changer (`&mut Theme`) ; `run_agents_view_surface` l'appelle après `Renderer::setup`, avant la première image. Une seule question par processus (`ASKED`) : la vue de conversation ouverte ensuite reprend la réponse.
3. **Barre du haut.** Le nom de session égal au dossier affiché n'est pas montré.
4. **Message de l'utilisateur.** `›` en colonne 1, texte en colonne 4 sur toutes ses lignes, deux colonnes de marge à droite, comme la saisie. Largeur du texte `width - 6` ; `band::row_count` passe `width - 2` au compte upstream (qui retire 4), ce qui donne la même largeur pour toute valeur de `width`.

Touches, préfixe, `-p`, RPC et ACP inchangés. Lignes upstream recomptées dans `docs/fork-changes.md`.

### Clôture de la PR 1 (17/12/2026)

- **Second contrôle de Yusuf**, conforme dans Warp sur `57f87282e` : clair, sombre, environ 50 colonnes, message aligné, nom de session, vue Agents. tmux non contrôlé.
- **Commits après ce contrôle** : `d3a4c93d5` et `be8d2836c` (tests seulement : sélection par `select_left`, réponse DA1 dans le test pty) ; `5e25b74de` (YA-18, ticket 51 : `saved_session_wake_e2e` compte « second ping », voir le ticket 51 §13).
- **CI du dernier commit** (`5e25b74de`) : les 17 checks requis en succès (`gh pr checks 119`), run `ci` 50119302002. Build macOS 50119283618 vert à la tentative 2 : la tentative 1 a été annulée sans runner ni étape, relance notée sur la PR. Binaire installé par `bench/smoke/tools/install-bin.sh 50119283618 5e25b74de919233c5e041020036e9037945e8899`.
- **Merge** : PR #119 mergée sur l'accord de Yusuf, commit `58a51029c` sur `main`.
- **Reporté** :
  - contexte et cache pré-remplis après une reprise : PR 2 ;
  - glyphes ou ASCII, accueil et rappel des touches : PR 4 ;
  - onboarding en thème clair : PR 4.
- **CI de `main` après le merge** (`58a51029c`) : run `ci` 50132767586 en succès ; build macOS 50132773174 (lancé à la main, `gh workflow run ya-build-macos-arm64.yml --ref main`) vert à la tentative 1.

## 11. PR 2 : le panneau (plan accepté le 17/12/2026)

Plan accepté avec six corrections de Yusuf, toutes suivies :

1. **Souris.** Seuls un appui commencé dans le panneau (son glisser et son relâché compris) et le survol du panneau restent au panneau. Un glisser commencé dans la conversation continue au-dessus du panneau, colonne ramenée au bord de la conversation, et se termine normalement (copie, remise à zéro de `left_mouse_dragged` et `pressed_click` dans `keys.rs`). La molette fait défiler la conversation. Test rouge : `crates/pa-cli/tests/ya_panel_mouse_pty_e2e.rs` (appui à gauche, glisser, relâché sur le panneau, texte copié par OSC 52).
2. **Barres avec le panneau** (maquette `Main`) : chemin en haut à droite (le premier à disparaître) ; sous la saisie, modèle · effort à gauche, « auto · no sandbox » à droite, sans contexte, cache ni coût. Panneau caché ou moins de 120 colonnes : disposition de la PR 1. Rappel « /panel  hide » en bas du panneau.
3. **« Edited » à la reprise.** Tout l'historique chargé (`historyBeforeEntryId` absent) : tout est compté. Sinon, rien n'est pré-rempli, le compte part de la reprise sous « Edited since resume ».
4. **Variables après une reprise.** Si le kernel n'est pas encore lancé (« Kernel is not running »), nouvelle lecture à chaque interrogation des commandes de fond (2 s), pendant 60 s au plus, seulement pour une session reprise. Le compte est celui de la liste de l'extension (`kernel_variables`).
5. **`lsof`** passe par `pa_types::platform::ya_guard::ports` (code déplacé du pont ACP), 1,5 s au plus, jamais deux à la fois (drapeau du TUI).
6. **`/panel` sous 120 colonnes** : le choix est gardé, note « The panel shows from 120 columns. ».

Autres choix :
- Uydu fixe (image 0 de la lune) : visage de travail pendant un tour (« Working », ou « Waiting » quand un accord est demandé) et avant le premier tour (sans mot) ; après le tour, selon la fin de la dernière réponse : « Done », « Failed » (`error`), « Stopped » (`aborted`). Le message du kernel (`working.message`) s'affiche sous le mot.
- Contexte et cache pré-remplis à la reprise depuis les réponses de l'instantané (report de la PR 1) ; une compaction après la dernière réponse remet le contexte à inconnu.
- Session : coût du titre (`chrome.cost_usd`), ↑ ↓ et âge lus dans le roster.
- Serveurs : commandes de fond de l'agent encore en cours qui écoutent un port. Leur nom suit la règle de titre de l'extension (`steps.ts:67-95`, repris dans `ya_cli/program.rs`) : `cd dossier && python3 -m http.server 8123` donne « http.server :8123 », `uv run uvicorn …` « uvicorn » (correction de Yusuf avant son contrôle, test vu rouge puis vert).
- Le rendu headless (`render_frame_text`) reste sans panneau : les tests headless existants ne changent pas.

Préfixe, `-p`, RPC et ACP inchangés : `/panel` est une commande `Client` (le parseur des commandes de session ne la retient pas, le RPC ne liste que modèles de prompt et skills, ACP ne lit pas la table).

### Clôture de la PR 2 (18/12/2026)

- **Contrôle de Yusuf**, conforme dans Warp sur `554ad39fd` : barres, panneau en clair, Done, Edited, « Server http.server :8123 », variables, sélection relâchée sur le panneau, clic et survol dans le panneau, `/panel` gardé après relancement, reprise pré-remplie, disposition sous 120 colonnes. Hauteur contrôlée par le chat (30 et 24 lignes). tmux non contrôlé.
- **Panneau à côté des écrans bash, arbre et réglages** : gardé affiché. À revoir en PR 4.
- **CI du dernier commit** (`554ad39fd`) : les 17 checks requis en succès (`gh pr checks 120 --required`), run `ci` 50159417054 à la tentative 2. La tentative 1 du shard 8/8 a échoué sur T11 de `ya_acp_rewind_e2e` (non listé) et sur deux tests listés ; job relancé seul avec l'accord de Yusuf, relance notée sur la PR. Constat de T11 : ticket 57 (`docs/tickets/57-rewind-bash-notice.md`), pas ajouté à « Instabilité probable ».
- **Build macOS** 50159403304 vert à la tentative 1, binaire installé par `bench/smoke/tools/install-bin.sh 50159403304 554ad39fdc5af6a2685881eb9273c3cb6dd1bd7e`.
- **Merge** : PR #120 mergée sur l'accord de Yusuf, commit `0d49f844a` sur `main`.
- **CI de `main` après le merge** (`0d49f844a`) : run `ci` 50256306931 en succès ; build macOS 50256411472 (lancé à la main, `gh workflow run ya-build-macos-arm64.yml --ref main`) vert à la tentative 1, binaire installé par `bench/smoke/tools/install-bin.sh 50256411472 0d49f844a58559e2ed24f8121dca17d26a1c2e2b`.

## 12. PR 3 : le quota (plan accepté le 18/12/2026)

Plan accepté par Yusuf, avec un ordre changé : les vrais en-têtes sont relevés avant d'écrire l'affichage. Branche `ya-56-quota`.

**Réponses de Yusuf** :
1. En-têtes vus à son contrôle, avant l'affichage.
2. Clé `headers` du faux modèle acceptée (étape B).
3. `on_usage` (YA-13) porte l'événement Codex, avec la garde du journal d'usage testée.

**Accepté pour cette PR** : un nouveau worker n'a pas de quota avant sa première réponse.

**Étape A, capture** (avant tout code d'affichage) :
- Le worker garde, en mémoire seulement, les noms et valeurs des en-têtes qui commencent par `anthropic-ratelimit-` ou `x-codex-` (dernière réponse), et l'événement `codex.rate_limits` entier (dernier reçu). Ce sont des pourcentages et des dates. Tout autre en-tête est ignoré. Jamais sur le disque, jamais dans le journal d'usage ni l'Output.
- Source : les hooks des appels que la session fait déjà (`on_response`, `crates/pa-ai/src/providers/anthropic/stream.rs:247-257` et `openai_codex_responses/mod.rs:330-339` ; `on_usage` pour l'événement, `openai_responses_stream.rs`, avant `_ => {}`). Aucune requête en plus.
- Lecture : action `quota` de `ya_permissions` ; `bench/tools/capture/ya56_quota_names.py` l'affiche par le socket du démon.
- Codex WebSocket : les en-têtes du handshake ne sont pas lus (une fois par connexion, pas par requête).
- Format attendu de l'événement (code public de Codex CLI, tag `rust-v0.169.0`) : `codex-api/src/rate_limits.rs:104-169`, lu dans `codex-api/src/endpoint/responses_websocket.rs:976-981` ; en-têtes SSE `x-codex-{primary,secondary}-{used-percent,window-minutes,reset-at}` (`rate_limits.rs:57-80`).
- Yusuf fait lui-même un appel Claude et un appel `gpt-6-luna` (compte ChatGPT gratuit, qui peut ne renvoyer aucun quota : ce sera noté).

**Étape B, après les captures de Yusuf** : parseur et affichage sur les noms et formats vus (remise en date, en heure ou en secondes), puis les tests prévus. Un nom non vu reste hors du code. Un fournisseur qui ne renvoie rien n'a pas de ligne.

**Captures de Yusuf (18/12/2026, binaire `307d460fd`, `ya56_quota_names.py`)** :
- Claude (abonnement, `claude-haiku-5-5`) : `anthropic-ratelimit-unified-5h-utilization` 0.18 et `-7d-utilization` 0.65 (part utilisée, de 0 à 1) ; `-5h-reset` 1797586200 et `-7d-reset` 1797915600 (secondes Unix) ; `-5h-status` et `-7d-status` `allowed`. Ignorés : `unified-status`, `unified-reset`, `representative-claim`, `fallback-percentage`, `overage-*`, `usage-scopes`.
- Codex (compte gratuit, `gpt-6-luna`, WebSocket) : `codex.rate_limits` avec `plan_type` `free`, une seule fenêtre `primary` (`used_percent` 2, de 0 à 100, `window_minutes` 43200, `reset_at` en secondes Unix), `secondary` null. Ignorés : `credits`, `promo`, `code_review_rate_limits`.
- Aucun en-tête `x-codex-*` vu (pas de test SSE) : hors du code. **Limite** : en SSE, pas de quota Codex.

**Règles de l'affichage (Yusuf)** :
- Une ligne par fenêtre reçue, nommée d'après sa durée : 300 min « 5 hours », 10080 « week », 43200 « 30 days » ; une autre durée en heures ou en jours. Restant = 100 − utilisé, borné entre 0 et 100.
- « resets 14:30 » à l'heure locale si c'est dans moins de 24 h, sinon « resets Tue 22 » ou « resets 11 Jan ». La remise affichée est celle de la fenêtre la plus courte.
- Un status différent de `allowed` : la ligne de cette fenêtre en rouge, avec « limit ». Aucune supposition sur les autres valeurs.
- Le quota montré est celui du fournisseur du modèle actuel ; l'instantané est rangé par fournisseur : après un `/model` vers un autre fournisseur, rien jusqu'à sa première réponse. Défaut vu au contrôle, test rouge : Claude, puis Codex, le panneau montre Codex seul (`ya_cli/tests/quota.rs`, `the_panel_shows_the_current_providers_plan_only`).
- Sous la saisie, sans le panneau : « plan N% », la fenêtre la plus courte.

**Choix de l'étape B** (validés par Yusuf le 18/12/2026, sauf l'heure de remise) :
- « limit » prend la place du pourcentage (rouge, nom et jauge compris) ; « plan N% » est en rouge si la fenêtre la plus courte est limitée.
- Une autre durée : en jours si elle tombe juste (1440 min « 1 day »), sinon en heures arrondies (90 min « 2 hours »).
- Le quota est relu après chaque réponse (`message_end`) et à l'attache d'une session, une lecture à la fois ; une attache efface le quota affiché (un autre worker).
- « Plan left » se place après la session dans le panneau et n'est jamais retiré faute de hauteur ; sous la saisie, « plan N% » part juste après le cache quand la largeur manque.

**Remise en temps restant (Yusuf, 18/12/2026)** : à la place de l'heure locale, « resets in 45 min », « in 1 h 15 », « in 4 days » (en jours dès 24 h, arrondi vers le bas). `ya_cli/zone.rs` (lecture du fichier `TZif`) et ses tests sont retirés. Cas non fixés, choisis : minutes sur deux chiffres après les heures (« in 1 h 05 »), « in 2 h » à l'heure pile, « in 1 min » au moins.

### Clôture de la PR 3 (18/12/2026)

- **Contrôle de Yusuf**, conforme sur `2f05d71e5` : Claude « 5 hours 78% », « week 31% », « resets in 3 h 45 » ; « plan 78% » sans panneau ; `gpt-6-luna` « 30 days 98% », « resets in 23 days » ; retour à Claude, fenêtres revenues sans nouveau message.
- **Tests rouges** : étape B, commit `0a5cf41df`, run `ci` 50268196033 (shard 2/8 : 4 tests de `ya_quota` ; shard 5/8 : 11 tests de `ya_cli::tests::quota` et `zone` ; clippy rouge aussi, deux lints de `ya_cli/quota.rs`, corrigés dans `c45ad6011`) ; remise en temps restant, commit `712660747`, run `ci` 50274329550 (shard 5/8 : `a_reset_reads_as_the_time_left`, `plan_left_shows_one_row_per_window`).
- **CI du dernier commit** (`2f05d71e5`) : les 17 checks requis en succès (`gh pr checks 121 --required`), run `ci` 50276980775 ; « Changelog fragment » vert (`.changes/ya-56-quota.md`).
- **Build macOS** 50276975114 vert à la tentative 1, binaire installé par `bench/smoke/tools/install-bin.sh 50276975114 2f05d71e582440ba1ec2a588317a8f313da60af4`.
- **Contrôle sur le serveur de capture** (`ya56_quota_names.py --check`, modèle et quota factices) : fenêtres 300 et 10080 min (Anthropic), 43200 min (Responses), aucun fichier du dossier agent ne cite le quota.
- **Merge** : PR #121 mergée sur l'accord de Yusuf, commit `4378c934b` sur `main`.
- **CI de `main` après le merge** (`4378c934b`) : run `ci` 50280889636 en succès ; build macOS 50280953764 (lancé à la main, `gh workflow run ya-build-macos-arm64.yml --ref main`) vert à la tentative 1, binaire installé par `bench/smoke/tools/install-bin.sh 50280953764 4378c934b2b99ebb1086b619e398db6c72a49f57`.
- **Limites gardées** : pas de quota Codex en SSE (aucun en-tête `x-codex-*` vu) ; un nouveau worker n'a pas de quota avant sa première réponse.

## 13. PR 4 : Uydu animé et accueil (plan accepté le 18/12/2026)

Plan accepté par Yusuf, écarts compris : barre du haut gardée sur l'accueil, pas de ligne dans `/settings`, recherche de la vue Agents sur 26 cellules, en-tête de la vue Agents inchangé. Branche `ya-56-accueil`. Limite : 12 lignes upstream.

**Réponses de Yusuf** :
1. Clin d'œil : le visage `done` à la fin du tour, gardé, sans minuteur.
2. Écrans bash, arbre et réglages : le panneau se cache tant qu'ils sont ouverts et revient à leur fermeture.
3. Ligne sous la saisie sans panneau : Uydu et son mot à gauche, puis le mode, qui part en dernier.
4. « Recent » : affichage seul.
- Onboarding : seulement la couleur de la ligne choisie et le fond fixe ; rien ne change dans le login, ses textes ni ses étapes (règle 7).

**Ce que fait la PR** :
- Uydu : la lune tourne pendant le travail et la réflexion, une image toutes les 200 ms, sur l'horloge du spinner (`view.pulse_frame`, phases de 80 ms) : aucune échéance à elle. Image 0 au repos et pendant l'attente d'un accord. Visage `thinking` quand l'activité est « Thinking ». `uydu_pixels.rs` regénéré par `docs/design/cli/uydu_rs.py` : 5 états sans la lune et 14 images de lune, en 24 × 20 et 34 × 30.
- Replis (`ya_cli/glyphs.rs`) : ASCII par le réglage `yaAscii` ou une locale définie sans UTF-8 (`LC_ALL`, puis `LC_CTYPE`, puis `LANG`) ; Uydu sur une ligne en ASCII ou avec `NO_COLOR` (`(o_o)`, `(^_^)`, `(o_-)`, `(x_x)`, `(-_-)`) ; `yaAnimation` (vrai par défaut) arrête la lune.
- Accueil (conversation pas encore commencée, terminal seulement) : Uydu 34 × 30, « yusAgent », le dossier et sa branche, la saisie au milieu (« What are we building? »), dessous le modèle · effort et le mode, « Recent » (3 sessions enregistrées du dossier et leur âge), la ligne des touches en bas, pas de panneau. Terminal trop bas, ou sans pixels : Uydu sur une ligne. Les images headless (`render_frame_text`) et le transcript de sortie gardent le splash d'upstream.
- Vue Agents : invite `›` en couleur d'accent, `modèle · effort`, plus de plafond de 28 cellules pour les titres.
- Onboarding : fond figé (plus de réveil toutes les 120 ms, sauf pour l'échéance d'une barrière headless) ; ligne choisie claire en thème clair.
- Après un changement de modèle : « Context » prend la fenêtre du nouveau modèle tout de suite (une requête `get_session_stats` au démon local).
- Panneau caché tant que la vue bash, l'arbre ou les réglages sont ouverts.

**Changements au plan** (signalés à Yusuf) :
- Ligne des touches sans « ctrl+r history » : le TUI n'a aucune touche d'historique (`ctrl+r` renomme une session dans la vue Agents).
- « Recent » : `list_saved_sessions` avec `scope: current`, par pages de 50 fichiers, 4 pages au plus, jusqu'à 3 sessions. Le `limit` de la commande compte les fichiers de tout le magasin, pas ceux du dossier : `limit 3` seul pouvait ne rien trouver.
- Âge de « Recent » : « now », « 12 min ago », « 3 h ago », « yesterday », « 4 days ago » (la vue Agents écrit « 12m »).
- Invite de saisie `>` en ASCII : 1 ligne upstream (`view/editor_surface.rs`), comptée dans la limite.
- L'accueil s'affiche sur une conversation pas encore commencée (aucun message, aucun coût, aucun tour fini), pas sur toute conversation vide : une session déjà entamée garde ses mesures (panneau ou ligne). Run 50297399072, shard 1/8 : `scripts/check_dock_events.py` attendait le coût « $0.42 » d'une session sans message, que l'accueil cachait.

**Contrôle de Yusuf (18/12/2026, `2018af3ca`)** : conforme (accueil, terminal bas, contexte après /model, panneau caché sous /settings, lune, « Waiting », ligne sans panneau, vue Agents, ASCII, `NO_COLOR`) ; onboarding en clair non contrôlé, accepté. Un défaut corrigé avant le merge : en ASCII, le badge « auto · no sandbox » gardait le « · » (`AUTO_BADGE` en dur, `ya_permission_panel.rs:32`). La ligne sous la saisie passe par `glyphs::auto_badge()` (« auto - no sandbox » en ASCII) ; la barre upstream (`chrome.rs:557`) garde la constante, elle n'est plus dessinée que par ses tests. Choix gardé : dans la vue Agents, l'effort « off » reste masqué (`agents_view_forest/summary.rs:28-30`).

### Clôture de la PR 4 (18/12/2026)

- **Contrôle de Yusuf**, conforme dans Warp, plus le chat sur un binaire Linux de `2018af3ca` avec un faux modèle : accueil, terminal bas, contexte qui suit /model, panneau caché sous /settings, lune pendant le tour, arrêtée au repos et pendant « Waiting », ligne sous la saisie sans panneau, vue Agents, ASCII (`LANG=C`, `yaAscii`) et `NO_COLOR`. Onboarding en clair non contrôlé, accepté.
- **Défaut corrigé avant le merge** : badge « auto - no sandbox » en ASCII ; tests vus rouges (run 50356904191, shard 5/8) puis verts.
- **CI du dernier commit** (`5fae18a2e`) : les 17 checks requis en succès (`gh pr checks 122 --required`). Run `ci` 50358807976 vert ; `secret guard (macos-15)` (run 50358807922) annulé à la tentative 1 sans runner ni étape, relancé seul avec l'accord de Yusuf (noté sur la PR), vert à la tentative 2.
- **Build macOS** 50358799818 vert à la tentative 1.
- **Merge** : PR #122 mergée sur l'accord de Yusuf, commit `b60bd5a70` sur `main`.
- **Après le merge** : build macOS de `main` 50366602214 (lancé à la main, `gh workflow run ya-build-macos-arm64.yml --ref main`) vert à la tentative 1, binaire installé par `bench/smoke/tools/install-bin.sh 50366602214 b60bd5a709920aa5f7a54de5d07bd33be3465556`. Run `ci` de `main` 50366509518 en succès.

## 14. PR 5 : étapes et diff (constat et plan, sans code, 18/12/2026)

Demande de Yusuf du 18/12/2026, après le merge de la PR 4 : constat et plan sans code d'abord, avec les lignes upstream estimées (fichier:ligne) et ce qui touche au préfixe. Lecture du code à `main` après le merge de la PR #122 ; rien compilé, aucun appel de modèle.

### 14.1 Ce qui existe

- **Répartition des cartes** : `tool_card/mod.rs:129-136` (`render_tool_card`) envoie `python_repl` vers `ipython::render` (`tool_card/ipython.rs:117`), `bash` vers `bash.rs`, le reste vers `generic.rs`. Le décompte des lignes a son propre aiguillage, sans peindre : `tool_card/mod.rs:371-387` (`count_tool_card`), appelé par `view/geometry.rs:66-76`. Rendu et décompte doivent rester d'accord : la fenêtre clairsemée (historique long) se règle sur les hauteurs comptées (`view.rs:614-640`).
- **Ligne repliée d'une cellule** (`ipython.rs:222-361`) : symbole (`✓`, `✗`, `◇◈◆` animé, `◇`), langage (`python`, `bash`, `bash · python`), aperçu du code ou de la première commande et `+N more`, `↑ N ↓ M lines`, durée collée, erreur, `exit N`. Ni verbe, ni durée à droite.
- **Ce que le TUI reçoit déjà** dans `details` du résultat (`crates/pa-core/src/tools/ipython.rs:450-500`) : `durationMs`, `status`, `stdout`/`stderr`/`result`, `error`, `diffs` (par `edit()` : `path` et le texte du diff de pa-core, lignes numérotées avec contexte), `bashCommands` (première commande, nombre, lignes) et **`bashRuns`** (chaque `bash()` : commande, code de sortie, sortie, durée, `stoppedByUser`, `:480-491`). Le TUI ne lit pas `bashRuns` aujourd'hui (`tool_card/ipython_details.rs:9-21`) ; l'extension les lit par le pont ACP (`_yus/bashRuns`, `extensions/vscode/src/ya/cells.ts:29-46`).
- **Règles des étapes de l'extension** (variante A) : `extensions/vscode/src/ya/steps.ts` (verbes `:52-60`, programme d'une commande `:81-99`, état `:102-111`, titre `:119-132`, plage de `read()` `:134-140`, détail `:169-197`, durée courte `:256-262`, étapes d'un tour `:273-301`, double étape modification + commande `:313-329`, texte du détail `:344-356`). Le type d'une cellule (`edit`, `write`, `read`, `shell`, `search`, `view`, `python`) se devine du code : `extensions/vscode/src/cell.ts:32-91` (`readCell`, analyse du Python en TypeScript), puis se corrige avec les vrais diffs et `bash()` (`cells.ts:95-128`). En Rust, rien de tout cela n'existe : à porter dans des fichiers `ya_*`.
- **Diff** (`tool_card/ipython/diffs.rs`) : une ligne `    ╰─ <chemin> +N -M` par fichier, toujours (`:13`, `:50-68`, `:89-108`) ; lignes numérotées sur fond plein en Details et All (`:137-233`), séparateur ` ⋮` ; pas de « … N more lines ». Le niveau par défaut est Overview (`view.rs:295`) : diffs repliés (`chat.rs:47-49`).
- **Retour d'`edit()` du fork** : `is_edit_confirmation` (`tool_card/ipython_details.rs:163-173`) ne reconnaît que « Edited <chemin> » seul ; notre `edit()` renvoie aussi les lignes numérotées (`docs/fork-changes.md:257`), donc en All la sortie répète le diff.
- **Tour** : le fil est une liste plate d'entrées (`chat.rs:83-121`) ; un tour = les entrées entre deux `User`. Aucune ligne de bilan, aucune durée de tour gardée. Les messages rejoués portent un `timestamp` (`snapshot.rs:443-457`). La fin d'un tour arrive par `agent_end` (`snapshot/decoder.rs:217`) ; le fork enregistre déjà chaque réponse finie (`session_ui/ya_panel.rs:134`, `ya_cli.record`).
- **Fichiers modifiés** : le panneau les additionne déjà par fichier pour la session (`ya_cli/state.rs:42-80`, `Edited`), à partir des mêmes `details.diffs`. Rien par tour.
- **Cache de rendu** : les lignes d'une entrée sont gardées par niveau de détail (`view.rs:632-637`) ; replier les étapes d'un tour fini demande de marquer ses entrées comme périmées à la fin du tour (`mark_entry_stale`, `view.rs:624`), ce que le fork peut faire depuis son propre code.

### 14.2 Cible (maquettes `Main` et `Diff`)

- Pendant le tour : une ligne par étape, `symbole Verbe cible  détail` et la durée à droite (`× Ran pytest tests/test_auth.py  1 failed, 11 passed   2.1s`, `· Read auth/refresh.py  lines 12-58`, `± Edited auth/refresh.py  +2 -1`) ; l'étape en cours en gras avec un point de couleur de travail et sa durée (`● Running pytest -q   4s`) ; sous une modification, son diff court.
- Tour fini : `● 5 steps  38s`, les étapes repliées, puis la réponse. Dans `Diff`, la modification reste visible avec son diff (contexte, lignes retirées puis ajoutées sur leur fond, `… 14 more lines`), et sous la réponse la liste des fichiers du tour avec `+N -M` alignés à droite.

### 14.3 Plan proposé

Fichiers du fork (nouveaux) : `ya_cli/steps.rs` (règles de `steps.ts` et `readCell` utiles au titre : type, fichiers, commande ; `program()`), `ya_cli/step_card.rs` (rendu et décompte d'une cellule en étape), `ya_cli/turn.rs` (bilan du tour, repli, fichiers du tour, durée), `ya_cli/diff.rs` (diff court, « … N more lines », retour d'`edit()` retiré de la sortie), et leurs tests.

Comportement proposé :
- Overview (défaut) : une étape par cellule (deux pour une cellule qui modifie puis lance une commande, comme l'extension), diff court sous une modification ; tour fini : `● N steps  durée`, étapes repliées, les modifications gardées avec leur diff (maquette `Diff`) ; fichiers du tour sous la réponse.
- Details : les étapes d'un tour fini restent dépliées ; diff entier.
- All : la carte upstream d'aujourd'hui (code, sortie), sous la ligne d'étape.
- Clic sur `● N steps` : déplie ou replie le tour (comme le clic sur une carte aujourd'hui, `click_dispatch.rs:52`).
- Durée d'un tour : mesurée en direct (début du tour à `agent_end`) ; au rejeu, différence des `timestamp` du premier et du dernier message du tour (approchée : le dernier horodatage est le début de la dernière réponse), ou absente comme dans l'extension : question 3.
- Cellules autres que `python_repl` (outil `bash`, MCP, cartes génériques) : inchangées.
- ASCII : symboles et `…` par `ya_cli/glyphs.rs` (`v`, `x`, `*`, `-`, `+-`, `...`).

### 14.4 Lignes upstream estimées (estimation)

| Fichier:ligne | Changement | Lignes |
|---|---|---|
| `tool_card/mod.rs:130-132` | branche `python_repl` de `render_tool_card` vers le rendu d'étape du fork | 1 |
| `tool_card/mod.rs:381-383` | même branche dans `count_tool_card` (décompte) | 1 |
| `view/rows.rs:199-215` | entrée `Tool` : bilan du tour avant sa première étape, repli après la fin | 1-2 |
| `view/geometry.rs:66-76` | décompte de l'entrée `Tool` : même règle | 1 |
| `view/rows.rs:167-197` | entrée `Assistant` : fichiers du tour sous la dernière réponse | 1 |
| `view/geometry.rs:31-43` | décompte de l'entrée `Assistant` : même règle | 1 |
| `view/rows.rs:24-69` (`conversation_leading`) | une entrée repliée ne compte pas comme voisine (espacement) | 0-2 |
| `click_dispatch.rs:52` | clic sur le bilan d'un tour | 0-1 |
| **Total** | | **6 à 10** |

Fin du tour (péremption des entrées, durée) : depuis `session_ui/ya_panel.rs` (fork), 0 ligne upstream.

Si les étapes ne se replient pas à la fin du tour (question 2), les lignes de `rows.rs:199-215`, `geometry.rs:66-76` et `conversation_leading` tombent : **3 à 5**.

### 14.5 `scripts/check_ipython_diff_frames.py`

Le contrôle lance notre binaire et un binaire TS figé (`TS_ARCHIVE_SHA256`, `:26`) dans un pty, en 80 et 120 colonnes (`:200`), sur un `edit()` simulé, et compare cellule par cellule la zone qui va de la ligne `╰─ <chemin>` (`:63`) au texte de fin, aux quatre niveaux du cycle Ctrl+O (`:139-148`, `frames_equal` `:178-183`). Il tourne en CI sur le shard 1 (`.github/workflows/ci.yml:362`, `:397-405`), et un échec fait échouer le shard. Précédent : la PR 1 y a mis le thème `prime` pour notre binaire (`:114-117`), et `lifecycle_lib.py:63` cache le panneau (`yaPanel: false`) dans tous les contrôles.

Le restyle du diff et la ligne d'étape changent cette zone : sans rien faire, le contrôle échoue.

| Option | Ce que vérifie le contrôle ensuite | CI | Lignes upstream |
|---|---|---|---|
| **A. Rendu upstream derrière un réglage** (`yaSteps`, vrai par défaut ; le contrôle le met à `false` pour notre binaire, comme le thème) | La parité avec TS reste mesurée, sur le rendu upstream gardé dans le binaire. Le nouveau rendu est couvert par nos tests (pas par ce contrôle). | Vert sans autre changement ; le rendu upstream reste compilé et testé. | Script : 2-3 (comme `:114-117`). Code : 0 de plus (l'aiguillage de 14.4 lit le réglage dans le fork). Règle 5 : une variante est un réglage. |
| **B. Adapter la référence** : notre binaire comparé à des images attendues du fork (fichier de référence dans `scripts/`), plus à TS | Notre rendu exact, au caractère et au style près, aux quatre niveaux. Le contrôle n'est plus un contrôle de parité. | À régénérer à chaque retouche du rendu (fichier de référence, ou script qui la produit). | Script : 15-30 réécrites (comparaison, reçu, `not_verified`) ; fichier de référence nouveau. |
| **C. Comparer seulement ce qui ne change pas** : la zone réduite aux lignes de diff numérotées (texte et signe), hors ligne `╰─`, hors fonds | Une parité partielle (contenu des lignes), plus celle des styles. | Fragile : dépend du format choisi pour le diff court. | Script : 10-20. |
| **D. Le contrôle ignore notre binaire** (sauté ou marqué « fork » dans `not_verified`) | Plus rien pour le binaire du fork. | Vert, mais une couverture perdue. | Script : 3-5. |

Recommandation : A. Elle garde la mesure de parité utile pour les `cherry-pick` d'upstream, ne coûte presque rien en lignes, et donne aussi à Yusuf un moyen de comparer les deux rendus. Conséquence : le rendu upstream des cellules reste un chemin vivant, à garder compilé.

### 14.6 Tests exposés

- Inchangés si le rendu d'étape passe par une fonction du fork appelée à l'aiguillage : `tool_card/ipython/tests.rs` (appellent `ipython::render` directement), `chat/tests.rs:410` (`ipython_card_done_line`, idem).
- Touchés par la vue (rendu dans le fil) : `tests/tool_card_live_timer_headless.rs` (5 mentions de `ipython`), `tests/touch_click_headless.rs` (6), et du fork `tests/ya_permission_card_headless.rs:462-474` (`✓` / `✗`), `crates/pa-cli/tests/ya_permissions_tui_pty_e2e.rs:54-59`, `:438`, `:492`, `:515`, `:526` (cherchent `python · <code>` et `✓`).
- Option pour les réduire : comme l'accueil (PR 4), le rendu d'étape seulement dans le cadre du terminal (`ya_cli::panel::frame`), et `render_frame_text` (images headless) garde les cartes upstream. Les tests headless upstream restent alors valides ; le pty e2e du fork (`ya_permissions_tui_pty_e2e.rs`) change de toute façon.

### 14.7 Préfixe, `-p`, RPC, ACP

Rien ne change dans le prompt système, les définitions de tools ni les messages : tout est dans le TUI, à partir de `details` déjà reçus. `-p`, RPC et ACP n'affichent pas de carte TUI ; le pont ACP (`ya_cell_display.rs`) n'est pas touché. Login inchangé.

### 14.8 Questions à Yusuf

1. `check_ipython_diff_frames.py` : option A, B, C ou D (§14.5) ?
2. Tour fini : étapes repliées sous `● N steps durée` (maquette `Main`, 6 à 10 lignes upstream) ou toujours visibles (3 à 5) ? Et les modifications restent-elles visibles avec leur diff une fois repliées (maquette `Diff`) ?
3. Durée d'un tour rejoué : approchée par les horodatages, ou absente ?
4. Diff court en Overview : combien de lignes avant « … N more lines » (la maquette en montre 9) ? Et en Details : entier ?
5. Niveau All : la carte upstream sous la ligne d'étape, ou seulement le code et la sortie, sans sa ligne repliée ?
6. Rendu d'étape dans le terminal seulement (images headless inchangées, comme l'accueil) ?
7. Détails propres aux commandes (`1 failed, 11 passed` dans la maquette) : l'extension ne les calcule pas ; on garde le détail de l'extension (`error`, `exit 1`, durée) ?

### 14.9 Réponses de Yusuf (18/12/2026)

1. Option A : réglage `yaSteps`, rendu upstream gardé ; `check_ipython_diff_frames.py` le désactive pour notre binaire comme pour le thème.
2. Les étapes se replient en fin de tour sous `● N steps  durée`. Les fichiers modifiés et leur diff restent affichés une fois repliés, comme dans la maquette `Diff`.
3. Tour rejoué : pas de durée.
4. Overview : 9 lignes de diff, puis « … N more lines ». Details : diff entier.
5. Niveau All : oui, carte upstream sous la ligne d'étape.
6. Oui, nouveau rendu dans le terminal seulement ; images headless et tests upstream inchangés.
7. Détail d'une commande comme l'extension (`error`, `exit N`, durée). Pas de « N failed, M passed ».

Plan validé avec ces réponses, dans la limite de 10 lignes upstream ; au-delà, arrêt et signalement.

### 14.10 Contrôle de Yusuf et corrections (18/12/2026)

Contrôle de la PR #123 (faux modèle sur un binaire Linux, puis un tour réel avec gpt-6-luna dans Warp) : conforme, sauf :

1. **Défaut** : le clic sur `● N steps` basculait la carte de la première cellule (`toggled_cards`). Corrigé : l'état « tour déplié » est propre au fork (`ya_cli::turn::Steps::unfolded`, par id de la première cellule) ; `toggle_card_expansion` passe d'abord la main à `ya_cli::turn::toggle` (3 lignes upstream, `view/expansion.rs`). Le tour déplié se lit comme pendant le tour en Overview (diff à 9 lignes puis « … N more lines »), sans carte upstream ; un second clic le replie ; Ctrl+O replie tous les tours, comme il remet les cartes au niveau.
2. **Décompte** : `N` compte les lignes d'étape seulement. Une carte qui n'est pas une cellule `python_repl` n'est pas une étape : elle n'est ni comptée ni repliée.
3. **Durée** : la partie modification d'une cellule découpée (modification puis commande) prend le temps de la cellule hors de ses commandes (`durationMs` de la cellule moins celui des `bash()`). L'extension ne lui en donne pas.

Une cellule donne au plus deux étapes (règle de l'extension, §14.3) : le test du clic prend la cellule du cas réel (lecture, `edit()`, test), qui en donne deux.

## Annexe A. Constats secondaires

- `render_frame` recompose tout le cadre à chaque dessin (`app.rs:267`) ; le panneau s'y ajoute sans changer ce coût de façon notable (34 colonnes de spans).
- Carrés d'effort d'une seule couleur en clair comme en sombre (`theme.rs:492`) : à revoir avec le sélecteur (PR 5).
- Le surlignage de l'onboarding suppose un fond sombre (`onboarding.rs:486-505`) : faux sur un terminal clair (corrigé par la PR 4, §13).

## Annexe B. Scripts de mesure

`uydu_cost.py` : pour chaque taille, superpose chaque image de lune à l'état `working` (pixel de lune prioritaire), découpe en cellules de deux pixels, compte les cellules qui changent d'une image à la suivante (boucle de 14), et estime les octets : 19 octets par couleur 24 bits (`ESC[38;2;R;G;Bm`), 3 octets pour le glyphe, 8 pour le déplacement du curseur. Sortie du 17/12/2026 :

```
24x20 working: grille 24x20 px = 24x10 cellules (240), non vides 91; image entière ~3430 o ; cellules changées par pas: min 1 max 13 moy 7.1 ; octets par pas (estim.) moy 243 max 422 ; à 5 i/s ~1215 o/s
34x30 working: grille 34x30 px = 34x15 cellules (510), non vides 167; image entière ~6712 o ; cellules changées par pas: min 1 max 21 moy 13.0 ; octets par pas (estim.) moy 424 max 758 ; à 5 i/s ~2121 o/s
24x20 cellules différentes working->done 6
```

`q256.py` : recopie de `rgb_to_256` (`theme.rs:219-275`) appliquée aux 11 couleurs. Sortie :

```
#14151A 233  #5A688C 60  #7F8FBE 103  #86D3A3 115  #9DB8FF 147  #A3B2DC 146
#C6D1F0 189  #E6ECFF 195  #E8C27A 180  #F2A3B4 217  #FFFFFF 231
collisions: {}
```

Les deux scripts seront ajoutés à `bench/tools/` ou au ticket si Yusuf veut les garder.

# Ticket 51 : `[python-skills-unavailable]` dans une seule des requêtes d'une session

Constat d'abord, sans code. Ce ticket est ouvert à la suite d'un échec du `ci` de la PR #111 (ticket 48, réflexion visible). Le commit en cause ne touchait que du CSS et de la doc.

**But** : trouver la cause, puis rendre le test déterministe. Un test du fork qui échoue au hasard se rend déterministe : on ne le liste pas comme instable (décision de Yusuf du 14/12).

## Constat (run `ci` 49346491006, commit 488536d9b, shard 8/8)

Test : `a_rewind_then_a_prompt_continues_from_before_the_prompt`, en T7 (`crates/pa-cli/tests/ya_acp_rewind_e2e.rs:789-807`, ticket 43). Il s'appuie sur le vrai binaire, un serveur de modèle local et un kernel réel. Il envoie le prompt ALPHA puis le prompt BRAVO, revient avant BRAVO, puis envoie CHARLIE. Il compare ensuite la deuxième et la troisième requête au modèle jusqu'au point du retour.

- **Assertion en échec** (`:807`) : « the request runs to the point as before ».
- **Deuxième requête (BRAVO)** : elle commence par un message utilisateur `[python-skills-unavailable]`, avant ALPHA. Il dit : « These installed Python skill modules failed to import into the Python kernel ». Les 8 modules intégrés y sont listés, chacun avec « No module named … » : `agent_message`, `agent_observe`, `attach_image`, `compact`, `edit`, `goal`, `refine`, `rlm_heartbeat`.
- **Troisième requête (CHARLIE, après le retour)** : ALPHA, `answer 1`, `[conversation-rewound] …`, puis CHARLIE. Le message `[python-skills-unavailable]` n'y est plus.
- **Même code Rust, run vert** : ce test passe sur `f21909885` (run 49314096079), avec un code Rust identique, puisque 488536d9b ne change que du CSS et de la doc. C'est donc un échec au hasard.

## Ce que dit le code

- **Origine du message** : le message est produit par `notice_message` (`crates/pa-core/src/session_engine/skills_unavailable_notice.rs:36-50`). Son texte vient de `notice_content` (`:18-34`).
- **Quand il est déposé** : au démarrage du kernel, l'amorçage signale les imports de skills en échec par le rappel `on_unavailable_skills` (`crates/pa-core/src/session_engine/engine.rs:557-570`). Ce rappel dépose la ligne dans `boot_notice_rows`, et elle part avec le prochain tour admis, avant son prompt.

## Deux questions, et ce qu'elles touchent

1. **Les 8 modules intégrés en échec au démarrage du kernel, d'un coup.**
   - **Hypothèse** : le dossier des skills n'est pas encore importable quand le kernel s'amorce. Ce serait une course entre l'installation ou la synchronisation des skills et l'amorçage.
   - **À vérifier** : le chemin d'import, l'ordre de démarrage et ce que contient la venv du kernel en CI.
   - **Usage réel** : si la course existe hors CI, le modèle apprend en début de session que `edit()`, `goal()`, `compact()`, etc. sont indisponibles, alors qu'ils marchent peut-être une fois le kernel prêt. Cela peut changer son comportement, pas seulement le test.
2. **Le message disparaît après un retour en arrière.**
   - Il est dans la requête de BRAVO, avant ALPHA, mais plus dans celle de CHARLIE. Pourtant, le retour se fait avant BRAVO, donc après ce message.
   - **Hypothèse** : la ligne déposée au démarrage n'est pas reconstruite par le retour (persistance, ou reconstruction du contexte depuis le fichier de session).
   - **Usage réel** : le début de la requête change après un retour. C'est un miss de cache possible, en lien avec le ticket 14 et le ticket 50, et le contexte du modèle devient incohérent.

## Suite proposée

1. Reproduire en local sans build lourd : lire les journaux du kernel du test (amorçage, marqueur des skills) dans les artefacts ou les journaux du run, et chercher d'autres occurrences dans les runs récents.
2. Trouver la cause de la question 1, puis de la question 2.
3. Rendre T7 déterministe : soit en attendant que le kernel soit prêt, soit en comparant les requêtes sans les lignes d'amorçage, selon la cause trouvée. Ce choix sera soumis à Yusuf.

## Constat (16/12/2026)

Branche `ya-51-skills-kernel`, depuis `main` à `f1b6bb737`. Premier commit : les notes de clôture du ticket 53, gardées en local. **Constat et plan seulement** : aucun code, rien compilé, aucun appel de modèle. Les lignes citées sont celles de `f1b6bb737`. `upstream/main` est à `35ca7fa93` (12/12/2026).

### Résumé

- **Deux défauts indépendants**. Il faut les deux, plus un tirage sur le temps, pour que T7 échoue :
  - **D1, CI seulement** : la venv du kernel de la CI n'a aucun skill installé, et les e2e passent `PRIME_AGENT_KERNEL_PYTHON`, qui n'installe jamais rien. Les 8 modules manquent donc **à chaque démarrage de kernel** dans ces tests. Ce n'est pas une course.
  - **D2, produit, usage réel** : sur le chemin du démon (ACP, VS Code), les lignes de la boîte du tour suivant du moteur partent au modèle mais **ne sont jamais écrites dans le fichier de session**. Tout ce qui reconstruit le contexte depuis le fichier les perd : retour en arrière, reprise. Le défaut est aussi dans upstream.
    - **Déjà noté** : c'est le ticket 34 (`docs/tickets/31-skills-mcp-reglages.md:624`), et le même fond que les chemins A et B du ticket 37 (`docs/tickets/37-annonce-hors-fichier.md`, §5.3 et §7), fermés sans correction le 25/11/2026 (§9). La PR A ferme les deux (réponse 1 de Yusuf, §7 ci-dessous).
  - **Le hasard** : l'heure à laquelle finit l'amorçage du kernel de préchauffage, comparée à l'admission d'ALPHA et de BRAVO.
- **Usage réel** :
  - D2 touche toutes les lignes de cette boîte : `[python-skills-unavailable]`, `[python-state-restored]`, les erreurs de model prompts et `[command-stopped]` au repos (ticket 52) ;
  - après un retour, la requête diverge à la place de la ligne perdue : au message 0 pour une ligne d'amorçage, donc tout l'historique sort du cache ;
  - D1 n'existe pas en usage normal, mais deux variantes locales sont possibles (§2.3, supposées).
- **Plan** : deux PR. B, la venv de la CI (petite), puis A, l'écriture des lignes dans le fichier (le produit).

### 1. Usage réel : sessions locales

**La ligne est-elle écrite dans le fichier de session ? Non, sur le chemin du démon.** Son absence dans les fichiers ne prouve donc rien. La chaîne :

1. L'admission met les lignes de la boîte devant le prompt (`crates/pa-core/src/session_engine/admission.rs:148-149`, et `:47-48` pour un message injecté).
2. La boucle émet un `MessageEnd` pour chaque message du prompt (`crates/pa-agent/src/agent_loop/entry.rs:33-38`).
3. Dans le worker, la session du moteur est en mémoire : « The engine session stays non-persisted (the worker owns the durable file) » (`crates/pa-daemon/src/agent_engine/lifecycle.rs:1058-1073`). L'écriture de pa-core (`persist_event`, `crates/pa-core/src/session_engine/mod.rs:414-443`) n'atteint donc pas le fichier.
4. Le relais des événements de la boucle vers le worker ne transmet, pour un `MessageEnd`, que les messages assistant, les résultats de tools et certains messages user. Un message `Custom` tombe dans `_ => {}` (`crates/pa-daemon/src/agent_engine/turn/run_once.rs:204-249`).
5. Le worker n'écrit que ce qu'il reçoit (`crates/pa-daemon/src/worker/turn.rs:614-645`), plus ses propres lignes de tête : `pending_next_turn` et l'annonce du ticket 31 (`turn.rs:1036-1047`).

Upstream a le même `_ => {}` (`upstream/main:crates/pa-daemon/src/agent_engine/turn/run_once.rs:265`).

**Ce qui a été cherché**, en lecture seule, sans ouvrir `auth.json` ni `models.json` :

| Source | Commande | Résultat |
|---|---|---|
| `~/.yusagent/sessions/*.jsonl` | `grep -rl '"customType":"python_skills_unavailable"'`, et le texte `python-skills-unavailable` | **0 session sur 92**. Les sessions vont du 21/11 au 16/12/2026 (date de l'en-tête). |
| mêmes fichiers | décompte des `customType` | aucun `python_skills_unavailable` ni `ipython_state_restored`, alors que **77 sessions sur 92** ont un instantané du kernel (`session-artifacts/*/kernel-state.dill`), donc un `[python-state-restored]` à toute reprise |
| `~/.yusagent/logs` (66 fichiers, 13/12 au 16/12) | `grep -i 'unavailable\|failed to install\|rebuilding kernel venv\|No module named'` | rien |
| captures (`bench/`, `/private/tmp`, `~/.cache/yusagent-bin`, `~/Desktop`) | `grep -rl 'python-skills-unavailable\]'` hors `.rs` et `.md` | rien |

**Conclusion** : nombre de sessions touchées, dates, builds et modules en échec **inconnus**. Les fichiers ne peuvent pas les contenir (D2), et aucun journal ne garde la sortie de l'amorçage.

**État actuel de la venv locale** (mesuré) :
- `.bootstrap-version` (16/12, 10:46) enregistre les 8 skills **pour deux builds** : `01ef4e08a` et `f1b6bb737`, sous `~/.cache/yusagent-bin/<sha>/skills/`. Les 16 dossiers existent.
- Les `.pth` des installations éditables pointent tous vers `f1b6bb737` (`site-packages/_editable_impl_*.pth`).
- Les 8 modules s'importent : `~/.yusagent/kernel-venv/bin/python -B -c "import importlib; …"` lancé depuis le scratchpad donne `OK f1b6bb737` pour chacun.

### 2. Cause des 8 modules en échec d'un coup

#### 2.1 Ordre au démarrage (prouvé)

1. `session/new` : le worker construit le moteur en tâche de fond, sans attendre le premier prompt (`crates/pa-daemon/src/worker/create.rs:638-648`).
2. La construction lance le préchauffage du kernel (`crates/pa-core/src/session_engine/engine.rs:735-743`). Le démon le demande toujours (`prewarm_ipython_kernel: Some(true)`, `crates/pa-daemon/src/agent_engine/lifecycle.rs:1203`).
3. Le démarrage du kernel résout d'abord l'interpréteur, et l'attend, avant de lancer `python -m rlm.repl` (`crates/pa-core/src/kernel/manager/startup.rs:101-123`, `:143`) :
   - **sans `PRIME_AGENT_KERNEL_PYTHON`** : `ensure_kernel_venv` (`crates/pa-core/src/kernel/bootstrap/mod.rs:228-291`). La venv est prête, ou elle est construite ou synchronisée **sous verrou** (`sync_python_skills`, `crates/pa-core/src/kernel/bootstrap/venv.rs:169-258` : `uv pip install --editable` des skills manquants), avant de rendre la main ;
   - **avec `PRIME_AGENT_KERNEL_PYTHON`** : aucune installation (`bootstrap/mod.rs:184-222`). Un skill absent donne seulement l'avertissement « will be disabled ». Il n'est pourtant pas retiré : la cellule d'amorçage l'importe quand même.
4. La cellule d'amorçage importe chaque skill. Un échec laisse un remplaçant dans `globals()` et imprime le marqueur (`crates/pa-core/src/kernel/bootstrap/runtime_code.rs:171-194`).
5. L'hôte lit le marqueur et appelle `on_unavailable_skills` si la génération est vivante (`crates/pa-core/src/kernel/provisioner.rs:1246-1263`). Le rappel dépose la ligne dans `boot_notice_rows` (`engine.rs:558-573`), que la session adopte (`engine.rs:1129`, `admission.rs:218-239`).

#### 2.2 En CI : pas de course, une venv sans skills (prouvé)

- L'étape « Bootstrap the kernel venv » lance `./target/debug/prime-agent --prime-agent-bootstrap` (`.github/workflows/ci.yml:344-346`). Elle appelle `ensure_kernel_python(EnsureKernelPythonOptions::default())`, avec une liste de skills vide (`crates/pa-cli/src/lib.rs:329-335`). La venv n'a donc que le runtime.
- T7 passe `PRIME_AGENT_KERNEL_PYTHON`, qui vaut `$HOME/.yusagent/kernel-venv/bin/python` (`crates/pa-cli/tests/ya_acp_rewind_e2e.rs:64-80`, `:506`). `PA_E2E_KERNEL_PYTHON` n'est exporté que dans l'étape des contrôles de cycle de vie (`ci.yml:373-374`), pas dans celle des tests (`ci.yml:401-404`). Le démon et le worker héritent de l'environnement : aucun `env_clear` dans `pa-daemon` ni `pa-cli`, hors git (`checkpoints/git.rs:133`).
- `rpc_mode_e2e` et `ya_acp_kernel_e2e` font de même. **Aucun test du shard n'installe les skills dans cette venv** (déduit : tous passent par l'interpréteur imposé).
- Conséquence : **dans ces e2e, chaque kernel démarre sans les 8 modules**. La liste du journal (« No module named … » pour `agent_message` à `rlm_heartbeat`) est celle des 8 skills intégrés. Upstream a la même étape et le même interpréteur imposé (`upstream/main:.github/workflows/ci.yml:348`, `:358`). Que ses e2e reçoivent aussi cette ligne est supposé.

**Le seul hasard est l'heure de livraison.** Le kernel de préchauffage démarre à `session/new`, en parallèle des prompts du test :

| L'amorçage finit… | La ligne part avec | T7 |
|---|---|---|
| avant l'admission d'ALPHA | ALPHA (cas du run 49346491006) | rouge : le message 0 diffère |
| entre ALPHA et BRAVO | BRAVO (tour abandonné) | rouge : `[ALPHA, answer 1, avis]` contre `[ALPHA, answer 1, rewound]` |
| entre BRAVO et CHARLIE | CHARLIE | vert : le point est avant l'avis |
| après CHARLIE, ou jamais pendant le test | rien | vert |

- **Prouvé** : l'ordre des 41 binaires de test du shard 8 est le même dans le run rouge 49346491006 et dans le run vert 49314096079 (`gh run view <run> --job <job> --log`, lignes `Running`). Ce n'est donc pas un effet d'ordre entre binaires.
- **Supposé, non mesuré** : la durée de l'amorçage varie avec la charge du runner (les tests de `ya_acp_rewind_e2e` tournent en parallèle, chacun avec son démon et son kernel).

#### 2.3 En usage réel

| Condition | Course ? | Preuve |
|---|---|---|
| Première installation, nouveau build | **Non** dans un même processus : la synchronisation sous verrou finit avant le lancement du kernel | `startup.rs:143` ; `bootstrap/mod.rs:241-290` |
| Deux sessions du même build en même temps | **Non** : la seconde voit `kernel_ready` faux, attend le verrou, puis relit | `bootstrap/mod.rs:241-256` ; le fichier de version est écrit en dernier (`venv.rs:257`) |
| Deux builds en même temps (un ancien démon encore ouvert pendant qu'un nouveau build s'installe) | **Possible, supposée** : `kernel_ready` du build A est lu **sans verrou**, alors que B réinstalle les 8 skills en éditable (`uv pip install --editable`) | `bootstrap/mod.rs:241` ; `venv.rs:202-248`. Fenêtre de `uv` (désinstaller puis installer) non mesurée. |
| Deux builds enregistrés à la fois | Pas d'échec, mais **mélange** : un kernel du build A importe le code des skills du build B | mesuré en local (§1) : deux jeux enregistrés, `.pth` vers `f1b6bb737` |
| `.pth` vers un dossier de build supprimé, build courant enregistré | **Panne durable, supposée** : `kernel_ready` est vrai (il lit le fichier de version, pas les `.pth`), donc rien n'est resynchronisé. Les 8 modules échouent à chaque démarrage. | `version.rs:30-47` ; le filtre `is_dir` ne joue qu'à la synchronisation (`venv.rs:186`). `install-bin.sh` ne supprime jamais de dossier (`bench/smoke/tools/install-bin.sh:51-76`) : il faut un effacement à la main. |
| CI | Non (§2.2) | |

**Les modules redeviennent-ils utilisables ? Non, pas avant le redémarrage du kernel.**
- L'amorçage laisse un `_PrimeAgentUnavailableSkill` dans `globals()` sous le nom du skill (`runtime_code.rs:176-185`). `edit(...)` lève donc l'erreur même si l'import marcherait ensuite.
- Un `.pth` n'est lu qu'au démarrage de l'interpréteur (comportement standard de `site`, non vérifié ici).
- Seul un nouveau kernel réimporte : redémarrage après une mort (`ya_kernel_restart.rs`), reprise ou nouvelle session. En CI, la cause reste : chaque kernel échoue.

### 3. Disparition du message après le retour en arrière

- **La requête d'ALPHA le contenait (déduit)**. Dans la requête de BRAVO, la ligne est avant ALPHA. Or l'admission met les lignes de la boîte devant le prompt du tour qui les prend (`admission.rs:148-149`), et le contexte en mémoire s'accumule. Elle est donc partie avec ALPHA. La requête 1 n'est pas imprimée par le test.
- **Persistée : non** (§1).
- **Pourquoi CHARLIE ne l'a plus** : le retour reconstruit le contexte depuis la branche du fichier du worker (`crates/pa-daemon/src/ya_permissions/rewind.rs:187`, `ya_rebuild` `:233`), qui ne la contient pas.
- **Le bloc `<environment>` se déplace aussi**. Il va sur le premier tour user du contexte (`crates/pa-core/src/session_engine/environment_block.rs:5-13`) : dans la requête de BRAVO, il est sur l'avis ; dans celle de CHARLIE, sur ALPHA (journal du run 49346491006, `left` et `right` de `:807`).

**Les autres lignes de la même boîte ont le même défaut** (même chemin) :

| Ligne | Déposée par | Même défaut |
|---|---|---|
| `ipython_state_restored` (`[python-state-restored]`) | `engine.rs:544-557`, à la reprise d'une session qui a un instantané | oui |
| erreurs de model prompts | `engine.rs:773-780` | oui |
| `[command-stopped]`, commande arrêtée au repos (ticket 52) | `crates/pa-daemon/src/worker/ya_stopped.rs:120-131` | **oui**. Cela contredit le ticket 52 (`docs/tickets/52-arret-par-l-utilisateur.md:165`, « le worker l'écrit dans le fichier de session avec les lignes de tête du tour », et `:298`, « une ligne envoyée est dans le fichier de session »). Les lignes de tête du worker sont `pending_next_turn` et l'annonce du ticket 31 (`turn.rs:1036-1041`), pas la boîte du moteur. |
| `goal_context` de `seed_initial_goal` | `crates/pa-core/src/session_engine/goal_boundary.rs:49` | oui, si ce chemin sert sous le démon (à vérifier) |
| ligne d'empreinte du harness | `admission.rs:144-146` (`pending_digest_prompt_row`, hors boîte) | à vérifier : même relais `_ => {}` |
| **Hors défaut** | annonce du ticket 31 (écrite par le worker, `turn.rs:1041`), lignes du retour (écrites au retour, `rewind.rs:181-183`), avis de redémarrage du kernel (dans le résultat de la cellule) | |

**Quand la perte se voit** : à chaque reconstruction depuis le fichier, c'est-à-dire au retour en arrière (`_yus/session/rewind`), à `navigate_tree` et à la reprise (démon redémarré, « Relancer », nouveau worker).

**Cas d'une ligne partie avec un tour abandonné** (BRAVO) : elle est perdue au retour, alors que ce qu'elle dit reste vrai (le kernel garde son état). Le retour remet déjà en file les annonces du ticket 31 du tour abandonné (`rewind.rs:148-158`), mais pas celles-ci.

**Conséquence sur le cache (non chiffrée)** :
- la requête qui suit un retour, ou une reprise, diverge à la position de la première ligne perdue ;
- pour une ligne d'amorçage (au message 0, avec le bloc `<environment>`), il ne reste en commun que le prompt système et les tools, et tout l'historique jusqu'au point est réécrit ;
- dans T7, le message 0 diffère (journal ci-dessus) ;
- pas de chiffre en jetons : il dépend de la longueur de l'historique au point de retour. À mesurer dans la PR A avec le serveur de capture (requête avant et après un retour, avec une ligne d'amorçage forcée).

### 4. Autres occurrences dans les runs CI récents

Commandes : `gh run list --workflow ci.yml --status failure --limit 60`, puis `gh run view <run> --log-failed` et `grep -c python-skills-unavailable`. Même chose pour `ya-extension.yml` (30 runs).

| Run | Date | Branche, commit | Test | Rôle de la ligne |
|---|---|---|---|---|
| 49148946786 | 13/12 | `ya-48-logo`, `cd4ec2b6f` | T7, `ya_acp_rewind_e2e.rs:807` | cause de l'échec ; **non relevé jusqu'ici** |
| 49346491006 | 14/12 | `ya-48-reflexion`, `488536d9b` | T7, `:807` | cause de l'échec (constat ci-dessus) |
| 49549591046 | 15/12 | `ya-52-arret-utilisateur`, `179067a34` | T44, T47 (`ya_acp_kernel_e2e.rs:1368`, `:1458`) | présente dans la requête imprimée (8 modules), pas en cause : tests rouges d'abord, par conception |
| 49552325525 | 15/12 | `ya-52-arret-utilisateur`, `5affac0f5` | T44, T45, T47 (`:1381`, `:1420`, `:1471`) | idem |

- **Périmètre** : 60 runs `ci` en échec, du 24/11 au 16/12 ; 30 runs `ya-extension` en échec, du 13/12 au 16/12 (aucune occurrence).
- **Limites** : un run vert n'imprime pas les requêtes, donc l'absence n'y prouve rien ; `--log-failed` ne lit que la dernière tentative d'un run.
- Les runs du ticket 52 confirment D1 hors T7 : dans `ya_acp_kernel_e2e`, la ligne arrive dans la deuxième requête, avec les 8 modules.

### 5. Plan, sans code

Deux défauts indépendants : **deux PR**. B d'abord (elle supprime la ligne en CI), puis A (le produit). T7 devient déterministe par B : plus aucune ligne d'amorçage en CI. Il le reste après A, même si une ligne revenait. Le cas « ligne d'amorçage puis retour » est couvert par un test qui la force (T-A1). T7 n'est pas listé comme instable.

#### PR B : venv de la CI sans skills (D1)

| Option | Fichiers | Lignes upstream | Préfixe, cache |
|---|---|---|---|
| **B1 (recommandée)** : après `--prime-agent-bootstrap`, installer les skills intégrés dans la venv de la CI (`uv pip install --python … <runtime> --editable skills/<nom>`, ce que fait `sync_python_skills`, `venv.rs:202-218`) | `.github/workflows/ci.yml` (fichier upstream, déjà modifié, YA-01) | environ +4 dans `ci.yml:344-346` (estimation) | aucun : CI seulement |
| B2 : `--prime-agent-bootstrap` installe aussi les skills intégrés | `crates/pa-cli/src/lib.rs:329-335` | environ +5 (estimation) | aucun. Change le comportement de l'installeur d'upstream (venv prête avec les skills dès l'installation). |
| B3 : les e2e passent `PRIME_AGENT_KERNEL_VENV` au lieu de `PRIME_AGENT_KERNEL_PYTHON`, et chaque worker synchronise sous verrou | les e2e du fork (`ya_acp_*`), `rpc_mode_e2e` (upstream) | quelques-unes dans `rpc_mode_e2e` | aucun. Plus lent, et attentes de verrou entre tests parallèles. |

**Test rouge prévu, T-B1** (e2e, `ya_acp_kernel_e2e.rs`) :
- un premier prompt où le modèle local lance une cellule (le kernel est donc amorcé et la ligne déposée avant la fin du tour), puis un deuxième prompt ;
- assertion : **aucune** requête de la session ne contient `[python-skills-unavailable]` ;
- rouge aujourd'hui à coup sûr, quelle que soit l'heure : la ligne est toujours produite, et part avec le premier ou le deuxième prompt ;
- vert après B1.

**Protection en usage réel (§2.3), optionnelle** :
- B4 : `kernel_ready` vérifie aussi que chaque `.pth` des skills pointe vers le `package_path` courant, ou fait la vérification sous verrou ;
- fichiers : `venv.rs:272-287` et `version.rs:30-47`, environ +10 lignes upstream (estimation) ;
- non recommandée tant qu'aucun cas réel n'est prouvé ; à décider.

#### PR A : lignes de la boîte du tour suivant écrites dans le fichier du worker (D2)

| Option | Comment | Lignes upstream | Préfixe, cache |
|---|---|---|---|
| A1 : relayer les `MessageEnd` `Custom` d'avant la frontière (`run_once.rs:249`) en `EngineEvent::CustomMessage`, que le worker écrit | doit retirer les doublons de ce que le worker écrit déjà : annonce du ticket 31 (`turn.rs:1041`), ligne injectée acceptée (`session_engine_impl.rs:1420-1422`), suite de goal (`:1385-1391`) ; touche aussi la ligne d'empreinte du harness, qui serait alors écrite | `run_once.rs` environ +6, plus le dédoublonnage dans `turn.rs` (estimation) | requête en session vivante inchangée ; après un retour ou une reprise, la ligne est à sa place : préfixe conservé |
| **A2 (recommandée)** : la recette du ticket 31. Au moment où le worker émet ses lignes de tête (`turn.rs:1036-1047`), un module du fork lui donne une copie des lignes de la boîte, qu'il écrit avant le prompt. L'admission ne prend ensuite que les lignes ainsi écrites ; une ligne arrivée entre les deux reste pour le tour suivant, ce qui ferme la fenêtre. | module `ya_` dans `pa-core/session_engine` et dans `pa-daemon/agent_engine` (comme `ya_resource_notice`) ; la méthode du fork `ya_resource_notice` du trait passe à une liste | `admission.rs:48` et `:149` : 2 lignes modifiées (appel du fork), voisines des lignes du ticket 31 (estimation) | idem A1 |
| A3 : écrire la ligne dans le fichier dès son dépôt (rappel d'amorçage) | position dans le fichier différente de la position envoyée si l'amorçage finit pendant un tour : le préfixe diverge après une reconstruction | — | **écartée** |

**À trancher avec A** : le retour en arrière remet-il en file les lignes d'amorçage du tour abandonné, comme les annonces du ticket 31 (`rewind.rs:148-158`) ? Elles décrivent l'état du kernel, qui ne change pas au retour.

**Tests rouges prévus (A)** :
- **T-A1** (e2e, vrai binaire, modèle local qui garde les requêtes) :
  - un skill Python de test, posé dans le dossier d'agent temporaire et jamais installé dans l'interpréteur imposé, donne un `[python-skills-unavailable]` à coup sûr ;
  - P0 lance une cellule, ce qui force l'amorçage : la ligne part avec P0 ou avec ALPHA, dans les deux cas avant BRAVO ;
  - puis ALPHA, BRAVO, retour avant BRAVO, CHARLIE ;
  - assertions : la requête de CHARLIE reprend celle de BRAVO jusqu'au point, et la ligne y est une fois ;
  - rouge aujourd'hui à coup sûr (assertion du préfixe).
- **T-A2** : même début. Le fichier porte la ligne `python_skills_unavailable` sur la branche, avant le prompt qui l'a portée. Après `--resume`, la requête suivante la garde à la même place.
- **T-A3** (unitaire, `pa-daemon`) : une ligne de la boîte est écrite une seule fois, avant la ligne du prompt, sans doublon avec l'annonce du ticket 31.
- **Gardes, vertes avant et après** : T5b, T7 et T9 de `ya_acp_rewind_e2e`, T44 à T47 de `ya_acp_kernel_e2e`.
- **Mesure** : capture (`bench/tools/capture`, serveur factice), requête avant et après un retour avec une ligne d'amorçage forcée. Préfixe commun en octets, avant et après la PR.

**Préfixe** : ni le prompt système ni les définitions de tools ne changent, dans aucune option. Avec A, les lignes de la boîte restent dans l'historique après un retour ou une reprise, ce qui supprime la divergence décrite au §3.

### 6. Questions

1. Deux PR, B (venv de la CI) puis A (écriture des lignes) : d'accord ?
2. PR B : option B1 (`ci.yml`, CI seulement) ou B2 (`--prime-agent-bootstrap` installe les skills, comportement de l'installeur) ?
3. B4 (contrôle des `.pth` de la venv locale, cas réels non prouvés) : dans la PR B, dans un ticket à part, ou pas du tout ?
4. PR A : option A2 (module du fork, 2 lignes modifiées dans `admission.rs`) ou A1 (`run_once.rs`, avec dédoublonnage et effet sur la ligne d'empreinte) ?
5. Le retour en arrière remet-il en file les lignes d'amorçage parties avec le tour abandonné, comme les annonces du ticket 31 ?
6. Le ticket 52 affirme à tort que la ligne `[command-stopped]` au repos est écrite dans le fichier (`52-arret-par-l-utilisateur.md:165`, `:298`). Je corrige ces deux passages dans un commit de doc de ce ticket, avec un renvoi ici ?
7. La mesure du préfixe commun après un retour (capture, serveur factice) se fait dans la PR A : d'accord ?
8. Préfixe des commits de ce ticket : `YA-18` (retour en arrière et kernel, comme le ticket 43) ?

## 7. Réponses de Yusuf au §6 (16/12/2026)

1. **Deux PR, B puis A.** D2 est le ticket 34, déjà noté (`31-skills-mcp-reglages.md:624`, `37-annonce-hors-fichier.md` §5.3 et §7) : renvoi ajouté au résumé. La PR A ferme le ticket 34 et le ticket 37.
2. **B1, dans `ci.yml` seulement.** L'installeur ne change pas. La liste des skills vient du dossier `skills/` du dépôt, pas d'une liste écrite en dur. Si un test qui cite `PRIME_AGENT_KERNEL_PYTHON` dépendait de l'absence des skills : arrêt et signalement, pas d'adaptation en silence.
3. **B4 : ticket à part, numéro 54**, constat seulement, pas maintenant (`docs/tickets/54-venv-skills-deux-builds.md`).
4. **A2.** A1 est écartée : l'ordre du fichier serait faux (ticket 37, §5.3). Avant de coder A : plan de code exact dans ce ticket, puis arrêt. Il répond aux points a à e (même fichier et même ordre que la requête, une seule fois ; ligne arrivée entre le relevé du worker et l'admission ; premier message, moteur pas encore construit ; affichage en direct et au rejeu ; `-p` et RPC inchangés), avec le compte des lignes upstream s'il dépasse les 2 lignes prévues dans `admission.rs`.
5. **Retour en arrière : oui**, pour les lignes encore vraies après le retour, puisque le kernel est gardé : `python_skills_unavailable`, `ipython_state_restored`, erreurs de model prompts et `ya-command-stopped`. Pas la suite d'objectif (l'objectif est déjà republié, ticket 43). Même filtre que celui des annonces dans `ya_permissions/rewind.rs`, sans nouveau mécanisme.
6. **Oui** : note datée dans le ticket 52 (`:165` et `:298`), avec renvoi ici. Faite dans ce commit.
7. **Oui**, dans la PR A, avec le serveur de capture et sans modèle : préfixe commun entre deux requêtes, avant et après le correctif, pour un retour en arrière et pour une reprise.
8. **`YA-18`** gardé.

## 8. PR B : venv de la CI avec les skills du dépôt

### 8.1 Tests qui citent `PRIME_AGENT_KERNEL_PYTHON` : aucun ne dépend de l'absence des skills

`git grep -l PRIME_AGENT_KERNEL_PYTHON` : 70 fichiers, dont 62 de tests ou de scripts de contrôle. Recherche des marques d'un skill indisponible dans tout le dépôt (`skills-unavailable`, `skills_unavailable`, `No module named`, `UnavailablePythonSkill`, `PrimeAgentUnavailableSkill`, `IMPORT_ERROR_REPORT`), puis lecture des tests trouvés et des contrôles de cycle de vie qui parlent de skills :

| Fichier | Ce qu'il attend | Effet des skills installés |
|---|---|---|
| `crates/pa-core/tests/kernel_python_skills_unavailable.rs` | échec d'import de `broken_skill_lane` (chemin `/nonexistent/skill`) et de `json` | aucun : noms absents de `skills/` |
| `crates/pa-core/tests/kernel_startup_memo.rs:728-731` | `doomed_broken_skill`, chemin `/nonexistent/skill` | aucun |
| `crates/pa-core/tests/ya_shell_native_kernel.rs:55-60` | `edit` importable (sources mises sur `PYTHONPATH`) | aucun : même code, installé en éditable depuis le même dossier |
| `prime-agent-runtime/test/test_ya_variables.py` | un faux `_PrimeAgentUnavailableSkill` masqué du panneau | aucun : un module de skill est masqué aussi (`types.ModuleType`) |
| `scripts/check_restore_notice.py:159-163` | `agent_message` dans `globals()`, `agent_observe` et `rlm_heartbeat` absents (porte headless des skills liés à un contrôleur) | aucun : le test porte sur `name in globals()`, vrai pour un module comme pour un remplaçant, et les deux autres ne sont pas pré-importés |
| `scripts/check_kernel_env.py:317-323` | un skill `websearch` maison, sans `pyproject.toml`, websearch intégré désactivé | aucun : websearch intégré n'est pas pré-importé |
| e2e du fork (`ya_prompt_v2_e2e`, `ya_acp_kernel_e2e`) | `edit` sur `PYTHONPATH` | aucun |

Les contrôles de cycle de vie d'upstream mettent déjà les sources des skills sur `PYTHONPATH` (`scripts/lifecycle_lib.py:70-75`, « With a PRIME_AGENT_KERNEL_PYTHON override the product installs no bundled skills into that venv »). C'est la même cause que D1, contournée là-bas.

### 8.2 T-B1, puis le correctif

- **T-B1** (`crates/pa-cli/tests/ya_acp_kernel_e2e.rs`, `no_request_says_a_python_skill_is_unavailable`) : un premier prompt dont le modèle local lance une cellule `print('booted')`, puis un deuxième prompt. Aucune des trois requêtes ne doit contenir `[python-skills-unavailable]`.
  - **Pourquoi c'est déterministe** : la cellule attend la fin du démarrage du kernel, et le rappel `on_unavailable_skills` est appelé dans ce démarrage (`provisioner.rs:1246-1263`). La ligne est donc dans la boîte au plus tard avant l'admission du deuxième prompt. Elle part avec le premier ou le deuxième, quelle que soit l'heure.
- **Correctif B1** (`.github/workflows/ci.yml`) : une étape après « Bootstrap the kernel venv ». Elle installe en éditable chaque `skills/*/pyproject.toml` du dépôt dans `${HOME}/.yusagent/kernel-venv`, avec le runtime du dépôt dans la même commande, comme `sync_python_skills` (`venv.rs:202-218`).
- **T-B1 rouge d'abord** (prouvé) : run `ci` 49775180767, commit `d0685368a`, shard 6/8. Seul échec du binaire (« 15 passed; 1 failed »), à l'assertion `ya_acp_kernel_e2e.rs:1591`. La ligne `[python-skills-unavailable]` cite les 8 modules, « No module named … ». Commande : `gh api --allow-escape-sequences repos/YusufByn/yusagent/actions/jobs/153344072241/logs`. Le même run a un échec d'infrastructure sans rapport : le job `windows cross-check` à l'étape « Install the mingw-w64 cross toolchain », avant toute compilation. Rien n'a été relancé : le push du correctif refait le run.
- **Écart avec l'estimation du §5** : l'étape de `ci.yml` fait 14 lignes, commentaire compris, et non « environ +4 ». La liste des skills est lue dans `skills/*/pyproject.toml` (réponse 2), avec une garde si elle est vide.
- Contrôle local du bloc `run` (venv jetable du scratchpad, `uv pip install` du runtime et des 8 skills) : les 8 modules s'importent.

## 9. Plan de code de la PR A (16/12/2026, avant code)

Option A2 (réponse 4). Rien n'est codé. Les numéros de ligne sont ceux de `409c6f654`.

### 9.1 Principe

- Une seule lecture de la boîte du tour suivant par livraison : celle du worker, à l'endroit où il écrit déjà ses lignes de tête (`crates/pa-daemon/src/worker/turn.rs:1036-1048`).
- Le worker reçoit **toutes** les lignes de la boîte qu'il n'a pas encore écrites, dans l'ordre de la boîte. Il les écrit et les diffuse par `EngineEvent::CustomMessage` (`turn.rs:634-646`, `:837`), comme l'annonce du ticket 31 aujourd'hui.
- L'admission du démon ne prend que les lignes déjà écrites. Hors démon, rien ne change.
- L'annonce du ticket 31 devient une ligne de la boîte parmi les autres. La comparaison du disque la met déjà dans la boîte (`crates/pa-core/src/session_engine/ya_resource_notice.rs:443`), puis la rend au worker par un second chemin (`crates/pa-daemon/src/agent_engine/session_engine_impl.rs:1117-1123`). Ce second chemin disparaît : la ligne arrive au worker dans la copie de la boîte, à sa place.

### 9.2 État et opérations (pa-core, code du fork)

**Nouveau sous-module** `crates/pa-core/src/session_engine/ya_resource_notice/next_turn.rs`, déclaré dans `ya_resource_notice.rs` comme `rewind`. Aucune ligne dans `session_engine/mod.rs`.

**État** : deux champs ajoutés à `Tracker` (`ya_resource_notice.rs:92-100`, struct du fork), donc aucun champ ajouté à `AgentSession` :
- `worker_writes: bool` : le worker du démon écrit les lignes de la boîte ;
- `written: usize` : les `written` premières lignes de la boîte sont dans le fichier du worker.

**Invariant** : les `written` premières lignes de la boîte sont dans le fichier, dans cet ordre ; les suivantes n'y sont pas.

**Verrous** : la boîte (`pending_next_turn_rows`, un `Mutex`) puis le `Tracker`, toujours dans cet ordre. Aujourd'hui, aucun code ne prend les deux à la fois : `ya_compare_resources` relâche le `Tracker` avant `queue_next_turn_row` (`ya_resource_notice.rs:425-443`).

**Opérations** :

| Méthode (`AgentSession`, fork) | Appelée par | Effet |
|---|---|---|
| `ya_worker_writes_next_turn_rows()` | le démon, à la construction de la session | `worker_writes = true` |
| `ya_take_resource_notice()` (existante, rend désormais `Vec<CustomMessage>`) | le worker, `turn.rs:1041`, par `ya_resource_notice` du moteur | jeton du ticket 35 (`delivery_compared`) et comparaison du disque, inchangés. Puis, sous les deux verrous, rend `boîte[written..]` (copie) et fixe `written = len`. |
| `ya_take_next_turn_rows()` | l'admission, `admission.rs:48` et `:149` | `worker_writes` faux : `take_next_turn_rows()`, inchangé. Vrai : sous les deux verrous, retire `boîte[..written]` et remet `written = 0`. Même conversion que `take_next_turn_rows` (`admission.rs:243-252`). |
| `ya_forget_written_rows()` | le retour en arrière du démon (§9.9) | retire `boîte[..written]`, puis `written = 0` |

- Un ajout dans la boîte se fait toujours en fin de liste : `queue_next_turn_row` (`admission.rs:205-211`) et `adopt_next_turn_rows` (`:215-239`). L'invariant tient donc.
- `ya_queue_rewind_rows` (`ya_resource_notice/rewind.rs:29-37`) retire des lignes du milieu, mais seul son test l'appelle depuis L-b (`rewind.rs:97-98`). Il n'est pas touché. Il sera retiré dans une PR de nettoyage, si tu le veux.

### 9.3 Fichiers

| Fichier | Nature | Changement |
|---|---|---|
| `crates/pa-core/src/session_engine/admission.rs:48`, `:149` | upstream, **2 lignes modifiées** | `self.take_next_turn_rows()` devient `self.ya_take_next_turn_rows()` |
| `crates/pa-core/src/session_engine/ya_resource_notice.rs` | fork | `mod next_turn;` ; deux champs de `Tracker` ; `ya_take_resource_notice` rend la copie de la boîte ; docs du module (ticket 51) |
| `crates/pa-core/src/session_engine/ya_resource_notice/next_turn.rs` | fork, nouveau | les opérations du §9.2, et leurs tests unitaires |
| `crates/pa-daemon/src/engine.rs:424-428` | upstream, méthode du fork (ticket 31) | `fn ya_resource_notice(&self) -> Vec<Value>`, corps `Vec::new()` : 2 lignes du fork modifiées. Plus une méthode du fork, `ya_next_turn_rows_rewound(&self) {}` : +4 lignes, doc comprise. |
| `crates/pa-daemon/src/agent_engine/session_engine_impl.rs:1115-1123` | upstream, implémentation du fork | rend la copie convertie en `Value`, vide avant la construction. Plus l'implémentation de `ya_next_turn_rows_rewound` : `core.session.ya_forget_written_rows()` sous le verrou de la session, environ +6. |
| `crates/pa-daemon/src/agent_engine/lifecycle.rs:1280-1282` | upstream, bloc du fork (YA-03) | +2 lignes (commentaire et appel), dans le `.inspect` qui suit la construction : `engine.session.ya_worker_writes_next_turn_rows()` |
| `crates/pa-daemon/src/worker/turn.rs:1040` | upstream, commentaire du fork | le commentaire dit « les lignes de la boîte du moteur ». Le code `parked.extend(engine.ya_resource_notice())` reste tel quel : `extend` prend un `Vec` comme un `Option`. |
| `crates/pa-daemon/src/ya_permissions/rewind.rs` | fork | filtre de la remise en file (§9.9), appel de `ya_next_turn_rows_rewound` |
| `crates/pa-daemon/src/acp/ya_turns.rs`, `ya_history.rs` | fork | lignes « passagères » (§9.7) |

`run_once.rs` n'est pas touché : son `_ => {}` reste (option A1 écartée).

### 9.4 (a) Le fichier a les lignes de la requête, dans le même ordre, une fois

- **Requête** d'un prompt : `[empreinte ?] + boîte[..written] + prompt` (`admission.rs:144-150`). Pour un message injecté (suite de goal, `[bash-done]`) : `[empreinte ?] + boîte[..written] + ligne injectée` (`:44-49`).
- **Fichier** : les lignes de tête du worker, à savoir `pending_next_turn` du worker (inchangé, hors requête) puis `boîte[written_avant..written]`. Ensuite la ligne acceptée, user ou injectée, écrite dans `run_prompt` (`session_engine_impl.rs:1420-1440`), donc après les lignes de tête. Pour un `/goal` qui lance une suite : la ligne de suite (`session_engine_impl.rs:1385-1391`), elle aussi après les lignes de tête.
- **Une fois** :
  - Annonce du ticket 31 : elle n'arrive plus au worker que dans la copie de la boîte. L'ancien second chemin est retiré (§9.1). Une écriture.
  - Lignes du retour en arrière : depuis L-b, elles ne passent pas par la boîte. Elles sont écrites au retour (`crates/pa-daemon/src/ya_permissions/rewind.rs:181-183`) et vont au modèle par le contexte reconstruit (`:189`). La copie ne peut pas les contenir : pas de doublon.
  - Une ligne déjà écrite n'est jamais rendue une seconde fois au worker : `boîte[written..]`.
- **Ordre** : la copie suit l'ordre de la boîte, que l'admission reprend tel quel (`drain(..written)`).
- **Hors périmètre, inchangé** : la ligne d'empreinte du harness (`admission.rs:44-46`, `:144-146`) n'est pas dans la boîte. Sous le démon, elle n'est pas écrite (même `_ => {}`), comme aujourd'hui. Elle n'existe que si `harness_refinements_enabled` (`harness_digest.rs:463`). Je n'ai pas vérifié si c'est le cas sous le démon : c'est un autre ticket si besoin.
- **Résidu accepté (à valider, Q2)** : une livraison sans admission, c'est-à-dire une commande de session sans tour (`session_engine_impl.rs:1370-1395`), ou une admission refusée avant la prise (image refusée, « Agent is already processing »).
  - Les lignes déjà écrites restent dans la boîte et partent avec l'admission suivante.
  - Le fichier a alors `[A] [ce qu'a écrit la commande] [B] [prompt]`, et la requête `[A B prompt]`. Ce n'est un écart de contexte que si la commande écrit une entrée de contexte entre les deux, par exemple une compaction.
  - L'annonce du ticket 31 a le même résidu aujourd'hui.

### 9.5 (b) Une ligne qui arrive entre la lecture du worker et l'admission

- Elle est ajoutée en fin de boîte, après `written` : l'admission ne la prend pas (`drain(..written)`) et `written` repasse à 0.
- Elle reste dans la boîte. À la livraison suivante, le worker la reçoit, l'écrit, puis l'admission la prend.
- Elle ne part donc jamais sans être écrite. Elle part un tour plus tard que si elle était arrivée avant la lecture.
- Cas de `[python-state-restored]` ou `[python-skills-unavailable]` déposés par l'amorçage pendant ce court intervalle : deux prises de verrou, sans appel au modèle.
- Test : T-A4 (§9.10).

### 9.6 (c) Premier message d'une session ou d'une reprise

**Ce qui se passe aujourd'hui** :
- `ya_resource_notice` rend `None` tant que le moteur n'est pas construit (`session_engine_impl.rs:1117-1118`) ;
- la construction est lancée à `session/new` en tâche de fond (`crates/pa-daemon/src/worker/create.rs:638-648`) ;
- au premier prompt, si elle n'a pas fini, `run_prompt` construit la session paresseusement (`crates/pa-daemon/src/agent_engine/turn/run_loop.rs:212-226`), puis l'admission prend toute la boîte, sans écriture.

**Avec A2** :
1. `worker_writes` est fixé dans le `.inspect` de la construction (`lifecycle.rs:1279-1282`), avant qu'aucune admission ne voie la session. C'est déduit : `.inspect` s'applique au résultat avant que l'appelant ne le range. Ce sera vérifié au code.
2. Construction finie avant la lecture du worker : cas normal du §9.4.
3. Construction pas finie à la lecture du worker : le worker ne reçoit rien et `written` vaut 0. L'admission du premier message voit `worker_writes` vrai et `written = 0` : elle **ne prend aucune ligne de la boîte**. Les lignes déposées pendant la construction attendent la livraison suivante : erreurs de model prompts (`engine.rs:773-780`), `[python-state-restored]` ou `[python-skills-unavailable]` si l'amorçage a déjà fini (`engine.rs:541-573`). Cette livraison les écrit puis les envoie.
4. `[python-state-restored]` à la reprise :
   - la ligne arrive quand la restauration du kernel finit, de façon asynchrone (`engine.rs:544-557`) ;
   - si elle arrive avant la lecture du worker d'une livraison, elle est écrite et part avec cette livraison ; sinon, avec la suivante ;
   - le premier message n'attend ni le kernel ni la restauration, ni même la construction : la lecture du worker ne bloque pas (`self.session.blocking_lock()` ne couvre que le clone de l'`Arc`, `session_engine_impl.rs:1118`, ticket 35).
- **Effet visible** : une ligne déposée pendant la construction part avec le deuxième message au lieu du premier, si le premier arrive avant la fin de la construction. Aujourd'hui, elle part avec le premier mais n'est jamais écrite.
- **Option écartée** : construire la session dans la lecture du worker, pour écrire dès le premier message. Elle déplacerait la construction, et ses erreurs, hors de `run_prompt`.

### 9.7 (d) Affichage

Une ligne écrite par le worker est diffusée en `message_start` puis `message_end`, avec `role: "custom"` (`turn.rs:837`).

**Extension VS Code (pont ACP)** :
- **Texte de la ligne** : rien ne s'affiche, ni en direct ni au rejeu, pour `python_skills_unavailable`, `ipython_state_restored`, `model_prompt_error` et `ya-command-stopped`. En direct, `wire_events` ignore un `message_start` qui n'est pas d'un assistant (`crates/pa-daemon/src/acp/wire_events.rs:75-84`), et `ya_notice` ne traite que l'annonce du ticket 31 (`ya_notice.rs:18-26`). Au rejeu, la branche `custom` ne produit pas de mise à jour pour ces types (`ya_history.rs:337-355`). C'est le cas aujourd'hui aussi.
- **Étiquette du tour en direct** : un tour lancé par le client ACP lui appartient, et `ya_turns` n'annonce rien (`ya_turns.rs:118-121`). Un tour lancé ailleurs (prompt du TUI, prompt planifié, suite de goal, `[bash-done]`) prend son origine du **premier** `message_start` (`ya_turns.rs:148-161`). Une ligne de la boîte en tête donnerait `wake` sans type au lieu de `prompt`, `goal` ou `bash`.
  - **Correctif** (fork) : une liste de lignes « passagères » (`python_skills_unavailable`, `ipython_state_restored`, `model_prompt_error`). Une telle ligne en tête laisse l'origine au message suivant : `announce` rend la main sans annoncer, comme pour la ligne d'arrêt du ticket 52 (`:154-157`), mais sans `after_stop`. Le test est fait avant celui de la ligne d'arrêt, pour qu'une passagère après une ligne d'arrêt ne prenne pas l'origine.
  - `ya-command-stopped` garde la logique du ticket 52, prévue pour une ligne écrite (`:441-459`).
- **Étiquette du tour au rejeu** :
  - Une ligne `custom` après un tour fini devient `pending_wake`, et seule la première compte (`ya_history.rs:349-351`).
  - Une passagère suivie d'une suite de goal ou d'un `[bash-done]` donnerait `wake` sans type.
  - **Correctif** (fork) : une passagère est sautée comme les lignes du retour (`:346-348`).
  - Devant un prompt, rien ne change : le `user` efface `pending_wake` (`:321-322`).
- **Suite de goal** : déjà écrite par le worker (`session_engine_impl.rs:1385-1391`), A2 ne la change pas. En direct, sur un tour lancé ailleurs, `turnStart` `wake`/`goal` (`ya_turns.rs:424`), y compris derrière une passagère grâce au correctif. Au rejeu, `wake`/`goal` (`ya_history.rs:412-416`), même chose. Elle n'est pas remise en file au retour (réponse 5).
- **Annonce du ticket 31** : inchangée pour l'extension (ligne de notice en direct et au rejeu). Sur un tour lancé ailleurs, elle donne déjà `wake` sans type, aujourd'hui. L'ajouter aux passagères corrigerait cela, mais ce serait hors de la demande : Q3.

**TUI attaché au démon** :
- **En direct**, le décodeur ajoute la ligne au `message_start` (`crates/pa-tui/src/snapshot/decoder.rs:244-246`). **Au rejeu**, la même fonction est appelée (`decoder.rs:501`). Une ligne `display: false` n'affiche rien (`crates/pa-tui/src/custom_message/mod.rs:171-177`).

| Type | `display` | TUI, en direct et au rejeu, après A | Aujourd'hui |
|---|---|---|---|
| `python_skills_unavailable` | vrai (`skills_unavailable_notice.rs:43`) | ligne « prompt injecté » (`custom_message/mod.rs:209-218`) | rien : ni diffusée ni écrite |
| `ipython_state_restored` | vrai (`state_restore_notice.rs:59`) | ligne « prompt injecté » | rien |
| `model_prompt_error` | vrai (`model_prompts.rs:268`) | statut d'avertissement (`custom_message/mod.rs:197-200`) | rien |
| `ya-command-stopped` (au repos) | vrai, hérité de la ligne `[bash-done]` (`messages.rs:229`) | panneau générique `[ya-command-stopped]` (`custom_message/mod.rs:235`), comme déjà pour la ligne qui ouvre son propre tour | rien sur le chemin au repos |
| `goal_context` | inchangé | ligne « prompt injecté », inchangée | idem |
| `ya-resources-changed` | inchangé | panneau générique, inchangé | idem |

Changement visible : le TUI montre désormais ces quatre lignes. C'est voulu par « écrite donc diffusée », et c'est signalé.

### 9.8 (e) `-p` et RPC

- `worker_writes` n'est fixé que par le démon (§9.3, `lifecycle.rs`). Hors démon, `ya_take_next_turn_rows` appelle `take_next_turn_rows`, inchangé.
- `persist_event` écrit les lignes, comme aujourd'hui (`crates/pa-core/src/session_engine/mod.rs:414-443`).
- Une session construite hors `create_session_with` n'a pas de `Tracker` (`ya_resource_notice.rs:351-356`), donc pas de `worker_writes` : comportement inchangé.

### 9.9 Retour en arrière (réponse 5)

- **Remise en file** : le filtre de `rewind.rs:148-157`, qui garde aujourd'hui les seules annonces du ticket 31, passe à une liste. La liste est déclarée dans le module du fork `ya_resource_notice/next_turn.rs` :
  - `ya-resources-changed` (inchangé) ;
  - `python_skills_unavailable` ;
  - `ipython_state_restored` ;
  - `model_prompt_error` ;
  - `ya-command-stopped`.
- Même mécanisme qu'aujourd'hui : les lignes du tour abandonné sont écrites comme enfants de `to` (`:181-183`) et vont au modèle par le contexte reconstruit. Pas de nouveau mécanisme.
- `goal_context` n'est pas dans la liste (republiée par le ticket 43).
- **Lignes écrites mais pas encore envoyées** (résidu du §9.4) : après `branch_to`, `rewind.rs` appelle `self.engine.ya_next_turn_rows_rewound()`, qui retire `boîte[..written]`. Ces lignes sont soit avant `to`, donc restées dans l'historique reconstruit, soit après `to`, donc remises en file par le filtre. Sans ce retrait, elles partiraient une seconde fois avec le tour suivant.
- Coût : 4 lignes du fork dans `engine.rs`, environ 6 dans `session_engine_impl.rs` (Q2).
- `navigate_tree` (upstream) n'appelle pas ce retrait. L'extension ne l'utilise pas : résidu noté.

### 9.10 Tests (rouges d'abord, là où c'est possible)

| Test | Niveau | Ce qu'il prouve | Rouge aujourd'hui |
|---|---|---|---|
| **T-A1** | e2e, `ya_acp_rewind_e2e.rs` | un skill de test (dossier d'agent temporaire, module qui lève à l'import) donne `[python-skills-unavailable]` à coup sûr. P0 lance une cellule, puis ALPHA, BRAVO, retour avant BRAVO, CHARLIE. La requête de CHARLIE reprend celle de BRAVO jusqu'au point, et la ligne y est une fois. | oui, à l'assertion du préfixe |
| **T-A2** | e2e, `ya_acp_kernel_e2e.rs` | même début. Le fichier a la ligne sur la branche, avant le prompt qui l'a portée. Après la reprise, la requête suivante la garde à la même place. | oui |
| **T-A3** | unitaire, `pa-daemon` | une ligne de la boîte et une annonce du ticket 31 sont écrites une fois chacune, avant la ligne du prompt, dans l'ordre de la boîte | oui (la ligne de la boîte n'est pas écrite) |
| **T-A4** | unitaire, `next_turn.rs` | (b) : une ligne ajoutée après la prise du worker n'est pas prise par l'admission ; elle est rendue à la prise suivante | n'existe pas avant (API nouvelle) |
| **T-A5** | unitaire, `next_turn.rs` | (c) : `worker_writes` vrai, aucune prise du worker. L'admission ne prend rien, la prise suivante rend la ligne. `worker_writes` faux : l'admission prend tout (-p, RPC). | idem |
| **T-A6** | unitaire, `rewind.rs` | filtre de remise en file : les cinq types, et pas `goal_context` ; `ya_next_turn_rows_rewound` vide `boîte[..written]` | oui pour les nouveaux types |
| **T-A7** | unitaires, `ya_turns.rs` et `ya_history_tests.rs` | (d) : une passagère suivie d'une suite de goal ou d'un `[bash-done]` garde `wake`/`goal` ou `wake`/`bash`, en direct et au rejeu. Une passagère devant un prompt du TUI donne `prompt`. | oui |
| Gardes | e2e | T5b, T7, T9 de `ya_acp_rewind_e2e` ; T44 à T47 et T-B1 de `ya_acp_kernel_e2e` ; tests du ticket 31 (annonce une fois) et du ticket 52 | verts avant et après |

Le module de test du skill qui lève est posé dans le dossier temporaire du test. Il ne change pas la venv de la CI (PR B).

### 9.11 Mesure (réponse 7)

- **Script** : `bench/tools/capture/ya51_prefix.py`, nouveau, bibliothèque standard, `sandbox-exec`, serveur `server.py`, aucun modèle. Il compare deux binaires (`main` et la branche) sur deux scénarios, avec le skill qui lève à l'import posé dans le dossier d'agent :
  - **retour** : P0 (cellule), ALPHA, BRAVO, retour avant BRAVO, CHARLIE. On mesure le préfixe commun, en octets du corps JSON des messages, entre la requête de BRAVO et celle de CHARLIE.
  - **reprise** : P0, ALPHA, arrêt du démon, reprise, BRAVO. On mesure le préfixe commun entre la requête d'ALPHA et celle de BRAVO.
- **Sortie** : `report.json` et `report.md`, avec le préfixe commun, la taille totale, et la position de la ligne dans chaque requête.
- **Commande** : `DO_NOT_TRACK=1 PI_OFFLINE=1 PI_CACHE_RETENTION=short python3 -I bench/tools/capture/ya51_prefix.py --main <yusagent main> --branch <yusagent branche> --out <dossier neuf>`.
- Le script est lancé par moi sur les deux binaires avant d'être remis (règle 13). Aucun chiffre avant ce lancement.

### 9.12 Lignes upstream : décompte (estimation)

**Ça ne tient pas dans les 2 lignes prévues.** `admission.rs` reste à 2 lignes modifiées, mais il faut aussi :

| Fichier upstream | Lignes |
|---|---|
| `pa-core/src/session_engine/admission.rs` | 2 modifiées (comme prévu) |
| `pa-daemon/src/engine.rs` | 2 du fork modifiées (`ya_resource_notice`), 4 ajoutées (`ya_next_turn_rows_rewound`) |
| `pa-daemon/src/agent_engine/session_engine_impl.rs` | environ 5 du fork modifiées, environ 6 ajoutées |
| `pa-daemon/src/agent_engine/lifecycle.rs` | 2 ajoutées |
| `pa-daemon/src/worker/turn.rs` | 1 commentaire du fork modifié |

**Total estimé** : environ 10 modifiées (dont 8 déjà du fork) et environ 12 ajoutées, dans 5 fichiers upstream.
- Sans le retrait au retour (Q2), les 4 lignes ajoutées dans `engine.rs` et les environ 6 de `session_engine_impl.rs` disparaissent. Il ne reste alors qu'environ 2 lignes ajoutées, celles de `lifecycle.rs`.
- Le reste est dans des fichiers du fork.

### 9.13 Préfixe

- Ni le prompt système ni les définitions de tools ne changent.
- En session vivante, la requête est la même qu'aujourd'hui. Une exception : une ligne déposée pendant la construction, ou entre la lecture du worker et l'admission, part un tour plus tard (§9.5, §9.6).
- Après un retour ou une reprise, les lignes de la boîte sont dans l'historique, à leur place. La divergence du §3 disparaît. Elle sera chiffrée par la mesure du §9.11.

### 9.14 Questions avant de coder la PR A

1. Plan du §9 : d'accord pour le coder tel quel ?
2. Retrait au retour en arrière des lignes écrites mais pas encore envoyées (§9.9) : le garder (4 + environ 6 lignes du fork dans deux fichiers upstream), ou accepter ce résidu, déjà présent pour l'annonce du ticket 31 ?
3. L'annonce du ticket 31 parmi les passagères de l'étiquette en direct (§9.7) : dans la PR A, ou pas du tout ?
4. Affichage du TUI : les quatre lignes y deviennent visibles (§9.7). D'accord ?

## 10. Réponses de Yusuf au §9.14 (16/12/2026), et ce qui change dans le plan

1. **Plan du §9 accepté.** Le premier commit de la branche `ya-51-lignes-ecrites` porte le §8, le §9 et ce §10. Viennent ensuite les tests rouges, puis le code.
   - **Budget upstream** : 10 lignes modifiées et 13 ajoutées au plus, dans les 5 fichiers annoncés (`admission.rs`, `engine.rs`, `session_engine_impl.rs`, `lifecycle.rs`, `turn.rs`). Au-delà, ou dans un autre fichier upstream : arrêt.
   - **Condition sur la reprise** : montrer dans quelle requête part `[python-state-restored]`, avant et après le correctif, dans deux cas : premier message envoyé dès l'ouverture, et message envoyé une fois le kernel prêt. Dans le second cas, la ligne doit partir avec le premier message. Si elle glisse au deuxième : arrêt.
2. **Lignes écrites mais pas encore envoyées, au retour** : corrigé autrement que dans le §9.9.
   - Après un retour, le contexte est reconstruit depuis le fichier. Toute ligne déjà écrite qui attend encore dans la boîte est donc en trop.
   - Un seul appel du fork, `ya_forget_written_rows()`, juste après `rebuild_branch_context` dans `rebuild_session_context` (`session_engine_impl.rs:811-814`), soit 1 ligne upstream.
   - Il couvre le retour (`ya_permissions/rewind.rs:233`), la restauration des fichiers (même `ya_rebuild`), la navigation dans l'arbre (`branch_navigation.rs:538`) et `session_navigation.rs:316`.
   - Ce qui disparaît du §9 : la méthode `ya_next_turn_rows_rewound` du trait (`engine.rs`, +4), son implémentation (environ +6) et son appel dans `rewind.rs`.
   - **L'approche tient** (vérifié avant de coder) :
     - une ligne écrite avant `to` est dans l'historique reconstruit ;
     - une ligne écrite après `to` est remise en file par le filtre (§9.9 : tous les types que le démon met dans la boîte y sont), donc écrite comme enfant de `to`, donc dans l'historique ;
     - dans les deux cas, la garder aussi dans la boîte l'enverrait deux fois.
   - **Navigation dans l'arbre** (pas de remise en file) : une ligne écrite sur la branche quittée n'est ni dans l'historique ni dans la boîte. Le fichier et la requête restent d'accord. L'annonce du ticket 31 a déjà ce comportement à la navigation.
   - **Test** : une ligne en attente, `/compact`, retour en arrière, puis un message ; la ligne est une seule fois dans la requête.
   - **`ya_queue_rewind_rows`** (`ya_resource_notice/rewind.rs:29`) : seul son propre test l'appelle (`:97-98` ; `grep -rn ya_queue_rewind_rows crates extensions bench scripts`). Elle est retirée avec ce test.
3. **L'annonce du ticket 31 parmi les passagères** : dans la PR A. Même fonction, même liste, avec son propre test rouge.
4. **TUI** : les quatre lignes deviennent visibles. Vérifier que `ya-command-stopped`, absent de `custom_message/mod.rs:54-66`, s'affiche proprement.

- **Mesure du préfixe** : avant et après, en octets et en part de la requête, pour un retour et pour une reprise.
- **Fin** : build macOS de la branche, puis arrêt avec le run et la commande `install-bin.sh` pour le contrôle manuel de Yusuf. Pas de merge.

**Décompte upstream révisé (estimation)** :

| Fichier | Lignes |
|---|---|
| `admission.rs` | 2 modifiées |
| `engine.rs` | 2 modifiées (du fork) |
| `session_engine_impl.rs` | environ 5 modifiées (du fork), 1 ajoutée |
| `lifecycle.rs` | 2 ajoutées |
| `turn.rs` | 1 modifiée (commentaire du fork) |
| **Total** | **environ 10 modifiées, 3 ajoutées** |

## 11. PR A : résultats (16/12/2026, gardé en local, PR prête)

- Tests rouges vus en CI avant le code : run 49788763023 (`74d12d465`) et run 49791397165 (`cd3a89d22`).
  - Rouges : T-A1, T-A2, T-A3, T-A5, `a_boot_row_ahead_of_a_turn_leaves_the_origin_to_the_next_message` et `a_boot_row_ahead_of_a_wake_leaves_it_its_kind`.
  - Verts : T-A6 et le test TUI de la ligne d'arrêt.
  - T-A3 a d'abord échoué pour une autre raison : à l'ouverture, la vue du kernel ne lit les variables qu'une fois, et cette lecture précédait la fin de la restauration. Le test rouvre maintenant la vue chaque seconde (`cd3a89d22`). Il est ensuite rouge pour la bonne raison : la ligne n'est pas dans le fichier.
- CI verte sur `1afd7e12a` (run 49796872768) : les 17 checks requis passent (`gh pr checks 117 --required`).
- Build macOS : run 49796862149.
- Lignes upstream : 10 modifiées, 7 ajoutées (`git diff --numstat main -- <5 fichiers>`).
- Mesure : `DO_NOT_TRACK=1 PI_OFFLINE=1 PI_CACHE_RETENTION=short python3 -I bench/tools/capture/ya51_prefix.py --binary <yusagent> --out <dossier neuf>`.
  - Avant : binaire de `d0685368a` (run 49775145392, même code produit que `main`), lancé trois fois avec les mêmes chiffres.
  - Après : binaire de `1afd7e12a`, mêmes chiffres que celui de `714ada26c`.

| Cas | Avant : commun / requête (part) | Après : commun / requête (part) | Attendu |
|---|---|---|---|
| retour | 6 271 / 6 724 (0,9326), cassé | 6 805 / 7 110 (0,9571), intact | 6 756 |
| reprise | 6 271 / 6 819 (0,9196), cassé | 6 671 / 7 205 (0,9259), intact | 6 671 |

- Requête qui porte `[python-state-restored]`, avant comme après :
  - message envoyé une fois le kernel prêt : le premier (cas `retour` et `reprise`) ;
  - message envoyé dès `session/load` : le premier aussi (cas `immediat`).
- Notices dans les requêtes, historique compris :
  - avant : 0 dans la requête d'après le retour, 1 seule (la nouvelle) après la deuxième reprise ;
  - après : 1 et 2. Aucun doublon.
- Premier lancement du script sur `main` : la vue du kernel n'a rien listé en 120 s dans le cas `retour`. Cela vient de la même lecture unique ; le script rouvre maintenant la vue.

### 11.1 Contrôle manuel de Yusuf : type perdu au retour en arrière

- Défaut : après une reprise puis un retour, la branche active portait `[python-state-restored]` avec le `customType` `ya-resources-changed`.
  - Cause : `row_of` (`crates/pa-daemon/src/ya_permissions/rewind.rs`) écrivait toujours `ya_resource_notice::CUSTOM_TYPE`, alors que le filtre laisse passer cinq types depuis la PR A.
  - Conséquence aggravante : `model_prompt_error` est retiré du contexte du modèle par `convert_to_llm` (`crates/pa-core/src/session_engine/messages.rs:367`). Renommé `ya-resources-changed`, il serait parti au modèle après un retour.
- Test rouge, puis correctif :
  - `requeued` est testé sur les cinq types : `customType`, texte, `details` et `display` sont gardés ; deux textes en blocs restent deux blocs ;
  - T-A5 vérifie aussi le type de la ligne d'arrêt dans la branche active.
- Correctif : `row_of` reprend le `customType`, le contenu tel qu'écrit (texte ou blocs), le `display` et les `details` de l'entrée. Fichier du fork seulement, aucune ligne upstream.
- Point 3, autres champs :
  - `display` était forcé à `true` et le contenu aplati en un seul texte, sans séparateur entre les blocs. Les cinq types étant créés en texte avec `display: true`, rien n'était perdu en pratique ; c'est corrigé quand même ;
  - `details` était gardé ;
  - le `timestamp` est celui du retour : les champs de l'entrée n'en portent pas (`persist_custom_row`, `worker/summary.rs:264-279`, écrit `customType`, `content`, `display` et `details`) ;
  - pour la même raison, un champ supplémentaire (`rest`) serait perdu dès la première écriture, pas au retour. Les cinq types n'en ont aucun.

### 11.2 Limite connue : étiquette de l'annonce du ticket 31 en direct (Q3)

- En direct, quand un tour commence par une annonce du ticket 31 (`ya-resources-changed`), le pont en tire l'origine du tour : `{origin: "wake"}` sans type, même devant un prompt (`origin_of`, `crates/pa-daemon/src/acp/ya_turns.rs:420-445`). L'annonce n'est pas une ligne passagère (`next_turn::rides_a_turn`).
- Au rejeu, `session/load` n'a pas ce défaut (`ya_history.rs:340`).
- En faire une passagère ne suffit pas :
  - sa notice (`_yus/notice`) est ajoutée par la boucle de `acp/daemon.rs:409-410` (upstream) aux mises à jour de l'événement ;
  - elle partirait donc avant le `turnStart` différé ;
  - l'extension la rattacherait alors au tour vivant (`chat.ts:769`).
- Décision de Yusuf (16/12/2026) : ni modification de `daemon.rs`, ni attente dans l'extension. La limite reste telle quelle.

## 12. Clôture (17/12/2026)

- **PR B** (#116) : mergée le 16/12/2026 sur `409c6f654` (venv du kernel de la CI avec les skills Python du dépôt).
- **PR A** (#117), dans l'ordre :
  - tests rouges en CI avant le code : runs 49788763023 et 49791397165 (§11) ;
  - code `714ada26c` : la CI 49793912052 échoue sur un `async` sans `await` (clippy) et sur deux tests unitaires qui dépendaient des skills de la machine. Corrigé dans `1afd7e12a`, CI 49796872768 verte ;
  - contrôle de Yusuf sur `1afd7e12a` : la ligne remise en file au retour prend le type `ya-resources-changed` (§11.1). Tests rouges `3a42f348c` (CI 49813921137), puis correctif `0eb7c2499` et doc `66ef0e5c8`, CI 49816843567 verte ;
  - « secret guard (macos-15) » (run 49816844121) : annulé deux fois sans runner ni étape (jobs 153488298213 et 153508985740). La première relance a été faite avec l'accord de Yusuf ; la suivante, selon sa règle (30 min entre deux tentatives, 5 au plus). Vert à la relance 1 (job 153544249788). Relances notées en PR.
- **Contrôle de Yusuf** (16/12/2026) sur `66ef0e5c8`, binaire du build 49816826448 : conforme sur la reprise, le retour en arrière et la commande arrêtée. Chaque ligne a son propre type, une seule fois, dans le bon ordre.
- **Merge** : PR #117 fusionnée le 16/12/2026 à 15:37:15 UTC, commit de merge, `--match-head-commit 66ef0e5c8c4d409bc4608ec0fb84444863ebd5cc`, avec les 17 checks requis verts. `main` = `90f0f3c36d60afe9dcee37480fb13eb25f7478b4`.
- **Build macOS de `main`** : run 49835085873 (`workflow_dispatch`) sur `90f0f3c36`.
  - 1er essai annulé sans runner (job 153553212836, 15:37:25 → 15:52:26 UTC). Relance du job seul le 17/12 à 07:16 UTC, en retard sur la règle : ma surveillance s'était arrêtée pendant l'attente. Vert (job 154121040084).
  - `install-bin.sh 49835085873 90f0f3c36…` lancé par Claude : somme OK, installé dans `~/.cache/yusagent-bin/90f0f3c36d60afe9dcee37480fb13eb25f7478b4`, `--version` = `0.10.2-continuous.90f0f3c36…`.
- **Points vus au contrôle, non corrigés ici** :
  1. `[python-state-restored]` cite `agent_message`, `agent_observe`, `goal` et `rlm_heartbeat` comme noms restaurés : la sauvegarde du kernel semble prendre les skills sans fonction `run` pour des variables (cause à confirmer). Reporté au ticket 54.
  2. Après une reprise, la pastille Python peut manquer alors que les variables existent. Cause probable : la vue ne lit les variables qu'une fois à l'ouverture, avant la fin de la restauration (`ya_turns/kernel.rs`, `Input::Watch`). Même cause que le premier échec de T-A3 et que le contournement de `ya51_prefix.py`. Ticket 55.
  3. L'ombre du panneau « Agent's REPL variables » est coupée en rectangle net sous le panneau. Ticket 55.
  4. Un tour sans texte de réponse affiche l'en-tête yusAgent vide. Ticket 55.

Tickets 51 et 34 clos par la PR #117.

## 13. Suite : `saved_session_wake_e2e` (17/12/2026)

- **Symptôme** : `crates/pa-daemon/tests/saved_session_wake_e2e.rs:228`, « condition never became true » (shard 4/8). Vu sur `main` (run 50036467412), puis à chaque run de la branche `ya-56-cli` (50072749804, 50076169912, 50110578986).
- **Cause** (trouvée et reproduite par Yusuf) : le dernier `wait_until` attend `text.matches("again").count() == 2`. Depuis la PR A, le worker écrit `[python-state-restored]` dans l'historique, et son texte contient « These names are available again » (`crates/pa-core/src/session_engine/state_restore_notice.rs:31`). Si le kernel de la session réveillée est prêt avant le deuxième envoi, le compte vaut 3 et n'en redescend jamais. Reproduction : venv du kernel installée comme en CI, 10 s d'attente avant le `kill`, 8 s avant l'envoi `s2`.
- **Correction**, sur la branche de la PR #119 (commit YA-18 séparé) : le deuxième envoi dit « second ping », et le test compte « second ping » (`:428`, `:440`). Deux lignes de test upstream, aucun code du produit.
- **Autres tests vérifiés** : dans pa-daemon et pa-cli, aucun autre compte (`matches(…).count()`, `filter(contains).count()`, `match_indices`, `split().count()`) ne cherche un mot du texte de la ligne. Les tests qui comptent des messages ou des lignes, plutôt qu'un mot, n'ont pas été passés en revue.
- Ce n'est pas une instabilité : rien n'est noté dans « Instabilité probable ».

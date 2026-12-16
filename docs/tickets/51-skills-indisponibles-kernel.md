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

# Ticket 52 : commande d'arrière-plan arrêtée par l'utilisateur, puis relancée avec `nohup`

Statut : ouvert le 15/12/2026, à la demande de Yusuf (contrôle de la PR #113 du ticket 48, avec un serveur http lancé en arrière-plan). Constat et propositions, **sans code**.

## 0. Ce qui s'est passé (session du contrôle)

Session `~/.yusagent/sessions/01a2798b-5e44-712e-9bb2-607859ded5f3.jsonl`, modèle `openai-codex/gpt-6-luna`, prompt v2 (`yaRequest.promptVersion: 2`), dossier `ya-controle-c1`. Lue par un script jetable qui affiche les messages dans l'ordre (rôle, appel d'outil, avis).

| Heure | Ligne | Quoi |
|---|---|---|
| 11:52:16 | 14 | `h = bash("python3 -m http.server 8765", persistent=True, timeout=1)` |
| 11:52:17 | 17 | avis `[bash-done pid:5301 exit:-15]` … `Killed: still running after its 1 s timeout.` Le modèle avait passé un délai d'une seconde. |
| 11:52:19 | 18 | relance : `persistent=True, timeout=None` |
| 11:52:42 | 21 | Yusuf l'arrête par la croix de « Running servers ». Avis `[bash-done pid:5338 exit:-15]` et la commande, **sans raison**. Le tour qui suit s'affiche « The agent went on by itself: a background command ended. » |
| 11:52:46 | 22 | relance, sans demander : `r = await bash("nohup python3 -m http.server 8765 >/tmp/http-server-8765.log 2>&1 </dev/null & echo $!", timeout=5)` |
| 12:04:52 | 26 | le modèle, interrogé : « j'ai cru que le serveur avait été arrêté par erreur et je l'ai relancé ». |
| 12:05:11 | 28-29 | le serveur répond (200) ; absent de « Running servers ». |
| 12:20:52 | 34 | Yusuf le fait tuer par `lsof -ti:8765 \| xargs kill`. |

Le réveil de la ligne 22 a coûté, d'après l'usage enregistré pour ce message : 54 jetons d'entrée, 1 650 lus en cache, 149 de sortie, dont 87 de réflexion. C'est un seul message, pas une moyenne.

## 1. Point 1 : l'arrêt par l'utilisateur, vu par le modèle

### 1.1 Le chemin de la croix

- La croix envoie `kernelKill` (`extensions/vscode/webview/Kernel.tsx:144-148`). L'hôte en fait `_yus/kernel/kill` (`extensions/vscode/src/kernel.ts:10`).
- Le pont demande `KillKernelBash` au worker (`crates/pa-daemon/src/acp/ya_turns/kernel.rs:686-704`), puis note la ligne arrêtée pour le panneau (`killed`).
- Le worker passe l'action `kill` au kernel (`crates/pa-daemon/src/user_bash.rs:142-146`). Le kernel fait `handle.kill()` : SIGTERM au groupe du shell, SIGKILL 5 s plus tard (`prime-agent-runtime/src/rlm/bash.py:1933-1937`, `:583-610`).
- Le kernel ne retient pas qui a demandé l'arrêt.

### 1.2 Ce que reçoit le modèle

- La commande finie, le kernel envoie `bash.completed` avec `pid`, `command`, `exitCode` et, seulement pour un délai dépassé, `timeoutSeconds` (`bash.py:904-912`, `ya_timeout.py:73-77`).
- Le cœur en fait l'avis `[bash-done pid:N exit:M]` puis `Command: …` (`crates/pa-core/src/session_engine/messages.rs:213-225`). Pour un délai, la ligne `Killed: still running after its N s timeout.` s'ajoute (`crates/pa-core/src/session_engine/ya_bash_timeout.rs:21-44`).
- L'avis entre dans la file : session occupée, il rejoint le tour en cours ; session au repos, il **ouvre un tour** (`crates/pa-daemon/src/worker/queue.rs:531-588`, politique `Injected`).
- Un arrêt par la croix donne donc un avis `exit:-15` sans raison, et réveille l'agent.
- Le texte « a background command ended » n'est que le libellé de l'extension pour un tour ouvert par un avis (`extensions/vscode/src/chat.ts:53`, `webview/Chat.tsx:50`). Le modèle ne le voit pas.

### 1.3 Ce qui existe déjà et peut servir

- **Le délai** : le kernel ajoute un champ à `bash.completed`, et le cœur ajoute une ligne à l'avis (YA-09, repris d'Unharnessed).
- **La ligne du tour suivant** : après un retour en arrière, une ligne fixe part avec le prochain tour, **sans réveil**, par `pending_next_turn_rows` : `[workspace-restored] The user restored the workspace files…` (`crates/pa-core/src/session_engine/ya_resource_notice/rewind.rs:20-36`, module du fork).

### 1.4 Propositions

| | A. Réveil avec la raison | B. Pas de réveil, la raison au tour suivant (proposée) |
|---|---|---|
| Kernel | l'arrêt demandé par l'action `kill` marque le handle ; `bash.completed` porte `stoppedByUser: true` | l'arrêt demandé par l'action `kill` marque le handle ; **pas de `bash.completed`** pour lui ; une ligne dans sa sortie : `[yusagent: stopped by the user]` (comme celle du délai) |
| Cœur / pont | l'avis gagne une ligne, sur le modèle de `ya_bash_timeout.rs` : `Stopped by the user.` | après un `kill` réussi, une ligne part avec le prochain tour, par `pending_next_turn_rows` : `[command-stopped] The user stopped the background command "<commande>" (pid N).` |
| Ce que fait le modèle | il est réveillé, lit la raison, répond (un tour de plus) | rien tout de suite ; il apprend l'arrêt avec le prochain message de l'utilisateur, ou en lisant la sortie du handle |
| Session occupée | l'avis rejoint le tour en cours, avec la raison | la ligne attend le tour suivant ; le tour en cours peut lire la sortie du handle |
| Fichiers | `bash.py` (deux lignes, appels à un module `ya_`), `ya_bash_timeout.rs` ou un module voisin | `bash.py` (deux lignes, appels à un module `ya_`), `user_bash.rs` (une ligne, appel à un module `ya_`), un module `ya_` du cœur pour la ligne |

**Préfixe et cache, les deux options** :
- Rien ne change dans le prompt système ni dans les définitions de tools : le préfixe reste le même.
- A ajoute un message à la fin de l'historique et **un appel au modèle par arrêt**. Cet appel relit le préfixe en cache : pour la ligne 22, 1 650 jetons lus en cache, 54 en entrée, 149 en sortie. La réponse s'ajoute à l'historique.
- B ajoute une ligne d'une vingtaine de jetons (estimation) devant le prochain message. L'historique ne fait que grandir, le cache garde son préfixe. **Aucun appel de plus.**

**Pourquoi B** : c'est l'utilisateur qui a agi, il n'attend rien de l'agent. Un réveil coûte un appel, et le modèle peut encore mal faire, alors que la raison seule suffit au prochain échange.

**Questions** :
- Q1 : A ou B ?
- Q2 : le texte. Proposé : `[command-stopped] The user stopped the background command "<commande>" (pid N).`. Faut-il ajouter « Do not restart it unless asked » ? Ce serait une consigne de comportement dans un message du harnais ; je propose de ne pas l'ajouter sans mesure.
- Q3 : l'arrêt depuis le TUI passe par la même action `kill_kernel_bash`. Il aurait le même traitement. D'accord ?

## 2. Point 2 : la relance avec `nohup`

### 2.1 Mesure : ce que devient un `nohup … &` lancé par `bash()`

Script jetable, lancé sur le runtime du dépôt (`prime-agent-runtime/src`), sans kernel ni modèle, avec une commande `sleep` :

```
python3 -I nohup_probe.py prime-agent-runtime/src
python3 -I nohup_probe2.py prime-agent-runtime/src
```

| Lancement | Le fils, après le résultat | Groupe du shell | Le handle | Arrêt par `activity_request("kill")` |
|---|---|---|---|---|
| `nohup sleep 45 … & echo $!`, `timeout=5` | vivant à +1,5 s et à +8,5 s | le même | `running=True`, `reaped=False` | groupe vide après l'arrêt |
| `sleep 41 … & echo $!` | vivant | le même | (même mesure) | — |
| `setsid` puis `Popen` | sort du groupe | autre | — | non suivi |

- Le shell de `bash()` finit par `wait` (enveloppe du runtime, lue dans `ps`). Il reste en vie tant qu'un fils tourne, et le handle reste en cours.
- **Le kernel peut donc arrêter un serveur lancé par `nohup … &` ou `… &`** : il est dans le groupe du handle. Seul un `setsid` ou un double fork en sort.

### 2.2 Pourquoi il n'était pas dans « Running servers »

- Le panneau ne montre une commande que si la cellule qui l'a lancée ne l'a pas attendue (`prime-agent-runtime/src/rlm/ya_kernel_rows.py:25-35`, `background`). Une fois fausse, la règle ne change plus.
- La relance était `r = await bash(…)` : attendue par sa cellule, donc jamais montrée, même avec le serveur vivant dans son groupe.
- Mesure locale, hors kernel (aucune cellule) : la même commande apparaît dans la liste, `status: running`, `background: True`.

### 2.3 Lien avec le ticket 46 (délai de 600 s)

- Le minuteur du délai s'arrête quand le shell rend son résultat : `arm` l'annule par un rappel de fin de commande (`ya_timeout.py:51-57`), appelé quand le résultat est posé (`_done`, `bash.py:838-843`). Mesure : un `nohup … &` lancé avec `timeout=5` vivait encore à +8,5 s.
- **Un serveur lancé avec `&` échappe donc au délai de 600 s du prompt v2.** C'est mécanique : il suffit du `&`, pas besoin de `nohup`.
- **Le modèle le fait-il exprès ?** Rien ne permet de le dire : la réflexion de ces appels est vide dans la session (champ `thinking` vide, 87 jetons de réflexion comptés). Ce qu'on voit :

Mesure sur les sessions locales (`~/.yusagent/sessions`, 86 fichiers ; script jetable `bg_launch_count.py` et `bg_launch_context.py`, comptes seulement) :
- 118 appels `bash()` reconnus, dont 9 avec `persistent=True`, 4 avec `&`, dont 3 avec `nohup`, et 2 avec `timeout=None`. Tous les lancements avec `&` viennent de `gpt-6-luna`, dans 3 sessions.
- Dans 2 de ces 3 sessions (12/12 et 15/12), le `&` suit la même suite :
  1. un avis de délai dépassé ;
  2. une relance avec `persistent=True` ;
  3. un avis `exit:-15` sans raison ;
  4. puis le `&`.

  Pour le 15/12, l'avis sans raison est l'arrêt par la croix (§0). Pour le 12/12, c'est probablement aussi un arrêt par le panneau (contrôle du ticket 43) : déduit, non vérifié.
- Dans la troisième session (13/12), le `&` est le premier lancement, attendu (`await`), sans `timeout` : il échappe au délai de 600 s.
- L'échantillon est petit (4 appels). Ce n'est pas une mesure du comportement du modèle.

### 2.4 Propositions (aucune ne touche le texte du prompt)

1. **Corriger le point 1.** Dans 2 des 3 sessions, le `&` vient juste après un arrêt sans raison.
2. **Montrer dans « Running servers » une commande dont le groupe tourne encore après son résultat**, attendue ou non. Dans `ya_kernel_rows.background`, une condition de plus : le résultat est rendu et le groupe n'est pas mort (`_done` posé, `_reaped` faux). La croix l'arrête alors, tout le groupe compris (mesuré, §2.1). Module du fork seulement.
3. **Le délai** : à trancher dans le ticket 46.
   - Option 3a, garder tel quel : un `&` survit comme un `persistent=True`, mais reste lié au kernel.
   - Option 3b, garder le minuteur jusqu'à la mort du groupe : la règle annoncée (« a command still running after `timeout` seconds is killed ») vaut aussi pour un `&`. Elle tuerait les serveurs ainsi lancés à 10 min, ce dont se plaint justement le ticket 46.
   - Je propose 3a ici, la décision restant celle du ticket 46.
4. **Hors de portée sans changer le prompt** : un `setsid` ou un double fork. Rare dans les sessions mesurées (aucun).
5. **En option, à mesurer avant** : quand `bash()` rend son résultat alors que son groupe tourne encore, une ligne dans la sortie dirait au modèle que la commande reste suivie, visible et arrêtable. Ce n'est pas le prompt, mais cela change ce que lit le modèle : à mesurer avant (règle 4).

**Préfixe et cache** : les propositions 1 à 3 ne changent ni le prompt système, ni les définitions de tools, ni ce que lit le modèle, sauf la ligne du point 1 (voir §1.4). La proposition 5 ajoute une ligne à la sortie d'un outil, dans l'historique seulement.

**Questions** :
- Q4 : proposition 2 (montrer et arrêter un groupe encore vivant après le résultat) ?
- Q5 : pour le délai, je laisse le ticket 46 décider (3a d'ici là) ?
- Q6 : proposition 5, à mesurer, ou rien ?

## 3. Observation à part

Le premier lancement de la session (ligne 14) passe `timeout=1` à un serveur `persistent=True`. Le modèle semble prendre `timeout` pour le temps d'attente du résultat. C'est un seul cas sur 9 lancements `persistent=True` mesurés. Rien n'est proposé : c'est le texte du prompt, à mesurer d'abord.

## 4. Limites

- Une seule session observée en détail ; les comptes viennent des sessions de cette machine.
- La mesure du §2.1 est faite sur le runtime du dépôt, hors du kernel (sans cellule) ; le comportement du groupe et du `wait` est celui du code du handle, le même dans le kernel.
- Aucun appel à un modèle.

## 5. Réponses de Yusuf et plan (15/12/2026)

Réponses : Q1 option B, plus le cas d'un arrêt pendant un tour ; Q2 texte accepté tel quel, sans « do not restart it » ; Q3 même traitement pour tout arrêt qui ne vient pas du modèle ; Q4 oui ; Q5 le délai reste au ticket 46 ; Q6 rien pour l'instant. Le point de clôture du ticket 48 (`58456a5d7`) part dans la PR de ce ticket.

### 5.1 Les arrêts qui ne viennent pas du modèle

| Arrêt | Ce que le modèle voit aujourd'hui | Plan |
|---|---|---|
| Croix du panneau (extension) | `[bash-done … exit:-15]` sans raison, réveil | traitement du §5.2 |
| Arrêt dans le TUI (vue des commandes) | le même : le TUI envoie la même action `KillKernelBash` (`crates/pa-tui/src/session_ui/bash.rs:401`) | le même traitement, **sans code dans le TUI** : la marque est posée par l'action `kill` du kernel |
| Délai dépassé | `Killed: still running after its N s timeout.` (YA-09) | inchangé (ticket 46) |
| Stop d'un tour | la commande attendue par la cellule est tuée (`bash.py:1031`) ; la cellule finit annulée, pas d'avis `[bash-done]` (résultat lu par la cellule) | inchangé : le modèle voit l'interruption |

### 5.2 Le traitement

Le kernel marque un arrêt demandé par l'action `kill` ; le cœur change le texte de l'avis ; le worker décide, sous le verrou de la session, entre la ligne du tour suivant et la ligne du tour en cours.

1. **Kernel.**
   - L'action `kill` marque le handle avant `handle.kill()`.
   - Une ligne s'ajoute à sa sortie : `[yusagent: stopped by the user]`.
   - L'avis `bash.completed` porte `stoppedByUser: true`.
   - Il est envoyé même pour une commande attendue par sa cellule (cas du §2.2), qui aujourd'hui n'en a pas.
2. **Cœur.**
   - L'avis d'un arrêt par l'utilisateur prend le texte accepté : `[command-stopped] The user stopped the background command "<commande>" (pid N).`.
   - Son type devient `ya-command-stopped` : ni le rejeu ni le direct n'en font le début d'un réveil.
   - Le même texte vaut pour les deux cas. Pour une commande attendue (cas du §2.2), `exit:` serait le code du shell (0 pour `… & echo $!`) et tromperait le modèle.
3. **Worker (daemon)**, sous le verrou de la session, comme l'admission des avis (`crates/pa-daemon/src/worker/queue.rs:546-556`) :
   - **session au repos** : la ligne va dans la boîte du tour suivant du moteur (`AgentSession::queue_next_turn_row`, `crates/pa-core/src/session_engine/admission.rs:207`). Pas de réveil. Elle part avec le prochain message, devant lui, et le worker l'écrit dans le fichier de session avec les lignes de tête du tour.
     - **Note du 16/12/2026 (ticket 51)** : faux pour la fin de cette phrase. La ligne part bien au modèle, mais le worker ne l'écrit pas : ses lignes de tête sont `pending_next_turn` et l'annonce du ticket 31 (`crates/pa-daemon/src/worker/turn.rs:1036-1041`), pas la boîte du moteur, et le relais de `run_once.rs:249` ne transmet pas les lignes `Custom`. Voir `docs/tickets/51-skills-indisponibles-kernel.md`, §1 et §3 (ticket 34).
   - **tour en cours** : la ligne suit le chemin upstream des avis (`TurnPolicy::Queued`). Elle part avec le prochain appel au modèle du tour en cours, le plus souvent après la fin de la cellule en cours.
4. **Bridge.** Une ligne `ya-command-stopped` en tête d'un tour ne fixe pas son origine (`crates/pa-daemon/src/acp/ya_turns.rs:147`, module du fork). Un message du TUI reste un « prompt », pas un réveil.
5. **« Running servers » (Q4).**
   - Une commande attendue par sa cellule, dont le groupe tourne encore une seconde après son résultat, est montrée, puis le reste. La règle vit dans `ya_kernel_rows.background`, module du fork.
   - La seconde évite de montrer un `await bash("ls")` lu entre son résultat et la fin de son shell.
   - Une commande montrée s'arrête par la croix, tout son groupe compris (mesuré au §2.1), avec le traitement ci-dessus.

**Limite** : un arrêt après le dernier appel au modèle d'un tour encore occupé suit le chemin upstream. La ligne attend en file ; je déduis, sans l'avoir vérifié dans le code, que la boucle du worker ouvre alors un tour pour elle, donc un réveil. À vérifier au code, et à couvrir par un test si c'est le cas. La fenêtre est courte : la réponse finale est déjà en cours. Je propose de la laisser, et de la noter au ticket.

**Préfixe et cache** : le prompt système et les définitions de tools sont inchangés.
- Au repos : une ligne d'une vingtaine de jetons (estimation) s'ajoute à l'historique devant le prochain message. Aucun appel en plus ; le préfixe en cache est gardé.
- Pendant un tour : la ligne prend la place de l'avis `[bash-done]` qui partait déjà avec l'appel suivant. Il n'y a donc pas d'appel en plus ; seul le texte change, dans l'historique.
- Commande attendue arrêtée (§2.2) : elle n'avait pas d'avis ; elle a maintenant cette ligne.

### 5.3 Fichiers

Fichiers upstream (à lister dans `docs/fork-changes.md`) :

| Fichier:ligne | Changement | Lignes |
|---|---|---|
| `prime-agent-runtime/src/rlm/bash.py:27` | import de `ya_user_stop` ajouté à la ligne existante | 1 modifiée |
| `prime-agent-runtime/src/rlm/bash.py:901` | un arrêt par l'utilisateur est notifié même si la cellule a attendu ou lu le résultat (`_notify_background_completion`) | 1 modifiée |
| `prime-agent-runtime/src/rlm/bash.py:1338` | la même condition, chemin des shells persistants (`PersistentBashHandle._notify_completion`) | 1 modifiée |
| `prime-agent-runtime/src/rlm/bash.py:1936` | `ya_user_stop.mark(handle)` avant `handle.kill()`, avec un commentaire | 2 ajoutées |
| `crates/pa-core/src/session_engine/bash_notices.rs:125-126` | `ya_bash_timeout::mark_timeout` remplacé par `ya_command_stopped::mark_reasons` (délai, puis arrêt), commentaire compris | 2 modifiées |
| `crates/pa-core/src/session_engine/mod.rs:61` | déclaration du module, avec son commentaire | 2 ajoutées |
| `crates/pa-daemon/src/worker.rs:51` | `mod ya_command_stopped;` | 1 ajoutée |
| `crates/pa-daemon/src/worker.rs:637` | dans le sink des avis, avant `admit_kernel_notice` : `let Some(notice) = ya_command_stopped::route(…) else { return; };`, avec un commentaire | 4 ajoutées (estimation après rustfmt) |

Total : 5 lignes modifiées et 9 ajoutées, dans 4 fichiers upstream.

Fichiers du fork :
- `prime-agent-runtime/src/rlm/ya_user_stop.py` (nouveau) : marque, ligne de sortie, champ de l'avis.
- `ya_timeout.py` : `notice_fields` ajoute le champ.
- `ya_kernel_rows.py` : règle du §5.2, point 5 ; `killed` vrai aussi pour un arrêt par l'utilisateur.
- `crates/pa-core/src/session_engine/ya_command_stopped.rs` (nouveau) : texte, type, `mark_reasons`, tests unitaires.
- `crates/pa-daemon/src/worker/ya_command_stopped.rs` (nouveau) : `route`, sous le verrou de la session.
  - Si la session du moteur est prise à l'instant, la ligne y est déposée par une tâche du runtime du moteur.
- `crates/pa-daemon/src/acp/ya_turns.rs` : origine du tour.
- `docs/fork-changes.md` et `.changes/ya-52-arret-utilisateur.md`.

Pas de changement de l'extension ni du TUI.

### 5.4 Tests, vus rouges puis verts

Un premier commit ne contient que les tests, poussé dans la PR en brouillon : la CI les montre rouges. Le code vient ensuite.

| Test | Fichier | Ce qu'il vérifie |
|---|---|---|
| T44 | `crates/pa-cli/tests/ya_acp_kernel_e2e.rs` (vrai binaire, vrai kernel, modèle local `anthropic-messages`) | un serveur laissé tourner, arrêté par `_yus/kernel/kill` au repos : **aucun tour** ni requête au modèle pendant 5 s ; au message suivant, la requête porte `[command-stopped] The user stopped the background command "…" (pid N).` juste devant le texte de l'utilisateur, une seule fois ; prompt système et tools identiques à la requête d'avant |
| T45 | même fichier | arrêt **pendant un tour** (la deuxième cellule du tour attend 4 s) : la requête suivante du même tour porte la ligne ; pas de tour en plus après la fin du tour |
| T46 | même fichier | `r = await bash("nohup python3 -m http.server … & echo $!")` : la commande apparaît dans la liste, `running`, avec son port ; la croix l'arrête, le port se ferme ; le message suivant porte la ligne |
| R1 à R4 | `prime-agent-runtime/test/test_ya_user_stop.py` | R1 : l'action `kill` donne `stoppedByUser` et la ligne de sortie ; R2 : la même chose pour une commande attendue dont le groupe tourne encore ; R3 (garde) : un `handle.kill()` du modèle ne porte pas la marque ; R4 (garde) : un `await bash("echo hi")` n'est jamais montré |
| U1 | `ya_command_stopped.rs` (pa-core) | texte exact et type de la ligne ; un avis sans le champ reste inchangé ; une valeur invalide est refusée |
| U2 | `ya_turns.rs` | un tour dont la première ligne est `ya-command-stopped`, suivie du message de l'utilisateur, est annoncé comme « prompt » |

T44 à T46 et R1 à R4 tournent en CI : tests Rust de `ci.yml`, et suite du runtime (`ci.yml:455-459`). Aucun appel à un vrai modèle.

### 5.5 Contrôle par Yusuf

- binaire de la branche, installé avec `install-bin.sh`, que je lance d'abord moi-même (règle 13) ;
- .vsix inchangé.

## 6. Vérification de la limite du tour occupé (avant les tests)

Accord de Yusuf sur le §5, avec deux précisions. D'abord, l'avis d'une commande attendue ne part que pour un arrêt par l'utilisateur, avec un test garde. Ensuite, vérifier la limite du tour occupé dans le code avant les tests.

**Ce que fait le code** :
- Un avis admis pendant un tour va dans la file `steering` du worker (`crates/pa-daemon/src/worker/queue.rs:551-552`).
- La sonde `queued_steering_probe` rend vrai dès que cette file n'est pas vide (`crates/pa-daemon/src/worker.rs:336-345`).
- Les crochets `should_stop_after_turn` et `should_stop_before_turn` arrêtent alors la boucle après la réponse en cours et ses tools (`crates/pa-core/src/session_engine/engine.rs:981-998`, `crates/pa-agent/src/agent_loop/run.rs:132-161`).
- Le runner ouvre ensuite un tour pour la ligne (`crates/pa-daemon/src/worker/turn.rs:62`). Le test upstream `the_async_completion_notice_delivery_keeps_the_live_note` le décrit (`crates/pa-daemon/src/worker/turn_stream_tests/queue.rs:849-893`).

**Correction du plan** : le §5.2, point 3, disait que la ligne partait « avec le prochain appel au modèle du tour en cours ». C'est faux.
- La ligne **coupe le tour** et **ouvre son propre tour**. Le modèle la voit tout de suite.
- Si la réponse coupée demandait des tools, l'appel de ce nouveau tour remplace celui que le tour aurait fait : pas d'appel en plus. L'extension montre pourtant un tour à part, un réveil.

**La limite** : un arrêt pendant la réponse finale (sans tools) réveille l'agent.
- Le tour se termine de lui-même, la ligne reste dans `steering`, et le runner ouvre un tour pour elle : un appel de plus.
- C'est déclenchable de façon déterministe : un modèle scripté dont la dernière réponse a `delayMs` (usage déjà présent : `crates/pa-daemon/src/overflow_compaction.rs:857`), avec l'arrêt pendant ce délai.

**Le chemin du ticket 39 n'y échappe pas** : le message mis dans la file de l'agent (`Agent::steer`) est relevé après chaque réponse, même finale. S'il est là, il relance un appel au modèle (`run.rs:49`, `:163-177`).

**La correction** demande un fichier upstream hors du tableau du §5.3. Au règlement du tour (`crates/pa-daemon/src/worker/turn.rs:1090-1102`), une ligne `[command-stopped]` encore en file après un tour fini sur une réponse sans tools irait dans la boîte du tour suivant, au lieu d'ouvrir un tour. Arrêt pour décision de Yusuf.

## 7. Code (PR #114)

Accord de Yusuf : corriger la limite, avec `crates/pa-daemon/src/worker/turn.rs` comme 5ᵉ fichier upstream (au plus 5 lignes). Il demandait de vérifier d'abord qu'on sait, à cet endroit, si la dernière réponse demandait des tools.

**Vérification** : le règlement du tour ne garde pas la raison d'arrêt de la dernière réponse (`turn.rs:1075-1102`), et le moteur n'a pas de méthode qui la donne (`crates/pa-daemon/src/engine.rs`, trait `SessionEngine`).
- Le fichier de session tenu par le worker (`core.store`) contient déjà les lignes du tour à cet endroit : chaque message y est écrit pendant le tour, sous le verrou du worker (`turn.rs:614-621`).
- Sa dernière ligne de message dit si le tour a été coupé après des tools (résultat de tool, ou réponse `stopReason: "toolUse"`) ou s'il a fini sur une réponse finale (`session_store/view.rs:82-107`).
- Il suffit de 2 lignes dans `turn.rs`.

**Écarts au plan** :
- Le module du worker s'appelle `ya_stopped`, et non `ya_command_stopped`. Avec ce nom, l'appel de `worker.rs` tient sur une ligne après rustfmt : 4 lignes au lieu de 5, comme dans le tableau du §5.3.
- Lignes upstream : 5 modifiées et 11 ajoutées, dans 5 fichiers (tableau du §5.3, plus les 2 de `turn.rs`).
- La PR a été ouverte en brouillon, puis passée en prêt pour lancer la CI complète : `ci.yml` saute ses jobs lourds sur une PR en brouillon (`.github/workflows/ci.yml:124-447`). C'est ce qu'avait fait la PR #98 du ticket 43.

**Tests vus rouges en CI, avant le code** :
- **Run 49549591046** (`179067a34`) :
  - T44 (réveil), T46 (commande non listée), T47 (réveil), R1 (pas de `stoppedByUser`) et R2 (`background: False`) sont rouges sur leur assertion.
  - Deux défauts des tests :
    - T45 s'arrête avant son assertion : les lignes du panneau n'ont pas de pid (`crates/pa-daemon/src/acp/ya_turns/kernel.rs:527-546`) ;
    - T41 et son témoin positif cassent : l'id d'appel de mon modèle local était numéroté globalement, donc deux sessions n'avaient plus les mêmes requêtes.
  - Instabilités, sans rapport avec le ticket :
    - `test_concurrent_subprocess_creates_all_land` (`prime-agent-runtime/test/test_harness.py:555`) : deuxième échec, après celui du ticket 43 (`docs/tickets/43-retour-arriere.md:1010`), qui le désignait comme candidat à « Instabilité probable » ;
    - `rpc_compact_flush_is_bounded_against_a_stalled_reader` (`rpc_mode_e2e.rs:1399`) : symptôme déjà listé (`docs/fork-changes.md`, « Instabilité probable : `rpc_mode_e2e` »).
- **Run 49552325525** (`5affac0f5`, tests corrigés seuls) :
  - rouges sur leur assertion : T44 (`:1381`, réveil), T45 (`:1420`, ligne absente de la requête après la cellule), T46 (`:617`, commande non listée), T47 (`:1471`, réveil), R1 et R2 ;
  - verts : les gardes T48 et R3 à R5, ainsi que T41 et son témoin positif.

### 7.2 CI du code et correction de la règle de « Running servers »

Run **49555720217** (`72be17dc7`, le code) :
- **Verts** : T44, T45, T47, la garde T48, T41 et son témoin, et la suite du runtime (R1 à R5 compris).
- **T46 rouge** (`ya_acp_kernel_e2e.rs:617`) : la commande `nohup` n'est jamais listée.
  - Avec la règle du §5.2, point 5 (une seconde après le résultat), la lecture de fin de cellule ne la montre pas encore.
  - Le pont ne relit ensuite les commandes que si l'une tourne déjà (`crates/pa-daemon/src/acp/ya_turns/kernel.rs:390-392`). Plus personne ne la relit donc.
- **`tui_prompt_stash_survives_the_agents_view_handoff` rouge** (`interactive_daemon_e2e.rs:424`, socket du superviseur refusé) : même symptôme et même ligne que l'instabilité listée (`docs/fork-changes.md`, « Instabilité probable : `interactive_daemon_e2e` (T08) »). Sans rapport avec le ticket ; le push suivant relance tout, donc pas de relance.

**Correction (écart au plan, module du fork seulement)** : le délai d'une seconde est remplacé par un test immédiat. Une commande attendue est montrée si son groupe contient encore un autre processus que son shell après son résultat (`pgrep -g`).
- Un `await bash("true")` lu entre son résultat et la fin de son shell n'a pas d'autre processus : il n'est jamais montré.
- `pgrep` ne tourne que pour une commande attendue, avec un résultat, dont le shell n'est pas récolté, et tant qu'elle n'est pas montrée.
- R2 vérifie maintenant que la commande est listée dès la lecture de fin de cellule, sans attente.

### 7.1 Points ouverts

- **Instabilité** : `test_concurrent_subprocess_creates_all_land` est ajouté aux « Instabilité probable » de `docs/fork-changes.md` (décision de Yusuf du 15/12/2026), après vérification : test upstream, deux échecs avant le code de cette PR, hors du code modifié dans `bash.py`.

- **Libellé** (corrigé après le contrôle du 15/12, §7.3) : pendant un prompt de l'extension, le tour ouvert par la ligne appartient à ce prompt (`crates/pa-daemon/src/acp/ya_turns.rs:118-121`). Il n'y a donc pas de tour « a background command ended ». Ce libellé ne paraît que si le tour en cours n'a pas été lancé par l'extension (prompt du TUI) (`extensions/vscode/webview/Chat.tsx:50`, `extensions/vscode/src/chat.ts:53`).
- **Fenêtre résiduelle** : entre le moment où `ya_stopped::route` voit la session occupée et le verrou de `admit_kernel_notice` (`crates/pa-daemon/src/worker/queue.rs:546`), le tour peut se régler. La ligne prend alors le chemin d'une session au repos, donc un réveil. La fenêtre est le temps entre deux prises de verrou ; elle n'est pas reproductible à coup sûr.
- **Limite connue, ligne en mémoire seulement** (acceptée par Yusuf le 15/12/2026) : une ligne `[command-stopped]` qui attend dans la boîte du tour suivant n'existe qu'en mémoire (`crates/pa-core/src/session_engine/admission.rs:207-212`), ni dans le journal de reprise ni dans le fichier de session. Elle est perdue si le daemon ou le worker redémarre avant le message suivant (arrêt au repos, ou arrêt pendant une réponse finale). C'est le même comportement que les autres lignes de la boîte, par exemple l'avis de redémarrage du kernel (`crates/pa-core/src/session_engine/ya_kernel_restart.rs`). Elle n'est jamais envoyée deux fois : après un redémarrage, il en reste au plus une copie, et une ligne envoyée est dans le fichier de session.
  - **Note du 16/12/2026 (ticket 51)** : la dernière affirmation est fausse. Une ligne `[command-stopped]` partie depuis la boîte n'est pas écrite dans le fichier de session : elle est perdue à la reprise et au retour en arrière, et une requête après reprise diffère de celle d'avant à sa place. Voir `docs/tickets/51-skills-indisponibles-kernel.md`, §3 (ticket 34) ; corrigé par la PR A du ticket 51.
- **Retour rare en réveil** : le règlement du tour retire la ligne de `steering`, puis écrit le point de reprise `Settle` (`crates/pa-daemon/src/worker/turn.rs:1162-1167`). Un plantage entre les deux la fait revenir une fois à la reprise, et elle ouvre un tour.
- Le TUI n'a pas de code propre : son arrêt passe par la même action `kill`. Je n'ai pas vérifié comment il affiche la ligne `ya-command-stopped` dans sa transcription.

### 7.3 CI finale, contrôle de Yusuf, merge

**CI** :
- Run `ci` 49555720217 (`72be17dc7`) : en plus de T46 (§7.2), `tui_prompt_stash_survives_the_agents_view_handoff` rouge (`interactive_daemon_e2e.rs:424`, socket du superviseur refusé), même symptôme que l'instabilité listée (`docs/fork-changes.md`, « Instabilité probable : `interactive_daemon_e2e` (T08) ») ; le push suivant a tout relancé, sans relance manuelle.
- Run `ci` 49559543267 (`d188ea22f`) : vert. Verts : T44 à T48, U1 (`ya_command_stopped`), U2 (`ya_turns`), T41 et son témoin, la suite du runtime (R1 à R5).
- Check requis `secret guard (macos-15)` (run 49559543333, job 152595179661) : annulé après 15 min sans runner (aucun runner attribué, aucune étape, de 14:10:40 à 14:25:41 UTC). Relance du job seul, sans push, avec l'accord de Yusuf, notée dans la PR (https://github.com/YusufByn/yusagent/pull/114#issuecomment-7738359194) : verte (job 152609900726). 17/17 checks requis verts sur `d188ea22f`.

**Binaire de la branche** : build macOS 49559530219, vert ; `bash bench/smoke/tools/install-bin.sh 49559530219 d188ea22fcab3ee9c4e8dee496125520bfdd634a` lancé par Claude : sommes OK, installé dans `~/.cache/yusagent-bin/d188ea22fcab3ee9c4e8dee496125520bfdd634a`.

**Contrôle de Yusuf (15/12/2026)** : étapes 4 (arrêt au repos : pas de réveil, pas de relance, le modèle sait que c'est l'utilisateur), 5 (`await bash("nohup … &")` visible, croix, port fermé) et 6 conformes.

L'étape 6 a d'abord été signalée : arrêt du serveur pendant `sleep 15; python3 test_calc.py`, un seul tour, réponse sans un mot sur l'arrêt. Le fichier de session (`~/.yusagent/sessions/01a27a1d-7bd9-730c-a7aa-8b9866f560a3.jsonl`, gpt-6-luna) l'explique :
- la ligne `ya-command-stopped` (pid 42748) est entrée dans l'historique à 14:43:40.495, 9 ms après le résultat de la cellule (40.486), et avant le 2ᵉ appel au modèle, dont elle est le parent : 2 appels dans le tour, comme sans arrêt, ce que vérifie T45 ;
- l'avis part au moment de l'arrêt, pas à la fin de la cellule : mesure sur le kernel seul (serveur persistant ou non, cellule `await bash` ou `asyncio.sleep`, arrêt à 2 s), avis à 2,08 s, fin de la cellule à 6,0 s ;
- l'étape n'apparaît pas comme un tour à part : le pont rattache au prompt en cours le tour ouvert par la ligne (§7.1, libellé) ;
- le modèle a eu la ligne, mais ne l'a pas citée ; il la cite à l'appel suivant (« d'après la notification précédente »). Texte de la ligne gardé tel quel (décision de Yusuf : pas de changement sans mesure).

**Merge** : PR #114 fusionnée le 15/12/2026 à 14:57:42 UTC, en commit de merge, avec `--match-head-commit d188ea22fcab3ee9c4e8dee496125520bfdd634a`. **`main` = `4a8de4264b8a5f5a3dd96f6bc653a7e6d4deee63`.**

**Build macOS de `main`** : run `ya-build-macos-arm64` 49569512270, lancé à la main (`workflow_dispatch`) sur `4a8de4264`, vert. `bash bench/smoke/tools/install-bin.sh 49569512270 4a8de4264b8a5f5a3dd96f6bc653a7e6d4deee63` lancé par Claude : somme OK, installé dans `~/.cache/yusagent-bin/4a8de4264b8a5f5a3dd96f6bc653a7e6d4deee63`, `--version` = `0.10.2-continuous.4a8de4264b8a5f5a3dd96f6bc653a7e6d4deee63`.

**Ticket clos.** Suite : ticket 53 (`docs/tickets/53-corrections-affichage.md`), corrections d'affichage vues à ce contrôle (bouton d'envoi collé à « Medium » en fenêtre large ; étape d'une commande arrêtée par l'utilisateur affichée « error » au lieu de « stopped »).

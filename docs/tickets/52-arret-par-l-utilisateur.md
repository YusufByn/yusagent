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

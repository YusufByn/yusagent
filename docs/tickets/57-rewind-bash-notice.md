# Ticket 57 : T11 de `ya_acp_rewind_e2e`, l'avis `[bash-done]` absorbé avant le retour

Constat seulement, sans code. Ouvert le 18/12/2026, pendant la PR #120 (ticket 56, PR 2). Ce ticket n'est pas traité dans cette PR.

## 1. L'échec

- **Test** : T11, `a_bash_notice_of_the_abandoned_turn_comes_after_the_rewind` (`crates/pa-cli/tests/ya_acp_rewind_e2e.rs:1135-1172`, ticket 43).
- **Symptôme** : `ya_acp_rewind_e2e.rs:582`, « no frame (timed out waiting on channel) waiting for the wake's turnStart », après le délai de 2 min (`:49`).
- **Run** : `ci` 50159417054, tentative 1, shard 8/8, commit `554ad39fd` (branche `ya-56-panel`).
- **Ce que le test fait** :
  1. Le faux modèle reçoit quatre réponses : `one`, la cellule `h = bash('sleep 3; echo trois')`, `launched`, `noticed` (`:1138-1143`).
  2. Le test envoie « first », puis « launch a command ».
  3. Il revient avant le second prompt (`:1147-1149`).
  4. Il attend un tour `wake` (`:1150-1153`), qui doit répondre `noticed`.

## 2. Ce que montrent les trames de l'échec

Les trames sont imprimées par la panique. Le fichier de session n'est pas imprimé.

- **Tour 2** (`promptTurnId` 2) : trois appels au modèle, et non deux.
  - `eventSequence` 8 : `stopReason` `toolUse`, la cellule.
  - `eventSequence` 12 : `stop`, texte `launched`.
  - `eventSequence` 14 : `stop`, texte **`noticed`**. C'est la réponse prévue pour le tour `wake`.
- **Entre les appels 12 et 14** : `_yus/kernel/changed` montre la commande `running`, puis `finished`.
  - `startedAt` 21:26:56.570.
  - `durationMs` 4102 pour `sleep 3`.
- **Fin du tour 2** : `responseBoundary`, `terminalQuiescence`, puis réponse `end_turn` (id 4).
- **Le retour** : la réponse `{}` (id 5) arrive après la fin du tour 2. Aucune trame ne suit pendant 2 min.

L'avis de la commande a donc été consommé dans le tour 2, avant le retour : il ne reste rien pour réveiller la session ensuite. Les assertions sur le fichier (`:1157-1171`) ne sont pas atteintes.

## 3. Cause probable

C'est une course entre `sleep 3` et la fin du tour 2.

- Le test suppose que le tour 2 finit, et que le retour est accepté, moins de 3 s après le lancement de la commande. Rien ne l'impose : 3 s est une marge fixe (`ya_acp_rewind_e2e.rs:1140`).
- Après le dernier appel d'un tour, la boucle lit la file de pilotage (`crates/pa-agent/src/agent_loop/run.rs:163-187`). Une ligne trouvée là « possède la frontière du tour » (`:178-179`) : le tour continue avec un appel de plus.
- L'avis `[bash-done]` entre dans cette file :
  - par `agent.steer` (`crates/pa-core/src/session_engine/bash_notices.rs:204-215`) ;
  - c'est le comportement voulu « queueIfBusy » (`bash_notices.rs:23-26`).
- Si la commande finit avant cette lecture, l'avis rejoint le tour 2. Le ticket 52 le dit aussi : « Pendant un tour : la ligne prend la place de l'avis `[bash-done]` qui partait déjà avec l'appel suivant » (`docs/tickets/52-arret-par-l-utilisateur.md:178`).
- **Non établi** : ce qui a allongé le tour 2 au-delà de 3 s. `durationMs` 4102 pour `sleep 3` laisse penser à un runner chargé, sans le prouver.
- **Non prouvé non plus** : que le troisième appel porte bien l'avis `[bash-done]`. Le fichier de session de l'échec n'est pas imprimé. Le texte de ce troisième appel n'est donc pas lu, seulement déduit de l'ordre des trames.

## 4. Lien avec le shard 4 du 17/12 (`saved_session_wake_e2e`)

Piste vérifiée : une ligne écrite depuis le ticket 51 ou 52 peut-elle changer ce que T11 attend ?

- Les lignes du ticket 51 (`python_skills_unavailable`, `ipython_state_restored`, `model_prompt_error`) vont dans la boîte du tour suivant.
  - `queue_next_turn_row` ne fait qu'ajouter à une liste (`crates/pa-core/src/session_engine/admission.rs:207-212`) : ni pilotage ni réveil.
  - Ces lignes partent avec le prochain tour admis (`crates/pa-core/src/session_engine/ya_resource_notice/next_turn.rs:4-12`).
  - D'après ce code, elles ne peuvent pas provoquer l'appel de plus du tour 2.
- La ligne d'arrêt du ticket 52 n'est écrite que pour un arrêt par l'utilisateur, ce qui n'est pas le cas ici.
- **Risque restant**, sur des assertions que l'échec n'a pas atteintes : après un retour, les lignes de `STILL_TRUE_AFTER_REWIND` du tour abandonné sont réécrites comme enfants du point (`next_turn.rs:33-40`).
  - Si une ligne de skills indisponibles ou d'état restauré est écrite dans le tour 2, elle reparaît sur la nouvelle branche.
  - Cela peut toucher `rows.last()` (`ya_acp_rewind_e2e.rs:1163-1167`), selon sa place.
  - Non vérifié.

## 5. Runs

Recherche faite dans les journaux des échecs des 40 derniers runs `ci.yml` (`gh run view <run> --log-failed`, 15/12 au 17/12). Elle cherchait « `a_bash_notice_of_the_abandoned_turn_comes_after_the_rewind ... FAILED` ».

| Run | Commit | T11 |
|---|---|---|
| 50159417054, tentative 1 | `554ad39fd` (`ya-56-panel`) | **échec** (ce constat) |
| 50146922040 | `91d429cbd` (`ya-56-panel`) | vert |
| 50132767586 | `58a51029c` (`main`) | vert |
| 20 runs en échec du 15/12 au 17/12 | divers | absent des échecs |
| 46010873856 (ticket 43, push 9b) | `84fecf29d` | vert (`docs/tickets/43-retour-arriere.md:983`) |

Seul échec relevé : celui-ci. La relance du job seul (run 50159417054, tentative 2, accord de Yusuf) est notée dans la PR #120.

## 6. Pistes, à trancher plus tard

1. Rendre T11 déterministe : la commande ne doit pas pouvoir finir avant le retour.
   - Option : elle attend un signal que le test donne après l'acceptation du retour (un fichier que le test crée), au lieu de `sleep 3`.
2. Imprimer les lignes du fichier de session dans le message de panique de `wait_for`, pour lire le texte du troisième appel au prochain échec.
3. Vérifier le risque du §4 (lignes réécrites après le retour) par un cas où le kernel écrit une telle ligne dans le tour abandonné.

# Ticket 46 : délai de 600 s de `bash()` qui tue les serveurs lancés sans `persistent=True`

Statut : ouvert le 12/12/2026, à la demande de Yusuf (contrôle manuel de la PR 4 du ticket 43,
§Q.15 de `docs/tickets/43-retour-arriere.md`). Constat et choix à faire plus tard.

## Constat de Yusuf

Contrôle du 12/12/2026, binaire `58d75fcbd`, modèle `gpt-6-luna`, prompt v2 : un serveur lancé par
`bash()` sans `persistent=True` est tué après 10 min. Le journal montre l'arrêt à 11:51:46, 600 s pile
après son lancement. C'est gênant pour la liste « Running servers » du panneau du kernel.

## Ce que dit le code

- Le prompt v2 annonce `bash(..., timeout: float | None = 600)` : une commande encore en cours après
  `timeout` secondes est tuée (`crates/pa-core/src/prompts/ya_prompt_v2/core.md:7`,
  `crates/pa-core/src/prompts/ya_prompt_v2.rs:32`).
- `persistent=True` n'a pas de délai par défaut. Le prompt le réserve à « a server or job that must
  outlive a restart » (`ya_prompt_v2/core.md:8`, `ya_prompt_v2.rs:33`).
- Le délai de 600 s est posé par le bootstrap du kernel en prompt v2 :
  - `crates/pa-core/src/session_engine/ya_request.rs:34-36` ;
  - `crates/pa-core/src/session_engine/runtime_wiring.rs:326` ;
  - `crates/pa-core/src/kernel/provisioner.rs:144-145, 1093`.
- Côté runtime, sans `timeout`, `bash()` prend le délai de la session, sauf avec `persistent=True`
  (`prime-agent-runtime/src/rlm/ya_timeout.py:39-40`, `bash.py:1413`). À l'échéance : SIGTERM, puis
  SIGKILL 5 s plus tard (`ya_timeout.py:1-12`).
- Unharnessed (commit `93b4baf62`) a le même délai par défaut de 600 s pour tout `bash()`, et pas
  d'option `persistent` : `uh:unharnessed-runtime/src/rlm/bash.py:51`,
  `uh:crates/uh-core/src/prompts/layers/core.md:7`.

## À faire au constat

- Mesurer, sur des sessions réelles ou des traces, comment le modèle lance un serveur : `persistent=True`,
  `timeout=None`, ou rien du tout.
- Choisir avec Yusuf, au besoin, entre plusieurs pistes :
  - garder tel quel ;
  - changer le texte du prompt, ce qui touche le préfixe et doit être signalé (règle 4) ;
  - ne pas appliquer le délai à une commande qui écoute un port ;
  - autre piste.
- Ne rien changer avant cette décision.

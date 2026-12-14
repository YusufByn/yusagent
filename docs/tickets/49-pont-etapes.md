# Ticket 49 : pont, données des étapes (à trier)

Ouvert le 12/12/2026, depuis le ticket 48 (§11.3 et §11.7, Q-C6). Ce ticket n'est pas dans la PR C. Il touche le pont, pour l'affichage seulement : rien dans le texte du modèle, préfixe de prompt inchangé.

1. **Durée d'une cellule au rejeu.**
   - Le cœur la met dans `details.durationMs` (`crates/pa-core/src/tools/ipython.rs:458-459`).
   - Le pont ne l'envoie pas (`crates/pa-daemon/src/acp/wire_events.rs:175-199`). Le rejeu passe par le même `wire_updates` (`crates/pa-daemon/src/acp/ya_history.rs:341-353`) : une seule modification couvrirait le direct et le rejeu.
   - Proposition : une fonction de `ya_cell_display.rs` ajoute la durée au `_meta` de la mise à jour, à côté de `_yus/bashRuns`. Une ligne change dans `wire_events.rs`, fichier upstream déjà listé dans `docs/fork-changes.md:1256`.
   - En attendant, l'extension n'affiche pas de durée de cellule au rejeu (décision de Yusuf du 12/12).
2. **Sortie d'une étape en cours.**
   - Le cœur envoie les morceaux de ce que la cellule imprime (`crates/pa-core/src/tools/ipython.rs:407-415`, `tool_execution_update`).
   - Le pont les ignore (`crates/pa-daemon/src/acp/wire_events.rs:116`).
   - Proposition : les traduire en `tool_call_update` `in_progress`. Limite : la sortie d'un `bash()` n'arrive qu'à son retour, donc pas de sortie de `pytest` au fil de l'eau sans changer `bash()`.
3. **Cellule arrêtée signalée en direct** (ticket 48, §12.12 et §19.2, décision de Yusuf du 13/12 : hors de la PR E).
   - En direct, l'hôte marque « stopped » une cellule qui tournait au Stop et finit en erreur (`extensions/vscode/src/chat.ts:715-724`). Une mise à jour de la cellule arrivée après la fin du tour n'est pas marquée.
   - Le cœur dit pourtant qu'elle a été tuée par l'arrêt : `details.status: "aborted"` (`crates/pa-core/src/tools/ipython.rs:451-455`).
   - La PR E envoie `_yus/stopped: true` au rejeu seulement (`ya_history.rs`).
   - Proposition : envoyer la même clé en direct, depuis `ya_cell_display.rs`. Cela change 1 à 3 lignes dans `wire_events.rs` (upstream), et l'hôte n'aurait plus besoin de deviner.

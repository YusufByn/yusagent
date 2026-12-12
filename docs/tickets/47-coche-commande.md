# Ticket 47 : sens du ✓ devant une commande en cours qui écoute un port

Statut : ouvert le 12/12/2026, à la demande de Yusuf (contrôle manuel de la PR 4 du ticket 43,
§Q.15 de `docs/tickets/43-retour-arriere.md`). Reste à le confirmer à l'écran.

## Question de Yusuf

Contrôle du 12/12/2026, binaire `58d75fcbd`, `.vsix` du run 48961445670 : un ✓ s'affiche devant une
commande en cours qui écoute un port. Que veut-il dire (« listens » ?), et est-ce la vue d'Unharnessed ?

## Ce que dit le code (lecture, sans essai)

- Le ✓ d'une ligne n'a rien à voir avec l'écoute. Il veut dire « terminée avec le code 0 » :
  - `Kernel.tsx:361` le pose dans chaque ligne de commande (`.kernel-mark`) ;
  - la ligne porte la classe de sa phase, `st-running`, `st-ok`, `st-killed` ou `st-ended` (`Kernel.tsx:357`) ;
  - `st-ok` veut dire terminée avec le code 0 (`phaseOf`, `Kernel.tsx:33-37`).
- Chez Unharnessed, sa feuille masque ce ✓ sauf pour `st-ok`. Elle le dit ainsi : « How a command
  ended: nothing while it runs; then, ended well, a check opens its room… »
  (`uh:vscode/webview/styles.css:2048-2085`, commit `93b4baf62`). Cette règle est reprise dans
  `extensions/vscode/webview/ya-kernel.css:308-345`.
- Le contrôle de Yusuf s'est fait sur `58d75fcbd`, avant `ya-kernel.css` : la feuille du panneau
  manquait, défauts 2 à 4 du §Q.15. Le ✓ restait donc affiché devant toute ligne, même en cours.
  `Kernel.tsx` est celui d'Unharnessed, au correctif du défaut 1 près.
- Un autre ✓, sur la pastille des commandes, a un autre sens : aucune commande en cours dans la
  liste (`Kernel.tsx:267`, `.kernel-done` à `ya-kernel.css:255`).
- L'écoute se voit au lien `:<port>` de la ligne, tant que la commande tourne (`Kernel.tsx:364-365`).

## À faire

- Confirmer à l'écran, sur un `.vsix` qui a `ya-kernel.css` (à partir du run `ya-extension`
  48972009520) : pas de ✓ devant un serveur en cours ; un ✓ devant une commande terminée avec le
  code 0.
- Si c'est confirmé : fermer le ticket sans code.

# Ticket 45 : « Contribution gate » en `startup_failure`

Statut : ouvert le 12/12/2026, constat à faire plus tard (décision de Yusuf, 12/12/2026). Ouvert,
comme le prévoit `docs/tickets/note-2026-12-11-contribution-gate.md`, au second échec.

Ce check n'est pas requis par la ruleset `protect-main` (17 checks requis) ; il ne bloque aucun merge.

Échecs relevés :

| Run | PR | Branche | Commit de tête | Événement | Conclusion |
|---|---|---|---|---|---|
| 48833771698 | #100 | `ya-43-panneau-kernel` | `6e80bb346` | `pull_request_target` (ouverture) | `startup_failure` |
| 48959509717 | #101 | `ya-44-deny` | `cc0a110e6` | `pull_request_target` (ouverture) | `startup_failure` |

Les runs précédents étaient tous `success`, jusqu'à `46156413403` (`ya-43-restauration-3b`, 28/11/2026).
Le workflow (`.github/workflows/contribution-gate.yml`) n'a pas changé depuis `069014c2e` (02/10/2026).

Commande de relevé :
`gh run list --repo YusufByn/yusagent --workflow "Contribution gate" --limit 8 --json databaseId,conclusion,headBranch,event,createdAt`

À faire au constat :
- lire le message du `startup_failure` dans l'interface de GitHub (`gh` ne l'expose pas) ;
- vérifier deux hypothèses de la note :
  - le compte qui ouvre la PR ;
  - l'action épinglée `mitchellh/vouch@d66fa29a…`.

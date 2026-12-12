# Note : « Contribution gate » en `startup_failure` sur la PR #100 (à surveiller)

Date : 2026-12-11. Statut : à surveiller, aucune action. Ce check n'est pas requis par la
protection de `main` (ruleset `protect-main`), donc il ne bloque pas le merge.

Constat :
- Run `48833771698` (workflow `Contribution gate`, `.github/workflows/contribution-gate.yml`),
  événement `pull_request_target`, tête `6e80bb346` (ouverture de la PR #100), conclusion
  `startup_failure`. GitHub refuse le workflow avant tout job (« workflow file issue »).
- Le workflow ne se déclenche qu'à `opened`, `reopened` et `ready_for_review`
  (`contribution-gate.yml:5-6`) : les push suivants de la PR #100 ne l'ont pas relancé.
- Son dernier changement dans le dépôt date de 2026-10-02 (`069014c2e`). Ses runs précédents sont
  tous `success` : `46156413403` (ya-43-restauration-3b, 2026-11-28), `46056573441`,
  `45987536435`, `45967819272`, `45882785126`.
- Différence avec ces runs : la PR #100 a été ouverte avec le compte `YusufByn`, les précédentes
  peut-être avec un autre compte. **Hypothèse non vérifiée** : la cause pourrait aussi être
  l'action épinglée `mitchellh/vouch@d66fa29a…`.

Commande de relevé :
`gh run list --repo YusufByn/yusagent --workflow "Contribution gate" --limit 6 --json databaseId,conclusion,headBranch,event,createdAt`.

À surveiller : la conclusion de ce workflow à l'ouverture de la prochaine PR, par exemple celle du
ticket 44. Si l'échec revient, ouvrir le détail du run dans l'interface de GitHub (le message de
`startup_failure` n'est pas exposé par `gh`) et en faire un ticket.

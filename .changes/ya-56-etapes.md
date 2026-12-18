---
type: changed
---

The CLI shows each Python cell as one step: what it did (`Read parser.py`, `Ran pytest`, `Changed auth.py, db.py`), its detail (`lines 30 to 60`, `error`, `exit 1` in Details, `+12 -3`, `waiting for you`, `declined`) and its duration on the right. A change shows its diff: nine lines then `… N more lines` in Overview, the whole diff in Details, and the upstream card under the step in All. A finished turn reads `● N steps` with its duration when it ran in this window; in Overview its steps fold under that row, the changes keeping their diff, and a click on that row opens the turn as it read live (another click folds it). Only step rows count; a tool card that is not a Python cell stays visible. The files the turn changed follow the answer with `+N -M`. The `yaSteps: false` setting keeps the former cards; the headless frames are unchanged.

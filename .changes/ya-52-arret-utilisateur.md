---
type: changed
---

A background command the user stops (the cross of "Running servers", or the TUI) no longer wakes the agent: the model gets "[command-stopped] The user stopped the background command … (pid N)." with the next message, or at once during a turn. A command whose cell awaited it but whose process group keeps running (`nohup … &`) is listed in "Running servers" and can be stopped there.

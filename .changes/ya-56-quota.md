---
type: added
---

The CLI shows the plan quota of the current model's provider, read from the responses it already receives (no extra request): a Claude subscription's 5 hours and week windows, a Codex account's windows. The side panel lists one row per window with the share left and the time until the shortest window resets (« resets in 1 h 15 »), in red with « limit » when the provider reports a limit; without the panel, the line under the input shows « plan N% ». Nothing is shown before the provider's first response, with an API key, or for Codex over SSE.

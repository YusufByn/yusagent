---
type: fixed
---

After a resume, the Python pill shows the restored variables even when the yusAgent view opened while the kernel was still starting: the bridge reads them again every 2 s, for up to a minute, until the kernel answers. The shadow of the open "Agent's REPL variables" list is no longer cut off under it. A finished turn without a reply text no longer shows an empty "yusAgent" header: the header is left out when the turn's steps show, and says "No reply." otherwise; "Stopped" or the turn's error shows under the name when there is no reply text.

"""yusAgent (YA-18, ticket 43, PR 4): the kernel panel's fields on the rows of the ``list`` action
of ``activity_request`` (``rlm/bash.py``), as Unharnessed's runtime lists them
(``src/rlm/bash.py:1001-1008``, ``:1361-1362``; ``docs/tickets/43-retour-arriere.md``,
§Q.4, option C-2):

- ``background``: a command the agent left running: the cell that made it ended without awaiting it
  (or no cell made it). A one-shot ``await bash(cmd)`` never is one. Once a command is one, it stays
  one. Unharnessed also counts a handle whose API the cell used before awaiting it, from a flag its
  ``__await__`` sets; ours has none without one more upstream line, so such a command shows once its
  cell ends (the panel reads at a cell's end).
- ``killed``: stopped before it ended on its own. The runtime knows a command stopped at its time
  limit (``ya_timeout``); the bridge adds the ones the panel stopped.

Listed in ``docs/fork-changes.md``.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .bash import BashHandle


def background(handle: BashHandle) -> bool:
    """Whether the agent left ``handle``'s command running; once true, it stays true."""
    if getattr(handle, "_ya_background", False):
        return True
    if handle._awaited_by_creating_cell:
        return False
    cell_finished = handle._creating_cell_finished
    left = cell_finished is None or cell_finished.is_set()
    if left:
        handle._ya_background = True  # type: ignore[attr-defined]
    return left


def killed(handle: BashHandle) -> bool:
    """Whether ``handle``'s command was stopped at its time limit (``ya_timeout``)."""
    return getattr(handle, "_ya_timed_out", None) is not None

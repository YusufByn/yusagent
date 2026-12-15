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

YA-18, ticket 52 (``docs/tickets/52-arret-par-l-utilisateur.md``, §5.2, point 5): a command its
cell awaited whose group still runs ``RUNS_ON_SECONDS`` after its result (an awaited
``nohup … &``) is ``background`` too, so that the panel shows and stops it. The delay keeps out an
awaited one-shot read between its result and its shell's end. A command the user stopped is
``killed``.

Listed in ``docs/fork-changes.md``.
"""

from __future__ import annotations

import time
from typing import TYPE_CHECKING

from . import ya_user_stop

if TYPE_CHECKING:
    from .bash import BashHandle

#: How long after its result an awaited command's group must still run to be shown.
RUNS_ON_SECONDS = 1.0


def background(handle: BashHandle) -> bool:
    """Whether the agent left ``handle``'s command running; once true, it stays true."""
    if getattr(handle, "_ya_background", False):
        return True
    if handle._awaited_by_creating_cell:
        if not _runs_on(handle):
            return False
        handle._ya_background = True  # type: ignore[attr-defined]
        return True
    cell_finished = handle._creating_cell_finished
    left = cell_finished is None or cell_finished.is_set()
    if left:
        handle._ya_background = True  # type: ignore[attr-defined]
    return left


def _runs_on(handle: BashHandle) -> bool:
    """Whether ``handle``'s group still runs ``RUNS_ON_SECONDS`` after its result."""
    result = handle._result
    if result is None or handle._reaped:
        return False
    return time.monotonic() - (handle._started + result.duration) >= RUNS_ON_SECONDS


def killed(handle: BashHandle) -> bool:
    """Whether ``handle``'s command was stopped at its time limit (``ya_timeout``) or by the user
    (``ya_user_stop``)."""
    return getattr(handle, "_ya_timed_out", None) is not None or ya_user_stop.stopped(handle)

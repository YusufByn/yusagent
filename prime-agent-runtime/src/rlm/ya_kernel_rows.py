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

YA-18, ticket 52 (``docs/tickets/52-arret-par-l-utilisateur.md``, §5.2, point 5, and §7.2): a
command its cell awaited whose group still holds another process than its shell after its result
(an awaited ``nohup … &``) is ``background`` too, so that the panel shows and stops it. An awaited
one-shot read between its result and its shell's end has no other process: it is never shown. The
group is read with ``pgrep -g`` only for an awaited command with a result whose shell is not reaped
yet, until it is shown. A command the user stopped is ``killed``.

Listed in ``docs/fork-changes.md``.
"""

from __future__ import annotations

import os
import subprocess
from typing import TYPE_CHECKING

from . import ya_user_stop

if TYPE_CHECKING:
    from .bash import BashHandle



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
    """Whether ``handle``'s group holds another process than its shell after its result."""
    if handle._result is None or handle._reaped or os.name != "posix":
        return False
    try:
        listed = subprocess.run(
            ["pgrep", "-g", str(handle._pid)], capture_output=True, text=True, timeout=2, check=False
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return False
    members = {int(pid) for pid in listed.split() if pid.isdigit()}
    return bool(members - {handle._pid})


def killed(handle: BashHandle) -> bool:
    """Whether ``handle``'s command was stopped at its time limit (``ya_timeout``) or by the user
    (``ya_user_stop``)."""
    return getattr(handle, "_ya_timed_out", None) is not None or ya_user_stop.stopped(handle)

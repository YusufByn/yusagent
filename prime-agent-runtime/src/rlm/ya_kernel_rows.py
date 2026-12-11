"""yusAgent (YA-18, ticket 43, PR 4): the kernel panel's fields on the rows of the ``list`` action
of ``activity_request`` (``rlm/bash.py``), as Unharnessed lists them
(``unharnessed-runtime/src/rlm/bash.py:1001-1008``, ``:1361-1362``; ``docs/tickets/43-retour-arriere.md``,
§Q.4, option C-2):

- ``background``: a command the agent left running. Its handle API was used before any await, or the
  cell that made it ended without awaiting it. A one-shot ``await bash(cmd)`` never is one. Once a
  command is one, it stays one.
- ``killed``: stopped before it ended on its own. The runtime knows a command stopped at its time
  limit (``ya_timeout``); the bridge adds the ones the panel stopped.

Push A: the skeleton, both always false.

Listed in ``docs/fork-changes.md``.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .bash import BashHandle


def background(handle: BashHandle) -> bool:
    """Whether the agent left ``handle``'s command running (push A: never)."""
    del handle
    return False


def killed(handle: BashHandle) -> bool:
    """Whether ``handle``'s command was stopped before it ended on its own (push A: never)."""
    del handle
    return False

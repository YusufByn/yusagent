"""yusAgent (YA-18, ticket 52): a command the user stopped (``docs/tickets/52-arret-par-l-utilisateur.md``,
§5 and §6).

The panel of the extension and the TUI stop a command with the ``kill`` action of
``activity_request`` (``rlm/bash.py``); a ``kill()`` by the model never goes through it. The action
marks the handle before it stops the command:
- a line in its output says so (as ``ya_timeout`` does for a time limit);
- its ``bash.completed`` notice carries ``stoppedByUser: true`` (``notice_fields``), from which the
  host writes the ``[command-stopped]`` line the model gets;
- the notice goes even for a command its cell awaited or whose result was read (``quiet``): such a
  command has no notice when it ends on its own, but the model must learn that the user stopped it.

YA-10, ticket 53 (``docs/tickets/53-corrections-affichage.md``, §2): the ``bash-run`` record of its
result, when a cell reads it, carries ``stoppedByUser: true`` too (``run_fields``), so that the
editor's step says stopped, not error.

Listed in ``docs/fork-changes.md``.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .bash import BashHandle

#: The ``bash.completed`` field of a command the user stopped.
FIELD = "stoppedByUser"
#: The line written to the stopped command's output.
LINE = "\n[yusagent: stopped by the user]\n"


def mark(handle: BashHandle) -> None:
    """Called by the ``kill`` action before it stops ``handle``'s command."""
    if handle._reaped:
        return
    handle._ya_stopped_by_user = True  # type: ignore[attr-defined]
    from .bash import _BoundedBuffer

    if isinstance(handle._buffer, _BoundedBuffer):
        handle._buffer.write(LINE.encode())


def stopped(handle: BashHandle) -> bool:
    """Whether the user stopped ``handle``'s command."""
    return getattr(handle, "_ya_stopped_by_user", False)


def quiet(handle: BashHandle) -> bool:
    """Whether ``handle``'s end sends no notice: its cell awaited it or its result was read, and
    the user did not stop it."""
    return (handle._awaited_by_creating_cell or handle._result_consumed) and not stopped(handle)


def notice_fields(handle: BashHandle) -> dict[str, bool]:
    """Extra field of the ``bash.completed`` notice: ``stoppedByUser`` for a command the user
    stopped, nothing otherwise."""
    return {FIELD: True} if stopped(handle) else {}


def run_fields(handle: BashHandle) -> dict[str, bool]:
    """Extra field of the ``bash-run`` record of ``handle``'s result (ticket 53): ``stoppedByUser``
    for a command the user stopped, nothing otherwise."""
    return notice_fields(handle)

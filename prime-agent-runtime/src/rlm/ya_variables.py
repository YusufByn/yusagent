"""yusAgent (YA-18, ticket 43, PR 4): the REPL's variables on the kernel panel, from Unharnessed's
``unharnessed-runtime/src/rlm/variables.py`` (MIT) and its routing (``repl.py:1461-1484``,
``:1583-1588``); ``docs/tickets/43-retour-arriere.md``, §Q.5, §Q.12.

- ``variables``: one line per name the agent made (name, type, ``rev``; a short value, a signature or
  a size). A line never runs code the value defines.
- ``variable_preview { name }``: a bounded preview of one value, refused with ``busy`` while a request
  is in flight; it may run a ``__repr__``, on a thread of its own, under a deadline.

Both are answered off the cell queue: ``repl._handle_request_line`` hands them over on the thread
that reads stdin, before ``queue.put_nowait``, and ``request`` answers on a thread of its own. The
namespace is the cells' ``__main__`` module (``repl.main``).

Push A: the skeleton; nothing is listed and every request is refused.

Listed in ``docs/fork-changes.md``.
"""

from __future__ import annotations

from typing import Any

REQUESTS = ("variables", "variable_preview")


def describe(ns: dict[str, Any], skip: set[str]) -> list[dict[str, Any]]:
    """One line per variable the agent made, in the order it made them (push A: none)."""
    del ns, skip
    return []


def lookup(ns: dict[str, Any], skip: set[str], name: str) -> Any:
    """The value of a listed variable; ``KeyError`` otherwise (push A: none is listed)."""
    del ns, skip, name
    raise KeyError("Unknown variable")


def preview(value: Any) -> dict[str, Any]:
    """A bounded preview of ``value``: ``preview``, ``style``, ``truncated`` (push A: empty)."""
    del value
    return {"preview": "", "style": "text", "truncated": False}


def request(req: dict[str, Any]) -> None:
    """Answer a ``variables`` or ``variable_preview`` request (push A: refused)."""
    from . import repl

    rid = req.get("id")
    if not isinstance(rid, str):
        repl._protocol_error("variable requests need a string id")
        return
    repl._send({"event": "done", "id": rid, "status": "error", "reason": "not served yet"})

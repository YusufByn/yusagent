"""yusAgent (YA-18, ticket 43, PR 4): the REPL's variables on the kernel panel, from Unharnessed's
runtime, ``src/rlm/variables.py`` (MIT) and its routing (``repl.py:1461-1484``,
``:1583-1588``); ``docs/tickets/43-retour-arriere.md``, §Q.5, §Q.12.

- ``variables``: one line per name the agent made (name, type, ``rev``; a short value, a signature or
  a size). A line never runs code the value defines.
- ``variable_preview { name }``: a bounded preview of one value, refused with ``busy`` while a request
  is in flight; it may run a ``__repr__``, on a thread of its own, under a deadline.

Both are answered off the cell queue: ``repl._handle_request_line`` hands them over on the thread
that reads stdin, before ``queue.put_nowait``, and ``request`` answers on a thread of its own. The
namespace is the cells' ``__main__`` module (``repl.main``).

Changes from Unharnessed: the bootstrap's stand-ins are ``_PrimeAgent*``
(``crates/pa-core/src/kernel/bootstrap/runtime_code.rs:57``, ``:126``, ``:133``); ``truncated`` is
also true when the bounded copy of a container left elements out (``… N more``), not only past the
line and character caps; the request is routed from ``repl._handle_request_line`` by the fork's
hook, and answered here.

Listed in ``docs/fork-changes.md``.
"""

from __future__ import annotations

import collections
import inspect
import itertools
import json
import pprint
import sys
import threading
import types
from typing import Any

REQUESTS = ("variables", "variable_preview")
# Request ids and names, as Unharnessed bounds them.
_FIELD_CAP = 256
# The wire cap the runtime keeps its out-of-band answers under (``repl._cap_bash_activity_frame``).
_FRAME_CAP = 16_384

# A list stays a small frame: the panel shows the names the agent made, not a
# dump of the namespace.
_LIST_CAP = 200
_NAME_CAP = 100
_TYPE_CAP = 60
_VALUE_CAP = 40
_SIGNATURE_CAP = 80
_PREVIEW_LINES = 40
_PREVIEW_CHARS = 6_000
# Builtin containers are copied to at most this many elements in all before
# pprint sees them, so a huge list previews in bounded time.
_PREVIEW_BUDGET = 400
_PREVIEW_DEPTH = 4
_PREVIEW_TIMEOUT = 2.0
_SHAPE_MODULES = {"numpy", "pandas", "polars", "torch", "xarray", "jax", "jaxlib"}
_SIZED: tuple[tuple[type, str], ...] = (
    (str, "chars"),
    (bytes, "bytes"),
    (bytearray, "bytes"),
    (dict, "keys"),
    (list, "items"),
    (tuple, "items"),
    (set, "items"),
    (frozenset, "items"),
    (collections.deque, "items"),
)
_SCALARS = (bool, int, float, complex, type(None))


def _listed(name: Any, value: Any, skip: set[str]) -> bool:
    if not isinstance(name, str) or name.startswith("_") or name in skip:
        return False
    # Modules and C functions are always imported, never made.
    if isinstance(value, (types.ModuleType, types.BuiltinFunctionType)):
        return False
    # Functions and classes the agent wrote, not the ones it imported.
    if isinstance(value, (types.FunctionType, type)):
        return getattr(value, "__module__", None) == "__main__"
    # The bootstrap's stand-ins for skills that failed to import.
    return not type(value).__name__.startswith("_PrimeAgent")


def _signature(value: Any) -> str | None:
    try:
        text = str(inspect.signature(value))
    except (TypeError, ValueError):
        return None
    return text if len(text) <= _SIGNATURE_CAP else text[: _SIGNATURE_CAP - 1] + "…"


def _describe(name: str, value: Any) -> dict[str, Any]:
    kind = type(value)
    type_name = "class" if isinstance(value, type) else kind.__name__
    row: dict[str, Any] = {"name": name[:_NAME_CAP], "type": type_name[:_TYPE_CAP], "rev": f"{id(value):x}"}
    if isinstance(value, _SCALARS):
        # numpy's scalars subclass these: their str is the bare number.
        text = repr(value) if kind.__module__ == "builtins" else str(value)
        if len(text) <= _VALUE_CAP:
            row["value"] = text
        return row
    if isinstance(value, (types.FunctionType, type)):
        signature = _signature(value)
        if signature is not None:
            row["signature"] = signature
        return row
    for base, unit in _SIZED:
        if isinstance(value, base):
            if kind is str and len(value) <= _VALUE_CAP and "\n" not in value:
                row["value"] = repr(value)
            else:
                row["len"] = len(value)
                row["unit"] = unit
            return row
    if kind.__module__.partition(".")[0] in _SHAPE_MODULES:
        shape = getattr(value, "shape", None)
        if shape == ():
            # A numpy scalar: its value says more than its empty shape.
            text = str(value)
            if len(text) <= _VALUE_CAP:
                row["value"] = text
        elif isinstance(shape, tuple) and all(isinstance(n, int) for n in shape):
            row["shape"] = list(shape)
            dtype = getattr(value, "dtype", None)
            if dtype is not None and kind.__name__ != "DataFrame":
                row["dtype"] = str(dtype)[:_TYPE_CAP]
    return row


def describe(ns: dict[str, Any], skip: set[str]) -> list[dict[str, Any]]:
    """One line per variable the agent made, in the order it made them."""
    rows: list[dict[str, Any]] = []
    for name, value in list(ns.items()):
        if len(rows) >= _LIST_CAP:
            break
        if not _listed(name, value, skip):
            continue
        try:
            rows.append(_describe(name, value))
        except Exception:  # noqa: BLE001 - one odd value must not hide the others
            rows.append({"name": name[:_NAME_CAP], "type": type(value).__name__[:_TYPE_CAP], "rev": f"{id(value):x}"})
    return rows


def lookup(ns: dict[str, Any], skip: set[str], name: str) -> Any:
    if name not in ns or not _listed(name, ns[name], skip):
        raise KeyError("Unknown variable")
    return ns[name]


class _More:
    """What a bounded copy leaves out, shown where it was."""

    def __init__(self, count: int | None) -> None:
        self.count = count

    def __repr__(self) -> str:
        return "…" if self.count is None else f"… {self.count} more"


def _bounded(value: Any, budget: list[int], depth: int, cut: list[bool]) -> Any:
    """A copy of builtin containers small enough to format: past the budget or
    the depth, the rest is one `… N more` (and ``cut[0]`` becomes true)."""
    if isinstance(value, str):
        if len(value) <= 300:
            return value
        cut[0] = True
        return value[:300] + "…"
    if not isinstance(value, (dict, list, tuple, set, frozenset, collections.deque)):
        return value
    if depth >= _PREVIEW_DEPTH:
        cut[0] = True
        return _More(None)
    size = len(value)
    take = max(0, min(size, budget[0]))
    budget[0] -= take
    if take < size:
        cut[0] = True
    if isinstance(value, dict):
        out: Any = {
            key: _bounded(item, budget, depth + 1, cut) for key, item in itertools.islice(value.items(), take)
        }
        if take < size:
            out[_More(size - take)] = _More(None)
        return out
    items = [_bounded(item, budget, depth + 1, cut) for item in itertools.islice(value, take)]
    if take < size:
        items.append(_More(size - take))
    if isinstance(value, tuple):
        return tuple(items)
    if isinstance(value, collections.deque):
        return collections.deque(items)
    if isinstance(value, (set, frozenset)):
        try:
            return frozenset(items) if isinstance(value, frozenset) else set(items)
        except TypeError:
            # A bounded element that is no longer hashable.
            return items
    return items


def _source_line(value: Any) -> str:
    name = getattr(value, "__name__", "?")
    if isinstance(value, type):
        bases = ", ".join(base.__name__ for base in value.__bases__ if base is not object)
        head = f"class {name}({bases}):" if bases else f"class {name}:"
    else:
        prefix = "async def" if inspect.iscoroutinefunction(value) else "def"
        head = f"{prefix} {name}{_signature(value) or '(…)'}:"
    doc = inspect.getdoc(value)
    if not doc:
        return head
    lines = f'"""{doc}"""'.splitlines()
    return head + "\n" + "\n".join("    " + line if line else "" for line in lines)


def _format(value: Any) -> tuple[str, str, bool]:
    """The preview's text, how it reads (`text` wraps, `code` keeps its columns),
    and whether the bounded copy left something out."""
    if isinstance(value, str):
        return value, "text", False
    if isinstance(value, (types.FunctionType, type)):
        return _source_line(value), "code", False
    if isinstance(value, (dict, list, tuple, set, frozenset, collections.deque)):
        cut = [False]
        bounded = _bounded(value, [_PREVIEW_BUDGET], 0, cut)
        return pprint.pformat(bounded, width=60, compact=True, sort_dicts=False), "code", cut[0]
    return repr(value), "code", False


def _cap(text: str) -> tuple[str, bool]:
    lines = text.splitlines()
    truncated = len(lines) > _PREVIEW_LINES or len(text) > _PREVIEW_CHARS
    text = "\n".join(lines[:_PREVIEW_LINES])
    if len(text) > _PREVIEW_CHARS:
        text = text[:_PREVIEW_CHARS]
    return text, truncated


def preview(value: Any) -> dict[str, Any]:
    """A bounded preview of `value`, formatted on a worker thread under a
    deadline: a slow or hanging `__repr__` gives up instead of stalling."""
    outcome: dict[str, Any] = {}

    def run() -> None:
        try:
            text, style, cut = _format(value)
            text, capped = _cap(text)
            outcome.update(preview=text, style=style, truncated=cut or capped)
        except BaseException as exc:  # noqa: BLE001 - a broken __repr__ is the preview's answer
            outcome["error"] = f"{type(exc).__name__}: {exc}"[:300]

    worker = threading.Thread(target=run, name="ya-variable-preview", daemon=True)
    worker.start()
    worker.join(_PREVIEW_TIMEOUT)
    if worker.is_alive():
        raise TimeoutError("The value took too long to show")
    if "error" in outcome:
        raise ValueError(outcome["error"])
    return outcome


def request(req: dict[str, Any]) -> None:
    """Hand a ``variables`` or ``variable_preview`` request to a thread of its own, off the cell
    queue (called on the thread that reads the requests)."""
    from . import repl

    rid = req.get("id")
    name = req.get("name")
    if not isinstance(rid, str) or (req.get("type") == "variable_preview" and not isinstance(name, str)):
        repl._protocol_error("variable requests need a string id (and a string name for a preview)")
        return
    if len(rid) > _FIELD_CAP or len(name or "") > _FIELD_CAP:
        repl._protocol_error("variable request ids and names must stay under 256 characters")
        return
    threading.Thread(target=_answer, args=(req,), name="ya-variables", daemon=True).start()


def _answer(req: dict[str, Any]) -> None:
    """The panel's list of variables, or one value's preview. A list reads only names, types and
    sizes; a value is formatted only between cells (``busy`` while one is in flight)."""
    from . import repl

    rid = req["id"]
    try:
        main = sys.modules.get("__main__")
        if main is None:
            raise RuntimeError("The kernel is not serving")
        ns = main.__dict__
        if req["type"] == "variables":
            response: dict[str, Any] = {"variables": describe(ns, repl._ALWAYS_SKIP)}
        else:
            with repl._interrupt_lock:
                busy = bool(repl._inflight)
            if busy:
                raise RuntimeError("busy")
            response = preview(lookup(ns, repl._ALWAYS_SKIP, req["name"]))
    except Exception as exc:  # noqa: BLE001 - every failure is this request's answer
        reason = exc.args[0] if exc.args and isinstance(exc.args[0], str) else type(exc).__name__
        repl._send({"event": "done", "id": rid, "status": "error", "reason": reason[:300]})
        return
    frame = {"event": "done", "id": rid, "status": "ok", **response}
    _fit(frame)
    repl._send(frame)


def _fit(frame: dict[str, Any]) -> None:
    """Keep the frame under the 16 KiB of the runtime's other answers (``bash_activity``): a list
    loses its last rows, a preview its end (then ``truncated``)."""
    rows = frame.get("variables")
    while isinstance(rows, list) and rows and len(json.dumps(frame)) > _FRAME_CAP:
        rows.pop()
    text = frame.get("preview")
    while isinstance(text, str) and text and len(json.dumps(frame)) > _FRAME_CAP:
        excess = len(json.dumps(frame)) - _FRAME_CAP
        text = text[: max(0, len(text) - excess // 6 - 1)]
        frame["preview"] = text
        frame["truncated"] = True

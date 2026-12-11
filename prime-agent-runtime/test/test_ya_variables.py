"""yusAgent (YA-18, ticket 43, PR 4): the REPL's variables on the kernel panel
(``rlm/ya_variables.py``; ``docs/tickets/43-retour-arriere.md``, §Q.5, §Q.12).

- ``describe``: names the agent made, never modules, imports, skipped names or the bootstrap's
  stand-ins (``_PrimeAgent*``); a short value, a signature or a size, never a value's own code.
- ``preview``: bounded to 40 lines and 6 000 characters; a slow ``__repr__`` gives up.
- Through a real ``python -m rlm.repl``: ``variables`` is answered while a cell runs, within a
  second, off the cell queue; ``variable_preview`` is refused with ``busy`` then, answered after.
"""

from __future__ import annotations

import json
import os
import time
import types
import unittest

from rlm import ya_variables
from test_repl import ReplProcess

SKIP = {"rlm", "mcp", "bash", "read", "asyncio", "In", "Out", "get_ipython", "exit", "quit", "open"}


def _made_in_main(value):
    value.__module__ = "__main__"
    return value


class _PrimeAgentUnavailableSkill:
    pass


class _SlowRepr:
    def __repr__(self) -> str:
        time.sleep(10)
        return "never"


class DescribeTest(unittest.TestCase):
    def namespace(self) -> dict:
        def f(a, b=2):
            return a

        class Point:
            pass

        return {
            "x": 1,
            "data": list(range(500)),
            "word": "short",
            "text": "x" * 100,
            "f": _made_in_main(f),
            "Point": _made_in_main(Point),
            "_hidden": 1,
            "os": os,
            "dumps": json.dumps,
            "bash": object(),
            "web": _PrimeAgentUnavailableSkill(),
            "module": types.ModuleType("m"),
        }

    def test_the_names_the_agent_made_in_order(self):
        rows = ya_variables.describe(self.namespace(), SKIP)
        self.assertEqual([row["name"] for row in rows], ["x", "data", "word", "text", "f", "Point"])

    def test_each_line_says_a_short_value_a_signature_or_a_size(self):
        rows = {row["name"]: row for row in ya_variables.describe(self.namespace(), SKIP)}
        self.assertEqual(set(rows), {"x", "data", "word", "text", "f", "Point"})
        self.assertEqual(rows["x"]["type"], "int")
        self.assertEqual(rows["x"]["value"], "1")
        self.assertEqual((rows["data"]["len"], rows["data"]["unit"]), (500, "items"))
        self.assertEqual(rows["word"]["value"], "'short'")
        self.assertEqual((rows["text"]["len"], rows["text"]["unit"]), (100, "chars"))
        self.assertEqual(rows["f"]["signature"], "(a, b=2)")
        self.assertEqual(rows["Point"]["type"], "class")
        for row in rows.values():
            self.assertRegex(row["rev"], r"^[0-9a-f]+$")

    def test_the_list_is_capped(self):
        ns = {f"v{index}": index for index in range(300)}
        self.assertEqual(len(ya_variables.describe(ns, SKIP)), 200)


class PreviewTest(unittest.TestCase):
    def test_a_long_list_is_cut(self):
        shown = ya_variables.preview(list(range(5000)))
        self.assertEqual(shown["style"], "code")
        self.assertTrue(shown["truncated"])
        self.assertTrue(shown["preview"].startswith("[0, 1, 2"), shown["preview"][:40])
        self.assertLessEqual(len(shown["preview"].splitlines()), 40)
        self.assertLessEqual(len(shown["preview"]), 6000)

    def test_text_wraps(self):
        self.assertEqual(ya_variables.preview("hello"), {"preview": "hello", "style": "text", "truncated": False})

    def test_a_slow_repr_gives_up(self):
        started = time.monotonic()
        with self.assertRaises(TimeoutError):
            ya_variables.preview(_SlowRepr())
        self.assertLess(time.monotonic() - started, 4.0)


class OffTheCellQueueTest(unittest.TestCase):
    def setUp(self) -> None:
        self.repl = ReplProcess()
        self.addCleanup(self.repl.close)
        self.repl.ready()

    def done(self, rid: str) -> tuple[dict, float]:
        started = time.monotonic()
        events = self.repl.until_done(rid)
        return events[-1], time.monotonic() - started

    def test_variables_are_answered_while_a_cell_runs_and_a_preview_after_it(self):
        self.assertEqual(self.repl.execute("first", "x = 41")[-1]["status"], "ok")
        self.repl.send(
            {"type": "execute", "id": "slow", "code": "import time\ny = 2\nprint('started', flush=True)\ntime.sleep(5)\nprint('ended')"}
        )
        while True:
            event = self.repl.read_event()
            if event.get("event") == "stdout" and "started" in event.get("text", ""):
                break
        self.repl.send({"type": "variables", "id": "list"})
        listed, took = self.done("list")
        self.assertEqual(listed["status"], "ok", listed)
        self.assertLess(took, 1.0, "answered while the cell runs, not after it")
        self.assertEqual([row["name"] for row in listed["variables"]], ["x", "y"])
        self.repl.send({"type": "variable_preview", "id": "busy", "name": "x"})
        refused, _ = self.done("busy")
        self.assertEqual((refused["status"], refused.get("reason")), ("error", "busy"), refused)
        self.repl.until_done("slow")
        self.repl.send({"type": "variable_preview", "id": "after", "name": "x"})
        shown, _ = self.done("after")
        self.assertEqual(shown["status"], "ok", shown)
        self.assertEqual((shown["preview"], shown["style"], shown["truncated"]), ("41", "code", False))
        self.repl.send({"type": "variable_preview", "id": "unknown", "name": "nope"})
        unknown, _ = self.done("unknown")
        self.assertEqual((unknown["status"], unknown.get("reason")), ("error", "Unknown variable"), unknown)


if __name__ == "__main__":
    unittest.main()

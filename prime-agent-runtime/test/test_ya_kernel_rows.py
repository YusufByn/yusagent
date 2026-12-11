"""yusAgent (YA-18, ticket 43, PR 4): the kernel panel's fields on the ``list`` rows of
``bash_activity`` (``rlm/ya_kernel_rows.py``; ``docs/tickets/43-retour-arriere.md``, §Q.4, C-2).

Through a real ``python -m rlm.repl``, so that a handle has the cell that made it:
- an awaited one-shot ``await bash(cmd)`` is not ``background``; a command left running is;
- a command stopped at its time limit is ``killed``; one that ended on its own is not.
"""

from __future__ import annotations

import time
import unittest

from test_repl import ReplProcess


class KernelRowsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.repl = ReplProcess()
        self.addCleanup(self.repl.close)
        self.repl.ready()
        self.listed = 0

    def rows(self) -> dict[str, dict]:
        self.listed += 1
        rid = f"list-{self.listed}"
        self.repl.send({"type": "bash_activity", "id": rid, "action": "list"})
        done = self.repl.until_done(rid)[-1]
        self.assertEqual(done["status"], "ok", done)
        return {row["command"]: row for row in done["activities"]}

    def test_a_command_left_running_is_background_an_awaited_one_is_not(self):
        events = self.repl.execute(
            "cell",
            "from rlm import bash\nr = await bash('true')\nh = bash('sleep 30')\nprint(r.exit_code)",
        )
        self.assertEqual(events[-1]["status"], "ok", events)
        rows = self.rows()
        self.assertIn("true", rows, rows)
        self.assertIn("sleep 30", rows, rows)
        self.assertFalse(rows["true"]["background"], "an awaited one-shot is not left running")
        self.assertTrue(rows["sleep 30"]["background"], "the command left running is")
        self.assertFalse(rows["sleep 30"]["killed"])
        self.assertFalse(rows["true"]["killed"])
        self.repl.send({"type": "bash_activity", "id": "stop", "action": "kill", "activityId": rows["sleep 30"]["id"]})
        self.repl.until_done("stop")

    def test_a_command_stopped_at_its_time_limit_is_killed(self):
        events = self.repl.execute("cell", "from rlm import bash\nh = bash('sleep 30', timeout=1)\nprint('left')")
        self.assertEqual(events[-1]["status"], "ok", events)
        deadline = time.monotonic() + 15
        row = self.rows()["sleep 30"]
        while row["status"] != "finished" and time.monotonic() < deadline:
            time.sleep(0.2)
            row = self.rows()["sleep 30"]
        self.assertEqual(row["status"], "finished", row)
        self.assertTrue(row["killed"], f"stopped at its time limit: {row}")
        self.assertTrue(row["background"], row)


if __name__ == "__main__":
    unittest.main()

"""yusAgent (YA-18, ticket 52): a command stopped by the user (``docs/tickets/52-arret-par-l-utilisateur.md``,
§5 and §6).

Through a real ``python -m rlm.repl``, so that a handle has the cell that made it. The panel and
the TUI stop a command with the ``kill`` action of ``bash_activity``:
- R1: its ``bash.completed`` notice carries ``stoppedByUser: true`` and its output says so;
- R2: an awaited command whose group runs on after its result is listed at once (the read at
  its cell's end); its stop is notified the same way;
- R3 (guard): a ``kill()`` by the model is not marked;
- R4 (guard): an awaited one-shot is never listed;
- R5 (guard): an awaited command whose group ends on its own sends no notice.

YA-10, ticket 53 (``docs/tickets/53-corrections-affichage.md``, §2): the record of a ``bash()``
result a cell reads (``bash-run``, shown by the editor's step) says when the user stopped it:
- R6: a command stopped by the panel, then read by a cell: ``stoppedByUser: true``;
- R7 (guard): a command the model killed, then read: no such field.
"""

from __future__ import annotations

import os
import signal
import time
import unittest

from test_repl import ReplProcess, one, reply_ok

_STOPPED_LINE = "[yusagent: stopped by the user]"
_RUN_MIME = "application/vnd.yusagent.bash-run+json"


class UserStopTest(unittest.TestCase):
    def setUp(self) -> None:
        self.repl = ReplProcess()
        self.addCleanup(self.repl.close)
        self.repl.ready()
        self.sent = 0
        self.pending: list[dict] = []

    def call(self, request: dict) -> dict:
        """Sends ``request`` and returns its ``done``; the events read meanwhile are kept."""
        self.sent += 1
        rid = f"r52-{self.sent}"
        self.repl.send({**request, "id": rid})
        events = self.repl.until_done(rid)
        self.pending.extend(events[:-1])
        return events[-1]

    def execute(self, code: str) -> list[dict]:
        self.sent += 1
        events = self.repl.execute(f"cell-{self.sent}", code)
        self.assertEqual(events[-1]["status"], "ok", events)
        self.pending.extend(events)
        return events

    def rows(self) -> dict[str, dict]:
        done = self.call({"type": "bash_activity", "action": "list"})
        self.assertEqual(done["status"], "ok", done)
        return {row["command"]: row for row in done["activities"]}

    def stop(self, row: dict) -> None:
        done = self.call({"type": "bash_activity", "action": "kill", "activityId": row["id"]})
        self.assertEqual(done["status"], "ok", done)

    def completion(self, within: float) -> dict | None:
        """The next ``bash.completed`` host request within ``within`` seconds, or None."""
        deadline = time.monotonic() + within
        while True:
            for index, event in enumerate(self.pending):
                if event.get("event") == "host_request" and event.get("data", {}).get("type") == "bash.completed":
                    del self.pending[index]
                    return event
            left = deadline - time.monotonic()
            if left <= 0:
                return None
            try:
                self.pending.append(self.repl.read_event(timeout=left))
            except TimeoutError:
                return None

    def runs(self, code: str) -> list[dict]:
        """The ``bash-run`` records of the cell ``code``."""
        events = self.execute(code)
        return [
            event["data"][_RUN_MIME]
            for event in events
            if event.get("event") == "display" and _RUN_MIME in event.get("data", {})
        ]

    def kill_later(self, pid_text: str) -> None:
        """Cleanup: the child of a ``nohup … &`` a failed test leaves behind."""
        pid = int(pid_text.strip().splitlines()[-1])

        def kill() -> None:
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass

        self.addCleanup(kill)

    def test_r1_a_stop_by_the_panel_marks_the_notice_and_the_output(self):
        self.execute("from rlm import bash\nh = bash('sleep 30')\nprint(h.pid)")
        self.stop(self.rows()["sleep 30"])
        request = self.completion(15)
        self.assertIsNotNone(request, "the stopped command's notice")
        self.assertIs(request["data"].get("stoppedByUser"), True, request["data"])
        reply_ok(self.repl, request)
        events = self.execute("print(h.output())")
        printed = "".join(event.get("text", "") for event in events if event.get("event") == "stdout")
        self.assertIn(_STOPPED_LINE, printed)

    def test_r2_an_awaited_command_whose_group_runs_on_is_listed_and_its_stop_notified(self):
        command = "nohup sleep 30 >/dev/null 2>&1 </dev/null & echo $!"
        events = self.execute(f"from rlm import bash\nr = await bash({command!r})\nprint(r.output)")
        printed = "".join(event.get("text", "") for event in events if event.get("event") == "stdout")
        self.kill_later(printed)
        row = self.rows()[command]  # at once: the read at a cell's end must show it
        self.assertEqual(row["status"], "running", row)
        self.assertTrue(row["background"], f"a group that runs on after its result is listed: {row}")
        self.stop(row)
        request = self.completion(15)
        self.assertIsNotNone(request, "an awaited command stopped by the user is notified")
        self.assertIs(request["data"].get("stoppedByUser"), True, request["data"])
        reply_ok(self.repl, request)

    def test_r3_a_kill_by_the_model_is_not_marked(self):
        self.execute("from rlm import bash\nh = bash('sleep 30')\nprint(h.pid)")
        self.execute("h.kill()")
        request = self.completion(15)
        self.assertIsNotNone(request, "the notice of a command the model stopped")
        self.assertNotIn("stoppedByUser", request["data"])
        reply_ok(self.repl, request)

    def test_r4_an_awaited_one_shot_is_never_listed(self):
        self.execute("from rlm import bash\nr = await bash('echo hi')\nprint(r.exit_code)")
        time.sleep(1.5)
        self.assertFalse(self.rows()["echo hi"]["background"])

    def test_r5_an_awaited_command_whose_group_ends_alone_sends_no_notice(self):
        command = "nohup sleep 2 >/dev/null 2>&1 </dev/null & echo $!"
        events = self.execute(f"from rlm import bash\nr = await bash({command!r})\nprint(r.output)")
        self.assertIsNone(one(events, "host_request"))
        self.assertIsNone(self.completion(6), "a group that ended on its own is not notified")
        self.assertEqual(self.rows()[command]["status"], "finished")

    def test_r6_a_result_the_user_stopped_says_so_when_a_cell_reads_it(self):
        self.execute("from rlm import bash\nh = bash('sleep 30')\nprint(h.pid)")
        self.stop(self.rows()["sleep 30"])
        request = self.completion(15)
        self.assertIsNotNone(request, "the stopped command's notice")
        reply_ok(self.repl, request)
        runs = self.runs("print(h.poll())")
        self.assertEqual(len(runs), 1, runs)
        self.assertIs(runs[0].get("stoppedByUser"), True, f"the step must say stopped: {runs[0]}")

    def test_r7_a_result_the_model_killed_says_nothing(self):
        self.execute("from rlm import bash\nh = bash('sleep 30')\nprint(h.pid)")
        self.execute("h.kill()")
        request = self.completion(15)
        self.assertIsNotNone(request, "the notice of a command the model stopped")
        reply_ok(self.repl, request)
        runs = self.runs("print(h.poll())")
        self.assertEqual(len(runs), 1, runs)
        self.assertNotIn("stoppedByUser", runs[0])


if __name__ == "__main__":
    unittest.main()

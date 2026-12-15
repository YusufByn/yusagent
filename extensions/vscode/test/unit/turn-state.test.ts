// yusAgent (ticket 48, PR B) : bloc d'état de l'écran et titres des étapes (`src/ya/turn-state.ts`).

import assert from "node:assert/strict";
import { test } from "node:test";

import type { TurnItem } from "../../src/protocol";
import { clock, spent, stepsLine, stepTitle, turnState, type Turn } from "../../src/ya/turn-state";

type Tool = Extract<TurnItem, { kind: "tool" }>;
const tool = (over: Partial<Tool>): Tool => ({ kind: "tool", id: "t", title: "Python cell", status: "done", input: "", ...over });
const turn = (over: Partial<Turn>): Turn => ({ kind: "turn", id: 1, state: "running", items: [], ...over }) as Turn;

test("stepTitle : verbe et cible par genre de cellule, pendant puis après (Q3)", () => {
  assert.equal(stepTitle(tool({ cell: { kind: "read", files: ["src/parser.py"] } }), false), "Read parser.py");
  assert.equal(stepTitle(tool({ cell: { kind: "shell", files: [], command: "pytest -q" } }), true), "Running pytest -q");
  assert.equal(stepTitle(tool({ cell: { kind: "shell", files: [], command: "ls" } }), false), "Ran ls");
  assert.equal(stepTitle(tool({ cell: { kind: "edit", files: ["a.ts", "b/c.ts"] } }), false), "Changed a.ts, c.ts");
  assert.equal(stepTitle(tool({ cell: { kind: "write", files: ["neuf.txt"] } }), false), "Created neuf.txt");
  assert.equal(stepTitle(tool({ cell: { kind: "view", files: ["shot.png"] } }), false), "Viewed shot.png");
  assert.equal(stepTitle(tool({ cell: { kind: "search", files: [] } }), false), "Searched");
  assert.equal(stepTitle(tool({ cell: { kind: "python", files: [] } }), false), "Ran a Python cell");
  assert.equal(stepTitle(tool({ title: "web_fetch" }), false), "web_fetch", "un autre outil : son nom");
});

test("clock et spent : m:ss, secondes puis minutes", () => {
  assert.equal(clock(14_200), "0:14");
  assert.equal(clock(723_000), "12:03");
  assert.equal(spent(400), "1 second");
  assert.equal(spent(38_200), "38 seconds");
  assert.equal(spent(134_000), "2 min 14 s");
  assert.equal(spent(120_000), "2 min");
});

test("turnState : Working, Paused, Done, Stopped, Failed (Q1, Q7)", () => {
  assert.equal(turnState(undefined, 0, 0), null, "aucun tour : rien");
  const running = turnState(turn({ items: [tool({ status: "running", cell: { kind: "shell", files: [], command: "pytest -q" } })] }), 1_000, 15_500);
  assert.deepEqual(running, { tone: "work", eyebrow: "Working", title: "Running pytest -q", detail: "Step 1 · 0:14", running: true });
  assert.equal(turnState(turn({ items: [{ kind: "thought", text: "", started: 0 }] }), 0, 0)?.title, "Thinking");
  const paused = turnState(turn({ items: [tool({ status: "pending" })] }), 0, 0);
  assert.deepEqual(paused, { tone: "wait", eyebrow: "Paused", title: "Waiting for your OK", detail: "Nothing runs until you answer", running: false });
  const edits = [
    { path: "/w/a.py", shown: "a.py", created: false, lines: [], added: 1, removed: 1 },
    { path: "/w/n.txt", shown: "n.txt", created: true, lines: [], added: 2, removed: 0 },
  ];
  const done = turnState(turn({ state: "done", ms: 38_200, items: [tool({ edits }), tool({})] }), 0, 0);
  assert.deepEqual(done, { tone: "done", eyebrow: "Done", title: "Finished in 38 seconds", detail: "2 steps · 2 files changed", running: false });
  assert.equal(turnState(turn({ state: "done", items: [tool({})] }), 0, 0)?.title, "Finished", "tour rejoué : sans durée");
  assert.equal(turnState(turn({ state: "done", ms: 1_000, items: [tool({})] }), 0, 0)?.detail, "1 step");
  const stopped = turnState(turn({ state: "cancelled", ms: 3_000, items: [tool({})] }), 0, 0);
  assert.deepEqual(stopped, { tone: "idle", eyebrow: "Stopped", title: "Stopped after 3 seconds", detail: "1 step", running: false });
  const failed = turnState(turn({ state: "failed", error: "rate limited\nretry later", items: [] }), 0, 0);
  assert.deepEqual(failed, { tone: "error", eyebrow: "Failed", title: "Ended with an error", detail: "rate limited", running: false });
});

test("stepsLine (PR C2, Q-C2-4) : une cellule qui modifie puis relance compte pour deux étapes", () => {
  const both = tool({
    input: "await edit('a.py', 'x', 'y')\nr = await bash('pytest -q')",
    cell: { kind: "edit", files: ["a.py"] },
    edits: [{ path: "/w/a.py", shown: "a.py", created: false, lines: [], added: 1, removed: 1 }],
    runs: [{ command: "pytest -q", exitCode: 0, output: "", durationMs: 5 }],
  });
  assert.equal(stepsLine(turn({ state: "done", items: [both] })), "2 steps · 1 file changed");
});

test("stepsLine (retour 1 du contrôle de C2) : un fichier sans changement net ne compte pas", () => {
  const same = tool({ cell: { kind: "edit", files: ["calc.py"] }, edits: [{ path: "/w/calc.py", shown: "calc.py", created: false, lines: [], added: 0, removed: 0 }] });
  assert.equal(stepsLine(turn({ state: "done", items: [same] })), "1 step", "réécrit à l'identique");
  const net = tool({ cell: { kind: "edit", files: ["calc.py"] }, edits: [{ path: "/w/calc.py", shown: "calc.py", created: false, lines: [], added: 1, removed: 1 }] });
  assert.equal(stepsLine(turn({ state: "done", items: [net], files: [{ path: "calc.py", added: 0, removed: 0, diff: true }] })), "1 step", "diff du tour vide");
});

test("C3, retour 1 du contrôle : le compteur de Working part du début du tour posé par l'hôte, pas de la première vue d'un numéro de tour", () => {
  const now = 1_000_000;
  // Un tour d'une autre conversation, de même numéro, vu sept minutes plus tôt : le minuteur n'en part pas.
  const running = turnState(turn({ started: now - 6_000, items: [tool({ status: "running", cell: { kind: "shell", files: [], command: "pytest -q" } })] }), now - 427_000, now);
  assert.equal(running?.detail, "Step 1 · 0:06");
});

test("finitions (§23.3) : un tour sans étape ni fichier n'écrit rien sous le titre (pas de « 0 steps »)", () => {
  assert.equal(stepsLine(turn({ state: "done", items: [] })), "", "stepsLine : vide pour 0 étape");
  assert.equal(turnState(turn({ state: "done", ms: 2_000, items: [] }), 0, 0)?.detail, "", "Done sans étape");
  assert.equal(turnState(turn({ state: "cancelled", ms: 2_000, items: [] }), 0, 0)?.detail, "", "Stopped sans étape");
  assert.equal(turnState(turn({ state: "failed", items: [] }), 0, 0)?.detail, "", "Failed sans erreur ni étape");
  assert.equal(turnState(turn({ state: "done", ms: 2_000, items: [tool({})] }), 0, 0)?.detail, "1 step", "une étape : inchangé");
});

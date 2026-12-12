// yusAgent (ticket 48, PR C, C1) : les étapes de la ligne (`src/ya/steps.ts`).

import assert from "node:assert/strict";
import { test } from "node:test";

import type { FileEdit, TurnItem } from "../../src/protocol";
import { detailText, program, readRange, shortTime, stepDetail, stepState, stepTitle, turnSteps } from "../../src/ya/steps";
import type { Turn } from "../../src/ya/turn-state";

type Tool = Extract<TurnItem, { kind: "tool" }>;
const tool = (over: Partial<Tool>): Tool => ({ kind: "tool", id: "t", title: "Python cell", status: "done", input: "", ...over });
const turn = (over: Partial<Turn>): Turn => ({ kind: "turn", id: 1, state: "running", items: [], ...over }) as Turn;
const shell = (command: string, over: Partial<Tool> = {}): Tool => tool({ cell: { kind: "shell", files: [], command }, ...over });
const edit = (over: Partial<FileEdit> = {}): FileEdit => ({ path: "/w/src/parser.py", shown: "src/parser.py", created: false, lines: [], added: 2, removed: 1, ...over });

test("program : le programme d'une commande, sans préfixe ni chemin", () => {
  assert.equal(program("pytest tests/test_parser.py -q"), "pytest");
  assert.equal(program("cd src && FOO=1 pytest -q"), "pytest");
  assert.equal(program("python -m pytest -q"), "pytest");
  assert.equal(program("npx vitest run"), "vitest");
  assert.equal(program("uv run ruff check"), "ruff");
  assert.equal(program("/usr/local/bin/npm install --save-dev vitest"), "npm");
  assert.equal(program("sudo apt-get update"), "apt-get");
});

test("stepState : finie, erreur (levée ou code de sortie), en cours, en attente, refusée, jamais lancée, arrêtée", () => {
  assert.equal(stepState(tool({}), false), "done");
  assert.equal(stepState(tool({ status: "failed" }), false), "error");
  assert.equal(stepState(shell("pytest", { runs: [{ command: "pytest", exitCode: 1, output: "", durationMs: 1 }] }), false), "error", "bash() sorti en erreur dans une cellule réussie");
  assert.equal(stepState(shell("pytest", { runs: [{ command: "pytest", exitCode: 0, output: "", durationMs: 1 }] }), false), "done");
  assert.equal(stepState(tool({ status: "running" }), true), "running");
  assert.equal(stepState(tool({ status: "running" }), false), "stopped");
  assert.equal(stepState(tool({ status: "pending" }), true), "waiting");
  assert.equal(stepState(tool({ status: "pending" }), false), "unrun");
  assert.equal(stepState(tool({ status: "failed", declined: true }), false), "declined");
});

test("stepTitle : passé, présent, impératif en attente ; la commande par son programme (Q3)", () => {
  assert.equal(stepTitle(tool({ cell: { kind: "read", files: ["src/parser.py"] } }), "done"), "Read parser.py");
  assert.equal(stepTitle(shell("pytest tests/test_parser.py -q"), "error"), "Ran pytest");
  assert.equal(stepTitle(shell("pytest -q"), "running"), "Running pytest");
  assert.equal(stepTitle(shell("npm install --save-dev vitest"), "waiting"), "Run npm");
  assert.equal(stepTitle(tool({ cell: { kind: "edit", files: ["src/parser.py"] } }), "done"), "Changed parser.py");
  assert.equal(stepTitle(tool({ cell: { kind: "write", files: ["neuf.txt"] } }), "done"), "Created neuf.txt");
  assert.equal(stepTitle(tool({ cell: { kind: "python", files: [] } }), "done"), "Ran a Python cell");
  assert.equal(stepTitle(tool({ title: "web_fetch" }), "done"), "web_fetch");
});

test("readRange : numéros de la première et de la dernière ligne rendues par un seul read() (Q-C5)", () => {
  const read = (input: string, output: string) => tool({ input, output, cell: { kind: "read", files: ["src/parser.py"] } });
  const numbered = "    30\tdef parse(text):\n    31\t    items = []\n    60\t    return items\n";
  assert.deepEqual(readRange(read('print(read("src/parser.py", 30, 31))', numbered)), [30, 60]);
  assert.deepEqual(readRange(read('read("a.py")', "     1\tx\n   120\ty\n(80 more lines: read(path, offset=121))\n")), [1, 120], "la ligne de suite n'est pas numérotée");
  assert.equal(readRange(read('print(read("vide.py"))', "(vide.py is empty)")), undefined, "fichier vide : pas de plage");
  assert.equal(readRange(read('print(read("a.py", 500))', "(a.py has 120 lines; offset 500 is past the end)")), undefined, "offset au-delà de la fin : pas de plage");
  assert.equal(readRange(read('t = read("a.py")', "")), undefined, "sans sortie : pas de plage");
  assert.equal(readRange(read('print(read("a.py"), read("b.py"))', numbered)), undefined, "deux read() : pas de plage");
});

test("stepDetail et detailText : textes de la maquette, durée seule pour une commande réussie (Q-C2), pas d'Undo pendant le tour (Q-C3)", () => {
  const read = tool({ input: 'print(read("p.py", 30, 31))', output: "    30\ta\n    60\tb\n", cell: { kind: "read", files: ["p.py"] }, ms: 300 });
  assert.equal(detailText(stepDetail(read, "done", true)), "Lines 30 to 60");
  const failed = shell("pytest", { runs: [{ command: "pytest", exitCode: 1, output: "FAILED\n", durationMs: 2100 }] });
  assert.equal(detailText(stepDetail(failed, "error", true)), "Ended with an error · 2 s | Show output");
  const passed = shell("pytest -q", { runs: [{ command: "pytest -q", exitCode: 0, output: "8 passed\n", durationMs: 31_800 }] });
  assert.equal(detailText(stepDetail(passed, "done", false)), "32 s | Show output");
  const changed = tool({ cell: { kind: "edit", files: ["src/parser.py"] }, edits: [edit({ revert: { state: "ready" } })] });
  assert.equal(detailText(stepDetail(changed, "done", true)), "+2 −1 lines | See changes", "pendant le tour : pas d'Undo");
  assert.equal(detailText(stepDetail(changed, "done", false)), "+2 −1 lines | See changes Undo", "tour fini : Undo");
  const blocked = tool({ cell: { kind: "edit", files: ["src/parser.py"] }, edits: [edit({ revert: { state: "blocked", reason: "x" } })] });
  assert.equal(detailText(stepDetail(blocked, "done", false)), "+2 −1 lines", "avant introuvable : ni diff ni Undo");
  const checking = tool({ cell: { kind: "edit", files: ["src/parser.py"] }, edits: [edit({ revert: { state: "checking" } })] });
  assert.equal(detailText(stepDetail(checking, "done", false)), "+2 −1 lines", "avant de la cellule pas encore retrouvé : ni diff ni Undo");
  const undone = tool({ cell: { kind: "edit", files: ["src/parser.py"] }, edits: [edit({ revert: { state: "reverted" } })] });
  assert.equal(detailText(stepDetail(undone, "done", false)), "+2 −1 lines | See changes Undone");
  const created = tool({ cell: { kind: "write", files: ["neuf.txt"] }, edits: [edit({ created: true, added: 42, removed: 0, revert: { state: "ready" } })] });
  assert.equal(detailText(stepDetail(created, "done", true)), "+42 lines | See changes");
  assert.deepEqual(stepDetail(tool({ status: "running", started: 5 }), "running", true), { since: 5 });
  const replayed = tool({ status: "failed", cell: { kind: "python", files: [] } });
  assert.equal(detailText(stepDetail(replayed, "error", false)), "Ended with an error", "au rejeu : pas de durée de cellule (Q-C6)");
});

test("shortTime : dixièmes sous la seconde, secondes, minutes", () => {
  assert.equal(shortTime(300), "0.3 s");
  assert.equal(shortTime(2_100), "2 s");
  assert.equal(shortTime(31_800), "32 s");
  assert.equal(shortTime(64_000), "1 min 4 s");
});

test("turnSteps : cellules et textes jusqu'à la dernière cellule, réflexion hors de la ligne, réponse après (Q-C1)", () => {
  const items: TurnItem[] = [
    { kind: "thought", text: "je regarde", started: 0, ms: 1 },
    tool({ id: "a", cell: { kind: "read", files: ["p.py"] } }),
    { kind: "text", text: "Le test échoue." },
    shell("pytest", { id: "b", status: "running" }),
    { kind: "text", text: "réponse" },
  ];
  const { steps, answer } = turnSteps(turn({ items }));
  assert.deepEqual(
    steps.map((step) => (step.kind === "tool" ? `${step.state} ${step.title}` : `texte ${step.at}`)),
    ["done Read p.py", "texte 2", "running Running pytest"],
  );
  assert.equal(answer, 4, "la réponse commence après la dernière cellule");
  assert.deepEqual(turnSteps(turn({ items: [{ kind: "text", text: "salut" }] })), { steps: [], answer: 0 }, "sans cellule : pas de ligne");
});

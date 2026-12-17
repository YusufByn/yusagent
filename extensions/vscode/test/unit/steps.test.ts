// yusAgent (ticket 48, PR C, C1) : les étapes de la ligne (`src/ya/steps.ts`).

import assert from "node:assert/strict";
import { test } from "node:test";

import type { BashRun, FileEdit, TurnItem } from "../../src/protocol";
import { cellParts, cellPrint, codeTitle, diffBlocks, stepOutput, detailsText, turnSummary, turnTally, detailText, foldDots, foldText, linesText, program, readRange, replyEnd, replyShape, shortTime, stepDetail, stepLinks, stepState, stepTitle, turnSteps, type ToolStep } from "../../src/ya/steps";
import { cellOfRuns } from "../../src/ya/cells";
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

test("program : contrôle de Yusuf du 13/12, point 5 : dernier segment hors mise en place, premier programme d'un pipe, interpréteur suivi d'un fichier", () => {
  assert.equal(program("sleep 8; python3 test_calc.py"), "test_calc.py", "la cellule de Yusuf : sleep sauté, le fichier lancé par python3");
  assert.equal(program("cd x && pytest -q; echo done"), "pytest", "cd et echo sautés");
  assert.equal(program("pytest | tail -5"), "pytest", "pipe : le premier programme");
  assert.equal(program("make build\nmake test"), "make", "retour à la ligne : le dernier segment");
  assert.equal(program("npm ci && npm test"), "npm");
  assert.equal(program("sleep 3"), "sleep", "rien que de la mise en place : le premier segment");
  assert.equal(program("export A=1; source env.sh"), "export", "rien que de la mise en place : le premier segment");
  assert.equal(program("bash scripts/run.sh"), "run.sh", "interpréteur suivi d'un fichier : le fichier, sans chemin");
  assert.equal(program("node dist/server.js --port 3000"), "server.js");
  assert.equal(program("ruby tools/gen.rb"), "gen.rb");
  assert.equal(program("sh ./build.sh"), "build.sh");
  assert.equal(program("deno run main.ts"), "main.ts");
  assert.equal(program("bun scripts/seed.ts"), "seed.ts");
  assert.equal(program("python3 -c 'print(1)'"), "python3", "première option : l'interpréteur");
  assert.equal(program("node -e 'console.log(1)'"), "node", "première option : l'interpréteur");
  assert.equal(program("python -m pytest -q"), "pytest", "python -m reste le module");
});

test("stepTitle : contrôle de Yusuf du 13/12, point 5 : cat calc.py puis sleep 8; python3 test_calc.py donne « Ran test_calc.py »", () => {
  const runs = [
    { command: "cat calc.py", exitCode: 0, output: "def add(a, b): ...\n", durationMs: 10 },
    { command: "sleep 8; python3 test_calc.py", exitCode: 0, output: "ok\n", durationMs: 8100 },
  ];
  assert.equal(stepTitle(tool({ cell: cellOfRuns({ kind: "python", files: [] }, runs), runs }), "done"), "Ran test_calc.py");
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

test("stepDetail, detailText et stepLinks : variante A (13/12) : détail court en minuscules, liens courts à droite, pas d'Undo pendant le tour (Q-C3)", () => {
  const read = tool({ input: 'print(read("p.py", 30, 31))', output: "    30\ta\n    60\tb\n", cell: { kind: "read", files: ["p.py"] }, ms: 300 });
  assert.equal(detailText(stepDetail(read, "done", true)), "lines 30 to 60");
  assert.deepEqual(stepLinks(stepDetail(read, "done", true)), []);
  const failed = shell("pytest", { runs: [{ command: "pytest", exitCode: 1, output: "FAILED\n", durationMs: 2100 }] });
  assert.equal(detailText(stepDetail(failed, "error", true)), "error · 2 s");
  assert.deepEqual(stepLinks(stepDetail(failed, "error", true)), ["Output"]);
  assert.deepEqual(stepLinks(stepDetail(failed, "error", true), true), ["Hide"], "sortie ouverte : « Hide »");
  const passed = shell("pytest -q", { runs: [{ command: "pytest -q", exitCode: 0, output: "8 passed\n", durationMs: 31_800 }] });
  assert.equal(detailText(stepDetail(passed, "done", false)), "32 s", "commande réussie : sa durée seule (Q-C2)");
  assert.deepEqual(stepLinks(stepDetail(passed, "done", false)), ["Output"]);
  const changed = tool({ cell: { kind: "edit", files: ["src/parser.py"] }, edits: [edit({ revert: { state: "ready" } })] });
  assert.equal(detailText(stepDetail(changed, "done", true)), "+2 −1");
  assert.deepEqual(stepLinks(stepDetail(changed, "done", true)), ["See"], "pendant le tour : pas d'Undo");
  assert.deepEqual(stepLinks(stepDetail(changed, "done", false)), ["See"], "tour fini : See seul ; l'Undo est sur la rangée du fichier (retour 2 du contrôle de C2)");
  const blocked = tool({ cell: { kind: "edit", files: ["src/parser.py"] }, edits: [edit({ revert: { state: "blocked", reason: "x" } })] });
  assert.deepEqual(stepLinks(stepDetail(blocked, "done", false)), [], "avant introuvable : ni See ni Undo");
  const checking = tool({ cell: { kind: "edit", files: ["src/parser.py"] }, edits: [edit({ revert: { state: "checking" } })] });
  assert.deepEqual(stepLinks(stepDetail(checking, "done", false)), [], "avant de la cellule pas encore retrouvé : ni See ni Undo");
  const created = tool({ cell: { kind: "write", files: ["neuf.txt"] }, edits: [edit({ created: true, added: 42, removed: 0, revert: { state: "ready" } })] });
  assert.equal(detailText(stepDetail(created, "done", true)), "+42");
  assert.deepEqual(stepDetail(tool({ status: "running", started: 5 }), "running", true), { since: 5 });
  const replayed = tool({ status: "failed", cell: { kind: "python", files: [] } });
  assert.equal(detailText(stepDetail(replayed, "error", false)), "error", "au rejeu : pas de durée de cellule (Q-C6)");
  assert.equal(detailText({}, "waiting"), "waiting for you");
  assert.equal(detailText({}, "declined"), "declined");
  assert.equal(detailText({}, "unrun"), "not run");
  assert.equal(detailText({}, "stopped"), "stopped");
});

test("shortTime : « <1 s » sous la seconde (retour 4 du contrôle de C2), secondes, minutes", () => {
  assert.equal(shortTime(300), "<1 s");
  assert.equal(shortTime(0), "<1 s");
  assert.equal(shortTime(999), "<1 s");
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

test("C2 (Q-C2-4) : une cellule edit() puis bash() donne deux étapes, dans l'ordre du code ; erreur de la relance ou exception sur l'étape de la commande", () => {
  const runs = (exitCode: number) => [{ command: "pytest -q", exitCode, output: "8 passed\n", durationMs: 2000 }];
  const code = "await edit('src/parser.py', 'a', 'b')\nr = await bash('pytest -q')";
  const both = (over: Partial<Tool> = {}) => tool({ id: "c", input: code, cell: { kind: "edit", files: ["src/parser.py"] }, edits: [edit({ revert: { state: "ready" } })], runs: runs(0), ...over });
  const line = (items: TurnItem[]) => turnSteps(turn({ state: "done", items })).steps.filter((step): step is ToolStep => step.kind === "tool");
  const steps = line([both()]);
  assert.deepEqual(steps.map((step) => `${step.state} ${step.title}`), ["done Changed parser.py", "done Ran pytest"]);
  assert.deepEqual(steps.map((step) => step.part), ["edit", "run"], "deux parts de la même cellule");
  assert.equal(detailText(steps[0].detail), "+2 −1");
  assert.deepEqual(stepLinks(steps[0].detail), ["See"]);
  assert.equal(detailText(steps[1].detail), "2 s");
  assert.deepEqual(stepLinks(steps[1].detail), ["Output"]);
  const reversed = line([both({ input: "r = await bash('pytest -q')\nawait edit('src/parser.py', 'a', 'b')" })]);
  assert.deepEqual(reversed.map((step) => step.title), ["Ran pytest", "Changed parser.py"], "ordre du code");
  assert.deepEqual(line([both({ runs: runs(1) })]).map((step) => step.state), ["done", "error"], "relance en erreur : l'étape de la commande");
  assert.deepEqual(line([both({ status: "failed" })]).map((step) => step.state), ["done", "error"], "exception de la cellule : la dernière étape");
  const running = turnSteps(turn({ items: [both({ status: "running" })] })).steps;
  assert.equal(running.length, 1, "en cours : pas encore découpée");
});

test("foldDots : un point par étape de cellule, le dernier à part ; au-delà de 12, les 11 premiers, « … », le dernier (Q-C2-2)", () => {
  const items: TurnItem[] = [
    tool({ id: "a", cell: { kind: "read", files: ["p.py"] } }),
    { kind: "text", text: "texte" },
    shell("pytest", { id: "b", runs: [{ command: "pytest", exitCode: 1, output: "", durationMs: 1 }] }),
    tool({ id: "d", status: "failed", declined: true, cell: { kind: "shell", files: [], command: "rm x" } }),
    tool({ id: "e", cell: { kind: "read", files: ["q.py"] } }),
  ];
  assert.deepEqual(foldDots(turnSteps(turn({ state: "done", items })).steps), ["done", "error", "hollow", "last"]);
  const many = Array.from({ length: 14 }, (_, at) => tool({ id: `t${at}`, cell: { kind: "read", files: ["p.py"] } }));
  const dots = foldDots(turnSteps(turn({ state: "done", items: many })).steps);
  assert.equal(dots.length, 13);
  assert.deepEqual(dots.slice(10), ["done", "more", "last"]);
});

test("retour 2 (contrôle de C2) : une commande tuée par Stop est « stopped », neutre ; une vraie erreur reste « error »", () => {
  const killed = [{ command: "sleep 30", exitCode: -15, output: "", durationMs: 4000 }];
  assert.equal(stepState(tool({ status: "failed", stopped: true, runs: killed }), false), "stopped");
  assert.equal(stepState(tool({ status: "done", stopped: true, runs: killed }), false), "stopped");
  assert.equal(stepState(tool({ status: "failed", runs: killed }), false), "error", "sans arrêt : une vraie erreur");
  assert.equal(detailText(stepDetail(tool({ status: "failed", stopped: true }), "stopped", false), "stopped"), "stopped");
  const both = tool({ input: "await edit('a.py', 'x', 'y')\nawait bash('sleep 30')", status: "failed", stopped: true, cell: { kind: "edit", files: ["a.py"] }, edits: [edit()], runs: killed });
  assert.deepEqual(cellParts(both)?.map((part) => stepState(part.tool, false)), ["done", "stopped"], "la modification reste finie, la commande arrêtée");
});

test("ticket 53 : un bash() lu que l'utilisateur a arrêté (croix de « Running servers ») est « stopped », pas « error »", () => {
  // Le champ vient du pont (`_yus/bashRuns`, `stoppedByUser`) ; l'objet est typé par `as` tant que `BashRun` ne l'a pas.
  const stopped = { command: "python3 -m http.server 8765", exitCode: -15, output: "\n[yusagent: stopped by the user]\n", durationMs: 139_180, stoppedByUser: true } as BashRun;
  const read = shell("python3 -m http.server 8765", { runs: [stopped] });
  assert.equal(stepState(read, false), "stopped");
  assert.equal(detailText(stepDetail(read, "stopped", false), "stopped"), "stopped", "« stopped », sans « error · 2 min 19 s »");
  const signal = { command: "sleep 30", exitCode: -15, output: "", durationMs: 4000 };
  assert.equal(stepState(shell("sleep 30", { runs: [signal] }), false), "error", "garde : le même code sans le champ reste une erreur");
  const failed = { command: "pytest", exitCode: 1, output: "", durationMs: 1 };
  assert.equal(stepState(shell("pytest", { runs: [stopped, failed] }), false), "error", "garde : un autre bash() en échec garde « error »");
});

test("retour 3 (contrôle de C2) : jamais un côté à zéro : « +2 », « −3 », « +2 −1 »", () => {
  assert.equal(linesText({ added: 2, removed: 0 }), "+2");
  assert.equal(linesText({ added: 0, removed: 3 }), "−3");
  assert.equal(linesText({ added: 2, removed: 1 }), "+2 −1");
  assert.equal(linesText({ added: 42, removed: 0, created: true }), "+42");
  assert.equal(detailText({ lines: { added: 2, removed: 0, created: false } }), "+2");
  assert.equal(detailText({ lines: { added: 0, removed: 3, created: false }, ms: 2000 }), "−3 · 2 s");
});

test("retour 4 (contrôle de C2) : « See 1 step », « Hide 1 step » ; « See the 4 steps », « Hide the 4 steps »", () => {
  assert.equal(foldText(1, false), "See 1 step");
  assert.equal(foldText(1, true), "Hide 1 step");
  assert.equal(foldText(4, false), "See the 4 steps");
  assert.equal(foldText(4, true), "Hide the 4 steps");
});

test("retour 3 (contrôle de C2) : une modification à l'identique : « no change », sans See ni Undo", () => {
  const same = tool({ cell: { kind: "edit", files: ["calc.py"] }, edits: [edit({ shown: "calc.py", added: 0, removed: 0, revert: { state: "ready" } })] });
  assert.equal(stepTitle(same, "done"), "Changed calc.py");
  assert.equal(detailText(stepDetail(same, "done", false)), "no change");
  assert.deepEqual(stepLinks(stepDetail(same, "done", false)), []);
  const created = tool({ cell: { kind: "write", files: ["vide.txt"] }, edits: [edit({ shown: "vide.txt", created: true, added: 0, removed: 0, revert: { state: "ready" } })] });
  assert.notEqual(detailText(stepDetail(created, "done", false)), "no change", "un fichier créé vide est un changement");
});

test("C3, point 1 (Q-C3-0b) : une lecture reconnue sans fichier connu : « Read a file »", () => {
  const read = tool({ input: "print(read(chemin()))", cell: { kind: "read", files: [] } });
  assert.equal(stepTitle(read, "done"), "Read a file");
  assert.equal(stepTitle(read, "running"), "Reading a file");
});

test("C3 codeTitle : le code de l'étape en Details : « $ commande », « edit chemin », première ligne utile", () => {
  assert.equal(codeTitle(shell("pytest -q")), "$ pytest -q");
  assert.equal(codeTitle(tool({ cell: { kind: "edit", files: ["src/parser.py"] }, edits: [edit()] })), "edit src/parser.py");
  assert.equal(codeTitle(tool({ cell: { kind: "edit", files: ["src/a.py", "neuf.txt"] } })), "edit src/a.py, neuf.txt");
  assert.equal(codeTitle(tool({ input: 'print(read("src/parser.py", 30, 31))', cell: { kind: "read", files: ["src/parser.py"] } })), 'print(read("src/parser.py", 30, 31))');
  assert.equal(codeTitle(tool({ input: "import os\n\n# résumé\nfrom x import y\n  print(summary)\nprint(2)" })), "print(summary)", "sans import ni commentaire");
  assert.equal(codeTitle(tool({ input: "import os" })), "import os", "rien d'autre : la première ligne");
  const both = tool({
    input: "r = await bash('echo lu')\nawait bash('false')\nawait edit('src/a.py', 'x', 'y')",
    cell: { kind: "edit", files: ["src/a.py"] },
    edits: [edit({ shown: "src/a.py" })],
    runs: [
      { command: "echo lu", exitCode: 0, output: "lu\n", durationMs: 6 },
      { command: "false", exitCode: 1, output: "", durationMs: 3 },
    ],
  });
  assert.deepEqual(cellParts(both)?.map((part) => codeTitle(part.tool)), ["$ false", "edit src/a.py"], "cellule découpée : la commande en erreur, puis la modification");
});

test("C3 detailsText : « exit 1 » pour une commande en erreur, sinon comme en Simple", () => {
  const failed = shell("pytest", { runs: [{ command: "pytest", exitCode: 1, output: "FAILED\n", durationMs: 2100 }] });
  const detail = stepDetail(failed, "error", false);
  assert.equal(detail.exit, 1);
  assert.equal(detailsText(detail, "error"), "exit 1 · 2 s");
  assert.equal(detailText(detail, "error"), "error · 2 s", "Simple inchangé");
  const python = tool({ status: "failed", ms: 2100 });
  assert.equal(detailsText(stepDetail(python, "error", false), "error"), "error · 2 s", "exception Python : « error »");
  assert.equal(detailsText({ ms: 300 }, "done"), "<1 s");
  assert.equal(detailsText({}, "declined"), "declined");
});

test("C3 turnSummary (Q-C3-1) : cellules, éditions, durée ; rien de la session ; rien pendant le tour", () => {
  const items: TurnItem[] = [
    tool({ id: "a", cell: { kind: "read", files: ["p.py"] } }),
    shell("pytest", { id: "b" }),
    tool({ id: "c", cell: { kind: "edit", files: ["src/parser.py"] }, edits: [edit()] }),
    tool({ id: "d", cell: { kind: "edit", files: ["calc.py"] }, edits: [edit({ shown: "calc.py", added: 0, removed: 0 })] }),
  ];
  assert.equal(turnSummary(turn({ state: "done", items, ms: 38_200 })), "4 cells · 1 edit · 38 s", "l'édition à l'identique ne compte pas");
  assert.equal(turnSummary(turn({ state: "done", items: items.slice(0, 1) })), "1 cell", "durée inconnue (rejeu) : omise");
  assert.equal(turnSummary(turn({ state: "done", items: items.slice(0, 3), ms: 400 })), "3 cells · 1 edit · <1 s");
  assert.equal(turnSummary(turn({ state: "running", items, ms: 1000 })), "", "pendant le tour : pas de bilan");
  assert.equal(turnSummary(turn({ state: "done", items: [{ kind: "text", text: "x" }] })), "", "sans cellule : pas de bilan");
});

test("C3 turnSteps en Details (Q-C3-2) : la réflexion est une étape-texte ; en Simple, elle n'y est pas", () => {
  const items: TurnItem[] = [{ kind: "thought", text: "je regarde", started: 0, ms: 6000 }, tool({ id: "a", cell: { kind: "read", files: ["p.py"] } })];
  assert.deepEqual(turnSteps(turn({ state: "done", items })).steps.map((step) => step.kind), ["tool"]);
  assert.deepEqual(turnSteps(turn({ state: "done", items }), { thoughts: true }).steps.map((step) => `${step.kind} ${step.at}`), ["item 0", "tool 1"]);
});

test("C3, retour 3 du contrôle : Output d'une étape de commande, la sortie de sa commande seule ; ce que la cellule imprime va sous le code", () => {
  const trace = "Traceback (most recent call last):\n  File \"t.py\", line 1\nZeroDivisionError: division by zero\n";
  const failing = shell("python t.py", { status: "failed", input: "r = await bash('python t.py')\nprint(r.output)\nprint(r.exit_code)", runs: [{ command: "python t.py", exitCode: 1, output: trace, durationMs: 40 }], output: `${trace}1\n` });
  assert.equal(stepOutput(failing), trace.trimEnd(), "la sortie de la commande, une fois, sans « 1 »");
  assert.equal(cellPrint(failing), `${trace}1`, "ce que la cellule imprime, pour le bloc Code");
  // Deux commandes : chacune précédée de sa ligne « $ … », pour les distinguer.
  const two = shell("make", { runs: [{ command: "make", exitCode: 0, output: "ok\n", durationMs: 1 }, { command: "make test", exitCode: 0, output: "4 passed\n", durationMs: 1 }], output: "fini\n" });
  assert.equal(stepOutput(two), "$ make\nok\n\n$ make test\n4 passed");
  assert.equal(cellPrint(two), "fini");
  // Une commande sans sortie : pas d'Output, même si la cellule imprime.
  const quiet = shell("true", { runs: [{ command: "true", exitCode: 0, output: "", durationMs: 1 }], output: "0\n" });
  assert.equal(stepOutput(quiet), "");
  assert.equal(stepDetail(quiet, "done", false).output, undefined, "pas de lien Output");
  // Une cellule sans commande : Output garde ce qu'elle imprime ; rien sous le code.
  const python = tool({ cell: { kind: "python", files: [] }, input: "print(2)", output: "2\n" });
  assert.equal(stepOutput(python), "2");
  assert.equal(cellPrint(python), "");
  // La partie commande d'une cellule qui modifie puis lance (Q-C2-4) suit la même règle.
  const both = tool({ input: "await edit('a.py', 'x', 'y')\nr = await bash('pytest -q')\nprint(r.exit_code)", edits: [edit()], runs: [{ command: "pytest -q", exitCode: 0, output: "1 passed\n", durationMs: 1 }], output: "0\n" });
  const run = cellParts(both)!.find((part) => part.part === "run")!.tool;
  assert.equal(stepOutput(run), "1 passed");
  assert.equal(cellPrint(run), "0");
});

test("C3, retour 2 du contrôle de C3 : Output d'une étape d'édition, sans le retour d'edit() (le diff suffit), jamais un repr", () => {
  const editTool = (output: string) =>
    tool({ cell: { kind: "edit", files: ["mul.py"] }, input: "await edit('mul.py', '    return a + b', '    return a * b')", edits: [edit({ path: "/w/mul.py", shown: "mul.py" })], output });
  // La valeur d'edit() affichée par le REPL (repr), puis imprimée par print() : rien d'autre, pas d'Output.
  const shown = "'Edited /w/mul.py\\n     1\\tdef mul(a, b):\\n     2\\t    return a * b\\n     3\\t'\n";
  assert.equal(stepOutput(editTool(shown)), "", "repr du retour d'edit() : pas d'Output");
  assert.equal(stepDetail(editTool(shown), "done", false).output, undefined, "pas de lien Output");
  const printed = "Edited /w/mul.py\n     1\tdef mul(a, b):\n     2\t    return a * b\n     3\t\n";
  assert.equal(stepOutput(editTool(printed)), "", "retour d'edit() imprimé : pas d'Output");
  // Autre chose imprimé : Output le garde, sans le retour d'edit(), en texte normal.
  assert.equal(stepOutput(editTool(`${printed}fini\n`)), "fini");
  assert.equal(stepDetail(editTool(`${printed}fini\n`), "done", false).output, true, "lien Output");
  // Une valeur affichée en repr par le REPL : du texte normal, jamais \\n ni \\t.
  const repr = tool({ cell: { kind: "python", files: [] }, input: "s", output: "'un\\ndeux\\ttrois \\'cité\\' \\\\ fin'\n" });
  assert.equal(stepOutput(repr), "un\ndeux\ttrois 'cité' \\ fin");
});

test("C3, retour 3 du contrôle de C3 : diff en ligne d'une étape à plusieurs fichiers, un bloc par fichier avec son en-tête (nom, +a −b), sans « … »", () => {
  const two = tool({
    cell: { kind: "edit", files: ["a.txt", "neuf.txt"] },
    edits: [
      edit({ path: "/w/a.txt", shown: "a.txt", added: 1, removed: 1, lines: [["-", "deux"], ["+", "DEUX"]] }),
      edit({ path: "/w/neuf.txt", shown: "neuf.txt", created: true, added: 1, removed: 0, lines: [["+", "nouveau"]] }),
    ],
  });
  assert.deepEqual(diffBlocks(two), [
    { file: { shown: "a.txt", lines: { added: 1, removed: 1, created: false } }, lines: [["-", "deux"], ["+", "DEUX"]] },
    { file: { shown: "neuf.txt", lines: { added: 1, removed: 0, created: true } }, lines: [["+", "nouveau"]] },
  ]);
  // Un seul fichier : pas d'en-tête (le titre de l'étape le nomme).
  const one = tool({ cell: { kind: "edit", files: ["a.txt"] }, edits: [edit({ shown: "a.txt", lines: [["+", "x"]] })] });
  assert.deepEqual(diffBlocks(one), [{ lines: [["+", "x"]] }]);
});

test("PR D turnTally (Q-D1, Q-D2) : jetons du tour après le bilan, infobulle « sent over N requests » ; rien sans bilan ni requête, ni pour une réponse arrêtée", () => {
  const items: TurnItem[] = [tool({ id: "a", cell: { kind: "read", files: ["p.py"] } }), shell("pytest", { id: "b" })];
  const request = (input: number, cacheRead: number, cacheWrite: number, output: number, stopReason = "toolUse") => ({ input, output, cacheRead, cacheWrite, cache: true, window: 200_000, stopReason });
  const requests = [request(1000, 0, 3000, 50), request(200, 3800, 100, 20, "stop")];
  assert.deepEqual(turnTally(turn({ state: "done", items, requests })), {
    text: "8.1k↑ 70↓ · cache 46%",
    tip: "8,100 tokens sent over 2 requests, 70 received; 46% read from the cache",
  });
  assert.equal(turnSummary(turn({ state: "done", items, requests, ms: 38_200 })), "2 cells · 38 s", "le bilan lui-même ne change pas");
  assert.equal(turnTally(turn({ state: "done", items })), undefined, "aucune requête reçue : rien");
  assert.equal(turnTally(turn({ state: "running", items, requests })), undefined, "pendant le tour : rien");
  assert.equal(turnTally(turn({ state: "done", items: [{ kind: "text", text: "x" }], requests })), undefined, "sans cellule, pas de bilan");
  assert.equal(turnTally(turn({ state: "cancelled", items, requests: [requests[0], request(10, 0, 0, 1, "aborted")] })), undefined, "réponse arrêtée : rien");
  // Après un Stop, le pont n'envoie plus de trame (contrat d'annulation) : la réponse arrêtée peut manquer.
  assert.equal(turnTally(turn({ state: "cancelled", items, requests: [requests[0]] })), undefined, "tour arrêté, sa dernière réponse sans trame : rien");
  assert.equal(turnTally(turn({ state: "failed", items, requests })), undefined, "tour en échec : rien");
});

// yusAgent (ticket 55, réponses 4 et 5) : la réponse de l'agent à la fin d'un tour (`replyShape`).
test("ticket 55 : tour fini sans texte ni fichier : pas d'en-tête si une autre ligne du tour se voit, sinon « No reply. »", () => {
  const cell = tool({ id: "c" });
  const compaction = { kind: "compaction", state: "done" } as unknown as TurnItem;
  const nothing = { files: false, others: false };
  const visible = { files: false, others: true };
  assert.deepEqual(replyShape(turn({ state: "done", items: [cell] }), visible), { head: false }, "une étape visible");
  assert.deepEqual(replyShape(turn({ state: "done", items: [compaction] }), visible), { head: false }, "une compaction (/compact)");
  assert.deepEqual(replyShape(turn({ state: "done", items: [{ kind: "text", text: "je lis" }, cell] }), visible), { head: false }, "le texte avant la dernière cellule est une étape, pas la réponse");
  assert.deepEqual(replyShape(turn({ state: "done", items: [cell, { kind: "text", text: "" }] }), visible), { head: false }, "un texte vide n'est pas une réponse");
  assert.deepEqual(replyShape(turn({ state: "done", items: [] }), nothing), { head: true, end: "empty" }, "rien d'autre : l'en-tête et « No reply. »");
  assert.deepEqual(replyShape(turn({ state: "done", items: [{ kind: "thought", text: "", started: 0, ms: 5 }] }), nothing), { head: true, end: "empty" }, "une réflexion que la vue ne montre pas");
  assert.deepEqual(replyShape(turn({ state: "done", items: [cell] }), { files: true, others: true }), { head: true }, "des rangées de fichier : l'en-tête au-dessus");
});

test("ticket 55 : tour avec texte de réponse, ou en cours : l'en-tête comme avant", () => {
  const nothing = { files: false, others: false };
  assert.deepEqual(replyShape(turn({ state: "done", items: [tool({ id: "c" }), { kind: "text", text: "fait" }] }), { files: false, others: true }), { head: true });
  assert.deepEqual(replyShape(turn({ state: "running", items: [] }), nothing), { head: true }, "en cours : le logo travaille sous le nom");
  assert.deepEqual(replyShape(turn({ state: "running", items: [tool({ id: "c", status: "running" })] }), { files: false, others: true }), { head: true });
  assert.deepEqual(replyShape(turn({ state: "cancelled", items: [{ kind: "text", text: "je commence" }] }), nothing), { head: true }, "arrêté avec un texte : « Stopped » reste après le bloc");
  assert.deepEqual(replyShape(turn({ state: "failed", error: "boom", items: [{ kind: "text", text: "je commence" }] }), nothing), { head: true }, "en échec avec un texte : l'erreur reste après le bloc");
});

test("ticket 55 : tour arrêté ou en échec sans texte : « Stopped » ou l'erreur sous le nom ; l'échec d'authentification ne change pas", () => {
  const visible = { files: false, others: true };
  assert.deepEqual(replyShape(turn({ state: "cancelled", items: [tool({ id: "c" })] }), visible), { head: true, end: "stopped" });
  assert.deepEqual(replyShape(turn({ state: "cancelled", items: [] }), { files: false, others: false }), { head: true, end: "stopped" });
  assert.deepEqual(replyShape(turn({ state: "failed", error: "boom", items: [tool({ id: "c" })] }), visible), { head: true, end: "error" });
  assert.deepEqual(replyShape(turn({ state: "failed", error: "Not logged in", auth: { provider: "anthropic" }, items: [] }), { files: false, others: false }), { head: true }, "ya-auth : son bloc, après, comme avant");
  assert.deepEqual(replyShape(turn({ state: "failed", items: [tool({ id: "c" })] }), visible), { head: false }, "en échec sans erreur à dire : comme un tour fini");
});

test("ticket 55 : la fin qui passe sous le nom n'est pas répétée après le bloc", () => {
  assert.equal(replyEnd(turn({ state: "cancelled", items: [tool({ id: "c" })] })), "stopped");
  assert.equal(replyEnd(turn({ state: "cancelled", items: [tool({ id: "c" }), { kind: "text", text: "fait" }] })), undefined, "avec un texte : après le bloc");
  assert.equal(replyEnd(turn({ state: "failed", error: "boom", items: [] })), "error");
  assert.equal(replyEnd(turn({ state: "failed", error: "Not logged in", auth: { provider: null }, items: [] })), undefined, "ya-auth : son bloc");
  assert.equal(replyEnd(turn({ state: "done", items: [] })), undefined);
});

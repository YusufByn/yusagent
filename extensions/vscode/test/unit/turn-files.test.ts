// yusAgent (ticket 48, PR C2) : les fichiers d'un tour fini, en rangées (`src/ya/turn-files.ts`).

import assert from "node:assert/strict";
import { test } from "node:test";

import type { FileEdit, TurnItem } from "../../src/protocol";
import { fileCounts, fileRows, turnFilePaths } from "../../src/ya/turn-files";
import type { Turn } from "../../src/ya/turn-state";

type Tool = Extract<TurnItem, { kind: "tool" }>;
const tool = (over: Partial<Tool>): Tool => ({ kind: "tool", id: "t", title: "Python cell", status: "done", input: "", ...over });
const turn = (over: Partial<Turn>): Turn => ({ kind: "turn", id: 1, state: "done", items: [], ...over }) as Turn;
const edit = (shown: string, over: Partial<FileEdit> = {}): FileEdit => ({ path: `/w/${shown}`, shown, created: false, lines: [], added: 1, removed: 0, ...over });

test("turnFilePaths : les fichiers modifiés par le tour, dans l'ordre, créés si leur première modification les crée ; refusées et hors du dossier exclues", () => {
  const items: TurnItem[] = [
    tool({ id: "a", edits: [edit("src/parser.py"), edit("neuf.txt", { created: true })] }),
    tool({ id: "b", edits: [edit("src/parser.py"), edit("neuf.txt")] }),
    tool({ id: "c", status: "failed", declined: true, edits: [edit("refus.txt")] }),
    tool({ id: "d", edits: [edit("../dehors.txt"), edit("/tmp/abs.txt"), edit("~/notes.txt")] }),
  ];
  assert.deepEqual(turnFilePaths(turn({ items })), [
    { path: "src/parser.py", created: false },
    { path: "neuf.txt", created: true },
  ]);
});

test("fileCounts : vrai diff entre l'avant du message et la fin du tour (Q-C2-3)", () => {
  assert.deepEqual(fileCounts("a\nb\n", "a\nB\nc\n"), { added: 2, removed: 1 });
  assert.deepEqual(fileCounts(null, "un\ndeux\n"), { added: 2, removed: 0 }, "fichier créé : toutes ses lignes ajoutées");
  assert.deepEqual(fileCounts("x\n", "x\n"), { added: 0, removed: 0 });
  assert.deepEqual(fileCounts("v = 1\n", "v = 3\n"), { added: 1, removed: 1 }, "une ligne modifiée deux fois dans le tour compte une fois");
});

test("fileRows : chemins du tour, chiffres et Undo de l'hôte (turn.files) ; sans données de l'hôte, ni chiffres ni Undo", () => {
  const items: TurnItem[] = [tool({ edits: [edit("src/parser.py"), edit("neuf.txt", { created: true })] })];
  assert.deepEqual(fileRows(turn({ items })), [
    { path: "src/parser.py", created: false },
    { path: "neuf.txt", created: true },
  ]);
  const files = [{ path: "src/parser.py", added: 2, removed: 1, undo: "ready" as const, diff: true }];
  assert.deepEqual(fileRows(turn({ items, files })), [
    { path: "src/parser.py", created: false, added: 2, removed: 1, undo: "ready", diff: true },
    { path: "neuf.txt", created: true },
  ]);
});

test("retour 1 (contrôle de C2) : un fichier sans changement net n'a pas de rangée : modification à l'identique, ou diff du tour vide", () => {
  const same = tool({ id: "a", edits: [edit("src/calc.py", { added: 0, removed: 0 })] });
  assert.deepEqual(turnFilePaths(turn({ items: [same] })), [], "réécrit à l'identique");
  const items: TurnItem[] = [tool({ edits: [edit("src/calc.py", { added: 1, removed: 1 }), edit("src/b.py")] })];
  const files = [
    { path: "src/calc.py", added: 0, removed: 0, created: false, diff: true },
    { path: "src/b.py", added: 1, removed: 0, created: false, diff: true },
  ];
  assert.deepEqual(fileRows(turn({ items, files })).map((row) => row.path), ["src/b.py"], "diff du tour vide : pas de rangée");
  assert.deepEqual(fileRows(turn({ items: [tool({ edits: [edit("vide.txt", { created: true, added: 0 })] })] })).map((row) => row.path), ["vide.txt"], "un fichier créé vide reste un changement");
});

// Ticket 43 (PR 4, défaut 5) : la ligne « chat: turn N cell: … » du journal ne porte pas le texte d'une
// commande (Q-4-7), comme les lignes « kernel: » du panneau (id et état seulement).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cellText } from "../../src/chat";

test("la ligne de cellule du journal ne contient pas le texte de la commande", () => {
  const command = "python3 -m http.server 8765 --token ya43-command-text";
  const line = cellText({ kind: "shell", files: [], command });
  assert.ok(!line.includes("ya43-command-text"), line);
  assert.ok(!line.includes("http.server"), line);
  assert.equal(line, "shell");
});

test("la ligne de cellule garde le genre, les fichiers et les lignes changées", () => {
  const line = cellText({
    kind: "edit",
    files: ["src/a.ts"],
    diff: { added: 2, removed: 1 },
  } as Parameters<typeof cellText>[0]);
  assert.equal(line, "edit src/a.ts +2 -1");
});

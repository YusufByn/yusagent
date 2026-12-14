// yusAgent (YA-10, ticket 48, réflexion visible, §21) : bords d'un bloc de réflexion, texte brut, bloc en cours,
// et la place des réflexions dans les étapes (Q-R2, Q-R3).

import assert from "node:assert/strict";
import { test } from "node:test";

import type { TurnItem } from "../../src/protocol";
import { turnSteps } from "../../src/ya/steps";
import { liveThought, plainThought, thinkingEdge, THINKING_META } from "../../src/ya/thinking";
import type { Turn } from "../../src/ya/turn-state";

type Tool = Extract<TurnItem, { kind: "tool" }>;
const tool = (id: string): Tool => ({ kind: "tool", id, title: "Python cell", status: "done", input: "print(1)" });
const thought = (text: string, ms?: number): TurnItem => ({ kind: "thought", text, started: 0, ...(ms !== undefined && { ms }) });
const turn = (over: Partial<Turn>): Turn => ({ kind: "turn", id: 1, state: "running", items: [], ...over }) as Turn;

test("réflexion : `_yus/thinking` donne le bord du bloc, rien d'autre", () => {
  assert.equal(THINKING_META, "_yus/thinking");
  assert.equal(thinkingEdge({ "_yus/thinking": { state: "start" } }), "start");
  assert.equal(thinkingEdge({ "_yus/thinking": { state: "end" } }), "end");
  for (const meta of [undefined, null, {}, { "_yus/thinking": {} }, { "_yus/thinking": { state: "other" } }, { "_yus/usage": { input: 1 } }]) {
    assert.equal(thinkingEdge(meta), undefined, JSON.stringify(meta));
  }
});

test("réflexion (Q-R5) : texte brut, sans les marques Markdown", () => {
  assert.equal(plainThought("**J’inspecte le code.**"), "J’inspecte le code.");
  assert.equal(plainThought("__Analyse__ de `parse()` et *du* test"), "Analyse de parse() et du test");
  assert.equal(plainThought("# Titre\n## Sous-titre\ntexte"), "Titre\nSous-titre\ntexte");
  assert.equal(plainThought("a * b et snake_case_name"), "a * b et snake_case_name", "une étoile seule et un nom à tirets bas restent");
});

test("réflexion : le texte du bloc en cours d'un tour qui tourne, seulement s'il en a un", () => {
  assert.equal(liveThought(turn({ items: [tool("a"), thought("je regarde")] })), "je regarde");
  assert.equal(liveThought(turn({ items: [tool("a"), thought("**Je lis.**")] })), "Je lis.", "sans les marques");
  assert.equal(liveThought(turn({ items: [tool("a"), thought("")] })), undefined, "bloc sans texte (openai-codex) : rien");
  assert.equal(liveThought(turn({ items: [thought("fini", 1200), tool("a")] })), undefined, "bloc fermé : rien");
  assert.equal(liveThought(turn({ state: "done", items: [thought("je regarde")] })), undefined, "tour fini : rien");
  assert.equal(liveThought(turn({ items: [tool("a")] })), undefined);
});

test("réflexion (Q-R2, Q-R3) : en Simple, chaque bloc avec texte est une étape à sa place, y compris après la dernière cellule ; pas le bloc vide", () => {
  const items: TurnItem[] = [thought("je lis", 1100), tool("a"), thought("", 1000), tool("b"), thought("je conclus", 300), { kind: "text", text: "Fini." }];
  const simple = turnSteps(turn({ state: "done", items }), { thoughts: "text" });
  assert.deepEqual(
    simple.steps.map((step) => (step.kind === "tool" ? `cell ${step.tool.id}` : `${items[step.at].kind} ${step.at}`)),
    ["thought 0", "cell a", "cell b", "thought 4"],
  );
  assert.equal(simple.answer, 4, "la réponse commence toujours après la dernière cellule");
  // Details : une ligne par bloc, vide compris ; le bloc après la dernière cellule reste dans la liste, au-dessus du
  // bilan (contrôle de Yusuf du 14/12).
  const details = turnSteps(turn({ state: "done", items }), { thoughts: true });
  assert.deepEqual(
    details.steps.map((step) => (step.kind === "tool" ? `cell ${step.tool.id}` : `${items[step.at].kind} ${step.at}`)),
    ["thought 0", "cell a", "thought 2", "cell b", "thought 4"],
  );
  assert.equal(details.answer, 4, "la réponse commence toujours après la dernière cellule");
  // Sans l'option, comme avant : pas de réflexion.
  assert.deepEqual(
    turnSteps(turn({ state: "done", items })).steps.map((step) => step.kind),
    ["tool", "tool"],
  );
});

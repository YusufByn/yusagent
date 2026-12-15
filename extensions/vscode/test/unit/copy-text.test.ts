// yusAgent (ticket 48, finitions §23.4) : le texte brut d'une sélection de la trace (`src/ya/copy-text.ts`).

import assert from "node:assert/strict";
import { test } from "node:test";

import { plainText, type CopyNode } from "../../src/ya/copy-text";

const text = (data: string): CopyNode => ({ nodeType: 3, nodeName: "#text", textContent: data, childNodes: [] });
function el(name: string, attrs: Record<string, string>, ...children: (CopyNode | string)[]): CopyNode {
  const nodes = children.map((child) => (typeof child === "string" ? text(child) : child));
  return {
    nodeType: 1,
    nodeName: name.toUpperCase(),
    textContent: nodes.map((node) => node.textContent ?? "").join(""),
    childNodes: nodes,
    getAttribute: (key) => attrs[key] ?? null,
  };
}
const fragment = (...children: CopyNode[]): CopyNode => ({
  nodeType: 11,
  nodeName: "#document-fragment",
  textContent: null,
  childNodes: children,
});

const CODE = "r = await bash('python t.py')\nfor x in y:\n    print(x)  # liste";
const coloured = el(
  "pre",
  {},
  el("span", { class: "py-k" }, ""),
  "r = ",
  el("span", { class: "py-k" }, "await"),
  " bash(",
  el("span", { class: "py-s" }, "'python t.py'"),
  ")\n",
  el("span", { class: "py-k" }, "for"),
  " x ",
  el("span", { class: "py-k" }, "in"),
  " y:\n    print(x)  ",
  el("span", { class: "py-c" }, "# liste"),
);

test("le code coloré : le texte du pre tel quel, indentation comprise", () => {
  assert.equal(plainText(fragment(coloured)), CODE);
});

test("dans un pre (sélection partielle, sans le pre cloné) : les espaces et les lignes gardés", () => {
  assert.equal(plainText(fragment(text("    print(x)\n"), text("  y")), true), "    print(x)\n  y");
});

test("le bloc Code : le code, puis l'impression, sans le bouton « Open the code »", () => {
  const block = el(
    "div",
    { class: "ya-step-code" },
    coloured,
    el("pre", { class: "ya-step-print" }, "a.txt\nb.txt\n"),
    el("button", { "aria-label": "Open the code" }, el("svg", {}, "")),
  );
  assert.equal(plainText(fragment(block)), `${CODE}\na.txt\nb.txt\n`);
});

test("la ligne d'une étape : une seule ligne, sans icône (aria-hidden) ni liens (boutons)", () => {
  const row = el(
    "div",
    { class: "ya-step-row" },
    el("span", { class: "ya-step-icon", "aria-hidden": "true" }, "✓"),
    el("span", { class: "ya-step-title is-code" }, "r = await bash('python t.py')"),
    " ",
    el("span", { class: "ya-step-detail" }, "exit 1"),
    " ",
    el("span", { class: "ya-step-links" }, el("button", {}, "Code"), " ", el("button", {}, "Output")),
  );
  assert.equal(plainText(fragment(row)), "r = await bash('python t.py') exit 1");
});

test("deux étapes : une ligne chacune", () => {
  const step = (title: string) =>
    el("li", { class: "ya-step" }, el("div", { class: "ya-step-row" }, el("span", {}, title), " ", el("span", {}, "0.2s")));
  assert.equal(plainText(fragment(el("ol", { class: "ya-steps" }, step("ls"), step("pytest -q")))), "ls 0.2s\npytest -q 0.2s");
});

test("le diff : le signe et le texte sur la même ligne ; le moins de l'écran (U+2212) copié en « - » (data-copy)", () => {
  const line = (sign: string, copy: string, body: string) =>
    el("div", { class: "ya-diff-line" }, el("span", { class: "ya-diff-sign", "data-copy": copy }, sign), body);
  const diff = el("div", { class: "ya-step-diff" }, line("+", "+", "x = 1"), line("−", "-", "y = 2"), line("", " ", "z = 3"));
  assert.equal(plainText(fragment(diff)), "+x = 1\n-y = 2\n z = 3");
});

test("hors d'un pre : espaces regroupés, rien en bord de ligne", () => {
  const md = el("div", { class: "md" }, "\n", el("p", {}, "  Le   test\n échoue. "), "\n", el("p", {}, "Fini."), "\n");
  assert.equal(plainText(fragment(md)), "Le test échoue.\nFini.");
});

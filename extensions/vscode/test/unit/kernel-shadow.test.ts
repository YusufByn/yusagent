// yusAgent (ticket 55, défaut 2, `docs/tickets/55-corrections-affichage.md`) : l'ombre du verre de la liste
// ouverte du panneau du kernel (« Agent's REPL variables », `.kernel-stack`) n'est plus coupée en rectangle net.
// Les deux replis imbriqués (`.kernel-collapse`, `webview/Kernel.tsx`) coupent ce qui dépasse pendant
// l'animation d'ouverture et de fermeture seulement : une fois ouverts, au bout de la durée de l'ouverture,
// ils laissent dépasser l'ombre ; à la fermeture, la coupe revient tout de suite. Sans animation
// (`prefers-reduced-motion`), le repli s'ouvre d'un coup et l'ombre paraît avec lui. Garde-fou de la feuille
// seulement : les tests n'ont pas de moteur de mise en page, la preuve est le contrôle de Yusuf en sombre.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { EXTENSION_ROOT } from "../helpers";

const css = readFileSync(join(EXTENSION_ROOT, "webview", "ya-kernel.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Les déclarations des règles de `text` dont le sélecteur est exactement `selector`. */
function declarations(text: string, selector: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, head, body] of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (head.trim() !== selector) continue;
    for (const declaration of body.split(";")) {
      const at = declaration.indexOf(":");
      if (at > 0) out.set(declaration.slice(0, at).trim(), declaration.slice(at + 1).trim().replace(/\s+/g, " "));
    }
  }
  return out;
}

/** Le contenu du bloc `@media (prefers-reduced-motion: reduce)` de la feuille, vide s'il n'y en a pas. */
function reducedMotion(): string {
  const start = css.search(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{/);
  if (start < 0) return "";
  let depth = 0;
  for (let at = css.indexOf("{", start); at < css.length; at++) {
    if (css[at] === "{") depth++;
    if (css[at] === "}" && --depth === 0) return css.slice(css.indexOf("{", start) + 1, at);
  }
  return "";
}

/** La durée de l'ouverture du repli : celle de `grid-template-rows` dans `.kernel-collapse`. */
function openingMs(): number {
  const transition = declarations(css, ".kernel-collapse").get("transition") ?? "";
  const rows = /grid-template-rows\s+(\d+)ms/.exec(transition);
  assert.ok(rows, `l'ouverture anime grid-template-rows : ${transition}`);
  return Number(rows[1]);
}

test("ticket 55 : le repli coupe ce qui dépasse tant qu'il n'est pas ouvert", () => {
  assert.equal(declarations(css, ".kernel-collapse > div").get("overflow"), "hidden");
});

test("ticket 55 : une fois ouvert, au bout de l'ouverture, le repli laisse dépasser l'ombre ; la coupe revient d'un coup à la fermeture", () => {
  const shown = declarations(css, ".kernel-collapse.is-shown > div");
  assert.equal(shown.get("overflow"), "visible", `overflow: visible attendu sur le repli ouvert : ${[...shown].map(([name, value]) => `${name}: ${value}`).join("; ")}`);
  const transition = shown.get("transition") ?? "";
  const delay = new RegExp(`^overflow 0s ${openingMs()}ms\\b`).test(transition);
  assert.ok(delay, `overflow passe à visible après l'ouverture (${openingMs()} ms) : ${transition}`);
  assert.ok(/allow-discrete/.test(transition) || shown.get("transition-behavior") === "allow-discrete", "overflow, propriété discrète, ne se décale qu'avec allow-discrete");
  assert.ok(!/overflow/.test(declarations(css, ".kernel-collapse > div").get("transition") ?? ""), "à la fermeture, aucune transition d'overflow : la coupe revient tout de suite");
});

test("ticket 55 : sans animation (prefers-reduced-motion), le repli s'ouvre d'un coup et l'ombre paraît avec lui", () => {
  const block = reducedMotion();
  assert.ok(block, "un bloc @media (prefers-reduced-motion: reduce) dans ya-kernel.css");
  const rules = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, head, body]) => ({ selectors: head.split(",").map((part) => part.trim()), body }));
  for (const selector of [".kernel-collapse", ".kernel-collapse.is-shown > div"]) {
    const rule = rules.find((candidate) => candidate.selectors.includes(selector));
    assert.ok(rule && /transition\s*:\s*none/.test(rule.body), `${selector} : transition: none sans animation`);
  }
});

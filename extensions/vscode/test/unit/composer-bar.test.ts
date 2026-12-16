// yusAgent (ticket 53, point 1, `docs/tickets/53-corrections-affichage.md`) : le bouton d'envoi reste
// calé à droite de la saisie en fenêtre large. L'espaceur de la barre (`webview/Composer.tsx`) prend
// la place libre par une marge automatique ; un facteur de croissance sous 1 (`flex: 0.001 1 0`,
// PR #103) ne distribuait que cette fraction de la place libre (CSS Flexbox, §9.7, étape 4.b), et le
// bouton restait collé à « Medium ». Garde-fou de la feuille seulement : les tests n'ont pas de
// moteur de mise en page, la preuve est le contrôle de Yusuf (panneau étroit et fenêtre large).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { EXTENSION_ROOT } from "../helpers";

/** Les déclarations des règles dont le sélecteur est exactement `.composer-spacer`. */
function spacerDeclarations(): Map<string, string> {
  const css = readFileSync(join(EXTENSION_ROOT, "webview", "ya-screen.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const out = new Map<string, string>();
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (selector.trim() !== ".composer-spacer") continue;
    for (const declaration of body.split(";")) {
      const at = declaration.indexOf(":");
      if (at > 0) out.set(declaration.slice(0, at).trim(), declaration.slice(at + 1).trim());
    }
  }
  return out;
}

test("ticket 53 : l'espaceur de la barre pousse le bouton d'envoi à droite par une marge automatique", () => {
  const spacer = spacerDeclarations();
  assert.ok(spacer.size > 0, "la règle .composer-spacer existe");
  assert.equal(spacer.get("margin-left"), "auto", `margin-left: auto attendu : ${[...spacer].map(([name, value]) => `${name}: ${value}`).join("; ")}`);
  const flex = spacer.get("flex") ?? "";
  const grow = flex === "none" ? 0 : Number.parseFloat(flex);
  assert.ok(flex === "none" || grow === 0 || grow >= 1, `pas de facteur de croissance entre 0 et 1 (${flex}) : seule cette fraction de la place libre serait distribuée`);
});

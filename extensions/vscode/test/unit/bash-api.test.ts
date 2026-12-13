// yusAgent (YA-10, ticket 48, C3, retour 4 du contrôle de C3) : les cellules de nos scénarios et de nos
// tests n'emploient que l'API réelle du résultat de `bash()` (`BashResult`, `prime-agent-runtime/src/rlm/bash.py`) ;
// un exemple de contrôle avec `r.stdout` échouait chez Yusuf (« 'BashResult' object has no attribute 'stdout' »).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { EXTENSION_ROOT } from "../helpers";

const REPO = resolve(EXTENSION_ROOT, "..", "..");

/** Les champs et propriétés de `BashResult`, lus dans sa définition. */
function bashResultApi(): Set<string> {
  const source = readFileSync(join(REPO, "prime-agent-runtime", "src", "rlm", "bash.py"), "utf8");
  const start = source.indexOf("class BashResult:");
  assert.ok(start >= 0, "class BashResult introuvable");
  const end = source.indexOf("\n@", start);
  const body = source.slice(start, end < 0 ? undefined : end);
  const fields = [...body.matchAll(/^ {4}(\w+): /gm)].map((match) => match[1]);
  const properties = [...body.matchAll(/^ {4}def (\w+)\(self\)/gm)].map((match) => match[1]);
  return new Set([...fields, ...properties]);
}

/** Les attributs lus sur une variable qui reçoit `await bash(…)`, sur la même ligne (une cellule s'écrit sur une ligne, `\n` échappés). */
function attributesRead(text: string): { name: string; attribute: string }[] {
  const found: { name: string; attribute: string }[] = [];
  for (const match of text.matchAll(/\b(\w+) = await bash\(/g)) {
    const end = text.indexOf("\n", match.index);
    const rest = text.slice(match.index, end < 0 ? undefined : end);
    for (const use of rest.matchAll(new RegExp(`\\b${match[1]}\\.(\\w+)`, "g"))) found.push({ name: match[1], attribute: use[1] });
  }
  return found;
}

test("C3, retour 4 du contrôle de C3 : BashResult a exit_code, output, duration (et running), pas de stdout", () => {
  const api = bashResultApi();
  for (const name of ["exit_code", "output", "duration", "running"]) assert.ok(api.has(name), `BashResult.${name}`);
  assert.equal(api.has("stdout"), false, "pas de stdout");
});

test("C3, retour 4 du contrôle de C3 : les cellules des scénarios et des tests ne lisent que l'API réelle de BashResult", () => {
  const api = bashResultApi();
  const files = ["test/fake-agent/fake-agent.mjs", "test/e2e/suite.ts", "test/e2e/suite-real.ts", "test/unit/steps.test.ts", "test/unit/cells.test.ts", "test/unit/agent.test.ts"];
  const wrong: string[] = [];
  for (const file of files) {
    const text = readFileSync(join(EXTENSION_ROOT, file), "utf8");
    for (const { name, attribute } of attributesRead(text)) if (!api.has(attribute)) wrong.push(`${file} : ${name}.${attribute}`);
  }
  assert.deepEqual(wrong, []);
});

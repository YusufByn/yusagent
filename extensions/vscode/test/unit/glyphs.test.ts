// yusAgent (YA-10, ticket 48, §22.8) : les glyphes des fournisseurs sont ceux de la planche validée
// (`docs/design/fournisseurs/glyphes.html`), un par fournisseur, avec sa couleur ; en thème clair, la
// couleur assombrie de 25 % d'encre (#0E0E10), à 3:1 au moins sur blanc (Q-L5).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { GLYPH_COLORS, GLYPHS, glyphFor, type GlyphKey } from "../../src/ya/glyphs";
import { EXTENSION_ROOT } from "../helpers";

type Sheet = {
  C: Record<string, string>;
  L: Record<string, string>;
  G: Record<string, [string, string, (color: string, id: string) => string]>;
};

/** Les glyphes et couleurs de la planche, lus dans son script (tout ce qui précède le dessin de la page). */
function sheet(): Sheet {
  const html = readFileSync(join(resolve(EXTENSION_ROOT, "..", ".."), "docs", "design", "fournisseurs", "glyphes.html"), "utf8");
  const script = html.slice(html.indexOf("<script>") + "<script>".length, html.indexOf("const sv="));
  return runInNewContext(`${script};({ C, L, G })`) as Sheet;
}

test("§22.8 : chaque glyphe de la planche, et lui seul, est dessiné à l'identique", () => {
  const { G } = sheet();
  assert.deepEqual(Object.keys(GLYPHS).sort(), Object.keys(G).sort(), "les glyphes de la planche");
  for (const [key, [label, , draw]] of Object.entries(G)) {
    const ours = GLYPHS[key as GlyphKey];
    assert.ok(ours, `${label} présent`);
    assert.equal(ours("currentColor", "t1"), draw("currentColor", "t1"), `${label} : le SVG de la planche`);
  }
});

test("§22.8 : la couleur de chaque glyphe est celle de la planche ; l'encre suit le texte du thème", () => {
  const { C, L } = sheet();
  for (const [key, color] of Object.entries(C)) {
    const ours = GLYPH_COLORS[key as GlyphKey];
    if (color === "var(--ink)") assert.equal(ours, null, `${key} : encre`);
    else assert.deepEqual(ours, { dark: color, light: L[key] }, `${key} : couleur de la planche, sombre et clair`);
  }
  assert.deepEqual(Object.keys(GLYPH_COLORS).sort(), Object.keys(C).sort(), "une couleur (ou l'encre) par glyphe");
});

function rgb(hex: string): number[] {
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
}
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

test("Q-L5 : en clair, la couleur de la planche mêlée de 25 % d'encre (#0E0E10), à 3:1 au moins sur blanc", () => {
  const ink = rgb("#0E0E10");
  const colored = Object.entries(GLYPH_COLORS).filter(([, colors]) => colors);
  assert.deepEqual(colored.map(([key]) => key).sort(), ["anthropic", "deepseek", "google", "kimi", "mistral"], "les cinq glyphes en couleur");
  for (const [key, colors] of colored) {
    if (!colors) continue;
    const mixed = rgb(colors.dark).map((value, at) => Math.round(value * 0.75 + ink[at] * 0.25));
    const expected = `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
    assert.equal(colors.light.toUpperCase(), expected, `${key} : 25 % d'encre`);
    const ratio = contrast(colors.light, "#FFFFFF");
    assert.ok(ratio >= 3, `${key} : ${colors.light} à ${ratio.toFixed(2)}:1 sur blanc`);
  }
});

test("§22.8 : chaque fournisseur a son glyphe ; un serveur local, la planète ; les autres, l'étoile de repli", () => {
  const expected: [string, GlyphKey][] = [
    ["anthropic", "anthropic"],
    ["openai", "openai"],
    ["openai-codex", "openai"],
    ["mistral", "mistral"],
    ["google", "google"],
    ["google-vertex", "google"],
    ["deepseek", "deepseek"],
    ["moonshotai", "kimi"],
    ["moonshotai-cn", "kimi"],
    ["kimi-coding", "kimi"],
    ["xai", "xai"],
    ["github-copilot", "copilot"],
    ["openrouter", "router"],
    ["azure-openai-responses", "repli"],
    ["amazon-bedrock", "repli"],
    ["groq", "repli"],
    ["zai", "repli"],
    ["prime-inference", "repli"],
    ["capture", "repli"],
  ];
  for (const [provider, glyph] of expected) assert.equal(glyphFor(provider), glyph, provider);
  assert.equal(glyphFor("ollama", true), "local", "serveur local");
  assert.equal(glyphFor("anthropic", true), "local", "un serveur local garde la planète, quel que soit son nom");
});

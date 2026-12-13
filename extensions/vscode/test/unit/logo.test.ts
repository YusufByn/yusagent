// yusAgent (YA-10, ticket 48, PR logo) : le logo de l'en-tête et les icônes de VS Code restent fidèles
// au logo validé par Yusuf le 12/12 (`docs/design/logo/`), sans son manifeste C2PA (Q-L3).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { EXTENSION_ROOT } from "../helpers";

const REPO = resolve(EXTENSION_ROOT, "..", "..");
const LOGO_DIR = join(REPO, "docs", "design", "logo");

type Shape = { tag: string; attrs: Record<string, string> };

/** Les éléments d'un SVG, dans l'ordre, sans la racine, `<defs>`, `<mask>` ni `<metadata>` (le manifeste). */
function shapes(svg: string, { withMasks = false } = {}): Shape[] {
  const body = svg.slice(svg.indexOf(">", svg.indexOf("<svg")) + 1, svg.includes("<metadata") ? svg.indexOf("<metadata") : svg.lastIndexOf("</svg>"));
  const found: Shape[] = [];
  let masked = 0;
  for (const match of body.matchAll(/<(\/?)(\w+)([^>]*?)(\/?)>/g)) {
    const [, closing, tag, rest, selfClosing] = match;
    if (tag === "mask") {
      masked += closing ? -1 : selfClosing ? 0 : 1;
      continue;
    }
    if (closing || tag === "defs" || (masked > 0 && !withMasks)) continue;
    const attrs = Object.fromEntries([...rest.matchAll(/([\w:-]+)="([^"]*)"/g)].map((each) => [each[1], each[2]]));
    found.push({ tag, attrs });
  }
  return found;
}

function readLogoData(): { full: Shape[]; small: Shape[] } {
  // Lu sur le disque plutôt qu'importé : le module est un JSON de la page (`webview/`), hors du tsconfig des tests.
  return JSON.parse(readFileSync(join(EXTENSION_ROOT, "webview", "ya-logo.json"), "utf8")) as { full: Shape[]; small: Shape[] };
}

test("PR logo : les formes du logo de l'en-tête sont celles de logo.svg et de logo-small.svg, une à une", () => {
  const data = readLogoData();
  assert.deepEqual(data.full, shapes(readFileSync(join(LOGO_DIR, "logo.svg"), "utf8")), "logo complet (20 px et plus)");
  assert.deepEqual(data.small, shapes(readFileSync(join(LOGO_DIR, "logo-small.svg"), "utf8")), "logo simple (sous 20 px)");
  const tags = (list: Shape[]) => list.map((shape) => shape.tag);
  assert.ok(tags(data.full).includes("path"), "les étoiles dans le logo complet");
  assert.ok(!tags(data.small).includes("path"), "pas d'étoiles dans le logo simple");
});

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

test("PR logo (Q-L3) : aucun manifeste C2PA dans ce qui part dans l'extension (page, icônes)", () => {
  for (const file of [...filesUnder(join(EXTENSION_ROOT, "webview")), ...filesUnder(join(EXTENSION_ROOT, "media"))]) {
    if (!/\.(tsx?|json|css|svg)$/.test(file)) continue;
    // Le manifeste lui-même (son espace de noms, sa balise, son conteneur), pas le mot dans un commentaire.
    assert.doesNotMatch(readFileSync(file, "utf8"), /xmlns:c2pa|c2pa:manifest|<metadata/i, `manifeste C2PA dans ${file}`);
  }
});

const PACKAGE = JSON.parse(readFileSync(join(EXTENSION_ROOT, "package.json"), "utf8")) as {
  contributes: {
    commands: { command: string; icon: unknown }[];
    viewsContainers: { secondarySidebar: { id: string; icon: unknown }[] };
  };
};

test("PR logo (Q-L2) : icône du conteneur en currentColor (masque), icône de la commande en clair et en sombre (image)", () => {
  const container = PACKAGE.contributes.viewsContainers.secondarySidebar.find((each) => each.id === "yusagent");
  assert.equal(container?.icon, "media/icon.svg", "conteneur de la barre latérale secondaire");
  const command = PACKAGE.contributes.commands.find((each) => each.command === "yusagent.open");
  // VS Code dessine l'icône d'une commande en image de fond, où currentColor vaut le noir (48-design.md §17.1).
  assert.deepEqual(command?.icon, { light: "media/icon-light.svg", dark: "media/icon-dark.svg" }, "commande « Ouvrir yusAgent »");
  const ignore = readFileSync(join(EXTENSION_ROOT, ".vscodeignore"), "utf8").split("\n");
  for (const file of ["media/icon.svg", "media/icon-light.svg", "media/icon-dark.svg"]) {
    assert.ok(ignore.includes(`!${file}`), `${file} dans le .vsix`);
  }
});

const ICON_COLORS: Record<string, string> = {
  "icon.svg": "currentColor",
  // `icon.foreground` des thèmes Default Dark Modern et Default Light Modern.
  "icon-dark.svg": "#CCCCCC",
  "icon-light.svg": "#3B3B3B",
};

test("PR logo (Q-L2) : la silhouette des icônes est l'orbe et l'anneau du logo, en une couleur", () => {
  const logo = shapes(readFileSync(join(LOGO_DIR, "logo.svg"), "utf8"));
  const ring = logo.find((shape) => shape.tag === "ellipse" && shape.attrs.stroke)!;
  const orb = logo.find((shape) => shape.tag === "circle" && shape.attrs.fill?.startsWith("url("))!;
  const outline = (list: Shape[]) => list.map((shape) => shape.tag);
  let first: Shape[] | undefined;
  for (const [name, color] of Object.entries(ICON_COLORS)) {
    const svg = readFileSync(join(EXTENSION_ROOT, "media", name), "utf8");
    assert.match(svg, /viewBox="0 0 24 24"/, `${name} : 24 × 24`);
    const drawn = shapes(svg).filter((shape) => shape.tag !== "g");
    assert.deepEqual(outline(drawn), ["ellipse", "circle"], `${name} : l'anneau puis l'orbe, rien d'autre (plus de chevron)`);
    const [iconRing, iconOrb] = drawn;
    for (const key of ["cx", "cy", "rx", "ry", "transform"]) assert.equal(iconRing.attrs[key], ring.attrs[key], `${name} : anneau, ${key} du logo`);
    for (const key of ["cx", "cy", "r"]) assert.equal(iconOrb.attrs[key], orb.attrs[key], `${name} : orbe, ${key} du logo`);
    for (const shape of drawn) {
      for (const paint of ["fill", "stroke"]) {
        const value = shape.attrs[paint];
        if (value !== undefined) assert.ok(value === color || value === "none", `${name} : ${shape.tag} ${paint}="${value}" (${color} attendu)`);
      }
    }
    const geometry = drawn.map((shape) => ({ ...shape, attrs: Object.fromEntries(Object.entries(shape.attrs).filter(([key]) => key !== "fill" && key !== "stroke")) }));
    if (first) assert.deepEqual(geometry, first, `${name} : même silhouette que icon.svg`);
    first ??= geometry;
  }
});

/** Les règles d'une feuille (sélecteurs → déclarations), celles des blocs `@media` à part, par condition. */
function cssRules(css: string): { media: string | null; selector: string; body: string }[] {
  const rules: { media: string | null; selector: string; body: string }[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let media: string | null = null;
  let depth = 0;
  for (const match of text.matchAll(/([^{}]*)\{|\}/g)) {
    if (match[0] === "}") {
      if (depth > 0 && media !== null && --depth === 0) media = null;
      continue;
    }
    const head = match[1].trim();
    if (head.startsWith("@media")) {
      media = head;
      depth = 1;
      continue;
    }
    if (head.startsWith("@keyframes")) continue;
    const end = text.indexOf("}", match.index);
    rules.push({ media, selector: head, body: text.slice(match.index + match[0].length, end) });
  }
  return rules;
}

test("PR logo (animé, point 4) : aucune animation avec prefers-reduced-motion ; yeux fermés d'Arrêté sans animation", () => {
  const rules = cssRules(readFileSync(join(EXTENSION_ROOT, "webview", "ya-logo.css"), "utf8"));
  const reduced = rules.filter((rule) => rule.media !== null && /prefers-reduced-motion:\s*reduce/.test(rule.media));
  assert.ok(
    reduced.some((rule) => /\.ya-logo \*/.test(rule.selector) && /animation:\s*none\s*!important/.test(rule.body)),
    "un bloc prefers-reduced-motion coupe toute animation dans le logo",
  );
  const closed = rules.filter((rule) => rule.media === null && /\.ya-logo\.is-stopped \.ya-logo-eye/.test(rule.selector));
  assert.ok(closed.some((rule) => /transform:\s*scaleY\(/.test(rule.body)), "Arrêté : yeux fermés par une transformation fixe");
  assert.ok(closed.every((rule) => !/animation/.test(rule.body)), "Arrêté : pas d'animation");
  const animated = rules.filter((rule) => rule.media === null && /animation:/.test(rule.body));
  assert.ok(animated.length > 0, "des animations hors du bloc réduit");
  assert.ok(animated.every((rule) => /\.ya-logo\.is-|\.ya-think-dots/.test(rule.selector)), "seul un logo à état s'anime (l'en-tête reste fixe)");
});

test("PR logo (retours, point 3) : le bloc de réponse partage la règle de verre de la saisie et du panneau du kernel, sans copie", () => {
  const rules = cssRules(readFileSync(join(EXTENSION_ROOT, "webview", "ya-screen.css"), "utf8"));
  const selectors = (rule: { selector: string }) => rule.selector.split(",").map((each) => each.trim());
  const glass = rules.filter((rule) => /background:\s*var\(--ya-glass\)/.test(rule.body) && selectors(rule).some((each) => [".composer", ".kernel-stack", ".ya-answer"].includes(each)));
  assert.equal(glass.length, 1, `une seule règle de verre pour les trois : ${glass.map((rule) => rule.selector).join(" | ")}`);
  for (const each of [".composer", ".kernel-stack", ".ya-answer"]) assert.ok(selectors(glass[0]).includes(each), `${each} dans la règle partagée`);
  for (const declaration of [/border:\s*1px solid var\(--ya-line\)/, /box-shadow:\s*var\(--ya-glass-shadow\)/, /backdrop-filter:\s*blur\(16px\)/]) {
    assert.match(glass[0].body, declaration, `règle partagée : ${declaration}`);
  }
});

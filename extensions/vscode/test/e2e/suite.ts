// Tests e2e dans l'hôte d'extension de VS Code, contre l'agent factice (ticket 24, PR I).
// Exécuteur minimal, sans dépendance : chaque test en série, échec = rejet de `run()`.

import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";

import type { AgentState, ChatState, KernelState, Look, Probe, ProbeInput, ProbeLook, SessionState, WebviewMessage } from "../../src/protocol";
import { fixtureFrames, noticesOf, normalize, permissionsOf, received, receivedAll, setScenario, starts, waitFor } from "../helpers";

interface State {
  agent: AgentState;
  session: SessionState | null;
  chat: ChatState;
  html: string;
  rendered: boolean;
  badge?: number;
  kernel: KernelState; // Ticket 43 (PR 4)
}

const control = process.env.FAKE_ACP_DIR as string;
const workspace = process.env.YUSAGENT_E2E_WORKSPACE as string;

const state = async () => (await vscode.commands.executeCommand<State>("yusagent._test.state"))!;
const post = (message: WebviewMessage) => vscode.commands.executeCommand("yusagent._test.post", message);
const probe = () => vscode.commands.executeCommand<Probe | undefined>("yusagent._test.probe");
const probeInput = (input: ProbeInput) => vscode.commands.executeCommand<Probe | undefined>("yusagent._test.probeInput", input);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// Ticket 43 (PR 4, défauts 1 à 4) : le panneau du kernel, tel que la sonde le voit.
const visibleTitles = async () => (await probe())!.kernel.titles.filter((title) => title.visible).map((title) => title.text);
const kernelPreview = async (name: string) => (await probe())!.kernel.previews.find((shown) => shown.name === name);
const kernelClick = async (target: NonNullable<ProbeInput["kernelClick"]>) =>
  assert.equal((await probeInput({ kernelClick: target }))?.clicked, "clicked", JSON.stringify(target));
/** La liste des trois variables ouverte ou fermée (pastille « 3 »), quel que soit l'état laissé avant. */
async function variablesList(open: boolean): Promise<void> {
  const expanded = async () => (await probe())?.toggles.find((toggle) => toggle.text === "3")?.expanded;
  if ((await expanded()) !== open) await kernelClick({ pill: "variables" });
  await waitFor(async () => (await expanded()) === open, `liste des variables ${open ? "ouverte" : "fermée"}`, 3000);
}
/** La ligne d'une variable ouverte ou fermée, quel que soit l'état laissé avant. */
async function variableRow(name: string, open: boolean): Promise<void> {
  if ((await kernelPreview(name))?.open !== open) await kernelClick({ variable: name });
  await waitFor(async () => (await kernelPreview(name))?.open === open, `ligne ${name} ${open ? "ouverte" : "fermée"}`, 3000);
}
// Ticket 48 (PR B) : titre de la carte de permission des maquettes (`MixedPermission.dc.html`).
const BOX = "Allow yusAgent to run this Python cell?";
// Ticket 30 (C1, option B) : l'étiquette discrète de « auto » sans sandbox, comme le TUI ; plus de bandeau d'alerte.
// Ticket 48 (PR B, Q5) : textes de la ligne sous la saisie, comme les maquettes (écart à C1 B du ticket 30).
const AUTO_BADGE = "Acts without asking · no sandbox";
const MANUAL_LABEL = "Asks before each action";
const OLD_BANNER = "Mode auto sans sandbox";

/** Contrôle de Yusuf : des clics d'utilisateur, dans l'ordre ; chacun doit atteindre son bouton. */
async function userClicks(...texts: string[]): Promise<void> {
  for (const text of texts) {
    const done = await waitFor(async () => {
      const result = await probeInput({ userClick: text });
      return result?.clicked === "clicked" ? result : undefined;
    }, `clic sur « ${text} » (issue : ${(await probe())?.clicked ?? "?"})`, 5_000);
    assert.equal(done.clicked, "clicked");
  }
}

/**
 * Ticket 48 (PR C3) : la vue Details en variante A (une ligne par étape, son code pour titre, ses
 * blocs dessous, pas de repli). Le test y passe, puis revient en Simple.
 */
async function inDetails(run: () => Promise<void>): Promise<void> {
  await userClicks("Details");
  try {
    await run();
  } finally {
    await userClicks("Simple");
  }
}
const lastPid = () => starts(control).at(-1)!.pid;

// Ticket 48 (PR A) : ce qui se voit, mesuré par la sonde (`Probe.looks`).
/** Les éléments d'une demande, une fois la page à jour (au moins `min`, affichés). */
async function look(request: ProbeLook, min = 1): Promise<Look["items"]> {
  return waitFor(async () => {
    const items = (await probeInput({ look: [request] }))?.looks?.[0]?.items.filter((item) => item.visible) ?? [];
    return items.length >= min ? items : undefined;
  }, `${min} « ${request.selector}${request.text ? ` ${request.text}` : ""} » à l'écran`, 10_000);
}
/** Ticket 48 (PR B) : les éléments affichés d'une demande, tout de suite, sans attendre (pour « aucun »). */
/**
 * Ticket 48 (PR logo, animé) : tous les éléments d'une demande, même sous 1 px (`onScreen`, `ya-probe.ts`) :
 * des yeux fermés sur un logo de 18 px font 0,3 px de haut.
 */
async function lookAll(request: ProbeLook, min = 1): Promise<Look["items"]> {
  return waitFor(async () => {
    const items = (await probeInput({ look: [request] }))?.looks?.[0]?.items ?? [];
    return items.length >= min ? items : undefined;
  }, `${min} « ${request.selector} » dans la page`, 10_000);
}
/** Ticket 48 (PR logo, animé) : le logo qui ouvre la réponse de l'agent, dans le fil. */
const TURN_LOGO = ".turn .ya-reply svg.ya-logo";
/** L'échelle verticale d'une transformation calculée (`matrix(a, b, c, d, e, f)`), 1 sans transformation. */
function scaleY(transform: string): number {
  const match = /^matrix\(([^)]+)\)$/.exec(transform);
  return match ? Math.hypot(...match[1].split(",").slice(2, 4).map(Number)) : 1;
}
async function lookNow(request: ProbeLook): Promise<Look["items"]> {
  return (await probeInput({ look: [request] }))?.looks?.[0]?.items.filter((item) => item.visible) ?? [];
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Ticket 48 (PR C2) : `src/parser.py` avant le message du scénario `métro fini` (l'instantané d'avant). */
const BEFORE_PARSER = "for line in text.splitlines():\n    items.append(line)\n";
/**
 * Ticket 48 (PR C1, contrôle de Yusuf, point 1) : une taille de la maquette rapportée à la police de
 * VS Code : 14,5 px de la maquette valent `--vscode-font-size`, le reste en proportion.
 */
async function scaled(mockPx: number): Promise<number> {
  const [body] = await look({ selector: "body", style: ["--vscode-font-size"] });
  const base = parseFloat(body.style["--vscode-font-size"]);
  assert.ok(base > 0, `--vscode-font-size lue : « ${body.style["--vscode-font-size"]} »`);
  return (base * mockPx) / 14.5;
}
/** Une taille calculée (`"11.2px"`) égale à la taille `mockPx` de la maquette, rapportée à la police de VS Code. */
async function assertScaled(actual: string | number, mockPx: number, what: string, tolerance = 0.05): Promise<void> {
  const expected = await scaled(mockPx);
  const value = typeof actual === "number" ? actual : parseFloat(actual);
  assert.ok(Math.abs(value - expected) <= tolerance, `${what} : ${actual} (maquette ${mockPx} px → ${expected.toFixed(2)} px)`);
}
/** Ticket 48 (PR B) : le bloc d'état et son trait, pour un surtitre attendu, à la couleur d'état `tone`. */
async function stateBlock(eyebrow: string, tone: "work" | "wait" | "done"): Promise<{ title: string; detail: string; bar: Look["items"][number]; run: Look["items"][number] }> {
  const [head] = await look({ selector: ".ya-state-eyebrow", text: eyebrow, style: ["font-size", "font-weight", "text-transform", "color"], colors: [`--ya-${tone}-text`] });
  assert.equal(head.content, eyebrow, "surtitre");
  await assertScaled(head.style["font-size"], 11.5, "surtitre (11,5 px de la maquette)");
  assert.equal(head.style["font-weight"], "600", "surtitre gras");
  assert.equal(head.style["text-transform"], "uppercase", "surtitre en capitales");
  assert.equal(head.style.color, head.colors[`--ya-${tone}-text`], `surtitre à la couleur --ya-${tone}-text`);
  const [title] = await look({ selector: ".ya-state-title", style: ["font-family", "font-size"] });
  assert.match(title.style["font-family"], /^"?Geist"?(,|$)/, `titre en Geist : ${title.style["font-family"]}`);
  await assertScaled(title.style["font-size"], 28, "titre (28 px de la maquette)");
  const [detail] = await look({ selector: ".ya-state-detail", style: ["font-size"] });
  await assertScaled(detail.style["font-size"], 12.5, "détail (12,5 px de la maquette)");
  const [bar] = await look({ selector: ".ya-state-bar" });
  assert.ok(Math.abs(bar.rect.height - 2) <= 0.5, `trait de ${bar.rect.height} px (2)`);
  const [run] = await look({ selector: ".ya-state-bar > i", style: ["background-color", "animation-duration", "animation-name"], colors: [`--ya-${tone}`] });
  assert.equal(run.style["background-color"], run.colors[`--ya-${tone}`], `trait à la couleur --ya-${tone}`);
  return { title: title.content, detail: detail.content, bar, run };
}

/** Les enfants affichés côte à côte sur une même ligne sont espacés d'au moins 3 px (« Workedfor », « Ranls »). */
function assertSpaced(item: Look["items"][number], what: string): void {
  const children = [...item.children].sort((a, b) => a.left - b.left);
  for (let at = 1; at < children.length; at++) {
    const [before, after] = [children[at - 1], children[at]];
    if (Math.abs(before.top + before.height / 2 - (after.top + after.height / 2)) > Math.max(before.height, after.height) / 2) continue;
    const gap = after.left - before.right;
    assert.ok(gap >= 3, `${what} : « ${before.text} » puis « ${after.text} » écartés de ${gap.toFixed(1)} px (3 au moins)`);
  }
}
/** Ticket 48 (favoris, glyphes) : la conversation du scénario par défaut, que les tests suivants supposent (fournisseur Capture). */
async function defaultScenario(): Promise<void> {
  setScenario(control, {});
  await post({ type: "newChat", draft: { text: "", images: [] } });
  await ready();
}
/** Ticket 48 (favoris) : les noms des lignes d'une liste de modèles (`within`), exactement ceux attendus. */
async function menuShows(within: string, expected: string[], what: string): Promise<void> {
  const names = async () => (await lookNow({ selector: `${within} .model-row .menu-row-name` })).map((row) => row.content);
  try {
    await waitFor(async () => (JSON.stringify(await names()) === JSON.stringify(expected) ? true : undefined), what, 5000);
  } catch {
    assert.deepEqual(await names(), expected, what);
  }
}
/**
 * Ticket 48 (finitions §23.2) : un écran de l'en-tête (Providers, Settings) par le menu « … », ou par son
 * icône tant que le menu n'existe pas.
 */
async function fromHeader(label: "Providers" | "Settings"): Promise<void> {
  const more = await lookNow({ selector: '.topbar button[aria-label="More"]' });
  if (more.length > 0) await userClicks("More");
  await userClicks(label);
}
/** Le thème de couleurs de VS Code, appliqué à la webview (classe de `body`). */
async function colorTheme(name: string, bodyClass: string): Promise<void> {
  await vscode.workspace.getConfiguration("workbench").update("colorTheme", name, vscode.ConfigurationTarget.Global);
  await waitFor(async () => ((await probe())?.theme.split(" ").includes(bodyClass) ? true : undefined), `thème ${name} (${bodyClass})`, 10_000);
}
/** Couleurs d'état de la direction du 23/11 (`docs/tickets/48-design.md`), par thème. */
const STATE_COLORS = {
  dark: {
    "--ya-work": "rgb(157, 184, 255)",
    "--ya-work-text": "rgb(157, 184, 255)",
    "--ya-wait": "rgb(232, 194, 122)",
    "--ya-wait-text": "rgb(232, 194, 122)",
    "--ya-done": "rgb(134, 211, 163)",
    "--ya-done-text": "rgb(158, 221, 182)",
    "--ya-error": "rgb(255, 138, 122)",
    "--ya-error-text": "rgb(255, 180, 168)",
  },
  light: {
    "--ya-work": "rgb(43, 69, 255)",
    "--ya-work-text": "rgb(43, 69, 255)",
    "--ya-wait": "rgb(255, 196, 0)",
    "--ya-wait-text": "rgb(138, 98, 0)",
    "--ya-done": "rgb(0, 163, 91)",
    "--ya-done-text": "rgb(0, 135, 75)",
    "--ya-error": "rgb(229, 54, 26)",
    "--ya-error-text": "rgb(196, 50, 26)",
  },
};
/** Les fonds et textes de yusAgent sont ceux du thème : `--ya-bg` = `--vscode-sideBar-background`, `--ya-text` = `--vscode-foreground`. */
async function assertThemeColors(selector: string, what: string): Promise<void> {
  const [item] = await look({ selector, colors: ["--ya-bg", "--vscode-sideBar-background", "--ya-text", "--vscode-foreground"] });
  const { colors } = item;
  assert.ok(colors["--vscode-sideBar-background"], `${what} : --vscode-sideBar-background posée par VS Code`);
  assert.equal(colors["--ya-bg"], colors["--vscode-sideBar-background"], `${what} : fond de yusAgent = fond de la barre latérale du thème`);
  assert.equal(colors["--ya-text"], colors["--vscode-foreground"], `${what} : texte de yusAgent = texte du thème`);
}

async function ready(): Promise<State> {
  return waitFor(async () => {
    const s = await state();
    return s.session?.kind === "open" && s.rendered ? s : undefined;
  }, "session ouverte et webview montée", 30_000);
}

type Turn = Extract<ChatState["entries"][number], { kind: "turn" }>;

/** Ticket 25 : les tours lancés par l'agent sur un avis `[bash-done]`. */
async function wakeTurns(): Promise<Turn[]> {
  return (await state()).chat.entries.filter((entry): entry is Turn => entry.kind === "turn" && entry.wake === "bash");
}

async function idle(): Promise<void> {
  await waitFor(async () => !(await state()).chat.busy, "tour fini");
}

async function shows(text: string, what: string): Promise<string> {
  return waitFor(async () => {
    const shown = (await probe())?.text;
    return shown?.includes(text) ? shown : undefined;
  }, what);
}

async function permissionsIs(value: string): Promise<void> {
  await waitFor(async () => {
    const s = (await state()).session;
    return s?.kind === "open" && permissionsOf(s.config) === value;
  }, `permissions = ${value}`);
}

/** PR 3, étape 3 : la boîte de permission de bout en bout (agent factice, scénario `accord`). */
async function permissionBox(): Promise<void> {
  const answered = (id: string) => received(control, lastPid()).filter((frame) => frame.id === id).length;
  // 1. Zone de message vide : la boîte prend le focus ; boutons grisés 1 s, sans relance par les frappes.
  // Ticket 31 : délais vérifiés sur l'état de la boîte (sonde), jamais sur l'horloge du test. Le clic
  // sur « Allow » et `y` sont joués dans l'appel même qui ouvre la boîte : ni l'un ni l'autre ne compte.
  await probeInput({ atBoxOpen: { click: "Allow", keys: ["y"] } });
  await post({ type: "send", text: "accord", images: [] });
  const box = await shows(BOX, "boîte de permission");
  for (const part of ["print('accord')", "Allow", "Decline"]) assert.ok(box.includes(part), `boîte : ${part}`);
  assert.equal((await state()).badge, 1, "badge sur l'icône de la vue");
  let seen = (await probe())!;
  assert.equal(seen.focused, "box", "zone de message vide : la boîte a le focus");
  assert.deepEqual(seen.box?.click, { name: "Allow", disabled: true }, "clic à l'ouverture : bouton grisé");
  assert.deepEqual(seen.box?.keys, [{ key: "y", armed: false, result: "ignored" }], "y à l'ouverture : fenêtre de calme, rien");
  assert.equal(answered("ya-permission-2"), 0, "ni le clic grisé ni y n'ont répondu");
  // Une frappe relance la fenêtre des touches, pas le délai des boutons : `a` puis `y` dans le même
  // appel, `y` tombe dans la fenêtre que `a` vient de relancer.
  seen = (await probeInput({ keys: ["a", "y"] }))!;
  assert.deepEqual(seen.box?.keys.slice(-1), [{ key: "y", armed: false, result: "ignored" }], "y juste après une frappe : rien");
  assert.ok(seen.text.includes(BOX), "boîte toujours ouverte");
  assert.ok(seen.box!.keysReadyAt > seen.box!.buttonsReadyAt, "la frappe a repoussé les touches au-delà des boutons");
  // Les boutons deviennent actifs à leur délai, malgré les frappes ; `y` juste après une frappe, encore rien.
  await waitFor(async () => (await probe())?.box?.buttonsReady, "boutons prêts (état de la boîte)");
  seen = (await probeInput({ keys: ["a", "y"] }))!;
  assert.deepEqual(
    seen.boxButtons.map((button) => button.disabled),
    [false, false],
    "boutons actifs 1 s après l'ouverture, malgré les frappes",
  );
  assert.deepEqual(seen.box?.keys.slice(-1), [{ key: "y", armed: false, result: "ignored" }], "y juste après une frappe, boutons actifs : rien");
  await sleep(1_100);
  assert.ok((await probeInput({ keys: ["Enter"] }))?.text.includes(BOX), "Entrée : jamais une réponse");
  await sleep(1_100);
  assert.ok((await probeInput({ focus: "none", keys: ["y"] }))?.text.includes(BOX), "y sans le focus : rien");
  assert.equal(answered("ya-permission-2"), 0, "aucune réponse partie");
  await probeInput({ focus: "box", keys: ["y"] });
  await idle();
  assert.deepEqual(received(control, lastPid()).find((frame) => frame.id === "ya-permission-2"), {
    jsonrpc: "2.0",
    id: "ya-permission-2",
    result: { outcome: { outcome: "selected", optionId: "allow-once" } },
  });
  const done = await shows("autorisée", "la cellule a tourné");
  assert.ok(!done.includes(BOX), "boîte fermée après la réponse");
  assert.equal((await state()).badge, undefined, "badge retiré");
  // 2. Esc refuse ; l'étape dit « declined » (le tour s'arrête, D7). C3 : en Details, pas de repli.
  await post({ type: "send", text: "accord", images: [] });
  await shows(BOX, "deuxième demande");
  await sleep(1_100);
  await probeInput({ focus: "box", keys: ["Escape"] });
  await idle();
  assert.deepEqual(received(control, lastPid()).find((frame) => frame.id === "ya-permission-3")?.result, {
    outcome: { outcome: "selected", optionId: "reject-once" },
  });
  await look({ selector: ".ya-steps.is-details .ya-step.is-declined .ya-step-detail", text: "declined" });
  // 3. Zone de message non vide : le focus y reste ; le bouton « Decline » (ticket 48), actif après 1 s, refuse.
  assert.equal((await probeInput({ type: "brouillon en cours" }))?.focused, "composer");
  await post({ type: "send", text: "accord", images: [] });
  await shows(BOX, "troisième demande");
  assert.equal((await probe())?.focused, "composer", "zone de message non vide : le focus ne bouge pas");
  await sleep(1_100);
  await probeInput({ click: "Decline" });
  await idle();
  assert.deepEqual(received(control, lastPid()).find((frame) => frame.id === "ya-permission-4")?.result, {
    outcome: { outcome: "selected", optionId: "reject-once" },
  });
  await probeInput({ type: "" });
}

const tests: [string, () => Promise<void>][] = [
  [
    "vue de la barre latérale : trames du fixture, CSP stricte, texte streamé affiché",
    async () => {
      // Ticket 30 : l'agent factice ouvre en auto par défaut (C7) ; les boîtes de permission ci-dessous, en manuel.
      setScenario(control, { permissions: "manual" });
      await vscode.commands.executeCommand("yusagent.open");
      const view = await ready();
      const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(view.html)?.[1] ?? "";
      const directives = Object.fromEntries(
        csp.split("; ").map((part) => {
          const [name, ...sources] = part.split(" ");
          return [name, sources];
        }),
      );
      assert.deepEqual(Object.keys(directives), ["default-src", "style-src", "font-src", "img-src", "script-src"]);
      assert.deepEqual(directives["default-src"], ["'none'"]);
      const resources = directives["style-src"];
      assert.ok(
        resources.length > 0 && resources.every((source: string) => source === "'self'" || /^https:\/\/\*\.vscode-cdn\.net$/.test(source)),
        `sources des ressources : ${resources.join(" ")}`,
      );
      for (const name of ["style-src", "font-src", "img-src"]) assert.deepEqual(directives[name], resources);
      assert.match(directives["script-src"][0], /^'nonce-[A-Za-z0-9+/=]+'$/);
      assert.doesNotMatch(csp, /unsafe-|data:|blob:|(^|\s)\*(\s|;|$)/);
      console.log(`CSP : ${csp.replace(/'nonce-[^']+'/, "'nonce-…'")}`);
      assert.equal(starts(control).at(-1)!.cwd, workspace, "processus lancé dans le workspace");
      // Réglages, historique : rien ne part à l'ouverture. Ticket 40 (X5) : la liste des fournisseurs, oui.
      // Ticket 43 (PR 4) : `_yus/kernel/watch` aussi (vue visible), notification sans réponse, ordre libre.
      await waitFor(() => received(control, lastPid()).length >= 4, "trames de l'ouverture");
      assert.deepEqual(
        received(control, lastPid()).map((frame) => frame.method).sort(),
        ["_yus/kernel/watch", "_yus/providers/list", "initialize", "session/new"],
      );
      await post({ type: "send", text: "bonjour", images: [] });
      await idle();
      // Ticket 43 (PR 4) : la notification `_yus/kernel/watch` de la vue n'est pas dans le fixture du protocole.
      const acpFrames = received(control, lastPid()).filter((frame) => frame.method !== "_yus/kernel/watch");
      assert.deepEqual(normalize(acpFrames, { cwd: workspace, sessionId: "fake-session-1", prompt: "bonjour" }), fixtureFrames());
      const shown = await shows("Bonjour", "texte streamé affiché");
      assert.ok(shown.includes("bonjour"), "message de l'utilisateur affiché");
      assert.ok(!shown.includes(AUTO_BADGE) && !shown.includes(OLD_BANNER), "ni étiquette ni bandeau en manuel");
      // PR 3, défauts 1 et 2 : aucun « Unharnessed » visible. Ticket 43 (PR 4) : panneau du kernel servi,
      // vide tant que l'agent n'a ni commande ni variable : aucune pastille (ses titres, repliés, restent
      // dans `innerText`).
      assert.doesNotMatch(shown, /unharnessed/i);
      assert.deepEqual((await state()).kernel, { commands: [], variables: [] }, "panneau du kernel vide");
      assert.equal((await probe())?.input, "Ask yusAgent");
    },
  ],
  [
    "Arrêter : boîte ouverte, session/cancel puis cancelled, boîte fermée",
    async () => {
      await post({ type: "send", text: "lent", images: [] });
      await shows(BOX, "boîte de permission");
      // PR 3, défaut 3 : la carte attend l'accord, elle ne tourne pas. Ticket 48 (PR C, C1) : en Simple,
      // l'étape de la ligne dit « Waiting for you » (« Awaiting permission » reste en Details).
      // Variante A (13/12) : « waiting for you », icône à la couleur d'attente.
      const waiting = await shows("waiting for you", "étape en attente d'accord");
      const [pendingIcon] = await look({ selector: ".ya-step.is-waiting .ya-step-icon", style: ["color"], colors: ["--ya-wait-text"] });
      assert.equal(pendingIcon.style.color, pendingIcon.colors["--ya-wait-text"], "icône de l'étape en attente à la couleur d'attente");
      // Ticket 43 (PR 4) : sans le titre du panneau du kernel replié (« Running servers », `Kernel.tsx`).
      assert.ok(!waiting.replaceAll("Running servers", "").includes("Running"), "pas de « Running » avant l'accord");
      await post({ type: "cancel" });
      await idle();
      const frames = received(control, lastPid());
      const cancel = frames.findIndex((frame) => frame.method === "session/cancel");
      const answer = frames.findIndex((frame) => frame.id === "ya-permission-1");
      assert.ok(cancel >= 0 && answer > cancel, "session/cancel puis la réponse");
      assert.deepEqual(frames[answer], { jsonrpc: "2.0", id: "ya-permission-1", result: { outcome: { outcome: "cancelled" } } });
      // C2 : le tour arrêté replie sa ligne ; on la déplie.
      await userClicks("See 1 step"); // retour 4 du contrôle de C2 : singulier sans « the »
      const after = await shows("not run", "carte jamais lancée après Arrêter");
      assert.ok(!after.includes(BOX), "boîte fermée");
      assert.ok(!after.includes("Demande d'autorisation"), "plus de ligne d'attente");
    },
  ],
  [
    "tour lancé par l'agent (ticket 25) : turnStart du pont, fermé sur responseBoundary, message suivant envoyé tout de suite",
    async () => {
      await post({ type: "send", text: "réveil", images: [] });
      await waitFor(async () => (await wakeTurns()).at(-1)?.state === "done", "tour de réveil fini sur sa frontière");
      await shows("réveil fini", "contenu du réveil");
      await idle();
      const prompts = () => received(control, lastPid()).filter((frame) => frame.method === "session/prompt").length;
      const before = prompts();
      await post({ type: "send", text: "bonjour", images: [] });
      await waitFor(() => prompts() === before + 1, "session/prompt envoyé tout de suite", 2_000);
      await shows("Bonjour", "réponse au message suivant");
      await idle();
    },
  ],
  [
    "Stop pendant un réveil (ticket 25, T4) : session/cancel, tour arrêté, réveil suivant affiché",
    async () => {
      await post({ type: "send", text: "réveil-lent", images: [] });
      await shows("réveil en cours", "réveil en cours");
      assert.ok((await state()).chat.busy, "panneau occupé pendant le réveil");
      await post({ type: "cancel" });
      await shows("second réveil", "réveil suivant");
      await idle();
      assert.deepEqual(
        (await wakeTurns()).slice(-2).map((turn) => turn.state),
        ["cancelled", "done"],
      );
      assert.ok(received(control, lastPid()).some((frame) => frame.method === "session/cancel"), "session/cancel envoyé");
    },
  ],
  [
    "boîte de permission (PR 3, étape 3) : code, badge, touches (calme de 1 s, focus, jamais Entrée), refus",
    async () =>
      inDetails(async () => {
        try {
          await permissionBox();
        } finally {
          // Une demande restée ouverte bloquerait les tests suivants (tour sans fin).
          if ((await state()).chat.busy) {
            await post({ type: "cancel" });
            await idle();
          }
        }
      }),
  ],
  [
    "diffs (PR 3, étape 4 ; C3) : en Details, le diff en ligne sous l'étape (« Diff »), vscode.diff par « See », aucun « Revert » ni « Undo » sur l'étape (Q-C3-3)",
    async () =>
      inDetails(async () => {
        const a = join(workspace, "a.txt");
        writeFileSync(a, "un\ndeux\ntrois\n");
        await post({ type: "send", text: "diff", images: [] });
        await idle();
        const edits = async () => {
          for (const entry of (await state()).chat.entries) {
            if (entry.kind !== "turn") continue;
            const tool = entry.items.find((item) => item.kind === "tool" && item.id === "call-d");
            if (tool?.kind === "tool") return tool.edits;
          }
          return undefined;
        };
        await waitFor(async () => (await edits())?.every((edit) => edit.revert?.state === "ready"), "avant retrouvé, diff possible");
        assert.equal((await probe())?.visibleInert, 0, "aucun bloc inerte affiché");
        // Le dernier tour de la conversation (le test suit d'autres tours) ; un clic vise le dernier bouton de la page.
        const step = ".ya-steps.is-details .ya-step:last-of-type";
        const title = (await look({ selector: `${step} .ya-step-title` })).at(-1)!;
        assert.equal(title.content, "edit a.txt, neuf.txt");
        // Tour fini : le diff en ligne est fermé ; « Diff » l'ouvre.
        assert.equal((await lookNow({ selector: ".ya-steps.is-details .ya-step-diff" })).length, 0, "diff fermé, le tour fini");
        assert.equal((await probeInput({ userClick: "Diff", within: step }))?.clicked, "clicked");
        const [diff] = await look({ selector: ".ya-steps.is-details .ya-step-diff" });
        for (const part of ["DEUX", "nouveau"]) assert.ok(diff.content.includes(part), `diff en ligne : ${part}`);
        // Retour 3 du contrôle de C3 : un en-tête discret par fichier (nom, +a −b), plus de « … » entre les blocs.
        const heads = await look({ selector: ".ya-steps.is-details .ya-step-diff .ya-diff-file", style: ["color"], colors: ["--ya-faint"] }, 2);
        assert.deepEqual(heads.map((head) => head.content), ["a.txt +1 −1", "neuf.txt +1"]);
        assert.equal(heads[0].style.color, heads[0].colors["--ya-faint"], "en-tête discret (--ya-faint)");
        assert.equal(diff.text.includes("…"), false, "plus de « … » entre les fichiers");
        assert.equal((await lookNow({ selector: `.ya-steps button`, text: "Revert" })).length, 0, "pas de « Revert »");
        assert.equal((await lookNow({ selector: `.ya-steps button`, text: "Undo" })).length, 0, "pas d'« Undo » sur l'étape");
        // « See » : vscode.diff de la cellule, comme en Simple, un par fichier. Retour 6 du contrôle de C3 :
        // une étape à plusieurs fichiers ouvre chacun dans son onglet, pas dans l'onglet d'aperçu.
        assert.equal((await probeInput({ userClick: "See", within: step }))?.clicked, "clicked");
        const diffs = () =>
          vscode.window.tabGroups.all
            .flatMap((group) => group.tabs)
            .filter((tab) => tab.input instanceof vscode.TabInputTextDiff && tab.input.original.scheme === "yusagent-diff");
        const tabs = await waitFor(() => (diffs().length >= 2 ? diffs() : undefined), "deux onglets de diff (a.txt et neuf.txt)");
        assert.ok(tabs.every((tab) => !tab.isPreview), "aucun onglet d'aperçu");
        const texts = async (uri: vscode.Uri) => (await vscode.workspace.openTextDocument(uri)).getText();
        const expected: Record<string, [string, string]> = { "a.txt": ["un\ndeux\ntrois\n", "un\nDEUX\ntrois\n"], "neuf.txt": ["", "nouveau\n"] };
        const seen: string[] = [];
        for (const tab of tabs) {
          const input = tab.input as vscode.TabInputTextDiff;
          const name = input.modified.path.slice(input.modified.path.lastIndexOf("/") + 1);
          assert.ok(name in expected, `diff d'un fichier de l'étape : ${name}`);
          assert.deepEqual([await texts(input.original), await texts(input.modified)], expected[name], `avant et après de ${name}`);
          seen.push(name);
        }
        assert.deepEqual(seen.sort(), ["a.txt", "neuf.txt"]);
        await vscode.commands.executeCommand("workbench.action.closeAllEditors");
        await vscode.commands.executeCommand("yusagent.open");
      }),
  ],
  [
    "cartes (PR 3, étape 2 ; C3) : en Details, cellule qui lance puis modifie en deux étapes (« $ false · exit 1 », « edit src/a.py, neuf.txt · +3 −1 »), code entier par « Code », cellule refusée",
    async () =>
      inDetails(async () => {
        await post({ type: "send", text: "carte", images: [] });
        await idle();
        const titles = (await look({ selector: ".ya-steps.is-details .ya-step-title" }, 2)).slice(-2);
        assert.deepEqual(titles.map((title) => title.content), ["$ false", "edit src/a.py, neuf.txt"]);
        const details = (await look({ selector: ".ya-steps.is-details .ya-step-detail" }, 2)).slice(-2);
        assert.deepEqual(details.map((detail) => detail.content), ["exit 1 · <1 s", "+3 −1"]);
        assert.equal((await probeInput({ userClick: "Code", within: ".ya-steps.is-details .ya-step.is-error" }))?.clicked, "clicked");
        const [code] = await look({ selector: ".ya-step.is-error .ya-step-code" });
        assert.ok(code.content.includes("await bash('false')") && code.content.includes("await edit('neuf.txt'"), "le code entier de la cellule");
        await post({ type: "send", text: "refus", images: [] });
        await idle();
        const declined = (await look({ selector: ".ya-steps.is-details .ya-step.is-declined .ya-step-title" })).at(-1)!;
        assert.equal(declined.content, "$ rm -rf build");
        await look({ selector: ".ya-step.is-declined .ya-step-detail", text: "declined" });
      }),
  ],
  [
    "sélecteurs : modèle affiché, set_config_option seulement sur un changement",
    async () => {
      await shows("Model A", "modèle affiché");
      const count = () => received(control, lastPid()).filter((frame) => frame.method === "session/set_config_option").length;
      assert.equal(count(), 0, "rien à l'ouverture (E7)");
      await post({ type: "setConfig", configId: "thought_level", value: "xhigh" });
      await waitFor(async () => {
        const s = (await state()).session;
        return s?.kind === "open" && s.config.effort?.current === "xhigh";
      }, "effort changé");
      // L'état change avant l'envoi (affichage optimiste d'Unharnessed) : attendre la trame.
      await waitFor(() => count() === 1, "set_config_option reçu");
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.equal(count(), 1, "une seule trame pour un changement");
    },
  ],
  [
    "ticket 48 (glyphes, §22.8) : le glyphe du fournisseur, sans initiale, dans la pastille du modèle (13u), le menu et Providers (17 px), à la couleur de la planche en sombre et en clair",
    async () => {
      setScenario(control, { models: "catalogue" });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      try {
        for (const [name, bodyClass, color] of [
          ["Default Dark Modern", "vscode-dark", "rgb(224, 137, 107)"],
          ["Default Light Modern", "vscode-light", "rgb(172, 106, 84)"],
        ] as const) {
          await colorTheme(name, bodyClass);
          const [mark] = await look({ selector: ".composer-bar .chip .logo", style: ["color"] });
          assert.equal(mark.content, "", `${name} : pas d'initiale dans la pastille`);
          assert.equal(mark.style.color, color, `${name} : la couleur d'Anthropic (planche, Q-L5 en clair)`);
          const [glyph] = await look({ selector: ".composer-bar .chip .logo svg", style: ["width", "height"] });
          await assertScaled(glyph.style.width, 13, `${name} : largeur du glyphe de la pastille (13u)`);
          await assertScaled(glyph.style.height, 13, `${name} : hauteur du glyphe de la pastille (13u)`);
        }
      } finally {
        await colorTheme("Default Dark Modern", "vscode-dark");
      }
      await userClicks("Claude Opus 4.5");
      try {
        // Les favoris : le glyphe dans l'en-tête de chaque fournisseur ; « All models… » : sur chaque ligne.
        const heads = await look({ selector: ".menu .model-group .logo" }, 2);
        for (const head of heads) assert.equal(head.content, "", "pas d'initiale dans les en-têtes du menu");
        await look({ selector: ".menu .model-group .logo svg" }, heads.length);
        await userClicks("All models…");
        const badges = await look({ selector: ".menu .model-row .model-badge" }, 6);
        for (const badge of badges) assert.equal(badge.content, "", "pas d'initiale dans « All models… »");
        await look({ selector: ".menu .model-row .model-badge svg" }, badges.length);
      } finally {
        await probeInput({ keys: ["Escape"] });
        await probeInput({ keys: ["Escape"] });
      }
      await fromHeader("Providers");
      try {
        const marks = await look({ selector: ".ya-settings .badge .logo", style: ["color"] }, 4);
        for (const mark of marks) assert.equal(mark.content, "", "pas d'initiale dans Providers");
        const glyphs = await look({ selector: ".ya-settings .badge .logo svg", style: ["width", "height"] }, marks.length);
        for (const glyph of glyphs) assert.deepEqual([glyph.style.width, glyph.style.height], ["17px", "17px"], "17 px dans le rond (planche)");
      } finally {
        await userClicks("Back");
        await defaultScenario();
      }
    },
  ],
  [
    "ticket 48 (favoris, §22.9) : favoris groupés par fournisseur, modèle actif gardé, « All models… » ; l'étoile n'écrit que le changement dans yusagent.favoriteModels ; Échap revient aux favoris",
    async () => {
      const setting = () => vscode.workspace.getConfiguration("yusagent").inspect("favoriteModels")?.globalValue;
      await vscode.workspace.getConfiguration("yusagent").update("favoriteModels", undefined, vscode.ConfigurationTarget.Global);
      setScenario(control, { models: "catalogue" });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await userClicks("Claude Opus 4.5");
      try {
        await menuShows(".menu", ["Claude Opus 5.5", "Claude Sonnet 5.5", "Claude Opus 4.5", "GPT-6.2 Sol"], "favoris, modèle actif compris, son groupe en tête");
        assert.deepEqual(
          (await look({ selector: ".menu .model-group-name" }, 2)).map((head) => head.content),
          ["Anthropic", "ChatGPT Plus/Pro (Codex Subscription)"],
          "un en-tête par fournisseur",
        );
        await userClicks("All models…");
        await menuShows(
          ".menu",
          ["Claude Opus 5.5", "Claude Sonnet 5.5", "Claude Opus 4.5", "Model A", "GPT-6.2 Sol", "GPT-5.1"],
          "tout le catalogue",
        );
        await userClicks("Add GPT-5.1 to favorites", "Remove Claude Sonnet 5.5 from favorites");
        await waitFor(() => (JSON.stringify(setting()) === JSON.stringify({ added: ["openai-codex/gpt-5.1"], removed: ["anthropic/claude-sonnet-5-5"] }) ? true : undefined), "réglage : les deux changements seulement", 5000);
        await probeInput({ keys: ["Escape"] });
        await menuShows(".menu", ["Claude Opus 5.5", "Claude Opus 4.5", "GPT-6.2 Sol", "GPT-5.1"], "Échap : retour aux favoris, mis à jour");
        await userClicks("All models…", "Favorites");
        await menuShows(".menu", ["Claude Opus 5.5", "Claude Opus 4.5", "GPT-6.2 Sol", "GPT-5.1"], "« Favorites » : retour aux favoris");
      } finally {
        await probeInput({ keys: ["Escape"] });
        await vscode.workspace.getConfiguration("yusagent").update("favoriteModels", undefined, vscode.ConfigurationTarget.Global);
        await defaultScenario();
      }
    },
  ],
  [
    "ticket 48 (contrôle du 14/12) : le glyphe sur chaque ligne des favoris ; les modalités en icônes grises, écartées du nom, « Input: … » en infobulle et pour les lecteurs d'écran seulement",
    async () => {
      setScenario(control, { models: "catalogue" });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await userClicks("Claude Opus 4.5");
      try {
        await menuShows(".menu", ["Claude Opus 5.5", "Claude Sonnet 5.5", "Claude Opus 4.5", "GPT-6.2 Sol"], "vue des favoris");
        await look({ selector: ".menu .model-row .model-badge .logo svg" }, 4);
        assert.deepEqual(await lookNow({ selector: ".menu .model-row .spec-label" }), [], "pas de libellé « Input » à l'écran");
        const [inputs] = await look({ selector: ".menu .model-row .spec-inputs", attrs: ["title"], style: ["color"], colors: ["--ya-faint"] });
        assert.equal(inputs.attrs.title, "Input: text", "infobulle des modalités");
        assert.equal(inputs.style.color, inputs.colors["--ya-faint"], "modalités en gris (--ya-faint)");
        const [hidden] = await lookAll({ selector: ".menu .model-row .spec-inputs .ya-sr-only" });
        assert.equal(hidden.content, "Input: text", "texte pour les lecteurs d'écran");
        assert.ok(hidden.rect.width <= 1 && hidden.rect.height <= 1, `texte masqué à l'écran : ${JSON.stringify(hidden.rect)}`);
        const [main] = await look({ selector: ".menu .model-row .menu-row-main" });
        const [title, specs] = main.children;
        assert.ok(title && specs, `nom et modalités : ${JSON.stringify(main.children)}`);
        const gap = specs.left - title.right;
        assert.ok(gap >= 6, `modalités écartées du nom de ${gap.toFixed(1)} px (6 au moins)`);
      } finally {
        await probeInput({ keys: ["Escape"] });
        await defaultScenario();
      }
    },
  ],
  [
    "ticket 48 (favoris, Q-F3) : le modèle de résumé (auxiliaryModel) prend le même sélecteur à favoris et « All models… »",
    async () => {
      setScenario(control, { models: "catalogue" });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await fromHeader("Settings");
      await userClicks("General", "Summary model");
      try {
        await menuShows(".setting-models", ["Same as the chat model", "Claude Opus 5.5", "Claude Sonnet 5.5", "GPT-6.2 Sol"], "favoris de Settings");
        await look({ selector: ".setting-models .model-all", text: "All models…" });
      } finally {
        await userClicks("Back");
        await defaultScenario();
      }
    },
  ],
  [
    "authentification (ticket 40, X5, test 12) : texte fixe avec le nom du fournisseur, bouton « Open Providers » vers l'écran Providers",
    async () => {
      await post({ type: "send", text: "auth", images: [] });
      await idle();
      const shown = await shows("Not signed in to Capture, or the sign-in has expired.", "texte fixe avec le fournisseur");
      assert.ok(!shown.includes("/login") && !/terminal/i.test(shown), "plus de renvoi au terminal");
      await userClicks("Open Providers");
      await shows("ChatGPT Plus/Pro", "écran Providers");
      await userClicks("Back");
    },
  ],
  [
    "Providers (ticket 40, X5, test 9) : sans fournisseur connecté, la puce « Connect a provider » mène à l'écran ; bouton Providers visible",
    async () => {
      setScenario(control, { providers: "none" });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await userClicks("Connect a provider");
      const screen = await shows("Sign in with a subscription", "écran Providers, rien de connecté");
      assert.ok(screen.includes("ChatGPT Plus/Pro"), "ligne ChatGPT");
      await userClicks("Back");
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await fromHeader("Providers");
      await shows("Capture", "écran Providers par le bouton");
      await userClicks("Back");
    },
  ],
  [
    "Providers (ticket 40, X5, test 11) : pas d'écran Local ; lignes Anthropic par clé et Claude par abonnement (décision 5 annulée)",
    async () => {
      await fromHeader("Providers");
      const screen = await shows("ChatGPT Plus/Pro", "écran Providers");
      assert.ok(screen.includes("Anthropic"), "ligne Anthropic par clé");
      assert.ok(screen.includes("Anthropic (Claude Pro/Max)"), "ligne Claude par abonnement");
      assert.ok(!screen.split("\n").some((line) => line.trim() === "Local"), "pas de section Local");
      assert.ok(!screen.includes("Add a local model"), "pas d'ajout de modèle local");
      await userClicks("Back");
    },
  ],
  [
    "login (ticket 40, X5, test 10) : écran SignIn, « Open » envoie login_open, Cancel envoie login_cancel",
    async () => {
      const sent = (method: string) => received(control, lastPid()).filter((frame) => frame.method === method);
      await fromHeader("Providers");
      await shows("ChatGPT Plus/Pro", "écran Providers");
      await userClicks("ChatGPT Plus/Pro");
      await shows("Sign in with your browser", "écran SignIn");
      assert.deepEqual(sent("_yus/providers/login").map((frame) => frame.params), [{ providerId: "openai-codex" }]);
      await userClicks("Open the sign-in page");
      await waitFor(() => sent("_yus/providers/login_open").length === 1, "login_open envoyée");
      await userClicks("Cancel");
      await waitFor(() => sent("_yus/providers/login_cancel").length === 1, "login_cancel envoyée");
      await shows("ChatGPT Plus/Pro", "retour à l'écran Providers");
      await userClicks("Back");
    },
  ],
  [
    "écran Providers stylé (ticket 40, X5) : initiale du badge à part du nom, nom et statut sur deux lignes ; SignIn avec son indicateur d'attente",
    async () => {
      await fromHeader("Providers");
      try {
        const screen = await shows("ChatGPT Plus/Pro", "écran Providers");
        const lines = screen.split("\n").map((line) => line.trim());
        // Le badge (`.badge`, initiale dans `.logo`) est un bloc à part : sinon « AAnthropic », « CChatGPT ».
        assert.ok(
          lines.includes("ChatGPT Plus/Pro (Codex Subscription)") && lines.includes("Anthropic (Claude Pro/Max)"),
          `initiale collée au nom : ${JSON.stringify(lines.filter((line) => /ChatGPT|Claude/.test(line)))}`,
        );
        assert.ok(
          lines.includes("Capture") && lines.includes("Connected with a saved API key"),
          `nom et statut sur une ligne : ${JSON.stringify(lines.filter((line) => line.includes("Capture")))}`,
        );
        await userClicks("ChatGPT Plus/Pro");
        try {
          await shows("Sign in with your browser", "écran SignIn");
          const spinners = (await probe())?.spinners ?? [];
          assert.ok(
            spinners.some((spinner) => spinner.width >= 8 && spinner.height >= 8),
            `indicateur d'attente invisible : ${JSON.stringify(spinners)}`,
          );
        } finally {
          await userClicks("Cancel");
          await shows("ChatGPT Plus/Pro", "retour à l'écran Providers");
        }
      } finally {
        await userClicks("Back");
      }
    },
  ],
  [
    "plantage : pas de relance automatique, Restart reprend",
    async () => {
      const before = starts(control).length;
      await post({ type: "send", text: "crash", images: [] });
      await waitFor(async () => (await state()).agent.kind === "failed", "arrêt");
      await shows("Agent stopped", "état arrêté");
      await new Promise((resolve) => setTimeout(resolve, 500));
      assert.equal(starts(control).length, before, "aucune relance automatique");
      await post({ type: "restartAgent" });
      await ready();
      assert.equal(starts(control).length, before + 1);
    },
  ],
  [
    "étiquette D4 (ticket 30) : auto par défaut comme le pont, étiquette discrète sans bandeau ; manuel sans étiquette, puis config_option_update",
    async () => {
      // Sans réglage, l'agent factice ouvre en auto, comme le pont (C7).
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await permissionsIs("auto");
      const shown = await shows(AUTO_BADGE, "étiquette");
      assert.ok(!shown.includes(OLD_BANNER), "plus de bandeau d'alerte");
      setScenario(control, { permissions: "manual" });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await permissionsIs("manual");
      await waitFor(async () => (await probe())?.text.includes(AUTO_BADGE) === false, "pas d'étiquette en manuel");
      await post({ type: "send", text: "auto", images: [] });
      await permissionsIs("auto");
      await shows(AUTO_BADGE, "étiquette après config_option_update");
    },
  ],
  [
    "réglages (ticket 31, X3) : bouton Settings, onglets General, MCP et Skills sans Instructions ni Images ni « restart », écran lu à son ouverture seulement",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      // Ticket 40 (X5) : les trames de cet écran ; `_yus/providers/list` part à l'ouverture (puce « Connect a provider »).
      const screenFrames = () =>
        received(control, lastPid()).filter((frame) => /^_yus\/(settings|skills|mcp)\//.test(String(frame.method ?? "")));
      await sleep(300);
      assert.deepEqual(screenFrames(), [], "rien lu avant l'ouverture de l'écran (E7)");
      // L'onglet ouvert, sans dépendre de celui où un test précédent a laissé l'écran.
      await fromHeader("Settings");
      await userClicks("General");
      const general = await shows("Compaction", "onglet General");
      for (const label of ["General", "MCP", "Skills", "Retries", "Switching providers", "Usage limits"]) {
        assert.ok(general.includes(label), `${label} affiché`);
      }
      for (const absent of ["Instructions", "Image model", "Block images"]) assert.ok(!general.includes(absent), `${absent} absent`);
      assert.ok(!/restart/i.test(general), "aucun texte « restart »");
      await waitFor(
        () => ["_yus/settings/get", "_yus/skills/list", "_yus/mcp/list"].every((method) => screenFrames().some((frame) => frame.method === method)),
        "écran lu à son ouverture",
      );
      await userClicks("Skills");
      const skills = await shows("Changes reach the agent with your next message.", "texte de l'onglet Skills (C3)");
      assert.ok(!/restart/i.test(skills), "aucun « restart » dans Skills");
      await userClicks("MCP");
      const mcp = await shows("Your servers", "onglet MCP");
      assert.ok(mcp.includes("Changes reach the agent with your next message."), "texte de l'onglet MCP (C3)");
      // Ticket 40 (X5, décision 8) : le catalogue n'est plus masqué (C4) ; test 13 plus bas.
      await userClicks("Back");
    },
  ],
  [
    "catalogue MCP (ticket 40, X5, test 13) : Marketplace visible, Add ouvre le formulaire de jeton, _yus/mcp/set_token part",
    async () => {
      // L'onglet MCP directement : l'écran rouvre le dernier onglet ouvert.
      await fromHeader("Settings");
      await userClicks("MCP");
      try {
        const mcp = await shows("Marketplace", "catalogue");
        assert.ok(mcp.includes("Linear") && mcp.includes("Zoom"), "services du catalogue");
        // Le dernier « Add » de la page : Zoom (A à Z), le service ajouté par jeton.
        await userClicks("Add");
        await shows("Zoom token", "formulaire de jeton");
        await post({ type: "mcpSetToken", id: "zoom", token: "zoom-x5-e2e" });
        await waitFor(
          () => received(control, lastPid()).some((frame) => frame.method === "_yus/mcp/set_token" && (frame.params as { id?: string }).id === "zoom"),
          "_yus/mcp/set_token envoyée",
        );
      } finally {
        // Même en échec : l'écran fermé, les tests suivants partent de la conversation.
        await userClicks("Back");
      }
    },
  ],
  [
    "réglages stylés (ticket 31) : libellé séparé de sa description ; interrupteur de taille visible, état lisible",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      // L'onglet ouvert est gardé par l'app (le cas précédent finit sur MCP) : General, par un clic.
      await fromHeader("Settings");
      await userClicks("General");
      try {
        const general = await shows("Compaction", "onglet General");
        // Le texte affiché (`innerText`) suit la mise en page : libellé et description sur deux lignes.
        assert.ok(!general.includes("Compact automaticallyBefore"), "libellé collé à sa description");
        assert.ok(general.includes("Compact automatically\nBefore the context is full."), "libellé puis description, séparés");
        const retry = async () => (await probe())?.switches.find((item) => item.label === "Retry failed requests");
        // Allumé : le défaut du pont (C1), dans l'agent factice comme dans le binaire.
        const on = await waitFor(async () => {
          const found = await retry();
          return found?.checked ? found : undefined;
        }, "« Retry failed requests » allumé");
        assert.ok(on.width >= 24 && on.height >= 14, `interrupteur de taille visible : ${on.width}×${on.height}`);
        await userClicks("Retry failed requests");
        // Éteint : son fond et la place de son bouton changent (état lisible, pas seulement annoncé).
        await waitFor(async () => {
          const off = await retry();
          return off && !off.checked && off.background !== on.background && off.knobLeft !== on.knobLeft;
        }, `état lisible : fond ou bouton inchangés (allumé : ${on.background}, bouton à ${on.knobLeft})`);
        await userClicks("Retry failed requests");
      } finally {
        // Retour au chat même en cas d'échec : les cas suivants partent de lui.
        await probeInput({ userClick: "Back" });
      }
    },
  ],
  [
    "skills (ticket 31) : skill créé puis message, ligne au-dessus du message ; interrupteur → _yus/skills/set, ligne du retrait",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      // Le premier prompt construit la session : ce que le modèle sait part de là.
      await post({ type: "send", text: "bonjour", images: [] });
      await idle();
      await post({ type: "createSkill", name: "demo-e2e", description: "Demo skill." });
      await waitFor(() => received(control, lastPid()).some((frame) => frame.method === "_yus/skills/create"), "_yus/skills/create reçu");
      await post({ type: "send", text: "x3 un", images: [] });
      await idle();
      const added = "Skills updated: added demo-e2e. Sent to the agent.";
      const text = await shows(added, "ligne de l'ajout");
      assert.ok(text.indexOf(added) < text.indexOf("x3 un"), "au-dessus du message");
      assert.deepEqual(noticesOf((await state()).chat.entries.at(-1)), [added]);
      await fromHeader("Settings");
      await userClicks("Skills", "Use demo-e2e");
      await waitFor(
        () => received(control, lastPid()).some((frame) => frame.method === "_yus/skills/set" && (frame.params as { enabled?: boolean }).enabled === false),
        "_yus/skills/set reçu",
      );
      await userClicks("Back");
      await post({ type: "send", text: "x3 deux", images: [] });
      await idle();
      await shows("Skills updated: removed demo-e2e. Sent to the agent.", "ligne du retrait");
    },
  ],
  [
    "permissions (ticket 31, C5, C6) : menu sur l'étiquette, libellés du pont, set_config_option seulement sur un changement, étiquette manual",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await permissionsIs("auto");
      const sets = () => received(control, lastPid()).filter((frame) => frame.method === "session/set_config_option");
      await userClicks(AUTO_BADGE);
      const menu = await shows("Ask before each tool call", "menu des permissions");
      assert.ok(menu.includes("Run tool calls without asking (no sandbox)"), "les deux libellés du pont");
      // La valeur courante : rien ne part.
      await userClicks("Run tool calls without asking (no sandbox)");
      await sleep(300);
      assert.equal(sets().length, 0, "rien pour la valeur courante");
      await userClicks(AUTO_BADGE, "Ask before each tool call");
      await permissionsIs("manual");
      await waitFor(() => sets().length === 1, "set_config_option reçu");
      assert.deepEqual(sets()[0].params, { sessionId: "fake-session-1", configId: "permissions", value: "manual" });
      const shown = await shows(MANUAL_LABEL, "étiquette manual");
      assert.ok(!shown.includes(AUTO_BADGE), "plus d'étiquette auto");
      await userClicks(MANUAL_LABEL, "Run tool calls without asking (no sandbox)");
      await permissionsIs("auto");
      await waitFor(() => sets().length === 2, "second set_config_option");
      assert.deepEqual(sets()[1].params, { sessionId: "fake-session-1", configId: "permissions", value: "auto" });
      await shows(AUTO_BADGE, "étiquette auto revenue");
    },
  ],
  [
    "ticket 39 (X4) : « Send now » pendant un tour : le message rejoint le tour, une seule trame session/prompt",
    async () => {
      await ready();
      await idle();
      const sent = (method: string) => received(control, lastPid()).filter((frame) => frame.method === method);
      const prompts = sent("session/prompt").length;
      try {
        await post({ type: "send", text: "longue", images: [] });
        await waitFor(async () => {
          const turn = (await state()).chat.entries.filter((entry): entry is Turn => entry.kind === "turn").at(-1);
          return turn?.items.some((item) => item.kind === "tool" && item.id === "call-l" && item.status === "running");
        }, "cellule longue en cours");
        await post({ type: "send", text: "ajoute ceci", images: [] });
        await waitFor(
          async () => (await state()).chat.queue.some((message) => message.text === "ajoute ceci" && message.state === "waiting"),
          "message en file pendant le tour",
        );
        // Caché pendant un tour tant que la méthode n'est pas servie (`Composer.tsx`, `hidden={busy && !steer}`) :
        // l'issue est alors `covered` (taille nulle).
        let outcome: Probe["clicked"];
        await waitFor(async () => {
          outcome = (await probeInput({ userClick: "Send now" }))?.clicked;
          return outcome === "clicked";
        }, "clic sur « Send now »", 5_000).catch(() => undefined);
        assert.equal(outcome, "clicked", "« Send now » visible pendant un tour");
        await idle();
        assert.equal(sent("_yus/session/steer").length, 1, "un steer");
        assert.equal(sent("session/prompt").length, prompts + 1, "aucun doublon");
        const last = (await state()).chat.entries.filter((entry): entry is Turn => entry.kind === "turn").at(-1);
        assert.equal(last?.prompt?.text, "ajoute ceci");
        assert.equal(last?.state, "done");
      } finally {
        // Un échec ne laisse pas la cellule longue aux tests suivants.
        if ((await state()).chat.busy) await post({ type: "cancel" });
        await idle();
      }
    },
  ],
  [
    "panneau du kernel (ticket 43, PR 4, X5) : vue visible, watch ouvert ; serveur au panneau, tail et kill partent",
    async () => {
      const kernelFrames = () => received(control, lastPid()).filter((frame) => String(frame.method).startsWith("_yus/kernel/"));
      await waitFor(
        () => kernelFrames().some((frame) => frame.method === "_yus/kernel/watch" && (frame.params as { open?: boolean }).open === true),
        "watch open:true (vue visible)",
      );
      await post({ type: "send", text: "serveur", images: [] });
      await idle();
      // Les deux pastilles (`Kernel.tsx`) : la commande et la variable, chacune avec son compte.
      await waitFor(
        async () => ((await probe())?.toggles.filter((toggle) => toggle.visible && toggle.text === "1").length ?? 0) >= 2,
        "pastilles du kernel affichées",
      );
      await post({ type: "kernelTail", id: "cmd-1" });
      await post({ type: "kernelKill", id: "cmd-1" });
      await waitFor(
        () => kernelFrames().filter((frame) => frame.method === "_yus/kernel/tail" || frame.method === "_yus/kernel/kill").length === 2,
        "tail et kill envoyés",
      );
      assert.deepEqual(
        kernelFrames()
          .filter((frame) => frame.method !== "_yus/kernel/watch")
          .map((frame) => [frame.method, frame.params]),
        [
          ["_yus/kernel/tail", { sessionId: "fake-session-1", id: "cmd-1", lines: 7 }],
          ["_yus/kernel/kill", { sessionId: "fake-session-1", id: "cmd-1" }],
        ],
      );
    },
  ],
  [
    "panneau du kernel (ticket 43, PR 4, défaut 4) : listes repliées, aucun titre à l'écran ; « Running servers » absent sans commande",
    async () => {
      await post({ type: "send", text: "variables", images: [] });
      await idle();
      await waitFor(async () => (await probe())?.toggles.some((toggle) => toggle.visible && toggle.text === "3"), "pastille des trois variables");
      await variablesList(false);
      await sleep(500); // la fin du repli (420 ms)
      assert.deepEqual(await visibleTitles(), [], "aucun titre, listes repliées");
      await variablesList(true);
      await sleep(500);
      assert.deepEqual(await visibleTitles(), ["Agent's REPL variables"], "« Running servers » absent, aucune commande");
      await variablesList(false);
    },
  ],
  [
    "panneau du kernel (ticket 43, PR 4, défaut 3) : un second clic sur une variable referme son aperçu",
    async () => {
      await variablesList(true);
      await variableRow("gamma", false);
      await kernelClick({ variable: "gamma" });
      await waitFor(async () => (await kernelPreview("gamma"))?.visible && (await kernelPreview("gamma"))?.text === "3", "aperçu de gamma");
      await kernelClick({ variable: "gamma" });
      await waitFor(async () => (await kernelPreview("gamma"))?.visible === false, "aperçu de gamma refermé par un second clic", 3000);
      await variablesList(false);
    },
  ],
  [
    "panneau du kernel (ticket 43, PR 4, défaut 2) : aperçu long borné, qui défile, marque de coupe visible en bas ; liste bornée",
    async () => {
      await variablesList(true);
      await variableRow("alpha", true);
      await waitFor(async () => (await kernelPreview("alpha"))?.text.startsWith("[0, ..., 124]"), "aperçu d'alpha");
      await sleep(500); // la fin de l'ouverture (360 ms)
      const alpha = (await kernelPreview("alpha"))!;
      assert.ok(alpha.height < 200, `aperçu borné : ${alpha.height} px`);
      assert.ok(alpha.scrolls, "l'aperçu défile");
      assert.equal(alpha.last, "…", "marque de coupe en dernière ligne");
      assert.ok(alpha.lastVisible, "marque de coupe visible, aperçu défilé jusqu'en bas");
      for (const stack of (await probe())!.kernel.stacks) assert.ok(stack.height <= 300, `liste bornée : ${stack.height} px`);
      await variableRow("alpha", false);
      await variablesList(false);
    },
  ],
  [
    "panneau du kernel (ticket 43, PR 4, défaut 1) : aperçus ouverts refusés busy et redemandés, clic sur une autre variable pendant la redemande : « occupé » en moins d'une seconde",
    async () => {
      const asked = () =>
        received(control, lastPid())
          .filter((frame) => frame.method === "_yus/kernel/preview")
          .map((frame) => (frame.params as { name: string }).name);
      // Comme le journal du contrôle : beta et gamma ouverts, liste refermée, cellule lancée, liste
      // rouverte : beta et gamma redemandés, refusés (`busy`), redemandés 1,5 s plus tard ; entre-temps,
      // un clic sur alpha.
      await variablesList(true);
      await variableRow("alpha", false);
      await variableRow("beta", true);
      await variableRow("gamma", true);
      await waitFor(async () => (await kernelPreview("beta"))?.text === "2" && (await kernelPreview("gamma"))?.text === "3", "aperçus de beta et gamma");
      await variablesList(false);
      await post({ type: "send", text: "cellule lente", images: [] });
      await idle();
      const from = asked().length;
      await variablesList(true);
      await waitFor(() => ["beta", "gamma"].every((name) => asked().slice(from).includes(name)), "aperçus ouverts redemandés");
      await sleep(300);
      const clickedAt = Date.now();
      await kernelClick({ variable: "alpha" });
      await waitFor(() => asked().slice(from).includes("alpha"), "aperçu d'alpha demandé pendant la cellule", 3000);
      const sent = Date.now() - clickedAt;
      assert.ok(sent < 1000, `aperçu d'alpha demandé ${sent} ms après le clic`);
      await waitFor(async () => (await kernelPreview("alpha"))?.text === "Shown once the agent's code is done", "aperçu d'alpha : occupé", 3000);
      const took = Date.now() - clickedAt;
      assert.ok(took < 1000, `« occupé » affiché ${took} ms après le clic`);
      await waitFor(async () => (await kernelPreview("alpha"))?.text.startsWith("[0, ..., 124]"), "aperçu d'alpha après la cellule", 8000);
      await variablesList(false);
    },
  ],
  [
    "panneau du kernel (contrôle de Yusuf, défaut 6) : panneau affiché, la conversation défile jusqu'à son dernier message, hors du panneau et de son fondu",
    async () => {
      await variablesList(false);
      // Une réponse plus haute que la vue : la conversation défile.
      const lines = Array.from({ length: 80 }, (_, at) => `ligne ${at + 1}`).join("\n");
      await post({ type: "send", text: `fin du fil\n${lines}\ndernière ligne`, images: [] });
      await idle();
      await sleep(500);
      const end = (await probeInput({ toEnd: true }))!.kernel.end!;
      assert.ok(end.scrolls, "la conversation défile");
      assert.ok(end.atEnd, "défilée jusqu'au bout");
      assert.ok(end.fadeTop !== null, "panneau du kernel affiché");
      assert.ok(
        end.lastBottom <= end.fadeTop!,
        `dernier message au-dessus du panneau et de son fondu : bas ${end.lastBottom} px, fondu dès ${end.fadeTop} px`,
      );
    },
  ],
  // Ticket 48, PR A : jetons et défauts connus. Chaque cas fixe son état de départ.
  [
    "ticket 48 (PR A ; C3) : lignes espacées en Details (« $ ls », durée, liens ; défaut « Workedfor », « Ranls » du ticket 24), « Ran ls » en Simple",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "en-têtes", images: [] });
      await idle();
      await inDetails(async () => {
        const rows = await look({ selector: ".ya-steps.is-details .ya-step-row" }, 2);
        for (const row of rows) assertSpaced(row, "titre, détail et liens d'une ligne");
        // Contrôle de Yusuf (12/12) : l'écart est aussi dans le texte (ce qui se copie, ce que lit un lecteur d'écran).
        assert.match(rows[0].content, /^\$ ls <1 s Code Output$/, `texte de la ligne : « ${rows[0].content} »`);
        assert.match(rows[1].content, /^print\(2\) <1 s Code$/, `texte de la ligne : « ${rows[1].content} »`);
      });
      await userClicks("See the 2 steps");
      const [title] = await look({ selector: ".ya-steps:not(.is-details) .ya-step-title" });
      assert.equal(title.content, "Ran ls");
    },
  ],
  [
    "ticket 48 : menu de l'historique sous son icône, aligné à droite, dans le panneau, titre long entier (contrôle de Yusuf du 12/12)",
    async () => {
      const day = 86_400_000;
      const long = "Lance le serveur 8765 --bind 127.0.0.1 avec persistent sessions, puis vérifie la reprise après redémarrage du démon";
      setScenario(control, {
        sessions: [
          { sessionId: "h-1", title: "Fix parser", updatedAt: new Date().toISOString() },
          { sessionId: "h-2", title: long, updatedAt: new Date(Date.now() - day).toISOString() },
          { sessionId: "h-3", title: "Explain leases", updatedAt: new Date(Date.now() - 3 * day).toISOString() },
        ],
      });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      try {
        await userClicks("History");
        const [menu] = await look({ selector: ".history-menu" });
        const [icon] = await look({ selector: '.topbar button[aria-label="History"]' });
        const width = (await probe())!.viewport.width;
        const [left, right] = [menu.rect.left, width - menu.rect.right];
        assert.ok(right >= 8 && right <= 16, `bord droit du menu à ${right.toFixed(1)} px du panneau (8 à 16)`);
        assert.ok(left >= 8, `bord gauche du menu à ${left.toFixed(1)} px du panneau (8 au moins : rien hors du panneau)`);
        assert.ok(menu.rect.right >= icon.rect.right, "le menu passe sous l'icône de l'historique");
        const gap = menu.rect.top - icon.rect.bottom;
        assert.ok(gap >= 0 && gap <= 12, `menu à ${gap.toFixed(1)} px sous l'icône (0 à 12)`);
        const [name] = await look({ selector: ".history-row .menu-row-name", text: "Lance le serveur" });
        assert.ok(!name.clipped, `titre long coupé dans sa boîte de ${name.rect.width.toFixed(0)} px`);
        assert.ok(name.rect.left >= menu.rect.left && name.rect.right <= menu.rect.right, "titre long entièrement dans le menu");
      } finally {
        await probeInput({ keys: ["Escape"] });
        setScenario(control, {});
      }
    },
  ],
  [
    "ticket 48 : titres courts : le menu de l'historique reste à droite sous son icône, sans prendre toute la largeur du panneau",
    async () => {
      setScenario(control, {
        sessions: [
          { sessionId: "h-1", title: "Fix parser", updatedAt: new Date().toISOString() },
          { sessionId: "h-3", title: "Explain leases", updatedAt: new Date(Date.now() - 86_400_000).toISOString() },
        ],
      });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      try {
        await userClicks("History");
        const [menu] = await look({ selector: ".history-menu" });
        const width = (await probe())!.viewport.width;
        const right = width - menu.rect.right;
        assert.ok(right >= 8 && right <= 16, `bord droit du menu à ${right.toFixed(1)} px du panneau (8 à 16)`);
        assert.ok(menu.rect.width < width - 32, `menu de ${menu.rect.width.toFixed(0)} px dans un panneau de ${width} px : il prend toute la largeur`);
      } finally {
        await probeInput({ keys: ["Escape"] });
        setScenario(control, {});
      }
    },
  ],
  [
    "ticket 48 (PR A) : bouton « Latest » rond, centré au-dessus de la saisie, sans place à lui, cliquable ; il ramène au bout",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      const lines = Array.from({ length: 80 }, (_, at) => `ligne ${at + 1}`).join("\n");
      await post({ type: "send", text: `vers le haut\n${lines}`, images: [] });
      await idle();
      // Défilé en haut jusqu'à ce que « Latest » paraisse : un seul défilement, fait avant que le long
      // message soit mis en page, ne bouge rien et laisse la vue au bout (run 49009855077).
      const request = { selector: ".to-end", style: ["position", "border-top-left-radius"] };
      const [button] = await waitFor(async () => {
        await probeInput({ toTop: true });
        const items = (await probeInput({ look: [request] }))?.looks?.[0]?.items.filter((item) => item.visible) ?? [];
        return items.length > 0 ? items : undefined;
      }, "« .to-end » à l'écran après un défilement en haut", 10_000);
      const [shell] = await look({ selector: ".transcript-shell" });
      assert.equal(button.style.position, "absolute", "« Latest » ne prend pas de place dans la page");
      assert.ok(button.rect.width >= 28 && button.rect.height >= 28, `« Latest » de ${button.rect.width}×${button.rect.height} px (28 au moins)`);
      assert.ok(parseFloat(button.style["border-top-left-radius"]) >= button.rect.width / 2 - 0.5, `« Latest » rond : rayon ${button.style["border-top-left-radius"]}`);
      // Finitions (§23.5, Q-FI4) : « Latest » en verre, comme la saisie.
      const GLASS = ["background-image", "box-shadow", "backdrop-filter"];
      const [glass] = await look({ selector: ".to-end", style: GLASS });
      const [composer] = await look({ selector: ".composer", style: GLASS });
      for (const property of GLASS) assert.equal(glass.style[property], composer.style[property], `« Latest » en verre comme la saisie : ${property}`);
      const center = (rect: { left: number; right: number }) => (rect.left + rect.right) / 2;
      assert.ok(Math.abs(center(button.rect) - center(shell.rect)) <= 1, "« Latest » centré sur la conversation");
      assert.ok(button.rect.bottom <= shell.rect.bottom - 4, "« Latest » au-dessus de la saisie");
      await userClicks("Latest");
      await waitFor(async () => (await probe())?.kernel.end?.atEnd, "la conversation revenue au bout");
    },
  ],
  [
    "ticket 48 (PR A) : fonds et textes du thème VS Code (chat, panneau du kernel, réglages), couleurs d'état en sombre puis en clair (ticket 31)",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      try {
        for (const [name, bodyClass, theme] of [
          ["Default Dark Modern", "vscode-dark", "dark"],
          ["Default Light Modern", "vscode-light", "light"],
        ] as const) {
          await colorTheme(name, bodyClass);
          await assertThemeColors("body", `${theme}, page`);
          await assertThemeColors(".dock", `${theme}, panneau du kernel et saisie`);
          const expected = STATE_COLORS[theme];
          const [body] = await look({ selector: "body", colors: Object.keys(expected) });
          assert.deepEqual(body.colors, expected, `${theme} : couleurs d'état`);
          await fromHeader("Settings");
          try {
            await assertThemeColors(".ya-settings", `${theme}, réglages`);
          } finally {
            await probeInput({ userClick: "Back" });
          }
        }
      } finally {
        await colorTheme("Default Dark Modern", "vscode-dark");
      }
    },
  ],
  [
    "ticket 48 (PR A) : polices embarquées (Inter, Geist, JetBrains Mono) chargées, Inter pour le texte du chat",
    async () => {
      await ready();
      const families = ["Inter", "Geist", "JetBrains Mono"];
      await probeInput({ loadFonts: families });
      const loaded = await waitFor(async () => {
        const fonts = (await probeInput({ loadFonts: families }))?.fonts ?? [];
        return families.every((family) => fonts.some((face) => face.family === family && face.status === "loaded")) ? fonts : undefined;
      }, `polices chargées : ${families.join(", ")} (déclarées : ${JSON.stringify((await probe())?.fonts ?? [])})`, 10_000);
      assert.ok(loaded.length > 0);
      const [transcript] = await look({ selector: ".transcript", style: ["font-family"] });
      assert.match(transcript.style["font-family"], /^"?Inter"?(,|$)/, `texte du chat en Inter : ${transcript.style["font-family"]}`);
    },
  ],
  [
    "ticket 48 (PR A) : « New skill » au style des boutons de yusAgent, pas au style provisoire (ticket 31)",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await fromHeader("Settings");
      await userClicks("Skills");
      try {
        const [button] = await look({
          selector: ".ya-settings button",
          text: "New skill",
          style: ["background-color", "color", "border-top-left-radius"],
          colors: ["--vscode-foreground", "--vscode-sideBar-background"],
        });
        assert.equal(button.style["background-color"], button.colors["--vscode-foreground"], "fond du bouton : le texte du thème (bouton plein)");
        assert.equal(button.style.color, button.colors["--vscode-sideBar-background"], "texte du bouton : le fond du thème");
        assert.ok(parseFloat(button.style["border-top-left-radius"]) >= 8, `coins arrondis : ${button.style["border-top-left-radius"]}`);
        assert.ok(button.rect.height >= 28, `hauteur ${button.rect.height} px (28 au moins)`);
      } finally {
        await probeInput({ userClick: "Back" });
      }
    },
  ],
  [
    "ticket 48 (PR B, PR logo) : en-tête de 48 px : logo de 26 px, « yusAgent » en Geist à 8 px du logo (panneau d'au moins 381 px), bascule Simple / Details, puis History, Providers, Settings, New conversation (Q2), rien hors du panneau",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      const [head] = await look({ selector: "header.topbar" });
      assert.ok(Math.abs(head.rect.height - 48) <= 1, `en-tête de ${head.rect.height} px (48)`);
      // PR logo : le logo validé (docs/design/logo) remplace l'orbe de PR B.
      assert.equal((await lookNow({ selector: ".ya-head-orb" })).length, 0, "plus d'orbe dans l'en-tête");
      const [orb] = await look({ selector: ".topbar svg.ya-logo" });
      await assertScaled(orb.rect.width, 26, "logo, largeur (26 px de la maquette)", 0.5);
      await assertScaled(orb.rect.height, 26, "logo, hauteur (26 px de la maquette)", 0.5);
      // Panneau étroit : sous 381 px, le nom s'efface ; sous 301 px, icônes de 28 px (`ya-screen.css`).
      const width = (await probe())!.viewport.width;
      let before = orb.rect.right;
      if (width > 380) {
        const [name] = await look({ selector: ".topbar .wordmark", style: ["font-family", "font-size", "font-weight"] });
        assert.match(name.style["font-family"], /^"?Geist"?(,|$)/, `« yusAgent » en Geist : ${name.style["font-family"]}`);
        await assertScaled(name.style["font-size"], 14.5, "« yusAgent » (14,5 px de la maquette)");
        assert.equal(name.style["font-weight"], "600", "« yusAgent » gras");
        assert.ok(orb.rect.right <= name.rect.left, "logo, puis nom");
        await assertScaled(name.rect.left - orb.rect.right, 8, "écart entre le logo et le nom (8 px à 26 px, docs/design/logo/README.md)", 0.5);
        before = name.rect.right;
      } else {
        assert.equal((await lookNow({ selector: ".topbar .wordmark" })).length, 0, `panneau de ${width} px : le nom s'efface`);
      }
      const size = width > 300 ? 32 : 28;
      const [view] = await look({ selector: '.topbar [role="group"][aria-label="View"]' });
      const [simple] = await look({ selector: '.topbar [aria-label="View"] button[aria-pressed="true"]' });
      const [details] = await look({ selector: '.topbar [aria-label="View"] button[aria-pressed="false"]' });
      assert.equal(simple.content, "Simple", "Simple choisi par défaut");
      assert.equal(details.content, "Details", "Details à la demande");
      assert.ok(before <= view.rect.left, "puis la bascule");
      assert.ok(orb.rect.left >= 0, "logo dans le panneau");
      let left = view.rect.right;
      // Finitions (§23.2, Q-FI1) : Providers et Settings passent dans le menu « … » (« More »).
      for (const label of ["History", "More", "New conversation"]) {
        const [icon] = await look({ selector: `.topbar button[aria-label="${label}"]` });
        assert.ok(Math.abs(icon.rect.width - size) <= 1 && Math.abs(icon.rect.height - size) <= 1, `${label} : ${icon.rect.width}×${icon.rect.height} px (${size})`);
        assert.ok(icon.rect.left >= left - 0.5, `${label} à droite de ce qui le précède`);
        assert.ok(icon.rect.right <= width, `${label} dans le panneau (bord droit à ${icon.rect.right.toFixed(0)} px sur ${width})`);
        left = icon.rect.right;
      }
    },
  ],
  [
    "ticket 48 (PR logo) : logo complet à 26 px (lune verte, trois étoiles), fixe, aux mêmes couleurs en sombre et en clair",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      const PAINT = ["fill", "stroke", "opacity", "fill-opacity", "stroke-opacity", "animation-name"];
      const SHAPES = ".topbar svg.ya-logo ellipse, .topbar svg.ya-logo circle, .topbar svg.ya-logo path";
      try {
        const seen: Record<string, Record<string, string>[]> = {};
        for (const [name, bodyClass, theme] of [
          ["Default Dark Modern", "vscode-dark", "dark"],
          ["Default Light Modern", "vscode-light", "light"],
        ] as const) {
          await colorTheme(name, bodyClass);
          const [svg] = await look({ selector: ".topbar svg.ya-logo", style: ["animation-name"] });
          assert.equal(svg.style["animation-name"], "none", `${theme} : logo fixe (Q-L1)`);
          // Logo complet : anneau, orbe, reflet, deux yeux, deux joues, deux lunes, trois étoiles.
          seen[theme] = (await look({ selector: SHAPES, style: PAINT }, 12)).map((item) => item.style);
          assert.equal(seen[theme].length, 12, `${theme} : les 12 formes du logo complet`);
          const fills = seen[theme].map((style) => style.fill);
          assert.equal(fills.filter((fill) => fill === "rgb(134, 211, 163)").length, 1, `${theme} : la lune verte (#86D3A3)`);
          assert.equal(fills.filter((fill) => fill === "rgb(232, 194, 122)").length, 3, `${theme} : trois étoiles (#E8C27A)`);
          assert.equal(fills.filter((fill) => fill === "rgb(157, 184, 255)").length, 1, `${theme} : la lune bleue (#9DB8FF)`);
          assert.ok(seen[theme].every((style) => style["animation-name"] === "none"), `${theme} : aucune forme animée`);
        }
        assert.deepEqual(seen.light, seen.dark, "couleurs du logo identiques en sombre et en clair (couleurs fixes)");
      } finally {
        await colorTheme("Default Dark Modern", "vscode-dark");
      }
    },
  ],
  [
    "ticket 48 (PR logo, animé ; bulle 2b) : pendant le tour, logo (32 px, complet) + « yusAgent » après la dernière étape : travail (il flotte, la lune bleue tourne, les étoiles scintillent), puis yeux fermés après Stop",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "travaille", images: [] });
      try {
        const [logo] = await look({ selector: `${TURN_LOGO}.is-work` });
        await assertScaled(logo.rect.width, 32, "logo du fil (32 px de la maquette)", 0.5);
        const [step] = await look({ selector: ".turn ol.ya-steps" });
        const [name] = await look({ selector: ".turn .ya-reply .wordmark" });
        assert.ok(logo.rect.top >= step.rect.bottom - 0.5, "la ligne de l'agent suit la dernière étape");
        assert.ok(name.rect.left >= logo.rect.right, "le nom à droite du logo");
        const stars = await lookAll({ selector: `${TURN_LOGO}.is-work .ya-logo-star`, style: ["animation-name"] }, 3);
        assert.equal(stars.length, 3, "logo complet à 20 px et plus : trois étoiles");
        assert.ok(stars.every((star) => /ya-logo-twinkle/.test(star.style["animation-name"])), "les étoiles scintillent");
        assert.equal((await lookNow({ selector: ".working-line .orb" })).length, 0, "plus de bouche-trou ya-orb");
        const [body] = await look({ selector: `${TURN_LOGO}.is-work .ya-logo-body`, style: ["animation-name", "animation-iteration-count"] });
        assert.match(body.style["animation-name"], /ya-logo-bob/, "il flotte");
        assert.equal(body.style["animation-iteration-count"], "infinite", "en boucle");
        const [moon] = await look({ selector: `${TURN_LOGO}.is-work .ya-logo-moon-b`, style: ["animation-name"] });
        assert.match(moon.style["animation-name"], /ya-logo-orbit/, "la lune bleue tourne");
      } finally {
        await post({ type: "cancel" });
        await idle();
      }
      await look({ selector: `${TURN_LOGO}.is-stopped` });
      const eyes = await lookAll({ selector: `${TURN_LOGO}.is-stopped .ya-logo-eye`, style: ["transform", "animation-name"] }, 2);
      for (const eye of eyes) {
        assert.ok(scaleY(eye.style.transform) < 0.5, `Arrêté : yeux fermés (${eye.style.transform})`);
        assert.equal(eye.style["animation-name"], "none", "Arrêté : fixe");
      }
    },
  ],
  [
    "ticket 48 (PR logo, bulle 2b) : réponse façon messagerie : logo de 32 px dans sa colonne, aligné en haut ; à sa droite « yusAgent » (style du nom de l'en-tête), puis la bulle",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "bonjour", images: [] });
      await idle();
      const [logo] = await look({ selector: TURN_LOGO });
      await assertScaled(logo.rect.width, 32, "logo de la réponse (32 px de la maquette)", 0.5);
      const STYLE = ["font-family", "font-size", "font-weight", "letter-spacing", "color"];
      const [name] = await look({ selector: ".turn .ya-reply .wordmark", style: STYLE });
      // Le nom de l'en-tête s'efface sous 381 px (panneau de la CI) : son style se lit quand même.
      const [head] = await lookAll({ selector: ".topbar .wordmark", style: STYLE });
      assert.equal(name.content, "yusAgent");
      assert.deepEqual(name.style, head.style, "même style que le nom de l'en-tête (Geist 600)");
      assert.ok(name.rect.left >= logo.rect.right, "le nom à droite du logo");
      assert.ok(Math.abs(name.rect.top - logo.rect.top) <= 6, `nom en haut, à côté du logo (${name.rect.top} / ${logo.rect.top})`);
      const [bubble] = await look({ selector: ".turn .ya-answer" });
      assert.ok(bubble.rect.top >= name.rect.bottom - 0.5, "la bulle sous le nom");
      assert.ok(bubble.rect.left >= logo.rect.right && Math.abs(bubble.rect.left - name.rect.left) <= 1, "la bulle dans la colonne du nom, à droite du logo");
      assert.equal((await lookNow({ selector: ".turn .ya-agent" })).length, 0, "plus de ligne « logo + yusAgent » au-dessus des étapes");
    },
  ],
  [
    "ticket 48 (PR logo, animé) : réflexion en cours : les yeux montent, trois points suivent le nom (variante de la bulle, illisible à 22 px)",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "réfléchit", images: [] });
      try {
        await look({ selector: `${TURN_LOGO}.is-think` });
        const eyes = await look({ selector: `${TURN_LOGO}.is-think .ya-logo-eye`, style: ["animation-name"] }, 2);
        for (const eye of eyes) assert.match(eye.style["animation-name"], /ya-logo-lookup/, "les yeux montent");
        const dots = await look({ selector: ".ya-reply .ya-think-dots i", style: ["animation-name"] }, 3);
        const [name] = await look({ selector: ".ya-reply .wordmark" });
        assert.ok(dots[0].rect.left >= name.rect.right, "les points après le nom");
        assert.ok(dots.every((dot) => /ya-logo-dot/.test(dot.style["animation-name"])), "trois points animés");
        assert.equal((await lookNow({ selector: `${TURN_LOGO}.is-work` })).length, 0, "réflexion, pas travail");
      } finally {
        await post({ type: "cancel" });
        await idle();
      }
      assert.equal((await lookNow({ selector: ".ya-reply .ya-think-dots" })).length, 0, "les points partent avec la réflexion");
    },
  ],
  [
    "ticket 48 (PR logo, animé) : tour réussi : un clin d'œil, une seule fois, puis immobile (bascule Simple / Details et tour suivant compris)",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "bonjour", images: [] });
      const [eye] = await lookAll({ selector: `${TURN_LOGO}.is-wink .ya-logo-eye-r`, style: ["animation-name", "animation-iteration-count"] });
      assert.match(eye.style["animation-name"], /ya-logo-wink/, "clin d'œil de l'œil droit");
      assert.equal(eye.style["animation-iteration-count"], "1", "une seule fois");
      await idle();
      await waitFor(async () => (await lookNow({ selector: `${TURN_LOGO}.is-still` })).length === 1, "logo immobile après le clin d'œil", 4000);
      assert.equal((await lookNow({ selector: `${TURN_LOGO}.is-wink` })).length, 0, "le clin d'œil est passé");
      await userClicks("Details");
      await look({ selector: `${TURN_LOGO}.is-still` });
      await userClicks("Simple");
      await look({ selector: `${TURN_LOGO}.is-still` });
      assert.equal((await lookNow({ selector: `${TURN_LOGO}.is-wink` })).length, 0, "la bascule ne rejoue pas le clin d'œil");
      await post({ type: "send", text: "bonjour", images: [] });
      await idle();
      await waitFor(async () => (await lookNow({ selector: `${TURN_LOGO}.is-still` })).length === 2, "les deux logos immobiles", 4000);
      const [first] = await look({ selector: `${TURN_LOGO}.is-still .ya-logo-eye-r`, style: ["animation-name"] });
      assert.equal(first.style["animation-name"], "none", "le premier tour ne rejoue rien");
    },
  ],
  [
    "ticket 48 (PR logo, animé) : tour en échec : oups (yeux plissés, goutte) une fois, puis immobile",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "échoue", images: [] });
      const eyes = await look({ selector: `${TURN_LOGO}.is-oops .ya-logo-eye`, style: ["animation-name", "animation-iteration-count"] }, 2);
      for (const eye of eyes) {
        assert.match(eye.style["animation-name"], /ya-logo-squint/, "yeux plissés");
        assert.equal(eye.style["animation-iteration-count"], "1", "une seule fois");
      }
      await look({ selector: `${TURN_LOGO}.is-oops .ya-logo-drop` });
      await idle();
      await waitFor(async () => (await lookNow({ selector: `${TURN_LOGO}.is-still` })).length === 1, "logo immobile après l'oups", 5000);
      assert.equal((await lookNow({ selector: `${TURN_LOGO} .ya-logo-drop` })).length, 0, "la goutte est partie");
    },
  ],
  [
    "ticket 55 (réponse 4) : tour fini sans texte ni fichier, une étape visible : ni logo ni nom, en Simple et en Details",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "cellule sans réponse", images: [] });
      await idle();
      await look({ selector: ".turn .ya-fold" });
      assert.equal((await lookNow({ selector: ".turn .ya-reply" })).length, 0, "Simple : l'étape repliée, pas d'en-tête vide");
      await inDetails(async () => {
        await look({ selector: ".turn ol.ya-steps.is-details" });
        assert.equal((await lookNow({ selector: ".turn .ya-reply" })).length, 0, "Details : l'étape, pas d'en-tête vide");
      });
    },
  ],
  [
    "ticket 55 (réponse 4) : tour fini sans rien d'autre à montrer : l'en-tête et « No reply. » en gris sous le nom, en Simple et en Details",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "sans réponse", images: [] });
      await idle();
      const shown = async (view: string) => {
        const [name] = await look({ selector: ".turn .ya-reply .wordmark" });
        const [note] = await look({ selector: ".turn .ya-reply-main .ya-reply-note", style: ["color"], colors: ["--ya-muted"] });
        assert.equal(note.content, "No reply.", `${view} : « No reply. »`);
        assert.ok(note.rect.top >= name.rect.bottom - 0.5, `${view} : sous le nom`);
        assert.equal(note.style.color, note.colors["--ya-muted"], `${view} : en gris (--ya-muted)`);
      };
      await shown("Simple");
      await inDetails(() => shown("Details"));
    },
  ],
  [
    "ticket 55 (réponse 5) : tour arrêté sans texte : « Stopped » sous le nom ; avec un texte, « Stopped » reste après le bloc",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "travaille", images: [] });
      await look({ selector: `${TURN_LOGO}.is-work` });
      await post({ type: "cancel" });
      await idle();
      const [name] = await look({ selector: ".turn .ya-reply .wordmark" });
      const [stopped] = await look({ selector: ".turn .ya-reply-main .turn-end" });
      assert.equal(stopped.content, "Stopped");
      assert.ok(stopped.rect.top >= name.rect.bottom - 0.5, "sous le nom");
      assert.equal((await lookNow({ selector: ".turn > .turn-end" })).length, 0, "une seule fois, plus après le bloc");
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "répond puis attend", images: [] });
      await look({ selector: ".turn .ya-answer", text: "Je réponds" });
      await post({ type: "cancel" });
      await idle();
      const [after] = await look({ selector: ".turn > .turn-end" });
      assert.equal(after.content, "Stopped", "avec un texte : après le bloc, comme avant");
      assert.equal((await lookNow({ selector: ".turn .ya-reply-main .turn-end" })).length, 0, "pas sous le nom");
    },
  ],
  [
    "ticket 55 (réponse 5) : tour en échec sans texte : l'erreur sous le nom, une seule fois",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "échoue", images: [] });
      await idle();
      const [name] = await look({ selector: ".turn .ya-reply .wordmark" });
      const [error] = await look({ selector: ".turn .ya-reply-main .turn-error" });
      assert.ok(error.content.length > 0, "l'erreur du tour");
      assert.ok(error.rect.top >= name.rect.bottom - 0.5, "sous le nom");
      assert.equal((await lookNow({ selector: ".turn > .turn-error" })).length, 0, "une seule fois, plus après le bloc");
    },
  ],
  [
    "ticket 48 (PR logo, animé) : conversation vide : logo de 112 px au centre, salut puis attente, sans texte ; il part au premier message",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      const [empty] = await look({ selector: ".transcript .ya-empty" });
      assert.equal(empty.content, "", "pas de texte : l'invite de la saisie suffit");
      const [logo] = await look({ selector: ".ya-empty svg.ya-logo.is-hello" });
      await assertScaled(logo.rect.width, 112, "logo de la conversation vide (112 px de la maquette)", 0.5);
      const [transcript] = await look({ selector: ".transcript" });
      const middle = (rect: { left: number; right: number }) => (rect.left + rect.right) / 2;
      assert.ok(Math.abs(middle(logo.rect) - middle(transcript.rect)) <= 2, "centré dans le chat");
      const [sway] = await look({ selector: ".ya-empty svg.ya-logo.is-hello .ya-logo-body", style: ["animation-name", "animation-iteration-count"] });
      assert.match(sway.style["animation-name"], /ya-logo-sway/, "il se penche");
      assert.equal(sway.style["animation-iteration-count"], "1", "salut une fois");
      const [wave] = await look({ selector: ".ya-empty svg.ya-logo.is-hello .ya-logo-moon-g", style: ["animation-name"] });
      assert.match(wave.style["animation-name"], /ya-logo-wave/, "la lune verte fait signe");
      await look({ selector: ".ya-empty svg.ya-logo.is-idle" });
      const eyes = await look({ selector: ".ya-empty svg.ya-logo.is-idle .ya-logo-eye", style: ["animation-name", "animation-iteration-count"] }, 2);
      for (const eye of eyes) {
        assert.match(eye.style["animation-name"], /ya-logo-blink/, "il cligne des yeux");
        assert.equal(eye.style["animation-iteration-count"], "infinite", "de temps en temps, en boucle");
      }
      const stars = await look({ selector: ".ya-empty svg.ya-logo.is-idle .ya-logo-star", style: ["animation-name"] }, 3);
      assert.ok(stars.every((star) => /ya-logo-twinkle/.test(star.style["animation-name"])), "les étoiles scintillent");
      await post({ type: "send", text: "bonjour", images: [] });
      await idle();
      assert.equal((await lookNow({ selector: ".ya-empty" })).length, 0, "le logo part au premier message");
    },
  ],
  [
    "ticket 48 (PR logo, bulle 2b) : la bulle : verre de la saisie teinté du bleu, bordure bleutée, coins 4 / 16 px, deux étoiles et la lune verte sur son bord (sombre et clair, Simple et Details) ; étapes juste sous la bulle de l'utilisateur ; fichiers sous la bulle, alignés sur elle",
    async () => {
      setScenario(control, {
        restorePreview: { available: true, files: [{ status: "M", path: "src/parser.py" }], modifiedOutside: [], uncovered: [] },
        restoreBefore: { "src/parser.py": { before: BEFORE_PARSER, binary: false } },
      });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "métro fini", images: [] });
      await idle();
      const SHARED = ["box-shadow", "border-top-width", "border-top-style", "backdrop-filter", "background-color"];
      const TINT = { dark: ["rgba(157, 184, 255, 0.07)", "rgba(157, 184, 255, 0.28)"], light: ["rgba(43, 69, 255, 0.05)", "rgba(43, 69, 255, 0.22)"] } as const;
      const RADII = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
      try {
        for (const [themeName, bodyClass, theme] of [
          ["Default Dark Modern", "vscode-dark", "dark"],
          ["Default Light Modern", "vscode-light", "light"],
        ] as const) {
          await colorTheme(themeName, bodyClass);
          for (const view of ["Simple", "Details"] as const) {
            await userClicks(view);
            const what = `${theme}, ${view}`;
            const blocks = await look({ selector: ".turn .ya-answer", style: [...SHARED, "background-image", "border-top-color", ...RADII] });
            assert.equal(blocks.length, 1, `${what} : une bulle`);
            const [block] = blocks;
            assert.equal(block.content, "Les lignes vides sont ignorées ; les 8 tests passent.", `${what} : le texte final seul dans la bulle`);
            const [composer] = await look({ selector: ".composer", style: [...SHARED, "background-image"] });
            for (const property of SHARED) assert.equal(block.style[property], composer.style[property], `${what} : ${property} de la saisie`);
            assert.ok(block.style["background-image"].startsWith(`linear-gradient(${TINT[theme][0]}, ${TINT[theme][0]})`), `${what} : teinte bleue d'abord (${block.style["background-image"]})`);
            if (composer.style["background-image"] !== "none") assert.ok(block.style["background-image"].endsWith(composer.style["background-image"]), `${what} : puis le verre de la saisie`);
            assert.equal(block.style["border-top-color"], TINT[theme][1], `${what} : bordure bleutée`);
            assert.deepEqual(RADII.map((radius) => block.style[radius]), ["4px", "16px", "16px", "16px"], `${what} : coins 4 px côté logo, 16 px ailleurs`);
            const stars = await look({ selector: '.ya-answer [aria-hidden="true"] .ya-answer-star path', style: ["fill"] }, 2);
            assert.deepEqual(stars.map((star) => star.style.fill), ["rgb(232, 194, 122)", "rgb(232, 194, 122)"], `${what} : deux étoiles dorées`);
            const starBoxes = await look({ selector: ".ya-answer .ya-answer-star" }, 2);
            await assertScaled(starBoxes[0].rect.width, 9, "grande étoile (9 px de la maquette)", 0.5);
            await assertScaled(starBoxes[1].rect.width, 6, "petite étoile (6 px de la maquette)", 0.5);
            assert.ok(starBoxes.every((star) => star.rect.top < block.rect.top + 12 && star.rect.right > block.rect.right - 30), `${what} : étoiles en haut à droite, sur le bord`);
            const [moon] = await look({ selector: '.ya-answer [aria-hidden="true"] .ya-answer-moon', style: ["background-color"] });
            assert.equal(moon.style["background-color"], "rgb(134, 211, 163)", `${what} : lune verte`);
            await assertScaled(moon.rect.width, 7, "lune (7 px de la maquette)", 0.5);
            assert.ok(moon.rect.bottom > block.rect.bottom && moon.rect.right > block.rect.right - 40, `${what} : lune en bas à droite, sur le bord`);
            const [user] = await look({ selector: ".turn .user-message" });
            const [steps] = await look({ selector: view === "Simple" ? ".turn .ya-fold" : ".turn ol.ya-steps" });
            const [logo] = await look({ selector: TURN_LOGO });
            // Le bouton de retour en arrière, sous la bulle de l'utilisateur, en fait partie.
            const [restore] = await lookNow({ selector: ".turn .ya-restore-row" });
            const above = Math.max(user.rect.bottom, restore?.rect.bottom ?? 0);
            assert.ok(steps.rect.top >= above - 0.5 && steps.rect.top - above < 40, `${what} : les étapes suivent directement la bulle de l'utilisateur (${steps.rect.top} / ${above})`);
            assert.ok(logo.rect.top >= steps.rect.bottom - 0.5, `${what} : la réponse après les étapes`);
            assert.ok(block.rect.left >= logo.rect.right, `${what} : bulle à droite de la colonne du logo`);
            if (view === "Details") {
              // En Simple, le tour fini replie ses étapes, et le texte entre deux étapes avec elles.
              const [between] = await look({ selector: ".turn .md", text: "Le test échoue sur les lignes vides." });
              assert.ok(between.rect.bottom <= logo.rect.top + 0.5, "le texte entre deux étapes, au-dessus de la réponse, sans bulle");
            }
            assert.equal((await lookNow({ selector: ".ya-answer .md", text: "Le test échoue" })).length, 0, `${what} : le texte entre deux étapes reste hors de la bulle`);
            const [files] = await look({ selector: ".turn .ya-files" });
            assert.ok(files.rect.top >= block.rect.bottom - 0.5, `${what} : les fichiers sous la bulle`);
            assert.ok(Math.abs(files.rect.left - block.rect.left) <= 1, `${what} : les fichiers alignés sur la bulle (${files.rect.left} / ${block.rect.left})`);
          }
        }
      } finally {
        await userClicks("Simple");
        await colorTheme("Default Dark Modern", "vscode-dark");
      }
    },
  ],
  [
    "ticket 48 (PR logo, bulle 2b) : une réponse avec un bloc de code : la bulle prend toute la largeur moins la colonne du logo",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "bloc de code", images: [] });
      await idle();
      const [turn] = await look({ selector: "section.turn" });
      const [logo] = await look({ selector: TURN_LOGO });
      const [block] = await look({ selector: ".turn .ya-answer" });
      const [code] = await look({ selector: ".ya-answer .md-code" });
      assert.ok(block.rect.left >= logo.rect.right, "bulle à droite du logo");
      assert.ok(Math.abs(block.rect.right - turn.rect.right) <= 1, `bulle jusqu'au bord (${block.rect.right} / ${turn.rect.right})`);
      assert.ok(code.rect.width >= block.rect.width - 40, `bloc de code de ${code.rect.width} px dans une bulle de ${block.rect.width}`);
    },
  ],
  [
    "ticket 48 (PR D) : jetons par tour : bilan de Details « 378k↑ 1.2k↓ · cache 97% », infobulle « sent over 3 requests » ; sous la saisie « 37% · 370k/1M », barre à 37 %, « Cache 99% » de la dernière requête (sombre et clair) ; rien avant le premier tour ; plus d'anneau",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await look({ selector: ".ya-under" });
      assert.equal((await lookNow({ selector: ".ya-context" })).length, 0, "avant tout tour : pas de contexte");
      assert.equal((await lookNow({ selector: ".ya-cache" })).length, 0, "avant tout tour : pas de cache");
      assert.equal((await lookNow({ selector: ".usage-ring, .usage" })).length, 0, "l'anneau d'Unharnessed est retiré (Q-D3)");
      await post({ type: "send", text: "jetons", images: [] });
      await idle();
      try {
        for (const [themeName, bodyClass] of [
          ["Default Dark Modern", "vscode-dark"],
          ["Default Light Modern", "vscode-light"],
        ] as const) {
          await colorTheme(themeName, bodyClass);
          await userClicks("Details");
          const [tally] = await look({ selector: ".turn .ya-summary-tokens", attrs: ["title"] });
          assert.equal(tally.content, "378k↑ 1.2k↓ · cache 97%", `${bodyClass} : jetons du tour`);
          assert.equal(tally.attrs.title, "378,100 tokens sent over 3 requests, 1,220 received; 97% read from the cache", `${bodyClass} : infobulle`);
          const [summary] = await look({ selector: ".turn .ya-summary" });
          assert.ok(summary.content.startsWith("2 cells") && summary.content.endsWith("378k↑ 1.2k↓ · cache 97%"), `${bodyClass} : après le bilan (${summary.content})`);
          const [context] = await look({ selector: ".ya-under .ya-context", attrs: ["title"] });
          assert.equal(context.attrs.title, "Context: 370k of 1M tokens used by the last request.", `${bodyClass} : infobulle du contexte`);
          const [text] = await look({ selector: ".ya-under .ya-context-text" });
          assert.equal(text.content, "37% · 370k/1M", `${bodyClass} : contexte de la dernière requête`);
          const [bar] = await look({ selector: ".ya-under .ya-context-bar" });
          const [fill] = await lookAll({ selector: ".ya-under .ya-context-bar > span" });
          assert.ok(Math.abs(fill.rect.width / bar.rect.width - 0.37) < 0.02, `${bodyClass} : barre à 37 % (${fill.rect.width} / ${bar.rect.width})`);
          const [cache] = await look({ selector: ".ya-under .ya-cache", attrs: ["title"] });
          assert.equal(cache.content, "Cache 99%", `${bodyClass} : cache de la dernière requête, arrondi vers le bas`);
          assert.equal(cache.attrs.title, "Read from the cache: 366,300 of the 370,000 tokens of the last request.", `${bodyClass} : infobulle du cache`);
          await userClicks("Simple");
        }
      } finally {
        await userClicks("Simple");
        await colorTheme("Default Dark Modern", "vscode-dark");
      }
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      assert.equal((await lookNow({ selector: ".ya-context" })).length, 0, "nouvelle conversation : plus de contexte");
    },
  ],
  [
    "ticket 48 (PR D, Q-D4) : fournisseur de la liste du pont (Mistral) : ni « cache » au bilan ni « Cache » sous la saisie ; fournisseur qui renvoie le cache sans rien y lire : « cache 0% » et « Cache 0% »",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "jetons sans cache", images: [] });
      await idle();
      try {
        await userClicks("Details");
        const [never] = await look({ selector: ".turn .ya-summary-tokens" });
        assert.equal(never.content, "378k↑ 1.2k↓", "pas de cache au bilan");
        const [text] = await look({ selector: ".ya-under .ya-context-text" });
        assert.equal(text.content, "37% · 370k/1M");
        assert.equal((await lookNow({ selector: ".ya-under .ya-cache" })).length, 0, "pas de « Cache » sous la saisie");
        await post({ type: "newChat", draft: { text: "", images: [] } });
        await ready();
        await post({ type: "send", text: "jetons miss", images: [] });
        await idle();
        const [miss] = await look({ selector: ".turn .ya-summary-tokens", attrs: ["title"] });
        assert.equal(miss.content, "8.1k↑ 70↓ · cache 0%", "un miss se voit au bilan");
        assert.equal(miss.attrs.title, "8,100 tokens sent over 2 requests, 70 received; 0% read from the cache");
        const [missText] = await look({ selector: ".ya-under .ya-context-text" });
        assert.equal(missText.content, "2% · 4.1k/200k");
        const [missCache] = await look({ selector: ".ya-under .ya-cache" });
        assert.equal(missCache.content, "Cache 0%", "un miss se voit sous la saisie");
      } finally {
        await userClicks("Simple");
      }
    },
  ],
  [
    "ticket 48 (PR D) : un tour sans trame `_yus/usage` : bilan sans jetons, rien sous la saisie à droite",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "métro fini", images: [] });
      await idle();
      try {
        await userClicks("Details");
        await look({ selector: ".turn .ya-summary" });
        assert.equal((await lookNow({ selector: ".turn .ya-summary-tokens" })).length, 0, "pas de jetons inventés");
        assert.equal((await lookNow({ selector: ".ya-context, .ya-cache" })).length, 0, "pas de contexte inventé");
      } finally {
        await userClicks("Simple");
      }
    },
  ],
  [
    "ticket 48 (réflexion visible) : pendant le tour, le texte reçu défile en gris sous la dernière étape (Simple et Details) ; un bloc sans texte : rien en Simple, « Thinking 0:0N » en Details",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "réflexion en cours", images: [] });
      try {
        // Simple : sous la dernière étape (la cellule), le texte du bloc, en gris.
        const [live] = await look({ selector: ".turn .ya-thought-live", style: ["color"], colors: ["--ya-faint"] });
        assert.match(live.content, /je regarde le fichier notes\.txt\s*puis je compte ses lignes/, `Simple : texte qui défile (${live.content})`);
        assert.equal(live.style.color, live.colors["--ya-faint"], "Simple : en gris (--ya-faint)");
        const steps = await look({ selector: ".turn .ya-steps .ya-step" });
        assert.ok(live.rect.top >= steps.at(-1)!.rect.bottom - 0.5, "Simple : sous la dernière étape");
        assert.equal((await lookNow({ selector: ".turn .ya-step.is-thought" })).length, 0, "Simple : pas de ligne de réflexion pendant le tour");
        await inDetails(async () => {
          const [head] = await look({ selector: ".ya-steps.is-details .ya-step.is-thought .ya-thought-head" });
          assert.match(head.content, /^Thinking \d+:\d\d$/, `Details : « ${head.content} »`);
          const [text] = await look({ selector: ".ya-steps.is-details .ya-step.is-thought .ya-thought-live", style: ["color"], colors: ["--ya-faint"] });
          assert.match(text.content, /puis je compte ses lignes/, "Details : le texte défile sous la ligne");
          assert.equal(text.style.color, text.colors["--ya-faint"], "Details : en gris");
          assert.ok(text.rect.top >= head.rect.bottom - 0.5, "Details : sous « Thinking »");
        });
      } finally {
        await post({ type: "cancel" });
        await idle();
      }
      assert.equal((await lookNow({ selector: ".ya-thought-live" })).length, 0, "plus rien ne défile après le tour");
      // Bloc sans texte (openai-codex, `reasoningSummary` off) : le début arrive seul.
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "réflexion vide en cours", images: [] });
      try {
        await look({ selector: ".turn .ya-steps .ya-step" });
        await inDetails(async () => {
          const [head] = await look({ selector: ".ya-steps.is-details .ya-step.is-thought .ya-thought-head" });
          assert.match(head.content, /^Thinking \d+:\d\d$/, `Details : le bloc sans texte se voit (« ${head.content} »)`);
          assert.equal((await lookNow({ selector: ".ya-thought-live" })).length, 0, "Details : aucun texte inventé");
        });
        assert.equal((await lookNow({ selector: ".turn .ya-thought-live, .turn .ya-step.is-thought" })).length, 0, "Simple : rien");
      } finally {
        await post({ type: "cancel" });
        await idle();
      }
    },
  ],
  [
    "ticket 48 (réflexion visible) : tour fini : une ligne par bloc en Details (« Thought for N s », dépliable s'il a du texte, sans les marques ; le bloc vide ne s'ouvre pas) ; en Simple, les blocs avec texte dans le repli, à leur place",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "réflexion", images: [] });
      await idle();
      const kinds = async (selector: string) =>
        (await lookAll({ selector, attrs: ["class"] })).map((step) => (/\bis-thought\b/.test(step.attrs.class ?? "") ? "thought" : "cell"));
      await inDetails(async () => {
        assert.deepEqual(await kinds(".turn .ya-steps.is-details .ya-step"), ["thought", "cell", "thought", "cell", "thought"], "Details : une ligne par bloc, vide compris, à sa place");
        // Contrôle de Yusuf (14/12) : la réflexion faite après la dernière cellule reste dans la liste, au-dessus du bilan.
        assert.equal((await lookNow({ selector: ".turn ol.ya-steps.is-details" })).length, 1, "Details : une seule liste d'étapes");
        const [list] = await look({ selector: ".turn ol.ya-steps.is-details" });
        const [summary] = await look({ selector: ".turn .ya-summary" });
        const [lastThought] = (await lookAll({ selector: ".turn .ya-steps.is-details .ya-step.is-thought" })).slice(-1);
        assert.ok(lastThought.rect.bottom <= summary.rect.top + 0.5, `Details : la dernière réflexion au-dessus du bilan (${lastThought.rect.bottom} contre ${summary.rect.top})`);
        assert.ok(list.rect.bottom <= summary.rect.top + 0.5, "Details : le bilan suit la liste");
        const heads = await look({ selector: ".turn .ya-step.is-thought .ya-thought-head", attrs: ["disabled"] }, 3);
        for (const head of heads) assert.match(head.content, /^Thought for (<1|\d+) s$/, `Details : « ${head.content} »`);
        assert.equal(heads[0].attrs.disabled, null, "bloc avec texte : dépliable");
        assert.notEqual(heads[1].attrs.disabled, null, "bloc vide : rien à déplier");
        assert.match(heads[1].content, /^Thought for 1 s$/, "bloc vide : sa durée, de son début à sa fin");
        assert.equal((await probeInput({ userClick: heads[0].content, within: ".turn .ya-steps.is-details > .ya-step.is-thought:first-child" }))?.clicked, "clicked");
        const [text] = await look({ selector: ".turn .ya-step-thought" });
        assert.equal(text.content, "Je lis le fichier.", "texte brut, sans les marques (Q-R5)");
      });
      await look({ selector: ".turn .ya-fold" });
      await userClicks("See the 2 steps");
      assert.deepEqual(await kinds(".turn .ya-steps:not(.is-details) .ya-step"), ["thought", "cell", "cell", "thought"], "Simple : les blocs avec texte dans le repli, à leur place ; pas le bloc vide");
      assert.equal((await lookNow({ selector: ".turn ol.ya-steps:not(.is-details)" })).length, 1, "Simple : une seule liste d'étapes");
      const [simpleLast] = (await lookAll({ selector: ".turn .ya-steps:not(.is-details) .ya-step.is-thought" })).slice(-1);
      const [reply] = await look({ selector: ".turn .ya-reply" });
      assert.ok(simpleLast.rect.bottom <= reply.rect.top + 0.5, "Simple : la dernière réflexion dans le repli, au-dessus de la bulle de l'agent");
      const heads = await look({ selector: ".turn .ya-steps:not(.is-details) .ya-thought-head" }, 2);
      for (const head of heads) assert.match(head.content, /^Thought for (<1|\d+) s$/, `Simple : « ${head.content} »`);
      assert.equal((await probeInput({ userClick: heads[1].content, within: ".turn .ya-steps:not(.is-details) > .ya-step.is-thought:last-child" }))?.clicked, "clicked");
      await look({ selector: ".turn .ya-steps:not(.is-details) .ya-step-thought", text: "je conclus" });
      assert.equal((await lookNow({ selector: ".ya-thought-live" })).length, 0, "rien ne défile après le tour");
    },
  ],
  [
    "ticket 48 (réflexion visible, contrôle du 14/12) : trois tours à la suite, le premier avec ses rangées de fichier, chacun avec sa bulle et sa lune, en Simple et en Details (l'écart entre deux tours est prouvé par le contrôle manuel de Yusuf, pas par ce test)",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      // Un tour avec rangées de fichier, un tour sans, puis un troisième message.
      for (const text of ["métro fini", "réflexion", "réflexion"]) {
        await post({ type: "send", text, images: [] });
        await idle();
      }
      // Dans la page (le fil défile jusqu'au dernier message) : pas une mesure de l'écart.
      const present = async () => {
        await lookAll({ selector: ".turn .ya-reply" }, 3);
        await lookAll({ selector: ".turn .ya-answer-moon" }, 3);
        await lookAll({ selector: ".turn .user-message" }, 3);
        await lookAll({ selector: ".turn .ya-files" });
      };
      await present();
      await inDetails(present);
    },
  ],
  [
    "ticket 48 (PR B) : bascule Simple / Details côté interface seulement : classe de l'écran, aucune trame vers l'agent",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await look({ selector: ".screen.is-simple" });
      const before = receivedAll(control).length;
      await userClicks("Details");
      await look({ selector: ".screen.is-details" });
      await look({ selector: '.topbar [aria-label="View"] button[aria-pressed="true"]', text: "Details" });
      await userClicks("Simple");
      await look({ selector: ".screen.is-simple" });
      await pause(300);
      const after = receivedAll(control).slice(before);
      assert.deepEqual(after.filter((frame) => /simple|details/i.test(JSON.stringify(frame))), [], "la bascule ne part jamais vers l'agent");
    },
  ],
  [
    "ticket 48 (PR B) : bloc d'état Working : surtitre, titre = étape en cours, « Step 1 · m:ss » ; trait qui court, lueur de 400 px ; « Stopped » après Stop",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "travaille", images: [] });
      try {
        const block = await stateBlock("Working", "work");
        assert.equal(block.title, "Running pytest -q", "titre : l'étape en cours");
        assert.match(block.detail, /^Step 1 · 0:\d\d$/, `détail : ${block.detail}`);
        assert.equal(block.run.style["animation-duration"], "1.6s", "segment qui court en 1,6 s");
        assert.ok(Math.abs(block.run.rect.width - block.bar.rect.width * 0.38) <= 2, `segment de ${block.run.rect.width.toFixed(0)} px sur ${block.bar.rect.width.toFixed(0)} (38 %)`);
        const [glow] = await look({ selector: ".ya-glow" });
        const width = (await probe())!.viewport.width;
        assert.ok(Math.abs(glow.rect.width - 400) <= 1 && Math.abs(glow.rect.height - 400) <= 1, `lueur de ${glow.rect.width}×${glow.rect.height} px (400)`);
        assert.ok(glow.rect.top < 0 && glow.rect.right > width, "lueur en haut à droite, débordant du panneau");
      } finally {
        await post({ type: "cancel" });
        await idle();
      }
      const [stopped] = await look({ selector: ".ya-state-eyebrow", text: "Stopped" });
      assert.equal(stopped.content, "Stopped", "surtitre après Stop");
    },
  ],
  [
    "ticket 48 (PR B) : Paused et carte de permission en verre : « Waiting for your OK », Allow / Decline de 40 px, code en mono, touches affichées",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "lent", images: [] });
      try {
        const block = await stateBlock("Paused", "wait");
        assert.equal(block.title, "Waiting for your OK");
        assert.equal(block.detail, "Nothing runs until you answer");
        assert.ok(Math.abs(block.run.rect.width - block.bar.rect.width) <= 1, "trait plein en Paused");
        const [card] = await look({ selector: 'section.ya-permission[aria-label="Permission request"]', style: ["backdrop-filter", "border-top-left-radius"] });
        assert.match(card.style["backdrop-filter"], /blur\(/, `carte en verre : ${card.style["backdrop-filter"]}`);
        assert.ok(parseFloat(card.style["border-top-left-radius"]) >= 14, `coins de la carte : ${card.style["border-top-left-radius"]}`);
        const [heading] = await look({ selector: ".ya-permission-title" });
        assert.equal(heading.content, BOX);
        const [note] = await look({ selector: ".ya-permission-note" });
        assert.equal(note.content, "It runs on your computer, with your access. There is no sandbox.");
        const [code] = await look({ selector: ".ya-permission-code", style: ["font-family"] });
        assert.match(code.style["font-family"], /^"?JetBrains Mono"?(,|$)/, `code en mono : ${code.style["font-family"]}`);
        const buttons = await look({ selector: ".ya-permission-actions button", style: ["background-color"], colors: ["--vscode-foreground"] }, 2);
        assert.deepEqual(buttons.map((button) => button.content), ["Allow", "Decline"]);
        for (const button of buttons) assert.ok(Math.abs(button.rect.height - 40) <= 1, `${button.content} de ${button.rect.height} px (40)`);
        assert.equal(buttons[0].style["background-color"], buttons[0].colors["--vscode-foreground"], "Allow plein");
        const [keys] = await look({ selector: ".ya-permission-keys" });
        assert.equal(keys.content, "y allow · n or esc decline", "touches de la boîte (C3), affichées");
      } finally {
        await post({ type: "cancel" });
        await idle();
      }
    },
  ],
  [
    "ticket 48 (PR B) : Done : « Finished in N seconds », « 2 steps · 2 files changed » (PR C2 : une cellule qui lance puis modifie compte pour deux étapes), trait plein à la couleur de fin",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "carte", images: [] });
      await idle();
      const block = await stateBlock("Done", "done");
      assert.match(block.title, /^Finished in \d+ seconds?$/, `titre : ${block.title}`);
      // PR C2 (Q-C2-4) : la cellule de `carte` lance `bash()` puis modifie : deux étapes, comme la ligne.
      assert.equal(block.detail, "2 steps · 2 files changed");
      assert.ok(Math.abs(block.run.rect.width - block.bar.rect.width) <= 1, "trait plein en Done");
    },
  ],
  [
    "ticket 48 (PR B) : saisie en verre (rayon 18, flou), bouton rond de 32 px, puces de 26 px, effort sans jauge ; ligne de 10,5 px sous la saisie (Q5)",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      const [box] = await look({ selector: ".composer", style: ["border-top-left-radius", "backdrop-filter"] });
      assert.equal(box.style["border-top-left-radius"], "18px", "saisie : coins de 18 px");
      assert.match(box.style["backdrop-filter"], /blur\(/, `saisie en verre : ${box.style["backdrop-filter"]}`);
      const [send] = await look({ selector: ".composer .send", style: ["border-top-left-radius"] });
      assert.ok(Math.abs(send.rect.width - 32) <= 1 && Math.abs(send.rect.height - 32) <= 1, `bouton de ${send.rect.width}×${send.rect.height} px (32)`);
      assert.ok(parseFloat(send.style["border-top-left-radius"]) >= 16, "bouton rond");
      for (const chip of await look({ selector: ".composer-bar .chip" })) assert.ok(Math.abs(chip.rect.height - 26) <= 1, `puce « ${chip.content} » de ${chip.rect.height} px (26)`);
      assert.equal((await lookNow({ selector: ".effort-picker .gauge" })).length, 0, "effort : le libellé seul, sans jauge");
      const [line] = await look({ selector: ".ya-under", style: ["font-size"] });
      await assertScaled(line.style["font-size"], 10.5, "ligne sous la saisie (10,5 px de la maquette)");
      assert.ok(line.rect.top >= box.rect.bottom, "sous la saisie");
      const [mode] = await look({ selector: ".ya-under button", text: "Acts without asking" });
      assert.equal(mode.content, AUTO_BADGE);
    },
  ],
  [
    "ticket 48 (PR B) : en manuel, la ligne sous la saisie dit « Asks before each action » (Q5)",
    async () => {
      setScenario(control, { permissions: "manual" });
      await post({ type: "restartAgent" });
      await ready();
      try {
        const [mode] = await look({ selector: ".ya-under button", text: "Asks before each action" });
        assert.equal(mode.content, "Asks before each action");
      } finally {
        setScenario(control, {});
        await post({ type: "restartAgent" });
        await ready();
      }
    },
  ],
  [
    "ticket 48 (PR B) : bulle de l'utilisateur à droite, coins de 14, 14, 4 et 14 px",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "bonjour", images: [] });
      await idle();
      const [bubble] = await look({
        selector: ".user-message",
        style: ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"],
      });
      const radii = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"].map((name) => bubble.style[name]);
      assert.deepEqual(radii, ["14px", "14px", "4px", "14px"], "coins de la bulle");
      const [transcript] = await look({ selector: ".transcript" });
      assert.ok(transcript.rect.right - bubble.rect.right <= 24, "bulle à droite");
      assert.ok(bubble.rect.left - transcript.rect.left >= 48, "bulle à la largeur de son texte");
    },
  ],
  [
    "ticket 48 (PR B) : texte d'un tour sans cellule, lancé par l'agent ou non, aligné sur la réponse d'un tour avec cellules (contrôle de Yusuf du 12/12)",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "en-têtes", images: [] });
      await idle();
      await post({ type: "send", text: "réveil", images: [] });
      await shows("réveil fini", "réponse du tour lancé par l'agent");
      await idle();
      const [answer] = await look({ selector: ".turn .md", text: "fait" });
      for (const text of ["lancé", "réveil fini"]) {
        const [other] = await look({ selector: ".turn .md", text });
        assert.ok(Math.abs(other.rect.left - answer.rect.left) <= 1, `« ${text} » à ${(other.rect.left - answer.rect.left).toFixed(1)} px de la réponse d'un tour avec cellules`);
      }
    },
  ],
  [
    "ticket 48 (PR B) : historique d'après History.dc.html : groupes Today, Yesterday, Last week ; « current » ; touches affichées ; ↓ passe à la ligne suivante",
    async () => {
      const day = 86_400_000;
      setScenario(control, {
        sessions: [
          { sessionId: "$current", title: "Fix parser", updatedAt: new Date().toISOString() },
          { sessionId: "h-1", title: "Explain leases", updatedAt: new Date(Date.now() - day).toISOString() },
          { sessionId: "h-2", title: "Refactor ACP client", updatedAt: new Date(Date.now() - 3 * day).toISOString() },
        ],
      });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      try {
        await userClicks("History");
        const groups = await look({ selector: ".history-menu .history-group" }, 3);
        assert.deepEqual(groups.map((group) => group.content), ["Today", "Yesterday", "Last week"], "groupes");
        const [current] = await look({ selector: ".history-menu .history-when", text: "current" });
        assert.equal(current.content, "current", "la conversation du panneau : « current »");
        const [keys] = await look({ selector: ".history-menu .history-keys" });
        assert.match(keys.content, /↑ ↓ navigate.*⏎ open.*esc close/, `touches : ${keys.content}`);
        await probeInput({ keys: ["ArrowDown"] });
        const [first] = await look({ selector: ".history-menu .menu-row:focus" });
        assert.ok(first.content.startsWith("Fix parser"), `↓ : première ligne (${first.content})`);
        await probeInput({ keys: ["ArrowDown"] });
        const [second] = await look({ selector: ".history-menu .menu-row:focus" });
        assert.ok(second.content.startsWith("Explain leases"), `↓ : ligne suivante (${second.content})`);
      } finally {
        await probeInput({ keys: ["Escape"] });
        setScenario(control, {});
      }
    },
  ],
  [
    "ticket 48 (PR B) : panneau du kernel accordé : pastilles de 26 px bordées comme les puces, liste ouverte en verre",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "serveur", images: [] });
      await idle();
      // Mesurée une fois son apparition finie (`ya-pill-pop`, une échelle de 360 ms).
      const pill = await waitFor(async () => {
        const [shown] = await lookNow({ selector: ".kernel-pill", style: ["border-top-width"] });
        return shown && Math.abs(shown.rect.height - 26) <= 1 ? shown : undefined;
      }, "pastille de 26 px une fois apparue", 5_000);
      assert.equal(pill.style["border-top-width"], "1px", "pastille bordée");
      await kernelClick({ pill: "commands" });
      try {
        const [stack] = await look({ selector: ".kernel-stack", style: ["backdrop-filter", "border-top-left-radius"] });
        assert.match(stack.style["backdrop-filter"], /blur\(/, `liste en verre : ${stack.style["backdrop-filter"]}`);
        assert.equal(stack.style["border-top-left-radius"], "16px", "coins de 16 px");
      } finally {
        await kernelClick({ pill: "commands" });
      }
    },
  ],
  [
    "ticket 48 (PR B) : bouton Envoyer / Stop entier dans la boîte de saisie, quelle que soit la largeur du panneau (contrôle de Yusuf du 12/12, défaut 1)",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      /** Chaque bouton rond entier dans la boîte, et la boîte dans la page, à chaque largeur. */
      const inside = async (what: string, count: number) => {
        for (const width of [420, 380, 340, 300, 260, 220, 180]) {
          await probeInput({ width });
          const [box] = await look({ selector: ".composer" });
          const sends = await look({ selector: ".composer .send" }, count);
          assert.ok(box.rect.right <= width + 0.5, `${what}, ${width} px : boîte jusqu'à ${box.rect.right.toFixed(0)} px`);
          for (const send of sends) {
            const name = send.content || "bouton rond";
            assert.ok(send.rect.left >= box.rect.left - 0.5 && send.rect.right <= box.rect.right - 1, `${what}, ${width} px : ${name} de ${send.rect.left.toFixed(0)} à ${send.rect.right.toFixed(0)} px, boîte de ${box.rect.left.toFixed(0)} à ${box.rect.right.toFixed(0)} px`);
            assert.ok(Math.abs(send.rect.width - 32) <= 1, `${what}, ${width} px : bouton de ${send.rect.width.toFixed(1)} px (32)`);
          }
        }
      };
      try {
        await probeInput({ type: "un message" });
        await inside("au repos, texte tapé (Send)", 1);
        await probeInput({ width: null, type: "" });
        await post({ type: "send", text: "travaille", images: [] });
        await look({ selector: ".ya-state-eyebrow", text: "Working" });
        await probeInput({ type: "un autre" });
        await inside("pendant un tour, texte tapé (Stop et Send)", 2);
      } finally {
        await probeInput({ width: null, type: "" });
        await post({ type: "cancel" });
        await idle();
      }
    },
  ],
  [
    "ticket 48 (PR B) : carte de permission entière, ni sous les pastilles du kernel ni sous leur fondu ; pastilles revenues après la réponse (contrôle de Yusuf du 12/12, défaut 2)",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "serveur", images: [] });
      await idle();
      await look({ selector: ".dock > .kernel-collapse.is-shown .kernel-pill" });
      await post({ type: "send", text: "lent", images: [] });
      try {
        const [keys] = await look({ selector: ".ya-permission-keys" });
        // Ce que le dock pose au-dessus de lui : les pastilles, et leur fondu (`.dock::before`).
        const [dock] = await look({ selector: ".dock" });
        const band = await waitFor(async () => {
          const pills = await lookNow({ selector: ".dock > .kernel-collapse" });
          const [fade] = (await probeInput({ look: [{ selector: ".dock", pseudo: "::before", style: ["opacity", "height"] }] }))?.looks?.[0]?.items ?? [];
          const pillsTop = pills.length > 0 && pills[0].rect.height > 0 ? pills[0].rect.top : Infinity;
          const fadeTop = fade && parseFloat(fade.style.opacity) > 0 ? dock.rect.top - parseFloat(fade.style.height) : Infinity;
          const top = Math.min(pillsTop, fadeTop);
          return keys.rect.bottom <= top + 0.5 ? { top } : undefined;
        }, `ligne des touches (bas à ${keys.rect.bottom.toFixed(0)} px) au-dessus des pastilles et de leur fondu`, 3_000);
        assert.ok(band.top >= keys.rect.bottom - 0.5);
      } finally {
        await post({ type: "cancel" });
        await idle();
      }
      await look({ selector: ".dock > .kernel-collapse.is-shown .kernel-pill" });
    },
  ],
  [
    "ticket 48 (PR C1, variante A du 13/12) : la ligne des étapes en Simple pendant le tour : une ligne par étape (icône, titre, détail, liens à droite), filet de 1 px, point qui pulse pour l'étape en cours, texte de l'agent sans icône, réflexion masquée ; ellipse du titre en panneau étroit ; sombre et clair ; Details garde l'ancien rendu",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "métro", images: [] });
      try {
        const steps = await look({ selector: ".turn ol.ya-steps > li.ya-step" }, 5);
        assert.equal(steps.length, 5, "4 cellules et 1 texte sur la ligne");
        const titles = await look({ selector: ".ya-step .ya-step-title" }, 4);
        assert.deepEqual(titles.map((title) => title.content), ["Read parser.py", "Ran pytest", "Changed parser.py", "Running pytest"], "titres (Q3), programme seul");
        // « See » une fois l'avant de la cellule retrouvé (lecture du fichier, asynchrone).
        await look({ selector: ".ya-step .ya-step-links", text: "See" });
        const details = await look({ selector: ".ya-step .ya-step-detail" }, 4);
        assert.equal(details[0].content, "lines 30 to 60", "plage lue dans la sortie de read()");
        assert.equal(details[1].content, "error · 2 s", "commande sortie en erreur, durée de son bash()");
        assert.equal(details[2].content, "+2 −1", "modification");
        assert.match(details[3].content, /^0:\d\d$/, `étape en cours : sa durée seule, sans « so far » (${details[3].content})`);
        // Une ligne par étape : icône, titre, détail et liens sur la même ligne, de 28 px de la maquette.
        const rows = await look({ selector: ".ya-step .ya-step-row" }, 4);
        assert.equal(rows.length, 4, "une ligne par cellule");
        for (const [at, row] of rows.entries()) await assertScaled(row.rect.height, 28, `ligne ${at + 1} (28 px de la maquette)`, 1);
        const links = await look({ selector: ".ya-step .ya-step-links" }, 2);
        assert.deepEqual(links.map((link) => link.content), ["Output", "See"], "liens courts : Output (commande en erreur), See (modification) ; pas d'Undo pendant le tour (Q-C3)");
        for (const [at, part] of [...titles, ...details, ...links].entries()) {
          const row = rows.find((candidate) => part.rect.top >= candidate.rect.top - 0.5 && part.rect.bottom <= candidate.rect.bottom + 0.5);
          assert.ok(row, `élément ${at + 1} (« ${part.content} ») dans une seule ligne`);
        }
        for (const link of links) {
          const row = rows.find((candidate) => link.rect.top >= candidate.rect.top - 0.5 && link.rect.bottom <= candidate.rect.bottom + 0.5)!;
          assert.ok(Math.abs(link.rect.right - row.rect.right) <= 1, `liens alignés à droite (${link.rect.right.toFixed(1)} contre ${row.rect.right.toFixed(1)})`);
        }
        assert.ok(details[0].rect.left >= titles[0].rect.right && details[0].rect.left - titles[0].rect.right <= 10, "détail juste après le titre");
        const [titleSize] = await look({ selector: ".ya-step .ya-step-title", style: ["font-size"] });
        await assertScaled(titleSize.style["font-size"], 13, "titre d'étape (13 px de la maquette)");
        await assertScaled((await look({ selector: ".ya-step .ya-step-detail", style: ["font-size"] }))[0].style["font-size"], 12, "détail d'étape (12 px de la maquette)");
        await assertScaled((await look({ selector: ".ya-step .ya-step-links button", style: ["font-size"] }))[0].style["font-size"], 12, "lien (12 px de la maquette)");
        // Texte de l'agent entre deux étapes, sans icône ; plus de rond, de carré ni de matrice.
        const [text] = await look({ selector: ".ya-step.is-text" });
        assert.equal(text.content, "Le test échoue sur les lignes vides.", "texte de l'agent sur la ligne (Q-C1)");
        assert.equal((await lookNow({ selector: ".ya-step.is-text .ya-step-icon" })).length, 0, "texte sans icône");
        assert.equal((await lookNow({ selector: ".turn .thought" })).length, 0, "réflexion masquée en Simple (Q-C1)");
        assert.equal((await lookNow({ selector: ".turn .call-head" })).length, 0, "plus de cartes « Ran N Python cells » en Simple");
        assert.equal((await lookNow({ selector: ".ya-step-node, .ya-step-matrix, .ya-step-seg.is-live" })).length, 0, "plus de rond, de carré, de matrice ni de pointillés");
        for (const [name, bodyClass, theme] of [
          ["Default Dark Modern", "vscode-dark", "dark"],
          ["Default Light Modern", "vscode-light", "light"],
        ] as const) {
          await colorTheme(name, bodyClass);
          // Icône seule de 13 px, sans rond ni fond plein, en --faint ; rouge-orangé en erreur.
          const icons = await look({ selector: ".ya-step .ya-step-icon", style: ["color", "border-top-width", "border-top-left-radius"], colors: ["--ya-faint", "--ya-error"] }, 4);
          const svgs = await look({ selector: ".ya-step .ya-step-icon svg" }, 3);
          assert.equal(svgs.length, 3, `${theme} : trois icônes (l'étape en cours a son point)`);
          for (const [at, svg] of svgs.entries()) await assertScaled(svg.rect.width, 13, `${theme} : icône ${at + 1} (13 px de la maquette)`, 0.5);
          for (const icon of icons) {
            assert.equal(icon.style["border-top-width"], "0px", `${theme} : icône sans rond`);
          }
          assert.equal(icons[0].style.color, icons[0].colors["--ya-faint"], `${theme} : icône en --faint`);
          assert.equal(icons[1].style.color, icons[1].colors["--ya-error"], `${theme} : icône en erreur en --red-ring`);
          // Étape en cours : un point de 7 px à la couleur d'état, avec un halo qui pulse ; titre en --ink.
          const [dot] = await look({ selector: ".ya-step.is-running .ya-step-icon .ya-step-pulse", style: ["background-color", "border-top-left-radius", "animation-name"], colors: ["--ya-st"] });
          await assertScaled(dot.rect.width, 7, `${theme} : point de l'étape en cours (7 px de la maquette)`, 0.5);
          assert.equal(dot.style["background-color"], dot.colors["--ya-st"], `${theme} : point à la couleur d'état`);
          assert.equal(dot.style["animation-name"], "ya-step-pulse", `${theme} : halo qui pulse`);
          const lineTitles = await look({ selector: ".ya-step .ya-step-title", style: ["color"], colors: ["--ya-text", "--ya-text-2"] }, 4);
          assert.equal(lineTitles[0].style.color, lineTitles[0].colors["--ya-text-2"], `${theme} : titre en --ink2`);
          assert.equal(lineTitles[3].style.color, lineTitles[3].colors["--ya-text"], `${theme} : titre de l'étape en cours en --ink`);
          const lineDetails = await look({ selector: ".ya-step .ya-step-detail", style: ["color", "font-weight"], colors: ["--ya-faint", "--ya-error-text"] }, 4);
          assert.equal(lineDetails[0].style.color, lineDetails[0].colors["--ya-faint"], `${theme} : détail en --faint`);
          assert.equal(lineDetails[1].style.color, lineDetails[1].colors["--ya-error-text"], `${theme} : « error · 2 s » en rouge`);
          assert.equal(lineDetails[1].style["font-weight"], "500", `${theme} : « error · 2 s » de poids 500`);
          const [link] = await look({ selector: ".ya-step .ya-step-links button", style: ["color"], colors: ["--ya-faint"] });
          assert.equal(link.style.color, link.colors["--ya-faint"], `${theme} : liens en --faint`);
          // Filet de 1 px en --hair, centré sous les icônes, de la première à la dernière étape.
          const segs = await look({ selector: ".ya-step .ya-step-seg", style: ["width", "background-color"], colors: ["--ya-hair"] }, 4);
          assert.equal(segs.length, 4, `${theme} : un morceau de filet sous chaque étape sauf la dernière`);
          for (const seg of segs) {
            assert.equal(seg.style.width, "1px", `${theme} : filet de 1 px`);
            assert.equal(seg.style["background-color"], seg.colors["--ya-hair"], `${theme} : filet en --hair`);
          }
          const center = icons[0].rect.left + icons[0].rect.width / 2;
          assert.ok(Math.abs(segs[0].rect.left + 0.5 - center) <= 0.5, `${theme} : filet centré sous les icônes (${(segs[0].rect.left + 0.5).toFixed(2)} contre ${center.toFixed(2)})`);
          const first = icons[0].rect.top + icons[0].rect.height / 2;
          const last = icons[3].rect.top + icons[3].rect.height / 2;
          assert.ok(Math.abs(segs[0].rect.top - first) <= 1, `${theme} : le filet part de la première icône`);
          assert.ok(Math.abs(segs[3].rect.bottom - last) <= 1, `${theme} : le filet finit à la dernière icône (${segs[3].rect.bottom.toFixed(1)} contre ${last.toFixed(1)})`);
        }
        await colorTheme("Default Dark Modern", "vscode-dark");
        // Panneau étroit : le titre se coupe d'une ellipse avant le détail, les liens restent sur la ligne.
        const [wide] = await look({ selector: ".ya-step .ya-step-title", text: "Changed parser.py" });
        try {
          await probeInput({ width: 170 });
          const narrow = await waitFor(async () => {
            const [title] = await lookNow({ selector: ".ya-step .ya-step-title", text: "Changed parser.py", style: ["text-overflow", "white-space", "overflow-x"] });
            return title && title.rect.width < wide.rect.width - 4 ? title : undefined;
          }, "titre resserré en panneau étroit");
          assert.equal(narrow.style["text-overflow"], "ellipsis", "titre coupé d'une ellipse");
          assert.equal(narrow.style["white-space"], "nowrap", "titre sur une ligne");
          const [detail] = await lookNow({ selector: ".ya-step .ya-step-detail", text: "+2 −1" });
          assert.ok(detail.rect.left >= narrow.rect.right - 0.5, "le détail vient après le titre coupé");
          const narrowRows = await look({ selector: ".ya-step .ya-step-row" }, 4);
          for (const [at, row] of narrowRows.entries()) await assertScaled(row.rect.height, 28, `panneau étroit : ligne ${at + 1} toujours d'une ligne`, 1);
          const [see] = await lookNow({ selector: ".ya-step .ya-step-links", text: "See" });
          assert.ok(see.rect.right <= narrowRows[2].rect.right + 0.5, "le lien reste dans la ligne");
        } finally {
          await probeInput({ width: null });
        }
        // Output : la sortie de la commande, sous l'étape ; le lien devient « Hide ».
        await userClicks("Output");
        const [output] = await look({ selector: ".ya-step .ya-step-output", style: ["font-family"] });
        assert.match(output.content, /FAILED tests\/test_parser\.py::test_blank_lines/, "sortie de la commande");
        assert.match(output.style["font-family"], /^"?JetBrains Mono"?(,|$)/, "sortie en mono");
        await look({ selector: ".ya-step .ya-step-links", text: "Hide" });
        // Details (C3) : la même ligne en variante A, le code pour titre ; retour en Simple.
        await inDetails(async () => {
          await look({ selector: ".turn ol.ya-steps.is-details" });
        });
        await look({ selector: ".turn ol.ya-steps:not(.is-details)" });
      } finally {
        await colorTheme("Default Dark Modern", "vscode-dark");
        await post({ type: "cancel" });
        await idle();
      }
    },
  ],
  [
    "ticket 48 (PR C1, variante A du 13/12) : la ligne d'un tour fini : commande réussie à sa durée seule (Q-C2), plus de point en cours, See seul sur l'étape une fois le tour fini (l'Undo est sur la rangée du fichier, retour 2 du contrôle de C2), réponse hors de la ligne",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "métro fini", images: [] });
      await idle();
      // C2 : le tour fini replie sa ligne ; on la déplie.
      await userClicks("See the 4 steps");
      const titles = await look({ selector: ".ya-step .ya-step-title" }, 4);
      assert.deepEqual(titles.map((title) => title.content), ["Read parser.py", "Ran pytest", "Changed parser.py", "Ran pytest"]);
      const details = await look({ selector: ".ya-step .ya-step-detail" }, 4);
      assert.equal(details[3].content, "32 s", "commande réussie : sa durée seule (Q-C2)");
      assert.equal((await lookNow({ selector: ".ya-step .ya-step-pulse" })).length, 0, "aucune étape en cours");
      const [answer] = await look({ selector: ".turn .md", text: "les 8 tests passent" });
      assert.equal((await lookNow({ selector: ".ya-steps .md", text: "les 8 tests passent" })).length, 0, "la réponse est hors de la ligne");
      const [list] = await look({ selector: ".turn ol.ya-steps" });
      assert.ok(answer.rect.top >= list.rect.bottom - 0.5, "la réponse vient après la ligne");
      // Retour 2 du contrôle de C2 : un seul Undo par changement, celui de la rangée du fichier ; l'étape garde See.
      await look({ selector: ".ya-files .ya-file-links", text: "Undo" });
      const links = await look({ selector: ".ya-step .ya-step-links" }, 3);
      assert.deepEqual(links.map((link) => link.content), ["Output", "See", "Output"], "liens de l'étape : Output, See, Output ; pas d'Undo");
      assert.equal((await lookNow({ selector: ".ya-steps button", text: "Undo" })).length, 0, "aucun Undo dans la ligne dépliée");
    },
  ],
  [
    "ticket 48 (PR C1, contrôle de Yusuf, points 2 et 3) : en clair, bulle, saisie et carte blanches comme les champs de VS Code, bordure fine ; code en ligne de la maquette (texte, fond --soft, petit rayon, mono), en sombre puis en clair",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "code en ligne", images: [] });
      await idle();
      try {
        for (const [name, bodyClass, theme] of [
          ["Default Dark Modern", "vscode-dark", "dark"],
          ["Default Light Modern", "vscode-light", "light"],
        ] as const) {
          await colorTheme(name, bodyClass);
          const [code] = await look({ selector: ".turn .md :not(pre) > code", style: ["color", "background-color", "border-top-left-radius", "font-family", "font-size", "border-top-width"], colors: ["--ya-text", "--ya-tint"] });
          assert.equal(code.content, "parse()");
          assert.equal(code.style.color, code.colors["--ya-text"], `${theme} : code en ligne à la couleur du texte`);
          assert.equal(code.style["background-color"], code.colors["--ya-tint"], `${theme} : code en ligne sur --ya-tint (--soft)`);
          assert.equal(code.style["border-top-left-radius"], "5px", `${theme} : petit rayon`);
          assert.equal(code.style["border-top-width"], "1px", `${theme} : bordure fine`);
          assert.match(code.style["font-family"], /^"?JetBrains Mono"?(,|$)/, `${theme} : code en mono`);
          await assertScaled(code.style["font-size"], 12, `${theme} : code en ligne (12 px de la maquette)`);
          // Contrôle de Yusuf (.vsix 49096990107) : les pastilles d'une ligne touchaient celles de la suivante.
          // Interligne des réponses à 1,65 (MixedDone), pastille sans marge verticale (padding 0 4px).
          const pills = await look({ selector: ".turn .md :not(pre) > code", style: ["padding-top", "padding-bottom", "padding-left", "padding-right"] });
          assert.equal(pills.length, 2, `${theme} : deux pastilles, une par ligne`);
          assert.deepEqual([pills[0].style["padding-top"], pills[0].style["padding-bottom"], pills[0].style["padding-left"], pills[0].style["padding-right"]], ["0px", "0px", "4px", "4px"], `${theme} : padding 0 4px`);
          const [answer] = await look({ selector: ".turn .md", text: "test_parse_empty", style: ["line-height", "font-size"] });
          assert.ok(Math.abs(parseFloat(answer.style["line-height"]) - 1.65 * parseFloat(answer.style["font-size"])) <= 0.1, `${theme} : interligne de 1,65 comme MixedDone (${answer.style["line-height"]} pour ${answer.style["font-size"]})`);
          assert.ok(pills[1].rect.top - pills[0].rect.top > 1, `${theme} : les deux pastilles sur deux lignes`);
          assert.ok(pills[0].rect.bottom <= pills[1].rect.top, `${theme} : la pastille de la ligne 1 ne déborde pas sur la ligne 2 (bas ${pills[0].rect.bottom.toFixed(1)}, haut de la suivante ${pills[1].rect.top.toFixed(1)})`);
          assert.ok(pills[0].rect.height <= parseFloat(answer.style["line-height"]), `${theme} : pastille de ${pills[0].rect.height.toFixed(1)} px dans une ligne de ${answer.style["line-height"]}`);
          const [bubble] = await look({ selector: ".user-message", style: ["background-color", "background-image", "border-top-width"], colors: ["--vscode-input-background", "--ya-tint"] });
          const [box] = await look({ selector: ".composer", style: ["background-color", "background-image", "border-top-width"], colors: ["--vscode-input-background"] });
          if (theme === "light") {
            for (const [what, item] of [["bulle", bubble], ["saisie", box]] as const) {
              assert.equal(item.style["background-color"], item.colors["--vscode-input-background"], `clair : ${what} de la couleur des champs de VS Code`);
              assert.equal(item.style["background-image"], "none", `clair : ${what} sans dégradé`);
              assert.equal(item.style["border-top-width"], "1px", `clair : ${what} bordée`);
            }
          } else {
            assert.equal(bubble.style["background-color"], bubble.colors["--ya-tint"], "sombre : bulle inchangée (--ya-tint)");
          }
        }
        // La carte de permission, en clair.
        await post({ type: "send", text: "lent", images: [] });
        const [card] = await look({ selector: "section.ya-permission", style: ["background-color", "background-image", "border-top-width"], colors: ["--vscode-input-background"] });
        assert.equal(card.style["background-color"], card.colors["--vscode-input-background"], "clair : carte de la couleur des champs de VS Code");
        assert.equal(card.style["background-image"], "none", "clair : carte sans dégradé");
        assert.equal(card.style["border-top-width"], "1px", "clair : carte bordée");
      } finally {
        if ((await state()).chat.busy) {
          await post({ type: "cancel" });
          await idle();
        }
        await colorTheme("Default Dark Modern", "vscode-dark");
      }
    },
  ],
  [
    "ticket 48 (PR C1, contrôle de Yusuf du 13/12, point 4) : saisie compacte, deux lignes, l'invite sur la première ligne de la zone, en sombre puis en clair",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      try {
        for (const [name, bodyClass, theme] of [
          ["Default Dark Modern", "vscode-dark", "dark"],
          ["Default Light Modern", "vscode-light", "light"],
        ] as const) {
          await colorTheme(name, bodyClass);
          const [input] = await look({ selector: ".composer-input", style: ["line-height", "padding-top", "padding-bottom", "font-size", "font-family"] });
          const [invite] = await look({ selector: ".composer-placeholder", style: ["position", "padding-top", "font-size", "font-family", "pointer-events"] });
          assert.equal(invite.content, "Ask yusAgent", `${theme} : l'invite`);
          assert.ok(Math.abs(invite.rect.top - input.rect.top) <= 1, `${theme} : invite en haut de la zone (${invite.rect.top.toFixed(1)} contre ${input.rect.top.toFixed(1)})`);
          assert.ok(invite.rect.bottom <= input.rect.bottom + 0.5, `${theme} : invite dans la zone (${invite.rect.bottom.toFixed(1)} contre ${input.rect.bottom.toFixed(1)})`);
          assert.equal(invite.style["padding-top"], input.style["padding-top"], `${theme} : même padding que la zone`);
          assert.equal(invite.style["font-size"], input.style["font-size"], `${theme} : même taille que la zone`);
          assert.equal(invite.style["font-family"], input.style["font-family"], `${theme} : même police que la zone`);
          assert.equal(invite.style["pointer-events"], "none", `${theme} : l'invite laisse passer le clic`);
          const lines = 2 * parseFloat(input.style["line-height"]) + parseFloat(input.style["padding-top"]) + parseFloat(input.style["padding-bottom"]);
          assert.ok(Math.abs(input.rect.height - lines) <= 1, `${theme} : zone de deux lignes (${input.rect.height.toFixed(1)} px contre ${lines.toFixed(1)})`);
        }
      } finally {
        await colorTheme("Default Dark Modern", "vscode-dark");
      }
    },
  ],
  [
    "ticket 48 (PR C2) : tour fini replié (« See the 4 steps », un point par étape, le dernier à la couleur du tour), dépliable ; réponse ; rangée du fichier (vrai diff du tour, See, Undo depuis l'instantané d'avant le message, [user-reverted]) ; sombre et clair",
    async () => {
      const file = join(workspace, "src", "parser.py");
      setScenario(control, {
        restorePreview: { available: true, files: [{ status: "M", path: "src/parser.py" }], modifiedOutside: [], uncovered: [] },
        restoreBefore: { "src/parser.py": { before: BEFORE_PARSER, binary: false } },
      });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "métro fini", images: [] });
      await idle();
      try {
        // Repli : une rangée, la ligne masquée.
        const [fold] = await look({ selector: ".turn .ya-fold" });
        assert.equal(fold.content, "See the 4 steps", "texte du repli");
        await assertScaled(fold.rect.height, 28, "rangée du repli (28 px de la maquette)", 1);
        assert.equal((await lookNow({ selector: ".turn ol.ya-steps" })).length, 0, "ligne repliée à la fin du tour");
        const dots = await look({ selector: ".ya-fold .ya-fold-dot" }, 4);
        assert.equal(dots.length, 4, "un point par étape");
        const kinds = await probeInput({ look: ["is-done", "is-error", "is-last"].map((kind) => ({ selector: `.ya-fold .ya-fold-dot.${kind}` })) });
        assert.deepEqual(kinds?.looks?.map((found) => found.items.length), [2, 1, 1], "points : deux finis, une erreur, le dernier à part");
        // Réponse, puis la rangée du fichier, séparée par un filet.
        const [answer] = await look({ selector: ".turn .md", text: "les 8 tests passent" });
        assert.ok(answer.rect.top >= fold.rect.bottom - 0.5, "la réponse suit le repli");
        const [files] = await look({ selector: ".turn .ya-files", style: ["border-top-width"] });
        assert.ok(files.rect.top >= answer.rect.bottom - 0.5, "les fichiers suivent la réponse");
        assert.equal(files.style["border-top-width"], "1px", "filet au-dessus des fichiers");
        const [row] = await look({ selector: ".ya-files .ya-file" });
        await assertScaled(row.rect.height, 28, "rangée de fichier (28 px de la maquette)", 1);
        const [name] = await look({ selector: ".ya-file .ya-file-name" });
        assert.equal(name.content, "parser.py");
        const [detail] = await waitFor(async () => {
          const found = await lookNow({ selector: ".ya-file .ya-file-detail" });
          return found[0]?.content ? found : undefined;
        }, "chiffres du fichier");
        assert.equal(detail.content, "+2 −1", "vrai diff du tour : avant le message contre la fin du tour");
        const links = await waitFor(async () => {
          const found = await lookNow({ selector: ".ya-file .ya-file-links" });
          return found[0]?.content === "See Undo" ? found : undefined;
        }, "liens See et Undo sur la rangée du fichier");
        assert.equal(links[0].content, "See Undo");
        for (const [name, bodyClass, theme] of [
          ["Default Dark Modern", "vscode-dark", "dark"],
          ["Default Light Modern", "vscode-light", "light"],
        ] as const) {
          await colorTheme(name, bodyClass);
          const [done] = await look({ selector: ".ya-fold .ya-fold-dot.is-done", style: ["background-color"], colors: ["--ya-faint"] });
          assert.equal(done.style["background-color"], done.colors["--ya-faint"], `${theme} : point d'une étape finie en --faint`);
          const [error] = await look({ selector: ".ya-fold .ya-fold-dot.is-error", style: ["background-color"], colors: ["--ya-error"] });
          assert.equal(error.style["background-color"], error.colors["--ya-error"], `${theme} : point d'une erreur en --red-ring`);
          const [last] = await look({ selector: ".ya-fold .ya-fold-dot.is-last", style: ["background-color"], colors: ["--ya-done"] });
          assert.equal(last.style["background-color"], last.colors["--ya-done"], `${theme} : dernier point à la couleur du tour (Done, Q-C4)`);
          await assertScaled(last.rect.width, 7, `${theme} : dernier point de 7 px`, 0.5);
          await assertScaled(done.rect.width, 5, `${theme} : point de 5 px`, 0.5);
          const [text] = await look({ selector: ".ya-fold .ya-fold-text", style: ["color"], colors: ["--ya-text-2"] });
          assert.equal(text.style.color, text.colors["--ya-text-2"], `${theme} : texte du repli en --ink2`);
          const [fileName] = await look({ selector: ".ya-file .ya-file-name", style: ["color"], colors: ["--ya-text-2"] });
          assert.equal(fileName.style.color, fileName.colors["--ya-text-2"], `${theme} : nom du fichier en --ink2`);
          const [fileLink] = await look({ selector: ".ya-file .ya-file-links button", style: ["color"], colors: ["--ya-faint"] });
          assert.equal(fileLink.style.color, fileLink.colors["--ya-faint"], `${theme} : liens en --faint`);
        }
        await colorTheme("Default Dark Modern", "vscode-dark");
        // Déplier, replier.
        await userClicks("See the 4 steps");
        await look({ selector: ".turn ol.ya-steps" });
        assert.equal((await look({ selector: ".turn .ya-fold" }))[0].content, "Hide the 4 steps");
        await userClicks("Hide the 4 steps");
        await waitFor(async () => (await lookNow({ selector: ".turn ol.ya-steps" })).length === 0, "ligne repliée de nouveau");
        // See : le fichier avant le message, demandé au pont.
        const pid = lastPid();
        const asked = () => received(control, pid).filter((frame) => frame.method === "_yus/session/restore_preview" && (frame.params as { path?: string })?.path === "src/parser.py").length;
        const before = asked();
        assert.equal((await probeInput({ userClick: "See", within: ".ya-files" }))?.clicked, "clicked");
        await waitFor(() => asked() > before, "restore_preview avec le chemin, pour See");
        // Undo : le fichier reprend son état d'avant le message ; « Undone » ; le message suivant le dit.
        assert.equal((await probeInput({ userClick: "Undo", within: ".ya-files" }))?.clicked, "clicked");
        await waitFor(() => readFileSync(file, "utf8") === BEFORE_PARSER, "fichier remis par Undo");
        await look({ selector: ".ya-file .ya-file-links", text: "Undone" });
        await post({ type: "send", text: "bonjour", images: [] });
        await idle();
        const prompts = received(control, pid).filter((frame) => frame.method === "session/prompt");
        assert.match(JSON.stringify(prompts.at(-1)), /\[user-reverted\] src\/parser\.py/, "le message suivant porte [user-reverted]");
      } finally {
        await colorTheme("Default Dark Modern", "vscode-dark");
      }
    },
  ],
  [
    "ticket 48 (PR C2) : Undo de la rangée seulement si le fichier n'a pas changé depuis la fin du tour : absent au chargement (modifiedOutside), refusé au clic si le fichier change entre-temps ; tour plus ancien : See seul",
    async () => {
      const file = join(workspace, "src", "parser.py");
      const clean = {
        restorePreview: { available: true, files: [{ status: "M", path: "src/parser.py" }], modifiedOutside: [], uncovered: [] },
        restoreBefore: { "src/parser.py": { before: BEFORE_PARSER, binary: false } },
      };
      const changed = { ...clean, restorePreview: { ...clean.restorePreview, modifiedOutside: ["src/parser.py"] } };
      // 1. Au chargement : le fichier a changé depuis la fin du tour.
      setScenario(control, changed);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "métro fini", images: [] });
      await idle();
      const [row] = await look({ selector: ".ya-files .ya-file" });
      await waitFor(async () => (await lookNow({ selector: ".ya-file .ya-file-links" }))[0]?.content === "See", "See seul : fichier changé depuis la fin du tour");
      await pause(500);
      assert.equal((await lookNow({ selector: ".ya-file .ya-file-links" }))[0]?.content, "See", "toujours pas d'Undo");
      assert.ok(row.rect.height > 0);
      // 2. Au clic : le fichier change entre l'affichage et le clic.
      setScenario(control, clean);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "métro fini", images: [] });
      await idle();
      await waitFor(async () => (await lookNow({ selector: ".ya-file .ya-file-links" }))[0]?.content === "See Undo", "Undo affiché");
      const mine = "à la main\n";
      writeFileSync(file, mine);
      setScenario(control, changed);
      assert.equal((await probeInput({ userClick: "Undo", within: ".ya-files" }))?.clicked, "clicked");
      await shows("changed since this turn", "ligne : fichier changé depuis le tour");
      assert.equal(readFileSync(file, "utf8"), mine, "rien n'est écrit");
      await waitFor(async () => (await lookNow({ selector: ".ya-file .ya-file-links" }))[0]?.content === "See", "Undo retiré après le refus");
      // 3. Un tour plus ancien : See seul.
      setScenario(control, clean);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "métro fini", images: [] });
      await idle();
      await waitFor(async () => (await lookNow({ selector: ".ya-file .ya-file-links" }))[0]?.content === "See Undo", "Undo sur le dernier tour");
      await post({ type: "send", text: "bonjour", images: [] });
      await idle();
      await waitFor(async () => (await lookNow({ selector: ".ya-file .ya-file-links" }))[0]?.content === "See", "tour plus ancien : See seul (Q-C2-1)");
    },
  ],
  [
    "ticket 48 (PR C2) : fichier créé pendant le tour : « +2 », Undo le met à la corbeille ; instantanés coupés : pas d'Undo",
    async () => {
      const created = join(workspace, "src", "neuf.py");
      setScenario(control, {
        restorePreview: { available: true, files: [{ status: "A", path: "src/neuf.py" }], modifiedOutside: [], uncovered: [] },
        restoreBefore: { "src/neuf.py": { before: null, binary: false } },
      });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "crée un fichier", images: [] });
      await idle();
      await waitFor(async () => (await lookNow({ selector: ".ya-file .ya-file-detail" }))[0]?.content === "+2", "fichier créé : +2");
      await waitFor(async () => (await lookNow({ selector: ".ya-file .ya-file-links" }))[0]?.content === "See Undo", "Undo sur le fichier créé");
      assert.equal((await probeInput({ userClick: "Undo", within: ".ya-files" }))?.clicked, "clicked");
      await waitFor(() => !existsSync(created), "fichier créé mis à la corbeille");
      await look({ selector: ".ya-file .ya-file-links", text: "Undone" });
      // Instantanés coupés : pas d'Undo.
      setScenario(control, { restorePreview: { available: false, reason: "Workspace snapshots are off: git was not found." } });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "métro fini", images: [] });
      await idle();
      await look({ selector: ".ya-files .ya-file" });
      await pause(800);
      assert.ok(!((await lookNow({ selector: ".ya-file .ya-file-links" }))[0]?.content ?? "").includes("Undo"), "instantanés coupés : pas d'Undo");
    },
  ],
  [
    "ticket 48 (PR C2) : une cellule qui modifie puis relance donne deux étapes, « Changed parser.py » puis « Ran pytest » (Q-C2-4) ; tour arrêté : dernier point aux couleurs de Stopped",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "modifie et relance", images: [] });
      await idle();
      const [fold] = await look({ selector: ".turn .ya-fold" });
      assert.equal(fold.content, "See the 2 steps", "deux étapes pour une cellule");
      await userClicks("See the 2 steps");
      const titles = await look({ selector: ".ya-step .ya-step-title" }, 2);
      assert.deepEqual(titles.map((title) => title.content), ["Changed parser.py", "Ran pytest"]);
      const details = await look({ selector: ".ya-step .ya-step-detail" }, 2);
      assert.deepEqual(details.map((detail) => detail.content), ["+2 −1", "2 s"]);
      const [block] = await look({ selector: ".ya-state-detail" });
      assert.equal(block.content, "2 steps · 1 file changed", "le bloc d'état compte les étapes");
      // Tour arrêté : le dernier point à la couleur de Stopped.
      await post({ type: "send", text: "métro", images: [] });
      await look({ selector: ".ya-step.is-running" });
      await post({ type: "cancel" });
      await idle();
      const lasts = await look({ selector: ".turn .ya-fold .ya-fold-dot.is-last", style: ["background-color"], colors: ["--ya-line-strong"] }, 2);
      const last = lasts.at(-1)!;
      assert.equal(last.style["background-color"], last.colors["--ya-line-strong"], "dernier point aux couleurs de Stopped");
    },
  ],
  [
    "ticket 48 (PR C2, contrôle de Yusuf, retours 2 et 4) : commande tuée par Stop : « stopped » en couleur neutre, icône comprise, pas « error » ; « See 1 step » puis « Hide 1 step »",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "commande arrêtée", images: [] });
      await look({ selector: ".ya-step.is-running" });
      await post({ type: "cancel" });
      await idle();
      const [fold] = await look({ selector: ".turn .ya-fold" });
      assert.equal(fold.content, "See 1 step", "singulier sans « the »");
      await userClicks("See 1 step");
      assert.equal((await look({ selector: ".turn .ya-fold" }))[0].content, "Hide 1 step");
      await look({ selector: ".ya-steps .ya-step.is-stopped" });
      const [title] = await look({ selector: ".ya-step .ya-step-title" });
      assert.equal(title.content, "Ran sleep");
      const [detail] = await look({ selector: ".ya-step .ya-step-detail", style: ["color"], colors: ["--ya-faint", "--ya-error-text"] });
      assert.equal(detail.content, "stopped", "pas « error · 4 s »");
      assert.equal(detail.style.color, detail.colors["--ya-faint"], "détail en couleur neutre");
      const [icon] = await look({ selector: ".ya-step .ya-step-icon", style: ["color"], colors: ["--ya-faint"] });
      assert.equal(icon.style.color, icon.colors["--ya-faint"], "icône en couleur neutre");
      assert.equal((await lookNow({ selector: ".ya-step.is-error" })).length, 0, "aucune étape en erreur");
      const [last] = await look({ selector: ".ya-fold .ya-fold-dot.is-last", style: ["background-color"], colors: ["--ya-line-strong"] });
      assert.equal(last.style["background-color"], last.colors["--ya-line-strong"], "tour arrêté : dernier point gris");
    },
  ],
  [
    "ticket 48 (PR C2, contrôle de Yusuf, retours 1 et 3) : fichier réécrit à l'identique : ni rangée ni « file changed » ; lignes seulement ajoutées : « +2 », jamais « +2 −0 » (rangée et étape)",
    async () => {
      setScenario(control, {
        restorePreview: { available: true, files: [], modifiedOutside: [], uncovered: [] },
        restoreBefore: { "src/calc.py": { before: "x = 1\n", binary: false } },
      });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "réécrit à l'identique", images: [] });
      await idle();
      const [block] = await look({ selector: ".ya-state-detail" });
      assert.equal(block.content, "1 step", "un fichier sans changement net ne compte pas");
      await look({ selector: ".turn .md", text: "Rien à changer." });
      await pause(1000);
      assert.equal((await lookNow({ selector: ".ya-files .ya-file" })).length, 0, "pas de rangée pour un fichier sans changement net");
      // Retour 3 du contrôle de C2 : l'étape dit « no change », sans See ni Undo.
      await userClicks("See 1 step");
      const [same] = await look({ selector: ".ya-step .ya-step-title" });
      assert.equal(same.content, "Changed calc.py");
      assert.equal((await look({ selector: ".ya-step .ya-step-detail" }))[0].content, "no change");
      assert.equal((await lookNow({ selector: ".ya-step .ya-step-links" })).length, 0, "ni See ni Undo");
      assert.equal((await lookNow({ selector: ".ya-state-detail" }))[0]?.content, "1 step", "toujours rien de changé une fois les fichiers du tour connus");
      // Lignes seulement ajoutées à un fichier existant.
      setScenario(control, {
        restorePreview: { available: true, files: [{ status: "M", path: "src/notes.py" }], modifiedOutside: [], uncovered: [] },
        restoreBefore: { "src/notes.py": { before: "a = 1\n", binary: false } },
      });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "ajoute des lignes", images: [] });
      await idle();
      const [row] = await waitFor(async () => {
        const found = await lookNow({ selector: ".ya-file .ya-file-detail" });
        return found[0]?.content ? found : undefined;
      }, "chiffres de la rangée");
      assert.equal(row.content, "+2", "rangée : pas de « −0 »");
      await userClicks("See 1 step");
      const [detail] = await look({ selector: ".ya-step .ya-step-detail" });
      assert.equal(detail.content, "+2", "étape : pas de « −0 »");
    },
  ],
  [
    "ticket 48 (C3, retour 4 du contrôle de C2) : une durée sous la seconde s'écrit « <1 s », pas « 0.0 s »",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "outil", images: [] });
      await idle();
      await userClicks("See 1 step");
      const [detail] = await look({ selector: ".ya-step .ya-step-detail" });
      assert.equal(detail.content, "<1 s");
    },
  ],
  [
    "ticket 48 (C3, point 1) : une lecture par une variable sur la même ligne (« p='calc.py'; print(read(p)) ») se titre « Read calc.py »",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "lit par variable", images: [] });
      await idle();
      await userClicks("See 1 step");
      assert.equal((await look({ selector: ".ya-step .ya-step-title" }))[0].content, "Read calc.py");
      assert.equal((await look({ selector: ".ya-step .ya-step-detail" }))[0].content, "lines 1 to 2");
    },
  ],
  [
    "ticket 48 (C3) : Details pendant le tour, variante A : une ligne de 28 px par étape, le code pour titre (mono), « exit 1 » rouge, sortie de l'erreur, diff en ligne et point qui pulse ; réflexion repliée ; aucun Undo ; sombre et clair",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await userClicks("Details");
      try {
        await post({ type: "send", text: "métro", images: [] });
        await look({ selector: ".ya-steps.is-details .ya-step.is-running" });
        const titles = await look({ selector: ".ya-steps.is-details .ya-step-title", style: ["font-family"] }, 4);
        assert.deepEqual(titles.map((title) => title.content), ['print(read("src/parser.py", 30, 31))', "$ pytest tests/test_parser.py -q", "edit src/parser.py", "$ pytest -q"]);
        for (const title of titles) assert.match(title.style["font-family"], /^"?JetBrains Mono"?(,|$)/, `titre en mono : ${title.style["font-family"]}`);
        const [row] = await look({ selector: ".ya-steps.is-details .ya-step-row" });
        await assertScaled(row.rect.height, 28, "ligne de 28 px de la maquette", 1);
        const details = await look({ selector: ".ya-steps.is-details .ya-step-detail" }, 3);
        assert.equal(details[0].content, "lines 30 to 60");
        assert.equal(details[1].content, "exit 1 · 2 s");
        assert.equal(details[2].content, "+2 −1");
        // Pendant le tour : la sortie de l'erreur et le diff en ligne ouverts, le point qui pulse.
        const [output] = await look({ selector: ".ya-step.is-error .ya-step-output" });
        assert.match(output.content, /FAILED tests\/test_parser\.py::test_blank_lines/);
        const [diff] = await look({ selector: ".ya-steps.is-details .ya-step-diff" });
        assert.ok(diff.content.includes("if line.strip():"), "diff en ligne de la modification");
        await look({ selector: ".ya-steps.is-details .ya-step.is-running .ya-step-pulse" });
        // Réflexion repliée, une ligne (Q-C3-2).
        const [thought] = await look({ selector: ".ya-steps.is-details .ya-step.is-thought" });
        assert.match(thought.content, /^Thought for (<1|\d+) s$/, `réflexion : « ${thought.content} »`);
        assert.equal((await lookNow({ selector: ".ya-steps button", text: "Undo" })).length, 0, "aucun Undo sur les étapes");
        for (const [name, bodyClass, theme] of [
          ["Default Dark Modern", "vscode-dark", "dark"],
          ["Default Light Modern", "vscode-light", "light"],
        ] as const) {
          await colorTheme(name, bodyClass);
          const [error] = await look({ selector: ".ya-step.is-error .ya-step-detail", style: ["color"], colors: ["--ya-error-text"] });
          assert.equal(error.style.color, error.colors["--ya-error-text"], `${theme} : « exit 1 » en --red`);
          const [title] = await look({ selector: ".ya-steps.is-details .ya-step-title", style: ["color"], colors: ["--ya-text-2"] });
          assert.equal(title.style.color, title.colors["--ya-text-2"], `${theme} : code en --ink2`);
          const [block] = await look({ selector: ".ya-step.is-error .ya-step-output", style: ["background-color"], colors: ["--ya-well"] });
          assert.equal(block.style["background-color"], block.colors["--ya-well"], `${theme} : bloc sur --well`);
        }
      } finally {
        await colorTheme("Default Dark Modern", "vscode-dark");
        if ((await state()).chat.busy) {
          await post({ type: "cancel" });
          await idle();
        }
        await userClicks("Simple");
      }
    },
  ],
  [
    "ticket 48 (C3) : Details d'un tour fini : liste dépliée sans repli, blocs fermés que « Output », « Diff » et « Code » rouvrent, ligne de bilan (cellules, éditions, durée ; Q-C3-1), réponse, rangée du fichier ; Simple garde le repli",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "métro fini", images: [] });
      await idle();
      await inDetails(async () => {
        assert.equal((await lookNow({ selector: ".turn .ya-fold" })).length, 0, "pas de repli en Details");
        const [list] = await look({ selector: ".turn ol.ya-steps.is-details" });
        await look({ selector: ".ya-steps.is-details .ya-step-title" }, 4);
        assert.equal((await lookNow({ selector: ".ya-steps.is-details .ya-step-output" })).length, 0, "sorties fermées");
        assert.equal((await lookNow({ selector: ".ya-steps.is-details .ya-step-diff" })).length, 0, "diff fermé");
        // Ligne de bilan entre la liste et la réponse, sans chiffre de session.
        const [summary] = await look({ selector: ".turn .ya-summary", style: ["font-family"] });
        assert.match(summary.content, /^4 cells · 1 edit · (<1|\d+) s$/, `bilan : « ${summary.content} »`);
        assert.match(summary.style["font-family"], /^"?JetBrains Mono"?(,|$)/);
        assert.ok(summary.rect.top >= list.rect.bottom - 0.5, "le bilan suit la liste");
        const [answer] = await look({ selector: ".turn .md", text: "les 8 tests passent" });
        assert.ok(answer.rect.top >= summary.rect.bottom - 0.5, "la réponse suit le bilan");
        await look({ selector: ".turn .ya-files .ya-file" });
        // Les blocs se rouvrent.
        assert.equal((await probeInput({ userClick: "Output", within: ".ya-steps.is-details .ya-step.is-error" }))?.clicked, "clicked");
        await look({ selector: ".ya-step.is-error .ya-step-output", text: "FAILED" });
        await look({ selector: ".ya-step.is-error .ya-step-links", text: "Hide output" });
        assert.equal((await probeInput({ userClick: "Diff", within: ".ya-steps.is-details" }))?.clicked, "clicked");
        await look({ selector: ".ya-steps.is-details .ya-step-diff", text: "if line.strip():" });
        assert.equal((await probeInput({ userClick: "Code", within: ".ya-steps.is-details .ya-step:not(.is-thought):not(.is-text)" }))?.clicked, "clicked");
        await look({ selector: ".ya-steps.is-details .ya-step-code" });
        await look({ selector: ".ya-steps.is-details .ya-step.is-thought" });
      });
      // Simple : le repli, avec la réflexion (§21, Q-R2).
      await look({ selector: ".turn .ya-fold" });
      await userClicks("See the 4 steps");
      // Réflexion visible (§21, Q-R2) : la réflexion avec texte est dans le repli, à sa place, repliée.
      const [simpleThought] = await look({ selector: ".ya-steps .ya-step.is-thought" });
      assert.match(simpleThought.content, /^Thought for (<1|\d+) s$/, `réflexion dans le repli de Simple : « ${simpleThought.content} »`);
      assert.equal((await lookNow({ selector: ".turn .ya-summary" })).length, 0, "pas de ligne de bilan en Simple");
    },
  ],
  [
    "ticket 48 (C3, retour 1 du contrôle) : le compteur de Working part du début du tour, pas de la première vue d'un numéro de tour (premier tour d'une autre conversation, même numéro)",
    async () => {
      setScenario(control, {});
      // Conversation A : son premier tour (numéro 1), vu puis arrêté.
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "travaille", images: [] });
      await stateBlock("Working", "work");
      await post({ type: "cancel" });
      await idle();
      await pause(5_000);
      // Conversation B : son premier tour porte aussi le numéro 1 ; le compteur part de zéro.
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "travaille", images: [] });
      try {
        const block = await stateBlock("Working", "work");
        assert.match(block.detail, /^Step 1 · 0:0[0-2]$/, `détail : ${block.detail} (le tour vient de partir)`);
      } finally {
        await post({ type: "cancel" });
        await idle();
      }
    },
  ],
  [
    "ticket 48 (C3, retours 2 et 5 du contrôle) : bloc de code d'une réponse (fond --well, bordure fine, rayon de 10 px, mono de 12 px, copie en haut à droite, au survol) ; ligatures coupées dans le code, en ligne compris",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "bloc de code", images: [] });
      await idle();
      for (const [name, bodyClass, theme] of [
        ["Default Dark Modern", "vscode-dark", "dark"],
        ["Default Light Modern", "vscode-light", "light"],
      ] as const) {
        await colorTheme(name, bodyClass);
        const [block] = await look({ selector: ".turn .md-code", style: ["background-color", "border-top-width", "border-top-style", "border-top-left-radius"], colors: ["--ya-well"] });
        assert.equal(block.style["background-color"], block.colors["--ya-well"], `${theme} : fond --well`);
        assert.equal(block.style["border-top-width"], "1px", `${theme} : bordure fine`);
        assert.equal(block.style["border-top-style"], "solid", `${theme} : bordure pleine`);
        assert.equal(block.style["border-top-left-radius"], "10px", `${theme} : rayon de 10 px`);
        const [pre] = await look({ selector: ".turn .md-code pre", style: ["font-family", "font-size", "font-variant-ligatures"] });
        assert.match(pre.style["font-family"], /JetBrains Mono/, `${theme} : mono`);
        await assertScaled(pre.style["font-size"], 12, `${theme} : code du bloc (12 px de la maquette)`);
        assert.equal(pre.style["font-variant-ligatures"], "none", `${theme} : pas de ligature dans le bloc`);
        assert.ok(pre.text.includes("a == b and c != d"), `texte du bloc : ${pre.text}`);
        // La copie : dans le coin haut droit du bloc, cachée hors survol ; aucune ligne au-dessus du bloc.
        const [copy] = (await probeInput({ look: [{ selector: ".turn .md-code-copy", style: ["opacity"] }] }))!.looks![0].items;
        assert.equal(copy.style.opacity, "0", `${theme} : copie cachée hors survol`);
        assert.ok(copy.rect.top >= block.rect.top && copy.rect.top - block.rect.top <= 10, `${theme} : copie en haut du bloc (${copy.rect.top} / ${block.rect.top})`);
        assert.ok(copy.rect.right <= block.rect.right && block.rect.right - copy.rect.right <= 10, `${theme} : copie à droite du bloc`);
        assert.ok(pre.rect.top - block.rect.top <= 12, `${theme} : le code commence en haut du bloc, sans ligne au-dessus (${pre.rect.top - block.rect.top} px)`);
        const [inline] = await look({ selector: ".turn .md :not(pre) > code", style: ["font-variant-ligatures"] });
        assert.equal(inline.style["font-variant-ligatures"], "none", `${theme} : pas de ligature dans le code en ligne`);
      }
      await colorTheme("Default Dark Modern", "vscode-dark");
    },
  ],
  [
    "ticket 48 (C3, retours 2, 3 et 4 du contrôle) : Output d'une commande = sa sortie seule, une fois ; ce que la cellule imprime sous le code ; « −1 » dans la police de Simple ; ligatures coupées dans le code, la sortie et le diff",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "trace", images: [] });
      await idle();
      const trace = 'Traceback (most recent call last): File "t.py", line 1, in <module> ZeroDivisionError: division by zero';
      // Simple : Output montre la trace une fois, sans le « 1 » imprimé par la cellule.
      await userClicks("See 1 step", "Output");
      const [simple] = await look({ selector: ".ya-steps .ya-step-output", style: ["font-variant-ligatures"] });
      assert.equal(simple.content, trace, "Simple : la sortie de la commande, une fois");
      assert.equal(simple.style["font-variant-ligatures"], "none", "Simple : pas de ligature dans la sortie");
      await inDetails(async () => {
        const step = ".ya-steps.is-details .ya-step:last-of-type";
        assert.equal((await probeInput({ userClick: "Output", within: step }))?.clicked, "clicked");
        const [output] = await look({ selector: `${step} .ya-step-output`, style: ["font-variant-ligatures"] });
        assert.equal(output.content, trace, "Details : la sortie de la commande, une fois, sans « 1 »");
        assert.equal(output.style["font-variant-ligatures"], "none", "Details : pas de ligature dans la sortie");
        // Le bloc Code : le code, puis ce que la cellule imprime (la trace et « 1 »).
        assert.equal((await probeInput({ userClick: "Code", within: step }))?.clicked, "clicked");
        const [code] = await look({ selector: `${step} .ya-step-code`, style: ["font-variant-ligatures"] });
        assert.ok(code.text.startsWith("r = await bash('python t.py')"), `le code d'abord : ${code.text}`);
        assert.match(code.text, /print\(r\.exit_code\)\s+Traceback[\s\S]*ZeroDivisionError: division by zero\s+1\s*$/, `puis ce que la cellule imprime : ${code.text}`);
        const [pre] = await look({ selector: `${step} .ya-step-code pre`, style: ["font-variant-ligatures"] });
        assert.equal(pre.style["font-variant-ligatures"], "none", "pas de ligature dans le code");
        const [title] = await look({ selector: `${step} .ya-step-title`, style: ["font-variant-ligatures"] });
        assert.equal(title.style["font-variant-ligatures"], "none", "pas de ligature dans le titre en code");
      });
      // Retour 4 : une étape d'édition en Details, « +3 −1 » : le compte dans la police de Simple (le moins de
      // JetBrains Mono est dessiné comme un tiret) ; diff en ligne sans ligature.
      await post({ type: "send", text: "carte", images: [] });
      await idle();
      await userClicks("See the 2 steps");
      const [simpleDel] = await look({ selector: ".ya-steps:not(.is-details) .ya-step-detail .del", style: ["font-family"] });
      await inDetails(async () => {
        const [del] = await look({ selector: ".ya-steps.is-details .ya-step-detail .del", style: ["font-family"] });
        assert.equal(del.content, "−1");
        assert.equal(del.style["font-family"], simpleDel.style["font-family"], `« −1 » dans la police de Simple : ${del.style["font-family"]}`);
        const edit = ".ya-steps.is-details .ya-step:last-of-type";
        assert.equal((await probeInput({ userClick: "Diff", within: edit }))?.clicked, "clicked");
        const [diff] = await look({ selector: `${edit} .ya-step-diff`, style: ["font-variant-ligatures"] });
        assert.equal(diff.style["font-variant-ligatures"], "none", "pas de ligature dans le diff");
      });
    },
  ],
  [
    "ticket 48 (C3, retour 1 du contrôle de C3) : la dernière ligne d'une trace en erreur (« AttributeError: … ») toujours visible, sous le code comme dans Output, en Simple comme en Details",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "trace longue", images: [] });
      await idle();
      /** Le bloc déborde, et son défilement est au bout : la dernière ligne est à l'écran. */
      const atEnd = async (selector: string, last: string, what: string) => {
        const [block] = await look({ selector });
        assert.ok(block.text.trimEnd().endsWith(last), `${what} : finit par « ${last} »`);
        assert.ok(block.scroll.height > block.scroll.client, `${what} : déborde (${block.scroll.height} > ${block.scroll.client}), sinon le test ne prouve rien`);
        assert.ok(block.scroll.top + block.scroll.client >= block.scroll.height - 1, `${what} : la dernière ligne à l'écran (${block.scroll.top} + ${block.scroll.client} / ${block.scroll.height})`);
      };
      await userClicks("See 1 step", "Output");
      await atEnd(".ya-steps:not(.is-details) .ya-step-output", "AssertionError: x vaut 1", "Simple, Output");
      await inDetails(async () => {
        const step = ".ya-steps.is-details .ya-step:last-of-type";
        assert.equal((await probeInput({ userClick: "Code", within: step }))?.clicked, "clicked");
        await atEnd(`${step} .ya-step-print`, "AttributeError: 'BashResult' object has no attribute 'stdout'", "Details, sous le code");
        assert.equal((await probeInput({ userClick: "Output", within: step }))?.clicked, "clicked");
        await atEnd(`${step} .ya-step-output`, "AssertionError: x vaut 1", "Details, Output");
      });
    },
  ],
  [
    "ticket 48 (C3, retour 2 du contrôle de C3) : une cellule qui ne fait qu'un edit() n'a pas d'Output (le diff suffit), ni en Simple ni en Details ; jamais un repr",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "edit seul", images: [] });
      await idle();
      await userClicks("See 1 step");
      await look({ selector: ".ya-steps .ya-step-title", text: "mul.py" });
      assert.equal((await lookNow({ selector: ".ya-steps button", text: "Output" })).length, 0, "Simple : pas d'Output");
      await inDetails(async () => {
        await look({ selector: ".ya-steps.is-details .ya-step-title", text: "edit mul.py" });
        assert.equal((await lookNow({ selector: ".ya-steps.is-details button", text: "Output" })).length, 0, "Details : pas d'Output");
        assert.equal((await lookNow({ selector: ".ya-steps.is-details", text: "\\n" })).length, 0, "aucun repr à l'écran");
      });
    },
  ],
  [
    "ticket 48 (finitions §23.1, §23.5) : le retour en arrière sous la bulle ne paraît qu'au survol de la bulle ou au clavier ; son panneau aux couleurs des blocs de Details",
    async () => {
      setScenario(control, {
        restorePreview: { available: true, files: [{ status: "M", path: "src/parser.py" }], modifiedOutside: [], uncovered: [] },
        restoreBefore: { "src/parser.py": { before: BEFORE_PARSER, binary: false } },
      });
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "métro fini", images: [] });
      await idle();
      const RESTORE = "Restore to before this message";
      const ROW = ".turn .ya-prompt .ya-restore-row";
      const opacity = async () => (await lookAll({ selector: ROW, style: ["opacity"] }))[0].style.opacity;
      await probeInput({ focus: "none" });
      await waitFor(async () => ((await opacity()) === "0" ? true : undefined), `au repos, bouton invisible (opacité ${await opacity()})`, 5000);
      // Au clavier : le bouton reste dans l'ordre de tabulation, et paraît quand il a le focus.
      const focused = await probeInput({ focusOn: ".turn .ya-prompt .ya-restore-button" });
      assert.equal(focused?.active, RESTORE, "le bouton reste atteignable au clavier");
      await waitFor(async () => ((await opacity()) === "1" ? true : undefined), `au clavier, bouton visible (opacité ${await opacity()})`, 5000);
      // Le survol ne se joue pas depuis la sonde : la règle est lue dans la feuille ; le geste, au contrôle manuel.
      const hover = (await probeInput({ rules: [".ya-prompt:hover", ".ya-restore-row"] }))?.rules ?? [];
      assert.ok(hover.some((rule) => /opacity: 1/.test(rule)), `survol de la bulle et de son bouton : opacité 1 (${JSON.stringify(hover)})`);
      const touch = (await probeInput({ rules: ["hover: none", ".ya-restore-row"] }))?.rules ?? [];
      assert.ok(touch.some((rule) => /opacity: 1/.test(rule)), `écran sans survol : toujours visible (${JSON.stringify(touch)})`);
      await probeInput({ focus: "none" });
      // Q-FI3 : le panneau ouvert, comme les blocs de Details (bordure --ya-line, coins de 10 px, fond --ya-well).
      await userClicks(RESTORE);
      try {
        const [panel] = await look({ selector: ".turn .ya-restore", style: ["border-top-color", "border-top-left-radius", "background-color"], colors: ["--ya-line", "--ya-well"] });
        assert.equal(panel.style["border-top-color"], panel.colors["--ya-line"], "panneau : bordure --ya-line");
        assert.equal(panel.style["border-top-left-radius"], "10px", "panneau : coins de 10 px");
        assert.equal(panel.style["background-color"], panel.colors["--ya-well"], "panneau : fond --ya-well");
      } finally {
        await userClicks("Cancel");
      }
    },
  ],
  [
    "ticket 48 (finitions §23.2, Q-FI1) : en-tête allégé : History et New conversation en icônes ; Providers et Settings dans le menu « … », au clavier aussi",
    async () => {
      await defaultScenario();
      const icons = await look({ selector: ".topbar-actions > button", attrs: ["aria-label"] }, 3);
      assert.deepEqual(icons.map((icon) => icon.attrs["aria-label"]), ["History", "More", "New conversation"], "trois boutons dans l'en-tête");
      await userClicks("More");
      const items = await look({ selector: '.more-menu [role="menuitem"]' }, 2);
      assert.deepEqual(items.map((item) => item.content), ["Providers", "Settings"], "le menu « … »");
      await userClicks("Providers");
      try {
        await shows("Providers", "écran Providers");
        await look({ selector: ".ya-settings" });
      } finally {
        await userClicks("Back");
      }
      await userClicks("More", "Settings");
      try {
        await shows("General", "écran Settings");
      } finally {
        await userClicks("Back");
      }
      // Au clavier : le focus sur la première entrée, ↓ passe à la suivante, Échap ferme et rend le focus à « … ».
      await userClicks("More");
      await waitFor(async () => ((await probe())?.active === "Providers" ? true : undefined), "menu ouvert : focus sur Providers", 3000);
      assert.equal((await probeInput({ keys: ["ArrowDown"] }))?.active, "Settings", "↓ : Settings");
      await probeInput({ keys: ["Escape"] });
      await waitFor(async () => ((await lookNow({ selector: ".more-menu" })).length === 0 ? true : undefined), "Échap ferme le menu", 3000);
      assert.equal((await probe())?.active, "More", "Échap rend le focus à « … »");
    },
  ],
  [
    "ticket 48 (finitions §23.4, Q-FI2) : une sélection copiée depuis le bloc Code de Details donne le texte brut seul (pas de version HTML), sans le bouton, une ligne par étape",
    async () => {
      setScenario(control, {});
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "trace", images: [] });
      await idle();
      const CODE = "r = await bash('python t.py')\nprint(r.output)\nprint(r.exit_code)";
      const PRINT = 'Traceback (most recent call last):\n  File "t.py", line 1, in <module>\nZeroDivisionError: division by zero\n1';
      await inDetails(async () => {
        const step = ".ya-steps.is-details .ya-step:last-of-type";
        assert.equal((await probeInput({ userClick: "Code", within: step }))?.clicked, "clicked");
        await look({ selector: `${step} .ya-step-code > pre:first-child` });
        // La copie : l'événement `copy` de la page, avec son presse-papiers. Le vrai presse-papiers ne se remplit
        // pas depuis le test : la commande Copier de VS Code le laissait vide (run 49518887489), et
        // `execCommand("copy")` est refusé sans geste de l'utilisateur (run 49519740502). Ce que la page écrit
        // dans l'événement est ce que le navigateur copie ; le collage réel, au contrôle manuel.
        const copy = async (from: string, to?: string) => {
          const done = await probeInput({ select: { from, to }, copy: true });
          assert.ok(done?.executed && done.copied, `copie jouée sur la sélection de ${from}`);
          return { text: done.copied.text, page: done.copied };
        };
        // Le premier `pre` du bloc : le code (le second, ce que la cellule imprime ; run 49520649531).
        const code = await copy(`${step} .ya-step-code > pre:first-child`);
        assert.deepEqual(code.page?.types, ["text/plain"], `texte brut seul, sans version HTML (vue par la page : ${JSON.stringify(code.page)})`);
        assert.equal(code.text, CODE, "le code : le texte brut, ligne après ligne");
        const block = await copy(`${step} .ya-step-code`);
        assert.ok(block.text.startsWith(`${CODE}\n${PRINT}`), `le bloc : le code, puis ce que la cellule imprime : ${JSON.stringify(block.text)}`);
        assert.equal(block.text.trimEnd(), `${CODE}\n${PRINT}`, `le bloc : rien d'autre (pas le bouton) : ${JSON.stringify(block.text)}`);
        const [title] = await look({ selector: `${step} .ya-step-title` });
        const row = await copy(`${step} .ya-step-row`);
        assert.ok(!row.text.includes("\n"), `la ligne de l'étape sur une ligne : ${JSON.stringify(row.text)}`);
        assert.ok(row.text.startsWith(title.text.trim()), `la ligne commence par son titre : ${JSON.stringify(row.text)}`);
        assert.ok(!/\b(Code|Output)\b/.test(row.text), `sans le texte des liens : ${JSON.stringify(row.text)}`);
      });
    },
  ],
  [
    "ticket 48 (finitions §23.5, Q-FI3, Q-FI5) : réglages à l'accent neutre (interrupteur à l'encre, focus du thème), point « connecté » vert sans halo ; « Ready » pour un service utilisable",
    async () => {
      await defaultScenario();
      // Un service du catalogue ajouté par jeton : utilisable, jamais lancé.
      await post({ type: "mcpSetToken", id: "zoom", token: "zoom-finitions-e2e" });
      await waitFor(
        () => received(control, lastPid()).some((frame) => frame.method === "_yus/mcp/set_token" && (frame.params as { id?: string }).id === "zoom"),
        "_yus/mcp/set_token envoyée",
      );
      try {
        for (const [themeName, bodyClass, theme] of [
          ["Default Dark Modern", "vscode-dark", "dark"],
          ["Default Light Modern", "vscode-light", "light"],
        ] as const) {
          await colorTheme(themeName, bodyClass);
          await fromHeader("Settings");
          try {
            await userClicks("General");
            const [knob] = await look({ selector: ".ya-settings .switch.is-on .switch-knob", style: ["background-color"], colors: ["--ya-ink", "--ya-work-text"] });
            assert.equal(knob.style["background-color"], knob.colors["--ya-ink"], `${theme} : interrupteur allumé, pouce à l'encre`);
            // Écart au §23.5, signalé : la piste allumée est l'encre à 30 % ; --ya-tint-strong est déjà celle de l'interrupteur éteint.
            const [track] = await look({ selector: ".ya-settings .switch.is-on", style: ["background-color"], colors: ["--ya-tint-strong"] });
            assert.notEqual(track.style["background-color"], track.colors["--ya-tint-strong"], `${theme} : interrupteur allumé, piste autre que celle de l'éteint`);
            await userClicks("MCP");
            const [zoom] = await look({ selector: ".ya-settings .row", text: "Zoom" });
            // Le texte affiché (le nom, puis l'état dessous) ; `content` les colle (« ZoomReady », run 49522259768).
            assert.ok(/\bReady\b/.test(zoom.text) && !/Connected/.test(zoom.text), `${theme} : « Ready » pour un service utilisable : ${JSON.stringify(zoom.text)}`);
            const [dot] = await look({ selector: ".ya-settings .badge.is-on", pseudo: "::after", style: ["background-color", "box-shadow"], colors: ["--ya-done"] });
            assert.equal(dot.style["background-color"], dot.colors["--ya-done"], `${theme} : point « connecté » vert (--ya-done)`);
            // Une seule ombre (x, y, flou, étalement), de flou nul : l'anneau seul (run 49523166331 : l'expression d'avant lisait mal l'ordre).
            const lengths = dot.style["box-shadow"].match(/-?[\d.]+px/g) ?? [];
            assert.ok(lengths.length === 4 && lengths[2] === "0px", `${theme} : point sans halo : ${dot.style["box-shadow"]}`);
          } finally {
            await userClicks("Back");
          }
        }
        const rules = (await probeInput({ rules: [".ya-settings"] }))?.rules ?? [];
        assert.ok(rules.length > 50, `règles des réglages lues (${rules.length})`);
        const accents = rules.filter((rule) => /--ya-(accent|work)/.test(rule));
        assert.deepEqual(accents, [], "aucune règle des réglages à la couleur du travail (accent)");
        const outlines = rules.filter((rule) => /outline: (?!none|0)/.test(rule) && !rule.includes("--ya-focus"));
        assert.deepEqual(outlines, [], "les contours de focus des réglages : ceux du thème (--ya-focus)");
      } finally {
        await colorTheme("Default Dark Modern", "vscode-dark");
      }
    },
  ],
];

export async function run(): Promise<void> {
  const failures: string[] = [];
  for (const [name, body] of tests) {
    const started = Date.now();
    try {
      await body();
      console.log(`ok - ${name} (${Date.now() - started} ms)`);
    } catch (error) {
      failures.push(name);
      console.log(`not ok - ${name}\n${error instanceof Error ? error.stack : String(error)}`);
    }
  }
  console.log(`e2e : ${tests.length - failures.length}/${tests.length} réussis`);
  if (failures.length) throw new Error(`${failures.length} test(s) e2e en échec : ${failures.join(" ; ")}`);
}

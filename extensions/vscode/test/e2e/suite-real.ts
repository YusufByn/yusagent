// yusAgent (YA-10, ticket 24, PR 3, étape 6) : e2e dans VS Code contre le vrai binaire (debug),
// provider factice, kernel réel. Lancé par `run-real.ts` (CI seulement).
// - session 1 (manuel, écrit par `run-real.ts`) : cellule avec `bash()` (accord par le bouton de la boîte), `edit()` puis
//   « Revert », refus (fichier absent, « Declined », le tour s'arrête), texte `[user-reverted]` dans
//   le message suivant (fichier de session), Stop pendant une cellule ; rejeu d'un tour arrêté (ticket 48, PR E) ; jetons et cache par tour (ticket 48, PR D) ;
// - ticket 30 : sans réglage `permissions`, la conversation s'ouvre en auto (défaut du binaire),
//   ligne sous la saisie « Acts without asking · no sandbox » (ticket 48, Q5), cellule exécutée sans demande ;
// - session 2 (auto) : étiquette, cellule exécutée sans demande ; tour lancé par l'agent (avis
//   `[bash-done]`, ticket 25) ouvert par `turnStart` et fermé sur `responseBoundary`, message suivant
//   envoyé tout de suite ; suppression pure par `edit()` après un emoji, puis « Revert » (ticket 26 :
//   colonne du pont), fichier revenu octet pour octet ;
// - ticket 28 (reprise, historique, suppression ; clics sur l'élément réellement sous le pointeur) :
//   conversation neuve quittée vide, supprimée (session arrêtée dans le démon, fichier retiré) ;
//   « Restart » après un plantage du pont (SIGKILL) : la conversation revient par `session/load`,
//   avec le tour lancé par l'agent pendant que le chat était fermé ; tour de l'agent en cours au
//   chargement : affiché en cours, message tapé mis en attente jusqu'à sa fin ; historique : retour
//   à une conversation de fond, telle quelle ; double ouverture (un second client ACP tient la
//   conversation) : refus affiché, agent arrêté, puis « Restart » la reprend une fois libérée ;
//   suppression d'une conversation de fond : son agent, sa session du démon, son fichier ;
// - ticket 31 (X3, avant ceux du ticket 28) : skill créé et éteint depuis l'écran, lignes visibles des
//   annonces en direct et rejouées par `session/load` ; permissions changées par le menu de l'étiquette ;
// - ticket 43 : retour en arrière (PR 1) ; « revenir à ce message », fichiers et conversation (PR 3b, X3) ;
// - fin : démon arrêté, aucun processus restant.

import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import * as vscode from "vscode";

import type { AgentState, ChatState, HistoryState, KernelState, Probe, ProbeInput, SessionState, TurnItem, WebviewMessage } from "../../src/protocol";
import { noticesOf, permissionsOf, waitFor } from "../helpers";

interface State {
  agent: AgentState;
  session: SessionState | null;
  chat: ChatState;
  rendered: boolean;
  badge?: number;
  pid?: number;
  saved?: { id: string; path: string };
  history: HistoryState;
  /** Ticket 43 (PR 4) : le kernel de la conversation montrée, tel que le panneau le reçoit. */
  kernel?: KernelState;
}

type Tool = Extract<TurnItem, { kind: "tool" }>;
type Turn = Extract<ChatState["entries"][number], { kind: "turn" }>;

const workspace = process.env.YUSAGENT_E2E_WORKSPACE as string;
const home = process.env.YUSAGENT_E2E_HOME as string;
const temp = process.env.YUSAGENT_E2E_TMP as string;
const binary = process.env.YUSAGENT_E2E_BINARY as string;
const script = process.env.PRIME_AGENT_FAUX_SCRIPT as string;
const SLOW = 90_000;
// Ticket 48 (PR B) : titre de la carte de permission (« this command? » ou « this Python cell? »).
const BOX = "Allow yusAgent to run this";
// Ticket 30 (C1, option B) : l'étiquette discrète de « auto » sans sandbox, comme le TUI.
// Ticket 48 (PR B, Q5) : texte de la ligne sous la saisie en auto.
const AUTO_BADGE = "Acts without asking · no sandbox";
const MANUAL_LABEL = "Asks before each action";
const OLD_BANNER = "Mode auto sans sandbox";
const SETTINGS = () => join(home, ".yusagent", "settings.json");

const state = async () => (await vscode.commands.executeCommand<State>("yusagent._test.state"))!;
const post = (message: WebviewMessage) => vscode.commands.executeCommand("yusagent._test.post", message);
const probe = () => vscode.commands.executeCommand<Probe | undefined>("yusagent._test.probe");
const probeInput = (input: ProbeInput) => vscode.commands.executeCommand<Probe | undefined>("yusagent._test.probeInput", input);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Contrôle de Yusuf : des clics d'utilisateur, dans l'ordre ; chacun doit atteindre son bouton. */
async function userClicks(...texts: string[]): Promise<void> {
  for (const text of texts) {
    const done = await waitFor(async () => {
      const result = await probeInput({ userClick: text });
      return result?.clicked === "clicked" ? result : undefined;
    }, `clic sur « ${text} »`, 5_000);
    assert.equal(done.clicked, "clicked");
  }
}

/**
 * Ticket 48 (PR C3) : la vue Details en variante A (une ligne par étape, son code pour titre, ses
 * blocs dessous). Le test y passe, puis revient en Simple.
 */
async function inDetails(run: () => Promise<void>): Promise<void> {
  await userClicks("Details");
  try {
    await run();
  } finally {
    await userClicks("Simple");
  }
}

/** Le script du provider factice d'une session (lu à sa création) : une réponse par appel au modèle. */
function writeScript(responses: unknown[]): void {
  writeFileSync(script, JSON.stringify({ engine: "faux", responses }));
}
const cell = (id: string, code: string) => ({
  content: [{ type: "toolCall", id, name: "python_repl", arguments: { code } }],
});

async function ready(): Promise<void> {
  await waitFor(async () => {
    const s = await state();
    return s.session?.kind === "open" && s.rendered;
  }, "session ouverte et webview montée", SLOW);
}

async function idle(timeout = SLOW): Promise<void> {
  await waitFor(async () => !(await state()).chat.busy, "tour fini", timeout);
}

/** Ticket 48 (C3) : les éléments affichés d'un sélecteur, dans l'ordre de la page. */
async function looks(selector: string): Promise<{ content: string }[]> {
  return ((await probeInput({ look: [{ selector }] }))?.looks?.[0]?.items ?? []).filter((item) => item.visible);
}

async function shows(text: string, what: string, timeout = SLOW): Promise<string> {
  return waitFor(async () => {
    const shown = (await probe())?.text;
    return shown?.includes(text) ? shown : undefined;
  }, what, timeout);
}

async function tool(id: string): Promise<Tool | undefined> {
  for (const entry of (await state()).chat.entries) {
    if (entry.kind !== "turn") continue;
    const found = entry.items.find((item): item is Tool => item.kind === "tool" && item.id === id);
    if (found) return found;
  }
  return undefined;
}

/** La demande d'accord de `id` est ouverte (sa boîte affichée), puis la réponse. */
async function answer(id: string, optionId: "allow-once" | "reject-once"): Promise<void> {
  await waitFor(async () => (await tool(id))?.status === "pending", `carte ${id} en attente d'accord`, SLOW);
  await shows(BOX, `boîte de ${id}`);
  await post({ type: "permission", toolCallId: id, optionId });
}

/** Le texte de tous les fichiers de session du HOME de test. */
function sessionText(): string {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".jsonl")) out.push(readFileSync(path, "utf8"));
    }
  };
  walk(join(home, ".yusagent"));
  return out.join("\n");
}

/** Les processus du binaire de test encore en vie. */
function leftovers(): string[] {
  try {
    return execFileSync("pgrep", ["-f", binary], { encoding: "utf8" }).split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

const tests: [string, () => Promise<void>][] = [
  [
    "cellule avec bash() : boîte, accord par le bouton, carte avec la commande et son code de sortie",
    async () => {
      writeScript([
        cell("call-bash", "r = await bash('echo lu')\nprint('LU', r.exit_code)"),
        { text: "bash fini" },
        cell("call-edit", "print(await edit('ok.txt', '', 'oui\\n'))"),
        { text: "edit fini" },
        cell("call-deny", "open('refuse.txt', 'w').write('x')"),
        { text: "jamais demandé : le tour s'arrête après un refus" },
        cell("call-slow", "import time\ntime.sleep(30)"),
        { text: "jamais : arrêté" },
      ]);
      await vscode.commands.executeCommand("yusagent.open");
      await ready();
      // Le panneau ouvert, l'ancien rendu des cellules en Details (ticket 48, PR C, C1).
      await inDetails(async () => {
        await post({ type: "send", text: "cellule bash", images: [] });
        await waitFor(async () => (await tool("call-bash"))?.status === "pending", "carte en attente d'accord", SLOW);
        await shows(BOX, "boîte");
        // Ticket 39 (§23) : les boutons ne s'arment qu'après `BUTTONS_DELAY_MS` (minuteur du webview) ; une
        // attente fixe pouvait cliquer un bouton encore désactivé, sans effet. On attend « Allow » actif
        // dans la page, puis on vérifie l'état du bouton au clic.
        await waitFor(
          async () => (await probe())?.boxButtons.some((button) => button.name === "Allow" && !button.disabled),
          "bouton Allow actif",
          SLOW,
        );
        const clicked = await probeInput({ click: "Allow" });
        // Boîte déjà fermée (accord pris), ou clic noté sur un bouton actif ; jamais un clic sur un bouton
        // désactivé (la boîte reste ouverte, `click.disabled` à vrai).
        assert.ok(
          clicked && (clicked.box === null || clicked.box.click?.disabled === false),
          `clic sur « Allow » actif : ${JSON.stringify(clicked?.box)}`,
        );
        await idle();
        const done = await tool("call-bash");
        assert.equal(done?.status, "done");
        assert.deepEqual(
          done?.runs?.map(({ command, exitCode, output }) => ({ command, exitCode, output })),
          [{ command: "echo lu", exitCode: 0, output: "lu\n" }],
        );
        assert.equal(done?.cell?.kind, "shell");
        assert.equal(done?.cell?.command, "echo lu");
        await shows("bash fini", "réponse du modèle");
        // C3 : en Details, la ligne de la cellule, son code pour titre ; « Output » ouvre la sortie du bash()
        // seule (retour 3 du contrôle de C3), « Code » le code puis ce que la cellule imprime.
        await waitFor(async () => (await looks(".ya-steps.is-details .ya-step-title")).some((title) => title.content === "$ echo lu"), "ligne « $ echo lu »", SLOW);
        assert.equal((await probe())?.visibleInert, 0, "aucun bloc inerte affiché");
        assert.equal((await probeInput({ userClick: "Output", within: ".ya-steps.is-details" }))?.clicked, "clicked");
        await waitFor(async () => (await looks(".ya-steps.is-details .ya-step-output")).some((output) => output.content === "lu"), "sortie du bash() ouverte", SLOW);
        assert.equal((await probeInput({ userClick: "Code", within: ".ya-steps.is-details" }))?.clicked, "clicked");
        await waitFor(async () => (await looks(".ya-steps.is-details .ya-step-print")).some((print) => print.content === "LU 0"), "impression de la cellule sous le code", SLOW);
      });
    },
  ],
  [
    "edit() : vrai diff ; Undo de la rangée du fichier (C2 ; C3 : « Revert » retiré), fichier créé à la corbeille, texte [user-reverted] dans le message suivant",
    async () => {
      await post({ type: "send", text: "edit", images: [] });
      await answer("call-edit", "allow-once");
      await idle();
      const file = join(workspace, "ok.txt");
      assert.equal(readFileSync(file, "utf8"), "oui\n");
      const edit = (await tool("call-edit"))!.edits![0];
      assert.deepEqual([edit.shown, edit.created, edit.lines], ["ok.txt", true, [["+", "oui"]]]);
      // La rangée du fichier sous la réponse (instantanés du ticket 43, vrai pont) : « See Undo ».
      await waitFor(async () => (await looks(".ya-files .ya-file-links")).at(-1)?.content === "See Undo", "Undo sur la rangée du fichier", SLOW);
      assert.equal((await probeInput({ userClick: "Undo", within: ".ya-files" }))?.clicked, "clicked");
      await waitFor(() => !existsSync(file), "ok.txt mis à la corbeille", SLOW);
      // Contrôle du ticket 55 : le fichier part avant que l'Undo ne note `[user-reverted]` (`yaUndoFile`) ;
      // « Undone » sur la rangée vient du même passage que la note, le message suivant peut partir.
      await waitFor(async () => (await looks(".ya-files .ya-file-links")).at(-1)?.content === "See Undone", "Undone sur la rangée du fichier", SLOW);
    },
  ],
  [
    "refus : fichier absent, Declined, le tour s'arrête ; le message porte [user-reverted]",
    async () => {
      await post({ type: "send", text: "refus", images: [] });
      await answer("call-deny", "reject-once");
      await idle();
      const declined = await tool("call-deny");
      assert.equal(declined?.status, "failed");
      assert.equal(declined?.declined, true);
      assert.equal(existsSync(join(workspace, "refuse.txt")), false, "la cellule refusée n'a pas tourné");
      assert.ok(sessionText().includes("refus\\n\\n[user-reverted] ok.txt"), "texte fixe à la fin du message, dans la session");
      // La réponse restée dans le script n'a pas été demandée : le prompt suivant la reçoit.
      await post({ type: "send", text: "suivant", images: [] });
      await idle();
      await shows("jamais demandé", "le tour s'était arrêté après le refus");
    },
  ],
  [
    "Stop pendant une cellule : tour annulé en quelques secondes",
    async () => {
      await post({ type: "send", text: "lent", images: [] });
      await answer("call-slow", "allow-once");
      await waitFor(async () => (await tool("call-slow"))?.status === "running", "cellule en cours", SLOW);
      await sleep(1_000);
      const started = Date.now();
      await post({ type: "cancel" });
      await idle(10_000);
      const took = Date.now() - started;
      console.log(`Stop : tour fini en ${took} ms`);
      const turns = (await state()).chat.entries.filter((entry) => entry.kind === "turn");
      assert.equal((turns.at(-1) as { state?: string }).state, "cancelled");
    },
  ],
  [
    "sans réglage (ticket 30) : conversation en auto, étiquette sans bandeau, cellule exécutée sans demande",
    async () => {
      writeFileSync(SETTINGS(), JSON.stringify({}));
      writeScript([cell("call-default", "open('defaut.txt', 'w').write('x')"), { text: "défaut fini" }]);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await waitFor(async () => {
        const s = (await state()).session;
        return s?.kind === "open" && permissionsOf(s.config) === "auto";
      }, "permissions = auto sans réglage", SLOW);
      const shown = await shows(AUTO_BADGE, "étiquette");
      assert.ok(!shown.includes(OLD_BANNER), "plus de bandeau d'alerte");
      await post({ type: "send", text: "défaut", images: [] });
      await idle();
      assert.equal((await tool("call-default"))?.status, "done");
      assert.ok(existsSync(join(workspace, "defaut.txt")), "cellule exécutée");
      assert.equal((await state()).badge, undefined, "aucune demande");
    },
  ],
  [
    "auto : étiquette, cellule exécutée sans demande",
    async () => {
      writeFileSync(SETTINGS(), JSON.stringify({ permissions: "auto" }));
      writeScript([
        cell("call-auto", "open('auto.txt', 'w').write('x')"),
        { text: "auto fini" },
        // Ticket 25 : un bash() jamais lu, puis le tour de réveil sur son avis, puis le message suivant.
        cell("call-launch", "h = bash('sleep 2; echo reveil')\nprint('lancé')"),
        { text: "lancé" },
        { text: "réveil fini" },
        { text: "suivant fini" },
        // Ticket 26 : une suppression pure en milieu de ligne, après un emoji.
        cell("call-cut", "print(await edit('emoji.txt', 'un ', ''))"),
        { text: "coupe fini" },
      ]);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await waitFor(async () => {
        const s = (await state()).session;
        return s?.kind === "open" && permissionsOf(s.config) === "auto";
      }, "permissions = auto", SLOW);
      await post({ type: "send", text: "auto", images: [] });
      await idle();
      assert.equal((await tool("call-auto"))?.status, "done");
      assert.ok(existsSync(join(workspace, "auto.txt")), "cellule exécutée");
      assert.equal((await state()).badge, undefined, "aucune demande");
      // En dernier : un échec ici ne décale pas le script des cas suivants (même session).
      assert.ok(!(await shows(AUTO_BADGE, "étiquette", 5_000)).includes(OLD_BANNER), "plus de bandeau d'alerte");
    },
  ],
  [
    "tour lancé par l'agent (ticket 25) : avis [bash-done], tour fermé sur responseBoundary, message suivant envoyé tout de suite",
    async () => {
      await post({ type: "send", text: "réveil", images: [] });
      const wake = await waitFor(async () => {
        const turn = (await state()).chat.entries.filter((entry) => entry.kind === "turn").at(-1);
        return turn?.kind === "turn" && turn.wake === "bash" && turn.state === "done" ? turn : undefined;
      }, "tour de réveil fini sur sa frontière", SLOW);
      assert.equal(wake.prompt, undefined, "tour lancé par l'agent, sans message");
      await shows("réveil fini", "réponse du réveil");
      assert.equal((await state()).chat.busy, false, "panneau libre après la frontière");
      const started = Date.now();
      await post({ type: "send", text: "suivant", images: [] });
      await shows("suivant fini", "réponse au message suivant", 15_000);
      await idle();
      console.log(`message suivant : réponse en ${Date.now() - started} ms`);
    },
  ],
  [
    "suppression pure après un emoji (ticket 26) : l'avant de la cellule retrouvé octet pour octet, ouvert par « See » (C3 : « Revert » retiré)",
    async () =>
      inDetails(async () => {
        // Sans la colonne du pont, cet « avant » serait ambigu (pas de diff) ; une colonne prise en
        // unités UTF-16 au lieu de points de code remettrait `un ` au mauvais endroit.
        const file = join(workspace, "emoji.txt");
        const original = Buffer.from("garder\n😀 un deux\nfin\n", "utf8");
        writeFileSync(file, original);
        await post({ type: "send", text: "coupe", images: [] });
        await idle();
        await shows("coupe fini", "réponse après la coupe");
        assert.equal(readFileSync(file, "utf8"), "garder\n😀 deux\nfin\n");
        await waitFor(async () => (await tool("call-cut"))?.edits?.[0].revert?.state === "ready", "avant de la cellule retrouvé", SLOW);
        const edit = (await tool("call-cut"))!.edits![0];
        assert.deepEqual([edit.shown, edit.created], ["emoji.txt", false]);
        // Par un clic d'utilisateur sur « See » de l'étape : vscode.diff, l'avant octet pour octet.
        await vscode.commands.executeCommand("workbench.action.closeAllEditors");
        await vscode.commands.executeCommand("yusagent.open");
        assert.equal((await probeInput({ userClick: "See", within: ".ya-steps.is-details" }))?.clicked, "clicked");
        const diff = await waitFor(() => {
          for (const tab of vscode.window.tabGroups.all.flatMap((group) => group.tabs)) {
            if (tab.input instanceof vscode.TabInputTextDiff && tab.input.original.scheme === "yusagent-diff") return tab.input;
          }
          return undefined;
        }, "vscode.diff ouvert", SLOW);
        const before = (await vscode.workspace.openTextDocument(diff.original)).getText();
        assert.ok(Buffer.from(before, "utf8").equals(original), "avant de la cellule octet pour octet");
        await vscode.commands.executeCommand("workbench.action.closeAllEditors");
        await vscode.commands.executeCommand("yusagent.open");
      }),
  ],
];

// Ticket 28.

const turns = async (): Promise<Turn[]> => (await state()).chat.entries.filter((entry): entry is Turn => entry.kind === "turn");
const textOf = (turn: Turn) => turn.items.map((item) => (item.kind === "text" ? item.text : "")).join("");

function alive(pid: number | undefined): boolean {
  if (pid === undefined) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Les sessions vivantes du démon de test (`list --json`) : identifiant du fichier, worker. */
function daemonSessions(): { sessionId: string; workerPid?: number }[] {
  const out = execFileSync(binary, ["list", "--json"], { cwd: workspace, env: process.env, encoding: "utf8", timeout: 30_000 });
  return (JSON.parse(out) as { sessions?: { sessionId: string; workerPid?: number }[] }).sessions ?? [];
}

/** Plantage du pont de la conversation du panneau : SIGKILL, puis « Agent stopped ». */
async function crashBridge(): Promise<void> {
  const pid = (await state()).pid;
  assert.ok(pid, "pid de l'agent");
  process.kill(pid, "SIGKILL");
  await waitFor(async () => (await state()).agent.kind === "failed", "agent arrêté", SLOW);
  await shows("Agent stopped", "état arrêté");
}

/** La conversation revenue (rejeu fini, session ouverte). */
async function loaded(): Promise<void> {
  await waitFor(async () => {
    const s = await state();
    return s.session?.kind === "open" && !s.chat.loading && s.rendered;
  }, "conversation rechargée", SLOW);
}

/** Le menu de l'historique ouvert par un clic, la ligne `title` listée. */
async function historyShows(title: string): Promise<void> {
  await userClicks("History");
  await waitFor(async () => (await state()).history.chats?.some((chat) => chat.title === title), `« ${title} » dans l'historique`, SLOW);
  await shows(title, `ligne « ${title} » affichée`);
}

/**
 * Les fichiers nommés d'après une session (`<id>.*`) à côté de son fichier, hors son journal d'usage,
 * gardé à la suppression (C4) : le fichier lui-même, l'instantané de fenêtre, l'état de scan.
 */
function sessionFiles(path: string): string[] {
  const dir = join(path, "..");
  const stem = basename(path, ".jsonl");
  return readdirSync(dir)
    .filter((name) => name.startsWith(`${stem}.`) && !name.endsWith(".usage.ndjson"))
    .sort();
}

/** Un second client ACP (une autre fenêtre) : le vrai binaire, mêmes HOME, TMPDIR et dossier. */
class OtherWindow {
  private readonly proc: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, (message: Record<string, unknown>) => void>();
  private nextId = 1;

  constructor(args: string[] = []) {
    const env = { ...process.env };
    delete env.PRIME_AGENT_KERNEL_PYTHON;
    this.proc = spawn(binary, ["--mode", "acp", ...args], { cwd: workspace, env, stdio: "pipe" });
    this.proc.stderr.resume();
    createInterface({ input: this.proc.stdout }).on("line", (line) => {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(line) as Record<string, unknown>;
      } catch {
        return;
      }
      if (message.method === undefined && typeof message.id === "number") {
        this.pending.get(message.id)?.(message);
        this.pending.delete(message.id);
      }
    });
  }

  call(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${method} : pas de réponse`)), SLOW);
      this.pending.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }

  /** Fin de stdin, comme une fenêtre fermée. */
  async close(): Promise<void> {
    if (this.proc.exitCode !== null) return;
    const exited = new Promise((resolve) => this.proc.once("exit", resolve));
    this.proc.stdin.end();
    await Promise.race([exited, sleep(15_000)]);
    if (this.proc.exitCode === null) this.proc.kill("SIGKILL");
  }
}

let relaunched: { pid?: number; saved?: { id: string; path: string } } = {};
let background: { pid?: number; saved?: { id: string; path: string } } = {};

const resumeTests: [string, () => Promise<void>][] = [
  [
    "conversation neuve quittée vide (D1, D2) : fermée, supprimée, sa session arrêtée dans le démon",
    async () => {
      // Le script des conversations qui suivent : lu par chaque worker à sa création.
      writeScript([
        cell("call-r1", "h = bash('sleep 3; echo fini')\nprint('lancé')"),
        { text: "relance lancé" },
        { text: "réveil pendant la fermeture" },
        { text: "après relance" },
        cell("call-r2", "h = bash('sleep 2; echo deux')\nprint('lancé 2')"),
        { text: "lancé 2" },
        cell("call-long", "import time\ntime.sleep(15)\nprint('long fini')"),
        { text: "réveil long fini" },
        { text: "en attente fini" },
        cell("call-r3", "h = bash('sleep 2; echo trois')\nprint('lancé 3')"),
        { text: "lancé 3" },
        cell("call-stop", "import time\ntime.sleep(8)\nprint('jamais')"),
        { text: "jamais : arrêté" },
      ]);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      const empty = (await state()).saved;
      assert.ok(empty, "fichier de la conversation vide");
      const worker = daemonSessions().find((row) => row.sessionId === empty.id)?.workerPid;
      assert.ok(alive(worker), "worker de la conversation vide");
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await waitFor(() => !daemonSessions().some((row) => row.sessionId === empty.id), "session vide arrêtée dans le démon", SLOW);
      await waitFor(() => !alive(worker), "worker arrêté", 15_000);
      await waitFor(() => !existsSync(empty.path), "fichier vide retiré", 15_000);
      assert.deepEqual(sessionFiles(empty.path), [], "rien de la conversation vide ne reste");
    },
  ],
  [
    "Restart après un plantage du pont : la conversation revient, avec le tour lancé par l'agent pendant que le chat était fermé",
    async () => {
      await post({ type: "send", text: "relance", images: [] });
      await idle();
      await shows("relance lancé", "réponse avant le plantage");
      const saved = (await state()).saved;
      assert.ok(saved, "fichier de la conversation");
      await crashBridge();
      // Le worker vit sans client : le réveil de son bash() fait un tour, écrit dans le fichier.
      await waitFor(() => readFileSync(saved.path, "utf8").includes("réveil pendant la fermeture"), "tour de réveil fait pendant la fermeture", SLOW);
      await userClicks("Restart");
      await loaded();
      const back = await turns();
      assert.equal(back[0]?.prompt?.text, "relance");
      assert.equal(back[0]?.state, "done");
      const wake = back.find((turn) => turn.wake === "bash");
      assert.ok(wake, `tour de réveil rejoué : ${JSON.stringify(back.map((turn) => [turn.prompt?.text, turn.wake, turn.state]))}`);
      assert.equal(wake.state, "done");
      assert.equal(wake.prompt, undefined);
      assert.match(textOf(wake), /réveil pendant la fermeture/);
      await shows("réveil pendant la fermeture", "réveil affiché");
      await post({ type: "send", text: "suite", images: [] });
      await shows("après relance", "message suivant accepté");
      await idle();
      relaunched = { pid: (await state()).pid, saved: (await state()).saved };
    },
  ],
  [
    "tour de l'agent en cours au chargement (D4) : affiché en cours, message tapé mis en attente jusqu'à sa fin",
    async () => {
      await post({ type: "send", text: "deux", images: [] });
      await idle();
      await shows("lancé 2", "réponse avant le plantage");
      const saved = (await state()).saved!;
      await crashBridge();
      await waitFor(() => readFileSync(saved.path, "utf8").includes("call-long"), "cellule longue du réveil en cours", SLOW);
      await userClicks("Restart");
      await loaded();
      const last = (await turns()).at(-1);
      assert.equal(last?.wake, "bash", "dernier tour : le réveil");
      assert.equal(last?.state, "running", "réveil en cours après le chargement");
      assert.equal((await state()).chat.busy, true, "le chat est occupé (Stop affiché)");
      await post({ type: "send", text: "attente", images: [] });
      await waitFor(async () => (await state()).chat.queue.length === 1, "message en attente", 5_000);
      await waitFor(async () => (await turns()).find((turn) => turn.wake === "bash" && turn.state !== "running" && textOf(turn).includes("réveil long fini")), "réveil fini", SLOW);
      const woke = (await turns()).filter((turn) => turn.wake === "bash").at(-1)!;
      assert.equal(woke.state, "done");
      assert.equal(woke.ms, undefined, "sans durée");
      await shows("en attente fini", "message envoyé après la fin du tour");
      await idle();
      relaunched = { pid: (await state()).pid, saved };
    },
  ],
  [
    "tour de l'agent en cours au chargement (D4) : Stop par un clic, le tour s'arrête dans l'agent",
    async () => {
      await post({ type: "send", text: "trois", images: [] });
      await idle();
      await shows("lancé 3", "réponse avant le plantage");
      const saved = (await state()).saved!;
      await crashBridge();
      await waitFor(() => readFileSync(saved.path, "utf8").includes("call-stop"), "cellule du réveil en cours", SLOW);
      await userClicks("Restart");
      await loaded();
      assert.equal((await turns()).at(-1)?.state, "running", "réveil en cours après le chargement");
      const started = Date.now();
      await userClicks("Stop");
      await idle(10_000);
      assert.equal((await turns()).at(-1)?.state, "cancelled");
      // Arrêté dans l'agent : sans arrêt, la cellule (8 s) finirait et la réponse suivante viendrait.
      await sleep(12_000);
      const text = readFileSync(saved.path, "utf8");
      assert.ok(!text.includes("jamais : arrêté"), "le tour ne continue pas après Stop");
      console.log(`Stop après chargement : tour fini en ${Date.now() - started} ms`);
      relaunched = { pid: (await state()).pid, saved };
    },
  ],
  [
    "historique : une deuxième conversation, puis retour à la première, telle quelle",
    async () => {
      writeScript([{ text: "autre fini" }]);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "autre", images: [] });
      await idle();
      await shows("autre fini", "réponse de la deuxième conversation");
      background = { pid: (await state()).pid, saved: (await state()).saved };
      await historyShows("relance");
      await userClicks("relance");
      await waitFor(async () => (await state()).saved?.id === relaunched.saved?.id, "première conversation dans le panneau", SLOW);
      const s = await state();
      assert.equal(s.pid, relaunched.pid, "même agent : affichée telle quelle");
      assert.equal(s.chat.loading, false);
      assert.equal((await turns())[0]?.prompt?.text, "relance");
      await shows("lancé 3", "conversation affichée");
      assert.ok(alive(background.pid), "la deuxième reste ouverte en fond");
    },
  ],
  [
    "double ouverture (C12) : refus affiché, agent arrêté ; libérée, Restart la reprend depuis son fichier",
    async () => {
      writeScript([{ text: "tenue ailleurs fini" }]);
      const holder = new OtherWindow();
      try {
        await holder.call("initialize", { protocolVersion: 1, clientCapabilities: {} });
        const opened = (await holder.call("session/new", { cwd: workspace, mcpServers: [] })).result as { sessionId: string };
        const answer = await holder.call("session/prompt", { sessionId: opened.sessionId, prompt: [{ type: "text", text: "tenue ailleurs" }] });
        assert.equal((answer.result as { stopReason?: string })?.stopReason, "end_turn", JSON.stringify(answer));
        await historyShows("tenue ailleurs");
        await userClicks("tenue ailleurs");
        await waitFor(async () => {
          const s = await state();
          // `session` : la session ne s'est pas ouverte (D3) ; lu sans le type, pour tourner aussi sans le correctif.
          return s.agent.kind === "failed" && (s.agent as { session?: boolean }).session === true ? s : undefined;
        }, "session refusée", SLOW);
        const shown = await shows("This conversation is open in another window.", "raison du refus affichée");
        assert.match(shown, /Conversation not opened/);
        assert.equal((await state()).pid, undefined, "agent arrêté");
      } finally {
        await holder.close();
      }
      await userClicks("Restart");
      await loaded();
      const back = await turns();
      assert.equal(back[0]?.prompt?.text, "tenue ailleurs");
      await shows("tenue ailleurs fini", "conversation reprise");
    },
  ],
  [
    "suppression d'une conversation de fond : son agent arrêté, sa session arrêtée dans le démon, son fichier retiré",
    async () => {
      const { pid, saved } = background;
      assert.ok(saved && pid, "conversation de fond");
      const worker = daemonSessions().find((row) => row.sessionId === saved.id)?.workerPid;
      assert.ok(alive(worker), "worker de la conversation de fond");
      await historyShows("autre");
      await userClicks("Delete autre", "Delete");
      await waitFor(async () => {
        const chats = (await state()).history.chats;
        return chats !== null && !chats.some((chat) => chat.id === saved.id);
      }, "ligne retirée de l'historique", SLOW);
      assert.equal((await state()).history.error, undefined);
      assert.equal(existsSync(saved.path), false, "fichier retiré");
      assert.deepEqual(sessionFiles(saved.path), [], "rien de la conversation supprimée ne reste");
      assert.equal(existsSync(join(saved.path, "..", "..", "session-artifacts", saved.id)), false, "instantané retiré");
      assert.ok(!daemonSessions().some((row) => row.sessionId === saved.id), "session absente du démon");
      await waitFor(() => !alive(worker) && !alive(pid), "agent et worker arrêtés", 15_000);
    },
  ],
  [
    "fermeture de VS Code avec une conversation neuve vide : sa session et son fichier retirés ; une vide tenue par une autre fenêtre reste",
    async () => {
      // X : neuve, vide, tenue par un autre client ; quittée pour Y (D2), elle doit rester.
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      const held = (await state()).saved;
      assert.ok(held, "fichier de la conversation tenue ailleurs");
      const holder = new OtherWindow(["--resume", held.path]);
      try {
        await holder.call("initialize", { protocolVersion: 1, clientCapabilities: {} });
        // Y : neuve, vide, dans le panneau à la fermeture.
        await post({ type: "newChat", draft: { text: "", images: [] } });
        await ready();
        const empty = (await state()).saved;
        assert.ok(empty && empty.id !== held.id, "fichier de la conversation vide du panneau");
        assert.ok(daemonSessions().some((row) => row.sessionId === empty.id), "session vide dans le démon");
        // Le chemin de `deactivate` (fermeture ou « Reload Window ») : chaque agent s'arrête.
        await vscode.commands.executeCommand("yusagent._test.stopAll");
        await waitFor(() => !existsSync(empty.path), "fichier de la conversation vide retiré", SLOW);
        await waitFor(() => !daemonSessions().some((row) => row.sessionId === empty.id), "session vide arrêtée dans le démon", SLOW);
        assert.deepEqual(sessionFiles(empty.path), [], "rien de la conversation vide ne reste");
        assert.ok(existsSync(held.path), "la conversation tenue ailleurs garde son fichier");
        assert.ok(daemonSessions().some((row) => row.sessionId === held.id), "la conversation tenue ailleurs garde sa session");
      } finally {
        await holder.close();
      }
    },
  ],
];
// Ticket 31 (X3) : écrans skills et réglages, notice `_yus/notice` en direct et au rejeu de
// `session/load`, sélecteur de permissions. Avant les cas du ticket 28 (Restart réutilisé ici).
const x3Tests: [string, () => Promise<void>][] = [
  [
    "skills (ticket 31) : skill créé par l'écran puis message, ligne visible au-dessus ; éteint, ligne du retrait ; lignes rejouées par session/load",
    async () => {
      writeFileSync(SETTINGS(), JSON.stringify({ permissions: "auto" }));
      writeScript([{ text: "x3 un fini" }, { text: "x3 deux fini" }, { text: "x3 trois fini" }]);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      // Le premier prompt construit la session : ce que le modèle sait part de là.
      await post({ type: "send", text: "x3 un", images: [] });
      await idle();
      await userClicks("More", "Settings", "Skills");
      await post({ type: "createSkill", name: "demo-x3", description: "Demo skill." });
      await shows("demo-x3", "skill créé dans la liste");
      await userClicks("Back");
      await post({ type: "send", text: "x3 deux", images: [] });
      await idle();
      const added = "Skills updated: added demo-x3. Sent to the agent.";
      const text = await shows(added, "ligne de l'ajout");
      assert.ok(text.indexOf(added) < text.indexOf("x3 deux"), "au-dessus du message");
      await userClicks("More", "Settings", "Skills", "Use demo-x3", "Back");
      await post({ type: "send", text: "x3 trois", images: [] });
      await idle();
      const removed = "Skills updated: removed demo-x3. Sent to the agent.";
      await shows(removed, "ligne du retrait");
      const live = (await turns()).map((turn) => noticesOf(turn) ?? []);
      assert.deepEqual(live.slice(-3), [[], [added], [removed]], "une ligne par changement, sur son tour");
      await crashBridge();
      await userClicks("Restart");
      await loaded();
      const back = (await turns()).map((turn) => [turn.prompt?.text, noticesOf(turn) ?? []]);
      assert.deepEqual(back, [["x3 un", []], ["x3 deux", [added]], ["x3 trois", [removed]]], "lignes rejouées à leur place");
      await shows(removed, "ligne rejouée affichée");
    },
  ],
  [
    "permissions (ticket 31, C5, C6) : manual par le menu de l'étiquette, la cellule suivante demande ; auto, sans demande",
    async () => {
      writeFileSync(SETTINGS(), JSON.stringify({ permissions: "auto" }));
      writeScript([
        cell("call-x3m", "open('x3m.txt', 'w').write('x')"),
        { text: "x3 manuel fini" },
        cell("call-x3a", "open('x3a.txt', 'w').write('x')"),
        { text: "x3 auto fini" },
      ]);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await userClicks(AUTO_BADGE, "Ask before each tool call");
      await waitFor(async () => {
        const s = (await state()).session;
        return s?.kind === "open" && permissionsOf(s.config) === "manual";
      }, "permissions = manual", SLOW);
      await shows(MANUAL_LABEL, "étiquette manual");
      await post({ type: "send", text: "x3 manuel", images: [] });
      await answer("call-x3m", "allow-once");
      await idle();
      assert.ok(existsSync(join(workspace, "x3m.txt")), "cellule exécutée après l'accord");
      await userClicks(MANUAL_LABEL, "Run tool calls without asking (no sandbox)");
      await waitFor(async () => {
        const s = (await state()).session;
        return s?.kind === "open" && permissionsOf(s.config) === "auto";
      }, "permissions = auto", SLOW);
      await post({ type: "send", text: "x3 auto", images: [] });
      await idle();
      assert.equal((await tool("call-x3a"))?.status, "done");
      assert.ok(existsSync(join(workspace, "x3a.txt")), "cellule exécutée sans demande");
      assert.equal((await state()).badge, undefined, "aucune demande");
    },
  ],
];
// Ticket 39 (X4) : un message pendant un tour (`_yus/session/steer`), après les autres (conversation neuve).
const steerTests: [string, () => Promise<void>][] = [
  [
    "message pendant un tour (ticket 39) : Cmd+Entrée pendant une cellule, le message suit son résultat dans le même tour",
    async () => {
      writeScript([
        cell("call-steer", "import time\nopen('steer-started.txt', 'w').write('x')\ntime.sleep(4)\nprint('cellule finie')"),
        { text: "message pris" },
      ]);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "cellule longue", images: [] });
      await waitFor(() => existsSync(join(workspace, "steer-started.txt")), "cellule commencée", SLOW);
      await post({ type: "send", text: "ajoute ceci", images: [], now: true });
      await idle();
      await shows("message pris", "réponse au message");
      const path = (await state()).saved?.path;
      assert.ok(path, "fichier de la conversation");
      const rows = readFileSync(path, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { type?: string; message?: { role?: string; content?: unknown } })
        .filter((entry) => entry.type === "message")
        .map((entry) => {
          const content = entry.message?.content;
          const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((block: { text?: string }) => block.text ?? "").join("") : "";
          return `${entry.message?.role}:${text}`;
        });
      const result = rows.findIndex((row) => row.startsWith("toolResult:"));
      assert.ok(result >= 0, `résultat de la cellule : ${JSON.stringify(rows)}`);
      assert.deepEqual(rows.slice(result + 1), ["user:ajoute ceci", "assistant:message pris"], "le message suit le résultat, une réponse");
      assert.equal(rows.filter((row) => row === "user:ajoute ceci").length, 1, "envoyé une fois");
      const last = (await turns()).at(-1);
      assert.equal(last?.prompt?.text, "ajoute ceci");
      assert.equal(last?.state, "done");
      assert.deepEqual((await state()).chat.queue, [], "rien en file");
    },
  ],
];
// Ticket 43 (PR 1) : retour en arrière (`_yus/session/rewind`), après les autres (conversation neuve).
// Ticket 43 (§L) : ce test lit ce que le modèle reçoit. Le modèle est un serveur `anthropic-messages`
// local qui garde le corps de chaque requête ; le script du fournisseur factice est retiré pour la
// conversation (sans fichier, le worker prend le vrai moteur, `worker/config.rs:62-67`), et
// `models.json` et les réglages le désignent. La première version lisait le fichier de session, où le
// worker écrit le texte fixe sans que le modèle le reçoive : elle passait à tort.
const REWOUND =
  "[conversation-rewound] The conversation went back to an earlier point; the turns after it are gone from your context. The Python kernel kept its state: variables, imports and background commands from those turns may still exist.";

/** Le modèle local : chaque corps de requête gardé, une réponse texte `answer <n>` en flux SSE. */
/**
 * Ticket 43 (PR 4) : `cell` donne le code d'une cellule `python_repl` à demander quand le dernier message est un
 * prompt de l'utilisateur (pas un résultat d'outil) ; sinon, un texte.
 */
async function modelServer(
  cell?: (prompt: string) => string | undefined,
  // Ticket 48 (PR D) : l'`usage` de la n-ième réponse (champs Anthropic) ; sinon 10 en entrée, 2 en sortie.
  usageOf?: (n: number) => Record<string, number>,
): Promise<{ port: number; bodies: { tools?: unknown[]; messages?: unknown[] }[]; close: () => Promise<void> }> {
  const bodies: { tools?: unknown[]; messages?: unknown[] }[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      try {
        bodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")) as { tools?: unknown[]; messages?: unknown[] });
      } catch {
        bodies.push({});
      }
      const n = bodies.length;
      const usage = usageOf?.(n) ?? { input_tokens: 10, output_tokens: 2 };
      const last = (bodies[n - 1].messages as { role?: string; content?: unknown }[] | undefined)?.at(-1);
      const answersTool = Array.isArray(last?.content) && last.content.some((block: { type?: string }) => block.type === "tool_result");
      const code = cell && last?.role === "user" && !answersTool ? cell(JSON.stringify(last.content)) : undefined;
      const block = code === undefined
        ? { start: { type: "text", text: "" }, delta: { type: "text_delta", text: `answer ${n}` }, stop: "end_turn" }
        : {
            start: { type: "tool_use", id: `toolu_ya43_${n}`, name: "python_repl", input: {} },
            delta: { type: "input_json_delta", partial_json: JSON.stringify({ code }) },
            stop: "tool_use",
          };
      const events: [string, unknown][] = [
        ["message_start", { type: "message_start", message: { id: `msg_ya43_${n}`, type: "message", role: "assistant", model: "ya43-model", content: [], stop_reason: null, stop_sequence: null, usage } }],
        ["content_block_start", { type: "content_block_start", index: 0, content_block: block.start }],
        ["content_block_delta", { type: "content_block_delta", index: 0, delta: block.delta }],
        ["content_block_stop", { type: "content_block_stop", index: 0 }],
        ["message_delta", { type: "message_delta", delta: { stop_reason: block.stop, stop_sequence: null }, usage }],
        ["message_stop", { type: "message_stop" }],
      ];
      const payload = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");
      response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Content-Length": Buffer.byteLength(payload) });
      response.end(payload);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { port, bodies, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

const rewindTests: [string, () => Promise<void>][] = [
  [
    "retour en arrière (ticket 43) : modifier le deuxième message, la troisième requête reçue par le modèle porte le texte fixe une fois, puis le renvoi",
    async () => {
      const model = await modelServer();
      const models = join(home, ".yusagent", "models.json");
      const settingsBefore = existsSync(SETTINGS()) ? readFileSync(SETTINGS(), "utf8") : null;
      try {
        writeFileSync(
          models,
          JSON.stringify({
            providers: {
              ya43: {
                baseUrl: `http://127.0.0.1:${model.port}`,
                apiKey: "ya43-dummy",
                api: "anthropic-messages",
                models: [{ id: "ya43-model", name: "ya43", reasoning: false, input: ["text"], contextWindow: 200000, maxTokens: 32000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
              },
            },
          }),
        );
        const settings = settingsBefore ? (JSON.parse(settingsBefore) as Record<string, unknown>) : {};
        writeFileSync(SETTINGS(), JSON.stringify({ ...settings, defaultProvider: "ya43", defaultModel: "ya43-model" }));
        rmSync(script, { force: true });
        await post({ type: "newChat", draft: { text: "", images: [] } });
        await ready();
        await post({ type: "send", text: "ALPHA", images: [] });
        await idle();
        await post({ type: "send", text: "BRAVO", images: [] });
        await idle();
        const second = (await turns()).find((turn) => turn.prompt?.text === "BRAVO");
        assert.ok(second?.rewindTo, `rewindTo du deuxième tour (turnStart) : ${JSON.stringify(second)}`);
        await post({ type: "send", text: "CHARLIE", images: [], edit: second.id });
        await idle();
        const requests = model.bodies.filter((body) => Array.isArray(body.tools) && body.tools.length > 0);
        assert.equal(requests.length, 3, `trois requêtes de la boucle : ${requests.length}`);
        const third = JSON.stringify(requests[2].messages);
        assert.equal(third.split(REWOUND).length - 1, 1, `le texte fixe une fois dans la troisième requête : ${third}`);
        assert.ok(third.indexOf(REWOUND) < third.indexOf("CHARLIE"), "le texte fixe avant le renvoi");
        assert.ok(!third.includes("BRAVO"), `rien du tour abandonné : ${third}`);
        const shown = await turns();
        assert.deepEqual(shown.map((turn) => turn.prompt?.text), ["ALPHA", "CHARLIE"], "le tour modifié est remplacé");
        assert.equal(shown.at(-1)?.state, "done");
        assert.ok(!shown.some((turn) => textOf(turn).includes("[conversation-rewound]")), "le texte fixe n'est pas affiché");
      } finally {
        if (settingsBefore === null) rmSync(SETTINGS(), { force: true });
        else writeFileSync(SETTINGS(), settingsBefore);
        rmSync(models, { force: true });
        await model.close();
      }
    },
  ],
];

// Ticket 43 (PR 3b, X3) : « revenir à ce message », fichiers et conversation, sur le modèle local du
// test précédent. Le fichier est changé à la main après les deux messages : la boîte de confirmation
// le cite (sa réponse vient de `yusagent._test.restoreAnswer`, une boîte modale ne se clique pas ici).
const FILES_SENTENCE = "Workspace files were restored to how they were at that point.";
const restoreAsks = async () => (await vscode.commands.executeCommand<{ message: string; detail: string }[]>("yusagent._test.restoreAsks")) ?? [];

const restoreTests: [string, () => Promise<void>][] = [
  [
    "restauration (ticket 43, 3b, X3) : fichier changé hors de l'agent, boîte, fichiers et conversation : fichier revenu, D2 avec la phrase des fichiers une fois, tour retiré",
    async () => {
      const model = await modelServer();
      const models = join(home, ".yusagent", "models.json");
      const settingsBefore = existsSync(SETTINGS()) ? readFileSync(SETTINGS(), "utf8") : null;
      const file = join(workspace, "ya43-restore.txt");
      try {
        writeFileSync(
          models,
          JSON.stringify({
            providers: {
              ya43: {
                baseUrl: `http://127.0.0.1:${model.port}`,
                apiKey: "ya43-dummy",
                api: "anthropic-messages",
                models: [{ id: "ya43-model", name: "ya43", reasoning: false, input: ["text"], contextWindow: 200000, maxTokens: 32000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
              },
            },
          }),
        );
        const settings = settingsBefore ? (JSON.parse(settingsBefore) as Record<string, unknown>) : {};
        writeFileSync(SETTINGS(), JSON.stringify({ ...settings, defaultProvider: "ya43", defaultModel: "ya43-model" }));
        rmSync(script, { force: true });
        writeFileSync(file, "before\n");
        await post({ type: "newChat", draft: { text: "", images: [] } });
        await ready();
        await post({ type: "send", text: "ALPHA", images: [] });
        await idle();
        await post({ type: "send", text: "BRAVO", images: [] });
        await idle();
        const second = (await turns()).find((turn) => turn.prompt?.text === "BRAVO");
        assert.ok(second?.rewindTo, `rewindTo du deuxième tour (turnStart) : ${JSON.stringify(second)}`);
        writeFileSync(file, "changed by hand\n");
        await vscode.commands.executeCommand("yusagent._test.restoreAnswer", true);
        const asked = (await restoreAsks()).length;
        await post({ type: "restorePreview", id: second.id });
        const opened = await waitFor(async () => {
          const turn = (await turns()).find((candidate) => candidate.id === second.id);
          return turn?.restore || turn?.items.some((item) => item.kind === "notice" && item.tone === "error") ? turn : undefined;
        }, "panneau de restauration ou erreur", SLOW);
        assert.ok(opened.restore, `le panneau s'ouvre sous le message : ${JSON.stringify(opened.items)}`);
        assert.deepEqual(opened.restore.modifiedOutside, ["ya43-restore.txt"], "le fichier changé à la main, à part");
        await waitFor(async () => (await probe())?.text.includes("Changed outside the agent"), "panneau affiché dans la page", SLOW);
        await post({ type: "restore", id: second.id, files: true, conversation: true });
        await waitFor(async () => !(await turns()).some((turn) => turn.prompt?.text === "BRAVO"), "deuxième tour retiré de la vue", SLOW);
        const asks = await restoreAsks();
        assert.equal(asks.length, asked + 1, "la boîte de confirmation s'ouvre");
        assert.match(asks.at(-1)!.detail, /ya43-restore\.txt/, "elle cite le fichier changé à la main");
        assert.match(asks.at(-1)!.detail, /30 days/, "et l'instantané gardé");
        assert.equal(readFileSync(file, "utf8"), "before\n", "le fichier revient à son contenu d'avant le deuxième message");
        await post({ type: "send", text: "CHARLIE", images: [] });
        await idle();
        const requests = model.bodies.filter((body) => Array.isArray(body.tools) && body.tools.length > 0);
        assert.equal(requests.length, 3, `trois requêtes de la boucle : ${requests.length}`);
        const third = JSON.stringify(requests[2].messages);
        assert.equal(third.split(REWOUND).length - 1, 1, `D2 une fois dans la troisième requête : ${third}`);
        assert.equal(third.split(FILES_SENTENCE).length - 1, 1, `la phrase des fichiers une fois : ${third}`);
        assert.ok(!third.includes("BRAVO"), `rien du tour retiré : ${third}`);
        assert.deepEqual((await turns()).map((turn) => turn.prompt?.text), ["ALPHA", "CHARLIE"], "le deuxième tour a quitté la vue");
      } finally {
        await vscode.commands.executeCommand("yusagent._test.restoreAnswer", false);
        if (settingsBefore === null) rmSync(SETTINGS(), { force: true });
        else writeFileSync(SETTINGS(), settingsBefore);
        rmSync(models, { force: true });
        rmSync(file, { force: true });
        await model.close();
      }
    },
  ],
];
// Ticket 43 (PR 4, X6) : le panneau du kernel sur le vrai binaire, vue visible (`docs/tickets/43-retour-arriere.md`, §Q).
const kernelTests: [string, () => Promise<void>][] = [
  [
    "panneau du kernel (ticket 43, PR 4, X6) : serveur laissé par une cellule, listé avec son port ; variable ; arrêt par le panneau",
    async () => {
      const model = await modelServer((prompt) =>
        prompt.includes("KERNEL")
          ? "import sys\nh = bash(f'exec {sys.executable} -u -m http.server 0 --bind 127.0.0.1')\nx = 41\nprint('started')"
          : undefined,
      );
      const models = join(home, ".yusagent", "models.json");
      const settingsBefore = existsSync(SETTINGS()) ? readFileSync(SETTINGS(), "utf8") : null;
      try {
        writeFileSync(
          models,
          JSON.stringify({
            providers: {
              ya43: {
                baseUrl: `http://127.0.0.1:${model.port}`,
                apiKey: "ya43-dummy",
                api: "anthropic-messages",
                models: [{ id: "ya43-model", name: "ya43", reasoning: false, input: ["text"], contextWindow: 200000, maxTokens: 32000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
              },
            },
          }),
        );
        const settings = settingsBefore ? (JSON.parse(settingsBefore) as Record<string, unknown>) : {};
        writeFileSync(SETTINGS(), JSON.stringify({ ...settings, defaultProvider: "ya43", defaultModel: "ya43-model", permissions: "auto" }));
        rmSync(script, { force: true });
        await post({ type: "newChat", draft: { text: "", images: [] } });
        await ready();
        await post({ type: "send", text: "KERNEL", images: [] });
        await idle();
        const server = await waitFor(async () => {
          const command = (await state()).kernel?.commands.find((candidate) => candidate.command.includes("http.server"));
          return command && command.ports.length > 0 ? command : undefined;
        }, "serveur listé avec son port (vue visible)", SLOW);
        assert.equal(server.status, "running");
        assert.equal((await state()).kernel?.commands.length, 1, "seule la commande laissée tourner");
        await waitFor(async () => (await state()).kernel?.variables.some((variable) => variable.name === "x" && variable.value === "41"), "variable x", SLOW);
        await post({ type: "kernelKill", id: server.id });
        const ended = await waitFor(async () => {
          const command = (await state()).kernel?.commands.find((candidate) => candidate.id === server.id);
          return command?.status === "finished" ? command : undefined;
        }, "serveur arrêté par le panneau", SLOW);
        assert.equal(ended.killed, true);
      } finally {
        if (settingsBefore === null) rmSync(SETTINGS(), { force: true });
        else writeFileSync(SETTINGS(), settingsBefore);
        rmSync(models, { force: true });
        await model.close();
      }
    },
  ],
];
// Ticket 48 (PR D, §20) : jetons et cache par tour, du fournisseur au panneau. Le modèle est le serveur
// `anthropic-messages` local (ticket 43), qui renvoie un `usage` connu : une cellule, puis la réponse.
// Le bilan de Details et la ligne sous la saisie montrent ces chiffres, en direct puis au rejeu.
const usageTests: [string, () => Promise<void>][] = [
  [
    "jetons par tour (ticket 48, PR D) : bilan « 8.1k↑ 70↓ · cache 46% » (sent over 2 requests), sous la saisie « 2% · 4.1k/200k » et « Cache 92% » ; les mêmes après Restart",
    async () => {
      const usages: Record<number, Record<string, number>> = {
        1: { input_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 3000, output_tokens: 50 },
        2: { input_tokens: 200, cache_read_input_tokens: 3800, cache_creation_input_tokens: 100, output_tokens: 20 },
      };
      const model = await modelServer((prompt) => (prompt.includes("JETONS") ? "print('ok')" : undefined), (n) => usages[n] ?? { input_tokens: 10, output_tokens: 2 });
      const models = join(home, ".yusagent", "models.json");
      const settingsBefore = existsSync(SETTINGS()) ? readFileSync(SETTINGS(), "utf8") : null;
      try {
        writeFileSync(
          models,
          JSON.stringify({
            providers: {
              ya48: {
                baseUrl: `http://127.0.0.1:${model.port}`,
                apiKey: "ya48-dummy",
                api: "anthropic-messages",
                models: [{ id: "ya48-model", name: "ya48", reasoning: false, input: ["text"], contextWindow: 200000, maxTokens: 32000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
              },
            },
          }),
        );
        const settings = settingsBefore ? (JSON.parse(settingsBefore) as Record<string, unknown>) : {};
        writeFileSync(SETTINGS(), JSON.stringify({ ...settings, permissions: "auto", defaultProvider: "ya48", defaultModel: "ya48-model" }));
        rmSync(script, { force: true });
        await post({ type: "newChat", draft: { text: "", images: [] } });
        await ready();
        await post({ type: "send", text: "JETONS", images: [] });
        await idle();
        const check = async (when: string) => {
          const turn = (await turns()).at(-1);
          assert.deepEqual(
            turn?.requests?.map((request) => [request.input, request.cacheRead, request.cacheWrite, request.output, request.cache, request.window]),
            [
              [1000, 0, 3000, 50, true, 200000],
              [200, 3800, 100, 20, true, 200000],
            ],
            `${when} : les chiffres du fournisseur, requête par requête : ${JSON.stringify(turn?.requests)}`,
          );
          await userClicks("Details");
          try {
            const tally = await waitFor(async () => (await probeInput({ look: [{ selector: ".turn .ya-summary-tokens", attrs: ["title"] }] }))?.looks?.[0]?.items[0], `${when} : jetons au bilan`, SLOW);
            assert.equal(tally.content, "8.1k↑ 70↓ · cache 46%", `${when} : bilan`);
            assert.equal(tally.attrs.title, "8,100 tokens sent over 2 requests, 70 received; 46% read from the cache", `${when} : infobulle`);
            const [text] = await looks(".ya-under .ya-context-text");
            assert.equal(text?.content, "2% · 4.1k/200k", `${when} : contexte de la dernière requête`);
            const [cache] = await looks(".ya-under .ya-cache");
            assert.equal(cache?.content, "Cache 92%", `${when} : cache de la dernière requête`);
          } finally {
            await userClicks("Simple");
          }
        };
        await check("en direct");
        await crashBridge();
        await userClicks("Restart");
        await loaded();
        await check("au rejeu");
        console.log(`jetons : ${JSON.stringify((await turns()).at(-1)?.requests)}`);
      } finally {
        if (settingsBefore === null) rmSync(SETTINGS(), { force: true });
        else writeFileSync(SETTINGS(), settingsBefore);
        rmSync(models, { force: true });
        await model.close();
      }
    },
  ],
];
// Ticket 48 (PR E, §19) : rejeu d'un tour arrêté pendant une commande. Le kernel finit la cellule en
// `aborted` et la boucle s'arrête sans message `aborted` ; un tour suit. Au rejeu, le tour arrêté revient
// « Stopped » (pas « done »), sa commande « stopped » (pas « error »), le logo yeux fermés.
const replayTests: [string, () => Promise<void>][] = [
  [
    "rejeu d'un tour arrêté (ticket 48, PR E) : Stop pendant un bash(), un second message, Restart ; « Stopped », étape « stopped », logo yeux fermés, second tour fini",
    async () => {
      writeFileSync(SETTINGS(), JSON.stringify({ permissions: "auto" }));
      writeScript([cell("call-zz", "r = await bash('sleep 30')\nprint('jamais', r.exit_code)"), { text: "second fini" }]);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "commande longue", images: [] });
      await waitFor(async () => (await tool("call-zz"))?.status === "running", "commande en cours", SLOW);
      await sleep(1_000);
      await post({ type: "cancel" });
      await idle(10_000);
      assert.equal((await turns()).at(-1)?.state, "cancelled", "arrêté en direct");
      await post({ type: "send", text: "ensuite", images: [] });
      await idle();
      await shows("second fini", "second tour fini");
      await crashBridge();
      await userClicks("Restart");
      await loaded();
      const back = await turns();
      const summary = JSON.stringify(back.map((turn) => [turn.prompt?.text, turn.state]));
      assert.equal(back.length, 2, `deux tours rejoués : ${summary}`);
      assert.equal(back[0].state, "cancelled", `le tour arrêté revient arrêté : ${summary}`);
      const cell0 = await tool("call-zz");
      assert.equal(cell0?.stopped, true, `la commande tuée revient « stopped » : ${JSON.stringify({ status: cell0?.status, stopped: cell0?.stopped })}`);
      assert.equal(back[1].state, "done", "le second tour reste fini");
      await shows("Stopped", "« Stopped » affiché");
      const logos = await waitFor(async () => {
        const found = await looks(".turn .ya-reply svg.ya-logo.is-stopped");
        return found.length > 0 ? found : undefined;
      }, "logo yeux fermés du tour arrêté", SLOW);
      assert.equal(logos.length, 1, "un seul logo arrêté");
      console.log(`rejeu : ${summary}, commande ${cell0?.status} stopped=${cell0?.stopped}`);
    },
  ],
];
// Ticket 48 (réflexion visible, §21) : le provider factice joue trois réponses : un bloc avec texte en Markdown puis
// une cellule, un bloc sans texte (openai-codex, `reasoningSummary` off) puis une cellule, un bloc avec texte puis la
// réponse. Le vrai moteur, le coalesceur et le pont (`_yus/thinking`) ; en direct, une ligne par bloc en Details, les
// blocs avec texte dans le repli de Simple ; au rejeu, les blocs avec texte sans durée (« Thought »), pas le bloc vide.
const thinkingTests: [string, () => Promise<void>][] = [
  [
    "réflexion visible (ticket 48) : trois blocs dont un vide entre deux cellules ; en direct « Thought for N s » par bloc (Details) et les blocs avec texte dans le repli (Simple) ; au rejeu « Thought », sans le bloc vide",
    async () => {
      writeFileSync(SETTINGS(), JSON.stringify({ permissions: "auto" }));
      writeScript([
        { content: [{ type: "thinking", thinking: "**Je lis le fichier.**" }, { type: "toolCall", id: "call-t1", name: "python_repl", arguments: { code: "print(1)" } }] },
        { content: [{ type: "thinking", thinking: "" }, { type: "toolCall", id: "call-t2", name: "python_repl", arguments: { code: "print(2)" } }] },
        { content: [{ type: "thinking", thinking: "je conclus" }, { type: "text", text: "réflexion finie" }], stopReason: "stop" },
      ]);
      await post({ type: "newChat", draft: { text: "", images: [] } });
      await ready();
      await post({ type: "send", text: "RÉFLEXION", images: [] });
      await idle();
      await shows("réflexion finie", "réponse");
      const steps = async (selector: string) =>
        ((await probeInput({ look: [{ selector, attrs: ["class", "disabled"] }] }))?.looks?.[0]?.items ?? [])
          .filter((item) => item.visible)
          .map((item) => (/\bis-thought\b/.test(item.attrs.class ?? "") ? `thought:${item.content}` : "cell"));
      const check = async (when: string, details: RegExp[], simple: RegExp[]) => {
        await userClicks("Details");
        try {
          let seen: string[] = [];
          const shown = await waitFor(async () => {
            seen = await steps(".turn .ya-steps.is-details .ya-step");
            return seen.length === details.length ? seen : undefined;
          }, `${when} : étapes de Details`, SLOW).catch(async (error: unknown) => {
            const items = (await turns()).at(-1)?.items.map((item) => (item.kind === "thought" ? `thought(${JSON.stringify(item.text)}, ms=${item.ms})` : item.kind));
            throw new Error(`${String(error)} ; affiché : ${JSON.stringify(seen)} ; éléments du tour : ${JSON.stringify(items)}`);
          });
          details.forEach((pattern, at) => assert.match(shown[at], pattern, `${when}, Details : ${JSON.stringify(shown)}`));
        } finally {
          await userClicks("Simple");
        }
        await userClicks("See the 2 steps");
        const shown = await steps(".turn .ya-steps:not(.is-details) .ya-step");
        simple.forEach((pattern, at) => assert.match(shown[at] ?? "", pattern, `${when}, Simple : ${JSON.stringify(shown)}`));
        assert.equal(shown.length, simple.length, `${when}, Simple : ${JSON.stringify(shown)}`);
        await userClicks("Hide the 2 steps");
      };
      const timed = /^thought:Thought for (<1|\d+) s$/;
      await check("en direct", [timed, /^cell$/, timed, /^cell$/, timed], [timed, /^cell$/, /^cell$/, timed]);
      await crashBridge();
      await userClicks("Restart");
      await loaded();
      await check("au rejeu", [/^thought:Thought$/, /^cell$/, /^cell$/, /^thought:Thought$/], [/^thought:Thought$/, /^cell$/, /^cell$/, /^thought:Thought$/]);
      const replayed = (await turns()).at(-1)?.items.filter((item) => item.kind === "thought").map((item) => (item.kind === "thought" ? item.text : ""));
      assert.deepEqual(replayed, ["**Je lis le fichier.**", "je conclus"], "au rejeu : le texte des blocs, pas le bloc vide");
      console.log(`réflexion : ${JSON.stringify(replayed)}`);
    },
  ],
];
tests.push(...x3Tests, ...resumeTests, ...steerTests, ...rewindTests, ...restoreTests, ...kernelTests, ...replayTests, ...usageTests, ...thinkingTests);

/** Après un échec : chaque cellule de la conversation (statut, sortie, fichiers), et le workspace. */
async function diagnose(): Promise<void> {
  for (const entry of (await state()).chat.entries) {
    if (entry.kind !== "turn") continue;
    for (const item of entry.items) {
      if (item.kind !== "tool") continue;
      const edits = item.edits?.map((edit) => ({ path: edit.path, revert: edit.revert }));
      console.log(`  cellule ${item.id} ${item.status} : ${JSON.stringify({ output: item.output?.slice(0, 600), edits })}`);
    }
  }
  console.log(`  workspace : ${JSON.stringify(readdirSync(workspace))} ; cwd du binaire : ${process.env.YUSAGENT_E2E_WORKSPACE}`);
}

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
      await diagnose();
      if ((await state()).chat.busy) {
        await post({ type: "cancel" });
        await idle(15_000).catch(() => undefined);
      }
    }
  }
  // Arrêt : les agents de l'extension (fin de stdin), le superviseur de ce TMPDIR, puis plus aucun
  // processus du binaire.
  await vscode.commands.executeCommand("yusagent._test.stopAll");
  try {
    execFileSync("pkill", ["-TERM", "-f", `${temp}/yusagent-`]);
  } catch {
    // Rien à arrêter.
  }
  let left: string[] = [];
  try {
    left = await waitFor(() => (leftovers().length === 0 ? [] : false), "processus arrêtés", 30_000);
  } catch {
    left = leftovers();
  }
  console.log(`processus restants : ${left.length === 0 ? "aucun" : left.join(", ")}`);
  if (left.length > 0) failures.push("processus restants");
  console.log(`e2e vrai binaire : ${tests.length - failures.length}/${tests.length} réussis`);
  if (failures.length) throw new Error(`${failures.length} test(s) e2e en échec : ${failures.join(" ; ")}`);
}

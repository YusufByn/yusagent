// yusAgent (YA-10, ticket 48, PR C, C1) : les étapes d'un tour, telles que la ligne de la vue Simple
// les montre (maquettes MixedWorking, MixedDone, MixedPermission ; `docs/tickets/48-design.md` §11).
// Fonctions pures, sans DOM : la webview les affiche (`webview/ya-steps.tsx`), les tests unitaires
// les lisent.
// - Une étape par cellule ; les textes et notices placés avant la dernière cellule sont des étapes
//   sans symbole (Q-C1) ; ce qui suit la dernière cellule est la réponse, hors de la ligne ; la
//   réflexion n'y est pas (masquée en Simple).
// - Titre (Q3) : passé une fois finie, présent pendant, impératif en attente ; une commande par son
//   programme seul (« Ran pytest »).
// - Détail : plage lue dans la sortie de `read()` (Q-C5), erreur, durée (celle des `bash()` d'une
//   commande, vraie au rejeu ; celle mesurée par l'extension sinon, absente au rejeu, Q-C6), lignes
//   changées, liens.
import type { BashRun, Cell, DiffLine, TurnItem } from "../protocol";
import type { Turn } from "./turn-state";
import { plainThought } from "./thinking";
import { tallyText, tallyTip, turnTokens } from "./usage";

type Tool = Extract<TurnItem, { kind: "tool" }>;

/** `done` ; `error` : levée, ou un `bash()` au code de sortie non nul ; `running` ; `waiting` : accord demandé ; `declined` ; `unrun` : jamais lancée ; `stopped` : tour arrêté pendant. */
export type StepState = "done" | "error" | "running" | "waiting" | "declined" | "unrun" | "stopped";

export type StepIcon = Cell["kind"];

export type StepDetail = {
  /** Première et dernière ligne rendues par `read()`. */
  range?: [number, number];
  error?: boolean;
  /** Durée connue, en ms. */
  ms?: number;
  /** Lignes ajoutées et retirées ; `created` : un fichier créé (ajouts seuls). */
  lines?: { added: number; removed: number; created: boolean };
  /** Le lien « See changes ». */
  changes?: boolean;
  /** C3 : le code de sortie du premier `bash()` en erreur (« exit 1 » en Details). */
  exit?: number;
  /** Retour 3 du contrôle de C2 : des modifications à l'identique, « no change », sans See ni Undo. */
  noChange?: boolean;
  /** Le lien « Show output » : une commande ou une cellule finie qui a une sortie. */
  output?: boolean;
  /** En cours : depuis quand (`Date.now()` de l'hôte). */
  since?: number;
};

/** `part` : une cellule qui modifie puis relance donne deux étapes, sa modification et sa commande (PR C2, Q-C2-4). */
export type ToolStep = { kind: "tool"; at: number; tool: Tool; state: StepState; icon: StepIcon; title: string; detail: StepDetail; part?: "edit" | "run" };
/** Un texte, une notice ou une compaction sur la ligne, sans symbole. */
export type ItemStep = { kind: "item"; at: number };
export type Step = ToolStep | ItemStep;

/** Les verbes d'une étape : en cours, finie, en attente (Q3). */
const VERBS: Record<StepIcon, [live: string, done: string, ask: string]> = {
  read: ["Reading", "Read", "Read"],
  shell: ["Running", "Ran", "Run"],
  edit: ["Changing", "Changed", "Change"],
  write: ["Creating", "Created", "Create"],
  search: ["Searching", "Searched", "Search"],
  view: ["Viewing", "Viewed", "View"],
  python: ["Running", "Ran", "Run"],
};

/** Ce qui précède le programme dans une commande : `VAR=valeur`, `sudo`, `env`, `time`, `exec`. */
const PREFIX = /^(?:[A-Za-z_]\w*=\S*|sudo|env|time|exec|nohup)$/;
/** Les lanceurs dont le programme est l'argument suivant. */
const RUNNERS = new Set(["npx", "uvx", "pnpx", "bunx"]);

/** Les segments de mise en place, sautés pour titrer une commande (contrôle de Yusuf du 13/12, point 5). */
const SETUP = /^(?:cd|pushd|popd|export|source|\.|set|sleep|wait|true|:|echo)(?:\s|$)/;
/** Les interpréteurs dont un fichier en premier argument titre la commande (`python3 test_calc.py` : test_calc.py). */
const INTERPRETERS = /^(?:python[\d.]*|node|bash|sh|ruby|deno|bun)$/;

/**
 * Le programme d'une commande, sans son chemin (contrôle de Yusuf du 13/12, point 5) :
 * - le dernier segment (séparé par `;`, `&&`, `||` ou un retour à la ligne) qui n'est pas de la mise
 *   en place (`cd`, `export`, `sleep`, `echo`…) ; rien que de la mise en place : le premier ;
 * - dans un pipe, le premier programme (`pytest | tail` : pytest) ;
 * - sans les préfixes `sudo`, `env`, `time`, `VAR=` ; `python -m X`, `npx X`, `uv run X` : X ;
 * - un interpréteur suivi d'un fichier : le fichier (`bash scripts/run.sh` : run.sh) ; suivi d'une
 *   option (`python3 -c …`), l'interpréteur.
 */
export function program(command: string): string {
  const segments = command.split(/&&|\|\||;|\n/).map((part) => part.trim()).filter(Boolean);
  const segment = [...segments].reverse().find((part) => !SETUP.test(part)) ?? segments[0] ?? command;
  const words = (segment.split("|")[0] ?? segment).split(/\s+/).filter((word) => word && !PREFIX.test(word));
  const head = base(words[0] ?? "");
  let at = 0;
  if (/^python[\d.]*$/.test(head) && words[1] === "-m" && words[2]) at = 2;
  else if (RUNNERS.has(head) && words[1]) at = 1;
  else if (head === "uv" && words[1] === "run" && words[2]) at = 2;
  else if (INTERPRETERS.test(head)) {
    const file = (head === "deno" || head === "bun") && words[1] === "run" ? 2 : 1;
    if (words[file] && !words[file].startsWith("-") && (head !== "bun" || /[./]/.test(words[file]))) at = file;
  }
  return base((words[at] ?? command).replace(/^["']|["']$/g, ""));
}

function base(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** L'état d'une cellule dans un tour qui tourne (`running`) ou non. */
export function stepState(tool: Tool, running: boolean): StepState {
  // Retour 2 du contrôle de C2 : tuée par l'arrêt du tour (Stop), pas une erreur.
  if (tool.stopped && !running) return "stopped";
  if (tool.status === "pending") return running ? "waiting" : "unrun";
  if (tool.status === "running") return running ? "running" : "stopped";
  if (tool.status === "failed") return tool.declined ? "declined" : "error";
  if (tool.runs?.some(failedRun)) return "error";
  // Ticket 53 : un bash() lu que l'utilisateur a arrêté (croix de « Running servers ») est « stopped ».
  return tool.runs?.some((run) => run.stoppedByUser) ? "stopped" : "done";
}

/** Sorti en erreur ; arrêté par l'utilisateur, ce n'est pas un échec (ticket 53). */
function failedRun(run: BashRun): boolean {
  return run.exitCode !== null && run.exitCode !== 0 && !run.stoppedByUser;
}

/** « Read parser.py », « Running pytest », « Run npm », « Changed a.ts, b.ts », « Ran a Python cell ». */
export function stepTitle(tool: Tool, state: StepState): string {
  const cell = tool.cell;
  if (!cell) return tool.title;
  const [live, done, ask] = VERBS[cell.kind];
  const verb = state === "running" ? live : state === "waiting" || state === "declined" || state === "unrun" ? ask : done;
  const files = cell.files.map(base);
  if (files.length > 0) return `${verb} ${files.join(", ")}`;
  if (cell.command) return `${verb} ${program(cell.command)}`;
  if (cell.kind === "search") return verb;
  // C3, Q-C3-0b : une lecture reconnue dont le fichier reste inconnu.
  if (cell.kind === "read") return `${verb} a file`;
  return `${verb} a ${tool.title}`;
}

/** Les numéros de la première et de la dernière ligne rendues par un seul `read()` (`cat -n` : `    30\t…`). */
export function readRange(tool: Tool): [number, number] | undefined {
  if (tool.cell?.kind !== "read" || tool.status !== "done") return undefined;
  if ((tool.input.match(/(?<![\w.])read\(/g) ?? []).length !== 1) return undefined;
  const numbers = [...(tool.output ?? "").matchAll(/^ *(\d+)\t/gm)].map((match) => Number(match[1]));
  return numbers.length > 0 ? [numbers[0], numbers[numbers.length - 1]] : undefined;
}

/** La durée d'une cellule : celle de ses `bash()` pour une commande (le pont la rejoue), sinon celle mesurée en direct. */
export function stepMs(tool: Tool): number | undefined {
  const runs = tool.runs ?? [];
  if (tool.cell?.kind === "shell" && runs.length > 0 && runs.every((run) => typeof run.durationMs === "number")) {
    return runs.reduce((sum, run) => sum + (run.durationMs ?? 0), 0);
  }
  return tool.ms;
}

/** Lignes changées : vrais diffs du pont, sinon ceux devinés du code (une cellule finie). */
function changedLines(tool: Tool): StepDetail["lines"] {
  if (tool.edits && tool.edits.length > 0) {
    const created = tool.edits.every((edit) => edit.created);
    return {
      added: tool.edits.reduce((sum, edit) => sum + edit.added, 0),
      removed: tool.edits.reduce((sum, edit) => sum + edit.removed, 0),
      created,
    };
  }
  const diff = tool.cell?.diff;
  if (!diff || tool.status !== "done") return undefined;
  return { added: diff.added, removed: diff.removed, created: tool.cell?.kind === "write" };
}

/**
 * Le détail d'une étape. `_running` (le tour tourne encore) ne change plus rien : l'étape n'a plus
 * d'Undo, ni pendant ni après le tour (retour 2 du contrôle de C2) ; gardé pour les appels.
 */
export function stepDetail(tool: Tool, state: StepState, _running: boolean): StepDetail {
  if (state === "running") return tool.started === undefined ? {} : { since: tool.started };
  if (state === "waiting" || state === "declined" || state === "unrun") return {};
  const kind = tool.cell?.kind ?? "python";
  const detail: StepDetail = {};
  const range = readRange(tool);
  if (range) detail.range = range;
  if (state === "error") detail.error = true;
  // C3 : « exit 1 » en Details, le code du premier `bash()` en erreur.
  const failed = tool.runs?.find(failedRun);
  if (state === "error" && failed && failed.exitCode !== null) detail.exit = failed.exitCode;
  const lines = changedLines(tool);
  if (lines && (lines.added > 0 || lines.removed > 0)) detail.lines = lines;
  if (tool.edits && tool.edits.length > 0 && tool.edits.every((edit) => edit.added === 0 && edit.removed === 0 && !edit.created)) {
    // Retour 3 du contrôle de C2 : rien de changé, rien à voir ni à défaire.
    detail.noChange = true;
  } else if (tool.edits && tool.edits.length > 0) {
    // Le diff s'ouvre une fois l'avant de la cellule retrouvé (`src/ya/reverts.ts`, état `ready`).
    if (tool.edits.some((edit) => edit.revert?.state === "ready")) detail.changes = true;
    // Retour 2 du contrôle de C2 : un seul Undo par changement, celui de la rangée du fichier
    // (`webview/ya-files.tsx`) ; pendant le tour non plus (Q-C3). C3 (Q-C3-3) : « Rejeter » retiré.
  }
  const ms = stepMs(tool);
  if (ms !== undefined && (kind === "shell" || kind === "python" || state === "error")) detail.ms = ms;
  // C3, retour 3 du contrôle : le lien Output seulement s'il a quelque chose à montrer (`stepOutput`).
  // C3, retour 2 du contrôle de C3 : une cellule d'édition qui imprime autre chose que le retour d'`edit()` a son Output.
  if ((kind === "shell" || kind === "python" || kind === "edit" || kind === "write") && stepOutput(tool) !== "") detail.output = true;
  return detail;
}

/**
 * C3, retour 2 du contrôle de C3 : une valeur que le REPL affiche en `repr` (`'un\ndeux'`), en texte
 * normal. Seulement une chaîne entière entre guillemets qui contient un échappement : `'oui'` reste tel quel.
 */
export function fromRepr(text: string): string {
  const match = /^(['"])((?:\\[\s\S]|(?!\1)[^\\])*)\1$/.exec(text.trim());
  if (!match || !match[2].includes("\\")) return text;
  return match[2].replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[\s\S])/g, (_, code: string) => {
    if (code.length > 1) return String.fromCodePoint(parseInt(code.slice(1), 16));
    return ({ n: "\n", t: "\t", r: "\r", "0": "\0" } as Record<string, string>)[code] ?? code;
  });
}

/** C3, retour 2 du contrôle de C3 : sans les retours d'`edit()` (« Edited <chemin> » et ses lignes numérotées) ; le diff les montre. */
function withoutEditReturns(text: string): string {
  return text.replace(/^Edited [^\n]+(?:\n *\d+\t[^\n]*)*\n?/gm, "");
}

/** Ce que la cellule imprime, en texte normal ; sans les retours d'`edit()` quand elle modifie des fichiers. */
function printed(tool: Tool): string {
  let text = fromRepr(tool.output ?? "");
  if (tool.edits?.length || tool.cell?.kind === "edit" || tool.cell?.kind === "write") text = withoutEditReturns(text);
  return text.trim() ? text.replace(/\n+$/, "") : "";
}

/**
 * C3, retour 3 du contrôle : ce que montre « Output ». Une étape de commande : la sortie de ses
 * `bash()` seulement (précédée de « $ commande » s'il y en a plusieurs, pour les distinguer) ; une
 * cellule sans commande : ce qu'elle imprime (retour 2 du contrôle de C3 : sans le retour d'`edit()`,
 * jamais en `repr`).
 */
export function stepOutput(tool: Tool): string {
  const runs = tool.runs ?? [];
  if (runs.length === 0) return printed(tool);
  const shown = runs.filter((run) => run.output.trim());
  if (runs.length === 1) return shown.length ? shown[0].output.replace(/\n+$/, "") : "";
  return shown.map((run) => `$ ${run.command}\n${run.output.replace(/\n+$/, "")}`).join("\n\n");
}

/** C3, retour 3 du contrôle : ce que la cellule d'une étape de commande imprime, sous le code dans le bloc Code. */
export function cellPrint(tool: Tool): string {
  return tool.runs?.length ? printed(tool) : "";
}

/** C3, retour 3 du contrôle de C3 : les blocs du diff en ligne d'une étape, un par fichier (nom, +a −b) quand elle en touche plusieurs. */
export type DiffBlock = { file?: { shown: string; lines: { added: number; removed: number; created?: boolean } }; lines: DiffLine[] };

export function diffBlocks(tool: Tool): DiffBlock[] {
  const edits = (tool.edits ?? []).filter((edit) => edit.lines.length > 0);
  if (edits.length === 1) return [{ lines: edits[0].lines }];
  if (edits.length > 1) return edits.map((edit) => ({ file: { shown: edit.shown, lines: { added: edit.added, removed: edit.removed, created: edit.created } }, lines: edit.lines }));
  if (tool.edits?.length) return [];
  const lines = tool.status === "done" ? (tool.cell?.diff?.lines ?? []) : [];
  return lines.length ? [{ lines }] : [];
}

/** `<1 s` (retour 4 du contrôle de C2), `2 s`, `32 s`, `1 min 4 s`. */
export function shortTime(ms: number): string {
  if (ms < 1000) return "<1 s";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const rest = seconds % 60;
  return `${Math.floor(seconds / 60)} min${rest ? ` ${rest} s` : ""}`;
}

/**
 * Les étapes d'un tour, et où commence sa réponse (`answer`, un index de `turn.items`) : après la
 * dernière cellule. Sans cellule, aucune étape : tout est réponse.
 */
/**
 * `thoughts` (§21, Q-R2) : `true` en Details, chaque bloc de réflexion une étape ; `"text"` en Simple, tour fini :
 * les blocs avec texte seulement. Dans les deux cas, y compris après la dernière cellule, au-dessus du bilan
 * (contrôle du 14/12) ; la réponse commence toujours après elle.
 */
export function turnSteps(turn: Turn, options: { thoughts?: boolean | "text" } = {}): { steps: Step[]; answer: number } {
  const running = turn.state === "running";
  let last = -1;
  turn.items.forEach((item, at) => {
    if (item.kind === "tool") last = at;
  });
  if (last < 0) return { steps: [], answer: 0 };
  const steps: Step[] = [];
  turn.items.slice(0, last + 1).forEach((item, at) => {
    // La réflexion : absente en Simple (Q-C1), une étape-texte repliée en Details (Q-C3-2).
    if (item.kind === "thought" && options.thoughts !== true && !(options.thoughts === "text" && hasText(item))) return;
    if (item.kind !== "tool") {
      steps.push({ kind: "item", at });
      return;
    }
    for (const { part, tool } of cellParts(item) ?? [{ part: undefined, tool: item }]) {
      const state = stepState(tool, running);
      steps.push({ kind: "tool", at, tool, state, icon: tool.cell?.kind ?? "python", title: stepTitle(tool, state), detail: stepDetail(tool, state, running), ...(part && { part }) });
    }
  });
  if (options.thoughts) {
    turn.items.forEach((item, at) => {
      if (at > last && item.kind === "thought" && (options.thoughts === true || hasText(item))) steps.push({ kind: "item", at });
    });
  }
  return { steps, answer: last + 1 };
}

/** Une réflexion qui a du texte, une fois sans ses marques (§21, Q-R2). */
function hasText(item: TurnItem): boolean {
  return item.kind === "thought" && plainThought(item.text).trim() !== "";
}

/**
 * PR C2 (Q-C2-4) : une cellule finie qui modifie des fichiers et lance des commandes donne deux
 * étapes, sa modification puis sa commande, dans l'ordre du code (premier `edit(` contre premier
 * `bash(`). Chaque part garde la même cellule (son id : diff et « Rejeter ») ; la commande titrée
 * comme une cellule de commande (premier run en erreur, sinon le dernier) ; une exception de la
 * cellule va à la dernière part. Une cellule qui tourne encore, ou refusée : une seule étape.
 */
export function cellParts(tool: Tool): { part: "edit" | "run"; tool: Tool }[] | undefined {
  if ((tool.status !== "done" && tool.status !== "failed") || tool.declined) return undefined;
  const runs = tool.runs ?? [];
  if (!tool.edits?.length || runs.length === 0) return undefined;
  const editAt = tool.input.search(/(?<![\w.])edit\(/);
  const runAt = tool.input.search(/(?<![\w.])bash\(/);
  const shown = runs.find(failedRun) ?? runs[runs.length - 1];
  const edit: Tool = { ...tool, status: "done", runs: undefined, output: undefined, ms: undefined, stopped: undefined };
  const run: Tool = { ...tool, status: "done", edits: undefined, cell: { kind: "shell", files: [], command: shown.command.trim() } };
  const parts: { part: "edit" | "run"; tool: Tool }[] =
    runAt >= 0 && (editAt < 0 || runAt < editAt) ? [{ part: "run", tool: run }, { part: "edit", tool: edit }] : [{ part: "edit", tool: edit }, { part: "run", tool: run }];
  if (tool.status === "failed") parts[1] = { ...parts[1], tool: { ...parts[1].tool, status: "failed" } };
  return parts;
}

/** PR C2 : les points du repli d'un tour fini, un par étape de cellule ; le dernier à la couleur du tour (Q-C4). */
export type FoldDot = "done" | "error" | "hollow" | "more" | "last";

/** Au-delà de 12 points, les 11 premiers, « … », puis le dernier (Q-C2-2). */
export function foldDots(steps: Step[]): FoldDot[] {
  const tools = steps.filter((step): step is ToolStep => step.kind === "tool");
  if (tools.length === 0) return [];
  const head = tools.slice(0, -1).map((step): FoldDot => (step.state === "error" ? "error" : step.state === "done" ? "done" : "hollow"));
  return [...(head.length > 11 ? [...head.slice(0, 11), "more" as const] : head), "last"];
}

/**
 * Variante A (13/12) : le détail d'une étape, court et en minuscules, juste après le titre :
 * « lines 30 to 60 », « error · 2 s », « +2 −1 », « 2 s » ; « waiting for you », « declined »,
 * « not run », « stopped ». L'étape en cours écrit sa durée, qui change chaque seconde (la ligne).
 */
export function detailText(detail: StepDetail, state: StepState = "done"): string {
  if (state === "running") return "";
  if (state === "waiting") return "waiting for you";
  if (state === "declined") return "declined";
  if (state === "unrun") return "not run";
  if (state === "stopped") return "stopped";
  const head: string[] = [];
  if (detail.range) head.push(`lines ${detail.range[0]} to ${detail.range[1]}`);
  if (detail.error) head.push("error");
  if (detail.noChange) head.push("no change");
  if (detail.lines && linesText(detail.lines)) head.push(linesText(detail.lines));
  if (detail.ms !== undefined) head.push(shortTime(detail.ms));
  return head.join(" · ");
}

/**
 * Les lignes changées : « +2 −1 », et jamais un côté à zéro (retour 3 du contrôle de C2) : « +2 »,
 * « −3 » ; un fichier créé, ses ajouts seuls. Les parties, pour colorer l'ajout et le retrait.
 */
export function lineParts(lines: { added: number; removed: number; created?: boolean }): { added?: number; removed?: number } {
  return { ...(lines.added > 0 && { added: lines.added }), ...(!lines.created && lines.removed > 0 && { removed: lines.removed }) };
}

export function linesText(lines: { added: number; removed: number; created?: boolean }): string {
  const parts = lineParts(lines);
  return [parts.added !== undefined && `+${parts.added}`, parts.removed !== undefined && `−${parts.removed}`].filter(Boolean).join(" ");
}

/**
 * C3 (§13.4) : le titre d'une étape en Details, son code (maquettes MixedWorkingDetails et
 * MixedDoneDetails) : « $ pytest -q » pour une commande, « edit src/parser.py » pour une
 * modification, sinon la première ligne utile du code (ni import ni commentaire).
 */
export function codeTitle(tool: Tool): string {
  const cell = tool.cell;
  if (cell?.kind === "shell" && cell.command) return `$ ${cell.command}`;
  if ((cell?.kind === "edit" || cell?.kind === "write") && cell.files.length > 0) return `edit ${cell.files.join(", ")}`;
  return gist(tool.input) || tool.title;
}

/** La ligne qui dit la cellule : la première qui n'est ni un import ni un commentaire. */
export function gist(code: string): string {
  const lines = code
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.find((line) => !/^(?:#|import\s|from\s+\S+\s+import\s)/.test(line)) ?? lines[0] ?? "";
}

/** C3 : le détail d'une étape en Details : comme en Simple, « exit 1 » au lieu d'« error » pour une commande. */
export function detailsText(detail: StepDetail, state: StepState = "done"): string {
  const text = detailText(detail, state);
  return detail.error && detail.exit !== undefined ? text.replace(/^error/, `exit ${detail.exit}`) : text;
}

/**
 * C3 (§13.4, Q-C3-1) : la ligne de bilan d'un tour fini en Details : ses cellules, ses modifications
 * (une par fichier et par cellule, sans celles à l'identique) et sa durée. Les jetons du tour suivent
 * (`turnTally`, PR D) ; un chiffre de session ne se donne jamais pour celui du tour.
 */
export function turnSummary(turn: Turn): string {
  if (turn.state === "running") return "";
  const tools = turn.items.filter((item): item is Tool => item.kind === "tool");
  if (tools.length === 0) return "";
  const edits = tools.reduce((sum, tool) => sum + (tool.declined ? 0 : (tool.edits ?? []).filter((edit) => edit.added > 0 || edit.removed > 0 || edit.created).length), 0);
  const parts = [`${tools.length} cell${tools.length === 1 ? "" : "s"}`];
  if (edits > 0) parts.push(`${edits} edit${edits === 1 ? "" : "s"}`);
  if (turn.ms !== undefined) parts.push(shortTime(turn.ms));
  return parts.join(" · ");
}

/**
 * PR D (§20, Q-D1) : la part jetons du bilan d'un tour fini, et son infobulle (« sent over N requests ») ;
 * undefined sans bilan, sans requête connue, ou pour un tour arrêté, en échec ou avec une réponse arrêtée ou
 * en erreur (Q-D2) : après un Stop, le pont n'envoie plus de trame, la somme serait partielle.
 */
export function turnTally(turn: Turn): { text: string; tip: string } | undefined {
  if (turn.state !== "done" || turnSummary(turn) === "") return undefined;
  const tokens = turnTokens(turn.requests);
  return tokens && { text: tallyText(tokens), tip: tallyTip(tokens) };
}

/** Le texte du repli : « See the 4 steps », « Hide the 4 steps » ; au singulier, « See 1 step » (retour 4 du contrôle de C2). */
export function foldText(count: number, open: boolean): string {
  const verb = open ? "Hide" : "See";
  return count === 1 ? `${verb} 1 step` : `${verb} the ${count} steps`;
}

/** Variante A (13/12) : les liens courts d'une étape, à droite : « See », « Output » ou « Hide » (l'Undo est sur les rangées de fichier). */
export function stepLinks(detail: StepDetail, open = false): string[] {
  const links: string[] = [];
  if (detail.changes) links.push("See");
  if (detail.output) links.push(open ? "Hide" : "Output");
  return links;
}

/**
 * yusAgent (ticket 55, réponses 4 et 5, `docs/tickets/55-corrections-affichage.md`) : ce que montre la
 * réponse de l'agent à la fin d'un tour (`AgentReply`). `head` : le logo et le nom ; `end` : la ligne sous le
 * nom, « Stopped », l'erreur du tour, ou « No reply. ». Mêmes règles en direct et au rejeu, en Simple et en
 * Details ; `seen` dit ce que la vue montre d'autre du tour (`files` : ses rangées de fichier ; `others` :
 * une étape, une réflexion, une compaction, une annonce, la ligne de bilan).
 */
export type ReplyShape = { head: false } | { head: true; end?: "stopped" | "error" | "empty" };

export function replyShape(turn: Turn, seen: { files: boolean; others: boolean }): ReplyShape {
  if (turn.state === "running" || answered(turn)) return { head: true };
  const end = replyEnd(turn);
  if (end) return { head: true, end };
  // L'échec d'authentification garde son bloc après le tour (`AuthFailure`), comme avant.
  if (seen.files || (turn.state === "failed" && turn.auth)) return { head: true };
  return seen.others ? { head: false } : { head: true, end: "empty" };
}

/**
 * Ticket 55 (réponse 5) : la fin d'un tour arrêté ou en échec qui passe sous le nom, quand le tour n'a pas de
 * texte de réponse : `Chat.tsx` ne la répète pas après le bloc. Avec un texte, elle reste après, comme avant.
 */
export function replyEnd(turn: Turn): "stopped" | "error" | undefined {
  if (turn.state === "running" || answered(turn)) return undefined;
  if (turn.state === "cancelled") return "stopped";
  if (turn.state === "failed" && !turn.auth && turn.error) return "error";
  return undefined;
}

/** Un texte non vide après la dernière cellule : la bulle de la réponse (`answerTexts`, `webview/ya-agent.tsx`). */
function answered(turn: Turn): boolean {
  let answer = 0;
  turn.items.forEach((item, at) => {
    if (item.kind === "tool") answer = at + 1;
  });
  return turn.items.some((item, at) => at >= answer && item.kind === "text" && item.text !== "");
}

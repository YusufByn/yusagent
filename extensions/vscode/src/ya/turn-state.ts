// yusAgent (YA-10, ticket 48, PR B) : le bloc d'état de l'écran (surtitre, titre, détail) et le titre
// d'une étape, tirés du dernier tour. Fonctions pures, sans DOM : la webview les affiche
// (`webview/ya-state.tsx`), les tests unitaires les lisent.
// - Working : « Working », l'étape en cours (« Running pytest -q »), « Step N · m:ss » (Q1) ;
// - Paused : une cellule attend un accord (`pending`) : « Waiting for your OK », « Nothing runs until
//   you answer » ;
// - Done : « Finished in N seconds », « N steps · N files changed » ;
// - Stopped, Failed : pas de planche, dérivés (Q7).
import type { ChatEntry, TurnItem } from "../protocol";
import { cellParts } from "./steps";
import { noChange } from "./turn-files";

export type Turn = Extract<ChatEntry, { kind: "turn" }>;
type Tool = Extract<TurnItem, { kind: "tool" }>;

/** `work` : l'agent travaille ; `wait` : il attend l'utilisateur ; `done`, `error` ; `idle` : arrêté. */
export type Tone = "work" | "wait" | "done" | "error" | "idle";

export type TurnState = { tone: Tone; eyebrow: string; title: string; detail: string; running: boolean };

/** Les verbes d'une étape, pendant puis après (Q3). */
const VERBS: Record<NonNullable<Tool["cell"]>["kind"], [live: string, done: string]> = {
  read: ["Reading", "Read"],
  shell: ["Running", "Ran"],
  edit: ["Changing", "Changed"],
  write: ["Creating", "Created"],
  search: ["Searching", "Searched"],
  view: ["Viewing", "Viewed"],
  python: ["Running", "Ran"],
};

/** « Read parser.py », « Running pytest -q », « Changed a.ts, b.ts » ; une autre cellule : « Ran a Python cell ». */
export function stepTitle(tool: Tool, live: boolean): string {
  const cell = tool.cell;
  if (!cell) return tool.title;
  const verb = VERBS[cell.kind][live ? 0 : 1];
  const files = (cell.files ?? []).map((path) => path.slice(path.lastIndexOf("/") + 1));
  if (files.length > 0) return `${verb} ${files.join(", ")}`;
  if (cell.command) return `${verb} ${cell.command}`;
  if (cell.kind === "search") return verb;
  return `${verb} a ${tool.title}`;
}

/** `0:14`, `12:03`. */
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** `38 seconds`, `1 second`, `2 min 14 s`. */
export function spent(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const rest = seconds % 60;
  return `${Math.floor(seconds / 60)} min${rest ? ` ${rest} s` : ""}`;
}

/** Les fichiers qu'un tour a changés : vrais diffs du pont, sinon ceux devinés d'une édition. */
export function changedFiles(turn: Turn): string[] {
  const files = new Set<string>();
  // Retour 1 du contrôle de C2 : un fichier sans changement net ne compte pas, modification à
  // l'identique ou diff du tour vide (`Turn.files`, l'hôte).
  const none = new Set((turn.files ?? []).filter(noChange).map((file) => file.path));
  for (const item of turn.items) {
    if (item.kind !== "tool" || item.declined) continue;
    if (item.edits?.length) {
      for (const edit of item.edits) if (!noChange(edit) && !none.has(edit.shown)) files.add(edit.path);
    } else if (item.cell?.diff && !noChange(item.cell.diff) && (item.cell.kind === "edit" || item.cell.kind === "write")) {
      for (const path of item.cell.files) if (!none.has(path)) files.add(path);
    }
  }
  return [...files];
}

/** « 5 steps · 1 file changed » ; sans fichier, les étapes seules ; sans étape ni fichier, rien (finitions §23.3). */
export function stepsLine(turn: Turn): string {
  // PR C2 (Q-C2-4) : une cellule qui modifie puis relance compte pour deux étapes, comme la ligne.
  const steps = turn.items.reduce((sum, item) => sum + (item.kind === "tool" ? (cellParts(item)?.length ?? 1) : 0), 0);
  const files = changedFiles(turn).length;
  if (steps === 0 && files === 0) return "";
  const head = `${steps} step${steps === 1 ? "" : "s"}`;
  return files > 0 ? `${head} · ${files} file${files === 1 ? "" : "s"} changed` : head;
}

/**
 * Le bloc d'état pour le dernier tour : `now`, l'heure de l'affichage ; le minuteur part du début du
 * tour posé par l'hôte (`turn.started`, C3, retour 1 du contrôle), sinon de `started`. Aucun tour : rien.
 */
export function turnState(turn: Turn | undefined, started: number, now: number): TurnState | null {
  if (!turn) return null;
  const tools = turn.items.filter((item): item is Tool => item.kind === "tool");
  const last = turn.items.at(-1);
  if (turn.state === "running") {
    if (tools.some((tool) => tool.status === "pending")) {
      return { tone: "wait", eyebrow: "Paused", title: "Waiting for your OK", detail: "Nothing runs until you answer", running: false };
    }
    const step = Math.max(1, tools.length);
    return { tone: "work", eyebrow: "Working", title: workingTitle(last), detail: `Step ${step} · ${clock(now - (turn.started ?? started))}`, running: true };
  }
  if (turn.state === "done") {
    return { tone: "done", eyebrow: "Done", title: turn.ms === undefined ? "Finished" : `Finished in ${spent(turn.ms)}`, detail: stepsLine(turn), running: false };
  }
  if (turn.state === "cancelled") {
    return { tone: "idle", eyebrow: "Stopped", title: turn.ms === undefined ? "Stopped" : `Stopped after ${spent(turn.ms)}`, detail: stepsLine(turn), running: false };
  }
  const error = turn.error?.trim().split("\n", 1)[0];
  return { tone: "error", eyebrow: "Failed", title: "Ended with an error", detail: error ? clip(error, 140) : stepsLine(turn), running: false };
}

function workingTitle(last: TurnItem | undefined): string {
  if (last?.kind === "tool") return stepTitle(last, last.status === "running" || last.status === "pending");
  if (last?.kind === "thought" && last.ms === undefined) return "Thinking";
  if (last?.kind === "text") return "Writing the answer";
  if (last?.kind === "compaction" && last.state === "running") return "Compacting the conversation";
  return "Working";
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

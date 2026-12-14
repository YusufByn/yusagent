import type * as vscode from "vscode";
import { errorText, type Agent } from "./agent";
import { homedir } from "node:os";
import { join } from "node:path";
import { awayDir, readCell } from "./cell";
import { withoutLinks, type Files } from "./files";
import type {
  Attachment,
  Cell,
  ChatCommand,
  ChatEntry,
  ChatPatch,
  ChatState,
  EntryHead,
  Goal,
  HostMessage,
  QueuedMessage,
  SessionState,
  Thumb,
  TurnFile,
  TurnHead,
  TurnItem,
  RequestUsage,
} from "./protocol";
import type { Session } from "./session";
// yusAgent (YA-10, ticket 24, PR I) : adaptation à notre pont, dans des modules à part.
import { authFailureAt, isAuthFailure } from "./ya/auth";
import { features } from "./ya/methods";
import { yaMeta } from "./ya/meta";
import { noticeLines } from "./ya/notice";
import { requestUsage } from "./ya/usage"; // yusAgent (ticket 48, PR D)
import { thinkingEdge } from "./ya/thinking"; // yusAgent (ticket 48, réflexion visible)
import { bashRuns, cellOfEdits, cellOfRuns, fileEdits, fragments, isDeclined, isStopped, type Fragment } from "./ya/cells";
import { diffFiles } from "./ya/diff-files";
import { fileCounts, turnFilePaths } from "./ya/turn-files";
import { Reverts } from "./ya/reverts";
import { FILES_RESTORED, modifiedOutsideQuestion, previewOf, RESTORE, RESTORE_PREVIEW, restoreAsk } from "./ya/restore";

/** How long streamed text gathers before the panel gets it. */
const FLUSH_MS = 40;
/** A tool's output past this is cut for the panel; the agent has it all. */
const OUTPUT_LIMIT = 20_000;
/** The agent's kernel came back (Unharnessed's crates/uh-daemon/src/acp/kernel.rs; not sent yet). */
const RESTORED = "_yus/kernel/restored";
/** A message into the running turn (Unharnessed's crates/uh-daemon/src/acp/steer.rs; R4). */
const STEER = "_yus/session/steer";

/** The panel's own commands, beside the agent's. */

const PANEL_COMMANDS: ChatCommand[] = [{ name: "new", description: "Start a new conversation", kind: "panel" }];

// yusAgent (ticket 25, E2) : `heartbeat`, réveil planifié qui n'existe qu'avec le démon.
const WAKES = { bash: "a background command ended", quota: "a usage limit reset", goal: "a goal's pause ended", heartbeat: "a scheduled heartbeat" };

type Turn = TurnHead & { items: TurnItem[] };
/**
 * `edit`: the turn whose prompt it replaces. `quiet`: the goal's pause or
 * play, from the panel's buttons; shown neither waiting nor as a prompt.
 * `held`: back in the message box to be changed; the queue waits at it.
 */
type Queued = { id: number; text: string; images: Attachment[]; edit?: number; quiet?: boolean; held?: boolean };
type Tool = Extract<TurnItem, { kind: "tool" }>;
type Compaction = Extract<TurnItem, { kind: "compaction" }>;
/** A compaction's mark: its turn, and where in it. */
type Mark = { turn: Turn; at: number };
export type ChatMessage = Extract<HostMessage, { type: "chat" | "chatPatch" | "chatEdit" | "chatDraft" }>;

/** The bridge's `_meta` on an update (`src/ya/meta.ts`; Unharnessed's shape, crates/uh-daemon/src/acp/meta.rs), the parts read here. */
type Meta = {
  promptTurnId?: number;
  phase?: "event" | "responseBoundary" | "terminalQuiescence";
  outcome?: "result" | "error";
  turnStart?: { origin: "prompt" | "wake" | "steer"; wake?: keyof typeof WAKES; rewindTo?: string; snapshot?: "first" };
  command?: { name: string; text: string; severity: string };
  thinking?: { state: "start" | "end"; messageId: string };
  /** The provider cut the agent's answer at the output limit; it went on. */
  outputLimit?: boolean;
  /** How a turn of a loaded conversation ended. */
  turnEnd?: { state: "done" | "cancelled" | "failed"; error?: string };
  compaction?: { tokensBefore?: number; summary?: string };
  goal?: { status: string; objective?: string; createdAt?: number; updatedAt?: number; lastReason?: string };
  ipython?: { attachments?: unknown[]; errorEname?: string };
};

/** yusAgent (ticket 48, réflexion visible) : la clé d'un bloc ouvert par `_yus/thinking`, avant son premier texte. */
const YA_OPEN_THOUGHT = "thought:ya-open";

/** A `session/update`'s `update`, the parts read here. */
type Update = {
  sessionUpdate: string;
  messageId?: string;
  /** A chunk's block (text, or an image of a prompt), or a tool's output. */
  content?: { type?: string; text?: string; mimeType?: string; data?: string } | { content?: { text?: string } }[];
  toolCallId?: string;
  title?: string;
  status?: string;
  rawInput?: unknown;
  availableCommands?: {
    name: string;
    description: string;
    input?: { hint?: string } | null;
  }[];
  _meta?: Record<string, unknown>;
};

/**
 * The conversation in the session: what the user sent, what the agent
 * streamed back, the turns it started on its own (a background command
 * ending, a usage limit resetting). One turn runs at a time: a message
 * sent meanwhile waits, then goes when the turn ends, unless it is sent
 * into the turn; a stop pauses the waiting ones. A saved conversation
 * comes back as the agent replays it, turn after turn, before its session
 * opens. It outlives the panel; the panel gets it whole when it opens,
 * then what changed.
 */
export class Chat {
  private entries: ChatEntry[] = [];
  private queue: Queued[] = [];
  /** Stopped: the waiting messages wait for play. */
  private paused = false;
  /** For the running turn, not taken yet: the turn ending without them, they come first in line. */
  private steering: Queued[] = [];
  /** Those of them the agent has: the others wait for it to say the turn started. */
  private steered = new Set<Queued>();
  /** yusAgent (ticket 39, E2) : les envois dans le tour, l'un après l'autre. */
  private steerChain: Promise<void> = Promise.resolve();
  private commands: ChatCommand[] = PANEL_COMMANDS;
  private nextId = 1;
  /** Our prompt, sent and not answered yet. */
  private sent: Turn | undefined;
  /** The turn the agent's updates go to: ours, or one it started. */
  private live: Turn | undefined;
  /** The agent's turn ids, ours for this process. */
  private turns = new Map<number, Turn>();
  /** When each turn began here; a turn the agent replays has no time. */
  private began = new WeakMap<Turn, number>();
  /** A tool's whole output, when the panel's is cut. */
  private wholeOutput = new WeakMap<Tool, string>();
  /** Each prompt's images, whole, for when it is edited: the panel holds their thumbnails. */
  private images = new Map<number, Attachment[]>();
  /** The last streamed item: chunks of the same message and kind join it. */
  private streaming: { item: TurnItem; key: string } | undefined;
  /** The reasoning under way, timed from when it opened. */
  private thinking: { turn: Turn; at: number } | undefined;
  /** The goal's status, to tell when it changes. */
  private goal: string | undefined;
  /** The goal the panel shows: one reached or failed stays until the next message. */
  private goalState: Goal | null = null;
  private goalChanged = false;
  /** yusAgent (ticket 48, PR D) : la dernière requête au modèle de la conversation (`_yus/usage`), pour la ligne sous la saisie. */
  private lastRequest: RequestUsage | null = null;
  private lastRequestChanged = false;
  /** The compaction under way, marked in the turn it runs in. */
  private compacting: Mark | undefined;
  /** Bumped per agent process, so a late answer never lands on the next one. */
  private run = 0;
  /** A saved conversation comes back: the panel gets it once it is whole. */
  private loading = false;
  /** The kernel came back while the conversation did: its line goes after it. */
  private restored: boolean | undefined;
  private dirtyHeads = new Set<number>();
  private dirtyItems = new Map<number, Set<number>>();
  private commandsChanged = false;
  /** yusAgent (PR 3, étape 4) : « Rejeter » les modifications des cellules (`src/ya/reverts.ts`). */
  private readonly yaReverts = new Reverts(diffFiles);
  /** yusAgent (ticket 48, PR C2) : les cellules qui tournaient quand l'utilisateur a arrêté le tour. */
  private readonly yaStopping = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private readonly listeners = new Set<(message: ChatMessage) => void>();

  constructor(
    private readonly agent: Agent,
    private readonly session: Session,
    private readonly files: Files,
    private readonly log: vscode.LogOutputChannel,
    /** `/new`: another conversation takes the panel. */
    private readonly onNew: () => void,
  ) {
    agent.onNotification("session/update", (params) => this.onUpdate(params));
    // yusAgent (PR 3) : les demandes d'accord vont à la boîte (`webview/ya-permission.tsx`), plus de ligne.
    agent.onNotification(RESTORED, (params) => this.onRestored(params));
    agent.onChange((state) => {
      this.run++;
      this.turns.clear();
      this.streaming = undefined;
      this.goal = undefined;
      this.showGoal(null);
      this.commands = PANEL_COMMANDS;
      this.commandsChanged = true;
      // A new process reports its own conversation.
      this.lastRequest = null;
      this.lastRequestChanged = true;
      for (const turn of [this.sent, this.live]) {
        if (turn?.state === "running") this.end(turn, "failed", "The agent stopped.");
      }
      this.compacting = undefined;
      for (const entry of this.entries) {
        if (entry.kind === "turn" && entry.rewindTo !== undefined) {
          delete entry.rewindTo;
          this.dirtyHeads.add(entry.id);
        }
      }
      this.sent = this.live = undefined;
      if (state.kind !== "ready") {
        this.requeue();
        this.pause();
      }
      // The agent stopped before the conversation came back.
      if (state.kind === "failed" && this.loading) {
        this.loading = false;
        this.post({ type: "chat", chat: this.current });
      }
      // A conversation went on before: the agent no longer remembers it.
      const last = this.entries.at(-1);
      if (state.kind === "ready" && last && last.kind !== "restart") {
        const divider: ChatEntry = { kind: "restart", id: this.nextId++ };
        this.entries.push(divider);
        this.dirtyHeads.add(divider.id);
      }
      this.changed();
    });
    session.onChange(() => {
      const state = session.current;
      if (this.loading && (state?.kind === "open" || state?.kind === "failed")) this.loaded();
      // yusAgent (PR 3, C13) : une autre session, les cellules d'avant ne se rejettent plus.
      if (this.yaReverts.expire(this.session.sessionId)) this.yaRefreshAllTools();
      // Messages sent before the session opened go once it is.
      this.next();
    });
  }

  get current(): ChatState {
    return {
      entries: this.entries,
      busy: this.busy,
      loading: this.loading,
      queue: this.queued(),
      paused: this.paused,
      commands: this.commands,
      lastRequest: this.lastRequest,
      goal: this.goalState,
    };
  }

  onPost(listener: (message: ChatMessage) => void): { dispose(): void } {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  /** A turn runs: ours, or one the agent started. */
  get working(): boolean {
    return this.busy;
  }

  /** yusAgent (ticket 28, D1) : au moins un tour, rejoué ou d'ici. */
  get hasTurns(): boolean {
    return this.entries.some((entry) => entry.kind === "turn");
  }

  /** Messages wait for the session to open, the running turn to end, or play. */
  get waiting(): boolean {
    return this.queue.length > 0 || this.steering.length > 0;
  }

  /** A goal goes on: the agent continues it on its own. */
  get goalGoing(): boolean {
    return this.goalState?.status === "active";
  }

  /**
   * `/new` starts a new conversation; anything else goes, now or after the
   * running turn, or `now` into it. An `edit` replaces that turn's prompt:
   * the agent goes back to before it, and the turns from it on leave the
   * conversation; or that waiting message, in its place.
   */
  send(text: string, images: Attachment[], edit?: number, now = false): void {
    if (text.trim() === "/new" && images.length === 0) {
      this.onNew();
      return;
    }
    const waiting = this.queue.find((message) => message.id === edit && !message.quiet);
    if (waiting) {
      Object.assign(waiting, { text, images, held: false });
      this.log.info(`chat: waiting message ${waiting.id} changed (${text.length} chars, ${count(images.length, "image")})`);
      if (now) this.sendNow(waiting.id);
      else this.next();
      return;
    }
    const message = { id: this.nextId++, text, images, edit };
    // A goal reached or failed leaves with the next message.
    if (this.goalState?.status === "complete" || this.goalState?.status === "error") this.showGoal(null);
    if (now && edit === undefined) {
      this.now(message);
      return;
    }
    if (this.busy || !this.session.sessionId) {
      this.queue.push(message);
      this.log.info(`chat: queued (${this.queue.length} waiting)`);
      this.changed();
      return;
    }
    void this.start(message);
  }

  /**
   * `/name` for the skill `name`, as the agent takes it: `/skill:name`. A
   * command or prompt of that name keeps it.
   */
  private skillCommand(text: string): string {
    const name = /^\/([^\s:]+)(?=\s|$)/.exec(text)?.[1];
    if (!name || this.commands.some((command) => command.name === name)) return text;
    const skill = this.commands.some((command) => command.kind === "skill" && command.name === `skill:${name}`);
    return skill ? `/skill:${text.slice(1)}` : text;
  }

  /** Stops the running turn; the waiting messages wait for play. */
  cancel(): void {
    this.pause();
    const sessionId = this.session.sessionId;
    if (!sessionId || !this.busy) return;
    this.log.info("chat: stop requested");
    // yusAgent (ticket 48, PR C2, retour 2 de Yusuf) : les cellules qui tournent, tuées par cet arrêt.
    const live = this.live ?? this.sent;
    for (const item of live?.items ?? []) if (item.kind === "tool" && (item.status === "running" || item.status === "pending")) this.yaStopping.add(item.id);
    this.agent.notify("session/cancel", { sessionId });
    // A turn the agent started answers no request: it ends here.
    if (this.live && this.live !== this.sent) this.end(this.live, "cancelled");
  }

  /** The goal waits: the running turn stops, then `/goal pause` goes. */
  pauseGoal(): void {
    if (this.queue.some((message) => message.quiet)) return;
    this.log.info("chat: goal paused from the panel");
    this.cancel();
    this.control("/goal pause");
  }

  /** The goal goes on: `/goal resume`, once nothing runs. */
  resumeGoal(): void {
    if (this.queue.some((message) => message.quiet)) return;
    this.log.info("chat: goal resumed from the panel");
    this.control("/goal resume");
  }

  /** The goal goes: the running turn stops, then `/goal clear`. One reached or failed just leaves the box. */
  endGoal(): void {
    if (this.goalState?.status === "complete" || this.goalState?.status === "error") {
      this.showGoal(null);
      return;
    }
    this.log.info("chat: goal ended from the panel");
    this.cancel();
    this.control("/goal clear");
  }

  /** A goal command from the panel's buttons: first in line. */
  private control(text: string): void {
    this.queue.unshift({ id: this.nextId++, text, images: [], quiet: true });
    this.next();
  }

  /** A sent prompt back in the message box, to be changed and sent again; or a waiting one, held meanwhile. */
  edit(id: number): void {
    const waiting = this.queue.find((message) => message.id === id && !message.quiet);
    if (waiting) {
      this.release();
      waiting.held = true;
      const { text, images } = waiting;
      this.log.info(`chat: waiting message ${id} back in the message box to change (${text.length} chars, ${count(images.length, "image")})`);
      this.post({ type: "chatEdit", id, text, images, queued: true });
      this.changed();
      return;
    }
    const turn = this.entries.find((entry) => entry.id === id);
    if (turn?.kind !== "turn" || !turn.prompt || turn.rewindTo === undefined) return;
    const { text } = turn.prompt;
    const images = this.images.get(id) ?? [];
    this.log.info(`chat: turn ${id} back in the message box to edit (${text.length} chars, ${count(images.length, "image")})`);
    this.post({ type: "chatEdit", id, text, images, queued: false });
  }

  /** The waiting message being changed (`id`, else any) stays as it was: the queue goes on. */
  release(id?: number): void {
    const held = this.queue.filter((message) => message.held && (id === undefined || message.id === id));
    if (held.length === 0) return;
    for (const message of held) message.held = false;
    this.log.info(`chat: waiting message ${held.map((message) => message.id).join(", ")} left as it was`);
    this.next();
  }

  /** Tool `id`'s code, or its whole output, uncut; a Python cell's code says so. */
  toolPart(id: string, part: "input" | "output"): { text: string; python: boolean } | undefined {
    for (const entry of this.entries) {
      if (entry.kind !== "turn") continue;
      const tool = entry.items.find((item): item is Tool => item.kind === "tool" && item.id === id);
      if (!tool) continue;
      const text = part === "input" ? tool.input : (this.wholeOutput.get(tool) ?? tool.output);
      return text === undefined ? undefined : { text, python: tool.cell !== undefined };
    }
    return undefined;
  }

  unqueue(id: number): void {
    this.queue = this.queue.filter((message) => message.id !== id);
    this.log.info(`chat: waiting message ${id} removed`);
    this.next();
  }

  /** Waiting message `id` goes to place `to` among the waiting ones. */
  move(id: number, to: number): void {
    const message = this.queue.find((waiting) => waiting.id === id && !waiting.quiet);
    if (!message) return;
    const others = this.queue.filter((waiting) => waiting !== message);
    const before = others.filter((waiting) => !waiting.quiet)[to];
    others.splice(before ? others.indexOf(before) : others.length, 0, message);
    this.queue = others;
    const shown = this.queue.filter((waiting) => !waiting.quiet);
    this.log.info(`chat: waiting message ${id} moved to ${shown.indexOf(message) + 1} of ${shown.length}`);
    this.next();
  }

  /** Waiting message `id`, now: into the running turn, else ahead of the others. */
  sendNow(id: number): void {
    const at = this.queue.findIndex((message) => message.id === id && !message.quiet && !message.held);
    if (at < 0) return;
    const [message] = this.queue.splice(at, 1);
    this.now(message);
  }

  /** The paused queue plays again. */
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.log.info("chat: queue plays again");
    this.next();
  }

  /**
   * Into the running turn (a turn editing an earlier prompt cannot join
   * one); else sent, ahead of the waiting ones.
   */
  private now(message: Queued): void {
    if (this.busy && this.session.sessionId && message.edit === undefined) {
      this.steering.push(message);
      this.steerAll();
      this.changed();
      return;
    }
    if (!this.busy && this.session.sessionId) {
      void this.start(message);
      return;
    }
    this.queue.unshift(message);
    this.log.info(`chat: message ${message.id} first in line`);
    this.next();
  }

  /** The agent's id for the turn running, once it said it started. */
  private get liveTurn(): number | undefined {
    for (const [id, turn] of this.turns) if (turn === this.live && turn.state === "running") return id;
    return undefined;
  }

  /**
   * What is for the running turn goes to the agent, once it said the turn started.
   * yusAgent (YA-19, ticket 39, E2) : un message après l'autre, chacun après la réponse au précédent.
   * En JSON-RPC, l'ordre de requêtes concurrentes n'est pas garanti (le pont traite chacune à part) ;
   * la réponse dit que le message est dans la file de l'agent, donc l'ordre d'envoi est celui des lignes.
   */
  private steerAll(): void {
    const turn = this.liveTurn;
    if (turn === undefined) return;
    const run = this.run;
    for (const message of this.steering) {
      if (this.steered.has(message)) continue;
      this.steered.add(message);
      // Ni après une relance, ni pour un message revenu en file entre-temps.
      this.steerChain = this.steerChain.then(() =>
        run === this.run && this.steered.has(message) ? this.steer(message, turn) : undefined,
      );
    }
  }

  /** Into running turn `turn`: the agent reads it before its next step. One it refuses comes first in line. */
  private async steer(message: Queued, turn: number): Promise<void> {
    const sessionId = this.session.sessionId;
    if (!sessionId) return;
    const run = this.run;
    try {
      await this.agent.request(STEER, { sessionId, prompt: this.prompt(message), turn });
      if (run !== this.run) return;
      const { id, text, images } = message;
      this.log.info(`chat: message ${id} sent into the running turn (${text.length} chars, ${count(images.length, "image")})`);
    } catch (error) {
      if (run !== this.run) return;
      this.log.info(`chat: message ${message.id} not sent into the turn: ${errorText(error)}`);
      const at = this.steering.indexOf(message);
      if (at < 0) return;
      this.steering.splice(at, 1);
      this.steered.delete(message);
      this.queue.unshift(message);
      this.next();
    }
  }

  /** Stopped: the waiting messages, and those sent into the turn it does not take, wait for play. */
  private pause(): void {
    // A goal command the buttons sent is not the user's to send again.
    this.queue = this.queue.filter((message) => !message.quiet);
    const waiting = this.queue.length + this.steering.length;
    if (waiting === 0 || this.paused) return;
    this.paused = true;
    this.log.info(`chat: queue paused (${waiting} waiting)`);
    this.changed();
  }

  /** What was sent into the turn and not taken: first in line. */
  private requeue(): void {
    if (this.steering.length === 0) return;
    this.log.info(`chat: ${count(this.steering.length, "message")} not taken by the turn, first in line`);
    this.queue.unshift(...this.steering);
    this.steering = [];
    this.steered.clear();
  }

  /**
   * Empty, before the agent restarts: on a new conversation, or on the saved
   * one (`loading`), which comes back here as the agent replays it.
   */
  reset(loading: boolean): void {
    this.requeue();
    this.pause();
    // Nothing the stopping process still sends lands in the next conversation.
    this.run++;
    this.turns.clear();
    this.images.clear();
    this.streaming = this.thinking = this.compacting = undefined;
    this.entries = [];
    this.sent = this.live = undefined;
    this.lastRequest = null;
    this.goal = undefined;
    this.showGoal(null);
    this.loading = loading;
    this.restored = undefined;
    this.post({ type: "chat", chat: this.current });
  }

  /** The saved conversation is back (or the agent could not load it). */
  private loaded(): void {
    this.loading = false;
    if (this.session.current?.kind === "open") {
      const turns = this.entries.filter((entry) => entry.kind === "turn") as Turn[];
      const stopped = turns.filter((turn) => turn.state === "cancelled").length;
      const stops = stopped > 0 ? `; ${stopped} stopped` : "";
      this.log.info(`chat: loaded ${count(turns.length, "turn")}; ${summary(turns.flatMap((turn) => turn.items))}${stops}`);
      if (this.restored !== undefined) this.kernelLine(this.restored);
      // yusAgent (ticket 28, D4) : un tour que l'agent faisait encore au chargement (C9, gardé ouvert
      // par le pont) reste en cours : il occupe le chat (messages en attente, « Stop ») jusqu'à sa
      // frontière, sans durée affichée (son début n'est pas connu ici).
      const running = [...this.turns.values()].find((turn) => turn.state === "running");
      if (running) {
        this.live = running;
        this.log.info(`chat: turn ${running.id} still running in the agent`);
      }
    }
    this.restored = undefined;
    this.post({ type: "chat", chat: this.current });
  }

  /** The kernel came back with the conversation's variables, or could not. */
  private onRestored(params: unknown): void {
    const { sessionId, restored } = params as { sessionId: string; restored: boolean };
    if (sessionId !== this.session.updatesFrom) return;
    if (this.loading) {
      this.restored = restored;
      return;
    }
    const line = this.kernelLine(restored);
    this.dirtyHeads.add(line.id);
    this.changed();
  }

  private kernelLine(restored: boolean): ChatEntry {
    const line: ChatEntry = { kind: "kernel", id: this.nextId++, restored, at: Date.now() };
    this.entries.push(line);
    this.log.info(`chat: kernel ${restored ? "restored" : "not restored"}`);
    return line;
  }

  private get busy(): boolean {
    return this.sent !== undefined || this.live !== undefined;
  }

  private async start({ id, text, images, edit, quiet }: Queued): Promise<void> {
    const sessionId = this.session.sessionId;
    if (!sessionId) return;
    // yusAgent (PR 3, C11) : `[user-reverted] <chemin>` à la fin du message suivant un « Rejeter »,
    // après une ligne vide, dans le même bloc texte (jamais au préfixe) ; pas sur une commande `/…`.
    const reverted = quiet || text.trimStart().startsWith("/") ? [] : this.yaReverts.takeNotices();
    if (reverted.length > 0) {
      text = `${text}\n\n${reverted.join("\n")}`;
      this.log.info(`chat: turn ${id} tells the agent: ${reverted.join(", ")}`);
    }
    const run = this.run;
    const turn: Turn = {
      kind: "turn",
      id,
      prompt: quiet ? undefined : { text, images: images.map(thumbOf) },
      state: "running",
      items: [],
    };
    this.images.set(id, images);
    this.sent = turn;
    this.began.set(turn, (turn.started = Date.now())); // yusAgent (ticket 48, C3, retour 1) : le compteur de Working en part
    this.yaUndoOnLastOnly(); // yusAgent (ticket 48, PR C2) : Undo de rangée sur le dernier tour fini seulement
    if (edit !== undefined) {
      const error = await this.rewind(sessionId, edit);
      if (run !== this.run) return;
      if (error) {
        this.entries.push(turn);
        this.end(turn, "failed", `It could not go back to the message: ${error}`);
        return;
      }
      // The edited turn and what came after leave; the panel gets the rest whole.
      const at = this.entries.findIndex((entry) => entry.id === edit);
      if (at >= 0) this.entries.splice(at);
      this.entries.push(turn);
      this.post({ type: "chat", chat: this.current });
    } else {
      this.entries.push(turn);
      this.dirtyHeads.add(id);
      this.changed();
    }
    this.log.info(`chat: turn ${id} sent (${text.length} chars, ${count(images.length, "image")})`);
    const prompt = this.prompt({ id, text, images });
    try {
      const { stopReason } = await this.agent.request<{ stopReason: string }>("session/prompt", { sessionId, prompt });
      if (run !== this.run) return;
      // The answer ends the last turn of the request: a message that joined it took it on.
      const last = this.sent ?? turn;
      if (stopReason === "max_tokens" || stopReason === "max_turn_requests") {
        this.push(last, { kind: "notice", tone: "warning", text: "The autonomous run reached its limit." });
      }
      this.end(last, stopReason === "cancelled" ? "cancelled" : "done", undefined, stopReason);
    } catch (error) {
      if (run !== this.run) return;
      // yusAgent (ticket 40, X5) : échec d'authentification, texte fixe ; le panneau nomme le fournisseur.
      const last = this.sent ?? turn;
      const auth = isAuthFailure(error);
      const provider = auth ? sessionProvider(this.session.current) : null;
      if (auth && last.state === "running") last.auth = { provider };
      // D6 : le texte est figé ici, avec la liste des fournisseurs connue au moment de l'échec.
      this.end(last, "failed", auth ? authFailureAt(provider) : errorText(error));
    }
  }

  /** What goes to the agent: the text (a skill by the agent's name), its `@` links, its images. */
  private prompt({ id, text, images }: Pick<Queued, "id" | "text" | "images">): unknown[] {
    // yusAgent : blocs texte seulement (§5.4) tant que `features().attachments` est faux.
    const links = features().attachments ? this.files.links(text) : [];
    if (links.length > 0) this.log.info(`chat: turn ${id} links ${links.map((link) => link.name).join(", ")}`);
    const skill = this.skillCommand(text);
    if (skill !== text) this.log.info(`chat: turn ${id} runs ${skill.split(/\s/, 1)[0]}`);
    return [
      { type: "text", text: skill },
      ...links,
      ...(features().attachments ? images.map(({ mimeType, data }) => ({ type: "image", mimeType, data })) : []),
    ];
  }

  /** The agent goes back to before `edited`'s prompt; why not, when it cannot. */
  private async rewind(sessionId: string, edited: number): Promise<string | undefined> {
    const turn = this.entries.find((entry) => entry.id === edited);
    if (turn?.kind !== "turn" || turn.rewindTo === undefined) {
      return "it is no longer in the agent's conversation.";
    }
    try {
      await this.agent.request("_yus/session/rewind", { sessionId, to: turn.rewindTo });
    } catch (error) {
      this.log.warn(`chat: going back to before turn ${edited} failed: ${errorText(error)}`);
      return errorText(error);
    }
    this.log.info(`chat: back to before turn ${edited}`);
    return undefined;
  }

  private end(turn: Turn, state: Turn["state"], error?: string, reason?: string): void {
    if (this.thinking?.turn === turn) this.settle();
    // Its compaction never said how it ended.
    if (this.compacting?.turn === turn) this.unmark();
    if (turn.state === "running") {
      delete turn.snapshotting; // yusAgent (ticket 43, PR 3b)
      turn.state = state;
      if (state === "cancelled") this.yaMarkStopped(turn);
      if (state === "done") this.worked(turn);
      if (error) turn.error = error;
      this.dirtyHeads.add(turn.id);
      const why = reason ? ` (${reason})` : "";
      // A replayed turn: the load says it once for all.
      if (!this.loading) {
        this.log.info(`chat: turn ${turn.id} ${state}${why}${error ? `: ${error}` : ""}; ${summary(turn.items)}`);
      }
    }
    if (this.sent === turn) this.sent = undefined;
    if (this.live === turn) this.live = undefined;
    this.streaming = undefined;
    // yusAgent (ticket 48, PR C2) : les fichiers du tour fini, une fois aucun tour en cours.
    if (!this.busy && !this.loading) void this.yaTurnFiles(turn);
    // The turn is over: the agent let go of what it did not take.
    if (!this.busy) this.requeue();
    this.next();
    this.changed();
  }

  /**
   * yusAgent (ticket 48, PR C2, retour 2 de Yusuf) : une cellule qui tournait au Stop et finit en
   * erreur (le pont rend le signal, `KeyboardInterrupt`) est arrêtée, pas en erreur : « stopped ».
   * Une cellule déjà finie avant le Stop garde son état ; vu en direct seulement.
   */
  private yaMarkStopped(turn: Turn): void {
    turn.items.forEach((item, at) => {
      if (item.kind !== "tool" || !this.yaStopping.has(item.id) || item.declined) return;
      if (item.status !== "failed" && !item.runs?.some((run) => run.exitCode !== null && run.exitCode !== 0)) return;
      item.stopped = true;
      this.dirtyItem(turn, at);
      this.log.info(`chat: turn ${turn.id}: cell ${item.id} stopped by the user`);
    });
    this.yaStopping.clear();
  }

  /** How long a turn that began here worked, once done. */
  private worked(turn: Turn): void {
    const began = this.began.get(turn);
    if (began !== undefined) turn.ms = Date.now() - began;
  }

  /**
   * The next waiting message, once nothing runs: a goal command from the
   * buttons first, paused or not; then the first in line, unless the queue
   * is paused or waits at a message being changed.
   */
  private next(): void {
    if (this.paused && this.queue.length === 0 && this.steering.length === 0) this.paused = false;
    this.changed();
    if (this.busy || !this.session.sessionId) return;
    const quiet = this.queue.findIndex((message) => message.quiet);
    const at = quiet >= 0 ? quiet : this.paused || this.queue[0]?.held ? -1 : 0;
    const [message] = at >= 0 ? this.queue.splice(at, 1) : [];
    if (message) void this.start(message);
  }

  private onUpdate(params: unknown): void {
    const { sessionId, update } = params as { sessionId: string; update: Update };
    if (sessionId !== this.session.updatesFrom) return;
    // yusAgent : notre `_meta` (espace `ai.primeintellect.prime-agent`), noms d'Unharnessed.
    const meta = yaMeta<Meta>(update);
    if (update.sessionUpdate === "available_commands_update") {
      this.setCommands(update.availableCommands ?? []);
      return;
    }
    if (meta.goal) {
      const { status, objective, createdAt, updatedAt, lastReason } = meta.goal;
      this.showGoal(status === "idle" || !objective ? null : { status: status as Goal["status"], objective, createdAt, updatedAt, lastReason });
    }
    if (meta.turnStart) {
      this.begin(meta.promptTurnId ?? 0, meta.turnStart);
      return;
    }
    const turn = this.turns.get(meta.promptTurnId ?? 0) ?? this.live;
    if (!turn) return;
    // yusAgent (ticket 43, PR 3b, Q-3b-2) : la première mise à jour du tour suit le premier instantané.
    if (turn.snapshotting) {
      delete turn.snapshotting;
      this.dirtyHeads.add(turn.id);
      this.changed();
    }
    switch (update.sessionUpdate) {
      case "user_message_chunk":
        this.prompted(turn, update.content);
        break;
      case "agent_thought_chunk":
      case "agent_message_chunk": {
        const text = !Array.isArray(update.content) ? (update.content?.text ?? "") : "";
        const kind = update.sessionUpdate === "agent_thought_chunk" ? "thought" : "text";
        this.stream(turn, kind, `${kind}:${update.messageId}`, text);
        break;
      }
      case "tool_call": {
        const tool: Tool = {
          kind: "tool",
          id: update.toolCallId ?? "",
          title: update.title ?? "Tool",
          // yusAgent (PR 3, défaut 3) : en manuel, le pont l'annonce `pending` jusqu'à l'accord.
          status: update.status === "pending" ? "pending" : "running",
          input: toolInput(update.rawInput),
        };
        // yusAgent (ticket 48, PR C) : la durée d'une cellule vue en direct ; au rejeu, aucune (Q-C6).
        if (tool.status === "running" && !this.loading) tool.started = Date.now();
        if (tool.title === "Python cell") {
          tool.cell = readCell(tool.input);
          for (const path of tool.cell.files) {
            const dir = awayDir(path, this.files.cwd, homedir());
            if (dir !== undefined) tool.cell.away = { ...tool.cell.away, [path]: dir };
          }
          if (!this.loading) this.log.info(`chat: turn ${turn.id} cell: ${cellText(tool.cell)}`);
        }
        this.push(turn, tool);
        break;
      }
      case "tool_call_update":
        this.toolDone(turn, update, meta);
        break;
      case "session_info_update": {
        // yusAgent (ticket 48, réflexion visible) : début et fin d'un bloc de réflexion (`_yus/thinking`), avec ou
        // sans texte : le bloc s'ouvre et se chronomètre dès son début ; son premier texte s'y rattache.
        const edge = thinkingEdge(update._meta);
        if (edge) {
          if (!this.loading) this.yaThinkingEdge(turn, edge);
          break;
        }
        // yusAgent (ticket 31) : la notice d'une annonce, une ligne du tour au-dessus de son message.
        // yusAgent (ticket 48, PR D) : les jetons d'une requête au modèle, sur son tour et pour la ligne sous la saisie.
        const usage = requestUsage(update._meta);
        if (usage) {
          turn.requests = [...(turn.requests ?? []), usage];
          this.lastRequest = usage;
          this.lastRequestChanged = true;
          this.dirtyHeads.add(turn.id);
          if (!this.loading) this.log.info(`chat: turn ${turn.id} request: ${usage.input} in, ${usage.cacheRead} cache read, ${usage.cacheWrite} cache write, ${usage.output} out`);
          this.changed();
          break;
        }
        const lines = noticeLines(update._meta);
        if (lines) {
          turn.notices = [...(turn.notices ?? []), ...lines];
          this.dirtyHeads.add(turn.id);
          if (!this.loading) this.log.info(`chat: turn ${turn.id} notice: ${lines.join(" ")}`);
          this.changed();
          break;
        }
        this.info(turn, meta);
        break;
      }
    }
  }

  /** What started a turn comes first in it: our prompt, or a wake. */
  private begin(agentTurn: number, start: NonNullable<Meta["turnStart"]>): void {
    // A turn of the conversation the agent replays: its prompt follows.
    if (this.loading) {
      const turn: Turn = { kind: "turn", id: this.nextId++, wake: start.wake, state: "running", items: [] };
      if (start.rewindTo !== undefined) turn.rewindTo = start.rewindTo;
      this.turns.set(agentTurn, turn);
      this.entries.push(turn);
      return;
    }
    if (start.origin === "steer") {
      this.joined(agentTurn, start);
      return;
    }
    if (start.origin === "prompt" && this.sent) {
      this.turns.set(agentTurn, this.sent);
      this.live = this.sent;
      // It may have waited for a turn the agent started.
      this.began.set(this.sent, (this.sent.started = Date.now())); // yusAgent (ticket 48, C3, retour 1) : le compteur de Working en part
      if (start.rewindTo !== undefined) {
        this.sent.rewindTo = start.rewindTo;
        this.dirtyHeads.add(this.sent.id);
        void this.yaEndCounts(start.rewindTo); // yusAgent (ticket 48, PR C2)
        this.changed();
      }
      // yusAgent (ticket 43, PR 3b) : le pont prend le premier instantané du dossier avant d'envoyer le prompt.
      if (start.snapshot === "first") {
        this.sent.snapshotting = true;
        this.dirtyHeads.add(this.sent.id);
        this.log.info(`chat: turn ${this.sent.id} waits for the first snapshot of this folder`);
        this.changed();
      }
      this.steerAll();
      return;
    }
    const turn: Turn = { kind: "turn", id: this.nextId++, wake: start.wake, state: "running", items: [] };
    this.turns.set(agentTurn, turn);
    this.live = turn;
    this.began.set(turn, (turn.started = Date.now())); // yusAgent (ticket 48, C3, retour 1) : le compteur de Working en part
    this.yaUndoOnLastOnly(); // yusAgent (ticket 48, PR C2) : Undo de rangée sur le dernier tour fini seulement
    // Our prompt waits for it: the agent's turn shows above it.
    const at = this.sent ? this.entries.indexOf(this.sent) : -1;
    if (at >= 0) {
      this.entries.splice(at, 0, turn);
      this.post({ type: "chat", chat: this.current });
    } else {
      this.entries.push(turn);
      this.dirtyHeads.add(turn.id);
    }
    this.log.info(`chat: turn ${turn.id} started by the agent (${start.wake ? WAKES[start.wake] : start.origin})`);
    this.steerAll();
    this.changed();
  }

  /** A message sent into the running turn joined it: what follows is its own turn, under it. */
  private joined(agentTurn: number, start: NonNullable<Meta["turnStart"]>): void {
    const message = this.steering.shift();
    if (message) this.steered.delete(message);
    const before = this.turns.get(agentTurn) ?? this.live;
    const turn: Turn = { kind: "turn", id: message?.id ?? this.nextId++, state: "running", items: [] };
    if (message) {
      turn.prompt = { text: message.text, images: message.images.map(thumbOf) };
      this.images.set(turn.id, message.images);
    }
    if (start.rewindTo !== undefined) turn.rewindTo = start.rewindTo;
    if (before?.state === "running") {
      if (this.thinking?.turn === before) this.settle();
      before.state = "done";
      this.worked(before);
      this.dirtyHeads.add(before.id);
      this.log.info(`chat: turn ${before.id} done (joined); ${summary(before.items)}`);
    }
    if (this.sent === before) this.sent = turn;
    this.turns.set(agentTurn, turn);
    this.live = turn;
    this.began.set(turn, (turn.started = Date.now())); // yusAgent (ticket 48, C3, retour 1) : le compteur de Working en part
    this.yaUndoOnLastOnly(); // yusAgent (ticket 48, PR C2) : Undo de rangée sur le dernier tour fini seulement
    this.streaming = undefined;
    this.entries.push(turn);
    this.dirtyHeads.add(turn.id);
    this.log.info(`chat: turn ${turn.id} joined the running turn`);
    this.changed();
  }

  /** A block of a replayed prompt: its text, or one of its images. */
  private prompted(turn: Turn, block: Update["content"]): void {
    if (!block || Array.isArray(block)) return;
    const prompt = (turn.prompt ??= { text: "", images: [] });
    if (block.type === "image" && block.data && block.mimeType) {
      const image = { data: block.data, mimeType: block.mimeType, thumb: `data:${block.mimeType};base64,${block.data}`, name: "image" };
      prompt.images.push(thumbOf(image));
      this.images.set(turn.id, [...(this.images.get(turn.id) ?? []), image]);
    } else if (block.text) {
      const text = withoutLinks(block.text);
      const links = block.text.split("\n").length - text.split("\n").length;
      if (links > 0) this.log.info(`chat: turn ${turn.id} replayed without its ${count(links, "link")}`);
      prompt.text = prompt.text ? `${prompt.text}\n${text}` : text;
    }
    this.dirtyHeads.add(turn.id);
  }

  private stream(turn: Turn, kind: "thought" | "text", key: string, text: string): void {
    if (!text) return;
    const last = turn.items.at(-1);
    // yusAgent (ticket 48, réflexion visible) : un bloc ouvert par `_yus/thinking` prend le premier texte qui suit.
    const opened = this.streaming?.key === YA_OPEN_THOUGHT && kind === "thought";
    if (last && this.streaming?.item === last && (this.streaming.key === key || opened) && last.kind === kind) {
      if (opened && this.streaming) this.streaming.key = key;
      last.text += text;
      this.dirtyItem(turn, turn.items.length - 1);
    } else {
      // Reasoning the agent did not say opened: timed from its first words.
      const item: TurnItem = kind === "thought" ? { kind, text, started: Date.now() } : { kind, text };
      this.push(turn, item);
      this.streaming = { item, key };
      // A replayed reasoning is not timed: how long it took was not kept.
      if (kind === "thought" && !this.loading) this.thinking = { turn, at: turn.items.length - 1 };
    }
    this.changed();
  }

  /** A reasoning block opens: it shows at once, before its words (if they ever come). */
  private think(turn: Turn, messageId: string): void {
    const item: TurnItem = { kind: "thought", text: "", started: Date.now() };
    this.push(turn, item);
    this.streaming = { item, key: `thought:${messageId}` };
    this.thinking = { turn, at: turn.items.length - 1 };
  }

  /**
   * yusAgent (ticket 48, réflexion visible) : le bord d'un bloc de réflexion. Un début ouvre le bloc (sauf s'il l'est
   * déjà), une fin le ferme et le chronomètre ; après elle, un texte de réflexion ouvre un autre bloc.
   */
  private yaThinkingEdge(turn: Turn, edge: "start" | "end"): void {
    const last = turn.items.at(-1);
    if (edge === "start") {
      if (this.thinking?.turn === turn && last?.kind === "thought" && last.ms === undefined) return;
      this.think(turn, YA_OPEN_THOUGHT.slice("thought:".length));
      return;
    }
    this.settle();
    if (this.streaming?.item.kind === "thought") this.streaming = undefined;
  }

  /** The reasoning under way is over: how long it took. */
  private settle(): void {
    const thinking = this.thinking;
    this.thinking = undefined;
    const item = thinking?.turn.items[thinking.at];
    if (!thinking || item?.kind !== "thought" || item.ms !== undefined) return;
    item.ms = Date.now() - item.started;
    this.dirtyItem(thinking.turn, thinking.at);
    const took = (item.ms / 1000).toFixed(1);
    this.log.info(`chat: turn ${thinking.turn.id} thought for ${took} s (${item.text.length} chars)`);
    this.changed();
  }

  private push(turn: Turn, item: TurnItem): void {
    // Whatever comes next, the reasoning before it is over.
    this.settle();
    turn.items.push(item);
    this.streaming = undefined;
    this.dirtyItem(turn, turn.items.length - 1);
    this.changed();
  }

  /** Said once per turn: a `/goal` command's answer and the goal's change say the same. */
  private notice(turn: Turn, tone: "info" | "warning" | "error", text: string): void {
    if (turn.items.some((item) => item.kind === "notice" && item.text === text)) return;
    this.push(turn, { kind: "notice", tone, text });
  }

  private toolDone(turn: Turn, update: Update, meta: Meta): void {
    const at = turn.items.findIndex((item) => item.kind === "tool" && item.id === update.toolCallId);
    if (at < 0) return;
    const tool = turn.items[at] as Tool;
    // yusAgent (PR 3, défaut 3) : l'accord donné, la cellule tourne.
    if (update.status === "in_progress" && tool.status === "pending") {
      tool.status = "running";
      if (!this.loading) tool.started = Date.now();
    }
    if (update.status === "completed") tool.status = "done";
    if (update.status === "failed") tool.status = "failed";
    if (tool.status !== "running" && tool.status !== "pending" && tool.started !== undefined && tool.ms === undefined) tool.ms = Date.now() - tool.started;
    if (Array.isArray(update.content)) {
      // yusAgent (PR 3) : les contenus `diff` (un par `edit()`) ne sont pas de la sortie.
      const text = update.content
        .filter((block) => (block as { type?: string }).type !== "diff")
        .map((block) => block.content?.text ?? "")
        .join("\n");
      const cut = text.length - OUTPUT_LIMIT;
      tool.output = cut > 0 ? `${text.slice(0, OUTPUT_LIMIT)}\n… ${cut} more characters` : text;
      if (cut > 0) this.wholeOutput.set(tool, text);
    }
    if (meta.ipython?.attachments?.length) tool.images = meta.ipython.attachments.length;
    // A cell that raised ran to its end for the agent (its traceback is its result); here it failed.
    if (meta.ipython?.errorEname) {
      tool.error = meta.ipython.errorEname;
      tool.status = "failed";
    }
    this.yaCellData(tool, update);
    if (tool.cell && !this.loading) this.log.info(`chat: turn ${turn.id} cell ${tool.status}${tool.error ? `: ${tool.error}` : ""}`);
    this.dirtyItem(turn, at);
    this.changed();
  }

  /**
   * yusAgent (PR 3, C5 à C7) : `bash()` réels, vrais diffs et refus, lus des données du pont
   * (`src/ya/cells.ts`) ; la carte les montre à la place de ce que le code laissait deviner.
   */
  private yaCellData(tool: Tool, update: Update): void {
    // yusAgent (ticket 48, PR E) : au rejeu, le pont dit qu'elle a été tuée par le Stop du tour.
    if (isStopped(update._meta)) tool.stopped = true;
    const runs = bashRuns(update._meta);
    if (runs) {
      tool.runs = runs;
      if (tool.title === "Python cell") tool.cell = cellOfRuns(tool.cell, runs);
    }
    const all = fragments(update.content);
    const edits = fileEdits(all, this.files.cwd);
    if (edits.length > 0) {
      tool.edits = edits;
      if (tool.title === "Python cell") tool.cell = cellOfEdits(tool.cell, edits);
      if (!this.loading) void this.yaRecordReverts(tool, all);
    }
    if (tool.status === "failed" && isDeclined(tool.output)) tool.declined = true;
  }

  /** yusAgent (PR 3, étape 4) : l'après et l'avant de chaque fichier de la cellule, pour son diff (« See »). */
  private async yaRecordReverts(tool: Tool, all: Fragment[]): Promise<void> {
    const edits = tool.edits ?? [];
    for (const edit of edits) edit.revert = { state: "checking" };
    await this.yaReverts.record(tool.id, this.session.sessionId, edits, all);
    for (const edit of edits) {
      const status = this.yaReverts.status(tool.id, edit.path);
      if (status?.state === "blocked") this.log.info(`chat: diff of ${edit.shown} unavailable: ${status.reason}`);
    }
    this.yaRefreshTool(tool);
  }

  /** yusAgent (PR 3, étape 4) : l'avant et l'après de la cellule dans `vscode.diff` (C9, C10). */
  /** yusAgent (ticket 43, PR 3b) : le tour `id`, s'il a un point de retour (`rewindTo`) et qu'aucun tour ne tourne. */
  private yaRestorable(id: number): (Turn & { rewindTo: string }) | undefined {
    if (this.busy) return undefined;
    const turn = this.entries.find((entry): entry is Turn => entry.kind === "turn" && entry.id === id);
    return turn?.rewindTo !== undefined ? (turn as Turn & { rewindTo: string }) : undefined;
  }

  /** yusAgent (ticket 43, PR 3b) : une ligne dans un tour fini (sans toucher au raisonnement d'un autre tour). */
  private yaNote(turn: Turn, tone: "info" | "error", text: string): void {
    turn.items.push({ kind: "notice", tone, text });
    this.dirtyItem(turn, turn.items.length - 1);
    this.changed();
  }

  /** yusAgent (ticket 43, PR 3b) : « revenir à ce message » : l'aperçu du pont, ouvert sous le message (Q-3b-4). */
  async restorePreview(id: number): Promise<void> {
    const sessionId = this.session.sessionId;
    const turn = this.yaRestorable(id);
    if (!sessionId || !turn) return;
    const run = this.run;
    try {
      const answer = await this.agent.request(RESTORE_PREVIEW, { sessionId, to: turn.rewindTo });
      if (run !== this.run) return;
      const preview = previewOf(answer);
      turn.restore = preview;
      this.dirtyHeads.add(turn.id);
      this.log.info(
        `chat: restore preview of turn ${id}: ${count(preview.files.length, "file")}, ${preview.modifiedOutside.length} changed outside the agent, ${preview.uncovered.length} not covered${preview.available ? "" : ` (${preview.reason ?? "snapshots off"})`}`,
      );
      this.changed();
    } catch (error) {
      if (run !== this.run) return;
      this.log.warn(`chat: restore preview of turn ${id} failed: ${errorText(error)}`);
      this.yaNote(turn, "error", `It could not look at the restore: ${errorText(error)}`);
    }
  }

  /** yusAgent (ticket 43, PR 3b) : le fichier `path` (relatif au dossier) avant le message, contre son état actuel. */
  async restoreDiff(id: number, path: string): Promise<void> {
    const sessionId = this.session.sessionId;
    const turn = this.entries.find((entry): entry is Turn => entry.kind === "turn" && entry.id === id);
    if (!sessionId || turn?.rewindTo === undefined) return;
    try {
      const answer = await this.agent.request<{ before?: string | null; binary?: boolean }>(RESTORE_PREVIEW, { sessionId, to: turn.rewindTo, path });
      if (answer.binary === true || typeof answer.before !== "string") {
        const why = answer.binary === true ? "it is binary or too large" : "it did not exist before this message";
        this.log.info(`chat: no diff of ${path} before turn ${id}: ${why}`);
        this.yaNote(turn, "info", `No diff for ${path}: ${why}.`);
        return;
      }
      const absolute = join(this.files.cwd, path);
      const now = (await diffFiles().readCurrent(absolute)) ?? "";
      await diffFiles().showDiff(absolute, answer.before, now, `${path} (before this message ↔ now)`);
    } catch (error) {
      this.log.warn(`chat: diff of ${path} before turn ${id} failed: ${errorText(error)}`);
      this.yaNote(turn, "error", `It could not show ${path} before this message: ${errorText(error)}`);
    }
  }

  /** yusAgent (ticket 48, PR C2) : le dernier tour de la conversation (le seul dont la rangée de fichier a un Undo, Q-C2-1). */
  private yaLastTurn(): Turn | undefined {
    for (let at = this.entries.length - 1; at >= 0; at--) {
      const entry = this.entries[at];
      if (entry.kind === "turn") return entry;
    }
    return undefined;
  }

  /** yusAgent (ticket 48, PR C2) : un tour part ; les rangées des tours d'avant perdent leur Undo (Q-C2-1, Q-C3). */
  private yaUndoOnLastOnly(): void {
    for (const entry of this.entries) {
      if (entry.kind !== "turn" || !entry.files?.some((file) => file.undo === "ready")) continue;
      for (const file of entry.files) if (file.undo === "ready") delete file.undo;
      this.dirtyHeads.add(entry.id);
    }
  }

  /**
   * yusAgent (ticket 48, PR C2, §12) : les fichiers d'un tour fini vu en direct. Pour chacun : le vrai
   * diff du tour, l'avant du message (instantané `debut`) contre la fin du tour (Q-C2-3) ; la fin du
   * dernier tour est `fin`, le fichier tel qu'il est s'il n'a pas changé depuis (`modifiedOutside` de
   * l'aperçu) ; l'Undo s'il n'a pas changé, sur le dernier tour (Q-C2-1). Instantanés coupés : rien.
   */
  private async yaTurnFiles(turn: Turn): Promise<void> {
    const sessionId = this.session.sessionId;
    const paths = turnFilePaths(turn);
    if (!sessionId || this.loading || turn.rewindTo === undefined || paths.length === 0) return;
    const run = this.run;
    try {
      const preview = previewOf(await this.agent.request(RESTORE_PREVIEW, { sessionId, to: turn.rewindTo }));
      if (run !== this.run) return;
      if (!preview.available) {
        this.log.info(`chat: files of turn ${turn.id}: no snapshot (${preview.reason ?? "snapshots off"})`);
        return;
      }
      const files: TurnFile[] = [];
      for (const { path } of paths) {
        const file: TurnFile = { path, diff: true };
        if (!preview.modifiedOutside.includes(path)) {
          const answer = await this.agent.request<{ before?: string | null; binary?: boolean }>(RESTORE_PREVIEW, { sessionId, to: turn.rewindTo, path });
          if (run !== this.run) return;
          if (answer.binary !== true) {
            const before = typeof answer.before === "string" ? answer.before : null;
            // La fin du tour est sur disque (comme `fin`) ; un éditeur ouvert ne recharge le fichier qu'un peu après.
            const end = (await diffFiles().readDisk(join(this.files.cwd, path))) ?? "";
            Object.assign(file, fileCounts(before, end), { created: before === null });
            if (this.yaLastTurn() === turn && !this.busy) file.undo = "ready";
          }
        }
        files.push(file);
      }
      turn.files = files;
      this.dirtyHeads.add(turn.id);
      this.log.info(`chat: files of turn ${turn.id}: ${files.map((file) => `${file.path} ${file.added === undefined ? "changed since" : `+${file.added} -${file.removed}`}${file.undo ? ", undo" : ""}`).join("; ")}`);
      this.changed();
    } catch (error) {
      if (run !== this.run) return;
      this.log.warn(`chat: files of turn ${turn.id} failed: ${errorText(error)}`);
    }
  }

  /**
   * yusAgent (ticket 48, PR C2) : un tour plus ancien dont un fichier avait changé à sa fin (pas de
   * chiffres) : sa fin est le début du message suivant (`to`), l'instantané `debut` de ce message
   * (Q-C2-3). Limite : une modification à la main entre les deux messages compte dans le tour.
   */
  private async yaEndCounts(to: string): Promise<void> {
    const sessionId = this.session.sessionId;
    const turns = this.entries.filter((entry): entry is Turn => entry.kind === "turn");
    const turn = turns.at(-2);
    if (!sessionId || !turn?.files || turn.rewindTo === undefined) return;
    const missing = turn.files.filter((file) => file.added === undefined);
    if (missing.length === 0) return;
    const run = this.run;
    try {
      for (const file of missing) {
        const before = await this.agent.request<{ before?: string | null; binary?: boolean }>(RESTORE_PREVIEW, { sessionId, to: turn.rewindTo, path: file.path });
        const after = await this.agent.request<{ before?: string | null; binary?: boolean }>(RESTORE_PREVIEW, { sessionId, to, path: file.path });
        if (run !== this.run) return;
        if (before.binary === true || after.binary === true) continue;
        const start = typeof before.before === "string" ? before.before : null;
        Object.assign(file, fileCounts(start, typeof after.before === "string" ? after.before : ""), { created: start === null });
      }
      this.dirtyHeads.add(turn.id);
      this.changed();
    } catch (error) {
      if (run !== this.run) return;
      this.log.warn(`chat: counts of turn ${turn.id} failed: ${errorText(error)}`);
    }
  }

  /**
   * yusAgent (ticket 48, PR C2) : l'Undo d'une rangée de fichier : le fichier reprend son état d'avant
   * le message (instantané `debut`), ou part à la corbeille s'il n'existait pas. Revérifié au clic :
   * dernier tour, aucun tour en cours, instantanés actifs, fichier identique à `fin` (absent de
   * `modifiedOutside`) ; sinon rien n'est écrit, une ligne le dit, et l'Undo quitte la rangée.
   * `[user-reverted] <chemin>` part avec le message suivant (C11).
   */
  async yaUndoFile(id: number, path: string): Promise<void> {
    const sessionId = this.session.sessionId;
    const turn = this.entries.find((entry): entry is Turn => entry.kind === "turn" && entry.id === id);
    const file = turn?.files?.find((candidate) => candidate.path === path);
    if (!sessionId || !turn || turn.rewindTo === undefined || file?.undo !== "ready") return;
    const refuse = (why: string): void => {
      delete file.undo;
      this.dirtyHeads.add(turn.id);
      this.log.info(`chat: undo of ${path} (turn ${id}) refused: ${why}`);
      this.yaNote(turn, "info", `Not undone: ${path} ${why}.`);
    };
    if (this.busy) return refuse("cannot be undone while a turn runs");
    if (this.yaLastTurn() !== turn) return refuse("belongs to an earlier turn");
    const run = this.run;
    try {
      const preview = previewOf(await this.agent.request(RESTORE_PREVIEW, { sessionId, to: turn.rewindTo }));
      if (run !== this.run) return;
      if (!preview.available) return refuse(`cannot be undone: ${preview.reason ?? "snapshots are off"}`);
      if (preview.modifiedOutside.includes(path)) return refuse("changed since this turn");
      const answer = await this.agent.request<{ before?: string | null; binary?: boolean }>(RESTORE_PREVIEW, { sessionId, to: turn.rewindTo, path });
      if (run !== this.run) return;
      if (answer.binary === true) return refuse("is binary or too large");
      const absolute = join(this.files.cwd, path);
      // `modifiedOutside` compare `fin` au disque : des modifications non enregistrées dans l'éditeur seraient écrasées.
      if ((await diffFiles().readCurrent(absolute)) !== (await diffFiles().readDisk(absolute))) return refuse("has unsaved changes in the editor");
      if (run !== this.run) return;
      if (typeof answer.before === "string") await diffFiles().write(absolute, answer.before);
      else await diffFiles().remove(absolute);
    } catch (error) {
      if (run !== this.run) return;
      return refuse(`could not be undone: ${errorText(error)}`);
    }
    file.undo = "done";
    this.yaReverts.note(path);
    this.dirtyHeads.add(turn.id);
    this.log.info(`chat: undo of ${path} (turn ${id}): back to before the message`);
    this.changed();
  }

  /**
   * yusAgent (ticket 43, PR 3b) : la restauration choisie dans le panneau. Des fichiers changés hors de
   * l'agent : la boîte modale d'abord, qui dit l'instantané gardé (Q-P6), et `force` si l'utilisateur
   * confirme. La conversation revenue : le tour et les suivants quittent la vue, le texte du message
   * revient dans la boîte (Q-3b-3). Les fichiers seuls : une ligne d'information.
   */
  async restore(id: number, files: boolean, conversation: boolean): Promise<void> {
    const sessionId = this.session.sessionId;
    const turn = this.yaRestorable(id);
    if (!sessionId || !turn || (!files && !conversation)) return;
    if (files && turn.restore?.available === false) return;
    const outside = files ? (turn.restore?.modifiedOutside ?? []) : [];
    let force = false;
    if (outside.length > 0) {
      const { message, detail } = modifiedOutsideQuestion(outside);
      if (!(await restoreAsk()(message, detail))) {
        this.log.info(`chat: restore to before turn ${id} cancelled (${count(outside.length, "file")} changed outside the agent)`);
        return;
      }
      force = true;
    }
    const run = this.run;
    try {
      await this.agent.request(RESTORE, { sessionId, to: turn.rewindTo, files, conversation, force });
    } catch (error) {
      if (run !== this.run) return;
      this.log.warn(`chat: restore to before turn ${id} failed: ${errorText(error)}`);
      const data = (error as { data?: { filesRestored?: boolean } }).data;
      this.yaNote(turn, "error", `It could not restore: ${errorText(error)}${data?.filesRestored ? " The files were restored." : ""}`);
      return;
    }
    if (run !== this.run) return;
    this.log.info(`chat: restored to before turn ${id} (files ${files}, conversation ${conversation}${force ? ", forced" : ""})`);
    if (conversation) {
      const at = this.entries.indexOf(turn);
      if (at >= 0) this.entries.splice(at);
      this.post({ type: "chat", chat: this.current });
      if (turn.prompt) this.post({ type: "chatDraft", text: turn.prompt.text, images: this.images.get(id) ?? [] });
      return;
    }
    delete turn.restore;
    this.dirtyHeads.add(turn.id);
    this.yaNote(turn, "info", FILES_RESTORED);
  }

  /** yusAgent (ticket 43, PR 3b) : le panneau se ferme sans rien restaurer. */
  restoreCancel(id: number): void {
    const turn = this.entries.find((entry): entry is Turn => entry.kind === "turn" && entry.id === id);
    if (!turn?.restore) return;
    delete turn.restore;
    this.dirtyHeads.add(turn.id);
    this.changed();
  }

  /** `preview` faux : un onglet à lui (C3, retour 6 du contrôle : une étape qui touche plusieurs fichiers). */
  async yaOpenDiff(toolId: string, path: string, preview = true): Promise<void> {
    if (!(await this.yaReverts.openDiff(toolId, path, preview))) this.log.info(`chat: no diff to open for ${path} (${toolId})`);
  }

  private yaFindTool(toolId: string): Tool | undefined {
    for (const entry of this.entries) {
      if (entry.kind !== "turn") continue;
      const tool = entry.items.find((item): item is Tool => item.kind === "tool" && item.id === toolId && item.edits !== undefined);
      if (tool) return tool;
    }
    return undefined;
  }

  /** Le statut de « Rejeter » de chaque fichier de la cellule, vers le panneau. */
  private yaRefreshTool(tool: Tool): void {
    for (const edit of tool.edits ?? []) edit.revert = this.yaReverts.status(tool.id, edit.path) ?? edit.revert;
    for (const entry of this.entries) {
      if (entry.kind !== "turn") continue;
      const at = entry.items.indexOf(tool);
      if (at < 0) continue;
      this.dirtyItem(entry as Turn, at);
      this.changed();
      return;
    }
  }

  private yaRefreshAllTools(): void {
    for (const entry of this.entries) {
      if (entry.kind !== "turn") continue;
      for (const item of entry.items) if (item.kind === "tool" && item.edits) this.yaRefreshTool(item);
    }
  }

  /** Reasoning opening and closing, a command's answer, a cut answer, a compaction, a goal's change; the end of a turn the agent started or replayed. */
  private info(turn: Turn, meta: Meta): void {
    if (meta.turnEnd) {
      this.end(turn, meta.turnEnd.state, meta.turnEnd.error);
      return;
    }
    if (meta.thinking?.state === "start") this.think(turn, meta.thinking.messageId);
    if (meta.thinking?.state === "end") this.settle();
    if (meta.outputLimit) {
      this.push(turn, { kind: "notice", tone: "info", text: "The answer hit the output limit; the agent went on." });
      if (!this.loading) this.log.info(`chat: turn ${turn.id} cut at the output limit`);
    }
    if (meta.command) {
      const { severity, text } = meta.command;
      const tone = severity === "error" || severity === "warning" ? severity : "info";
      this.notice(turn, tone, text);
    }
    if (meta.compaction) this.compacted(turn, meta.compaction);
    if (meta.goal && meta.goal.status !== this.goal) {
      this.goal = meta.goal.status;
      const objective = meta.goal.objective ? `: ${meta.goal.objective}` : "";
      // A cleared goal: `/goal clear` says it.
      if (meta.goal.status !== "idle") this.notice(turn, "info", `Goal ${meta.goal.status}${objective}`);
    }
    // Our prompt ends with its answer; a turn the agent started, here.
    if (meta.phase === "responseBoundary" && turn !== this.sent) {
      if (meta.outcome === "error") this.end(turn, "failed", "The turn failed.");
      else this.end(turn, "done");
    }
  }

  /** A compaction starts: it shows in the running turn, at its end. */
  private mark(): void {
    const turn = this.live ?? this.sent;
    if (!turn || this.compacting) return;
    const auto = !isCompact(turn);
    this.push(turn, { kind: "compaction", state: "running", auto });
    this.compacting = { turn, at: turn.items.length - 1 };
    this.log.info(`chat: turn ${turn.id} compacting${auto ? " automatically" : ""}`);
  }

  /**
   * A compaction ended: one that ran tells how much it summarized, and
   * holds the summary; one that did not (skipped, failed, stopped) leaves.
   * A replayed one comes done.
   */
  private compacted(turn: Turn, { tokensBefore, summary }: NonNullable<Meta["compaction"]>): void {
    if (tokensBefore === undefined) {
      this.unmark();
      return;
    }
    const mark = this.compacting;
    this.compacting = undefined;
    const running = mark?.turn.items[mark.at];
    const auto = running?.kind === "compaction" ? running.auto : !isCompact(turn);
    const item: Compaction = { kind: "compaction", state: "done", auto, tokensBefore };
    if (summary) item.summary = summary;
    if (mark && running?.kind === "compaction") {
      mark.turn.items[mark.at] = item;
      this.dirtyItem(mark.turn, mark.at);
      this.changed();
    } else {
      this.push(turn, item);
    }
    if (this.loading) return;
    const where = mark?.turn ?? turn;
    const kept = summary ? `, a summary of ${count(summary.length, "char")}` : ", no summary";
    this.log.info(`chat: turn ${where.id} compacted (${tokensBefore.toLocaleString("en-US")} tokens summarized${kept})`);
  }

  /** The running compaction's mark leaves: it did not run. */
  private unmark(): void {
    const mark = this.compacting;
    this.compacting = undefined;
    if (mark?.turn.items[mark.at]?.kind !== "compaction") return;
    mark.turn.items.splice(mark.at, 1);
    this.streaming = undefined;
    this.log.info(`chat: turn ${mark.turn.id} compaction did not run`);
    // What followed it moved up: the panel gets the conversation whole.
    this.post({ type: "chat", chat: this.current });
  }

  /**
   * The agent's commands. yusAgent (ticket 32) : sans le genre ni la source qu'Unharnessed mettait dans
   * son `_meta` (notre pont n'envoie pas de `available_commands_update`), chacune est une commande.
   */
  private setCommands(commands: NonNullable<Update["availableCommands"]>): void {
    const agent = commands.map(({ name, description, input }): ChatCommand => {
      return { name, description, hint: input?.hint || undefined, kind: "command" };
    });
    this.commands = [...PANEL_COMMANDS, ...agent.filter((command) => command.name !== "new")];
    this.commandsChanged = true;
    this.log.info(`chat: ${agent.length} commands: ${agent.map((command) => command.name).join(", ")}`);
    this.changed();
  }

  private dirtyItem(turn: Turn, at: number): void {
    const items = this.dirtyItems.get(turn.id) ?? new Set();
    this.dirtyItems.set(turn.id, items.add(at));
  }

  /** What the panel shows waiting: what was sent into the turn first, then the queue. */
  private queued(): QueuedMessage[] {
    const shown = ({ id, text, images, held }: Queued, steering: boolean): QueuedMessage => ({
      id,
      text,
      images: images.map(thumbOf),
      state: steering ? "steering" : held ? "held" : "waiting",
    });
    return [
      ...this.steering.map((message) => shown(message, true)),
      ...this.queue.filter((message) => !message.quiet).map((message) => shown(message, false)),
    ];
  }

  private showGoal(goal: Goal | null): void {
    if (goal?.status !== this.goalState?.status) this.log.info(`chat: goal ${goalText(goal)}`);
    this.goalState = goal;
    this.goalChanged = true;
    this.changed();
  }

  /** What changed goes to the panel together, a moment later; a conversation coming back, once whole. */
  private changed(): void {
    if (this.loading) return;
    this.timer ??= setTimeout(() => this.flush(), FLUSH_MS);
  }

  private flush(): void {
    this.timer = undefined;
    const byId = new Map(this.entries.map((entry) => [entry.id, entry]));
    const heads = [...this.dirtyHeads].flatMap((id): EntryHead[] => {
      const entry = byId.get(id);
      if (!entry) return [];
      if (entry.kind !== "turn") return [entry];
      const { items: _, ...head } = entry;
      return [head];
    });
    const items: [number, number, TurnItem][] = [];
    for (const [id, indexes] of this.dirtyItems) {
      const entry = byId.get(id);
      if (entry?.kind !== "turn") continue;
      for (const at of indexes) items.push([id, at, entry.items[at]]);
    }
    const patch: ChatPatch = { heads, items, busy: this.busy, queue: this.queued(), paused: this.paused };
    if (this.commandsChanged) patch.commands = this.commands;
    if (this.lastRequestChanged) patch.lastRequest = this.lastRequest;
    if (this.goalChanged) patch.goal = this.goalState;
    this.post({ type: "chatPatch", patch });
    this.dirtyHeads.clear();
    this.dirtyItems.clear();
    this.commandsChanged = false;
    this.lastRequestChanged = false;
    this.goalChanged = false;
  }

  private post(message: ChatMessage): void {
    // A full post carries what the next patch would.
    if (message.type === "chat") {
      this.dirtyHeads.clear();
      this.dirtyItems.clear();
      this.commandsChanged = false;
      this.lastRequestChanged = false;
      this.goalChanged = false;
    }
    for (const listener of this.listeners) listener(message);
  }
}

/** For the log: `active: <objective>`, `paused, 12 s in`, `gone`. */
function goalText(goal: Goal | null): string {
  if (!goal) return "gone";
  if (goal.status === "active") return `active: ${goal.objective}`;
  const { createdAt, updatedAt } = goal;
  return createdAt && updatedAt ? `${goal.status}, ${Math.round((updatedAt - createdAt) / 1000)} s in` : goal.status;
}

function thumbOf({ thumb, name }: Attachment): Thumb {
  return { thumb, name };
}

/** The turn is `/compact`. */
function isCompact(turn: Turn): boolean {
  return /^\/compact(?=\s|$)/.test(turn.prompt?.text.trim() ?? "");
}

/** A Python cell's code; another tool's input as JSON. */
function toolInput(raw: unknown): string {
  if (raw && typeof raw === "object" && "code" in raw && typeof raw.code === "string") return raw.code;
  return raw === undefined ? "" : JSON.stringify(raw, null, 2);
}

/** For the log: `edit src/a.ts +2 -1`, `read /etc/hosts (in /etc/)`, `shell \`npm test\``. */
/**
 * yusAgent (ticket 43, PR 4, défaut 5, Q-4-7) : sans le texte de la commande, comme les lignes
 * « kernel: » du panneau. Exportée pour son test.
 */
export function cellText({ kind, files, away, diff }: Cell): string {
  const changed = !diff ? "" : kind === "write" ? `+${diff.added}` : `+${diff.added} -${diff.removed}`;
  const named = files.map((path) => (away?.[path] ? `${path} (in ${away[path]})` : path));
  return [kind, ...named, changed].filter(Boolean).join(" ");
}

/** `1 image`, `2 images`. */
function count(n: number, what: string): string {
  return `${n} ${what}${n === 1 ? "" : "s"}`;
}

/** For the log: `2 texts, 1 thought, 1 tool`. */
function summary(items: TurnItem[]): string {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
  const parts = [...counts].map(([kind, n]) => count(n, kind));
  return parts.length ? parts.join(", ") : "nothing streamed";
}

/** yusAgent (ticket 40, X5) : le fournisseur du modèle de la session ouverte (`["provider", "id"]`). */
function sessionProvider(session: SessionState | null): string | null {
  if (session?.kind !== "open" || !session.config.model) return null;
  const { current, choices } = session.config.model;
  return choices.find((choice) => choice.value === current)?.provider || null;
}

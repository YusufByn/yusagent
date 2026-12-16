// Messages between the extension host and the panel webview. Types only:
// both bundles import this file.

import type { FavoriteChanges } from "./ya/favorites"; // yusAgent (ticket 48, §22.9)

/**
 * The `yusagent --mode acp` process as the panel shows it. Versions, pid
 * and binary path stay in the log: the panel only says whether it runs.
 */
export type AgentState =
  | { kind: "starting" }
  | { kind: "ready" }
  /** yusAgent (ticket 28, D3) : `session`, la session n'a pas pu s'ouvrir (`error` : la raison du pont). */
  | { kind: "failed"; error: string; stderr: string[]; session?: true };

/** One provider row, as the agent's `_yus/providers/list` gives it. */
export type Provider = {
  id: string;
  name: string;
  /** What the credential is. Anthropic and xAI have a row of each. */
  method: "subscription" | "apiKey";
  /** `browser`: the agent runs the sign-in. `apiKey`: the panel asks for the key. */
  login: "browser" | "apiKey";
  connected: boolean;
  /** The credential is in the agent's auth.json, so it can be removed. */
  removable: boolean;
  /** Where an outside key comes from, or why the row is not connected. */
  note?: string;
  /** The Anthropic subscription warning, on the row that uses it. */
  warning?: string;
  /** A server on this machine, from the agent's models.json: its address and the models picked from it. */
  local?: { baseUrl: string; models: string[] };
};

/** A model a local server serves, with what the server tells of it. */
export type LocalModel = { id: string; contextWindow?: number; image: boolean; reasoning: boolean };

/** A local server (`_yus/providers/local_probe`, `local_scan`). */
export type LocalServer = {
  /** The provider id it gets, when it is not added yet. */
  id: string;
  /** What it is (`Ollama`), else its address. */
  name: string;
  baseUrl: string;
  models: LocalModel[];
};

/** What a server serves, or why it could not be read. */
export type LocalProbe =
  | { server: LocalServer }
  | { error: { kind: "invalid" | "unreachable" | "needsKey"; message: string } };

/** A server to add, or one added whose models are picked again (`providerId`). */
export type LocalSave = {
  providerId?: string;
  id: string;
  name: string;
  baseUrl: string;
  /** Absent: the saved key stays. */
  apiKey?: string;
  /** A model added before needs only its id: it keeps its definition. */
  models: (Pick<LocalModel, "id"> & Partial<LocalModel>)[];
};

/** One step of a running sign-in (`_yus/providers/login_update`). */
export type LoginUpdate =
  | { kind: "progress"; message: string }
  | { kind: "waiting"; message: string }
  | { kind: "url"; url: string; instructions: string | null }
  | {
      kind: "prompt";
      promptId: number;
      message: string;
      secret: boolean;
      allowEmpty: boolean;
      /** An alternative to the browser sign-in running beside it. */
      optional: boolean;
    }
  | { kind: "team"; promptId: number; teams: Team[]; current: string | null };

export type Team = { id: string; name: string; role: string | null };

/** What a prompt gets back. */
export type LoginAnswer =
  | { kind: "text"; value: string }
  /** `null`: the personal account. */
  | { kind: "team"; teamId: string | null }
  /** On a team picker: keep the stored team. */
  | { kind: "dismiss" };

/** The browser sign-in in progress, as the panel shows it. */
export type LoginState = {
  providerId: string;
  name: string;
  url?: { url: string; instructions: string | null };
  /** The latest progress line; `waiting` while the provider waits on the browser. */
  status?: { message: string; waiting: boolean };
  prompt?: Extract<LoginUpdate, { kind: "prompt" }>;
  team?: Extract<LoginUpdate, { kind: "team" }>;
  /** Set when the sign-in failed; the screen stays until the user leaves it. */
  error?: string;
};

/** One model the session can switch to: a value of the `model` option. */
export type ModelChoice = {
  /** The agent's opaque value, sent back to select it. */
  value: string;
  id: string;
  name: string;
  /** The provider id (`openai`); the panel names it from the providers list. */
  provider: string;
  /** Tokens; 0 when the agent did not say. */
  contextWindow: number;
  /** What the model reads: `text`, `image`. */
  input: string[];
  /** Dollars per million tokens; absent when the agent did not say. */
  cost?: { input: number; output: number };
};

/** The session's pickers: its config options, kept current by the agent. */
export type SessionConfig = {
  model: { current: string; choices: ModelChoice[] } | null;
  /** The reasoning effort; `null` when the model has none. A single level is shown, with nothing to pick. */
  effort: { current: string; levels: string[] } | null;
  /** The fast mode (priority tier); `null` when the model has none. */
  fast: boolean | null;
  /**
   * yusAgent (YA-10, ticket 24 ; ticket 31, C5) : l'option `permissions` que l'agent annonce, sa valeur
   * (`manual`, `auto`) et ses choix avec leurs libellés ; `null` sans l'option. L'étiquette du
   * compositeur la suit et la change pour la conversation, jamais le réglage global (D1).
   */
  permissions: { current: string; choices: { value: string; name: string }[] } | null;
};

/** The agent session (`session/new`) as the panel shows it. */
export type SessionState =
  | { kind: "opening" }
  /** `error`: the last selection the agent refused. */
  | { kind: "open"; config: SessionConfig; error?: string }
  | { kind: "failed"; error: string };

/** The options the panel sets. */
export type ConfigChange =
  | { configId: "model" | "thought_level"; value: string }
  | { configId: "fast_mode"; value: boolean }
  /** yusAgent (ticket 31, C5) : le sélecteur de permissions, pour la conversation. */
  | { configId: "permissions"; value: string };

/** The global settings, as `_yus/settings/get` gives them. Keys are the file's dotted paths. */
export type SettingsView = {
  /** Each key's value in `~/.yusagent/settings.json`; `null` when unset. */
  values: Record<string, unknown>;
  /** What the agent uses for an unset key; `null`: nothing. */
  defaults: Record<string, unknown>;
  /** Keys read when the agent starts; yusAgent (ticket 31) : always empty, nothing waits for a restart. */
  restart: string[];
};

/** One MCP server, as the agent's `_yus/mcp/list` gives it. */
export type McpServer = {
  id: string;
  label: string;
  /** `catalog`: a service of the local catalog; `user`: one of the `mcpServers` setting. */
  source: "catalog" | "user";
  /** `pending`: signed in, the connection not checked yet. */
  status: "connected" | "pending" | "not_connected" | "setup_required" | "disabled" | "error";
  /** An OAuth sign-in can run now. */
  signIn: boolean;
  /** A sign-in or token is stored: signing out removes it. */
  signedIn: boolean;
  description?: string;
  /** What it needs, or why it fails. */
  hint?: string;
  category?: string;
  publisher?: string;
  /** Other names to find it by. */
  aliases?: string[];
  /** A catalog service connected by a pasted token: what to paste ("GitHub personal access token"). */
  token?: string;
};

/** One skill, as the agent's `_yus/skills/list` gives it. */
export type Skill = {
  name: string;
  description: string;
  /** Its file. */
  path: string;
  /** Its folder, `~` for the home folder. */
  location: string;
  /** `user`: the agent's skills folders; `folder`: a folder added here; `project`: the workspace's. */
  source: "builtin" | "user" | "folder" | "project";
  /** The agent loads it when it starts. */
  enabled: boolean;
  /** The running agent has it. */
  active: boolean;
};

export type SkillsView = {
  skills: Skill[];
  /** The folders added to the `skills` setting. */
  folders: string[];
  /** What keeps a skill from loading. */
  problems: { message: string; path?: string }[];
  /** yusAgent (ticket 31) : always false, a change reaches the agent with the next message. */
  restart: boolean;
};

/** The settings screen's state. */
export type SettingsState = {
  /** `null` until the agent has answered. */
  view: SettingsView | null;
  mcp: McpServer[] | null;
  skills: SkillsView | null;
};

/** An image attached to a message: what the agent gets, and a small copy to show. */
export type Attachment = {
  /** Base64, without the `data:` prefix. */
  data: string;
  mimeType: string;
  /** A small JPEG data URL. */
  thumb: string;
  name: string;
};

/** What the transcript keeps of an attachment. */
export type Thumb = Pick<Attachment, "thumb" | "name">;

/** One slash command, typed as `/name` at the start of a message. */
export type ChatCommand = {
  name: string;
  description: string;
  /** What to type after the name. */
  hint?: string;
  /** `command`: the agent runs it (`/compact`); `prompt`: a prompt template; `panel`: the panel's own (`/new`). */
  kind: "command" | "prompt" | "skill" | "panel";
};

/**
 * What a Python cell does, guessed from its code (cell.ts): it edits a
 * file, writes one, looks at images, runs a command, looks for files,
 * reads them, or none of these.
 */
export type Cell = {
  kind: "edit" | "write" | "view" | "shell" | "search" | "read" | "python";
  /** The files it edits, writes, looks at or reads, as its code names them. */
  files: string[];
  /** Those of `files` out of the agent's folder, and the folder each lies in, as shown (cell.ts, awayDir). */
  away?: Record<string, string>;
  /** The command it runs: the first line of the first one. */
  command?: string;
  /**
   * An edit's changes, from the texts its code replaces (no line of the file
   * around them), and how many lines it adds and removes; or the lines a
   * write writes, all added, when its code holds them.
   */
  diff?: { lines: DiffLine[]; added: number; removed: number };
};

/** yusAgent (PR 3, C6) : un `bash()` lu par la cellule (`_meta` `_yus/bashRuns` du pont). */
/** yusAgent (ticket 53) : `stoppedByUser`, la commande arrêtée par l'utilisateur (croix de « Running servers », TUI). */
export type BashRun = { command: string; exitCode: number | null; output: string; durationMs?: number; stoppedByUser?: boolean };

/** yusAgent (ticket 48, PR C2) : un fichier d'un tour fini, tel que l'hôte le connaît (voir `Turn.files`). */
export type TurnFile = { path: string; created?: boolean; added?: number; removed?: number; undo?: "ready" | "done"; diff?: boolean };

/**
 * yusAgent (PR 3, C7) : les `edit()` d'une cellule sur un fichier (contenus ACP `diff` du pont) :
 * chemin absolu, chemin montré, fichier créé, lignes des fragments et leur compte.
 */
export type FileEdit = {
  path: string;
  shown: string;
  created: boolean;
  lines: DiffLine[];
  added: number;
  removed: number;
  /** yusAgent (PR 3, étape 4) : où en est « Rejeter » pour ce fichier ; absent tant que la cellule n'a pas fini. */
  revert?: RevertStatus;
};

/**
 * yusAgent (PR 3, étape 4, E6 a) : l'avant de la cellule pour son diff : `checking` (lecture de
 * l'après), `ready` (avant retrouvé, le diff s'ouvre), `blocked` (impossible, `reason`). Ticket 48
 * (C3, Q-C3-3) : « Rejeter » retiré ; l'Undo se fait par fichier, sur les rangées du tour.
 */
export type RevertStatus = { state: "checking" } | { state: "ready" } | { state: "blocked"; reason: string };

/** yusAgent (PR 3) : une option d'une demande d'accord du pont (`allow-once` « Allow », `reject-once` « Reject »). */
export type PermissionOption = { optionId: string; name: string; kind: string };

/** yusAgent (PR 3) : une demande d'accord ouverte, pour la boîte (le code vient de la carte de l'appel). */
export type PermissionAsk = { toolCallId: string; options: PermissionOption[] };

/** A line of a diff: kept, removed or added; `…` stands for lines left out. */
export type DiffLine = [" " | "-" | "+" | "…", string];

/** What a turn shows, in the order the agent did it. */
export type TurnItem =
  /**
   * The model's reasoning: when it started (`Date.now()`), and `ms`, how long
   * it took, once it is over. Some providers send little or none of its text.
   */
  | { kind: "thought"; text: string; started: number; ms?: number }
  | { kind: "text"; text: string }
  | {
      kind: "tool";
      id: string;
      /** `Python cell`, or the tool's name. */
      title: string;
      /**
       * yusAgent (PR 3, défaut 3) : `pending`, annoncé en attente d'accord (mode manuel,
       * `crates/pa-daemon/src/acp/ya_permissions.rs`) ; `running` à l'accord (`in_progress`).
       */
      status: "pending" | "running" | "done" | "failed";
      /** The cell's code, or the tool's input as JSON. */
      input: string;
      output?: string;
      /** What a Python cell does; absent on another tool. */
      cell?: Cell;
      /** Images the cell loaded into the context. */
      images?: number;
      /** The exception a failed cell raised: `AssertionError`. */
      error?: string;
      /** yusAgent (PR 3, C6) : les `bash()` lus par la cellule. */
      runs?: BashRun[];
      /** yusAgent (PR 3, C7) : ses vrais diffs, un par fichier. */
      edits?: FileEdit[];
      /** yusAgent (PR 3, C5) : refusée (texte fixe `[permission-denied]`), pas en erreur. */
      declined?: boolean;
      /**
       * yusAgent (ticket 48, PR C2, retour 2 de Yusuf) : elle tournait quand l'utilisateur a arrêté le
       * tour (Stop), et elle a fini en erreur à cause de cet arrêt : « stopped », pas « error ». Posé
       * par l'hôte en direct ; au rejeu, par le pont (`_yus/stopped`, ticket 48, PR E).
       */
      stopped?: boolean;
      /**
       * yusAgent (ticket 48, PR C) : quand elle a commencé à tourner (`Date.now()` de l'hôte), et `ms`,
       * combien de temps, une fois finie. Mesurées en direct seulement : absentes au rejeu (Q-C6).
       */
      started?: number;
      ms?: number;
    }
  /**
   * The conversation compacted into a summary: on its own (`auto`), or by
   * `/compact`. Once done, the tokens it summarized and the summary.
   */
  | {
      kind: "compaction";
      state: "running" | "done";
      auto: boolean;
      tokensBefore?: number;
      summary?: string;
    }
  /** A command's answer, a goal's change. */
  | { kind: "notice"; tone: "info" | "warning" | "error"; text: string };

/**
 * yusAgent (ticket 48, PR D, §20) : une requête au modèle, telle que le fournisseur la renvoie (`_yus/usage`
 * du pont) : `input` sans le cache, `cacheRead` lu du cache, `cacheWrite` écrit, `output` (raisonnement
 * compris). `cache` : le fournisseur renvoie le cache (faux pour ceux de la liste du pont, Mistral).
 * `window` : la fenêtre du modèle qui a répondu, 0 si inconnue. `stopReason` : `stop`, `toolUse`,
 * `length`, `aborted`, `error`.
 */
export type RequestUsage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cache: boolean;
  window: number;
  stopReason?: string;
};

export type TurnHead = {
  kind: "turn";
  id: number;
  /** What the user sent; absent on a turn the agent started on its own. */
  prompt?: { text: string; images: Thumb[] };
  /**
   * yusAgent (ticket 31) : les lignes visibles des annonces du moteur (`_yus/notice`) parties avec ce
   * tour, au-dessus de son message (`src/ya/notice.ts`).
   */
  notices?: string[];
  /** What woke the agent, on its own turns: a background command ended, a usage limit reset, a goal's pause ended, a heartbeat (yusAgent, ticket 25). */
  wake?: "bash" | "quota" | "goal" | "heartbeat";
  state: "running" | "done" | "cancelled" | "failed";
  /**
   * yusAgent (ticket 48, C3, retour 1 du contrôle) : quand le tour a commencé (`Date.now()` de l'hôte) ;
   * le compteur du bloc d'état en part. Absent d'un tour rejoué.
   */
  started?: number;
  error?: string;
  /**
   * yusAgent (ticket 40, X5) : un échec d'authentification ; `provider`, l'id du fournisseur du modèle
   * de la session. Le panneau le nomme et mène à l'écran Providers (`webview/ya-auth.tsx`).
   */
  auth?: { provider: string | null };
  /** How long it worked, once done; absent on a turn the agent replays. */
  ms?: number;
  /** yusAgent (ticket 48, PR D) : les requêtes au modèle du tour (`_yus/usage`), dans l'ordre (`src/ya/usage.ts`). */
  requests?: RequestUsage[];
  /** Where the agent goes back to send the prompt again, changed; absent when it cannot (an earlier agent's turn). */
  rewindTo?: string;
  /**
   * yusAgent (ticket 48, PR C2) : ce que l'hôte sait des fichiers du tour fini, par chemin relatif :
   * le vrai diff du tour (avant le message contre la fin du tour), l'Undo depuis l'instantané d'avant
   * le message (dernier tour seulement), et si le diff du tour peut s'ouvrir (`restoreDiff`).
   */
  files?: TurnFile[];
  /**
   * yusAgent (ticket 43, PR 3b) : le tour attend le premier instantané du dossier (`turnStart.snapshot`
   * du pont) ; retiré à la première mise à jour du tour (Q-3b-2).
   */
  snapshotting?: true;
  /** yusAgent (ticket 43, PR 3b) : le panneau « revenir à ce message » ouvert sous le message, avec l'aperçu du pont. */
  restore?: RestorePreview;
};

/**
 * yusAgent (ticket 43, PR 3b) : l'aperçu d'une restauration (`_yus/session/restore_preview`,
 * `crates/pa-daemon/src/acp/ya_turns/checkpoints/restore.rs`) : les fichiers que la restauration
 * changerait (statut git : M, A, D), ceux changés hors de l'agent depuis son dernier tour, ceux que les
 * instantanés ne couvrent pas. `available: false` : instantanés coupés ici (`reason`), seule la
 * conversation peut revenir.
 */
export type RestorePreview = {
  available: boolean;
  reason?: string;
  files: { path: string; status: string }[];
  modifiedOutside: string[];
  uncovered: string[];
};

/**
 * The line where the agent restarted: it remembers nothing above it; or
 * where its kernel came back with the conversation's variables, or could
 * not, `at` (`Date.now()`) when it did.
 */
export type ChatLine = { kind: "restart"; id: number } | { kind: "kernel"; id: number; restored: boolean; at: number };

/** A turn, or a line between turns. */
export type EntryHead = TurnHead | ChatLine;
export type ChatEntry = (TurnHead & { items: TurnItem[] }) | ChatLine;

/** One saved conversation of the panel's folder, as the agent's `session/list` gives it. */
export type SavedChat = {
  id: string;
  /** The start of its first prompt; absent when that had only images. */
  title?: string;
  /** When it last changed (ms since the epoch). */
  updated: number;
  /** The conversation in the panel. */
  current: boolean;
  mark?: ChatMark;
};

/** A conversation the panel left: a turn runs in it, or one ended there unseen. */
export type ChatMark = "working" | "unread";

/** The message box: its text and images. */
export type Draft = { text: string; images: Attachment[] };

/** The history menu's state. */
export type HistoryState = {
  /** `null` until the agent has answered. */
  chats: SavedChat[] | null;
  /** A conversation ended in the background, unseen since: the menu's button says so. */
  unread: boolean;
  /** Why the list or a delete failed. */
  error?: string;
};

/**
 * A message waiting for the running turn to end. `held`: back in the
 * message box to be changed, the queue waits at it. `steering`: sent into
 * the running turn, which has not taken it yet.
 */
export type QueuedMessage = { id: number; text: string; images: Thumb[]; state: "waiting" | "held" | "steering" };

/**
 * The conversation's goal (`/goal`), as the agent reports it: what it is
 * after, where it stands, and when it was set and last changed (Unix ms),
 * for its timer. A goal reached or failed stays until the next message.
 * `lastReason`: why it stands there, what a blocked goal shows.
 */
export type Goal = {
  status: "active" | "paused" | "blocked" | "budget_limited" | "complete" | "error";
  objective: string;
  createdAt?: number;
  updatedAt?: number;
  lastReason?: string;
};

/**
 * A command the agent left running in the kernel (`h = bash(cmd)`), or that
 * ended since, as the agent's `_yus/kernel/changed` gives it. A
 * one-shot `await bash(cmd)` is never one.
 */
export type KernelCommand = {
  id: string;
  command: string;
  /** ISO 8601. */
  startedAt: string;
  status: "running" | "finished";
  exitCode: number | null;
  /** Stopped by `kill()`: from the panel, or by the agent. */
  killed: boolean;
  /** The TCP ports it listens on, while it runs. */
  ports: number[];
  /** How long it ran, once finished. */
  durationMs?: number;
};

/**
 * One variable the agent made in its REPL: its name and type, then the
 * value itself when short, a function's signature, or a size. `rev` changes
 * when the name is bound to another object.
 */
export type KernelVariable = {
  name: string;
  type: string;
  rev: string;
  value?: string;
  signature?: string;
  len?: number;
  unit?: "items" | "keys" | "chars" | "bytes";
  shape?: number[];
  dtype?: string;
};

/** The kernel on the panel: the commands still on its list, the variables. */
export type KernelState = { commands: KernelCommand[]; variables: KernelVariable[] };

/** A value's start, as the kernel formats it: `text` wraps, `code` keeps its columns. */
export type VariablePreview =
  | { text: string; style: "code" | "text"; truncated: boolean }
  /** `busy`: a cell runs, the value is not read meanwhile. */
  | { error: string };

export type ChatState = {
  entries: ChatEntry[];
  /** A turn runs: one the panel sent, or one the agent started. */
  busy: boolean;
  /** A saved conversation is coming back; the panel gets it once it is whole. */
  loading?: boolean;
  queue: QueuedMessage[];
  /** Stopped: the waiting messages go once the queue plays again. */
  paused: boolean;
  commands: ChatCommand[];
  /** yusAgent (ticket 48, PR D) : la dernière requête au modèle de la conversation, `null` avant la première. */
  lastRequest: RequestUsage | null;
  goal: Goal | null;
};

/** What changed since the last post: entries without their items, then the items by entry id and index. */
export type ChatPatch = {
  heads: EntryHead[];
  items: [entry: number, at: number, item: TurnItem][];
  busy: boolean;
  queue: QueuedMessage[];
  paused: boolean;
  commands?: ChatCommand[];
  lastRequest?: RequestUsage | null;
  goal?: Goal | null;
};

/** yusAgent (YA-10, ticket 24, PR I) : les fonctions dont le pont sert les méthodes (`src/ya/methods.ts`). */
export type Features = {
  history: boolean;
  steer: boolean;
  rewind: boolean;
  /** Ticket 43 (PR 3b) : revenir à un message, fichiers et/ou conversation. */
  restore: boolean;
  kernel: boolean;
  providers: boolean;
  settings: boolean;
  /** Liens `@fichier` et images dans le prompt (blocs texte seulement, §5.4). */
  attachments: boolean;
};

export type HostMessage =
  /** Answer to `ready`; `splash` is true once per window. */
  | {
      type: "init";
      splash: boolean;
      /** yusAgent : ce que le panneau montre. */
      features: Features;
      agent: AgentState;
      providers: Provider[] | null;
      login: LoginState | null;
      session: SessionState | null;
      settings: SettingsState;
      chat: ChatState;
      history: HistoryState;
      kernel: KernelState;
    }
  /** Another conversation is in the panel: all of it, and its message box. */
  | {
      type: "conversation";
      agent: AgentState;
      session: SessionState | null;
      chat: ChatState;
      kernel: KernelState;
      draft: Draft;
    }
  | { type: "chat"; chat: ChatState }
  /** yusAgent (tests e2e) : la webview renvoie ce qu'elle affiche. */
  | { type: "probe" }
  | { type: "kernel"; kernel: KernelState }
  /** A command's last lines; `null` when the agent could not give them. */
  | { type: "kernelTail"; id: string; tail: string | null }
  | { type: "kernelPreview"; name: string; preview: VariablePreview }
  | { type: "history"; history: HistoryState }
  | { type: "chatPatch"; patch: ChatPatch }
  /** yusAgent (PR 3) : les demandes d'accord ouvertes de la conversation montrée, dans l'ordre. */
  | { type: "yaPermissions"; asks: PermissionAsk[] }
  /**
   * yusAgent (PR 3, tests e2e) : une action comme celle d'un utilisateur, puis `probeResult` :
   * texte tapé dans la zone de message, focus donné à la boîte ou retiré, touches, clic sur un
   * bouton de la boîte (par son nom).
   */
  | { type: "probeInput"; input: ProbeInput }
  /**
   * A sent prompt, back in the message box to be changed and sent again in
   * place of turn `id`'s; or waiting message `id`, to be changed in its place.
   */
  | { type: "chatEdit"; id: number; text: string; images: Attachment[]; queued: boolean }
  /**
   * yusAgent (ticket 43, PR 3b, Q-3b-3) : après une restauration de la conversation, le texte du
   * message retiré revient dans la boîte, sans mode d'édition (le tour n'existe plus).
   */
  | { type: "chatDraft"; text: string; images: Attachment[] }
  | { type: "agent"; agent: AgentState }
  /** `null` while the agent is not running. */
  | { type: "session"; session: SessionState | null }
  /** `providers` is `null` until the agent has listed them. */
  | { type: "providers"; providers: Provider[] | null; login: LoginState | null }
  /** How a saved key, a disconnect or a local server's change went; `error` is shown on the row. */
  | { type: "providerResult"; action: "apiKey" | "logout" | "local"; providerId: string; error?: string }
  /** The local servers at their usual addresses; `null` when the agent could not look. */
  | { type: "localScan"; servers: LocalServer[] | null }
  /** What the server at `baseUrl`, as typed, serves with `apiKey`. */
  | { type: "localProbe"; baseUrl: string; apiKey: string; probe: LocalProbe }
  | { type: "settings"; settings: SettingsState }
  /** yusAgent (ticket 48, §22.9) : les changements de l'utilisateur aux favoris par défaut (`yusagent.favoriteModels`). */
  | { type: "yaFavorites"; changes: FavoriteChanges }
  /**
   * How a settings write went; `error` is shown under the setting. MCP and
   * skills actions answer under `mcp:<id>`, `skill:<path>`, `skills/create`
   * and `skills/folder`.
   */
  | { type: "settingResult"; key: string; error?: string }
  /** The folder's files for the `@` menu, relative and `/`-separated; `open` are those in an editor. */
  | { type: "files"; files: string[]; open: string[] }
  /** The images among the files of a `readImages`, base64; one that could not be read is a sentence in `errors`. */
  | { type: "droppedImages"; images: { name: string; mimeType: string; data: string }[]; errors: string[] };

/** yusAgent (tests e2e) : ce que la webview affiche, texte visible et sélecteurs. */
export type Probe = {
  text: string;
  selects: { label: string | null; value: string; disabled: boolean; options: string[] }[];
  /** Le nom de la zone de saisie (`aria-label`), son texte d'invite (PR 3, défaut 1). */
  input: string | null;
  /** PR 3 : l'élément qui a le focus (`box` : la boîte de permission, `composer` : la zone de message). */
  focused: "box" | "composer" | "other";
  /** PR 3 : les boutons de la boîte de permission, avec leur état. */
  boxButtons: { name: string; disabled: boolean }[];
  /**
   * Ticket 43 (PR 4) : le panneau du kernel. `visible` : une partie de l'élément est à l'écran, hors
   * des zones repliées ou rognées (`overflow`) de ses parents. `previews` : l'aperçu de chaque variable
   * ouverte ou repliée, sa hauteur, s'il défile, sa dernière ligne et si elle se voit une fois
   * l'aperçu défilé jusqu'en bas.
   */
  kernel: {
    titles: { text: string; visible: boolean }[];
    stacks: { height: number }[];
    previews: { name: string; open: boolean; text: string; visible: boolean; height: number; scrolls: boolean; last: string; lastVisible: boolean }[];
    /**
     * Contrôle de Yusuf (défaut 6) : la fin de la conversation sous le panneau. `scrolls` : la
     * conversation défile ; `atEnd` : elle est au bout ; `lastBottom` : le bas de son dernier élément ;
     * `fadeTop` : le haut du fondu du panneau (`.dock::before`, au-dessus des pastilles), `null`
     * panneau masqué. Coordonnées de la webview, en px.
     */
    end: { scrolls: boolean; atEnd: boolean; lastBottom: number; fadeTop: number | null } | null;
  };
  /** PR 3 : l'issue du dernier `userClick`. */
  clicked?: "clicked" | "inert" | "covered" | "missing";
  /**
   * Contrôle de Yusuf : les blocs `inert` affichés (taille non nulle). Ce qu'ils contiennent se voit
   * mais ignore les clics ; il en faut 0.
   */
  visibleInert: number;
  /**
   * Ticket 28 : les boutons qui ouvrent un repli (`aria-expanded`) : texte, ouvert ou non, dans un
   * bloc inerte ou non, affiché (taille non nulle) ou non.
   */
  toggles: { text: string; expanded: boolean; inert: boolean; visible: boolean }[];
  /**
   * Ticket 31 : les interrupteurs (`role="switch"`) : nom, taille affichée, état annoncé, couleur de
   * fond calculée et position de leur bouton (`.switch-knob`), pour vérifier qu'ils se voient et que
   * leur état se lit.
   */
  switches: { label: string | null; width: number; height: number; checked: boolean; background: string; knobLeft: number | null }[];
  /** Ticket 40 (X5) : les indicateurs d'attente (`.spinner`), avec leur taille affichée. */
  spinners: { width: number; height: number }[];
  /**
   * Ticket 31 : la boîte de permission ouverte, lue avec les fonctions de `src/ya/permission-keys.ts`
   * à l'instant de la sonde : touches et boutons prêts ou non, et quand (horloge de la webview) ;
   * chaque touche reçue (prête ou non, issue) ; le dernier clic de la sonde sur un de ses boutons,
   * avec son état à cet instant. `null` sans boîte.
   */
  box: {
    keysReady: boolean;
    buttonsReady: boolean;
    keysReadyAt: number;
    buttonsReadyAt: number;
    keys: { key: string; armed: boolean; result: string }[];
    click?: { name: string; disabled: boolean };
  } | null;
  /**
   * Ticket 48 : ce qui se voit de la page. `viewport` : la taille de la webview ; `theme` : les classes
   * que VS Code pose sur `body` (`vscode-dark`, `vscode-light`…) ; `fonts` : les polices déclarées
   * (`document.fonts`), avec leur état de chargement ; `looks` : les éléments demandés par
   * `ProbeInput.look`, dans l'ordre des demandes.
   */
  viewport: { width: number; height: number };
  theme: string;
  fonts: { family: string; weight: string; status: string }[];
  looks?: Look[];
  /** Ticket 48 (finitions §23.1, §23.2) : le nom de l'élément qui a le focus (`aria-label`, sinon son texte). */
  active: string | null;
  /**
   * Ticket 48 (finitions §23.4) : la dernière copie vue par la page depuis le dernier `select` : ce que
   * la page a mis dans le presse-papiers (types et texte brut) et si elle a empêché la copie du
   * navigateur, lus après ses gestionnaires. `null` : aucune copie.
   */
  copied: { prevented: boolean; types: string[]; text: string } | null;
  /** Ticket 48 (finitions §23.4) : le dernier `copy` a été joué. */
  executed?: boolean;
  /** Ticket 48 (finitions) : les règles des feuilles demandées par `ProbeInput.rules`. */
  rules?: string[];
};

/**
 * yusAgent (ticket 48, tests e2e) : les éléments d'une demande `ProbeLook`, tels qu'ils se voient :
 * texte, boîte (coordonnées de la webview, px), une partie à l'écran ou non (parents rognés compris),
 * boîtes de leurs enfants affichés (taille non nulle), styles calculés demandés, et couleurs des
 * variables demandées, résolues en `rgb(…)` par le navigateur.
 */
export type Look = {
  selector: string;
  items: {
    text: string;
    /** Le texte du DOM (`textContent`), espaces regroupés : ce qui se copie et se lit sans la mise en page. */
    content: string;
    /** Le texte déborde de la boîte en largeur (`scrollWidth > clientWidth`) : il est coupé. */
    clipped: boolean;
    /** Ticket 48 (C3, retour 1 du contrôle) : le défilement vertical de l'élément (haut, hauteur du contenu, hauteur visible). */
    scroll: { top: number; height: number; client: number };
    rect: LookRect;
    visible: boolean;
    children: (LookRect & { text: string })[];
    style: Record<string, string>;
    colors: Record<string, string>;
    /** Ticket 48 (PR D) : les attributs demandés (`title` d'une infobulle) ; `null` s'il manque. */
    attrs: Record<string, string | null>;
  }[];
};

export type LookRect = { left: number; top: number; right: number; bottom: number; width: number; height: number };

/** yusAgent (ticket 48, tests e2e) : des éléments à mesurer (`text` : seulement ceux dont le texte le contient). */
export type ProbeLook = {
  selector: string;
  text?: string;
  style?: string[];
  colors?: string[];
  /** Ticket 48 (PR B, contrôle de Yusuf) : les styles lus sur ce pseudo-élément (`::before`, `::after`) de l'élément. */
  pseudo?: "::before" | "::after";
  /** Ticket 48 (PR D) : les attributs lus sur l'élément (`title`). */
  attrs?: string[];
};

/** yusAgent (PR 3, tests e2e) : voir `probeInput`. */
export type ProbeInput = {
  type?: string;
  focus?: "box" | "none";
  keys?: string[];
  click?: string;
  /**
   * Ticket 31 : ces actions (touches, clic sur un bouton de la boîte) jouées à la prochaine ouverture
   * d'une boîte de permission, dans le même appel que son ouverture : rien ne passe entre les deux.
   */
  atBoxOpen?: { keys?: string[]; click?: string };
  /**
   * Contrôle de Yusuf : un clic comme celui d'un utilisateur sur le dernier bouton dont le texte est
   * ce texte (sinon le contient ; ticket 28 : un bouton d'icône, sans texte, par son `aria-label` exact). Bouton amené à l'écran, élément réellement sous le pointeur
   * (`elementFromPoint`) ; rien si cet élément est inerte, ou si ce n'est pas le bouton (recouvert,
   * masqué) ; sinon pointeur et souris enfoncés, relâchés, puis `click` sur cet élément.
   */
  userClick?: string;
  /** Ticket 48 (PR C2) : `userClick` limité aux boutons sous ce sélecteur (deux « Undo » à l'écran). */
  within?: string;
  /**
   * Ticket 43 (PR 4) : le même clic d'utilisateur sur le panneau du kernel : la pastille d'une liste,
   * ou la ligne d'une variable par son nom.
   */
  kernelClick?: { pill: "commands" | "variables" } | { variable: string };
  /** Contrôle de Yusuf (défaut 6) : la conversation défilée jusqu'au bout, comme à la molette. */
  toEnd?: boolean;
  /** Ticket 48 : la conversation défilée tout en haut, comme à la molette. */
  toTop?: boolean;
  /** Ticket 48 : ces polices demandées au navigateur (`document.fonts.load`), comme un texte qui les utilise. */
  loadFonts?: string[];
  /** Ticket 48 : les éléments à mesurer (`Probe.looks`). */
  look?: ProbeLook[];
  /**
   * Ticket 48 (PR B, contrôle de Yusuf) : la page ramenée à cette largeur (px, `max-width` du `body`),
   * comme un panneau étroit ; `null` la rend au panneau.
   */
  width?: number | null;
  /** Ticket 48 (finitions §23.1) : le focus sur le dernier élément de ce sélecteur, comme à la touche Tab. */
  focusOn?: string;
  /**
   * Ticket 48 (finitions §23.4) : une sélection, comme à la souris, du début du premier élément de
   * `from` à la fin du dernier de `to` (sinon de `from`). Le focus quitte d'abord la zone de message.
   */
  select?: { from: string; to?: string };
  /**
   * Ticket 48 (finitions §23.4) : une copie de la sélection, par l'événement `copy` de la page et son
   * propre presse-papiers (`DataTransfer`) ; ce que la page y écrit dans `Probe.copied`. Sans
   * gestionnaire, `copied.text` est le texte de la sélection (ce que copierait le navigateur).
   */
  copy?: boolean;
  /**
   * Ticket 48 (finitions) : les règles des feuilles de la page dont le texte contient chacun de ces
   * morceaux (`cssText`, précédé de la condition d'un `@media`), dans `Probe.rules`.
   */
  rules?: string[];
};

export type WebviewMessage =
  | { type: "ready" }
  /** yusAgent (ticket 48, §22.9) : une étoile du sélecteur, sur le modèle `fournisseur/id`. */
  | { type: "yaFavorite"; key: string; on: boolean }
  /** yusAgent : réponse de la webview à `probe` (tests e2e). */
  | { type: "probeResult"; probe: Probe }
  /** yusAgent (PR 3) : la réponse de la boîte à la demande d'accord de `toolCallId`. */
  | { type: "permission"; toolCallId: string; optionId: string }
  /** yusAgent (PR 3, étape 4) : l'avant et l'après d'un fichier modifié par une cellule, dans `vscode.diff`. */
  | { type: "yaOpenDiff"; toolId: string; path: string; preview?: boolean }
  /** The screen now on display, for the log. */
  | { type: "screen"; screen: Screen }
  /** The panel crashed: what threw, and where. */
  | { type: "crashed"; error: string }
  | { type: "restartAgent" }
  | { type: "setApiKey"; providerId: string; apiKey: string }
  | { type: "logout"; providerId: string }
  | { type: "login"; providerId: string }
  /** Look for the local servers at their usual addresses. */
  | { type: "scanLocal" }
  | { type: "probeLocal"; baseUrl: string; apiKey: string }
  /** `rowId` names the row that answers: the server's id, or the new server's row. */
  | { type: "saveLocal"; rowId: string; server: LocalSave }
  | { type: "removeLocal"; providerId: string }
  | { type: "loginAnswer"; promptId: number; answer: LoginAnswer }
  | { type: "loginCancel" }
  /** Leave a failed sign-in's screen. */
  | { type: "loginClose" }
  /** Open the running sign-in's page in the browser. */
  | { type: "loginOpen" }
  | ({ type: "setConfig" } & ConfigChange)
  /** `null` removes the key: its default applies again. */
  | { type: "setSetting"; key: string; value: unknown }
  | { type: "mcpSignIn"; id: string; label: string }
  /** Add a Marketplace service connected by a pasted token. */
  | { type: "mcpSetToken"; id: string; token: string }
  | { type: "mcpSignOut"; id: string }
  | { type: "setSkill"; path: string; enabled: boolean }
  /** The new skill's file opens once it is written. */
  | { type: "createSkill"; name: string; description: string }
  | { type: "skillFolder"; path: string; add: boolean }
  /** Open a skill's file in the editor. */
  | { type: "openFile"; path: string }
  | { type: "copy"; text: string }
  /** A tool's code (its input) or its whole output, in an editor tab. */
  | { type: "openCell"; id: string; part: "input" | "output" }
  /**
   * Sent now, or queued while a turn runs; its `@` mentions go as links.
   * `edit` replaces that turn's prompt: the conversation goes back to before
   * it; or that waiting message, in its place. `now`: into the running turn,
   * which reads it before its next step.
   */
  | { type: "send"; text: string; images: Attachment[]; edit?: number; now?: boolean }
  /** A sent prompt or a waiting message, to change: it comes back as `chatEdit`. */
  | { type: "edit"; id: number }
  /** The waiting message being changed goes back unchanged. */
  | { type: "release"; id: number }
  /** yusAgent (ticket 43, PR 3b) : « revenir à ce message » : l'aperçu du pont, ouvert sous le message du tour `id`. */
  | { type: "restorePreview"; id: number }
  /** yusAgent (ticket 43, PR 3b) : le fichier `path` (relatif au dossier) avant le message, contre son état actuel. */
  | { type: "restoreDiff"; id: number; path: string }
  /** yusAgent (ticket 48, PR C2) : l'Undo d'une rangée de fichier, depuis l'instantané d'avant le message. */
  | { type: "yaUndoFile"; id: number; path: string }
  /** yusAgent (ticket 43, PR 3b) : la restauration choisie dans le panneau. */
  | { type: "restore"; id: number; files: boolean; conversation: boolean }
  /** yusAgent (ticket 43, PR 3b) : le panneau se ferme sans rien restaurer. */
  | { type: "restoreCancel"; id: number }
  /** The folder's files, for the `@` menu. */
  | { type: "listFiles" }
  /** Files dropped from VS Code (the explorer, a tab), by URI: the panel can't read them, `droppedImages` brings the images. */
  | { type: "readImages"; uris: string[] }
  /** Stop the running turn; the waiting messages wait, the queue paused. */
  | { type: "cancel" }
  /** The goal's pause (the running turn stops), play, and end (the running turn stops, the goal goes). */
  | { type: "goal"; action: "pause" | "resume" | "end" }
  | { type: "unqueue"; id: number }
  /** A waiting message to place `to` in the queue. */
  | { type: "moveQueued"; id: number; to: number }
  /** A waiting message, now: into the running turn, or sent if none runs. */
  | { type: "sendNow"; id: number }
  /** The paused queue plays again. */
  | { type: "resumeQueue" }
  /** A new conversation, its own agent; `draft` stays with the one the panel leaves. */
  | { type: "newChat"; draft: Draft }
  /** The saved conversations of the panel's folder. */
  | { type: "listChats" }
  /** A saved conversation in the panel: as it is when open, else its agent starts on it. */
  | { type: "openChat"; id: string; draft: Draft }
  | { type: "deleteChat"; id: string }
  /** A link in a message: web pages open in the browser. */
  | { type: "openLink"; url: string }
  /** A background command's last lines, as `kernelTail`. */
  | { type: "kernelTail"; id: string }
  | { type: "kernelKill"; id: string }
  /** A finished command leaves the list. */
  | { type: "kernelDismiss"; id: string }
  /** A variable's value, as `kernelPreview`. */
  | { type: "kernelPreview"; name: string };

export type Screen = "splash" | "status" | "providers" | "login" | "settings";

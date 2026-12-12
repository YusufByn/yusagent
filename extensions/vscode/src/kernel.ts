import type * as vscode from "vscode";
import { errorText, type Agent } from "./agent";
import type { KernelCommand, KernelState, KernelVariable, VariablePreview } from "./protocol";
import type { Session } from "./session";

// The agent's `_yus/kernel/*`: Unharnessed's methods (crates/uh-daemon/src/acp/kernel.rs) under the
// yusAgent prefix (ticket 32), served by the bridge since ticket 43, PR 4 (`ya_turns/kernel.rs`).
const CHANGED = "_yus/kernel/changed";
const TAIL = "_yus/kernel/tail";
const KILL = "_yus/kernel/kill";
const PREVIEW = "_yus/kernel/preview";
// yusAgent (YA-18, ticket 43, PR 4, answer 3): whether the yusAgent view is visible. The agent probes
// the ports and sends its heartbeat only while it is (docs/tickets/43-retour-arriere.md, §Q.12).
const WATCH = "_yus/kernel/watch";
/** A command's lines the panel shows. */
const TAIL_LINES = 7;

/**
 * The agent's kernel, as the panel shows it over the message box: the
 * commands it left running in the background, and the variables its cells
 * made. The agent sends each list again when it changes; a finished command
 * stays until the panel lets it go. Both empty with each agent process.
 */
export class Kernel {
  private commands: KernelCommand[] = [];
  private variables: KernelVariable[] = [];
  /** Finished commands the panel let go. */
  private readonly dismissed = new Set<string>();
  private readonly listeners = new Set<() => void>();
  /** yusAgent (ticket 43, PR 4): whether the view showing this conversation is visible. */
  private visible = false;
  /** yusAgent (ticket 43, PR 4): what the agent was last told, for which session. */
  private watched: { sessionId: string; open: boolean } | undefined;

  constructor(
    private readonly agent: Agent,
    private readonly session: Session,
    private readonly log: vscode.LogOutputChannel,
  ) {
    agent.onNotification(CHANGED, (params) => this.onChanged(params));
    agent.onChange(() => {
      this.commands = [];
      this.variables = [];
      this.dismissed.clear();
      this.watched = undefined; // yusAgent (ticket 43, PR 4): a new agent process was told nothing
      this.changed();
    });
    session.onChange(() => this.watch()); // yusAgent (ticket 43, PR 4)
  }

  /** yusAgent (ticket 43, PR 4): the view showing this conversation became visible, or not. */
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.watch();
  }

  get current(): KernelState {
    return { commands: this.commands.filter((command) => !this.dismissed.has(command.id)), variables: this.variables };
  }

  onChange(listener: () => void): { dispose(): void } {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  /** A command the agent left running in the background has not ended. */
  get running(): boolean {
    return this.commands.some((command) => command.status === "running");
  }

  async tail(id: string): Promise<string | null> {
    const sessionId = this.session.sessionId;
    if (!sessionId) return null;
    try {
      const { tail } = await this.agent.request<{ tail: string }>(TAIL, { sessionId, id, lines: TAIL_LINES });
      return tail;
    } catch (error) {
      this.log.warn(`kernel: no tail for ${id}: ${errorText(error)}`);
      return null;
    }
  }

  async kill(id: string): Promise<void> {
    const sessionId = this.session.sessionId;
    if (!sessionId) return;
    try {
      const { killed } = await this.agent.request<{ killed: boolean }>(KILL, { sessionId, id });
      this.log.info(`kernel: ${id} ${killed ? "stopped" : "had already ended"}`);
    } catch (error) {
      this.log.warn(`kernel: ${id} not stopped: ${errorText(error)}`);
    }
  }

  dismiss(id: string): void {
    if (!this.commands.some((command) => command.id === id && command.status === "finished")) return;
    this.dismissed.add(id);
    this.changed();
  }

  async preview(name: string): Promise<VariablePreview> {
    const sessionId = this.session.sessionId;
    if (!sessionId) return { error: "The agent is not running" };
    // Contrôle de Yusuf (défaut 1) : l'envoi, daté par le journal, pour dater un clic.
    this.log.info(`kernel: preview of ${name} asked`);
    try {
      const { preview, style, truncated } = await this.agent.request<{
        preview: string;
        style: "code" | "text";
        truncated: boolean;
      }>(PREVIEW, { sessionId, name });
      this.log.info(`kernel: preview of ${name} (${style}, ${preview.length} chars${truncated ? ", cut" : ""})`);
      return { text: preview, style, truncated };
    } catch (error) {
      this.log.info(`kernel: no preview of ${name}: ${errorText(error)}`);
      return { error: errorText(error) };
    }
  }

  private onChanged(params: unknown): void {
    const { sessionId, commands, variables } = params as {
      sessionId: string;
      commands?: KernelCommand[];
      variables?: KernelVariable[];
    };
    if (sessionId !== this.session.updatesFrom) return;
    if (commands) {
      this.describe(commands);
      this.commands = commands;
      // A command the agent no longer lists cannot come back.
      for (const id of this.dismissed) if (!commands.some((command) => command.id === id)) this.dismissed.delete(id);
    }
    if (variables) {
      const names = variables.map((variable) => variable.name);
      const shown = names.length > 8 ? [...names.slice(0, 8), "…"] : names;
      this.log.info(`kernel: ${names.length} variables${names.length ? `: ${shown.join(", ")}` : ""}`);
      this.variables = variables;
    }
    this.changed();
  }

  /** For the log: what started, what it listens on, how it ended. */
  private describe(commands: KernelCommand[]): void {
    for (const command of commands) {
      const before = this.commands.find((known) => known.id === command.id);
      // yusAgent (ticket 43, PR 4, answer 7): the id and the state, never the command's text (it may
      // carry a secret written in clear).
      if (!before) this.log.info(`kernel: command ${command.id} ${command.status}`);
      if (command.ports.join() !== (before?.ports.join() ?? "") && command.ports.length) {
        this.log.info(`kernel: command ${command.id} listens on ${command.ports.map((port) => `:${port}`).join(" ")}`);
      }
      if (before?.status === "running" && command.status === "finished") {
        const how = command.killed ? "stopped" : `exit ${command.exitCode}`;
        this.log.info(`kernel: command ${command.id} ended (${how})`);
      }
    }
  }

  /**
   * yusAgent (ticket 43, PR 4): tells the agent whether the view is visible, once per change and per
   * session; a session it was never told about is taken as hidden.
   */
  private watch(): void {
    const sessionId = this.session.sessionId;
    if (!sessionId || this.agent.current.kind !== "ready") return;
    const told = this.watched?.sessionId === sessionId ? this.watched.open : false;
    if (told === this.visible) return;
    this.watched = { sessionId, open: this.visible };
    this.agent.notify(WATCH, { sessionId, open: this.visible });
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}

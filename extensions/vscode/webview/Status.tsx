import { useFeatures } from "./ya-features"; // yusAgent
import { PermissionBox } from "./ya-permission"; // yusAgent (PR 3)
import { YaBusyContext } from "./ya-cells"; // yusAgent (PR 3, étape 4)
import { HeadOrb, StateBlock, useScreenState, useView, ViewContext, ViewSwitch } from "./ya-state"; // yusAgent (ticket 48, PR B, PR C)
import { useEffect, useState } from "react";
import type { AgentState, ChatState, HistoryState, KernelState, Provider, SessionState } from "../src/protocol";
import { Transcript } from "./Chat";
import { Composer, type Draft, type ImageSettings } from "./Composer";
import { HistoryMenu } from "./History";
import { IconCross, IconHistory, IconNewChat, IconPlug, IconRestart, IconSliders } from "./icons";
import { post } from "./vscode";
import { Wordmark } from "./Wordmark";

type Failed = Extract<AgentState, { kind: "failed" }>;

/** Said only while the agent is not there to talk to: a running agent goes without saying. */
const LABELS: Record<Exclude<AgentState["kind"], "ready">, string> = {
  starting: "Starting agent",
  failed: "Agent stopped",
};

const restart = () => post({ type: "restartAgent" });

/** Home: the conversation, the agent's state while it is not ready, and the message box. */
export function Status({
  agent,
  session,
  providers,
  unconnected,
  chat,
  kernel,
  images,
  draft,
  onDraft,
  editing,
  onEditEnd,
  onProviders,
  onSettings,
  history,
}: {
  agent: AgentState;
  session: SessionState | null;
  providers: Provider[];
  /** No provider is connected. */
  unconnected: boolean;
  chat: ChatState;
  kernel: KernelState;
  images: ImageSettings;
  draft: Draft;
  onDraft: (update: (draft: Draft) => Draft) => void;
  /** The turn whose prompt is being changed in the message box. */
  editing: number | null;
  onEditEnd: () => void;
  onProviders: () => void;
  onSettings: () => void;
  history: HistoryState;
}) {
  const [browsing, setBrowsing] = useState(false);
  // yusAgent (ticket 48, PR B) : vue Simple / Details (webview seulement) et état de l'écran.
  const [view, setView] = useView();
  const state = useScreenState(chat);
  // yusAgent : entrées masquées tant que le pont ne sert pas leurs méthodes. D4 : étiquette du compositeur (ticket 30).
  const features = useFeatures();
  // The agent lists the conversations: the menu closes when it stops.
  useEffect(() => {
    if (agent.kind !== "ready") setBrowsing(false);
  }, [agent.kind]);
  // A saved conversation coming back: the agent restarts on it, then replays it.
  const kind = agent.kind === "failed" ? "failed" : chat.loading || agent.kind === "starting" ? "starting" : null;
  // yusAgent (ticket 28, D3) : la session refusée, la raison du pont dessous.
  const label =
    kind === "starting" && chat.loading
      ? "Opening the conversation"
      : agent.kind === "failed" && agent.session
        ? "Conversation not opened"
        : kind && LABELS[kind];
  return (
    <div className={`screen is-${view}`} data-tone={state?.tone ?? "none"}>
      {/* yusAgent (ticket 48, PR B) : la lueur en haut à droite, teintée par l'état. */}
      {state && <div className="ya-glow" aria-hidden="true" />}
      <header className="topbar">
        <HeadOrb live={state?.running ?? false} />
        <Wordmark />
        <span className="topbar-spacer" />
        <ViewSwitch view={view} onView={setView} />
        <div className="topbar-actions">
          {/* yusAgent (ticket 48, Q2) : l'historique d'abord, puis Providers, Settings, New conversation. */}
          <button
            className={browsing ? "icon-button is-open" : "icon-button"}
            type="button"
            aria-label="History"
            hidden={!features.history}
            aria-haspopup="menu"
            aria-expanded={browsing}
            data-tip={browsing ? undefined : "History"}
            data-tip-side="below"
            data-menu-trigger="history"
            disabled={agent.kind !== "ready"}
            onClick={() => setBrowsing(!browsing)}
          >
            <IconHistory />
            {history.unread && <span className="icon-dot" />}
          </button>
          <button
            className="icon-button"
            type="button"
            aria-label="Providers"
            hidden={!features.providers}
            data-tip="Providers"
            data-tip-side="below"
            disabled={agent.kind !== "ready"}
            onClick={onProviders}
          >
            <IconPlug />
          </button>
          <button
            className="icon-button"
            type="button"
            aria-label="Settings"
            hidden={!features.settings}
            data-tip="Settings"
            data-tip-side="below"
            disabled={agent.kind !== "ready"}
            onClick={onSettings}
          >
            <IconSliders />
          </button>
          <button
            className="icon-button"
            type="button"
            aria-label="New conversation"
            data-tip="New conversation"
            data-tip-side="below"
            data-tip-align="end"
            disabled={agent.kind === "starting"}
            onClick={() => post({ type: "newChat", draft })}
          >
            <IconNewChat />
          </button>
        </div>
        {browsing && <HistoryMenu history={history} draft={draft} onClose={() => setBrowsing(false)} />}
      </header>
      {state && <StateBlock state={state} />}
      {/* yusAgent (PR 3, étape 4) : « Revert » grisé pendant un tour. */}
      <ViewContext.Provider value={view}>
      <YaBusyContext.Provider value={chat.busy}>
      <Transcript chat={chat} editing={editing}>
        {kind && (
          <div className={`agent-line is-${kind}`}>
            {kind === "failed" ? <IconCross className="agent-mark" /> : <span className="agent-mark" />}
            <span>{label}</span>
          </div>
        )}
        {agent.kind === "failed" && <Failure agent={agent} />}
      </Transcript>
      </YaBusyContext.Provider>
      </ViewContext.Provider>
      {/* yusAgent (PR 3, C2) : la boîte de permission, au-dessus de la saisie. */}
      {agent.kind === "ready" && <PermissionBox chat={chat} />}
      {agent.kind === "ready" && (
        <Composer
          session={session}
          providers={providers}
          unconnected={unconnected}
          chat={chat}
          kernel={kernel}
          images={images}
          draft={draft}
          onDraft={onDraft}
          editing={editing}
          onEditEnd={onEditEnd}
          onProviders={onProviders}
        />
      )}
    </div>
  );
}

function Failure({ agent }: { agent: Failed }) {
  return (
    <>
      <p className="error">{agent.error}</p>
      {agent.stderr.length > 0 && <pre className="log">{agent.stderr.join("\n")}</pre>}
      <button className="button" type="button" onClick={restart}>
        <IconRestart />
        Restart
      </button>
    </>
  );
}

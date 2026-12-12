import type { HostMessage, WebviewMessage } from "../src/protocol";

declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};

const api = acquireVsCodeApi();

/**
 * What the panel keeps when VS Code hides and rebuilds it: the text being written ; yusAgent (ticket
 * 48, PR B) : la vue Simple ou Details, gardée ici seulement (jamais envoyée à l'hôte ni à l'agent).
 */
type Saved = { draft?: string; view?: View };

/** yusAgent (ticket 48) : la vue de l'écran. */
export type View = "simple" | "details";

function saved(): Saved {
  return (api.getState() as Saved | undefined) ?? {};
}

export function savedDraft(): string {
  const { draft } = saved();
  return typeof draft === "string" ? draft : "";
}

export function saveDraft(text: string): void {
  api.setState({ ...saved(), draft: text } satisfies Saved);
}

export function savedView(): View {
  return saved().view === "details" ? "details" : "simple";
}

export function saveView(view: View): void {
  api.setState({ ...saved(), view } satisfies Saved);
}

export function post(message: WebviewMessage): void {
  api.postMessage(message);
}

export function onHostMessage(handler: (message: HostMessage) => void): () => void {
  const listener = (event: MessageEvent<HostMessage>) => handler(event.data);
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}

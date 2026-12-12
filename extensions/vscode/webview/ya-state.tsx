// yusAgent (YA-10, ticket 48, PR B) : l'écran de la passe de design (`docs/design/design-mixed/`).
// - L'orbe de l'en-tête (deux sphères qui bougent pendant le travail) et la bascule Simple / Details :
//   la vue reste dans la webview (`saveView`), jamais envoyée à l'hôte, au prompt, aux tools ni à
//   `yaRequest`.
// - Le bloc d'état (surtitre, titre, détail) et son trait de 2 px, pour le dernier tour
//   (`src/ya/turn-state.ts`) ; la lueur en haut à droite, teintée par l'état (`data-tone` de `.screen`).
import { createContext, useEffect, useState } from "react";

import type { ChatState } from "../src/protocol";
import { turnState, type Tone, type Turn } from "../src/ya/turn-state";
import { saveView, savedView, type View } from "./vscode";

/** Quand la webview a vu partir chaque tour (`Date.now()`) : le minuteur du bloc en part. */
const startedAt = new Map<number, number>();

export function lastTurn(chat: ChatState): Turn | undefined {
  for (let at = chat.entries.length - 1; at >= 0; at--) {
    const entry = chat.entries[at];
    if (entry.kind === "turn") return entry;
  }
  return undefined;
}

/** L'état de l'écran pour le dernier tour, et l'heure, relue chaque seconde tant qu'il travaille. */
export function useScreenState(chat: ChatState) {
  const turn = lastTurn(chat);
  if (turn && !startedAt.has(turn.id)) startedAt.set(turn.id, Date.now());
  const [now, setNow] = useState(Date.now());
  const running = turn?.state === "running";
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return turnState(turn, turn ? startedAt.get(turn.id)! : 0, Math.max(now, Date.now()));
}

/** Ticket 48 (PR C) : la vue de l'écran, pour le fil (`Chat.tsx`) : la ligne des étapes en Simple, l'ancien rendu en Details jusqu'à C3. */
export const ViewContext = createContext<View>("simple");

export function useView(): [View, (view: View) => void] {
  const [view, setView] = useState<View>(savedView);
  return [
    view,
    (next) => {
      saveView(next);
      setView(next);
    },
  ];
}

export function HeadOrb({ live }: { live: boolean }) {
  return <span className={live ? "ya-head-orb is-live" : "ya-head-orb"} aria-hidden="true" />;
}

export function ViewSwitch({ view, onView }: { view: View; onView: (view: View) => void }) {
  return (
    <div className="ya-view" role="group" aria-label="View">
      {(["simple", "details"] as const).map((each) => (
        <button key={each} type="button" aria-pressed={view === each} onClick={() => onView(each)}>
          {each === "simple" ? "Simple" : "Details"}
        </button>
      ))}
    </div>
  );
}

export function StateBlock({ state }: { state: NonNullable<ReturnType<typeof turnState>> }) {
  return (
    <>
      <div className={`ya-state is-${state.tone}`} role="status">
        <p className="ya-state-eyebrow">
          <span className={state.running ? "ya-shimmer" : undefined}>{state.eyebrow}</span>
        </p>
        <p className="ya-state-title">{state.title}</p>
        <p className="ya-state-detail">{state.detail}</p>
      </div>
      <div className={state.running ? "ya-state-bar is-running" : "ya-state-bar"} aria-hidden="true">
        <i />
      </div>
    </>
  );
}

export type { Tone };

// yusAgent (YA-10, ticket 48, PR logo) : le logo animé dans le fil (48-design.md §18). La réponse de l'agent,
// façon messagerie (« bulle 2b », docs/design/logo/bulle.html, §18.5) : le logo dans sa colonne, le nom, la
// bulle ; le logo suit l'état du tour. Dans une conversation vide, il salue puis attend au centre du chat.
import { useEffect, useState, type ReactNode } from "react";
import type { ChatEntry } from "../src/protocol";
import { Wordmark } from "./Wordmark";
import { Logo, LOGO_ONCE_MS, type LogoState } from "./ya-logo";

type Turn = Extract<ChatEntry, { kind: "turn" }>;

/** Un tour fini qui a commencé il y a moins que cela, à l'affichage de son logo, a été vu en direct. */
const FRESH_MS = 5000;

/**
 * L'état du logo d'un tour. En cours : réflexion si le dernier élément est une réflexion qui arrive, travail
 * sinon. Fini ou en échec sous les yeux de l'utilisateur : clin d'œil ou oups, une fois, puis immobile ; un
 * tour déjà fini à l'affichage (l'historique) reste immobile. Arrêté : yeux fermés.
 */
export function useTurnLogo(turn: Turn): LogoState {
  // Le tour a tourné sous nos yeux : seul ce cas joue le clin d'œil ou l'oups, une seule fois. Un tour
  // très court arrive déjà fini (l'hôte envoie début et fin ensemble) : il compte s'il a commencé il y a
  // moins de FRESH_MS (`started`, posé par l'hôte, absent d'un tour rejoué).
  const [live, setLive] = useState(() => turn.state === "running" || (turn.started !== undefined && Date.now() - turn.started < FRESH_MS));
  const [played, setPlayed] = useState(false);
  if (turn.state === "running" && (!live || played)) {
    setLive(true);
    setPlayed(false);
  }
  const once = turn.state === "done" ? "wink" : turn.state === "failed" ? "oops" : undefined;
  const playing = once !== undefined && live && !played;
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setPlayed(true), LOGO_ONCE_MS[once]);
    return () => clearTimeout(timer);
  }, [playing, once]);
  if (turn.state === "running") {
    const last = turn.items.at(-1);
    return last?.kind === "thought" && last.ms === undefined ? "think" : "work";
  }
  if (turn.state === "cancelled") return "stopped";
  return playing ? once : "still";
}

/** Une étoile du logo (`logo.svg`), pour le bord de la bulle. */
const STAR = "M0 -10 C1.2 -3 3 -1.2 10 0 C3 1.2 1.2 3 0 10 C-1.2 3 -3 1.2 -10 0 C-3 -1.2 -1.2 -3 0 -10Z";

/**
 * La réponse de l'agent, après ses étapes : le logo (32 px, complet, animé selon `state`) dans sa colonne,
 * aligné en haut ; à sa droite le nom (et pendant la réflexion, trois points), puis la bulle du texte final
 * (`texts`, dès qu'il arrive) et les rangées de fichier (`files`), alignées sur la bulle. Ticket 55 : `end`, la
 * ligne sous le nom d'un tour sans texte (`ReplyEnd`).
 */
export function AgentReply({ state, texts, renderItem, files, end }: { state: LogoState; texts: number[]; renderItem: (at: number) => ReactNode; files?: ReactNode; end?: ReactNode }) {
  return (
    <div className="ya-reply">
      <Logo size={32} state={state} />
      <div className="ya-reply-main">
        <div className="ya-reply-name">
          <Wordmark />
          {state === "think" && (
            <span className="ya-think-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          )}
        </div>
        {end}
        {texts.length > 0 && (
          <div className="ya-answer">
            <div className="ya-answer-text">{texts.map((at) => renderItem(at))}</div>
            {/* Deux étoiles et la lune verte sur le bord, comme autour du logo ; décoratives. */}
            <span className="ya-answer-deco" aria-hidden="true">
              <svg className="ya-answer-star is-big" viewBox="-10 -10 20 20">
                <path d={STAR} fill="#E8C27A" />
              </svg>
              <svg className="ya-answer-star is-small" viewBox="-10 -10 20 20">
                <path d={STAR} fill="#E8C27A" />
              </svg>
              <i className="ya-answer-moon" />
            </span>
          </div>
        )}
        {files}
      </div>
    </div>
  );
}

/**
 * Ticket 55 (réponses 4 et 5) : sous le nom d'un tour sans texte de réponse, « Stopped », l'erreur du tour, ou
 * « No reply. » en gris quand rien d'autre du tour ne se voit (`replyShape`, `src/ya/steps.ts`). Mêmes classes
 * qu'après le bloc (`Chat.tsx`).
 */
export function ReplyEnd({ end, error }: { end: "stopped" | "error" | "empty"; error?: string }) {
  if (end === "stopped") return <p className="turn-end">Stopped</p>;
  if (end === "error") return <p className="error turn-error">{error}</p>;
  return <p className="ya-reply-note">No reply.</p>;
}

/** La conversation vide : le logo complet, à 112 px de la maquette, qui salue puis attend. Pas de texte. */
export function EmptyChat() {
  const [state, setState] = useState<LogoState>("hello");
  useEffect(() => {
    const timer = setTimeout(() => setState("idle"), LOGO_ONCE_MS.hello);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="ya-empty">
      <Logo size={112} state={state} />
    </div>
  );
}

/**
 * La réponse finale d'un tour (ce qui suit sa dernière cellule, à partir de `answer`) : ses textes vont dans
 * le bloc de réponse (`.ya-answer`, le verre de la saisie) ; le reste (réflexion, annonces) reste à part.
 */
export function answerTexts(turn: Turn, answer: number): number[] {
  return turn.items.flatMap((entry, at) => (at >= answer && entry.kind === "text" && entry.text !== "" ? [at] : []));
}

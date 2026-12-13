// yusAgent (YA-10, ticket 48, PR logo) : le logo animé dans le fil (48-design.md §18). Il ouvre la réponse de
// l'agent et suit l'état du tour ; dans une conversation vide, il salue puis attend au centre du chat.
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
function useTurnLogo(turn: Turn): LogoState {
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

/** La ligne qui ouvre la réponse de l'agent : le logo (22 px, complet), le nom, et pendant la réflexion, trois points. */
export function AgentMark({ turn }: { turn: Turn }) {
  const state = useTurnLogo(turn);
  return (
    <div className="ya-agent">
      <Logo size={22} state={state} />
      <Wordmark />
      {state === "think" && (
        <span className="ya-think-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
    </div>
  );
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

/** Le bloc de réponse de l'agent, à gauche, sous les étapes et au-dessus des rangées de fichier. */
export function AnswerBlock({ children }: { children: ReactNode }) {
  return <div className="ya-answer">{children}</div>;
}

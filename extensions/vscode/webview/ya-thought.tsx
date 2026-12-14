// yusAgent (YA-10, ticket 48, réflexion visible, §21) : un bloc de réflexion, partagé par Details et par le repli
// de Simple. Une ligne repliée : « Thinking 0:03 » pendant, « Thought for 6 s » après, « Thought » au rejeu (pas de
// durée gardée, Q-R4) ; un clic l'ouvre s'il a du texte, brut, sans les marques (Q-R5). Pendant le tour, le texte
// reçu défile en gris sous la dernière étape (`ThoughtLive`).
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { TurnItem } from "../src/protocol";
import { shortTime } from "../src/ya/steps";
import { plainThought } from "../src/ya/thinking";
import { Clock } from "./ya-steps";

type Thought = Extract<TurnItem, { kind: "thought" }>;

/** La ligne d'un bloc de réflexion, dans une étape (`li.ya-step.is-thought`). */
export function ThoughtStep({ thought, live, seg }: { thought: Thought; live: boolean; seg: ReactNode }) {
  return (
    <li className="ya-step is-thought">
      {seg}
      <ThoughtBody thought={thought} live={live} />
    </li>
  );
}

/** Le contenu d'une ligne de réflexion : sa tête, son texte une fois ouverte ; pendant, le texte qui défile. */
export function ThoughtBody({ thought, live }: { thought: Thought; live: boolean }) {
  const [open, setOpen] = useState(false);
  const text = plainThought(thought.text).trim();
  const opens = !live && text !== "";
  return (
    <>
      <button className="ya-thought-head" type="button" aria-expanded={opens ? open : undefined} disabled={!opens} onClick={() => setOpen(!open)}>
        {live ? (
          <>
            Thinking <Clock since={thought.started} />
          </>
        ) : thought.ms !== undefined ? (
          `Thought for ${shortTime(thought.ms)}`
        ) : (
          "Thought"
        )}
      </button>
      {live && text !== "" && <ThoughtLive text={text} />}
      {open && opens && <div className="ya-step-thought">{text}</div>}
    </>
  );
}

/** Le texte reçu du bloc en cours, en gris, sur quelques lignes : les dernières restent en vue. */
export function ThoughtLive({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  return (
    <div ref={box} className="ya-thought-live" aria-live="off">
      {text}
    </div>
  );
}

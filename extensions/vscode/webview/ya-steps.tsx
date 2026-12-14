// yusAgent (YA-10, ticket 48, PR C, C1) : la ligne des étapes de la vue Simple, « variante A »
// validée par Yusuf le 13/12 (écart à MixedWorking, §11.12) : une ligne par étape (icône, titre,
// détail, liens à droite), reliées par un filet de 1 px ; l'étape en cours a un point qui pulse. Un
// texte de l'agent entre deux cellules est une étape sans icône (Q-C1). Le modèle est dans
// `src/ya/steps.ts`.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { detailsText, detailText, foldDots, foldText, lineParts, linesText, stepLinks, stepOutput, type Step, type StepDetail, type StepIcon, type ToolStep } from "../src/ya/steps";
import { clock } from "../src/ya/turn-state";
import { post } from "./vscode";

/** Les icônes de 13 px (variante A ; tracés des maquettes (œil, terminal, crayon, accolades) ; les autres, dérivés (Q7). */
export function StepSymbol({ icon }: { icon: StepIcon }) {
  const props = { width: 13, height: 13, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (icon) {
    case "read":
      return (
        <svg {...props} strokeWidth={2}>
          <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
          <circle cx="12" cy="12" r="2.5" />
        </svg>
      );
    case "shell":
      return (
        <svg {...props} strokeWidth={2.2}>
          <path d="M6 8l4 4-4 4" />
          <path d="M13 16h5" />
        </svg>
      );
    case "edit":
      return (
        <svg {...props} strokeWidth={2}>
          <path d="M15 5l4 4L8.5 19.5H4.5v-4z" />
        </svg>
      );
    case "write":
      return (
        <svg {...props} strokeWidth={2}>
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
          <path d="M12 11v6M9 14h6" />
        </svg>
      );
    case "search":
      return (
        <svg {...props} strokeWidth={2.2}>
          <circle cx="11" cy="11" r="6" />
          <path d="M20 20l-4.5-4.5" />
        </svg>
      );
    case "view":
      return (
        <svg {...props} strokeWidth={2}>
          <rect x="3.5" y="5" width="17" height="14" rx="2" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="M20.5 16l-5-5-8 8" />
        </svg>
      );
    default:
      return (
        <svg {...props} strokeWidth={2}>
          <path d="M8 4.5c-1.8 0-2.5 1-2.5 2.5v2.2c0 1.3-.8 2.3-2 2.8 1.2.5 2 1.5 2 2.8V17c0 1.5.7 2.5 2.5 2.5" />
          <path d="M16 4.5c1.8 0 2.5 1 2.5 2.5v2.2c0 1.3.8 2.3 2 2.8-1.2.5-2 1.5-2 2.8V17c0 1.5-.7 2.5-2.5 2.5" />
        </svg>
      );
  }
}

/** La durée de l'étape en cours (« 0:14 »), qui avance chaque seconde. */
export function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>{clock(now - since)}</>;
}

/** `thoughtAt` (§21, Q-R2) : les étapes qui sont une réflexion, rendues par `renderItem` dans `li.is-thought`. */
export function StepLine({ steps, renderItem, thoughtAt }: { steps: Step[]; renderItem: (at: number) => ReactNode; thoughtAt?: (at: number) => boolean }) {
  return (
    <ol className="ya-steps">
      {steps.map((step, index) => {
        // Le filet, d'une icône à la suivante : aucun sous la dernière étape.
        const seg = index < steps.length - 1 && <span className="ya-step-seg" aria-hidden="true" />;
        if (step.kind === "item") {
          return (
            <li key={`item ${step.at}`} className={thoughtAt?.(step.at) ? "ya-step is-thought" : "ya-step is-text"}>
              {seg}
              {renderItem(step.at)}
            </li>
          );
        }
        return <ToolStepView key={`${step.tool.id || `tool ${step.at}`}${step.part ? ` ${step.part}` : ""}`} step={step} seg={seg} />;
      })}
    </ol>
  );
}

/**
 * PR C2 (§12, Q-C2-2) : la ligne repliée d'un tour fini, une rangée du gabarit d'une étape : une chaîne
 * de points sur un filet (un par étape de cellule ; le dernier à la couleur d'état du tour, Q-C4),
 * « See the N steps », une flèche. Un clic déplie la ligne ; le texte devient « Hide the N steps ».
 */
export function StepFold({ steps, state, open, onToggle }: { steps: Step[]; state: string; open: boolean; onToggle: () => void }) {
  const dots = foldDots(steps);
  const count = steps.filter((step) => step.kind === "tool").length;
  return (
    <button type="button" className={`ya-fold is-${state}`} aria-expanded={open} onClick={onToggle}>
      <span className="ya-fold-dots" aria-hidden="true">
        {dots.map((dot, at) => (
          <i key={at} className={dot === "more" ? "ya-fold-more" : `ya-fold-dot is-${dot}`} />
        ))}
      </span>
      <span className="ya-fold-text">{foldText(count, open)}</span>
      <svg className="ya-fold-chevron" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 6l6 6-6 6" />
      </svg>
    </button>
  );
}

function ToolStepView({ step, seg }: { step: ToolStep; seg: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { tool, state, detail } = step;
  return (
    <li className={`ya-step is-${state}`}>
      {seg}
      <div className="ya-step-row">
        <span className={`ya-step-icon is-${state}`} aria-hidden="true">
          {state === "running" ? <i className="ya-step-pulse" /> : <StepSymbol icon={step.icon} />}
        </span>
        <span className="ya-step-title">{step.title}</span>
        <Detail state={state} detail={detail} />
        <Links step={step} open={open} onOutput={() => setOpen(!open)} />
      </div>
      {open && detail.output && <EndPre className="ya-step-output" text={stepOutput(tool)} />}
    </li>
  );
}

/** Le détail court d'une étape ; `details` : en vue Details, « exit 1 » au lieu d'« error » (C3). */
export function Detail({ state, detail, details = false }: { state: ToolStep["state"]; detail: StepDetail; details?: boolean }) {
  if (state === "running") return <span className="ya-step-detail">{detail.since !== undefined && <Clock since={detail.since} />}</span>;
  const text = (details ? detailsText : detailText)(detail, state);
  if (!text) return null;
  const lines = detail.lines ? linesText(detail.lines) : "";
  if (!detail.lines || !lines || detail.error) return <span className="ya-step-detail">{text}</span>;
  // « +2 −1 » : l'ajout en vert, le retrait en rouge (couleurs de C1), les autres parties autour ;
  // jamais un côté à zéro (retour 3 du contrôle de C2).
  const [before, after] = text.split(lines);
  return (
    <span className="ya-step-detail">
      {before}
      <LineCounts {...lineParts(detail.lines)} />
      {after}
    </span>
  );
}

/** « +2 −1 », « +2 », « −3 » : l'ajout en vert, le retrait en rouge (étapes et rangées de fichier). */
export function LineCounts({ added, removed }: { added?: number; removed?: number }) {
  return (
    <>
      {added !== undefined && <span className="add">+{added}</span>}
      {added !== undefined && removed !== undefined && " "}
      {removed !== undefined && <span className="del">−{removed}</span>}
    </>
  );
}

/**
 * « See » d'une étape : le diff de chaque fichier dans l'éditeur. Retour 6 du contrôle de C3 : une
 * étape qui touche plusieurs fichiers les ouvre chacun dans son onglet, hors de l'onglet d'aperçu (où
 * le second remplaçait le premier).
 */
export function openDiffs(tool: ToolStep["tool"]): void {
  const edits = tool.edits ?? [];
  for (const edit of edits) post({ type: "yaOpenDiff", toolId: tool.id, path: edit.path, preview: edits.length < 2 });
}

/**
 * Retour 1 du contrôle de C3 : une sortie, ouverte sur sa fin. Un bloc plus haut que sa hauteur
 * maximale défile jusqu'à sa dernière ligne (« AttributeError: … » d'une trace), comme un terminal ;
 * on remonte pour le début.
 */
export function EndPre({ className, text }: { className: string; text: string }) {
  const ref = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [text]);
  return (
    <pre ref={ref} className={className}>
      {text}
    </pre>
  );
}

/** Un lien court d'une étape : son texte, son geste, et s'il ouvre un bloc, son état. */
export type StepLink = { label: string; run: () => void; expanded?: boolean };

/** Les liens courts, à droite ; jamais à la ligne. Un espace entre eux, pour le texte de la ligne. */
export function LinkRow({ links }: { links: StepLink[] }) {
  if (links.length === 0) return null;
  return (
    <span className="ya-step-links">
      {links.map((link, at) => (
        <Fragment key={at}>
          {at > 0 && " "}
          <button className="ya-step-link" type="button" aria-expanded={link.expanded} onClick={link.run}>
            {link.label}
          </button>
        </Fragment>
      ))}
    </span>
  );
}

function Links({ step, open, onOutput }: { step: ToolStep; open: boolean; onOutput: () => void }) {
  const { tool, detail } = step;
  const run: Record<string, () => void> = {
    See: () => openDiffs(tool),
    Output: onOutput,
    Hide: onOutput,
  };
  return <LinkRow links={stepLinks(detail, open).map((label) => ({ label, run: run[label], expanded: label === "Output" || label === "Hide" ? open : undefined }))} />;
}

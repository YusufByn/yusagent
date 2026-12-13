// yusAgent (YA-10, ticket 48, PR C, C1) : la ligne des étapes de la vue Simple, « variante A »
// validée par Yusuf le 13/12 (écart à MixedWorking, §11.12) : une ligne par étape (icône, titre,
// détail, liens à droite), reliées par un filet de 1 px ; l'étape en cours a un point qui pulse. Un
// texte de l'agent entre deux cellules est une étape sans icône (Q-C1). Le modèle est dans
// `src/ya/steps.ts`.
import { Fragment, useEffect, useState, type ReactNode } from "react";
import type { BashRun } from "../src/protocol";
import { detailText, stepLinks, type Step, type StepDetail, type StepIcon, type ToolStep } from "../src/ya/steps";
import { clock } from "../src/ya/turn-state";
import { post } from "./vscode";

/** Les icônes de 13 px (variante A ; tracés des maquettes (œil, terminal, crayon, accolades) ; les autres, dérivés (Q7). */
function StepSymbol({ icon }: { icon: StepIcon }) {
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
function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>{clock(now - since)}</>;
}

export function StepLine({ steps, renderItem }: { steps: Step[]; renderItem: (at: number) => ReactNode }) {
  return (
    <ol className="ya-steps">
      {steps.map((step, index) => {
        // Le filet, d'une icône à la suivante : aucun sous la dernière étape.
        const seg = index < steps.length - 1 && <span className="ya-step-seg" aria-hidden="true" />;
        if (step.kind === "item") {
          return (
            <li key={`item ${step.at}`} className="ya-step is-text">
              {seg}
              {renderItem(step.at)}
            </li>
          );
        }
        return <ToolStepView key={step.tool.id || `tool ${step.at}`} step={step} seg={seg} />;
      })}
    </ol>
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
      {open && detail.output && <pre className="ya-step-output">{outputText(tool.runs, tool.output)}</pre>}
    </li>
  );
}

/** La sortie d'une étape : chaque `bash()` (sa commande, puis ce qu'il a rendu), puis ce que la cellule a imprimé. */
function outputText(runs: BashRun[] | undefined, output: string | undefined): string {
  const parts = (runs ?? []).filter((run) => run.output.trim()).map((run) => `$ ${run.command}\n${run.output.replace(/\n+$/, "")}`);
  if (output?.trim()) parts.push(output.replace(/\n+$/, ""));
  return parts.join("\n\n");
}

function Detail({ state, detail }: { state: ToolStep["state"]; detail: StepDetail }) {
  if (state === "running") return <span className="ya-step-detail">{detail.since !== undefined && <Clock since={detail.since} />}</span>;
  const text = detailText(detail, state);
  if (!text) return null;
  if (!detail.lines || detail.error) return <span className="ya-step-detail">{text}</span>;
  // « +2 −1 » : l'ajout en vert, le retrait en rouge (couleurs de C1), les autres parties autour.
  const lines = `+${detail.lines.added}${detail.lines.created ? "" : ` −${detail.lines.removed}`}`;
  const [before, after] = text.split(lines);
  return (
    <span className="ya-step-detail">
      {before}
      <span className="add">+{detail.lines.added}</span>
      {!detail.lines.created && (
        <>
          {" "}
          <span className="del">−{detail.lines.removed}</span>
        </>
      )}
      {after}
    </span>
  );
}

/** Les liens courts, à droite ; jamais à la ligne. Un espace entre eux, pour le texte de la ligne. */
function Links({ step, open, onOutput }: { step: ToolStep; open: boolean; onOutput: () => void }) {
  const { tool, detail } = step;
  const edits = tool.edits ?? [];
  const labels = stepLinks(detail, open);
  if (labels.length === 0) return null;
  const action: Record<string, (() => void) | undefined> = {
    See: () => edits.forEach((edit) => post({ type: "yaOpenDiff", toolId: tool.id, path: edit.path })),
    Undo: () => edits.forEach((edit) => post({ type: "yaRevert", toolId: tool.id, path: edit.path })),
    Output: onOutput,
    Hide: onOutput,
  };
  return (
    <span className="ya-step-links">
      {labels.map((label, at) => {
        const run = action[label];
        return (
          <Fragment key={label}>
            {at > 0 && " "}
            {run ? (
              <button className="ya-step-link" type="button" aria-expanded={label === "Output" || label === "Hide" ? open : undefined} onClick={run}>
                {label}
              </button>
            ) : (
              <span className="ya-step-undone">{label}</span>
            )}
          </Fragment>
        );
      })}
    </span>
  );
}

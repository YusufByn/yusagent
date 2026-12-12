// yusAgent (YA-10, ticket 48, PR C, C1) : la ligne des étapes de la vue Simple (maquettes
// MixedWorking, MixedPermission : `.stop`, `.seg`, `.node`). Une étape par cellule, reliées par un
// segment plein entre étapes finies, en pointillés jusqu'à l'étape en cours ; un texte de l'agent
// entre deux cellules est une étape sans symbole (Q-C1). Le modèle est dans `src/ya/steps.ts`.
import { Fragment, useEffect, useState, type ReactNode } from "react";
import type { BashRun } from "../src/protocol";
import { shortTime, type Step, type StepDetail, type StepIcon, type ToolStep } from "../src/ya/steps";
import { clock } from "../src/ya/turn-state";
import { SEP } from "./ya-cells";
import { post } from "./vscode";

/** Les symboles de 11 px des maquettes (œil, terminal, crayon, accolades) ; les autres, dérivés (Q7). */
function StepSymbol({ icon }: { icon: StepIcon }) {
  const props = { width: 11, height: 11, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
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

/** L'étape en cours : une matrice de 3 × 3 points qui tourne (`.dm` des maquettes). */
function Matrix() {
  return (
    <span className="ya-step-matrix" aria-hidden="true">
      {Array.from({ length: 9 }, (_, at) => (
        <i key={at} />
      ))}
    </span>
  );
}

/** « 0:14 so far », qui avance chaque seconde. */
function SoFar({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>{clock(now - since)} so far</>;
}

/** Une étape en cours ou en attente vient après ce segment : il passe en pointillés. */
function current(step: Step | undefined): boolean {
  return step?.kind === "tool" && (step.state === "running" || step.state === "waiting");
}

export function StepLine({ steps, renderItem }: { steps: Step[]; renderItem: (at: number) => ReactNode }) {
  return (
    <ol className="ya-steps">
      {steps.map((step, index) => {
        const last = index === steps.length - 1;
        const seg = !last && <span className={current(steps[index + 1]) ? "ya-step-seg is-live" : "ya-step-seg"} aria-hidden="true" />;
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
      <span className={`ya-step-node is-${state}`} aria-hidden="true">
        {state === "running" ? <Matrix /> : <StepSymbol icon={step.icon} />}
      </span>
      <div className="ya-step-title">{step.title}</div>
      <Detail step={step} detail={detail} open={open} onOutput={() => setOpen(!open)} />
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

function Detail({ step, detail, open, onOutput }: { step: ToolStep; detail: StepDetail; open: boolean; onOutput: () => void }) {
  const { state, tool } = step;
  if (state === "running") return <div className="ya-step-detail">{detail.since !== undefined && <SoFar since={detail.since} />}</div>;
  if (state === "waiting") return <div className="ya-step-detail is-waiting">Waiting for you</div>;
  if (state === "declined" || state === "unrun" || state === "stopped") {
    return <div className="ya-step-detail">{state === "declined" ? "Declined" : state === "unrun" ? "Not run" : "Stopped"}</div>;
  }
  const head: ReactNode[] = [];
  if (detail.range) head.push(`Lines ${detail.range[0]} to ${detail.range[1]}`);
  if (detail.error) head.push(<span className="ya-step-error">Ended with an error</span>);
  if (detail.lines) {
    head.push(
      <span>
        <span className="add">+{detail.lines.added}</span>
        {!detail.lines.created && (
          <>
            {" "}
            <span className="del">−{detail.lines.removed}</span>
          </>
        )}{" "}
        lines
      </span>,
    );
  }
  if (detail.ms !== undefined) head.push(shortTime(detail.ms));
  const edits = tool.edits ?? [];
  const links: ReactNode[] = [];
  if (detail.changes) {
    links.push(
      <button className="ya-step-link" type="button" onClick={() => edits.forEach((edit) => post({ type: "yaOpenDiff", toolId: tool.id, path: edit.path }))}>
        See changes
      </button>,
    );
  }
  if (detail.undo) {
    links.push(
      <button className="ya-step-link" type="button" onClick={() => edits.forEach((edit) => post({ type: "yaRevert", toolId: tool.id, path: edit.path }))}>
        Undo
      </button>,
    );
  }
  if (detail.undone) links.push(<span className="ya-step-undone">Undone</span>);
  if (detail.output) {
    links.push(
      <button className="ya-step-link" type="button" aria-expanded={open} onClick={onOutput}>
        {open ? "Hide output" : "Show output"}
      </button>,
    );
  }
  return (
    <div className="ya-step-detail">
      {head.length > 0 && (
        <span className="ya-step-head">
          {head.map((part, at) => (
            <Fragment key={at}>
              {at > 0 && <span className="sep">{SEP}</span>}
              {part}
            </Fragment>
          ))}
        </span>
      )}
      {head.length > 0 && links.length > 0 && (
        <>
          {" "}
          <span className="ya-step-bar" aria-hidden="true">
            |
          </span>{" "}
        </>
      )}
      {links.map((link, at) => (
        <Fragment key={at}>
          {at > 0 && " "}
          {link}
        </Fragment>
      ))}
    </div>
  );
}

// yusAgent (YA-10, ticket 48, PR C3) : la vue Details d'un tour, dans le style de la « variante A »
// (§13). Le gabarit de la vue Simple (une ligne de 28 px par étape, icône de 13 px, filet de 1 px,
// point qui pulse), avec le contenu des maquettes MixedWorkingDetails et MixedDoneDetails :
// - le code de l'étape pour titre, en mono (« $ pytest -q », « edit src/parser.py », sa première
//   ligne utile sinon) ;
// - à droite : la durée, « exit 1 », « +2 −1 » ; les liens « Code », « Diff », « See », « Output » ;
// - sous la ligne, le code entier, le diff en ligne et la sortie : ouverts pendant le tour pour une
//   erreur, une modification et la commande en cours ; fermés une fois le tour fini ;
// - la réflexion, repliée (« Thought for 6 s ») ; la ligne de bilan du tour fini ;
// - pas de repli (propre à Simple), et pas d'Undo sur les étapes (sur les rangées de fichier).
// Le modèle est dans `src/ya/steps.ts`.
import { Fragment, useState, type ReactNode } from "react";
import type { ChatEntry } from "../src/protocol";
import { cellPrint, codeTitle, diffBlocks, lineParts, replyShape, stepOutput, turnSteps, turnSummary, turnTally, type DiffBlock, type ToolStep } from "../src/ya/steps";
import { fileRows } from "../src/ya/turn-files";
import { ThoughtStep } from "./ya-thought";
import { IconExternal } from "./icons";
import { AgentReply, answerTexts, ReplyEnd } from "./ya-agent";
import type { LogoState } from "./ya-logo";
import { FileRows } from "./ya-files";
import { Detail, EndPre, LineCounts, LinkRow, openDiffs, StepSymbol, type StepLink } from "./ya-steps";
import { post } from "./vscode";

type Turn = Extract<ChatEntry, { kind: "turn" }>;

/**
 * La vue Details d'un tour : la ligne des étapes, la ligne de bilan, la réponse, puis les rangées de
 * fichier (celles de Simple, Q-C3-4). `renderItem` : un texte de l'agent, rendu par `Chat.tsx`.
 */
export function DetailsWork({ turn, running, logo, renderItem }: { turn: Turn; running: boolean; logo: LogoState; renderItem: (at: number) => ReactNode }) {
  const { steps, answer } = turnSteps(turn, { thoughts: true });
  const summary = turnSummary(turn);
  // PR D (§20, Q-D1) : les jetons du tour, sommés sur ses requêtes ; l'infobulle le dit.
  const tally = turnTally(turn);
  const texts = answerTexts(turn, answer);
  // Ticket 55 (réponses 4 et 5) : ce qui se voit d'autre du tour, en Details : ses étapes, le bilan, une
  // réflexion, une compaction, une annonce.
  const others = steps.length > 0 || Boolean(summary) || turn.items.some((entry, at) => at >= answer && entry.kind !== "text");
  const shape = replyShape(turn, { files: !running && fileRows(turn).length > 0, others });
  return (
    <>
      {steps.length > 0 && (
        <ol className="ya-steps is-details">
          {steps.map((step, index) => {
            const seg = index < steps.length - 1 && <span className="ya-step-seg" aria-hidden="true" />;
            if (step.kind === "tool") {
              return <DetailsStep key={`${step.tool.id || `tool ${step.at}`}${step.part ? ` ${step.part}` : ""}`} step={step} seg={seg} live={running} />;
            }
            const item = turn.items[step.at];
            if (item.kind === "thought") return <ThoughtStep key={`item ${step.at}`} thought={item} live={running && item.ms === undefined} seg={seg} />;
            return (
              <li key={`item ${step.at}`} className="ya-step is-text">
                {seg}
                {renderItem(step.at)}
              </li>
            );
          })}
        </ol>
      )}
      {summary && (
        <p className="ya-summary">
          <span>
            {summary}
            {tally && (
              <>
                {" · "}
                <span className="ya-summary-tokens" title={tally.tip}>
                  {tally.text}
                </span>
              </>
            )}
          </span>
        </p>
      )}
      {/* La réflexion d'un tour encore sans cellule (ou qui n'en a pas eu) reste visible, repliée (Q-C3-2) ; celle d'un
          tour avec cellules est dans la liste, au-dessus du bilan (contrôle du 14/12). */}
      {turn.items.map((entry, at) =>
        at < answer || texts.includes(at) || (entry.kind === "thought" && answer > 0) ? null : entry.kind === "thought" ? (
          <ol key={`thought ${at}`} className="ya-steps is-details">
            <ThoughtStep thought={entry} live={running && entry.ms === undefined} seg={false} />
          </ol>
        ) : (
          renderItem(at)
        ),
      )}
      {/* PR logo, bulle 2b : la réponse de l'agent (logo, nom, bulle du texte final, fichiers), après les étapes. */}
      {shape.head && (
        <AgentReply
          state={logo}
          texts={texts}
          renderItem={renderItem}
          files={!running && <FileRows turn={turn} />}
          end={shape.end && <ReplyEnd end={shape.end} error={turn.error} />}
        />
      )}
    </>
  );
}

/** Le diff en ligne d'une étape : les vrais diffs du pont, un bloc par fichier (`diffBlocks`) ; sinon celui deviné du code. */
function stepDiff(step: ToolStep): DiffBlock[] {
  return step.detail.noChange ? [] : diffBlocks(step.tool);
}

/**
 * Une étape en Details. Les blocs s'ouvrent seuls pendant le tour (la sortie d'une erreur ou de la
 * commande en cours, le diff d'une modification) ; un clic sur un lien l'emporte, le tour fini compris.
 */
function DetailsStep({ step, seg, live }: { step: ToolStep; seg: ReactNode; live: boolean }) {
  const { tool, state, detail } = step;
  const [code, setCode] = useState(false);
  const [output, setOutput] = useState<boolean>();
  const [diff, setDiff] = useState<boolean>();
  // C3, retour 3 du contrôle : Output, la sortie de la commande seule ; ce que la cellule imprime va sous le code.
  const out = stepOutput(tool);
  const print = cellPrint(tool);
  const blocks = stepDiff(step);
  const outputOpen = out !== "" && (output ?? (live && (state === "error" || state === "running")));
  const diffOpen = blocks.length > 0 && (diff ?? live);
  const links: StepLink[] = [{ label: code ? "Hide code" : "Code", run: () => setCode(!code), expanded: code }];
  if (blocks.length > 0) links.push({ label: diffOpen ? "Hide diff" : "Diff", run: () => setDiff(!diffOpen), expanded: diffOpen });
  if (detail.changes) {
    links.push({ label: "See", run: () => openDiffs(tool) });
  }
  if (out !== "") links.push({ label: outputOpen ? "Hide output" : "Output", run: () => setOutput(!outputOpen), expanded: outputOpen });
  return (
    <li className={`ya-step is-${state}`}>
      {seg}
      <div className="ya-step-row">
        <span className={`ya-step-icon is-${state}`} aria-hidden="true">
          {state === "running" ? <i className="ya-step-pulse" /> : <StepSymbol icon={step.icon} />}
        </span>
        {/* Contrôle de Yusuf (12/12) : les espaces sont dans le texte de la ligne, pas seulement dans sa mise en page. */}
        <span className="ya-step-title is-code" title={tool.input}>
          {codeTitle(tool)}
        </span>{" "}
        <Detail state={state} detail={detail} details />{" "}
        <LinkRow links={links} />
      </div>
      {code && (
        <div className="ya-step-code">
          <pre>{highlight(tool.input)}</pre>
          {print && <EndPre className="ya-step-print" text={print} />}
          <OpenTab id={tool.id} part="input" />
        </div>
      )}
      {diffOpen && (
        <div className="ya-step-diff">
          {blocks.map((block, at) => (
            <Fragment key={at}>
              {/* Retour 3 du contrôle de C3 : un en-tête discret par fichier d'une étape qui en touche plusieurs. */}
              {block.file && (
                <div className="ya-diff-file">
                  {block.file.shown} <LineCounts {...lineParts(block.file.lines)} />
                </div>
              )}
              {block.lines.map(([sign, text], line) => (
                <div key={line} className={sign === "+" ? "ya-diff-line is-add" : sign === "-" ? "ya-diff-line is-del" : "ya-diff-line"}>
                  {/* Finitions (§23.4) : le moins de l'écran (U+2212) se copie en « - », une ligne de contexte avec son espace. */}
                  <span className="ya-diff-sign" data-copy={sign === "+" ? "+" : sign === "-" ? "-" : " "}>
                    {sign === "+" ? "+" : sign === "-" ? "−" : ""}
                  </span>
                  {sign === "…" ? "…" : text || " "}
                </div>
              ))}
            </Fragment>
          ))}
        </div>
      )}
      {outputOpen && <EndPre className="ya-step-output" text={out} />}
    </li>
  );
}

/** Ouvre le code d'une cellule, ou tout ce qu'elle a imprimé, dans un onglet de l'éditeur. */
function OpenTab({ id, part }: { id: string; part: "input" | "output" }) {
  const tip = part === "input" ? "Open the code" : "Open the output";
  return (
    <button className="icon-button ya-step-tab" type="button" aria-label={tip} data-tip={tip} data-tip-side="left" onClick={() => post({ type: "openCell", id, part })}>
      <IconExternal />
    </button>
  );
}

/** Les chaînes, commentaires et mots-clés de Python. */
const PY =
  /([rRbBfFuU]{0,2}(?:'''[\s\S]*?(?:'''|$)|"""[\s\S]*?(?:"""|$)|'(?:\\.|[^'\\\n])*'?|"(?:\\.|[^"\\\n])*"?))|(#[^\n]*)|\b(False|None|True|and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield)\b/g;

/** Le code d'une cellule, coloré sans bruit : mots-clés, chaînes un ton en retrait, commentaires pâles. */
function highlight(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of code.matchAll(PY)) {
    const kind = match[1] !== undefined ? "py-s" : match[2] !== undefined ? "py-c" : "py-k";
    out.push(
      code.slice(last, match.index),
      <span key={match.index} className={kind}>
        {match[0]}
      </span>,
    );
    last = match.index + match[0].length;
  }
  out.push(code.slice(last));
  return out;
}

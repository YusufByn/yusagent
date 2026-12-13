// yusAgent (YA-10, ticket 48, PR C2) : les fichiers d'un tour fini, sous la réponse, une rangée par
// fichier du gabarit d'une étape (variante A, §12, Q-C2-5) : icône, nom, vrai diff du tour, liens
// « See » et « Undo » à droite. Le modèle est dans `src/ya/turn-files.ts`, les chiffres et l'Undo
// viennent de l'hôte (`Turn.files`, `src/chat.ts`).
import { Fragment, type ReactNode } from "react";
import type { ChatEntry, TurnFile } from "../src/protocol";
import { lineParts, linesText } from "../src/ya/steps";
import { fileRows } from "../src/ya/turn-files";
import { LineCounts } from "./ya-steps";
import { post } from "./vscode";

type Turn = Extract<ChatEntry, { kind: "turn" }>;

export function FileRows({ turn }: { turn: Turn }) {
  const rows = fileRows(turn);
  if (rows.length === 0) return null;
  return (
    <ul className="ya-files">
      {rows.map((row) => (
        <FileRow key={row.path} turn={turn} row={row} />
      ))}
    </ul>
  );
}

function FileRow({ turn, row }: { turn: Turn; row: TurnFile & { created: boolean } }) {
  const name = row.path.slice(row.path.lastIndexOf("/") + 1);
  // See : le diff du tour (avant le message contre maintenant, `restoreDiff`) quand l'hôte peut l'ouvrir ;
  // sinon les diffs des cellules du tour dont l'avant est connu ; sinon rien.
  const cells = turn.items.flatMap((item) =>
    item.kind === "tool" && !item.declined
      ? (item.edits ?? []).filter((edit) => edit.shown === row.path && (edit.revert?.state === "ready" || edit.revert?.state === "reverted")).map((edit) => ({ toolId: item.id, path: edit.path }))
      : [],
  );
  const links: ReactNode[] = [];
  if (row.diff) {
    links.push(
      <button className="ya-step-link" type="button" onClick={() => post({ type: "restoreDiff", id: turn.id, path: row.path })}>
        See
      </button>,
    );
  } else if (cells.length > 0) {
    links.push(
      <button className="ya-step-link" type="button" onClick={() => cells.forEach((cell) => post({ type: "yaOpenDiff", ...cell }))}>
        See
      </button>,
    );
  }
  if (row.undo === "ready") {
    links.push(
      <button className="ya-step-link" type="button" onClick={() => post({ type: "yaUndoFile", id: turn.id, path: row.path })}>
        Undo
      </button>,
    );
  } else if (row.undo === "done") {
    links.push(<span className="ya-step-undone">Undone</span>);
  }
  return (
    <li className="ya-file">
      <span className="ya-file-icon" aria-hidden="true">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
        </svg>
      </span>
      <span className="ya-file-name" title={row.path}>
        {name}
      </span>
      {row.added !== undefined && linesText({ added: row.added, removed: row.removed ?? 0, created: row.created }) && (
        <span className="ya-file-detail">
          <LineCounts {...lineParts({ added: row.added, removed: row.removed ?? 0, created: row.created })} />
        </span>
      )}
      {links.length > 0 && (
        <span className="ya-file-links">
          {links.map((link, at) => (
            <Fragment key={at}>
              {at > 0 && " "}
              {link}
            </Fragment>
          ))}
        </span>
      )}
    </li>
  );
}

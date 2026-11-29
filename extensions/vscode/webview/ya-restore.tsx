// yusAgent (YA-18, ticket 43, PR 3b) : « revenir à ce message » dans le fil : le bouton sous un message
// envoyé, puis le panneau de l'aperçu (Q-3b-4) : les fichiers que la restauration changerait (un clic
// ouvre le diff), ceux changés hors de l'agent, ceux que les instantanés ne couvrent pas, et le choix.
// L'état du panneau est celui du tour, côté hôte (`TurnHead.restore`, `src/chat.ts`).
import type { RestorePreview } from "../src/protocol";
import { IconHistory } from "./icons";
import { post } from "./vscode";

export const RESTORE_LABEL = "Restore to before this message";

export function RestoreButton({ id }: { id: number }) {
  return (
    <div className="ya-restore-row">
      <button
        className="icon-button ya-restore-button"
        type="button"
        aria-label={RESTORE_LABEL}
        data-tip={RESTORE_LABEL}
        onClick={() => post({ type: "restorePreview", id })}
      >
        <IconHistory />
      </button>
    </div>
  );
}

function Paths({ title, paths, warning }: { title: string; paths: string[]; warning?: boolean }) {
  if (paths.length === 0) return null;
  return (
    <>
      <p className={warning ? "ya-restore-title is-warning" : "ya-restore-title"}>{title}</p>
      <ul className="ya-restore-list">
        {paths.map((path) => (
          <li key={path} className="ya-restore-path">
            {path}
          </li>
        ))}
      </ul>
    </>
  );
}

/** `busy` : un tour tourne (ou l'édition de ce message) ; la restauration attend, « Cancel » reste. */
export function RestorePanel({ id, preview, busy }: { id: number; preview: RestorePreview; busy: boolean }) {
  const restore = (files: boolean, conversation: boolean) => post({ type: "restore", id, files, conversation });
  const files = preview.available && !busy;
  return (
    <div className="ya-restore" role="group" aria-label={RESTORE_LABEL}>
      {!preview.available && <p className="ya-restore-reason">{preview.reason ?? "Workspace snapshots are off."}</p>}
      {preview.available && preview.files.length === 0 && <p className="ya-restore-title">No file changed since this message.</p>}
      {preview.available && preview.files.length > 0 && (
        <>
          <p className="ya-restore-title">Files</p>
          <ul className="ya-restore-list">
            {preview.files.map((file) => (
              <li key={file.path}>
                <button type="button" className="ya-restore-file" onClick={() => post({ type: "restoreDiff", id, path: file.path })}>
                  <span className="ya-restore-status">{file.status}</span>
                  {file.path}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <Paths title="Changed outside the agent" paths={preview.modifiedOutside} warning />
      <Paths title="Not covered" paths={preview.uncovered} />
      <div className="ya-restore-actions">
        <button type="button" className="button" disabled={!files} onClick={() => restore(true, true)}>
          Files and conversation
        </button>
        <button type="button" className="button is-secondary" disabled={!files} onClick={() => restore(true, false)}>
          Files only
        </button>
        <button type="button" className="button is-secondary" disabled={busy} onClick={() => restore(false, true)}>
          Conversation only
        </button>
        <button type="button" className="button is-secondary" onClick={() => post({ type: "restoreCancel", id })}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// yusAgent (YA-10, ticket 24, PR 3, étape 4, E6 a) : l'avant et l'après de chaque fichier modifié
// par une cellule, pour son diff (« See »), et le texte fixe qui dit au modèle, à la fin du message
// suivant, qu'un fichier a été remis (C11).
//
// Pour chaque fichier modifié par une cellule (C8 : par fichier et par cellule), à la fin de la
// cellule, son « après » est lu sur disque et son « avant » retrouvé en défaisant les fragments
// (`src/ya/diffs.ts`) ; si c'est impossible, pas de diff, avec la raison. Une cellule d'une session
// précédente n'a plus de diff (C13).
//
// Ticket 48 (C3, Q-C3-3) : « Rejeter » une cellule est retiré. Un fichier se remet par l'Undo de sa
// rangée sous la réponse (`src/chat.ts`, `yaUndoFile`), qui passe par `note`.

import type { FileEdit, RevertStatus } from "../protocol";
import type { Fragment } from "./cells";
import type { DiffFiles } from "./diff-files";
import { undo } from "./diffs";

/** Le texte fixe ajouté au message suivant, une ligne par fichier rejeté (C11). */
export const REVERTED_PREFIX = "[user-reverted]";

type Entry = {
  session: string | undefined;
  shown: string;
  fragments: Fragment[];
  /** L'« après » de la cellule, lu sur disque à sa fin. */
  after?: string;
  /** L'« avant » : `null` pour un fichier que la cellule a créé. */
  before?: string | null;
  status: RevertStatus;
};

export class Reverts {
  private readonly entries = new Map<string, Entry>();
  private notices: string[] = [];

  constructor(private readonly files: () => DiffFiles) {}

  /** À la fin d'une cellule : son « après » sur disque et son « avant », fichier par fichier. */
  async record(toolId: string, session: string | undefined, edits: FileEdit[], fragments: Fragment[]): Promise<void> {
    await Promise.all(
      edits.map(async (edit) => {
        const entry: Entry = {
          session,
          shown: edit.shown,
          fragments: fragments.filter((fragment) => fragment.path === edit.path),
          status: { state: "checking" },
        };
        this.entries.set(key(toolId, edit.path), entry);
        let after: string | undefined;
        try {
          after = await this.files().readDisk(edit.path);
        } catch (error) {
          entry.status = { state: "blocked", reason: `the file could not be read: ${String(error)}` };
          return;
        }
        if (after === undefined) {
          entry.status = { state: "blocked", reason: "the file no longer exists" };
          return;
        }
        const undone = undo(after, entry.fragments);
        if (!undone.ok) {
          entry.status = { state: "blocked", reason: undone.reason };
          return;
        }
        entry.after = after;
        entry.before = undone.before;
        entry.status = { state: "ready" };
      }),
    );
  }

  status(toolId: string, path: string): RevertStatus | undefined {
    return this.entries.get(key(toolId, path))?.status;
  }

  /** Les cellules d'une autre session que `session` n'ont plus de diff (C13). */
  expire(session: string | undefined): boolean {
    let changed = false;
    for (const entry of this.entries.values()) {
      if (entry.session === session || entry.status.state === "blocked") continue;
      entry.status = { state: "blocked", reason: "the cell ran in an earlier session" };
      changed = true;
    }
    return changed;
  }

  /** L'avant et l'après de la cellule dans `vscode.diff` ; rien si l'avant n'a pas pu être retrouvé. */
  async openDiff(toolId: string, path: string, preview = true): Promise<boolean> {
    const entry = this.entries.get(key(toolId, path));
    if (!entry || entry.after === undefined || entry.before === undefined) return false;
    await this.files().showDiff(path, entry.before ?? "", entry.after, `${entry.shown} (before ↔ after the cell)`, preview);
    return true;
  }

  /** Ticket 48 (PR C2) : un fichier remis par l'Undo d'une rangée de fichier, dit au message suivant. */
  note(shown: string): void {
    const notice = `${REVERTED_PREFIX} ${shown}`;
    if (!this.notices.includes(notice)) this.notices.push(notice);
  }

  /** Les lignes à ajouter au message suivant ; elles ne partent qu'une fois. */
  takeNotices(): string[] {
    const notices = this.notices;
    this.notices = [];
    return notices;
  }
}

function key(toolId: string, path: string): string {
  return `${toolId}\u0000${path}`;
}

// yusAgent (YA-18, ticket 43, PR 3b) : « revenir à ce message », côté hôte : méthodes du pont
// (`crates/pa-daemon/src/acp/ya_turns/checkpoints.rs`), textes, et la confirmation quand des fichiers
// ont changé hors de l'agent (`docs/tickets/43-retour-arriere.md`, §P.18.3).
// La confirmation passe par une interface, comme les fichiers des diffs (`src/ya/diff-files.ts`) :
// l'extension branche la boîte modale de VS Code à l'activation (`window.showWarningMessage`,
// `{ modal: true }`) ; les tests unitaires et e2e y mettent leur réponse.

import type { RestorePreview } from "../protocol";

export const RESTORE = "_yus/session/restore";
export const RESTORE_PREVIEW = "_yus/session/restore_preview";

/** Le bouton de la boîte qui confirme (« Cancel » est ajouté par VS Code). */
export const RESTORE_CONFIRM = "Restore";
/** La ligne d'information d'une restauration des fichiers seuls. */
export const FILES_RESTORED = "Files restored to before this message.";

/** La question de la boîte modale : `message` en titre, `detail` dessous ; vrai si l'utilisateur confirme. */
export type RestoreAsk = (message: string, detail: string) => Promise<boolean>;

/** Sans boîte branchée (tests sans réponse) : rien n'est restauré. */
let current: RestoreAsk = async () => false;

export function restoreAsk(): RestoreAsk {
  return current;
}

/** À l'activation de l'extension : la boîte modale de VS Code ; dans les tests : leur réponse. */
export function setRestoreAsk(ask: RestoreAsk): void {
  current = ask;
}

/** Le texte de la boîte : les fichiers changés hors de l'agent, et l'instantané gardé 30 jours (Q-P6). */
export function modifiedOutsideQuestion(paths: string[]): { message: string; detail: string } {
  return {
    message: "Some files changed outside the agent since its last turn. Restore anyway?",
    detail: `${paths.join("\n")}\n\nTheir current state is kept in a snapshot for 30 days.`,
  };
}

/** L'aperçu du pont, complété : les listes absentes (instantanés coupés) sont vides. */
export function previewOf(answer: unknown): RestorePreview {
  const value = (answer ?? {}) as Partial<RestorePreview>;
  const strings = (list: unknown) => (Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : []);
  const files = Array.isArray(value.files)
    ? value.files.filter((file): file is { path: string; status: string } => typeof file?.path === "string" && typeof file?.status === "string")
    : [];
  return {
    available: value.available === true,
    ...(typeof value.reason === "string" ? { reason: value.reason } : {}),
    files,
    modifiedOutside: strings(value.modifiedOutside),
    uncovered: strings(value.uncovered),
  };
}

// yusAgent (YA-10, ticket 48, PR C2) : les fichiers d'un tour fini, une rangée par fichier sous la
// réponse (§12). Pur, lu par l'hôte (`src/chat.ts`) et la webview (`webview/ya-files.tsx`) :
// - les chemins : les modifications du tour (`FileEdit`, vrais diffs du pont), dans l'ordre ;
// - les chiffres : le vrai diff du tour, l'avant du message contre la fin du tour (Q-C2-3), calculé
//   par l'hôte ; l'Undo et le diff du tour, posés par l'hôte dans `Turn.files`.
import type { TurnFile } from "../protocol";
import type { Turn } from "./turn-state";

/** Un chemin hors du dossier de l'agent (absolu, `~`, `..`) : hors des instantanés, sans rangée. */
const AWAY = /^(?:\/|~|\.\.(?:\/|$)|[A-Za-z]:[\\/])/;
/** Au-delà, le calcul exact coûte trop : les lignes comptées sans leur ordre (approché). */
const DIFF_CELLS = 4_000_000;

/** Les fichiers modifiés par le tour, dans l'ordre ; créés si leur première modification du tour les crée. */
export function turnFilePaths(turn: Turn): { path: string; created: boolean }[] {
  const files = new Map<string, boolean>();
  for (const item of turn.items) {
    if (item.kind !== "tool" || item.declined) continue;
    for (const edit of item.edits ?? []) {
      // Retour 1 du contrôle de C2 : une modification à l'identique ne change rien.
      if (AWAY.test(edit.shown) || files.has(edit.shown) || noChange(edit)) continue;
      files.set(edit.shown, edit.created);
    }
  }
  return [...files].map(([path, created]) => ({ path, created }));
}

/** Rien de changé : aucune ligne ajoutée ni retirée, sur un fichier qui existait (un fichier créé vide est un changement). */
export function noChange(file: { added?: number; removed?: number; created?: boolean }): boolean {
  return file.added === 0 && file.removed === 0 && !file.created;
}

/** Les lignes ajoutées et retirées de `before` (null : le fichier n'existait pas) à `end`. */
export function fileCounts(before: string | null, end: string): { added: number; removed: number } {
  const a = lines(before ?? "");
  const b = lines(end);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let tail = 0;
  while (tail < a.length - start && tail < b.length - start && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(start, a.length - tail);
  const y = b.slice(start, b.length - tail);
  const kept = x.length * y.length > DIFF_CELLS ? unordered(x, y) : common(x, y);
  return { added: y.length - kept, removed: x.length - kept };
}

function lines(text: string): string[] {
  if (text === "") return [];
  const rows = text.split("\n");
  if (rows.at(-1) === "") rows.pop();
  return rows;
}

/** La plus longue suite de lignes communes, dans l'ordre (deux rangées de la table). */
function common(x: string[], y: string[]): number {
  let previous = new Uint32Array(y.length + 1);
  for (let i = x.length - 1; i >= 0; i--) {
    const row = new Uint32Array(y.length + 1);
    for (let j = y.length - 1; j >= 0; j--) row[j] = x[i] === y[j] ? previous[j + 1] + 1 : Math.max(previous[j], row[j + 1]);
    previous = row;
  }
  return previous[0];
}

function unordered(x: string[], y: string[]): number {
  const counts = new Map<string, number>();
  for (const line of x) counts.set(line, (counts.get(line) ?? 0) + 1);
  let kept = 0;
  for (const line of y) {
    const left = counts.get(line) ?? 0;
    if (left > 0) {
      counts.set(line, left - 1);
      kept++;
    }
  }
  return kept;
}

/** Les rangées du tour : ses chemins, avec ce que l'hôte en sait (`Turn.files`). */
export function fileRows(turn: Turn): (TurnFile & { created: boolean })[] {
  return turnFilePaths(turn)
    .map((file) => {
      const known = turn.files?.find((candidate) => candidate.path === file.path);
      return known ? { ...file, ...known, created: known.created ?? file.created } : file;
    })
    .filter((row) => !noChange(row)); // Retour 1 du contrôle de C2 : diff du tour vide, pas de rangée.
}

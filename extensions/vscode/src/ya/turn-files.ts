// yusAgent (YA-10, ticket 48, PR C2) : les fichiers d'un tour fini (rouge d'abord : signatures seules).
import type { TurnFile } from "../protocol";
import type { Turn } from "./turn-state";

export function turnFilePaths(turn: Turn): { path: string; created: boolean }[] {
  void turn;
  return [];
}

export function fileCounts(before: string | null, end: string): { added: number; removed: number } {
  void before;
  void end;
  return { added: -1, removed: -1 };
}

export function fileRows(turn: Turn): (TurnFile & { created: boolean })[] {
  void turn;
  return [];
}

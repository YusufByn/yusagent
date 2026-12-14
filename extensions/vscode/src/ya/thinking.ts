// yusAgent (YA-10, ticket 48, réflexion visible, §21) : début et fin d'un bloc de réflexion (`_yus/thinking`,
// `crates/pa-daemon/src/acp/ya_thinking.rs`), avec ou sans texte ; le bloc en cours, dont le texte défile
// pendant le tour ; le texte brut, sans les marques Markdown (Q-R5).
import type { Turn } from "./turn-state";

export const THINKING_META = "_yus/thinking";

/** Le bord d'un bloc de réflexion qu'une mise à jour porte, ou undefined. */
export function thinkingEdge(meta: unknown): "start" | "end" | undefined {
  const edge = (meta as Record<string, unknown> | null | undefined)?.[THINKING_META] as { state?: unknown } | null | undefined;
  const state = edge && typeof edge === "object" ? edge.state : undefined;
  return state === "start" || state === "end" ? state : undefined;
}

/** Le texte d'une réflexion sans ses marques Markdown : `**`, `__`, `*`, `_` autour d'un mot, `` ` ``, `#` de titre. */
export function plainThought(text: string): string {
  return text
    .replace(/^#{1,6}[ \t]+/gm, "")
    .replace(/\*\*(.+?)\*\*/gs, "$1")
    .replace(/__(.+?)__/gs, "$1")
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, "$1$2")
    .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, "$1$2")
    .replace(/`([^`\n]*)`/g, "$1");
}

/** Le texte du bloc de réflexion en cours d'un tour qui tourne, s'il en a un ; sinon undefined. */
export function liveThought(turn: Turn): string | undefined {
  if (turn.state !== "running") return undefined;
  const last = turn.items.at(-1);
  if (last?.kind !== "thought" || last.ms !== undefined) return undefined;
  const text = plainThought(last.text).trim();
  return text === "" ? undefined : text;
}

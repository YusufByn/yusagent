// yusAgent (YA-10, ticket 48, réflexion visible, §21) : début et fin d'un bloc de réflexion (`_yus/thinking`,
// `crates/pa-daemon/src/acp/ya_thinking.rs`), avec ou sans texte ; le bloc en cours, dont le texte défile
// pendant le tour ; le texte brut, sans les marques Markdown (Q-R5).
// SQUELETTE (tests rouges) : les fonctions ne rendent encore rien.
import type { Turn } from "./turn-state";

export const THINKING_META = "_yus/thinking";

/** Le bord d'un bloc de réflexion qu'une mise à jour porte, ou undefined. */
export function thinkingEdge(_meta: unknown): "start" | "end" | undefined {
  return undefined;
}

/** Le texte d'une réflexion sans ses marques Markdown : `**`, `__`, `*`, `_` autour d'un mot, `` ` ``, `#` de titre. */
export function plainThought(text: string): string {
  return text;
}

/** Le texte du bloc de réflexion en cours d'un tour qui tourne, s'il en a un ; sinon undefined. */
export function liveThought(_turn: Turn): string | undefined {
  return undefined;
}

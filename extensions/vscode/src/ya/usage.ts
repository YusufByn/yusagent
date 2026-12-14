// yusAgent (ticket 48, PR D, §20) : les jetons de chaque requête au modèle, tels que le fournisseur les
// renvoie (`_yus/usage` du pont, une trame par réponse) ; leur somme par tour pour la ligne de bilan, et la
// dernière requête pour la ligne sous la saisie. Rien n'est estimé.
// SQUELETTE (tests rouges) : les fonctions ne rendent encore rien.

import type { RequestUsage } from "../protocol";

export type { RequestUsage };

/** La clé `_meta` de la trame du pont (`crates/pa-daemon/src/acp/ya_usage.rs`). */
export const USAGE_META = "_yus/usage";

/** Les jetons d'un tour : envoyés (entrée des requêtes, cache compris), reçus, requêtes, part lue du cache (0 à 1). */
export type TurnTokens = { sent: number; received: number; requests: number; cache?: number };

/** La ligne sous la saisie : le contexte de la dernière requête. */
export type ContextLine = { used: number; window: number; share?: number; cache?: number };

/** La trame `_yus/usage` d'une mise à jour, ou undefined. */
export function requestUsage(_meta: unknown): RequestUsage | undefined {
  return undefined;
}

/** L'entrée d'une requête : `input` + `cacheRead` + `cacheWrite`. */
export function sentBy(_usage: RequestUsage): number {
  return 0;
}

/** La somme d'un tour ; undefined sans requête, ou si une réponse a été arrêtée ou a fini en erreur (Q-D2). */
export function turnTokens(_requests: RequestUsage[] | undefined): TurnTokens | undefined {
  return undefined;
}

/** « 950 », « 1.2k », « 61k », « 370k », « 1M », « 1.2M ». */
export function tokenCount(_count: number): string {
  return "";
}

/** La part du bilan : « 378k↑ 1.2k↓ · cache 97% » ; sans cache pour un fournisseur qui ne le renvoie pas. */
export function tallyText(_tokens: TurnTokens): string {
  return "";
}

/** Son infobulle : « 378,100 tokens sent over 3 requests, 1,220 received; 97% read from the cache ». */
export function tallyTip(_tokens: TurnTokens): string {
  return "";
}

/** Le contexte de la dernière requête. */
export function contextLine(_last: RequestUsage): ContextLine {
  return { used: 0, window: 0 };
}

/** « 37% · 370k/1M » ; « 370k » si la fenêtre est inconnue. */
export function contextText(_line: ContextLine): string {
  return "";
}

/** Un pourcentage de cache, arrondi vers le bas : 100 % seulement si tout a été lu du cache. */
export function cachePercent(_share: number): string {
  return "";
}

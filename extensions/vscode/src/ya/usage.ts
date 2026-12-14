// yusAgent (ticket 48, PR D, §20) : les jetons de chaque requête au modèle, tels que le fournisseur les
// renvoie (`_yus/usage` du pont, une trame par réponse) ; leur somme par tour pour la ligne de bilan, et la
// dernière requête pour la ligne sous la saisie. Rien n'est estimé.

import type { RequestUsage } from "../protocol";

export type { RequestUsage };

/** La clé `_meta` de la trame du pont (`crates/pa-daemon/src/acp/ya_usage.rs`). */
export const USAGE_META = "_yus/usage";

/** Les jetons d'un tour : envoyés (entrée des requêtes, cache compris), reçus, requêtes, part lue du cache (0 à 1). */
export type TurnTokens = { sent: number; received: number; requests: number; cache?: number };

/** La ligne sous la saisie : le contexte de la dernière requête. */
export type ContextLine = { used: number; window: number; share?: number; cache?: number };

/** La trame `_yus/usage` d'une mise à jour, ou undefined. */
export function requestUsage(meta: unknown): RequestUsage | undefined {
  const raw = (meta as Record<string, unknown> | null | undefined)?.[USAGE_META] as Record<string, unknown> | null | undefined;
  if (!raw || typeof raw !== "object") return undefined;
  const counts = [raw.input, raw.output, raw.cacheRead, raw.cacheWrite];
  if (!counts.every((count) => typeof count === "number" && Number.isFinite(count) && count >= 0)) return undefined;
  return {
    input: raw.input as number,
    output: raw.output as number,
    cacheRead: raw.cacheRead as number,
    cacheWrite: raw.cacheWrite as number,
    cache: raw.cache !== false,
    window: typeof raw.window === "number" && raw.window > 0 ? raw.window : 0,
    ...(typeof raw.stopReason === "string" && { stopReason: raw.stopReason }),
  };
}

/** L'entrée d'une requête : `input` + `cacheRead` + `cacheWrite`. */
export function sentBy(usage: RequestUsage): number {
  return usage.input + usage.cacheRead + usage.cacheWrite;
}

/** Une réponse arrêtée ou en erreur : ses chiffres sont partiels (Q-D2). */
const PARTIAL = new Set(["aborted", "error"]);

/** La somme d'un tour ; undefined sans requête, ou si une réponse a été arrêtée ou a fini en erreur (Q-D2). */
export function turnTokens(requests: RequestUsage[] | undefined): TurnTokens | undefined {
  if (!requests?.length || requests.some((usage) => usage.stopReason !== undefined && PARTIAL.has(usage.stopReason))) return undefined;
  const sent = requests.reduce((sum, usage) => sum + sentBy(usage), 0);
  const received = requests.reduce((sum, usage) => sum + usage.output, 0);
  const read = requests.reduce((sum, usage) => sum + usage.cacheRead, 0);
  const cache = requests.every((usage) => usage.cache) && sent > 0 ? read / sent : undefined;
  return { sent, received, requests: requests.length, ...(cache !== undefined && { cache }) };
}

/** « 950 », « 1.2k », « 61k », « 370k », « 1M », « 1.2M ». */
export function tokenCount(count: number): string {
  const short = (value: number, unit: string) => {
    const rounded = value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
    return `${rounded}${unit}`;
  };
  if (count < 1000) return String(count);
  if (count < 999_500) return short(count / 1000, "k");
  return short(count / 1_000_000, "M");
}

/** Un pourcentage de cache, arrondi vers le bas : 100 % seulement si tout a été lu du cache. */
export function cachePercent(share: number): string {
  return `${Math.floor(share * 100 + 1e-9)}%`;
}

/** La part du bilan : « 378k↑ 1.2k↓ · cache 97% » ; sans cache pour un fournisseur qui ne le renvoie pas. */
export function tallyText(tokens: TurnTokens): string {
  const counts = `${tokenCount(tokens.sent)}↑ ${tokenCount(tokens.received)}↓`;
  return tokens.cache === undefined ? counts : `${counts} · cache ${cachePercent(tokens.cache)}`;
}

/** Son infobulle : « 378,100 tokens sent over 3 requests, 1,220 received; 97% read from the cache ». */
export function tallyTip(tokens: TurnTokens): string {
  const n = (count: number) => count.toLocaleString("en-US");
  const over = `${n(tokens.sent)} tokens sent over ${tokens.requests} request${tokens.requests === 1 ? "" : "s"}, ${n(tokens.received)} received`;
  return tokens.cache === undefined ? over : `${over}; ${cachePercent(tokens.cache)} read from the cache`;
}

/** Le contexte de la dernière requête. */
export function contextLine(last: RequestUsage): ContextLine {
  const used = sentBy(last);
  return {
    used,
    window: last.window,
    ...(last.window > 0 && { share: Math.min(1, used / last.window) }),
    ...(last.cache && used > 0 && { cache: last.cacheRead / used }),
  };
}

/** « 37% · 370k/1M » ; « 370k » si la fenêtre est inconnue. */
export function contextText(line: ContextLine): string {
  if (line.share === undefined) return tokenCount(line.used);
  return `${Math.round(line.share * 100)}% · ${tokenCount(line.used)}/${tokenCount(line.window)}`;
}

/** L'infobulle du contexte : « Context: 370k of 1M tokens used by the last request. » */
export function contextTip(line: ContextLine): string {
  const of = line.share === undefined ? "" : ` of ${tokenCount(line.window)}`;
  return `Context: ${tokenCount(line.used)}${of} tokens used by the last request.`;
}

/** L'infobulle du cache : « Read from the cache: 366,300 of the 370,000 tokens of the last request. » */
export function cacheTip(last: RequestUsage): string {
  const n = (count: number) => count.toLocaleString("en-US");
  return `Read from the cache: ${n(last.cacheRead)} of the ${n(sentBy(last))} tokens of the last request.`;
}

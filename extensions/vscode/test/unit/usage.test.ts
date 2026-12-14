// yusAgent (ticket 48, PR D, §20) : jetons et cache par tour, et la dernière requête (`src/ya/usage.ts`).

import assert from "node:assert/strict";
import { test } from "node:test";

import { cachePercent, contextLine, contextText, requestUsage, sentBy, tallyText, tallyTip, tokenCount, turnTokens, type RequestUsage } from "../../src/ya/usage";

const request = (input: number, cacheRead: number, cacheWrite: number, output: number, more: Partial<RequestUsage> = {}): RequestUsage => ({
  input,
  output,
  cacheRead,
  cacheWrite,
  cache: true,
  window: 1_000_000,
  stopReason: "toolUse",
  ...more,
});

// Les trois requêtes du scénario « jetons » de l'agent factice.
const THREE = [request(1000, 0, 3000, 50), request(200, 3800, 100, 20), request(2700, 366300, 1000, 1150, { stopReason: "stop" })];

test("requestUsage : la trame `_yus/usage` du pont, ou rien", () => {
  const meta = { "_yus/usage": { input: 10, output: 2, cacheRead: 5, cacheWrite: 1, cache: true, window: 200000, stopReason: "stop" } };
  assert.deepEqual(requestUsage(meta), { input: 10, output: 2, cacheRead: 5, cacheWrite: 1, cache: true, window: 200000, stopReason: "stop" });
  assert.deepEqual(requestUsage({ "_yus/usage": { input: 10, output: 2, cacheRead: 0, cacheWrite: 0, cache: false, window: 0 } })?.cache, false);
  for (const bad of [undefined, null, {}, { "_yus/usage": null }, { "_yus/usage": { input: "10" } }, { "_yus/notice": {} }]) {
    assert.equal(requestUsage(bad), undefined, JSON.stringify(bad));
  }
});

test("turnTokens : ↑ la somme des entrées (input + cacheRead + cacheWrite) de toutes les requêtes du tour, ↓ la somme des sorties", () => {
  assert.equal(sentBy(THREE[1]), 4100);
  const tokens = turnTokens(THREE);
  assert.ok(tokens);
  assert.equal(tokens.sent, 378100);
  assert.equal(tokens.received, 1220);
  assert.equal(tokens.requests, 3);
  assert.ok(Math.abs((tokens.cache ?? -1) - 370100 / 378100) < 1e-9, `cache : Σ cacheRead / Σ entrées (${tokens.cache})`);
});

test("turnTokens : rien sans requête, ni pour un tour avec une réponse arrêtée ou en erreur (Q-D2)", () => {
  assert.equal(turnTokens(undefined), undefined);
  assert.equal(turnTokens([]), undefined);
  assert.equal(turnTokens([THREE[0], request(10, 0, 0, 1, { stopReason: "aborted" })]), undefined);
  assert.equal(turnTokens([THREE[0], request(10, 0, 0, 1, { stopReason: "error" })]), undefined);
});

test("turnTokens (Q-D4) : un fournisseur qui renvoie le cache donne 0 % quand rien n'est lu ; un de la liste du pont (Mistral), pas de cache", () => {
  const miss = turnTokens([request(4000, 0, 0, 50), request(4100, 0, 0, 20, { stopReason: "stop" })]);
  assert.equal(miss?.cache, 0, "un miss se voit");
  assert.equal(tallyText(miss!), "8.1k↑ 70↓ · cache 0%");
  const never = turnTokens(THREE.map((usage) => ({ ...usage, cache: false })));
  assert.equal(never?.cache, undefined, "pas de part de cache");
  assert.equal(tallyText(never!), "378k↑ 1.2k↓");
});

test("tokenCount : 950, 1.2k, 4.1k, 61k, 370k, 1M, 1.2M", () => {
  const cases: [number, string][] = [
    [0, "0"],
    [950, "950"],
    [1000, "1k"],
    [1220, "1.2k"],
    [4050, "4.1k"],
    [8100, "8.1k"],
    [61_000, "61k"],
    [378_100, "378k"],
    [999_600, "1M"],
    [1_000_000, "1M"],
    [1_200_000, "1.2M"],
  ];
  for (const [count, text] of cases) assert.equal(tokenCount(count), text, String(count));
});

test("tallyText et tallyTip : « 378k↑ 1.2k↓ · cache 97% », infobulle « sent over 3 requests »", () => {
  const tokens = turnTokens(THREE)!;
  assert.equal(tallyText(tokens), "378k↑ 1.2k↓ · cache 97%");
  assert.equal(tallyTip(tokens), "378,100 tokens sent over 3 requests, 1,220 received; 97% read from the cache");
  const one = turnTokens([request(950, 0, 0, 12, { cache: false, stopReason: "stop" })])!;
  assert.equal(tallyTip(one), "950 tokens sent over 1 request, 12 received");
});

test("cachePercent : arrondi vers le bas, 100 % seulement si tout est lu du cache", () => {
  assert.equal(cachePercent(0.9988), "99%");
  assert.equal(cachePercent(1), "100%");
  assert.equal(cachePercent(0), "0%");
  assert.equal(cachePercent(0.469), "46%");
});

test("contextLine et contextText : la dernière requête sur la fenêtre de son modèle ; sans fenêtre, le nombre seul", () => {
  const line = contextLine(THREE[2]);
  assert.equal(line.used, 370000);
  assert.equal(line.window, 1_000_000);
  assert.ok(Math.abs((line.share ?? -1) - 0.37) < 1e-9);
  assert.ok(Math.abs((line.cache ?? -1) - 366300 / 370000) < 1e-9);
  assert.equal(contextText(line), "37% · 370k/1M");
  const unknown = contextLine({ ...THREE[2], window: 0 });
  assert.equal(unknown.share, undefined);
  assert.equal(contextText(unknown), "370k");
  assert.equal(contextLine({ ...THREE[2], cache: false }).cache, undefined, "pas de cache pour un fournisseur de la liste");
  assert.equal(contextLine(request(4100, 0, 0, 20)).cache, 0, "un miss : 0");
  assert.equal(contextText(contextLine(request(200, 3800, 100, 20, { window: 200_000 }))), "2% · 4.1k/200k");
});

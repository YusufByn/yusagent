// yusAgent (YA-10, ticket 48, §22.9 et décisions du 14/12) : les modèles favoris. Le réglage
// `yusagent.favoriteModels` ne garde que les changements de l'utilisateur (ajouts, retraits) par
// rapport aux défauts du fork (Q-F1) ; le sélecteur montre les favoris groupés par fournisseur, et
// toujours le modèle actif.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { ModelChoice } from "../../src/protocol";
import {
  DEFAULT_FAVORITES,
  favoriteGroups,
  favoriteKeys,
  NO_CHANGES,
  readFavoriteChanges,
  shownName,
  toggleFavorite,
} from "../../src/ya/favorites";

/** La liste finale du compte rendu (Q-F2) : le dernier modèle de chaque famille, catalogue du 14/12. */
const FINAL = [
  "anthropic/claude-haiku-5-5",
  "anthropic/claude-fable-5-2",
  "anthropic/claude-opus-5-5",
  "anthropic/claude-sonnet-5-5",
  "openai-codex/gpt-6.2-sol",
  "openai-codex/gpt-6.2-astra",
  "openai-codex/gpt-6.1-terra",
  "openai-codex/gpt-6-luna",
  "openai/gpt-6.2-sol",
  "openai/gpt-6.2-astra",
  "openai/gpt-6.1-terra",
  "openai/gpt-6-luna",
  "github-copilot/claude-opus-5.5",
  "github-copilot/claude-sonnet-5.5",
  "github-copilot/claude-haiku-5.5",
  "github-copilot/claude-fable-5.2",
  "github-copilot/gpt-6.2-sol",
  "github-copilot/gpt-6.2-astra",
  "google/gemini-4-argon",
  "google/gemini-4-carbon",
  "google/gemini-4-hydrogen",
  "google/gemini-4-neon",
  "google/gemini-3.8-flash",
  "mistral/mistral-large-4",
  "mistral/mistral-medium-3.5",
  "mistral/devstral-2512",
  "deepseek/deepseek-v4-pro",
  "deepseek/deepseek-v4-flash",
  "moonshotai/kimi-k3.1-pro",
  "moonshotai/kimi-k3",
  "kimi-coding/k3.1-pro",
  "kimi-coding/kimi-for-coding",
  "xai/grok-4.7",
  "xai/grok-build-0.1",
  "zai/glm-5.3",
  "zai/glm-5.3-flash",
  "openrouter/~anthropic/claude-opus-latest",
  "openrouter/~anthropic/claude-sonnet-latest",
  "openrouter/~openai/gpt-latest",
  "openrouter/~google/gemini-pro-latest",
];

test("Q-F2 : les favoris par défaut sont la liste explicite du fork ; pour Anthropic, celle de Yusuf", () => {
  assert.deepEqual(
    DEFAULT_FAVORITES.filter((key) => key.startsWith("anthropic/")),
    ["anthropic/claude-haiku-5-5", "anthropic/claude-fable-5-2", "anthropic/claude-opus-5-5", "anthropic/claude-sonnet-5-5"],
  );
  assert.deepEqual([...DEFAULT_FAVORITES], FINAL);
});

test("Q-F1 : sans changement, les favoris sont les défauts ; les ajouts s'y joignent, les retraits en sortent", () => {
  const defaults = ["a/1", "a/2", "b/1"];
  assert.deepEqual([...favoriteKeys(NO_CHANGES, defaults)].sort(), defaults);
  assert.deepEqual([...favoriteKeys({ added: ["c/9"], removed: ["a/2"] }, defaults)].sort(), ["a/1", "b/1", "c/9"]);
});

test("Q-F1 : une étoile ne garde que le changement, jamais la liste entière", () => {
  const defaults = ["a/1", "a/2"];
  let changes = toggleFavorite(NO_CHANGES, "c/9", true, defaults);
  assert.deepEqual(changes, { added: ["c/9"], removed: [] }, "ajout d'un modèle hors défauts");
  changes = toggleFavorite(changes, "a/1", false, defaults);
  assert.deepEqual(changes, { added: ["c/9"], removed: ["a/1"] }, "retrait d'un défaut");
  changes = toggleFavorite(changes, "a/1", true, defaults);
  assert.deepEqual(changes, { added: ["c/9"], removed: [] }, "un défaut remis : son retrait s'efface, rien n'est ajouté");
  changes = toggleFavorite(changes, "c/9", false, defaults);
  assert.deepEqual(changes, NO_CHANGES, "l'ajout retiré : plus aucun changement");
  assert.deepEqual(toggleFavorite(NO_CHANGES, "a/2", true, defaults), NO_CHANGES, "un défaut déjà favori : rien à garder");
});

test("Q-F1 : un défaut ajouté par une version suivante apparaît chez un utilisateur qui a retiré un autre modèle", () => {
  const before = ["a/1", "a/2"];
  const changes = toggleFavorite(NO_CHANGES, "a/1", false, before);
  assert.deepEqual([...favoriteKeys(changes, before)], ["a/2"]);
  const after = ["a/1", "a/2", "a/3"];
  assert.deepEqual([...favoriteKeys(changes, after)].sort(), ["a/2", "a/3"], "a/3, nouveau défaut, est là ; a/1 reste retiré");
});

test("Q-F1 : le réglage lu tel que VS Code le rend ; une valeur invalide vaut « aucun changement »", () => {
  assert.deepEqual(readFavoriteChanges(undefined), NO_CHANGES);
  assert.deepEqual(readFavoriteChanges("x"), NO_CHANGES);
  assert.deepEqual(readFavoriteChanges({ added: "a/1" }), NO_CHANGES);
  assert.deepEqual(readFavoriteChanges({ added: ["a/1", 3, "a/1", ""], removed: ["b/2"] }), { added: ["a/1"], removed: ["b/2"] });
});

function model(provider: string, id: string, name = id): ModelChoice {
  return { value: JSON.stringify([provider, id]), id, name: `${name} (${provider})`, provider, contextWindow: 0, input: [] };
}

test("§22.9 : favoris groupés par fournisseur ; le modèle actif gardé, son groupe en tête ; un serveur local montré en entier", () => {
  const choices = [
    model("capture", "model-a"),
    model("openai-codex", "gpt-5.1"),
    model("openai-codex", "gpt-6.2-sol"),
    model("anthropic", "claude-opus-4-5"),
    model("anthropic", "claude-opus-5-5"),
    model("ollama", "qwen3"),
    model("ollama", "llama4"),
  ];
  const favorites = new Set(["anthropic/claude-opus-5-5", "openai-codex/gpt-6.2-sol", "anthropic/claude-gone"]);
  const names: Record<string, string> = { anthropic: "Anthropic", "openai-codex": "ChatGPT Plus/Pro", ollama: "Ollama", capture: "Capture" };
  const groups = favoriteGroups(choices, {
    favorites,
    current: choices[1],
    isLocal: (provider) => provider === "ollama",
    nameOf: (provider) => names[provider] ?? provider,
  });
  assert.deepEqual(
    groups.map((group) => [group.provider, group.choices.map((choice) => choice.id)]),
    [
      ["openai-codex", ["gpt-5.1", "gpt-6.2-sol"]],
      ["anthropic", ["claude-opus-5-5"]],
      ["ollama", ["qwen3", "llama4"]],
    ],
    "le groupe du modèle actif d'abord, puis par nom ; l'ordre du catalogue dans chaque groupe ; Capture, sans favori, absent ; un favori absent du catalogue ignoré",
  );
});

test("§22.9 : le nom montré perd le suffixe « (fournisseur) » du pont, seulement s'il nomme ce fournisseur", () => {
  assert.equal(shownName({ name: "Claude Opus 5.5 (anthropic)", provider: "anthropic" }), "Claude Opus 5.5");
  assert.equal(shownName({ name: "Model (beta)", provider: "capture" }), "Model (beta)");
  assert.equal(shownName({ name: "Model A", provider: "capture" }), "Model A");
});

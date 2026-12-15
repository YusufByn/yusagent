// yusAgent (YA-10, ticket 48, §22.9 et décisions du 14/12) : les modèles favoris du sélecteur.
// - Défauts : une liste explicite du fork, le dernier modèle de chaque famille du catalogue du 14/12
//   (Q-F2) ; pour Anthropic, la liste de Yusuf ; pour OpenRouter, les alias `~…-latest`.
// - Réglage VS Code `yusagent.favoriteModels` : seulement les changements de l'utilisateur, ajouts et
//   retraits par rapport aux défauts (Q-F1). Un défaut ajouté par une version suivante arrive donc
//   aussi chez qui a déjà changé ses favoris.
// - Clé d'un modèle : `fournisseur/id`, celle du réglage `auxiliaryModel` (`webview/Settings.tsx`).
import type { ModelChoice } from "../protocol";

export type FavoriteChanges = { added: string[]; removed: string[] };

export const NO_CHANGES: FavoriteChanges = { added: [], removed: [] };

export const DEFAULT_FAVORITES: readonly string[] = [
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

export function modelKey(choice: Pick<ModelChoice, "provider" | "id">): string {
  return `${choice.provider}/${choice.id}`;
}

function keys(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return [...new Set(value.filter((key): key is string => typeof key === "string" && key !== ""))];
}

/** Le réglage tel que VS Code le rend ; une valeur qui n'a pas la forme attendue vaut « aucun changement ». */
export function readFavoriteChanges(value: unknown): FavoriteChanges {
  if (typeof value !== "object" || value === null) return NO_CHANGES;
  const { added, removed } = value as Record<string, unknown>;
  const read = { added: keys(added ?? []), removed: keys(removed ?? []) };
  return read.added && read.removed ? { added: read.added, removed: read.removed } : NO_CHANGES;
}

/** Les favoris : les défauts moins les retraits, plus les ajouts. */
export function favoriteKeys(changes: FavoriteChanges, defaults: readonly string[] = DEFAULT_FAVORITES): Set<string> {
  const removed = new Set(changes.removed);
  return new Set([...defaults.filter((key) => !removed.has(key)), ...changes.added]);
}

/** Les changements après une étoile : seulement l'écart aux défauts, jamais la liste entière. */
export function toggleFavorite(
  changes: FavoriteChanges,
  key: string,
  on: boolean,
  defaults: readonly string[] = DEFAULT_FAVORITES,
): FavoriteChanges {
  const isDefault = defaults.includes(key);
  const added = changes.added.filter((each) => each !== key);
  const removed = changes.removed.filter((each) => each !== key);
  if (on && !isDefault) added.push(key);
  if (!on && isDefault) removed.push(key);
  return { added, removed };
}

export type FavoriteGroup<T> = { provider: string; choices: T[] };

/**
 * Les modèles du sélecteur, groupés par fournisseur : les favoris présents au catalogue, le modèle
 * actif même s'il n'en est pas un, et tous ceux d'un serveur local (ajoutés par l'utilisateur). Le
 * groupe du modèle actif d'abord, puis par nom de fournisseur ; l'ordre du catalogue dans un groupe.
 */
export function favoriteGroups<T extends Pick<ModelChoice, "provider" | "id">>(
  choices: readonly T[],
  {
    favorites,
    current,
    isLocal,
    nameOf,
  }: {
    favorites: ReadonlySet<string>;
    current?: T;
    isLocal: (provider: string) => boolean;
    nameOf: (provider: string) => string;
  },
): FavoriteGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const choice of choices) {
    if (choice !== current && !favorites.has(modelKey(choice)) && !isLocal(choice.provider)) continue;
    const group = groups.get(choice.provider) ?? [];
    group.push(choice);
    groups.set(choice.provider, group);
  }
  const first = current?.provider;
  return [...groups]
    .map(([provider, members]) => ({ provider, choices: members }))
    .sort((a, b) => {
      if (a.provider === first) return -1;
      if (b.provider === first) return 1;
      return nameOf(a.provider).localeCompare(nameOf(b.provider)) || a.provider.localeCompare(b.provider);
    });
}

/** Le nom du modèle sans le suffixe « (fournisseur) » du pont (`config_options.rs`), redondant à l'écran. */
export function shownName(choice: Pick<ModelChoice, "name" | "provider">): string {
  const suffix = ` (${choice.provider})`;
  return choice.name.endsWith(suffix) ? choice.name.slice(0, -suffix.length) : choice.name;
}

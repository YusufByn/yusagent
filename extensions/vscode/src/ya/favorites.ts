// yusAgent (YA-10, ticket 48, §22.9) : modèles favoris. Bouchon du test rouge.
import type { ModelChoice } from "../protocol";

export type FavoriteChanges = { added: string[]; removed: string[] };

export const NO_CHANGES: FavoriteChanges = { added: [], removed: [] };

export const DEFAULT_FAVORITES: readonly string[] = [];

export function modelKey(choice: Pick<ModelChoice, "provider" | "id">): string {
  return `${choice.provider}/${choice.id}`;
}

export function readFavoriteChanges(_value: unknown): FavoriteChanges {
  return NO_CHANGES;
}

export function favoriteKeys(_changes: FavoriteChanges, _defaults: readonly string[] = DEFAULT_FAVORITES): Set<string> {
  return new Set();
}

export function toggleFavorite(
  changes: FavoriteChanges,
  _key: string,
  _on: boolean,
  _defaults: readonly string[] = DEFAULT_FAVORITES,
): FavoriteChanges {
  return changes;
}

export type FavoriteGroup<T> = { provider: string; choices: T[] };

export function favoriteGroups<T extends Pick<ModelChoice, "provider" | "id">>(
  _choices: readonly T[],
  _options: {
    favorites: ReadonlySet<string>;
    current?: T;
    isLocal: (provider: string) => boolean;
    nameOf: (provider: string) => string;
  },
): FavoriteGroup<T>[] {
  return [];
}

export function shownName(choice: Pick<ModelChoice, "name" | "provider">): string {
  return choice.name;
}

// yusAgent (YA-10, ticket 48, §22.9) : les favoris dans la page. L'hôte envoie les changements de
// l'utilisateur (`yaFavorites`, réglage `yusagent.favoriteModels`) ; une étoile les change tout de
// suite à l'écran et part à l'hôte (`yaFavorite`), qui écrit le réglage puis renvoie sa valeur.
import { useSyncExternalStore } from "react";

import { favoriteKeys, NO_CHANGES, toggleFavorite, type FavoriteChanges } from "../src/ya/favorites";
import { onHostMessage, post } from "./vscode";

let changes: FavoriteChanges = NO_CHANGES;
let keys: ReadonlySet<string> = favoriteKeys(changes);
const listeners = new Set<() => void>();

function update(next: FavoriteChanges): void {
  changes = next;
  keys = favoriteKeys(changes);
  for (const listener of listeners) listener();
}

onHostMessage((message) => {
  if (message.type === "yaFavorites") update(message.changes);
});

/** Les clés `fournisseur/id` des favoris. */
export function useFavorites(): ReadonlySet<string> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => keys,
  );
}

export function setFavorite(key: string, on: boolean): void {
  update(toggleFavorite(changes, key, on));
  post({ type: "yaFavorite", key, on });
}

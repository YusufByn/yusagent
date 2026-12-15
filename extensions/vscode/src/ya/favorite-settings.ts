// yusAgent (YA-10, ticket 48, §22.9, Q-F1) : le réglage VS Code `yusagent.favoriteModels`, côté hôte.
// Il ne garde que les changements de l'utilisateur par rapport aux défauts (`src/ya/favorites.ts`) ;
// sans changement, il est retiré. Réglage utilisateur seulement (portée `application`).
import * as vscode from "vscode";

import { readFavoriteChanges, toggleFavorite, type FavoriteChanges } from "./favorites";

const SECTION = "yusagent";
const KEY = "favoriteModels";

export class FavoriteSettings {
  private readonly listeners = new Set<() => void>();
  /** Les écritures, une après l'autre : deux étoiles rapprochées ne perdent pas la première. */
  private writes: Promise<void> = Promise.resolve();

  constructor() {
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration(`${SECTION}.${KEY}`)) return;
      for (const listener of this.listeners) listener();
    });
  }

  get current(): FavoriteChanges {
    return readFavoriteChanges(vscode.workspace.getConfiguration(SECTION).get(KEY));
  }

  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  /** Une étoile ; rejetée si le réglage n'a pas pu être écrit (les suivantes partent quand même). */
  toggle(key: string, on: boolean): Promise<void> {
    const write = this.writes.then(async () => {
      const next = toggleFavorite(this.current, key, on);
      const value = next.added.length || next.removed.length ? next : undefined;
      await vscode.workspace.getConfiguration(SECTION).update(KEY, value, vscode.ConfigurationTarget.Global);
    });
    this.writes = write.catch(() => undefined);
    return write;
  }
}

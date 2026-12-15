// yusAgent (YA-10, ticket 48, finitions §23.2, Q-FI1) : le menu « … » de l'en-tête, Providers et Settings.
// Comme le menu de l'historique : `Popover` (Échap ou un clic dehors le ferment), ↑ ↓ d'une entrée à
// l'autre, ⏎ ou espace l'ouvrent (boutons). Le focus part sur la première entrée et revient à « … » à Échap.
import { useEffect, useRef, type RefObject } from "react";

import { Popover } from "./Popover";

export type MoreEntry = { label: string; hidden: boolean; disabled: boolean; run: () => void };

export function MoreMenu({
  entries,
  trigger,
  onClose,
}: {
  entries: MoreEntry[];
  trigger: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const items = () => Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    items()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        trigger.current?.focus();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const rows = items();
      if (rows.length === 0) return;
      event.preventDefault();
      const at = rows.indexOf(document.activeElement as HTMLButtonElement);
      const step = event.key === "ArrowDown" ? 1 : rows.length - 1;
      rows[at < 0 ? 0 : (at + step) % rows.length].focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [trigger]);
  return (
    <Popover className="menu more-menu" trigger="more" onClose={onClose}>
      <div role="menu" aria-label="More" ref={list}>
        {entries
          .filter((entry) => !entry.hidden)
          .map((entry) => (
            <button
              key={entry.label}
              className="menu-row"
              type="button"
              role="menuitem"
              disabled={entry.disabled}
              onClick={() => {
                onClose();
                entry.run();
              }}
            >
              <span className="menu-row-name">{entry.label}</span>
            </button>
          ))}
      </div>
    </Popover>
  );
}

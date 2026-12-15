import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ModelChoice, Provider } from "../src/protocol";
import { favoriteGroups, modelKey, shownName } from "../src/ya/favorites";
import { IconBack, IconCheck, IconImage, IconSearch, IconStar, IconText } from "./icons";
import { ProviderAvatar, ProviderLogo } from "./logos";
import { setFavorite, useFavorites } from "./ya-favorites";

/**
 * The models with a search, each with its provider's mark and name; the
 * selected model's provider first, then by provider. `keyOf` names a model
 * the way the caller stores it. With `none`, a first row picks no model.
 * With `checked`, several are checked instead: a pick checks or unchecks.
 *
 * yusAgent (ticket 48, §22.9) : d'abord les favoris (`src/ya/favorites.ts`), groupés par fournisseur
 * sous son glyphe et son nom (le glyphe aussi sur chaque ligne, contrôle du 14/12), le modèle choisi
 * toujours compris, puis « All models… » : tout le
 * catalogue, une étoile par ligne pour ajouter ou retirer un favori ; « Favorites » ou Échap y
 * reviennent. Une recherche cherche dans tout le catalogue.
 */
export function ModelList({
  choices,
  selected,
  checked,
  keyOf,
  providers,
  none,
  autoFocus = true,
  onPick,
}: {
  choices: ModelChoice[];
  selected: string | null;
  checked?: ReadonlySet<string>;
  keyOf: (choice: ModelChoice) => string;
  providers: Provider[];
  /** The label of the row that picks no model. */
  none?: string;
  autoFocus?: boolean;
  /** `null`: the `none` row. */
  onPick: (choice: ModelChoice | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const favorites = useFavorites();
  const current = choices.find((choice) => keyOf(choice) === selected);
  const searching = query.trim() !== "";
  // Le catalogue, avec les étoiles, dans « All models… » et pendant une recherche ; sinon les favoris.
  const listing = all || searching;
  const entries: Entry[] = none !== undefined && !searching ? [{ kind: "none" }] : [];
  if (listing) {
    for (const row of matching(choices, query, providers, current?.provider)) entries.push({ kind: "model", row });
  } else {
    const nameOf = (provider: string) => providerName(providers, provider);
    const local = (provider: string) => isLocal(providers, provider);
    for (const group of favoriteGroups(choices, { favorites, current, isLocal: local, nameOf })) {
      entries.push({ kind: "head", provider: group.provider, name: nameOf(group.provider), local: local(group.provider) });
      for (const choice of group.choices) entries.push({ kind: "model", row: rowOf(choice, providers) });
    }
    entries.push({ kind: "all" });
  }
  const rows = entries.filter((entry) => entry.kind !== "head");
  const isSelected = (entry: Entry) => {
    if (entry.kind === "model") return checked ? checked.has(keyOf(entry.row.choice)) : keyOf(entry.row.choice) === selected;
    return entry.kind === "none" && !checked && selected === null;
  };
  const [active, setActive] = useState(() => Math.max(0, rows.findIndex(isSelected)));
  const list = useRef<HTMLUListElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    list.current?.querySelector(".menu-row.is-active")?.scrollIntoView({ block: "nearest" });
  }, [active, query, all]);

  /** Les favoris ou tout le catalogue ; la recherche garde le focus. */
  const show = (catalogue: boolean) => {
    setAll(catalogue);
    setActive(0);
    search.current?.focus();
  };

  // Échap dans « All models… » revient aux favoris avant que le menu ne se ferme (`Popover` l'écoute à
  // la remontée) : écouté à la descente, quel que soit l'élément qui a le focus.
  useEffect(() => {
    if (!all) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setAll(false);
      setActive(0);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [all]);

  const pick = (entry: Entry | undefined) => {
    if (!entry || entry.kind === "head") return;
    if (entry.kind === "all") show(true);
    else onPick(entry.kind === "model" ? entry.row.choice : null);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => (rows.length ? (index + step + rows.length) % rows.length : 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      pick(rows[active]);
    }
  };

  return (
    <>
      {all && (
        <button className="model-back" type="button" onClick={() => show(false)}>
          <IconBack />
          Favorites
        </button>
      )}
      <label className="search menu-search">
        <IconSearch />
        <input
          ref={search}
          className="input"
          type="search"
          placeholder="Search models"
          aria-label="Search models"
          autoFocus={autoFocus}
          spellCheck={false}
          value={query}
          onChange={(event) => {
            // A new search starts at its first result.
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      <ul className="menu-list" role="listbox" aria-label="Models" aria-multiselectable={!!checked} ref={list}>
        {entries.map((entry) => {
          if (entry.kind === "head") {
            return (
              <li key={`head:${entry.provider}`} className="model-group" role="presentation">
                <ProviderLogo provider={entry.provider} name={entry.name} local={entry.local} />
                <span className="model-group-name">{entry.name}</span>
              </li>
            );
          }
          const at = rows.indexOf(entry);
          const starred = listing && entry.kind === "model";
          const kind = entry.kind === "all" ? "model-all" : "model-row";
          return (
            <li
              key={entry.kind === "model" ? keyOf(entry.row.choice) : entry.kind}
              className={starred ? "has-star" : undefined}
              role="option"
              aria-selected={isSelected(entry)}
            >
              <button
                className={at === active ? `menu-row ${kind} is-active` : `menu-row ${kind}`}
                type="button"
                tabIndex={-1}
                onMouseMove={() => setActive(at)}
                onClick={() => pick(entry)}
              >
                {entry.kind === "model" ? (
                  <>
                    <ProviderAvatar
                      className="model-badge"
                      provider={entry.row.choice.provider}
                      name={entry.row.provider.name}
                      local={entry.row.provider.local}
                    />
                    <span className="menu-row-main">
                      <span className="model-title">
                        <span className="menu-row-name">{shownName(entry.row.choice)}</span>
                        {listing && <span className="model-provider">{entry.row.provider.name}</span>}
                      </span>
                      <Specs choice={entry.row.choice} subscription={entry.row.provider.subscription} />
                    </span>
                  </>
                ) : (
                  <span className="menu-row-main">
                    <span className="menu-row-name">{entry.kind === "all" ? "All models…" : none}</span>
                  </span>
                )}
                {entry.kind !== "all" &&
                  (checked ? (
                    <span className={isSelected(entry) ? "model-tick is-on" : "model-tick"}>
                      <IconCheck />
                    </span>
                  ) : (
                    isSelected(entry) && <IconCheck className="menu-check" />
                  ))}
              </button>
              {starred && <Star choice={entry.row.choice} on={favorites.has(modelKey(entry.row.choice))} />}
            </li>
          );
        })}
        {rows.length === 0 && <li className="menu-empty">No model matches “{query.trim()}”.</li>}
      </ul>
    </>
  );
}

/** yusAgent (ticket 48, §22.9) : l'étoile d'une ligne du catalogue ; le menu reste ouvert. */
function Star({ choice, on }: { choice: ModelChoice; on: boolean }) {
  const name = shownName(choice);
  return (
    <button
      className={on ? "model-star is-on" : "model-star"}
      type="button"
      tabIndex={-1}
      aria-pressed={on}
      aria-label={on ? `Remove ${name} from favorites` : `Add ${name} to favorites`}
      data-tip={on ? "Remove from favorites" : "Add to favorites"}
      onClick={() => setFavorite(modelKey(choice), !on)}
    >
      <IconStar />
    </button>
  );
}

/** yusAgent (ticket 48) : une ligne du menu ; `head`, l'en-tête d'un fournisseur, ne se choisit pas. */
type Entry =
  | { kind: "none" }
  | { kind: "all" }
  | { kind: "model"; row: Row }
  | { kind: "head"; provider: string; name: string; local: boolean };

/**
 * What the model is, labelled: its context window, what it reads (text,
 * images; dim when not), its price per million tokens (none on a
 * subscription, where the plan pays, nor when unknown).
 */
function Specs({ choice, subscription }: { choice: ModelChoice; subscription: boolean }) {
  const text = choice.input.length === 0 || choice.input.includes("text");
  const image = choice.input.includes("image");
  const cost = choice.cost;
  const priced = !subscription && cost && (cost.input > 0 || cost.output > 0);
  const inputs = `Input: ${[text && "text", image && "image"].filter(Boolean).join(", ")}`;
  return (
    <span className="specs">
      {choice.contextWindow > 0 && (
        <span className="spec">
          <span className="spec-label">Context</span>
          <span className="spec-value">{tokens(choice.contextWindow)}</span>
        </span>
      )}
      {/* yusAgent (ticket 48, contrôle du 14/12) : les icônes seules, en gris ; « Input: … » en infobulle et pour les lecteurs d'écran. */}
      <span className="spec spec-inputs" title={inputs}>
        <span className="ya-sr-only">{inputs}</span>
        <IconText className={text ? undefined : "is-off"} />
        <IconImage className={image ? undefined : "is-off"} />
      </span>
      {priced && (
        <span className="spec">
          <span className="spec-label">Price</span>
          <span className="spec-value">
            {dollars(cost.input)}/M in · {dollars(cost.output)}/M out
          </span>
        </span>
      )}
    </span>
  );
}

type Row = { choice: ModelChoice; provider: { name: string; subscription: boolean; local: boolean } };

function rowOf(choice: ModelChoice, providers: Provider[]): Row {
  const name = providerName(providers, choice.provider);
  return { choice, provider: { name, subscription: subscription(providers, choice.provider), local: isLocal(providers, choice.provider) } };
}

/** The models the search matches, the `first` provider's first, then by provider name. */
function matching(choices: ModelChoice[], query: string, providers: Provider[], first: string | undefined): Row[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows: Row[] = [];
  for (const choice of choices) {
    const row = rowOf(choice, providers);
    const haystack = `${choice.name} ${choice.id} ${row.provider.name}`.toLowerCase();
    if (!words.every((word) => haystack.includes(word))) continue;
    rows.push(row);
  }
  // Stable: each provider's models keep the agent's order.
  return rows.sort((a, b) => {
    if (a.choice.provider === b.choice.provider) return 0;
    if (a.choice.provider === first) return -1;
    if (b.choice.provider === first) return 1;
    return a.provider.name.localeCompare(b.provider.name) || a.choice.provider.localeCompare(b.choice.provider);
  });
}

/**
 * The connected row of the provider; Anthropic and xAI have a subscription
 * row and an API key row under the same id, the subscription first.
 */
function connectedRow(providers: Provider[], id: string): Provider | undefined {
  return providers.find((p) => p.id === id && p.connected) ?? providers.find((p) => p.id === id);
}

export function providerName(providers: Provider[], id: string): string {
  return connectedRow(providers, id)?.name ?? id;
}

/** A server on this machine, added from the providers screen or by hand. */
export function isLocal(providers: Provider[], id: string): boolean {
  return providers.some((p) => p.id === id && p.local !== undefined);
}

/** A subscription pays for the models: no price per token to show. */
function subscription(providers: Provider[], id: string): boolean {
  const row = connectedRow(providers, id);
  return row?.connected === true && row.method === "subscription";
}

/** 1000000 → `1M`, 400000 → `400K`, 1048576 → `1M`. */
export function tokens(count: number): string {
  if (count >= 1_000_000) return `${trim(count / 1_000_000, 1)}M`;
  if (count >= 1_000) return `${Math.round(count / 1_000)}K`;
  return String(count);
}

/** 4 → `$4`, 1.25 → `$1.25`, 0.075 → `$0.075`. */
function dollars(amount: number): string {
  return `$${trim(amount, amount < 1 ? 3 : 2)}`;
}

function trim(value: number, digits: number): string {
  return String(Number(value.toFixed(digits)));
}

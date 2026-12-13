import {
  memo,
  useEffect,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { ChatEntry, ChatPatch, ChatState, Thumb, TurnItem } from "../src/protocol";
import {
  IconArrowDown,
  IconChevron,
  IconCompact,
  IconFlag,
  IconRestart,
  IconVariables,
} from "./icons";
import { AuthFailure } from "./ya-auth"; // yusAgent (ticket 40)
import { ThinkingOrb } from "./ya-orb"; // yusAgent : bouchon du paquet thinking-orbs
import { useFeatures } from "./ya-features";
import { RestoreButton, RestorePanel } from "./ya-restore"; // yusAgent (ticket 43, PR 3b)
import { ViewContext } from "./ya-state"; // yusAgent (ticket 48, PR C)
import { FileRows } from "./ya-files"; // yusAgent (ticket 48, PR C2)
import { StepFold, StepLine } from "./ya-steps"; // yusAgent (ticket 48, PR C, C1 ; C2 : repli)
import { DetailsWork } from "./ya-details"; // yusAgent (ticket 48, PR C3)
import { turnSteps } from "../src/ya/steps"; // yusAgent (ticket 48, PR C, C1)
import { Markdown } from "./Markdown";
import { MentionText } from "./mentions";
import { count } from "./Usage";
import { post } from "./vscode";

type Turn = Extract<ChatEntry, { kind: "turn" }>;
type Compaction = Extract<TurnItem, { kind: "compaction" }>;

/** How close to the end the view must be to follow what streams in. */
const FOLLOW_PX = 48;
/** How long the answer may pause before the turn says again that it works. */
const QUIET_MS = 900;
/** How long an orb takes to leave once its state is over (styles.css, .orb). */
const ORB_OUT_MS = 320;
/** How long a compaction takes to land: its letters light up, its lines grow (styles.css, .compaction). */
const LANDING_MS = 1800;
/** How soon after the kernel came back its line still lands as it shows: not when the panel opens again later. */
const KERNEL_LANDS_MS = 1500;

const WAKES: Record<NonNullable<Turn["wake"]>, string> = {
  bash: "a background command ended",
  quota: "the usage limit reset",
  goal: "the goal's pause ended",
  // yusAgent (ticket 25, E2) : réveil planifié du démon.
  heartbeat: "a scheduled heartbeat came",
};

export const EMPTY_CHAT: ChatState = {
  entries: [],
  busy: false,
  queue: [],
  paused: false,
  commands: [],
  usage: null,
  goal: null,
};

/** What changed, onto the conversation; what did not change keeps its identity (and its render). */
export function applyPatch(chat: ChatState, patch: ChatPatch): ChatState {
  let entries = chat.entries;
  if (patch.heads.length > 0 || patch.items.length > 0) {
    entries = [...entries];
    const index = new Map(entries.map((entry, at) => [entry.id, at]));
    for (const head of patch.heads) {
      const at = index.get(head.id);
      const before = at === undefined ? undefined : entries[at];
      const entry: ChatEntry =
        head.kind === "turn" ? { ...head, items: before?.kind === "turn" ? before.items : [] } : head;
      if (at === undefined) index.set(head.id, entries.push(entry) - 1);
      else entries[at] = entry;
    }
    const byEntry = new Map<number, [number, TurnItem][]>();
    for (const [id, at, item] of patch.items) byEntry.set(id, [...(byEntry.get(id) ?? []), [at, item]]);
    for (const [id, changes] of byEntry) {
      const at = index.get(id);
      const entry = at === undefined ? undefined : entries[at];
      if (at === undefined || entry?.kind !== "turn") continue;
      const items = [...entry.items];
      for (const [itemAt, item] of changes) items[itemAt] = item;
      entries[at] = { ...entry, items };
    }
  }
  return {
    entries,
    busy: patch.busy,
    queue: patch.queue,
    paused: patch.paused,
    commands: patch.commands ?? chat.commands,
    usage: patch.usage === undefined ? chat.usage : patch.usage,
    goal: patch.goal === undefined ? chat.goal : patch.goal,
  };
}

/** A sent prompt goes back to the message box, to be changed and sent again. */
const edit = (id: number) => post({ type: "edit", id });

/**
 * The conversation; it follows what streams in while it is scrolled to the
 * end. While turn `editing`'s prompt is being changed, what sending it
 * would drop fades: its answer and the turns after it.
 */
export function Transcript({
  chat,
  editing,
  children,
}: {
  chat: ChatState;
  editing: number | null;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [away, setAway] = useState(false);
  const last = chat.entries.at(-1);

  // A message the user just sent brings the view back to the end.
  const sent = last?.kind === "turn" && last.prompt ? last.id : undefined;
  useLayoutEffect(() => {
    if (sent !== undefined) follow.current = true;
  }, [sent]);

  // What grows between two patches (the reasoning's window opening, a fold
  // closing) is followed too: each entry is watched for its size.
  const sizes = useRef<ResizeObserver>(undefined);
  useLayoutEffect(() => {
    const view = ref.current;
    if (!view) return;
    if (follow.current) view.scrollTop = view.scrollHeight;
    sizes.current ??= new ResizeObserver(() => {
      if (follow.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
    });
    for (const entry of view.children) sizes.current.observe(entry);
    // Its own room at the end changing (the kernel's pills coming over it) too.
    sizes.current.observe(view);
  });
  useEffect(() => () => sizes.current?.disconnect(), []);

  const onScroll = () => {
    const view = ref.current;
    if (!view) return;
    follow.current = view.scrollHeight - view.scrollTop - view.clientHeight < FOLLOW_PX;
    setAway(!follow.current);
  };

  const toEnd = () => {
    follow.current = true;
    setAway(false);
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  };

  const features = useFeatures();
  const cut = editing === null ? -1 : chat.entries.findIndex((entry) => entry.id === editing);
  const dim = (at: number) => (cut < 0 || at < cut ? undefined : at === cut ? "answer" : "all");
  return (
    <div className="transcript-shell">
      <div className="transcript" ref={ref} onScroll={onScroll}>
        {children}
        {chat.entries.map((entry, at) =>
          entry.kind === "restart" ? (
            <Restart key={entry.id} dimmed={dim(at) !== undefined} />
          ) : entry.kind === "kernel" ? (
            <KernelLine key={entry.id} restored={entry.restored} at={entry.at} dimmed={dim(at) !== undefined} />
          ) : (
            <TurnView
              key={entry.id}
              turn={entry}
              editable={!chat.busy && entry.rewindTo !== undefined && at !== cut}
              restorable={features.restore && !chat.busy && entry.rewindTo !== undefined && at !== cut}
              dim={dim(at)}
            />
          ),
        )}
      </div>
      {away && (
        <button className="icon-button to-end" type="button" aria-label="Latest" data-tip="Latest" onClick={toEnd}>
          <IconArrowDown />
        </button>
      )}
    </div>
  );
}

function Restart({ dimmed }: { dimmed: boolean }) {
  return (
    <div className={dimmed ? "restart-line is-dimmed" : "restart-line"}>
      <IconRestart />
      The agent restarted: it no longer remembers the messages above.
    </div>
  );
}

/**
 * Where the kernel came back with the conversation's variables, or could
 * not. Landing here, a light comes on (styles.css, .kernel-line): the
 * braces draw themselves, their dot lights up, then the words.
 */
function KernelLine({ restored, at, dimmed }: { restored: boolean; at: number; dimmed: boolean }) {
  const [landing] = useState(() => Date.now() - at < KERNEL_LANDS_MS);
  const words = restored ? "Python kernel restored" : "The Python kernel could not be restored";
  const classes = ["restart-line kernel-line", !restored && "is-failed", landing && "is-landing", dimmed && "is-dimmed"];
  return (
    <div className={classes.filter(Boolean).join(" ")}>
      <IconVariables className="kernel-line-logo" />
      <span className="kernel-words">
        {[...words].map((letter, i) => (
          <span key={i} className="letter" style={{ "--i": i } as CSSProperties}>
            {letter}
          </span>
        ))}
      </span>
    </div>
  );
}

/** `dim`: the turn fades while an edit would drop it, all of it or its answer only. */
const TurnView = memo(function TurnView({
  turn,
  editable,
  restorable,
  dim,
}: {
  turn: Turn;
  editable: boolean;
  /** yusAgent (ticket 43, PR 3b) : le bouton « revenir à ce message ». */
  restorable: boolean;
  dim?: "answer" | "all";
}) {
  const running = turn.state === "running";
  // yusAgent (ticket 48, PR C, C1) : en Simple, la ligne des étapes puis la réponse ; la réflexion masquée.
  const simple = useContext(ViewContext) === "simple";
  // Reasoning, a running cell, a compaction and the answer as it streams show
  // their own life; otherwise (a pause: the model writing a cell, say) the turn says it works.
  const last = turn.items.at(-1);
  const writing = useWriting(running && last?.kind === "text" ? last.text : undefined);
  const busy =
    writing ||
    (last?.kind === "thought" && last.ms === undefined) ||
    (last?.kind === "tool" && last.status === "running") ||
    // yusAgent (PR 3, défaut 3) : une cellule en attente d'accord attend l'utilisateur, pas l'agent.
    (last?.kind === "tool" && last.status === "pending") ||
    (last?.kind === "compaction" && last.state === "running");
  const working = running && !busy;
  return (
    <section className={dim ? `turn is-dimmed-${dim}` : "turn"}>
      {/* yusAgent (ticket 31) : les annonces parties avec ce tour, au-dessus de son message. */}
      {turn.notices?.map((text, at) => (
        <p key={`notice ${at}`} className="ya-turn-notice" role="note">
          {text}
        </p>
      ))}
      {turn.prompt && (
        <UserMessage
          text={turn.prompt.text}
          images={turn.prompt.images}
          onEdit={editable ? () => edit(turn.id) : undefined}
        />
      )}
      {/* yusAgent (ticket 43, PR 3b) : « revenir à ce message », puis son panneau, sous le message. */}
      {turn.prompt && turn.restore && <RestorePanel id={turn.id} preview={turn.restore} busy={!restorable} />}
      {turn.prompt && restorable && !turn.restore && <RestoreButton id={turn.id} />}
      {!turn.prompt && turn.wake && <p className="turn-wake">The agent went on by itself: {WAKES[turn.wake]}.</p>}
      {/* yusAgent (ticket 48, PR C3) : en Details, la même ligne en variante A, le code pour titre (`ya-details.tsx`). */}
      {simple ? (
        <SimpleWork turn={turn} running={running} />
      ) : (
        <DetailsWork
          turn={turn}
          running={running}
          renderItem={(at) => <Item key={at} item={turn.items[at]} streaming={running && at === turn.items.length - 1} />}
        />
      )}
      {working && (
        <p className="working-line">
          <Orb on state="breathing" />
          {/* yusAgent (ticket 43, PR 3b) : le premier instantané du dossier, jusqu'à la première mise à jour du tour. */}
          <span className="working">{turn.snapshotting ? "Taking the first snapshot of this folder…" : "Working"}</span>
        </p>
      )}
      {turn.state === "cancelled" && <p className="turn-end">Stopped</p>}
      {/* yusAgent (ticket 40, X5) : un échec d'authentification mène à l'écran Providers. */}
      {turn.state === "failed" && turn.auth && <AuthFailure turn={turn} />}
      {turn.state === "failed" && !turn.auth && turn.error && <p className="error turn-error">{turn.error}</p>}
    </section>
  );
});

/** The user's message; `onEdit`: a click on it brings it back to the message box, unless the click ended a selection. */
function UserMessage({ text, images, onEdit }: { text: string; images: Thumb[]; onEdit?: () => void }) {
  // `/goal` reads as the goal's flag.
  const goal = /^\/goal(?=\s|$)/.exec(text);
  const editable = onEdit && {
    role: "button",
    tabIndex: 0,
    "aria-label": "Edit this message",
    onClick: () => window.getSelection()?.isCollapsed !== false && onEdit(),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      onEdit();
    },
  };
  return (
    <div className={editable ? "user-message is-editable" : "user-message"} {...editable}>
      {images.length > 0 && (
        <div className="user-images">
          {images.map((image, at) => (
            <img key={at} src={image.thumb} alt={image.name} title={image.name} />
          ))}
        </div>
      )}
      {text && (
        <p className="user-text">
          {goal && (
            <span className="goal-word">
              <IconFlag />
              goal
            </span>
          )}
          <MentionText text={goal ? text.slice(goal[0].length) : text} />
        </p>
      )}
    </div>
  );
}

/** Whether `text` (the answer under way) changed within the last QUIET_MS. */
function useWriting(text: string | undefined): boolean {
  const [quiet, setQuiet] = useState(true);
  // Before the paint, so "Working" never flashes as a chunk lands.
  useLayoutEffect(() => {
    if (text === undefined) return;
    setQuiet(false);
    const timer = setTimeout(() => setQuiet(true), QUIET_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return text !== undefined && !quiet;
}

const Item = memo(function Item({ item, streaming }: { item: TurnItem; streaming: boolean }) {
  switch (item.kind) {
    case "text":
      return <Markdown text={item.text} streaming={streaming} />;
    // yusAgent (ticket 48, PR C3) : les cellules et la réflexion sont des étapes de la ligne
    // (`ya-steps.tsx`, `ya-details.tsx`) ; les anciennes cartes (`ToolCall`, `Thought`) sont retirées.
    case "thought":
    case "tool":
      return null;
    case "compaction":
      return <CompactionMark compaction={item} />;
    case "notice":
      return <p className={`notice is-${item.tone}`}>{item.text}</p>;
  }
});

/**
 * The orb beside "Thinking" and "Working" (thinking-orbs), in the cyan of
 * live things, glowing (styles.css, .orb): in while it is `on`, out softly
 * once it is not.
 */
function Orb({ on, state }: { on: boolean; state: "composing" | "breathing" }) {
  const [shown, setShown] = useState(on);
  const ink = useInk();
  useEffect(() => {
    if (on) {
      setShown(true);
      return;
    }
    const timer = setTimeout(() => setShown(false), ORB_OUT_MS);
    return () => clearTimeout(timer);
  }, [on]);
  if (!shown) return null;
  return (
    <span className={on ? "orb" : "orb is-leaving"} aria-hidden="true">
      <ThinkingOrb state={state} size={20} theme={ink.light ? "light" : "dark"} color={ink.accent} />
    </span>
  );
}

/** The panel's live colour (the cyan) and whether VS Code's theme is light, following theme changes. */
function useInk(): { accent: string; light: boolean } {
  const [ink, setInk] = useState(readInk);
  useEffect(() => {
    const observer = new MutationObserver(() => setInk(readInk()));
    observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return ink;
}

function readInk(): { accent: string; light: boolean } {
  // yusAgent (ticket 48, PR B) : la couleur du travail (`ya-tokens.css`). `--ya-accent-rgb` n'était
  // définie que sous `.ya-settings`, jamais sur `body` : l'orbe recevait `rgb()`.
  const accent = getComputedStyle(document.body).getPropertyValue("--ya-work").trim();
  const classes = document.body.classList;
  return {
    accent,
    light: classes.contains("vscode-light") || classes.contains("vscode-high-contrast-light"),
  };
}

/**
 * Where the conversation was compacted: what is above it now lives as a
 * summary. A pill, its words shining while it runs; once done, a grey line
 * on each side across the conversation. Landing here (not in a conversation
 * coming back), its words light up one after another and the lines grow out
 * of it. It opens on the summary.
 */
function CompactionMark({ compaction }: { compaction: Compaction }) {
  const { state, auto, tokensBefore, summary } = compaction;
  const done = state === "done";
  const [open, setOpen] = useState(false);
  // It lands once, done after it ran here; it comes done in a conversation coming back.
  const ran = useRef(!done);
  const [landing, setLanding] = useState(false);
  useLayoutEffect(() => {
    if (!done || !ran.current) return;
    ran.current = false;
    setLanding(true);
    const timer = setTimeout(() => setLanding(false), LANDING_MS);
    return () => clearTimeout(timer);
  }, [done]);

  if (!done) {
    return (
      <div className="compaction is-running">
        <div className="compaction-row">
          <span className="compaction-pill">
            <svg className="mini-orbit" viewBox="0 0 14 14" aria-hidden="true">
              <circle className="track" cx="7" cy="7" r="5.5" />
              <circle className="arc" cx="7" cy="7" r="5.5" strokeDasharray="9 35" />
            </svg>
            <span className="working">Compacting the conversation</span>
          </span>
        </div>
      </div>
    );
  }
  const label = auto ? "Compacted automatically" : "Compacted";
  const classes = ["compaction", "is-done", landing && "is-landing", open && "is-open"].filter(Boolean).join(" ");
  return (
    <div className={classes}>
      <div className="compaction-row">
        <span className="seam is-left" />
        <button
          className={summary ? "compaction-pill" : "compaction-pill is-still"}
          type="button"
          data-no-press
          aria-expanded={summary ? open : undefined}
          onClick={summary ? () => setOpen(!open) : undefined}
        >
          <IconCompact />
          <span className="compaction-label">
            {[...label].map((letter, at) => (
              <span key={at} className="letter" style={{ "--i": at } as CSSProperties}>
                {letter}
              </span>
            ))}
          </span>
          {tokensBefore !== undefined && (
            <span className="compaction-detail">· {count(tokensBefore)} tokens summarized</span>
          )}
          {summary && <IconChevron className="compaction-chevron" />}
        </button>
        <span className="seam is-right" />
      </div>
      {summary && (
        <div className="compaction-fold">
          <div>
            <div className="compaction-summary">
              <Markdown text={summary} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** A turn's items, each run of cells in a row gathered: anything else between two cells, a thought too, ends a run. */
/**
 * yusAgent (ticket 48, PR C, C1) : la vue Simple d'un tour : ses étapes sur la ligne (`ya-steps.tsx`),
 * puis sa réponse, ce qui suit la dernière cellule ; la réflexion n'y est pas (Q-C1). PR C2 (§12) :
 * le tour fini replie sa ligne (« See the N steps », dépliable), et ses fichiers suivent la réponse.
 */
function SimpleWork({ turn, running }: { turn: Turn; running: boolean }) {
  const { steps, answer } = turnSteps(turn);
  const [open, setOpen] = useState(false);
  const item = (at: number) => (
    <Item key={at} item={turn.items[at]} streaming={running && at === turn.items.length - 1} />
  );
  const folded = !running && steps.length > 0;
  return (
    <>
      {folded && <StepFold steps={steps} state={turn.state} open={open} onToggle={() => setOpen(!open)} />}
      {steps.length > 0 && (!folded || open) && <StepLine steps={steps} renderItem={item} />}
      {turn.items.map((entry, at) => (at >= answer && entry.kind !== "thought" ? item(at) : null))}
      {!running && <FileRows turn={turn} />}
    </>
  );
}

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
import { AgentReply, answerTexts, EmptyChat, ReplyEnd, useTurnLogo } from "./ya-agent"; // yusAgent (ticket 48, PR logo) : le logo animé, à la place de thinking-orbs ; ticket 55 : ReplyEnd
import type { LogoState } from "./ya-logo";
import { useFeatures } from "./ya-features";
import { RestoreButton, RestorePanel } from "./ya-restore"; // yusAgent (ticket 43, PR 3b)
import { ViewContext } from "./ya-state"; // yusAgent (ticket 48, PR C)
import { FileRows } from "./ya-files"; // yusAgent (ticket 48, PR C2)
import { StepFold, StepLine } from "./ya-steps"; // yusAgent (ticket 48, PR C, C1 ; C2 : repli)
import { DetailsWork } from "./ya-details"; // yusAgent (ticket 48, PR C3)
import { replyEnd, replyShape, turnSteps } from "../src/ya/steps"; // yusAgent (ticket 48, PR C, C1 ; ticket 55 : replyEnd, replyShape)
import { fileRows } from "../src/ya/turn-files"; // yusAgent (ticket 55)
import { liveThought } from "../src/ya/thinking"; // yusAgent (ticket 48, réflexion visible)
import { ThoughtBody, ThoughtLive } from "./ya-thought"; // yusAgent (ticket 48, réflexion visible)
import { Markdown } from "./Markdown";
import { MentionText } from "./mentions";
import { post } from "./vscode";

type Turn = Extract<ChatEntry, { kind: "turn" }>;
type Compaction = Extract<TurnItem, { kind: "compaction" }>;

/** How close to the end the view must be to follow what streams in. */
const FOLLOW_PX = 48;
/** How long the answer may pause before the turn says again that it works. */
const QUIET_MS = 900;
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
  lastRequest: null,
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
    lastRequest: patch.lastRequest === undefined ? chat.lastRequest : patch.lastRequest,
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
        {/* yusAgent (ticket 48, PR logo) : la conversation vide, le logo en grand ; il part au premier message. */}
        {chat.entries.length === 0 && <EmptyChat />}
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
  // yusAgent (ticket 48, PR logo) : l'état du logo de la réponse, tenu ici pour qu'une bascule Simple / Details ne rejoue rien.
  const logo = useTurnLogo(turn);
  return (
    <section className={dim ? `turn is-dimmed-${dim}` : "turn"}>
      {/* yusAgent (ticket 31) : les annonces parties avec ce tour, au-dessus de son message. */}
      {turn.notices?.map((text, at) => (
        <p key={`notice ${at}`} className="ya-turn-notice" role="note">
          {text}
        </p>
      ))}
      {/* yusAgent (ticket 48, finitions §23.1) : la bulle et son bouton de retour en arrière, qui ne paraît qu'au survol de l'ensemble ou au clavier. */}
      {turn.prompt && (
        <div className="ya-prompt">
          <UserMessage
            text={turn.prompt.text}
            images={turn.prompt.images}
            onEdit={editable ? () => edit(turn.id) : undefined}
          />
          {/* yusAgent (ticket 43, PR 3b) : « revenir à ce message », puis son panneau, sous le message. */}
          {turn.restore && <RestorePanel id={turn.id} preview={turn.restore} busy={!restorable} />}
          {restorable && !turn.restore && <RestoreButton id={turn.id} />}
        </div>
      )}
      {!turn.prompt && turn.wake && <p className="turn-wake">The agent went on by itself: {WAKES[turn.wake]}.</p>}
      {/* yusAgent (ticket 48, PR C3) : en Details, la même ligne en variante A, le code pour titre (`ya-details.tsx`). */}
      {simple ? (
        <SimpleWork turn={turn} running={running} logo={logo} />
      ) : (
        <DetailsWork
          turn={turn}
          running={running}
          logo={logo}
          renderItem={(at) => <Item key={at} item={turn.items[at]} streaming={running && at === turn.items.length - 1} />}
        />
      )}
      {working && (
        <p className="working-line">
          {/* yusAgent (ticket 43, PR 3b) : le premier instantané du dossier, jusqu'à la première mise à jour du tour. */}
          <span className="working">{turn.snapshotting ? "Taking the first snapshot of this folder…" : "Working"}</span>
        </p>
      )}
      {/* yusAgent (ticket 55, réponse 5) : sans texte de réponse, « Stopped » et l'erreur sont sous le nom (`ReplyEnd`). */}
      {turn.state === "cancelled" && replyEnd(turn) === undefined && <p className="turn-end">Stopped</p>}
      {/* yusAgent (ticket 40, X5) : un échec d'authentification mène à l'écran Providers. */}
      {turn.state === "failed" && turn.auth && <AuthFailure turn={turn} />}
      {turn.state === "failed" && !turn.auth && turn.error && replyEnd(turn) === undefined && <p className="error turn-error">{turn.error}</p>}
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
 * puis sa réponse, ce qui suit la dernière cellule ; la réflexion avec texte va dans le repli (§21, Q-R2). PR C2 (§12) :
 * le tour fini replie sa ligne (« See the N steps », dépliable), et ses fichiers suivent la réponse.
 */
function SimpleWork({ turn, running, logo }: { turn: Turn; running: boolean; logo: LogoState }) {
  // yusAgent (ticket 48, réflexion visible, Q-R2) : tour fini, chaque réflexion avec texte est une étape du repli, à
  // sa place ; pendant le tour, le texte du bloc en cours défile en gris sous la dernière étape.
  const { steps, answer } = turnSteps(turn, running ? {} : { thoughts: "text" });
  const live = running ? liveThought(turn) : undefined;
  const [open, setOpen] = useState(false);
  const item = (at: number) => {
    const entry = turn.items[at];
    if (entry.kind === "thought") return <ThoughtBody key={at} thought={entry} live={false} />;
    return <Item key={at} item={entry} streaming={running && at === turn.items.length - 1} />;
  };
  const folded = !running && steps.length > 0;
  // yusAgent (ticket 48, PR logo, bulle 2b) : après les étapes, la réponse de l'agent (logo, nom, bulle du
  // texte final, fichiers) ; le reste de la fin (annonces), à part.
  const texts = answerTexts(turn, answer);
  // yusAgent (ticket 55, réponses 4 et 5) : ce qui se voit d'autre du tour, en Simple : ses étapes, une compaction,
  // une annonce (la réflexion d'un tour sans cellule n'y est pas).
  const others = steps.length > 0 || turn.items.some((entry, at) => at >= answer && entry.kind !== "thought" && entry.kind !== "text");
  const shape = replyShape(turn, { files: !running && fileRows(turn).length > 0, others });
  return (
    <>
      {folded && <StepFold steps={steps} state={turn.state} open={open} onToggle={() => setOpen(!open)} />}
      {steps.length > 0 && (!folded || open) && <StepLine steps={steps} renderItem={item} thoughtAt={(at) => turn.items[at].kind === "thought"} />}
      {live !== undefined && <ThoughtLive text={live} />}
      {turn.items.map((entry, at) => (at >= answer && entry.kind !== "thought" && !texts.includes(at) ? item(at) : null))}
      {shape.head && (
        <AgentReply
          state={logo}
          texts={texts}
          renderItem={item}
          files={!running && <FileRows turn={turn} />}
          end={shape.end && <ReplyEnd end={shape.end} error={turn.error} />}
        />
      )}
    </>
  );
}

/**
 * 842 → `842`, 84213 → `84.2K`, 184213 → `184K`, 1250000 → `1.25M`. yusAgent (ticket 48, PR D) : venu de
 * `Usage.tsx`, retiré avec l'anneau ; il reste pour la ligne de compaction.
 */
function count(n: number): string {
  if (n < 1000) return String(n);
  if (n < 100_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}K`;
  return `${(n / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
}

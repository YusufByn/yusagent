//! yusAgent (YA-18, ticket 43, PR 4): the kernel panel on the ACP bridge
//! (`docs/tickets/43-retour-arriere.md`, §Q.5, §Q.12). Unharnessed's panel
//! (`crates/uh-daemon/src/acp/kernel.rs`) under the yusAgent prefix (ticket 32), fed by the
//! worker's events instead of a kernel listener (no upstream line in the engine).
//!
//! To the client:
//! - `_yus/kernel/changed { sessionId, commands? , variables? }`: each list alone, only when it
//!   changed (an empty list first is no change: the client starts empty). `commands`: the
//!   `bash()` commands the agent left running (`background`, from the runtime,
//!   `rlm/ya_kernel_rows.py`), with their ports while they run and their duration once finished;
//!   `variables`: the names the agent made (`rlm/ya_variables.py`), read off the cell queue.
//!
//! Not served (§Q.14, a ticket of its own): `_yus/kernel/restored`. The resume notice reaches the
//! model through the engine's next-turn rows (`session_engine/admission.rs`). Since ticket 51
//! (YA-18, PR A) the worker writes and broadcasts it with the prefix rows of the turn it rides
//! (`message_start`, custom type `ipython_state_restored`): the bridge could read it there, but
//! nothing here does yet.
//!
//! From the client:
//! - `_yus/kernel/watch { sessionId, open }` (notification): whether the yusAgent view is visible.
//!   The port probe (every 2 s for 60 s for a young command without a port) and the 5 s heartbeat
//!   run only while it is (answer 3); showing it reads both lists at once;
//! - `_yus/kernel/tail { sessionId, id, lines? }`, `kill { sessionId, id }`,
//!   `preview { sessionId, name }`: `-32603` for an unknown session; a refusal carries the
//!   kernel's text in `data.details` (`busy`, `Unknown variable`).
//!
//! Reads on events, view visible or not: a `python_repl` call's end (both lists, the call known by
//! its start's `toolName`), a `[bash-done]`
//! notice and the agent's end (the commands). A list read while the kernel is not running empties
//! the commands and keeps the variables, as Unharnessed.
//!
//! Ticket 55 (answer 1, `docs/tickets/55-corrections-affichage.md`): a resume starts the kernel at
//! once, and the worker answers `Kernel is not running` until it has restored and bootstrapped. A
//! variables read refused so while the view is visible is made again every 2 s, for 60 s at most,
//! until one succeeds (an empty list too) or the view closes. A `watch` for a session not installed
//! yet looks it up again on the same timer. Since the control, only for the session the client
//! loaded (`session/load`, a resume): a new conversation has no variable before its first cell,
//! whose end reads them.
//!
//! Nothing here reaches the model, the session file or a log: ids and counts at most.
//! Listed in `docs/fork-changes.md`.

use std::collections::{HashMap, HashSet};
use std::process::Stdio;
use std::sync::{Arc, Mutex as StdMutex, MutexGuard, PoisonError, Weak};
use std::time::Duration;

use pa_types::daemon::DaemonCommand;
use serde_json::{json, Map, Value};
use tokio::sync::mpsc::WeakUnboundedSender;
use tokio::sync::{mpsc, Mutex};
use tokio::time::Instant;

use super::super::daemon::{DaemonAcpState, DaemonLink};
use super::super::jsonrpc;
use super::super::producer::FrameSink;

/// The lists, when they changed.
pub(crate) const CHANGED: &str = "_yus/kernel/changed";
/// Whether the client's view is visible (a notification).
pub(crate) const WATCH: &str = "_yus/kernel/watch";
const TAIL: &str = "_yus/kernel/tail";
const KILL: &str = "_yus/kernel/kill";
const PREVIEW: &str = "_yus/kernel/preview";

/// Events of one burst are read once (Unharnessed's 40 ms).
const BURST: Duration = Duration::from_millis(40);
/// A young command without a port is probed this often...
const PROBE_EVERY: Duration = Duration::from_secs(2);
/// ...for this long after it was first listed.
const PROBE_WINDOW: Duration = Duration::from_mins(1);
/// While a command runs and the view is visible (answer 3).
const HEARTBEAT: Duration = Duration::from_secs(5);
/// Ticket 55 (answer 1): a variables read the kernel refused (not running yet) is made again this
/// often, while the view is visible...
const RETRY_EVERY: Duration = Duration::from_secs(2);
/// ...for at most this long after the first refusal.
const RETRY_WINDOW: Duration = Duration::from_mins(1);
/// After the panel stopped a command, until the list shows it finished.
const AFTER_KILL_EVERY: Duration = Duration::from_millis(300);
const AFTER_KILL_WINDOW: Duration = Duration::from_secs(5);
/// `lsof` gives up after this long.
const LSOF_TIMEOUT: Duration = Duration::from_millis(1500);
/// A tail's lines when the client gives none (the worker's default).
const TAIL_LINES: u64 = 50;
/// The worker's answer when the session has no kernel (`user_bash.rs`, `ya_permissions/kernel.rs`).
const NOT_RUNNING: &str = "Kernel is not running";

/// Whether [`serve`] answers `method`.
pub(crate) fn serves(method: &str) -> bool {
    matches!(method, TAIL | KILL | PREVIEW)
}

fn lock<T>(mutex: &StdMutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// One session: its ACP id (the client's) and the daemon's.
#[derive(Clone, PartialEq, Eq)]
struct Session {
    acp: String,
    daemon: String,
}

enum Input {
    /// Read the commands, the variables, or both.
    Wake {
        session: Session,
        commands: bool,
        variables: bool,
    },
    Watch {
        acp: String,
        open: bool,
    },
    /// Ticket 55 (control): the client loaded this ACP session (`session/load`), a resume.
    Resumed(String),
    /// The panel stopped a command of this session.
    Killed(Session),
}

/// What the requests and the notifications share with the watcher of this connection.
struct Shared {
    input: mpsc::UnboundedSender<Input>,
    /// The commands the panel stopped: `killed` on their rows.
    killed: Arc<StdMutex<HashSet<String>>>,
}

/// The watcher of the one connection an ACP process serves. Weak, as the watcher's link and
/// stdout queue: only [`Watch`] keeps the watcher's input open, and the watcher never holds a
/// `FrameSink` (EOF waits for every sink, `daemon.rs`).
static CURRENT: StdMutex<Option<Weak<Shared>>> = StdMutex::new(None);

fn current() -> Option<Arc<Shared>> {
    lock(&CURRENT).as_ref().and_then(Weak::upgrade)
}

/// The watcher of a connection: [`Watch::event`] hands it the worker's events.
pub(crate) struct Watch {
    shared: Arc<Shared>,
    /// The `python_repl` calls started and not ended: the worker's `tool_execution_end` carries
    /// no tool name (`worker/turn.rs`), its start does.
    cells: StdMutex<HashSet<String>>,
}

impl Watch {
    /// Starts the watcher of this connection.
    pub(crate) fn new(
        tx: &FrameSink,
        link: &Arc<DaemonLink>,
        state: &Arc<Mutex<DaemonAcpState>>,
    ) -> Self {
        let (input, inputs) = mpsc::unbounded_channel();
        let killed = Arc::new(StdMutex::new(HashSet::new()));
        let shared = Arc::new(Shared {
            input,
            killed: Arc::clone(&killed),
        });
        *lock(&CURRENT) = Some(Arc::downgrade(&shared));
        let watcher = Watcher {
            tx: tx.downgrade(),
            link: Arc::downgrade(link),
            state: Arc::clone(state),
            killed,
            session: None,
            open: None,
            commands: None,
            variables: None,
            first_seen: HashMap::new(),
            without_port: HashSet::new(),
            running: false,
            after_kill: None,
            retry: Retry::default(),
            due: Wanted::default(),
        };
        tokio::spawn(watcher.run(inputs));
        Self {
            shared,
            cells: StdMutex::new(HashSet::new()),
        }
    }

    /// One worker event; returns at once (called under the bridge's state lock).
    pub(crate) fn event(&self, event: &Value, acp_session_id: &str, daemon_session_id: &str) {
        let session = Session {
            acp: acp_session_id.to_string(),
            daemon: daemon_session_id.to_string(),
        };
        let input = input_of(event, &session, &mut lock(&self.cells));
        if let Some(input) = input {
            let _ = self.shared.input.send(input);
        }
    }
}

/// What an event asks of the watcher; `cells`: the `python_repl` calls running.
fn input_of(event: &Value, session: &Session, cells: &mut HashSet<String>) -> Option<Input> {
    let wake = |commands, variables| {
        Some(Input::Wake {
            session: session.clone(),
            commands,
            variables,
        })
    };
    match event.get("type").and_then(Value::as_str) {
        Some("tool_execution_start")
            if event.get("toolName").and_then(Value::as_str) == Some("python_repl") =>
        {
            cells.insert(call_id(event)?);
            None
        }
        Some("tool_execution_end") => {
            if cells.remove(&call_id(event)?) {
                wake(true, true)
            } else {
                None
            }
        }
        Some("agent_end") => wake(true, false),
        Some("message_start") => {
            let message = event.get("message")?;
            if message.get("role").and_then(Value::as_str) != Some("custom") {
                return None;
            }
            match message.get("customType").and_then(Value::as_str) {
                Some("async_bash_completion") => wake(true, false),
                _ => None,
            }
        }
        _ => None,
    }
}

fn call_id(event: &Value) -> Option<String> {
    event
        .get("toolCallId")
        .and_then(Value::as_str)
        .map(ToString::to_string)
}

/// The client's frames: `_yus/kernel/watch`, and `session/load` (ticket 55, control).
pub(crate) fn notified(incoming: &jsonrpc::Incoming) {
    if let Some(input) = input_of_frame(incoming) {
        if let Some(shared) = current() {
            let _ = shared.input.send(input);
        }
    }
}

/// What a client frame asks of the watcher.
fn input_of_frame(incoming: &jsonrpc::Incoming) -> Option<Input> {
    match incoming {
        jsonrpc::Incoming::Notification { method, params } if method == WATCH => {
            Some(Input::Watch {
                acp: params.get("sessionId").and_then(Value::as_str)?.to_string(),
                open: params.get("open").and_then(Value::as_bool)?,
            })
        }
        // Read before the bridge installs the session (`daemon.rs`, `handle_incoming`), so before
        // any `watch` for it. A refused load marks an id no session gets.
        jsonrpc::Incoming::Request { method, params, .. } if method == "session/load" => Some(
            Input::Resumed(super::super::ya_history::requested_id(params)),
        ),
        _ => None,
    }
}

/// The watcher's state, on its own task.
struct Watcher {
    /// The client's stdout queue. Weak, as `AcpPermissions`'s: the writer ends when the bridge
    /// drops its senders, the frames task (and so this watcher) may outlive EOF.
    tx: WeakUnboundedSender<Value>,
    link: Weak<DaemonLink>,
    state: Arc<Mutex<DaemonAcpState>>,
    killed: Arc<StdMutex<HashSet<String>>>,
    session: Option<Session>,
    /// The ACP session the visible view shows, if any.
    open: Option<String>,
    /// The lists last sent for [`Self::session`].
    commands: Option<Value>,
    variables: Option<Value>,
    /// When each running command was first listed, for the probe window.
    first_seen: HashMap<String, Instant>,
    /// The running commands listed without a port.
    without_port: HashSet<String>,
    running: bool,
    /// Until when the list is read again after the panel stopped a command.
    after_kill: Option<Instant>,
    /// Ticket 55 (answer 1): the variables read again while the kernel starts.
    retry: Retry,
    /// What the next timer reads.
    due: Wanted,
}

/// What a burst asks for.
#[derive(Default, Clone, Copy)]
struct Wanted {
    commands: bool,
    variables: bool,
}

/// Ticket 55 (answer 1): until when a refused variables read is made again.
#[derive(Default)]
struct Retry {
    until: Option<Instant>,
    /// Ticket 55 (control): the ACP session the client loaded (`session/load`), the one a refusal
    /// arms the retry for. A new conversation has no variable before its first cell, whose end
    /// reads them.
    resumed: Option<String>,
}

impl Retry {
    /// A refusal for `acp`: the window opens, if it is not open already (a refusal does not
    /// stretch it). Only for the session the client loaded.
    fn arm(&mut self, acp: &str, now: Instant) {
        if self.resumed.as_deref() == Some(acp) {
            self.until.get_or_insert(now + RETRY_WINDOW);
        }
    }

    /// The client loaded `acp`.
    fn resume(&mut self, acp: String) {
        self.resumed = Some(acp);
    }

    /// A read that succeeded, or the view closed.
    fn stop(&mut self) {
        self.until = None;
    }

    /// The delay to the next read, while the window is open.
    fn delay(&mut self, now: Instant) -> Option<Duration> {
        if self.until.is_some_and(|until| until > now) {
            Some(RETRY_EVERY)
        } else {
            self.until = None;
            None
        }
    }
}

impl Watcher {
    async fn run(mut self, mut inputs: mpsc::UnboundedReceiver<Input>) {
        loop {
            // `None`: a timer; `Some(None)`: the connection is gone.
            let received = if let Some(at) = self.next_timer() {
                tokio::select! {
                    input = inputs.recv() => Some(input),
                    () = tokio::time::sleep_until(at) => None,
                }
            } else {
                Some(inputs.recv().await)
            };
            let mut wanted = Wanted::default();
            match received {
                Some(None) => return,
                // A timer: the commands, and the variables refused while the kernel started.
                None => {
                    wanted = self.due;
                    if wanted.variables {
                        self.rejoin(&mut wanted).await;
                    }
                }
                Some(Some(input)) => {
                    self.take(input, &mut wanted).await;
                    // The rest of the burst.
                    let until = Instant::now() + BURST;
                    while let Ok(Some(input)) = tokio::time::timeout_at(until, inputs.recv()).await
                    {
                        self.take(input, &mut wanted).await;
                    }
                }
            }
            if wanted.commands {
                self.read_commands().await;
            }
            if wanted.variables {
                self.read_variables().await;
            }
        }
    }

    /// One input into `wanted`.
    async fn take(&mut self, input: Input, wanted: &mut Wanted) {
        match input {
            Input::Wake {
                session,
                commands,
                variables,
            } => {
                self.follow(session);
                wanted.commands |= commands;
                wanted.variables |= variables;
            }
            Input::Watch { acp, open } => {
                if open {
                    self.retry.stop();
                    if let Some(session) = self.hosted(&acp).await {
                        self.follow(session);
                        wanted.commands = true;
                        wanted.variables = true;
                    } else {
                        // Ticket 55: not installed yet; looked up again on the retry's timer (a loaded
                        // session only).
                        self.retry.arm(&acp, Instant::now());
                    }
                    self.open = Some(acp);
                } else if self.open.as_deref() == Some(acp.as_str()) {
                    self.open = None;
                    self.retry.stop();
                }
            }
            Input::Resumed(acp) => self.retry.resume(acp),
            Input::Killed(session) => {
                self.follow(session);
                self.after_kill = Some(Instant::now() + AFTER_KILL_WINDOW);
                wanted.commands = true;
            }
        }
    }

    /// Ticket 55: before a retry, the session the visible view shows, if it was not followed yet
    /// (a `watch` before the session was installed): both lists for it, nothing if still unknown.
    async fn rejoin(&mut self, wanted: &mut Wanted) {
        let Some(acp) = self.open.clone() else {
            wanted.variables = false;
            return;
        };
        if self.visible() {
            return;
        }
        if let Some(session) = self.hosted(&acp).await {
            self.follow(session);
            wanted.commands = true;
        } else {
            wanted.variables = false;
        }
    }

    /// Whether the visible view shows the session followed.
    fn visible(&self) -> bool {
        self.session
            .as_ref()
            .is_some_and(|session| self.open.as_deref() == Some(session.acp.as_str()))
    }

    /// The bridge's session with this ACP id.
    async fn hosted(&self, acp: &str) -> Option<Session> {
        let guard = self.state.lock().await;
        let hosted = guard
            .session
            .as_ref()
            .filter(|hosted| hosted.acp_session_id == acp)?;
        Some(Session {
            acp: hosted.acp_session_id.clone(),
            daemon: hosted.daemon_active_session_id.clone(),
        })
    }

    /// Another session: nothing sent for it yet.
    fn follow(&mut self, session: Session) {
        if self.session.as_ref() != Some(&session) {
            self.session = Some(session);
            self.commands = None;
            self.variables = None;
            self.first_seen.clear();
            self.without_port.clear();
            self.running = false;
        }
    }

    /// The next timer, if any: the probe and the heartbeat while the view is visible, the reads
    /// after the panel stopped a command, and the variables refused while the kernel started
    /// (ticket 55). Sets what it reads ([`Self::due`]).
    fn next_timer(&mut self) -> Option<Instant> {
        let now = Instant::now();
        let mut delays = Vec::new();
        if self.after_kill.is_some_and(|until| until > now) && self.running {
            delays.push(AFTER_KILL_EVERY);
        } else {
            self.after_kill = None;
        }
        if self.visible() {
            let young = self.without_port.iter().any(|id| {
                self.first_seen
                    .get(id)
                    .is_some_and(|first| now.duration_since(*first) < PROBE_WINDOW)
            });
            if young {
                delays.push(PROBE_EVERY);
            }
            if self.running {
                delays.push(HEARTBEAT);
            }
        }
        let commands = delays.into_iter().min();
        let variables = if self.open.is_some() {
            self.retry.delay(now)
        } else {
            self.retry.stop();
            None
        };
        let delay = commands.into_iter().chain(variables).min()?;
        self.due = Wanted {
            commands: commands == Some(delay),
            variables: variables == Some(delay),
        };
        Some(now + delay)
    }

    async fn read_commands(&mut self) {
        let Some(session) = self.session.clone() else {
            return;
        };
        let Some(link) = self.link.upgrade() else {
            return;
        };
        let rows = match list(&link, &session.daemon).await {
            Ok(rows) => rows,
            Err(error) if error.contains(NOT_RUNNING) => Vec::new(),
            Err(_) => return,
        };
        let running: Vec<i64> = rows
            .iter()
            .filter(|row| row.get("status").and_then(Value::as_str) == Some("running"))
            .filter_map(|row| row.get("pid").and_then(Value::as_i64))
            .collect();
        let ports = listening_ports(&running).await;
        let killed = lock(&self.killed).clone();
        let now = Instant::now();
        let mut shown = Vec::with_capacity(rows.len());
        let mut live = HashSet::new();
        self.without_port.clear();
        for row in &rows {
            let id = row.get("id").and_then(Value::as_str).unwrap_or_default();
            let pid = row.get("pid").and_then(Value::as_i64).unwrap_or_default();
            let row_ports = ports.get(&pid).cloned().unwrap_or_default();
            let client = client_row(row, &row_ports, killed.contains(id));
            if client["status"] == "running" {
                live.insert(id.to_string());
                self.first_seen.entry(id.to_string()).or_insert(now);
                if row_ports.is_empty() {
                    self.without_port.insert(id.to_string());
                }
            }
            shown.push(client);
        }
        self.first_seen.retain(|id, _| live.contains(id));
        self.running = !live.is_empty();
        let shown = Value::Array(shown);
        if changed(self.commands.as_ref(), &shown) {
            self.send(&session, "commands", &shown);
            self.commands = Some(shown);
        }
    }

    async fn read_variables(&mut self) {
        let Some(session) = self.session.clone() else {
            return;
        };
        let Some(link) = self.link.upgrade() else {
            return;
        };
        let data = match super::rewind::worker_action(
            &link,
            &session.daemon,
            "kernel_variables",
            Map::new(),
        )
        .await
        {
            Ok(data) => data,
            Err(error) => {
                // Not running, or the kernel did not answer: the variables last sent stay. Not
                // running yet (a resume restores first): read again while the view shows it
                // (ticket 55).
                if error.contains(NOT_RUNNING) && self.visible() {
                    self.retry.arm(&session.acp, Instant::now());
                }
                return;
            }
        };
        self.retry.stop();
        let variables = data
            .get("variables")
            .cloned()
            .unwrap_or_else(|| Value::Array(Vec::new()));
        if changed(self.variables.as_ref(), &variables) {
            self.send(&session, "variables", &variables);
            self.variables = Some(variables);
        }
    }

    fn send(&self, session: &Session, key: &str, list: &Value) {
        let mut params = Map::new();
        params.insert("sessionId".to_string(), json!(session.acp));
        params.insert(key.to_string(), list.clone());
        self.publish(jsonrpc::notification(CHANGED, &Value::Object(params)));
    }

    fn publish(&self, frame: Value) {
        if let Some(tx) = self.tx.upgrade() {
            let _ = tx.send(frame);
        }
    }
}

/// Whether `list` is news to the client: an empty list when nothing was sent yet is not (the client
/// starts empty), so a session without a kernel sends nothing, not even during a cancelled prompt.
fn changed(sent: Option<&Value>, list: &Value) -> bool {
    match sent {
        Some(sent) => sent != list,
        None => list.as_array().is_none_or(|items| !items.is_empty()),
    }
}

/// The runtime's rows of the session's commands the agent left running (`background`).
async fn list(link: &DaemonLink, daemon_session_id: &str) -> Result<Vec<Value>, String> {
    let data = worker(
        link,
        DaemonCommand::ListKernelBash {
            id: None,
            active_session_id: daemon_session_id.to_string(),
            rest: Map::new(),
        },
    )
    .await?;
    Ok(data
        .get("activities")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|row| row.get("background").and_then(Value::as_bool) == Some(true))
        .cloned()
        .collect())
}

/// One worker command's data, or its refusal.
async fn worker(link: &DaemonLink, command: DaemonCommand) -> Result<Value, String> {
    let response = link
        .request(command)
        .await
        .map_err(|error| error.to_string())?;
    if response.success {
        Ok(response.data.unwrap_or(Value::Null))
    } else {
        Err(response
            .error
            .unwrap_or_else(|| "the kernel did not answer".to_string()))
    }
}

/// A runtime row as the client shows it (`KernelCommand`, `src/protocol.ts`).
fn client_row(row: &Value, ports: &[u16], stopped_by_panel: bool) -> Value {
    let field = |key: &str| row.get(key).cloned().unwrap_or(Value::Null);
    let finished = row.get("status").and_then(Value::as_str) == Some("finished");
    let killed = row.get("killed").and_then(Value::as_bool) == Some(true) || stopped_by_panel;
    let status = if finished { "finished" } else { "running" };
    let ports: Vec<u16> = if finished { Vec::new() } else { ports.to_vec() };
    let mut shown = json!({
        "id": field("id"),
        "command": field("command"),
        "startedAt": field("startedAt"),
        "status": status,
        "exitCode": field("exitCode"),
        "killed": killed,
        "ports": ports,
    });
    if finished {
        shown["durationMs"] = field("durationMs");
    }
    shown
}

/// The TCP ports each process group in `groups` listens on: one `lsof` for all, under the
/// guard (`ya_guard::tokio`), given up after 1.5 s. Nothing on Windows.
async fn listening_ports(groups: &[i64]) -> HashMap<i64, Vec<u16>> {
    if groups.is_empty() || cfg!(windows) {
        return HashMap::new();
    }
    let groups = groups
        .iter()
        .map(ToString::to_string)
        .collect::<Vec<_>>()
        .join(",");
    let mut command = pa_types::platform::ya_guard::tokio("lsof");
    command
        .args([
            "-nP",
            "-a",
            "-iTCP",
            "-sTCP:LISTEN",
            "-g",
            groups.as_str(),
            "-Fgn",
        ])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    match tokio::time::timeout(LSOF_TIMEOUT, command.output()).await {
        Ok(Ok(output)) => parse_lsof(&String::from_utf8_lossy(&output.stdout)),
        _ => HashMap::new(),
    }
}

/// `lsof -Fgn`: a `g<group>` line, then its `n<address>:<port>` lines.
fn parse_lsof(text: &str) -> HashMap<i64, Vec<u16>> {
    let mut ports: HashMap<i64, Vec<u16>> = HashMap::new();
    let mut group = None;
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix('g') {
            group = rest.parse::<i64>().ok();
        } else if let Some(rest) = line.strip_prefix('n') {
            let port = rest
                .rsplit(':')
                .next()
                .and_then(|port| port.parse::<u16>().ok());
            if let (Some(group), Some(port)) = (group, port) {
                let listed = ports.entry(group).or_default();
                if !listed.contains(&port) {
                    listed.push(port);
                }
            }
        }
    }
    for listed in ports.values_mut() {
        listed.sort_unstable();
    }
    ports
}

/// Serves one request of [`serves`].
pub(crate) async fn serve(
    method: &str,
    id: &Value,
    params: &Value,
    link: &Arc<DaemonLink>,
    state: &Arc<Mutex<DaemonAcpState>>,
    tx: &FrameSink,
) {
    let acp = params
        .get("sessionId")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let session = {
        let guard = state.lock().await;
        guard
            .session
            .as_ref()
            .filter(|hosted| hosted.acp_session_id == acp)
            .map(|hosted| Session {
                acp: hosted.acp_session_id.clone(),
                daemon: hosted.daemon_active_session_id.clone(),
            })
    };
    let Some(session) = session else {
        let _ = tx.send(super::super::internal_error(
            id,
            &format!("Unknown ACP session: {acp}"),
        ));
        return;
    };
    let text = |key: &str| {
        params
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    };
    let answer = match method {
        TAIL => {
            let lines = params
                .get("lines")
                .and_then(Value::as_u64)
                .unwrap_or(TAIL_LINES)
                .clamp(1, 200);
            worker(
                link,
                DaemonCommand::TailKernelBash {
                    id: None,
                    active_session_id: session.daemon.clone(),
                    activity_id: text("id"),
                    lines: u32::try_from(lines).ok(),
                    rest: Map::new(),
                },
            )
            .await
            .map(|data| json!({ "tail": data.get("tail").cloned().unwrap_or_else(|| json!("")) }))
        }
        KILL => kill(link, &session, &text("id")).await,
        _ => {
            let mut rest = Map::new();
            rest.insert("name".to_string(), json!(text("name")));
            super::rewind::worker_action(link, &session.daemon, "kernel_preview", rest)
                .await
                .map(|data| {
                    json!({
                        "preview": data.get("preview").cloned().unwrap_or_else(|| json!("")),
                        "style": data.get("style").cloned().unwrap_or_else(|| json!("code")),
                        "truncated": data.get("truncated").cloned().unwrap_or(json!(false)),
                    })
                })
        }
    };
    let frame = match answer {
        Ok(result) => jsonrpc::response(id, &result),
        Err(error) => super::super::internal_error(id, &error),
    };
    let _ = tx.send(frame);
}

/// The panel stops a command: `{ killed }`; a stopped command is shown `killed` once finished.
async fn kill(link: &DaemonLink, session: &Session, activity_id: &str) -> Result<Value, String> {
    let data = worker(
        link,
        DaemonCommand::KillKernelBash {
            id: None,
            active_session_id: session.daemon.clone(),
            activity_id: activity_id.to_string(),
            rest: Map::new(),
        },
    )
    .await?;
    let killed = data.get("killed").and_then(Value::as_bool) == Some(true);
    if killed {
        if let Some(shared) = current() {
            lock(&shared.killed).insert(activity_id.to_string());
            let _ = shared.input.send(Input::Killed(session.clone()));
        }
    }
    Ok(json!({ "killed": killed }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session() -> Session {
        Session {
            acp: "acp-1".to_string(),
            daemon: "daemon-1".to_string(),
        }
    }

    #[test]
    fn lsof_groups_and_ports() {
        let text = "p101\ng101\nf5\nn127.0.0.1:8000\nf6\nn[::1]:8000\np202\ng200\nf3\nn*:5173\nf4\nn*:3000\n";
        let ports = parse_lsof(text);
        assert_eq!(ports.get(&101), Some(&vec![8000]));
        assert_eq!(ports.get(&200), Some(&vec![3000, 5173]));
        assert!(parse_lsof("").is_empty());
    }

    #[test]
    fn the_events_that_wake_the_panel() {
        let mut cells = HashSet::new();
        // As the worker sends them (`worker/turn.rs`): the tool's name on the start only.
        let start = json!({ "type": "tool_execution_start", "toolCallId": "c1",
            "toolName": "python_repl", "args": {} });
        assert!(input_of(&start, &session(), &mut cells).is_none());
        let other = json!({ "type": "tool_execution_start", "toolCallId": "c2",
            "toolName": "web_search", "args": {} });
        assert!(input_of(&other, &session(), &mut cells).is_none());
        let cell = json!({ "type": "tool_execution_end", "toolCallId": "c1", "result": {},
            "isError": false });
        assert!(matches!(
            input_of(&cell, &session(), &mut cells),
            Some(Input::Wake {
                commands: true,
                variables: true,
                ..
            })
        ));
        let other = json!({ "type": "tool_execution_end", "toolCallId": "c2", "result": {},
            "isError": false });
        assert!(input_of(&other, &session(), &mut cells).is_none());
        assert!(cells.is_empty());
        let done = json!({ "type": "message_start", "message":
            { "role": "custom", "customType": "async_bash_completion", "content": "[bash-done]" } });
        assert!(matches!(
            input_of(&done, &session(), &mut cells),
            Some(Input::Wake {
                commands: true,
                variables: false,
                ..
            })
        ));
        // `_yus/kernel/restored` is not served (§Q.14): the resume notice wakes nothing.
        let restored = json!({ "type": "message_start", "message": { "role": "custom",
            "customType": "ipython_state_restored", "details": { "restored": true } } });
        assert!(input_of(&restored, &session(), &mut cells).is_none());
        let end = json!({ "type": "agent_end" });
        assert!(matches!(
            input_of(&end, &session(), &mut cells),
            Some(Input::Wake {
                commands: true,
                variables: false,
                ..
            })
        ));
    }

    /// Ticket 55 (answer 1): a refused read is made again every 2 s for 60 s from the first refusal;
    /// a later refusal does not stretch the window; a success or a closed view stops it.
    #[test]
    fn a_refused_variables_read_is_retried_for_a_minute() {
        let start = Instant::now();
        let mut retry = Retry::default();
        retry.resume("acp-1".to_string());
        assert_eq!(retry.delay(start), None, "nothing refused: no retry");
        retry.arm("acp-1", start);
        assert_eq!(retry.delay(start), Some(RETRY_EVERY));
        retry.arm("acp-1", start + Duration::from_secs(30));
        assert_eq!(
            retry.delay(start + Duration::from_secs(59)),
            Some(RETRY_EVERY),
            "still within the first refusal's minute"
        );
        assert_eq!(
            retry.delay(start + RETRY_WINDOW),
            None,
            "a later refusal does not stretch the window"
        );
        assert_eq!(retry.until, None, "the window closed");
        retry.arm("acp-1", start);
        retry.stop();
        assert_eq!(retry.delay(start), None, "a success stops it");
    }

    /// Ticket 55 (control): only the session the client loaded is read again. A new conversation's
    /// refused read (view visible, no cell yet), or a `watch` for it before it is installed, arms
    /// nothing.
    #[test]
    fn only_a_loaded_session_is_read_again() {
        let start = Instant::now();
        let mut retry = Retry::default();
        retry.arm("acp-new", start);
        assert_eq!(retry.delay(start), None, "a new conversation: no retry");
        retry.resume("acp-loaded".to_string());
        retry.arm("acp-new", start);
        assert_eq!(retry.delay(start), None, "not the session loaded: no retry");
        retry.arm("acp-loaded", start);
        assert_eq!(
            retry.delay(start),
            Some(RETRY_EVERY),
            "the session loaded: read again"
        );
    }

    /// Ticket 55 (control): the client frames the watcher hears; `session/load` marks a resume,
    /// `session/new` nothing.
    #[test]
    fn the_client_frames_that_reach_the_watcher() {
        let watch = jsonrpc::Incoming::Notification {
            method: WATCH.to_string(),
            params: json!({ "sessionId": "acp-1", "open": true }),
        };
        assert!(matches!(
            input_of_frame(&watch),
            Some(Input::Watch { ref acp, open: true }) if acp == "acp-1"
        ));
        let load = jsonrpc::Incoming::Request {
            id: json!(1),
            method: "session/load".to_string(),
            params: json!({ "sessionId": "acp-1", "mcpServers": [] }),
        };
        assert!(matches!(
            input_of_frame(&load),
            Some(Input::Resumed(ref acp)) if acp == "acp-1"
        ));
        let new = jsonrpc::Incoming::Request {
            id: json!(2),
            method: "session/new".to_string(),
            params: json!({ "mcpServers": [] }),
        };
        assert!(input_of_frame(&new).is_none());
    }

    #[test]
    fn an_empty_list_is_sent_only_to_empty_a_shown_one() {
        assert!(!changed(None, &json!([])));
        assert!(changed(None, &json!([{ "id": "a" }])));
        assert!(changed(Some(&json!([{ "id": "a" }])), &json!([])));
        assert!(!changed(Some(&json!([])), &json!([])));
    }

    #[test]
    fn a_row_as_the_client_shows_it() {
        let running = json!({ "id": "a", "command": "python3 -m http.server", "pid": 7,
            "startedAt": "t", "durationMs": 12, "status": "running", "exitCode": null,
            "persistent": false, "background": true, "killed": false });
        let shown = client_row(&running, &[8000], false);
        assert_eq!(shown["ports"], json!([8000]));
        assert!(shown.get("durationMs").is_none());
        assert!(shown.get("pid").is_none());
        let finished = json!({ "id": "a", "command": "x", "pid": 7, "startedAt": "t",
            "durationMs": 1200, "status": "finished", "exitCode": -15, "background": true,
            "killed": false });
        let shown = client_row(&finished, &[8000], true);
        assert_eq!(shown["killed"], true);
        assert_eq!(shown["durationMs"], 1200);
        assert_eq!(shown["ports"], json!([]));
    }
}

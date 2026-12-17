// too_many_lines: style gate, not correctness.
#![allow(clippy::too_many_lines)]
#![cfg(unix)]
//! yusAgent (YA-18, ticket 43, PR 4): the kernel panel on the ACP bridge
//! (`docs/tickets/43-retour-arriere.md`, §Q, §Q.12). The real binary serves ACP over stdio on its
//! own daemon; the worker runs the real engine and a real kernel, on the product's defaults
//! (prompt version 2, as `ya_prompt_v2_e2e.rs`), so that the cells may call `bash()`. T41 runs on
//! a loopback `anthropic-messages` model that keeps each request's body: what the model received
//! is checked there (ticket 43, §L).
//!
//! What the client gets: `_yus/kernel/changed { sessionId, commands? , variables? }` (each list
//! alone, when it changed) and the answers to `_yus/kernel/tail`, `kill` and `preview`. The client says whether its view is visible with
//! `_yus/kernel/watch { sessionId, open }`: the port probe and the heartbeat run only then (answer
//! 3, §Q.12); the reads at a cell's end, a `[bash-done]` notice and the turn's end always run.
//!
//! T37. A server left running is listed with its port while the view is visible; an awaited
//!      one-shot is not listed.
//! T37b. While the view is hidden nothing probes the ports; showing it reads them at once.
//! T38, T39. The panel tails and stops a command: `killed`, then `finished` with `killed: true`.
//! T40. The variables a cell made, listed at its end, and previewed.
//! T40b. The variables are read off the cell queue, while a cell runs (answered in under a
//!       second); a preview is refused with `busy` until the cell ends.
//! T40c. Guard (Yusuf's control, defect 1, §Q.15): a command left running, the view shown, then one
//!       turn of two slow cells: a preview asked during the second cell is refused with `busy` in
//!       under a second.
//! T41. What the model receives is the same with and without the panel's reads (a guard); its
//!      positive control: the same comparator sees a changed prompt, system prompt or tool.
//! T42. Neither a provider key in the daemon's environment nor a key stored in `auth.json` reaches
//!      the panel; a variable named in `kernel.envAllowlist` does (answer 5, S-a).
//! T43 left PR 4 (§Q.14): `_yus/kernel/restored` needs a line in `engine.rs`, a ticket of its own.
//! T44 to T48 (YA-18, ticket 52, `docs/tickets/52-arret-par-l-utilisateur.md`): a command the user
//!      stops. T44 while idle: no turn, the next prompt carries `[command-stopped] …`. T45 during a
//!      turn: the request after the running cell carries it, no extra request. T46 an awaited
//!      `nohup … &` whose group runs on is listed and stopped. T47 during the final answer: no
//!      extra request. T48 (guard) an awaited `nohup … &` that ends on its own sends nothing.
//! T49 (YA-10, ticket 53, `docs/tickets/53-corrections-affichage.md`): a server stopped by the panel,
//!      then read by a cell: the cell's `_yus/bashRuns` says `stoppedByUser`, so that its step says
//!      stopped.
//! T-B1 (YA-18, ticket 51, `docs/tickets/51-skills-indisponibles-kernel.md`): the kernel venv has
//!      the repo's Python skills: no request of a session says one is unavailable.
//! T-A1 to T-A6 (YA-18, ticket 51, PR A, §9 and §10): the rows of the engine's next-turn mailbox
//!      (`[python-skills-unavailable]`, `[python-state-restored]`, `[command-stopped]`) are written
//!      in the session file where the request had them, once. T-A1: a boot row keeps its place
//!      after a rewind. T-A2: a boot row and a `[skills-changed]` row written once each, kept by a
//!      resume. T-A3: the restore notice rides the first prompt once the kernel is ready, written
//!      before it. T-A5: a stopped line that rode the abandoned turn comes back once after a rewind.
//!      T-A6: a stopped line written by a `/compact` that admitted no turn is sent once after a
//!      rewind.
//!
//! Listed in `docs/fork-changes.md`.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

const TIMEOUT: Duration = Duration::from_mins(2);
/// How long a test waits for the panel's notification.
const KERNEL_WAIT: Duration = Duration::from_secs(30);
const META: &str = "ai.primeintellect.prime-agent";
const CHANGED: &str = "_yus/kernel/changed";
const WATCH: &str = "_yus/kernel/watch";
const TAIL: &str = "_yus/kernel/tail";
const KILL: &str = "_yus/kernel/kill";
const PREVIEW: &str = "_yus/kernel/preview";
/// The rewind of the conversation (ticket 43), for ticket 51's tests.
const REWIND: &str = "_yus/session/rewind";
/// A provider key in the daemon's environment (never passed to the kernel).
const PROVIDER_KEY: &str = "sk-ant-ya43-panel-provider-5d1e";
/// A key stored in `auth.json` (the bridge reads it; the panel never shows it).
const STORED_KEY: &str = "ya43-panel-stored-77fa";
/// A secret-looking variable the user names in `kernel.envAllowlist`, no provider's key (passed
/// to the kernel, answer 5; a provider's key, `GITHUB_TOKEN` among them, never is:
/// `env_allowlist.rs:218-223`).
const ALLOWED_TOKEN: &str = "ya43-panel-allowed-9b2c";

/// A server, started by a cell and left running: `exec` keeps its pid the group leader. `-u`: its
/// line `Serving HTTP` reaches the tail at once.
fn server(delay_seconds: u32) -> String {
    format!(
        "import sys\nh = bash(f'sleep {delay_seconds}; exec {{sys.executable}} -u -m http.server 0 --bind 127.0.0.1')\nr = await bash('true')\nprint('started', r.exit_code)"
    )
}

/// The kernel Python with prime-agent-runtime installed (`PA_E2E_KERNEL_PYTHON` overrides).
fn kernel_python() -> PathBuf {
    if let Some(explicit) = std::env::var_os("PA_E2E_KERNEL_PYTHON") {
        return PathBuf::from(explicit);
    }
    let candidate = PathBuf::from(std::env::var("HOME").map_or_else(
        |_| "/home/ubuntu/.yusagent/kernel-venv/bin/python".to_string(),
        |home| format!("{home}/.yusagent/kernel-venv/bin/python"),
    ));
    assert!(
        candidate.exists(),
        "kernel python {} not found: set PA_E2E_KERNEL_PYTHON",
        candidate.display()
    );
    candidate
}

/// One scripted turn: a `python_repl` cell with the call id `id`.
fn cell(id: &str, code: &str) -> Value {
    json!({ "content": [
        { "type": "toolCall", "id": id, "name": "python_repl", "arguments": { "code": code } },
    ] })
}

fn is_changed(frame: &Value) -> bool {
    frame["method"] == CHANGED
}

/// The commands of a `changed` notification, when it carries them.
fn commands(frame: &Value) -> Option<&[Value]> {
    if !is_changed(frame) {
        return None;
    }
    frame["params"]["commands"].as_array().map(Vec::as_slice)
}

/// The variables of a `changed` notification, when it carries them.
fn variables(frame: &Value) -> Option<&[Value]> {
    if !is_changed(frame) {
        return None;
    }
    frame["params"]["variables"].as_array().map(Vec::as_slice)
}

/// The row of the server among `rows`.
fn server_row(rows: &[Value]) -> Option<&Value> {
    rows.iter().find(|row| {
        row["command"]
            .as_str()
            .is_some_and(|command| command.contains("http.server"))
    })
}

fn ports(row: &Value) -> Vec<u16> {
    row["ports"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_u64)
        .filter_map(|port| u16::try_from(port).ok())
        .collect()
}

/// A `changed` whose commands hold the server with a port.
fn server_listening(frame: &Value) -> bool {
    commands(frame)
        .and_then(server_row)
        .is_some_and(|row| !ports(row).is_empty())
}

/// The names of a list of variables.
fn names(rows: &[Value]) -> Vec<String> {
    rows.iter()
        .filter_map(|row| row["name"].as_str())
        .map(str::to_string)
        .collect()
}

fn variable<'a>(rows: &'a [Value], name: &str) -> &'a Value {
    rows.iter()
        .find(|row| row["name"] == name)
        .unwrap_or_else(|| panic!("a variable {name} in {rows:?}"))
}

/// The conversation's id, from its file's header (as `ya_acp_rewind_e2e.rs`).
fn file_id(file: &Path) -> String {
    let text =
        std::fs::read_to_string(file).unwrap_or_else(|error| panic!("{}: {error}", file.display()));
    let header: Value =
        serde_json::from_str(text.lines().next().expect("a header line")).expect("a JSON header");
    header["id"]
        .as_str()
        .unwrap_or_else(|| panic!("a session id in {header}"))
        .to_string()
}

fn wait_file(path: &Path) {
    let deadline = Instant::now() + TIMEOUT;
    while !path.exists() {
        assert!(
            Instant::now() < deadline,
            "{} never written",
            path.display()
        );
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// The refusal's `data.details` of a response frame.
fn details(frame: &Value) -> &str {
    frame["error"]["data"]["details"]
        .as_str()
        .unwrap_or_default()
}

/// The `result` of a response frame, which must be there.
fn result_of<'a>(frame: &'a Value, what: &str) -> &'a Value {
    assert!(frame.get("result").is_some(), "{what} is answered: {frame}");
    &frame["result"]
}

/// T41's model: a loopback `anthropic-messages` server that keeps each request's JSON body. A
/// prompt saying `start` gets one `python_repl` call (`T41_CELL`); any other request gets a text
/// block. Every answer depends on the request only, so two sessions get the same ones.
struct ModelServer {
    port: u16,
    bodies: Arc<Mutex<Vec<Value>>>,
    stop: Arc<AtomicBool>,
    thread: Option<std::thread::JoinHandle<()>>,
}

/// The cell T41's model asks for: a variable, and a command left running.
const T41_CELL: &str = "x = 41\nh = bash('sleep 300')\nprint('ok')";

/// What the loopback model answers a request: a `python_repl` cell, or a text block; after `delay`.
struct Reply {
    code: Option<String>,
    delay: Duration,
}

/// T41's answers: the cell for a prompt that says `start`, a text block otherwise.
fn t41_reply(body: &Value) -> Reply {
    Reply {
        code: asks_for_the_cell(body).then(|| T41_CELL.to_string()),
        delay: Duration::ZERO,
    }
}

impl ModelServer {
    fn start() -> Self {
        Self::start_with(t41_reply)
    }

    /// A loopback model whose answers come from `respond`.
    fn start_with(respond: fn(&Value) -> Reply) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        listener.set_nonblocking(true).expect("nonblocking");
        let port = listener.local_addr().expect("local addr").port();
        let bodies = Arc::new(Mutex::new(Vec::new()));
        let stop = Arc::new(AtomicBool::new(false));
        let thread = {
            let bodies = Arc::clone(&bodies);
            let stop = Arc::clone(&stop);
            std::thread::spawn(move || {
                while !stop.load(Ordering::SeqCst) {
                    match listener.accept() {
                        Ok((mut socket, _)) => answer_request(&mut socket, &bodies, respond),
                        Err(_) => std::thread::sleep(Duration::from_millis(20)),
                    }
                }
            })
        };
        Self {
            port,
            bodies,
            stop,
            thread: Some(thread),
        }
    }

    /// The bodies of the agent-loop requests (those with tools), in order.
    fn requests(&self) -> Vec<Value> {
        self.bodies
            .lock()
            .unwrap()
            .iter()
            .filter(|body| {
                body["tools"]
                    .as_array()
                    .is_some_and(|tools| !tools.is_empty())
            })
            .cloned()
            .collect()
    }
}

impl Drop for ModelServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

/// Whether the last message of a request is a prompt that says `start`.
fn asks_for_the_cell(body: &Value) -> bool {
    let Some(last) = body["messages"]
        .as_array()
        .and_then(|messages| messages.last())
    else {
        return false;
    };
    if last["role"] != "user" {
        return false;
    }
    let blocks = last["content"].as_array().cloned().unwrap_or_default();
    let answers_a_tool = blocks.iter().any(|block| block["type"] == "tool_result");
    !answers_a_tool && last["content"].to_string().contains("start")
}

/// One request: its body kept, a stream answered (a `python_repl` call or a text block).
fn answer_request(
    socket: &mut TcpStream,
    bodies: &Mutex<Vec<Value>>,
    respond: fn(&Value) -> Reply,
) {
    use std::fmt::Write as _;
    let _ = socket.set_nonblocking(false);
    let _ = socket.set_read_timeout(Some(Duration::from_secs(10)));
    let mut data = Vec::new();
    let mut buffer = vec![0_u8; 65_536];
    let head_end = loop {
        if let Some(at) = data.windows(4).position(|window| window == b"\r\n\r\n") {
            break at + 4;
        }
        match socket.read(&mut buffer) {
            Ok(0) | Err(_) => return,
            Ok(read) => data.extend_from_slice(&buffer[..read]),
        }
    };
    let head = String::from_utf8_lossy(&data[..head_end]).into_owned();
    let length = head
        .lines()
        .find_map(|line| {
            let (name, value) = line.split_once(':')?;
            if name.eq_ignore_ascii_case("content-length") {
                value.trim().parse::<usize>().ok()
            } else {
                None
            }
        })
        .unwrap_or(0);
    while data.len() < head_end + length {
        match socket.read(&mut buffer) {
            Ok(0) | Err(_) => break,
            Ok(read) => data.extend_from_slice(&buffer[..read]),
        }
    }
    let body: Value = serde_json::from_slice(&data[head_end..]).unwrap_or(Value::Null);
    let reply = respond(&body);
    // The call id depends on the request only (T41 compares two sessions on one server).
    let turn = body["messages"].as_array().map_or(0, Vec::len);
    let count = {
        let mut bodies = bodies.lock().unwrap();
        bodies.push(body);
        bodies.len()
    };
    let usage = json!({ "input_tokens": 10, "output_tokens": 2 });
    std::thread::sleep(reply.delay);
    let (block, delta, stop) = if let Some(code) = reply.code {
        (
            json!({ "type": "tool_use", "id": format!("toolu_ya43_panel_{turn}"),
                "name": "python_repl", "input": {} }),
            json!({ "type": "input_json_delta",
                "partial_json": json!({ "code": code }).to_string() }),
            "tool_use",
        )
    } else {
        (
            json!({ "type": "text", "text": "" }),
            json!({ "type": "text_delta", "text": "answered" }),
            "end_turn",
        )
    };
    let events = [
        (
            "message_start",
            json!({ "type": "message_start", "message": {
            "id": format!("msg_ya43_panel_{count}"), "type": "message", "role": "assistant",
            "model": "ya43-model", "content": [], "stop_reason": null, "stop_sequence": null,
            "usage": usage } }),
        ),
        (
            "content_block_start",
            json!({ "type": "content_block_start", "index": 0, "content_block": block }),
        ),
        (
            "content_block_delta",
            json!({ "type": "content_block_delta", "index": 0, "delta": delta }),
        ),
        (
            "content_block_stop",
            json!({ "type": "content_block_stop", "index": 0 }),
        ),
        (
            "message_delta",
            json!({ "type": "message_delta",
            "delta": { "stop_reason": stop, "stop_sequence": null }, "usage": usage }),
        ),
        ("message_stop", json!({ "type": "message_stop" })),
    ];
    let payload = events
        .iter()
        .fold(String::new(), |mut payload, (event, data)| {
            let _ = write!(payload, "event: {event}\ndata: {data}\n\n");
            payload
        });
    let _ = write!(
        socket,
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
        payload.len()
    );
}

/// The value without its `cache_control` marks (they follow the end of each request).
fn without_cache_marks(value: &Value) -> Value {
    match value {
        Value::Object(map) => Value::Object(
            map.iter()
                .filter(|(key, _)| key.as_str() != "cache_control")
                .map(|(key, item)| (key.clone(), without_cache_marks(item)))
                .collect(),
        ),
        Value::Array(items) => Value::Array(items.iter().map(without_cache_marks).collect()),
        other => other.clone(),
    }
}

/// T41's comparator: the indexes of the requests whose system prompt, tools or messages differ
/// between two runs (the cache marks aside), and any request one run has and the other lacks.
fn differences(left: &[Value], right: &[Value]) -> Vec<usize> {
    (0..left.len().max(right.len()))
        .filter(|&index| match (left.get(index), right.get(index)) {
            (Some(left), Some(right)) => prefix(left) != prefix(right),
            _ => true,
        })
        .collect()
}

/// Changes the first `cache_control` mark found in `value`; `false` when there is none.
fn change_a_cache_mark(value: &mut Value) -> bool {
    match value {
        Value::Object(map) => {
            if let Some(mark) = map.get_mut("cache_control") {
                *mark = json!({ "type": "ephemeral", "ttl": "1h", "ya43": "moved" });
                return true;
            }
            map.values_mut().any(change_a_cache_mark)
        }
        Value::Array(items) => items.iter_mut().any(change_a_cache_mark),
        _ => false,
    }
}

/// Two prompts in a new session on `model`'s home: what the model received, in order.
fn two_prompts(model: &ModelServer, client: &mut Client, second: &str) -> Vec<Value> {
    let before = model.requests().len();
    let (session_id, _) = client.open_session();
    client.ask(&session_id, "start");
    client.ask(&session_id, second);
    model.requests()[before..].to_vec()
}

/// What the model is sent: the system prompt, the tools and the messages.
fn prefix(body: &Value) -> Value {
    without_cache_marks(&json!({
        "system": body["system"],
        "tools": body["tools"],
        "messages": body["messages"],
    }))
}

/// The ACP child on its own home (the workspace) and daemon socket; every frame it wrote is kept.
struct Client {
    child: Child,
    stdin: Option<std::process::ChildStdin>,
    lines: Receiver<String>,
    next_id: u64,
    home: Rc<tempfile::TempDir>,
    socket: PathBuf,
    seen: Vec<Value>,
}

impl Client {
    /// A new home on the faux provider: `setup` writes the workspace before the binary starts.
    fn spawn(script: &Value, env: &[(&str, &str)], setup: impl FnOnce(&Path)) -> Client {
        let home = tempfile::TempDir::new().unwrap();
        std::fs::write(home.path().join("worker-script.json"), script.to_string()).unwrap();
        setup(home.path());
        Client::launch(Rc::new(home), env, &[])
    }

    /// On the loopback model `server`: no faux script, the real engine.
    fn spawn_model(server: &ModelServer) -> Client {
        Client::spawn_model_with(server, |_| {})
    }

    /// The same; `setup` writes the home before the binary starts.
    fn spawn_model_with(server: &ModelServer, setup: impl FnOnce(&Path)) -> Client {
        let home = tempfile::TempDir::new().unwrap();
        let agent_dir = home.path().join(".yusagent");
        std::fs::create_dir_all(&agent_dir).unwrap();
        let model = json!({
            "id": "ya43-model", "name": "ya43", "reasoning": false, "input": ["text"],
            "contextWindow": 200_000, "maxTokens": 32_000,
            "cost": { "input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0 }
        });
        let providers = json!({ "providers": { "ya43": {
            "baseUrl": format!("http://127.0.0.1:{}", server.port), "apiKey": "ya43-dummy",
            "api": "anthropic-messages", "models": [model]
        } } });
        std::fs::write(agent_dir.join("models.json"), providers.to_string()).unwrap();
        std::fs::write(
            agent_dir.join("settings.json"),
            json!({ "defaultProvider": "ya43", "defaultModel": "ya43-model", "permissions": "auto" })
                .to_string(),
        )
        .unwrap();
        setup(home.path());
        Client::launch(Rc::new(home), &[], &[])
    }

    /// Another ACP process on the same home and daemon socket, with `args`.
    fn again(&self, args: &[&str]) -> Client {
        Client::launch(Rc::clone(&self.home), &[], args)
    }

    fn launch(home: Rc<tempfile::TempDir>, env: &[(&str, &str)], args: &[&str]) -> Client {
        let socket = home.path().join("daemon.sock");
        let script_path = home.path().join("worker-script.json");
        // The bundled `edit` skill on the kernel's import path, as `ya_prompt_v2_e2e.rs` (a test
        // binary has no packaged `skills/` next to it).
        let skills = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../skills");
        let mut python_paths = vec![skills.join("edit/src")];
        if let Some(existing) = std::env::var_os("PYTHONPATH") {
            python_paths.extend(std::env::split_paths(&existing));
        }
        let mut command = Command::new(env!("CARGO_BIN_EXE_prime-agent"));
        command
            .env(
                "PYTHONPATH",
                std::env::join_paths(python_paths).expect("skill import paths"),
            )
            .args(["--mode", "acp", "--daemon-socket"])
            .arg(&socket)
            .args(args)
            .env("HOME", home.path())
            .env("PRIME_AGENT_FAUX_SCRIPT", &script_path)
            .env("PRIME_AGENT_KERNEL_PYTHON", kernel_python())
            .env(
                pa_daemon::worker::WORKER_SUPERVISOR_LOST_EXIT_MS_ENV,
                "15000",
            )
            .env_remove("PRIME_AGENT_CODING_AGENT_DIR")
            // The product's defaults (prompt version 2), as `ya_prompt_v2_e2e.rs`.
            .env_remove("RLM_MAX_DEPTH")
            .env_remove("RLM_DEPTH")
            .env_remove("PRIME_AGENT_PROMPT_VERSION")
            .current_dir(home.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        for (name, value) in env {
            command.env(name, value);
        }
        let mut child = command.spawn().expect("binary present");
        let stdin = child.stdin.take();
        let stdout = child.stdout.take().expect("stdout piped");
        let (tx, lines) = channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { return };
                if tx.send(line).is_err() {
                    return;
                }
            }
        });
        Client {
            child,
            stdin,
            lines,
            next_id: 0,
            home,
            socket,
            seen: Vec::new(),
        }
    }

    /// Closes stdin and waits for the process: the bridge detaches, the session stays resident.
    fn close(&mut self) {
        drop(self.stdin.take());
        let deadline = Instant::now() + Duration::from_secs(15);
        while Instant::now() < deadline {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }

    fn send(&mut self, frame: &Value) {
        let stdin = self.stdin.as_mut().expect("stdin open");
        writeln!(stdin, "{frame}").unwrap();
        stdin.flush().unwrap();
    }

    fn request(&mut self, method: &str, params: &Value) -> u64 {
        self.next_id += 1;
        let id = self.next_id;
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }));
        id
    }

    /// Whether the view is visible (`_yus/kernel/watch`).
    fn watch(&mut self, session_id: &str, open: bool) {
        self.send(&json!({ "jsonrpc": "2.0", "method": WATCH,
            "params": { "sessionId": session_id, "open": open } }));
    }

    /// Reads one frame into `seen` within `left`; `false` when none came.
    fn read_one(&mut self, left: Duration) -> bool {
        match self.lines.recv_timeout(left) {
            Ok(line) => {
                let frame: Value = serde_json::from_str(&line).expect("a JSON line");
                self.seen.push(frame);
                true
            }
            Err(_) => false,
        }
    }

    /// The index in `seen` of the first frame from `from` on that matches `pred`, within `within`.
    fn wait_within(
        &mut self,
        from: usize,
        within: Duration,
        what: &str,
        pred: impl Fn(&Value) -> bool,
    ) -> usize {
        if let Some(found) = self.seen.iter().skip(from).position(&pred) {
            return from + found;
        }
        let deadline = Instant::now() + within;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            assert!(
                !left.is_zero() && self.read_one(left),
                "timed out waiting for {what}; frames: {:?}",
                self.seen
            );
            if pred(self.seen.last().expect("a frame")) {
                return self.seen.len() - 1;
            }
        }
    }

    fn wait_for(&mut self, from: usize, what: &str, pred: impl Fn(&Value) -> bool) -> usize {
        self.wait_within(from, TIMEOUT, what, pred)
    }

    /// Every frame that comes within `during`.
    fn drain(&mut self, during: Duration) {
        let deadline = Instant::now() + during;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() || !self.read_one(left) {
                return;
            }
        }
    }

    /// The response to `id`.
    fn wait_response(&mut self, id: u64) -> Value {
        let at = self.wait_for(0, &format!("the response to {id}"), |frame| {
            frame["id"] == json!(id)
                && (frame.get("result").is_some() || frame.get("error").is_some())
        });
        self.seen[at].clone()
    }

    fn call(&mut self, method: &str, params: &Value) -> Value {
        let id = self.request(method, params);
        self.wait_response(id)
    }

    fn initialize(&mut self) {
        let _ = self.call(
            "initialize",
            &json!({
                "protocolVersion": 1,
                "clientCapabilities": {},
                "clientInfo": { "name": "ya-acp-kernel-e2e", "version": "0.0.1" },
            }),
        );
    }

    /// `initialize` then `session/new`: the session id and the session file.
    fn open_session(&mut self) -> (String, PathBuf) {
        self.initialize();
        let new = self.call("session/new", &json!({ "mcpServers": [] }));
        let result = &new["result"];
        let id = result["sessionId"]
            .as_str()
            .unwrap_or_else(|| panic!("a session: {new}"))
            .to_string();
        let path = result["_meta"][META]["saved"]["path"]
            .as_str()
            .unwrap_or_else(|| panic!("saved.path: {new}"));
        (id, PathBuf::from(path))
    }

    /// `initialize` then `session/load` of the conversation in `file` (a process started with
    /// `--resume`), as the extension resumes (`session.ts`): the session id, the file's.
    fn load_session(&mut self, file: &Path) -> String {
        self.initialize();
        let id = file_id(file);
        let loaded = self.call(
            "session/load",
            &json!({ "sessionId": id.as_str(), "mcpServers": [] }),
        );
        assert!(
            loaded.get("result").is_some(),
            "the conversation loads: {loaded}"
        );
        id
    }

    fn prompt(&mut self, session_id: &str, text: &str) -> u64 {
        self.request(
            "session/prompt",
            &json!({ "sessionId": session_id, "prompt": [{ "type": "text", "text": text }] }),
        )
    }

    /// A prompt answered `end_turn`.
    fn ask(&mut self, session_id: &str, text: &str) {
        let id = self.prompt(session_id, text);
        let answered = self.wait_response(id);
        assert_eq!(
            answered["result"]["stopReason"], "end_turn",
            "the prompt {text:?} is answered: {answered}"
        );
    }

    /// The first `changed` from `from` on that carries the server with a port: its index, its row.
    fn wait_server(&mut self, from: usize) -> (usize, Value) {
        let at = self.wait_within(
            from,
            KERNEL_WAIT,
            "the server listed with its port",
            server_listening,
        );
        let row = server_row(commands(&self.seen[at]).expect("commands"))
            .expect("the server")
            .clone();
        (at, row)
    }

    /// The first `changed` from `from` on that carries variables naming `name`: its list.
    fn wait_variables(&mut self, from: usize, name: &str) -> Vec<Value> {
        let at = self.wait_within(
            from,
            KERNEL_WAIT,
            &format!("the variable {name}"),
            |frame| variables(frame).is_some_and(|rows| rows.iter().any(|row| row["name"] == name)),
        );
        variables(&self.seen[at]).expect("variables").to_vec()
    }

    /// Ticket 51 (T-A3): the variable `name` listed once the kernel's restore is done. Opening the
    /// view reads the variables once (`ya_turns/kernel.rs`, `Input::Watch`): a read before the
    /// restore ends lists nothing, so the view is closed and opened again each second.
    fn wait_restored(&mut self, session_id: &str, name: &str) {
        let deadline = Instant::now() + KERNEL_WAIT;
        let listed = |frame: &Value| {
            variables(frame).is_some_and(|rows| rows.iter().any(|row| row["name"] == name))
        };
        while Instant::now() < deadline {
            let from = self.seen.len();
            self.watch(session_id, false);
            self.watch(session_id, true);
            self.drain(Duration::from_secs(1));
            if self.seen[from..].iter().any(listed) {
                return;
            }
        }
        panic!("the variable {name} never listed; frames: {:?}", self.seen);
    }

    fn path(&self, name: &str) -> PathBuf {
        self.home.path().join(name)
    }

    /// A prompt answered `end_turn`: its `turnStart` (ticket 51, as `ya_acp_rewind_e2e.rs`).
    fn ask_start(&mut self, session_id: &str, text: &str) -> Value {
        let from = self.seen.len();
        let id = self.prompt(session_id, text);
        let at = self.wait_for(from, "the prompt's turnStart", |frame| {
            turn_start(frame).is_some_and(|start| start["origin"] == "prompt")
        });
        let start = turn_start(&self.seen[at]).cloned().expect("a turnStart");
        let answered = self.wait_response(id);
        assert_eq!(
            answered["result"]["stopReason"], "end_turn",
            "the prompt {text:?} is answered: {answered}"
        );
        start
    }

    /// A rewind to `start`'s `rewindTo`, answered `{}` (ticket 51, as `ya_acp_rewind_e2e.rs`).
    fn rewind_to(&mut self, session_id: &str, start: &Value) {
        let to = start["rewindTo"]
            .as_str()
            .unwrap_or_else(|| panic!("a rewindTo: {start}"));
        let answer = self.call(REWIND, &json!({ "sessionId": session_id, "to": to }));
        assert_eq!(
            answer["result"],
            json!({}),
            "the rewind is accepted: {answer}"
        );
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        // The sandboxed supervisor goes with the test.
        if let Ok(mut stream) = pa_types::platform::transport::connect_blocking(&self.socket) {
            let frame = json!({
                "type": "command", "id": "shutdown-test",
                "protocol": { "name": "prime-agent.daemon", "version": pa_types::daemon::DAEMON_PROTOCOL_VERSION },
                "command": { "type": "shutdown" },
            });
            let _ = writeln!(stream, "{frame}");
            let _ = stream.flush();
            std::thread::sleep(Duration::from_millis(300));
        }
    }
}

/// T37. A server left running is listed with its port while the view is visible; the awaited
/// one-shot `true` is not listed (`background`, answer Q-4-1).
#[test]
fn a_server_left_running_is_listed_with_its_port_while_the_view_is_visible() {
    let mut client = Client::spawn(
        &json!({ "engine": "faux", "responses": [cell("call-1", &server(0)), { "text": "done" }] }),
        &[],
        |_| {},
    );
    let (session_id, _) = client.open_session();
    client.watch(&session_id, true);
    let from = client.seen.len();
    client.ask(&session_id, "start a server");
    let (at, row) = client.wait_server(from);
    let listed = commands(&client.seen[at]).expect("commands").to_vec();
    assert_eq!(
        client.seen[at]["params"]["sessionId"],
        json!(session_id),
        "the ACP session's id"
    );
    assert_eq!(
        listed.len(),
        1,
        "only the command left running, not the awaited `true`: {listed:?}"
    );
    assert_eq!(row["status"], "running", "{row}");
    assert_eq!(row["killed"], false, "{row}");
    assert_eq!(row["exitCode"], Value::Null, "{row}");
    assert!(row["startedAt"].is_string(), "{row}");
    assert!(
        row.get("durationMs").is_none(),
        "a running command has no duration: {row}"
    );
    let port = ports(&row)[0];
    assert!(
        TcpStream::connect(("127.0.0.1", port)).is_ok(),
        "the port listed is the server's: {port}"
    );
}

/// T37b. While the view is hidden nothing probes the ports (answer 3): the server, listed at the
/// turn's end before it listens, gets no port; showing the view reads it at once.
#[test]
fn a_hidden_view_starts_no_probe_and_showing_it_reads_the_ports() {
    let mut client = Client::spawn(
        &json!({ "engine": "faux", "responses": [cell("call-1", &server(6)), { "text": "done" }] }),
        &[],
        |_| {},
    );
    let (session_id, _) = client.open_session();
    let from = client.seen.len();
    client.ask(&session_id, "start a server");
    let listed = client.wait_within(from, KERNEL_WAIT, "the server listed", |frame| {
        commands(frame).is_some_and(|rows| server_row(rows).is_some())
    });
    let row = server_row(commands(&client.seen[listed]).expect("commands"))
        .expect("the server")
        .clone();
    assert!(ports(&row).is_empty(), "listed before it listens: {row}");
    // It listens 6 s after its start; 12 s with the view hidden bring no port.
    client.drain(Duration::from_secs(12));
    assert!(
        !client.seen[listed..].iter().any(server_listening),
        "no probe while the view is hidden: {:?}",
        &client.seen[listed..]
    );
    let shown_at = Instant::now();
    let from = client.seen.len();
    client.watch(&session_id, true);
    let (_, row) = client.wait_server(from);
    assert!(
        shown_at.elapsed() < Duration::from_secs(3),
        "read when the view shows, not at the next heartbeat: {:?}",
        shown_at.elapsed()
    );
    assert!(!ports(&row).is_empty());
}

/// T38, T39. The panel tails a command, then stops it: `{ killed: true }`, then the row
/// `finished` with `killed: true` and its duration; a second stop finds it ended.
#[test]
fn the_panel_tails_and_stops_a_command() {
    let mut client = Client::spawn(
        &json!({ "engine": "faux", "responses": [cell("call-1", &server(0)), { "text": "done" }] }),
        &[],
        |_| {},
    );
    let (session_id, _) = client.open_session();
    client.watch(&session_id, true);
    let from = client.seen.len();
    client.ask(&session_id, "start a server");
    let (_, row) = client.wait_server(from);
    let id = row["id"].as_str().expect("an id").to_string();
    let tail = client.call(
        TAIL,
        &json!({ "sessionId": session_id, "id": id, "lines": 7 }),
    );
    assert!(
        result_of(&tail, "the tail")["tail"]
            .as_str()
            .is_some_and(|text| text.contains("Serving HTTP")),
        "the server's lines: {tail}"
    );
    let from = client.seen.len();
    let stopped = client.call(KILL, &json!({ "sessionId": session_id, "id": id }));
    assert_eq!(result_of(&stopped, "the stop"), &json!({ "killed": true }));
    let at = client.wait_within(from, KERNEL_WAIT, "the server finished", |frame| {
        commands(frame)
            .and_then(server_row)
            .is_some_and(|row| row["status"] == "finished")
    });
    let row = server_row(commands(&client.seen[at]).expect("commands"))
        .expect("the server")
        .clone();
    assert_eq!(row["killed"], true, "stopped by the panel: {row}");
    assert!(
        row["durationMs"].is_u64(),
        "a finished command's duration: {row}"
    );
    let again = client.call(KILL, &json!({ "sessionId": session_id, "id": id }));
    assert_eq!(
        result_of(&again, "the second stop"),
        &json!({ "killed": false })
    );
    let unknown = client.call(TAIL, &json!({ "sessionId": "not-this-one", "id": id }));
    assert_eq!(unknown["error"]["code"], -32603, "{unknown}");
}

/// T40. The variables a cell made, listed at its end (the view hidden: a read on the event), then
/// previewed; a name that is not a variable is refused.
#[test]
fn the_variables_a_cell_made_are_listed_and_previewed() {
    let code = "x = 1\ndata = list(range(5000))\ndef f(a, b=2):\n    return a\nprint('made')";
    let mut client = Client::spawn(
        &json!({ "engine": "faux", "responses": [cell("call-1", code), { "text": "done" }] }),
        &[],
        |_| {},
    );
    let (session_id, _) = client.open_session();
    let from = client.seen.len();
    client.ask(&session_id, "make variables");
    let rows = client.wait_variables(from, "f");
    let listed = names(&rows);
    for name in ["x", "data", "f"] {
        assert!(
            listed.iter().any(|listed| listed == name),
            "{name} in {listed:?}"
        );
    }
    for name in ["bash", "read", "edit", "rlm", "asyncio", "os", "sys"] {
        assert!(
            !listed.iter().any(|listed| listed == name),
            "{name} not in {listed:?}"
        );
    }
    assert_eq!(variable(&rows, "x")["type"], "int");
    assert_eq!(variable(&rows, "x")["value"], "1");
    assert_eq!(variable(&rows, "data")["len"], 5000);
    assert_eq!(variable(&rows, "data")["unit"], "items");
    assert_eq!(variable(&rows, "f")["signature"], "(a, b=2)");
    let shown = client.call(PREVIEW, &json!({ "sessionId": session_id, "name": "data" }));
    let shown = result_of(&shown, "the preview of data");
    assert_eq!(shown["style"], "code", "{shown}");
    assert_eq!(shown["truncated"], true, "{shown}");
    assert!(
        shown["preview"]
            .as_str()
            .is_some_and(|text| text.starts_with("[0, 1, 2")),
        "{shown}"
    );
    let one = client.call(PREVIEW, &json!({ "sessionId": session_id, "name": "x" }));
    assert_eq!(
        result_of(&one, "the preview of x"),
        &json!({ "preview": "1", "style": "code", "truncated": false })
    );
    let unknown = client.call(PREVIEW, &json!({ "sessionId": session_id, "name": "nope" }));
    assert_eq!(unknown["error"]["code"], -32603, "{unknown}");
    assert_eq!(details(&unknown), "Unknown variable", "{unknown}");
}

/// T40b (answer 3): the variables are read off the cell queue: showing the view while a cell
/// sleeps lists them in under a second, before the cell ends; a preview is refused with `busy`
/// until it ends.
#[test]
fn the_variables_are_read_while_a_cell_runs_and_a_preview_waits_for_it() {
    let slow = "import time\ny = 2\nopen('started', 'w').write('x')\ntime.sleep(4)\nopen('ended', 'w').write('x')\nprint('slept')";
    let mut client = Client::spawn(
        &json!({ "engine": "faux", "responses": [
            cell("call-1", "x = 1\nprint(x)"),
            { "text": "first done" },
            cell("call-2", slow),
            { "text": "second done" },
        ] }),
        &[],
        |_| {},
    );
    let (session_id, _) = client.open_session();
    client.ask(&session_id, "make x");
    let prompt = client.prompt(&session_id, "sleep");
    wait_file(&client.path("started"));
    let busy = client.call(PREVIEW, &json!({ "sessionId": session_id, "name": "x" }));
    assert_eq!(busy["error"]["code"], -32603, "{busy}");
    assert_eq!(details(&busy), "busy", "{busy}");
    let shown_at = Instant::now();
    let from = client.seen.len();
    client.watch(&session_id, true);
    let rows = client.wait_variables(from, "y");
    let took = shown_at.elapsed();
    assert!(
        !client.path("ended").exists(),
        "listed while the cell runs, not after it"
    );
    assert!(took < Duration::from_secs(1), "answered at once: {took:?}");
    assert!(names(&rows).iter().any(|name| name == "x"), "{rows:?}");
    let answered = client.wait_response(prompt);
    assert_eq!(answered["result"]["stopReason"], "end_turn", "{answered}");
    let after = client.call(PREVIEW, &json!({ "sessionId": session_id, "name": "y" }));
    assert_eq!(
        result_of(&after, "the preview after the cell"),
        &json!({ "preview": "2", "style": "code", "truncated": false })
    );
}

/// T40c (guard, §Q.15): the case of Yusuf's control. A server left running and the view shown,
/// then one turn of two slow cells; a preview of the variable they make, asked during the second
/// cell, is refused with `busy` in under a second, before that cell ends.
#[test]
fn a_preview_during_the_second_slow_cell_of_a_turn_is_busy_at_once() {
    let server = "import sys\nh = bash(f'exec {sys.executable} -u -m http.server 0 --bind 127.0.0.1')\nx = 41";
    let slow = |tag: &str| {
        format!("import time\nslow = 1\nopen('{tag}', 'w').write('x')\ntime.sleep(4)\nopen('{tag}-end', 'w').write('x')")
    };
    let mut client = Client::spawn(
        &json!({ "engine": "faux", "responses": [
            cell("call-1", server),
            { "text": "server left running" },
            cell("call-2", &slow("first")),
            cell("call-3", &slow("second")),
            { "text": "slept twice" },
        ] }),
        &[],
        |_| {},
    );
    let (session_id, _) = client.open_session();
    client.ask(&session_id, "start a server");
    client.watch(&session_id, true);
    let prompt = client.prompt(&session_id, "sleep twice");
    wait_file(&client.path("second"));
    let asked_at = Instant::now();
    let busy = client.call(PREVIEW, &json!({ "sessionId": session_id, "name": "slow" }));
    let took = asked_at.elapsed();
    assert_eq!(details(&busy), "busy", "{busy}");
    assert!(
        !client.path("second-end").exists(),
        "answered while the second cell runs"
    );
    assert!(took < Duration::from_secs(1), "answered at once: {took:?}");
    let answered = client.wait_response(prompt);
    assert_eq!(answered["result"]["stopReason"], "end_turn", "{answered}");
}

/// T41 (guard, accepted as such, §Q.12): the same two prompts in two sessions of one workspace,
/// one of them read by the panel between its prompts (view shown, variables, a preview, a
/// tail): the model receives the same system prompt, tools and messages ([`differences`]).
#[test]
fn the_panel_changes_nothing_the_model_receives() {
    let model = ModelServer::start();
    let mut first = Client::spawn_model(&model);
    let sent_plain = two_prompts(&model, &mut first, "next");
    first.close();
    assert_eq!(
        sent_plain.len(),
        3,
        "the cell's call, its answer, the second prompt: {sent_plain:?}"
    );

    let mut second = first.again(&[]);
    let (read, _) = second.open_session();
    let from = second.seen.len();
    second.ask(&read, "start");
    second.watch(&read, true);
    let rows = second.wait_variables(from, "x");
    assert_eq!(variable(&rows, "x")["value"], "41");
    let shown = second.call(PREVIEW, &json!({ "sessionId": read, "name": "x" }));
    assert_eq!(result_of(&shown, "the preview")["preview"], "41");
    let at = second.wait_within(from, KERNEL_WAIT, "the command left running", |frame| {
        commands(frame).is_some_and(|rows| !rows.is_empty())
    });
    let id = commands(&second.seen[at]).expect("commands")[0]["id"]
        .as_str()
        .expect("an id")
        .to_string();
    let tail = second.call(TAIL, &json!({ "sessionId": read, "id": id, "lines": 7 }));
    let _ = result_of(&tail, "the tail");
    second.ask(&read, "next");
    let sent_read: Vec<Value> = model.requests()[sent_plain.len()..].to_vec();
    assert_eq!(
        differences(&sent_plain, &sent_read),
        Vec::<usize>::new(),
        "the panel's reads changed what the model receives"
    );
}

/// T41's positive control (answer 8, §Q.12): the same comparator sees a difference where there is
/// one. Two real sessions whose second prompt differs: request 2 only. On copies of the first
/// run's requests: a system prompt or a tool changed in one request is that request; a cache mark
/// moved is no difference (the only thing the comparator leaves out).
#[test]
fn t41_comparator_sees_a_changed_prefix() {
    let model = ModelServer::start();
    let mut first = Client::spawn_model(&model);
    let plain = two_prompts(&model, &mut first, "next");
    first.close();
    let mut second = first.again(&[]);
    let other = two_prompts(&model, &mut second, "later");
    assert_eq!(differences(&plain, &plain), Vec::<usize>::new());
    assert_eq!(
        differences(&plain, &other),
        vec![2],
        "only the request of the second prompt differs"
    );
    let mut system = plain.clone();
    system[1]["system"] = json!([{ "type": "text", "text": "another system prompt" }]);
    assert_eq!(
        differences(&plain, &system),
        vec![1],
        "a system prompt changed"
    );
    let mut tools = plain.clone();
    tools[0]["tools"][0]["description"] = json!("another description");
    assert_eq!(differences(&plain, &tools), vec![0], "a tool changed");
    let mut fewer = plain.clone();
    fewer.pop();
    assert_eq!(differences(&plain, &fewer), vec![2], "a request missing");
    let mut marks = plain.clone();
    assert!(
        change_a_cache_mark(&mut marks[2]),
        "a cache mark in request 2: {}",
        marks[2]
    );
    assert_eq!(
        differences(&plain, &marks),
        Vec::<usize>::new(),
        "a cache mark is no difference"
    );
}

/// T42. Neither a provider key in the daemon's environment nor a key stored in `auth.json` reaches
/// the panel, in a variable, a preview or a command's lines; a variable the user names in
/// `kernel.envAllowlist` does (answer 5, S-a, the limit noted in §Q.7).
#[test]
fn the_panel_shows_no_provider_key() {
    let code = "import os\ntoken = os.environ.get('YA43_SERVICE_TOKEN')\nprovider = os.environ.get('ANTHROPIC_API_KEY')\nh = bash('env; sleep 300')\nprint('ok')";
    let mut client = Client::spawn(
        &json!({ "engine": "faux", "responses": [cell("call-1", code), { "text": "done" }] }),
        &[
            ("ANTHROPIC_API_KEY", PROVIDER_KEY),
            ("YA43_SERVICE_TOKEN", ALLOWED_TOKEN),
        ],
        |home| {
            let agent = home.join(".yusagent");
            std::fs::create_dir_all(&agent).unwrap();
            std::fs::write(
                agent.join("auth.json"),
                json!({ "serper": { "type": "api_key", "key": STORED_KEY } }).to_string(),
            )
            .unwrap();
            std::fs::write(
                agent.join("settings.json"),
                json!({ "kernel": { "envAllowlist": ["YA43_SERVICE_TOKEN"] } }).to_string(),
            )
            .unwrap();
        },
    );
    let (session_id, _) = client.open_session();
    client.watch(&session_id, true);
    let from = client.seen.len();
    client.ask(&session_id, "read the environment");
    let rows = client.wait_variables(from, "token");
    assert_eq!(
        variable(&rows, "token")["value"],
        format!("'{ALLOWED_TOKEN}'"),
        "a variable named in kernel.envAllowlist is shown (S-a)"
    );
    assert_eq!(variable(&rows, "provider")["value"], "None");
    let at = client.wait_within(from, KERNEL_WAIT, "the command", |frame| {
        commands(frame).is_some_and(|rows| !rows.is_empty())
    });
    let id = commands(&client.seen[at]).expect("commands")[0]["id"]
        .as_str()
        .expect("an id")
        .to_string();
    let deadline = Instant::now() + KERNEL_WAIT;
    loop {
        let tail = client.call(
            TAIL,
            &json!({ "sessionId": session_id, "id": id, "lines": 200 }),
        );
        let text = result_of(&tail, "the tail")["tail"]
            .as_str()
            .unwrap_or_default()
            .to_string();
        if text.contains("YA43_SERVICE_TOKEN") {
            assert!(text.contains(ALLOWED_TOKEN), "{text}");
            break;
        }
        assert!(
            Instant::now() < deadline,
            "the command's environment: {text}"
        );
        std::thread::sleep(Duration::from_millis(200));
    }
    let preview = client.call(
        PREVIEW,
        &json!({ "sessionId": session_id, "name": "provider" }),
    );
    let _ = result_of(&preview, "the preview");
    let frames = Value::Array(client.seen.clone()).to_string();
    assert!(
        !frames.contains(PROVIDER_KEY),
        "a frame to the client holds the provider key"
    );
    assert!(
        !frames.contains(STORED_KEY),
        "a frame to the client holds the key stored in auth.json"
    );
}

// yusAgent (YA-18, ticket 52): a command stopped by the user (`docs/tickets/52-arret-par-l-utilisateur.md`,
// §5 and §6). T44 to T48 run on the loopback model of `ticket52_reply`, which keeps each request's body.

/// The cell that touches `TICKET52_SECOND_CELL` in the workspace, then waits 6 s: the panel stops a
/// command while it runs (T45).
const TICKET52_WAIT_CELL: &str =
    "import asyncio, pathlib\npathlib.Path('ticket52-second-cell').touch()\nawait asyncio.sleep(6)\nprint('waited')";
/// The file the second cell of T45 touches when it starts.
const TICKET52_SECOND_CELL: &str = "ticket52-second-cell";
/// A server started by an awaited `nohup … &`: the cell reads its result, the group runs on (T46).
const TICKET52_DETACH_CELL: &str = "import sys\nr = await bash(f'nohup {sys.executable} -u -m http.server 0 --bind 127.0.0.1 >/dev/null 2>&1 </dev/null & echo $!')\nprint('detached', r.exit_code)";
/// The same, with a child that ends on its own 2 s later (T48).
const TICKET52_SHORT_CELL: &str =
    "r = await bash('nohup sleep 2 >/dev/null 2>&1 </dev/null & echo $!')\nprint('detached', r.exit_code)";
/// How long the final answer of `serve-late` waits before it is sent (T47).
const TICKET52_LATE: Duration = Duration::from_secs(6);
/// How long a test watches for a request that must not come.
const TICKET52_QUIET: Duration = Duration::from_secs(5);
/// The prompts `ticket52_reply` knows, longest first.
const TICKET52_PROMPTS: [&str; 7] = [
    "serve-wait",
    "serve-late",
    "serve",
    "detach-short",
    "detach",
    "next",
    "read",
];

/// The text blocks of a request's messages, tool results included, in order.
fn texts(body: &Value) -> Vec<String> {
    fn walk(value: &Value, out: &mut Vec<String>) {
        match value {
            Value::Object(map) => {
                for key in ["text", "content"] {
                    if let Some(Value::String(text)) = map.get(key) {
                        out.push(text.clone());
                    }
                }
                for (key, item) in map {
                    if key != "text" {
                        walk(item, out);
                    }
                }
            }
            Value::Array(items) => items.iter().for_each(|item| walk(item, out)),
            _ => {}
        }
    }
    let mut out = Vec::new();
    walk(&body["messages"], &mut out);
    out
}

/// The last prompt of a request among `TICKET52_PROMPTS`, and the tool results after it.
fn ticket52_prompt(body: &Value) -> (Option<&'static str>, usize) {
    prompt_among(body, &TICKET52_PROMPTS)
}

/// The answers of the ticket 52 model, from the last prompt and the tool results since:
/// - `serve`: the server left running (`server(0)`), then a text;
/// - `serve-wait`: the server, then `TICKET52_WAIT_CELL`, then a text;
/// - `serve-late`: the server, then a text sent `TICKET52_LATE` later;
/// - `detach`, `detach-short`: their cell, then a text;
/// - `read` (ticket 53): `h.poll()`, the result of the server `serve` left running, then a text;
/// - anything else: a text.
fn ticket52_reply(body: &Value) -> Reply {
    let (prompt, results) = ticket52_prompt(body);
    let code = match (prompt, results) {
        (Some("serve" | "serve-wait" | "serve-late"), 0) => Some(server(0)),
        (Some("serve-wait"), 1) => Some(TICKET52_WAIT_CELL.to_string()),
        (Some("detach"), 0) => Some(TICKET52_DETACH_CELL.to_string()),
        (Some("detach-short"), 0) => Some(TICKET52_SHORT_CELL.to_string()),
        (Some("read"), 0) => Some("print(h.poll())".to_string()),
        _ => None,
    };
    let delay = if code.is_none() && prompt == Some("serve-late") {
        TICKET52_LATE
    } else {
        Duration::ZERO
    };
    Reply { code, delay }
}

/// Whether `text` is the line the model gets for the command of `row` stopped by the user (Q2,
/// accepted as is). The panel's rows carry no pid: any number.
fn is_stopped_text(text: &str, row: &Value) -> bool {
    let command = row["command"].as_str().expect("a command");
    let head = format!(
        "[command-stopped] The user stopped the background command {} (pid ",
        serde_json::to_string(command).expect("a JSON string")
    );
    text.strip_prefix(&head)
        .and_then(|rest| rest.strip_suffix(").").map(str::to_string))
        .is_some_and(|pid| !pid.is_empty() && pid.chars().all(|c| c.is_ascii_digit()))
}

/// How many text blocks of `body` are the stopped line of `row`.
fn stopped_lines(body: &Value, row: &Value) -> usize {
    texts(body)
        .iter()
        .filter(|text| is_stopped_text(text, row))
        .count()
}

/// How many text blocks of `body` hold `needle`.
fn holding(body: &Value, needle: &str) -> usize {
    texts(body)
        .iter()
        .filter(|text| text.contains(needle))
        .count()
}

/// Waits until the model got `count` requests.
fn wait_requests(model: &ModelServer, count: usize) {
    let deadline = Instant::now() + TIMEOUT;
    while model.requests().len() < count {
        assert!(
            Instant::now() < deadline,
            "the model got {} requests, not {count}",
            model.requests().len()
        );
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Stops the command `id` by the panel, and waits for its row finished and `killed`.
fn stop_by_the_panel(client: &mut Client, session_id: &str, id: &str) {
    let from = client.seen.len();
    let stopped = client.call(KILL, &json!({ "sessionId": session_id, "id": id }));
    assert_eq!(result_of(&stopped, "the stop"), &json!({ "killed": true }));
    let _ = client.wait_within(from, KERNEL_WAIT, "the server finished", |frame| {
        commands(frame).and_then(server_row).is_some_and(|row| {
            row["id"] == id && row["status"] == "finished" && row["killed"] == true
        })
    });
}

/// The first server row of a `changed` from `from` on.
fn wait_server_row(client: &mut Client, from: usize) -> Value {
    let at = client.wait_within(from, KERNEL_WAIT, "the server listed", |frame| {
        commands(frame).and_then(server_row).is_some()
    });
    server_row(commands(&client.seen[at]).expect("commands"))
        .expect("the server")
        .clone()
}

/// Checks that the request answering the prompt `next` carries the stopped line of `row` once,
/// just before the prompt.
fn assert_next_carries(body: &Value, row: &Value) {
    let texts = texts(body);
    let at = texts
        .iter()
        .position(|text| is_stopped_text(text, row))
        .unwrap_or_else(|| panic!("the request of `next` carries the stopped line: {texts:?}"));
    assert_eq!(
        stopped_lines(body, row),
        1,
        "the stopped line once: {texts:?}"
    );
    assert_eq!(
        texts.get(at + 1).map(String::as_str),
        Some("next"),
        "the stopped text just before the prompt: {texts:?}"
    );
}

/// T44. A server left running, stopped by the panel while the session is idle: no turn, no request
/// to the model; the next prompt's request carries `[command-stopped] …` once, just before the
/// prompt, with the same system prompt and tools as the request before it.
#[test]
fn a_command_stopped_while_idle_wakes_nothing_and_rides_the_next_prompt() {
    let model = ModelServer::start_with(ticket52_reply);
    let mut client = Client::spawn_model(&model);
    let (session_id, _) = client.open_session();
    let from = client.seen.len();
    client.ask(&session_id, "serve");
    let row = wait_server_row(&mut client, from);
    let before = model.requests().len();
    assert_eq!(before, 2, "the cell's call and its answer");
    stop_by_the_panel(&mut client, &session_id, row["id"].as_str().expect("an id"));
    client.drain(TICKET52_QUIET);
    assert_eq!(
        model.requests().len(),
        before,
        "a stop by the user while idle wakes the agent: {:?}",
        model.requests().last().map(texts)
    );
    client.ask(&session_id, "next");
    let requests = model.requests();
    assert_eq!(requests.len(), before + 1, "one request for `next`");
    assert_next_carries(&requests[before], &row);
    for part in ["system", "tools"] {
        assert_eq!(
            without_cache_marks(&requests[before][part]),
            without_cache_marks(&requests[before - 1][part]),
            "the {part} changed"
        );
    }
}

/// T45. Stopped while the second cell of a turn runs: the run stops after that cell, and the turn
/// the line opens carries it in its request; three requests, as the same turn without a stop.
#[test]
fn a_command_stopped_during_a_turn_rides_the_next_request_without_an_extra_one() {
    let model = ModelServer::start_with(ticket52_reply);
    let mut client = Client::spawn_model(&model);
    let (session_id, _) = client.open_session();
    let from = client.seen.len();
    let _ = client.prompt(&session_id, "serve-wait");
    let row = wait_server_row(&mut client, from);
    wait_file(&client.path(TICKET52_SECOND_CELL));
    stop_by_the_panel(&mut client, &session_id, row["id"].as_str().expect("an id"));
    wait_requests(&model, 3);
    client.drain(TICKET52_QUIET);
    let requests = model.requests();
    assert_eq!(
        requests.len(),
        3,
        "the server's cell, the second cell, the answer: no extra request"
    );
    assert_eq!(
        stopped_lines(&requests[2], &row),
        1,
        "the request after the second cell carries the stop: {:?}",
        texts(&requests[2])
    );
}

/// T46. A server started by an awaited `nohup … &` whose group runs on after its result: listed
/// with its port, stopped by the panel (its port closes), and the next prompt carries the stop.
#[test]
fn an_awaited_command_whose_group_runs_on_is_listed_and_stopped() {
    let model = ModelServer::start_with(ticket52_reply);
    let mut client = Client::spawn_model(&model);
    let (session_id, _) = client.open_session();
    client.watch(&session_id, true);
    let from = client.seen.len();
    client.ask(&session_id, "detach");
    let (_, row) = client.wait_server(from);
    let port = ports(&row)[0];
    stop_by_the_panel(&mut client, &session_id, row["id"].as_str().expect("an id"));
    let deadline = Instant::now() + KERNEL_WAIT;
    while TcpStream::connect(("127.0.0.1", port)).is_ok() {
        assert!(
            Instant::now() < deadline,
            "port {port} still open after the stop"
        );
        std::thread::sleep(Duration::from_millis(100));
    }
    let before = model.requests().len();
    client.ask(&session_id, "next");
    let requests = model.requests();
    assert_eq!(requests.len(), before + 1, "one request for `next`");
    assert_next_carries(&requests[before], &row);
}

/// T47. Stopped while the model writes the turn's final answer (sent `TICKET52_LATE` later): no
/// extra request once the turn ends; the next prompt carries the stop.
#[test]
fn a_command_stopped_during_the_final_answer_wakes_nothing() {
    let model = ModelServer::start_with(ticket52_reply);
    let mut client = Client::spawn_model(&model);
    let (session_id, _) = client.open_session();
    let from = client.seen.len();
    let asked = client.prompt(&session_id, "serve-late");
    let row = wait_server_row(&mut client, from);
    wait_requests(&model, 2);
    stop_by_the_panel(&mut client, &session_id, row["id"].as_str().expect("an id"));
    let answered = client.wait_response(asked);
    assert_eq!(answered["result"]["stopReason"], "end_turn", "{answered}");
    client.drain(TICKET52_QUIET);
    assert_eq!(
        model.requests().len(),
        2,
        "a stop during the final answer wakes the agent: {:?}",
        model.requests().last().map(texts)
    );
    client.ask(&session_id, "next");
    let requests = model.requests();
    assert_eq!(requests.len(), 3, "one request for `next`");
    assert_next_carries(&requests[2], &row);
}

/// T48 (guard). An awaited `nohup sleep 2 & echo $!` that ends on its own: no notice and no request
/// to the model; the next prompt carries neither `[bash-done]` nor `[command-stopped]`.
#[test]
fn an_awaited_command_that_ends_on_its_own_sends_nothing() {
    let model = ModelServer::start_with(ticket52_reply);
    let mut client = Client::spawn_model(&model);
    let (session_id, _) = client.open_session();
    client.ask(&session_id, "detach-short");
    let before = model.requests().len();
    assert_eq!(before, 2, "the cell's call and its answer");
    client.drain(TICKET52_QUIET + Duration::from_secs(2));
    assert_eq!(
        model.requests().len(),
        before,
        "the end of the child woke the agent"
    );
    client.ask(&session_id, "next");
    let requests = model.requests();
    assert_eq!(requests.len(), before + 1, "one request for `next`");
    for tag in ["[bash-done", "[command-stopped]"] {
        assert_eq!(
            holding(&requests[before], tag),
            0,
            "{tag}: {:?}",
            texts(&requests[before])
        );
    }
}

/// The record of the server's result in a frame's `_yus/bashRuns` (a cell's `tool_call_update`).
fn server_run(frame: &Value) -> Option<Value> {
    frame["params"]["update"]["_meta"]["_yus/bashRuns"]
        .as_array()?
        .iter()
        .find(|run| {
            run["command"]
                .as_str()
                .is_some_and(|command| command.contains("http.server"))
        })
        .cloned()
}

/// T49 (YA-10, ticket 53). A server left running, stopped by the panel, then read by a cell
/// (`h.poll()`): that cell's `tool_call_update` carries its record in `_yus/bashRuns` with
/// `stoppedByUser: true`, from which the editor's step says `stopped`, not `error`.
#[test]
fn a_result_the_user_stopped_says_so_in_the_cell_that_reads_it() {
    let model = ModelServer::start_with(ticket52_reply);
    let mut client = Client::spawn_model(&model);
    let (session_id, _) = client.open_session();
    let from = client.seen.len();
    client.ask(&session_id, "serve");
    let row = wait_server_row(&mut client, from);
    stop_by_the_panel(&mut client, &session_id, row["id"].as_str().expect("an id"));
    let from = client.seen.len();
    client.ask(&session_id, "read");
    let at = client.wait_within(
        from,
        KERNEL_WAIT,
        "the read cell's record of the server",
        |frame| server_run(frame).is_some(),
    );
    let run = server_run(&client.seen[at]).expect("the record");
    assert_eq!(
        run["stoppedByUser"], true,
        "the record of a result the user stopped says so: {run}"
    );
}

/// T-B1's cell: one that only needs the kernel up.
const TICKET51_CELL: &str = "print('booted')";

/// T-B1's answers: the cell for a prompt that says `start`, a text block otherwise.
fn ticket51_reply(body: &Value) -> Reply {
    Reply {
        code: asks_for_the_cell(body).then(|| TICKET51_CELL.to_string()),
        delay: Duration::ZERO,
    }
}

/// T-B1 (YA-18, ticket 51, PR B). The kernel these e2e run on has every Python skill of the repo:
/// no request of a session carries `[python-skills-unavailable]`. The first prompt runs a cell, and
/// a cell waits for the kernel's start, which reports the broken imports before it ends
/// (`provisioner.rs`): a notice, when there is one, is in the next-turn mailbox before the second
/// prompt is admitted, so it rides the first or the second prompt whatever the boot's timing.
#[test]
fn no_request_says_a_python_skill_is_unavailable() {
    let model = ModelServer::start_with(ticket51_reply);
    let mut client = Client::spawn_model(&model);
    let sent = two_prompts(&model, &mut client, "next");
    assert_eq!(
        sent.len(),
        3,
        "the cell's call, its answer, the second prompt: {sent:?}"
    );
    let unavailable: Vec<String> = sent
        .iter()
        .flat_map(texts)
        .filter(|text| text.contains("[python-skills-unavailable]"))
        .collect();
    assert_eq!(
        unavailable,
        Vec::<String>::new(),
        "no request says a Python skill is unavailable"
    );
}

// Ticket 51, PR A (YA-18, `docs/tickets/51-skills-indisponibles-kernel.md`, §9, §10): the rows of
// the engine's next-turn mailbox in the session file.

/// The header of the row of a Python skill that failed to import.
const UNAVAILABLE: &str = "[python-skills-unavailable]";
/// The header of the row of a kernel state revived at a resume.
const RESTORED: &str = "[python-state-restored]";
const UNAVAILABLE_TYPE: &str = "python_skills_unavailable";
const RESTORED_TYPE: &str = "ipython_state_restored";
const RESOURCES_TYPE: &str = "ya-resources-changed";
/// T-A3's cell: a variable the snapshot keeps.
const TICKET51_KEEP_CELL: &str = "ya51_kept = 51\nprint('kept')";
/// The prompts `ticket51_rows_reply` knows.
const TICKET51_PROMPTS: [&str; 2] = ["boot", "keep"];

/// The last prompt of a request among `prompts`, and the tool results after it.
fn prompt_among(body: &Value, prompts: &[&'static str]) -> (Option<&'static str>, usize) {
    let messages = body["messages"].as_array().cloned().unwrap_or_default();
    let mut results = 0;
    for message in messages.iter().rev() {
        let blocks = message["content"].as_array().cloned().unwrap_or_default();
        results += blocks
            .iter()
            .filter(|block| block["type"] == "tool_result")
            .count();
        if message["role"] != "user" {
            continue;
        }
        let said = blocks
            .iter()
            .filter(|block| block["type"] == "text")
            .filter_map(|block| block["text"].as_str())
            .chain(message["content"].as_str())
            .find_map(|text| {
                prompts
                    .iter()
                    .copied()
                    .find(|prompt| text.trim() == *prompt)
            });
        if let Some(prompt) = said {
            return (Some(prompt), results);
        }
    }
    (None, results)
}

/// The answers of the ticket 51 model: `boot` runs `TICKET51_CELL`, `keep` runs
/// `TICKET51_KEEP_CELL`, then a text; anything else is a text.
fn ticket51_rows_reply(body: &Value) -> Reply {
    let code = match prompt_among(body, &TICKET51_PROMPTS) {
        (Some("boot"), 0) => Some(TICKET51_CELL.to_string()),
        (Some("keep"), 0) => Some(TICKET51_KEEP_CELL.to_string()),
        _ => None,
    };
    Reply {
        code,
        delay: Duration::ZERO,
    }
}

/// A Python skill under `~/.yusagent/skills` whose module raises at import: every kernel boot of
/// the session reports it (`[python-skills-unavailable]`), whatever the interpreter has installed.
fn write_broken_skill(home: &Path) {
    let dir = home.join(".yusagent/skills/ya51-broken");
    std::fs::create_dir_all(dir.join("src/ya51_broken")).expect("skill dir");
    std::fs::write(
        dir.join("SKILL.md"),
        "---\nname: ya51-broken\ndescription: A Python skill whose import fails, for ticket 51.\n---\n\n# ya51-broken\n\nUsed by the ticket 51 tests.\n",
    )
    .expect("SKILL.md");
    std::fs::write(
        dir.join("pyproject.toml"),
        "[project]\nname = \"ya51-broken\"\nversion = \"0.0.0\"\n",
    )
    .expect("pyproject.toml");
    std::fs::write(
        dir.join("src/ya51_broken/__init__.py"),
        "raise ImportError('ya51 test skill, never importable')\n",
    )
    .expect("__init__.py");
}

/// A skill written during a session: the next prompt carries its `[skills-changed]` row.
fn write_demo_skill(home: &Path) {
    let dir = home.join(".yusagent/skills/ya51-demo");
    std::fs::create_dir_all(&dir).expect("skill dir");
    std::fs::write(
        dir.join("SKILL.md"),
        "---\nname: ya51-demo\ndescription: Demo skill for ticket 51.\n---\n\n# ya51-demo\n\nUsed by the ticket 51 tests.\n",
    )
    .expect("SKILL.md");
}

/// The `turnStart` of a `session/update`.
fn turn_start(frame: &Value) -> Option<&Value> {
    let start = &frame["params"]["update"]["_meta"][META]["turnStart"];
    (frame["method"] == "session/update" && start.is_object()).then_some(start)
}

/// One daemon command on the test's socket: its response frame (as `ya_acp_rewind_e2e.rs`).
fn daemon_request(socket: &Path, id: &str, command: &Value) -> Value {
    let mut writer =
        pa_types::platform::transport::connect_blocking(socket).expect("daemon socket");
    let reader = writer.try_clone_box().expect("daemon socket clone");
    let _ = reader.set_read_timeout(TIMEOUT);
    let protocol = json!({ "name": "prime-agent.daemon", "version": pa_types::daemon::DAEMON_PROTOCOL_VERSION });
    let frame = json!({ "type": "command", "id": id, "protocol": protocol, "command": command });
    writeln!(writer, "{frame}").expect("daemon frame");
    writer.flush().expect("daemon flush");
    BufReader::new(reader)
        .lines()
        .map(|line| serde_json::from_str::<Value>(&line.expect("daemon line")).expect("JSON"))
        .find(|frame| frame["id"] == json!(id))
        .unwrap_or_else(|| panic!("the daemon closed without answering {id}"))
}

/// Stops the test's daemon and waits until its socket no longer answers (as
/// `ya_acp_rewind_e2e.rs`): its workers dispose of their kernels, which writes the snapshots.
fn shutdown_daemon(socket: &Path) {
    let answer = daemon_request(socket, "shutdown-ticket51", &json!({ "type": "shutdown" }));
    let deadline = Instant::now() + Duration::from_secs(30);
    while pa_types::platform::transport::connect_blocking(socket).is_ok() {
        assert!(
            Instant::now() < deadline,
            "the daemon did not stop: {answer}"
        );
        std::thread::sleep(Duration::from_millis(100));
    }
}

/// The kernel snapshot of the session `file` (`session_artifact_dir_for_log`).
fn snapshot_of(file: &Path) -> PathBuf {
    let stem = file.file_stem().expect("a session file name");
    file.parent()
        .and_then(Path::parent)
        .expect("the sessions folder's parent")
        .join("session-artifacts")
        .join(stem)
        .join("kernel-state.dill")
}

/// The text of a message's or a custom row's content.
fn text_of(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(blocks) => blocks
            .iter()
            .filter_map(|block| block["text"].as_str())
            .collect::<Vec<_>>()
            .join(""),
        _ => String::new(),
    }
}

/// The branch of the session file as the model sees it, from the root to the last entry:
/// `role:text` for a message, `custom:<type>` for a custom row (as `ya_acp_rewind_e2e.rs`).
fn conversation(file: &Path) -> Vec<String> {
    let text =
        std::fs::read_to_string(file).unwrap_or_else(|error| panic!("{}: {error}", file.display()));
    let all: Vec<Value> = text
        .lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .filter(|entry| entry["type"] != "session" && entry["id"].is_string())
        .collect();
    let mut branch = Vec::new();
    let mut current = all.last().cloned();
    while let Some(entry) = current {
        let parent = entry["parentId"].as_str().map(str::to_string);
        branch.push(entry);
        current = parent.and_then(|parent| {
            all.iter()
                .find(|other| other["id"].as_str() == Some(parent.as_str()))
                .cloned()
        });
    }
    branch.reverse();
    branch
        .iter()
        .filter_map(|entry| match entry["type"].as_str() {
            Some("message") => Some(format!(
                "{}:{}",
                entry["message"]["role"].as_str().unwrap_or_default(),
                text_of(&entry["message"]["content"])
            )),
            Some("custom_message") => Some(format!(
                "custom:{}",
                entry["customType"].as_str().unwrap_or_default()
            )),
            _ => None,
        })
        .collect()
}

/// The messages of a request, cache marks aside.
fn messages(body: &Value) -> Vec<Value> {
    body["messages"]
        .as_array()
        .expect("messages")
        .iter()
        .map(without_cache_marks)
        .collect()
}

/// T-A1. A boot row (`[python-skills-unavailable]`) rides the first prompts; after a rewind, the
/// request runs to the point as the abandoned one did, the row in its place, once. Today the row
/// is in no file: the context rebuilt by the rewind loses it, and the request differs from its
/// first message on (§3).
#[test]
fn a_boot_row_keeps_its_place_after_a_rewind() {
    let model = ModelServer::start_with(ticket51_rows_reply);
    let mut client = Client::spawn_model_with(&model, write_broken_skill);
    let (session_id, _) = client.open_session();
    // The cell waits for the kernel's start, which queues the row: it rides `boot` or `ALPHA`.
    client.ask(&session_id, "boot");
    client.ask(&session_id, "ALPHA");
    let bravo = client.ask_start(&session_id, "BRAVO");
    client.rewind_to(&session_id, &bravo);
    client.ask(&session_id, "CHARLIE");
    let requests = model.requests();
    assert_eq!(
        requests.len(),
        5,
        "the cell's call, its answer, ALPHA, BRAVO, CHARLIE"
    );
    let (abandoned, after) = (&requests[3], &requests[4]);
    assert_eq!(
        holding(abandoned, UNAVAILABLE),
        1,
        "the boot row rode an earlier prompt: {:?}",
        texts(abandoned)
    );
    let point = messages(abandoned).len() - 1;
    let (before, again) = (messages(abandoned), messages(after));
    assert_eq!(
        again[..point],
        before[..point],
        "the request after the rewind runs to the point as before"
    );
    assert_eq!(
        holding(after, UNAVAILABLE),
        1,
        "the boot row once: {:?}",
        texts(after)
    );
}

/// T-A2 (and T-A3 of §9.10). A boot row and a `[skills-changed]` row are written once each, before
/// the prompt that carried them; the first request after a resume keeps the last one sent before
/// it as it was.
#[test]
fn a_boot_row_and_a_skills_row_are_written_once_and_kept_by_a_resume() {
    let model = ModelServer::start_with(ticket51_rows_reply);
    let mut client = Client::spawn_model_with(&model, write_broken_skill);
    let (session_id, file) = client.open_session();
    client.ask(&session_id, "boot");
    write_demo_skill(client.home.path());
    client.ask(&session_id, "ALPHA");
    let alpha = model.requests().last().cloned().expect("ALPHA's request");
    assert_eq!(
        holding(&alpha, "[skills-changed]"),
        1,
        "the announcement rides ALPHA: {:?}",
        texts(&alpha)
    );
    let shown = conversation(&file);
    let alpha_at = shown
        .iter()
        .position(|entry| entry == "user:ALPHA")
        .unwrap_or_else(|| panic!("ALPHA in the file: {shown:?}"));
    for kind in [UNAVAILABLE_TYPE, RESOURCES_TYPE] {
        let row = format!("custom:{kind}");
        let at: Vec<usize> = shown
            .iter()
            .enumerate()
            .filter(|(_, entry)| **entry == row)
            .map(|(at, _)| at)
            .collect();
        assert!(
            at.len() == 1 && at[0] < alpha_at,
            "{row} written once, before the prompt that carried it: {shown:?}"
        );
    }
    client.close();
    shutdown_daemon(&client.socket);
    let mut resumed = client.again(&["--resume", file.to_str().expect("a UTF-8 path")]);
    let (resumed_id, resumed_file) = resumed.open_session();
    assert_eq!(resumed_file, file, "the same conversation");
    resumed.ask(&resumed_id, "BRAVO");
    let bravo = model.requests().last().cloned().expect("BRAVO's request");
    let (sent, kept) = (messages(&alpha), messages(&bravo));
    assert!(
        kept.len() > sent.len(),
        "the resumed request goes on from ALPHA's"
    );
    assert_eq!(
        kept[..sent.len()],
        sent[..],
        "the resumed request keeps ALPHA's as it was sent"
    );
}

/// T-A3 (condition of answer 1, §10). A resume of a session with a kernel snapshot: once the kernel
/// is ready (its restored variable listed), the first prompt carries `[python-state-restored]`,
/// and the file has the row just before that prompt. Today the request has it, the file does not.
#[test]
fn the_restore_notice_rides_the_first_prompt_once_the_kernel_is_ready() {
    let model = ModelServer::start_with(ticket51_rows_reply);
    let mut client = Client::spawn_model(&model);
    let (session_id, file) = client.open_session();
    client.ask(&session_id, "keep");
    client.close();
    shutdown_daemon(&client.socket);
    wait_file(&snapshot_of(&file));
    let mut resumed = client.again(&["--resume", file.to_str().expect("a UTF-8 path")]);
    let (resumed_id, _) = resumed.open_session();
    resumed.wait_restored(&resumed_id, "ya51_kept");
    // The host queues the row when the restore's result comes back; the variable is in the
    // namespace from the restore on: a second covers the gap.
    resumed.drain(Duration::from_secs(1));
    let before = model.requests().len();
    resumed.ask(&resumed_id, "BRAVO");
    let requests = model.requests();
    assert_eq!(requests.len(), before + 1, "one request for BRAVO");
    assert_eq!(
        holding(&requests[before], RESTORED),
        1,
        "the restore notice rides the first prompt: {:?}",
        texts(&requests[before])
    );
    let shown = conversation(&file);
    let bravo_at = shown
        .iter()
        .position(|entry| entry == "user:BRAVO")
        .unwrap_or_else(|| panic!("BRAVO in the file: {shown:?}"));
    assert_eq!(
        shown[..bravo_at].last().map(String::as_str),
        Some(format!("custom:{RESTORED_TYPE}").as_str()),
        "the restore notice is written just before the prompt: {shown:?}"
    );
}

/// Ticket 55 (answer 1). A resume of a session with a kernel snapshot, the view shown once, at once,
/// while the kernel starts (restore, bootstrap), and no prompt: the restored variable reaches the
/// client. Today the one read the view makes is refused (`Kernel is not running`) and nothing reads
/// the variables again before a cell ends. Since the control of ticket 55, only a loaded session
/// (`session/load`) is read again: the resume goes as the extension's.
#[test]
fn a_view_shown_while_the_kernel_starts_lists_the_restored_variables() {
    let model = ModelServer::start_with(ticket51_rows_reply);
    let mut client = Client::spawn_model(&model);
    let (session_id, file) = client.open_session();
    client.ask(&session_id, "keep");
    client.close();
    shutdown_daemon(&client.socket);
    wait_file(&snapshot_of(&file));
    let mut resumed = client.again(&["--resume", file.to_str().expect("a UTF-8 path")]);
    let resumed_id = resumed.load_session(&file);
    let before = model.requests().len();
    let from = resumed.seen.len();
    resumed.watch(&resumed_id, true);
    resumed.wait_within(from, KERNEL_WAIT, "the restored variable", |frame| {
        variables(frame).is_some_and(|rows| rows.iter().any(|row| row["name"] == "ya51_kept"))
    });
    assert_eq!(model.requests().len(), before, "no prompt was sent");
}

/// T-A5 (answer 5). A command stopped while idle: its line rides the next prompt, BRAVO. After a
/// rewind to before BRAVO, the line is still true (the kernel kept its state): the next request
/// carries it once. Today the line is in no file and goes with the abandoned turn.
#[test]
fn a_stopped_line_that_rode_the_abandoned_turn_comes_back_once_after_a_rewind() {
    let model = ModelServer::start_with(ticket52_reply);
    let mut client = Client::spawn_model(&model);
    let (session_id, file) = client.open_session();
    let from = client.seen.len();
    client.ask(&session_id, "serve");
    let row = wait_server_row(&mut client, from);
    client.ask(&session_id, "ALPHA");
    stop_by_the_panel(&mut client, &session_id, row["id"].as_str().expect("an id"));
    client.drain(TICKET52_QUIET);
    let bravo = client.ask_start(&session_id, "BRAVO");
    let rode = model.requests().last().cloned().expect("BRAVO's request");
    assert_eq!(
        stopped_lines(&rode, &row),
        1,
        "the line rides BRAVO: {:?}",
        texts(&rode)
    );
    client.rewind_to(&session_id, &bravo);
    client.ask(&session_id, "CHARLIE");
    let after = model.requests().last().cloned().expect("CHARLIE's request");
    assert_eq!(
        stopped_lines(&after, &row),
        1,
        "the line comes back once: {:?}",
        texts(&after)
    );
    // Yusuf's control of PR A: the active branch has the line again with its own custom type.
    let shown = conversation(&file);
    let stopped = "custom:ya-command-stopped";
    assert_eq!(
        shown
            .iter()
            .filter(|entry| entry.as_str() == stopped)
            .count(),
        1,
        "the line comes back typed {stopped}: {shown:?}"
    );
    assert!(
        !shown
            .iter()
            .any(|entry| entry == "custom:ya-resources-changed"),
        "no announcement in the branch: {shown:?}"
    );
}

/// T-A6 (answer 2). A command stopped while idle, then `/compact`, a delivery that admits no turn:
/// the worker writes the line, which waits on in the mailbox. A rewind to before ALPHA rebuilds
/// the context from the file, where the line comes back (answer 5): the next request carries it
/// once, not a second time from the mailbox.
#[test]
fn a_stopped_line_written_by_a_compact_is_sent_once_after_a_rewind() {
    let model = ModelServer::start_with(ticket52_reply);
    let mut client = Client::spawn_model(&model);
    let (session_id, _) = client.open_session();
    let from = client.seen.len();
    client.ask(&session_id, "serve");
    let row = wait_server_row(&mut client, from);
    let alpha = client.ask_start(&session_id, "ALPHA");
    stop_by_the_panel(&mut client, &session_id, row["id"].as_str().expect("an id"));
    client.drain(TICKET52_QUIET);
    let compact = client.prompt(&session_id, "/compact");
    let answered = client.wait_response(compact);
    assert!(
        answered.get("result").is_some(),
        "the compaction is answered: {answered}"
    );
    client.rewind_to(&session_id, &alpha);
    client.ask(&session_id, "next");
    let after = model
        .requests()
        .last()
        .cloned()
        .expect("the request of `next`");
    assert_eq!(
        stopped_lines(&after, &row),
        1,
        "the line once: {:?}",
        texts(&after)
    );
}

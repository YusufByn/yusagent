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
//! alone, when it changed), `_yus/kernel/restored { sessionId, restored }`, and the answers to
//! `_yus/kernel/tail`, `kill` and `preview`. The client says whether its view is visible with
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
//! T41. What the model receives is the same with and without the panel's reads (a guard); its
//!      positive control: the same comparator sees a changed prompt, system prompt or tool.
//! T42. Neither a provider key in the daemon's environment nor a key stored in `auth.json` reaches
//!      the panel; a variable named in `kernel.envAllowlist` does (answer 5, S-a).
//! T43. A session resumed on a new kernel says once that its variables came back.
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
const RESTORED: &str = "_yus/kernel/restored";
const WATCH: &str = "_yus/kernel/watch";
const TAIL: &str = "_yus/kernel/tail";
const KILL: &str = "_yus/kernel/kill";
const PREVIEW: &str = "_yus/kernel/preview";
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

impl ModelServer {
    fn start() -> Self {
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
                        Ok((mut socket, _)) => answer_request(&mut socket, &bodies),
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
fn answer_request(socket: &mut TcpStream, bodies: &Mutex<Vec<Value>>) {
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
    let cell = asks_for_the_cell(&body);
    let count = {
        let mut bodies = bodies.lock().unwrap();
        bodies.push(body);
        bodies.len()
    };
    let usage = json!({ "input_tokens": 10, "output_tokens": 2 });
    let (block, delta, stop) = if cell {
        (
            json!({ "type": "tool_use", "id": "toolu_ya43_panel", "name": "python_repl", "input": {} }),
            json!({ "type": "input_json_delta",
                "partial_json": json!({ "code": T41_CELL }).to_string() }),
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

/// Stops the test's daemon and waits until its socket no longer answers. The connection stays
/// open until the shutdown's response (the supervisor exits after it, as `ya_acp_rewind_e2e.rs`).
fn shutdown_daemon(socket: &Path) {
    let answer = daemon_request(socket, "shutdown-t43", &json!({ "type": "shutdown" }));
    let deadline = Instant::now() + Duration::from_secs(30);
    while pa_types::platform::transport::connect_blocking(socket).is_ok() {
        assert!(
            Instant::now() < deadline,
            "the daemon did not stop: {answer}"
        );
        std::thread::sleep(Duration::from_millis(100));
    }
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

    fn path(&self, name: &str) -> PathBuf {
        self.home.path().join(name)
    }

    /// `saved` of the last `session/new` answer: the session file's id and its path.
    fn saved(&self) -> (String, PathBuf) {
        let saved = self
            .seen
            .iter()
            .rev()
            .map(|frame| &frame["result"]["_meta"][META]["saved"])
            .find(|saved| saved.is_object())
            .expect("a session/new answer with saved");
        (
            saved["sessionId"]
                .as_str()
                .expect("saved.sessionId")
                .to_string(),
            PathBuf::from(saved["path"].as_str().expect("saved.path")),
        )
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

/// T43 (answer 6). A session resumed on a new kernel: its saved variables come back, and the
/// client is told once, with the first prompt after the resume (the display limit of §Q.12).
#[test]
fn a_resumed_session_says_once_that_its_variables_came_back() {
    let mut first = Client::spawn(
        &json!({ "engine": "faux", "responses": [
            cell("call-1", "x = 41\nprint(x + 1)"),
            { "text": "first done" },
        ] }),
        &[],
        |_| {},
    );
    let (session_id, _) = first.open_session();
    let (file_id, path) = first.saved();
    first.ask(&session_id, "make x");
    // The namespace is saved 1.5 s after a cell that ran well, and when the kernel goes.
    std::thread::sleep(Duration::from_secs(3));
    first.close();
    // A new daemon: the session's kernel goes. The next worker reads the script from its start.
    shutdown_daemon(&first.socket);
    std::fs::write(
        first.path("worker-script.json"),
        json!({ "engine": "faux", "responses": [{ "text": "resumed" }, { "text": "again" }] })
            .to_string(),
    )
    .unwrap();
    let mut second = first.again(&["--resume", path.to_str().expect("a path")]);
    second.initialize();
    let loaded = second.call(
        "session/load",
        &json!({ "sessionId": file_id, "mcpServers": [] }),
    );
    assert_eq!(
        result_of(&loaded, "the load")["sessionId"],
        json!(file_id),
        "{loaded}"
    );
    let from = second.seen.len();
    second.ask(&file_id, "use x");
    let at = second.wait_within(from, KERNEL_WAIT, "the kernel restored", |frame| {
        frame["method"] == RESTORED
    });
    assert_eq!(
        second.seen[at]["params"],
        json!({ "sessionId": file_id, "restored": true })
    );
    second.ask(&file_id, "again");
    let told = second.seen[from..]
        .iter()
        .filter(|frame| frame["method"] == RESTORED)
        .count();
    assert_eq!(told, 1, "once: {:?}", &second.seen[from..]);
}

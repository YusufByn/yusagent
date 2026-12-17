// yusAgent (YA-10, ticket 56, PR 2, correction 1): a selection begun in the conversation and
// released over the side panel still ends: the text is copied (OSC 52), and the next press starts
// afresh. The TUI runs on a pty at 125 columns (the panel drawn) against a mock supervisor; the
// screen is read through a terminal emulator (`vt100`). Linux only: without a display, the copy is
// the OSC 52 write (macOS would take `pbcopy`). The harness is `ya_agents_view_theme_pty_e2e.rs`'s.
#![cfg(target_os = "linux")]

use std::io::{BufRead, Read, Write};
use std::os::fd::{AsRawFd, OwnedFd};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use base64::Engine;
use nix::fcntl::{fcntl, FcntlArg::F_SETFL, OFlag};
use nix::pty::{openpty, Winsize};
use serde_json::{json, Value};

use pa_tui::interactive::{
    run_interactive, InteractiveOptions, ModelSelection, SessionSelection, UiMode,
};

const CHILD_SOCKET_ENV: &str = "YA_PANEL_MOUSE_CHILD_SOCKET";
const ROWS: u16 = 30;
const COLS: u16 = 125;
/// The conversation's width beside the panel: 125 - 34 - 3.
const EDGE: usize = 88;
/// The terminal queries a startup may send, and a terminal's answers.
const REPLIES: [(&[u8], &[u8]); 3] = [
    (b"\x1b[c", b"\x1b[?62;c"),
    (b"\x1b]11;?\x07", b"\x1b]11;rgb:1a1a/1b1b/1e1e\x1b\\"),
    (b"\x1b[6n", b"\x1b[1;1R"),
];
const OSC52: &[u8] = b"\x1b]52;c;";

/// The child half: the TUI against the mock supervisor, the panel shown (the default).
#[test]
fn panel_mouse_child_mode() {
    let Ok(socket) = std::env::var(CHILD_SOCKET_ENV) else {
        return;
    };
    let options = InteractiveOptions {
        models: None,
        socket_path: PathBuf::from(socket),
        cwd: PathBuf::from("/tmp"),
        session_dir: None,
        script_path: None,
        model_selection: ModelSelection::default(),
        model_catalog: Vec::new(),
        model_configured_providers: std::collections::HashSet::default(),
        model_recent_models: Vec::new(),
        default_thinking_level: None,
        no_session: false,
        session: SessionSelection::New,
        initial_message: None,
        show_images: true,
        client_settings: None,
        fullscreen_mouse: true,
        theme: "yusagent-dark".to_string(),
        code_block_indent: "  ".to_string(),
        tree_filter_mode: String::new(),
        branch_summary_skip_prompt: false,
        version: "0.0.0".to_string(),
        onboarding: None,
        telemetry_disabled: None,
        client_auth: None,
        traces: None,
        provider_auth: None,
        update_commands: None,
        telemetry: None,
        keybindings: pa_tui::keybindings::KeybindingsManager::new(),
        session_rlm_depth: None,
        prompt_stash: std::sync::Arc::default(),
        session_has_children: false,
        restore_dock_focus: false,
    };
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("tokio runtime");
    let _ = runtime.block_on(run_interactive(options, UiMode::Terminal));
}

#[test]
fn a_drag_released_over_the_panel_copies_the_text() {
    let dir = tempfile::TempDir::new().expect("temp dir");
    let socket = dir.path().join("tui.sock");
    let listener = std::os::unix::net::UnixListener::bind(&socket).expect("bind mock socket");
    let _server = std::thread::spawn(move || serve(&listener));
    let pty = openpty(
        Some(&Winsize {
            ws_row: ROWS,
            ws_col: COLS,
            ws_xpixel: 0,
            ws_ypixel: 0,
        }),
        None,
    )
    .expect("open pty");
    let mut child = ChildGuard(spawn_child(&socket, dir.path(), &pty.slave));
    let mut master = PtyReader::new(pty.master);

    master.wait_screen(|screen| screen.contains("row 0") && screen.contains("/panel"));
    master.drain_until_quiet(8);
    let screen = master.screen();
    let (row, col) = locate(&screen, "row 0").expect("row 0 on screen");
    assert!(col + 5 < EDGE, "row 0 sits in the conversation:\n{screen}");
    let panel_col = screen
        .lines()
        .find_map(|line| line.find("/panel").map(|at| line[..at].chars().count()))
        .expect("the panel's reminder");
    assert_eq!(panel_col, EDGE + 3 + 3, "the panel is drawn:\n{screen}");

    // Press on `r`, drag over the panel, release there (SGR reports are 1-based).
    let (x, y) = (col + 1, row + 1);
    master.write(format!("\x1b[<0;{x};{y}M").as_bytes());
    master.write(format!("\x1b[<32;{};{y}M", EDGE + 10).as_bytes());
    master.write(format!("\x1b[<0;{};{y}m", EDGE + 22).as_bytes());
    let copied = master.wait_copy();
    assert_eq!(
        copied.trim_end(),
        "row 0",
        "the selection ended and was copied"
    );

    // The press is over: a new drag in the conversation copies again.
    let before = master.output.len();
    master.write(format!("\x1b[<0;{x};{y}M").as_bytes());
    master.write(format!("\x1b[<32;{};{y}M", x + 3).as_bytes());
    master.write(format!("\x1b[<0;{};{y}m", x + 3).as_bytes());
    let again = master.wait_copy_after(before);
    assert_eq!(again, "row", "a fresh selection after the release");
    let _ = child.0.kill();
}

/// A needle's row and column (in cells) on the screen.
fn locate(screen: &str, needle: &str) -> Option<(usize, usize)> {
    screen.lines().enumerate().find_map(|(row, line)| {
        let at = line.find(needle)?;
        Some((row, line[..at].chars().count()))
    })
}

struct ChildGuard(Child);

impl Drop for ChildGuard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Non-blocking reader over the pty master: the byte stream, a terminal emulator over it, and a
/// terminal's answers to the startup's queries.
struct PtyReader {
    file: std::fs::File,
    output: Vec<u8>,
    parser: vt100::Parser,
    answered: usize,
}

impl PtyReader {
    fn new(master: OwnedFd) -> PtyReader {
        fcntl(master.as_raw_fd(), F_SETFL(OFlag::O_NONBLOCK)).expect("pty master non-blocking");
        PtyReader {
            file: master.into(),
            output: Vec::new(),
            parser: vt100::Parser::new(ROWS, COLS, 0),
            answered: 0,
        }
    }

    fn write(&mut self, payload: &[u8]) {
        self.file.write_all(payload).expect("write to the pty");
        self.file.flush().expect("flush the pty");
    }

    fn read_some(&mut self) -> bool {
        let mut buffer = [0u8; 8192];
        match self.file.read(&mut buffer) {
            Ok(n) if n > 0 => {
                self.output.extend_from_slice(&buffer[..n]);
                self.parser.process(&buffer[..n]);
                self.answer();
                true
            }
            _ => false,
        }
    }

    /// Answers the queries that arrived since the last answer, in order.
    fn answer(&mut self) {
        loop {
            let pending = &self.output[self.answered..];
            let next = REPLIES
                .iter()
                .filter_map(|(query, reply)| Some((find(pending, query)?, query.len(), *reply)))
                .min_by_key(|(at, ..)| *at);
            let Some((at, len, reply)) = next else {
                return;
            };
            self.answered += at + len;
            self.write(reply);
        }
    }

    fn screen(&self) -> String {
        self.parser.screen().contents()
    }

    fn wait_until(&mut self, done: impl Fn(&Self) -> bool, what: &str) {
        let deadline = Instant::now() + Duration::from_secs(30);
        loop {
            if done(self) {
                return;
            }
            if !self.read_some() {
                std::thread::sleep(Duration::from_millis(2));
            }
            assert!(
                Instant::now() < deadline,
                "timeout waiting for {what}; screen:\n{}",
                self.screen()
            );
        }
    }

    fn wait_screen(&mut self, done: impl Fn(&str) -> bool) {
        self.wait_until(|reader| done(&reader.screen()), "the screen");
    }

    fn wait_copy(&mut self) -> String {
        self.wait_copy_after(0)
    }

    /// The text of the first OSC 52 write after `offset`.
    fn wait_copy_after(&mut self, offset: usize) -> String {
        let payload = |output: &[u8]| -> Option<String> {
            let tail = &output[offset..];
            let start = find(tail, OSC52)? + OSC52.len();
            let end = start + find(&tail[start..], b"\x07")?;
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(&tail[start..end])
                .expect("base64 payload");
            Some(String::from_utf8(bytes).expect("utf-8 payload"))
        };
        self.wait_until(|reader| payload(&reader.output).is_some(), "an OSC 52 copy");
        payload(&self.output).unwrap_or_default()
    }

    fn drain_until_quiet(&mut self, quiet_polls: usize) {
        let mut quiet = 0;
        while quiet < quiet_polls {
            if self.read_some() {
                quiet = 0;
            } else {
                quiet += 1;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    }
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

/// A child of this very binary, with the pty as its controlling terminal, without a display (the
/// copy is the OSC 52 write).
fn spawn_child(socket: &Path, home: &Path, slave: &OwnedFd) -> Child {
    fn claim_controlling_tty(fd: i32) -> std::io::Result<()> {
        nix::unistd::setsid()?;
        let rc = unsafe { libc::ioctl(fd, libc::TIOCSCTTY as libc::c_ulong, 0) };
        if rc < 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(())
    }
    let slave_fd = slave.as_raw_fd();
    let mut command = Command::new(std::env::current_exe().expect("test binary"));
    command
        .arg("--exact")
        .arg("panel_mouse_child_mode")
        .env(CHILD_SOCKET_ENV, socket)
        .env("HOME", home)
        .env("COLORTERM", "truecolor")
        .env("TERM", "xterm-256color");
    for name in [
        "TMUX",
        "DISPLAY",
        "WAYLAND_DISPLAY",
        "XDG_SESSION_TYPE",
        "SSH_CONNECTION",
        "SSH_CLIENT",
        "MOSH_CONNECTION",
    ] {
        command.env_remove(name);
    }
    command
        .stdin(stdio(slave))
        .stdout(stdio(slave))
        .stderr(stdio(slave));
    // SAFETY: the pre_exec hook runs post-fork pre-exec in the child only and cannot allocate.
    unsafe {
        command.pre_exec(move || claim_controlling_tty(slave_fd));
    }
    command.spawn().expect("spawn pty child")
}

fn stdio(slave: &OwnedFd) -> Stdio {
    slave.try_clone().expect("clone pty slave").into()
}

/// Four one-row messages: all on screen.
fn attach_data(id: &str) -> Value {
    let messages: Vec<Value> = (0..4)
        .map(|index| {
            if index % 2 == 0 {
                json!({ "role": "user", "content": [{ "type": "text", "text": format!("row {index}") }] })
            } else {
                json!({
                    "role": "assistant",
                    "content": [{ "type": "text", "text": format!("answer {index}") }],
                })
            }
        })
        .collect();
    json!({
        "type": "response",
        "id": id,
        "command": "attach",
        "success": true,
        "data": {
            "protocol": { "name": "prime-agent.daemon", "version": 7 },
            "activeSessionId": "s1",
            "snapshot": {
                "activeSessionId": "s1",
                "summary": { "id": "s1", "cwd": "/tmp" },
                "state": {
                    "activeSessionId": "s1",
                    "cwd": "/tmp",
                    "sessionId": "sess-1",
                    "sessionName": "panel mouse",
                    "model": null,
                    "isStreaming": false,
                    "isCompacting": false,
                    "sessionActions": { "queuedCount": 0, "steering": [], "followUps": [] },
                },
                "messages": messages,
                "lastEventSequence": 0,
                "lastEventCursor": null,
            },
            "client": { "id": "mock", "capabilities": [] },
            "lastEventSequence": 0,
            "lastEventCursor": null,
        },
    })
}

/// The mock supervisor: the hello, the session, its attach, then an empty success for every
/// other command.
fn serve(listener: &std::os::unix::net::UnixListener) {
    for stream in listener.incoming() {
        let Ok(stream) = stream else {
            return;
        };
        std::thread::spawn(move || {
            let mut writer = stream.try_clone().expect("clone mock socket");
            let mut reader = std::io::BufReader::new(stream);
            write_json(
                &mut writer,
                &json!({
                    "type": "daemon_hello",
                    "protocol": { "name": "prime-agent.daemon", "version": 7 },
                    "serverCapabilities": [],
                    "clientId": "mock",
                }),
            );
            let mut line = String::new();
            loop {
                line.clear();
                match reader.read_line(&mut line) {
                    Ok(0) | Err(_) => return,
                    Ok(_) => {}
                }
                let Ok(envelope) = serde_json::from_str::<Value>(line.trim()) else {
                    continue;
                };
                let id = envelope.get("id").and_then(Value::as_str).unwrap_or("");
                let command = envelope
                    .pointer("/command/type")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let response = match command {
                    "attach" => attach_data(id),
                    "create" => json!({
                        "type": "response",
                        "id": id,
                        "command": "create",
                        "success": true,
                        "data": {
                            "activeSessionId": "s1",
                            "id": "s1",
                            "sessionId": "sess-1",
                            "sessionFile": "/tmp/sess-1.jsonl",
                        },
                    }),
                    _ => json!({
                        "type": "response",
                        "id": id,
                        "command": command,
                        "success": true,
                        "data": {},
                    }),
                };
                write_json(&mut writer, &response);
            }
        });
    }
}

fn write_json(writer: &mut std::os::unix::net::UnixStream, value: &Value) {
    let mut line = serde_json::to_string(value).expect("serialize mock frame");
    line.push('\n');
    let _ = writer.write_all(line.as_bytes());
    let _ = writer.flush();
}

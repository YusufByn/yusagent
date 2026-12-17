// yusAgent (YA-10, ticket 56, control of PR 1, point 2): the agents view opened first
// (`yusagent agents`, `--resume`, `--continue`) asks the terminal's background once, before its
// first frame, and draws in the light theme when the answer is light. The harness is
// `kitty_release_handoff_e2e.rs`'s, trimmed to one surface.
#![cfg(unix)]

use std::io::{BufRead, Read, Write};
use std::os::fd::{AsRawFd, OwnedFd};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use nix::fcntl::{fcntl, FcntlArg::F_SETFL, OFlag};
use nix::pty::{openpty, Winsize};
use serde_json::{json, Value};

use pa_tui::agents_view::{AgentsViewOptions, AgentsViewUiMode};

const CHILD_SOCKET_ENV: &str = "YA_AGENTS_THEME_CHILD_SOCKET";
/// The background query (`ya_cli::theme::QUERY`).
const QUERY: &[u8] = b"\x1b]11;?\x07";
/// The primary device attributes query, part of the startup's kitty probe.
const DA1_QUERY: &[u8] = b"\x1b[c";
/// A terminal's answer to it (VT220, no kitty flags): the probe ends at once.
const DA1_REPLY: &[u8] = b"\x1b[?62;c";
/// A white background, ended by ST.
const LIGHT_REPLY: &[u8] = b"\x1b]11;rgb:ffff/ffff/ffff\x1b\\";
/// The `vars` of `yusagent-dark` and `yusagent-light` that carry text (soft, faint, hair, work),
/// as the truecolor parameters of an SGR sequence.
const DARK_COLORS: [&str; 4] = [
    "2;166;168;176",
    "2;138;140;149",
    "2;58;60;66",
    "2;157;184;255",
];
const LIGHT_COLORS: [&str; 4] = [
    "2;77;79;88",
    "2;102;105;115",
    "2;211;213;220",
    "2;43;69;255",
];

/// The child half: the agents view against the mock supervisor, the theme setting unset.
#[test]
fn agents_theme_child_mode() {
    let Ok(socket) = std::env::var(CHILD_SOCKET_ENV) else {
        return;
    };
    let options = AgentsViewOptions {
        socket_path: PathBuf::from(socket),
        cwd: PathBuf::from("/tmp"),
        session_dir: None,
        theme: String::new(),
        version: "0.0.0".to_string(),
        anchor_session_id: None,
        scope: None,
        query: None,
        expanded_ancestors: Vec::new(),
        selected_row_identity: None,
        selected_key: None,
        status_message: None,
        keybindings: pa_tui::keybindings::KeybindingsManager::new(),
        show_hardware_cursor: false,
        incident_notice_state: None,
        create_config: json!({}),
    };
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("tokio runtime");
    runtime.block_on(async move {
        let run = pa_tui::agents_view::run_agents_view(options, AgentsViewUiMode::Terminal, None)
            .await
            .expect("the agents view ran");
        if let Some(link) = run.link {
            link.close();
        }
    });
}

#[test]
fn the_agents_view_opened_first_asks_the_background() {
    let dir = tempfile::TempDir::new().expect("temp dir");
    let socket = dir.path().join("tui.sock");
    let listener = std::os::unix::net::UnixListener::bind(&socket).expect("bind mock socket");
    let _server = std::thread::spawn(move || serve(&listener));
    let pty = openpty(
        Some(&Winsize {
            ws_row: 24,
            ws_col: 80,
            ws_xpixel: 0,
            ws_ypixel: 0,
        }),
        None,
    )
    .expect("open pty");
    let mut child = ChildGuard(spawn_child(&socket, &pty.slave));
    let mut master = PtyReader::new(pty.master);

    // The query comes before any frame; the replies are a terminal's, in the order asked.
    let asked = master.wait_for(QUERY, "the background query");
    if contains(&master.output[..asked], DA1_QUERY) {
        master.write(DA1_REPLY);
    }
    assert!(
        !LIGHT_COLORS
            .iter()
            .chain(DARK_COLORS.iter())
            .any(|color| contains(&master.output[..asked], color.as_bytes())),
        "a frame was drawn before the query"
    );
    master.write(LIGHT_REPLY);
    master.wait_until(
        |output| {
            LIGHT_COLORS
                .iter()
                .any(|color| contains(output, color.as_bytes()))
        },
        "a frame in the light theme",
    );
    master.drain_until_quiet(8);
    let output = master.output.clone();
    let text = String::from_utf8_lossy(&output);
    assert!(
        !DARK_COLORS
            .iter()
            .any(|color| contains(&output, color.as_bytes())),
        "a dark color was drawn:\n{text}"
    );
    // Once per process.
    assert_eq!(count(&output, QUERY), 1, "{text}");
    let _ = child.0.kill();
}

struct ChildGuard(Child);

impl Drop for ChildGuard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Non-blocking reader over the pty master, collecting the child's byte stream.
struct PtyReader {
    file: std::fs::File,
    output: Vec<u8>,
}

impl PtyReader {
    fn new(master: OwnedFd) -> PtyReader {
        fcntl(master.as_raw_fd(), F_SETFL(OFlag::O_NONBLOCK)).expect("pty master non-blocking");
        PtyReader {
            file: master.into(),
            output: Vec::new(),
        }
    }

    fn write(&mut self, payload: &[u8]) {
        self.file.write_all(payload).expect("write to the pty");
    }

    fn read_some(&mut self) -> bool {
        let mut buffer = [0u8; 8192];
        match self.file.read(&mut buffer) {
            Ok(n) if n > 0 => {
                self.output.extend_from_slice(&buffer[..n]);
                true
            }
            _ => false,
        }
    }

    /// Read until the needle shows; its offset.
    fn wait_for(&mut self, needle: &[u8], what: &str) -> usize {
        self.wait_until(|output| contains(output, needle), what);
        find(&self.output, needle).unwrap_or_default()
    }

    /// Read until the output passes the check. The poll is short: the view waits 100 ms for
    /// the reply.
    fn wait_until(&mut self, done: impl Fn(&[u8]) -> bool, what: &str) {
        let deadline = Instant::now() + Duration::from_secs(30);
        loop {
            if done(&self.output) {
                return;
            }
            if !self.read_some() {
                std::thread::sleep(Duration::from_millis(2));
            }
            assert!(
                Instant::now() < deadline,
                "timeout waiting for {what}; pty output:\n{}",
                String::from_utf8_lossy(&self.output)
            );
        }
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

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    find(haystack, needle).is_some()
}

fn count(haystack: &[u8], needle: &[u8]) -> usize {
    haystack
        .windows(needle.len())
        .filter(|window| *window == needle)
        .count()
}

/// A child of this very binary, with the pty as its controlling terminal.
fn spawn_child(socket: &Path, slave: &OwnedFd) -> Child {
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
        .arg("agents_theme_child_mode")
        .env(CHILD_SOCKET_ENV, socket)
        .env("COLORTERM", "truecolor")
        .env("TERM", "xterm-256color")
        .env_remove("TMUX")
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

/// The mock supervisor: the hello, then an empty success for every command.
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
                write_json(
                    &mut writer,
                    &json!({
                        "type": "response",
                        "id": id,
                        "command": command,
                        "success": true,
                        "data": {},
                    }),
                );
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

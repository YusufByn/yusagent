//! yusAgent (YA-10, ticket 56, PR 4): after a model switch, « context » reads the new model's
//! window at once, not at the next request. The session's last request sent 136k tokens: 50 % of
//! the first model's 272k, 14 % of the next one's 1.0M.
#![cfg(unix)]
#![warn(clippy::allow_attributes_without_reason)]

use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pa_tui::interactive::{
    run_interactive, HeadlessPlan, HeadlessStep, InteractiveOptions, ModelSelection,
    SessionSelection, UiMode,
};
use serde_json::{json, Value};

const SENT: u64 = 136_000;

fn model(switched: bool) -> Value {
    if switched {
        json!({ "id": "glm-5.3-1m", "name": "GLM 5.3 1M", "provider": "zai", "reasoning": false })
    } else {
        json!({ "id": "glm-5.3", "name": "GLM 5.3", "provider": "zai", "reasoning": false })
    }
}

fn window(switched: bool) -> u64 {
    if switched {
        1_000_000
    } else {
        272_000
    }
}

fn serve(listener: &UnixListener) {
    let (stream, _) = listener.accept().expect("accept");
    let mut writer = stream.try_clone().expect("clone mock socket");
    let mut reader = BufReader::new(stream);
    write_json(
        &mut writer,
        &json!({
            "type": "daemon_hello",
            "protocol": { "name": "prime-agent.daemon", "version": 7 },
            "serverCapabilities": [],
            "clientId": "mock",
        }),
    );
    let mut switched = false;
    let mut line = String::new();
    loop {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => break,
            Ok(_) => {}
        }
        let Ok(envelope) = serde_json::from_str::<Value>(line.trim()) else {
            continue;
        };
        let id = envelope.get("id").and_then(Value::as_str).unwrap_or("");
        let command = envelope
            .get("command")
            .and_then(|command| command.get("type"))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let data = match command.as_str() {
            "create" => json!({
                "activeSessionId": "s1",
                "id": "s1",
                "sessionId": "sess-1",
                "sessionFile": "/tmp/sess-1.jsonl",
            }),
            "attach" => attach_data(),
            "get_state" | "get_connection_state" => json!({
                "model": model(switched),
                "thinkingLevel": "off",
                "availableThinkingLevels": ["off"],
                "isStreaming": false,
                "isCompacting": false,
                "sessionActions": { "queuedCount": 0, "steering": [], "followUps": [] },
            }),
            "get_session_stats" => json!({
                "contextUsage": { "tokens": SENT, "contextWindow": window(switched) },
            }),
            "cycle_model" => {
                switched = true;
                json!({ "model": model(true), "thinkingLevel": "off" })
            }
            _ => json!({}),
        };
        write_json(
            &mut writer,
            &json!({
                "type": "response",
                "id": id,
                "command": command,
                "success": true,
                "data": data,
            }),
        );
    }
}

/// One empty-tool session whose last reply sent [`SENT`] tokens.
fn attach_data() -> Value {
    json!({
        "protocol": { "name": "prime-agent.daemon", "version": 7 },
        "activeSessionId": "s1",
        "snapshot": {
            "activeSessionId": "s1",
            "summary": { "id": "s1", "cwd": "/tmp" },
            "state": {
                "activeSessionId": "s1",
                "cwd": "/tmp",
                "sessionId": "sess-1",
                "sessionName": "context session",
                "model": model(false),
                "contextUsage": { "tokens": SENT, "contextWindow": window(false) },
                "thinkingLevel": "off",
                "availableThinkingLevels": ["off"],
                "isStreaming": false,
                "isCompacting": false,
                "sessionActions": { "queuedCount": 0, "steering": [], "followUps": [] },
            },
            "messages": [
                {
                    "role": "user",
                    "content": [{ "type": "text", "text": "Read the logs" }],
                    "timestamp": 1_797_575_400_000_u64,
                },
                {
                    "role": "assistant",
                    "content": [{ "type": "text", "text": "Done." }],
                    "provider": "zai",
                    "model": "glm-5.3",
                    "usage": { "input": SENT, "output": 10, "cacheRead": 0, "cacheWrite": 0 },
                    "stopReason": "stop",
                    "timestamp": 1_797_575_401_000_u64,
                },
            ],
            "lastEventSequence": 0,
            "lastEventCursor": null,
        },
        "client": { "id": "mock", "capabilities": [] },
        "lastEventSequence": 0,
        "lastEventCursor": null,
    })
}

fn write_json(writer: &mut UnixStream, value: &Value) {
    let mut line = serde_json::to_string(value).expect("serialize mock frame");
    line.push('\n');
    writer.write_all(line.as_bytes()).expect("write mock frame");
    writer.flush().expect("flush mock frame");
}

fn options(socket: PathBuf) -> InteractiveOptions {
    InteractiveOptions {
        models: None,
        socket_path: socket,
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
        fullscreen_mouse: true,
        theme: "prime".to_string(),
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
        client_settings: None,
    }
}

/// The row of the line under the input that carries « context ».
fn context_row(frame: &str) -> &str {
    frame
        .lines()
        .rev()
        .find(|row| row.contains("context "))
        .unwrap_or_default()
}

#[test]
fn the_context_follows_the_model_at_once() {
    std::env::remove_var("TMUX");
    let dir = tempfile::TempDir::new().expect("temp dir");
    let socket = dir.path().join("tui.sock");
    let listener = UnixListener::bind(&socket).expect("bind mock socket");
    let handle = std::thread::spawn(move || serve(&listener));
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("tokio runtime");
    let plan = HeadlessPlan {
        steps: vec![
            HeadlessStep::WaitRender {
                needle: "50%".to_string(),
                timeout_ms: 10_000,
            },
            HeadlessStep::Key(KeyEvent::new(KeyCode::Char('m'), KeyModifiers::ALT)),
            HeadlessStep::WaitRender {
                needle: "Model: zai/glm-5.3-1m".to_string(),
                timeout_ms: 10_000,
            },
            HeadlessStep::WaitMs(200),
        ],
        width: 100,
        height: 30,
    };
    let frames = runtime
        .block_on(run_interactive(options(socket), UiMode::Headless(plan)))
        .expect("interactive run")
        .frames;
    handle.join().expect("mock supervisor finished");
    let all = frames.join("\n---\n");
    assert!(
        frames
            .iter()
            .any(|frame| context_row(frame).contains("50%")),
        "136k of 272k before the switch:\n{all}"
    );
    let switched = frames
        .iter()
        .find(|frame| frame.contains("Model: zai/glm-5.3-1m"))
        .expect("the switch's note rendered");
    let row = context_row(switched);
    assert!(
        row.contains("14%"),
        "the first frame with the note reads the new window (136k of 1.0M): {row:?}\n{switched}"
    );
    assert!(!row.contains("50%"), "{row:?}\n{switched}");
}

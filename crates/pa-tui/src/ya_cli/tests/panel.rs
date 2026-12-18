//! The side panel (PR 2): from 120 columns, 34 columns after a gap of 3; the bars beside it; its
//! blocks and the order they leave in; the mouse; the attach's prefill; the variables read again
//! while a resumed kernel starts; the servers.

use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::text;
use crate::chat::{ChatEntry, WorkingState};
use crate::chrome::{ActivityDock, ContextUsage};
use crate::mouse::{MouseEvent, BUTTON_LEFT, BUTTON_NONE};
use crate::theme::{ColorMode, Theme};
use crate::view::AgentView;
use crate::width::line_width;
use crate::ya_cli::panel::{self, frame, mouse};
use crate::ya_cli::state::{iso_ms, lock, Outcome, Prefill, RETRY_WINDOW};

fn reply(provider: &str, input: u64, cache_read: u64) -> Value {
    json!({
        "role": "assistant", "provider": provider, "model": "m",
        "usage": { "input": input, "output": 50, "cacheRead": cache_read, "cacheWrite": 0 },
        "stopReason": "stop",
    })
}

fn edit(path: &str, added: usize, removed: usize) -> Value {
    let mut diff = String::from("@@ -1 +1 @@\n");
    for _ in 0..added {
        diff.push_str("+new\n");
    }
    for _ in 0..removed {
        diff.push_str("-old\n");
    }
    json!({ "details": { "diffs": [{ "path": path, "diff": diff }] } })
}

fn view() -> AgentView {
    let mut view = AgentView::new(Theme::builtin("yusagent-dark", ColorMode::TrueColor));
    view.chrome.cwd = "/w/api".to_string();
    view.chrome.chat_name = "Token leeway".to_string();
    view.chrome.model_id = Some("faux-1".to_string());
    view.chrome.thinking_suffix = Some("medium".to_string());
    view.chrome.cost_usd = Some(0.31);
    view.chrome.ya_auto_no_sandbox = true;
    view.chrome.activity = Some(ActivityDock::default());
    view.chrome.context = Some(ContextUsage {
        tokens: 1,
        context_window: 272_000,
    });
    // PR 4: an empty conversation is the home screen, without the panel.
    view.push_entry(ChatEntry::User {
        text: "Fix the leeway".to_string(),
    });
    view
}

/// Every block filled: Uydu « Done », context, cache, session, two edited files, a server, three
/// variables.
fn full_view() -> AgentView {
    let mut view = view();
    view.ya_cli.record(&reply("anthropic", 400, 99_000));
    view.ya_cli.record(&reply("anthropic", 1_000, 99_000));
    view.ya_cli
        .tool_ended("call-1", &edit("/w/api/src/auth.rs", 3, 1));
    view.ya_cli
        .tool_ended("call-2", &edit("/w/api/README.md", 1, 0));
    view.ya_cli.set_session(&json!({
        "usage": { "inputTokens": 120_000, "outputTokens": 4_000 },
    }));
    view.ya_cli.set_activities(&json!({ "activities": [
        { "command": "/usr/bin/python3 -m http.server 8000", "background": true,
          "status": "running", "pid": 4242 },
    ]}));
    {
        let mut live = lock(&view.ya_cli.live);
        live.ports.insert(4242, vec![8000]);
        live.variables = Some(3);
    }
    view
}

/// The panel's text: the last 34 columns of each row (one column per character there).
fn side(rows: &[String]) -> Vec<String> {
    rows.iter()
        .map(|row| {
            let chars: Vec<char> = row.chars().collect();
            chars[chars.len().saturating_sub(panel::WIDTH)..]
                .iter()
                .collect::<String>()
        })
        .collect()
}

fn rows(view: &mut AgentView, width: usize, height: usize) -> Vec<String> {
    frame(view, width, height).iter().map(text).collect()
}

#[test]
fn the_panel_shows_from_120_columns() {
    for (width, drawn) in [(125, Some(88)), (120, Some(83)), (119, None)] {
        let mut view = full_view();
        let lines = frame(&mut view, width, 40);
        let rows: Vec<String> = lines.iter().map(text).collect();
        let all = rows.join("\n");
        assert_eq!(view.ya_cli.panel.drawn_at, drawn, "{width}\n{all}");
        assert!(
            lines.iter().all(|line| line_width(line) <= width),
            "{width}\n{all}"
        );
        assert_eq!(all.contains("/panel  hide"), drawn.is_some(), "{all}");
        if let Some(left) = drawn {
            // Conversation, 3 columns of gap, then 34 of panel to the last column.
            let hide = rows.iter().find(|row| row.contains("/panel")).unwrap();
            let at = hide[..hide.rfind("/panel").unwrap()].chars().count();
            assert_eq!(at, left + panel::GAP + 3, "{all}");
            assert_eq!(hide.chars().count(), width, "{all}");
        }
    }
}

#[test]
fn a_hidden_panel_leaves_the_whole_width() {
    let mut view = full_view();
    view.ya_cli.panel.shown = false;
    let all = rows(&mut view, 125, 40).join("\n");
    assert_eq!(view.ya_cli.panel.drawn_at, None);
    assert!(!all.contains("/panel  hide"), "{all}");
    // The old line under the input, measures included.
    assert!(all.contains("$0.31"), "{all}");
    // Correction 6: `/panel`'s note is for a terminal under 120 columns, the panel hidden or not.
    assert!(!panel::too_narrow(&view));
    let _ = frame(&mut view, 119, 40);
    assert!(panel::too_narrow(&view));
    view.ya_cli.panel.shown = true;
    let _ = frame(&mut view, 119, 40);
    assert!(panel::too_narrow(&view));
}

#[test]
fn beside_the_panel_the_bars_change() {
    let mut view = full_view();
    let rows = rows(&mut view, 125, 40);
    let all = rows.join("\n");
    let conversation: Vec<String> = rows
        .iter()
        .map(|row| row.chars().take(88).collect())
        .collect();
    // Top bar: the path on the right, no model.
    assert!(conversation[0].trim_end().ends_with("/w/api"), "{all}");
    assert!(!conversation[0].contains("faux-1"), "{all}");
    // Under the input: model and effort on the left, the mode on the right, no measure.
    let under = conversation
        .iter()
        .rev()
        .find(|row| !row.trim().is_empty())
        .unwrap();
    assert!(
        under.trim_start().starts_with("faux-1 \u{b7} medium"),
        "{all}"
    );
    assert!(
        under.trim_end().ends_with("auto \u{b7} no sandbox"),
        "{all}"
    );
    assert!(!under.contains('$'), "{all}");
    assert!(!under.contains("context"), "{all}");
    assert!(!under.contains("cache"), "{all}");
    // The panel carries the measures instead.
    let panel = side(&rows).join("\n");
    for word in ["Context", "Cache", "Session", "$0.31", "/panel  hide"] {
        assert!(panel.contains(word), "{word}\n{panel}");
    }
}

/// In ASCII the auto badge beside the panel drops its middle dot.
#[test]
fn beside_the_panel_the_auto_badge_in_ascii() {
    crate::ya_cli::glyphs::set_for_test(Some(crate::ya_cli::glyphs::Mode {
        ascii: true,
        ..crate::ya_cli::glyphs::Mode::default()
    }));
    let mut view = full_view();
    let rows = rows(&mut view, 125, 40);
    let all = rows.join("\n");
    assert!(all.contains("auto - no sandbox"), "{all}");
    assert!(!all.contains("auto \u{b7} no sandbox"), "{all}");
}

#[test]
fn under_120_columns_the_bars_stay_as_they_were() {
    let mut view = full_view();
    let rows = rows(&mut view, 119, 40);
    let all = rows.join("\n");
    assert!(rows[0].contains("faux-1"), "{all}");
    assert!(all.contains("$0.31"), "{all}");
}

#[test]
fn the_blocks_read_the_session() {
    let mut view = full_view();
    let panel = side(&rows(&mut view, 125, 40)).join("\n");
    // Context: the last request's input over the window.
    assert!(panel.contains("100k of 272k"), "{panel}");
    // Cache: rounded down (99 000 / 100 000).
    assert!(panel.contains("99%"), "{panel}");
    assert!(panel.contains("last 2 requests"), "{panel}");
    // Session: tokens up and down.
    assert!(panel.contains("\u{2191} 120k"), "{panel}");
    assert!(panel.contains("\u{2193} 4.0k"), "{panel}");
    // Edited, relative to the folder.
    assert!(panel.contains("Edited"), "{panel}");
    assert!(panel.contains("2 files"), "{panel}");
    assert!(panel.contains("src/auth.rs"), "{panel}");
    assert!(panel.contains("+3 -1"), "{panel}");
    // Servers and variables.
    assert!(panel.contains("http.server :8000"), "{panel}");
    assert!(panel.contains("3 variables"), "{panel}");
    // Uydu and its state.
    assert!(panel.contains('\u{2580}'), "{panel}");
    assert!(panel.contains("Done"), "{panel}");
    // No plan before PR 3.
    assert!(!panel.contains("Plan"), "{panel}");
}

#[test]
fn uydu_says_what_the_turn_does() {
    let mut view = full_view();
    view.working = Some(WorkingState {
        activity: "Working",
        message: Some("Starting the kernel".to_string()),
        download: false,
        tokens: 0,
        elapsed_secs: 0,
    });
    let panel = side(&rows(&mut view, 125, 40)).join("\n");
    assert!(panel.contains("Working"), "{panel}");
    assert!(panel.contains("Starting the kernel"), "{panel}");
    view.working = None;
    view.ya_cli
        .record(&json!({ "role": "assistant", "stopReason": "aborted" }));
    assert_eq!(view.ya_cli.outcome, Outcome::Stopped);
    view.ya_cli
        .record(&json!({ "role": "assistant", "stopReason": "error" }));
    assert_eq!(view.ya_cli.outcome, Outcome::Failed);
    let panel = side(&rows(&mut view, 125, 40)).join("\n");
    assert!(panel.contains("Failed"), "{panel}");
}

/// The README's order: servers and variables, then « Edited », then the cache history, then Uydu.
#[test]
fn short_of_height_the_blocks_leave_in_order() {
    let has = |height: usize| {
        let mut view = full_view();
        let panel = side(&rows(&mut view, 125, height)).join("\n");
        [
            panel.contains("variables"),
            panel.contains("Edited"),
            panel.contains("last 2 requests"),
            panel.contains('\u{2580}'),
        ]
    };
    assert_eq!(has(33), [true, true, true, true]);
    assert_eq!(has(32), [false, true, true, true]);
    assert_eq!(has(29), [false, false, true, true]);
    assert_eq!(has(25), [false, false, false, true]);
    assert_eq!(has(23), [false, false, false, false]);
    // What stays.
    let mut view = full_view();
    let panel = side(&rows(&mut view, 125, 23)).join("\n");
    for word in ["Done", "Context", "Cache", "Session", "/panel  hide"] {
        assert!(panel.contains(word), "{word}\n{panel}");
    }
}

#[test]
fn the_cache_history_keeps_25_requests() {
    let mut view = view();
    for _ in 0..30 {
        view.ya_cli.record(&reply("anthropic", 50, 50));
    }
    assert_eq!(view.ya_cli.requests.len(), 25);
    assert_eq!(view.ya_cli.requests.back(), Some(&Some(50)));
    let panel = side(&rows(&mut view, 125, 40)).join("\n");
    assert!(panel.contains("last 25 requests"), "{panel}");
    // A reply without input is not a request.
    view.ya_cli
        .record(&json!({ "role": "assistant", "stopReason": "aborted" }));
    assert_eq!(view.ya_cli.requests.len(), 25);
    // A provider without a cache: no share, no cache block.
    let mut view = self::view();
    view.ya_cli.record(&reply("mistral", 1_000, 0));
    assert_eq!(view.ya_cli.requests.back(), Some(&None));
    let panel = side(&rows(&mut view, 125, 40)).join("\n");
    assert!(!panel.contains("Cache"), "{panel}");
    assert!(panel.contains("Context"), "{panel}");
}

#[test]
fn an_edit_counts_once_per_call() {
    let mut view = view();
    view.ya_cli.tool_ended("call-1", &edit("/w/api/a.rs", 2, 1));
    view.ya_cli.tool_ended("call-1", &edit("/w/api/a.rs", 2, 1));
    view.ya_cli.tool_ended("call-2", &edit("/w/api/a.rs", 1, 0));
    view.ya_cli
        .tool_ended("call-3", &json!({ "details": null }));
    view.ya_cli.tool_ended("call-4", &json!({ "content": [] }));
    assert_eq!(
        view.ya_cli.edited.files,
        vec![("/w/api/a.rs".to_string(), 3, 1)]
    );
}

fn snapshot(whole: bool) -> Value {
    let details = edit("/w/api/a.rs", 2, 0)["details"].clone();
    json!({
        "historyBeforeEntryId": if whole { Value::Null } else { json!("entry-9") },
        "messages": [
            { "role": "user", "content": "go" },
            reply("anthropic", 1_000, 9_000),
            { "role": "toolResult", "toolCallId": "call-1", "details": details },
            reply("anthropic", 2_000, 18_000),
        ],
    })
}

#[test]
fn a_whole_history_prefills_everything() {
    let mut view = view();
    view.ya_cli.attach(Prefill::from_snapshot(&snapshot(true)));
    assert_eq!(view.ya_cli.usage.sent(), Some(20_000));
    assert_eq!(view.ya_cli.requests.len(), 2);
    assert_eq!(view.ya_cli.outcome, Outcome::Done);
    assert_eq!(
        view.ya_cli.edited.files,
        vec![("/w/api/a.rs".to_string(), 2, 0)]
    );
    let panel = side(&rows(&mut view, 125, 40)).join("\n");
    assert!(panel.contains("Edited  "), "{panel}");
    assert!(!panel.contains("since resume"), "{panel}");
    // A resumed session reads its variables again while its kernel starts.
    assert!(lock(&view.ya_cli.live).retry_until.is_some());
}

#[test]
fn a_windowed_history_counts_the_edits_from_the_resume() {
    let mut view = view();
    view.ya_cli.attach(Prefill::from_snapshot(&snapshot(false)));
    // Context and cache still come from the replies.
    assert_eq!(view.ya_cli.usage.sent(), Some(20_000));
    assert!(view.ya_cli.edited.files.is_empty());
    let panel = side(&rows(&mut view, 125, 40)).join("\n");
    assert!(!panel.contains("Edited"), "{panel}");
    view.ya_cli.tool_ended("call-7", &edit("/w/api/b.rs", 1, 1));
    let panel = side(&rows(&mut view, 125, 40)).join("\n");
    assert!(panel.contains("Edited since resume"), "{panel}");
}

#[test]
fn a_compaction_after_the_last_reply_clears_the_context() {
    let mut snapshot = snapshot(true);
    snapshot["messages"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "role": "compactionSummary", "summary": "..." }));
    let mut view = view();
    view.ya_cli.attach(Prefill::from_snapshot(&snapshot));
    assert_eq!(view.ya_cli.usage.sent(), None);
    // A new session: nothing to read again.
    let mut view = self::view();
    view.ya_cli
        .attach(Prefill::from_snapshot(&json!({ "messages": [] })));
    assert!(lock(&view.ya_cli.live).retry_until.is_none());
}

/// Ticket 55's rule, for a resumed session only: every 2 s for at most 60 s.
#[test]
fn a_starting_kernel_is_read_again_for_60_seconds() {
    let view = full_view();
    let now = Instant::now();
    let mut live = lock(&view.ya_cli.live);
    live.retry_until = Some(now + RETRY_WINDOW);
    assert!(live.start_read());
    live.finish_read(Err(true), now + Duration::from_secs(2));
    assert!(live.read_again, "the kernel is starting: read again");
    // A second read while one runs is owed, not started.
    assert!(live.start_read());
    assert!(!live.read_again);
    assert!(!live.start_read());
    assert!(live.read_again);
    live.read_again = false;
    live.finish_read(Err(true), now + RETRY_WINDOW + Duration::from_secs(1));
    assert!(!live.read_again, "past 60 s: no more");
    assert!(live.retry_until.is_none());
    // A session that was not resumed does not retry.
    assert!(live.start_read());
    live.finish_read(Err(true), now);
    assert!(!live.read_again);
    // Another failure never retries; an answer counts.
    live.retry_until = Some(now + RETRY_WINDOW);
    assert!(live.start_read());
    live.finish_read(Err(false), now);
    assert!(!live.read_again);
    assert!(live.start_read());
    live.finish_read(Ok(5), now);
    assert_eq!(live.variables, Some(5));
}

#[test]
fn the_servers_are_the_running_background_commands_that_listen() {
    let mut view = view();
    let groups = view.ya_cli.set_activities(&json!({ "activities": [
        { "command": "npm run dev", "background": true, "status": "running", "pid": 10 },
        { "command": "sleep 100", "background": true, "status": "running", "pid": 11 },
        { "command": "make", "background": false, "status": "running", "pid": 12 },
        { "command": "vite", "background": true, "status": "exited", "pid": 13 },
    ]}));
    assert_eq!(groups, vec![10, 11]);
    lock(&view.ya_cli.live).ports.insert(10, vec![5173, 24678]);
    assert_eq!(
        view.ya_cli.listening(),
        vec![("npm".to_string(), vec![5173, 24678])]
    );
}

#[test]
fn the_session_age_reads_the_iso_date() {
    assert_eq!(iso_ms("1970-01-01T00:00:00.000Z"), Some(0));
    assert_eq!(iso_ms("2026-12-17T10:00:00.500Z"), Some(1_797_501_600_500));
    assert_eq!(
        iso_ms("2026-12-17T11:00:00.500+01:00"),
        Some(1_797_501_600_500)
    );
    assert_eq!(iso_ms("not a date"), None);
}

fn event(button: u8, press: bool, motion: bool) -> MouseEvent {
    MouseEvent {
        button,
        x: 0,
        y: 0,
        press,
        motion,
        shift: false,
        alt: false,
        ctrl: false,
    }
}

/// Correction 1: a drag begun in the conversation goes on and ends at its edge; a press begun on
/// the panel and the hover stay on the panel.
#[test]
fn the_mouse_on_the_panel() {
    let mut view = full_view();
    let _ = frame(&mut view, 125, 40);
    let mut dirty = false;
    let mut at =
        |view: &mut AgentView, event: MouseEvent, col: usize| mouse(view, &event, col, &mut dirty);
    // A drag from the conversation, over the panel and released there.
    assert_eq!(at(&mut view, event(BUTTON_LEFT, true, false), 10), Some(10));
    assert_eq!(at(&mut view, event(BUTTON_LEFT, true, true), 100), Some(87));
    assert_eq!(
        at(&mut view, event(BUTTON_LEFT, false, false), 110),
        Some(87)
    );
    // A press on the panel: its drag into the conversation and its release stay on the panel.
    assert_eq!(at(&mut view, event(BUTTON_LEFT, true, false), 100), None);
    assert_eq!(at(&mut view, event(BUTTON_LEFT, true, true), 10), None);
    assert_eq!(at(&mut view, event(BUTTON_LEFT, false, false), 10), None);
    // Then the conversation has its clicks back.
    assert_eq!(at(&mut view, event(BUTTON_LEFT, true, false), 10), Some(10));
    assert_eq!(
        at(&mut view, event(BUTTON_LEFT, false, false), 10),
        Some(10)
    );
    // The hover over the panel leaves no hover in the conversation.
    view.hover_pos = Some((3, 40));
    assert_eq!(at(&mut view, event(BUTTON_NONE, true, true), 100), None);
    assert_eq!(view.hover_pos, None);
    // The wheel scrolls the conversation.
    assert_eq!(at(&mut view, event(64, true, false), 100), Some(87));
    assert!(dirty);
    // No panel: every column goes through.
    let mut view = full_view();
    let _ = frame(&mut view, 119, 40);
    let mut dirty = false;
    assert_eq!(
        mouse(&mut view, &event(BUTTON_LEFT, true, false), 110, &mut dirty),
        Some(110)
    );
}

#[test]
fn panel_is_a_client_command() {
    let registry = pa_types::slash_commands::SlashCommandRegistry::builtin();
    let command = registry.get("panel").expect("/panel");
    assert_eq!(
        command.execution,
        pa_types::slash_commands::SlashCommandExecution::Client
    );
    assert!(!pa_types::slash_commands::is_session_slash_command_name(
        "panel"
    ));
}

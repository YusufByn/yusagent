//! PR 5: the steps of a turn in the terminal's frame (`Main` and `Diff` mock-ups, answers of
//! Yusuf of 18/12/2026).

use std::time::Instant;

use serde_json::{json, Value};

use super::text;
use crate::chat::{AssistantMessage, ChatEntry, Detail, MessageBlock, WorkingState};
use crate::theme::{ColorMode, Theme};
use crate::tool_card::{ToolCallCard, ToolResultView};
use crate::view::click::ClickAction;
use crate::view::AgentView;
use crate::ya_cli::glyphs::{self, Mode};
use crate::ya_cli::panel::frame;

fn rows(view: &mut AgentView) -> Vec<String> {
    frame(view, 100, 60)
        .iter()
        .map(|row| text(row).trim_end().to_string())
        .collect()
}

fn find(rows: &[String], needle: &str) -> usize {
    rows.iter()
        .position(|row| row.contains(needle))
        .unwrap_or_else(|| panic!("{needle:?} in:\n{}", rows.join("\n")))
}

fn call() -> ChatEntry {
    ChatEntry::Assistant(Box::new(AssistantMessage {
        blocks: Vec::new(),
        has_tool_calls: true,
        streaming: false,
        error: None,
        aborted: false,
    }))
}

fn answer(text: &str) -> ChatEntry {
    ChatEntry::Assistant(Box::new(AssistantMessage {
        blocks: vec![MessageBlock::Text(text.to_string())],
        has_tool_calls: false,
        streaming: false,
        error: None,
        aborted: false,
    }))
}

fn cell(id: &str, code: &str, details: Value, output: &str) -> ToolCallCard {
    ToolCallCard {
        id: id.to_string(),
        name: "python_repl".to_string(),
        args: json!({ "code": code }),
        started: true,
        result: Some(ToolResultView {
            content: vec![json!({ "type": "text", "text": output })],
            details,
            is_error: false,
        }),
        ..ToolCallCard::default()
    }
}

/// Fourteen diff lines: nine show in Overview.
const DIFF: &str = " 28 def refresh(token):
 29     claims = decode(token)
-30     if is_expired(token):
-31         raise HTTPException(401)
+30     # access tokens only
+31     if is_expired(token, leeway=0):
+32         return refuse('expired')
+33     if claims.revoked:
+34         return refuse('revoked')
 35     return open_session(claims.sub)
+36 # one
+37 # two
+38 # three
+39 # four";

fn read_cell() -> ChatEntry {
    ChatEntry::Tool(Box::new(cell(
        "c-read",
        "print(read('src/a.py'))",
        json!({ "status": "ok", "durationMs": 40.0 }),
        "    12\tdef a():\n    58\t    return 1",
    )))
}

fn pytest_cell() -> ToolCallCard {
    cell(
        "c-test",
        "bash('pytest -q')",
        json!({ "status": "ok", "durationMs": 2300.0, "bashRuns": [
            { "command": "pytest -q", "exitCode": 1, "output": "1 failed",
              "durationMs": 2100.0, "stoppedByUser": false },
        ]}),
        "",
    )
}

fn edit_cell() -> ChatEntry {
    ChatEntry::Tool(Box::new(cell(
        "c-edit",
        "edit('auth/refresh.py', 'a', 'b')",
        json!({ "status": "ok", "durationMs": 100.0, "diffs": [{
            "path": "/w/api/auth/refresh.py", "diff": DIFF, "oldStr": "a", "newStr": "b",
        }]}),
        "Edited /w/api/auth/refresh.py",
    )))
}

fn view() -> AgentView {
    let mut view = AgentView::new(Theme::builtin("yusagent-dark", ColorMode::TrueColor));
    view.chrome.cwd = "/w/api".to_string();
    view.push_entry(ChatEntry::User {
        text: "Fix the refresh".to_string(),
    });
    view
}

/// A finished turn: a read, a failed command, a change, then the answer.
fn finished_turn() -> AgentView {
    let mut view = view();
    view.push_entry(call());
    view.push_entry(read_cell());
    view.push_entry(call());
    view.push_entry(ChatEntry::Tool(Box::new(pytest_cell())));
    view.push_entry(call());
    view.push_entry(edit_cell());
    view.push_entry(answer("The leeway now applies to access tokens only."));
    view
}

/// Overview: `● 3 steps` (no duration: not measured live), the steps folded but the change and
/// nine lines of its diff, the answer, then the files of the turn.
#[test]
fn a_finished_turn_folds_under_its_summary() {
    let mut view = finished_turn();
    let rows = rows(&mut view);
    let all = rows.join("\n");
    let summary = find(&rows, "\u{25cf} 3 steps");
    assert_eq!(rows[summary].trim(), "\u{25cf} 3 steps", "{all}");
    assert!(!all.contains("Read a.py"), "{all}");
    assert!(!all.contains("Ran pytest"), "{all}");
    let change = find(&rows, "\u{b1} Changed refresh.py  +9 -2");
    assert!(rows[change].ends_with("0.1s"), "{all}");
    assert!(
        all.contains("34 +         return refuse('revoked')"),
        "{all}"
    );
    assert!(!all.contains("open_session"), "{all}");
    let more = find(&rows, "\u{2026} 5 more lines");
    let reply = find(&rows, "The leeway now applies");
    let files = find(&rows, "auth/refresh.py");
    assert!(rows[files].ends_with("+9 -2"), "{all}");
    assert!(
        summary < change && change < more && more < reply && reply < files,
        "{all}"
    );
}

/// While the turn runs: one row per step, the running one with its time; no summary.
#[test]
fn a_live_turn_shows_one_row_per_step() {
    let mut view = view();
    view.push_entry(call());
    view.push_entry(read_cell());
    view.push_entry(call());
    let mut running = pytest_cell();
    running.result = None;
    running.started_at = Some(Instant::now());
    view.push_entry(ChatEntry::Tool(Box::new(running)));
    view.working = Some(WorkingState {
        activity: "Working",
        message: None,
        download: false,
        tokens: 0,
        elapsed_secs: 0,
    });
    let rows = rows(&mut view);
    let all = rows.join("\n");
    assert!(!all.contains("steps"), "{all}");
    let read = find(&rows, "\u{b7} Read a.py  lines 12 to 58");
    let running = find(&rows, "\u{25cf} Running pytest");
    assert_eq!(running, read + 1, "{all}");
    assert!(rows[running].ends_with("0s"), "{all}");
}

/// Details: the steps stay open under the summary, `exit 1`, the whole diff.
#[test]
fn details_keeps_the_steps_and_the_whole_diff() {
    let mut view = finished_turn();
    view.detail = Detail::Details;
    let rows = rows(&mut view);
    let all = rows.join("\n");
    let summary = find(&rows, "\u{25cf} 3 steps");
    let read = find(&rows, "Read a.py");
    let test = find(&rows, "\u{d7} Ran pytest  exit 1");
    assert!(rows[test].ends_with("2.1s"), "{all}");
    assert!(summary < read && read < test, "{all}");
    assert!(all.contains("39 + # four"), "{all}");
    assert!(all.contains("open_session"), "{all}");
    assert!(!all.contains("more lines"), "{all}");
}

/// All: the upstream card under each step row.
#[test]
fn all_puts_the_upstream_card_under_the_step() {
    let mut view = finished_turn();
    view.detail = Detail::All;
    let rows = rows(&mut view);
    let all = rows.join("\n");
    let change = find(&rows, "Changed refresh.py");
    assert!(rows[change + 1].contains("\u{2713} python"), "{all}");
}

/// The toggle of the turn's first cell (the summary's entry) opens the turn.
#[test]
fn a_click_on_the_summary_opens_the_turn() {
    let mut view = finished_turn();
    let folded = rows(&mut view).join("\n");
    assert!(!folded.contains("Read a.py"), "{folded}");
    view.toggle_card_expansion(2);
    let rows = rows(&mut view);
    let all = rows.join("\n");
    let summary = find(&rows, "3 steps");
    let read = find(&rows, "Read a.py");
    assert_eq!(read, summary + 1, "{all}");
    assert!(all.contains("Ran pytest"), "{all}");
}

/// A mouse click on the screen row `needle` is on: the hit-test of the last frame, then its
/// action, as `SessionUi::dispatch_plain_click` fires it at the release.
fn click(view: &mut AgentView, rows: &[String], needle: &str) {
    let row = find(rows, needle);
    match view.click_target_at(row, 2) {
        Some(ClickAction::ToggleCardExpansion(entry)) => view.toggle_card_expansion(entry),
        other => panic!("{other:?} at {needle:?}:\n{}", rows.join("\n")),
    }
}

/// The real case of the control (18/12/2026): one cell that reads, changes, then tests (two
/// steps, the extension's rule).
fn one_cell_turn() -> AgentView {
    let mut view = view();
    view.push_entry(call());
    view.push_entry(ChatEntry::Tool(Box::new(cell(
        "c-all",
        "print(read('auth/refresh.py'))\nedit('auth/refresh.py', 'a', 'b')\nbash('pytest -q')",
        json!({ "status": "ok", "durationMs": 3000.0,
            "diffs": [{ "path": "/w/api/auth/refresh.py", "diff": DIFF, "oldStr": "a", "newStr": "b" }],
            "bashRuns": [{ "command": "pytest -q", "exitCode": 0, "output": "12 passed",
                           "durationMs": 2100.0, "stoppedByUser": false }],
        }),
        "def refresh(token):",
    ))));
    view.push_entry(answer("The leeway now applies to access tokens only."));
    view
}

/// A mouse click on `● 2 steps` opens the turn as the live turn reads in Overview: its step rows,
/// nine lines of the diff, no upstream card, the cell's card left alone; a second click folds it.
#[test]
fn a_mouse_click_opens_a_one_cell_turn_without_its_card() {
    let mut view = one_cell_turn();
    let folded = rows(&mut view);
    assert!(
        !folded.join("\n").contains("Ran pytest"),
        "{}",
        folded.join("\n")
    );
    click(&mut view, &folded, "\u{25cf} 2 steps");
    let opened = rows(&mut view);
    let all = opened.join("\n");
    let summary = find(&opened, "\u{25cf} 2 steps");
    let change = find(&opened, "\u{b1} Changed refresh.py  +9 -2");
    assert_eq!(change, summary + 1, "{all}");
    let more = find(&opened, "\u{2026} 5 more lines");
    let test = find(&opened, "Ran pytest");
    assert!(change < more && more < test, "{all}");
    assert!(!all.contains("\u{2713} python"), "{all}");
    assert!(!all.contains("print(read("), "{all}");
    assert!(!all.contains("open_session"), "{all}");
    assert_eq!(
        view.entry_detail(2),
        Detail::Overview,
        "the cell's card is not toggled"
    );
    click(&mut view, &opened, "\u{25cf} 2 steps");
    let all = rows(&mut view).join("\n");
    assert!(!all.contains("Ran pytest"), "{all}");
    assert!(all.contains("\u{2026} 5 more lines"), "{all}");
}

/// A card that is not a `python_repl` cell is no step: `● N steps` counts the step rows only, and
/// the card stays out of the fold.
#[test]
fn a_card_that_is_no_step_stays_out_of_the_fold() {
    let mut view = view();
    view.push_entry(call());
    view.push_entry(read_cell());
    view.push_entry(call());
    view.push_entry(ChatEntry::Tool(Box::new(ToolCallCard {
        id: "c-todo".to_string(),
        name: "todo_write".to_string(),
        args: json!({}),
        started: true,
        result: Some(ToolResultView {
            content: vec![json!({ "type": "text", "text": "ok" })],
            details: Value::Null,
            is_error: false,
        }),
        ..ToolCallCard::default()
    })));
    view.push_entry(answer("Done."));
    let rows = rows(&mut view);
    let all = rows.join("\n");
    let summary = find(&rows, "\u{25cf} 1 step");
    assert_eq!(rows[summary].trim(), "\u{25cf} 1 step", "{all}");
    let card = find(&rows, "todo_write");
    assert!(summary < card, "{all}");
    assert!(!all.contains("Read a.py"), "{all}");
}

/// `yaSteps: false` keeps the upstream cards.
#[test]
fn the_setting_keeps_the_upstream_cards() {
    let mut view = finished_turn();
    view.ya_cli.steps.setting = false;
    let all = rows(&mut view).join("\n");
    assert!(!all.contains("3 steps"), "{all}");
    assert!(all.contains("\u{2713} python"), "{all}");
}

/// The headless dumps (`render_frame_text`) keep the upstream cards.
#[test]
fn the_headless_dumps_keep_the_upstream_cards() {
    let mut view = finished_turn();
    let all = crate::app::render_frame_text(&mut view, 100, 60).join("\n");
    assert!(!all.contains("3 steps"), "{all}");
    assert!(all.contains("\u{2713} python"), "{all}");
}

/// A turn seen from its start gets its duration.
#[test]
fn a_turn_seen_live_gets_its_duration() {
    let mut view = view();
    rows(&mut view);
    view.push_entry(ChatEntry::User {
        text: "Run the tests".to_string(),
    });
    view.working = Some(WorkingState {
        activity: "Working",
        message: None,
        download: false,
        tokens: 0,
        elapsed_secs: 0,
    });
    rows(&mut view);
    view.push_entry(call());
    view.push_entry(read_cell());
    view.push_entry(answer("Done."));
    view.working = None;
    let rows = rows(&mut view);
    let summary = find(&rows, "1 step");
    assert_eq!(
        rows[summary].trim(),
        "\u{25cf} 1 step  0s",
        "{}",
        rows.join("\n")
    );
}

/// ASCII: `*`, `x`, `~`, `...`.
#[test]
fn the_steps_in_ascii() {
    glyphs::set_for_test(Some(Mode {
        ascii: true,
        ..Mode::default()
    }));
    let mut view = finished_turn();
    let all = rows(&mut view).join("\n");
    assert!(all.contains("* 3 steps"), "{all}");
    assert!(all.contains("~ Changed refresh.py  +9 -2"), "{all}");
    assert!(all.contains("... 5 more lines"), "{all}");
    let mut view = finished_turn();
    view.detail = Detail::Details;
    let all = rows(&mut view).join("\n");
    assert!(all.contains("x Ran pytest  exit 1"), "{all}");
    assert!(all.contains("- Read a.py  lines 12 to 58"), "{all}");
}

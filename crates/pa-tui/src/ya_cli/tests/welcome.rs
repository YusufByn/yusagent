//! The home screen (PR 4, `Accueil` mock-up): Uydu 34 x 30, « yusAgent », the folder and its
//! branch, the input in the middle with its own placeholder, « Recent », the keys' line at the
//! bottom, no panel; its compact form; the panel hidden by the bash view; the onboarding's wake and
//! its light wash.

use std::time::Duration;

use ratatui::style::Color;
use serde_json::json;

use super::text;
use crate::bash_view::BashView;
use crate::chat::ChatEntry;
use crate::theme::{ColorMode, Theme};
use crate::view::AgentView;
use crate::ya_cli::glyphs::{self, Mode};
use crate::ya_cli::panel::{self, frame};
use crate::ya_cli::state::lock;
use crate::ya_cli::welcome::{self, age, recent_from, Recent};

const MINUTE: i64 = 60_000;

fn folder() -> String {
    let dir = std::env::temp_dir().join("ya-cli-home");
    std::fs::create_dir_all(dir.join(".git")).unwrap();
    std::fs::write(dir.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
    dir.to_string_lossy().into_owned()
}

fn view() -> AgentView {
    let mut view = AgentView::new(Theme::builtin("yusagent-dark", ColorMode::TrueColor));
    view.chrome.cwd = folder();
    view.chrome.chat_name = "ya-cli-home".to_string();
    view.chrome.model_id = Some("faux-1".to_string());
    view.chrome.thinking_suffix = Some("high".to_string());
    view.chrome.ya_auto_no_sandbox = true;
    view
}

fn with_recent(view: &AgentView) {
    let now = crate::ya_cli::quota::now() * 1000;
    lock(&view.ya_cli.live).recent = vec![
        Recent {
            title: "Token leeway".to_string(),
            modified_ms: Some(now - 12 * MINUTE),
        },
        Recent {
            title: "Flaky refresh test".to_string(),
            modified_ms: Some(now - 3 * 60 * MINUTE - MINUTE),
        },
        Recent {
            title: "Rate limit headers".to_string(),
            modified_ms: Some(now - 30 * 60 * MINUTE),
        },
    ];
}

fn rows(view: &mut AgentView, width: usize, height: usize) -> Vec<String> {
    frame(view, width, height).iter().map(text).collect()
}

fn find(rows: &[String], needle: &str) -> usize {
    rows.iter()
        .position(|row| row.contains(needle))
        .unwrap_or_else(|| panic!("{needle:?} missing:\n{}", rows.join("\n")))
}

#[test]
fn the_home_screen() {
    let mut view = view();
    with_recent(&view);
    let rows = rows(&mut view, 125, 40);
    let all = rows.join("\n");
    assert_eq!(rows.len(), 40, "{all}");
    // No panel; the top bar stays.
    assert_eq!(view.ya_cli.panel.drawn_at, None);
    assert!(!all.contains("/panel  hide"), "{all}");
    assert!(!all.contains("Context"), "{all}");
    assert!(rows[0].contains("ya-cli-home"), "{all}");
    // Uydu in pixels, the name, the folder and its branch, in that order.
    let art = find(&rows, "\u{2580}");
    let name = find(&rows, "yusAgent");
    // The top bar also reads « ya-cli-home  main »: the folder under the name.
    let place = name + find(&rows[name..], "ya-cli-home  main");
    assert!(art < name && name < place, "{all}");
    // The input and its placeholder, under it the model and the mode.
    let input = find(&rows, "What are we building?");
    assert!(place < input, "{all}");
    assert!(!all.contains("Ask yusAgent"), "{all}");
    let under = input + find(&rows[input..], "faux-1 \u{b7} high");
    assert!(rows[under].contains("auto \u{b7} no sandbox"), "{all}");
    // « Recent », its three sessions and their age.
    let recent = find(&rows, "Recent");
    assert!(under < recent, "{all}");
    for (title, ago) in [
        ("Token leeway", "12 min ago"),
        ("Flaky refresh test", "3 h ago"),
        ("Rate limit headers", "yesterday"),
    ] {
        let row = &rows[find(&rows, title)];
        assert!(row.trim_end().ends_with(ago), "{row:?}\n{all}");
    }
    // The keys at the bottom.
    let keys = &rows[39];
    for word in [
        "/ commands",
        "@ files",
        "detail",
        "manage",
        "/panel measures",
    ] {
        assert!(keys.contains(word), "{word}\n{all}");
    }
    // The block is centred: about as many blank rows above it as under « Recent » (the drawing's
    // top rows may be transparent).
    let above = rows[1..art]
        .iter()
        .filter(|row| row.trim().is_empty())
        .count();
    let below = rows[find(&rows, "Rate limit headers") + 1..39]
        .iter()
        .filter(|row| row.trim().is_empty())
        .count();
    assert!(above.abs_diff(below) <= 3, "{above} {below}\n{all}");
}

#[test]
fn without_saved_sessions_no_recent() {
    let mut view = view();
    let all = rows(&mut view, 125, 40).join("\n");
    assert!(all.contains("What are we building?"), "{all}");
    assert!(!all.contains("Recent"), "{all}");
}

#[test]
fn a_short_terminal_gets_the_compact_home() {
    let mut view = view();
    with_recent(&view);
    let rows = rows(&mut view, 125, 26);
    let all = rows.join("\n");
    assert_eq!(rows.len(), 26, "{all}");
    assert!(!all.contains('\u{2580}'), "{all}");
    let name = find(&rows, "yusAgent");
    assert!(
        rows[name].contains("(\u{2022}\u{203f}\u{2022})\u{b0}"),
        "{all}"
    );
    assert!(all.contains("What are we building?"), "{all}");
    assert!(all.contains("Recent"), "{all}");
}

#[test]
fn ascii_gets_the_compact_home() {
    glyphs::set_for_test(Some(Mode {
        ascii: true,
        ..Mode::default()
    }));
    let mut view = view();
    let rows = rows(&mut view, 125, 40);
    let all = rows.join("\n");
    assert!(!all.contains('\u{2580}'), "{all}");
    assert!(rows[find(&rows, "yusAgent")].contains("(o_o)"), "{all}");
    let input = &rows[find(&rows, "What are we building?")];
    assert!(input.contains('>') && !input.contains('\u{203a}'), "{all}");
}

#[test]
fn the_first_message_leaves_the_home() {
    let mut view = view();
    view.push_entry(ChatEntry::User {
        text: "Read the logs".to_string(),
    });
    let all = rows(&mut view, 125, 40).join("\n");
    assert!(!all.contains("What are we building?"), "{all}");
    assert!(all.contains("Ask yusAgent"), "{all}");
    assert_eq!(view.ya_cli.panel.drawn_at, Some(88));
}

/// A session already under way (a cost, a finished turn) keeps its measures, even with no message
/// to show (`scripts/check_dock_events.py`).
#[test]
fn a_session_under_way_is_not_the_home() {
    let mut view = view();
    view.chrome.cost_usd = Some(0.42);
    let all = rows(&mut view, 125, 40).join("\n");
    assert!(!all.contains("What are we building?"), "{all}");
    assert!(all.contains("$0.42"), "{all}");
    let mut view = view_after_turn();
    let all = rows(&mut view, 125, 40).join("\n");
    assert!(!all.contains("What are we building?"), "{all}");
}

fn view_after_turn() -> AgentView {
    let mut view = view();
    view.ya_cli.record(&json!({
        "role": "assistant", "provider": "p", "model": "m",
        "usage": { "input": 10, "output": 1, "cacheRead": 0, "cacheWrite": 0 },
        "stopReason": "stop",
    }));
    view
}

/// Outside the wrapper (headless dumps, the exit's transcript) the upstream splash stays.
#[test]
fn the_plain_frame_keeps_the_splash() {
    let mut view = view();
    let all = view
        .render_frame(125, 40)
        .iter()
        .map(text)
        .collect::<Vec<_>>()
        .join("\n");
    assert!(!all.contains("What are we building?"), "{all}");
    assert!(all.contains("Ask yusAgent"), "{all}");
}

/// Answer A: the bash view hides the panel while it is open; it comes back when it closes.
#[test]
fn the_bash_view_hides_the_panel() {
    let mut view = view();
    view.push_entry(ChatEntry::User {
        text: "Read the logs".to_string(),
    });
    let _ = frame(&mut view, 125, 40);
    assert_eq!(view.ya_cli.panel.drawn_at, Some(88));
    view.bash_view = Some(BashView::new(Vec::new(), 10));
    assert!(panel::covered(&view));
    let _ = frame(&mut view, 125, 40);
    assert_eq!(view.ya_cli.panel.drawn_at, None);
    view.bash_view = None;
    let _ = frame(&mut view, 125, 40);
    assert_eq!(view.ya_cli.panel.drawn_at, Some(88));
}

#[test]
fn the_ages_of_recent() {
    assert_eq!(age(20_000), "now");
    assert_eq!(age(12 * MINUTE), "12 min ago");
    assert_eq!(age(3 * 60 * MINUTE + 59 * MINUTE), "3 h ago");
    assert_eq!(age(30 * 60 * MINUTE), "yesterday");
    assert_eq!(age(4 * 24 * 60 * MINUTE + 5 * MINUTE), "4 days ago");
}

#[test]
fn recent_skips_the_empty_and_current_sessions() {
    let data = json!({ "sessions": [
        { "sessionId": "a", "messageCount": 4, "sessionName": "First",
          "modified": "2026-12-18T06:00:00.000Z", "cwd": "/w/api" },
        { "sessionId": "b", "messageCount": 0, "sessionName": "Draft", "cwd": "/w/api" },
        { "sessionId": "c", "messageCount": 2, "sessionName": "Current", "cwd": "/w/api" },
    ]});
    let recent = recent_from(&data, &["c".to_string()]);
    assert_eq!(recent.len(), 1, "{recent:?}");
    assert_eq!(recent[0].title, "First");
    assert_eq!(recent[0].modified_ms, Some(1_797_573_600_000));
}

#[tokio::test]
async fn the_onboarding_wakes_only_for_a_barrier() {
    let idle =
        tokio::time::timeout(Duration::from_millis(400), welcome::onboarding_tick(false)).await;
    assert!(idle.is_err(), "no barrier, no wake");
    let barrier =
        tokio::time::timeout(Duration::from_secs(2), welcome::onboarding_tick(true)).await;
    assert!(barrier.is_ok(), "a barrier's deadline wakes it");
}

#[test]
fn the_onboarding_wash_follows_the_light_theme() {
    let wash =
        |name: &str| crate::onboarding::highlight_wash(&Theme::builtin(name, ColorMode::TrueColor));
    let Color::Rgb(r, g, b) = wash("yusagent-light") else {
        panic!("an RGB wash");
    };
    assert!(r > 200 && g > 200 && b > 200, "{r} {g} {b}");
    assert_eq!(wash("yusagent-dark"), Color::Rgb(0x23, 0x23, 0x23));
}

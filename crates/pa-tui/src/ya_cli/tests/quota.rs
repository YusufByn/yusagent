//! « Plan left » and « plan N% » (PR 3), on the values Yusuf saw on real responses (18/12/2026):
//! Claude subscription 5 hours 18 % used (reset 1797586200), week 65 % (reset 1797915600); Codex
//! free account, one window of 30 days, 2 % used.

use serde_json::json;

use super::text;
use crate::chrome::{ChromeState, ContextUsage};
use crate::theme::{ColorMode, Theme, ThemeColor};
use crate::view::AgentView;
use crate::width::line_width;
use crate::ya_cli::line::render_state;
use crate::ya_cli::panel::{self, frame};
use crate::ya_cli::quota::{self, name, parse, plan, resets, rows, shown, Quota, Window};
use crate::ya_cli::state::lock;

/// 2026-12-18 06:30 UTC: three hours before the 5 hours' reset.
const NOW: i64 = 1_797_575_400;

fn theme() -> Theme {
    Theme::builtin("yusagent-dark", ColorMode::TrueColor)
}

fn window(minutes: u64, used_percent: f64, resets_at: i64, limited: bool) -> Window {
    Window {
        minutes,
        used_percent,
        resets_at: Some(resets_at),
        limited,
    }
}

fn claude() -> Vec<Window> {
    vec![
        window(300, 18.0, 1_797_586_200, false),
        window(10_080, 65.0, 1_797_915_600, false),
    ]
}

fn codex() -> Vec<Window> {
    vec![window(43_200, 2.0, 1_799_650_800, false)]
}

/// The action's answer for both providers, as the worker sends it.
fn answer() -> serde_json::Value {
    json!({"providers": {
        "anthropic": {"windows": [
            {"minutes": 10_080, "usedPercent": 65.0, "resetsAt": 1_797_915_600, "limited": false},
            {"minutes": 300, "usedPercent": 18.0, "resetsAt": 1_797_586_200, "limited": false},
        ]},
        "openai-codex": {"windows": [
            {"minutes": 43_200, "usedPercent": 2.0, "resetsAt": 1_799_650_800, "limited": false},
        ]},
    }})
}

#[test]
fn a_window_is_named_by_its_length() {
    for (minutes, expected) in [
        (300, "5 hours"),
        (10_080, "week"),
        (43_200, "30 days"),
        (1_440, "1 day"),
        (4_320, "3 days"),
        (60, "1 hour"),
        (120, "2 hours"),
        (90, "2 hours"),
    ] {
        assert_eq!(name(minutes), expected, "{minutes}");
    }
}

#[test]
fn the_share_left_is_bounded() {
    assert_eq!(claude()[0].left(), 82);
    assert_eq!(claude()[1].left(), 35);
    assert_eq!(codex()[0].left(), 98);
    assert_eq!(window(300, 120.0, NOW + 1, false).left(), 0);
    assert_eq!(window(300, -5.0, NOW + 1, false).left(), 100);
}

/// Yusuf's three cases, then the edges: rounded down, in days from 24 h.
#[test]
fn a_reset_reads_as_the_time_left() {
    assert_eq!(resets(NOW + 45 * 60, NOW), "in 45 min");
    assert_eq!(resets(NOW + 75 * 60, NOW), "in 1 h 15");
    assert_eq!(resets(NOW + 4 * 86_400 + 23 * 3_600, NOW), "in 4 days");
    for (ahead, expected) in [
        (30, "in 1 min"),
        (59 * 60 + 59, "in 59 min"),
        (3_600, "in 1 h"),
        (3_600 + 5 * 60 + 59, "in 1 h 05"),
        (86_399, "in 23 h 59"),
        (86_400, "in 1 day"),
        (2 * 86_400 - 1, "in 1 day"),
    ] {
        assert_eq!(resets(NOW + ahead, NOW), expected, "{ahead}");
    }
    // The values seen: the 5 hours, the week and the 30 days.
    assert_eq!(resets(1_797_586_200, NOW), "in 3 h");
    assert_eq!(resets(1_797_915_600, NOW), "in 3 days");
    assert_eq!(resets(1_799_650_800, NOW), "in 24 days");
}

#[test]
fn the_answer_is_read_by_provider() {
    let quota = parse(&answer());
    assert_eq!(quota.len(), 2, "{quota:?}");
    assert_eq!(quota["openai-codex"], codex());
    assert!(parse(&json!({})).is_empty());
}

#[test]
fn only_the_current_providers_running_windows_show_the_shortest_first() {
    let quota = parse(&answer());
    assert_eq!(shown(&quota, Some("anthropic"), NOW), claude());
    assert_eq!(shown(&quota, Some("openai-codex"), NOW), codex());
    assert!(shown(&quota, Some("mistral"), NOW).is_empty());
    assert!(shown(&quota, None, NOW).is_empty());
    // The 5 hours' reset passed: its row is gone until the next response.
    assert_eq!(
        shown(&quota, Some("anthropic"), 1_797_586_200),
        vec![claude()[1].clone()]
    );
}

#[test]
fn plan_left_shows_one_row_per_window() {
    let theme = theme();
    let lines = rows(&claude(), NOW, &theme, 28);
    let texts: Vec<String> = lines.iter().map(text).collect();
    assert_eq!(texts.len(), 3, "{texts:#?}");
    assert!(texts[0].starts_with("Plan left"), "{texts:#?}");
    assert!(texts[0].ends_with("resets in 3 h"), "{texts:#?}");
    assert!(texts[1].starts_with("5 hours  \u{2500}"), "{texts:#?}");
    assert!(texts[1].ends_with(" 82%"), "{texts:#?}");
    assert!(texts[2].starts_with("week     \u{2500}"), "{texts:#?}");
    assert!(texts[2].ends_with(" 35%"), "{texts:#?}");
    for line in &lines {
        assert_eq!(line_width(line), 28, "{texts:#?}");
    }
    let codex_rows: Vec<String> = rows(&codex(), NOW, &theme, 28).iter().map(text).collect();
    assert!(
        codex_rows[0].ends_with("resets in 24 days"),
        "{codex_rows:#?}"
    );
    assert!(codex_rows[1].starts_with("30 days"), "{codex_rows:#?}");
    assert!(codex_rows[1].ends_with(" 98%"), "{codex_rows:#?}");
    assert!(rows(&[], NOW, &theme, 28).is_empty());
}

#[test]
fn a_limited_window_is_red_with_limit() {
    let theme = theme();
    let mut windows = claude();
    windows[0].limited = true;
    let lines = rows(&windows, NOW, &theme, 28);
    let limited = &lines[1];
    assert!(text(limited).ends_with("limit"), "{}", text(limited));
    assert_eq!(line_width(limited), 28);
    let red = theme.fg_style(ThemeColor::Error).fg;
    assert_eq!(limited[0].style.fg, red, "the name in red");
    assert_eq!(limited.last().unwrap().style.fg, red, "« limit » in red");
    assert!(text(&lines[2]).ends_with(" 35%"), "the week is not limited");
    assert_ne!(lines[2][0].style.fg, red);
}

#[test]
fn under_the_input_the_plan_is_the_shortest_window() {
    let theme = theme();
    assert_eq!(text(&plan(&claude(), &theme).unwrap()), "plan 82%");
    assert_eq!(text(&plan(&codex(), &theme).unwrap()), "plan 98%");
    assert!(plan(&[], &theme).is_none());
}

/// A view with the quota of both providers, resets ahead of the real clock.
fn view(provider: &str) -> AgentView {
    let mut view = AgentView::new(theme());
    view.chrome.cwd = "/w/api".to_string();
    view.chrome.model_id = Some("m".to_string());
    view.chrome.model_provider = Some(provider.to_string());
    view.chrome.cost_usd = Some(0.31);
    view.chrome.context = Some(ContextUsage {
        tokens: 1,
        context_window: 272_000,
    });
    let now = quota::now();
    let mut quota = Quota::new();
    quota.insert(
        "anthropic".to_string(),
        vec![
            window(300, 18.0, now + 3 * 3_600, false),
            window(10_080, 65.0, now + 4 * 86_400, false),
        ],
    );
    quota.insert(
        "openai-codex".to_string(),
        vec![window(43_200, 2.0, now + 24 * 86_400, false)],
    );
    lock(&view.ya_cli.live).quota = quota;
    // PR 4: an empty conversation is the home screen, without the panel.
    view.push_entry(crate::chat::ChatEntry::User {
        text: "Read the logs".to_string(),
    });
    view
}

fn panel_text(view: &mut AgentView, height: usize) -> String {
    frame(view, 125, height)
        .iter()
        .map(|line| {
            let row = text(line);
            let chars: Vec<char> = row.chars().collect();
            chars[chars.len().saturating_sub(panel::WIDTH)..]
                .iter()
                .collect::<String>()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Yusuf's control: Claude, then Codex: the panel shows Codex alone; a provider without a response
/// yet shows nothing.
#[test]
fn the_panel_shows_the_current_providers_plan_only() {
    let mut claude_view = view("anthropic");
    let side = panel_text(&mut claude_view, 40);
    assert!(side.contains("Plan left"), "{side}");
    assert!(side.contains("5 hours"), "{side}");
    assert!(side.contains("82%"), "{side}");
    assert!(side.contains("week"), "{side}");
    assert!(!side.contains("30 days"), "{side}");
    let mut codex_view = view("openai-codex");
    let side = panel_text(&mut codex_view, 40);
    assert!(side.contains("Plan left"), "{side}");
    assert!(side.contains("30 days"), "{side}");
    assert!(side.contains("98%"), "{side}");
    assert!(!side.contains("5 hours"), "{side}");
    assert!(!side.contains("week"), "{side}");
    let mut other = view("mistral");
    let side = panel_text(&mut other, 40);
    assert!(!side.contains("Plan left"), "{side}");
}

#[test]
fn plan_left_stays_when_the_height_runs_short() {
    let mut view = view("anthropic");
    let side = panel_text(&mut view, 24);
    assert!(side.contains("Plan left"), "{side}");
    assert!(side.contains("5 hours"), "{side}");
}

#[test]
fn the_line_under_the_input_shows_the_plan_without_the_panel() {
    let claude_view = view("anthropic");
    let chrome: &ChromeState = &claude_view.chrome;
    let line = text(&render_state(
        chrome,
        &claude_view.ya_cli,
        &claude_view.theme,
        100,
    ));
    assert!(line.contains("plan 82%"), "{line}");
    let codex_view = view("openai-codex");
    let line = text(&render_state(
        &codex_view.chrome,
        &codex_view.ya_cli,
        &codex_view.theme,
        100,
    ));
    assert!(line.contains("plan 98%"), "{line}");
    let mut beside = view("anthropic");
    let all = frame(&mut beside, 125, 40)
        .iter()
        .map(text)
        .collect::<Vec<_>>()
        .join("\n");
    assert!(
        !all.contains("plan 82%"),
        "beside the panel the line has no measure:\n{all}"
    );
}

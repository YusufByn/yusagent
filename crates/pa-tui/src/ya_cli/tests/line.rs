//! The line under the input (direction C): context of the last request, cache, cost; the
//! permission mode on the left. Definitions from the extension (answers 3 a and 3 c).

use super::text;
use crate::chrome::{ChromeState, ContextUsage};
use crate::theme::{ColorMode, Theme, ThemeColor};
use crate::width::line_width;
use crate::ya_cli::line::{render, Usage};
use serde_json::{json, Value};

fn reply(provider: &str, input: u64, cache_read: u64, cache_write: u64) -> Value {
    json!({
        "role": "assistant", "provider": provider, "model": "m",
        "usage": { "input": input, "output": 50, "cacheRead": cache_read, "cacheWrite": cache_write },
        "stopReason": "stop",
    })
}

fn chrome() -> ChromeState {
    ChromeState {
        cost_usd: Some(0.31),
        context: Some(ContextUsage {
            tokens: 1,
            context_window: 272_000,
        }),
        ..ChromeState::default()
    }
}

fn theme() -> Theme {
    Theme::builtin("yusagent-dark", ColorMode::TrueColor)
}

/// Context: input of the last request, cache included, over the window; cache: its share read from
/// the cache, rounded down.
#[test]
fn the_line_reads_context_cache_and_cost() {
    let mut usage = Usage::default();
    usage.record(&reply("anthropic", 400, 99_000, 600));
    let line = render(&chrome(), &usage, &theme(), 80);
    let row = text(&line);
    assert_eq!(line_width(&line), 80, "{row:?}");
    assert!(
        row.contains(
            "context \u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500} 37%"
        ),
        "{row:?}"
    );
    assert!(row.contains("cache 99%"), "{row:?}");
    assert!(row.ends_with("$0.31 "), "{row:?}");
    assert!(!row.contains("manage"), "{row:?}");
    // Three of the eight gauge cells are full (37 %), in a color of their own.
    let gauge: Vec<_> = line
        .iter()
        .filter(|span| span.content.starts_with('\u{2500}'))
        .collect();
    assert_eq!(gauge.len(), 2, "{gauge:?}");
    assert_eq!(gauge[0].content.chars().count(), 3);
    assert_ne!(gauge[0].style.fg, gauge[1].style.fg);
    assert_eq!(
        gauge[1].style.fg,
        theme().fg_style(ThemeColor::BorderMuted).fg
    );
}

/// The last reply wins; an empty reply (stopped before any token) changes nothing.
#[test]
fn the_last_request_wins() {
    let mut usage = Usage::default();
    usage.record(&reply("anthropic", 400, 99_000, 600));
    usage.record(&reply("anthropic", 50_000, 0, 0));
    let row = text(&render(&chrome(), &usage, &theme(), 80));
    assert!(row.contains(" 18%"), "{row:?}");
    assert!(row.contains("cache 0%"), "{row:?}");
    usage.record(&reply("anthropic", 0, 0, 0));
    let again = text(&render(&chrome(), &usage, &theme(), 80));
    assert_eq!(again, row);
}

/// A provider that never returns the cache shows no cache share rather than 0 %.
#[test]
fn no_cache_share_without_a_cache() {
    let mut usage = Usage::default();
    usage.record(&reply("mistral", 10_000, 0, 0));
    let row = text(&render(&chrome(), &usage, &theme(), 80));
    assert!(row.contains("context"), "{row:?}");
    assert!(!row.contains("cache"), "{row:?}");
}

/// After a compaction the context is unknown until the next request (answer 3 a).
#[test]
fn a_compaction_hides_the_context_until_the_next_request() {
    let mut usage = Usage::default();
    usage.record(&reply("anthropic", 400, 99_000, 600));
    usage.compacted();
    let row = text(&render(&chrome(), &usage, &theme(), 80));
    assert!(!row.contains("context"), "{row:?}");
    assert!(!row.contains("cache"), "{row:?}");
    assert!(row.ends_with("$0.31 "), "{row:?}");
    usage.record(&reply("anthropic", 1000, 9000, 0));
    let row = text(&render(&chrome(), &usage, &theme(), 80));
    assert!(row.contains("context"), "{row:?}");
}

/// An unknown window shows the token count alone.
#[test]
fn an_unknown_window_shows_the_count() {
    let mut usage = Usage::default();
    usage.record(&reply("anthropic", 400, 99_000, 600));
    let chrome = ChromeState {
        context: None,
        ..chrome()
    };
    let row = text(&render(&chrome, &usage, &theme(), 80));
    assert!(row.contains("context 100k"), "{row:?}");
    assert!(!row.contains('%') || row.contains("cache 99%"), "{row:?}");
}

/// Nothing known: no measure, no zero made up.
#[test]
fn nothing_known_shows_nothing() {
    let row = text(&render(
        &ChromeState::default(),
        &Usage::default(),
        &theme(),
        80,
    ));
    assert_eq!(row.trim(), "");
}

/// The permission mode stays on the left in auto; a tray override takes its place while set.
#[test]
fn the_left_side_keeps_auto_and_the_override() {
    let mut usage = Usage::default();
    usage.record(&reply("anthropic", 400, 99_000, 600));
    let auto = ChromeState {
        ya_auto_no_sandbox: true,
        ..chrome()
    };
    let line = render(&auto, &usage, &theme(), 80);
    let row = text(&line);
    assert!(row.starts_with(" auto \u{b7} no sandbox"), "{row:?}");
    let badge = line
        .iter()
        .find(|span| span.content.contains("auto"))
        .unwrap();
    assert_eq!(badge.style.fg, theme().fg_style(ThemeColor::Warning).fg);
    let overridden = ChromeState {
        tray_override: Some("Press ctrl+c again to exit".to_string()),
        ..auto
    };
    let row = text(&render(&overridden, &usage, &theme(), 80));
    assert!(row.starts_with(" Press ctrl+c again to exit"), "{row:?}");
}

/// In ASCII the auto badge drops its middle dot, under the input as beside the panel.
#[test]
fn the_auto_badge_in_ascii() {
    crate::ya_cli::glyphs::set_for_test(Some(crate::ya_cli::glyphs::Mode {
        ascii: true,
        ..crate::ya_cli::glyphs::Mode::default()
    }));
    let auto = ChromeState {
        ya_auto_no_sandbox: true,
        ..chrome()
    };
    let row = text(&render(&auto, &Usage::default(), &theme(), 80));
    assert!(row.starts_with(" auto - no sandbox"), "{row:?}");
    assert!(row.is_ascii(), "{row:?}");
}

/// Narrow: the cache goes first, then the gauge; the auto mode stays whole.
#[test]
fn measures_give_way_on_a_narrow_terminal() {
    let mut usage = Usage::default();
    usage.record(&reply("anthropic", 400, 99_000, 600));
    let auto = ChromeState {
        ya_auto_no_sandbox: true,
        ..chrome()
    };
    let line = render(&auto, &usage, &theme(), 40);
    let row = text(&line);
    assert!(line_width(&line) <= 40, "{row:?}");
    assert!(row.starts_with(" auto \u{b7} no sandbox"), "{row:?}");
    assert!(row.contains("context 37%"), "{row:?}");
    assert!(row.contains("$0.31"), "{row:?}");
    assert!(!row.contains("cache"), "{row:?}");
    let row = text(&render(&auto, &usage, &theme(), 20));
    assert!(row.starts_with(" auto \u{b7} no sandbox"), "{row:?}");
}

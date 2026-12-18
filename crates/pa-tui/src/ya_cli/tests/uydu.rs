//! Uydu (PR 4): the moon on the spinner's clock (200 ms an image), stopped at rest and while a
//! permission waits; the thinking face; `yaAnimation`; the one-line faces and their ASCII; the
//! locale and `NO_COLOR`; the panel and the line under the input in ASCII.

use std::time::Instant;

use serde_json::json;

use super::text;
use crate::chat::{ChatEntry, WorkingState};
use crate::theme::{ColorMode, Theme, ThemeColor};
use crate::view::AgentView;
use crate::ya_cli::glyphs::{self, locale_wants_ascii, Mode};
use crate::ya_cli::panel::{self, frame};
use crate::ya_cli::uydu::{self, face_line, moon, status, Face, Size};
use crate::ya_permission_panel::{PermissionPanel, PermissionRequest};

fn theme() -> Theme {
    Theme::builtin("yusagent-dark", ColorMode::TrueColor)
}

fn working(activity: &'static str) -> WorkingState {
    WorkingState {
        activity,
        message: None,
        download: false,
        tokens: 0,
        elapsed_secs: 3,
    }
}

fn view() -> AgentView {
    let mut view = AgentView::new(theme());
    view.chrome.cwd = "/w/api".to_string();
    view.chrome.model_id = Some("faux-1".to_string());
    view.chrome.cost_usd = Some(0.31);
    view.push_entry(ChatEntry::User {
        text: "Read the logs".to_string(),
    });
    view
}

fn ascii() -> Mode {
    Mode {
        ascii: true,
        ..Mode::default()
    }
}

#[test]
fn the_moon_turns_every_200_ms_on_the_spinner_clock() {
    // `pulse_frame` counts the spinner's 80 ms phases.
    assert_eq!(moon(0), 0);
    assert_eq!(moon(2), 0); // 160 ms
    assert_eq!(moon(3), 1); // 240 ms
    assert_eq!(moon(5), 2); // 400 ms
    assert_eq!(moon(33), 13); // 2.64 s
    assert_eq!(moon(35), 0); // 2.8 s: the turn is over
}

#[test]
fn the_moon_turns_while_working_and_thinking_only() {
    let mut view = view();
    view.pulse_frame = 10; // 800 ms
    assert_eq!(status(&view).moon, 0, "at rest");
    view.working = Some(working("Working"));
    let now = status(&view);
    assert_eq!(now.moon, 4);
    assert_eq!(now.face, Face::Working);
    assert_eq!(now.word, Some(("Working", ThemeColor::Accent)));
    view.working = Some(working("Thinking"));
    let now = status(&view);
    assert_eq!(now.moon, 4);
    assert_eq!(now.face, Face::Thinking);
    assert_eq!(now.word, Some(("Thinking", ThemeColor::Accent)));
    // A permission waits: the moon stops on its first image.
    let request = PermissionRequest::from_event(&json!({
        "type": "ya_permission_request",
        "requestId": "r1",
        "toolCallId": "call-r1",
        "toolName": "python_repl",
        "args": { "code": "print(1)" },
    }))
    .expect("a request");
    view.ya_permission = Some(PermissionPanel::new(
        "s1".to_string(),
        request,
        Instant::now(),
    ));
    let now = status(&view);
    assert_eq!(now.moon, 0);
    assert_eq!(now.word, Some(("Waiting", ThemeColor::Warning)));
}

#[test]
fn done_keeps_the_winking_face() {
    let mut view = view();
    view.ya_cli.record(&json!({
        "role": "assistant", "provider": "p", "model": "m",
        "usage": { "input": 10, "output": 1, "cacheRead": 0, "cacheWrite": 0 },
        "stopReason": "stop",
    }));
    view.pulse_frame = 10;
    let now = status(&view);
    assert_eq!(now.face, Face::Done);
    assert_eq!(now.moon, 0);
    assert_eq!(now.word, Some(("Done", ThemeColor::Success)));
}

#[test]
fn without_animation_the_moon_stays() {
    glyphs::set_for_test(Some(Mode {
        animation: false,
        ..Mode::default()
    }));
    let mut view = view();
    view.pulse_frame = 10;
    view.working = Some(working("Working"));
    assert_eq!(status(&view).moon, 0);
}

#[test]
fn the_images_differ_and_keep_their_size() {
    let theme = theme();
    for size in [Size::Panel, Size::Welcome] {
        let first = uydu::render(Face::Working, 0, size, &theme, None);
        assert_eq!(first.len(), size.rows());
        assert!(first.iter().all(|row| row.len() == size.width()));
        let moved = (1..uydu::MOON_FRAMES)
            .filter(|image| uydu::render(Face::Working, *image, size, &theme, None) != first)
            .count();
        assert!(moved >= 10, "{moved} images move the moon");
        for face in [Face::Thinking, Face::Done, Face::Failed, Face::Stopped] {
            assert_ne!(uydu::render(face, 0, size, &theme, None), first, "{face:?}");
        }
    }
    assert_eq!((Size::Panel.width(), Size::Panel.rows()), (24, 10));
    assert_eq!((Size::Welcome.width(), Size::Welcome.rows()), (34, 15));
}

#[test]
fn the_one_line_faces() {
    let ascii: Vec<&str> = [
        Face::Working,
        Face::Thinking,
        Face::Done,
        Face::Failed,
        Face::Stopped,
    ]
    .into_iter()
    .map(|face| face_line(face, true))
    .collect();
    assert_eq!(ascii, ["(o_o)", "(^_^)", "(o_-)", "(x_x)", "(-_-)"]);
    assert_eq!(
        face_line(Face::Working, false),
        "(\u{2022}\u{203f}\u{2022})\u{b0}"
    );
}

#[test]
fn a_locale_without_utf8_draws_in_ascii() {
    assert!(!locale_wants_ascii(None, None, None));
    assert!(!locale_wants_ascii(None, None, Some("en_US.UTF-8")));
    assert!(!locale_wants_ascii(None, None, Some("fr_FR.utf8")));
    assert!(locale_wants_ascii(None, None, Some("C")));
    assert!(locale_wants_ascii(Some("POSIX"), None, Some("en_US.UTF-8")));
    // The first variable set and not empty decides.
    assert!(locale_wants_ascii(None, Some("C"), Some("en_US.UTF-8")));
    assert!(!locale_wants_ascii(Some(""), Some("C.UTF-8"), Some("C")));
}

#[test]
fn ascii_or_no_color_puts_uydu_on_one_line() {
    assert!(glyphs::pixels());
    glyphs::set_for_test(Some(Mode {
        no_color: true,
        ..Mode::default()
    }));
    assert!(!glyphs::pixels());
    assert!(!glyphs::ascii());
    glyphs::set_for_test(Some(ascii()));
    assert!(!glyphs::pixels());
}

#[test]
fn the_panel_in_ascii() {
    glyphs::set_for_test(Some(ascii()));
    let mut view = view();
    view.ya_cli.record(&json!({
        "role": "assistant", "provider": "anthropic", "model": "m",
        "usage": { "input": 400, "output": 50, "cacheRead": 99_000, "cacheWrite": 0 },
        "stopReason": "stop",
    }));
    view.chrome.context = Some(crate::chrome::ContextUsage {
        tokens: 1,
        context_window: 272_000,
    });
    view.ya_cli.set_session(&json!({
        "usage": { "inputTokens": 120_000, "outputTokens": 4_000 },
    }));
    let rows: Vec<String> = frame(&mut view, 125, 40).iter().map(text).collect();
    let side: Vec<String> = rows
        .iter()
        .map(|row| {
            let chars: Vec<char> = row.chars().collect();
            chars[chars.len().saturating_sub(panel::WIDTH)..]
                .iter()
                .collect()
        })
        .collect();
    let side = side.join("\n");
    assert!(side.is_ascii(), "{side}");
    assert!(side.contains("(o_-)"), "{side}");
    assert!(side.contains("^ 120k"), "{side}");
    assert!(side.contains("v 4.0k"), "{side}");
}

#[test]
fn without_the_panel_uydu_and_its_word_lead_the_line() {
    let mut view = view();
    view.ya_cli.panel.shown = false;
    view.chrome.ya_auto_no_sandbox = true;
    view.working = Some(working("Thinking"));
    let rows: Vec<String> = frame(&mut view, 100, 30).iter().map(text).collect();
    let all = rows.join("\n");
    let under = rows
        .iter()
        .rev()
        .find(|row| !row.trim().is_empty())
        .unwrap();
    assert!(
        under.starts_with(" (\u{2d9}\u{203f}\u{2d9})\u{b0} Thinking  auto"),
        "{all}"
    );
    // Narrow: the measures go, then Uydu; the mode stays.
    let rows: Vec<String> = frame(&mut view, 24, 30).iter().map(text).collect();
    let under = rows
        .iter()
        .rev()
        .find(|row| !row.trim().is_empty())
        .unwrap();
    assert!(under.trim_start().starts_with("auto"), "{under}");
    assert!(!under.contains("Thinking"), "{under}");
}

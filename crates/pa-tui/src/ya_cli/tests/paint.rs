//! Text on painted backgrounds (control of PR 1, point 1): the input's typed text, its cursor and
//! its selection carry `userMessageText`; the themes without it are unchanged.

use crate::theme::{ColorMode, Theme, ThemeColor};
use crate::view::AgentView;
use crate::{Line, Span};
use ratatui::style::{Color, Modifier};

const SHIFT_LEFT: &str = "\u{1b}[1;2D";

fn input_spans(theme: &str, select: usize) -> (Theme, Vec<Span>) {
    let theme = Theme::builtin(theme, ColorMode::TrueColor);
    let mut view = AgentView::new(theme.clone());
    view.editor.set_text("hello world");
    for _ in 0..select {
        view.editor.handle_input(SHIFT_LEFT);
    }
    assert_eq!(view.editor.has_selection(), select > 0);
    let frame: Vec<Line> = view.render_frame(80, 24);
    let row = frame
        .into_iter()
        .find(|row| {
            row.iter()
                .map(|span| span.content.as_str())
                .collect::<String>()
                .contains("hello")
        })
        .expect("the input row");
    (theme, row)
}

fn text_color(theme: &Theme) -> Option<Color> {
    theme.fg_style(ThemeColor::UserMessageText).fg
}

#[test]
fn the_typed_text_cursor_and_selection_use_the_message_text_color() {
    for name in ["yusagent-dark", "yusagent-light"] {
        let (theme, row) = input_spans(name, 0);
        let expected = text_color(&theme);
        assert!(matches!(expected, Some(Color::Rgb(..))), "{name}");
        let typed = row
            .iter()
            .find(|span| span.content.contains("hello"))
            .unwrap();
        assert_eq!(typed.style.fg, expected, "{name}: {typed:?}");
        // The cursor cell at the end of the line.
        let cursor = row
            .iter()
            .find(|span| span.style.add_modifier.contains(Modifier::REVERSED))
            .unwrap();
        assert_eq!(cursor.style.fg, expected, "{name}: {cursor:?}");
        // The selected text.
        let (_, row) = input_spans(name, 5);
        let selected: Vec<_> = row
            .iter()
            .filter(|span| span.style.add_modifier.contains(Modifier::REVERSED))
            .collect();
        let text: String = selected.iter().map(|span| span.content.as_str()).collect();
        assert_eq!(text, "world", "{name}: {row:?}");
        for span in selected {
            assert_eq!(span.style.fg, expected, "{name}: {span:?}");
        }
    }
}

/// prime, dark and light keep the terminal's color on the input.
#[test]
fn the_other_themes_are_unchanged() {
    for name in ["prime", "dark", "light"] {
        let (theme, row) = input_spans(name, 0);
        assert!(
            matches!(text_color(&theme), None | Some(Color::Reset)),
            "{name}"
        );
        let typed = row
            .iter()
            .find(|span| span.content.contains("hello"))
            .unwrap();
        assert!(
            matches!(typed.style.fg, None | Some(Color::Reset)),
            "{name}: {typed:?}"
        );
    }
}

/// The pass colors only the spans on a painted background without a color of their own.
#[test]
fn only_bare_text_on_a_painted_background_is_colored() {
    use crate::ya_cli::paint::{color, ink, inked};
    use ratatui::style::Style;
    let theme = Theme::builtin("yusagent-light", ColorMode::TrueColor);
    let expected = color(&theme);
    assert_eq!(expected, text_color(&theme));
    let surface = Color::Rgb(0xEE, 0xF0, 0xF4);
    let row: Line = vec![
        Span::styled("bare", Style::default().bg(surface)),
        Span::styled("reset", Style::default().fg(Color::Reset).bg(surface)),
        Span::styled("dim", Style::default().fg(Color::Blue).bg(surface)),
        Span::raw("terminal"),
        Span::styled("reset bg", Style::default().bg(Color::Reset)),
    ];
    let mut rows = vec![row.clone()];
    ink(&mut rows, &theme);
    let fg: Vec<_> = rows[0].iter().map(|span| span.style.fg).collect();
    assert_eq!(fg, vec![expected, expected, Some(Color::Blue), None, None]);
    assert_eq!(inked(std::slice::from_ref(&row), expected)[0], rows[0]);
    // A theme without the color leaves the rows as they were.
    let prime = Theme::builtin("prime", ColorMode::TrueColor);
    let mut rows = vec![row.clone()];
    ink(&mut rows, &prime);
    assert_eq!(rows[0], row);
    assert!(matches!(
        inked(std::slice::from_ref(&row), color(&prime)),
        std::borrow::Cow::Borrowed(_)
    ));
}

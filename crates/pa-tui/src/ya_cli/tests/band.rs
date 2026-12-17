//! The user's message: one band of background, `› ` in the work color, no empty rows around it.

use super::text;
use crate::markdown::MarkdownStyle;
use crate::osc133::{ZONE_END_PREFIX, ZONE_START};
use crate::theme::{ColorMode, Theme, ThemeBg, ThemeColor};
use crate::width::line_width;
use crate::ya_cli::band::{render, row_count};

fn theme() -> Theme {
    Theme::builtin("yusagent-dark", ColorMode::TrueColor)
}

#[test]
fn a_short_message_is_one_row() {
    let theme = theme();
    let md = MarkdownStyle::from_theme(&theme);
    let rows = render("Ajoute une marge de 30 s", &theme, &md, 60);
    assert_eq!(rows.len(), 1, "{rows:?}");
    let row = &rows[0];
    // The input's columns: `›` in column 1, the text in column 4.
    assert_eq!(
        text(row),
        format!(" \u{203a}  Ajoute une marge de 30 s{}", " ".repeat(60 - 28))
    );
    assert_eq!(line_width(row), 60);
    let bg = theme.bg_color(ThemeBg::UserMessageBg);
    for span in row
        .iter()
        .filter(|span| !span.content.starts_with('\u{1b}'))
    {
        assert_eq!(span.style.bg, bg, "{span:?}");
    }
    let marker = row
        .iter()
        .find(|span| span.content.contains('\u{203a}'))
        .unwrap();
    assert_eq!(marker.style.fg, theme.fg_style(ThemeColor::Accent).fg);
    // The zone markers of the message survive.
    assert!(row.iter().any(|span| span.content == ZONE_START));
    assert!(row.iter().any(|span| span.content == ZONE_END_PREFIX));
}

#[test]
fn a_long_message_wraps_under_its_text() {
    let theme = theme();
    let md = MarkdownStyle::from_theme(&theme);
    let message =
        "Un test de refresh échoue maintenant. Trouve pourquoi et corrige, puis relance la suite.";
    let rows = render(message, &theme, &md, 40);
    assert!(rows.len() >= 2, "{rows:?}");
    assert!(text(&rows[0]).starts_with(" \u{203a}  Un test"));
    // Every row's text starts in column 4, like the input's, and stops two columns short of the
    // edge.
    for row in &rows[1..] {
        let row = text(row);
        assert!(row.starts_with("    "), "{row:?}");
        assert!(!row[4..].starts_with(' '), "{row:?}");
    }
    for row in &rows {
        assert!(
            crate::width::str_width(text(row).trim_end()) <= 38,
            "{rows:?}"
        );
    }
    assert!(rows.iter().all(|row| line_width(row) == 40));
    assert_eq!(
        row_count(message, &theme, &md.code_block_indent, 40),
        rows.len()
    );
    assert!(rows[0].iter().any(|span| span.content == ZONE_START));
    assert!(rows
        .last()
        .unwrap()
        .iter()
        .any(|span| span.content == ZONE_END_PREFIX));
}

/// The count the scroll geometry uses matches the rows drawn.
#[test]
fn the_row_count_matches_the_rows() {
    let theme = theme();
    let md = MarkdownStyle::from_theme(&theme);
    for message in [
        "",
        "hi",
        "line one\nline two\n\nline four",
        "a very long message that keeps going and going well past the width of a narrow terminal",
        "```\ncode block\n```",
    ] {
        for width in [20, 40, 80] {
            assert_eq!(
                row_count(message, &theme, &md.code_block_indent, width),
                render(message, &theme, &md, width).len(),
                "{message:?} at {width}"
            );
        }
    }
}

//! The user's message (the mock-ups): one band on the input's background, `› ` in the work color,
//! without the empty rows the upstream block (`chat::render_user_block_with_style`) puts above and
//! below. The rest is the upstream block's: markdown wrapping, prompt highlight tokens, link style,
//! the `OSC 133` zone markers.

use crate::chat::pad_to;
use crate::markdown::MarkdownStyle;
use crate::theme::{Theme, ThemeBg, ThemeColor};
use crate::{Line, Span};
use ratatui::style::Modifier;

const MARKER: &str = "\u{203a} ";
const INDENT: &str = "  ";

fn mask(text: &str) -> crate::prompt_highlight::PromptTokenMask {
    let (command_end, include_bare_separator) =
        crate::prompt_highlight::user_message_command_span(text);
    crate::prompt_highlight::PromptTokenMask::new(text, command_end, include_bare_separator)
}

#[must_use]
pub(crate) fn render(text: &str, theme: &Theme, md: &MarkdownStyle, width: usize) -> Vec<Line> {
    let bg = theme.bg_style(ThemeBg::UserMessageBg);
    let body = theme.fg_style(ThemeColor::UserMessageText);
    let marker = bg.patch(theme.fg_style(ThemeColor::Accent));
    let mask = mask(text);
    let rendered = crate::markdown::render_markdown(&mask.text, content_width(width), md);
    let mut rows: Vec<Line> = Vec::new();
    let lead = |index: usize| {
        if index == 0 {
            Span::styled(MARKER, marker)
        } else {
            Span::styled(INDENT, bg)
        }
    };
    if rendered.is_empty() {
        rows.push(pad_to(vec![lead(0)], width, bg));
    }
    for (index, line) in rendered.into_iter().enumerate() {
        let restyled: Line = line
            .into_iter()
            .map(|span| {
                let mut style = bg.patch(body);
                if span.style.add_modifier.contains(Modifier::UNDERLINED) {
                    style = style.add_modifier(Modifier::UNDERLINED);
                }
                if span.style.fg == md.link_url.fg {
                    style = style.patch(md.link_url);
                }
                Span::styled(span.content, style)
            })
            .collect();
        let mut row: Line = vec![lead(index)];
        row.extend(mask.restore_line(theme, &restyled));
        rows.push(pad_to(row, width, bg));
    }
    if let Some(last) = rows.last_mut() {
        crate::osc133::mark_end(last);
    }
    if let Some(first) = rows.first_mut() {
        crate::osc133::mark_start(first);
    }
    rows
}

/// The rows [`render`] draws, for the scroll geometry: the upstream block's, without its two
/// empty rows.
#[must_use]
pub(crate) fn row_count(text: &str, theme: &Theme, code_block_indent: &str, width: usize) -> usize {
    crate::chat::user_block_row_count(text, theme, code_block_indent, width).saturating_sub(2)
}

/// The upstream block's text width: two columns of lead, two of right margin.
fn content_width(width: usize) -> usize {
    width.saturating_sub(4).max(1)
}

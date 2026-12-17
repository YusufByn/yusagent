//! The user's message (the mock-ups): one band on the input's background, `›` in the work color,
//! without the empty rows the upstream block (`chat::render_user_block_with_style`) puts above and
//! below. The `›` and the text sit in the input's columns (`view::editor_surface`): `›` in column
//! 1, the text in column 4 on every row, two columns of right margin. The rest is the upstream
//! block's: markdown wrapping, prompt highlight tokens, link style, the `OSC 133` zone markers.

use crate::chat::pad_to;
use crate::markdown::MarkdownStyle;
use crate::theme::{Theme, ThemeBg, ThemeColor};
use crate::{Line, Span};
use ratatui::style::Modifier;

const MARKER: &str = "\u{203a}";
/// The columns before the text: one before `›`, two after it.
const LEAD: usize = 4;
/// The columns after the text, like the input's.
const MARGIN: usize = 2;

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
    let lead = |index: usize| -> Line {
        if index == 0 {
            vec![
                Span::styled(" ", bg),
                Span::styled(MARKER, marker),
                Span::styled("  ", bg),
            ]
        } else {
            vec![Span::styled(" ".repeat(LEAD), bg)]
        }
    };
    if rendered.is_empty() {
        rows.push(pad_to(lead(0), width, bg));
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
        let mut row: Line = lead(index);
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
/// empty rows. The upstream count wraps at `width - 4`; given `width - 2`, it wraps at this
/// band's [`content_width`].
#[must_use]
pub(crate) fn row_count(text: &str, theme: &Theme, code_block_indent: &str, width: usize) -> usize {
    let upstream_width = width.saturating_sub(LEAD + MARGIN - 4);
    crate::chat::user_block_row_count(text, theme, code_block_indent, upstream_width)
        .saturating_sub(2)
}

/// The text width: the lead, then the right margin.
fn content_width(width: usize) -> usize {
    width.saturating_sub(LEAD + MARGIN).max(1)
}

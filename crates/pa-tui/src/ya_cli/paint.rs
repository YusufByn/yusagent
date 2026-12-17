//! Text on painted backgrounds (answer 4: the README colors on every painted background). The
//! yusAgent themes leave `text`, `mdBody` and `mdHeading` empty, so plain text keeps the
//! terminal's color on the terminal's background. On a background the theme paints (the input,
//! the user's message, a selected row, a panel, a diff), that color can be unreadable: black on
//! `#232427` in a light terminal that did not answer `OSC 11`. One pass over the finished frame
//! gives every such span the `userMessageText` color. A theme whose `userMessageText` is empty
//! (prime, dark, light) is left as it was.

use crate::theme::{Theme, ThemeColor};
use crate::Line;
use ratatui::style::Color;
use std::borrow::Cow;

/// The color of text on a painted background: `userMessageText`, when the theme sets one.
#[must_use]
pub(crate) fn color(theme: &Theme) -> Option<Color> {
    theme
        .fg_style(ThemeColor::UserMessageText)
        .fg
        .filter(|color| *color != Color::Reset)
}

/// Color the spans that sit on a painted background without a color of their own.
pub(crate) fn ink(rows: &mut [Line], theme: &Theme) {
    ink_with(rows, color(theme));
}

/// [`ink`] with the color already read: nothing to do without one.
pub(crate) fn ink_with(rows: &mut [Line], color: Option<Color>) {
    let Some(color) = color else {
        return;
    };
    for span in rows.iter_mut().flatten() {
        let painted = matches!(span.style.bg, Some(bg) if bg != Color::Reset);
        let bare = matches!(span.style.fg, None | Some(Color::Reset));
        if painted && bare {
            span.style.fg = Some(color);
        }
    }
}

/// [`ink_with`] on borrowed rows: a copy only when there is a color to apply.
#[must_use]
pub(crate) fn inked(rows: &[Line], color: Option<Color>) -> Cow<'_, [Line]> {
    if color.is_none() {
        return Cow::Borrowed(rows);
    }
    let mut owned = rows.to_vec();
    ink_with(&mut owned, color);
    Cow::Owned(owned)
}

//! yusAgent (YA-10, ticket 56, PR 2): Uydu in the side panel, fixed (the moon's first image, answer
//! 11; it moves in PR 4). Two pixels per cell: `▀` takes the top pixel as its color and the bottom
//! one as its background, `▄` a bottom pixel alone. A transparent pixel shows the panel's
//! background. 256 colors: the nearest index (`rgb_to_256`).

use super::uydu_pixels::{DONE, FAILED, PALETTE, STOPPED, WORKING};
use crate::theme::{rgb_to_256, ColorMode, Theme};
use crate::{Line, Span};
use ratatui::style::{Color, Style};

/// Columns of the drawing.
pub(crate) const WIDTH: usize = 24;

/// The face Uydu shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Face {
    Working,
    Done,
    Failed,
    Stopped,
}

/// Ten rows of [`WIDTH`] cells.
#[must_use]
pub(crate) fn render(face: Face, theme: &Theme, bg: Option<Color>) -> Vec<Line> {
    let grid = match face {
        Face::Working => &WORKING,
        Face::Done => &DONE,
        Face::Failed => &FAILED,
        Face::Stopped => &STOPPED,
    };
    let color = |pixel: u8| -> Option<Color> {
        let (r, g, b) = *PALETTE.get(usize::from(pixel.checked_sub(b'a')?))?;
        Some(match theme.mode {
            ColorMode::TrueColor => Color::Rgb(r, g, b),
            ColorMode::Color256 => Color::Indexed(rgb_to_256((r, g, b))),
        })
    };
    grid.chunks(2)
        .map(|pair| {
            let top = pair[0].as_bytes();
            let bottom = pair.get(1).map_or(&[][..], |row| row.as_bytes());
            (0..WIDTH)
                .map(|x| {
                    cell(
                        top.get(x).copied().and_then(color),
                        bottom.get(x).copied().and_then(color),
                        bg,
                    )
                })
                .collect()
        })
        .collect()
}

fn cell(top: Option<Color>, bottom: Option<Color>, bg: Option<Color>) -> Span {
    let base = bg.map_or_else(Style::default, |bg| Style::default().bg(bg));
    match (top, bottom) {
        (None, None) => Span::styled(" ", base),
        (Some(top), None) => Span::styled("\u{2580}", base.fg(top)),
        (None, Some(bottom)) => Span::styled("\u{2584}", base.fg(bottom)),
        (Some(top), Some(bottom)) => Span::styled("\u{2580}", base.fg(top).bg(bottom)),
    }
}

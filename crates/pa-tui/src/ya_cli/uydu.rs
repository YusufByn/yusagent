//! yusAgent (YA-10, ticket 56): Uydu. PR 2: in the side panel, fixed. PR 4: the moon turns during
//! work and thinking (200 ms an image, on the spinner's clock: no wake of its own), stops at rest
//! and while a permission waits (image 0, answer 11); « Done » keeps the winking face, without a
//! timer; the home screen's 34 x 30 drawing; the one-line version and its ASCII fallback
//! (`glyphs`).
//!
//! Two pixels per cell: `▀` takes the top pixel as its color and the bottom one as its background,
//! `▄` a bottom pixel alone. A transparent pixel shows the background under it. 256 colors: the
//! nearest index (`rgb_to_256`).

use super::state::Outcome;
use super::uydu_pixels::{Art, PALETTE, PANEL, WELCOME};
use crate::theme::{rgb_to_256, ColorMode, Theme, ThemeColor};
use crate::view::AgentView;
use crate::{Line, Span};
use ratatui::style::{Color, Style};

/// The spinner's phase (`interactive/run.rs`, `SPINNER_INTERVAL_MS`): `view.pulse_frame` counts
/// them during a turn.
const PULSE_MS: usize = 80;
/// One image of the moon.
const MOON_MS: usize = 200;
/// The moon's images.
pub(crate) const MOON_FRAMES: usize = 14;

/// The face Uydu shows.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) enum Face {
    #[default]
    Working,
    Thinking,
    Done,
    Failed,
    Stopped,
}

/// The drawing's size.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Size {
    /// 24 x 20, in the side panel.
    Panel,
    /// 34 x 30, on the home screen.
    Welcome,
}

impl Size {
    fn art(self) -> &'static Art {
        match self {
            Self::Panel => &PANEL,
            Self::Welcome => &WELCOME,
        }
    }

    /// Columns of the drawing.
    #[must_use]
    pub(crate) fn width(self) -> usize {
        self.art().width
    }

    /// Terminal rows of the drawing (two pixels a row).
    #[must_use]
    pub(crate) fn rows(self) -> usize {
        self.art().states[0].len().div_ceil(2)
    }
}

/// What Uydu shows in this frame: computed from the view before each frame (`panel::frame`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Status {
    pub(crate) face: Face,
    /// The word under Uydu and its color; none before the first turn.
    pub(crate) word: Option<(&'static str, ThemeColor)>,
    /// The moon's image.
    pub(crate) moon: usize,
}

/// The moon's image after `pulse` spinner phases.
#[must_use]
pub(crate) fn moon(pulse: usize) -> usize {
    // Red (PR 4): neutered until the code commit.
    let _ = (pulse, PULSE_MS, MOON_MS);
    0
}

/// Uydu's state in `view`.
#[must_use]
pub(crate) fn status(view: &AgentView) -> Status {
    if let Some(working) = &view.working {
        if view.ya_permission.is_some() {
            return Status {
                face: Face::Working,
                word: Some(("Waiting", ThemeColor::Warning)),
                moon: 0,
            };
        }
        let thinking = working.activity == "Thinking" && false;
        let moon = if super::glyphs::mode().animation {
            moon(view.pulse_frame)
        } else {
            0
        };
        return Status {
            face: if thinking {
                Face::Thinking
            } else {
                Face::Working
            },
            word: Some((
                if thinking { "Thinking" } else { "Working" },
                ThemeColor::Accent,
            )),
            moon,
        };
    }
    let (face, word) = match view.ya_cli.outcome {
        Outcome::None => (Face::Working, None),
        Outcome::Done => (Face::Done, Some(("Done", ThemeColor::Success))),
        Outcome::Failed => (Face::Failed, Some(("Failed", ThemeColor::Error))),
        Outcome::Stopped => (Face::Stopped, Some(("Stopped", ThemeColor::Muted))),
    };
    Status {
        face,
        word,
        moon: 0,
    }
}

/// The one-line face: `(•‿•)°`, or its ASCII fallback.
#[must_use]
pub(crate) fn face_line(face: Face, ascii: bool) -> &'static str {
    let _ = ascii;
    match (face, false) {
        (Face::Working, false) => "(\u{2022}\u{203f}\u{2022})\u{b0}",
        (Face::Thinking, false) => "(\u{2d9}\u{203f}\u{2d9})\u{b0}",
        (Face::Done, false) => "(\u{2022}\u{203f}-)\u{b0}",
        (Face::Failed, false) => "(\u{d7}_\u{d7})\u{b0}",
        (Face::Stopped, false) => "(-\u{203f}-)\u{b0}",
        (Face::Working, true) => "(o_o)",
        (Face::Thinking, true) => "(^_^)",
        (Face::Done, true) => "(o_-)",
        (Face::Failed, true) => "(x_x)",
        (Face::Stopped, true) => "(-_-)",
    }
}

/// The drawing: `face` with the moon's image `moon` over it, one row per two pixels.
#[must_use]
pub(crate) fn render(
    face: Face,
    moon: usize,
    size: Size,
    theme: &Theme,
    bg: Option<Color>,
) -> Vec<Line> {
    let art = size.art();
    let state = art.states[face as usize];
    let moon = art.moon[moon % MOON_FRAMES];
    let color = |pixel: u8| -> Option<Color> {
        let (r, g, b) = *PALETTE.get(usize::from(pixel.checked_sub(b'a')?))?;
        Some(match theme.mode {
            ColorMode::TrueColor => Color::Rgb(r, g, b),
            ColorMode::Color256 => Color::Indexed(rgb_to_256((r, g, b))),
        })
    };
    let pixel = |y: usize, x: usize| -> Option<Color> {
        let at = |rows: &[&str]| rows.get(y).and_then(|row| row.as_bytes().get(x)).copied();
        at(moon)
            .and_then(color)
            .or_else(|| at(state).and_then(color))
    };
    (0..state.len())
        .step_by(2)
        .map(|y| {
            (0..art.width)
                .map(|x| cell(pixel(y, x), pixel(y + 1, x), bg))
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

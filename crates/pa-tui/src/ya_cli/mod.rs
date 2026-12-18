//! yusAgent (YA-10, ticket 56, PR 1): the new look of the CLI. Themes `yusagent-dark` and
//! `yusagent-light` chosen from the terminal's background, the top bar, the line under the input
//! (direction C), the one-row user message, the quiet activity dock. Display only: the keys, the
//! actions and what the daemon serves are unchanged. Listed in `docs/fork-changes.md`.
//!
//! PR 2: the side panel (`panel`, `state`, `uydu`), `/panel`.
//! PR 3: the plan quota (`quota`).
//! PR 5: the steps of a turn and their diffs (`steps`, `step_rows`, `turn`).

pub(crate) mod band;
pub(crate) mod dock;
pub(crate) mod glyphs;
pub(crate) mod line;
pub(crate) mod osc;
pub(crate) mod paint;
pub(crate) mod panel;
pub(crate) mod program;
pub(crate) mod quota;
pub(crate) mod state;
pub(crate) mod step_rows;
pub(crate) mod steps;
pub(crate) mod theme;
pub(crate) mod top_bar;
pub(crate) mod turn;
pub(crate) mod uydu;
mod uydu_pixels;
pub(crate) mod welcome;

pub(crate) use state::State;

/// The gate the upstream renderers check before handing over to this module.
pub(crate) const ENABLED: bool = true;

/// The input's `›`, in the work color on the input's background.
#[must_use]
pub(crate) fn prompt_style(
    theme: &crate::theme::Theme,
    bg: ratatui::style::Style,
) -> ratatui::style::Style {
    bg.patch(theme.fg_style(crate::theme::ThemeColor::Accent))
}

#[cfg(test)]
mod tests;

//! yusAgent (YA-10, ticket 56, PR 1 to 4): the tests of the new look, one file per part.

mod band;
mod dock;
mod line;
mod osc;
mod paint;
mod panel;
mod program;
mod quota;
mod steps;
mod theme;
mod top_bar;
mod turn;
mod uydu;
mod view;
mod welcome;

use crate::Line;

/// A row's visible text: the zone markers (`OSC 133`) are escape spans, not text.
pub(super) fn text(line: &Line) -> String {
    line.iter()
        .filter(|span| !span.content.starts_with('\u{1b}'))
        .map(|span| span.content.as_str())
        .collect()
}

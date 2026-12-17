//! The quiet activity dock (stub).

use crate::chrome::{ActivityDock, ActivityDockSegment};
use crate::theme::Theme;
use crate::Line;

pub(crate) fn segments(
    dock: &ActivityDock,
    theme: &Theme,
    width: usize,
) -> (Vec<Line>, Vec<ActivityDockSegment>) {
    crate::chrome::render_activity_dock_segments(dock, theme, width)
}

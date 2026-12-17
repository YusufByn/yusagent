//! The activity dock under the input (answer 5): no rule above it, no group at 0, nothing at all
//! when every group is at 0. The upstream dock draws, this module keeps what has work. Focused (the
//! prompt's Down, a click), the dock still lists every group, one row each: the keys and the
//! traversal are unchanged.

use crate::chrome::{ActivityDock, ActivityDockSegment, ActivityGroup};
use crate::theme::{Theme, ThemeColor};
use crate::width::{line_width, slice_line_by_column};
use crate::{Line, Span};

const SEPARATOR: &str = "  \u{b7}  ";

#[must_use]
pub(crate) fn segments(
    dock: &ActivityDock,
    theme: &Theme,
    width: usize,
) -> (Vec<Line>, Vec<ActivityDockSegment>) {
    let (mut lines, upstream) = crate::chrome::render_activity_dock_segments(dock, theme, width);
    // The upstream frame opens with the rule.
    if !lines.is_empty() {
        lines.remove(0);
    }
    let shifted = upstream.into_iter().map(|segment| ActivityDockSegment {
        row: segment.row.saturating_sub(1),
        ..segment
    });
    if dock.focused {
        return (lines, shifted.collect());
    }
    let kept: Vec<ActivityDockSegment> = shifted
        .filter(|segment| has_work(dock, segment.group))
        .collect();
    let Some(row) = lines.first().filter(|_| !kept.is_empty()) else {
        return (Vec::new(), Vec::new());
    };
    let mut line: Line = vec![Span::raw(" ")];
    let mut segments = Vec::new();
    for segment in kept {
        if !segments.is_empty() {
            line.push(theme.fg_span(ThemeColor::Dim, SEPARATOR));
        }
        let start = line_width(&line);
        line.extend(slice_line_by_column(
            row,
            segment.cols.start,
            segment.cols.len(),
        ));
        segments.push(ActivityDockSegment {
            cols: start..line_width(&line),
            ..segment
        });
    }
    (vec![line], segments)
}

/// Whether a group has anything to show: the numbers its collapsed label carries.
fn has_work(dock: &ActivityDock, group: ActivityGroup) -> bool {
    match group {
        ActivityGroup::Subagents => {
            dock.subagents_running_direct + dock.subagents_running_nested > 0
        }
        ActivityGroup::Heartbeats => dock.heartbeats + dock.heartbeats_paused > 0,
        ActivityGroup::Bash => !dock.shells.is_empty() || dock.shells_persistent > 0,
        ActivityGroup::Factory => dock.factory_counts.running + dock.factory_counts.paused > 0,
        ActivityGroup::Goal => dock.goal_label.is_some(),
    }
}

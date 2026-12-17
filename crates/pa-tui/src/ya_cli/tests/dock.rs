//! The activity dock under the input: no rule, no group at 0, nothing when everything is at 0
//! (answer 5). Focused, it lists every group as before: the keys are unchanged.

use super::text;
use crate::chrome::{ActivityDock, ActivityGroup};
use crate::theme::{ColorMode, Theme};
use crate::width::str_width;
use crate::ya_cli::dock::segments as dock_segments;

fn theme() -> Theme {
    Theme::builtin("yusagent-dark", ColorMode::TrueColor)
}

#[test]
fn an_idle_dock_is_not_drawn() {
    let (lines, segments) = dock_segments(&ActivityDock::default(), &theme(), 80);
    assert!(lines.is_empty(), "{lines:?}");
    assert!(segments.is_empty());
}

#[test]
fn only_the_groups_with_work_are_drawn() {
    let dock = ActivityDock {
        shells: vec!["s1".to_string(), "s2".to_string()],
        ..ActivityDock::default()
    };
    let (lines, segments) = dock_segments(&dock, &theme(), 80);
    assert_eq!(lines.len(), 1, "{lines:?}");
    let row = text(&lines[0]);
    assert_eq!(row.trim_end(), " \u{25b8} 2 shells");
    assert!(!row.contains('\u{2500}'));
    assert_eq!(segments.len(), 1);
    assert_eq!(segments[0].group, ActivityGroup::Bash);
    assert_eq!(segments[0].row, 0);
    assert_eq!(segments[0].cols, 1..str_width(" \u{25b8} 2 shells"));

    let dock = ActivityDock {
        heartbeats: 1,
        shells: vec!["s1".to_string()],
        ..ActivityDock::default()
    };
    let (lines, segments) = dock_segments(&dock, &theme(), 80);
    let row = text(&lines[0]);
    assert_eq!(
        row.trim_end(),
        " \u{25f7} 1 heartbeat  \u{b7}  \u{25b8} 1 shell"
    );
    let groups: Vec<_> = segments.iter().map(|segment| segment.group).collect();
    assert_eq!(groups, vec![ActivityGroup::Heartbeats, ActivityGroup::Bash]);
    let shell_start = str_width(" \u{25f7} 1 heartbeat  \u{b7}  ");
    assert_eq!(
        segments[1].cols,
        shell_start..shell_start + str_width("\u{25b8} 1 shell")
    );
}

/// A live goal keeps its group even when every count is at 0.
#[test]
fn a_goal_keeps_its_group() {
    let dock = ActivityDock {
        goal_label: Some("Pursuing goal (1m 05s)".to_string()),
        ..ActivityDock::default()
    };
    let (lines, segments) = dock_segments(&dock, &theme(), 80);
    assert_eq!(lines.len(), 1);
    assert!(text(&lines[0]).contains("Pursuing goal"));
    assert_eq!(segments[0].group, ActivityGroup::Goal);
}

/// Focused (Down from the empty prompt), every group shows, one row each, without the rule.
#[test]
fn a_focused_dock_lists_every_group_without_the_rule() {
    let dock = ActivityDock {
        focused: true,
        ..ActivityDock::default()
    };
    let (lines, segments) = dock_segments(&dock, &theme(), 80);
    assert_eq!(lines.len(), dock.groups().len());
    assert!(lines.iter().all(|line| !text(line).starts_with('\u{2500}')));
    let rows: Vec<_> = segments.iter().map(|segment| segment.row).collect();
    assert_eq!(rows, (0..dock.groups().len()).collect::<Vec<_>>());
}

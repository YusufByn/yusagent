//! Light or dark (stub).

use std::time::Duration;

pub(crate) const DARK: &str = "yusagent-dark";
pub(crate) const LIGHT: &str = "yusagent-light";
pub(crate) const QUERY: &str = "";
pub(crate) const WAIT: Duration = Duration::from_millis(100);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Background {
    Dark,
    Light,
}

pub(crate) fn parse_reply(_body: &str) -> Option<Background> {
    None
}

pub(crate) fn record(_background: Background) {}

pub(crate) fn default_name() -> &'static str {
    "prime"
}

pub(crate) fn name_for(_answer: Option<Background>) -> &'static str {
    "prime"
}

pub(crate) fn wants_query(_theme_setting: &str, _headless: bool) -> bool {
    false
}

pub(crate) async fn detect_at_startup(
    _theme_setting: &str,
    _headless: bool,
    _view: &mut crate::view::AgentView,
) {
}

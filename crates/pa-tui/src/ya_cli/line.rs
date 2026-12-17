//! The line under the input (stub).

use crate::chrome::ChromeState;
use crate::theme::Theme;
use crate::Line;
use serde_json::Value;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Usage;

impl Usage {
    pub(crate) fn record(&mut self, _message: &Value) {}

    pub(crate) fn compacted(&mut self) {}
}

pub(crate) fn render(_chrome: &ChromeState, _usage: &Usage, _theme: &Theme, _width: usize) -> Line {
    Vec::new()
}

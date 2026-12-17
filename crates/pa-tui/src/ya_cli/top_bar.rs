//! The top bar (stub).

use crate::chrome::ChromeState;
use crate::theme::Theme;
use crate::Line;
use std::path::Path;

pub(crate) fn render(_state: &ChromeState, _theme: &Theme, _width: usize) -> Line {
    Vec::new()
}

pub(crate) fn branch_of(_cwd: &Path) -> Option<String> {
    None
}

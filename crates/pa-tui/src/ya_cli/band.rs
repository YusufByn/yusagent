//! The user's message band (stub).

use crate::markdown::MarkdownStyle;
use crate::theme::Theme;
use crate::Line;

pub(crate) fn render(_text: &str, _theme: &Theme, _md: &MarkdownStyle, _width: usize) -> Vec<Line> {
    Vec::new()
}

pub(crate) fn row_count(
    _text: &str,
    _theme: &Theme,
    _code_block_indent: &str,
    _width: usize,
) -> usize {
    0
}

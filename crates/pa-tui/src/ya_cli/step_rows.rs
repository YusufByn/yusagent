//! yusAgent (YA-10, ticket 56, PR 5): the rows of one step (`Main` and `Diff` mock-ups): its
//! mark, title and detail, the duration on the right; under a change, its diff (number, sign,
//! text; the changed lines on their background), cut after [`SHORT`] lines in Overview with
//! « … N more lines ». Listed in `docs/fork-changes.md`.

use ratatui::style::{Modifier, Style};

use super::glyphs;
use super::steps::{self, FileDiff, Kind, State, Step, Tone};
use crate::theme::{ColorMode, Theme, ThemeBg, ThemeColor};
use crate::width::{line_width, str_width, truncate_line};
use crate::{Line, Span};

/// The diff lines a change shows in Overview before « … N more lines ».
pub(crate) const SHORT: usize = 9;

/// The diff under a change.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Diff {
    /// None: the upstream card below shows it (All).
    Hidden,
    /// [`SHORT`] lines, then « … N more lines » (Overview).
    Short,
    /// Every line (Details).
    Full,
}

/// The step's row, then its diff.
#[must_use]
pub(crate) fn render(
    step: &Step,
    theme: &Theme,
    width: usize,
    diff: Diff,
    exit_codes: bool,
) -> Vec<Line> {
    let mut rows = vec![row(step, theme, width, exit_codes)];
    if diff != Diff::Hidden {
        rows.extend(diff_rows(&step.diffs, theme, width, diff == Diff::Short));
    }
    rows
}

/// The mark before the title, and its color.
fn mark(step: &Step) -> (&'static str, ThemeColor) {
    let ascii = glyphs::ascii();
    let dot = if ascii { "*" } else { "\u{25cf}" };
    match step.state {
        State::Running => (dot, ThemeColor::Accent),
        State::Waiting => (dot, ThemeColor::Warning),
        State::Error => (if ascii { "x" } else { "\u{d7}" }, ThemeColor::Error),
        State::Done if matches!(step.kind, Kind::Edit | Kind::Write) => {
            (if ascii { "~" } else { "\u{b1}" }, ThemeColor::Muted)
        }
        State::Done | State::Declined | State::Unrun | State::Stopped => {
            (glyphs::dot(), ThemeColor::Dim)
        }
    }
}

fn tone(theme: &Theme, tone: Tone) -> Style {
    theme.fg_style(match tone {
        Tone::Dim => ThemeColor::Dim,
        Tone::Error => ThemeColor::Error,
        Tone::Added => ThemeColor::ToolDiffAdded,
        Tone::Removed => ThemeColor::ToolDiffRemoved,
    })
}

/// ` × Ran pytest  error                       2.1s`: the running step in bold, its time in the
/// work color.
fn row(step: &Step, theme: &Theme, width: usize, exit_codes: bool) -> Line {
    let (mark, color) = mark(step);
    let mut title = theme.fg_style(ThemeColor::Text);
    if step.state == State::Running {
        title = title.add_modifier(Modifier::BOLD);
    }
    let mut left: Line = vec![
        Span::raw(" "),
        Span::styled(mark, theme.fg_style(color)),
        Span::raw(" "),
        Span::styled(step.title.clone(), title),
    ];
    let detail = steps::detail(step, exit_codes);
    if !detail.is_empty() {
        left.push(Span::raw("  "));
        for (text, kind) in detail {
            left.push(Span::styled(text, tone(theme, kind)));
        }
    }
    let right = match (step.state, step.since, step.ms) {
        (State::Running, Some(since), _) => {
            Some((steps::seconds(since.elapsed()), ThemeColor::Accent))
        }
        (State::Done | State::Error, _, Some(ms)) => Some((steps::duration(ms), ThemeColor::Dim)),
        _ => None,
    };
    let Some((right, color)) = right else {
        return truncate_line(&left, width, glyphs::ellipsis());
    };
    let room = width.saturating_sub(str_width(&right) + 3);
    let mut out = truncate_line(&left, room, glyphs::ellipsis());
    let pad = width.saturating_sub(line_width(&out) + str_width(&right) + 1);
    out.push(Span::raw(" ".repeat(pad)));
    out.push(Span::styled(right, theme.fg_style(color)));
    out
}

/// One line of pa-core's diff text: its sign (`+`, `-`, ` `), its number (empty on a skip line)
/// and its text.
fn parse(line: &str) -> (char, &str, &str) {
    let Some(rest) = line
        .strip_prefix('+')
        .or_else(|| line.strip_prefix('-'))
        .or_else(|| line.strip_prefix(' '))
    else {
        return (' ', "", line);
    };
    let sign = line.chars().next().unwrap_or(' ');
    let padded = rest.trim_start_matches(' ');
    let digits = padded.len()
        - padded
            .trim_start_matches(|c: char| c.is_ascii_digit())
            .len();
    let (number, text) = padded.split_at(digits);
    (sign, number, text.strip_prefix(' ').unwrap_or(text))
}

/// What the diff shows, in order.
enum Item<'a> {
    /// A file's name and counts, when the step changes several.
    File(&'a FileDiff),
    Line(char, &'a str, &'a str),
}

/// The diff of a change: one block per file (its name first when there are several), a skip
/// line between two changes of the same file; `short`: [`SHORT`] lines, then « … N more lines ».
fn diff_rows(files: &[FileDiff], theme: &Theme, width: usize, short: bool) -> Vec<Line> {
    let mut items = Vec::new();
    for file in files {
        if files.len() > 1 {
            items.push(Item::File(file));
        }
        for (index, hunk) in file.hunks.iter().enumerate() {
            if index > 0 {
                items.push(Item::Line(' ', "", "..."));
            }
            for line in hunk.lines().filter(|line| !line.is_empty()) {
                let (sign, number, text) = parse(line);
                items.push(Item::Line(sign, number, text));
            }
        }
    }
    let digits = items
        .iter()
        .map(|item| match item {
            Item::Line(_, number, _) => number.len(),
            Item::File(_) => 0,
        })
        .max()
        .unwrap_or(0)
        .max(1);
    let total = items
        .iter()
        .filter(|item| matches!(item, Item::Line(..)))
        .count();
    let mut rows = Vec::new();
    let mut shown = 0;
    for item in &items {
        match item {
            Item::File(file) => rows.push(file_row(file, theme, width)),
            Item::Line(sign, number, text) => {
                if short && shown == SHORT && total > SHORT {
                    break;
                }
                shown += 1;
                rows.push(line_row(*sign, number, text, digits, theme, width));
            }
        }
    }
    if short && total > SHORT {
        rows.push(vec![Span::styled(
            format!("  {} {} more lines", glyphs::ellipsis(), total - SHORT),
            theme.fg_style(ThemeColor::Dim),
        )]);
    }
    rows
}

/// `    src/auth.rs  +3 -1`.
fn file_row(file: &FileDiff, theme: &Theme, width: usize) -> Line {
    let row: Line = vec![
        Span::raw("    "),
        Span::styled(file.path.clone(), theme.fg_style(ThemeColor::Muted)),
        Span::raw("  "),
        Span::styled(
            format!("+{}", file.added),
            theme.fg_style(ThemeColor::ToolDiffAdded),
        ),
        Span::raw(" "),
        Span::styled(
            format!("-{}", file.removed),
            theme.fg_style(ThemeColor::ToolDiffRemoved),
        ),
    ];
    truncate_line(&row, width, glyphs::ellipsis())
}

/// `    31 -     if x:`: a changed line on its background (true color only), to the right edge.
fn line_row(
    sign: char,
    number: &str,
    text: &str,
    digits: usize,
    theme: &Theme,
    width: usize,
) -> Line {
    let dim = theme.fg_style(ThemeColor::Dim);
    if number.is_empty() && text == "..." {
        return vec![
            Span::raw(format!("    {} ", " ".repeat(digits))),
            Span::styled(glyphs::ellipsis(), dim),
        ];
    }
    let (bg, color) = match sign {
        '+' => (Some(ThemeBg::ToolDiffAddedBg), ThemeColor::ToolDiffAdded),
        '-' => (
            Some(ThemeBg::ToolDiffRemovedBg),
            ThemeColor::ToolDiffRemoved,
        ),
        _ => (None, ThemeColor::Text),
    };
    let bg = bg
        .filter(|_| theme.mode == ColorMode::TrueColor)
        .map(|bg| theme.bg_style(bg));
    let fill = bg.unwrap_or_default();
    let row: Line = vec![
        Span::raw("    "),
        Span::styled(format!("{number:>digits$} {sign} "), dim.patch(fill)),
        Span::styled(
            text.replace('\t', "    "),
            theme.fg_style(color).patch(fill),
        ),
    ];
    let mut row = truncate_line(&row, width, "");
    if bg.is_some() {
        let pad = width.saturating_sub(line_width(&row));
        row.push(Span::styled(" ".repeat(pad), fill));
    }
    row
}

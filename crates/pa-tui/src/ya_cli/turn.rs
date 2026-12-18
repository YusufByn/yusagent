//! yusAgent (YA-10, ticket 56, PR 5): the steps of a turn in the conversation (`Main` and `Diff`
//! mock-ups, answers of Yusuf of 18/12/2026, ticket 56 §14.8):
//! - each `python_repl` cell is one step row (two for a cell that changes files and runs a
//!   command), its diff under a change: [`step_rows::SHORT`] lines in Overview, all in Details;
//!   in All, the upstream card under the step row;
//! - a finished turn reads `● N steps  42s` above its steps (`N`: its step rows); in Overview they
//!   fold under it, the changed files keeping their diff; a click on that row opens the turn as
//!   it read live, or folds it again ([`toggle`], control of 18/12/2026: the turn's own state,
//!   not its first cell's card; Ctrl+O folds every turn again); the duration is measured live
//!   only (none for a replayed turn);
//! - a card that is not a `python_repl` cell is no step: never folded, not counted;
//! - under the answer of a finished turn, the files it changed with `+N -M`.
//!
//! In the terminal only: [`sync`] arms it at the first frame of `ya_cli::panel::frame`, so the
//! headless dumps (`render_frame_text`) keep the upstream cards. The setting [`SETTING`]
//! (`yaSteps`, on by default) keeps the upstream cards (`scripts/check_ipython_diff_frames.py`
//! turns it off). The upstream row builders hand over to [`rows`] (`view/rows.rs`,
//! `view/geometry.rs`), the card toggle to [`toggle`] (`view/expansion.rs`). Listed in
//! `docs/fork-changes.md`.

use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

use super::step_rows::{self, Diff};
use super::steps::{self, Context, FileDiff, State, Step};
use crate::chat::{AssistantMessage, ChatEntry, Detail, MessageBlock};
use crate::theme::ThemeColor;
use crate::tool_card::{panel_status, PanelStatus, ToolCallCard};
use crate::view::AgentView;
use crate::width::{line_width, truncate_line};
use crate::{Line, Span};

/// The global setting: `false` keeps the upstream cells.
pub(crate) const SETTING: &str = "yaSteps";

/// The steps' state in the view.
#[derive(Debug)]
pub(crate) struct Steps {
    /// The setting, read at startup.
    pub(crate) setting: bool,
    /// The first terminal frame came.
    armed: bool,
    /// The step rows replace the cells.
    pub(crate) on: bool,
    /// The last turn's first entry, and whether it was over, at the last frame.
    last: Option<(usize, bool)>,
    /// The finished turns a click opened, by the id of their first cell.
    unfolded: HashSet<String>,
    /// The conversation level at the last frame.
    detail: Option<Detail>,
    /// The last turn's first entry and when it began, seen live.
    started: Option<(usize, Instant)>,
    /// The duration of each turn measured live, by the id of its first cell.
    durations: HashMap<String, Duration>,
}

impl Default for Steps {
    fn default() -> Self {
        Self {
            setting: true,
            armed: false,
            on: false,
            last: None,
            unfolded: HashSet::new(),
            detail: None,
            started: None,
            durations: HashMap::new(),
        }
    }
}

/// One turn: from a user message to the next one.
struct Turn {
    start: usize,
    end: usize,
    /// The tool cards, in order.
    tools: Vec<usize>,
    /// The turn still runs (the last one only).
    live: bool,
}

fn is_user(entry: &ChatEntry) -> bool {
    matches!(entry, ChatEntry::User { .. })
}

impl Turn {
    /// The turn `index` belongs to.
    fn at(view: &AgentView, index: usize) -> Self {
        let start = view.chat[..=index].iter().rposition(is_user).unwrap_or(0);
        let end = view.chat[index + 1..]
            .iter()
            .position(is_user)
            .map_or(view.chat.len(), |at| index + 1 + at);
        Self::between(view, start, end)
    }

    fn between(view: &AgentView, start: usize, end: usize) -> Self {
        let tools: Vec<usize> = (start..end)
            .filter(|at| matches!(view.chat[*at], ChatEntry::Tool(_)))
            .collect();
        let live = end == view.chat.len()
            && (view.working.is_some()
                || view.chat[start..end].iter().any(|entry| match entry {
                    ChatEntry::Tool(card) => matches!(
                        panel_status(card),
                        PanelStatus::Queued | PanelStatus::Running
                    ),
                    ChatEntry::Assistant(message) => message.streaming,
                    _ => false,
                }));
        Self {
            start,
            end,
            tools,
            live,
        }
    }

    fn first(&self) -> Option<usize> {
        self.tools.first().copied()
    }

    /// The id of the turn's first cell.
    fn first_id<'a>(&self, view: &'a AgentView) -> Option<&'a str> {
        match &view.chat[self.first()?] {
            ChatEntry::Tool(card) => Some(card.id.as_str()),
            _ => None,
        }
    }

    /// The turn has a `python_repl` cell: its steps.
    fn has_steps(&self, view: &AgentView) -> bool {
        self.tools.iter().any(|at| match &view.chat[*at] {
            ChatEntry::Tool(card) => pa_types::ai::is_python_tool_name(&card.name),
            _ => false,
        })
    }

    /// A click opened this finished turn.
    fn opened(&self, view: &AgentView) -> bool {
        self.first_id(view)
            .is_some_and(|id| view.ya_cli.steps.unfolded.contains(id))
    }

    /// Finished, in Overview, not opened: only the summary and the changes show.
    fn folded(&self, view: &AgentView) -> bool {
        !self.live && view.detail == Detail::Overview && !self.opened(view)
    }

    /// The answer: the last assistant message with text after the last cell.
    fn answer(&self, view: &AgentView) -> Option<usize> {
        let last = *self.tools.last()?;
        (last + 1..self.end).rev().find(|at| match &view.chat[*at] {
            ChatEntry::Assistant(message) => !message.streaming && has_text(message),
            _ => false,
        })
    }

    /// Where the files of the turn go: under its answer, or its last cell.
    fn anchor(&self, view: &AgentView) -> Option<usize> {
        self.answer(view).or_else(|| self.tools.last().copied())
    }
}

fn has_text(message: &AssistantMessage) -> bool {
    message.blocks.iter().any(|block| match block {
        MessageBlock::Text(text) => !text.trim().is_empty(),
        MessageBlock::Thinking(_) => false,
    })
}

/// An assistant message that shows something at `detail` (`assistant_spacing_content`).
fn shows(message: &AssistantMessage, detail: Detail) -> bool {
    message.aborted
        || (message.error.is_some() && !message.has_tool_calls)
        || message.blocks.iter().any(|block| match block {
            MessageBlock::Thinking(text) => detail.show_thinking() && !text.trim().is_empty(),
            MessageBlock::Text(text) => !text.trim().is_empty(),
        })
}

/// A step row leads with a blank row unless a cell's rows are right above it.
fn leading_blank(view: &AgentView, index: usize) -> bool {
    let before = view.chat[..index].iter().rev().find(|entry| match entry {
        ChatEntry::Assistant(message) => shows(message, view.detail),
        _ => true,
    });
    !matches!(before, Some(ChatEntry::Tool(_)) | None)
}

fn context<'a>(view: &'a AgentView, turn: &Turn, card: &ToolCallCard) -> Context<'a> {
    Context {
        cwd: &view.chrome.cwd,
        live: turn.live,
        waiting: view
            .ya_permission
            .as_ref()
            .is_some_and(|panel| panel.waits_for(&card.id)),
    }
}

/// The steps of a turn's `python_repl` cells.
fn turn_steps(view: &AgentView, turn: &Turn) -> Vec<Step> {
    let mut all = Vec::new();
    for at in &turn.tools {
        if let ChatEntry::Tool(card) = &view.chat[*at] {
            if pa_types::ai::is_python_tool_name(&card.name) {
                all.extend(steps::of_card(card, &context(view, turn, card)));
            }
        }
    }
    all
}

/// ` ● 6 steps  42s`: the turn's last step gives the color.
fn summary(view: &AgentView, turn: &Turn, width: usize) -> Line {
    let theme = &view.theme;
    let all = turn_steps(view, turn);
    let color = match all.last().map(|step| step.state) {
        Some(State::Error) => ThemeColor::Error,
        Some(State::Stopped | State::Declined | State::Unrun) => ThemeColor::Warning,
        _ => ThemeColor::Success,
    };
    let dot = if super::glyphs::ascii() {
        "*"
    } else {
        "\u{25cf}"
    };
    let count = match all.len() {
        1 => "1 step".to_string(),
        count => format!("{count} steps"),
    };
    let mut row: Line = vec![
        Span::raw(" "),
        Span::styled(dot, theme.fg_style(color)),
        Span::raw(" "),
        Span::styled(count, theme.fg_style(ThemeColor::Muted)),
    ];
    let measured = turn
        .first_id(view)
        .and_then(|id| view.ya_cli.steps.durations.get(id));
    if let Some(duration) = measured {
        row.push(Span::styled(
            format!("  {}", steps::seconds(*duration)),
            theme.fg_style(ThemeColor::Dim),
        ));
    }
    truncate_line(&row, width, super::glyphs::ellipsis())
}

/// The files the turn changed, summed by path: a blank row, then `path  +N -M` per file.
fn files(view: &AgentView, turn: &Turn, width: usize) -> Vec<Line> {
    let mut changed: Vec<FileDiff> = Vec::new();
    for at in &turn.tools {
        let ChatEntry::Tool(card) = &view.chat[*at] else {
            continue;
        };
        let Some(result) = card.result.as_ref() else {
            continue;
        };
        for file in steps::file_diffs(&result.details, &view.chrome.cwd) {
            if let Some(seen) = changed.iter_mut().find(|seen| seen.path == file.path) {
                seen.added += file.added;
                seen.removed += file.removed;
            } else {
                changed.push(file);
            }
        }
    }
    if changed.is_empty() {
        return Vec::new();
    }
    let theme = &view.theme;
    let mut rows = vec![Vec::new()];
    for file in changed {
        let counts: Line = vec![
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
        let counts_width = line_width(&counts);
        let name: Line = vec![
            Span::raw(" "),
            Span::styled(file.path, theme.fg_style(ThemeColor::Accent)),
        ];
        let mut row = truncate_line(
            &name,
            width.saturating_sub(counts_width + 3),
            super::glyphs::ellipsis(),
        );
        let pad = width.saturating_sub(line_width(&row) + counts_width + 1);
        row.push(Span::raw(" ".repeat(pad)));
        row.extend(counts);
        rows.push(row);
    }
    rows
}

/// The answer's own rows, as `render_entry` lays a settled message out.
fn answer_rows(
    view: &AgentView,
    index: usize,
    message: &AssistantMessage,
    width: usize,
) -> Vec<Line> {
    let mut md = crate::markdown::MarkdownStyle::from_theme(&view.theme);
    md.code_block_indent.clone_from(&view.code_block_indent);
    md.link_base_url = url::Url::from_directory_path(&view.chrome.cwd).ok();
    let preceded = index > 0
        && matches!(
            view.chat[index - 1],
            ChatEntry::Tool(_)
                | ChatEntry::AgentMessage(_)
                | ChatEntry::ShellCompletion(_)
                | ChatEntry::BashExecution(_)
        );
    let mut settled = crate::markdown::MarkdownBlockCache::default();
    crate::chat::render_assistant_with_style(
        message,
        view.detail,
        &view.theme,
        &md,
        width,
        preceded,
        &mut settled,
    )
}

/// The rows of entry `index` when the steps change them; `None`: the upstream rows.
#[must_use]
pub(crate) fn rows(view: &AgentView, index: usize, width: usize) -> Option<Vec<Line>> {
    if !view.ya_cli.steps.on {
        return None;
    }
    let entry = view.chat.get(index)?;
    if !matches!(entry, ChatEntry::Tool(_) | ChatEntry::Assistant(_)) {
        return None;
    }
    let turn = Turn::at(view, index);
    let first = turn.first()?;
    if !turn.has_steps(view) {
        return None;
    }
    let folded = turn.folded(view);
    let anchor = !turn.live && turn.anchor(view) == Some(index);
    let card = match entry {
        ChatEntry::Assistant(message) => {
            let last = turn.tools.last().copied().unwrap_or(first);
            if folded && index < last {
                return Some(Vec::new());
            }
            if !anchor || message.streaming {
                return None;
            }
            let mut out = answer_rows(view, index, message, width);
            out.extend(files(view, &turn, width));
            return Some(out);
        }
        ChatEntry::Tool(card) => card,
        _ => return None,
    };
    let mut out: Vec<Line> = Vec::new();
    if index == first && !turn.live {
        out.push(Vec::new());
        out.push(summary(view, &turn, width));
    }
    let python = pa_types::ai::is_python_tool_name(&card.name);
    if python && folded {
        for step in steps::of_card(card, &context(view, &turn, card)) {
            if !step.diffs.is_empty() {
                out.push(Vec::new());
                out.extend(step_rows::render(
                    &step,
                    &view.theme,
                    width,
                    Diff::Short,
                    false,
                ));
            }
        }
    } else if python {
        let level = view.entry_detail(index);
        if out.is_empty() && leading_blank(view, index) {
            out.push(Vec::new());
        }
        let diff = match level {
            Detail::Overview => Diff::Short,
            Detail::Details => Diff::Full,
            Detail::All => Diff::Hidden,
        };
        for step in steps::of_card(card, &context(view, &turn, card)) {
            out.extend(step_rows::render(
                &step,
                &view.theme,
                width,
                diff,
                level != Detail::Overview,
            ));
        }
        if level == Detail::All {
            out.extend(crate::tool_card::render_tool_card(
                card,
                view.pulse_frame,
                Detail::All,
                view.detail,
                &view.theme,
                width,
                view.show_images,
            ));
        }
    } else if folded || !out.is_empty() || anchor {
        // Not a step: its card, folded or not.
        if out.is_empty() && (folded || leading_blank(view, index)) {
            out.push(Vec::new());
        }
        out.extend(crate::tool_card::render_tool_card(
            card,
            view.pulse_frame,
            view.entry_detail(index),
            view.detail,
            &view.theme,
            width,
            view.show_images,
        ));
    } else {
        return None;
    }
    if anchor {
        out.extend(files(view, &turn, width));
    }
    Some(out)
}

/// A click on the first cell of a finished turn in Overview (its `● N steps` row, or its first
/// step when open): opens the turn, or folds it again. `false`: the click toggles the card, as
/// upstream (`AgentView::toggle_card_expansion`).
pub(crate) fn toggle(view: &mut AgentView, index: usize) -> bool {
    if !view.ya_cli.steps.on
        || view.detail != Detail::Overview
        || !matches!(view.chat.get(index), Some(ChatEntry::Tool(_)))
    {
        return false;
    }
    let turn = Turn::at(view, index);
    if turn.live || turn.first() != Some(index) || !turn.has_steps(view) {
        return false;
    }
    let Some(id) = turn.first_id(view).map(str::to_string) else {
        return false;
    };
    let unfolded = &mut view.ya_cli.steps.unfolded;
    if !unfolded.remove(&id) {
        unfolded.insert(id);
    }
    for at in turn.start..turn.end {
        view.mark_entry_stale(at);
    }
    true
}

/// Before each terminal frame: arms the steps at the first one (the setting decides), then lays
/// out again what a finished turn changed, and measures the live turn.
pub(crate) fn sync(view: &mut AgentView) {
    let steps = &mut view.ya_cli.steps;
    if !steps.armed {
        steps.armed = true;
        steps.on = super::ENABLED && steps.setting;
        if steps.on {
            for at in 0..view.chat.len() {
                view.mark_entry_stale(at);
            }
        }
    }
    if !view.ya_cli.steps.on {
        return;
    }
    if view.chat.is_empty() {
        // An empty conversation: its first turn is seen from its start.
        view.ya_cli.steps.last.get_or_insert((0, true));
        return;
    }
    let len = view.chat.len();
    let start = view.chat.iter().rposition(is_user).unwrap_or(0);
    let turn = Turn::between(view, start, len);
    let now = Some((start, !turn.live));
    let before = view.ya_cli.steps.last;
    if before != now {
        // A turn after the last one seen, or the first one of an empty conversation, runs:
        // its clock starts (a replayed turn, or one running at startup, gets no duration).
        let fresh = before.is_some_and(|(at, done)| at < start || done);
        let steps = &mut view.ya_cli.steps;
        if turn.live && fresh && steps.started.is_none_or(|(at, _)| at != start) {
            steps.started = Some((start, Instant::now()));
        }
        let since = steps
            .started
            .filter(|(at, _)| !turn.live && *at == start)
            .map(|(_, since)| since);
        let id = turn.first_id(view).map(str::to_string);
        if let (Some(since), Some(id)) = (since, id) {
            view.ya_cli.steps.durations.insert(id, since.elapsed());
        }
        view.ya_cli.steps.last = now;
        let from = before.map_or(start, |(at, _)| at.min(start));
        for at in from..len {
            view.mark_entry_stale(at);
        }
    }
    if view.ya_cli.steps.detail != Some(view.detail) {
        // Ctrl+O resets every card to the new level (`cycle_detail`): the opened turns fold again.
        let opened = !view.ya_cli.steps.unfolded.is_empty();
        view.ya_cli.steps.unfolded.clear();
        view.ya_cli.steps.detail = Some(view.detail);
        if opened {
            for at in 0..len {
                view.mark_entry_stale(at);
            }
        }
    }
}

//! yusAgent (YA-10, ticket 56, PR 2): the side panel (`Main` mock-up; answers 1, 6, 15).
//!
//! - From [`MIN_WIDTH`] columns, while shown (`/panel`, setting [`SETTING`], shown by default) and
//!   outside the onboarding: the frame is composed at `width - 37` (`render_frame`, untouched),
//!   then [`WIDTH`] columns of panel after a [`GAP`]. The conversation stays at column 0, so the
//!   cursor, the clicks and the selection keep their coordinates. `render_frame_text` (headless
//!   dumps) stays without the panel.
//! - Hidden (PR 4) on the home screen (`welcome`) and while the bash view, the tree or the
//!   settings are open; back when they close.
//! - Blocks: Uydu (PR 4: its moon turns during a turn, `uydu`; one line without pixels) and the
//!   state; the context;
//!   the cache and its history; the session; « Plan left » (PR 3, `quota`); « Edited »; the servers
//!   and the Python variables. When the height runs short they go in the README's order: servers
//!   and variables, then « Edited », then the cache history, then Uydu; « Plan left » stays.
//! - Mouse ([`mouse`]): a press begun on the panel, its drag, its release and the hover over the
//!   panel stay there; a drag begun in the conversation goes on at the conversation's edge, and
//!   ends there. The wheel scrolls the conversation.

use std::cell::Cell;

use ratatui::style::{Color, Style};

use super::state::State;
use super::theme::{DARK, LIGHT};
use super::uydu::{self, Size};
use crate::mouse::{MouseEvent, BUTTON_NONE};
use crate::theme::{rgb_to_256, ColorMode, Theme, ThemeColor};
use crate::view::AgentView;
use crate::width::{line_width, str_width, truncate_line};
use crate::{Line, Span};

/// The narrowest terminal that shows the panel.
pub(crate) const MIN_WIDTH: usize = 120;
/// The panel's columns, its padding included.
pub(crate) const WIDTH: usize = 34;
/// The columns between the conversation and the panel.
pub(crate) const GAP: usize = 3;
/// The panel's padding on each side.
const PAD: usize = 3;
/// The columns of text.
const INNER: usize = WIDTH - 2 * PAD;
/// The global setting that keeps the choice.
pub(crate) const SETTING: &str = "yaPanel";
/// The note of `/panel` in a narrower terminal.
pub(crate) const NARROW_NOTE: &str = "The panel shows from 120 columns.";
/// The files « Edited » lists by name.
const FILES: usize = 5;

thread_local! {
    /// Set while the conversation beside the panel is composed: the bars change their layout.
    static DRAWN: Cell<bool> = const { Cell::new(false) };
}

/// Whether the frame being composed has the panel beside it.
#[must_use]
pub(crate) fn drawn() -> bool {
    DRAWN.with(Cell::get)
}

/// [`DRAWN`] for the time of one composition.
struct Drawing;

impl Drawing {
    fn start() -> Self {
        DRAWN.with(|drawn| drawn.set(true));
        Self
    }
}

impl Drop for Drawing {
    fn drop(&mut self) {
        DRAWN.with(|drawn| drawn.set(false));
    }
}

/// The conversation's width beside the panel; `None` when the panel is not drawn.
#[must_use]
pub(crate) fn conversation_width(view: &AgentView, width: usize) -> Option<usize> {
    (super::ENABLED
        && view.ya_cli.panel.shown
        && width >= MIN_WIDTH
        && view.onboarding.is_none()
        && !covered(view)
        && !super::welcome::shown(view))
    .then(|| width - WIDTH - GAP)
}

/// Whether a screen that hides the panel is open (PR 4, answer A): the bash view, the tree, the
/// settings.
#[must_use]
pub(crate) fn covered(view: &AgentView) -> bool {
    view.bash_view.is_some() || view.tree_selector.is_some() || view.settings_menu.is_some()
}

/// The startup's choices, from the global settings: the panel, then the glyphs (PR 4).
pub(crate) fn read_choice(
    view: &mut AgentView,
    settings: &dyn crate::client_settings::ClientSettings,
) {
    view.ya_cli.panel.shown = settings.ya_flag(SETTING, None).unwrap_or(true);
    view.ya_cli.steps.setting = settings.ya_flag(super::turn::SETTING, None).unwrap_or(true);
    super::glyphs::configure(
        settings.ya_flag(super::glyphs::ASCII_SETTING, None),
        settings.ya_flag(super::glyphs::ANIMATION_SETTING, None),
    );
}

/// Whether the last frame was too narrow for the panel (`/panel`'s note).
#[must_use]
pub(crate) fn too_narrow(view: &AgentView) -> bool {
    // Before any frame (headless dumps), the transcript's width: narrower than the terminal.
    let width = match view.ya_cli.panel.terminal {
        0 => view.layout_width,
        width => width,
    };
    width > 0 && width < MIN_WIDTH
}

/// The terminal's frame: the conversation's, with the panel on its right when it is drawn.
pub(crate) fn frame(view: &mut AgentView, width: usize, height: usize) -> Vec<Line> {
    super::turn::sync(view);
    view.ya_cli.uydu = uydu::status(view);
    let left = conversation_width(view, width);
    view.ya_cli.panel.drawn_at = left;
    view.ya_cli.panel.terminal = width;
    let Some(left) = left else {
        view.ya_cli.panel.pressed = false;
        if super::welcome::shown(view) {
            return super::welcome::frame(view, width, height);
        }
        return view.render_frame(width, height);
    };
    let mut frame = {
        let _drawing = Drawing::start();
        view.render_frame(left, height)
    };
    let side = render(view, height);
    for (row, side) in frame.iter_mut().zip(side) {
        if line_width(row) > left {
            *row = truncate_line(row, left, "");
        }
        // A link left open in the row never reaches the panel.
        if row.iter().any(|span| span.content.contains("\x1b]8;")) {
            row.push(Span::raw(crate::hyperlinks::OSC8_CLOSE));
        }
        let fill = left.saturating_sub(line_width(row)) + GAP;
        row.push(Span::raw(" ".repeat(fill)));
        row.extend(side);
    }
    frame
}

/// One mouse report, before the conversation handles it: `None` when the panel keeps it, else
/// the column the conversation sees (at most its last column).
pub(crate) fn mouse(
    view: &mut AgentView,
    event: &MouseEvent,
    col: usize,
    dirty: &mut bool,
) -> Option<usize> {
    let panel = &mut view.ya_cli.panel;
    let Some(edge) = panel.drawn_at else {
        panel.pressed = false;
        return Some(col);
    };
    if crate::mouse::wheel_scroll_delta(event).is_some() {
        return Some(col.min(edge.saturating_sub(1)));
    }
    if panel.pressed {
        if !event.press {
            panel.pressed = false;
        }
        return None;
    }
    if col < edge {
        return Some(col);
    }
    if event.button == BUTTON_NONE && event.motion {
        if view.hover_pos.take().is_some() {
            *dirty = true;
        }
        return None;
    }
    if event.press && !event.motion {
        panel.pressed = true;
        return None;
    }
    // The drag or the release of a press begun in the conversation.
    Some(edge.saturating_sub(1))
}

/// The panel's background: the README's in the two themes, none elsewhere.
fn background(theme: &Theme) -> Option<Color> {
    let rgb = match theme.name.as_str() {
        DARK => (0x1f, 0x20, 0x23),
        LIGHT => (0xf3, 0xf4, 0xf7),
        _ => return None,
    };
    Some(match theme.mode {
        ColorMode::TrueColor => Color::Rgb(rgb.0, rgb.1, rgb.2),
        ColorMode::Color256 => Color::Indexed(rgb_to_256(rgb)),
    })
}

/// A run of rows that leaves together; `drop` 0 stays, then 1 goes first, 4 last.
struct Block {
    rows: Vec<Line>,
    drop: u8,
}

/// The panel's `height` rows, [`WIDTH`] columns each.
fn render(view: &AgentView, height: usize) -> Vec<Line> {
    let theme = &view.theme;
    let bg = background(theme);
    let groups = groups(view, theme, bg);
    // A row on top, the reminder and a row under it.
    let room = height.saturating_sub(3);
    let mut content: Vec<Line> = vec![Vec::new()];
    content.extend(fit(groups, room));
    content.truncate(height.saturating_sub(2));
    while content.len() + 2 < height {
        content.push(Vec::new());
    }
    content.push(vec![
        Span::raw("/panel"),
        theme.fg_span(ThemeColor::Dim, "  hide"),
    ]);
    content.push(Vec::new());
    content.truncate(height);
    let base = bg.map_or_else(Style::default, |bg| Style::default().bg(bg));
    let mut rows: Vec<Line> = content.into_iter().map(|row| pad(row, base)).collect();
    super::paint::ink(&mut rows, theme);
    rows
}

/// The groups' rows that fit in `room`, a blank row between two groups.
fn fit(mut groups: Vec<Vec<Block>>, room: usize) -> Vec<Line> {
    let size = |groups: &[Vec<Block>]| {
        let shown: Vec<usize> = groups
            .iter()
            .map(|group| group.iter().map(|block| block.rows.len()).sum::<usize>())
            .filter(|rows| *rows > 0)
            .collect();
        shown.iter().sum::<usize>() + shown.len().saturating_sub(1)
    };
    for level in 1..=4 {
        if size(&groups) <= room {
            break;
        }
        for group in &mut groups {
            group.retain(|block| block.drop != level);
        }
    }
    let mut rows: Vec<Line> = Vec::new();
    for group in groups {
        let group: Vec<Line> = group.into_iter().flat_map(|block| block.rows).collect();
        if group.is_empty() {
            continue;
        }
        if !rows.is_empty() {
            rows.push(Vec::new());
        }
        rows.extend(group);
    }
    rows
}

/// A row of text: padded to [`WIDTH`], on the panel's background.
fn pad(row: Line, base: Style) -> Line {
    let mut row = if line_width(&row) > INNER {
        truncate_line(&row, INNER, super::glyphs::ellipsis())
    } else {
        row
    };
    for span in &mut row {
        if span.style.bg.is_none() {
            span.style.bg = base.bg;
        }
    }
    let fill = INNER.saturating_sub(line_width(&row)) + PAD;
    let mut line: Line = vec![Span::styled(" ".repeat(PAD), base)];
    line.extend(row);
    line.push(Span::styled(" ".repeat(fill), base));
    line
}

/// `left` and `right` on one row of [`INNER`] columns; the left gives way.
fn split(left: Line, right: Line) -> Line {
    let right_width = line_width(&right);
    let room = INNER.saturating_sub(right_width + usize::from(right_width > 0));
    let mut row = if line_width(&left) > room {
        truncate_line(&left, room, super::glyphs::ellipsis())
    } else {
        left
    };
    let fill = INNER.saturating_sub(line_width(&row) + right_width);
    row.push(Span::raw(" ".repeat(fill)));
    row.extend(right);
    row
}

fn groups(view: &AgentView, theme: &Theme, bg: Option<Color>) -> Vec<Vec<Block>> {
    let state = &view.ya_cli;
    vec![
        uydu_group(view, theme, bg),
        context_group(view, theme),
        cache_group(state, theme),
        session_group(view, theme),
        plan_group(view, theme),
        edited_group(view, theme),
        kernel_group(state, theme),
    ]
}

fn uydu_group(view: &AgentView, theme: &Theme, bg: Option<Color>) -> Vec<Block> {
    let status = view.ya_cli.uydu;
    let mut art: Vec<Line> = if super::glyphs::pixels() {
        let indent = (INNER - Size::Panel.width()) / 2;
        uydu::render(status.face, status.moon, Size::Panel, theme, bg)
            .into_iter()
            .map(|cells| {
                let mut row = vec![Span::raw(" ".repeat(indent))];
                row.extend(cells);
                row
            })
            .collect()
    } else {
        let face = uydu::face_line(status.face, super::glyphs::ascii());
        vec![vec![theme.fg_span(ThemeColor::Accent, face)]]
    };
    let label = status.word;
    let mut status = Vec::new();
    if let Some((word, color)) = label {
        art.push(Vec::new());
        status.push(vec![theme.fg_span(color, word)]);
        if let Some(message) = view
            .working
            .as_ref()
            .and_then(|working| working.message.clone())
        {
            status.push(vec![theme.fg_span(ThemeColor::Muted, message)]);
        }
    }
    vec![
        Block { rows: art, drop: 4 },
        Block {
            rows: status,
            drop: 0,
        },
    ]
}

fn context_group(view: &AgentView, theme: &Theme) -> Vec<Block> {
    let Some(sent) = view.ya_cli.usage.sent() else {
        return Vec::new();
    };
    let count = crate::chrome::format_token_count;
    let window = view
        .chrome
        .context
        .map(|context| context.context_window)
        .filter(|window| *window > 0);
    let Some(window) = window else {
        let rows = vec![split(
            vec![Span::raw("Context")],
            vec![Span::raw(count(sent))],
        )];
        return vec![Block { rows, drop: 0 }];
    };
    let share = (sent as f64 / window as f64).min(1.0);
    let full = ((share * INNER as f64).round() as usize).min(INNER);
    let mut gauge: Line = Vec::new();
    if full > 0 {
        gauge.push(Span::styled(
            super::glyphs::rule_full().repeat(full),
            super::line::gauge_full(theme),
        ));
    }
    if full < INNER {
        gauge.push(theme.fg_span(
            ThemeColor::BorderMuted,
            super::glyphs::rule().repeat(INNER - full),
        ));
    }
    let muted = |text: String| vec![theme.fg_span(ThemeColor::Muted, text)];
    let rows = vec![
        split(
            vec![Span::raw("Context")],
            vec![Span::raw(format!("{}%", (share * 100.0).round() as u64))],
        ),
        gauge,
        split(
            muted(format!("{} of {}", count(sent), count(window))),
            muted(format!("{} left", count(window.saturating_sub(sent)))),
        ),
    ];
    vec![Block { rows, drop: 0 }]
}

fn cache_group(state: &State, theme: &Theme) -> Vec<Block> {
    let Some(Some(share)) = state.requests.back().copied() else {
        return Vec::new();
    };
    let header = split(
        vec![Span::raw("Cache")],
        vec![theme.fg_span(ThemeColor::Success, format!("{share}%"))],
    );
    let bars: Line = state
        .requests
        .iter()
        .map(|request| match request {
            None => Span::raw(" "),
            Some(0) => theme.fg_span(ThemeColor::BorderMuted, super::glyphs::bar(0)),
            Some(share) => {
                let level = ((*share * 8).div_ceil(100) as usize).clamp(1, 8);
                theme.fg_span(ThemeColor::Success, super::glyphs::bar(level - 1))
            }
        })
        .collect();
    let count = state.requests.len();
    let caption = if count == 1 {
        "last request".to_string()
    } else {
        format!("last {count} requests")
    };
    vec![
        Block {
            rows: vec![header],
            drop: 0,
        },
        Block {
            rows: vec![bars, vec![theme.fg_span(ThemeColor::Muted, caption)]],
            drop: 3,
        },
    ]
}

fn session_group(view: &AgentView, theme: &Theme) -> Vec<Block> {
    let totals = view.ya_cli.totals;
    let cost = view.chrome.cost_usd.filter(|cost| *cost >= 0.0);
    let count = crate::chrome::format_token_count;
    let mut tokens = Vec::new();
    if let Some(input) = totals.input {
        tokens.push(format!("{} {}", super::glyphs::up(), count(input)));
    }
    if let Some(output) = totals.output {
        tokens.push(format!("{} {}", super::glyphs::down(), count(output)));
    }
    let age = totals.created_ms.and_then(session_age);
    if cost.is_none() && tokens.is_empty() && age.is_none() {
        return Vec::new();
    }
    let mut rows = vec![split(
        vec![Span::raw("Session")],
        cost.map_or_else(Vec::new, |cost| vec![Span::raw(format!("${cost:.2}"))]),
    )];
    if !tokens.is_empty() || age.is_some() {
        rows.push(split(
            vec![theme.fg_span(ThemeColor::Muted, tokens.join("  "))],
            age.map_or_else(Vec::new, |age| vec![theme.fg_span(ThemeColor::Muted, age)]),
        ));
    }
    vec![Block { rows, drop: 0 }]
}

/// « Plan left »: the current provider's windows (PR 3); it never leaves for the height.
fn plan_group(view: &AgentView, theme: &Theme) -> Vec<Block> {
    let now = super::quota::now();
    let windows = super::quota::shown(
        &super::state::lock(&view.ya_cli.live).quota,
        view.chrome.model_provider.as_deref(),
        now,
    );
    let rows = super::quota::rows(&windows, now, theme, INNER);
    if rows.is_empty() {
        return Vec::new();
    }
    vec![Block { rows, drop: 0 }]
}

/// The session's age: `12 min`, `1 h 5 min`, `2 d 3 h`.
fn session_age(created_ms: u64) -> Option<String> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_millis() as u64;
    let minutes = now.checked_sub(created_ms)? / 60_000;
    Some(if minutes < 60 {
        format!("{minutes} min")
    } else if minutes < 24 * 60 {
        format!("{} h {} min", minutes / 60, minutes % 60)
    } else {
        format!("{} d {} h", minutes / (24 * 60), minutes / 60 % 24)
    })
}

fn edited_group(view: &AgentView, theme: &Theme) -> Vec<Block> {
    let edited = &view.ya_cli.edited;
    if edited.files.is_empty() {
        return Vec::new();
    }
    let title = if edited.since_resume {
        "Edited since resume"
    } else {
        "Edited"
    };
    let files = edited.files.len();
    let mut rows = vec![split(
        vec![Span::raw(title)],
        vec![Span::raw(if files == 1 {
            "1 file".to_string()
        } else {
            format!("{files} files")
        })],
    )];
    let cwd = view.chrome.cwd.trim_end_matches('/');
    for (path, added, removed) in edited.files.iter().take(FILES) {
        let path = path
            .strip_prefix(cwd)
            .and_then(|rest| rest.strip_prefix('/'))
            .filter(|_| !cwd.is_empty())
            .unwrap_or(path);
        let right = vec![
            theme.fg_span(ThemeColor::ToolDiffAdded, format!("+{added}")),
            Span::raw(" "),
            theme.fg_span(ThemeColor::ToolDiffRemoved, format!("-{removed}")),
        ];
        let room = INNER.saturating_sub(line_width(&right) + 1);
        rows.push(split(
            vec![theme.fg_span(ThemeColor::Muted, tail(path, room))],
            right,
        ));
    }
    if files > FILES {
        rows.push(vec![
            theme.fg_span(ThemeColor::Muted, format!("{} more", files - FILES))
        ]);
    }
    vec![Block { rows, drop: 2 }]
}

/// The end of `path` in `room` columns, an ellipsis in front when it is cut.
fn tail(path: &str, room: usize) -> String {
    if str_width(path) <= room {
        return path.to_string();
    }
    let mark = super::glyphs::ellipsis();
    let mut kept: Vec<char> = Vec::new();
    let mut used = str_width(mark);
    for c in path.chars().rev() {
        let width = str_width(c.encode_utf8(&mut [0; 4]));
        if used + width > room {
            break;
        }
        used += width;
        kept.push(c);
    }
    let mut out = mark.to_string();
    out.extend(kept.into_iter().rev());
    out
}

fn kernel_group(state: &State, theme: &Theme) -> Vec<Block> {
    let mut rows = Vec::new();
    for (label, ports) in state.listening() {
        let ports: Vec<String> = ports.iter().map(|port| format!(":{port}")).collect();
        rows.push(split(
            vec![Span::raw("Server")],
            vec![theme.fg_span(ThemeColor::Accent, format!("{label} {}", ports.join(" ")))],
        ));
    }
    if let Some(count) = state.variables().filter(|count| *count > 0) {
        let text = if count == 1 {
            "1 variable".to_string()
        } else {
            format!("{count} variables")
        };
        rows.push(split(vec![Span::raw("Python")], vec![Span::raw(text)]));
    }
    if rows.is_empty() {
        return Vec::new();
    }
    vec![Block { rows, drop: 1 }]
}

//! yusAgent (YA-10, ticket 56, PR 4): the home screen (`Accueil` mock-up) and the onboarding's
//! wake.
//!
//! - Shown on a conversation not yet begun (no message, no cost, no finished turn), outside the
//!   onboarding and the screens that hide the panel. A session already under way keeps its
//!   measures (panel or line):
//!   Uydu 34 x 30 at rest, « yusAgent », the folder and its branch, the input in the middle (« What
//!   are we building? »), under it the model and the mode, « Recent » (the folder's last three
//!   saved sessions, display only), the keys' line at the bottom. No side panel. The top bar stays.
//! - [`frame`] composes it around `render_frame` (untouched): a first compose measures the dock,
//!   the second runs at the height that puts the input in the middle, then « Recent » and the keys
//!   go under it. The rows above the conversation ([`top`]) carry the blank rows that centre the
//!   block. The cursor and the clicks keep their rows: everything added is below the frame.
//! - Too short for the drawing, or without pixels (`glyphs`): Uydu on one line. Shorter still:
//!   the frame as it is, without « Recent » nor the keys.
//! - Outside [`frame`] (headless dumps, the exit's transcript): the upstream splash.
//! - The onboarding ([`onboarding_tick`]): its background stays still; it wakes on time only for a
//!   headless barrier's deadline.

use std::cell::Cell;
use std::time::Duration;

use ratatui::style::Modifier;
use serde_json::Value;

use super::glyphs;
use super::state::lock;
use super::uydu::{self, Face, Size};
use crate::chrome::ChromeState;
use crate::theme::{Theme, ThemeColor};
use crate::view::AgentView;
use crate::width::{line_width, str_width, truncate_line};
use crate::{Line, Span};

/// The input's placeholder on the home screen.
pub(crate) const PLACEHOLDER: &str = "What are we building?";
/// The input's placeholder elsewhere (PR 1).
pub(crate) const ASK: &str = "Ask yusAgent";
/// The saved sessions « Recent » lists.
pub(crate) const RECENT: usize = 3;
/// The left margin of « Recent ».
const MARGIN: usize = 2;
/// The onboarding's former frame rate, kept for a headless barrier's deadline.
const BARRIER_TICK: Duration = Duration::from_millis(120);

/// The rows above the conversation, set by [`frame`] before each compose.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Layout {
    /// Blank rows above the block.
    pub(crate) pad: usize,
    /// Uydu on one line.
    pub(crate) compact: bool,
}

/// A saved session of the folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Recent {
    pub(crate) title: String,
    /// Unix milliseconds of its last change.
    pub(crate) modified_ms: Option<i64>,
}

thread_local! {
    /// Set while [`frame`] composes: the top rows, the placeholder and the line change.
    static DRAWING: Cell<bool> = const { Cell::new(false) };
}

/// Whether the home screen is being composed.
#[must_use]
pub(crate) fn drawing() -> bool {
    DRAWING.with(Cell::get)
}

struct Drawing;

impl Drawing {
    fn start() -> Self {
        DRAWING.with(|drawing| drawing.set(true));
        Self
    }
}

impl Drop for Drawing {
    fn drop(&mut self) {
        DRAWING.with(|drawing| drawing.set(false));
    }
}

/// Whether `view` shows the home screen.
#[must_use]
pub(crate) fn shown(view: &AgentView) -> bool {
    super::ENABLED
        && view.onboarding.is_none()
        && view.chat.is_empty()
        && !view.splash_suppressed
        && view.chrome.cost_usd.is_none_or(|cost| cost <= 0.0)
        && view.ya_cli.outcome == super::state::Outcome::None
        && !super::panel::covered(view)
}

/// The input's placeholder.
#[must_use]
pub(crate) fn placeholder() -> &'static str {
    if drawing() {
        PLACEHOLDER
    } else {
        ASK
    }
}

/// The rows above the conversation: the home screen's while [`frame`] composes, else `splash`.
#[must_use]
pub(crate) fn top(
    view: &AgentView,
    width: usize,
    splash: fn(&ChromeState, &Theme, usize) -> Vec<Line>,
) -> Vec<Line> {
    if !drawing() {
        return splash(&view.chrome, &view.theme, width);
    }
    let layout = view.ya_cli.welcome;
    let mut rows: Vec<Line> = vec![Vec::new(); layout.pad];
    rows.extend(header(view, width, layout.compact));
    rows
}

/// Uydu, the name, the folder and its branch, then a blank row.
#[must_use]
pub(crate) fn header(view: &AgentView, width: usize, compact: bool) -> Vec<Line> {
    let theme = &view.theme;
    let name = Span::styled(
        "yusAgent".to_string(),
        theme
            .fg_style(ThemeColor::Text)
            .add_modifier(Modifier::BOLD),
    );
    let mut rows: Vec<Line> = Vec::new();
    if compact {
        let face = uydu::face_line(Face::Working, glyphs::ascii());
        rows.push(centered(
            vec![
                theme.fg_span(ThemeColor::Accent, face),
                Span::raw("  "),
                name,
            ],
            width,
        ));
    } else {
        let indent = width.saturating_sub(Size::Welcome.width()) / 2;
        for cells in uydu::render(Face::Working, 0, Size::Welcome, theme, None) {
            let mut row = vec![Span::raw(" ".repeat(indent))];
            row.extend(cells);
            rows.push(row);
        }
        rows.push(Vec::new());
        rows.push(centered(vec![name], width));
    }
    let cwd = &view.chrome.cwd;
    let mut place = vec![theme.fg_span(ThemeColor::Muted, super::top_bar::display_path(cwd))];
    if let Some(branch) = super::top_bar::cached_branch(cwd) {
        place.push(Span::raw("  "));
        place.push(theme.fg_span(ThemeColor::Dim, branch));
    }
    rows.push(centered(place, width));
    rows.push(Vec::new());
    rows
}

/// The rows of the home screen's header.
#[must_use]
pub(crate) fn header_rows(compact: bool) -> usize {
    if compact {
        3
    } else {
        Size::Welcome.rows() + 4
    }
}

/// The sessions of one `list_saved_sessions` answer that « Recent » lists: with messages, not
/// `current`, newest first as the daemon sends them.
#[must_use]
pub(crate) fn recent_from(data: &Value, current: &[String]) -> Vec<Recent> {
    data.get("sessions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|session| {
            session
                .get("messageCount")
                .and_then(Value::as_u64)
                .unwrap_or(0)
                > 0
        })
        .filter(|session| {
            session
                .get("sessionId")
                .and_then(Value::as_str)
                .is_none_or(|id| !current.iter().any(|current| current == id))
        })
        .map(|session| Recent {
            title: crate::agents_view_forest::session_title(session),
            modified_ms: session
                .get("modified")
                .and_then(Value::as_str)
                .and_then(crate::agents_view_state::iso_to_unix_ms),
        })
        .collect()
}

/// « Recent »: a blank row, the label, then one row per session, its age on the right.
#[must_use]
pub(crate) fn recent_rows(
    recent: &[Recent],
    theme: &Theme,
    width: usize,
    now_ms: i64,
) -> Vec<Line> {
    if recent.is_empty() {
        return Vec::new();
    }
    let room = width.saturating_sub(2 * MARGIN);
    let mut rows: Vec<Line> = vec![
        Vec::new(),
        vec![
            Span::raw(" ".repeat(MARGIN)),
            theme.fg_span(ThemeColor::Muted, "Recent"),
        ],
    ];
    for session in recent.iter().take(RECENT) {
        let age = session
            .modified_ms
            .map(|modified| age(now_ms - modified))
            .unwrap_or_default();
        let age_width = str_width(&age);
        let title_room = room.saturating_sub(age_width + usize::from(age_width > 0) + 1);
        let title = truncate_line(
            &vec![theme.fg_span(ThemeColor::Text, session.title.clone())],
            title_room,
            glyphs::ellipsis(),
        );
        let fill = room.saturating_sub(line_width(&title) + age_width);
        let mut row = vec![Span::raw(" ".repeat(MARGIN))];
        row.extend(title);
        row.push(Span::raw(" ".repeat(fill)));
        row.push(theme.fg_span(ThemeColor::Muted, age));
        rows.push(row);
    }
    rows
}

/// How long ago: `12 min ago`, `3 h ago`, `yesterday`, `4 days ago`; `now` under a minute.
#[must_use]
pub(crate) fn age(ago_ms: i64) -> String {
    let minutes = ago_ms.max(0) / 60_000;
    match minutes {
        0 => "now".to_string(),
        1..=59 => format!("{minutes} min ago"),
        60..=1_439 => format!("{} h ago", minutes / 60),
        1_440..=2_879 => "yesterday".to_string(),
        _ => format!("{} days ago", minutes / 1_440),
    }
}

/// The keys' line: `/ commands  @ files  ctrl+o detail  ← manage  /panel measures`, centred; the
/// last items go first when the width runs short.
#[must_use]
pub(crate) fn keys_row(view: &AgentView, width: usize) -> Line {
    let theme = &view.theme;
    let kb = view.editor.keybindings();
    let key = |id: &str| {
        kb.first_key(id)
            .map(|key| crate::keybindings::format_key_text(&key))
    };
    let mut items: Vec<(String, &str)> =
        vec![("/".to_string(), "commands"), ("@".to_string(), "files")];
    if let Some(expand) = key("app.tools.expand") {
        items.push((expand, "detail"));
    }
    if let Some(manage) = key("app.agents.back") {
        items.push((manage, "manage"));
    }
    items.push(("/panel".to_string(), "measures"));
    let build = |items: &[(String, &str)]| -> Line {
        let mut row: Line = Vec::new();
        for (index, (key, label)) in items.iter().enumerate() {
            if index > 0 {
                row.push(Span::raw("     "));
            }
            row.push(theme.fg_span(ThemeColor::Text, key.clone()));
            row.push(Span::raw(" "));
            row.push(theme.fg_span(ThemeColor::Muted, (*label).to_string()));
        }
        row
    };
    let mut count = items.len();
    while count > 1 && line_width(&build(&items[..count])) > width {
        count -= 1;
    }
    centered(build(&items[..count]), width)
}

/// The frame of the home screen, `height` rows.
pub(crate) fn frame(view: &mut AgentView, width: usize, height: usize) -> Vec<Line> {
    let _drawing = Drawing::start();
    let now_ms = super::quota::now() * 1000;
    let recent = lock(&view.ya_cli.live).recent.clone();
    let below = recent_rows(&recent, &view.theme, width, now_ms);
    let keys = keys_row(view, width);
    view.ya_cli.welcome = Layout {
        pad: 0,
        compact: true,
    };
    let measured = view.render_frame(width, height);
    let dock = measured.len().saturating_sub(1 + view.window_rows);
    // The top bar, the dock, « Recent », a blank row and the keys.
    let fixed = 1 + dock + below.len() + 2;
    let full = header_rows(false);
    let compact = !glyphs::pixels() || fixed + full > height;
    let header = header_rows(compact);
    if fixed + header > height {
        return measured;
    }
    let pad = (height - fixed - header) / 2;
    view.ya_cli.welcome = Layout { pad, compact };
    let mut frame = view.render_frame(width, 1 + pad + header + dock);
    frame.extend(below);
    frame.resize(height.saturating_sub(1), Vec::new());
    frame.push(keys);
    frame
}

/// The onboarding's timed wake: a headless barrier's deadline only; its background never moves.
pub(crate) async fn onboarding_tick(barrier: bool) {
    if barrier {
        tokio::time::sleep(BARRIER_TICK).await;
    } else {
        std::future::pending::<()>().await;
    }
}

/// `line` in the middle of `width` columns.
fn centered(line: Line, width: usize) -> Line {
    let used = line_width(&line);
    if used >= width {
        return truncate_line(&line, width, glyphs::ellipsis());
    }
    let mut row = vec![Span::raw(" ".repeat((width - used) / 2))];
    row.extend(line);
    row
}

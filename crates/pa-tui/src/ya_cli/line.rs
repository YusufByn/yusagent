//! The line under the input (direction C, the `Ligne` mock-up), where the old tray was.
//!
//! - Left: the auto mode without a sandbox (ticket 20, decision D4), or the tray override while it
//!   is set, and a sub-session's depth. The `← manage` hint is gone; its key is unchanged.
//! - Right: the context of the last request (its input, cache included, over the model's window),
//!   the share of that input read from the cache, the session's cost. The extension's definitions
//!   (`extensions/vscode/src/ya/usage.ts`, answers 3 a and 3 c). After a compaction the context and
//!   the cache are unknown until the next request. A provider that never returns the cache shows no
//!   share. Nothing known, nothing shown.
//! - The current provider's plan (PR 3): « plan N% » after the cache.
//! - Narrow: the cache goes first, then the plan, then the gauge, then the cost, then the context.
//! - Beside the side panel (PR 2, `Main` mock-up) and on the home screen (PR 4): the model and its
//!   effort on the left, the mode on the right, no measure (they are in the panel).
//! - Without the panel (PR 4, answer 3): Uydu on one line and its word on the left, then the mode.
//!   When room runs out, the measures go first, then Uydu; the mode goes last.

use super::theme::{DARK, LIGHT};
use crate::chrome::ChromeState;
use crate::theme::{rgb_to_256, ColorMode, Theme, ThemeColor};
use crate::width::line_width;
use crate::{Line, Span};
use ratatui::style::{Color, Style};
use serde_json::Value;

/// The providers whose replies never carry the cache, as in the daemon's ACP frame
/// (`crates/pa-daemon/src/acp/ya_usage.rs`).
pub(super) const NO_CACHE_PROVIDERS: &[&str] = &["mistral"];
const GAUGE_CELLS: usize = 8;
const BETWEEN: &str = "   ";
/// The narrowest gap between the left side and the measures.
const MIN_GAP: usize = 2;

/// The last request's input, as its reply reported it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Usage {
    last: Option<Request>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Request {
    /// `input` + `cacheRead` + `cacheWrite`.
    sent: u64,
    cache_read: u64,
    /// Whether the provider reports the cache at all.
    cache: bool,
}

impl Usage {
    /// A finished assistant reply. One without any input (stopped before the request was counted)
    /// changes nothing. Whether it counted.
    pub(crate) fn record(&mut self, message: &Value) -> bool {
        let Some(usage) = message.get("usage") else {
            return false;
        };
        let count = |key: &str| usage.get(key).and_then(Value::as_u64).unwrap_or(0);
        let cache_read = count("cacheRead");
        let sent = count("input") + cache_read + count("cacheWrite");
        if sent == 0 {
            return false;
        }
        let provider = message
            .get("provider")
            .and_then(Value::as_str)
            .unwrap_or_default();
        self.last = Some(Request {
            sent,
            cache_read,
            cache: !NO_CACHE_PROVIDERS.contains(&provider),
        });
        true
    }

    /// The share of the last request read from the cache, in whole percent rounded down (the
    /// extension's `usage.ts`); `None` for a provider without a cache.
    #[must_use]
    pub(crate) fn cache_share(&self) -> Option<u64> {
        let last = self.last.filter(|last| last.cache)?;
        Some(last.cache_read * 100 / last.sent)
    }

    /// The input of the last request, cache included.
    #[must_use]
    pub(crate) fn sent(&self) -> Option<u64> {
        self.last.map(|last| last.sent)
    }

    /// A compaction happened: the context is unknown until the next request.
    pub(crate) fn compacted(&mut self) {
        self.last = None;
    }
}

/// The line of the view: its measures and the current provider's plan (PR 3).
#[must_use]
pub(crate) fn render_state(
    chrome: &ChromeState,
    state: &super::State,
    theme: &Theme,
    width: usize,
) -> Line {
    let windows = super::quota::shown(
        &super::state::lock(&state.live).quota,
        chrome.model_provider.as_deref(),
        super::quota::now(),
    );
    render_full(
        chrome,
        &state.usage,
        super::quota::plan(&windows, theme),
        Some(&state.uydu),
        theme,
        width,
    )
}

/// The line without a plan (the tests of PR 1 and 2).
#[cfg(test)]
#[must_use]
pub(crate) fn render(chrome: &ChromeState, usage: &Usage, theme: &Theme, width: usize) -> Line {
    render_with(chrome, usage, None, theme, width)
}

/// The line with « plan N% » when there is a plan, without Uydu (the tests of PR 1 to 3).
#[cfg(test)]
#[must_use]
pub(crate) fn render_with(
    chrome: &ChromeState,
    usage: &Usage,
    plan: Option<Line>,
    theme: &Theme,
    width: usize,
) -> Line {
    render_full(chrome, usage, plan, None, theme, width)
}

/// The line, Uydu on the left when `uydu` is given.
fn render_full(
    chrome: &ChromeState,
    usage: &Usage,
    plan: Option<Line>,
    uydu: Option<&super::uydu::Status>,
    theme: &Theme,
    width: usize,
) -> Line {
    if super::panel::drawn() || super::welcome::drawing() {
        return beside_panel(chrome, theme, width);
    }
    let mode = left_side(chrome, theme);
    let left = match uydu.map(|status| with_uydu(status, &mode, theme)) {
        Some(left) if line_width(&left) < width => left,
        _ => mode,
    };
    let left_width = line_width(&left);
    let mut measures = Measures::new(chrome, usage, theme);
    measures.plan = plan;
    let right = measures
        .choices()
        .into_iter()
        .find(|right| right.is_empty() || left_width + MIN_GAP + line_width(right) < width)
        .unwrap_or_default();
    if left_width >= width {
        return crate::width::truncate_line(&left, width, super::glyphs::ellipsis());
    }
    let mut line = left;
    let right_width = if right.is_empty() {
        0
    } else {
        line_width(&right) + 1
    };
    line.push(Span::raw(
        " ".repeat(width.saturating_sub(left_width + right_width)),
    ));
    if !right.is_empty() {
        line.extend(right);
        line.push(Span::raw(" "));
    }
    line
}

/// With the side panel (PR 2, `Main` mock-up): the model and its effort on the left, the mode on the
/// right; the measures are in the panel.
fn beside_panel(chrome: &ChromeState, theme: &Theme, width: usize) -> Line {
    let muted = theme.fg_style(ThemeColor::Muted);
    let mut left: Line = vec![Span::raw(" ")];
    if let Some(label) = &chrome.tray_override {
        left.push(Span::styled(label.clone(), muted));
    } else if let Some(model) = super::top_bar::model_label(chrome) {
        left.push(theme.fg_span(ThemeColor::Dim, model));
    }
    let mut right: Line = Vec::new();
    if chrome.ya_auto_no_sandbox && chrome.tray_override.is_none() {
        right.push(theme.fg_span(ThemeColor::Warning, crate::ya_permission_panel::AUTO_BADGE));
    }
    if let Some(depth) = chrome.tray_depth.filter(|depth| *depth > 0) {
        if !right.is_empty() {
            right.push(Span::raw("  "));
        }
        right.push(Span::styled(format!("depth {depth}"), muted));
    }
    if !right.is_empty() {
        right.push(Span::raw(" "));
    }
    let right_width = line_width(&right);
    if line_width(&left) + right_width + MIN_GAP > width {
        right.clear();
    }
    let left = crate::width::truncate_line(&left, width, super::glyphs::ellipsis());
    let fill = width.saturating_sub(line_width(&left) + line_width(&right));
    let mut line = left;
    line.push(Span::raw(" ".repeat(fill)));
    line.extend(right);
    line
}

/// Uydu's face and word, then `mode` (from [`left_side`]).
fn with_uydu(status: &super::uydu::Status, mode: &[Span], theme: &Theme) -> Line {
    let face = super::uydu::face_line(status.face, super::glyphs::ascii());
    let mut left: Line = vec![Span::raw(" "), theme.fg_span(ThemeColor::Accent, face)];
    if let Some((word, color)) = status.word {
        left.push(Span::raw(" "));
        left.push(theme.fg_span(color, word));
    }
    if mode.len() > 1 {
        left.push(Span::raw(" "));
        left.extend(mode.iter().cloned());
    }
    left
}

fn left_side(chrome: &ChromeState, theme: &Theme) -> Line {
    let muted = theme.fg_style(ThemeColor::Muted);
    let mut left: Line = vec![Span::raw(" ")];
    if let Some(label) = &chrome.tray_override {
        left.push(Span::styled(label.clone(), muted));
        return left;
    }
    if chrome.ya_auto_no_sandbox {
        left.push(theme.fg_span(ThemeColor::Warning, crate::ya_permission_panel::AUTO_BADGE));
    }
    if let Some(depth) = chrome.tray_depth.filter(|depth| *depth > 0) {
        if left.len() > 1 {
            left.push(Span::raw("  "));
        }
        left.push(Span::styled(format!("depth {depth}"), muted));
    }
    left
}

/// The measures, each in its long and short form.
struct Measures {
    context: Option<(Line, Line)>,
    cache: Option<Line>,
    /// « plan N% » (PR 3): after the cache, the second to go.
    plan: Option<Line>,
    cost: Option<Line>,
}

impl Measures {
    fn new(chrome: &ChromeState, usage: &Usage, theme: &Theme) -> Self {
        let dim = theme.fg_style(ThemeColor::Dim);
        let text = theme.fg_style(ThemeColor::Text);
        let window = chrome
            .context
            .map(|context| context.context_window)
            .filter(|window| *window > 0);
        let context = usage.last.map(|last| {
            let label = Span::styled("context ", dim);
            let Some(window) = window else {
                let count = crate::chrome::format_token_count(last.sent);
                let line = vec![label, Span::styled(count, text)];
                return (line.clone(), line);
            };
            let share = (last.sent as f64 / window as f64).min(1.0);
            let percent = format!("{}%", (share * 100.0).round() as u64);
            let full = ((share * GAUGE_CELLS as f64).round() as usize).min(GAUGE_CELLS);
            let mut long = vec![label.clone()];
            if full > 0 {
                long.push(Span::styled(
                    super::glyphs::rule_full().repeat(full),
                    gauge_full(theme),
                ));
            }
            if full < GAUGE_CELLS {
                long.push(theme.fg_span(
                    ThemeColor::BorderMuted,
                    super::glyphs::rule().repeat(GAUGE_CELLS - full),
                ));
            }
            long.push(Span::styled(format!(" {percent}"), text));
            (long, vec![label, Span::styled(percent, text)])
        });
        let cache = usage.last.filter(|last| last.cache).map(|last| {
            let percent = (last.cache_read as f64 / last.sent as f64 * 100.0 + 1e-9).floor();
            vec![
                Span::styled("cache ", dim),
                theme.fg_span(ThemeColor::Success, format!("{}%", percent as u64)),
            ]
        });
        let cost = chrome
            .cost_usd
            .filter(|cost| *cost >= 0.0)
            .map(|cost| vec![Span::styled(format!("${cost:.2}"), text)]);
        Self {
            context,
            cache,
            plan: None,
            cost,
        }
    }

    /// The right side, from the widest to nothing.
    fn choices(&self) -> Vec<Line> {
        let long = self.context.as_ref().map(|(long, _)| long);
        let short = self.context.as_ref().map(|(_, short)| short);
        let plan = self.plan.as_ref();
        let steps = [
            [long, self.cache.as_ref(), plan, self.cost.as_ref()],
            [long, None, plan, self.cost.as_ref()],
            [long, None, None, self.cost.as_ref()],
            [short, None, None, self.cost.as_ref()],
            [short, None, None, None],
            [None, None, None, None],
        ];
        steps
            .iter()
            .map(|parts| {
                let mut line: Line = Vec::new();
                for part in parts.iter().flatten() {
                    if !line.is_empty() {
                        line.push(Span::raw(BETWEEN));
                    }
                    line.extend(part.iter().cloned());
                }
                line
            })
            .collect()
    }
}

/// The full part of a gauge: the README's color in the two themes, the accent elsewhere.
pub(super) fn gauge_full(theme: &Theme) -> Style {
    let rgb = match theme.name.as_str() {
        DARK => (0x5c, 0x6f, 0xa3),
        LIGHT => (0x8e, 0x9b, 0xe6),
        _ => return theme.fg_style(ThemeColor::Accent),
    };
    let color = match theme.mode {
        ColorMode::TrueColor => Color::Rgb(rgb.0, rgb.1, rgb.2),
        ColorMode::Color256 => Color::Indexed(rgb_to_256(rgb)),
    };
    Style::default().fg(color)
}

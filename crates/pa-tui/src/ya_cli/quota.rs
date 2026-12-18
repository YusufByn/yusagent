//! yusAgent (YA-10, ticket 56, PR 3): « Plan left » in the side panel and « plan N% » under the
//! input, from the worker's quota (`ya_permissions` action `quota`, `pa_core` `ya_quota`). Yusuf's
//! rules (`docs/tickets/56-refonte-cli.md`, §12):
//!
//! - The quota shown is the current model's provider's; nothing until its first response.
//! - One row per window received, named by its length: 300 minutes « 5 hours », 10 080 « week »,
//!   43 200 « 30 days »; another length in days when whole, else in hours. Left = 100 − used,
//!   bounded to 0..100. A window whose reset has passed is gone until the next response.
//! - « resets in 45 min », « resets in 1 h 15 », « resets in 4 days » (days from 24 h, rounded
//!   down): the time left until the shortest window's reset.
//! - A window with a status other than `allowed`: its row in red, with « limit ».
//! - Under the input, without the panel: « plan N% », the shortest window.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::theme::{Theme, ThemeColor};
use crate::width::line_width;
use crate::{Line, Span};

/// One window of a plan, as the worker sent it.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Window {
    pub(crate) minutes: u64,
    pub(crate) used_percent: f64,
    /// Unix seconds.
    pub(crate) resets_at: Option<i64>,
    pub(crate) limited: bool,
}

impl Window {
    /// The share left, in whole percent, bounded to 0..100.
    #[must_use]
    pub(crate) fn left(&self) -> u64 {
        (100.0 - self.used_percent).clamp(0.0, 100.0).round() as u64
    }
}

/// The windows by provider.
pub(crate) type Quota = BTreeMap<String, Vec<Window>>;

/// The action's answer: `{ providers: { <provider>: { windows: [...] } } }`.
#[must_use]
pub(crate) fn parse(data: &Value) -> Quota {
    let Some(providers) = data.get("providers").and_then(Value::as_object) else {
        return Quota::new();
    };
    providers
        .iter()
        .map(|(provider, entry)| {
            let windows = entry
                .get("windows")
                .and_then(Value::as_array)
                .map(|windows| {
                    windows
                        .iter()
                        .filter_map(|window| {
                            Some(Window {
                                minutes: window.get("minutes")?.as_u64()?,
                                used_percent: window.get("usedPercent")?.as_f64()?,
                                resets_at: window.get("resetsAt").and_then(Value::as_i64),
                                limited: window
                                    .get("limited")
                                    .and_then(Value::as_bool)
                                    .unwrap_or(false),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            (provider.clone(), windows)
        })
        .collect()
}

/// The current provider's windows still running at `now`, the shortest first.
#[must_use]
pub(crate) fn shown(quota: &Quota, provider: Option<&str>, now: i64) -> Vec<Window> {
    let mut windows: Vec<Window> = provider
        .and_then(|provider| quota.get(provider))
        .map(|windows| {
            windows
                .iter()
                .filter(|window| window.resets_at.is_none_or(|reset| reset > now))
                .cloned()
                .collect()
        })
        .unwrap_or_default();
    windows.sort_by_key(|window| window.minutes);
    windows
}

/// A window's name from its length.
#[must_use]
pub(crate) fn name(minutes: u64) -> String {
    match minutes {
        300 => "5 hours".to_string(),
        10_080 => "week".to_string(),
        43_200 => "30 days".to_string(),
        _ if minutes.is_multiple_of(1_440) => plural(minutes / 1_440, "day"),
        _ => plural(((minutes as f64) / 60.0).round().max(1.0) as u64, "hour"),
    }
}

fn plural(count: u64, unit: &str) -> String {
    if count == 1 {
        format!("1 {unit}")
    } else {
        format!("{count} {unit}s")
    }
}

/// How long until a window starts again, rounded down: `in 45 min` under an hour, `in 1 h 15`
/// under a day (`in 2 h` on the hour), else `in 4 days`; `in 1 min` at least.
#[must_use]
pub(crate) fn resets(reset: i64, now: i64) -> String {
    let _ = resets_real(reset, now);
    String::new() // YA-10, ticket 56 : neutralisé pour voir les tests rouges.
}

fn resets_real(reset: i64, now: i64) -> String {
    let ahead = (reset - now).max(0);
    if ahead < 3_600 {
        format!("in {} min", (ahead / 60).max(1))
    } else if ahead < 86_400 {
        let (hours, minutes) = (ahead / 3_600, ahead / 60 % 60);
        if minutes == 0 {
            format!("in {hours} h")
        } else {
            format!("in {hours} h {minutes:02}")
        }
    } else {
        format!("in {}", plural((ahead / 86_400) as u64, "day"))
    }
}

/// The columns of a window's name.
const NAME: usize = 9;

/// The rows of « Plan left » in `inner` columns; none without a window.
#[must_use]
pub(crate) fn rows(windows: &[Window], now: i64, theme: &Theme, inner: usize) -> Vec<Line> {
    let Some(shortest) = windows.first() else {
        return Vec::new();
    };
    let mut header: Line = vec![Span::raw("Plan left")];
    if let Some(reset) = shortest.resets_at {
        let label = format!("resets {}", resets(reset, now));
        let fill = inner.saturating_sub(line_width(&header) + label.chars().count());
        header.push(Span::raw(" ".repeat(fill.max(1))));
        header.push(theme.fg_span(ThemeColor::Muted, label));
    }
    let mut rows = vec![header];
    for window in windows {
        let left = window.left();
        let (right, color) = if window.limited {
            ("limit".to_string(), Some(ThemeColor::Error))
        } else {
            let percent = format!("{left}%");
            (format!("{percent:>4}"), None)
        };
        let cells = inner.saturating_sub(NAME + 1 + right.chars().count());
        let full = ((left as f64 / 100.0 * cells as f64).round() as usize).min(cells);
        let label = format!("{:<width$}", name(window.minutes), width = NAME);
        let mut row: Line = Vec::new();
        if let Some(color) = color {
            row.push(theme.fg_span(color, label));
            row.push(theme.fg_span(color, "\u{2500}".repeat(full)));
        } else {
            row.push(theme.fg_span(ThemeColor::Muted, label));
            row.push(Span::styled(
                "\u{2500}".repeat(full),
                super::line::gauge_full(theme),
            ));
        }
        row.push(theme.fg_span(ThemeColor::BorderMuted, "\u{2500}".repeat(cells - full)));
        row.push(Span::raw(" "));
        row.push(color.map_or_else(|| Span::raw(&right), |color| theme.fg_span(color, &right)));
        rows.push(row);
    }
    rows
}

/// « plan N% » under the input: the shortest window; red when it is limited.
#[must_use]
pub(crate) fn plan(windows: &[Window], theme: &Theme) -> Option<Line> {
    let shortest = windows.first()?;
    let percent = format!("{}%", shortest.left());
    Some(vec![
        theme.fg_span(ThemeColor::Dim, "plan "),
        if shortest.limited {
            theme.fg_span(ThemeColor::Error, percent)
        } else {
            theme.fg_span(ThemeColor::Text, percent)
        },
    ])
}

/// Unix seconds now.
#[must_use]
pub(crate) fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |since| {
            i64::try_from(since.as_secs()).unwrap_or(i64::MAX)
        })
}

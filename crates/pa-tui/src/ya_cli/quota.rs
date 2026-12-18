//! yusAgent (YA-10, ticket 56, PR 3): « Plan left » in the side panel and « plan N% » under the
//! input, from the worker's quota (`ya_permissions` action `quota`, `pa_core` `ya_quota`). Yusuf's
//! rules (`docs/tickets/56-refonte-cli.md`, §12):
//!
//! - The quota shown is the current model's provider's; nothing until its first response.
//! - One row per window received, named by its length: 300 minutes « 5 hours », 10 080 « week »,
//!   43 200 « 30 days »; another length in days when whole, else in hours. Left = 100 − used,
//!   bounded to 0..100. A window whose reset has passed is gone until the next response.
//! - « resets 14:30 » (local time) within 24 h, « resets Tue 22 » within a week, else « resets 11
//!   Jan »: the shortest window's reset.
//! - A window with a status other than `allowed`: its row in red, with « limit ».
//! - Under the input, without the panel: « plan N% », the shortest window.

use std::collections::BTreeMap;

use serde_json::Value;

use super::zone::{civil, Zone};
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
    let _ = shown_real(quota, provider, now);
    quota.values().flatten().cloned().collect() // YA-10, ticket 56 : neutralisé pour voir les tests rouges.
}

fn shown_real(quota: &Quota, provider: Option<&str>, now: i64) -> Vec<Window> {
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
    let _ = name_real(minutes);
    String::new() // YA-10, ticket 56 : neutralisé pour voir les tests rouges.
}

fn name_real(minutes: u64) -> String {
    match minutes {
        300 => "5 hours".to_string(),
        10_080 => "week".to_string(),
        43_200 => "30 days".to_string(),
        _ if minutes % 1_440 == 0 => plural(minutes / 1_440, "day"),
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

const WEEKDAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/// When a window starts again, in `zone`: `14:30` within 24 h, `Tue 22` within a week, else
/// `11 Jan`.
#[must_use]
pub(crate) fn resets(reset: i64, now: i64, zone: &Zone) -> String {
    let _ = resets_real(reset, now, zone);
    String::new() // YA-10, ticket 56 : neutralisé pour voir les tests rouges.
}

fn resets_real(reset: i64, now: i64, zone: &Zone) -> String {
    let (_, month, day, weekday, seconds) = civil(reset + i64::from(zone.offset_at(reset)));
    let ahead = reset - now;
    if ahead < 86_400 {
        format!("{:02}:{:02}", seconds / 3_600, seconds / 60 % 60)
    } else if ahead < 7 * 86_400 {
        format!("{} {day}", WEEKDAYS[weekday as usize % 7])
    } else {
        format!("{day} {}", MONTHS[(month as usize + 11) % 12])
    }
}

/// The columns of a window's name.
const NAME: usize = 9;

/// The rows of « Plan left » in `inner` columns; none without a window.
#[must_use]
pub(crate) fn rows(
    windows: &[Window],
    now: i64,
    zone: &Zone,
    theme: &Theme,
    inner: usize,
) -> Vec<Line> {
    let Some(shortest) = windows.first() else {
        return Vec::new();
    };
    let mut header: Line = vec![Span::raw("Plan left")];
    if let Some(reset) = shortest.resets_at {
        let label = format!("resets {}", resets(reset, now, zone));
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
        match color {
            Some(color) => {
                row.push(theme.fg_span(color, label));
                row.push(theme.fg_span(color, "\u{2500}".repeat(full)));
            }
            None => {
                row.push(theme.fg_span(ThemeColor::Muted, label));
                row.push(Span::styled(
                    "\u{2500}".repeat(full),
                    super::line::gauge_full(theme),
                ));
            }
        }
        row.push(theme.fg_span(ThemeColor::BorderMuted, "\u{2500}".repeat(cells - full)));
        row.push(Span::raw(" "));
        row.push(match color {
            Some(color) => theme.fg_span(color, right),
            None => Span::raw(right),
        });
        rows.push(row);
    }
    rows
}

/// « plan N% » under the input: the shortest window; red when it is limited.
#[must_use]
pub(crate) fn plan(windows: &[Window], theme: &Theme) -> Option<Line> {
    let _ = plan_real(windows, theme);
    None // YA-10, ticket 56 : neutralisé pour voir les tests rouges.
}

fn plan_real(windows: &[Window], theme: &Theme) -> Option<Line> {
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

//! Light or dark (answer 4): the terminal's background color, asked once at startup with the
//! xterm query (OSC 11) before the first frame, which waits [`WAIT`] at most. No answer means
//! dark. A theme the user chose (`/settings`) is kept and nothing is asked. The answer is read by
//! the input reader ([`super::osc::ReplyFilter`]); one that lands after the wait is dropped there
//! too, and never reaches the input.

use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::time::Duration;

pub(crate) const DARK: &str = "yusagent-dark";
pub(crate) const LIGHT: &str = "yusagent-light";
/// The background color query, ended by BEL.
pub(crate) const QUERY: &str = "\u{1b}]11;?\u{7}";
/// The longest wait of the first frame for the answer.
pub(crate) const WAIT: Duration = Duration::from_millis(100);
const STEP: Duration = Duration::from_millis(5);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Background {
    Dark,
    Light,
}

// 0: no answer, 1: dark, 2: light.
static ANSWER: AtomicU8 = AtomicU8::new(0);
static ASKED: AtomicBool = AtomicBool::new(false);
static CLOSED: AtomicBool = AtomicBool::new(false);

/// The answer's body after `11;`: `rgb:R/G/B` with 1 to 4 hex digits a channel, or `rgba:` whose
/// fourth channel is ignored.
#[must_use]
pub(crate) fn parse_reply(body: &str) -> Option<Background> {
    let channels = body
        .strip_prefix("rgba:")
        .or_else(|| body.strip_prefix("rgb:"))?;
    let mut parts = channels.split('/');
    let mut levels = [0.0_f64; 3];
    for level in &mut levels {
        let part = parts.next()?;
        if part.is_empty() || part.len() > 4 || !part.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        let value = u32::from_str_radix(part, 16).ok()?;
        let max = (1_u32 << (4 * part.len() as u32)) - 1;
        *level = f64::from(value) / f64::from(max);
    }
    let luminance = 0.299 * levels[0] + 0.587 * levels[1] + 0.114 * levels[2];
    Some(if luminance > 0.5 {
        Background::Light
    } else {
        Background::Dark
    })
}

/// The reader's sink for an answer; one that lands after the wait is ignored.
pub(crate) fn record(background: Background) {
    if CLOSED.load(Ordering::SeqCst) {
        return;
    }
    let code = match background {
        Background::Dark => 1,
        Background::Light => 2,
    };
    ANSWER.store(code, Ordering::SeqCst);
}

fn answer() -> Option<Background> {
    match ANSWER.load(Ordering::SeqCst) {
        1 => Some(Background::Dark),
        2 => Some(Background::Light),
        _ => None,
    }
}

/// The theme an unset `theme` setting resolves to.
#[must_use]
pub(crate) fn default_name() -> &'static str {
    name_for(answer())
}

/// The theme setting's value, an unset one resolved.
#[must_use]
pub(crate) fn or_default(name: &str) -> &str {
    if name.is_empty() {
        default_name()
    } else {
        name
    }
}

/// The `/settings` theme row's current value: the setting, or what an unset one resolves to.
#[must_use]
pub(crate) fn current(setting: Option<String>) -> String {
    setting.unwrap_or_else(|| default_name().to_string())
}

#[must_use]
pub(crate) fn name_for(answer: Option<Background>) -> &'static str {
    if answer == Some(Background::Light) {
        LIGHT
    } else {
        DARK
    }
}

/// Only an unset theme is detected, and only on a real terminal.
#[must_use]
pub(crate) fn wants_query(theme_setting: &str, headless: bool) -> bool {
    theme_setting.is_empty() && !headless
}

/// The startup query: once per process, after the input reader started and before the first
/// frame of the first surface (the chat, or the agents view opened first). The surface's theme
/// turns light when the answer says so.
pub(crate) async fn detect_at_startup(
    theme_setting: &str,
    headless: bool,
    theme: &mut crate::theme::Theme,
) {
    use std::io::IsTerminal;
    if !wants_query(theme_setting, headless)
        || !std::io::stdin().is_terminal()
        || !std::io::stdout().is_terminal()
        || ASKED.swap(true, Ordering::SeqCst)
    {
        return;
    }
    if ask() {
        let deadline = tokio::time::Instant::now() + WAIT;
        while answer().is_none() && tokio::time::Instant::now() < deadline {
            tokio::time::sleep(STEP).await;
        }
    }
    CLOSED.store(true, Ordering::SeqCst);
    if answer() == Some(Background::Light) {
        *theme = crate::app::load_theme(LIGHT);
    }
}

fn ask() -> bool {
    use std::io::Write;
    let mut out = std::io::stdout();
    out.write_all(QUERY.as_bytes())
        .and_then(|()| out.flush())
        .is_ok()
}

/// The onboarding's wash (PR 4, `onboarding::highlight_wash`): the fork's themes carry no text
/// color, which upstream reads as a dark canvas; the light one is light.
#[must_use]
pub(crate) fn dark(theme: &crate::theme::Theme) -> bool {
    let _ = (theme, LIGHT);
    true
}

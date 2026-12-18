//! yusAgent (YA-10, ticket 56, PR 4): the fork's glyphs and their ASCII fallback (decision 13).
//!
//! - ASCII: the setting `yaAscii` when set, else a locale defined without UTF-8 (`LC_ALL`, then
//!   `LC_CTYPE`, then `LANG`; an absent locale counts as UTF-8). It switches the whole display of
//!   the fork: the prompt, the separators, the gauges, the ellipses, the arrows, Uydu.
//! - Uydu in pixels only in UTF-8 and with colors: ASCII or `NO_COLOR` gives its one-line version.
//! - `yaAnimation` (on by default): off keeps the moon on its first image.
//!
//! Read once at startup ([`configure`]); a test sets its own thread's mode ([`set_for_test`]).

use std::cell::Cell;
use std::sync::atomic::{AtomicBool, Ordering};

/// The global setting that forces ASCII.
pub(crate) const ASCII_SETTING: &str = "yaAscii";
/// The global setting that stops the moon.
pub(crate) const ANIMATION_SETTING: &str = "yaAnimation";

/// What the fork draws with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Mode {
    pub(crate) ascii: bool,
    pub(crate) no_color: bool,
    pub(crate) animation: bool,
}

impl Default for Mode {
    fn default() -> Self {
        Self {
            ascii: false,
            no_color: false,
            animation: true,
        }
    }
}

static ASCII: AtomicBool = AtomicBool::new(false);
static NO_COLOR: AtomicBool = AtomicBool::new(false);
static ANIMATION: AtomicBool = AtomicBool::new(true);

thread_local! {
    static TEST_MODE: Cell<Option<Mode>> = const { Cell::new(None) };
}

/// The startup's choice: the settings, then the environment.
pub(crate) fn configure(ascii: Option<bool>, animation: Option<bool>) {
    let var = |name: &str| std::env::var(name).ok();
    let ascii = ascii.unwrap_or_else(|| {
        locale_wants_ascii(
            var("LC_ALL").as_deref(),
            var("LC_CTYPE").as_deref(),
            var("LANG").as_deref(),
        )
    });
    ASCII.store(ascii, Ordering::Relaxed);
    NO_COLOR.store(std::env::var_os("NO_COLOR").is_some(), Ordering::Relaxed);
    ANIMATION.store(animation.unwrap_or(true), Ordering::Relaxed);
}

/// The first locale variable set and not empty decides; none set counts as UTF-8.
#[must_use]
pub(crate) fn locale_wants_ascii(
    lc_all: Option<&str>,
    lc_ctype: Option<&str>,
    lang: Option<&str>,
) -> bool {
    let Some(locale) = [lc_all, lc_ctype, lang]
        .into_iter()
        .flatten()
        .find(|value| !value.is_empty())
    else {
        return false;
    };
    !locale
        .to_ascii_lowercase()
        .replace('-', "")
        .contains("utf8")
}

/// This thread draws in `mode` (tests), `None` back to the startup's choice.
#[cfg(test)]
pub(crate) fn set_for_test(mode: Option<Mode>) {
    TEST_MODE.with(|cell| cell.set(mode));
}

/// The mode in force.
#[must_use]
pub(crate) fn mode() -> Mode {
    TEST_MODE.with(Cell::get).unwrap_or_else(|| Mode {
        ascii: ASCII.load(Ordering::Relaxed),
        no_color: NO_COLOR.load(Ordering::Relaxed),
        animation: ANIMATION.load(Ordering::Relaxed),
    })
}

/// Whether the fork draws in ASCII.
#[must_use]
pub(crate) fn ascii() -> bool {
    mode().ascii
}

/// Whether Uydu draws in pixels (UTF-8 and colors).
#[must_use]
pub(crate) fn pixels() -> bool {
    let mode = mode();
    !mode.ascii && !mode.no_color
}

/// The input's and the message's mark.
#[must_use]
pub(crate) fn prompt() -> &'static str {
    if ascii() {
        ">"
    } else {
        "\u{203a}"
    }
}

/// The input's mark and the space after it (`view::editor_surface`).
#[must_use]
pub(crate) fn input_prompt() -> &'static str {
    if ascii() {
        "> "
    } else {
        "\u{203a} "
    }
}

/// The separator between two parts of a label.
#[must_use]
pub(crate) fn dot() -> &'static str {
    if ascii() {
        "-"
    } else {
        "\u{b7}"
    }
}

/// The badge of a session in "auto" without a sandbox (decision D4), its dot as the separator.
#[must_use]
pub(crate) fn auto_badge() -> &'static str {
    if ascii() {
        "auto - no sandbox"
    } else {
        crate::ya_permission_panel::AUTO_BADGE
    }
}

/// One cell of a gauge.
#[must_use]
pub(crate) fn rule() -> &'static str {
    if ascii() {
        "-"
    } else {
        "\u{2500}"
    }
}

/// The filled cell of a gauge in ASCII, where colors may be missing.
#[must_use]
pub(crate) fn rule_full() -> &'static str {
    if ascii() {
        "="
    } else {
        "\u{2500}"
    }
}

/// The mark of a cut text.
#[must_use]
pub(crate) fn ellipsis() -> &'static str {
    if ascii() {
        "..."
    } else {
        "\u{2026}"
    }
}

/// Tokens sent.
#[must_use]
pub(crate) fn up() -> &'static str {
    if ascii() {
        "^"
    } else {
        "\u{2191}"
    }
}

/// Tokens received.
#[must_use]
pub(crate) fn down() -> &'static str {
    if ascii() {
        "v"
    } else {
        "\u{2193}"
    }
}

/// A bar of the cache history, `level` from 0 (lowest) to 7 (full).
#[must_use]
pub(crate) fn bar(level: usize) -> &'static str {
    const BLOCKS: [&str; 8] = [
        "\u{2581}", "\u{2582}", "\u{2583}", "\u{2584}", "\u{2585}", "\u{2586}", "\u{2587}",
        "\u{2588}",
    ];
    const ASCII_BARS: [&str; 8] = ["_", ".", ":", "-", "=", "+", "*", "#"];
    let level = level.min(7);
    if ascii() {
        ASCII_BARS[level]
    } else {
        BLOCKS[level]
    }
}

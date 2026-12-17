//! The two themes, and the light or dark choice (answer 4).

use crate::theme::{ColorMode, Theme, ThemeBg, ThemeColor};
use crate::ya_cli::theme::{name_for, parse_reply, wants_query, Background, DARK, LIGHT, QUERY};
use ratatui::style::Color;

fn rgb(hex: u32) -> Option<Color> {
    Some(Color::Rgb(
        ((hex >> 16) & 0xff) as u8,
        ((hex >> 8) & 0xff) as u8,
        (hex & 0xff) as u8,
    ))
}

/// The README's colors (`docs/design/cli/README.md`), dark then light, on the roles that carry them.
#[test]
fn the_themes_carry_the_readme_colors() {
    let cases: [(&str, [(ThemeColor, u32); 9]); 2] = [
        (
            DARK,
            [
                (ThemeColor::Muted, 0x00A6_A8B0),
                (ThemeColor::Dim, 0x008A_8C95),
                (ThemeColor::BorderMuted, 0x003A_3C42),
                (ThemeColor::Accent, 0x009D_B8FF),
                (ThemeColor::Warning, 0x00E8_C27A),
                (ThemeColor::Success, 0x0086_D3A3),
                (ThemeColor::Error, 0x00FF_8A7A),
                (ThemeColor::ToolDiffAdded, 0x00C6_EED5),
                (ThemeColor::ToolDiffRemoved, 0x00FF_CFC7),
            ],
        ),
        (
            LIGHT,
            [
                (ThemeColor::Muted, 0x004D_4F58),
                (ThemeColor::Dim, 0x0066_6973),
                (ThemeColor::BorderMuted, 0x00D3_D5DC),
                (ThemeColor::Accent, 0x002B_45FF),
                (ThemeColor::Warning, 0x008A_6200),
                (ThemeColor::Success, 0x0000_7A43),
                (ThemeColor::Error, 0x00C4_321A),
                (ThemeColor::ToolDiffAdded, 0x0000_603A),
                (ThemeColor::ToolDiffRemoved, 0x009C_2A16),
            ],
        ),
    ];
    for (name, colors) in cases {
        let theme = Theme::builtin(name, ColorMode::TrueColor);
        assert_eq!(theme.name, name);
        for (role, hex) in colors {
            assert_eq!(theme.fg_style(role).fg, rgb(hex), "{name} {role:?}");
        }
    }
    let dark = Theme::builtin(DARK, ColorMode::TrueColor);
    assert_eq!(dark.bg_color(ThemeBg::UserMessageBg), rgb(0x0023_2427));
    assert_eq!(dark.bg_color(ThemeBg::ToolDiffAddedBg), rgb(0x001D_2A24));
    assert_eq!(dark.bg_color(ThemeBg::ToolDiffRemovedBg), rgb(0x002D_2120));
    assert_eq!(
        dark.fg_style(ThemeColor::UserMessageText).fg,
        rgb(0x00D9_DADF)
    );
    let light = Theme::builtin(LIGHT, ColorMode::TrueColor);
    assert_eq!(light.bg_color(ThemeBg::UserMessageBg), rgb(0x00EE_F0F4));
    assert_eq!(light.bg_color(ThemeBg::ToolDiffAddedBg), rgb(0x00E4_F4EB));
    assert_eq!(light.bg_color(ThemeBg::ToolDiffRemovedBg), rgb(0x00FB_E9E5));
    assert_eq!(
        light.fg_style(ThemeColor::UserMessageText).fg,
        rgb(0x001F_2026)
    );
}

/// Every painted background is a real color, never the terminal's; the running text keeps the
/// terminal's color where nothing is painted.
#[test]
fn painted_backgrounds_are_never_the_terminal_color() {
    let slots = [
        ThemeBg::SelectedBg,
        ThemeBg::UserMessageBg,
        ThemeBg::CustomMessageBg,
        ThemeBg::ToolPendingBg,
        ThemeBg::ToolSuccessBg,
        ThemeBg::ToolErrorBg,
        ThemeBg::ToolDiffAddedBg,
        ThemeBg::ToolDiffRemovedBg,
        ThemeBg::ToolPanelBg,
    ];
    for name in [DARK, LIGHT] {
        for mode in [ColorMode::TrueColor, ColorMode::Color256] {
            let theme = Theme::builtin(name, mode);
            for slot in slots {
                let color = theme.bg_color(slot);
                assert!(
                    color.is_some() && color != Some(Color::Reset),
                    "{name} {mode:?} {slot:?}: {color:?}"
                );
                if mode == ColorMode::Color256 {
                    assert!(matches!(color, Some(Color::Indexed(_))), "{name} {slot:?}");
                }
            }
            assert_eq!(
                theme.fg_style(ThemeColor::Text).fg,
                Some(Color::Reset),
                "{name}"
            );
        }
    }
}

/// The answer's body: `rgb:` with 1 to 4 hex digits a channel, or `rgba:`.
#[test]
fn the_background_answer_parses_light_or_dark() {
    let cases = [
        ("rgb:ffff/ffff/ffff", Some(Background::Light)),
        ("rgb:0000/0000/0000", Some(Background::Dark)),
        ("rgb:1e1e/1e1e/1e1e", Some(Background::Dark)),
        ("rgb:1818/1818/1b1b", Some(Background::Dark)),
        ("rgb:eeee/f0f0/f4f4", Some(Background::Light)),
        ("rgb:ee/ee/ee", Some(Background::Light)),
        ("rgb:f/f/f", Some(Background::Light)),
        ("rgba:ffff/ffff/ffff/ffff", Some(Background::Light)),
        ("rgb:FFFF/FFFF/FFFF", Some(Background::Light)),
        ("rgb:ffff/ffff", None),
        ("rgb:zz/00/00", None),
        ("rgb:+f/0/0", None),
        ("rgb:fffff/0/0", None),
        ("", None),
        ("#ffffff", None),
    ];
    for (body, expected) in cases {
        assert_eq!(parse_reply(body), expected, "{body:?}");
    }
}

/// No answer means dark; the query is the xterm one, ended by BEL.
#[test]
fn no_answer_means_dark() {
    assert_eq!(name_for(None), DARK);
    assert_eq!(name_for(Some(Background::Dark)), DARK);
    assert_eq!(name_for(Some(Background::Light)), LIGHT);
    assert_eq!(QUERY, "\u{1b}]11;?\u{7}");
}

/// The query is sent only when the user chose no theme, and never in a headless run.
#[test]
fn a_theme_the_user_chose_is_kept() {
    assert!(wants_query("", false));
    assert!(!wants_query("", true));
    for chosen in ["prime", "dark", "light", DARK, LIGHT] {
        assert!(!wants_query(chosen, false), "{chosen}");
        assert_eq!(crate::app::load_theme(chosen).name, chosen);
    }
    assert_eq!(
        crate::app::load_theme("").name,
        crate::ya_cli::theme::default_name()
    );
    // An unknown name keeps the upstream fallback.
    assert_eq!(crate::app::load_theme("no-such-theme").name, "prime");
}

/// The two themes are listed with the built-ins (the `/settings` theme row offers them).
#[test]
fn the_themes_are_builtins() {
    for name in [DARK, LIGHT] {
        assert!(
            pa_types::themes::BUILTIN_THEME_NAMES.contains(&name),
            "{name}"
        );
        assert!(
            pa_types::themes::builtin_theme_json(name).is_some(),
            "{name}"
        );
    }
}

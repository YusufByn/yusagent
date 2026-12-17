//! The whole frame at 80 columns, with the hooks in the upstream renderers.

use super::text;
use crate::chat::ChatEntry;
use crate::chrome::ActivityDock;
use crate::theme::{ColorMode, Theme};
use crate::view::AgentView;

fn view() -> AgentView {
    let mut view = AgentView::new(Theme::builtin("yusagent-dark", ColorMode::TrueColor));
    let dir = std::env::temp_dir().join("ya-cli-api");
    std::fs::create_dir_all(&dir).unwrap();
    view.chrome.cwd = dir.to_string_lossy().into_owned();
    view.chrome.chat_name = "Token leeway".to_string();
    view.chrome.model_id = Some("faux-1".to_string());
    view.chrome.cost_usd = Some(0.31);
    view.chrome.activity = Some(ActivityDock::default());
    view
}

fn frame(view: &mut AgentView) -> Vec<String> {
    view.render_frame(80, 24).iter().map(text).collect()
}

#[test]
fn the_frame_has_the_new_bars() {
    let mut view = view();
    view.push_entry(ChatEntry::User {
        text: "Ajoute une marge de 30 s".to_string(),
    });
    let rows = frame(&mut view);
    let all = rows.join("\n");
    // Top bar: folder first, the cost gone.
    assert!(rows[0].starts_with(" ya-cli-api"), "{all}");
    assert!(!rows[0].contains('$'), "{all}");
    // The message: one band row.
    let band: Vec<_> = rows
        .iter()
        .filter(|row| row.contains("Ajoute une marge"))
        .collect();
    assert_eq!(band.len(), 1, "{all}");
    assert!(band[0].starts_with("\u{203a} Ajoute une marge"), "{all}");
    // The input: `›` and the placeholder.
    assert!(
        rows.iter()
            .any(|row| row.contains("Ask yusAgent") && row.trim_start().starts_with('\u{203a}')),
        "{all}"
    );
    // Gone from the display: detail mode, manage hint, idle dock, rules.
    assert!(!all.contains("mode ("), "{all}");
    assert!(!all.contains("manage"), "{all}");
    assert!(!all.contains("subagents"), "{all}");
    assert!(!all.contains(&"\u{2500}".repeat(20)), "{all}");
    // The cost is on the last row, the line under the input.
    let last = rows
        .iter()
        .rev()
        .find(|row| !row.trim().is_empty())
        .unwrap();
    assert!(last.trim_end().ends_with("$0.31"), "{all}");
}

/// The prompt keeps its `!` forms for a bash line.
#[test]
fn the_bash_prompt_is_unchanged() {
    let mut view = view();
    view.editor.handle_input("!ls");
    let rows = frame(&mut view);
    assert!(
        rows.iter()
            .any(|row| row.contains("! ls") || row.contains("!ls")),
        "{}",
        rows.join("\n")
    );
}

//! yusAgent (YA-18, ticket 51, PR A, answer 4): the line of a command the user stopped
//! (`ya-command-stopped`, ticket 52) in the TUI. The daemon's worker now writes it and broadcasts
//! it when it rides a prompt; the TUI has no component of its own for the type, so it renders the
//! generic panel of every displayed custom type (`custom_message::custom_message_entries`): the
//! label `[ya-command-stopped]`, then the line's text, whole. Listed in `docs/fork-changes.md`.

use pa_tui::chat::ChatEntry;
use pa_tui::custom_message::{custom_message_entries, CustomPanelRow};
use serde_json::json;

const LINE: &str = "[command-stopped] The user stopped the background command \"python3 -u -m http.server 0 --bind 127.0.0.1\" (pid 4242).";

fn stopped_row(content: serde_json::Value) -> serde_json::Value {
    json!({
        "role": "custom", "customType": "ya-command-stopped", "content": content,
        "display": true, "timestamp": 1,
        "details": {
            "pid": 4242, "command": "python3 -u -m http.server 0 --bind 127.0.0.1",
            "stoppedByUser": true,
        },
    })
}

/// The line, as a string or as text blocks, renders one generic panel with its text whole.
#[test]
fn a_stopped_line_renders_as_a_panel_with_its_text() {
    for content in [json!(LINE), json!([{ "type": "text", "text": LINE }])] {
        assert_eq!(
            custom_message_entries(&stopped_row(content.clone())),
            vec![ChatEntry::CustomPanel(Box::new(CustomPanelRow {
                custom_type: "ya-command-stopped".to_string(),
                content: LINE.to_string(),
            }))],
            "{content}"
        );
    }
}

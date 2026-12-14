//! yusAgent (YA-10, ticket 48, réflexion visible): the edges of a reasoning block for the editor.

use super::*;
use serde_json::json;

/// An assistant `message_update` carrying the stream event `kind`, as the worker forwards it.
fn update(kind: &str, delta: Option<&str>) -> Value {
    let mut stream = json!({ "type": kind });
    if let Some(delta) = delta {
        stream["delta"] = json!(delta);
    }
    json!({
        "type": "message_update",
        "message": { "role": "assistant", "content": [{ "type": "thinking", "thinking": "" }] },
        "assistantMessageEvent": stream,
    })
}

/// The `_yus/thinking` state of each update.
fn states(updates: Vec<AcpSessionUpdate>) -> Vec<Value> {
    updates
        .into_iter()
        .map(|update| {
            let value = update.to_bare_value();
            assert_eq!(value["sessionUpdate"], "session_info_update");
            value["_meta"][META_KEY]["state"].clone()
        })
        .collect()
}

#[test]
fn a_reasoning_block_gives_its_start_and_its_end_with_or_without_text() {
    assert_eq!(
        states(updates(&update("thinking_start", None), false)),
        vec![json!("start")]
    );
    assert_eq!(
        states(updates(&update("thinking_end", None), false)),
        vec![json!("end")]
    );
}

#[test]
fn a_delta_without_text_stands_for_the_start_the_coalescer_replaced() {
    // `thinking_start` parked, then the empty delta of an empty block in the same tick: kind
    // switch, the delta wins whole (`crate::streaming`). Without this, only the end reaches the
    // editor.
    for delta in [None, Some("")] {
        assert_eq!(
            states(updates(&update("thinking_delta", delta), false)),
            vec![json!("start")],
            "{delta:?}"
        );
    }
    assert!(updates(&update("thinking_delta", Some("")), true).is_empty());
}

#[test]
fn nothing_else_marks_an_edge() {
    for (kind, delta) in [
        ("thinking_delta", Some("je lance")),
        ("text_start", None),
        ("text_delta", Some("ok")),
        ("text_end", None),
        ("toolcall_start", None),
        ("toolcall_end", None),
        ("start", None),
    ] {
        assert!(updates(&update(kind, delta), false).is_empty(), "{kind}");
    }
    for event in [
        json!({ "type": "message_start", "message": { "role": "assistant" } }),
        json!({ "type": "message_end", "message": { "role": "assistant" } }),
        json!({ "type": "message_update", "message": { "role": "user" },
                "assistantMessageEvent": { "type": "thinking_start" } }),
        json!({ "type": "message_update", "message": { "role": "assistant" } }),
    ] {
        assert!(updates(&event, false).is_empty(), "{event}");
    }
}

#[test]
fn no_edge_while_the_turn_is_being_cancelled() {
    // The upstream cancel contract (`acp_daemon_attached_cancels_mid_turn`): no frame after it.
    assert!(updates(&update("thinking_start", None), true).is_empty());
    assert!(updates(&update("thinking_end", None), true).is_empty());
}

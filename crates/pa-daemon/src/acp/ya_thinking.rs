//! yusAgent (YA-10, ticket 48, réflexion visible): the start and the end of a reasoning block, for
//! the editor (`docs/tickets/48-design.md` §21). One `session_info_update` per edge, whose
//! `_meta["_yus/thinking"]` is `{ "state": "start" }` or `{ "state": "end" }`:
//! - from the engine's `message_update` stream events `thinking_start` and `thinking_end`, for every
//!   provider, with or without text (`openai-codex` with `reasoningSummary` off streams none: these
//!   edges are then all the editor gets);
//! - `thinking_end` travels direct; `thinking_start` waits in the coalescer for its tick
//!   (`crate::streaming`), and a delta of the same block in that tick replaces it. A delta with
//!   text opens the block on its first words (`agent_thought_chunk`), as before; a delta without
//!   text (the faux provider streams one for an empty block, `faux/mod.rs:442-444`) stands for the
//!   lost start, and gives `start` too. The editor ignores a start while a block is open;
//! - none while the turn is being cancelled (the upstream cancel contract: no frame after the
//!   cancel), like the tokens of `super::ya_usage`;
//! - none at replay: the transcript keeps no timing (`super::ya_history`).
//!
//! The editor times the block from them ("Thinking 0:03", then "Thought for N s"). ACP frames only:
//! nothing reaches the model's requests.

use serde_json::{json, Value};

use super::types::AcpSessionUpdate;

/// The `_meta` key of a reasoning block's edge.
pub(crate) const META_KEY: &str = "_yus/thinking";

/// The live hook: the edge an event marks, unless the turn is being cancelled.
pub(crate) fn updates(event: &Value, cancelling: bool) -> Vec<AcpSessionUpdate> {
    if cancelling || event.get("type").and_then(Value::as_str) != Some("message_update") {
        return Vec::new();
    }
    let role = event
        .get("message")
        .and_then(|message| message.get("role"))
        .and_then(Value::as_str);
    if role != Some("assistant") {
        return Vec::new();
    }
    let stream = event.get("assistantMessageEvent");
    let silent = stream
        .and_then(|stream| stream.get("delta"))
        .and_then(Value::as_str)
        .is_none_or(str::is_empty);
    let state = match stream
        .and_then(|stream| stream.get("type"))
        .and_then(Value::as_str)
    {
        Some("thinking_start") => "start",
        Some("thinking_delta") if silent => "start",
        Some("thinking_end") => "end",
        _ => return Vec::new(),
    };
    vec![AcpSessionUpdate::SessionInfoUpdate {
        meta: json!({ META_KEY: { "state": state } }),
    }]
}

#[cfg(test)]
#[path = "ya_thinking_tests.rs"]
mod tests;

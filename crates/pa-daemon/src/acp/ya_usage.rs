//! yusAgent (YA-10, ticket 48, PR D): the tokens of each model reply, as the provider returned them,
//! for the editor (`docs/tickets/48-design.md` §20). One `session_info_update` per assistant reply,
//! whose `_meta["_yus/usage"]` carries `{ input, output, cacheRead, cacheWrite, stopReason, cache,
//! window }`:
//! - the four counts are the reply's `usage`, normalized by the providers layer: `input` without the
//!   cache, `cacheRead` read from it, `cacheWrite` written to it, `output` with the reasoning;
//! - `cache` is false for the providers that never return the cache ([`NO_CACHE_PROVIDERS`]): the
//!   editor then shows no cache share, rather than a 0 % that would mean nothing;
//! - `window` is the context window of the model that replied, from the session's models; 0 when
//!   unknown.
//!
//! The editor sums a turn's replies and reads the last one; nothing here is estimated. ACP frames
//! only: nothing reaches the model's requests.

use pa_types::ai::Model;
use serde_json::{json, Value};

use super::types::AcpSessionUpdate;
use super::wire_config::HostedConfig;

/// The `_meta` key of a reply's tokens.
pub(crate) const META_KEY: &str = "_yus/usage";

/// Providers whose replies never carry the cache: their layer sets `cacheRead` and `cacheWrite` to 0
/// whatever happened (`crates/pa-ai/src/providers/mistral/stream.rs:520-523`).
pub(crate) const NO_CACHE_PROVIDERS: &[&str] = &["mistral"];

/// The live hook: the update of an assistant `message_end` event, with the session's models.
pub(crate) async fn updates(event: &Value, config: &HostedConfig) -> Vec<AcpSessionUpdate> {
    if !is_assistant_end(event) {
        return Vec::new();
    }
    let models = config.models.lock().await;
    of_event(event, &models).into_iter().collect()
}

fn is_assistant_end(event: &Value) -> bool {
    event.get("type").and_then(Value::as_str) == Some("message_end")
        && event
            .get("message")
            .and_then(|message| message.get("role"))
            .and_then(Value::as_str)
            == Some("assistant")
}

/// The update of an assistant `message_end` event, or `None`.
pub(crate) fn of_event(event: &Value, models: &[Model]) -> Option<AcpSessionUpdate> {
    if !is_assistant_end(event) {
        return None;
    }
    of_message(event.get("message")?, models)
}

/// The update of an assistant message (a live event's, or a transcript row), or `None` without
/// `usage`.
pub(crate) fn of_message(message: &Value, models: &[Model]) -> Option<AcpSessionUpdate> {
    let usage = message.get("usage")?.as_object()?;
    let count = |key: &str| usage.get(key).and_then(Value::as_u64).unwrap_or(0);
    let provider = message
        .get("provider")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let model = message
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let window = models
        .iter()
        .find(|candidate| candidate.provider == provider && candidate.id == model)
        .map_or(0, |candidate| candidate.context_window);
    let payload = json!({
        "input": count("input"),
        "output": count("output"),
        "cacheRead": count("cacheRead"),
        "cacheWrite": count("cacheWrite"),
        "stopReason": message.get("stopReason").cloned().unwrap_or(Value::Null),
        "cache": !NO_CACHE_PROVIDERS.contains(&provider),
        "window": window,
    });
    Some(AcpSessionUpdate::SessionInfoUpdate {
        meta: json!({ META_KEY: payload }),
    })
}

#[cfg(test)]
#[path = "ya_usage_tests.rs"]
mod tests;

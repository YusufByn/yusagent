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
//!
//! SKELETON (red tests): nothing is produced yet.
#![allow(dead_code)]

use pa_types::ai::Model;
use serde_json::Value;

use super::types::AcpSessionUpdate;

/// The `_meta` key of a reply's tokens.
pub(crate) const META_KEY: &str = "_yus/usage";

/// Providers whose replies never carry the cache: their layer sets `cacheRead` and `cacheWrite` to 0
/// whatever happened (`crates/pa-ai/src/providers/mistral/stream.rs:520-523`).
pub(crate) const NO_CACHE_PROVIDERS: &[&str] = &["mistral"];

/// The update of an assistant `message_end` event, or `None`.
pub(crate) fn of_event(_event: &Value, _models: &[Model]) -> Option<AcpSessionUpdate> {
    None
}

/// The update of an assistant message (a live event's, or a transcript row), or `None` without
/// `usage`.
pub(crate) fn of_message(_message: &Value, _models: &[Model]) -> Option<AcpSessionUpdate> {
    None
}

#[cfg(test)]
#[path = "ya_usage_tests.rs"]
mod tests;

//! yusAgent (YA-10, ticket 56, PR 3, step A): the plan quota that the responses already carry,
//! kept to be read (`docs/tickets/56-refonte-cli.md`, §12). Nothing is requested: the hooks of
//! the calls the session makes anyway are read.
//! - `on_response`: the headers whose name starts with one of [`HEADER_PREFIXES`], name and value
//!   (percentages and dates, not secrets). Any other header is ignored.
//! - `on_usage`: the Codex backend's event [`RATE_LIMITS_EVENT`], whole
//!   (`pa-ai/src/providers/openai_responses_stream.rs`, the case before `_ => {}`).
//!
//! In memory only, in the worker's process (one session per process, `pa-daemon/src/worker.rs:1`):
//! never on disk, never in the usage journal (`usage_log` skips the event), never in the Output.
//! Read by the daemon action `quota` (`pa-daemon/src/ya_permissions/quota.rs`). A new worker has
//! no quota before its first response. Listed in `docs/fork-changes.md`.

use std::collections::BTreeMap;
use std::sync::{Arc, LazyLock, Mutex, PoisonError};

use pa_agent::stream::{StreamFn, StreamRequestOptions};
use serde_json::{json, Value};

/// The prefixes of the headers kept, lower case (`pa-ai` lowercases the names it collects,
/// `utils_inner/http.rs:309`; compared without case anyway).
pub const HEADER_PREFIXES: [&str; 2] = ["anthropic-ratelimit-", "x-codex-"];

/// The `type` of the Codex backend's quota event (Codex CLI `rust-v0.169.0`,
/// `codex-api/src/rate_limits.rs:135-139`).
pub const RATE_LIMITS_EVENT: &str = "codex.rate_limits";

/// What the session's responses carried, last first.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Capture {
    /// Responses seen by the hook (the main calls and the side questions).
    pub responses: u64,
    /// The provider and model of the last response.
    pub provider: Option<String>,
    pub model: Option<String>,
    /// The quota headers of the last response, name (lower case) and value, in name order.
    pub headers: Vec<(String, String)>,
    /// The last [`RATE_LIMITS_EVENT`], whole.
    pub event: Option<Value>,
}

impl Capture {
    /// The answer of the daemon action `quota`.
    #[must_use]
    pub fn to_json(&self) -> Value {
        let headers: Vec<Value> = self
            .headers
            .iter()
            .map(|(name, value)| json!({ "name": name, "value": value }))
            .collect();
        json!({
            "responses": self.responses,
            "provider": self.provider,
            "model": self.model,
            "headers": headers,
            "event": self.event,
        })
    }
}

/// The capture of one process.
#[derive(Debug, Default)]
pub struct Store(Mutex<Capture>);

impl Store {
    /// One response: its quota headers replace those of the previous one.
    fn response(&self, headers: &BTreeMap<String, String>, model: &pa_agent::types::Model) {
        let kept = quota_headers(headers);
        let mut capture = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        capture.responses += 1;
        capture.provider = Some(model.provider.clone());
        capture.model = Some(model.id.clone());
        capture.headers = kept;
    }

    /// One usage hook call: kept only when it is the quota event.
    fn usage(&self, value: &Value) {
        if is_rate_limits_event(value) {
            self.0.lock().unwrap_or_else(PoisonError::into_inner).event = Some(value.clone());
        }
    }

    /// What was kept.
    #[must_use]
    pub fn capture(&self) -> Capture {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }
}

static STORE: LazyLock<Arc<Store>> = LazyLock::new(Arc::default);

/// What this process's responses carried.
#[must_use]
pub fn capture() -> Capture {
    STORE.capture()
}

/// The headers whose name starts with one of [`HEADER_PREFIXES`], name lower case.
#[must_use]
pub fn quota_headers(headers: &BTreeMap<String, String>) -> Vec<(String, String)> {
    let mut kept: Vec<(String, String)> = headers
        .iter()
        .map(|(name, value)| (name.to_ascii_lowercase(), value))
        .filter(|(name, _)| {
            HEADER_PREFIXES
                .iter()
                .any(|prefix| name.starts_with(prefix))
        })
        .map(|(name, value)| (name, value.clone()))
        .collect();
    kept.sort();
    kept
}

/// Whether a usage hook value is the quota event rather than a usage object.
#[must_use]
pub fn is_rate_limits_event(value: &Value) -> bool {
    value.get("type").and_then(Value::as_str) == Some(RATE_LIMITS_EVENT)
}

/// Chains the response and usage hooks of every call of `inner` into this process's capture.
#[must_use]
pub fn instrument_stream_fn(inner: StreamFn) -> StreamFn {
    instrument_with(Arc::clone(&STORE), inner)
}

/// [`instrument_stream_fn`] into `store`.
#[must_use]
pub fn instrument_with(store: Arc<Store>, inner: StreamFn) -> StreamFn {
    Arc::new(move |model, context, options| {
        let options = chain(&store, options);
        inner(model, context, options)
    })
}

/// The options with both hooks chained: the inner hooks run first, unchanged.
fn chain(store: &Arc<Store>, mut options: StreamRequestOptions) -> StreamRequestOptions {
    let inner_response = options.on_response.take();
    let for_response = Arc::clone(store);
    options.on_response = Some(Arc::new(
        move |response: pa_agent::stream::ProviderResponse, model: &pa_agent::types::Model| {
            for_response.response(&response.headers, model);
            if let Some(hook) = inner_response.as_ref() {
                hook(response, model);
            }
        },
    ));
    let inner_usage = options.on_usage.take();
    let for_usage = Arc::clone(store);
    options.on_usage = Some(Arc::new(
        move |usage: &Value, model: &pa_agent::types::Model| {
            if let Some(hook) = inner_usage.as_ref() {
                hook(usage, model);
            }
            for_usage.usage(usage);
        },
    ));
    options
}

#[cfg(test)]
mod tests;

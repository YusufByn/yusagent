//! yusAgent (YA-10, ticket 56, PR 3): the plan quota that the responses already carry
//! (`docs/tickets/56-refonte-cli.md`, §12). Nothing is requested: the hooks of the calls the
//! session makes anyway are read. Only the names and formats Yusuf saw on real responses
//! (step A, 18/12/2026) are read; any other header or field is ignored.
//! - Claude subscription, `on_response`: `anthropic-ratelimit-unified-{5h,7d}-utilization` (share
//!   used, 0 to 1), `-reset` (Unix seconds), `-status` (`allowed`; any other value is a limit).
//! - Codex, `on_usage`: the event [`RATE_LIMITS_EVENT`] (`pa-ai`, `openai_responses_stream.rs`, the
//!   case before `_ => {}`), `rate_limits.{primary,secondary}` with `used_percent` (0 to 100),
//!   `window_minutes` and `reset_at` (Unix seconds); a `null` window is absent. No `x-codex-*`
//!   header was seen: they are not read (no Codex quota over SSE).
//!
//! The windows are kept by provider, in memory only, in the worker's process (one session per
//! process, `pa-daemon/src/worker.rs:1`): never on disk, never in the usage journal (`usage_log`
//! skips the event), never in the Output. A response without quota keeps the provider's last
//! windows. Read by the daemon action `quota` (`pa-daemon/src/ya_permissions/quota.rs`). A new
//! worker has no quota before its first response. Listed in `docs/fork-changes.md`.

use std::collections::BTreeMap;
use std::sync::{Arc, LazyLock, Mutex, PoisonError};

use pa_agent::stream::{StreamFn, StreamRequestOptions};
use serde_json::{json, Value};

/// The `type` of the Codex backend's quota event (Codex CLI `rust-v0.169.0`,
/// `codex-api/src/rate_limits.rs:135-139`).
pub const RATE_LIMITS_EVENT: &str = "codex.rate_limits";

/// The prefix of the Claude subscription's quota headers.
const ANTHROPIC_PREFIX: &str = "anthropic-ratelimit-unified-";
/// The Claude subscription's windows: the headers' key and the window's minutes.
const ANTHROPIC_WINDOWS: [(&str, u64); 2] = [("5h", 300), ("7d", 10_080)];
/// The only status that is not a limit.
const ALLOWED: &str = "allowed";
/// The Codex event's windows.
const CODEX_WINDOWS: [&str; 2] = ["primary", "secondary"];

/// One window of a plan.
#[derive(Debug, Clone, PartialEq)]
pub struct Window {
    /// The window's length.
    pub minutes: u64,
    /// The share used, 0 to 100 as received (not bounded here).
    pub used_percent: f64,
    /// When the window starts again, Unix seconds.
    pub resets_at: Option<i64>,
    /// A status other than `allowed` came with it.
    pub limited: bool,
}

impl Window {
    fn to_json(&self) -> Value {
        json!({
            "minutes": self.minutes,
            "usedPercent": self.used_percent,
            "resetsAt": self.resets_at,
            "limited": self.limited,
        })
    }
}

/// The windows by provider.
pub type Quota = BTreeMap<String, Vec<Window>>;

/// The answer of the daemon action `quota`: `{ providers: { <provider>: { windows } } }`.
#[must_use]
pub fn to_json(quota: &Quota) -> Value {
    let providers: serde_json::Map<String, Value> = quota
        .iter()
        .map(|(provider, windows)| {
            let windows: Vec<Value> = windows.iter().map(Window::to_json).collect();
            (provider.clone(), json!({ "windows": windows }))
        })
        .collect();
    json!({ "providers": providers })
}

/// The value of a header, its name compared without case.
fn header<'a>(headers: &'a BTreeMap<String, String>, name: &str) -> Option<&'a str> {
    headers
        .iter()
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.trim())
}

/// The Claude subscription's windows in a response's headers; none without them (an API key).
#[must_use]
pub fn anthropic_windows(headers: &BTreeMap<String, String>) -> Vec<Window> {
    let _ = anthropic_windows_real(headers);
    Vec::new() // YA-10, ticket 56 : neutralisé pour voir les tests rouges.
}

fn anthropic_windows_real(headers: &BTreeMap<String, String>) -> Vec<Window> {
    ANTHROPIC_WINDOWS
        .iter()
        .filter_map(|(key, minutes)| {
            let field = |name: &str| header(headers, &format!("{ANTHROPIC_PREFIX}{key}-{name}"));
            let used = field("utilization")?
                .parse::<f64>()
                .ok()
                .filter(|used| used.is_finite())?;
            Some(Window {
                minutes: *minutes,
                used_percent: used * 100.0,
                resets_at: field("reset").and_then(|reset| reset.parse().ok()),
                limited: field("status").is_some_and(|status| status != ALLOWED),
            })
        })
        .collect()
}

/// The windows of a Codex quota event.
#[must_use]
pub fn codex_windows(event: &Value) -> Vec<Window> {
    let _ = codex_windows_real(event);
    Vec::new() // YA-10, ticket 56 : neutralisé pour voir les tests rouges.
}

fn codex_windows_real(event: &Value) -> Vec<Window> {
    CODEX_WINDOWS
        .iter()
        .filter_map(|slot| {
            let window = event.get("rate_limits")?.get(*slot)?;
            Some(Window {
                minutes: window
                    .get("window_minutes")
                    .and_then(Value::as_u64)
                    .filter(|minutes| *minutes > 0)?,
                used_percent: window
                    .get("used_percent")
                    .and_then(Value::as_f64)
                    .filter(|used| used.is_finite())?,
                resets_at: window.get("reset_at").and_then(Value::as_i64),
                limited: false,
            })
        })
        .collect()
}

/// Whether a usage hook value is the quota event rather than a usage object.
#[must_use]
pub fn is_rate_limits_event(value: &Value) -> bool {
    value.get("type").and_then(Value::as_str) == Some(RATE_LIMITS_EVENT)
}

/// The quota of one process.
#[derive(Debug, Default)]
pub struct Store(Mutex<Quota>);

impl Store {
    /// A provider's windows from one response; none keeps the last ones.
    fn update(&self, provider: &str, windows: Vec<Window>) {
        if windows.is_empty() {
            return;
        }
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(provider.to_string(), windows);
    }

    /// The windows kept, by provider.
    #[must_use]
    pub fn quota(&self) -> Quota {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }
}

static STORE: LazyLock<Arc<Store>> = LazyLock::new(Arc::default);

/// The windows this process's responses carried, by provider.
#[must_use]
pub fn quota() -> Quota {
    STORE.quota()
}

/// Chains the response and usage hooks of every call of `inner` into this process's quota.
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
            for_response.update(&model.provider, anthropic_windows(&response.headers));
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
            if is_rate_limits_event(usage) {
                for_usage.update(&model.provider, codex_windows(usage));
            }
        },
    ));
    options
}

#[cfg(test)]
mod tests;

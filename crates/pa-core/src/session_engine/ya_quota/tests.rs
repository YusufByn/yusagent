//! yusAgent (YA-10, ticket 56, PR 3): the quota windows, on the names and values Yusuf saw on real
//! responses (18/12/2026): Claude subscription (`claude-haiku-5-5`) and Codex (free account,
//! `gpt-6-luna`, WebSocket).

use std::sync::Mutex;

use pa_agent::stream::{event_stream, LlmContext, ModelStream, ProviderResponse};
use pa_agent::types::UsageCost;

use super::*;

fn model(provider: &str) -> pa_agent::types::Model {
    pa_agent::types::Model {
        id: "m".to_string(),
        name: "M".to_string(),
        api: "anthropic-messages".to_string(),
        provider: provider.to_string(),
        base_url: "http://127.0.0.1".to_string(),
        reasoning: true,
        cost: UsageCost::default(),
        context_window: 200_000,
        max_tokens: 32_000,
        max_tokens_explicit: false,
    }
}

fn headers(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
    pairs
        .iter()
        .map(|(name, value)| ((*name).to_string(), (*value).to_string()))
        .collect()
}

/// The Claude subscription's headers as seen, the ignored ones included, and others.
fn claude(status_5h: &str) -> BTreeMap<String, String> {
    headers(&[
        ("anthropic-ratelimit-unified-5h-utilization", "0.18"),
        ("anthropic-ratelimit-unified-5h-reset", "1797586200"),
        ("anthropic-ratelimit-unified-5h-status", status_5h),
        ("anthropic-ratelimit-unified-7d-utilization", "0.65"),
        ("anthropic-ratelimit-unified-7d-reset", "1797915600"),
        ("anthropic-ratelimit-unified-7d-status", "allowed"),
        ("anthropic-ratelimit-unified-status", "allowed"),
        ("anthropic-ratelimit-unified-reset", "1797586200"),
        (
            "anthropic-ratelimit-unified-representative-claim",
            "five_hour",
        ),
        ("anthropic-ratelimit-unified-fallback-percentage", "0.5"),
        ("anthropic-ratelimit-unified-overage-status", "rejected"),
        ("request-id", "req_1"),
        ("authorization", "Bearer secret"),
    ])
}

/// The Codex event as seen: one window of 30 days, `secondary` null, credits and promo ignored.
fn codex() -> Value {
    json!({
        "type": "codex.rate_limits",
        "plan_type": "free",
        "rate_limits": {
            "primary": {"used_percent": 2, "window_minutes": 43_200, "reset_at": 1_799_650_800},
            "secondary": null,
        },
        "credits": {"has_credits": false, "unlimited": false, "balance": "0"},
        "promo": null,
        "code_review_rate_limits": {"primary": {"used_percent": 50, "window_minutes": 10_080}},
    })
}

fn window(minutes: u64, used_percent: f64, resets_at: i64, limited: bool) -> Window {
    Window {
        minutes,
        used_percent,
        resets_at: Some(resets_at),
        limited,
    }
}

#[test]
fn the_claude_headers_give_the_5_hours_and_the_week() {
    let windows = anthropic_windows(&claude("allowed"));
    assert_eq!(windows.len(), 2, "{windows:?}");
    assert_eq!(windows[0].minutes, 300);
    assert!((windows[0].used_percent - 18.0).abs() < 1e-9, "{windows:?}");
    assert_eq!(windows[0].resets_at, Some(1_797_586_200));
    assert!(!windows[0].limited);
    assert_eq!(windows[1].minutes, 10_080);
    assert!((windows[1].used_percent - 65.0).abs() < 1e-9, "{windows:?}");
    assert_eq!(windows[1].resets_at, Some(1_797_915_600));
    assert!(!windows[1].limited);
}

#[test]
fn a_status_other_than_allowed_limits_its_window_only() {
    let windows = anthropic_windows(&claude("rejected"));
    assert_eq!(windows.len(), 2, "{windows:?}");
    assert!(windows[0].limited, "{windows:?}");
    assert!(!windows[1].limited, "{windows:?}");
}

#[test]
fn without_a_readable_share_there_is_no_window() {
    let mut unreadable = claude("allowed");
    unreadable.insert(
        "anthropic-ratelimit-unified-5h-utilization".to_string(),
        "n/a".to_string(),
    );
    unreadable.remove("anthropic-ratelimit-unified-7d-utilization");
    assert!(anthropic_windows(&unreadable).is_empty());
    // An API key: per-minute limits of the organization, not a plan.
    let api_key = headers(&[
        ("anthropic-ratelimit-requests-remaining", "49"),
        ("anthropic-ratelimit-tokens-reset", "2026-12-18T10:00:00Z"),
    ]);
    assert!(anthropic_windows(&api_key).is_empty());
}

#[test]
fn the_codex_event_gives_its_windows_and_skips_a_null_one() {
    assert_eq!(
        codex_windows(&codex()),
        vec![window(43_200, 2.0, 1_799_650_800, false)]
    );
    assert!(codex_windows(&json!({"type": "codex.rate_limits"})).is_empty());
}

#[test]
fn only_the_quota_event_is_an_event() {
    assert!(is_rate_limits_event(&codex()));
    assert!(!is_rate_limits_event(
        &json!({"input_tokens": 10, "output_tokens": 1})
    ));
    assert!(!is_rate_limits_event(
        &json!({"type": "response.completed"})
    ));
}

/// A provider that answers with `headers`, then reports each of `usages` through the usage hook,
/// then streams nothing.
fn scripted(headers: BTreeMap<String, String>, usages: Vec<Value>) -> StreamFn {
    Arc::new(move |model, _context, options| {
        let headers = headers.clone();
        let usages = usages.clone();
        Box::pin(async move {
            if let Some(hook) = options.on_response.as_ref() {
                hook(
                    ProviderResponse {
                        status: 200,
                        headers,
                    },
                    &model,
                );
            }
            if let Some(hook) = options.on_usage.as_ref() {
                for usage in &usages {
                    hook(usage, &model);
                }
            }
            let (_handle, consumer) = event_stream();
            Ok(Box::new(consumer) as Box<dyn ModelStream>)
        })
    })
}

/// One call of `provider`'s model through the quota's hooks.
async fn call(
    store: &Arc<Store>,
    provider: &str,
    headers: BTreeMap<String, String>,
    usages: Vec<Value>,
) {
    let stream_fn = instrument_with(Arc::clone(store), scripted(headers, usages));
    let _ = stream_fn(
        model(provider),
        LlmContext::default(),
        StreamRequestOptions::default(),
    )
    .await
    .unwrap();
}

#[tokio::test]
async fn the_windows_are_kept_by_provider_and_a_response_without_keeps_them() {
    let store = Arc::new(Store::default());
    call(&store, "anthropic", claude("allowed"), Vec::new()).await;
    let usage = json!({"input_tokens": 10, "output_tokens": 1});
    call(
        &store,
        "openai-codex",
        BTreeMap::new(),
        vec![codex(), usage],
    )
    .await;
    call(
        &store,
        "anthropic",
        headers(&[("request-id", "r")]),
        Vec::new(),
    )
    .await;
    let quota = store.quota();
    assert_eq!(
        quota.keys().map(String::as_str).collect::<Vec<_>>(),
        ["anthropic", "openai-codex"]
    );
    assert_eq!(quota["anthropic"], anthropic_windows(&claude("allowed")));
    assert_eq!(
        quota["openai-codex"],
        vec![window(43_200, 2.0, 1_799_650_800, false)]
    );
    let answer = to_json(&quota);
    assert_eq!(
        answer["providers"]["openai-codex"]["windows"],
        json!([{"minutes": 43_200, "usedPercent": 2.0, "resetsAt": 1_799_650_800,
            "limited": false}])
    );
    let text = answer.to_string();
    for absent in ["secret", "req_1", "credits", "five_hour", "input_tokens"] {
        assert!(!text.contains(absent), "{absent}: {text}");
    }
}

#[tokio::test]
async fn the_inner_hooks_still_run() {
    let store = Arc::new(Store::default());
    let seen_headers = Arc::new(Mutex::new(None));
    let seen_usages = Arc::new(Mutex::new(Vec::new()));
    let (response_seen, usage_seen) = (Arc::clone(&seen_headers), Arc::clone(&seen_usages));
    let options = StreamRequestOptions {
        on_response: Some(Arc::new(
            move |response: ProviderResponse, _model: &pa_agent::types::Model| {
                *response_seen.lock().unwrap() = Some(response.headers);
            },
        )),
        on_usage: Some(Arc::new(
            move |value: &Value, _model: &pa_agent::types::Model| {
                usage_seen.lock().unwrap().push(value.clone());
            },
        )),
        ..Default::default()
    };
    let stream_fn = instrument_with(
        Arc::clone(&store),
        scripted(claude("allowed"), vec![codex()]),
    );
    let _ = stream_fn(model("anthropic"), LlmContext::default(), options)
        .await
        .unwrap();
    assert_eq!(*seen_headers.lock().unwrap(), Some(claude("allowed")));
    assert_eq!(*seen_usages.lock().unwrap(), vec![codex()]);
}

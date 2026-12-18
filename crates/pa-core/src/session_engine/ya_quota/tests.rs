//! yusAgent (YA-10, ticket 56, PR 3, step A): the quota capture keeps the prefixed headers and the
//! quota event only.

use std::sync::Mutex;

use pa_agent::stream::{event_stream, LlmContext, ModelStream, ProviderResponse};
use pa_agent::types::UsageCost;

use super::*;

fn model() -> pa_agent::types::Model {
    pa_agent::types::Model {
        id: "claude-test".to_string(),
        name: "Claude".to_string(),
        api: "anthropic-messages".to_string(),
        provider: "anthropic".to_string(),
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

/// The response headers of a test: the quota ones of both providers, and others that must not be
/// kept (a prefix without its dash, a name that only contains the prefix, credentials).
fn mixed() -> BTreeMap<String, String> {
    headers(&[
        ("anthropic-ratelimit-unified-5h-utilization", "0.38"),
        ("anthropic-ratelimit-unified-7d-reset", "1766050200"),
        ("X-Codex-Primary-Used-Percent", "12.5"),
        ("x-codex-secondary-reset-at", "1766500000"),
        ("anthropic-ratelimit", "x"),
        ("x-codexy", "x"),
        ("my-anthropic-ratelimit-x", "x"),
        ("request-id", "req_1"),
        ("authorization", "Bearer secret"),
        ("set-cookie", "session=secret"),
    ])
}

#[test]
fn only_the_prefixed_headers_are_kept_with_their_values() {
    assert_eq!(
        quota_headers(&mixed()),
        vec![
            (
                "anthropic-ratelimit-unified-5h-utilization".to_string(),
                "0.38".to_string()
            ),
            (
                "anthropic-ratelimit-unified-7d-reset".to_string(),
                "1766050200".to_string()
            ),
            (
                "x-codex-primary-used-percent".to_string(),
                "12.5".to_string()
            ),
            (
                "x-codex-secondary-reset-at".to_string(),
                "1766500000".to_string()
            ),
        ]
    );
    assert!(quota_headers(&headers(&[("request-id", "r")])).is_empty());
}

#[test]
fn only_the_quota_event_is_an_event() {
    assert!(is_rate_limits_event(
        &json!({"type": "codex.rate_limits", "rate_limits": {}})
    ));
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

#[tokio::test]
async fn a_call_keeps_its_quota_headers_and_event_and_the_inner_hooks_still_run() {
    let store = Arc::new(Store::default());
    let event = json!({"type": "codex.rate_limits", "plan_type": "free",
        "rate_limits": {"primary": {"used_percent": 12.0, "window_minutes": 300,
            "reset_at": 1_766_050_200}}});
    let usage = json!({"input_tokens": 10, "output_tokens": 1});
    let stream_fn = instrument_with(
        Arc::clone(&store),
        scripted(mixed(), vec![event.clone(), usage.clone()]),
    );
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
    let _ = stream_fn(model(), LlmContext::default(), options)
        .await
        .unwrap();
    let capture = store.capture();
    assert_eq!(capture.responses, 1);
    assert_eq!(capture.provider.as_deref(), Some("anthropic"));
    assert_eq!(capture.model.as_deref(), Some("claude-test"));
    assert_eq!(capture.headers, quota_headers(&mixed()));
    assert_eq!(
        capture.event,
        Some(event.clone()),
        "the usage after it is not kept"
    );
    let answer = capture.to_json().to_string();
    for secret in ["secret", "req_1", "input_tokens"] {
        assert!(
            !answer.contains(secret),
            "{secret} left the capture: {answer}"
        );
    }
    assert_eq!(
        *seen_headers.lock().unwrap(),
        Some(mixed()),
        "the inner response hook sees every header"
    );
    assert_eq!(*seen_usages.lock().unwrap(), vec![event, usage]);
}

#[tokio::test]
async fn the_next_response_replaces_the_headers_and_keeps_the_event() {
    let store = Arc::new(Store::default());
    let event = json!({"type": "codex.rate_limits"});
    let first = instrument_with(Arc::clone(&store), scripted(mixed(), vec![event.clone()]));
    let _ = first(
        model(),
        LlmContext::default(),
        StreamRequestOptions::default(),
    )
    .await
    .unwrap();
    let second = instrument_with(
        Arc::clone(&store),
        scripted(headers(&[("request-id", "r")]), Vec::new()),
    );
    let _ = second(
        model(),
        LlmContext::default(),
        StreamRequestOptions::default(),
    )
    .await
    .unwrap();
    let capture = store.capture();
    assert_eq!(capture.responses, 2);
    assert!(capture.headers.is_empty(), "{:?}", capture.headers);
    assert_eq!(capture.event, Some(event));
}

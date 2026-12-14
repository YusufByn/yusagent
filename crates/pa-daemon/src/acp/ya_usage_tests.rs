//! yusAgent (YA-10, ticket 48, PR D): a reply's tokens for the editor.

use super::*;
use serde_json::json;

fn model(provider: &str, id: &str, context_window: u64) -> Model {
    Model {
        id: id.to_string(),
        name: id.to_string(),
        api: "anthropic-messages".to_string(),
        provider: provider.to_string(),
        base_url: "http://localhost:0".to_string(),
        reasoning: false,
        thinking_level_map: None,
        input: vec![pa_types::ai::ModelInput::Text],
        cost: pa_types::ai::ModelCost {
            input: pa_types::JsNumber::from(0.0),
            output: pa_types::JsNumber::from(0.0),
            cache_read: pa_types::JsNumber::from(0.0),
            cache_write: pa_types::JsNumber::from(0.0),
        },
        context_window,
        max_tokens: 4_096,
        max_tokens_explicit: false,
        featured: None,
        headers: None,
        compat: None,
    }
}

fn reply(provider: &str, id: &str, stop: &str) -> Value {
    json!({
        "role": "assistant",
        "provider": provider,
        "model": id,
        "stopReason": stop,
        "content": [{ "type": "text", "text": "ok" }],
        "usage": {
            "input": 200, "output": 20, "cacheRead": 3800, "cacheWrite": 100, "totalTokens": 4120,
            "cost": { "input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0, "total": 0 },
        },
    })
}

/// The `_yus/usage` payload of an update.
fn payload(update: Option<AcpSessionUpdate>) -> Value {
    let value = update.expect("an update").to_bare_value();
    assert_eq!(value["sessionUpdate"], "session_info_update");
    value["_meta"][META_KEY].clone()
}

#[test]
fn an_assistant_reply_gives_its_counts_the_window_of_its_model_and_whether_the_cache_is_known() {
    let models = [
        model("anthropic", "claude-x", 200_000),
        model("mistral", "devstral", 128_000),
    ];
    let event =
        json!({ "type": "message_end", "message": reply("anthropic", "claude-x", "toolUse") });
    assert_eq!(
        payload(of_event(&event, &models)),
        json!({
            "input": 200, "output": 20, "cacheRead": 3800, "cacheWrite": 100,
            "stopReason": "toolUse", "cache": true, "window": 200_000,
        })
    );
    // A provider that never returns the cache.
    let mistral = json!({ "type": "message_end", "message": reply("mistral", "devstral", "stop") });
    let mistral = payload(of_event(&mistral, &models));
    assert_eq!(mistral["cache"], json!(false));
    assert_eq!(mistral["window"], json!(128_000));
    // A model the session does not list: window unknown.
    let other = payload(of_message(&reply("anthropic", "unknown", "stop"), &models));
    assert_eq!(other["window"], json!(0));
    assert_eq!(other["cache"], json!(true));
}

#[test]
fn only_an_assistant_message_end_with_usage_gives_an_update() {
    let models = [model("anthropic", "claude-x", 200_000)];
    let user = json!({ "type": "message_end", "message": { "role": "user", "content": "hi" } });
    assert!(of_event(&user, &models).is_none());
    let start =
        json!({ "type": "message_start", "message": reply("anthropic", "claude-x", "stop") });
    assert!(of_event(&start, &models).is_none());
    let tool = json!({ "type": "tool_execution_end", "toolCallId": "c1" });
    assert!(of_event(&tool, &models).is_none());
    let mut bare = reply("anthropic", "claude-x", "stop");
    bare.as_object_mut().unwrap().remove("usage");
    assert!(of_message(&bare, &models).is_none());
}

#[test]
fn mistral_is_listed_as_never_returning_the_cache() {
    assert!(NO_CACHE_PROVIDERS.contains(&"mistral"));
}

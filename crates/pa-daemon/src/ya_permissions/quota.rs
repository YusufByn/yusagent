//! yusAgent (YA-10, ticket 56, PR 3, step A): the action `quota` of the fork's command
//! [`COMMAND`]: what this worker's responses carried (`pa_core::session_engine::ya_quota`), the
//! quota headers (name and value) of the last response and the last Codex quota event.
//! `{ responses, provider, model, headers: [{ name, value }], event }`. Nothing is logged.
//! A new worker answers `responses: 0` before its first response.

use pa_core::session_engine::ya_quota;

use super::COMMAND;
use crate::protocol::{response_success, DaemonResponse};

/// The action `quota`.
#[must_use]
pub(super) fn answer() -> DaemonResponse {
    response_success(None, COMMAND, Some(ya_quota::capture().to_json()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The shape only: the capture is the process's, other tests of this binary may run calls.
    #[test]
    fn the_answer_carries_the_capture() {
        let answer = serde_json::to_value(answer()).unwrap();
        let data = &answer["data"];
        assert_eq!(answer["success"], serde_json::json!(true), "{answer}");
        assert!(data["responses"].is_u64(), "{answer}");
        assert!(data["headers"].is_array(), "{answer}");
        for key in ["provider", "model", "event"] {
            assert!(data.get(key).is_some(), "{key}: {answer}");
        }
    }
}

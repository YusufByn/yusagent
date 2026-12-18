//! yusAgent (YA-10, ticket 56, PR 3): the action `quota` of the fork's command [`COMMAND`]: the
//! plan windows this worker's responses carried, by provider (`pa_core::session_engine::ya_quota`):
//! `{ providers: { <provider>: { windows: [{ minutes, usedPercent, resetsAt, limited }] } } }`.
//! Nothing is logged. A new worker answers no provider before its first response.

use pa_core::session_engine::ya_quota;

use super::COMMAND;
use crate::protocol::{response_success, DaemonResponse};

/// The action `quota`.
#[must_use]
pub(super) fn answer() -> DaemonResponse {
    response_success(None, COMMAND, Some(ya_quota::to_json(&ya_quota::quota())))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The shape only: the quota is the process's, other tests of this binary may run calls.
    #[test]
    fn the_answer_carries_the_providers() {
        let answer = serde_json::to_value(answer()).unwrap();
        assert_eq!(answer["success"], serde_json::json!(true), "{answer}");
        assert!(answer["data"]["providers"].is_object(), "{answer}");
    }
}

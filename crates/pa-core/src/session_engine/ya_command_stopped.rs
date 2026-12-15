//! yusAgent (YA-18, ticket 52): the line the model gets for a command the user stopped
//! (`docs/tickets/52-arret-par-l-utilisateur.md`, §5 and §6).
//!
//! The panel of the extension and the TUI stop a command with the kernel's `kill` action; the
//! kernel then adds `stoppedByUser: true` to its `bash.completed` notice
//! (`prime-agent-runtime/src/rlm/ya_user_stop.py`). The notice becomes the fixed line accepted by
//! Yusuf (Q2), with a custom type of its own, so that neither the live turns nor the replay take it
//! for the start of a wake. The daemon's worker then sends it with the next turn when the session
//! is idle (`pa-daemon`, `worker/ya_stopped.rs`).
//!
//! Listed in `docs/fork-changes.md`.

use serde_json::Value;

use super::bash_notices::KernelNotice;

/// The `bash.completed` field of a command the user stopped.
pub const STOPPED_BY_USER_FIELD: &str = "stoppedByUser";

/// The custom type of the line.
pub const COMMAND_STOPPED_TYPE: &str = "ya-command-stopped";

/// The line for `command` (pid `pid`); the command quoted as in `[bash-done]`.
#[must_use]
pub fn text(command: &str, pid: u64) -> String {
    let quoted = serde_json::to_string(command).unwrap_or_default();
    format!("[command-stopped] The user stopped the background command {quoted} (pid {pid}).")
}

/// The notice of `data` with its reasons: a time limit (`ya_bash_timeout`), then a stop by the
/// user.
///
/// # Errors
///
/// An invalid `timeoutSeconds` or `stoppedByUser`.
pub fn mark_reasons(notice: KernelNotice, data: &Value) -> anyhow::Result<KernelNotice> {
    let notice = super::ya_bash_timeout::mark_timeout(notice, data)?;
    mark_stopped(notice, data)
}

/// The line of a command the user stopped, when `data` carries `stoppedByUser: true`; the notice
/// as is when the field is absent, null or false.
///
/// # Errors
///
/// A `stoppedByUser` that is not a boolean.
pub fn mark_stopped(mut notice: KernelNotice, data: &Value) -> anyhow::Result<KernelNotice> {
    match data.get(STOPPED_BY_USER_FIELD) {
        None | Some(Value::Null | Value::Bool(false)) => return Ok(notice),
        Some(Value::Bool(true)) => {}
        Some(_) => anyhow::bail!("bash.completed stoppedByUser must be a boolean"),
    }
    let Some(Value::Object(details)) = &mut notice.row.details else {
        return Ok(notice);
    };
    let pid = details
        .get("pid")
        .and_then(Value::as_u64)
        .unwrap_or_default();
    let command = details
        .get("command")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    details.insert(STOPPED_BY_USER_FIELD.to_string(), Value::Bool(true));
    notice.row.custom_type = COMMAND_STOPPED_TYPE.to_string();
    notice.row.content = pa_types::ai::UserContent::Text(text(&command, pid));
    Ok(notice)
}

/// Whether `row` is the line of a command the user stopped.
#[must_use]
pub fn is_stopped_row(row: &pa_types::session::CustomMessage) -> bool {
    row.custom_type == COMMAND_STOPPED_TYPE
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn notice() -> KernelNotice {
        KernelNotice::bash_completion(42, "python3 -m http.server 8765", -15)
    }

    fn content(notice: &KernelNotice) -> &str {
        match &notice.row.content {
            pa_types::ai::UserContent::Text(text) => text,
            pa_types::ai::UserContent::Blocks(_) => panic!("text notice expected"),
        }
    }

    /// U1. The accepted text, the type of the line, and the details kept.
    #[test]
    fn a_stop_by_the_user_is_the_accepted_line() {
        let marked = mark_reasons(notice(), &json!({ "stoppedByUser": true })).unwrap();
        assert_eq!(
            content(&marked),
            "[command-stopped] The user stopped the background command \"python3 -m http.server 8765\" (pid 42)."
        );
        assert_eq!(marked.row.custom_type, COMMAND_STOPPED_TYPE);
        assert!(is_stopped_row(&marked.row));
        let details = marked.row.details.unwrap();
        assert_eq!(details["stoppedByUser"], json!(true));
        assert_eq!(details["pid"], json!(42));
        assert_eq!(details["command"], json!("python3 -m http.server 8765"));
    }

    /// U1. Without the field (or false, or null) the notice is unchanged.
    #[test]
    fn a_notice_without_the_field_is_unchanged() {
        let plain = notice();
        for data in [
            json!({}),
            json!({ "stoppedByUser": false }),
            json!({ "stoppedByUser": null }),
        ] {
            let marked = mark_reasons(notice(), &data).unwrap();
            assert_eq!(content(&marked), content(&plain));
            assert_eq!(marked.row.custom_type, plain.row.custom_type);
            assert!(!is_stopped_row(&marked.row));
        }
    }

    /// U1. The time limit still says so through `mark_reasons`.
    #[test]
    fn a_time_limit_still_says_so() {
        let marked = mark_reasons(notice(), &json!({ "timeoutSeconds": 600.0 })).unwrap();
        assert!(content(&marked).ends_with("after its 600 s timeout."));
    }

    /// U1. An invalid value is refused.
    #[test]
    fn an_invalid_value_is_refused() {
        for value in [json!(1), json!("true"), json!([])] {
            assert!(
                mark_reasons(notice(), &json!({ "stoppedByUser": value })).is_err(),
                "{value}"
            );
        }
    }
}

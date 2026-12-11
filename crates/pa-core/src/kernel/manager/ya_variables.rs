//! yusAgent (YA-18, ticket 43, PR 4): the kernel panel's variables, off the cell queue
//! (`docs/tickets/43-retour-arriere.md`, §Q.5, §Q.12).
//!
//! `variables` and `variable_preview` go to the runtime (`rlm/ya_variables.py`) like
//! `bash_activity`: one line written by `write_line` (the stdin lock is held for that line only),
//! the answer awaited in `bash_activity_waiters`, settled by the `done` of the same id
//! (`events.rs`), dropped when the kernel goes (`teardown.rs`). Never `enqueue_request`, the cells'
//! lane. Neither starts an idle kernel.
//!
//! Listed in `docs/fork-changes.md`.

use super::{anyhow, json, lock, oneshot, Duration, ReplKernelManager, Value};

/// How long a list may take: names, types and sizes only.
const LIST_TIMEOUT: Duration = Duration::from_secs(3);
/// How long a preview may take: the runtime gives up on a `__repr__` after 2 s.
const PREVIEW_TIMEOUT: Duration = Duration::from_secs(5);
/// The runtime refuses longer request names (`rlm/ya_variables.py`).
const NAME_CAP: usize = 256;

impl ReplKernelManager {
    /// The variables the agent made: `{ "variables": [...] }`, read while a cell runs.
    ///
    /// # Errors
    ///
    /// Returns an error when the kernel is not running, or the request to the kernel fails.
    pub async fn ya_variables(&self) -> anyhow::Result<Value> {
        self.ya_side_request(json!({ "type": "variables" }), LIST_TIMEOUT)
            .await
    }

    /// A bounded preview of one variable: `{ "preview", "style", "truncated" }`; refused with
    /// `busy` while a cell runs.
    ///
    /// # Errors
    ///
    /// Returns an error when the kernel is not running, the name is not a listed variable, a cell
    /// runs (`busy`), or the request to the kernel fails.
    pub async fn ya_variable_preview(&self, name: &str) -> anyhow::Result<Value> {
        if name.is_empty() || name.chars().count() > NAME_CAP {
            return Err(anyhow!("Unknown variable"));
        }
        self.ya_side_request(
            json!({ "type": "variable_preview", "name": name }),
            PREVIEW_TIMEOUT,
        )
        .await
    }

    async fn ya_side_request(&self, mut frame: Value, timeout: Duration) -> anyhow::Result<Value> {
        if !self.is_running() {
            return Err(anyhow!("Kernel is not running"));
        }
        let request_id = uuid::Uuid::new_v4().to_string();
        frame["id"] = Value::String(request_id.clone());
        let (tx, rx) = oneshot::channel();
        lock(&self.inner.guarded)
            .bash_activity_waiters
            .insert(request_id.clone(), tx);
        if let Err(error) = self.inner.write_line(&frame).await {
            lock(&self.inner.guarded)
                .bash_activity_waiters
                .remove(&request_id);
            return Err(error);
        }
        let Ok(Ok(mut fields)) = tokio::time::timeout(timeout, rx).await else {
            lock(&self.inner.guarded)
                .bash_activity_waiters
                .remove(&request_id);
            return Err(anyhow!("Kernel variables request did not settle"));
        };
        if fields.get("status").and_then(Value::as_str) != Some("ok") {
            return Err(anyhow!(
                "{}",
                fields
                    .get("reason")
                    .and_then(Value::as_str)
                    .unwrap_or("Kernel variables request failed")
            ));
        }
        if let Some(object) = fields.as_object_mut() {
            for key in ["event", "id", "status"] {
                object.remove(key);
            }
        }
        Ok(fields)
    }
}

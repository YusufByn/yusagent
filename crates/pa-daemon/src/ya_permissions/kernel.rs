//! yusAgent (YA-18, ticket 43, PR 4): the worker side of the kernel panel's variables, actions of
//! the fork's command [`COMMAND`] (`docs/tickets/43-retour-arriere.md`, §Q.5):
//! - `kernel_variables`: `{ variables }`, the names the agent made, read while a cell runs;
//! - `kernel_preview { name }`: `{ preview, style, truncated }`; `busy` while a cell runs.
//!
//! Both go to the session's kernel off the cell queue (`ReplKernelManager::ya_variables`,
//! `ya_variable_preview`) and never start an idle kernel: without one, `Kernel is not running`.
//! Nothing is logged: a value never leaves this answer.

use pa_core::kernel::ReplKernelManager;
use serde_json::Value;

use super::COMMAND;
use crate::protocol::{response_failure, response_success, DaemonResponse};
use crate::worker::Worker;

/// The answer to a refused request: its reason, as the kernel gave it (`busy`, `Unknown variable`).
fn failure(error: &str) -> DaemonResponse {
    response_failure(None, COMMAND, error, None)
}

impl Worker {
    /// The session's kernel manager, when its kernel has started.
    async fn ya_kernel(&self) -> Result<ReplKernelManager, &'static str> {
        const NOT_RUNNING: &str = "Kernel is not running";
        let engine = self.agent_engine.as_ref().ok_or(NOT_RUNNING)?;
        let session = engine.session.lock().await.clone().ok_or(NOT_RUNNING)?;
        let provisioner = session
            .kernel_provisioner_weak()
            .upgrade()
            .ok_or(NOT_RUNNING)?;
        provisioner.manager().ok_or(NOT_RUNNING)
    }

    /// The action `kernel_variables`.
    pub(crate) async fn ya_kernel_variables(&self) -> DaemonResponse {
        let manager = match self.ya_kernel().await {
            Ok(manager) => manager,
            Err(error) => return failure(error),
        };
        match manager.ya_variables().await {
            Ok(fields) => response_success(None, COMMAND, Some(fields)),
            Err(error) => failure(&error.to_string()),
        }
    }

    /// The action `kernel_preview { name }`.
    pub(crate) async fn ya_kernel_preview(&self, payload: &Value) -> DaemonResponse {
        let Some(name) = payload.get("name").and_then(Value::as_str) else {
            return failure("kernel_preview requires a string name");
        };
        let manager = match self.ya_kernel().await {
            Ok(manager) => manager,
            Err(error) => return failure(error),
        };
        match manager.ya_variable_preview(name).await {
            Ok(fields) => response_success(None, COMMAND, Some(fields)),
            Err(error) => failure(&error.to_string()),
        }
    }
}

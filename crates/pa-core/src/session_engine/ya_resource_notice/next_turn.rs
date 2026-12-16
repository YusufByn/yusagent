//! yusAgent (YA-18, ticket 51, PR A): the rows of the engine's next-turn mailbox in the daemon's
//! session file (`docs/tickets/51-skills-indisponibles-kernel.md`, §9 and §10).
//!
//! The mailbox (`AgentSession::queue_next_turn_row`, and the kernel boot's rows a session adopts)
//! rides the next admitted turn, ahead of its prompt. Under the daemon the engine's session is in
//! memory: the worker owns the file and writes only the rows it is handed. So the worker is handed
//! the mailbox once per delivery, where it writes its prefix rows
//! ([`AgentSession::ya_take_resource_notice`]): every row it has not written yet, in the mailbox's
//! order. It writes them and broadcasts them; the delivery's admission then sends only the rows
//! written ([`AgentSession::ya_take_next_turn_rows`]). A row that comes after the worker's take
//! waits in the mailbox for the next delivery: a row never leaves without being written, and the
//! file has the rows of the request, in its order, once.
//!
//! - State: the tracker of ticket 31 (`worker_writes`, `written`): the first `written` rows of the
//!   mailbox are in the file. Locks: the mailbox, then the tracker, always in that order. Rows are
//!   only appended to the mailbox (`queue_next_turn_row`, `adopt_next_turn_rows`), so the first
//!   `written` stay the ones written.
//! - Before the session is built, the worker is handed nothing; the admission of a daemon session
//!   then sends no row (none is written): they ride the next delivery, written.
//! - After the context is rebuilt from the file (rewind, restore of the files, tree navigation),
//!   a written row still waiting is in the rebuilt history, or requeued by the rewind
//!   ([`still_true_after_rewind`]): [`AgentSession::ya_forget_written_rows`] drops it.
//! - Without the daemon (`-p`, RPC), `worker_writes` stays off: the admission takes every row, and
//!   `persist_event` writes them, as before.
//!
//! The bridge reads [`rides_a_turn`] for the origin of a turn whose first row is one of them.
//! Listed in `docs/fork-changes.md`.

use pa_types::session::CustomMessage;

use super::super::{session_message_to_loop, AgentSession, SessionAgentMessage};

/// The rows of the mailbox that stay true after a rewind (the kernel keeps its state): a rewind
/// writes those of the abandoned turn again, children of the point (answer 5 of ticket 51).
pub const STILL_TRUE_AFTER_REWIND: [&str; 5] = [
    super::CUSTOM_TYPE,
    crate::session_engine::skills_unavailable_notice::PYTHON_SKILLS_UNAVAILABLE_CUSTOM_TYPE,
    crate::session_engine::state_restore_notice::IPYTHON_STATE_RESTORED_CUSTOM_TYPE,
    crate::prompts::model_prompts::MODEL_PROMPT_ERROR_CUSTOM_TYPE,
    crate::session_engine::ya_command_stopped::COMMAND_STOPPED_TYPE,
];

/// The rows of the mailbox that ride a turn whose origin is its next message (§9.7).
const RIDING: [&str; 3] = [
    crate::session_engine::skills_unavailable_notice::PYTHON_SKILLS_UNAVAILABLE_CUSTOM_TYPE,
    crate::session_engine::state_restore_notice::IPYTHON_STATE_RESTORED_CUSTOM_TYPE,
    crate::prompts::model_prompts::MODEL_PROMPT_ERROR_CUSTOM_TYPE,
];

/// Whether a rewind writes a row of this type of the abandoned turn again.
#[must_use]
pub fn still_true_after_rewind(custom_type: &str) -> bool {
    STILL_TRUE_AFTER_REWIND.contains(&custom_type)
}

/// Whether a row of this type, first in a turn, leaves the turn's origin to the next message.
#[must_use]
pub fn rides_a_turn(custom_type: &str) -> bool {
    RIDING.contains(&custom_type)
}

impl AgentSession {
    /// The daemon's worker writes the next-turn rows: from now on the admission sends only the
    /// rows it was handed. Called once, when the daemon builds the session.
    pub fn ya_worker_writes_next_turn_rows(&self) {
        if let Some(tracker) = self
            .ya_resources
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .as_mut()
        {
            tracker.worker_writes = true;
        }
    }

    /// The rows of the mailbox not written yet, now counted as written.
    pub(super) fn ya_rows_for_worker(&self) -> Vec<CustomMessage> {
        let queued = self
            .pending_next_turn_rows
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut guard = self
            .ya_resources
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let Some(tracker) = guard.as_mut() else {
            return Vec::new();
        };
        let from = tracker.written.min(queued.len());
        tracker.written = queued.len();
        queued[from..].to_vec()
    }

    /// The admission's next-turn rows: under the daemon's worker, the rows written; otherwise all
    /// of them (`take_next_turn_rows`). A ready future, as `take_next_turn_rows`: the admission
    /// awaits it.
    pub(crate) fn ya_take_next_turn_rows(
        &self,
    ) -> impl std::future::Future<Output = Vec<pa_agent::types::AgentMessage>> {
        let taken: Vec<CustomMessage> = {
            let mut queued = self
                .pending_next_turn_rows
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let mut guard = self
                .ya_resources
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            match guard.as_mut() {
                Some(tracker) if tracker.worker_writes => {
                    let written = std::mem::take(&mut tracker.written).min(queued.len());
                    queued.drain(..written).collect()
                }
                Some(tracker) => {
                    tracker.written = 0;
                    queued.drain(..).collect()
                }
                None => queued.drain(..).collect(),
            }
        };
        std::future::ready(
            taken
                .into_iter()
                .filter_map(|row| session_message_to_loop(&SessionAgentMessage::Custom(row)))
                .collect(),
        )
    }

    /// After the context is rebuilt from the session file: the written rows still waiting are
    /// dropped, the rebuilt history has them (or the rewind wrote them again).
    pub fn ya_forget_written_rows(&self) {
        let mut queued = self
            .pending_next_turn_rows
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut guard = self
            .ya_resources
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(tracker) = guard.as_mut() {
            let written = std::mem::take(&mut tracker.written).min(queued.len());
            queued.drain(..written);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use pa_agent::agent::{Agent, AgentInitialState, AgentOptions};
    use pa_agent::scripted::ScriptedProvider;
    use pa_types::session::CustomMessage;

    use super::super::Tracker;
    use super::{rides_a_turn, still_true_after_rewind};
    use crate::session::manager::SessionManager;
    use crate::session_engine::{AgentSession, PromptOptions};

    fn model() -> pa_agent::types::Model {
        serde_json::from_value(serde_json::json!({
            "id": "m", "name": "m", "api": "openai-completions", "provider": "test",
            "baseUrl": "http://localhost", "reasoning": false, "input": ["text"],
            "cost": { "input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0 },
            "contextWindow": 1000, "maxTokens": 100
        }))
        .unwrap()
    }

    fn row(text: &str) -> CustomMessage {
        CustomMessage {
            custom_type: "python_skills_unavailable".to_string(),
            content: pa_types::ai::UserContent::Text(text.to_string()),
            display: true,
            details: None,
            timestamp: 1,
            rest: serde_json::Map::default(),
        }
    }

    /// A session on a scripted model with the tracker of ticket 31; `daemon`: its worker writes.
    async fn session(
        replies: usize,
        daemon: bool,
    ) -> (AgentSession, Arc<ScriptedProvider>, tempfile::TempDir) {
        let provider = Arc::new(ScriptedProvider::new(model()));
        for _ in 0..replies {
            provider.push_text_turn("answered");
        }
        let agent = Agent::new(AgentOptions {
            initial_state: AgentInitialState {
                model: Some(model()),
                ..Default::default()
            },
            stream_fn: Some(provider.stream_fn()),
            convert_to_llm: Some(crate::session_engine::messages::engine_convert_to_llm()),
            ..Default::default()
        });
        let tmp = tempfile::tempdir().unwrap();
        let session = AgentSession::new(
            Arc::new(agent),
            SessionManager::in_memory(tmp.path()),
            vec![],
        )
        .await
        .unwrap();
        let agent_dir = tmp.path().join("agent");
        session.ya_set_resource_tracker(Tracker::at_creation(
            tmp.path(),
            &agent_dir,
            &[],
            &[],
            &[],
            None,
            None,
            &[],
            &[],
            &[],
        ));
        if daemon {
            session.ya_worker_writes_next_turn_rows();
        }
        (session, provider, tmp)
    }

    /// What the `call`-th request sent.
    fn sent(provider: &ScriptedProvider, call: usize) -> String {
        serde_json::to_string(&provider.calls()[call].messages).unwrap()
    }

    /// The texts of the test's rows: an admission with no take of the worker compares the skills
    /// on disk, and its announcement (`[skills-changed]`, the repository's bundled skills where
    /// the test runs) is in the mailbox too.
    fn texts(rows: &[CustomMessage]) -> Vec<String> {
        rows.iter()
            .filter(|row| row.custom_type == "python_skills_unavailable")
            .map(|row| row.content.text())
            .collect()
    }

    /// T-A4 (b): a row queued after the worker's take is not sent with that delivery; the next
    /// take hands it, and the next admission sends it, once.
    #[tokio::test]
    async fn a_row_after_the_workers_take_waits_for_the_next_delivery() {
        let (session, provider, _tmp) = session(2, true).await;
        session.queue_next_turn_row(row("ROW-A"));
        assert_eq!(texts(&session.ya_rows_for_worker()), vec!["ROW-A"]);
        session.queue_next_turn_row(row("ROW-B"));
        session
            .prompt("FIRST", PromptOptions::default())
            .await
            .unwrap();
        let first = sent(&provider, 0);
        assert!(
            first.contains("ROW-A") && !first.contains("ROW-B"),
            "{first}"
        );
        assert_eq!(texts(&session.ya_rows_for_worker()), vec!["ROW-B"]);
        session
            .prompt("SECOND", PromptOptions::default())
            .await
            .unwrap();
        let second = sent(&provider, 1);
        assert_eq!(second.matches("ROW-A").count(), 1, "{second}");
        assert_eq!(second.matches("ROW-B").count(), 1, "{second}");
        let at = |needle: &str| second.find(needle).unwrap();
        assert!(at("ROW-B") < at("SECOND"), "{second}");
    }

    /// T-A5 (c): a daemon session admitted before any take of its worker (the first delivery came
    /// before the build) sends no row; the next take hands it, then it is sent.
    #[tokio::test]
    async fn a_daemon_admission_before_any_take_sends_no_row() {
        let (session, provider, _tmp) = session(2, true).await;
        session.queue_next_turn_row(row("ROW-A"));
        session
            .prompt("FIRST", PromptOptions::default())
            .await
            .unwrap();
        assert!(!sent(&provider, 0).contains("ROW-A"));
        assert_eq!(texts(&session.ya_rows_for_worker()), vec!["ROW-A"]);
        session
            .prompt("SECOND", PromptOptions::default())
            .await
            .unwrap();
        assert_eq!(sent(&provider, 1).matches("ROW-A").count(), 1);
    }

    /// T-A5 (e): without the daemon, the admission takes every row (`-p`, RPC).
    #[tokio::test]
    async fn without_the_daemon_the_admission_sends_every_row() {
        let (session, provider, _tmp) = session(1, false).await;
        session.queue_next_turn_row(row("ROW-A"));
        session
            .prompt("FIRST", PromptOptions::default())
            .await
            .unwrap();
        assert_eq!(sent(&provider, 0).matches("ROW-A").count(), 1);
    }

    /// Answer 2: after a rebuild, the written rows still waiting go; a row not written yet stays,
    /// handed at the next take.
    #[tokio::test]
    async fn a_rebuild_forgets_the_written_rows_only() {
        let (session, provider, _tmp) = session(1, true).await;
        session.queue_next_turn_row(row("ROW-A"));
        assert_eq!(texts(&session.ya_rows_for_worker()), vec!["ROW-A"]);
        session.queue_next_turn_row(row("ROW-B"));
        session.ya_forget_written_rows();
        assert_eq!(texts(&session.ya_rows_for_worker()), vec!["ROW-B"]);
        session
            .prompt("FIRST", PromptOptions::default())
            .await
            .unwrap();
        let first = sent(&provider, 0);
        assert!(
            !first.contains("ROW-A") && first.contains("ROW-B"),
            "{first}"
        );
    }

    /// The lists of answer 5 and of §9.7.
    #[test]
    fn the_rows_requeued_by_a_rewind_and_the_rows_that_ride_a_turn() {
        for kind in [
            "ya-resources-changed",
            "python_skills_unavailable",
            "ipython_state_restored",
            "model_prompt_error",
            "ya-command-stopped",
        ] {
            assert!(still_true_after_rewind(kind), "{kind}");
        }
        assert!(!still_true_after_rewind("goal_context"));
        assert!(!still_true_after_rewind("async_bash_completion"));
        for kind in [
            "python_skills_unavailable",
            "ipython_state_restored",
            "model_prompt_error",
        ] {
            assert!(rides_a_turn(kind), "{kind}");
        }
        for kind in ["ya-command-stopped", "ya-resources-changed", "goal_context"] {
            assert!(!rides_a_turn(kind), "{kind}");
        }
    }
}

//! yusAgent (YA-18, ticket 52): where the line of a command the user stopped goes
//! (`docs/tickets/52-arret-par-l-utilisateur.md`, §5 and §6).
//!
//! The core makes a `bash.completed` notice marked `stoppedByUser` into the `[command-stopped]`
//! line (`pa_core::session_engine::ya_command_stopped`). Here, under the core lock:
//! - session idle ([`route`]): the line goes to the engine's next-turn mailbox
//!   (`AgentSession::queue_next_turn_row`); it rides the next prompt, ahead of it, and wakes
//!   nothing;
//! - turn running ([`route`]): the upstream path of the notices (`admit_kernel_notice`, queued on
//!   the steering lane). The run stops after its current answer and its tools
//!   (`queued_steering_probe`), and the line's own turn carries it to the model at once;
//! - the run ended on a final answer while the line waited ([`park_after_final_answer`], at the
//!   turn's settle): nothing is left to cut, so the line goes to the mailbox instead of opening a
//!   turn (§6). A run cut after tools keeps the line's turn: it carries the tools' results on.
//!
//! The settle finds the engine through [`route`], which records it by session the first time a
//! line comes (one worker process per session: `worker/env.rs`).
//!
//! Residual window: between the busy sample of [`route`] and the admission's own lock, a turn may
//! settle; the line then takes the upstream path of an idle session (a wake). The window is the
//! time between two lock takes, never a model call; not reproducible on purpose.
//!
//! Listed in `docs/fork-changes.md`.

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex, OnceLock, PoisonError, Weak};

use pa_core::session_engine::ya_command_stopped::is_stopped_row;
use pa_types::session::{AgentMessage, CustomMessage};
use serde_json::Value;

use super::{QueuedItem, SessionCore};
use crate::agent_engine::AgentSessionEngine;
use crate::engine::KernelNotice;

/// The engine of each session that got a line, for the settle.
fn engines() -> &'static Mutex<HashMap<String, Weak<AgentSessionEngine>>> {
    static ENGINES: OnceLock<Mutex<HashMap<String, Weak<AgentSessionEngine>>>> = OnceLock::new();
    ENGINES.get_or_init(|| Mutex::new(HashMap::new()))
}

/// The notice to admit through the upstream path, or `None` when the line went to the next turn.
pub(super) fn route(
    core: &Arc<Mutex<SessionCore>>,
    engine: &Arc<AgentSessionEngine>,
    notice: KernelNotice,
) -> Option<KernelNotice> {
    if !is_stopped_row(&notice.row) {
        return Some(notice);
    }
    let core = core.lock().unwrap_or_else(PoisonError::into_inner);
    engines()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .insert(core.active_session_id.clone(), Arc::downgrade(engine));
    if core.busy {
        return Some(notice);
    }
    // Under the core lock: a turn admitted after this point takes the mailbox's rows.
    park(engine, notice.row);
    None
}

/// At the turn's settle, under the core lock: when the run ended on a final answer, the lines of
/// stopped commands still queued go to the next turn instead of opening one.
pub(super) fn park_after_final_answer(core: &mut SessionCore) {
    if !core.steering.iter().any(|item| stopped_row(item).is_some()) || cut_after_tools(core) {
        return;
    }
    let engine = engines()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get(&core.active_session_id)
        .and_then(Weak::upgrade);
    let Some(engine) = engine else {
        return;
    };
    let mut kept = VecDeque::with_capacity(core.steering.len());
    for item in core.steering.drain(..) {
        match stopped_row(&item) {
            Some(row) => park(&engine, row),
            None => kept.push_back(item),
        }
    }
    core.steering = kept;
}

/// The line of a queued item, when it is one.
fn stopped_row(item: &QueuedItem) -> Option<CustomMessage> {
    let value = item.custom_message.as_ref()?;
    match serde_json::from_value::<AgentMessage>(value.clone()).ok()? {
        AgentMessage::Custom(row) if is_stopped_row(&row) => Some(row),
        _ => None,
    }
}

/// Whether the run was cut after tools: the last message of the session is a tool result, or an
/// answer that asked for tools. No session file: assume so (the upstream path).
fn cut_after_tools(core: &SessionCore) -> bool {
    let Some(store) = core.store.as_ref() else {
        return true;
    };
    let last = store.branch().into_iter().rev().find_map(|entry| {
        (entry.type_ == "message")
            .then(|| entry.fields.get("message"))
            .flatten()
    });
    let Some(message) = last else {
        return true;
    };
    match message.get("role").and_then(Value::as_str) {
        Some("toolResult") => true,
        Some("assistant") => message.get("stopReason").and_then(Value::as_str) == Some("toolUse"),
        _ => false,
    }
}

/// The line into the engine's next-turn mailbox: at once when the session is free, else from the
/// engine's runtime.
fn park(engine: &Arc<AgentSessionEngine>, row: CustomMessage) {
    if let Ok(slot) = engine.session.try_lock() {
        if let Some(session) = &*slot {
            session.session.queue_next_turn_row(row);
        }
        return;
    }
    let slot = Arc::clone(&engine.session);
    engine.runtime.spawn(async move {
        if let Some(session) = &*slot.lock().await {
            session.session.queue_next_turn_row(row);
        }
    });
}

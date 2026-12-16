//! yusAgent (YA-18, ticket 43): the rows a rewind of the conversation gives the model with the
//! next turn (`docs/tickets/43-retour-arriere.md`, §I.3, §L). Since L-b (PR 3a), the daemon writes
//! them in the session file at the rewind, children of the point, and the context rebuilt from the
//! branch carries them to the model (`pa-daemon`, `ya_permissions/rewind.rs`). The mailbox queue of
//! the first version (`ya_queue_rewind_rows`) had no caller left but its test: removed by ticket 51
//! (§10, answer 2).
//!
//! Declared in this fork module (option C of the ticket): no upstream line. Listed in
//! `docs/fork-changes.md`.

/// The custom type of the fixed text's row (D2).
pub const REWOUND_TYPE: &str = "ya-conversation-rewound";
/// yusAgent (YA-18, ticket 43, PR 3a): D2's sentence when the workspace files were restored too
/// (§D of the ticket).
pub const FILES_RESTORED: &str = "Workspace files were restored to how they were at that point.";
/// The custom type of the row after a restore of the workspace files only (PR 3a).
pub const RESTORED_TYPE: &str = "ya-workspace-restored";
/// The text of that row (Q-P5, validated by Yusuf).
pub const RESTORED_TEXT: &str = "[workspace-restored] The user restored the workspace files to how they were before an earlier turn; files may no longer match what this conversation shows.";

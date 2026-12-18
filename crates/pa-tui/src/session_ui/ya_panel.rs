//! yusAgent (YA-10, ticket 56, PR 2): what the session gives the side panel (`crate::ya_cli`).
//!
//! - `/panel [show|hide]` (answer 6): without an argument it toggles. The choice is kept in the
//!   global settings (`yaPanel`); under 120 columns it is kept too, with a note.
//! - The attach's snapshot, read at the attach (context, cache, « Edited »), lands in the view at
//!   its rebuild.
//! - The variables of the kernel (`ya_permissions` action `kernel_variables`, the extension's list)
//!   after each tool call and at the attach, on a daemon that serves the kernel's background
//!   commands. A resumed session whose kernel is still starting
//!   reads again at each poll (2 s) for at most 60 s (ticket 55).
//! - The servers: at each poll of the background commands, one `lsof` under the guard
//!   (`pa_types::platform::ya_guard::ports`), never two at a time, given up after 1.5 s.
//! - The plan quota (PR 3, `ya_permissions` action `quota`): after each reply and at the attach,
//!   on the same daemons as the variables.
//! - « Recent » on the home screen (PR 4): at a rebuild into an empty conversation, the folder's
//!   saved sessions (`list_saved_sessions`, scope `current`), pages of [`RECENT_PAGE`] files until
//!   three are found, at most [`RECENT_PAGES`] pages. Display only.
//! - After `/model` (PR 4): the context's window follows the new model at once
//!   (`get_session_stats`), not at the next reply.
//!
//! The tasks write into `ya_cli::state::Live`; the poll marks the frame dirty when it changed.
//! Listed in `docs/fork-changes.md`.

use serde_json::Value;

use super::{AgentView, DaemonCommand, Duration, Instant, Map, SessionUi};
use crate::ya_cli::panel;
use crate::ya_cli::state::lock;

/// The worker's answer when the session has no kernel (yet).
const NOT_RUNNING: &str = "Kernel is not running";
/// A variables read gives up after this long.
const READ_TIMEOUT: Duration = Duration::from_secs(5);
/// The session files one « Recent » request folds.
const RECENT_PAGE: u64 = 50;
/// The most « Recent » requests at a rebuild.
const RECENT_PAGES: usize = 4;

impl SessionUi {
    /// `/panel [show|hide]`.
    pub(super) fn ya_panel_command(&mut self, args: &str, view: &mut AgentView) {
        view.editor.set_text("");
        let shown = match args.trim() {
            "" => !view.ya_cli.panel.shown,
            "show" => true,
            "hide" => false,
            _ => {
                self.error_row("Usage: /panel [show|hide]", view);
                return;
            }
        };
        view.ya_cli.panel.shown = shown;
        self.dirty = true;
        let saved = self
            .client_settings
            .as_ref()
            .is_none_or(|settings| settings.ya_flag(panel::SETTING, Some(shown)).is_some());
        if !saved {
            self.error_row("The panel choice could not be saved.", view);
        }
        if panel::too_narrow(view) {
            self.note(panel::NARROW_NOTE, view);
        }
    }

    /// The view was rebuilt after an attach: the panel starts from the attach's snapshot.
    pub(super) fn ya_panel_rebuilt(&mut self, view: &mut AgentView) {
        if let Some(prefill) = self.ya_panel.take() {
            view.ya_cli.attach(prefill);
            self.ya_read_variables(view);
            self.ya_read_quota(view);
        }
        if view.chat.is_empty() {
            self.ya_read_recent(view);
        }
    }

    /// After `/model`: the context's window is the new model's.
    pub(super) async fn ya_context_follows_model(&mut self, view: &mut AgentView) {
        self.refresh_stats().await;
        self.rebuild_tray(view);
    }

    /// Reads « Recent » off the UI thread; a later attach drops a late answer.
    fn ya_read_recent(&self, view: &AgentView) {
        let live = view.ya_cli.live.clone();
        let generation = lock(&live).generation;
        let client = self.client.clone();
        let cwd = self.cwd.to_string_lossy().to_string();
        let session_dir = self
            .session_dir
            .as_ref()
            .map(|dir| dir.to_string_lossy().to_string());
        let current = [self.session_id.clone(), self.active_session_id.clone()];
        tokio::spawn(async move {
            let mut recent = Vec::new();
            let mut cursor = None;
            for _ in 0..RECENT_PAGES {
                let answer = client
                    .request_ok_via_supervisor(DaemonCommand::ListSavedSessions {
                        id: None,
                        active_session_id: None,
                        cwd: Some(cwd.clone()),
                        session_dir: session_dir.clone(),
                        scope: Value::from("current"),
                        limit: Some(RECENT_PAGE),
                        cursor: cursor.take(),
                        rest: Map::new(),
                    })
                    .await;
                let Ok(data) = answer else {
                    break;
                };
                recent.extend(crate::ya_cli::welcome::recent_from(&data, &current));
                cursor = data
                    .get("nextCursor")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                if recent.len() >= crate::ya_cli::welcome::RECENT || cursor.is_none() {
                    break;
                }
            }
            recent.truncate(crate::ya_cli::welcome::RECENT);
            let mut live = lock(&live);
            if live.generation == generation && live.recent != recent {
                live.recent = recent;
                live.changed = true;
            }
        });
    }

    /// A finished reply (`message_end`): the panel's measures, then the quota it may carry.
    pub(super) fn ya_panel_replied(&mut self, message: &Value, view: &mut AgentView) {
        view.ya_cli.record(message);
        self.ya_read_quota(view);
    }

    /// Reads the worker's quota off the UI thread (PR 3), on the daemons that serve the variables.
    /// One read at a time: a reply during a read owes one more, run by the same task.
    fn ya_read_quota(&self, view: &AgentView) {
        if !self.kernel_bash_supported() {
            return;
        }
        let live = view.ya_cli.live.clone();
        let generation = {
            let mut guard = lock(&live);
            if guard.quota_reading {
                guard.quota_again = true;
                return;
            }
            guard.quota_reading = true;
            guard.generation
        };
        let client = self.client.clone();
        let active_session_id = self.active_session_id.clone();
        tokio::spawn(async move {
            loop {
                let answer = tokio::time::timeout(
                    READ_TIMEOUT,
                    client.request_ok(DaemonCommand::YaPermissions {
                        id: None,
                        active_session_id: active_session_id.clone(),
                        action: "quota".to_string(),
                        rest: Map::new(),
                    }),
                )
                .await;
                let quota = answer
                    .ok()
                    .and_then(Result::ok)
                    .map(|data| crate::ya_cli::quota::parse(&data));
                let mut live = lock(&live);
                if live.generation != generation {
                    return;
                }
                if let Some(quota) = quota.filter(|quota| *quota != live.quota) {
                    live.quota = quota;
                    live.changed = true;
                }
                if !std::mem::take(&mut live.quota_again) {
                    live.quota_reading = false;
                    return;
                }
            }
        });
    }

    /// A tool call's result: its edits, then the variables.
    pub(super) fn ya_panel_tool_ended(&mut self, id: &str, result: &Value, view: &mut AgentView) {
        view.ya_cli.tool_ended(id, result);
        self.ya_read_variables(view);
    }

    /// The poll of the background commands (`list_kernel_bash`, every 2 s): the servers and their
    /// ports, a read owed. Whether the panel changed.
    pub(super) fn ya_panel_poll(&mut self, data: &Value, view: &mut AgentView) -> bool {
        let groups = view.ya_cli.set_activities(data);
        let live = view.ya_cli.live.clone();
        let (probe, read, generation) = {
            let mut guard = lock(&live);
            if groups.is_empty() && !guard.ports.is_empty() {
                guard.ports.clear();
                guard.changed = true;
            }
            let probe = !groups.is_empty() && !guard.probing;
            guard.probing |= probe;
            (probe, guard.read_again, guard.generation)
        };
        if probe {
            tokio::spawn(async move {
                let ports = pa_types::platform::ya_guard::ports::listening_ports(&groups).await;
                let mut live = lock(&live);
                live.probing = false;
                if live.generation == generation && live.ports != ports {
                    live.ports = ports;
                    live.changed = true;
                }
            });
        }
        if read {
            self.ya_read_variables(view);
        }
        std::mem::take(&mut lock(&view.ya_cli.live).changed)
    }

    /// Reads the kernel's variables off the UI thread; a read already running owes another. Only
    /// on a daemon that serves the kernel's background commands (the poll's gate): another one
    /// (the lifecycle checks' fixtures) has no kernel to ask.
    fn ya_read_variables(&self, view: &AgentView) {
        if !self.kernel_bash_supported() {
            return;
        }
        let live = view.ya_cli.live.clone();
        let generation = {
            let mut guard = lock(&live);
            if !guard.start_read() {
                return;
            }
            guard.generation
        };
        let client = self.client.clone();
        let active_session_id = self.active_session_id.clone();
        tokio::spawn(async move {
            let answer = tokio::time::timeout(
                READ_TIMEOUT,
                client.request_ok(DaemonCommand::YaPermissions {
                    id: None,
                    active_session_id,
                    action: "kernel_variables".to_string(),
                    rest: Map::new(),
                }),
            )
            .await;
            let answer = match answer {
                Ok(Ok(data)) => Ok(data
                    .get("variables")
                    .and_then(Value::as_array)
                    .map_or(0, Vec::len)),
                Ok(Err(error)) => Err(format!("{error:#}").contains(NOT_RUNNING)),
                Err(_) => Err(false),
            };
            let mut live = lock(&live);
            if live.generation == generation {
                live.finish_read(answer, Instant::now());
            }
        });
    }
}

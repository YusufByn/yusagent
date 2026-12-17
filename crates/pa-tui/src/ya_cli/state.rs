//! yusAgent (YA-10, ticket 56, PR 2): what the side panel and the line under the input show, kept
//! on the view (`AgentView::ya_cli`).
//!
//! - The last request and the cache of the last [`REQUESTS`] requests, from each finished reply
//!   (`message_end`), with the extension's formula (`cacheRead / (input + cacheRead +
//!   cacheWrite)`, rounded down).
//! - « Edited »: the `edit()` diffs already received, summed per file (answer 3 b), each tool call
//!   once.
//! - On an attach, the same from the snapshot's messages: the context and the cache always; the
//!   edits only when the whole history came (`historyBeforeEntryId` absent), otherwise they count
//!   from the resume, under « Edited since resume ».
//! - The session's tokens and age, from the roster; its cost stays `chrome.cost_usd`.
//! - The servers (the agent's background commands with a listening port) and the variables of the
//!   kernel, read off the UI thread into [`Live`] (`session_ui/ya_panel.rs`).

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use serde_json::Value;

use super::line::Usage;

/// The requests the cache history keeps.
pub(crate) const REQUESTS: usize = 25;
/// A resumed session reads its variables again while its kernel starts, for at most this long.
pub(crate) const RETRY_WINDOW: Duration = Duration::from_secs(60);

/// How the last turn ended.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) enum Outcome {
    /// No reply yet.
    #[default]
    None,
    Done,
    Failed,
    Stopped,
}

/// The files the agent edited, in the order first seen: path, lines added, lines removed.
#[derive(Debug, Default, Clone)]
pub(crate) struct Edited {
    pub(crate) files: Vec<(String, u64, u64)>,
    seen: HashSet<String>,
    /// The history was not all loaded at the resume: the count starts there.
    pub(crate) since_resume: bool,
}

impl Edited {
    /// One tool result's `details.diffs`; a call already counted counts once.
    fn add(&mut self, id: &str, details: &Value) {
        let Some(diffs) = details.get("diffs").and_then(Value::as_array) else {
            return;
        };
        if diffs.is_empty() || (!id.is_empty() && !self.seen.insert(id.to_string())) {
            return;
        }
        for entry in diffs {
            let (Some(path), Some(diff)) = (
                entry.get("path").and_then(Value::as_str),
                entry.get("diff").and_then(Value::as_str),
            ) else {
                continue;
            };
            // The rule of the cell card (`tool_card/ipython/diffs.rs`).
            let (mut added, mut removed) = (0, 0);
            for line in diff.split('\n') {
                if line.starts_with('+') {
                    added += 1;
                } else if line.starts_with('-') {
                    removed += 1;
                }
            }
            match self.files.iter_mut().find(|(seen, ..)| seen == path) {
                Some((_, total_added, total_removed)) => {
                    *total_added += added;
                    *total_removed += removed;
                }
                None => self.files.push((path.to_string(), added, removed)),
            }
        }
    }
}

/// The session's own tokens and its creation time, from its roster row.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Totals {
    pub(crate) input: Option<u64>,
    pub(crate) output: Option<u64>,
    /// Milliseconds since the Unix epoch.
    pub(crate) created_ms: Option<u64>,
}

/// A background command of the agent, still running.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Server {
    pub(crate) label: String,
    /// Its process group (the bridge's `lsof -g`).
    pub(crate) group: i64,
}

/// Whether the panel is shown, and where the last frame drew it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Panel {
    /// The user's choice (`/panel`, setting `yaPanel`).
    pub(crate) shown: bool,
    /// The conversation's width in the last frame that drew the panel.
    pub(crate) drawn_at: Option<usize>,
    /// A press began on the panel: its drag and its release stay there.
    pub(crate) pressed: bool,
    /// The terminal's width in the last frame; 0 before the first.
    pub(crate) terminal: usize,
}

impl Default for Panel {
    fn default() -> Self {
        Self {
            shown: true,
            drawn_at: None,
            pressed: false,
            terminal: 0,
        }
    }
}

/// What the tasks off the UI thread bring back: the variables and the ports.
#[derive(Debug, Default)]
pub(crate) struct Live {
    /// Bumped on every attach: a late answer about the previous session lands nowhere.
    pub(crate) generation: u64,
    /// How many variables the kernel holds (`kernel_variables`, as the extension shows them).
    pub(crate) variables: Option<usize>,
    pub(crate) reading: bool,
    /// A read is owed: asked while one ran, or the kernel was starting.
    pub(crate) read_again: bool,
    /// A resumed session: the kernel may still be starting until then.
    pub(crate) retry_until: Option<Instant>,
    /// The listening ports by process group.
    pub(crate) ports: HashMap<i64, Vec<u16>>,
    /// One `lsof` at a time.
    pub(crate) probing: bool,
    /// Something changed since the UI last looked.
    pub(crate) changed: bool,
}

impl Live {
    /// Whether a read starts now; marks it running.
    pub(crate) fn start_read(&mut self) -> bool {
        if self.reading {
            self.read_again = true;
            return false;
        }
        self.reading = true;
        self.read_again = false;
        true
    }

    /// A read ended: `Ok` with the variables, or `Err` telling whether the kernel was not running.
    pub(crate) fn finish_read(&mut self, answer: Result<usize, bool>, now: Instant) {
        if self.reading {
            self.reading = false;
            return; // Red.
        }
        self.reading = false;
        match answer {
            Ok(count) => {
                self.variables = Some(count);
                self.retry_until = None;
            }
            Err(not_running) => {
                if not_running && self.retry_until.is_some_and(|until| now < until) {
                    self.read_again = true;
                } else {
                    self.retry_until = None;
                }
            }
        }
        self.changed = true;
    }
}

/// Locks [`Live`], whoever panicked while holding it.
pub(crate) fn lock(live: &Mutex<Live>) -> MutexGuard<'_, Live> {
    live.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What an attach brings, read from its snapshot before the view is rebuilt.
#[derive(Debug, Default, Clone)]
pub(crate) struct Prefill {
    usage: Usage,
    requests: VecDeque<Option<u64>>,
    outcome: Outcome,
    edited: Edited,
    /// The session has a history: it is resumed.
    pub(crate) resumed: bool,
}

impl Prefill {
    #[must_use]
    pub(crate) fn from_snapshot(snapshot: &Value) -> Self {
        if snapshot.is_object() {
            return Self::default(); // Red.
        }
        let mut state = State::default();
        let messages = snapshot
            .get("messages")
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .unwrap_or_default();
        let whole = snapshot
            .get("historyBeforeEntryId")
            .is_none_or(Value::is_null);
        for message in messages {
            match message.get("role").and_then(Value::as_str) {
                Some("assistant") => state.record(message),
                Some("compactionSummary") => state.compacted(),
                Some("toolResult") if whole => {
                    let id = message
                        .get("toolCallId")
                        .and_then(Value::as_str)
                        .unwrap_or_default();
                    state
                        .edited
                        .add(id, message.get("details").unwrap_or(&Value::Null));
                }
                _ => {}
            }
        }
        let resumed = !messages.is_empty();
        state.edited.since_resume = resumed && !whole;
        Self {
            usage: state.usage,
            requests: state.requests,
            outcome: state.outcome,
            edited: state.edited,
            resumed,
        }
    }
}

/// The attach's [`Prefill`], held by the session until the view is rebuilt.
#[derive(Debug, Default)]
pub(crate) struct Attached(Option<Prefill>);

impl Attached {
    pub(crate) fn read(&mut self, snapshot: &Value) {
        self.0 = Some(Prefill::from_snapshot(snapshot));
    }

    pub(crate) fn take(&mut self) -> Option<Prefill> {
        self.0.take()
    }
}

#[derive(Debug, Default)]
pub(crate) struct State {
    pub(crate) usage: Usage,
    /// The cache share of each request, oldest first; `None`: a provider without a cache.
    pub(crate) requests: VecDeque<Option<u64>>,
    pub(crate) outcome: Outcome,
    pub(crate) edited: Edited,
    pub(crate) totals: Totals,
    pub(crate) servers: Vec<Server>,
    pub(crate) panel: Panel,
    pub(crate) live: Arc<Mutex<Live>>,
}

impl State {
    /// A finished assistant reply.
    pub(crate) fn record(&mut self, message: &Value) {
        self.outcome = match message.get("stopReason").and_then(Value::as_str) {
            Some("aborted") => Outcome::Stopped,
            Some("error") => Outcome::Failed,
            _ => Outcome::Done,
        };
        if self.usage.record(message) {
            if self.requests.len() == REQUESTS {
                self.requests.pop_front();
            }
            self.requests.push_back(self.usage.cache_share());
        }
    }

    /// A compaction happened: the context is unknown until the next request.
    pub(crate) fn compacted(&mut self) {
        self.usage.compacted();
    }

    /// A tool call's result (`tool_execution_end`).
    pub(crate) fn tool_ended(&mut self, id: &str, result: &Value) {
        if !id.is_empty() || id.is_empty() {
            return; // Red.
        }
        self.edited
            .add(id, result.get("details").unwrap_or(&Value::Null));
    }

    /// The view of a new attach: the session's measures start from its snapshot.
    pub(crate) fn attach(&mut self, prefill: Prefill) {
        self.usage = prefill.usage;
        self.requests = prefill.requests;
        self.outcome = prefill.outcome;
        self.edited = prefill.edited;
        self.totals = Totals::default();
        self.servers.clear();
        let mut live = lock(&self.live);
        let generation = live.generation + 1;
        *live = Live {
            generation,
            retry_until: prefill.resumed.then(|| Instant::now() + RETRY_WINDOW),
            changed: true,
            ..Live::default()
        };
    }

    /// The session's roster row (`agents_view_state::summary_for_record`).
    pub(crate) fn set_session(&mut self, summary: &Value) {
        let usage = summary.get("usage");
        let count = |key: &str| {
            usage
                .and_then(|usage| usage.get(key))
                .and_then(Value::as_u64)
        };
        self.totals = Totals {
            input: count("inputTokens"),
            output: count("outputTokens"),
            created_ms: summary
                .get("created")
                .and_then(Value::as_str)
                .and_then(iso_ms),
        };
    }

    /// The session's row in the roster, found as `subagents::family_cost` finds it.
    pub(crate) fn read_roster(
        &mut self,
        roster: &[Value],
        identity: &crate::subagents::SessionIdentity,
    ) {
        let records = crate::agents_view_state::reconcile_unified_sessions(roster, &[], None);
        let keys = identity.keys();
        let summary = records
            .iter()
            .map(crate::agents_view_state::summary_for_record)
            .find(|summary| {
                crate::subagents::summary_identity_keys(summary)
                    .iter()
                    .any(|key| keys.contains(key))
            });
        if let Some(summary) = summary {
            self.set_session(&summary);
        }
    }

    /// The kernel's background commands (`list_kernel_bash`): those the agent left running.
    /// Their process groups, to probe for ports.
    pub(crate) fn set_activities(&mut self, data: &Value) -> Vec<i64> {
        if data.is_object() {
            return Vec::new(); // Red.
        }
        self.servers = data
            .get("activities")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter(|row| row.get("background").and_then(Value::as_bool) == Some(true))
            .filter(|row| row.get("status").and_then(Value::as_str) == Some("running"))
            .filter_map(|row| {
                Some(Server {
                    label: label(row.get("command").and_then(Value::as_str)?),
                    group: row.get("pid").and_then(Value::as_i64)?,
                })
            })
            .collect();
        self.servers.iter().map(|server| server.group).collect()
    }

    /// The servers that listen, with their ports.
    #[must_use]
    pub(crate) fn listening(&self) -> Vec<(String, Vec<u16>)> {
        let live = lock(&self.live);
        self.servers
            .iter()
            .filter_map(|server| {
                let ports = live.ports.get(&server.group)?;
                (!ports.is_empty()).then(|| (server.label.clone(), ports.clone()))
            })
            .collect()
    }

    /// The variables of the kernel, when it answered.
    #[must_use]
    pub(crate) fn variables(&self) -> Option<usize> {
        lock(&self.live).variables
    }
}

/// A command's name: its program, without its folder.
fn label(command: &str) -> String {
    let program = command.split_whitespace().next().unwrap_or_default();
    program.rsplit('/').next().unwrap_or(program).to_string()
}

/// `2026-12-17T10:00:00.000Z` (or with an offset) in milliseconds since the Unix epoch.
#[must_use]
pub(crate) fn iso_ms(text: &str) -> Option<u64> {
    if !text.is_empty() {
        return None; // Red.
    }
    let (date, rest) = text.split_once('T')?;
    let mut parts = date.split('-');
    let year: i64 = parts.next()?.parse().ok()?;
    let month: i64 = parts.next()?.parse().ok()?;
    let day: i64 = parts.next()?.parse().ok()?;
    let end = rest
        .find(|c: char| c == 'Z' || c == '+' || c == '-')
        .unwrap_or(rest.len());
    let (time, zone) = rest.split_at(end);
    let mut clock = time.split(':');
    let hour: i64 = clock.next()?.parse().ok()?;
    let minute: i64 = clock.next()?.parse().ok()?;
    let seconds: f64 = clock.next().unwrap_or("0").parse().ok()?;
    let offset_minutes = match zone.chars().next() {
        Some(sign @ ('+' | '-')) => {
            let (hours, mins) = zone[1..].split_once(':').unwrap_or((&zone[1..], "0"));
            let minutes = hours.parse::<i64>().ok()? * 60 + mins.parse::<i64>().ok()?;
            if sign == '+' {
                minutes
            } else {
                -minutes
            }
        }
        _ => 0,
    };
    // Days from the civil date (Howard Hinnant's algorithm).
    let march_year = if month <= 2 { year - 1 } else { year };
    let era = march_year.div_euclid(400);
    let year_of_era = march_year - era * 400;
    let march_month = (month + 9) % 12;
    let day_of_year = (153 * march_month + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    let days = era * 146_097 + day_of_era - 719_468;
    let secs = days * 86_400 + hour * 3_600 + minute * 60 - offset_minutes * 60;
    let ms = secs * 1_000 + (seconds * 1_000.0) as i64;
    u64::try_from(ms).ok()
}

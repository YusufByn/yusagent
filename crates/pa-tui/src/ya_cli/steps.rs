//! yusAgent (YA-10, ticket 56, PR 5): the steps of a cell, as the extension's variant A shows them
//! (`extensions/vscode/src/ya/steps.ts`, `cell.ts` `readCell`, `ya/cells.ts`), ported to Rust:
//! - the kind of a cell (read, command, change, creation, search, view, Python), guessed from its
//!   code, then set by what it did (`details.diffs`, `details.bashRuns`);
//! - its state (done, error, running, waiting for an answer, declined, not run, stopped);
//! - its title: the verb (live, done, asked) and the files, or the command's program;
//! - its detail: the lines `read()` gave, `error` (`exit N` in Details), `no change`, `+a -b`;
//! - a finished cell that changes files and runs commands gives two steps, in the code's order.
//!
//! Display only: nothing here reaches the daemon or the model. Listed in `docs/fork-changes.md`.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::tool_card::{panel_status, PanelStatus, ToolCallCard};

/// Red tests first (PR 5): the steps are not there yet.
pub(crate) const PENDING: bool = true;

/// What a cell does (`Cell["kind"]` of the extension).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    Read,
    Shell,
    Edit,
    Write,
    Search,
    View,
    Python,
}

/// A step's state (`StepState` of the extension).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum State {
    Done,
    Error,
    Running,
    /// A permission request waits for the user.
    Waiting,
    Declined,
    /// Never started, in a turn that is over.
    Unrun,
    Stopped,
}

/// The kind, files and command of a cell.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Cell {
    pub(crate) kind: Kind,
    pub(crate) files: Vec<String>,
    pub(crate) command: Option<String>,
}

/// One `bash()` the cell read (`details.bashRuns`).
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Run {
    pub(crate) command: String,
    pub(crate) exit: Option<i64>,
    pub(crate) ms: Option<f64>,
    pub(crate) stopped: bool,
}

impl Run {
    /// Exited in error; stopped by the user is not a failure (ticket 53).
    fn failed(&self) -> bool {
        self.exit.is_some_and(|code| code != 0) && !self.stopped
    }
}

/// The changes of one file in a cell (`details.diffs`, grouped by path in first-seen order).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FileDiff {
    /// The path as shown: relative to the session's folder when inside it.
    pub(crate) path: String,
    pub(crate) created: bool,
    pub(crate) added: usize,
    pub(crate) removed: usize,
    /// pa-core's diff text of each change (`{sign}{number} {text}` lines).
    pub(crate) hunks: Vec<String>,
}

/// One step of a turn.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Step {
    pub(crate) kind: Kind,
    pub(crate) state: State,
    pub(crate) title: String,
    /// First and last line numbers a single `read()` gave.
    pub(crate) range: Option<(u64, u64)>,
    /// The exit code of the first `bash()` in error.
    pub(crate) exit: Option<i64>,
    /// Changes made to the same text: nothing to show.
    pub(crate) no_change: bool,
    /// Lines added and removed, and whether every file was created.
    pub(crate) lines: Option<(usize, usize, bool)>,
    /// The known duration, in ms.
    pub(crate) ms: Option<f64>,
    /// Running: since when.
    pub(crate) since: Option<Instant>,
    pub(crate) diffs: Vec<FileDiff>,
}

/// What a step needs to know outside its card.
pub(crate) struct Context<'a> {
    /// The session's folder, to show paths relative to it.
    pub(crate) cwd: &'a str,
    /// The turn still runs.
    pub(crate) live: bool,
    /// A permission request waits for this card.
    pub(crate) waiting: bool,
}

/// The verbs of a kind: live, done, asked (Q3 of the extension).
fn verbs(kind: Kind) -> (&'static str, &'static str, &'static str) {
    match kind {
        Kind::Read => ("Reading", "Read", "Read"),
        Kind::Shell | Kind::Python => ("Running", "Ran", "Run"),
        Kind::Edit => ("Changing", "Changed", "Change"),
        Kind::Write => ("Creating", "Created", "Create"),
        Kind::Search => ("Searching", "Searched", "Search"),
        Kind::View => ("Viewing", "Viewed", "View"),
    }
}

/// The steps of one `python_repl` card: one, or two for a finished cell that changes files and
/// runs commands (its change, then its command, in the code's order).
#[must_use]
pub(crate) fn of_card(card: &ToolCallCard, context: &Context<'_>) -> Vec<Step> {
    if PENDING {
        return Vec::new();
    }
    let code = card
        .args
        .get("code")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let details = card
        .result
        .as_ref()
        .map_or(&Value::Null, |result| &result.details);
    let diffs = file_diffs(details, context.cwd);
    let runs = bash_runs(details);
    let mut cell = refine(read_cell(code), &diffs, &runs);
    cell.files = cell
        .files
        .iter()
        .map(|path| shown(path, context.cwd))
        .collect();
    let state = state_of(card, details, &runs, context);
    let finished = matches!(state, State::Done | State::Error);
    if finished && !diffs.is_empty() && !runs.is_empty() {
        let edit = Step {
            kind: cell.kind,
            state: State::Done,
            title: title(cell.kind, State::Done, &cell.files, None),
            range: None,
            exit: None,
            no_change: no_change(&diffs),
            lines: lines(&diffs),
            ms: None,
            since: None,
            diffs,
        };
        let shown_run = runs
            .iter()
            .find(|run| run.failed())
            .or_else(|| runs.last())
            .map(|run| run.command.trim().to_string());
        let failed = runs.iter().any(Run::failed) || is_error(card, details);
        let run_state = if failed { State::Error } else { State::Done };
        let run = Step {
            kind: Kind::Shell,
            state: run_state,
            title: title(Kind::Shell, run_state, &[], shown_run.as_deref()),
            range: None,
            exit: runs
                .iter()
                .find(|run| run.failed())
                .and_then(|run| run.exit),
            no_change: false,
            lines: None,
            ms: runs_ms(&runs).or_else(|| duration_ms(details)),
            since: None,
            diffs: Vec::new(),
        };
        let edit_at = bare_call(code, "edit");
        let run_at = bare_call(code, "bash");
        return match (edit_at, run_at) {
            (Some(edit_at), Some(run_at)) if run_at < edit_at => vec![run, edit],
            (None, Some(_)) => vec![run, edit],
            _ => vec![edit, run],
        };
    }
    let ms = match cell.kind {
        Kind::Shell => runs_ms(&runs).or_else(|| duration_ms(details)),
        _ => duration_ms(details),
    };
    vec![Step {
        kind: cell.kind,
        state,
        title: title(cell.kind, state, &cell.files, cell.command.as_deref()),
        range: if state == State::Done && cell.kind == Kind::Read {
            read_range(card, code)
        } else {
            None
        },
        exit: if state == State::Error {
            runs.iter()
                .find(|run| run.failed())
                .and_then(|run| run.exit)
        } else {
            None
        },
        no_change: finished && no_change(&diffs),
        lines: if finished { lines(&diffs) } else { None },
        ms: if finished { ms } else { None },
        since: if state == State::Running {
            card.started_at
        } else {
            None
        },
        diffs: if finished { diffs } else { Vec::new() },
    }]
}

/// The changes of a cell's `details.diffs`, one per file in first-seen order.
#[must_use]
pub(crate) fn file_diffs(details: &Value, cwd: &str) -> Vec<FileDiff> {
    let mut files: Vec<FileDiff> = Vec::new();
    let entries = details
        .get("diffs")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default();
    for entry in entries {
        let (Some(path), Some(diff)) = (
            entry.get("path").and_then(Value::as_str),
            entry.get("diff").and_then(Value::as_str),
        ) else {
            continue;
        };
        let created = entry.get("oldStr").and_then(Value::as_str) == Some("");
        let added = diff.lines().filter(|line| line.starts_with('+')).count();
        let removed = diff.lines().filter(|line| line.starts_with('-')).count();
        let path = shown(path, cwd);
        if let Some(file) = files.iter_mut().find(|file| file.path == path) {
            file.created &= created;
            file.added += added;
            file.removed += removed;
            file.hunks.push(diff.to_string());
        } else {
            files.push(FileDiff {
                path,
                created,
                added,
                removed,
                hunks: vec![diff.to_string()],
            });
        }
    }
    files
}

fn bash_runs(details: &Value) -> Vec<Run> {
    details
        .get("bashRuns")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .filter_map(|run| {
            Some(Run {
                command: run.get("command")?.as_str()?.to_string(),
                exit: run.get("exitCode").and_then(Value::as_i64),
                ms: run.get("durationMs").and_then(Value::as_f64),
                stopped: run.get("stoppedByUser").and_then(Value::as_bool) == Some(true),
            })
        })
        .collect()
}

fn duration_ms(details: &Value) -> Option<f64> {
    details.get("durationMs").and_then(Value::as_f64)
}

/// A command's duration: the sum of its `bash()`, when each one is known.
fn runs_ms(runs: &[Run]) -> Option<f64> {
    if runs.is_empty() {
        return None;
    }
    runs.iter().map(|run| run.ms).sum::<Option<f64>>()
}

fn lines(diffs: &[FileDiff]) -> Option<(usize, usize, bool)> {
    let added = diffs.iter().map(|file| file.added).sum::<usize>();
    let removed = diffs.iter().map(|file| file.removed).sum::<usize>();
    let created = !diffs.is_empty() && diffs.iter().all(|file| file.created);
    (added > 0 || removed > 0).then_some((added, removed, created))
}

fn no_change(diffs: &[FileDiff]) -> bool {
    !diffs.is_empty()
        && diffs
            .iter()
            .all(|file| file.added == 0 && file.removed == 0 && !file.created)
}

/// The path as shown: relative to `cwd` when inside it.
#[must_use]
pub(crate) fn shown(path: &str, cwd: &str) -> String {
    let cwd = cwd.trim_end_matches('/');
    if cwd.is_empty() {
        return path.to_string();
    }
    path.strip_prefix(cwd)
        .and_then(|rest| rest.strip_prefix('/'))
        .filter(|rest| !rest.is_empty())
        .unwrap_or(path)
        .to_string()
}

fn base(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// The cell's result text starts with the permission refusal's fixed text.
fn declined(card: &ToolCallCard) -> bool {
    card.result.as_ref().is_some_and(|result| {
        result
            .text_output(false)
            .trim_start()
            .starts_with("[permission-denied]")
    })
}

fn is_error(card: &ToolCallCard, details: &Value) -> bool {
    card.result.as_ref().is_some_and(|result| result.is_error)
        || details.get("status").and_then(Value::as_str) == Some("error")
        || details.get("error").is_some_and(|error| !error.is_null())
}

fn state_of(card: &ToolCallCard, details: &Value, runs: &[Run], context: &Context<'_>) -> State {
    if card.aborted || details.get("status").and_then(Value::as_str) == Some("aborted") {
        return State::Stopped;
    }
    match panel_status(card) {
        PanelStatus::Queued if context.waiting => State::Waiting,
        PanelStatus::Queued | PanelStatus::Running if context.live => State::Running,
        PanelStatus::Queued => State::Unrun,
        PanelStatus::Running => State::Stopped,
        PanelStatus::Error if declined(card) => State::Declined,
        PanelStatus::Error => State::Error,
        PanelStatus::Done if is_error(card, details) || runs.iter().any(Run::failed) => {
            State::Error
        }
        PanelStatus::Done if runs.iter().any(|run| run.stopped) => State::Stopped,
        PanelStatus::Done => State::Done,
    }
}

/// « Read parser.py », « Running pytest », « Run npm », « Changed a.ts, b.ts », « Ran a Python
/// cell ».
fn title(kind: Kind, state: State, files: &[String], command: Option<&str>) -> String {
    let (live, done, asked) = verbs(kind);
    let verb = match state {
        State::Running => live,
        State::Waiting | State::Declined | State::Unrun => asked,
        State::Done | State::Error | State::Stopped => done,
    };
    if !files.is_empty() {
        let names: Vec<&str> = files.iter().map(String::as_str).map(base).collect();
        return format!("{verb} {}", names.join(", "));
    }
    if let Some(command) = command {
        return format!("{verb} {}", program(command));
    }
    match kind {
        Kind::Search => verb.to_string(),
        Kind::Read => format!("{verb} a file"),
        _ => format!("{verb} a Python cell"),
    }
}

/// The numbers of the first and last lines a single `read()` gave (`    30\t…`).
fn read_range(card: &ToolCallCard, code: &str) -> Option<(u64, u64)> {
    if bare_calls(code, "read").len() != 1 {
        return None;
    }
    let output = card.result.as_ref()?.text_output(false);
    let numbers: Vec<u64> = output
        .lines()
        .filter_map(|line| {
            let (number, _) = line.trim_start_matches(' ').split_once('\t')?;
            number.parse().ok()
        })
        .collect();
    Some((*numbers.first()?, *numbers.last()?))
}

/// The cell as its results tell it: the real changes make it a change (a creation when every
/// file is new); real `bash()` make a cell that only ran Python a command.
fn refine(mut cell: Cell, diffs: &[FileDiff], runs: &[Run]) -> Cell {
    if !diffs.is_empty() {
        cell.kind = if diffs.iter().all(|file| file.created) {
            Kind::Write
        } else {
            Kind::Edit
        };
        cell.files = diffs.iter().map(|file| file.path.clone()).collect();
        return cell;
    }
    if runs.is_empty()
        || matches!(
            cell.kind,
            Kind::Edit | Kind::Write | Kind::View | Kind::Read
        )
    {
        return cell;
    }
    let shown_run = runs
        .iter()
        .find(|run| run.exit.is_some_and(|code| code != 0))
        .or_else(|| runs.last());
    cell.kind = Kind::Shell;
    cell.command = shown_run.map(|run| run.command.trim().to_string());
    cell
}

/// The milliseconds of a finished step: `2.1s`, `1m 4s`.
#[must_use]
pub(crate) fn duration(ms: f64) -> String {
    if PENDING {
        return String::new();
    }
    if ms < 60_000.0 {
        return format!("{:.1}s", (ms / 1000.0).max(0.1));
    }
    seconds(Duration::try_from_secs_f64(ms / 1000.0).unwrap_or_default())
}

/// Whole seconds: `4s`, `1m 4s`.
#[must_use]
pub(crate) fn seconds(elapsed: Duration) -> String {
    if PENDING {
        return String::new();
    }
    let total = elapsed.as_secs();
    if total < 60 {
        return format!("{total}s");
    }
    match total % 60 {
        0 => format!("{}m", total / 60),
        rest => format!("{}m {rest}s", total / 60),
    }
}

/// How a piece of a step's detail reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Tone {
    Dim,
    Error,
    Added,
    Removed,
}

/// The detail after the title: « lines 30 to 60 · error · +2 -1 »; `exit N` instead of `error`
/// for a command in Details (`exit_codes`); « waiting for you », « declined », « not run »,
/// « stopped ». The duration is not part of it (right of the row).
#[must_use]
pub(crate) fn detail(step: &Step, exit_codes: bool) -> Vec<(String, Tone)> {
    if PENDING {
        return Vec::new();
    }
    let fixed = match step.state {
        State::Running => return Vec::new(),
        State::Waiting => Some("waiting for you"),
        State::Declined => Some("declined"),
        State::Unrun => Some("not run"),
        State::Stopped => Some("stopped"),
        State::Done | State::Error => None,
    };
    if let Some(fixed) = fixed {
        return vec![(fixed.to_string(), Tone::Dim)];
    }
    let mut parts: Vec<Vec<(String, Tone)>> = Vec::new();
    if let Some((first, last)) = step.range {
        parts.push(vec![(format!("lines {first} to {last}"), Tone::Dim)]);
    }
    if step.state == State::Error {
        let text = match step.exit {
            Some(code) if exit_codes => format!("exit {code}"),
            _ => "error".to_string(),
        };
        parts.push(vec![(text, Tone::Error)]);
    }
    if step.no_change {
        parts.push(vec![("no change".to_string(), Tone::Dim)]);
    }
    if let Some((added, removed, created)) = step.lines {
        let mut counts = Vec::new();
        if added > 0 {
            counts.push((format!("+{added}"), Tone::Added));
        }
        if !created && removed > 0 {
            if !counts.is_empty() {
                counts.push((" ".to_string(), Tone::Dim));
            }
            counts.push((format!("-{removed}"), Tone::Removed));
        }
        if !counts.is_empty() {
            parts.push(counts);
        }
    }
    let mut out = Vec::new();
    for (index, part) in parts.into_iter().enumerate() {
        if index > 0 {
            out.push((format!(" {} ", super::glyphs::dot()), Tone::Dim));
        }
        out.extend(part);
    }
    out
}

/// What precedes the program in a command: `VAR=value`, `sudo`, `env`, `time`, `exec`, `nohup`.
fn is_prefix(word: &str) -> bool {
    if matches!(word, "sudo" | "env" | "time" | "exec" | "nohup") {
        return true;
    }
    let Some((name, _)) = word.split_once('=') else {
        return false;
    };
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|first| first.is_ascii_alphabetic() || first == '_')
        && chars.all(|c| c.is_alphanumeric() || c == '_')
}

/// A setup segment, skipped to title a command (`cd`, `export`, `sleep`, `echo`…).
fn is_setup(segment: &str) -> bool {
    let head = segment.split_whitespace().next().unwrap_or_default();
    matches!(
        head,
        "cd" | "pushd"
            | "popd"
            | "export"
            | "source"
            | "."
            | "set"
            | "sleep"
            | "wait"
            | "true"
            | ":"
            | "echo"
    )
}

/// `python`, `python3`, `python3.12`.
fn is_python(word: &str) -> bool {
    word.strip_prefix("python")
        .is_some_and(|rest| rest.chars().all(|c| c.is_ascii_digit() || c == '.'))
}

/// The program of a command, without its path (`program()` of the extension):
/// - the last segment (split at `;`, `&&`, `||` or a line break) that is not setup; only setup:
///   the first;
/// - in a pipe, the first program;
/// - without `sudo`, `env`, `time`, `VAR=`; `python -m X`, `npx X`, `uv run X`: X;
/// - an interpreter followed by a file: the file (`bash scripts/run.sh`: run.sh); followed by an
///   option (`python3 -c …`), the interpreter.
#[must_use]
pub(crate) fn program(command: &str) -> String {
    if PENDING {
        return String::new();
    }
    let joined = command.replace("&&", ";").replace("||", ";");
    let segments: Vec<&str> = joined
        .split([';', '\n'])
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect();
    let segment = segments
        .iter()
        .rev()
        .find(|part| !is_setup(part))
        .or_else(|| segments.first())
        .copied()
        .unwrap_or(command);
    let piped = segment.split('|').next().unwrap_or(segment);
    let words: Vec<&str> = piped
        .split_whitespace()
        .filter(|word| !is_prefix(word))
        .collect();
    let head = base(words.first().copied().unwrap_or_default());
    let second = words.get(1).copied();
    let mut at = 0;
    if is_python(head) && second == Some("-m") && words.len() > 2 {
        at = 2;
    } else if matches!(head, "npx" | "uvx" | "pnpx" | "bunx") && second.is_some() {
        at = 1;
    } else if head == "uv" && second == Some("run") && words.len() > 2 {
        at = 2;
    } else if is_python(head) || matches!(head, "node" | "bash" | "sh" | "ruby" | "deno" | "bun") {
        let file = if matches!(head, "deno" | "bun") && second == Some("run") {
            2
        } else {
            1
        };
        let names_a_file = words.get(file).is_some_and(|word| {
            !word.starts_with('-') && (head != "bun" || word.contains(['.', '/']))
        });
        if names_a_file {
            at = file;
        }
    }
    let word = words.get(at).copied().unwrap_or(command);
    let word = word.trim_matches(|c| c == '"' || c == '\'');
    base(word).to_string()
}

/// A cell's code with its strings taken out, each one now `"n"` with its text at `strings[n]`,
/// and its comments gone (`skeleton()` of the extension).
struct Skeleton {
    code: String,
    strings: Vec<String>,
}

/// The length of a string prefix (`r`, `f`, `rb`…) at the end of `code`, after a non-word.
fn string_prefix(code: &str) -> usize {
    let tail: Vec<char> = code.chars().rev().take(3).collect();
    let boundary = |c: Option<&char>| c.is_none_or(|c| !(c.is_alphanumeric() || *c == '_'));
    if tail.len() >= 2 {
        let (first, second) = (tail[1].to_ascii_lowercase(), tail[0].to_ascii_lowercase());
        let pair = (first == 'r' && matches!(second, 'b' | 'f'))
            || (matches!(first, 'b' | 'f') && second == 'r');
        if pair && boundary(tail.get(2)) {
            return 2;
        }
    }
    match tail.first() {
        Some(c) if "rRbBuUfF".contains(*c) && boundary(tail.get(1)) => 1,
        _ => 0,
    }
}

/// A string's text as Python reads it, for the common escapes.
fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('n') => out.push('\n'),
            Some('t') => out.push('\t'),
            Some('r') => out.push('\r'),
            Some('\n') => {}
            Some(other @ ('\\' | '\'' | '"')) => out.push(other),
            Some(other) => {
                out.push('\\');
                out.push(other);
            }
            None => out.push('\\'),
        }
    }
    out
}

fn closes(chars: &[char], at: usize, quote: char, triple: bool) -> bool {
    if triple {
        chars
            .get(at..at + 3)
            .is_some_and(|run| run.iter().all(|c| *c == quote))
    } else {
        chars.get(at) == Some(&quote)
    }
}

fn skeleton(source: &str) -> Skeleton {
    let chars: Vec<char> = source.chars().collect();
    let mut code = String::new();
    let mut strings = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == '#' {
            while i < chars.len() && chars[i] != '\n' {
                i += 1;
            }
            continue;
        }
        if c != '"' && c != '\'' {
            code.push(c);
            i += 1;
            continue;
        }
        let prefix = string_prefix(&code);
        let raw = code[code.len() - prefix..]
            .to_ascii_lowercase()
            .contains('r');
        code.truncate(code.len() - prefix);
        let triple = closes(&chars, i, c, true);
        let width = if triple { 3 } else { 1 };
        let mut end = i + width;
        while end < chars.len() && !closes(&chars, end, c, triple) {
            if chars[end] == '\\' {
                end += 1;
            } else if !triple && chars[end] == '\n' {
                break;
            }
            end += 1;
        }
        let end = end.min(chars.len());
        let text: String = chars[(i + width).min(end)..end].iter().collect();
        strings.push(if raw { text } else { unescape(&text) });
        code.push('"');
        code.push_str(&(strings.len() - 1).to_string());
        code.push('"');
        i = if closes(&chars, end, c, triple) {
            end + width
        } else {
            end
        };
    }
    Skeleton { code, strings }
}

/// A word character, or a `.`: what may not precede a bare call.
fn word_or_dot(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '.'
}

/// The positions of the `(` of each bare call `name(` (not `x.name(`, not `xname(`).
fn bare_calls(code: &str, name: &str) -> Vec<usize> {
    let pattern = format!("{name}(");
    code.match_indices(&pattern)
        .filter(|(at, _)| !code[..*at].chars().next_back().is_some_and(word_or_dot))
        .map(|(at, _)| at + name.len())
        .collect()
}

fn bare_call(code: &str, name: &str) -> Option<usize> {
    let skeleton = skeleton(code);
    bare_calls(&skeleton.code, name).first().copied()
}

/// The positions of the `(` of each method call `.name(`.
fn method_calls(code: &str, name: &str) -> Vec<usize> {
    let pattern = format!(".{name}(");
    code.match_indices(&pattern)
        .map(|(at, _)| at + name.len() + 1)
        .collect()
}

/// The arguments of the call whose `(` is at `open`, split at its top-level commas.
fn args(code: &str, open: usize) -> Vec<String> {
    let mut parts = Vec::new();
    let mut depth = 0i32;
    let mut start = open + 1;
    for (at, c) in code[open..].char_indices() {
        let at = at + open;
        match c {
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => {
                depth -= 1;
                if depth == 0 {
                    parts.push(code[start..at].trim().to_string());
                    break;
                }
            }
            ',' if depth == 1 => {
                parts.push(code[start..at].trim().to_string());
                start = at + 1;
            }
            _ => {}
        }
    }
    parts.retain(|part| !part.is_empty());
    parts
}

/// What a method is called on, the `.` at `dot`: `p`, `Path("0")`, `(root / "0")`.
fn receiver(code: &str, dot: usize) -> &str {
    let mut start = dot;
    let mut depth = 0;
    for (at, c) in code[..dot].char_indices().rev() {
        if c == ')' || c == ']' {
            depth += 1;
        } else if c == '(' || c == '[' {
            if depth == 0 {
                break;
            }
            depth -= 1;
        } else if depth == 0 && !(word_or_dot(c) || c == '"') {
            break;
        }
        start = at;
    }
    &code[start..dot]
}

/// The string index of a `"n"` placeholder.
fn placeholder(expression: &str) -> Option<usize> {
    expression
        .strip_prefix('"')?
        .strip_suffix('"')?
        .parse()
        .ok()
}

fn is_identifier(expression: &str) -> bool {
    !expression.is_empty() && expression.chars().all(|c| c.is_alphanumeric() || c == '_')
}

/// A one-line string of at most 300 characters.
fn one(value: Option<&String>) -> Option<String> {
    value
        .filter(|value| !value.contains('\n') && value.chars().count() <= 300)
        .cloned()
}

/// The text an expression names, when the code says it: `"a.ts"`, `Path("a.ts")`, a name set to
/// one, `root / "a.ts"` and `os.path.join(root, "a.ts")` (their end only), `["git", "status"]`.
fn literal(cell: &Skeleton, names: &HashMap<String, String>, expression: &str) -> Option<String> {
    let expr = expression.trim();
    if let Some(index) = placeholder(expr) {
        return cell.strings.get(index).cloned();
    }
    for head in ["(", "pathlib.Path(", "Path("] {
        if let Some(inner) = expr
            .strip_prefix(head)
            .and_then(|rest| rest.strip_suffix(')'))
        {
            return literal(cell, names, inner);
        }
    }
    if is_identifier(expr) {
        return names.get(expr).cloned();
    }
    if let Some(inner) = expr
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
    {
        let items: Vec<&str> = inner
            .split(',')
            .map(str::trim)
            .filter(|item| !item.is_empty())
            .collect();
        let texts: Option<Vec<&str>> = items
            .iter()
            .map(|item| {
                placeholder(item)
                    .and_then(|index| cell.strings.get(index))
                    .map(String::as_str)
            })
            .collect();
        return texts
            .filter(|texts| !texts.is_empty())
            .map(|texts| texts.join(" "));
    }
    // `root / "0"`, `os.path.join(root, "0")`: the last string.
    let last = expr.strip_prefix("os.path.join(").map_or(expr, |rest| {
        rest.strip_suffix(')').unwrap_or(rest).trim_end()
    });
    let open = last.strip_suffix('"')?.rfind('"')?;
    let index: usize = last[open + 1..last.len() - 1].parse().ok()?;
    let before = last[..open].trim_end();
    if before.ends_with('/') || (expr.starts_with("os.path.join(") && before.ends_with(',')) {
        return one(cell.strings.get(index));
    }
    None
}

/// `name = <a string, a path>` statements, in order: a later one wins.
fn assignments(cell: &Skeleton) -> HashMap<String, String> {
    let mut names = HashMap::new();
    for statement in cell.code.split(['\n', ';']) {
        let statement = statement.trim_start();
        let end = statement
            .find(|c: char| !(c.is_alphanumeric() || c == '_'))
            .unwrap_or(statement.len());
        let (name, rest) = statement.split_at(end);
        let Some(value) = rest.trim_start().strip_prefix('=') else {
            continue;
        };
        if name.is_empty() || value.starts_with('=') {
            continue;
        }
        if let Some(text) = literal(cell, &names, value) {
            names.insert(name.to_string(), text);
        }
    }
    names
}

/// A keyword argument: `word=`, not `word==`.
fn keyword(arg: &str) -> Option<(&str, &str)> {
    let (name, value) = arg.split_once('=')?;
    let name = name.trim();
    (is_identifier(name) && !value.starts_with('=')).then_some((name, value.trim()))
}

/// The argument named `name`, or the positional one at `at`.
fn argument<'a>(given: &'a [String], at: usize, name: &str) -> Option<&'a str> {
    if let Some(value) = given.iter().find_map(|arg| {
        keyword(arg)
            .filter(|(key, _)| *key == name)
            .map(|(_, value)| value)
    }) {
        return Some(value);
    }
    given
        .get(at)
        .filter(|arg| given[..=at].iter().all(|arg| keyword(arg).is_none()))
        .map(String::as_str)
}

/// Whether an `open` call writes: its mode (the argument at `at`, or `mode=`) has `w`, `a`, `x`
/// or `+`.
fn opens_to_write(
    cell: &Skeleton,
    names: &HashMap<String, String>,
    given: &[String],
    at: usize,
) -> bool {
    argument(given, at, "mode")
        .and_then(|mode| literal(cell, names, mode))
        .is_some_and(|mode| mode.contains(['w', 'a', 'x', '+']))
}

/// The files a cell reads and writes, as it goes.
#[derive(Default)]
struct Files {
    read: Vec<String>,
    written: Vec<String>,
    viewed: Vec<String>,
    reads: bool,
    writes: bool,
    views: bool,
}

impl Files {
    fn add(list: &mut Vec<String>, path: Option<String>) {
        // An f-string's path whose name the code computes names no file.
        let Some(path) = path else {
            return;
        };
        let name = base(&path);
        if name.is_empty() || name.contains(['{', '\n']) || path.chars().count() > 300 {
            return;
        }
        if !list.contains(&path) {
            list.push(path);
        }
    }

    fn file(&mut self, path: Option<String>, writing: bool) {
        if writing {
            self.writes = true;
            Self::add(&mut self.written, path);
        } else {
            self.reads = true;
            Self::add(&mut self.read, path);
        }
    }
}

/// What a Python cell does, guessed from its code (`readCell` of the extension): it edits a file
/// (`edit()`, or changes the text it writes), writes one, looks at images, runs a command, looks
/// for files, reads them, or none of these. When it does several, the first of these wins.
#[must_use]
pub(crate) fn read_cell(source: &str) -> Cell {
    if PENDING {
        return Cell {
            kind: Kind::Python,
            files: Vec::new(),
            command: None,
        };
    }
    let cell = skeleton(source);
    let code = cell.code.as_str();
    let names = assignments(&cell);
    let mut files = Files::default();
    for open in code.match_indices("open(").map(|(at, _)| at) {
        let before = &code[..open];
        let bare = !before.chars().next_back().is_some_and(word_or_dot);
        let module = ["io.", "codecs."].iter().any(|module| {
            before
                .strip_suffix(module)
                .is_some_and(|rest| !rest.chars().next_back().is_some_and(word_or_dot))
        });
        if !bare && !module {
            continue;
        }
        let given = args(code, open + 4);
        let Some(first) = given.first() else {
            continue;
        };
        let path = first
            .strip_prefix("file")
            .and_then(|rest| rest.trim_start().strip_prefix('='))
            .unwrap_or(first);
        let writing = opens_to_write(&cell, &names, &given, 1);
        files.file(literal(&cell, &names, path), writing);
    }
    for method in [
        "write_text",
        "write_bytes",
        "read_text",
        "read_bytes",
        "open",
    ] {
        for open in method_calls(code, method) {
            let on = receiver(code, open - method.len() - 1);
            if method == "open" && matches!(on, "io" | "codecs" | "os") {
                continue;
            }
            let given = args(code, open);
            let writing = if method == "open" {
                opens_to_write(&cell, &names, &given, 0)
            } else {
                method.starts_with("write")
            };
            files.file(literal(&cell, &names, on), writing);
        }
    }
    for open in bare_calls(code, "attach_image") {
        files.views = true;
        for arg in args(code, open) {
            Files::add(&mut files.viewed, literal(&cell, &names, &arg));
        }
    }
    // The kernel's `read(path)` and `edit(path, old_str, new_str)`.
    for open in bare_calls(code, "read") {
        let given = args(code, open);
        if let Some(path) = argument(&given, 0, "path") {
            files.file(literal(&cell, &names, path), false);
        }
    }
    let mut edits = 0;
    let mut created = true;
    for open in bare_calls(code, "edit") {
        let given = args(code, open);
        let Some(path) = argument(&given, 0, "path") else {
            continue;
        };
        edits += 1;
        files.file(literal(&cell, &names, path), true);
        let old = argument(&given, 1, "old_str").and_then(|old| literal(&cell, &names, old));
        if old.as_deref() != Some("") {
            created = false;
        }
    }
    let mut commands: Vec<(usize, Option<String>)> = Vec::new();
    for name in COMMANDS {
        for open in bare_calls(code, name) {
            let command = args(code, open)
                .first()
                .and_then(|command| literal(&cell, &names, command));
            commands.push((open, command));
        }
    }
    commands.sort_by_key(|(at, _)| *at);
    let command = commands
        .into_iter()
        .rev()
        .find_map(|(_, command)| command)
        .map(|command| command.trim().to_string())
        .filter(|command| !command.is_empty());
    let with = |kind: Kind, list: Vec<String>, command: Option<String>| Cell {
        kind,
        files: list,
        command,
    };
    if edits > 0 {
        let kind = if created { Kind::Write } else { Kind::Edit };
        return with(kind, files.written, None);
    }
    if files.writes {
        let changes = code.contains(".replace(")
            || code.contains(".sub(")
            || files.written.iter().any(|path| files.read.contains(path));
        let kind = if changes { Kind::Edit } else { Kind::Write };
        return with(kind, files.written, None);
    }
    if files.views {
        return with(Kind::View, files.viewed, None);
    }
    let searches = [".glob(", ".rglob(", ".iterdir("]
        .iter()
        .any(|call| code.contains(call))
        || ["os.walk", "os.listdir", "os.scandir"]
            .iter()
            .any(|name| !bare_calls(code, name).is_empty());
    if !bare_calls_any(code, &COMMANDS) {
        if searches {
            return with(Kind::Search, Vec::new(), None);
        }
        if files.reads {
            return with(Kind::Read, files.read, None);
        }
        return with(Kind::Python, Vec::new(), None);
    }
    with(Kind::Shell, Vec::new(), command)
}

/// The calls that run a command.
const COMMANDS: [&str; 7] = [
    "bash",
    "os.system",
    "subprocess.run",
    "subprocess.call",
    "subprocess.check_call",
    "subprocess.check_output",
    "subprocess.Popen",
];

fn bare_calls_any(code: &str, names: &[&str]) -> bool {
    names.iter().any(|name| !bare_calls(code, name).is_empty())
}

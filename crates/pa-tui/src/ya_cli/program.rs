//! yusAgent (YA-10, ticket 56, PR 2): the name of a command, as the extension titles a step
//! (`extensions/vscode/src/ya/steps.ts:67-95`): the side panel's servers. Listed in
//! `docs/fork-changes.md`.
//!
//! - The last segment (split on `;`, `&&`, `||` or a newline) that is not setup (`cd`, `export`,
//!   `source`, `sleep`, `echo`…); only setup: the first one.
//! - In a pipe, the first program.
//! - Without the prefixes `sudo`, `env`, `time`, `exec`, `nohup`, `VAR=value`; `python -m X`,
//!   `npx X`, `uv run X`: X.
//! - An interpreter followed by a file: the file (`bash scripts/run.sh`: run.sh); followed by an
//!   option (`python3 -c …`), the interpreter.

/// The setup segments, skipped (`steps.ts` `SETUP`).
const SETUP: [&str; 12] = [
    "cd", "pushd", "popd", "export", "source", ".", "set", "sleep", "wait", "true", ":", "echo",
];
/// What comes before the program (`steps.ts` `PREFIX`, with `VAR=value`).
const PREFIXES: [&str; 5] = ["sudo", "env", "time", "exec", "nohup"];
/// The launchers whose program is the next word.
const RUNNERS: [&str; 4] = ["npx", "uvx", "pnpx", "bunx"];
/// The interpreters a file after them names the command, with `python[\d.]*`.
const INTERPRETERS: [&str; 6] = ["node", "bash", "sh", "ruby", "deno", "bun"];

/// The program of `command`, without its folder.
#[must_use]
pub(crate) fn program(command: &str) -> String {
    let segments: Vec<&str> = command
        .split(['\n', ';'])
        .flat_map(|part| part.split("&&"))
        .flat_map(|part| part.split("||"))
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
    let word = |at: usize| words.get(at).copied();
    let mut at = 0;
    if is_python(head) && word(1) == Some("-m") && word(2).is_some() {
        at = 2;
    } else if RUNNERS.contains(&head) && word(1).is_some() {
        at = 1;
    } else if head == "uv" && word(1) == Some("run") && word(2).is_some() {
        at = 2;
    } else if is_python(head) || INTERPRETERS.contains(&head) {
        let file = if (head == "deno" || head == "bun") && word(1) == Some("run") {
            2
        } else {
            1
        };
        if word(file).is_some_and(|name| {
            !name.starts_with('-') && (head != "bun" || name.contains(['.', '/']))
        }) {
            at = file;
        }
    }
    let name = word(at).unwrap_or(command);
    let name = name.strip_prefix(['"', '\'']).unwrap_or(name);
    let name = name.strip_suffix(['"', '\'']).unwrap_or(name);
    base(name).to_string()
}

/// A setup segment: its first word is one of [`SETUP`].
fn is_setup(segment: &str) -> bool {
    let first = segment.split_whitespace().next().unwrap_or_default();
    SETUP.contains(&first)
}

/// `sudo`, `env`, `time`, `exec`, `nohup` or `VAR=value`.
fn is_prefix(word: &str) -> bool {
    if PREFIXES.contains(&word) {
        return true;
    }
    let Some((name, _)) = word.split_once('=') else {
        return false;
    };
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|first| first.is_ascii_alphabetic() || first == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// `python`, `python3`, `python3.12`.
fn is_python(word: &str) -> bool {
    word.strip_prefix("python")
        .is_some_and(|rest| rest.chars().all(|c| c.is_ascii_digit() || c == '.'))
}

/// The last part of a path.
fn base(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

//! yusAgent (YA-10, ticket 56, PR 2): the name of a command, as the extension titles a step
//! (`extensions/vscode/src/ya/steps.ts:67-95`): the side panel's servers. Listed in
//! `docs/fork-changes.md`.

/// The program of `command`, without its folder.
#[must_use]
pub(crate) fn program(command: &str) -> String {
    let first = command.split_whitespace().next().unwrap_or_default();
    base(first).to_string()
}

/// The last part of a path.
fn base(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

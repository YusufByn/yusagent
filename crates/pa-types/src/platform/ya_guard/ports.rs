//! yusAgent (YA-18, ticket 43; YA-10, ticket 56): the TCP ports the agent's background commands
//! listen on, by one `lsof` launched under the guard ([`super::tokio`]). Moved here from the ACP
//! bridge (`pa-daemon/src/acp/ya_turns/kernel.rs`) so that the TUI's side panel reads them the same
//! way. Listed in `docs/fork-changes.md`.

use std::collections::HashMap;
use std::process::Stdio;
use std::time::Duration;

/// `lsof` gives up after this long.
pub const LSOF_TIMEOUT: Duration = Duration::from_millis(1500);

/// The TCP ports each process group in `groups` listens on: one `lsof` for all, under the
/// guard (`ya_guard::tokio`), given up after [`LSOF_TIMEOUT`]. Nothing on Windows.
pub async fn listening_ports(groups: &[i64]) -> HashMap<i64, Vec<u16>> {
    if groups.is_empty() || cfg!(windows) {
        return HashMap::new();
    }
    let groups = groups
        .iter()
        .map(ToString::to_string)
        .collect::<Vec<_>>()
        .join(",");
    let mut command = super::tokio("lsof");
    command
        .args([
            "-nP",
            "-a",
            "-iTCP",
            "-sTCP:LISTEN",
            "-g",
            groups.as_str(),
            "-Fgn",
        ])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    match tokio::time::timeout(LSOF_TIMEOUT, command.output()).await {
        Ok(Ok(output)) => parse_lsof(&String::from_utf8_lossy(&output.stdout)),
        _ => HashMap::new(),
    }
}

/// `lsof -Fgn`: a `g<group>` line, then its `n<address>:<port>` lines.
#[must_use]
pub fn parse_lsof(text: &str) -> HashMap<i64, Vec<u16>> {
    let mut ports: HashMap<i64, Vec<u16>> = HashMap::new();
    let mut group = None;
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix('g') {
            group = rest.parse::<i64>().ok();
        } else if let Some(rest) = line.strip_prefix('n') {
            let port = rest
                .rsplit(':')
                .next()
                .and_then(|port| port.parse::<u16>().ok());
            if let (Some(group), Some(port)) = (group, port) {
                let listed = ports.entry(group).or_default();
                if !listed.contains(&port) {
                    listed.push(port);
                }
            }
        }
    }
    for listed in ports.values_mut() {
        listed.sort_unstable();
    }
    ports
}

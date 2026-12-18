//! The top bar of the `Ligne` mock-up (answer 5): the folder in bold, its git branch, the session
//! name in grey cut by an ellipsis; the model and its effort on the right. Beside the side panel
//! (PR 2, `Main` mock-up), the folder's path takes the right instead, and goes first when room runs
//! out (the model is under the input). The cost left the bar
//! for the line under the input. When room runs out, the session name goes first, then the branch,
//! then the model; the folder stays. A session named after its folder shows the folder once. The
//! branch is read from the repository's `HEAD` file, without running git, at most once every two
//! seconds.

use crate::chrome::ChromeState;
use crate::theme::{Theme, ThemeColor};
use crate::width::{str_width, truncate_to_width};
use crate::{Line, Span};
use ratatui::style::{Modifier, Style};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const GAP: &str = "  ";
/// The narrowest session name still shown, its ellipsis included.
const MIN_NAME: usize = 4;
const BRANCH_TTL: Duration = Duration::from_secs(2);

#[must_use]
pub(crate) fn render(state: &ChromeState, theme: &Theme, width: usize) -> Line {
    let folder = folder_name(&state.cwd);
    let branch = cached_branch(&state.cwd);
    // A name equal to the folder shown says nothing more.
    let name = clean_name(&state.chat_name).filter(|name| *name != folder);
    let model = if super::panel::drawn() {
        let path = display_path(&state.cwd);
        // The path gives way first: everything else must fit beside it.
        let full = 1
            + str_width(&folder)
            + branch.as_deref().map_or(0, |b| GAP.len() + str_width(b))
            + name.as_deref().map_or(0, |n| GAP.len() + str_width(n))
            + GAP.len()
            + str_width(&path)
            + 1;
        (!path.is_empty() && full <= width).then_some(path)
    } else {
        model_label(state)
    };
    let muted = theme.fg_style(ThemeColor::Muted);
    let dim = theme.fg_style(ThemeColor::Dim);
    let bold = theme
        .fg_style(ThemeColor::Text)
        .add_modifier(Modifier::BOLD);

    // The fixed parts, then what fits of the rest, in the order they give way.
    let mut show_branch = branch.is_some();
    let mut show_model = model.is_some();
    let used = |show_branch: bool, show_model: bool| {
        1 + str_width(&folder)
            + branch
                .as_deref()
                .filter(|_| show_branch)
                .map_or(0, |b| GAP.len() + str_width(b))
            + model
                .as_deref()
                .filter(|_| show_model)
                .map_or(0, |m| GAP.len() + str_width(m) + 1)
    };
    let name_room = width.saturating_sub(used(show_branch, show_model) + GAP.len());
    let name = name
        .filter(|name| name_room >= MIN_NAME.min(str_width(name)))
        .map(|name| truncate_to_width(&name, name_room, super::glyphs::ellipsis()));
    if name.is_none() {
        if used(show_branch, show_model) > width {
            show_branch = false;
        }
        if used(show_branch, show_model) > width {
            show_model = false;
        }
    }

    let mut left: Line = vec![Span::raw(" ")];
    let folder_room = width.saturating_sub(1);
    left.push(Span::styled(
        truncate_to_width(&folder, folder_room, super::glyphs::ellipsis()),
        bold,
    ));
    if let Some(branch) = branch.filter(|_| show_branch) {
        left.push(Span::raw(GAP));
        left.push(Span::styled(branch, muted));
    }
    if let Some(name) = name {
        left.push(Span::raw(GAP));
        left.push(Span::styled(name, dim));
    }
    let mut right: Line = Vec::new();
    if let Some(model) = model.filter(|_| show_model) {
        right.push(Span::styled(model, dim));
        right.push(Span::raw(" "));
    }
    let total = crate::width::line_width(&left) + crate::width::line_width(&right);
    let mut line = left;
    line.push(Span::styled(
        " ".repeat(width.saturating_sub(total)),
        Style::default(),
    ));
    line.extend(right);
    line
}

/// `model · effort`, and the service tier when it is not the default one (the old tray's words).
pub(super) fn model_label(state: &ChromeState) -> Option<String> {
    let mut label = state.model_id.clone()?;
    let dot = format!(" {} ", super::glyphs::dot());
    if let Some(effort) = &state.thinking_suffix {
        label.push_str(&dot);
        label.push_str(effort);
    }
    match state.service_tier.as_deref() {
        Some("priority") => {
            label.push_str(&dot);
            label.push_str("fast");
        }
        Some(tier) if tier != "default" => {
            label.push_str(&dot);
            label.push_str(tier);
        }
        _ => {}
    }
    Some(label)
}

/// The folder's path, the home folder written `~`.
pub(super) fn display_path(cwd: &str) -> String {
    let home = std::env::var("HOME").unwrap_or_default();
    match Path::new(cwd).strip_prefix(&home) {
        Ok(rest) if !home.is_empty() => {
            if rest.as_os_str().is_empty() {
                "~".to_string()
            } else {
                format!("~/{}", rest.display())
            }
        }
        _ => cwd.to_string(),
    }
}

fn clean_name(name: &str) -> Option<String> {
    let name = name
        .chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .replace(char::is_whitespace, " ")
        .trim()
        .to_string();
    (!name.is_empty()).then_some(name)
}

fn folder_name(cwd: &str) -> String {
    let home = std::env::var("HOME").ok();
    if home
        .as_deref()
        .is_some_and(|home| !home.is_empty() && Path::new(cwd) == Path::new(home))
    {
        return "~".to_string();
    }
    crate::chrome::display_name(cwd)
}

/// The branch of the repository holding `cwd`, refreshed every [`BRANCH_TTL`].
pub(super) fn cached_branch(cwd: &str) -> Option<String> {
    static CACHE: Mutex<Option<(String, Instant, Option<String>)>> = Mutex::new(None);
    if cwd.is_empty() {
        return None;
    }
    let mut cache = CACHE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some((dir, at, branch)) = cache.as_ref() {
        if dir == cwd && at.elapsed() < BRANCH_TTL {
            return branch.clone();
        }
    }
    let branch = branch_of(Path::new(cwd));
    *cache = Some((cwd.to_string(), Instant::now(), branch.clone()));
    branch
}

/// The branch from the nearest `.git` at or above `cwd`: the `HEAD` file's `refs/heads/` name, or
/// the short hash of a detached head. A `.git` file (worktree, submodule) points to its folder.
#[must_use]
pub(crate) fn branch_of(cwd: &Path) -> Option<String> {
    for dir in cwd.ancestors() {
        let dot = dir.join(".git");
        if dot.is_dir() {
            return head_branch(&dot.join("HEAD"));
        }
        if dot.is_file() {
            let text = std::fs::read_to_string(&dot).ok()?;
            let gitdir = PathBuf::from(text.trim().strip_prefix("gitdir:")?.trim());
            let gitdir = if gitdir.is_absolute() {
                gitdir
            } else {
                dir.join(gitdir)
            };
            return head_branch(&gitdir.join("HEAD"));
        }
    }
    None
}

fn head_branch(head: &Path) -> Option<String> {
    let text = std::fs::read_to_string(head).ok()?;
    let text = text.trim();
    if let Some(reference) = text.strip_prefix("ref:") {
        let reference = reference.trim();
        return Some(
            reference
                .strip_prefix("refs/heads/")
                .unwrap_or(reference)
                .to_string(),
        );
    }
    (!text.is_empty()).then(|| text.chars().take(7).collect())
}

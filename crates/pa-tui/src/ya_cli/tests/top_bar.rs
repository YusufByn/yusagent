//! The top bar: folder in bold, branch, session name in grey; the model on the right (the
//! `Ligne` mock-up); the cost has left the bar (answer 5).

use super::text;
use crate::chrome::ChromeState;
use crate::theme::{ColorMode, Theme};
use crate::width::line_width;
use crate::ya_cli::top_bar::{branch_of, render};
use ratatui::style::Modifier;
use std::path::Path;

fn repo(head: &str) -> tempfile::TempDir {
    let dir = tempfile::TempDir::new().unwrap();
    std::fs::create_dir_all(dir.path().join("api/.git")).unwrap();
    std::fs::write(dir.path().join("api/.git/HEAD"), head).unwrap();
    dir
}

fn state(cwd: &Path) -> ChromeState {
    ChromeState {
        cwd: cwd.to_string_lossy().into_owned(),
        chat_name: "Token leeway".to_string(),
        model_id: Some("faux-1".to_string()),
        thinking_suffix: Some("medium".to_string()),
        cost_usd: Some(0.31),
        ..ChromeState::default()
    }
}

#[test]
fn the_branch_is_read_from_the_head_file() {
    let dir = repo("ref: refs/heads/feature/leeway\n");
    let api = dir.path().join("api");
    assert_eq!(branch_of(&api).as_deref(), Some("feature/leeway"));
    // A sub-folder finds the repository above it.
    std::fs::create_dir_all(api.join("src/auth")).unwrap();
    assert_eq!(
        branch_of(&api.join("src/auth")).as_deref(),
        Some("feature/leeway")
    );
    // A detached head shows its short hash.
    let detached = repo("0123456789abcdef0123456789abcdef01234567\n");
    assert_eq!(
        branch_of(&detached.path().join("api")).as_deref(),
        Some("0123456")
    );
    // A worktree's `.git` file points to its own folder.
    let main = repo("ref: refs/heads/main\n");
    let gitdir = main.path().join("api/.git/worktrees/wt");
    std::fs::create_dir_all(&gitdir).unwrap();
    std::fs::write(gitdir.join("HEAD"), "ref: refs/heads/wt-branch\n").unwrap();
    let worktree = main.path().join("wt");
    std::fs::create_dir_all(&worktree).unwrap();
    std::fs::write(
        worktree.join(".git"),
        format!("gitdir: {}\n", gitdir.display()),
    )
    .unwrap();
    assert_eq!(branch_of(&worktree).as_deref(), Some("wt-branch"));
    // No repository: no branch.
    let plain = tempfile::TempDir::new().unwrap();
    assert_eq!(branch_of(plain.path()), None);
}

#[test]
fn the_bar_reads_folder_branch_name_and_model() {
    let dir = repo("ref: refs/heads/main\n");
    let theme = Theme::builtin("yusagent-dark", ColorMode::TrueColor);
    let line = render(&state(&dir.path().join("api")), &theme, 80);
    let bar = text(&line);
    assert_eq!(line_width(&line), 80, "{bar:?}");
    assert!(bar.starts_with(" api  main  Token leeway"), "{bar:?}");
    assert!(bar.ends_with("faux-1 \u{b7} medium "), "{bar:?}");
    assert!(!bar.contains('$'), "the cost left the bar: {bar:?}");
    let folder = line.iter().find(|span| span.content == "api").unwrap();
    assert!(folder.style.add_modifier.contains(Modifier::BOLD));
}

/// Narrow: the session name is cut with an ellipsis, then dropped; the folder stays.
#[test]
fn the_session_name_gives_way_first() {
    let dir = repo("ref: refs/heads/main\n");
    let theme = Theme::builtin("yusagent-dark", ColorMode::TrueColor);
    let state = state(&dir.path().join("api"));
    let line = render(&state, &theme, 38);
    let bar = text(&line);
    assert_eq!(line_width(&line), 38, "{bar:?}");
    assert!(bar.contains("  Token l\u{2026}  "), "{bar:?}");
    assert!(bar.starts_with(" api  main  "), "{bar:?}");
    let line = render(&state, &theme, 24);
    let bar = text(&line);
    assert!(line_width(&line) <= 24, "{bar:?}");
    assert!(bar.starts_with(" api"), "{bar:?}");
    assert!(!bar.contains("Token"), "{bar:?}");
}

/// A session without a name, a model or a repository still shows its folder.
#[test]
fn a_bare_session_shows_its_folder() {
    let dir = tempfile::TempDir::new().unwrap();
    let cwd = dir.path().join("plain");
    std::fs::create_dir_all(&cwd).unwrap();
    let theme = Theme::builtin("yusagent-light", ColorMode::TrueColor);
    let state = ChromeState {
        cwd: cwd.to_string_lossy().into_owned(),
        ..ChromeState::default()
    };
    let bar = text(&render(&state, &theme, 60));
    assert_eq!(bar.trim(), "plain");
}

/// A session named after its folder does not show the name twice (control of PR 1, point 3).
#[test]
fn a_name_equal_to_the_folder_is_not_repeated() {
    let dir = repo("ref: refs/heads/main\n");
    let theme = Theme::builtin("yusagent-dark", ColorMode::TrueColor);
    let state = ChromeState {
        chat_name: "api".to_string(),
        ..state(&dir.path().join("api"))
    };
    let bar = text(&render(&state, &theme, 80));
    assert!(bar.starts_with(" api  main  "), "{bar:?}");
    assert_eq!(bar.matches("api").count(), 1, "{bar:?}");
    // Another name still shows.
    let state = ChromeState {
        chat_name: "api v2".to_string(),
        ..state
    };
    let bar = text(&render(&state, &theme, 80));
    assert!(bar.starts_with(" api  main  api v2"), "{bar:?}");
}

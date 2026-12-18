//! PR 5: the steps of a cell, the rules of the extension's `steps.ts` and `readCell` in Rust.

use std::time::Instant;

use serde_json::{json, Value};

use crate::tool_card::{ToolCallCard, ToolResultView};
use crate::ya_cli::steps::{
    detail, duration, of_card, program, read_cell, seconds, Context, Kind, State, Step, Tone,
};

fn card(code: &str, details: Value, output: &str, is_error: bool) -> ToolCallCard {
    ToolCallCard {
        id: "c1".to_string(),
        name: "python_repl".to_string(),
        args: json!({ "code": code }),
        started: true,
        result: Some(ToolResultView {
            content: vec![json!({ "type": "text", "text": output })],
            details,
            is_error,
        }),
        ..ToolCallCard::default()
    }
}

fn finished() -> Context<'static> {
    Context {
        cwd: "/w/api",
        live: false,
        waiting: false,
    }
}

fn one(card: &ToolCallCard, context: &Context<'_>) -> Step {
    let mut steps = of_card(card, context);
    assert_eq!(steps.len(), 1, "{steps:?}");
    steps.remove(0)
}

fn text(parts: &[(String, Tone)]) -> String {
    parts.iter().map(|(text, _)| text.as_str()).collect()
}

#[test]
fn the_program_of_a_command() {
    assert_eq!(program("cd api && pytest -q | tail -5"), "pytest");
    assert_eq!(program("python3 -m pytest tests"), "pytest");
    assert_eq!(program("bash scripts/run.sh"), "run.sh");
    assert_eq!(program("python3 -c 'print(1)'"), "python3");
    assert_eq!(program("sudo env A=1 npm test"), "npm");
    assert_eq!(program("npx tsc --noEmit"), "tsc");
    assert_eq!(program("uv run ruff check ."), "ruff");
    assert_eq!(program("/usr/bin/git status"), "git");
    assert_eq!(program("echo hi"), "echo");
}

#[test]
fn a_cell_reads_as_what_it_does() {
    let cell = read_cell("open('notes.txt', 'w').write('x')");
    assert_eq!(
        (cell.kind, cell.files),
        (Kind::Write, vec!["notes.txt".to_string()])
    );
    let cell = read_cell("edit('src/auth.py', 'a', 'b')");
    assert_eq!(
        (cell.kind, cell.files),
        (Kind::Edit, vec!["src/auth.py".to_string()])
    );
    let cell = read_cell("edit(path='new.py', old_str='', new_str='x = 1')");
    assert_eq!(
        (cell.kind, cell.files),
        (Kind::Write, vec!["new.py".to_string()])
    );
    let cell = read_cell("print(read('src/auth.py'))");
    assert_eq!(
        (cell.kind, cell.files),
        (Kind::Read, vec!["src/auth.py".to_string()])
    );
    let cell = read_cell("p = 'a.txt'\ntext = open(p).read()");
    assert_eq!(
        (cell.kind, cell.files),
        (Kind::Read, vec!["a.txt".to_string()])
    );
    let cell = read_cell("bash('pytest -q')");
    assert_eq!(
        (cell.kind, cell.command.as_deref()),
        (Kind::Shell, Some("pytest -q"))
    );
    assert_eq!(
        read_cell("import glob\nprint(glob.glob('*.py'))").kind,
        Kind::Search
    );
    let cell = read_cell(
        "from pathlib import Path\nPath('a.txt').write_text(Path('a.txt').read_text().replace('a', 'b'))",
    );
    assert_eq!(
        (cell.kind, cell.files),
        (Kind::Edit, vec!["a.txt".to_string()])
    );
    // Neither a comment nor a string is code the cell runs.
    assert_eq!(read_cell("print(1)  # open('x', 'w')").kind, Kind::Python);
    assert_eq!(read_cell("s = \"open('x', 'w')\"").kind, Kind::Python);
}

/// A command in error: its program, `error` (`exit 1` in Details), the duration of its `bash()`.
#[test]
fn a_failed_command() {
    let card = card(
        "bash('pytest -q')",
        json!({ "status": "ok", "durationMs": 2300.0, "bashRuns": [
            { "command": "pytest -q", "exitCode": 1, "output": "1 failed",
              "durationMs": 2100.0, "stoppedByUser": false },
        ]}),
        "",
        false,
    );
    let step = one(&card, &finished());
    assert_eq!(
        (step.title.as_str(), step.state),
        ("Ran pytest", State::Error)
    );
    assert_eq!(text(&detail(&step, false)), "error");
    assert_eq!(text(&detail(&step, true)), "exit 1");
    assert_eq!(step.ms.map(duration).as_deref(), Some("2.1s"));
}

/// Running, waiting for an answer, declined.
#[test]
fn the_states_before_an_end() {
    let mut running = card("bash('pytest -q')", Value::Null, "", false);
    running.result = None;
    running.started_at = Some(Instant::now());
    let live = Context {
        live: true,
        ..finished()
    };
    let step = one(&running, &live);
    assert_eq!(
        (step.title.as_str(), step.state),
        ("Running pytest", State::Running)
    );
    assert!(detail(&step, false).is_empty());
    running.started = false;
    running.started_at = None;
    let waiting = Context {
        waiting: true,
        ..live
    };
    let step = one(&running, &waiting);
    assert_eq!(
        (step.title.as_str(), step.state),
        ("Run pytest", State::Waiting)
    );
    assert_eq!(text(&detail(&step, false)), "waiting for you");
    let declined = card(
        "open('a.txt', 'w').write('x')",
        json!({}),
        "[permission-denied] The user declined this cell; nothing was executed.",
        true,
    );
    let step = one(&declined, &finished());
    assert_eq!(
        (step.title.as_str(), step.state),
        ("Create a.txt", State::Declined)
    );
    assert_eq!(text(&detail(&step, false)), "declined");
}

/// A change: the file's name, `+2 -1`, its diff kept with the path relative to the folder.
#[test]
fn a_change_and_its_lines() {
    let card = card(
        "edit('auth/refresh.py', 'a', 'b')",
        json!({ "status": "ok", "durationMs": 100.0, "diffs": [{
            "path": "/w/api/auth/refresh.py",
            "diff": "-31     if is_expired(token):\n+31     if is_expired(token, leeway=0):\n+32         return refuse('expired')",
            "oldStr": "a", "newStr": "b",
        }]}),
        "Edited /w/api/auth/refresh.py",
        false,
    );
    let step = one(&card, &finished());
    assert_eq!(
        (step.title.as_str(), step.kind),
        ("Changed refresh.py", Kind::Edit)
    );
    assert_eq!(text(&detail(&step, false)), "+2 -1");
    assert_eq!(step.diffs[0].path, "auth/refresh.py");
}

/// A single `read()`: the lines it gave.
#[test]
fn a_read_and_its_lines() {
    let card = card(
        "print(read('src/a.py'))",
        json!({ "status": "ok", "durationMs": 40.0 }),
        "    12\tdef a():\n    58\t    return 1",
        false,
    );
    let step = one(&card, &finished());
    assert_eq!(step.title, "Read a.py");
    assert_eq!(text(&detail(&step, false)), "lines 12 to 58");
}

/// A cell that changes a file then runs a command: two steps, in the code's order; the change
/// gets the cell's time outside its commands.
#[test]
fn a_change_then_a_command() {
    let card = card(
        "edit('a.py', 'x', 'y')\nbash('pytest -q')",
        json!({ "status": "ok", "durationMs": 1800.0,
            "diffs": [{ "path": "/w/api/a.py", "diff": "-1 x\n+1 y", "oldStr": "x", "newStr": "y" }],
            "bashRuns": [{ "command": "pytest -q", "exitCode": 0, "output": "ok",
                           "durationMs": 1500.0, "stoppedByUser": false }],
        }),
        "",
        false,
    );
    let steps = of_card(&card, &finished());
    let titles: Vec<&str> = steps.iter().map(|step| step.title.as_str()).collect();
    assert_eq!(titles, ["Changed a.py", "Ran pytest"]);
    assert_eq!(steps[1].ms, Some(1500.0));
    assert!(steps[1].diffs.is_empty());
    // The change: the cell's time outside its commands (control of 18/12/2026).
    assert_eq!(steps[0].ms, Some(300.0));
}

#[test]
fn the_durations() {
    assert_eq!(duration(40.0), "0.1s");
    assert_eq!(duration(80.0), "0.1s");
    assert_eq!(duration(2100.0), "2.1s");
    assert_eq!(duration(64_000.0), "1m 4s");
    assert_eq!(seconds(std::time::Duration::from_secs(42)), "42s");
    assert_eq!(seconds(std::time::Duration::from_secs(120)), "2m");
}

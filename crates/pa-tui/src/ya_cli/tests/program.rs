//! The name of a server in the side panel: the extension's rule for a command's title
//! (`extensions/vscode/src/ya/steps.ts:67-95`).

use crate::ya_cli::program::program;

#[test]
fn a_command_is_named_by_its_useful_program() {
    let cases = [
        // Setup segments skipped: the last useful one.
        ("cd dossier && python3 -m http.server 8123", "http.server"),
        // Environment variables skipped.
        ("PORT=3000 npm run dev", "npm"),
        (
            "source .venv/bin/activate && uvicorn app:app --port 8000",
            "uvicorn",
        ),
        // Launchers.
        ("uv run uvicorn app:app", "uvicorn"),
        // A simple command, its folder dropped.
        ("/usr/local/bin/vite --port 5173", "vite"),
    ];
    for (command, name) in cases {
        assert_eq!(program(command), name, "{command}");
    }
}

#[test]
fn the_rest_of_the_rule() {
    let cases = [
        ("npx vite", "vite"),
        ("sudo env DEBUG=1 node server.js", "server.js"),
        ("python3 -c 'print(1)'", "python3"),
        ("bash scripts/run.sh", "run.sh"),
        ("deno run main.ts", "main.ts"),
        ("bun run dev", "bun"),
        ("bun server.ts", "server.ts"),
        ("pytest | tail -5", "pytest"),
        ("cd web; export X=1", "cd"),
        ("nohup \"./serve\" &", "serve"),
        ("make || true", "make"),
    ];
    for (command, name) in cases {
        assert_eq!(program(command), name, "{command}");
    }
}

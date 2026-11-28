#!/usr/bin/env python3
"""Contrôle de la PR 3b (ticket 43, §P.18.5) rejoué par ACP sur le binaire, avant le contrôle manuel.

YA-18 (`docs/tickets/43-retour-arriere.md`, §P.18.5). Les six étapes que Yusuf fera dans
l'extension, au niveau du pont : vrai moteur, vrai kernel, enveloppe active, et pour modèle le
serveur de capture (scénario `ya43-control`), aucun vrai modèle. Ce que l'extension affiche (état du
premier instantané, panneau, diff, boîte modale) est couvert par les tests X2 à X2d et l'e2e X3 ;
ici, ce que le pont lui donne et ce qui arrive sur disque.

Étapes :
1. projet git neuf de 10 000 fichiers (100 dossiers `dNNN/`), une branche, un stash, et des
   changements de l'utilisateur avant les messages (un fichier suivi modifié, un non suivi) ;
   premier prompt : son `turnStart` porte `snapshot: "first"`, et la durée entre ce `turnStart` et
   la première mise à jour du tour (le premier instantané) ;
2. prompt `CTRL-3B` : une cellule modifie trois fichiers et en crée un ;
3. un autre fichier modifié à la main ;
4. aperçu au message `CTRL-3B` : les quatre fichiers de l'agent, et à part le fichier modifié à la
   main (`modifiedOutside`) ; aperçu d'un fichier (`path`) : son texte d'avant le message ;
5. restauration fichiers et conversation : refusée sans `force` (ce que la boîte modale de
   l'extension évite), avec la liste ; acceptée avec `force` ;
6. relevé git du projet : identique à celui d'avant le message (changements de l'utilisateur
   compris), aucun commit, branche ou stash ; le prompt suivant porte D2 avec la phrase des
   fichiers une fois.

Usage :
    DO_NOT_TRACK=1 PI_OFFLINE=1 PI_CACHE_RETENTION=short \\
      python3 -I bench/tools/capture/ya43_3b_control.py --binary <yusagent> --out <dossier neuf>

Code de sortie 0 si tout est conforme. macOS ; bibliothèque standard uniquement.
"""

import argparse
import hashlib
import importlib.util
import queue
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
GIT_ENV = {"PATH": "/usr/bin:/bin", "HOME": "/nonexistent", "GIT_CONFIG_NOSYSTEM": "1",
           "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_AUTHOR_NAME": "u",
           "GIT_AUTHOR_EMAIL": "u@example.invalid", "GIT_COMMITTER_NAME": "u",
           "GIT_COMMITTER_EMAIL": "u@example.invalid"}
FILES_SENTENCE = "Workspace files were restored to how they were at that point."
MODIFIED_OUTSIDE = "Files changed outside the agent since its last turn."
AGENT_FILES = ["d000/f000.txt", "d001/f001.txt", "src/main.py", "nouveau.txt"]
HAND_FILE = "d050/f050.txt"


def load(name: str, file: str):
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


control = load("ya43_control", "ya43_control.py")
run = control.run
_BASE_ENV = run.base_env


def base_env_guard_on(*args):
    """L'environnement du banc, enveloppe active."""
    env = _BASE_ENV(*args)
    env.pop("PRIME_AGENT_SECRET_GUARD", None)
    return env


run.base_env = base_env_guard_on


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True,
                          env=GIT_ENV, check=True).stdout


def make_project(project: Path) -> None:
    project.mkdir(parents=True)
    for d in range(100):
        folder = project / f"d{d:03d}"
        folder.mkdir()
        for f in range(100):
            (folder / f"f{f:03d}.txt").write_text(f"fichier {d}/{f}\n")
    (project / "src").mkdir()
    (project / "src" / "main.py").write_text("print('bonjour')\n")
    git(project, "init", "-q")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "un")
    git(project, "branch", "fonction")
    (project / "d099" / "f099.txt").write_text("changé puis remisé\n")
    git(project, "stash", "-q")
    # Les changements de l'utilisateur d'avant les messages : ils doivent rester.
    (project / "src" / "main.py").write_text("print('bonjour, utilisateur')\n")
    (project / "notes.txt").write_text("fichier non suivi\n")


def project_state(project: Path) -> dict:
    return {"status": git(project, "status", "--porcelain"),
            "refs": git(project, "for-each-ref"),
            "stash": git(project, "stash", "list"),
            "commits": git(project, "rev-list", "--all", "--count").strip(),
            "main.py": (project / "src" / "main.py").read_text()}


def update_of(frame: dict) -> dict:
    return ((frame.get("params") or {}).get("update") or {}) if frame.get(
        "method") == "session/update" else {}


def turn_start(frame: dict) -> dict | None:
    return update_of(frame).get("_meta", {}).get(control.META, {}).get("turnStart")


def wait_from(bridge, at: int, pred, what: str) -> dict:
    """Comme `Bridge.wait`, sur les trames reçues à partir de l'indice `at` seulement."""
    for frame in bridge.frames[at:]:
        if pred(frame):
            return frame
    deadline = time.monotonic() + control.TIMEOUT_S
    while time.monotonic() < deadline:
        try:
            frame = json.loads(bridge.lines.get(timeout=0.5))
        except (queue.Empty, json.JSONDecodeError):
            continue
        bridge.frames.append(frame)
        if pred(frame):
            return frame
    raise TimeoutError(what)


def turn_update(frame: dict) -> bool:
    """Une mise à jour du tour, comme l'extension la compte (`src/chat.ts`, `onUpdate`) : ni
    `turnStart`, ni liste des commandes, ni usage."""
    update = update_of(frame)
    meta = update.get("_meta", {}).get(control.META, {})
    return bool(update) and update.get("sessionUpdate") != "available_commands_update" \
        and "turnStart" not in meta and "usage" not in meta


def first_prompt(bridge, sid: str) -> tuple[dict, int, dict]:
    """Le premier prompt : son `turnStart`, la durée jusqu'à la première mise à jour du tour, sa réponse."""
    at = len(bridge.frames)
    req = bridge.send("session/prompt",
                      {"sessionId": sid, "prompt": [{"type": "text", "text": "Bonjour"}]})
    start = wait_from(bridge, at, lambda f: (turn_start(f) or {}).get("origin") == "prompt",
                      "turnStart")
    t0 = time.monotonic()
    wait_from(bridge, len(bridge.frames), turn_update, "première mise à jour du tour")
    waited = round((time.monotonic() - t0) * 1000)
    answer = wait_from(bridge, at, lambda f: f.get("id") == req and "method" not in f,
                       "réponse du prompt")
    return turn_start(start), waited, answer


def shadow_ref(repo: Path, name: str) -> str:
    return subprocess.run(["git", f"--git-dir={repo}", "rev-parse", "-q", "--verify", name],
                          capture_output=True, text=True, env=GIT_ENV).stdout.strip()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--binary", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--cache", type=Path,
                        default=Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache"))
                        / "yusagent-capture")
    args = parser.parse_args()
    out = args.out.resolve()
    out.mkdir(parents=True)
    cache = args.cache.resolve()
    binary = args.binary.resolve()
    version = subprocess.run([str(binary), "--version"], capture_output=True, text=True,
                             env={"PATH": "/usr/bin:/bin", "HOME": str(cache / "home")}
                             ).stdout.strip()
    run.prepare(binary, cache, version)
    shutil.rmtree(control.WORK, ignore_errors=True)
    (control.WORK / "tmp").mkdir(parents=True)
    project = (control.WORK / "projet").resolve()
    make_project(project)
    project = project.resolve()
    before = project_state(project)
    print(f"binaire {version} ; enveloppe active ; projet {project}")
    agent, sock, capture = control.case_dirs("3b", out)
    bridge = control.Bridge(binary, cache, out / "3b", agent, sock, project)
    checks, report = {}, {"version": version}
    try:
        sid, _, file_id = bridge.open(project)
        repo = agent.resolve() / "checkpoints" / hashlib.sha256(
            str(project).encode()).hexdigest()[:16]
        start, waited, _ = first_prompt(bridge, sid)
        print(f"1. projet de 10 000 fichiers ; premier prompt : turnStart {start} ; "
              f"premier instantané {waited} ms (du turnStart à la première mise à jour)")
        checks["etat_du_premier_instantane"] = start.get("snapshot") == "first"
        deadline = time.monotonic() + 30
        while not shadow_ref(repo, f"refs/ya/{file_id}/fin") and time.monotonic() < deadline:
            time.sleep(0.1)
        end_before = shadow_ref(repo, f"refs/ya/{file_id}/fin")
        edit, _ = bridge.prompt(sid, "CTRL-3B : modifie trois fichiers et crée-en un")
        to = edit.get("rewindTo")
        changed = {path: (project / path).read_text() for path in AGENT_FILES}
        print(f"2. prompt CTRL-3B : turnStart {edit} ; fichiers de l'agent "
              f"{ {path: text.splitlines()[-1] for path, text in changed.items()} }")
        checks["deuxieme_prompt_sans_etat"] = "snapshot" not in edit
        checks["cellule_a_ecrit"] = all(text.endswith("agent\n") for text in changed.values())
        # L'instantané de fin du tour pris (sa ref a bougé), le fichier change à la main.
        deadline = time.monotonic() + 30
        while shadow_ref(repo, f"refs/ya/{file_id}/fin") == end_before and \
                time.monotonic() < deadline:
            time.sleep(0.1)
        (project / HAND_FILE).write_text("modifié à la main\n")
        print(f"3. {HAND_FILE} modifié à la main")
        preview = bridge.request("_yus/session/restore_preview", {"sessionId": sid, "to": to})
        result = preview.get("result") or {}
        files = {item["path"]: item["status"] for item in result.get("files", [])}
        diff = bridge.request("_yus/session/restore_preview",
                              {"sessionId": sid, "to": to, "path": "d000/f000.txt"})
        before_text = (diff.get("result") or {}).get("before")
        print(f"4. aperçu : files {files} ; modifiedOutside {result.get('modifiedOutside')} ; "
              f"uncovered {result.get('uncovered')} ; d000/f000.txt avant : {before_text!r}")
        checks["apercu_les_quatre_fichiers"] = all(path in files for path in AGENT_FILES) and \
            files.get("nouveau.txt") == "D"
        checks["apercu_fichier_modifie_a_la_main_a_part"] = result.get("modifiedOutside") == [
            HAND_FILE]
        checks["diff_texte_d_avant"] = before_text == "fichier 0/0\n"
        restore = {"sessionId": sid, "to": to, "files": True, "conversation": True}
        refused = bridge.request("_yus/session/restore", restore)
        error = refused.get("error") or {}
        print(f"5. restauration sans force : {error.get('code')} {(error.get('data') or {})} ; ",
              end="")
        accepted = bridge.request("_yus/session/restore", {**restore, "force": True})
        print(f"avec force : {accepted.get('result', accepted.get('error'))}")
        checks["refus_sans_force_avec_la_liste"] = (error.get("data") or {}) == {
            "details": MODIFIED_OUTSIDE, "modifiedOutside": [HAND_FILE]}
        checks["restauration_avec_force"] = "result" in accepted
        after = project_state(project)
        print(f"6. après : status {after['status']!r} ; refs {len(after['refs'].splitlines())} ; "
              f"stash {after['stash'].strip()!r} ; commits {after['commits']} ; "
              f"src/main.py {after['main.py']!r} ; nouveau.txt présent "
              f"{(project / 'nouveau.txt').exists()} ; {HAND_FILE} "
              f"{(project / HAND_FILE).read_text()!r}")
        bridge.prompt(sid, "Merci.")
        last = json.dumps(capture.requests()[-1].get("messages"), ensure_ascii=False)
        told = (last.count(control.REWOUND), last.count(FILES_SENTENCE))
        print(f"   requête suivante : D2 {told[0]} fois, phrase des fichiers {told[1]} fois ; "
              f"tour CTRL-3B absent {'CTRL-3B' not in last}")
        checks["projet_git_comme_avant_le_message"] = after == before
        checks["d2_et_phrase_une_fois"] = told == (1, 1) and "CTRL-3B" not in last
        report.update({"first_snapshot_ms": waited, "turn_starts": [start, edit],
                       "preview": result, "refused": error, "before": before, "after": after})
    finally:
        bridge.close()
        control.stop_daemon(sock)
        capture.stop()
    report["checks"] = checks
    report["conforming"] = all(checks.values())
    (out / "report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    for name, ok in checks.items():
        print(f"{name} : {'oui' if ok else 'NON'}")
    print("CONFORME" if report["conforming"] else "NON CONFORME")
    sys.exit(0 if report["conforming"] else 1)


if __name__ == "__main__":
    main()

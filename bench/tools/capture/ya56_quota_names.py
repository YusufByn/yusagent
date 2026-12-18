#!/usr/bin/env python3
"""Quota relevé par yusAgent (ticket 56, PR 3, étape A) : noms et valeurs des en-têtes
`anthropic-ratelimit-*` et `x-codex-*` de la dernière réponse, et dernier événement
`codex.rate_limits`, par l'action `quota` du démon (`pa-daemon/src/ya_permissions/quota.rs`).

Le worker ne garde que ces en-têtes et cet événement, en mémoire (`ya_quota`, pa-core). Ce script
les lit sur le socket du démon et les affiche ; il n'écrit rien sur le disque, n'ouvre aucun fichier
d'identifiants et ne fait aucun appel réseau.

Deux usages :

1. Sur ton démon, après un prompt envoyé dans le TUI (ou l'extension) :
       python3 -I bench/tools/capture/ya56_quota_names.py
   Socket : `--socket`, sinon `PRIME_AGENT_DAEMON_SOCKET`, sinon `$TMPDIR/yusagent-<uid>/daemon.sock`
   ou `/tmp/yusagent-<uid>/daemon.sock`. Chaque session vivante est interrogée.

2. Contrôle sur le serveur de capture (modèle factice, en-têtes factices, `sandbox-exec`) :
       DO_NOT_TRACK=1 PI_OFFLINE=1 PI_CACHE_RETENTION=short python3 -I \\
         bench/tools/capture/ya56_quota_names.py --check --binary <yusagent> --out <dossier neuf>
   Une session Anthropic, une session Responses (en-têtes `x-codex-*` et événement) ; vérifie que
   l'en-tête sans préfixe n'est pas gardé et qu'aucun nom d'en-tête de quota n'est écrit dans le
   dossier agent (sessions, journaux d'usage).
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import shutil
import socket as so
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORK_ENV = "YA_RESUME_PROBE_WORK"
WORK_DEFAULT = "/private/tmp/ya-quota-names"


def default_socket() -> Path:
    if os.environ.get("PRIME_AGENT_DAEMON_SOCKET"):
        return Path(os.environ["PRIME_AGENT_DAEMON_SOCKET"]).expanduser()
    name = f"yusagent-{os.getuid()}"
    tmp = Path(os.environ.get("TMPDIR") or "/tmp") / name / "daemon.sock"
    return tmp if tmp.exists() else Path("/tmp") / name / "daemon.sock"


def command(path: Path, body: dict, tag: str) -> dict:
    """Une commande du démon par un client brut (sans `attach`), sa réponse."""
    sock = so.socket(so.AF_UNIX)
    sock.settimeout(30)
    sock.connect(str(path))
    reader = sock.makefile("r", encoding="utf-8")
    hello = json.loads(reader.readline())
    envelope = {"type": "command", "id": tag, "protocol": hello.get("protocol") or {},
                "clientId": "ya56-quota-names", "command": body}
    sock.sendall((json.dumps(envelope) + "\n").encode())
    try:
        for line in reader:
            frame = json.loads(line)
            if frame.get("type") == "response" and frame.get("id") == tag:
                return frame
    finally:
        sock.close()
    raise RuntimeError(f"pas de réponse à {body.get('type')}")


def live_sessions(path: Path) -> list[dict]:
    listed = command(path, {"type": "list"}, "ya56-list")
    rows = ((listed.get("data") or {}).get("sessions")) or []
    return [row for row in rows if row.get("lifecycle") == "live"]


def quota(path: Path, session: str) -> dict:
    answer = command(path, {"type": "ya_permissions", "activeSessionId": session,
                            "action": "quota"}, f"ya56-quota-{session}")
    if not answer.get("success"):
        raise RuntimeError(f"quota refusé pour {session} : {answer.get('error')}")
    return answer.get("data") or {}


def show(row: dict, data: dict) -> list[str]:
    out = [f"session {row.get('id')} ({row.get('cwd')})",
           f"  réponses vues : {data.get('responses')} ; dernière : "
           f"{data.get('provider')} / {data.get('model')}"]
    headers = data.get("headers") or []
    out.append(f"  en-têtes de quota de la dernière réponse : {len(headers)}")
    out += [f"    {h.get('name')}: {h.get('value')}" for h in headers]
    event = data.get("event")
    out.append("  dernier événement codex.rate_limits : "
               + (json.dumps(event, ensure_ascii=False) if event is not None else "aucun"))
    return out


def read_daemon(path: Path) -> list[tuple[dict, dict]]:
    return [(row, quota(path, row["id"])) for row in live_sessions(path)]


def _load(name: str, file: str):
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def check(binary: Path, out: Path, cache: Path) -> int:
    """Contrôle sur le serveur de capture : une session par API, puis l'action `quota`."""
    os.environ.setdefault(WORK_ENV, WORK_DEFAULT)
    probe = _load("ya_resume_probe", "resume_probe.py")
    run, work = probe.run, probe.WORK
    if out.exists() and any(out.iterdir()):
        sys.exit(f"--out {out} existe déjà et n'est pas vide")
    out.mkdir(parents=True, exist_ok=True)
    cache.mkdir(parents=True, exist_ok=True)
    version = subprocess.run([str(binary), "--version"], capture_output=True, text=True,
                             env={"PATH": "/usr/bin:/bin", "HOME": str(cache / "home")}).stdout.strip()
    print(f"binaire : {binary} ({version})")
    run.prepare(binary, cache, version)
    shutil.rmtree(work, ignore_errors=True)
    (work / "tmp").mkdir(parents=True)
    project = work / "project"
    run.make_project(project)
    failures: list[str] = []
    for api in ("anthropic-messages", "openai-responses"):
        case = out / api
        agent, env = probe.setup(cache, api)
        server = run.CaptureServer(case / "cap", "basic", ["--quota-headers"])
        run.write_models_json(agent, api, server.port)
        sock = work / f"{api}.sock"
        try:
            bridge = probe.Bridge(binary, sock, env, project, case, "A")
            sid = bridge.open(project)
            bridge.prompt(sid, "un")
            results = read_daemon(sock)
            bridge.close()
        finally:
            probe.stop_daemon(sock)
            server.stop()
        print(f"== {api}")
        for row, data in results:
            print("\n".join(show(row, data)))
        names = [h.get("name") for _, data in results for h in data.get("headers") or []]
        events = [data.get("event") for _, data in results if data.get("event") is not None]
        prefix = "anthropic-ratelimit-" if api == "anthropic-messages" else "x-codex-"
        if not names or not all(name.startswith(prefix) for name in names):
            failures.append(f"{api} : en-têtes gardés {names}")
        if "x-capture-not-kept" in names:
            failures.append(f"{api} : l'en-tête sans préfixe est gardé")
        if api == "openai-responses" and not events:
            failures.append(f"{api} : événement codex.rate_limits absent")
        written = [str(p) for p in agent.rglob("*") if p.is_file() and any(
            word in p.read_text(errors="ignore")
            for word in ("anthropic-ratelimit", "x-codex-", "codex.rate_limits", "rate_limits"))]
        print(f"  fichiers du dossier agent qui citent le quota : {written or 'aucun'}")
        if written:
            failures.append(f"{api} : quota écrit dans {written}")
    print("contrôle : " + ("OK" if not failures else "ÉCHEC\n  " + "\n  ".join(failures)))
    return 1 if failures else 0


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--socket", type=Path, help="socket du démon (défaut : celui de yusAgent)")
    parser.add_argument("--check", action="store_true", help="contrôle sur le serveur de capture")
    parser.add_argument("--binary", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--cache", type=Path,
                        default=Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache"))
                        / "yusagent-capture")
    args = parser.parse_args()
    if args.check:
        if not args.binary or not args.out:
            sys.exit("--check demande --binary et --out")
        sys.exit(check(args.binary.resolve(), args.out.resolve(), args.cache.resolve()))
    path = (args.socket or default_socket()).expanduser()
    if not path.exists():
        sys.exit(f"pas de démon sur {path} : lance yusagent, envoie un prompt, puis relance ce script")
    results = read_daemon(path)
    if not results:
        print(f"aucune session vivante sur {path}")
    for row, data in results:
        print("\n".join(show(row, data)))


if __name__ == "__main__":
    main()

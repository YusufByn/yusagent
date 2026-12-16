#!/usr/bin/env python3
"""Ticket 51 (PR A) : préfixe envoyé au modèle après un retour et après une reprise.

YA-18 (`docs/tickets/51-skills-indisponibles-kernel.md`, §9.12 et §10). La ligne de la boîte du
tour suivant observée est `[python-state-restored]`, que le moteur dépose à la reprise d'une
session dont le kernel avait un état. Sur `main`, le modèle la reçoit sans qu'elle soit écrite
dans le fichier de session ; avec la PR A, le worker l'écrit.

Chaque cas a son démon isolé (`--daemon-socket`), son dossier agent et son serveur de capture
(`server.py`, scénario `ya43-control` : le prompt « pose x » lance `x = 1`, les autres reçoivent une
réponse texte). Il tourne sous `sandbox-exec`, avec les fonctions de `run.py` et de
`resume_probe.py`. Toutes les sessions commencent pareil : « pose x », arrêt du démon (le kernel
écrit son instantané), reprise par `--resume <fichier>` et `session/load`.

- `retour` : kernel prêt (variable `x` listée par `_yus/kernel/watch`, vue rouverte chaque
  seconde, puis 1 s), « Message A. »,
  « Message B. », retour en arrière avant B (`_yus/session/rewind`, `to` = `rewindTo` de son
  `turnStart`), « Message B, modifié. ». Mesure : préfixe commun de la requête de B' avec celle de B.
- `reprise` : kernel prêt, « Message A. », arrêt du démon, deuxième reprise, kernel prêt,
  « Message B. ». Mesure : préfixe commun de la requête de B avec celle de A.
- `immediat` : « Message A. » envoyé dès la réponse de `session/load`, puis « Message B. » et
  « Message C. ».

Pour chaque prompt après une reprise, le rapport indique combien de fois sa première requête ajoute
`[python-state-restored]`. Le préfixe commun se compte comme dans `server.py` (`prefix_units`,
`common_prefix_bytes`) :
- unités : tools, système, puis chaque message ;
- marques `cache_control` retirées ;
- octets UTF-8.

La part se rapporte à la taille de la requête la plus récente. « Attendu » donne le préfixe
qu'aucune ligne perdue ne casse :
- au retour, tout jusqu'au message du prompt abandonné ;
- à la reprise, toute la requête de A.

Pour la notice, on ne compte que ce que chaque requête ajoute : les messages après la dernière
réponse du modèle.

Sortie : `<out>/report.json`, `<out>/report.md`, captures et trames sous `<out>/<cas>/`.

Usage :
    DO_NOT_TRACK=1 PI_OFFLINE=1 PI_CACHE_RETENTION=short \\
      python3 -I bench/tools/capture/ya51_prefix.py --binary <yusagent> --out <dossier neuf>

macOS (sandbox-exec) requis ; bibliothèque standard uniquement.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
META = "ai.primeintellect.prime-agent"
NOTICE = "[python-state-restored]"
READY_WAIT_S = 120


def _load(name: str, file: str):
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


run = _load("ya_capture_run", "run.py")
probe = _load("ya_resume_probe", "resume_probe.py")
server_mod = _load("ya_capture_server", "server.py")
WORK = Path(os.environ.get("YA51_PREFIX_WORK", "/private/tmp/ya51-prefix"))


def loop_bodies(cap: Path) -> list[dict]:
    """Requêtes de la boucle (celles qui portent des tools), dans l'ordre d'arrivée."""
    found = []
    for path in sorted(cap.glob("*.body.json")):
        try:
            body = json.loads(path.read_bytes())
        except (OSError, json.JSONDecodeError):
            continue
        if body.get("tools"):
            found.append(body)
    return found


def notices(body: dict) -> int:
    """`[python-state-restored]` dans ce que la requête ajoute : les messages après la dernière
    réponse du modèle (l'historique n'est pas recompté)."""
    messages = body.get("messages") or []
    last = max((i for i, m in enumerate(messages) if m.get("role") == "assistant"), default=-1)
    return json.dumps(messages[last + 1:], ensure_ascii=False).count(NOTICE)


def units_bytes(units: list[str]) -> int:
    return sum(len(unit.encode()) for unit in units)


def prefix(earlier: dict, later: dict, expected_units: int) -> dict:
    """Préfixe commun de `later` avec `earlier` ; attendu : les `expected_units` premières unités
    de `earlier`."""
    a, b = server_mod.prefix_units(earlier), server_mod.prefix_units(later)
    common = server_mod.common_prefix_bytes(a, b)
    total = units_bytes(b)
    expected = units_bytes(a[:expected_units])
    return {"common_bytes": common, "request_bytes": total,
            "share": round(common / total, 4) if total else None,
            "expected_bytes": expected, "intact": common >= expected}


def turn_start(entry: dict) -> dict | None:
    message = entry.get("msg") or {}
    if message.get("method") != "session/update":
        return None
    update = (message.get("params") or {}).get("update") or {}
    start = ((update.get("_meta") or {}).get(META) or {}).get("turnStart")
    return start if isinstance(start, dict) else None


class Case:
    """Un cas : dossier agent, démon et serveur de capture à lui."""

    def __init__(self, binary: Path, cache: Path, project: Path, root: Path, name: str):
        self.binary, self.project, self.name = binary, project, name
        self.dir = root / name
        self.dir.mkdir(parents=True)
        self.agent, self.env = probe.setup_in(WORK, cache, f"ya51-{name}")
        self.server = run.CaptureServer(self.dir / "cap", "ya43-control", [])
        run.write_models_json(self.agent, "anthropic-messages", self.server.port)
        self.socket = WORK / f"ya51-{name}.sock"
        self.bridges = 0
        self.saved: dict = {}
        self.marks: dict[str, int] = {}
        self.info: dict = {"snapshots": [], "ready": []}

    def bridge(self, extra: list[str] | None = None):
        self.bridges += 1
        return probe.Bridge(self.binary, self.socket, self.env, self.project, self.dir,
                            str(self.bridges), extra)

    def requests(self) -> int:
        return len(loop_bodies(self.dir / "cap"))

    def ask(self, bridge, sid: str, text: str) -> dict:
        """Prompt ; rend son `turnStart` (origine `prompt`) et note l'indice de sa requête."""
        self.marks[text] = self.requests()
        before = len(bridge.transcript)
        answer = bridge.prompt(sid, text)
        self.info.setdefault("answers", {})[text] = answer
        return next((turn_start(entry) for entry in bridge.transcript[before:]
                     if (turn_start(entry) or {}).get("origin") == "prompt"), None) or {}

    def stop(self, bridge) -> None:
        """Fin du pont, arrêt du démon, attente de l'instantané du kernel."""
        bridge.close()
        probe.stop_daemon(self.socket)
        path = Path(self.saved.get("path") or "")
        snapshot = path.parent.parent / "session-artifacts" / path.stem / "kernel-state.dill"
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline and not snapshot.exists():
            time.sleep(0.2)
        self.info["snapshots"].append(snapshot.exists())

    def start(self) -> str:
        """« pose x » dans une session neuve, puis arrêt ; rend l'identifiant du fichier."""
        bridge = self.bridge()
        bridge.request("initialize", {"protocolVersion": 1, "clientCapabilities": {}})
        new = bridge.request("session/new", {"cwd": str(self.project), "mcpServers": []})
        result = (new or {}).get("result") or {}
        self.saved = ((result.get("_meta") or {}).get(META) or {}).get("saved") or {}
        self.ask(bridge, result.get("sessionId") or "", "pose x")
        self.stop(bridge)
        return self.saved.get("sessionId") or ""

    def resume(self, sid: str, ready: bool):
        """Reprise ; avec `ready`, attend que le kernel liste `x`, puis 1 s."""
        bridge = self.bridge(["--resume", self.saved.get("path") or ""])
        bridge.request("initialize", {"protocolVersion": 1, "clientCapabilities": {}})
        loaded = bridge.request("session/load", {"sessionId": sid, "cwd": str(self.project),
                                                 "mcpServers": []})
        self.info.setdefault("loads", []).append((loaded or {}).get("result") is not None)
        if ready:
            # Ouvrir la vue lit les variables une fois (`ya_turns/kernel.rs`, `Input::Watch`) :
            # une lecture faite avant la fin de la restauration ne liste rien. La vue est donc
            # fermée puis rouverte chaque seconde, jusqu'à ce que `x` soit listée.
            deadline = time.monotonic() + READY_WAIT_S
            seen = None
            while seen is None and time.monotonic() < deadline:
                for open_ in (False, True):
                    bridge.write({"jsonrpc": "2.0", "method": "_yus/kernel/watch",
                                  "params": {"sessionId": sid, "open": open_}})
                seen = bridge.pump(lambda m: m.get("method") == "_yus/kernel/changed" and any(
                    row.get("name") == "x"
                    for row in (m.get("params") or {}).get("variables") or []), 1)
            self.info["ready"].append(seen is not None)
            bridge.pump(None, 1)
        return bridge

    def finish(self, bridge=None) -> list[dict]:
        if bridge is not None:
            bridge.close()
        probe.stop_daemon(self.socket)
        self.server.stop()
        return loop_bodies(self.dir / "cap")

    def first_request(self, bodies: list[dict], text: str) -> dict:
        return bodies[self.marks[text]] if self.marks.get(text, len(bodies)) < len(bodies) else {}


def case_rewind(binary: Path, cache: Path, project: Path, root: Path) -> dict:
    case = Case(binary, cache, project, root, "retour")
    bridge = None
    try:
        sid = case.start()
        bridge = case.resume(sid, ready=True)
        case.ask(bridge, sid, "Message A.")
        start_b = case.ask(bridge, sid, "Message B.")
        answer = bridge.request("_yus/session/rewind", {"sessionId": sid,
                                                         "to": start_b.get("rewindTo")})
        case.info["rewind_answer"] = (answer or {}).get("result")
        case.ask(bridge, sid, "Message B, modifié.")
    finally:
        bodies = case.finish(bridge)
    b, b2 = case.first_request(bodies, "Message B."), case.first_request(bodies, "Message B, modifié.")
    measured = prefix(b, b2, len(server_mod.prefix_units(b)) - 1) if b and b2 else None
    return {**case.info, "requests": len(bodies), "prefix": measured,
            "notices": {text: notices(case.first_request(bodies, text))
                        for text in ("Message A.", "Message B.", "Message B, modifié.")}}


def case_resume(binary: Path, cache: Path, project: Path, root: Path) -> dict:
    case = Case(binary, cache, project, root, "reprise")
    bridge = None
    try:
        sid = case.start()
        bridge = case.resume(sid, ready=True)
        case.ask(bridge, sid, "Message A.")
        case.stop(bridge)
        bridge = case.resume(sid, ready=True)
        case.ask(bridge, sid, "Message B.")
    finally:
        bodies = case.finish(bridge)
    a, b = case.first_request(bodies, "Message A."), case.first_request(bodies, "Message B.")
    measured = prefix(a, b, len(server_mod.prefix_units(a))) if a and b else None
    return {**case.info, "requests": len(bodies), "prefix": measured,
            "notices": {text: notices(case.first_request(bodies, text))
                        for text in ("Message A.", "Message B.")}}


def case_immediate(binary: Path, cache: Path, project: Path, root: Path) -> dict:
    case = Case(binary, cache, project, root, "immediat")
    bridge = None
    texts = ("Message A.", "Message B.", "Message C.")
    try:
        sid = case.start()
        bridge = case.resume(sid, ready=False)
        for text in texts:
            case.ask(bridge, sid, text)
    finally:
        bodies = case.finish(bridge)
    return {**case.info, "requests": len(bodies),
            "notices": {text: notices(case.first_request(bodies, text)) for text in texts}}


def carrier(notices_by_prompt: dict) -> str:
    """Le premier prompt dont la requête porte la ligne, et combien de fois."""
    for text, count in notices_by_prompt.items():
        if count:
            return f"{text} ({count} fois)"
    return "aucun"


def render(report: dict) -> str:
    rows = [f"Binaire : `{report['version']}`", ""]
    rows += ["| Cas | Préfixe commun (octets) | Requête (octets) | Part | Attendu (octets) "
             "| Intact |", "|---|---|---|---|---|---|"]
    for name in ("retour", "reprise"):
        p = report[name].get("prefix") or {}
        rows.append(f"| {name} | {p.get('common_bytes')} | {p.get('request_bytes')} "
                    f"| {p.get('share')} | {p.get('expected_bytes')} "
                    f"| {'oui' if p.get('intact') else 'NON'} |")
    rows += ["", "| Cas | `[python-state-restored]` ajouté par la première requête de chaque "
             "prompt | Premier porteur |", "|---|---|---|"]
    for name in ("retour", "reprise", "immediat"):
        found = report[name].get("notices") or {}
        shown = ", ".join(f"{text} {count}" for text, count in found.items())
        rows.append(f"| {name} | {shown} | {carrier(found)} |")
    rows += ["", "Contrôles de déroulement : "
             + "; ".join(f"{name} : instantanés {report[name].get('snapshots')}, "
                         f"reprises {report[name].get('loads')}, "
                         f"kernel prêt {report[name].get('ready')}, "
                         f"requêtes {report[name].get('requests')}"
                         for name in ("retour", "reprise", "immediat")),
             f"Retour accepté : {report['retour'].get('rewind_answer') == {}}"]
    return "\n".join(rows) + "\n"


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
    cache.mkdir(parents=True, exist_ok=True)
    binary = args.binary.resolve()
    version = subprocess.run([str(binary), "--version"], capture_output=True, text=True,
                             env={"PATH": "/usr/bin:/bin", "HOME": str(cache / "home")}
                             ).stdout.strip()
    run.prepare(binary, cache, version)
    shutil.rmtree(WORK, ignore_errors=True)
    (WORK / "tmp").mkdir(parents=True)
    project = WORK / "project"
    run.make_project(project)
    report = {"version": version,
              "retour": case_rewind(binary, cache, project, out),
              "reprise": case_resume(binary, cache, project, out),
              "immediat": case_immediate(binary, cache, project, out)}
    (out / "report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    text = render(report)
    (out / "report.md").write_text(text)
    print(text)


if __name__ == "__main__":
    main()

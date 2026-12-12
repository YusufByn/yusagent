#!/usr/bin/env python3
"""Contrôle de la PR 4 (ticket 43, §Q.9) rejoué par ACP sur le binaire, avant le contrôle manuel.

YA-18 (`docs/tickets/43-retour-arriere.md`, §Q.9). Le panneau du kernel au niveau du pont : vrai
moteur, vrai kernel, enveloppe active (`lsof` lancé sous elle), et pour modèle le serveur de capture
(scénario `ya43-control`), aucun vrai modèle. Ce que l'extension affiche est couvert par X5 et X6.

Étapes :
1. vue visible (`_yus/kernel/watch`) ; prompt `CTRL-4` : une cellule lance un serveur HTTP sans
   l'attendre, attend `true`, fait `x` et `data` ; le serveur est listé seul, avec son port, qui
   répond ; délai de la fin du prompt au port ;
2. suite du serveur (`tail`) ;
3. variables `x` et `data`, aperçus ;
4. prompt `CTRL-4-SLOW` (cellule de 4 s qui fait `slow` puis attend) : pendant la cellule, aperçu de
   `slow` refusé `busy` en moins d'une seconde (contrôle de Yusuf, défaut 1, §Q.15), et une lecture
   des variables (action `kernel_variables` du worker, par la socket du démon, comme le pont) répond
   en moins d'une seconde avec `slow`. Le pont, lui, ne pousse la liste qu'en fin de cellule (ou au
   retour de la vue), comme Unharnessed : écart accepté au §Q.15 ;
5. prompt `CTRL-4-MANY` (200 variables) : le pont envoie la liste plafonnée à 200 noms ; durée d'une
   lecture (même action) ;
6. arrêt du serveur par le panneau : `{ killed: true }`, puis la ligne finie `killed` ;
7. une fausse clé de fournisseur dans l'environnement du pont : absente de toute trame reçue.

Usage :
    DO_NOT_TRACK=1 PI_OFFLINE=1 PI_CACHE_RETENTION=short \\
      python3 -I bench/tools/capture/ya43_4_control.py --binary <yusagent> --out <dossier neuf>

Code de sortie 0 si tout est conforme. macOS ; bibliothèque standard uniquement.
"""

import argparse
import importlib.util
import json
import os
import queue
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
CHANGED = "_yus/kernel/changed"
# Une fausse clé de fournisseur, dans l'environnement du pont et du démon : jamais au kernel.
PROVIDER_KEY = "sk-ant-ya43-ctrl4-provider-7c1d"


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
    """L'environnement du banc, enveloppe active, avec la fausse clé de fournisseur."""
    env = _BASE_ENV(*args)
    env.pop("PRIME_AGENT_SECRET_GUARD", None)
    env["ANTHROPIC_API_KEY"] = PROVIDER_KEY
    return env


run.base_env = base_env_guard_on


def notify(bridge, method: str, params: dict) -> None:
    bridge.proc.stdin.write(json.dumps({"jsonrpc": "2.0", "method": method, "params": params}) + "\n")
    bridge.proc.stdin.flush()


def wait_from(bridge, at: int, pred, what: str, timeout: float = control.TIMEOUT_S) -> dict:
    """Comme `Bridge.wait`, sur les trames reçues à partir de l'indice `at` seulement."""
    for frame in bridge.frames[at:]:
        if pred(frame):
            return frame
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            frame = json.loads(bridge.lines.get(timeout=0.2))
        except (queue.Empty, json.JSONDecodeError):
            continue
        bridge.frames.append(frame)
        if pred(frame):
            return frame
    raise TimeoutError(what)


def commands(frame: dict) -> list | None:
    return (frame.get("params") or {}).get("commands") if frame.get("method") == CHANGED else None


def variables(frame: dict) -> list | None:
    return (frame.get("params") or {}).get("variables") if frame.get("method") == CHANGED else None


def server(rows: list | None) -> dict | None:
    return next((row for row in rows or [] if "http.server" in row.get("command", "")), None)


def connects(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=2):
            return True
    except OSError:
        return False


def read_variables(sock: Path) -> tuple[list, float]:
    """Une lecture des variables par l'action du worker que le pont appelle (`kernel_variables`,
    `crates/pa-daemon/src/ya_permissions/kernel.rs`) : la liste et la durée de l'aller-retour en ms."""
    listed = control.daemon_command(sock, {"type": "list"})
    daemon_sid = listed["data"]["sessions"][0]["sessionId"]
    t0 = time.monotonic()
    answer = control.daemon_command(sock, {"type": "ya_permissions", "activeSessionId": daemon_sid,
                                           "action": "kernel_variables"})
    waited = round((time.monotonic() - t0) * 1000, 1)
    return (answer.get("data") or {}).get("variables") or [], waited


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
    project.mkdir(parents=True)
    print(f"binaire {version} ; enveloppe active ; projet {project}")
    agent, sock, capture = control.case_dirs("4", out)
    bridge = control.Bridge(binary, cache, out / "4", agent, sock, project)
    checks, report = {}, {"version": version}
    try:
        sid, _, _ = bridge.open(project)
        notify(bridge, "_yus/kernel/watch", {"sessionId": sid, "open": True})
        at = len(bridge.frames)
        bridge.prompt(sid, "CTRL-4 : lance un serveur")
        t0 = time.monotonic()
        frame = wait_from(bridge, at, lambda f: (server(commands(f)) or {}).get("ports"),
                          "serveur avec son port")
        to_port = round((time.monotonic() - t0) * 1000)
        listed = commands(frame)
        row = server(listed)
        port = row["ports"][0]
        print(f"1. commandes listées {len(listed)} ; serveur {row['status']}, ports {row['ports']} ; "
              f"port {to_port} ms après la fin du prompt ; il répond {connects(port)}")
        checks["serveur_seul_liste_avec_son_port"] = len(listed) == 1 and connects(port)
        tail = (bridge.request("_yus/kernel/tail", {"sessionId": sid, "id": row["id"], "lines": 7})
                .get("result") or {}).get("tail", "")
        print(f"2. suite : {tail.strip().splitlines()[-1:]!r}")
        checks["suite_du_serveur"] = "Serving HTTP" in tail
        rows = variables(wait_from(bridge, at, lambda f: any(
            v.get("name") == "data" for v in variables(f) or []), "variables"))
        names = [v["name"] for v in rows]
        x = bridge.request("_yus/kernel/preview", {"sessionId": sid, "name": "x"}).get("result")
        data = bridge.request("_yus/kernel/preview", {"sessionId": sid, "name": "data"}).get("result")
        print(f"3. variables {names} ; aperçu x {x} ; aperçu data {len(data['preview'])} caractères, "
              f"truncated {data['truncated']}")
        checks["variables_et_apercus"] = names == ["h", "r", "x", "data"] and x == {
            "preview": "41", "style": "code", "truncated": False} and data["truncated"] is True
        started = project / "ctrl4-started"
        req = bridge.send("session/prompt", {"sessionId": sid, "prompt": [
            {"type": "text", "text": "CTRL-4-SLOW : attends"}]})
        deadline = time.monotonic() + 60
        while not started.exists() and time.monotonic() < deadline:
            time.sleep(0.05)
        asked = time.monotonic()
        busy = bridge.request("_yus/kernel/preview", {"sessionId": sid, "name": "slow"})
        busy_ms = round((time.monotonic() - asked) * 1000, 1)
        during, waited = read_variables(sock)
        answered = wait_from(bridge, 0, lambda f: f.get("id") == req and "method" not in f,
                             "réponse de CTRL-4-SLOW")
        details = ((busy.get("error") or {}).get("data") or {}).get("details")
        print(f"4. pendant la cellule : aperçu de slow {busy.get('error', {}).get('code')} {details!r} "
              f"en {busy_ms} ms ; "
              f"variables lues en {waited} ms ({len(during)} noms, slow présent "
              f"{any(v['name'] == 'slow' for v in during)}) ; "
              f"fin du prompt {answered.get('result')}")
        checks["apercu_busy_pendant_la_cellule"] = details == "busy" and busy_ms < 1000
        checks["variables_hors_file_moins_d_une_seconde"] = waited < 1000 and \
            any(v["name"] == "slow" for v in during) and \
            answered.get("result", {}).get("stopReason") == "end_turn"
        at = len(bridge.frames)
        bridge.prompt(sid, "CTRL-4-MANY : 200 variables")
        sent = variables(wait_from(bridge, at, lambda f: len(variables(f) or []) >= 200,
                                   "liste des 200 variables"))
        many, read_ms = read_variables(sock)
        print(f"5. liste envoyée par le pont : {len(sent)} noms ; une lecture : {len(many)} noms en "
              f"{read_ms} ms")
        checks["deux_cents_variables"] = len(sent) == 200 and len(many) == 200
        at = len(bridge.frames)
        stopped = bridge.request("_yus/kernel/kill", {"sessionId": sid, "id": row["id"]})
        ended = server(commands(wait_from(bridge, at, lambda f: (server(commands(f)) or {}).get(
            "status") == "finished", "serveur fini")))
        print(f"6. arrêt : {stopped.get('result')} ; ligne {ended['status']}, killed "
              f"{ended['killed']}, durationMs {ended.get('durationMs')} ; port libre "
              f"{not connects(port)}")
        checks["arret_par_le_panneau"] = stopped.get("result") == {"killed": True} and \
            ended["killed"] is True
        frames = json.dumps(bridge.frames)
        print(f"7. fausse clé de fournisseur dans les trames : {PROVIDER_KEY in frames} "
              f"({len(bridge.frames)} trames)")
        checks["aucune_cle_de_fournisseur"] = PROVIDER_KEY not in frames
        report.update({"port_ms": to_port, "variables_during_cell_ms": waited,
                       "variables_200_ms": read_ms, "tail": tail[-400:]})
    finally:
        # Les trames du pont, pour un écart (aucune clé : la fausse clé n'y est jamais, étape 7).
        (out / "frames.json").write_text(json.dumps(bridge.frames, indent=1, ensure_ascii=False))
        bridge.close()
        control.stop_daemon(sock)
        capture.stop()
    report["checks"] = checks
    report["conforming"] = bool(checks) and all(checks.values())
    (out / "report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    for name, ok in checks.items():
        print(f"{name} : {'oui' if ok else 'NON'}")
    print("CONFORME" if report["conforming"] else "NON CONFORME")
    sys.exit(0 if report["conforming"] else 1)


if __name__ == "__main__":
    main()

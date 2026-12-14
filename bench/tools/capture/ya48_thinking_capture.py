#!/usr/bin/env python3
"""Ticket 48 (réflexion visible, §21.1) : capture réelle de ce qu'Anthropic renvoie comme réflexion
sur un tour court à deux appels d'outils, d'abord sur Sonnet 5.5 puis sur Opus 5.5 (accord de
Yusuf du 14/12). C'est un appel réel au modèle.

Le binaire tourne en `-p --mode json` dans un projet jetable : le flux d'événements qu'il écrit est
celui que reçoit le pont (`message_update` / `assistantMessageEvent`, puis `message_end`). Le script
garde ce flux brut dans le dossier de sortie et affiche, réponse par réponse, la suite des
événements (début, morceaux et fin de réflexion, texte, appels d'outils) et le texte final de
chaque bloc de réflexion, tronqué. Il n'affiche ni n'écrit aucun en-tête ni aucune clé ; la clé
est celle de `~/.yusagent/auth.json` (provider `anthropic`), jamais passée en argument.

Usage :
    python3 -I bench/tools/capture/ya48_thinking_capture.py --binary <yusagent> --out <dossier>
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

MODELS = ["claude-sonnet-5-5", "claude-opus-5-5"]
PROMPT = (
    "Fais exactement deux appels d'outils, l'un après l'autre : d'abord lis le fichier notes.txt, "
    "puis compte ses lignes avec une commande. Ensuite, réponds en une phrase."
)
NOTES = "un\ndeux\ntrois\n"
TIMEOUT_S = 300


def short(text, limit=160):
    text = text.replace("\n", "⏎")
    return text if len(text) <= limit else text[:limit] + f"… ({len(text)} car.)"


def summarize(lines):
    """La suite des événements de réflexion, de texte et d'outils, réponse par réponse."""
    reply = 0
    run = None
    out = []

    def flush():
        nonlocal run
        if run:
            kind, count, chars = run
            out.append(f"    {kind}" + (f" ×{count} ({chars} car.)" if count else ""))
        run = None

    for event in lines:
        kind = event.get("type")
        if kind == "message_start" and (event.get("message") or {}).get("role") == "assistant":
            reply += 1
            out.append(f"  réponse {reply} :")
        elif kind == "message_update":
            stream = event.get("assistantMessageEvent") or {}
            name = stream.get("type", "?")
            delta = stream.get("delta") or ""
            if name.endswith("_delta"):
                if run and run[0] == name:
                    run = (name, run[1] + 1, run[2] + len(delta))
                else:
                    flush()
                    run = (name, 1, len(delta))
            else:
                flush()
                out.append(f"    {name}")
        elif kind == "message_end" and (event.get("message") or {}).get("role") == "assistant":
            flush()
            message = event["message"]
            for block in message.get("content") or []:
                if block.get("type") == "thinking":
                    signature = block.get("thinkingSignature") or ""
                    out.append(
                        f"    bloc thinking : {json.dumps(short(block.get('thinking') or ''), ensure_ascii=False)}"
                        f"{' (redacted)' if block.get('redacted') else ''}, signature {len(signature)} car."
                    )
                elif block.get("type") == "text":
                    out.append(f"    bloc text : {json.dumps(short(block.get('text') or ''), ensure_ascii=False)}")
                elif block.get("type") == "toolCall":
                    out.append(f"    bloc toolCall : {block.get('name')}")
            usage = message.get("usage") or {}
            out.append(
                f"    stopReason {message.get('stopReason')}, sortie {usage.get('output')} jetons"
                f" (dont raisonnement {usage.get('reasoning', '—')})"
            )
    flush()
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, DO_NOT_TRACK="1", PI_OFFLINE="1", PI_CACHE_RETENTION="short")
    for model in MODELS:
        with tempfile.TemporaryDirectory() as project:
            Path(project, "notes.txt").write_text(NOTES, encoding="utf-8")
            command = [
                args.binary, "-p", "--mode", "json", "--provider", "anthropic", "--model", model,
                "--thinking", "medium", "--session-dir", str(out / f"sessions-{model}"), PROMPT,
            ]
            print(f"$ (dans un projet jetable) {' '.join(command[1:-1])} \"{PROMPT}\"")
            done = subprocess.run(
                command, cwd=project, env=env, capture_output=True, text=True, timeout=TIMEOUT_S,
                check=False,
            )
        (out / f"{model}.jsonl").write_text(done.stdout, encoding="utf-8")
        (out / f"{model}.err.log").write_text(done.stderr, encoding="utf-8")
        lines = []
        for raw in done.stdout.splitlines():
            try:
                lines.append(json.loads(raw))
            except json.JSONDecodeError:
                continue
        print(f"{model} : sortie {done.returncode}, {len(lines)} événements")
        for line in summarize(lines):
            print(line)
        if done.returncode != 0:
            print(f"  stderr (fin) : {short(done.stderr[-400:], 400)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

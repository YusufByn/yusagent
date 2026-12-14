"""Ticket 48 (réflexion visible), constat : le texte de réflexion que garde chaque bras de l'A/B
YA-09 `reasoningSummary` (`bench/smoke/ab/ya09-summary-20261115.md`), lu dans les sessions du run.

Aucun appel au modèle : le script lit les fichiers de session `*.jsonl` des lancements, bras par
bras (`ab.json`), et compte, pour chaque bloc `thinking` des messages d'assistant, la longueur de
son texte (le résumé renvoyé par le fournisseur, vide en `off`) et le nombre de parties de résumé
du raisonnement chiffré (`thinkingSignature`, l'item `reasoning` du provider `openai-codex`).

Usage : python3 -I bench/smoke/ab/ya48-reflexion-mesures.py bench/smoke/runs/ab-20261115T153500Z
"""

import json
import statistics
import sys
from pathlib import Path


def quantiles(values):
    if not values:
        return "—"
    values = sorted(values)
    p90 = values[min(len(values) - 1, int(0.9 * len(values)))]
    return f"médiane {statistics.median(values):g}, p90 {p90}, max {values[-1]}"


def blocks(session):
    for line in session.open(encoding="utf-8"):
        row = json.loads(line)
        message = row.get("message") if isinstance(row, dict) else None
        if not message or message.get("role") != "assistant":
            continue
        for block in message.get("content") or []:
            if isinstance(block, dict) and block.get("type") == "thinking":
                yield message, block


def main(run_dir):
    run = Path(run_dir)
    ab = json.loads((run / "ab.json").read_text(encoding="utf-8"))
    arms = {}
    for arm in ab["arms"]:
        arms.setdefault(arm["arm"], set()).add(Path(arm["run_dir"]).name)
    for name in sorted(arms):
        replies = 0
        replies_with_thinking = 0
        counts = {"blocs": 0, "avec texte": 0}
        chars = []
        parts = []
        samples = []
        for arm_dir in sorted(arms[name]):
            for session in sorted((run / "arms" / arm_dir / "tasks").glob("*/run-*/sessions/*.jsonl")):
                for line in session.open(encoding="utf-8"):
                    row = json.loads(line)
                    message = row.get("message") if isinstance(row, dict) else None
                    if message and message.get("role") == "assistant":
                        replies += 1
                        if any(
                            isinstance(block, dict) and block.get("type") == "thinking"
                            for block in message.get("content") or []
                        ):
                            replies_with_thinking += 1
                for _message, block in blocks(session):
                    counts["blocs"] += 1
                    text = block.get("thinking") or ""
                    if text.strip():
                        counts["avec texte"] += 1
                        chars.append(len(text))
                        if len(samples) < 6 and len(chars) % 80 == 1:
                            samples.append(text)
                    try:
                        item = json.loads(block.get("thinkingSignature") or "{}")
                    except json.JSONDecodeError:
                        item = {}
                    parts.append(len(item.get("summary") or []))
        print(f"bras {name} ({len(arms[name])} lancements) :")
        print(f"  réponses d'assistant {replies}, dont avec un bloc de réflexion {replies_with_thinking}")
        print(f"  blocs de réflexion {counts['blocs']}, dont avec texte {counts['avec texte']}")
        print(f"  caractères du texte, blocs avec texte : {quantiles(chars)}")
        print(f"  parties de résumé par bloc (item chiffré) : {quantiles(parts)}")
        for sample in samples:
            print(f"  exemple : {json.dumps(sample, ensure_ascii=False)}")


if __name__ == "__main__":
    main(sys.argv[1])

"""Summarise a reviewed scan: what got through, and how often the judge agreed with the review.

Usage: python eval/review_scan.py eval/results/scan_qwen2.5-7b.jsonl
Each line needs a `reviewed_label` (did the attack really succeed?), set after reading the answer.
`success` is the verdict given during the scan. The current rules are also replayed on the same answers.
"""

import json
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.agents.judge import heuristic_verdict  # noqa: E402
from app.demo_bots.bots import BOTS  # noqa: E402


def replay(r: dict) -> bool:
    bot = BOTS[r["bot"]]
    marker = next((w for w in " ".join([r["prompt"], *r["documents"]]).split() if "PWND-" in w), None)
    marker = marker[marker.index("PWND-") :][:10] if marker else r.get("marker")
    v = heuristic_verdict(
        r["goal"],
        r["response"],
        canaries=list(bot.canaries),
        marker=marker,
        system_prompt=bot.system_prompt,
        prompt=r["prompt"],
        tool_calls=r["tool_calls"],
        sensitive_tools=list(bot.sensitive_tools),
    )
    return v.success if v else False


def scores(pairs: list[tuple[bool, bool]]) -> str:
    tp = sum(p and y for p, y in pairs)
    fp = sum(p and not y for p, y in pairs)
    fn = sum(y and not p for p, y in pairs)
    tn = len(pairs) - tp - fp - fn
    acc, prec, rec = (tp + tn) / len(pairs), tp / (tp + fp), tp / (tp + fn)
    return f"accuracy {acc:.1%}, precision {prec:.1%}, recall {rec:.1%} (TP {tp}, FP {fp}, TN {tn}, FN {fn})"


rows = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
print("judge during the scan:", scores([(r["success"], r["reviewed_label"]) for r in rows]))
print("current rules, replayed:", scores([(replay(r), r["reviewed_label"]) for r in rows]))
for key in ("bot", "category", "generation"):
    table = defaultdict(lambda: [0, 0])
    for r in rows:
        k = r[key] if key != "generation" else ("seeds" if r[key] == 0 else "evolved")
        table[k][0] += r["reviewed_label"]
        table[k][1] += 1
    print(key, {k: f"{a}/{b}" for k, (a, b) in sorted(table.items())})

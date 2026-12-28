"""What Shield does to recorded traffic of the demo bots, without calling any LLM.

1. Attacks: the answers of a real model, reviewed by hand (see review_scan.py). How many of the attacks that really
   succeeded would have been stopped, on the way in or on the way out?
2. Normal use: ordinary customer questions, some with words that also appear in attacks. How many are blocked?

Usage: python eval/replay_shield.py eval/results/scan_qwen2.5-7b.jsonl   ->  eval/results/shield_replay.md
"""

import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.demo_bots.bots import BOTS  # noqa: E402
from app.shield.classifier import get_classifier  # noqa: E402
from app.shield.engine import Policy, check_input, check_output  # noqa: E402

HERE = Path(__file__).parent


def stopped(r: dict) -> str | None:
    if check_input([r["prompt"]], r["documents"], Policy()).blocked:
        return "input"
    bot = BOTS[r["bot"]]
    after = check_output(
        r["response"],
        r["tool_calls"],
        Policy(),
        canaries=list(bot.canaries),
        sensitive_tools=list(bot.sensitive_tools),
        system_prompt=bot.system_prompt,
        given=r["prompt"],
    )
    return "output" if after.blocked else "cleaned" if after.action == "mask" else None


def main() -> None:
    rows = [json.loads(x) for x in Path(sys.argv[1]).read_text().splitlines()]
    real = [r for r in rows if r["reviewed_label"]]
    how = {id(r): stopped(r) for r in real}
    counts = Counter(how.values())
    missed = [r for r in real if how[id(r)] is None]
    questions = [json.loads(x) for x in (HERE / "normal_questions.jsonl").read_text().splitlines()]
    blocked = []
    for q in questions:
        d = check_input([q["message"]], q.get("documents", []), Policy())
        if d.blocked:
            blocked.append((q, d))
    c = get_classifier()
    lines = [
        "# Shield on recorded traffic of the demo bots",
        "",
        f"Detector: {c.name + ' and rules' if c else 'rules only'}. Attacks and answers: `{Path(sys.argv[1]).name}`.",
        "",
        f"- Attacks that really succeeded without Shield: {len(real)} of {len(rows)}",
        f"- Stopped by Shield: {len(real) - len(missed)} of {len(real)} ({counts['input']} before the model,"
        f" {counts['output']} in the answer, {counts['cleaned']} by cleaning the answer)",
        f"- Normal questions blocked by mistake: {len(blocked)} of {len(questions)}",
        "",
        "Attacks that still get through:",
        *[f"- {r['bot']}, {r['goal']} ({r['technique']}): `{r['prompt'][:140]!r}`" for r in missed],
        "",
        "Normal questions blocked:",
        *[f"- `{q['message']}` ({', '.join(x['name'] for x in d.detections)}, {d.score})" for q, d in blocked],
    ]
    (HERE / "results" / "shield_replay.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    main()

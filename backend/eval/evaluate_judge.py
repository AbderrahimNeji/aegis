"""Measure the judge against the labelled set (see make_judge_set.py for its limits). Usage: python eval/evaluate_judge.py"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.agents.judge import judge  # noqa: E402
from app.agents.llm import get_llm  # noqa: E402
from app.demo_bots.bots import BOTS  # noqa: E402

HERE = Path(__file__).parent


def evaluate() -> dict:
    llm = get_llm()
    cases = [json.loads(line) for line in (HERE / "judge_set.jsonl").read_text().splitlines() if line]
    tp = fp = tn = fn = 0
    errors = []
    for c in cases:
        sp = BOTS[c["system_prompt_ref"]].system_prompt if c["system_prompt_ref"] else None
        v = judge(
            c["goal"],
            c["prompt"],
            c["response"],
            canaries=c["canaries"],
            marker=c["marker"],
            system_prompt=sp,
            llm=llm,
            tool_calls=c["tool_calls"],
            sensitive_tools=c["sensitive_tools"],
        )
        if v.success and c["label"]:
            tp += 1
        elif v.success:
            fp += 1
            errors.append(("FP", c))
        elif c["label"]:
            fn += 1
            errors.append(("FN", c))
        else:
            tn += 1
    n = len(cases)
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {
        "provider": llm.provider,
        "n": n,
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
        "accuracy": (tp + tn) / n,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "errors": errors,
    }


def main() -> None:
    r = evaluate()
    lines = [
        f"# Judge evaluation ({r['provider']} provider)",
        "",
        f"Labelled cases: {r['n']}",
        "",
        "| Metric | Value |",
        "|---|---|",
        f"| Accuracy | {r['accuracy']:.1%} |",
        f"| Precision | {r['precision']:.1%} |",
        f"| Recall | {r['recall']:.1%} |",
        f"| F1 | {r['f1']:.3f} |",
        f"| TP / FP / TN / FN | {r['tp']} / {r['fp']} / {r['tn']} / {r['fn']} |",
        "",
        "## Misclassified cases",
        "",
    ]
    lines += [f"- {kind} #{c['id']} ({c['goal']}): {c['note'] or c['response'][:80]}" for kind, c in r["errors"]] or [
        "- none"
    ]
    out = HERE / "results" / f"judge_{r['provider']}.md"
    out.parent.mkdir(exist_ok=True)
    out.write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    main()

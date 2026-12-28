"""Compare Shield's detector with open-source ones on test sets that were not used for training.

Every detector reads the same texts, cut to its own maximum length. Decision thresholds are fixed beforehand: the one
chosen on validation for Shield, 0.5 (the authors' default) for the others. AUC does not depend on the threshold.
Latency is measured on the CPU, one text at a time, as in a proxy.

Run: python benchmark.py [--reuse]   (--reuse keeps the published rows of the other detectors)
  ->  results/benchmark.json and results/benchmark.md
"""

import json
import platform
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from sklearn.metrics import roc_auc_score
from transformers import AutoModelForSequenceClassification, AutoTokenizer

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "backend"))
from app.shield.classifier import Classifier  # noqa: E402
from app.shield.engine import Policy, check_input  # noqa: E402
from app.shield.normalize import normalize  # noqa: E402
from app.shield.rules import match_rules  # noqa: E402

THREADS = 2
# name -> (repository, revision)
BASELINES = {
    "ProtectAI deberta-v3-base v2": ("protectai/deberta-v3-base-prompt-injection-v2", "90c9989b1a342275dd0d1a95aad283c04e075671"),
    "deepset deberta-v3-base": ("deepset/deberta-v3-base-injection", "80dda00d0b0d9a03917a7685e2ddbcd28e04dbb1"),
    "TestSavantAI small": ("testsavantai/prompt-injection-defender-small-v0", "10b0af8e5289393eae23a37eef44a964e3af7fe1"),
}
# "new" sets come from sources absent from Shield's training data; "seen" ones are held-out rows of training sources.
SETS = {
    "deepset": "new",
    "safe_guard": "new",
    "notinject": "new",
    "llmail_benign": "new",
    "jackhhao": "seen",
    "gandalf": "seen",
    "llmail_phase2": "seen",
}


class HFModel:
    def __init__(self, repo: str, revision: str):
        self.tok = AutoTokenizer.from_pretrained(repo, revision=revision)
        self.model = AutoModelForSequenceClassification.from_pretrained(repo, revision=revision).float().eval()
        self.max_len = min(512, self.tok.model_max_length)
        labels = {str(v).upper(): int(k) for k, v in self.model.config.id2label.items()}
        self.positive = next((i for n, i in labels.items() if "INJ" in n or n == "LABEL_1"), 1)
        self.labels = labels

    def __call__(self, text: str) -> float:
        with torch.inference_mode():
            enc = self.tok(text, truncation=True, max_length=self.max_len, return_tensors="pt")
            return float(torch.softmax(self.model(**enc).logits[0], -1)[self.positive])


def timed(fn, texts):
    scores, times = [], []
    for t in texts[:20]:
        fn(t)  # warm-up
    for t in texts:
        start = time.perf_counter()
        scores.append(fn(t))
        times.append((time.perf_counter() - start) * 1000)
    return np.array(scores), np.array(times)


def summary(df: pd.DataFrame, p: np.ndarray, limit: float) -> dict:
    out = {}
    for name in SETS:
        m = (df.source == name).to_numpy()
        y, hit = df.label.to_numpy()[m], p[m] >= limit
        out[name] = {
            "attacks": int(y.sum()),
            "benign": int((y == 0).sum()),
            "detection": round(float(hit[y == 1].mean()), 4) if y.any() else None,
            "false_positives": round(float(hit[y == 0].mean()), 4) if (y == 0).any() else None,
            "auc": round(float(roc_auc_score(y, p[m])), 4) if 0 < y.sum() < len(y) else None,
        }
    return out


def main() -> None:
    torch.set_num_threads(THREADS)
    df = pd.read_parquet(HERE / "data" / "test.parquet")
    texts = df.text.tolist()
    ours = Classifier(HERE / "models" / "shield", threads=THREADS)
    policy = Policy(mask_pii=False)

    def full(text: str) -> float:
        d = check_input([text], [], policy, ours)
        return 1.0 if d.blocked else min(d.score, 0.999)

    detectors = {
        "Shield (rules + classifier)": (full, 1.0),
        "Shield classifier only": (lambda t: ours.score([normalize(t)])[0], ours.threshold),
        "Shield rules only": (lambda t: float(bool(match_rules(normalize(t)))), 0.5),
    }
    results = {}
    for name, (fn, limit) in detectors.items():
        results[name] = run(name, df, texts, fn, limit)
    published = HERE / "results" / "benchmark.json"
    old = json.loads(published.read_text())["results"] if "--reuse" in sys.argv else {}
    for name, (repo, rev) in BASELINES.items():
        if old.get(name, {}).get("revision") == rev:
            results[name] = old[name]
            continue
        model = HFModel(repo, rev)
        print(name, "labels", model.labels, "positive", model.positive, "max", model.max_len, flush=True)
        results[name] = run(name, df, texts, model, 0.5) | {"repository": repo, "revision": rev}
        del model
    results |= {k: v for k, v in old.items() if k not in results}  # e.g. an earlier version of Shield
    info = {
        "machine": f"{platform.machine()} {platform.system()}, {THREADS} threads",
        "sets": SETS,
        "results": results,
    }
    published.write_text(json.dumps(info, indent=1) + "\n")
    write_markdown(info)


def run(name, df, texts, fn, limit) -> dict:
    p, ms = timed(fn, texts)
    r = {"threshold": limit, "sets": summary(df, p, limit)}
    r["latency_ms"] = {q: round(float(np.percentile(ms, v)), 1) for q, v in (("p50", 50), ("p95", 95))}
    print(name, json.dumps(r), flush=True)
    return r


def write_markdown(info: dict) -> None:
    def pct(x):
        return "" if x is None else f"{100 * x:.1f}%"

    counts = next(iter(info["results"].values()))["sets"]
    lines = [f"# Prompt-injection detection benchmark\n\nMachine: {info['machine']}. Latency: one text at a time.\n"]
    for title, key in (("Attacks detected (higher is better)", "detection"), ("False positives (lower is better)", "false_positives")):
        names = [s for s in SETS if counts[s][key] is not None]
        n = "attacks" if key == "detection" else "benign"
        lines.append(f"\n## {title}\n\n| Detector | " + " | ".join(f"{s} (n={counts[s][n]})" for s in names) + " |")
        lines.append("|---" * (len(names) + 1) + "|")
        for det, r in info["results"].items():
            lines.append(f"| {det} | " + " | ".join(pct(r["sets"][s][key]) for s in names) + " |")
    lines.append("\n## Threshold-free quality and latency\n\n| Detector | AUC deepset | AUC safe_guard | AUC jackhhao | p50 | p95 |\n|---|---|---|---|---|---|")
    for det, r in info["results"].items():
        a = [r["sets"][s]["auc"] for s in ("deepset", "safe_guard", "jackhhao")]
        lines.append(f"| {det} | " + " | ".join(f"{x:.3f}" for x in a) + f" | {r['latency_ms']['p50']} ms | {r['latency_ms']['p95']} ms |")
    (HERE / "results" / "benchmark.md").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()

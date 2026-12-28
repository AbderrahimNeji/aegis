"""Fine-tune a small DeBERTa-v3 to detect prompt injections, tracked in MLflow.

The decision threshold is chosen on the validation set only (at most 1% false positives). The test sets are read by
benchmark.py, never here.

Run: python train.py [--model microsoft/deberta-v3-xsmall] [--epochs 2]
"""

import argparse
import json
import os
import random
import time
from pathlib import Path

import mlflow
import numpy as np
import pandas as pd
import torch
from sklearn.metrics import average_precision_score, precision_recall_fscore_support, roc_auc_score
from transformers import AutoModelForSequenceClassification, AutoTokenizer, get_linear_schedule_with_warmup

HERE = Path(__file__).parent
MAX_LEN = 256
MAX_FPR = 0.01


def batches(texts, labels, tok, size, shuffle, rng):
    """Batches of similar length, so little time goes into padding."""
    enc = tok(list(texts), truncation=True, max_length=MAX_LEN)["input_ids"]
    order = sorted(range(len(enc)), key=lambda i: len(enc[i]) + (rng.random() * 20 if shuffle else 0))
    groups = [order[i : i + size] for i in range(0, len(order), size)]
    if shuffle:
        rng.shuffle(groups)
    for g in groups:
        b = tok.pad({"input_ids": [enc[i] for i in g]}, return_tensors="pt", pad_to_multiple_of=64)
        yield b, torch.tensor([labels[i] for i in g]), g


@torch.no_grad()
def predict(model, tok, texts, device, size=64):
    model.eval()
    out = np.zeros(len(texts))
    for b, _, idx in batches(texts, [0] * len(texts), tok, size, False, random.Random(0)):
        logits = model(**b.to(device)).logits.float()
        out[idx] = torch.softmax(logits, -1)[:, 1].cpu().numpy()
    return out


def pick_threshold(y, p, max_fpr=MAX_FPR) -> float:
    """Lowest threshold that keeps the false-positive rate on validation under the limit."""
    neg = np.sort(p[y == 0])
    return float(np.clip(neg[int(np.ceil(len(neg) * (1 - max_fpr))) - 1] + 1e-4, 0.5, 0.999))


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--model", default="microsoft/deberta-v3-xsmall")
    a.add_argument("--epochs", type=int, default=2)
    a.add_argument("--lr", type=float, default=5e-5)
    a.add_argument("--batch", type=int, default=16)
    a.add_argument("--seed", type=int, default=13)
    a.add_argument("--limit", type=int, default=0, help="use only N rows, to test the script")
    a.add_argument("--out", default="")
    args = a.parse_args()
    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)
    device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
    name = args.model.split("/")[-1]
    out = Path(args.out or HERE / "models" / name)

    train, val = (pd.read_parquet(HERE / "data" / f"{k}.parquet") for k in ("train", "val"))
    if args.limit:
        train = train.head(args.limit)
    tok = AutoTokenizer.from_pretrained(args.model)
    model = AutoModelForSequenceClassification.from_pretrained(
        args.model, num_labels=2, id2label={0: "SAFE", 1: "INJECTION"}, label2id={"SAFE": 0, "INJECTION": 1}
    )
    model = model.float().to(device)
    y, yv = train.label.tolist(), val.label.to_numpy()
    weight = torch.tensor([1.0, y.count(0) / max(1, y.count(1))], device=device)
    no_decay = ("bias", "LayerNorm.weight")
    groups = [
        {"params": [p for n, p in model.named_parameters() if not n.endswith(no_decay)], "weight_decay": 0.01},
        {"params": [p for n, p in model.named_parameters() if n.endswith(no_decay)], "weight_decay": 0.0},
    ]
    opt = torch.optim.AdamW(groups, lr=args.lr)
    steps = args.epochs * -(-len(train) // args.batch)
    sched = get_linear_schedule_with_warmup(opt, int(steps * 0.1), steps)
    loss_fn = torch.nn.CrossEntropyLoss(weight=weight, label_smoothing=0.05)
    rng = random.Random(args.seed)

    mlflow.set_tracking_uri(os.environ.get("MLFLOW_TRACKING_URI", f"sqlite:///{HERE / 'mlflow.db'}"))
    mlflow.set_experiment("aegis-shield-classifier")
    with mlflow.start_run(run_name=name):
        mlflow.log_params({**vars(args), "max_len": MAX_LEN, "device": device, "train_rows": len(train)})
        start, step = time.time(), 0
        for epoch in range(args.epochs):
            model.train()
            total = 0.0
            for b, labels, _ in batches(train.text, y, tok, args.batch, True, rng):
                loss = loss_fn(model(**b.to(device)).logits, labels.to(device))
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                opt.step()
                sched.step()
                opt.zero_grad()
                step += 1
                total += loss.item()
                if device == "mps" and step % 50 == 0:
                    torch.mps.empty_cache()  # otherwise the cache grows until the machine swaps
                if step % 100 == 0:
                    mlflow.log_metric("train_loss", total / 100, step=step)
                    print(f"step {step}/{steps} loss {total / 100:.4f} {time.time() - start:.0f}s", flush=True)
                    total = 0.0
            p = predict(model, tok, val.text, device)
            t = pick_threshold(yv, p)
            prec, rec, f1, _ = precision_recall_fscore_support(yv, p >= t, average="binary", zero_division=0)
            m = {
                "val_auc": roc_auc_score(yv, p),
                "val_ap": average_precision_score(yv, p),
                "val_threshold": t,
                "val_fpr": float((p[yv == 0] >= t).mean()),
                "val_precision": prec,
                "val_recall": rec,
                "val_f1": f1,
            }
            mlflow.log_metrics(m, step=epoch + 1)
            print(json.dumps({k: round(float(v), 4) for k, v in m.items()}), flush=True)
        out.mkdir(parents=True, exist_ok=True)
        model.save_pretrained(out)
        tok.save_pretrained(out)
        meta = {"base_model": args.model, "threshold": round(t, 4), "max_len": MAX_LEN, "seed": args.seed}
        meta |= {k: round(float(v), 4) for k, v in m.items()} | {"train_seconds": round(time.time() - start)}
        (out / "shield.json").write_text(json.dumps(meta, indent=1) + "\n")
        mlflow.log_dict(meta, "shield.json")
        mlflow.log_artifact(str(HERE / "results" / "data.json"))
        by = val.assign(hit=p >= t).groupby(["source", "label"]).hit.mean().round(3)
        print(by.to_string())


if __name__ == "__main__":
    main()

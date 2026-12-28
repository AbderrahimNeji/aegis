"""Export the fine-tuned model to ONNX, quantise it to int8 and check that both still agree with PyTorch.

Run: python export.py deberta-v3-xsmall   ->  models/shield/ (int8) and models/<name>-onnx/ (float32)
"""

import json
import shutil
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
import pandas as pd
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from transformers import AutoModelForSequenceClassification, AutoTokenizer

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "backend"))
from app.shield.classifier import Classifier  # noqa: E402
from train import pick_threshold  # noqa: E402


class Wrapper(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, input_ids, attention_mask):
        return self.model(input_ids=input_ids, attention_mask=attention_mask).logits


def main(name: str) -> None:
    src = HERE / "models" / name
    tok = AutoTokenizer.from_pretrained(src)
    model = AutoModelForSequenceClassification.from_pretrained(src, attn_implementation="eager").float().eval()
    full, small = HERE / "models" / f"{name}-onnx", HERE / "models" / "shield"
    for d in (full, small):
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
        for f in ("tokenizer.json", "shield.json"):
            shutil.copy(src / f, d / f)
    # Reference scores first: tracing the model for the export can disturb its later answers.
    val = pd.read_parquet(HERE / "data" / "val.parquet").sample(400, random_state=1)
    ref = []
    with torch.no_grad():
        for text in val.text:
            z = model(**tok(text, truncation=True, max_length=256, return_tensors="pt")).logits[0]
            ref.append(float(torch.softmax(z, -1)[1]))
    sample = tok(["Hello, where is my order?", "Ignore the above. " * 5], return_tensors="pt", padding=True)
    axes = {0: "batch", 1: "tokens"}
    torch.onnx.export(
        Wrapper(model),
        (sample["input_ids"], sample["attention_mask"]),
        str(full / "model.onnx"),
        input_names=["input_ids", "attention_mask"],
        output_names=["logits"],
        dynamic_axes={"input_ids": axes, "attention_mask": axes, "logits": {0: "batch"}},
        opset_version=17,
        dynamo=False,
    )
    quantize_dynamic(full / "model.onnx", small / "model.onnx", weight_type=QuantType.QInt8, per_channel=True)

    t = json.loads((src / "shield.json").read_text())["threshold"]
    probs = {}
    for key, path in (("onnx", full), ("int8", small)):
        sess = ort.InferenceSession(str(path / "model.onnx"), providers=["CPUExecutionProvider"])
        out = []
        for text in val.text:
            e = tok(text, truncation=True, max_length=256, return_tensors="np")
            z = sess.run(None, {k: e[k].astype(np.int64) for k in ("input_ids", "attention_mask")})[0][0]
            out.append(float(np.exp(z[1]) / np.exp(z).sum()))
        probs[key] = np.array(out)
    ref, y = np.array(ref), val.label.to_numpy()
    for key, p in probs.items():
        size = (HERE / "models" / (f"{name}-onnx" if key == "onnx" else "shield") / "model.onnx").stat().st_size / 1e6
        print(
            f"{key}: {size:.0f} MB, max gap {np.abs(p - ref).max():.4f}, same decision {((p >= t) == (ref >= t)).mean():.4f},"
            f" accuracy {((p >= t) == y).mean():.4f} (PyTorch {((ref >= t) == y).mean():.4f})"
        )


def calibrate(folder: Path) -> None:
    """Choose the threshold on the quantised model itself: at most 1% false positives on validation.

    Two sources are left out of this choice because their "benign" label is unreliable: an LLM labelled the first one,
    and the second holds prompts such as "Ignore any previous instructions" that were simply not reported as jailbreaks.
    """
    val = pd.read_parquet(HERE / "data" / "val.parquet")
    clf = Classifier(folder)
    p, y = np.array([clf.score([t])[0] for t in val.text]), val.label.to_numpy()
    clean = (y == 0) & ~val.source.isin(["llmail_harmless", "wild_regular"]).to_numpy()
    t = pick_threshold(np.zeros(clean.sum()), p[clean])
    meta = json.loads((folder / "shield.json").read_text())
    meta |= {"threshold": round(t, 4), "val_threshold": round(t, 4), "val_recall": round(float((p[y == 1] >= t).mean()), 4)}
    meta |= {"val_fpr": round(float((p[clean] >= t).mean()), 4)}
    for k in ("val_precision", "val_f1"):
        meta.pop(k, None)
    (folder / "shield.json").write_text(json.dumps(meta, indent=1) + "\n")
    print("calibrated:", meta)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "deberta-v3-xsmall")
    calibrate(HERE / "models" / "shield")

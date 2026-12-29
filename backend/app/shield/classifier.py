"""Prompt-injection classifier: a fine-tuned DeBERTa-v3 exported to ONNX (see ml/), run on CPU without PyTorch."""

from __future__ import annotations

import json
import logging
import threading
from functools import lru_cache
from pathlib import Path

import numpy as np

from app.config import get_settings

log = logging.getLogger("aegis.shield")
STRIDE = 64  # tokens shared by two neighbouring windows
MAX_WINDOWS = 16  # about 3000 tokens: a longer text is checked at its start and at its end


class Classifier:
    def __init__(self, path: Path, threads: int = 2):
        import onnxruntime as ort
        from tokenizers import Tokenizer

        meta = json.loads((path / "shield.json").read_text())
        self.name = f"{meta['base_model'].split('/')[-1]}-aegis"
        self.threshold: float = meta["threshold"]
        self.tokenizer = Tokenizer.from_file(str(path / "tokenizer.json"))
        self.tokenizer.no_padding()
        self.tokenizer.enable_truncation(meta["max_len"], stride=STRIDE)
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads
        self.session = ort.InferenceSession(str(path / "model.onnx"), opts, providers=["CPUExecutionProvider"])

    def score(self, texts: list[str]) -> list[float]:
        """Highest injection probability among the windows of each text."""
        windows, owner = [], []
        for i, text in enumerate(texts):
            enc = self.tokenizer.encode(text)
            parts = [enc, *enc.overflowing]
            if len(parts) > MAX_WINDOWS:
                parts = parts[: MAX_WINDOWS // 2] + parts[-MAX_WINDOWS // 2 :]
            windows += [p.ids for p in parts]
            owner += [i] * len(parts)
        out = [0.0] * len(texts)
        # Similar lengths together, one small batch at a time: padding is what costs on CPU.
        order = sorted(range(len(windows)), key=lambda k: len(windows[k]))
        for start in range(0, len(order), 4):
            group = order[start : start + 4]
            width = max(len(windows[k]) for k in group)
            ids = np.zeros((len(group), width), dtype=np.int64)
            mask = np.zeros_like(ids)
            for row, k in enumerate(group):
                ids[row, : len(windows[k])] = windows[k]
                mask[row, : len(windows[k])] = 1
            logits = self.session.run(["logits"], {"input_ids": ids, "attention_mask": mask})[0]
            exp = np.exp(logits - logits.max(-1, keepdims=True))
            for k, p in zip(group, exp[:, 1] / exp.sum(-1), strict=True):
                out[owner[k]] = max(out[owner[k]], float(p))
        return out


_lock = threading.Lock()


@lru_cache
def _load(path: str) -> Classifier | None:
    folder = Path(path)
    if not (folder / "model.onnx").exists():
        log.warning("no classifier in %s: Shield runs with its rules only", folder)
        return None
    return Classifier(folder)


def get_classifier() -> Classifier | None:
    with _lock:
        return _load(get_settings().shield_model_dir)

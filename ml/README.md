# Shield classifier

A small prompt-injection detector (`microsoft/deberta-v3-xsmall`, fine-tuned) that Aegis Shield runs on the CPU in front
of an LLM application. The weights are published as a
[release](https://github.com/AbderrahimNeji/aegis/releases/tag/shield-v1): `python3 scripts/get_model.py` downloads and
checks them. You can also train them with the commands below. Without them, Shield uses its rules only.

## Reproduce

```bash
cd ml && uv venv -p 3.12 .venv && uv pip install -p .venv/bin/python -r requirements.txt
.venv/bin/python data.py          # download the datasets at pinned revisions, clean, split
.venv/bin/python train.py         # about 23 minutes on an Apple M5; parameters and metrics go to MLflow
.venv/bin/python export.py        # ONNX, int8 quantisation, threshold  ->  models/shield/
.venv/bin/python benchmark.py     # results/benchmark.json and .md
.venv/bin/mlflow ui --backend-store-uri sqlite:///mlflow.db
```

Restart Shield afterwards (`docker compose restart api worker shield`): it reads `ml/models/shield/`.

## Data

30,820 training texts (12,000 attacks), 3,395 for validation, 3,675 for the tests. `results/data.json` lists every source
with its revision, licence and counts. The sources are public datasets (Gandalf, Mosscap, SPML, in-the-wild jailbreaks,
LLMail-Inject, multilingual injections, Dolly, OASST2...) plus generated rows: attacks hidden in ordinary documents, and
harmless sentences that contain the vocabulary of attacks.

Training rows that nearly copy a test row are removed. `safe-guard` states no licence, so it is used for evaluation only
and is not redistributed.

## Choices

- **Threshold**: chosen on validation, on the quantised model, for at most 1% false positives. Two sources are left out of
  that choice because their "benign" labels are unreliable (a prompt that starts with "Ignore any previous instructions"
  is labelled benign in one of them). They stay in the training data.
- **Long texts** are read in overlapping windows of 256 tokens; the highest score counts. This is why the slowest requests
  take much longer than the median.
- **int8**: 87 MB instead of 284 MB, with the same decision as PyTorch on the 400 validation texts compared.

## Results

See [`results/benchmark.md`](results/benchmark.md). How to read it:

- `deepset`, `safe_guard` and `notinject` come from sources that Shield never saw. **They are the fair test.**
  `jackhhao`, `gandalf` and `llmail_phase2` are held-out rows of sources that Shield was trained on, which favours Shield.
  `llmail_benign` comes from the same challenge as part of the training data.
- The other detectors have the same kind of advantage elsewhere: the deepset model was trained on the `deepset` data, and
  ProtectAI lists `jackhhao` among its training data.
- The test sets were read twice. The first model (row "Shield v1") missed many attacks from unseen sources, so training
  sources were added and the threshold rule was changed, using validation data only. That decision was still prompted by
  test results, so the second row is slightly less independent than the first.
- Shield is timed as deployed (ONNX int8), the others with PyTorch in float32. Part of the speed difference comes from that.
- Not compared: Llama Prompt Guard 2 and Qualifire Sentinel (gated downloads), PIGuard (needs remote code).

## Limits

- Weak on injections phrased as ordinary requests: it finds 18% of the `deepset` attacks.
- 11.8% false positives on NotInject, a set built to trap such detectors. On 60 ordinary customer questions, 5 are blocked
  (`backend/eval/results/shield_replay.md`). Start with the **Monitor** mode and adjust the threshold before blocking.
- Mostly English data.

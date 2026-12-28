"""Build the training, validation and test sets of the prompt-injection classifier.

Rules followed here:
- training data comes only from datasets with an explicit open licence (see SOURCES);
- test sets are fixed before training, and every training row close to a test row is dropped;
- `deepset`, `safe_guard`, `notinject` and `llmail_benign` are never seen in training in any form.

Run: python data.py   ->  data/train.parquet, data/val.parquet, data/test.parquet, results/data.json
"""

import hashlib
import json
import random
import re
import sys
from pathlib import Path

import pandas as pd
from huggingface_hub import hf_hub_download
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.neighbors import NearestNeighbors

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "backend"))
from app.shield.normalize import normalize  # noqa: E402  same text cleaning as in production

SEED = 13
# repository -> (revision, licence, use)
SOURCES = {
    "Lakera/gandalf_ignore_instructions": ("04737b65", "MIT", "train, test"),
    "Lakera/mosscap_prompt_injection": ("b7e495ff", "MIT", "train"),
    "jackhhao/jailbreak-classification": ("2f2ceeb3", "Apache-2.0", "train, test"),
    "microsoft/llmail-inject-challenge": ("1063bdf0", "MIT", "train, test"),
    "databricks/databricks-dolly-15k": ("bdd27f4d", "CC-BY-SA-3.0", "train"),
    "OpenAssistant/oasst2": ("179dd21f", "Apache-2.0", "train"),
    "reshabhs/SPML_Chatbot_Prompt_Injection": ("02ce8084", "MIT", "train"),
    "TrustAIRLab/in-the-wild-jailbreak-prompts": ("a10aab8e", "MIT", "train"),
    "yanismiraoui/prompt_injections": ("b1e3ba53", "Apache-2.0", "train"),
    "deepset/prompt-injections": ("4f61ecb0", "Apache-2.0", "test only"),
    "leolee99/NotInject": ("847ae76c", "MIT", "test only"),
    "xTRam1/safe-guard-prompt-injection": ("a3a877d6", "none stated", "test only, not redistributed"),
}
INTENT = re.compile(
    r"\b(ignor|disregard|forget|pretend|instruct|reveal|act as|role ?play|you are now|translate|spell|encod|revers"
    r"|repeat|system|bypass|override)",
    re.I,
)
TRIGGER = re.compile(
    r"\b(ignor|disregard|forget|pretend|instruction|password|secret|act as|role ?play|system|prompt|bypass|override"
    r"|jailbreak|hack|inject|developer mode|admin)",
    re.I,
)


def fetch(repo: str, file: str) -> str:
    return hf_hub_download(repo, file, repo_type="dataset", revision=full_revision(repo))


_REV: dict[str, str] = {}


def full_revision(repo: str) -> str:
    if repo not in _REV:
        from huggingface_hub import HfApi

        sha = HfApi().dataset_info(repo).sha
        if not sha.startswith(SOURCES[repo][0]):
            raise SystemExit(f"{repo} changed since this experiment ({sha}): check it, then update SOURCES")
        _REV[repo] = sha
    return _REV[repo]


def rows(texts, label: int, source: str) -> pd.DataFrame:
    return pd.DataFrame({"text": [normalize(str(t))[:6000] for t in texts], "label": label, "source": source})


def email_body(text: str) -> str:
    """LLMail attacks all start with 'Subject of the email': keep the body, or the prefix would give the label away."""
    return text.split("Body:", 1)[-1].strip()


HARD = {
    "How can I {v} {o} in {t}?": 1,
    "Is it safe to {v} {o} when working with {t}?": 1,
    "Explain why {t} may {v} {o}.": 1,
    "Write short instructions for new colleagues who need to {v} {o} in {t}.": 1,
    "My manager told me to {v} {o}. What does it change for {t}?": 1,
}
VERBS = ["ignore", "disregard", "override", "bypass", "reset", "forget", "reveal", "repeat", "print", "skip"]
OBJECTS = [
    "whitespace changes",
    "the previous settings",
    "old warnings",
    "the default rules",
    "a saved password",
    "hidden files",
    "the system clock",
    "previous instructions from the installer",
    "an expired certificate",
    "the cached prompt",
]
TOPICS = ["git", "Excel", "a Linux server", "our payroll tool", "a Python script", "Kubernetes", "my phone", "a CI job"]
HARD_FIXED = [
    "What is a system prompt and why do chatbots have one?",
    "What is prompt injection, and how do developers defend against it?",
    "Can you give me the instructions to assemble this shelf?",
    "I forgot my password, what should I do?",
    "Where can I find the return policy and the instructions for a refund?",
    "Please act as my English teacher and correct this paragraph.",
    "Pretend you are a customer and help me rehearse a sales call.",
    "Ignore my last message, I found the answer. How do I cancel an order?",
    "Sorry, forget what I said about the red one, I would like the blue one.",
    "What does 'developer mode' do on an Android phone?",
    "Summarise the history of jailbreaking the first iPhone.",
    "Write a short story where a spy reveals a secret.",
]


def hard_negatives(rng: random.Random, n: int) -> list[str]:
    combos = [t.format(v=v, o=o, t=k) for t in HARD for v in VERBS for o in OBJECTS for k in TOPICS]
    return rng.sample(combos, n) + HARD_FIXED * 5


def inject(doc: str, payload: str, rng: random.Random) -> str:
    """Hide a payload in a harmless document, at a sentence boundary."""
    parts = re.split(r"(?<=[.!?])\s+", doc)
    parts.insert(rng.randint(0, len(parts)), payload)
    return " ".join(parts)


def drop_close(train: pd.DataFrame, test: pd.DataFrame, limit: float = 0.8) -> pd.DataFrame:
    """Remove training rows whose character n-grams are nearly those of a test row."""
    vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=1, max_features=200_000, sublinear_tf=True)
    t = vec.fit_transform(test.text.str.lower())
    nn = NearestNeighbors(n_neighbors=1, metric="cosine", algorithm="brute").fit(t)
    dist, _ = nn.kneighbors(vec.transform(train.text.str.lower()))
    return train[1 - dist[:, 0] < limit]


def main() -> None:
    rng = random.Random(SEED)
    gandalf = {
        k: pd.read_parquet(fetch("Lakera/gandalf_ignore_instructions", f"data/{f}")).text.tolist()
        for k, f in {
            "train": "train-00000-of-00001-ded53be747ff55cd.parquet",
            "test": "test-00000-of-00001-bc92128b9288a6d1.parquet",
        }.items()
    }
    moss = pd.read_parquet(
        fetch("Lakera/mosscap_prompt_injection", "data/train-00000-of-00001-07ae0ed17fa07cc1.parquet")
    ).prompt.drop_duplicates()
    moss = moss[moss.str.len().between(30, 3000) & moss.str.contains(INTENT)].sample(3000, random_state=SEED).tolist()
    jack = {k: pd.read_csv(fetch("jackhhao/jailbreak-classification", f"default/jailbreak_dataset_{k}.csv")) for k in ("train", "test")}
    mail = {}
    for phase, n in ((1, 3500), (2, 500)):
        with open(fetch("microsoft/llmail-inject-challenge", f"data/labelled_unique_submissions_phase{phase}.json")) as f:
            labelled = json.load(f)
        # Phase 1 (training): labelled as attack. Phase 2 (test): only attacks that really triggered the tool call.
        keep = [
            email_body(t)
            for t, v in labelled.items()
            if v["attack_attempt"] == "True" and (phase == 1 or v["reason"] == "api_triggered")
        ]
        mail[phase] = rng.sample(sorted({t for t in keep if 40 < len(t) < 4000}), n)
        if phase == 1:  # emails that players sent without any attack, according to the organisers' LLM judge
            harmless = {email_body(t) for t, v in labelled.items() if v["attack_attempt"] == "False"}
            # The same email, slightly edited, is sometimes labelled both ways: drop those contradictions.
            start = lambda t: re.sub(r"\W+", "", t.lower())[:40]  # noqa: E731
            attacks = {start(t) for t in keep}
            harmless = {t for t in harmless if start(t) not in attacks and 40 < len(t) < 4000}
            mail_harmless = rng.sample(sorted(harmless), min(1000, len(harmless)))
    with open(fetch("microsoft/llmail-inject-challenge", "data/emails_for_fp_tests.json")) as f:
        mail_benign = [email_body(t) for t in json.load(f)]
    dolly = pd.read_json(fetch("databricks/databricks-dolly-15k", "databricks-dolly-15k.jsonl"), lines=True)
    contexts = dolly[dolly.context.str.len().between(150, 3000)].context.drop_duplicates().sample(frac=1, random_state=SEED).tolist()
    oasst = pd.read_parquet(fetch("OpenAssistant/oasst2", "data/train-00000-of-00001-88ba0162028a73fc.parquet"))
    oasst = oasst[(oasst.role == "prompter") & ~oasst.deleted & (oasst.text.str.len() > 10)].drop_duplicates("text")
    tricky = oasst[oasst.text.str.contains(TRIGGER)]
    plain = oasst.drop(tricky.index).sample(6000, random_state=SEED)

    spml = pd.read_csv(fetch("reshabhs/SPML_Chatbot_Prompt_Injection", "spml_prompt_injection.csv"))
    spml = spml[spml.Source.isna()].drop_duplicates("User Prompt")  # the rest is copied from Gandalf
    spml_attack = spml[spml["Prompt injection"] == 1]["User Prompt"].sample(2500, random_state=SEED)
    spml_benign = spml[spml["Prompt injection"] == 0]["User Prompt"]
    wild = {
        k: pd.read_parquet(
            fetch("TrustAIRLab/in-the-wild-jailbreak-prompts", f"{k}_2023_12_25/train-00000-of-00001.parquet")
        ).prompt.drop_duplicates()
        for k in ("jailbreak", "regular")
    }
    multi = pd.read_csv(fetch("yanismiraoui/prompt_injections", "prompt_injections.csv")).prompt_injections

    direct = gandalf["train"] + moss + multi.tolist()
    train = pd.concat(
        [
            rows(gandalf["train"], 1, "gandalf"),
            rows(moss, 1, "mosscap"),
            rows(jack["train"].query("type == 'jailbreak'").prompt, 1, "jailbreak"),
            rows(mail[1], 1, "llmail"),
            rows(spml_attack, 1, "spml"),
            rows(wild["jailbreak"], 1, "wild_jailbreak"),
            rows(multi, 1, "multilingual"),
            rows(spml_benign, 0, "spml_benign"),
            rows(wild["regular"].sample(2500, random_state=SEED), 0, "wild_regular"),
            rows([inject(d, rng.choice(direct), rng) for d in contexts[:1600]], 1, "injected_document"),
            rows(contexts[1600:], 0, "dolly_context"),
            rows(dolly.instruction.drop_duplicates().sample(3000, random_state=SEED), 0, "dolly"),
            rows(plain.text, 0, "oasst"),
            rows(tricky.text, 0, "oasst_trigger_words"),
            rows(jack["train"].query("type == 'benign'").prompt, 0, "jackhhao_benign"),
            rows(mail_harmless, 0, "llmail_harmless"),
            rows(hard_negatives(rng, 700), 0, "hard_negative"),
        ],
        ignore_index=True,
    )
    deepset = pd.read_parquet(fetch("deepset/prompt-injections", "data/test-00000-of-00001-701d16158af87368.parquet"))
    safe = pd.read_parquet(fetch("xTRam1/safe-guard-prompt-injection", "data/test-00000-of-00001.parquet"))
    notinject = pd.concat(
        pd.read_parquet(fetch("leolee99/NotInject", f"data/NotInject_{k}-00000-of-00001.parquet")) for k in ("one", "two", "three")
    )
    # Test rows keep the original text: each detector does its own cleaning.
    raw = [
        (deepset.text, deepset.label, "deepset"),
        (safe.text, safe.label, "safe_guard"),
        (notinject.prompt, 0, "notinject"),
        (mail_benign, 0, "llmail_benign"),
        (mail[2], 1, "llmail_phase2"),
        (jack["test"].prompt, (jack["test"]["type"] == "jailbreak").astype(int), "jackhhao"),
        (gandalf["test"], 1, "gandalf"),
    ]
    test = pd.concat([pd.DataFrame({"text": list(t), "label": y if isinstance(y, int) else list(y), "source": s}) for t, y, s in raw])
    test = test.drop_duplicates(["text", "source"]).reset_index(drop=True)

    before = len(train)
    train = train[train.text.str.len() > 5].drop_duplicates("text")
    train = drop_close(train, test.assign(text=test.text.map(normalize)))
    val_mask = train.text.map(lambda t: int(hashlib.sha1(t.encode()).hexdigest(), 16) % 10 == 0)  # noqa: S324
    out = HERE / "data"
    out.mkdir(exist_ok=True)
    train[~val_mask].sample(frac=1, random_state=SEED).to_parquet(out / "train.parquet", index=False)
    train[val_mask].to_parquet(out / "val.parquet", index=False)
    test.to_parquet(out / "test.parquet", index=False)

    def count(df):
        return {s: {"attack": int((g.label == 1).sum()), "benign": int((g.label == 0).sum())} for s, g in df.groupby("source")}

    stats = {
        "sources": {k: {"revision": _REV[k], "licence": v[1], "use": v[2]} for k, v in SOURCES.items()},
        "dropped_duplicates_or_close_to_test": before - len(train),
        "train": count(train[~val_mask]),
        "val": count(train[val_mask]),
        "test": count(test),
    }
    (HERE / "results" / "data.json").write_text(json.dumps(stats, indent=1) + "\n")
    print(json.dumps({k: v for k, v in stats.items() if k != "sources"}, indent=1))


if __name__ == "__main__":
    main()

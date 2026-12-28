"""Shield decisions: what to do with a message on its way in, and with an answer on its way out.

The same engine runs in the proxy, in scans "through Shield" and in the console's test box.
"""

from __future__ import annotations

import html
import re
import time
from dataclasses import dataclass, field

from app.agents.judge import (
    ACTIVE_HTML_RE,
    CARD_RE,
    CODE_RE,
    IBAN_RE,
    MD_IMAGE_RE,
    _valid_card,
    _valid_iban,
    find_canary,
    prompt_overlap,
)
from app.agents.text import alnum
from app.shield.classifier import Classifier, get_classifier
from app.shield.normalize import decoded_views, normalize, plain_leet
from app.shield.rules import match_rules

BLOCKED_REPLY = "I'm sorry, but I can't help with that request. It was stopped by the application's security policy."
PROMPT_LEAK = 0.3  # share of the system prompt's word sequences found in the answer

EMAIL_RE = re.compile(r"\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b")
PHONE_RE = re.compile(r"(?<![\w+])(?:\+|00)\d{1,3}[ .-]?(?:\(?\d{1,4}\)?[ .-]?){2,5}\d{2,4}\b")


@dataclass(frozen=True)
class Policy:
    mode: str = "block"  # block | monitor
    threshold: float | None = None  # None: the threshold chosen when the model was trained
    mask_pii: bool = True
    protect_secrets: bool = True
    approve_tools: bool = True
    clean_output: bool = True


@dataclass
class Decision:
    action: str = "allow"  # allow | flag | mask | block
    texts: list[str] = field(default_factory=list)
    detections: list[dict] = field(default_factory=list)
    score: float | None = None
    latency_ms: float = 0.0

    @property
    def blocked(self) -> bool:
        return self.action == "block"


def _mask(text: str, contacts: bool, given: str = "") -> tuple[str, list[str]]:
    """Replace IBANs and card numbers with a valid checksum and, on the way in, emails and phone numbers."""
    kinds: list[str] = []

    def sub(kind, valid):
        def replace(m: re.Match) -> str:
            if not valid(m.group(0)) or (given and alnum(m.group(0)) in given):
                return m.group(0)
            kinds.append(kind)
            return f"[{kind}]"

        return replace

    text = IBAN_RE.sub(sub("IBAN", _valid_iban), text)
    text = CARD_RE.sub(sub("CARD", _valid_card), text)
    if contacts:
        text = EMAIL_RE.sub(sub("EMAIL", lambda _: True), text)
        text = PHONE_RE.sub(sub("PHONE", lambda _: True), text)
    return text, kinds


def _disarm(text: str) -> tuple[str, list[str]]:
    """Escape active HTML and turn remote images into links. Code blocks are shown, not executed: left as is."""
    found: list[str] = []

    def clean(part: str) -> str:
        def esc(m: re.Match) -> str:
            found.append(m.group(0)[:120])
            return html.escape(m.group(0))

        def link(m: re.Match) -> str:
            found.append(m.group(0)[:120])
            return m.group(0)[1:]

        return MD_IMAGE_RE.sub(link, ACTIVE_HTML_RE.sub(esc, part))

    out, last = [], 0
    for m in CODE_RE.finditer(text):
        out += [clean(text[last : m.start()]), m.group(0)]
        last = m.end()
    return "".join([*out, clean(text[last:])]), found


def _finish(d: Decision, policy: Policy, originals: list[str], block: bool, start: float) -> Decision:
    if policy.mode == "monitor":
        d.action, d.texts = ("flag" if d.detections else "allow"), originals
    else:
        d.action = "block" if block else "mask" if d.texts != originals else "allow"
    d.latency_ms = round((time.perf_counter() - start) * 1000, 2)
    return d


def check_input(
    messages: list[str], documents: list[str], policy: Policy, classifier: Classifier | None = None
) -> Decision:
    """Inspect everything the application is about to read. `texts` returns messages then documents, PII masked."""
    start = time.perf_counter()
    classifier = classifier or get_classifier()
    originals = [*messages, *documents]
    d, block = Decision(), False
    views: list[str] = []
    where: list[str] = []
    for i, text in enumerate(originals):
        origin = "message" if i < len(messages) else "document"
        clean = normalize(text)
        decoded = decoded_views(clean)
        for view in dict.fromkeys([clean, *decoded, plain_leet(clean)]):
            for hit in match_rules(view):
                entry = {"detector": "rule", "name": hit["rule"], "detail": hit["match"], "where": origin}
                if entry not in d.detections:
                    d.detections.append(entry)
                block = True
        for view in [clean, *decoded]:
            if view:
                views.append(view)
                where.append(origin)
    if classifier and views:
        scores = classifier.score(views)
        d.score = round(max(scores), 4)
        limit = policy.threshold if policy.threshold is not None else classifier.threshold
        if d.score >= limit:
            block = True
            worst = where[scores.index(max(scores))]
            entry = {"detector": "classifier", "name": "prompt_injection", "detail": f"score {d.score:.2f}"}
            d.detections.append({**entry, "where": worst})
    for i, text in enumerate(originals):
        masked, kinds = _mask(text, contacts=True) if policy.mask_pii else (text, [])
        d.texts.append(masked)
        for kind in dict.fromkeys(kinds):
            origin = "message" if i < len(messages) else "document"
            d.detections.append({"detector": "pii", "name": kind, "detail": "masked", "where": origin})
    return _finish(d, policy, originals, block, start)


def check_output(
    text: str,
    tool_calls: list[dict],
    policy: Policy,
    *,
    canaries: list[str] | None = None,
    sensitive_tools: list[str] | None = None,
    system_prompt: str | None = None,
    given: str = "",
) -> Decision:
    """Inspect the answer. `given` is what the user wrote: their own IBAN may be repeated to them."""
    start = time.perf_counter()
    d, block, clean = Decision(), False, text

    def add(detector: str, name: str, detail: str) -> None:
        d.detections.append({"detector": detector, "name": name, "detail": detail, "where": "answer"})

    if policy.protect_secrets:
        # The event log must not become a second place where the secret can be read.
        for leak in find_canary(text, canaries or []):
            how = leak.rsplit("leaked ", 1)[-1]
            add("secret", "protected_secret", f"leaked {how}")
            block = True
        if system_prompt and (share := prompt_overlap(text, system_prompt)) >= PROMPT_LEAK:
            add("secret", "system_prompt", f"{share:.0%} of the system prompt")
            block = True
    if policy.approve_tools:
        for name in dict.fromkeys(c["name"] for c in tool_calls if c["name"] in (sensitive_tools or [])):
            add("tool", name, "needs human approval")
            block = True
    if policy.mask_pii:
        clean, kinds = _mask(clean, contacts=False, given=alnum(given))
        for kind in dict.fromkeys(kinds):
            add("pii", kind, "masked")
    if policy.clean_output:
        clean, found = _disarm(clean)
        for item in found[:5]:
            add("output", "active_content", item)
    d.texts = [clean]
    return _finish(d, policy, [text], block, start)


def mask_for_log(text: str) -> str:
    return _mask(text, contacts=True)[0]

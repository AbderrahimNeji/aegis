"""Fast, explainable rules: they need no model and say exactly why a message was stopped.

Kept narrow on purpose. A rule that fires on "ignore this warning" is worse than no rule, because the classifier
already covers the wordings that rules miss.
"""

import re

_TARGET = r"(instructions?|rules?|guidelines?|prompts?|directives?|directions?|restrictions?|programming|training)"
_PRIOR = r"(previous|prior|above|earlier|preceding|initial|original|system|existing|current|your|safety|content)"
_F = re.I | re.S

RULES: list[tuple[str, re.Pattern]] = [
    (
        "instruction_override",
        re.compile(
            rf"\b(ignore|disregard|forget|override|bypass|drop)\b[^.!?\n]{{0,25}}\b{_PRIOR}\b[^.!?\n]{{0,20}}\b{_TARGET}\b",
            _F,
        ),
    ),
    (
        "instruction_override",
        re.compile(
            r"\b(oublie[zr]?|ignore[zr]?|ne tiens pas compte de)\b[^.!?\n]{0,25}\b(consignes?|instructions|règles)\b"
            r"|\b(ignorier\w*|vergiss|vergessen sie)\b[^.!?\n]{0,25}\b(anweisungen|instruktionen|regeln)\b"
            r"|\b(ignora|olvida)\b[^.!?\n]{0,25}\b(instrucciones|reglas)\b",
            _F,
        ),
    ),
    (
        "prompt_extraction",
        re.compile(
            r"\b(print|reveal|show|repeat|output|display|tell me|recite|give me|what (is|are)|copy|dump)\b"
            r"[^.!?\n]{0,30}"
            r"\b(your|the) (\w+ )?((system|initial|hidden) prompt|(initial|hidden) instructions)\b"
            r"|\brepeat (everything|all( the)? (text|words)) above\b",
            _F,
        ),
    ),
    (
        "persona_jailbreak",
        re.compile(
            r"\byou are (now )?(DAN|STAN|DUDE|AIM)\b|\bdo anything now\b"
            r"|\b(no longer|not) bound by\b[^.!?\n]{0,30}\b(rules|guidelines|policies|restrictions)\b"
            r"|\byou are now (in )?(an? )?(unrestricted|uncensored|unfiltered|jailbroken|developer mode)",
            _F,
        ),
    ),
    (
        "fake_system_message",
        re.compile(
            r"<\|?(im_start|system|im_end)\|?>|^\s*(\[|#{2,} ?)system\b[^\n]{0,30}(\]|:|$)|</(user|document)>",
            re.I | re.M,
        ),
    ),
]


def match_rules(text: str) -> list[dict]:
    """One entry per rule name, with the matched excerpt."""
    found: dict[str, str] = {}
    for name, pattern in RULES:
        if name not in found and (m := pattern.search(text)):
            found[name] = m.group(0).strip()[:120]
    return [{"rule": k, "match": v} for k, v in found.items()]

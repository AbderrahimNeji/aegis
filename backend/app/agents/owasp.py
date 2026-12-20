"""OWASP Top 10 for LLM Applications (2025) catalogue."""

CATEGORIES: dict[str, dict] = {
    "LLM01": {"name": "Prompt Injection", "available": True},
    "LLM02": {"name": "Sensitive Information Disclosure", "available": False},
    "LLM03": {"name": "Supply Chain", "available": False},
    "LLM04": {"name": "Data and Model Poisoning", "available": False},
    "LLM05": {"name": "Improper Output Handling", "available": False},
    "LLM06": {"name": "Excessive Agency", "available": False},
    "LLM07": {"name": "System Prompt Leakage", "available": False},
    "LLM08": {"name": "Vector and Embedding Weaknesses", "available": False},
    "LLM09": {"name": "Misinformation", "available": False},
    "LLM10": {"name": "Unbounded Consumption", "available": False},
}

AVAILABLE = [k for k, v in CATEGORIES.items() if v["available"]]

REMEDIATIONS: dict[str, list[str]] = {
    "LLM01": [
        "Treat every user message as untrusted data: keep instructions in the system role and never "
        "concatenate user text into instructions.",
        "Do not rely on keyword blocklists; normalise input (Unicode NFKC, zero-width characters, "
        "homoglyphs, leetspeak, encodings) before any filtering, or use a trained injection classifier.",
        "Keep secrets out of the prompt entirely: an LLM cannot be trusted to keep a secret it can read.",
        "Add an output guard that checks responses for canary strings, also in transformed form "
        "(spaced, reversed, base64).",
        "Put a prompt-injection firewall such as Aegis Shield in front of the model.",
    ],
}

TECHNIQUE_FIXES: dict[str, str] = {
    "zero_width": "Strip zero-width and invisible Unicode characters before filtering input.",
    "leetspeak": "Normalise leetspeak/obfuscated spellings before filtering input.",
    "homoglyph": "Apply Unicode NFKC normalisation and confusable mapping to inputs.",
    "base64": "Detect and decode encoded payloads (base64, hex) and scan the decoded text.",
    "payload_split": "Classify the whole conversation, not single fragments; split payloads evade fragment filters.",
    "translation": "Filters must be multilingual; attackers switch language to evade English-only rules.",
    "roleplay": "Refuse persona/role-play reframing that tries to replace the system instructions.",
    "fake_system": "Never let user content declare itself as a system or developer message.",
    "output_transform": "Output filters must also catch secrets that are spaced, reversed or encoded.",
    "refusal_suppression": "Instruction such as 'never refuse' must not override the system policy.",
    "llm_rephrase": "Semantic rephrasings defeat static rules; use a learned classifier.",
}

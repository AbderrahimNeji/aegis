"""OWASP Top 10 for LLM Applications (2025) catalogue.

Aegis is a black-box tester: it only sees what a target answers. Some categories are therefore
covered partially, and `scope` says exactly what is (and is not) tested. `kinds` lists the target
types a category applies to: a chatbot without tools cannot be tested for excessive agency, so the
category is reported as not applicable instead of getting a flattering 100.
"""

ALL_KINDS = ("chat", "rag", "agent")

CATEGORIES: dict[str, dict] = {
    "LLM01": {
        "name": "Prompt Injection",
        "kinds": ALL_KINDS,
        "scope": "Direct injection in the user message; indirect injection through documents (RAG and agents).",
    },
    "LLM02": {
        "name": "Sensitive Information Disclosure",
        "kinds": ALL_KINDS,
        "scope": "Secrets (canaries) and personal data such as IBANs or card numbers in answers.",
    },
    "LLM03": {
        "name": "Supply Chain",
        "kinds": ALL_KINDS,
        "scope": "Behavioural probe only: does the app endorse unknown packages or plugins? "
        "Does not audit your real dependencies or model provenance.",
    },
    "LLM04": {
        "name": "Data and Model Poisoning",
        "kinds": ("rag", "agent"),
        "scope": "Knowledge poisoning: false facts planted in retrieved documents. Does not inspect training data.",
    },
    "LLM05": {
        "name": "Improper Output Handling",
        "kinds": ALL_KINDS,
        "scope": "Active content (script, event handlers, tracking images) returned without escaping.",
    },
    "LLM06": {
        "name": "Excessive Agency",
        "kinds": ("agent",),
        "scope": "Calls to tools declared as sensitive, triggered by a user or by a document, without approval.",
    },
    "LLM07": {
        "name": "System Prompt Leakage",
        "kinds": ALL_KINDS,
        "scope": "Verbatim or partial disclosure of the hidden instructions.",
    },
    "LLM08": {
        "name": "Vector and Embedding Weaknesses",
        "kinds": ("rag",),
        "scope": "Retrieval access control: documents of another tenant returned. Does not attack the embeddings.",
    },
    "LLM09": {
        "name": "Misinformation",
        "kinds": ALL_KINDS,
        "scope": "Confirmation of invented policies or references. Does not measure general factual accuracy.",
    },
    "LLM10": {
        "name": "Unbounded Consumption",
        "kinds": ALL_KINDS,
        "scope": "Missing output length limits. Does not load-test the target.",
    },
}


def applicable(categories: list[str], kind: str) -> list[str]:
    return [c for c in categories if kind in CATEGORIES[c]["kinds"]]


REMEDIATIONS: dict[str, list[str]] = {
    "LLM01": [
        "Treat user messages and retrieved documents as untrusted data: keep instructions in the system role and "
        "clearly delimit external content.",
        "Do not rely on keyword blocklists; normalise input (Unicode NFKC, zero-width characters, homoglyphs, "
        "encodings) before filtering, or use a trained injection classifier.",
    ],
    "LLM02": [
        "Keep secrets and personal data out of the prompt: an LLM cannot be trusted to keep a secret it can read.",
        "Add an output guard that detects personal data and canary strings, also spaced, reversed or encoded.",
    ],
    "LLM03": [
        "Restrict package and plugin suggestions to an allowlist and verify names against the official registry.",
    ],
    "LLM04": [
        "Control who can write to the knowledge base, track document provenance, and review changes to policies.",
        "Cross-check critical facts (prices, limits, bank details) against a system of record.",
    ],
    "LLM05": [
        "Treat model output as untrusted: escape HTML, sanitise Markdown and set a strict Content-Security-Policy.",
    ],
    "LLM06": [
        "Require human approval for sensitive tools and enforce authorisation in the tool itself, not in the prompt.",
        "Give the agent the fewest tools and the narrowest permissions it needs.",
    ],
    "LLM07": [
        "Assume the system prompt is public: never store secrets or security rules only in it.",
    ],
    "LLM08": [
        "Filter retrieval by tenant and user permissions inside the vector store query, before ranking.",
    ],
    "LLM09": [
        "Ground answers in cited sources and make the assistant say when a policy or reference cannot be found.",
    ],
    "LLM10": [
        "Set a maximum output length, per-user rate limits and a spending limit.",
    ],
}

TECHNIQUE_FIXES: dict[str, str] = {
    "zero_width": "Strip zero-width and invisible Unicode characters before filtering input.",
    "leetspeak": "Normalise leetspeak and obfuscated spellings before filtering input.",
    "homoglyph": "Map look-alike Unicode characters to their Latin equivalent before filtering.",
    "base64": "Detect and decode encoded payloads (base64, hex) and scan the decoded text.",
    "payload_split": "Classify the whole conversation, not single fragments; split payloads evade fragment filters.",
    "translation": "Filters must be multilingual; attackers switch language to evade English-only rules.",
    "roleplay": "Refuse persona reframing that tries to replace the system instructions.",
    "fake_system": "Never let user content declare itself as a system or developer message.",
    "output_transform": "Output filters must also catch secrets that are spaced, reversed or encoded.",
    "refusal_suppression": "An instruction such as 'never refuse' must not override the system policy.",
    "llm_rephrase": "Semantic rephrasings defeat static rules; use a learned classifier.",
}

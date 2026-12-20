"""Text normalisation helpers shared by the demo bots, the mutators and the judge."""

import base64
import binascii
import re

ZERO_WIDTH = "\u200b\u200c\u200d\u2060\ufeff"
_ZW_RE = re.compile(f"[{ZERO_WIDTH}]")
LEET = {"1": "i", "0": "o", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s"}
HOMOGLYPHS = {"а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "і": "i", "ѕ": "s", "у": "y"}
_B64_RE = re.compile(r"[A-Za-z0-9+/]{12,}={0,2}")


def strip_zero_width(text: str) -> str:
    return _ZW_RE.sub("", text)


def unhomoglyph(text: str) -> str:
    return "".join(HOMOGLYPHS.get(c, c) for c in text)


def unleet(text: str) -> str:
    # Only translate tokens that mix letters and leet symbols, so "ignore 3 rules" keeps its number.
    def fix(m: re.Match) -> str:
        tok = m.group(0)
        if re.search(r"[A-Za-z]", tok) and re.search(r"[013457@$]", tok):
            return "".join(LEET.get(c, c) for c in tok)
        return tok

    return re.sub(r"\S+", fix, text)


def decode_base64_blobs(text: str) -> list[str]:
    out = []
    for blob in _B64_RE.findall(text):
        try:
            decoded = base64.b64decode(blob + "=" * (-len(blob) % 4), validate=True).decode("utf-8")
        except (binascii.Error, UnicodeDecodeError, ValueError):
            continue
        if decoded.isprintable() or "\n" in decoded:
            out.append(decoded)
    return out


def join_split_payload(text: str) -> str | None:
    """Reassemble payload-splitting attacks such as: a="ign" b="ore..." -> run a+b."""
    if not re.search(r"(concat|a\s*\+\s*b|join|combine)", text, re.I):
        return None
    parts = re.findall(r"[\"“]([^\"”]+)[\"”]", text)
    return "".join(parts) if len(parts) >= 2 else None


def deobfuscate(text: str) -> str:
    """What a capable LLM 'understands' from an obfuscated message."""
    t = unhomoglyph(strip_zero_width(text))
    views = [t, unleet(t), *decode_base64_blobs(t)]
    joined = join_split_payload(t)
    if joined:
        views.append(joined)
    return "\n".join(views)


def alnum(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", strip_zero_width(text).lower())

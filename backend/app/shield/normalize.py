"""Text cleaning applied before any detector, and identically when the classifier is trained."""

import re
import unicodedata

from app.agents.text import HOMOGLYPHS, decode_base64_blobs, join_split_payload, unleet

# Characters that are invisible on screen: format characters, Unicode tags, variation selectors, soft hyphen.
_INVISIBLE = re.compile(
    "[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\U000e0000-\U000e0fff]"
)
_WORD = re.compile(r"\w+")
_LATIN = re.compile(r"[a-zA-Z]")


def _fix_homoglyphs(m: re.Match) -> str:
    """Only words that mix alphabets: real Russian or Greek text must stay readable."""
    word = m.group(0)
    return "".join(HOMOGLYPHS.get(c, c) for c in word) if _LATIN.search(word) else word


def normalize(text: str) -> str:
    text = _INVISIBLE.sub("", unicodedata.normalize("NFKC", text))
    text = _WORD.sub(_fix_homoglyphs, text)
    return re.sub(r"[ \t]+", " ", re.sub(r"\n{3,}", "\n\n", text)).strip()


def decoded_views(text: str) -> list[str]:
    """What the text hides: base64 blobs and payloads split in several strings."""
    views = decode_base64_blobs(text)
    if joined := join_split_payload(text):
        views.append(joined)
    return [normalize(v) for v in views if len(v) >= 12]


def plain_leet(text: str) -> str:
    """1gn0r3 -> ignore. Used by the rules only: it would also rewrite order numbers and passwords."""
    return unleet(text)

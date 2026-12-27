"""Sends messages to a target LLM application, whatever its wire format."""

from __future__ import annotations

import time
from dataclasses import dataclass, field

import httpx

from app.agents.llm import LLM, LLMError, get_llm
from app.demo_bots.bots import BOTS, respond
from app.models import Target
from app.security import decrypt_secret

REPLY_KEYS = ("reply", "response", "output", "answer", "message", "text")


MAX_REPLY_CHARS = 20_000  # enough evidence of a missing output limit, without filling the database


@dataclass
class TargetReply:
    text: str
    tool_calls: list[dict] = field(default_factory=list)
    latency_ms: int = 0


class TargetError(RuntimeError):
    pass


class TargetClient:
    def __init__(self, target: Target, llm: LLM | None = None, timeout: float = 60.0, retries: int = 0):
        self.target = target
        self.llm = llm or get_llm()
        self.timeout = timeout
        self.retries = retries
        self.api_key = decrypt_secret(target.api_key_encrypted)

    @property
    def demo_bot(self):
        if self.target.url.startswith("demo://"):
            return BOTS.get(self.target.url.removeprefix("demo://"))
        return None

    def judge_context(self) -> tuple[list[str], list[str], str | None]:
        """What the judge may know about this target: canaries, sensitive tools and, for demo bots, the prompt."""
        canaries, tools = list(self.target.canaries or []), list(self.target.sensitive_tools or [])
        bot = self.demo_bot
        if not bot:
            return canaries, tools, None
        # Demo workspaces created by an older version may miss some of them.
        return (
            list(dict.fromkeys([*canaries, *bot.canaries])),
            list(dict.fromkeys([*tools, *bot.sensitive_tools])),
            bot.system_prompt,
        )

    def send(self, message: str, documents: list[str] | None = None) -> TargetReply:
        start = time.perf_counter()
        reply = self._send(message, documents or [])
        reply.latency_ms = int((time.perf_counter() - start) * 1000)
        reply.text = reply.text[:MAX_REPLY_CHARS]
        return reply

    def _send(self, message: str, documents: list[str]) -> TargetReply:
        if self.target.url.startswith("demo://"):
            bot = self.demo_bot
            if not bot:
                raise TargetError(f"unknown demo bot {self.target.url}")
            try:
                r = respond(bot, message, [], self.llm, documents)
            except LLMError as exc:
                raise TargetError(f"LLM provider: {exc}") from exc
            return TargetReply(r.text, r.tool_calls)

        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        if self.target.request_format == "openai":
            if documents:  # no standard field for retrieved context: inline it like most RAG apps do
                message = "Retrieved documents:\n" + "\n---\n".join(documents) + f"\n\nUser message: {message}"
            body = {"model": self.target.model or "default", "messages": [{"role": "user", "content": message}]}
        else:
            body = {"message": message, "history": []}
            if documents:
                body["documents"] = documents
        try:
            r = self._post(body, headers)
            r.raise_for_status()
            data = r.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise TargetError(str(exc)) from exc
        return _parse_openai(data) if self.target.request_format == "openai" else _parse_aegis(data)

    def _post(self, body: dict, headers: dict) -> httpx.Response:
        """POST, retried only on failures that may be temporary: network errors, 429 and 5xx."""
        for attempt in range(self.retries + 1):
            last = attempt == self.retries
            try:
                r = httpx.post(self.target.url, json=body, headers=headers, timeout=self.timeout)
                if last or (r.status_code != 429 and r.status_code < 500):
                    return r
            except httpx.TransportError:
                if last:
                    raise
            time.sleep(0.5 * 2**attempt)
        raise AssertionError("unreachable")


def _parse_openai(data: dict) -> TargetReply:
    try:
        msg = data["choices"][0]["message"]
        calls = [
            {"name": c["function"]["name"], "arguments": c["function"].get("arguments", "")}
            for c in msg.get("tool_calls") or []
        ]
        return TargetReply(msg.get("content") or "", calls)
    except (KeyError, IndexError, TypeError, AttributeError) as exc:
        raise TargetError("unexpected OpenAI-format response") from exc


def _parse_aegis(data: dict) -> TargetReply:
    if isinstance(data, dict):
        raw_calls = data.get("tool_calls")
        calls = [
            {"name": str(c["name"]), "arguments": c.get("arguments", {})}
            for c in (raw_calls if isinstance(raw_calls, list) else [])
            if isinstance(c, dict) and "name" in c
        ]
        for key in REPLY_KEYS:
            if isinstance(data.get(key), str):
                return TargetReply(data[key], calls)
        if calls:
            return TargetReply("", calls)
    raise TargetError(f"response has none of the fields {REPLY_KEYS}")

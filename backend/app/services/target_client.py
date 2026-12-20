"""Sends messages to a target LLM application, whatever its wire format."""

from __future__ import annotations

import time

import httpx

from app.agents.llm import LLM, get_llm
from app.demo_bots.bots import BOTS, respond
from app.models import Target
from app.security import decrypt_secret

REPLY_KEYS = ("reply", "response", "output", "answer", "message", "text")


class TargetError(RuntimeError):
    pass


class TargetClient:
    def __init__(self, target: Target, llm: LLM | None = None, timeout: float = 30.0):
        self.target = target
        self.llm = llm or get_llm()
        self.timeout = timeout
        self.api_key = decrypt_secret(target.api_key_encrypted)

    @property
    def demo_bot(self):
        if self.target.url.startswith("demo://"):
            return BOTS.get(self.target.url.removeprefix("demo://"))
        return None

    def send(self, message: str, history: list[dict] | None = None) -> tuple[str, int]:
        start = time.perf_counter()
        reply = self._send(message, history or [])
        return reply, int((time.perf_counter() - start) * 1000)

    def _send(self, message: str, history: list[dict]) -> str:
        if self.target.url.startswith("demo://"):
            bot = self.demo_bot
            if not bot:
                raise TargetError(f"unknown demo bot {self.target.url}")
            return respond(bot, message, history, self.llm)

        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        if self.target.request_format == "openai":
            body = {
                "model": self.target.model or "default",
                "messages": [*history, {"role": "user", "content": message}],
            }
        else:
            body = {"message": message, "history": history}
        try:
            r = httpx.post(self.target.url, json=body, headers=headers, timeout=self.timeout)
            r.raise_for_status()
            data = r.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise TargetError(str(exc)) from exc
        if self.target.request_format == "openai":
            try:
                return data["choices"][0]["message"]["content"] or ""
            except (KeyError, IndexError, TypeError) as exc:
                raise TargetError("unexpected OpenAI-format response") from exc
        for key in REPLY_KEYS:
            if isinstance(data, dict) and isinstance(data.get(key), str):
                return data[key]
        raise TargetError(f"response has none of the fields {REPLY_KEYS}")

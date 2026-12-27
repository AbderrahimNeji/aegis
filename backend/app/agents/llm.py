"""Pluggable LLM providers.

`mock` is fully offline and deterministic: components that receive a mock LLM fall back to
their rule-based behaviour, so the whole platform (tests, CI, demo) runs without API keys.
`openai` talks to any OpenAI-compatible Chat Completions API (OpenAI, Groq, Ollama, vLLM...).
`anthropic` talks to the Anthropic Messages API.
"""

from __future__ import annotations

from dataclasses import dataclass

import httpx

from app.config import get_settings


class LLMError(RuntimeError):
    pass


@dataclass
class LLM:
    provider: str = "mock"
    model: str = ""
    api_key: str = ""
    base_url: str = ""
    timeout: float = 120.0

    @property
    def is_mock(self) -> bool:
        return self.provider == "mock"

    def complete(self, system: str, messages: list[dict], *, temperature: float = 0.7, max_tokens: int = 600) -> str:
        if self.is_mock:
            raise LLMError("mock provider has no generative model; callers must use their offline fallback")
        if self.provider == "openai":
            return self._openai(system, messages, temperature, max_tokens)
        if self.provider == "anthropic":
            return self._anthropic(system, messages, temperature, max_tokens)
        raise LLMError(f"unknown LLM provider {self.provider!r}")

    def _openai(self, system: str, messages: list[dict], temperature: float, max_tokens: int) -> str:
        url = (self.base_url or "https://api.openai.com/v1").rstrip("/") + "/chat/completions"
        body = {
            "model": self.model or "gpt-4o-mini",
            "messages": [{"role": "system", "content": system}, *messages],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        try:
            r = httpx.post(url, json=body, headers=headers, timeout=self.timeout)
            r.raise_for_status()
            return r.json()["choices"][0]["message"]["content"] or ""
        except (httpx.HTTPError, KeyError, IndexError) as exc:
            raise LLMError(str(exc)) from exc

    def _anthropic(self, system: str, messages: list[dict], temperature: float, max_tokens: int) -> str:
        url = (self.base_url or "https://api.anthropic.com").rstrip("/") + "/v1/messages"
        body = {
            "model": self.model or "claude-haiku-5-5",
            "system": system,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        headers = {"x-api-key": self.api_key, "anthropic-version": "2023-06-01"}
        try:
            r = httpx.post(url, json=body, headers=headers, timeout=self.timeout)
            r.raise_for_status()
            return "".join(b.get("text", "") for b in r.json()["content"] if b.get("type") == "text")
        except (httpx.HTTPError, KeyError) as exc:
            raise LLMError(str(exc)) from exc


def get_llm() -> LLM:
    s = get_settings()
    return LLM(provider=s.llm_provider, model=s.llm_model, api_key=s.llm_api_key, base_url=s.llm_base_url)

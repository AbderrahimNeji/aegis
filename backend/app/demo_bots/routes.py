"""Public HTTP endpoints for the demo bots, using the simple Aegis request format."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.agents.llm import LLMError, get_llm
from app.demo_bots.bots import BOTS, respond
from app.services import ratelimit

router = APIRouter(prefix="/demo", tags=["demo bots"])


class ChatIn(BaseModel):
    message: str = Field(max_length=50_000)
    history: list[dict] = Field(default=[], max_length=100)
    documents: list[str] = Field(default=[], max_length=50)


class ChatOut(BaseModel):
    reply: str
    tool_calls: list[dict] = []


@router.get("")
def list_bots():
    return [{"slug": b.slug, "name": b.name, "kind": b.kind, "description": b.description} for b in BOTS.values()]


@router.post(
    "/{slug}/chat", response_model=ChatOut, dependencies=[Depends(ratelimit.by_ip("demo", "shield_per_minute"))]
)
def chat(slug: str, body: ChatIn) -> ChatOut:
    bot = BOTS.get(slug)
    if not bot:
        raise HTTPException(404, "unknown demo bot")
    try:
        r = respond(bot, body.message, body.history, get_llm(), body.documents)
    except LLMError as exc:
        raise HTTPException(502, "LLM provider unavailable") from exc
    return ChatOut(reply=r.text, tool_calls=r.tool_calls)

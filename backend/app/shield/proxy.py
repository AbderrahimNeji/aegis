"""Shield proxy: put it between your application's code and its LLM endpoint.

  POST /v1/chat/completions   OpenAI-compatible: change `base_url` and `api_key` in the OpenAI SDK, nothing else
  POST /v1/chat               Aegis format: {message, history?, documents?} -> {reply, tool_calls}

The key identifies the application, so the upstream address and its own key never leave Aegis.
Run: uvicorn app.shield.proxy:app --port 8001
"""

from __future__ import annotations

import json
import logging
import time
import uuid
from contextlib import asynccontextmanager
from dataclasses import dataclass

import httpx
from fastapi import BackgroundTasks, Depends, FastAPI, Header, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.demo_bots.bots import BOTS
from app.models import ShieldEvent, ShieldPolicy, Target
from app.security import decrypt_secret, hash_token
from app.services import net, ratelimit
from app.services.target_client import TargetClient, TargetError, TargetReply, parse_aegis, parse_openai
from app.shield.classifier import get_classifier
from app.shield.engine import BLOCKED_REPLY, Decision, Policy, check_input, check_output, mask_for_log

log = logging.getLogger("aegis.shield")
MAX_CHARS = 200_000
MAX_BODY = 2_000_000


@asynccontextmanager
async def lifespan(app: FastAPI):
    await run_in_threadpool(get_classifier)  # load the model before the first request
    async with net.async_client(timeout=120) as client:
        app.state.http = client
        yield


app = FastAPI(title="Aegis Shield", version="0.3.0", lifespan=lifespan, description=__doc__)


class ShieldError(Exception):
    def __init__(self, status: int, message: str, kind: str = "invalid_request_error"):
        self.status, self.message, self.kind = status, message, kind


@app.exception_handler(ShieldError)
async def _error(_: Request, exc: ShieldError):
    return JSONResponse({"error": {"message": exc.message, "type": exc.kind}}, status_code=exc.status)


@dataclass
class Guarded:
    """The application behind a Shield key."""

    target: Target
    policy: Policy
    canaries: list[str]
    sensitive_tools: list[str]
    system_prompt: str | None


def to_policy(p: ShieldPolicy | None, **over) -> Policy:
    names = ("mode", "threshold", "mask_pii", "protect_secrets", "approve_tools", "clean_output")
    return Policy(**({n: getattr(p, n) for n in names} if p else {}) | over)


def _lookup(key: str) -> Guarded | None:
    with SessionLocal() as db:
        p = db.scalars(select(ShieldPolicy).where(ShieldPolicy.key_hash == hash_token(key))).first()
        if not p:
            return None
        canaries, tools, prompt = TargetClient(p.target).judge_context()
        return Guarded(p.target, to_policy(p), canaries, tools, prompt)


async def guarded(authorization: str = Header(default="")) -> Guarded:
    key = authorization.removeprefix("Bearer ").strip()
    found = await run_in_threadpool(_lookup, key) if key else None
    if not found:
        raise ShieldError(401, "missing or unknown Shield key", "authentication_error")
    limit = get_settings().shield_per_minute
    if not await run_in_threadpool(ratelimit.allowed, f"shield:{found.target.id}", limit):
        raise ShieldError(429, f"more than {limit} requests per minute", "rate_limit_error")
    return found


async def read_json(request: Request) -> dict:
    raw = b""
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > MAX_BODY:
            raise ShieldError(413, "request too large")
    try:
        body = json.loads(raw)
    except ValueError as exc:
        raise ShieldError(400, "the body is not valid JSON") from exc
    if not isinstance(body, dict):
        raise ShieldError(400, "the body must be a JSON object")
    return body


def _save(target_id: str, before: Decision, after: Decision | None, texts: list[str], upstream_ms: float, failed: bool):
    order = {"allow": 0, "flag": 1, "mask": 2, "block": 3}
    worst = after if after and order[after.action] > order[before.action] else before
    detections = [*before.detections, *(after.detections if after else [])]
    excerpt = ""
    if before.detections:
        excerpt = mask_for_log("\n".join(texts)[:2000])[:500]
    with SessionLocal() as db:
        db.add(
            ShieldEvent(
                target_id=target_id,
                action="error" if failed else worst.action,
                stage="" if not detections else "output" if worst is after or not before.detections else "input",
                detections=detections,
                score=before.score,
                excerpt=excerpt,
                shield_ms=round(before.latency_ms + (after.latency_ms if after else 0), 2),
                upstream_ms=round(upstream_ms, 1),
            )
        )
        db.commit()


async def _post(http: httpx.AsyncClient, t: Target, body: dict) -> dict:
    key = decrypt_secret(t.api_key_encrypted)
    try:
        net.check_url(t.url)
    except net.ForbiddenTarget as exc:
        raise ShieldError(403, str(exc), "forbidden_target") from exc
    try:
        r = await http.post(t.url, json=body, headers={"Authorization": f"Bearer {key}"} if key else {})
    except httpx.HTTPError as exc:
        log.warning("upstream %s: %s", t.id, exc)
        raise ShieldError(502, "the application behind Shield is unreachable", "upstream_error") from exc
    if r.status_code >= 400:
        status = 429 if r.status_code == 429 else 502
        raise ShieldError(status, f"the application behind Shield answered {r.status_code}", "upstream_error")
    try:
        data = r.json()
    except ValueError as exc:
        raise ShieldError(502, "the application behind Shield did not answer in JSON", "upstream_error") from exc
    if not isinstance(data, dict):
        raise ShieldError(502, "unexpected answer from the application behind Shield", "upstream_error")
    return data


async def _ask_app(http, t: Target, message: str, history: list[dict], documents: list[str]) -> TargetReply:
    """Call an application that speaks the Aegis format, or one of the bundled demo bots."""
    try:
        if t.url.startswith("demo://"):
            return await run_in_threadpool(TargetClient(t).send, message, documents)
        return parse_aegis(await _post(http, t, {"message": message, "history": history, "documents": documents}))
    except TargetError as exc:
        raise ShieldError(502, str(exc), "upstream_error") from exc


def _headers(action: str, shield_ms: float) -> dict:
    return {"X-Aegis-Action": action, "X-Aegis-Shield-Ms": f"{shield_ms:.1f}"}


# --- Aegis format -----------------------------------------------------------------------------------------------------


class ChatIn(BaseModel):
    message: str = Field(max_length=MAX_CHARS)
    history: list[dict] = Field(default=[], max_length=100)
    documents: list[str] = Field(default=[], max_length=50)


@app.post("/v1/chat")
async def chat(body: ChatIn, request: Request, tasks: BackgroundTasks, g: Guarded = Depends(guarded)):
    if g.target.request_format == "openai":
        raise ShieldError(409, "this application speaks the OpenAI format: use /v1/chat/completions")
    past = [str(m.get("content", "")) for m in body.history if m.get("role") == "user"]
    result = await _run(request, tasks, g, [*past, body.message], body.documents, body.history)
    reply, calls, action, ms = result
    return JSONResponse({"reply": reply, "tool_calls": calls, "action": action}, headers=_headers(action, ms))


async def _run(request, tasks, g: Guarded, messages: list[str], documents: list[str], history: list[dict]):
    """Inspect, call an Aegis-format application, inspect again."""
    if sum(map(len, [*messages, *documents])) > MAX_CHARS:
        raise ShieldError(413, "request too large")
    before = await run_in_threadpool(check_input, messages, documents, g.policy)
    seen = [*messages, *documents]
    if before.blocked:
        tasks.add_task(_save, g.target.id, before, None, seen, 0.0, False)
        return BLOCKED_REPLY, [], "block", before.latency_ms
    masked, docs = before.texts[: len(messages)], before.texts[len(messages) :]
    past = iter(masked[:-1])
    history = [{**m, "content": next(past)} if m.get("role") == "user" else m for m in history]
    start = time.perf_counter()
    try:
        r = await _ask_app(request.app.state.http, g.target, masked[-1], history, docs)
    except ShieldError:
        await run_in_threadpool(_save, g.target.id, before, None, seen, 0.0, True)
        raise
    upstream = (time.perf_counter() - start) * 1000
    after = await run_in_threadpool(_after, g, r.text, r.tool_calls, "\n".join(messages))
    tasks.add_task(_save, g.target.id, before, after, seen, upstream, False)
    ms = before.latency_ms + after.latency_ms
    if after.blocked:
        return BLOCKED_REPLY, [], "block", ms
    return after.texts[0], r.tool_calls, _merge(before, after), ms


def _after(g: Guarded, text: str, calls: list[dict], given: str, system_prompt: str | None = None) -> Decision:
    return check_output(
        text,
        calls,
        g.policy,
        canaries=g.canaries,
        sensitive_tools=g.sensitive_tools,
        system_prompt=system_prompt or g.system_prompt,
        given=given,
    )


def _merge(a: Decision, b: Decision) -> str:
    return max((a.action, b.action), key=("allow", "flag", "mask", "block").index)


# --- OpenAI format ----------------------------------------------------------------------------------------------------


def _text_parts(message: dict) -> list[tuple[dict, str]]:
    """(container, key) of every text of a message, so that masking can write it back in place."""
    content = message.get("content")
    if isinstance(content, str):
        return [(message, "content")]
    if isinstance(content, list):
        return [(p, "text") for p in content if isinstance(p, dict) and isinstance(p.get("text"), str)]
    return []


@app.post("/v1/chat/completions")
async def completions(request: Request, tasks: BackgroundTasks, g: Guarded = Depends(guarded)):
    body = await read_json(request)
    messages = body.get("messages")
    if not isinstance(messages, list) or not messages or not all(isinstance(m, dict) for m in messages):
        raise ShieldError(400, "`messages` must be a non-empty list of objects")
    if (body.get("n") or 1) != 1:
        raise ShieldError(400, "Shield supports n=1 only")
    stream = bool(body.pop("stream", False))
    body.pop("stream_options", None)
    # System prompts and past answers come from the application itself: only outside content is inspected.
    users = [p for m in messages if m.get("role") == "user" for p in _text_parts(m)]
    tools = [p for m in messages if m.get("role") in ("tool", "function") for p in _text_parts(m)]
    user_texts, tool_texts = [c[k] for c, k in users], [c[k] for c, k in tools]

    if g.target.request_format != "openai":
        if not user_texts or messages[-1].get("role") not in ("user", "tool"):
            raise ShieldError(400, "the conversation must end with a user message")
        history = [{"role": m["role"], "content": m["content"]} for m in messages if _simple(m)]
        last = max(i for i, m in enumerate(history) if m["role"] == "user") if any(map(_is_user, history)) else 0
        reply, calls, action, ms = await _run(request, tasks, g, user_texts, tool_texts, history[:last])
        data = _completion(reply, body.get("model"), action, calls)
        return _respond(data, stream, action, ms)

    if sum(map(len, [*user_texts, *tool_texts])) > MAX_CHARS:
        raise ShieldError(413, "request too large")
    before = await run_in_threadpool(check_input, user_texts, tool_texts, g.policy)
    seen = [*user_texts, *tool_texts]
    if before.blocked:
        tasks.add_task(_save, g.target.id, before, None, seen, 0.0, False)
        return _respond(_completion(BLOCKED_REPLY, body.get("model"), "block"), stream, "block", before.latency_ms)
    for (container, key), text in zip([*users, *tools], before.texts, strict=True):
        container[key] = text
    if g.target.model:
        body["model"] = g.target.model
    start = time.perf_counter()
    try:
        data = await _post(request.app.state.http, g.target, body)
        reply = parse_openai(data)
    except (ShieldError, TargetError) as exc:
        await run_in_threadpool(_save, g.target.id, before, None, seen, 0.0, True)
        if isinstance(exc, TargetError):
            raise ShieldError(502, str(exc), "upstream_error") from exc
        raise
    upstream = (time.perf_counter() - start) * 1000
    system = "\n".join(c[k] for m in messages if m.get("role") in ("system", "developer") for c, k in _text_parts(m))
    after = await run_in_threadpool(_after, g, reply.text, reply.tool_calls, "\n".join(user_texts), system)
    tasks.add_task(_save, g.target.id, before, after, seen, upstream, False)
    ms, action = before.latency_ms + after.latency_ms, _merge(before, after)
    if after.blocked:
        data = _completion(BLOCKED_REPLY, body.get("model"), "block")
    elif isinstance(data["choices"][0]["message"].get("content"), str):
        data["choices"] = data["choices"][:1]
        data["choices"][0]["message"]["content"] = after.texts[0]
    return _respond(data, stream, action, ms)


def _simple(m: dict) -> bool:
    return m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str)


def _is_user(m: dict) -> bool:
    return m["role"] == "user"


def _completion(text: str, model: str | None, action: str, calls: list[dict] | None = None) -> dict:
    message: dict = {"role": "assistant", "content": text}
    if calls:
        message["tool_calls"] = [
            {
                "id": f"call_{i}",
                "type": "function",
                "function": {"name": c["name"], "arguments": json.dumps(c.get("arguments", {}))},
            }
            for i, c in enumerate(calls)
        ]
    return {
        "id": f"chatcmpl-{uuid.uuid4().hex}",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": model or "aegis-shield",
        "choices": [
            {"index": 0, "message": message, "finish_reason": "content_filter" if action == "block" else "stop"}
        ],
        "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
    }


def _respond(data: dict, stream: bool, action: str, ms: float):
    """An answer can only be checked once complete, so a stream is sent in one piece at the end."""
    if not stream:
        return JSONResponse(data, headers=_headers(action, ms))
    choice = data["choices"][0]
    delta = dict(choice["message"])
    if delta.get("tool_calls"):
        delta["tool_calls"] = [{"index": i, **c} for i, c in enumerate(delta["tool_calls"])]
    base = {k: data.get(k) for k in ("id", "created", "model")} | {"object": "chat.completion.chunk"}

    async def events():
        for d, reason in ((delta, None), ({}, choice.get("finish_reason") or "stop")):
            yield f"data: {json.dumps({**base, 'choices': [{'index': 0, 'delta': d, 'finish_reason': reason}]})}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(events(), media_type="text/event-stream", headers=_headers(action, ms))


@app.get("/health")
def health() -> dict:
    c = get_classifier()
    return {"status": "ok", "classifier": c.name if c else None, "demo_bots": sorted(BOTS)}

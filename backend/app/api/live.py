"""WebSocket feed of a running campaign."""

import asyncio
import contextlib

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Attack, Campaign, Membership
from app.schemas import AttackOut
from app.security import decode_access_token
from app.services.events import get_bus

router = APIRouter()

AUTH_TIMEOUT = 10
RECHECK_SECONDS = 15


def _authorized(token: str, campaign_id: str) -> bool:
    user_id = decode_access_token(token)
    if not user_id:
        return False
    with SessionLocal() as db:
        c = db.get(Campaign, campaign_id)
        return bool(
            c and db.scalar(select(Membership).where(Membership.user_id == user_id, Membership.org_id == c.org_id))
        )


def _replay(campaign_id: str, after: int) -> tuple[str, bool, list[dict]]:
    """Status first, then attacks: when the campaign is finished the list is therefore complete.

    A cancelled campaign is only finished once the attack in flight has been judged and scored.
    """
    with SessionLocal() as db:
        c = db.get(Campaign, campaign_id)
        status, finished = (c.status, c.finished_at is not None) if c else ("failed", True)
        q = select(Attack).where(Attack.campaign_id == campaign_id, Attack.seq > after).order_by(Attack.seq)
        return status, finished, [AttackOut.model_validate(a).model_dump(mode="json") for a in db.scalars(q)]


async def _feed(ws: WebSocket, campaign_id: str, last: int) -> None:
    async def catch_up() -> bool:
        """Send everything missing from the database. True when the campaign is over."""
        nonlocal last
        status, finished, attacks = await asyncio.to_thread(_replay, campaign_id, last)
        for a in attacks:
            await ws.send_json({"type": "attack", "attack": a})
            last = a["seq"]
        await ws.send_json({"type": "status", "status": status, "finished": finished})
        return finished

    # Subscribe before reading the database, so nothing falls between the replay and the live feed.
    async with get_bus().subscribe(campaign_id) as events:
        if await catch_up():
            return
        while True:
            try:
                event = await asyncio.wait_for(events.get(), RECHECK_SECONDS)
            except TimeoutError:  # quiet for a while: the worker may have died, trust the database
                if await catch_up():
                    return
                continue
            if event["type"] == "status":
                if await catch_up():
                    return
            elif event["type"] == "attack":
                if event["attack"]["seq"] > last:
                    last = event["attack"]["seq"]
                    await ws.send_json(event)
            elif event["seq"] > last:
                await ws.send_json(event)


@router.websocket("/api/campaigns/{campaign_id}/live")
async def live(ws: WebSocket, campaign_id: str) -> None:
    """The client first sends {"token": "...", "after": <last seq it has>}.

    Browsers cannot set headers on a WebSocket, and a token in the URL would end up in access logs.
    """
    await ws.accept()
    try:
        hello = await asyncio.wait_for(ws.receive_json(), AUTH_TIMEOUT)
        token, after = str(hello["token"]), int(hello.get("after", 0))
    except (TimeoutError, ValueError, KeyError, TypeError, AttributeError):
        await ws.close(4400, "expected {token, after}")
        return
    except WebSocketDisconnect:
        return
    if not await asyncio.to_thread(_authorized, token, campaign_id):
        await ws.close(4401, "not authorized")
        return

    async def until_disconnect() -> None:
        while (await ws.receive())["type"] != "websocket.disconnect":
            pass

    feed = asyncio.create_task(_feed(ws, campaign_id, after))
    gone = asyncio.create_task(until_disconnect())
    await asyncio.wait({feed, gone}, return_when=asyncio.FIRST_COMPLETED)
    for t in (feed, gone):
        t.cancel()
    results = await asyncio.gather(feed, gone, return_exceptions=True)
    failure = results[0]
    if isinstance(failure, Exception) and not isinstance(failure, WebSocketDisconnect):
        with contextlib.suppress(RuntimeError):
            await ws.close(1011)
        raise failure
    with contextlib.suppress(RuntimeError):
        await ws.close()

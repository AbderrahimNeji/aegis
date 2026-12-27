"""Live campaign events, from the process that runs the campaign to the WebSocket clients.

With Celery the campaign runs in a worker, so events travel through Redis pub/sub. With the inline
executor everything is in one process and an in-memory bus is enough. Events are only a notification
channel: the database stays the source of truth and clients replay from it when they (re)connect.
"""

from __future__ import annotations

import asyncio
import json
import logging
import threading
from collections import defaultdict
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from functools import lru_cache

import redis
import redis.asyncio as aioredis

from app.config import get_settings

log = logging.getLogger("aegis.events")


class MemoryBus:
    def __init__(self) -> None:
        self._subs: dict[str, set[tuple[asyncio.AbstractEventLoop, asyncio.Queue]]] = defaultdict(set)
        self._lock = threading.Lock()

    def publish(self, campaign_id: str, event: dict) -> None:  # called from a worker thread
        with self._lock:
            subs = list(self._subs.get(campaign_id, ()))
        for loop, queue in subs:
            if not loop.is_closed():
                loop.call_soon_threadsafe(queue.put_nowait, event)

    @asynccontextmanager
    async def subscribe(self, campaign_id: str) -> AsyncIterator[asyncio.Queue]:
        entry = (asyncio.get_running_loop(), asyncio.Queue())
        with self._lock:
            self._subs[campaign_id].add(entry)
        try:
            yield entry[1]
        finally:
            with self._lock:
                self._subs[campaign_id].discard(entry)
                if not self._subs[campaign_id]:
                    del self._subs[campaign_id]


class RedisBus:
    def __init__(self, url: str) -> None:
        self._url = url
        self._sync = redis.Redis.from_url(url)

    @staticmethod
    def _channel(campaign_id: str) -> str:
        return f"aegis:campaign:{campaign_id}"

    def publish(self, campaign_id: str, event: dict) -> None:
        try:
            self._sync.publish(self._channel(campaign_id), json.dumps(event))
        except redis.RedisError:  # losing a live update must not break the campaign
            log.warning("could not publish event for campaign %s", campaign_id, exc_info=True)

    @asynccontextmanager
    async def subscribe(self, campaign_id: str) -> AsyncIterator[asyncio.Queue]:
        client = aioredis.Redis.from_url(self._url)
        pubsub = client.pubsub()
        queue: asyncio.Queue = asyncio.Queue()

        async def pump() -> None:
            async for msg in pubsub.listen():
                if msg["type"] == "message":
                    queue.put_nowait(json.loads(msg["data"]))

        await pubsub.subscribe(self._channel(campaign_id))
        task = asyncio.create_task(pump())
        try:
            yield queue
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            await pubsub.aclose()
            await client.aclose()


@lru_cache
def get_bus() -> MemoryBus | RedisBus:
    s = get_settings()
    return RedisBus(s.redis_url) if s.executor == "celery" else MemoryBus()

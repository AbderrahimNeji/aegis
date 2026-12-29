"""Fixed-window request limits, shared through Redis when there are several processes."""

from __future__ import annotations

import logging
import threading
import time
from functools import lru_cache

import redis
from fastapi import HTTPException, Request

from app.config import get_settings

log = logging.getLogger("aegis.ratelimit")
WINDOW = 60


class MemoryCounter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._window, self._counts = 0, {}

    def add(self, key: str) -> int:
        now = int(time.time() // WINDOW)
        with self._lock:
            if now != self._window:
                self._window, self._counts = now, {}
            self._counts[key] = self._counts.get(key, 0) + 1
            return self._counts[key]


class RedisCounter:
    def __init__(self, url: str) -> None:
        self._redis = redis.Redis.from_url(url, socket_timeout=1, socket_connect_timeout=1)

    def add(self, key: str) -> int:
        name = f"aegis:rate:{key}:{int(time.time() // WINDOW)}"
        try:
            count, _ = self._redis.pipeline().incr(name).expire(name, WINDOW * 2).execute()
            return count
        except redis.RedisError:  # a limit is not worth an outage
            log.warning("rate limit unavailable", exc_info=True)
            return 0


@lru_cache
def _counter() -> MemoryCounter | RedisCounter:
    s = get_settings()
    return RedisCounter(s.redis_url) if s.executor == "celery" else MemoryCounter()


def allowed(key: str, per_minute: int) -> bool:
    return per_minute <= 0 or _counter().add(key) <= per_minute


def check(key: str, per_minute: int) -> None:
    if not allowed(key, per_minute):
        raise HTTPException(429, "too many requests, try again in a minute", headers={"Retry-After": str(WINDOW)})


def by_ip(name: str, setting: str):
    """Dependency: limit a route per client address, with the limit read from the settings."""

    def dep(request: Request) -> None:
        check(f"{name}:{request.client.host if request.client else '?'}", getattr(get_settings(), setting))

    return dep

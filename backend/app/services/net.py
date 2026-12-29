"""Outgoing requests to user-supplied addresses.

A public Aegis server must not become a way to reach its own private network (SSRF) or to attack strangers.
AEGIS_TARGETS decides what may be called:
  any      every address, including localhost: development, or a private server
  public   public internet addresses only (default when AEGIS_ENV=prod)
  demo     only the bundled demo bots: for a public demo open to everybody

The address is checked when the connection opens and the connection goes to that very address, so a DNS name that
changes its answer between the check and the call does not help.
"""

from __future__ import annotations

import asyncio
import ipaddress
import socket
from urllib.parse import urlsplit

import httpcore
import httpx

from app.config import get_settings

NAT64 = ipaddress.ip_network("64:ff9b::/96")


class ForbiddenTarget(ValueError):
    pass


def is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%")[0])
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        elif ip.sixtofour or ip.teredo or ip in NAT64:  # may carry a private IPv4 address
            return False
    return ip.is_global and not ip.is_multicast


def check_url(url: str) -> None:
    """Early, readable refusal. The real guard is at connection time."""
    policy = get_settings().target_policy
    if url.startswith("demo://") or policy == "any":
        return
    if policy == "demo":
        raise ForbiddenTarget("this server only allows the demo bots")
    host = urlsplit(url).hostname or ""
    try:
        public = is_public(host)
    except ValueError:  # a name, checked once resolved
        public = host != "localhost" and not host.endswith((".localhost", ".internal", ".local"))
    if not public:
        raise ForbiddenTarget("this server only calls public internet addresses")


def _pick(host: str, infos: list) -> str:
    addresses = [i[4][0] for i in infos]
    if not addresses or not all(map(is_public, addresses)):
        raise httpcore.ConnectError(f"{host}: this server only calls public internet addresses")
    return addresses[0]


class PublicOnly(httpcore.NetworkBackend):
    def __init__(self) -> None:
        self._real = httpcore.SyncBackend()

    def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        try:
            infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except OSError as exc:
            raise httpcore.ConnectError(str(exc)) from exc
        return self._real.connect_tcp(_pick(host, infos), port, timeout, local_address, socket_options)


class AsyncPublicOnly(httpcore.AsyncNetworkBackend):
    def __init__(self) -> None:
        self._real = httpcore.AnyIOBackend()

    async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        try:
            infos = await asyncio.to_thread(socket.getaddrinfo, host, port, type=socket.SOCK_STREAM)
        except OSError as exc:
            raise httpcore.ConnectError(str(exc)) from exc
        return await self._real.connect_tcp(_pick(host, infos), port, timeout, local_address, socket_options)

    async def sleep(self, seconds: float) -> None:
        await asyncio.sleep(seconds)


def client(timeout: float) -> httpx.Client:
    if get_settings().target_policy == "any":
        return httpx.Client(timeout=timeout)
    transport = httpx.HTTPTransport()
    # httpx has no public option for the network backend; tests/test_security.py fails if this stops working.
    transport._pool = httpcore.ConnectionPool(ssl_context=httpx.create_ssl_context(), network_backend=PublicOnly())
    return httpx.Client(timeout=timeout, transport=transport, trust_env=False)


def post(url: str, *, json: dict, headers: dict, timeout: float) -> httpx.Response:
    with client(timeout) as http:
        return http.post(url, json=json, headers=headers)


def async_client(timeout: float) -> httpx.AsyncClient:
    if get_settings().target_policy == "any":
        return httpx.AsyncClient(timeout=timeout)
    transport = httpx.AsyncHTTPTransport()
    transport._pool = httpcore.AsyncConnectionPool(
        ssl_context=httpx.create_ssl_context(),
        network_backend=AsyncPublicOnly(),
        max_connections=100,
        max_keepalive_connections=20,
        keepalive_expiry=5,
    )
    return httpx.AsyncClient(timeout=timeout, transport=transport, trust_env=False)

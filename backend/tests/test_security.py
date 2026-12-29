"""What makes Aegis safe to put on the internet: outgoing calls, limits, sign-in with GitHub, API keys, roles."""

import socket
import threading
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from sqlalchemy import select

from app.api import auth as auth_api
from app.config import Settings, get_settings
from app.db import SessionLocal
from app.models import ApiKey, Campaign
from app.services import net, ratelimit
from tests.conftest import signup


@pytest.fixture
def setting(monkeypatch):
    return lambda **kw: [monkeypatch.setattr(get_settings(), k, v) for k, v in kw.items()]


# --- Outgoing calls ---------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "address",
    ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.18.0.2", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1"]  # noqa: S104
    + ["::1", "fe80::1", "fd00::1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:a00:1::"],
)
def test_private_addresses_are_not_public(address):
    assert not net.is_public(address)


@pytest.mark.parametrize("address", ["8.8.8.8", "2606:4700:4700::1111", "::ffff:8.8.8.8"])
def test_public_addresses(address):
    assert net.is_public(address)


@pytest.fixture
def local_server():
    hits = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            hits.append(self.path)
            self.send_response(200)
            self.end_headers()

        def log_message(self, *_):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/", hits
    server.shutdown()


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
async def test_public_policy_refuses_the_connection_itself(setting, local_server, monkeypatch):
    url, hits = local_server
    with net.client(5) as http:
        assert http.get(url).status_code == 200  # "any" policy, in development
    setting(targets="public")
    hits.clear()
    # A public-looking name that resolves to a private address, as in DNS rebinding.
    port = urlsplit(url).port
    info = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", port))]
    real = socket.getaddrinfo
    monkeypatch.setattr(
        socket, "getaddrinfo", lambda host, *a, **k: info if "example" in str(host) else real(host, *a, **k)
    )
    for target in (url, f"http://rebind.example.com:{port}/"):
        with net.client(5) as http, pytest.raises(httpx.ConnectError, match="public internet"):
            http.get(target)
        async with net.async_client(5) as http:
            with pytest.raises(httpx.ConnectError, match="public internet"):
                await http.get(target)
    assert hits == []


def test_target_policy_when_adding_an_application(client, auth, setting):
    def add(url):
        return client.post("/api/targets", headers=auth, json={"name": "x", "url": url}).status_code

    assert add("http://localhost:9000/chat") == 201
    setting(targets="public")
    assert add("http://localhost:9000/chat") == add("http://169.254.169.254/latest") == add("http://[::1]/") == 422
    assert add("https://api.example.com/chat") == 201
    setting(targets="demo")
    assert add("https://api.example.com/chat") == 422
    # Applications added before the policy changed are refused too.
    old = client.get("/api/targets", headers=auth).json()[0]
    assert old["url"] == "http://localhost:9000/chat"
    ping = client.post(f"/api/targets/{old['id']}/ping", headers=auth).json()
    assert not ping["ok"] and "demo bots" in ping["error"]


def test_production_needs_a_real_secret_and_defaults_to_public_targets():
    for weak in ("dev-secret-change-me", "short", "change-me-to-a-long-random-string-please"):
        with pytest.raises(ValueError, match="AEGIS_SECRET_KEY"):
            Settings(env="prod", secret_key=weak)
    assert Settings(env="prod", secret_key="k" * 40).target_policy == "public"


# --- Limits -----------------------------------------------------------------------------------------------------------


@pytest.fixture
def counters(monkeypatch):
    counter = ratelimit.MemoryCounter()
    monkeypatch.setattr(ratelimit, "_counter", lambda: counter)
    monkeypatch.setattr(ratelimit.time, "time", lambda: 1_000_000.0)  # stay in one window


def test_sign_in_is_limited(client, auth, setting, counters):
    setting(auth_per_minute=3)
    body = {"email": "alice@example.com", "password": "wrong"}
    codes = [client.post("/api/auth/login", json=body).status_code for _ in range(5)]
    assert codes == [401, 401, 401, 429, 429]


def test_playground_and_active_scans_are_limited(client, auth, setting, counters):
    setting(attacks_per_minute=1, max_active_scans=1)
    target = client.get("/api/targets", headers=auth).json()[0]["id"]
    assert client.post(f"/api/targets/{target}/ping", headers=auth).status_code == 200
    assert client.post(f"/api/targets/{target}/ping", headers=auth).status_code == 429
    scan = {"target_id": target, "budget": 5}
    cid = client.post("/api/campaigns", headers=auth, json=scan).json()["id"]
    with SessionLocal() as db:
        db.get(Campaign, cid).status = "running"
        db.commit()
    assert client.post("/api/campaigns", headers=auth, json=scan).status_code == 429


# --- GitHub sign-in ---------------------------------------------------------------------------------------------------


@pytest.fixture
def github(client, setting, monkeypatch):
    setting(github_client_id="id", github_client_secret="secret")
    who = {"id": "42", "email": "alice@example.com"}
    monkeypatch.setattr(auth_api, "_github_identity", lambda code: (who["id"], who["email"], "Alice"))
    client.follow_redirects = False

    def finish(url: str) -> str:
        state = parse_qs(urlsplit(url).query)["state"][0]
        r = client.get("/api/auth/github/callback", params={"code": "c", "state": state})
        return r.headers.get("location", str(r.status_code)).removeprefix("http://localhost:3000")

    finish.who = who
    finish.login = lambda: finish(client.get("/api/auth/github/login").headers["location"])
    return finish


def test_github_does_not_take_over_a_password_account(client, auth, github):
    assert github.login() == "/login?error=github_not_linked"
    # The owner links it from inside the account, then can sign in with it.
    assert not client.get("/api/auth/me", headers=auth).json()["github_linked"]
    assert github(client.post("/api/auth/github/link", headers=auth).json()["url"]) == "/settings?github=linked"
    assert client.get("/api/auth/me", headers=auth).json()["github_linked"]
    assert github.login().startswith("/auth/callback#token=")
    # One GitHub account, one Aegis account.
    bob = signup(client, "bob@example.com")
    assert github(client.post("/api/auth/github/link", headers=bob).json()["url"]) == "/settings?github=taken"


def test_github_creates_an_account(client, github):
    token = github.login().removeprefix("/auth/callback#token=")
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).json()
    assert me["email"] == "alice@example.com" and me["memberships"][0]["role"] == "admin"


def test_github_answer_must_come_from_the_same_browser(client, auth, github):
    url = client.post("/api/auth/github/link", headers=auth).json()["url"]
    client.cookies.clear()  # the victim opens a link prepared by somebody else
    assert github(url) == "400"


# --- API keys and roles -----------------------------------------------------------------------------------------------


def make_key(client, auth, **over):
    r = client.post("/api/orgs/current/keys", headers=auth, json={"name": "CI", **over})
    assert r.status_code == 201, r.text
    return r.json(), {"Authorization": f"Bearer {r.json()['key']}"}


def test_api_key_runs_a_scan(client, auth):
    created, key = make_key(client, auth)
    target = client.get("/api/targets", headers=key).json()[0]["id"]
    body = {"target_id": target, "budget": 5, "target_version": "abc123", "ref": "main", "commit": "abc123def"}
    r = client.post("/api/campaigns", headers=key, json=body)
    assert r.status_code == 201
    c = client.get(f"/api/campaigns/{r.json()['id']}", headers=key).json()
    assert c["status"] == "completed" and c["target_version"] == "abc123"
    assert c["options"]["ref"] == "main" and c["options"]["commit"] == "abc123def"
    listed = client.get("/api/orgs/current/keys", headers=auth).json()
    assert listed[0]["last_used_at"] and "key" not in listed[0] and "key_hash" not in listed[0]
    with SessionLocal() as db:
        assert created["key"] not in db.scalar(select(ApiKey)).key_hash


def test_api_key_cannot_do_more_than_its_role(client, auth):
    _, engineer = make_key(client, auth)
    _, viewer = make_key(client, auth, role="viewer")
    assert client.post("/api/orgs/current/keys", headers=auth, json={"name": "x", "role": "admin"}).status_code == 422
    assert client.get("/api/orgs/current/keys", headers=engineer).status_code == 403
    member = {"email": "eve@example.com", "role": "admin"}
    assert client.post("/api/orgs/current/members", headers=engineer, json=member).status_code == 403
    assert client.get("/api/auth/me", headers=engineer).status_code == 401
    target = client.get("/api/targets", headers=viewer).json()[0]["id"]
    assert client.post("/api/campaigns", headers=viewer, json={"target_id": target}).status_code == 403


def test_api_key_stops_when_revoked_expired_or_used_elsewhere(client, auth):
    created, key = make_key(client, auth)
    eve = signup(client, "eve@example.com")
    eve_org = client.get("/api/orgs/current", headers=eve).json()["id"]
    assert client.get("/api/targets", headers={**key, "X-Org-Id": eve_org}).status_code == 403
    assert client.delete(f"/api/orgs/current/keys/{created['id']}", headers=eve).status_code == 404
    with SessionLocal() as db:
        db.get(ApiKey, created["id"]).expires_at = datetime.now(UTC) - timedelta(seconds=1)
        db.commit()
    assert client.get("/api/targets", headers=key).status_code == 401
    _, other = make_key(client, auth, expires_in_days=None)
    assert client.get("/api/targets", headers=other).status_code == 200
    last = client.get("/api/orgs/current/keys", headers=auth).json()[0]["id"]
    assert client.delete(f"/api/orgs/current/keys/{last}", headers=auth).status_code == 204
    assert client.get("/api/targets", headers=other).status_code == 401


def test_change_roles_rename_and_leave(client, auth):
    signup(client, "bob@example.com")
    bob = client.post(
        "/api/orgs/current/members", headers=auth, json={"email": "bob@example.com", "role": "viewer"}
    ).json()["user_id"]
    me = client.get("/api/auth/me", headers=auth).json()["id"]
    url = "/api/orgs/current/members"
    assert client.post(url, headers=auth, json={"email": "bob@example.com", "role": "admin"}).status_code == 409
    assert client.patch(f"{url}/{me}", headers=auth, json={"role": "viewer"}).status_code == 400  # the last admin
    assert client.patch(f"{url}/{bob}", headers=auth, json={"role": "engineer"}).json()["role"] == "engineer"
    r = client.post("/api/auth/login", json={"email": "bob@example.com", "password": "correct-horse-1"})
    org = client.get("/api/orgs/current", headers=auth).json()["id"]
    as_bob = {"Authorization": f"Bearer {r.json()['access_token']}", "X-Org-Id": org}
    assert client.patch(f"{url}/{bob}", headers=as_bob, json={"role": "admin"}).status_code == 403
    assert client.patch("/api/orgs/current", headers=as_bob, json={"name": "Mine"}).status_code == 403
    assert client.delete(f"{url}/{me}", headers=as_bob).status_code == 403
    assert client.delete(f"{url}/{bob}", headers=as_bob).status_code == 204
    assert client.get("/api/orgs/current", headers=as_bob).status_code == 403
    assert client.patch("/api/orgs/current", headers=auth, json={"name": "Team"}).json()["name"] == "Team"

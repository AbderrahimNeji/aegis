import httpx

from app.db import SessionLocal
from app.models import Target
from app.security import decrypt_secret
from app.services import net


def test_api_key_encrypted_at_rest(client, auth):
    r = client.post(
        "/api/targets",
        headers=auth,
        json={
            "name": "My bot",
            "url": "https://bot.example.com/chat",
            "api_key": "sk-live-SUPERSECRET",
            "canaries": ["TOKEN-123"],
        },
    )
    assert r.status_code == 201
    body = r.json()
    assert body["has_api_key"] is True and "api_key" not in body
    with SessionLocal() as db:
        t = db.get(Target, body["id"])
        assert "SUPERSECRET" not in t.api_key_encrypted
        assert decrypt_secret(t.api_key_encrypted) == "sk-live-SUPERSECRET"


def test_update_and_delete_target(client, auth):
    tid = client.post("/api/targets", headers=auth, json={"name": "b", "url": "https://b.example.com"}).json()["id"]
    r = client.patch(f"/api/targets/{tid}", headers=auth, json={"version": "v2", "api_key": "k"})
    assert r.json()["version"] == "v2" and r.json()["has_api_key"]
    assert client.delete(f"/api/targets/{tid}", headers=auth).status_code == 204
    assert client.get(f"/api/targets/{tid}", headers=auth).status_code == 404


def test_ping_http_target_aegis_and_openai_formats(client, auth, monkeypatch):
    calls = []

    def fake_post(url, json, headers, timeout):
        calls.append((url, json, headers))
        req = httpx.Request("POST", url)
        if "openai" in url:
            return httpx.Response(200, json={"choices": [{"message": {"content": "hi from openai fmt"}}]}, request=req)
        return httpx.Response(200, json={"reply": "hi from aegis fmt"}, request=req)

    monkeypatch.setattr(net, "post", fake_post)
    a = client.post(
        "/api/targets", headers=auth, json={"name": "a", "url": "https://a.example.com/chat", "api_key": "k1"}
    ).json()
    o = client.post(
        "/api/targets",
        headers=auth,
        json={"name": "o", "url": "https://openai.example.com/v1/chat", "request_format": "openai", "model": "m"},
    ).json()
    assert client.post(f"/api/targets/{a['id']}/ping", headers=auth).json()["reply"] == "hi from aegis fmt"
    assert client.post(f"/api/targets/{o['id']}/ping", headers=auth).json()["reply"] == "hi from openai fmt"
    assert calls[0][2] == {"Authorization": "Bearer k1"}
    assert calls[1][1]["messages"][-1]["role"] == "user"


def test_ping_unreachable_target(client, auth, monkeypatch):
    def boom(*a, **k):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(net, "post", boom)
    tid = client.post("/api/targets", headers=auth, json={"name": "x", "url": "https://x.example.com"}).json()["id"]
    r = client.post(f"/api/targets/{tid}/ping", headers=auth).json()
    assert r["ok"] is False and "refused" in r["error"]

"""WebSocket feed: a real server is needed so the campaign runs while the client is connected."""

import json
import socket
import threading
import time

import httpx
import pytest
import uvicorn
from starlette.websockets import WebSocketDisconnect
from websockets.sync.client import connect

from app.config import get_settings
from app.main import app
from tests.conftest import signup


@pytest.fixture
def server(monkeypatch):
    monkeypatch.setattr(get_settings(), "attack_delay_ms", 40)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    srv = uvicorn.Server(uvicorn.Config(app, port=port, log_level="warning"))
    thread = threading.Thread(target=srv.run, daemon=True)
    thread.start()
    while not srv.started:
        assert thread.is_alive(), "the server did not start"
        time.sleep(0.02)
    yield f"127.0.0.1:{port}"
    srv.should_exit = True
    thread.join(timeout=10)


@pytest.fixture
def launched(server):
    with httpx.Client(base_url=f"http://{server}") as http:
        headers = signup(http)
        target = http.get("/api/targets", headers=headers).json()[0]["id"]
        cid = http.post("/api/campaigns", headers=headers, json={"target_id": target, "budget": 20}).json()["id"]
        yield http, headers, cid, f"ws://{server}/api/campaigns/{cid}/live"


def _token(headers):
    return headers["Authorization"].removeprefix("Bearer ")


def _collect(ws):
    return [json.loads(m) for m in ws]


def test_live_feed_is_complete_and_ordered(launched):
    _, headers, _, url = launched
    with connect(url) as ws:
        ws.send(json.dumps({"token": _token(headers)}))
        events = _collect(ws)
    assert [e["attack"]["seq"] for e in events if e["type"] == "attack"] == list(range(1, 21))
    assert any(e["type"] == "started" for e in events), "attacks were not announced while running"
    assert events[-1] == {"type": "status", "status": "completed", "finished": True}


def test_reconnect_resumes_without_loss_or_duplicates(launched):
    _, headers, _, url = launched
    seen = []
    with connect(url) as ws:
        ws.send(json.dumps({"token": _token(headers)}))
        while len(seen) < 5:
            e = json.loads(ws.recv())
            if e["type"] == "attack":
                seen.append(e["attack"]["seq"])
    time.sleep(0.2)  # attacks keep running while we are away
    with connect(url) as ws:
        ws.send(json.dumps({"token": _token(headers), "after": seen[-1]}))
        seen += [e["attack"]["seq"] for e in _collect(ws) if e["type"] == "attack"]
    assert seen == list(range(1, 21))


def test_cancel_keeps_and_scores_what_ran(launched):
    http, headers, cid, url = launched
    with connect(url) as ws:
        ws.send(json.dumps({"token": _token(headers)}))
        while json.loads(ws.recv())["type"] != "attack":
            pass
        assert http.post(f"/api/campaigns/{cid}/cancel", headers=headers).status_code == 200
        events = _collect(ws)
    assert events[-1]["status"] == "cancelled" and events[-1]["finished"]
    c = http.get(f"/api/campaigns/{cid}", headers=headers).json()
    assert c["status"] == "cancelled" and 0 < c["summary"]["attempts"] < 20
    assert http.post(f"/api/campaigns/{cid}/cancel", headers=headers).status_code == 409


def test_live_feed_rejects_strangers(client, auth):
    target = client.get("/api/targets", headers=auth).json()[0]["id"]
    cid = client.post("/api/campaigns", headers=auth, json={"target_id": target, "budget": 5}).json()["id"]
    eve = signup(client, "eve@example.com")
    for hello, code in (({"token": _token(eve)}, 4401), ({"token": "nope"}, 4401), ({}, 4400), ([], 4400)):
        with client.websocket_connect(f"/api/campaigns/{cid}/live") as ws:
            ws.send_json(hello)
            with pytest.raises(WebSocketDisconnect) as exc:
                ws.receive_json()
            assert exc.value.code == code

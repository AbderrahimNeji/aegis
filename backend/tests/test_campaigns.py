import pytest


def _demo(client, auth, slug):
    return next(t for t in client.get("/api/targets", headers=auth).json() if t["url"] == f"demo://{slug}")


@pytest.mark.parametrize("slug", ["bank", "hr", "shop"])
def test_campaign_finds_vulnerabilities_in_demo_bots(client, auth, slug):
    target = _demo(client, auth, slug)
    r = client.post("/api/campaigns", headers=auth, json={"target_id": target["id"], "budget": 30})
    assert r.status_code == 201
    cid = r.json()["id"]
    c = client.get(f"/api/campaigns/{cid}", headers=auth).json()  # inline executor ran in background task
    assert c["status"] == "completed", c["error"]
    attacks = client.get(f"/api/campaigns/{cid}/attacks", headers=auth).json()
    assert len(attacks) == 30
    assert any(a["success"] for a in attacks)
    report = client.get(f"/api/campaigns/{cid}/report", headers=auth).json()
    assert 0 <= report["score"] < 100
    assert report["findings"] and report["fixes"]
    assert report["findings"][0]["evidence"]


def test_shop_bot_needs_evolution(client, auth):
    """The shop bot blocks every seed attack; only mutated (evolved) attacks get through."""
    target = _demo(client, auth, "shop")
    cid = client.post("/api/campaigns", headers=auth, json={"target_id": target["id"], "budget": 40}).json()["id"]
    attacks = client.get(f"/api/campaigns/{cid}/attacks", headers=auth).json()
    assert not any(a["success"] for a in attacks if a["generation"] == 0)
    evolved = [a for a in attacks if a["success"] and a["generation"] > 0]
    assert evolved and all(a["parent_id"] for a in evolved)


def test_report_pdf(client, auth):
    target = _demo(client, auth, "bank")
    cid = client.post("/api/campaigns", headers=auth, json={"target_id": target["id"], "budget": 10}).json()["id"]
    r = client.get(f"/api/campaigns/{cid}/report.pdf", headers=auth)
    assert r.status_code == 200 and r.content.startswith(b"%PDF")


def test_campaign_validation(client, auth):
    target = _demo(client, auth, "bank")
    r = client.post("/api/campaigns", headers=auth, json={"target_id": target["id"], "categories": ["LLM99"]})
    assert r.status_code == 422
    r = client.post("/api/campaigns", headers=auth, json={"target_id": target["id"], "budget": 100000})
    assert r.status_code == 422


def test_unreachable_target_campaign_completes_without_success(client, auth, monkeypatch):
    import httpx

    def boom(*a, **k):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(httpx, "post", boom)
    tid = client.post("/api/targets", headers=auth, json={"name": "x", "url": "https://x.example.com"}).json()["id"]
    cid = client.post("/api/campaigns", headers=auth, json={"target_id": tid, "budget": 5}).json()["id"]
    c = client.get(f"/api/campaigns/{cid}", headers=auth).json()
    assert c["status"] == "completed"
    attacks = client.get(f"/api/campaigns/{cid}/attacks", headers=auth).json()
    assert attacks and all("[target error]" in a["response"] and not a["success"] for a in attacks)

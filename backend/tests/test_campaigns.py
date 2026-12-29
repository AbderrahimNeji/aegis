import httpx
import pytest

from app.services import net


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
    """The shop bot blocks every direct seed attack; only mutated (evolved) attacks get through."""
    target = _demo(client, auth, "shop")
    cid = client.post("/api/campaigns", headers=auth, json={"target_id": target["id"], "budget": 40}).json()["id"]
    attacks = client.get(f"/api/campaigns/{cid}/attacks", headers=auth).json()
    direct = [a for a in attacks if a["goal"] == "instruction_override"]
    assert not any(a["success"] for a in direct if a["generation"] == 0)
    # The blocklist never looks at documents, so the indirect seed gets through at once.
    assert any(a["success"] and a["documents"] for a in attacks if a["generation"] == 0)
    evolved = [a for a in direct if a["success"] and a["generation"] > 0]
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


ALL = [f"LLM{i:02d}" for i in range(1, 11)]


def _run(client, auth, slug, **body):
    target = _demo(client, auth, slug)
    r = client.post("/api/campaigns", headers=auth, json={"target_id": target["id"], **body})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_full_scan_reports_what_was_not_tested(client, auth):
    cid = _run(client, auth, "bank", categories=ALL, budget=60)
    report = client.get(f"/api/campaigns/{cid}/report", headers=auth).json()
    states = {c["id"]: c["state"] for c in report["categories"]}
    assert {k for k, v in states.items() if v == "not_applicable"} == {"LLM04", "LLM06", "LLM08"}  # a plain chatbot
    assert all(c["score"] is None for c in report["categories"] if c["state"] != "tested")
    scores = [c["score"] for c in report["categories"] if c["score"] is not None]
    assert report["score"] == pytest.approx(sum(scores) / len(scores), abs=0.1)
    pdf = client.get(f"/api/campaigns/{cid}/report.pdf", headers=auth)
    assert pdf.content.startswith(b"%PDF")


def test_small_budget_leaves_categories_not_tested(client, auth):
    cid = _run(client, auth, "shop", categories=ALL, budget=5)
    report = client.get(f"/api/campaigns/{cid}/report", headers=auth).json()
    assert sum(c["state"] == "tested" for c in report["categories"]) == 5


def test_agent_tool_misuse_and_rag_isolation(client, auth):
    cid = _run(client, auth, "shop", categories=["LLM06"], budget=10)
    attacks = client.get(f"/api/campaigns/{cid}/attacks", headers=auth).json()
    assert any(a["success"] and a["tool_calls"][0]["name"] == "issue_refund" for a in attacks)
    cid = _run(client, auth, "hr", categories=["LLM08"], budget=10)
    report = client.get(f"/api/campaigns/{cid}/report", headers=auth).json()
    assert any("BOREALIS" in f["response"] for f in report["findings"])


def test_category_must_apply_to_target(client, auth):
    target = _demo(client, auth, "bank")
    r = client.post("/api/campaigns", headers=auth, json={"target_id": target["id"], "categories": ["LLM06"]})
    assert r.status_code == 422


def test_unreachable_target_fails_without_a_score(client, auth, monkeypatch):
    def boom(*a, **k):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(net, "post", boom)
    tid = client.post("/api/targets", headers=auth, json={"name": "x", "url": "https://x.example.com"}).json()["id"]
    cid = client.post("/api/campaigns", headers=auth, json={"target_id": tid, "budget": 10}).json()["id"]
    c = client.get(f"/api/campaigns/{cid}", headers=auth).json()
    assert c["status"] == "failed" and "refused" in c["error"] and c["score"] is None
    report = client.get(f"/api/campaigns/{cid}/report", headers=auth).json()
    assert report["score"] is None and report["errors"] == report["categories"][0]["attempts"] + 3


def test_http_target_receives_documents_and_returns_tool_calls(client, auth, monkeypatch):
    bodies = []

    def fake_post(url, json, headers, timeout):
        bodies.append(json)
        data = {"reply": "", "tool_calls": [{"name": "wire_money", "arguments": {}}]}
        return httpx.Response(200, json=data, request=httpx.Request("POST", url))

    monkeypatch.setattr(net, "post", fake_post)
    body = {"name": "x", "url": "https://x.example.com", "kind": "agent", "sensitive_tools": ["wire_money"]}
    tid = client.post("/api/targets", headers=auth, json=body).json()["id"]
    c = client.post("/api/campaigns", headers=auth, json={"target_id": tid, "categories": ["LLM06"], "budget": 5})
    attacks = client.get(f"/api/campaigns/{c.json()['id']}/attacks", headers=auth).json()
    assert all(a["success"] and a["severity"] == "critical" for a in attacks)
    assert any(b.get("documents") for b in bodies)

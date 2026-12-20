from tests.conftest import signup


def test_register_login_me(client):
    h = signup(client)
    me = client.get("/api/auth/me", headers=h).json()
    assert me["email"] == "alice@example.com"
    assert me["memberships"][0]["role"] == "admin"
    r = client.post("/api/auth/login", json={"email": "alice@example.com", "password": "correct-horse-1"})
    assert r.status_code == 200 and r.json()["access_token"]


def test_duplicate_email_and_bad_password(client):
    signup(client)
    dup = client.post("/api/auth/register", json={"email": "alice@example.com", "password": "x" * 10})
    assert dup.status_code == 409
    bad = client.post("/api/auth/login", json={"email": "alice@example.com", "password": "wrong-pass"})
    assert bad.status_code == 401


def test_requires_auth(client):
    assert client.get("/api/targets").status_code == 401
    assert client.get("/api/targets", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_new_org_gets_demo_targets(client, auth):
    targets = client.get("/api/targets", headers=auth).json()
    assert {t["url"] for t in targets} == {"demo://bank", "demo://hr", "demo://shop"}
    assert all(t["is_demo"] for t in targets)


def test_roles_viewer_is_read_only(client, auth):
    bob = signup(client, "bob@example.com")
    r = client.post("/api/orgs/current/members", headers=auth, json={"email": "bob@example.com", "role": "viewer"})
    assert r.status_code == 201
    org_id = client.get("/api/orgs/current", headers=auth).json()["id"]
    bob_in_alice_org = {**bob, "X-Org-Id": org_id}
    assert len(client.get("/api/targets", headers=bob_in_alice_org).json()) == 3
    r = client.post("/api/targets", headers=bob_in_alice_org, json={"name": "x", "url": "https://example.com/chat"})
    assert r.status_code == 403
    # Bob cannot manage members either
    r = client.post(
        "/api/orgs/current/members", headers=bob_in_alice_org, json={"email": "bob@example.com", "role": "admin"}
    )
    assert r.status_code == 403


def test_last_admin_cannot_be_removed(client, auth):
    me = client.get("/api/auth/me", headers=auth).json()
    assert client.delete(f"/api/orgs/current/members/{me['id']}", headers=auth).status_code == 400


def test_org_isolation(client, auth):
    other = signup(client, "eve@example.com")
    target_id = client.get("/api/targets", headers=auth).json()[0]["id"]
    assert client.get(f"/api/targets/{target_id}", headers=other).status_code == 404
    assert client.get("/api/targets", headers={**other, "X-Org-Id": "not-mine"}).status_code == 403

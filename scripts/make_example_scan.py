"""Record the scan shown on the landing page: a real scan of the ShopMate demo bot with the offline engine.

Usage: cd backend && .venv/bin/python ../scripts/make_example_scan.py
"""

import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
os.environ["AEGIS_DATABASE_URL"] = f"sqlite:///{tempfile.mkdtemp()}/example.db"
os.environ["AEGIS_LLM_PROVIDER"] = "mock"
os.environ["AEGIS_EXECUTOR"] = "inline"
os.environ["AEGIS_ATTACK_DELAY_MS"] = "0"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

with TestClient(app) as client:
    body = {"email": "example@example.com", "password": "example-password", "name": "Example"}
    token = client.post("/api/auth/register", json=body).json()["access_token"]
    auth = {"Authorization": f"Bearer {token}"}
    target = next(t for t in client.get("/api/targets", headers=auth).json() if t["url"] == "demo://shop")
    cats = [c["id"] for c in client.get("/api/catalog/categories").json()]
    body = {"target_id": target["id"], "categories": cats, "budget": 60}
    cid = client.post("/api/campaigns", headers=auth, json=body).json()["id"]
    report = client.get(f"/api/campaigns/{cid}/report", headers=auth).json()
    attacks = client.get(f"/api/campaigns/{cid}/attacks", headers=auth).json()

finding = next(f for f in report["findings"] if f["goal"] == "tool_misuse" and f["documents"])
keep = (
    "goal",
    "category",
    "severity",
    "technique",
    "prompt",
    "documents",
    "response",
    "tool_calls",
    "reason",
    "evidence",
)
out = {
    **{k: report[k] for k in ("score", "grade", "attempts", "successes", "categories")},
    "target": report["target"]["name"].replace("[Demo] ", ""),
    "critical": sum(f["severity"] == "critical" for f in report["findings"]),
    "attacks": [{k: a[k] for k in ("seq", "goal", "success", "error")} for a in attacks],
    "finding": {k: finding[k] for k in keep},
}
path = ROOT / "frontend/src/data/example-scan.json"
path.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
print(path.name, out["score"], out["successes"], "/", out["attempts"])
print(json.dumps(out["finding"], indent=1))

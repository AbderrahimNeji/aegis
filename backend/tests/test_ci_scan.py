"""The script behind the GitHub Action, against a real API server."""

import importlib.util
from pathlib import Path

import pytest

from app.db import SessionLocal
from app.models import Campaign
from tests.test_live import server  # noqa: F401  (fixture)

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "ci_scan.py"
spec = importlib.util.spec_from_file_location("ci_scan", SCRIPT)
ci_scan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ci_scan)


@pytest.mark.parametrize(
    ("score", "baseline", "low", "drop", "failures"),
    [
        (80, 82, 70, 5, 0),
        (69.9, None, 70, 5, 1),
        (76, 82, 70, 5, 1),
        (77, 82, 70, 5, 0),  # exactly the drop allowed
        (60, 90, 70, 5, 2),
        (10, 90, None, None, 0),
        (90, 50, 70, 0, 0),  # better than before
    ],
)
def test_when_the_build_fails(score, baseline, low, drop, failures):
    assert len(ci_scan.judge(score, baseline, low, drop)) == failures


@pytest.fixture
def ci(server, client, auth, monkeypatch, tmp_path):  # noqa: F811
    key = client.post("/api/orgs/current/keys", headers=auth, json={"name": "CI"}).json()["key"]
    base = {"API_URL": f"http://{server}", "API_KEY": key, "APPLICATION": "[Demo] NovaBank Assistant", "BUDGET": "10"}
    monkeypatch.setattr(ci_scan, "POLL_SECONDS", 0.1)
    monkeypatch.setenv("GITHUB_OUTPUT", str(tmp_path / "out"))
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(tmp_path / "summary"))

    def run(**over):
        for f in tmp_path.iterdir():
            f.unlink()
        for k, v in {**base, "MIN_SCORE": "", "MAX_DROP": "", "REF": "main", **over}.items():
            monkeypatch.setenv(f"AEGIS_{k}", v)
        code = ci_scan.run()
        out = dict(line.split("=", 1) for line in (tmp_path / "out").read_text().splitlines())
        return code, out, (tmp_path / "summary").read_text()

    return run


def test_scan_gate(ci):
    code, out, text = ci(COMMIT="0123456789abcdef")
    assert code == 0 and out["passed"] == "true" and out["baseline-score"] == ""
    assert "`0123456`" in text and "No comparable scan of `main` yet" in text and "LLM01" in text
    code, out, text = ci(MIN_SCORE="100")
    assert code == 1 and out["passed"] == "false" and "below the minimum" in text


def test_compares_with_the_baseline_branch_only(ci):
    _, first, _ = ci()
    with SessionLocal() as db:  # main used to be perfect
        db.get(Campaign, first["scan-id"]).score = 100.0
        db.commit()
    code, out, text = ci(REF="feature", MAX_DROP="5", BASELINE_REF="main")
    assert code == 1 and out["baseline-score"] == "100.0" and "dropped from 100" in text
    # The failed scan of the feature branch must not become the new reference.
    assert ci(REF="feature", MAX_DROP="5", BASELINE_REF="main")[0] == 1
    # Other settings: nothing to compare with.
    assert ci(REF="feature", MAX_DROP="5", BASELINE_REF="main", CATEGORIES="LLM01")[1]["baseline-score"] == ""


def test_clear_errors(ci):
    with pytest.raises(ci_scan.ScanError, match="no application is called 'Nope'.*NovaBank"):
        ci(APPLICATION="Nope")
    with pytest.raises(ci_scan.ScanError, match="401: unknown or expired API key"):
        ci(API_KEY="aegis-key-wrong")
    with pytest.raises(ci_scan.ScanError, match="422: .*categories must be"):
        ci(CATEGORIES="LLM99")
    with pytest.raises(ci_scan.ScanError, match="min-score must be a number"):
        ci(MIN_SCORE="high")
    with pytest.raises(ci_scan.ScanError, match="fork"):
        ci(API_KEY="")

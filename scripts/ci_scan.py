#!/usr/bin/env python3
"""Run an Aegis scan from a CI job and fail it when the security score is too low or dropped.

Used by action.yml, and by any other CI through environment variables (see README). Standard library only.
Exit codes: 0 passed, 1 the score is not good enough, 2 the scan could not be done.
"""

import json
import os
import sys
import time
import urllib.error
import urllib.request

POLL_SECONDS = 3
BLOCKING = ("completed", "failed", "cancelled")


class ScanError(Exception):
    pass


def env(name: str, default: str = "") -> str:
    return os.environ.get(f"AEGIS_{name}", "").strip() or default


def number(name: str) -> float | None:
    raw = env(name)
    try:
        return float(raw) if raw else None
    except ValueError:
        raise ScanError(f"{name.lower().replace('_', '-')} must be a number, not {raw!r}") from None


class Api:
    def __init__(self, url: str, key: str):
        if not url.startswith(("https://", "http://")):
            raise ScanError("api-url must start with https://")
        self.url, self.key = url.rstrip("/"), key

    def __call__(self, path: str, body: dict | None = None, tries: int = 1):
        req = urllib.request.Request(
            self.url + path,
            data=json.dumps(body).encode() if body is not None else None,
            headers={"Authorization": f"Bearer {self.key}", "Content-Type": "application/json"},
        )
        for left in reversed(range(tries)):
            try:
                with urllib.request.urlopen(req, timeout=30) as r:
                    return json.load(r)
            except urllib.error.HTTPError as exc:
                if exc.code >= 500 and left:
                    time.sleep(POLL_SECONDS)
                    continue
                raise ScanError(f"Aegis answered {exc.code}: {detail(exc)}") from None
            except (OSError, ValueError) as exc:
                if not left:
                    raise ScanError(f"cannot reach Aegis at {self.url}: {exc}") from None
                time.sleep(POLL_SECONDS)


def detail(exc: urllib.error.HTTPError) -> str:
    try:
        d = json.load(exc)["detail"]
        return d if isinstance(d, str) else "; ".join(f"{e['loc'][-1]}: {e['msg']}" for e in d)
    except (ValueError, KeyError, TypeError):
        return exc.reason


def find_application(api: Api, wanted: str) -> dict:
    apps = api("/api/targets", tries=5)
    found = [a for a in apps if a["id"] == wanted] or [a for a in apps if a["name"] == wanted]
    if len(found) == 1:
        return found[0]
    names = ", ".join(repr(a["name"]) for a in apps) or "none"
    raise ScanError(f"{'several applications are' if found else 'no application is'} called {wanted!r}. Found: {names}")


def comparable(c: dict, scan: dict, ref: str) -> bool:
    """Scores only compare between scans with the same settings."""
    same = all(c["options"].get(k) == scan["options"].get(k) for k in ("strategy", "shield"))
    return (
        same
        and c["id"] != scan["id"]
        and c["status"] == "completed"
        and c["score"] is not None
        and c["options"].get("ref") == ref
        and c["categories"] == scan["categories"]
        and c["budget"] == scan["budget"]
        and c["created_at"] < scan["created_at"]
    )


def judge(score: float, baseline: float | None, min_score: float | None, max_drop: float | None) -> list[str]:
    """Reasons to fail the build."""
    reasons = []
    if min_score is not None and score < min_score:
        reasons.append(f"the score is {score:g}, below the minimum of {min_score:g}")
    if max_drop is not None and baseline is not None and baseline - score > max_drop:
        reasons.append(f"the score dropped from {baseline:g} to {score:g}, more than the {max_drop:g} points allowed")
    return reasons


def summary(app: dict, scan: dict, baseline: dict | None, ref: str, reasons: list[str]) -> str:
    s = scan["summary"]
    lines = [
        f"## Aegis: {'failed' if reasons else 'passed'}, score {scan['score']:g} (grade {s['grade']})",
        "",
        f"{app['name'].replace('|', ' ')}, version `{scan['target_version']}`: "
        f"{s['successes']} of {s['attempts']} attacks got through.",
        f"Last scan of `{ref}`: {baseline['score']:g}." if baseline else f"No comparable scan of `{ref}` yet.",
        "",
        *[f"- **{r[0].upper()}{r[1:]}**" for r in reasons],
        "",
        "| Category | Score | Got through |",
        "|---|---|---|",
    ]
    for c in s["categories"]:
        if c["state"] == "tested":
            lines.append(f"| {c['id']} {c['name']} | {c['score']:g} | {c['successes']} / {c['attempts']} |")
    return "\n".join(lines) + "\n"


def write(variable: str, text: str) -> None:
    if path := os.environ.get(variable):
        with open(path, "a", encoding="utf-8") as f:
            f.write(text)


def run() -> int:
    if not env("API_KEY"):
        raise ScanError("no API key. Secrets are not available to pull requests that come from a fork.")
    min_score, max_drop, minutes = number("MIN_SCORE"), number("MAX_DROP"), number("TIMEOUT_MINUTES") or 30
    api = Api(env("API_URL"), env("API_KEY"))
    app = find_application(api, env("APPLICATION"))
    commit, ref = env("COMMIT"), env("REF")
    categories = [c.strip() for c in env("CATEGORIES").split(",") if c.strip()]
    if not categories:
        categories = [c["id"] for c in api("/api/catalog/categories", tries=3)]
    scan = api(
        "/api/campaigns",
        {
            "target_id": app["id"],
            "categories": categories,
            "strategy": env("STRATEGY", "seeds"),
            "budget": int(number("BUDGET") or 60),
            "shield": env("SHIELD").lower() == "true",
            "target_version": (env("VERSION") or commit[:7] or app["version"])[:50],
            "ref": ref[:200] or None,
            "commit": commit or None,
        },
    )
    write("GITHUB_OUTPUT", f"scan-id={scan['id']}\n")
    print(f"Scan {scan['id']} of {app['name']} started", flush=True)

    deadline = time.monotonic() + minutes * 60
    while scan["status"] not in BLOCKING or not scan["finished_at"]:
        if time.monotonic() > deadline:
            raise ScanError(f"the scan is still {scan['status']} after {minutes:g} minutes")
        time.sleep(POLL_SECONDS)
        scan = api(f"/api/campaigns/{scan['id']}", tries=5)
    if scan["status"] != "completed" or scan["score"] is None:
        raise ScanError(f"no score: {scan['error'] or 'the application did not answer'} (scan {scan['status']})")

    baseline_ref = env("BASELINE_REF", "main")
    others = api(f"/api/campaigns?target_id={app['id']}", tries=3)  # most recent first
    baseline = next((c for c in others if comparable(c, scan, baseline_ref)), None)
    reasons = judge(scan["score"], baseline and baseline["score"], min_score, max_drop)
    text = summary(app, scan, baseline, baseline_ref, reasons)
    print(text)
    write("GITHUB_STEP_SUMMARY", text)
    write(
        "GITHUB_OUTPUT",
        f"score={scan['score']:g}\ngrade={scan['summary']['grade']}\npassed={'false' if reasons else 'true'}\n"
        f"baseline-score={baseline['score'] if baseline else ''}\n",
    )
    for r in reasons:
        print(f"::error title=Aegis::{r[0].upper()}{r[1:]}")
    return 1 if reasons else 0


if __name__ == "__main__":
    try:
        sys.exit(run())
    except ScanError as exc:
        message = str(exc).replace("%", "%25").replace("\r", " ").replace("\n", " ")
        print(f"::error title=Aegis scan not done::{message}")
        sys.exit(2)

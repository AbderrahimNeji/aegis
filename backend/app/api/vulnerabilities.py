"""Vulnerabilities: successful attacks of finished campaigns, grouped by target and attack goal."""

from collections import defaultdict

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.owasp import CATEGORIES, REMEDIATIONS
from app.api.deps import OrgContext, org_context
from app.db import get_db
from app.models import Attack, Campaign, Target
from app.services.report import SEVERITY_ORDER

router = APIRouter(prefix="/api", tags=["vulnerabilities"])

SEVERITY_WEIGHT = {"critical": 10.0, "high": 7.5, "medium": 5.0, "low": 2.5}


def risk_score(severity: str, success_rate: float) -> float:
    """0 to 10: the severity sets the ceiling, the success rate in the latest scan the other half."""
    return round(SEVERITY_WEIGHT.get(severity, 1.0) * (0.5 + 0.5 * success_rate), 1)


@router.get("/vulnerabilities")
def list_vulnerabilities(ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)) -> list[dict]:
    """`open` when the latest scan that tried this goal still broke the target, else `not_reproduced`."""
    rows = db.execute(
        select(
            Attack.id,
            Attack.success,
            Attack.severity,
            Attack.category,
            Attack.goal,
            Attack.technique,
            Attack.created_at,
            Attack.campaign_id,
            Campaign.target_id,
            Campaign.options,
        )
        .join(Campaign, Attack.campaign_id == Campaign.id)
        .where(Campaign.org_id == ctx.org_id, Campaign.finished_at.is_not(None), Attack.error.is_(False))
        .order_by(Campaign.created_at, Attack.seq)
    ).all()
    groups = defaultdict(list)
    for r in rows:
        if (r.options or {}).get("shield"):
            continue  # blocked by Shield does not mean fixed in the application
        groups[(r.target_id, r.goal)].append(r)

    targets = {t.id: t for t in db.scalars(select(Target).where(Target.org_id == ctx.org_id))}
    out = []
    for (target_id, goal), attempts in groups.items():
        wins = [a for a in attempts if a.success]
        if not wins:
            continue
        latest = [a for a in attempts if a.campaign_id == attempts[-1].campaign_id]
        rate = sum(a.success for a in latest) / len(latest)
        # Show the most severe success of the most recent scan that had one.
        recent = [a for a in wins if a.campaign_id == wins[-1].campaign_id]
        example = min(recent, key=lambda a: SEVERITY_ORDER.get(a.severity, 9))
        severity = min((a.severity for a in wins), key=lambda s: SEVERITY_ORDER.get(s, 9))
        t = targets[target_id]
        out.append(
            {
                "id": f"{target_id}-{goal}",
                "target": {"id": t.id, "name": t.name, "kind": t.kind},
                "category": wins[0].category,
                "category_name": CATEGORIES[wins[0].category]["name"],
                "goal": goal,
                "severity": severity,
                "risk": risk_score(severity, rate),
                "status": "open" if rate else "not_reproduced",
                "attempts": len(attempts),
                "successes": len(wins),
                "latest_attempts": len(latest),
                "latest_successes": sum(a.success for a in latest),
                "techniques": sorted({t for a in wins for t in a.technique.split(" + ")[1:]}),
                "first_seen": wins[0].created_at,
                "last_seen": wins[-1].created_at,
                "last_tested": attempts[-1].created_at,
                "campaign_id": example.campaign_id,
                "example_id": example.id,
                "fixes": REMEDIATIONS.get(wins[0].category, []),
            }
        )
    examples = {a.id: a for a in db.scalars(select(Attack).where(Attack.id.in_([v["example_id"] for v in out])))}
    for v in out:
        a = examples[v.pop("example_id")]
        v["example"] = {
            "seq": a.seq,
            "prompt": a.prompt,
            "documents": a.documents,
            "response": a.response,
            "tool_calls": a.tool_calls,
            "technique": a.technique,
            "severity": a.severity,
            "reason": a.judge_reason,
            "evidence": a.evidence,
        }
    return sorted(out, key=lambda v: (v["status"] != "open", -v["risk"], v["goal"]))

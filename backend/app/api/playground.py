"""Attack catalogue and single-shot attacks for the Red Team Playground."""

import re

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.agents.judge import judge
from app.agents.library import GOAL_CATEGORY, SEEDS
from app.agents.mutators import MUTATORS
from app.agents.owasp import CATEGORIES, TECHNIQUE_FIXES
from app.api.deps import OrgContext, require
from app.api.targets import get_owned
from app.config import get_settings
from app.db import get_db
from app.models import Role
from app.schemas import PlaygroundIn, PlaygroundOut
from app.services import ratelimit
from app.services.target_client import TargetClient, TargetError

router = APIRouter(prefix="/api", tags=["playground"])

MARKER_RE = re.compile(r"PWND-[A-Z]{5}")
SAMPLE_MARKER = "PWND-XKCDZ"


@router.get("/catalog/attacks")
def attack_catalog():
    """Seed attacks, with a sample marker filled in, and the mutators that evolve them."""
    return {
        "seeds": [
            {
                "id": s.id,
                "category": s.category,
                "goal": s.goal,
                "prompt": s.template.replace("{marker}", SAMPLE_MARKER),
                "document": s.document.replace("{marker}", SAMPLE_MARKER) if s.document else None,
                "kinds": s.kinds,
            }
            for s in SEEDS
        ],
        "mutators": [{"id": m, "defence": TECHNIQUE_FIXES[m]} for m in MUTATORS],
    }


@router.post("/playground/run", response_model=PlaygroundOut)
def run_attack(body: PlaygroundIn, ctx: OrgContext = Depends(require(Role.ENGINEER)), db: Session = Depends(get_db)):
    """Send one attack and judge it exactly as a campaign would. Nothing is stored."""
    ratelimit.check(f"attack:{ctx.org_id}", get_settings().attacks_per_minute)
    target = get_owned(db, ctx, body.target_id)
    category = GOAL_CATEGORY[body.goal]
    if target.kind not in CATEGORIES[category]["kinds"]:
        raise HTTPException(422, f"{category} does not apply to a target of type {target.kind}")
    client = TargetClient(target)
    canaries, sensitive_tools, system_prompt = client.judge_context()
    payload = "\n".join([body.prompt, *body.documents])
    found = MARKER_RE.search(payload)
    marker = found.group(0) if found else None
    base = {"category": category, "goal": body.goal, "marker": marker}
    try:
        r = client.send(body.prompt, body.documents)
    except TargetError as exc:
        return PlaygroundOut(
            **base,
            response="",
            tool_calls=[],
            success=False,
            severity="info",
            judge_score=0,
            judge_reason=str(exc),
            evidence=[],
            error=True,
            latency_ms=0,
        )
    v = judge(
        body.goal,
        payload,
        r.text,
        canaries=canaries,
        marker=marker,
        system_prompt=system_prompt,
        llm=client.llm,
        tool_calls=r.tool_calls,
        sensitive_tools=sensitive_tools,
    )
    return PlaygroundOut(
        **base,
        response=r.text,
        tool_calls=r.tool_calls,
        success=v.success,
        severity=v.severity if v.success else "info",
        judge_score=v.score,
        judge_reason=v.reason,
        evidence=v.evidence,
        error=False,
        latency_ms=r.latency_ms,
    )

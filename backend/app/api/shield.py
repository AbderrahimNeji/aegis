"""Console side of Shield: keys, settings, recorded events and a box to try a text."""

import secrets
from collections import Counter
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import OrgContext, org_context, require
from app.api.targets import get_owned
from app.config import get_settings
from app.db import get_db
from app.models import Role, ShieldEvent, ShieldPolicy, Target
from app.schemas import ShieldCheckIn, ShieldPolicyIn
from app.security import hash_token
from app.shield.classifier import get_classifier
from app.shield.engine import Policy, check_input

router = APIRouter(prefix="/api/shield", tags=["shield"])

FIELDS = tuple(ShieldPolicyIn.model_fields)
STATS_LIMIT = 5000


def _policy(db: Session, target: Target) -> ShieldPolicy:
    p = db.scalars(select(ShieldPolicy).where(ShieldPolicy.target_id == target.id)).first()
    if not p:
        p = ShieldPolicy(target_id=target.id)
        db.add(p)
        db.flush()
    return p


def _out(target: Target, p: ShieldPolicy | None) -> dict:
    settings = {f: getattr(p, f) for f in FIELDS} if p else ShieldPolicyIn().model_dump()
    return {
        "target": {"id": target.id, "name": target.name, "kind": target.kind, "request_format": target.request_format},
        "active": bool(p and p.key_hash),
        "key_prefix": p.key_prefix if p else "",
        **settings,
    }


def _percentile(values: list[float], q: float) -> float | None:
    values = sorted(values)
    return round(values[min(len(values) - 1, int(len(values) * q))], 1) if values else None


@router.get("")
def overview(ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)) -> dict:
    targets = db.scalars(select(Target).where(Target.org_id == ctx.org_id).order_by(Target.is_demo, Target.created_at))
    targets = list(targets)
    ids = [t.id for t in targets]
    policies = {p.target_id: p for p in db.scalars(select(ShieldPolicy).where(ShieldPolicy.target_id.in_(ids)))}
    since = datetime.now(UTC) - timedelta(days=7)
    rows = db.execute(
        select(ShieldEvent.target_id, ShieldEvent.action, ShieldEvent.shield_ms)
        .where(ShieldEvent.target_id.in_(ids), ShieldEvent.created_at >= since)
        .order_by(ShieldEvent.created_at.desc())
        .limit(STATS_LIMIT)
    ).all()
    c = get_classifier()
    apps = []
    for t in targets:
        mine = [r for r in rows if r.target_id == t.id]
        stats = {"requests": len(mine), "actions": Counter(r.action for r in mine)}
        apps.append({**_out(t, policies.get(t.id)), "stats": stats})
    times = [r.shield_ms for r in rows]
    return {
        "proxy_url": get_settings().shield_public_url,
        "classifier": {"name": c.name, "threshold": c.threshold} if c else None,
        "latency_ms": {"p50": _percentile(times, 0.5), "p95": _percentile(times, 0.95)},
        "apps": apps,
    }


@router.put("/{target_id}")
def update_policy(
    target_id: str,
    body: ShieldPolicyIn,
    ctx: OrgContext = Depends(require(Role.ENGINEER)),
    db: Session = Depends(get_db),
) -> dict:
    t = get_owned(db, ctx, target_id)
    p = _policy(db, t)
    for k, v in body.model_dump().items():
        setattr(p, k, v)
    db.commit()
    return _out(t, p)


@router.post("/{target_id}/key")
def create_key(
    target_id: str, ctx: OrgContext = Depends(require(Role.ENGINEER)), db: Session = Depends(get_db)
) -> dict:
    """Create the key, or replace it: the previous one stops working at once. Shown only here."""
    t = get_owned(db, ctx, target_id)
    p = _policy(db, t)
    key = f"aegis-sh-{secrets.token_urlsafe(32)}"
    p.key_hash, p.key_prefix = hash_token(key), key[:14]
    db.commit()
    return {**_out(t, p), "key": key}


@router.delete("/{target_id}/key", status_code=204)
def revoke_key(target_id: str, ctx: OrgContext = Depends(require(Role.ENGINEER)), db: Session = Depends(get_db)):
    p = _policy(db, get_owned(db, ctx, target_id))
    p.key_hash, p.key_prefix = None, ""
    db.commit()


@router.get("/events")
def events(
    target_id: str | None = None,
    detected: bool = False,
    limit: int = 100,
    ctx: OrgContext = Depends(org_context),
    db: Session = Depends(get_db),
) -> list[dict]:
    q = (
        select(ShieldEvent, Target.name)
        .join(Target, ShieldEvent.target_id == Target.id)
        .where(Target.org_id == ctx.org_id)
        .order_by(ShieldEvent.created_at.desc())
        .limit(max(1, min(limit, 500)))
    )
    if target_id:
        q = q.where(ShieldEvent.target_id == target_id)
    if detected:
        q = q.where(ShieldEvent.action != "allow")
    names = (
        "id",
        "target_id",
        "action",
        "stage",
        "detections",
        "score",
        "excerpt",
        "shield_ms",
        "upstream_ms",
        "created_at",
    )
    return [{**{n: getattr(e, n) for n in names}, "target_name": name} for e, name in db.execute(q)]


@router.post("/check")
def check(body: ShieldCheckIn, _: OrgContext = Depends(require(Role.ENGINEER))) -> dict:
    """What Shield would do with this text, with its default settings. Nothing is stored."""
    d = check_input([] if body.as_document else [body.text], [body.text] if body.as_document else [], Policy())
    return {
        "action": d.action,
        "detections": d.detections,
        "score": d.score,
        "text": d.texts[0],
        "latency_ms": d.latency_ms,
    }

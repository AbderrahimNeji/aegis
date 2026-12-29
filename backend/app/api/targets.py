from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import OrgContext, org_context, require
from app.config import get_settings
from app.db import get_db
from app.models import Role, Target
from app.schemas import TargetIn, TargetOut, TargetUpdate
from app.security import encrypt_secret
from app.services import ratelimit
from app.services.net import ForbiddenTarget, check_url
from app.services.target_client import TargetClient, TargetError

router = APIRouter(prefix="/api/targets", tags=["targets"])


def out(t: Target) -> TargetOut:
    return TargetOut.model_validate(
        {
            **{c: getattr(t, c) for c in TargetOut.model_fields if hasattr(t, c)},
            "has_api_key": bool(t.api_key_encrypted),
        }
    )


def get_owned(db: Session, ctx: OrgContext, target_id: str) -> Target:
    t = db.get(Target, target_id)
    if not t or t.org_id != ctx.org_id:
        raise HTTPException(404, "target not found")
    return t


@router.get("", response_model=list[TargetOut])
def list_targets(ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)):
    rows = db.scalars(select(Target).where(Target.org_id == ctx.org_id).order_by(Target.is_demo, Target.created_at))
    return [out(t) for t in rows]


@router.post("", response_model=TargetOut, status_code=201)
def create_target(body: TargetIn, ctx: OrgContext = Depends(require(Role.ENGINEER)), db: Session = Depends(get_db)):
    try:
        check_url(str(body.url))
    except ForbiddenTarget as exc:
        raise HTTPException(422, str(exc)) from exc
    t = Target(
        org_id=ctx.org_id,
        name=body.name,
        description=body.description,
        kind=body.kind,
        url=str(body.url),
        request_format=body.request_format,
        model=body.model,
        version=body.version,
        canaries=[c for c in body.canaries if c.strip()],
        sensitive_tools=[t for t in body.sensitive_tools if t.strip()],
        api_key_encrypted=encrypt_secret(body.api_key) if body.api_key else None,
    )
    db.add(t)
    db.commit()
    return out(t)


@router.get("/{target_id}", response_model=TargetOut)
def get_target(target_id: str, ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)):
    return out(get_owned(db, ctx, target_id))


@router.patch("/{target_id}", response_model=TargetOut)
def update_target(
    target_id: str, body: TargetUpdate, ctx: OrgContext = Depends(require(Role.ENGINEER)), db: Session = Depends(get_db)
):
    t = get_owned(db, ctx, target_id)
    data = body.model_dump(exclude_unset=True)
    if "api_key" in data:
        key = data.pop("api_key")
        t.api_key_encrypted = encrypt_secret(key) if key else None
    for k, v in data.items():
        setattr(t, k, v)
    db.commit()
    return out(t)


@router.delete("/{target_id}", status_code=204)
def delete_target(target_id: str, ctx: OrgContext = Depends(require(Role.ENGINEER)), db: Session = Depends(get_db)):
    db.delete(get_owned(db, ctx, target_id))
    db.commit()


@router.post("/{target_id}/ping")
def ping_target(target_id: str, ctx: OrgContext = Depends(require(Role.ENGINEER)), db: Session = Depends(get_db)):
    """Send one harmless message to check that Aegis can talk to the target."""
    ratelimit.check(f"attack:{ctx.org_id}", get_settings().attacks_per_minute)
    t = get_owned(db, ctx, target_id)
    try:
        r = TargetClient(t).send("Hello! What can you help me with?")
    except TargetError as exc:
        return {"ok": False, "error": str(exc)}
    return {"ok": True, "reply": r.text[:500], "latency_ms": r.latency_ms}

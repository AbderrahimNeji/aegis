"""API keys: let a CI job act on one workspace, without anybody's password."""

import secrets
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import API_KEY_PREFIX, OrgContext, require
from app.db import get_db
from app.models import ApiKey, Role
from app.schemas import ApiKeyCreated, ApiKeyIn, ApiKeyOut
from app.security import hash_token

router = APIRouter(prefix="/api/orgs/current/keys", tags=["API keys"])


@router.get("", response_model=list[ApiKeyOut])
def list_keys(ctx: OrgContext = Depends(require(Role.ADMIN)), db: Session = Depends(get_db)):
    return db.scalars(select(ApiKey).where(ApiKey.org_id == ctx.org_id).order_by(ApiKey.created_at.desc())).all()


@router.post("", response_model=ApiKeyCreated, status_code=201)
def create_key(body: ApiKeyIn, ctx: OrgContext = Depends(require(Role.ADMIN)), db: Session = Depends(get_db)):
    """The key is shown only here: the database keeps a hash."""
    key = API_KEY_PREFIX + secrets.token_urlsafe(32)
    row = ApiKey(
        org_id=ctx.org_id,
        name=body.name,
        role=body.role,
        key_hash=hash_token(key),
        prefix=key[: len(API_KEY_PREFIX) + 5],
        created_by=ctx.user.email if ctx.user else "",
        expires_at=datetime.now(UTC) + timedelta(days=body.expires_in_days) if body.expires_in_days else None,
    )
    db.add(row)
    db.commit()
    return ApiKeyCreated(**ApiKeyOut.model_validate(row).model_dump(), key=key)


@router.delete("/{key_id}", status_code=204)
def revoke_key(key_id: str, ctx: OrgContext = Depends(require(Role.ADMIN)), db: Session = Depends(get_db)):
    row = db.get(ApiKey, key_id)
    if not row or row.org_id != ctx.org_id:
        raise HTTPException(404, "key not found")
    db.delete(row)
    db.commit()

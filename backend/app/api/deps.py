from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import ROLE_RANK, ApiKey, Membership, Role, User
from app.security import decode_access_token, hash_token

API_KEY_PREFIX = "aegis-key-"
bearer = HTTPBearer(auto_error=False)


def current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User:
    user_id = decode_access_token(creds.credentials) if creds else None
    user = db.get(User, user_id) if user_id else None
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "not authenticated", headers={"WWW-Authenticate": "Bearer"})
    return user


@dataclass
class OrgContext:
    org_id: str
    role: Role
    user: User | None  # None when an API key is used


def _utc(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=UTC)  # SQLite forgets the timezone


def _key_context(db: Session, key: str, x_org_id: str | None) -> OrgContext:
    row = db.scalar(select(ApiKey).where(ApiKey.key_hash == hash_token(key)))
    now = datetime.now(UTC)
    if not row or (row.expires_at and _utc(row.expires_at) <= now):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "unknown or expired API key")
    if x_org_id and x_org_id != row.org_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "this API key belongs to another organization")
    if not row.last_used_at or now - _utc(row.last_used_at) > timedelta(minutes=1):
        row.last_used_at = now
        db.commit()
    return OrgContext(row.org_id, Role(row.role), None)


def org_context(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    x_org_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> OrgContext:
    if creds and creds.credentials.startswith(API_KEY_PREFIX):
        return _key_context(db, creds.credentials, x_org_id)
    user = current_user(creds, db)
    q = select(Membership).where(Membership.user_id == user.id)
    if x_org_id:
        q = q.where(Membership.org_id == x_org_id)
    m = db.scalars(q.order_by(Membership.id)).first()
    if not m:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "not a member of this organization")
    return OrgContext(m.org_id, Role(m.role), user)


def require(role: Role):
    def dep(ctx: OrgContext = Depends(org_context)) -> OrgContext:
        if ROLE_RANK[ctx.role] < ROLE_RANK[role]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"requires role {role.value} or higher")
        return ctx

    return dep

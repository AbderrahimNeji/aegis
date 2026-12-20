from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import ROLE_RANK, Membership, Role, User
from app.security import decode_access_token

bearer = HTTPBearer(auto_error=False)


def current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User:
    user_id = decode_access_token(creds.credentials) if creds else None
    user = db.get(User, user_id) if user_id else None
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "not authenticated", headers={"WWW-Authenticate": "Bearer"})
    return user


@dataclass
class OrgContext:
    user: User
    membership: Membership

    @property
    def org_id(self) -> str:
        return self.membership.org_id

    @property
    def role(self) -> Role:
        return Role(self.membership.role)


def org_context(
    user: User = Depends(current_user),
    x_org_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> OrgContext:
    q = select(Membership).where(Membership.user_id == user.id)
    if x_org_id:
        q = q.where(Membership.org_id == x_org_id)
    m = db.scalars(q.order_by(Membership.id)).first()
    if not m:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "not a member of this organization")
    return OrgContext(user, m)


def require(role: Role):
    def dep(ctx: OrgContext = Depends(org_context)) -> OrgContext:
        if ROLE_RANK[ctx.role] < ROLE_RANK[role]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"requires role {role.value} or higher")
        return ctx

    return dep

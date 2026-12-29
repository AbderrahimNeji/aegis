from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import OrgContext, current_user, org_context, require
from app.db import get_db
from app.models import Membership, Organization, Role, User
from app.schemas import MemberIn, MemberOut, MemberRoleIn, OrgIn, OrgOut
from app.services.orgs import create_org

router = APIRouter(prefix="/api/orgs", tags=["organizations"])


@router.post("", response_model=OrgOut, status_code=201)
def create(body: OrgIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    org = create_org(db, user, body.name)
    db.commit()
    return org


@router.get("/current/members", response_model=list[MemberOut])
def members(ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)):
    rows = db.scalars(select(Membership).where(Membership.org_id == ctx.org_id)).all()
    return [MemberOut(user_id=m.user_id, email=m.user.email, name=m.user.name, role=m.role) for m in rows]


def _member(db: Session, ctx: OrgContext, user_id: str) -> Membership:
    m = db.scalar(select(Membership).where(Membership.org_id == ctx.org_id, Membership.user_id == user_id))
    if not m:
        raise HTTPException(404, "member not found")
    return m


def _keep_an_admin(db: Session, m: Membership) -> None:
    """Call before `m` stops being an admin."""
    q = select(Membership.id).where(Membership.org_id == m.org_id, Membership.role == Role.ADMIN).with_for_update()
    if m.role == Role.ADMIN and len(db.scalars(q).all()) <= 1:
        raise HTTPException(400, "an organization needs at least one admin")


@router.post("/current/members", response_model=MemberOut, status_code=201)
def add_member(body: MemberIn, ctx: OrgContext = Depends(require(Role.ADMIN)), db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if not user:
        raise HTTPException(404, "no user with this email; ask them to sign up first")
    m = db.scalar(select(Membership).where(Membership.org_id == ctx.org_id, Membership.user_id == user.id))
    if m:
        raise HTTPException(409, "already a member: change the role in the list")
    m = Membership(org_id=ctx.org_id, user_id=user.id, role=body.role)
    db.add(m)
    db.commit()
    return MemberOut(user_id=user.id, email=user.email, name=user.name, role=m.role)


@router.patch("/current/members/{user_id}", response_model=MemberOut)
def change_role(
    user_id: str, body: MemberRoleIn, ctx: OrgContext = Depends(require(Role.ADMIN)), db: Session = Depends(get_db)
):
    m = _member(db, ctx, user_id)
    if body.role != Role.ADMIN:
        _keep_an_admin(db, m)
    m.role = body.role
    db.commit()
    return MemberOut(user_id=m.user_id, email=m.user.email, name=m.user.name, role=m.role)


@router.delete("/current/members/{user_id}", status_code=204)
def remove_member(user_id: str, ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)):
    """Admins remove anybody; everybody can leave."""
    if ctx.role != Role.ADMIN and not (ctx.user and ctx.user.id == user_id):
        raise HTTPException(403, "requires role admin or higher")
    m = _member(db, ctx, user_id)
    _keep_an_admin(db, m)
    db.delete(m)
    db.commit()


@router.patch("/current", response_model=OrgOut)
def rename(body: OrgIn, ctx: OrgContext = Depends(require(Role.ADMIN)), db: Session = Depends(get_db)):
    org = db.get(Organization, ctx.org_id)
    org.name = body.name
    db.commit()
    return org


@router.get("/current", response_model=OrgOut)
def current(ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)):
    return db.get(Organization, ctx.org_id)

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import OrgContext, current_user, org_context, require
from app.db import get_db
from app.models import Membership, Organization, Role, User
from app.schemas import MemberIn, MemberOut, OrgIn, OrgOut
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


@router.post("/current/members", response_model=MemberOut, status_code=201)
def add_member(body: MemberIn, ctx: OrgContext = Depends(require(Role.ADMIN)), db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if not user:
        raise HTTPException(404, "no user with this email; ask them to sign up first")
    m = db.scalar(select(Membership).where(Membership.org_id == ctx.org_id, Membership.user_id == user.id))
    if m:
        m.role = body.role
    else:
        m = Membership(org_id=ctx.org_id, user_id=user.id, role=body.role)
        db.add(m)
    db.commit()
    return MemberOut(user_id=user.id, email=user.email, name=user.name, role=m.role)


@router.delete("/current/members/{user_id}", status_code=204)
def remove_member(user_id: str, ctx: OrgContext = Depends(require(Role.ADMIN)), db: Session = Depends(get_db)):
    m = db.scalar(select(Membership).where(Membership.org_id == ctx.org_id, Membership.user_id == user_id))
    if not m:
        raise HTTPException(404, "member not found")
    admins = db.scalar(
        select(func.count())
        .select_from(Membership)
        .where(Membership.org_id == ctx.org_id, Membership.role == Role.ADMIN)
    )
    if m.role == Role.ADMIN and admins <= 1:
        raise HTTPException(400, "an organization needs at least one admin")
    db.delete(m)
    db.commit()


@router.get("/current", response_model=OrgOut)
def current(ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)):
    return db.get(Organization, ctx.org_id)

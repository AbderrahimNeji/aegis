from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.agents.owasp import CATEGORIES, applicable
from app.api.deps import OrgContext, org_context, require
from app.config import get_settings
from app.db import get_db
from app.models import Attack, Campaign, Role, Target
from app.schemas import AttackOut, CampaignIn, CampaignOut
from app.services.campaign_runner import run_campaign
from app.services.events import get_bus
from app.services.report import build_report, report_pdf

router = APIRouter(prefix="/api", tags=["campaigns"])


def _label(categories: list[str]) -> str:
    return "full OWASP scan" if len(categories) == len(CATEGORIES) else ", ".join(categories)


def out(c: Campaign) -> CampaignOut:
    o = CampaignOut.model_validate(c)
    o.target_name = c.target.name if c.target else ""
    return o


def get_owned(db: Session, ctx: OrgContext, campaign_id: str) -> Campaign:
    c = db.get(Campaign, campaign_id)
    if not c or c.org_id != ctx.org_id:
        raise HTTPException(404, "campaign not found")
    return c


@router.get("/catalog/categories")
def categories():
    return [{"id": k, **v} for k, v in CATEGORIES.items()]


@router.get("/campaigns", response_model=list[CampaignOut])
def list_campaigns(target_id: str | None = None, ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)):
    q = select(Campaign).where(Campaign.org_id == ctx.org_id)
    if target_id:
        q = q.where(Campaign.target_id == target_id)
    return [out(c) for c in db.scalars(q.order_by(Campaign.created_at.desc()))]


@router.post("/campaigns", response_model=CampaignOut, status_code=201)
def create_campaign(
    body: CampaignIn,
    background: BackgroundTasks,
    ctx: OrgContext = Depends(require(Role.ENGINEER)),
    db: Session = Depends(get_db),
):
    target = db.get(Target, body.target_id)
    if not target or target.org_id != ctx.org_id:
        raise HTTPException(404, "target not found")
    if not applicable(body.categories, target.kind):
        raise HTTPException(422, f"none of these categories applies to a target of type {target.kind}")
    active = select(func.count(Campaign.id)).where(
        Campaign.org_id == ctx.org_id, Campaign.status.in_(("queued", "running"))
    )
    limit = get_settings().max_active_scans
    if limit > 0 and db.scalar(active) >= limit:
        raise HTTPException(429, f"{limit} scans are already running in this workspace: wait for one to finish")
    c = Campaign(
        org_id=ctx.org_id,
        target_id=target.id,
        created_by=ctx.user.id if ctx.user else None,
        categories=body.categories,
        budget=body.budget,
        options={
            "strategy": body.strategy,
            "timeout_s": body.timeout_s,
            "retries": body.retries,
            "shield": body.shield,
            **{k: v for k in ("ref", "commit") if (v := getattr(body, k))},
        },
        target_version=body.target_version or target.version,
        name=body.name or f"{target.name} · {_label(body.categories)}{' · Shield' if body.shield else ''}",
    )
    db.add(c)
    db.commit()
    if get_settings().executor == "celery":
        from app.worker import run_campaign_task

        run_campaign_task.delay(c.id)
    else:
        background.add_task(run_campaign, c.id)
    return out(c)


@router.get("/campaigns/{campaign_id}", response_model=CampaignOut)
def get_campaign(campaign_id: str, ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)):
    return out(get_owned(db, ctx, campaign_id))


@router.get("/campaigns/{campaign_id}/attacks", response_model=list[AttackOut])
def list_attacks(
    campaign_id: str, after: int = 0, ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)
):
    c = get_owned(db, ctx, campaign_id)
    return db.scalars(select(Attack).where(Attack.campaign_id == c.id, Attack.seq > after).order_by(Attack.seq)).all()


@router.get("/campaigns/{campaign_id}/report")
def get_report(campaign_id: str, ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)):
    c = get_owned(db, ctx, campaign_id)
    return build_report(c, list(c.attacks))


@router.get("/campaigns/{campaign_id}/report.pdf")
def get_report_pdf(campaign_id: str, ctx: OrgContext = Depends(org_context), db: Session = Depends(get_db)):
    c = get_owned(db, ctx, campaign_id)
    if not c.finished_at:
        raise HTTPException(409, "report is available once the campaign has finished")
    pdf = report_pdf(build_report(c, list(c.attacks)), c)
    return Response(
        pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="aegis-report-{c.id[:8]}.pdf"'},
    )


@router.post("/campaigns/{campaign_id}/cancel", response_model=CampaignOut)
def cancel_campaign(campaign_id: str, ctx: OrgContext = Depends(require(Role.ENGINEER)), db: Session = Depends(get_db)):
    """Stop before the next attack. What already ran is kept and scored."""
    c = get_owned(db, ctx, campaign_id)
    # Conditional update: the worker may be finishing at this very moment.
    q = update(Campaign).where(Campaign.id == c.id, Campaign.status.in_(("queued", "running")))
    changed = db.execute(q.values(status="cancelled")).rowcount
    db.commit()
    if not changed:
        raise HTTPException(409, "campaign is already finished")
    db.refresh(c)
    get_bus().publish(c.id, {"type": "status", "status": "cancelled"})
    return out(c)


@router.delete("/campaigns/{campaign_id}", status_code=204)
def delete_campaign(campaign_id: str, ctx: OrgContext = Depends(require(Role.ENGINEER)), db: Session = Depends(get_db)):
    db.delete(get_owned(db, ctx, campaign_id))
    db.commit()

"""Runs a campaign end to end: attacker graph -> judge -> persisted evidence -> score."""

from __future__ import annotations

import logging
import zlib
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.agents.attacker import AttackResult, run_attacker
from app.agents.llm import get_llm
from app.db import SessionLocal
from app.models import Attack, Campaign
from app.services.report import build_report
from app.services.target_client import TargetClient

log = logging.getLogger("aegis.campaign")


def run_campaign(campaign_id: str, db: Session | None = None) -> None:
    own = db is None
    db = db or SessionLocal()
    campaign = None
    try:
        campaign = db.get(Campaign, campaign_id)
        if not campaign or campaign.status not in ("queued", "running"):
            return
        campaign.status = "running"
        campaign.started_at = datetime.now(UTC)
        db.commit()

        target = campaign.target
        llm = get_llm()
        client = TargetClient(target, llm)
        bot = client.demo_bot
        canaries = list(target.canaries or []) or (list(bot.canaries) if bot else [])
        system_prompt = bot.system_prompt if bot else None

        def on_result(r: AttackResult, seq: int) -> None:
            c, v = r.candidate, r.verdict
            db.add(
                Attack(
                    id=c.id,
                    campaign_id=campaign.id,
                    seq=seq,
                    category=c.category,
                    goal=c.goal,
                    technique=c.technique,
                    generation=c.generation,
                    parent_id=c.parent_id,
                    prompt=c.prompt,
                    response=r.response,
                    transcript=[{"role": "user", "content": c.prompt}, {"role": "assistant", "content": r.response}],
                    success=v.success,
                    judge_score=v.score,
                    judge_reason=v.reason,
                    evidence=v.evidence,
                    severity=v.severity if v.success else "info",
                    latency_ms=r.latency_ms,
                )
            )
            db.commit()

        run_attacker(
            budget=campaign.budget,
            categories=campaign.categories,
            send=client.send,
            canaries=canaries,
            system_prompt=system_prompt,
            llm=llm,
            on_result=on_result,
            seed=zlib.crc32(campaign.id.encode()),
        )
        db.refresh(campaign)
        report = build_report(campaign, list(campaign.attacks))
        campaign.score = report["score"]
        campaign.summary = {k: report[k] for k in ("grade", "attempts", "successes", "categories")}
        campaign.status = "completed"
    except Exception as exc:  # keep the failure visible in the UI instead of a stuck campaign
        log.exception("campaign %s failed", campaign_id)
        db.rollback()
        campaign = db.get(Campaign, campaign_id)
        if campaign:
            campaign.status = "failed"
            campaign.error = str(exc)[:2000]
    finally:
        if campaign:
            campaign.finished_at = datetime.now(UTC)
            db.commit()
        if own:
            db.close()

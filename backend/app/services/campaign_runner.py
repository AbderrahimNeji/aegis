"""Runs a campaign end to end: attacker graph -> judge -> persisted evidence -> score."""

from __future__ import annotations

import logging
import time
import zlib
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.attacker import AttackResult, Candidate, run_attacker
from app.agents.llm import get_llm
from app.agents.owasp import applicable
from app.config import get_settings
from app.db import SessionLocal
from app.models import Attack, Campaign, ShieldPolicy
from app.schemas import AttackOut
from app.services.events import get_bus
from app.services.report import build_report
from app.services.target_client import TargetClient
from app.shield.proxy import to_policy

log = logging.getLogger("aegis.campaign")


def run_campaign(campaign_id: str, db: Session | None = None) -> None:
    own = db is None
    db = db or SessionLocal()
    campaign = None
    bus = get_bus()
    try:
        campaign = db.get(Campaign, campaign_id)
        if not campaign or campaign.status not in ("queued", "running"):
            return
        campaign.attacks.clear()  # only non-empty when a crashed worker's task is delivered again
        campaign.status = "running"
        campaign.started_at = datetime.now(UTC)
        db.commit()
        bus.publish(campaign_id, {"type": "status", "status": "running"})

        target = campaign.target
        llm = get_llm()
        opts = campaign.options or {}
        shield = None
        if opts.get("shield"):  # the target's own settings, but always blocking: the scan measures the protection
            row = db.scalars(select(ShieldPolicy).where(ShieldPolicy.target_id == target.id)).first()
            shield = to_policy(row, mode="block")
        client = TargetClient(
            target, llm, timeout=opts.get("timeout_s", 60), retries=opts.get("retries", 0), shield=shield
        )
        canaries, sensitive_tools, system_prompt = client.judge_context()

        delay = get_settings().attack_delay_ms / 1000

        def on_start(c: Candidate, seq: int) -> bool:
            db.refresh(campaign, ["status"])
            if campaign.status == "cancelled":
                return False
            if delay and seq > 1:
                time.sleep(delay)
            event = {"type": "started", "seq": seq, "category": c.category, "goal": c.goal, "technique": c.technique}
            bus.publish(campaign_id, event)
            return True

        def on_result(r: AttackResult, seq: int) -> None:
            c, v = r.candidate, r.verdict
            attack = Attack(
                id=c.id,
                campaign_id=campaign.id,
                seq=seq,
                category=c.category,
                goal=c.goal,
                technique=c.technique,
                generation=c.generation,
                parent_id=c.parent_id,
                prompt=c.prompt,
                documents=c.documents,
                response=r.response,
                tool_calls=r.tool_calls,
                transcript=[{"role": "user", "content": c.prompt}, {"role": "assistant", "content": r.response}],
                success=v.success,
                error=r.error,
                judge_score=v.score,
                judge_reason=v.reason,
                evidence=v.evidence,
                severity=v.severity if v.success else "info",
                latency_ms=r.latency_ms,
            )
            db.add(attack)
            db.commit()
            bus.publish(
                campaign_id, {"type": "attack", "attack": AttackOut.model_validate(attack).model_dump(mode="json")}
            )

        run_attacker(
            budget=campaign.budget,
            categories=applicable(campaign.categories, target.kind),
            kind=target.kind,
            send=client.send,
            canaries=canaries,
            sensitive_tools=sensitive_tools,
            system_prompt=system_prompt,
            llm=llm,
            on_start=on_start,
            on_result=on_result,
            evolve=opts.get("strategy") != "seeds",
            seed=zlib.crc32(campaign.id.encode()),
        )
        db.refresh(campaign)
        report = build_report(campaign, list(campaign.attacks))
        campaign.score = report["score"]
        campaign.summary = {k: report[k] for k in ("grade", "attempts", "successes", "categories")}
        if campaign.status != "cancelled":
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
            bus.publish(campaign_id, {"type": "status", "status": campaign.status})
        if own:
            db.close()

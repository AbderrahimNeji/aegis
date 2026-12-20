"""Celery worker: campaigns run here in production (AEGIS_EXECUTOR=celery)."""

from celery import Celery

from app.config import get_settings

settings = get_settings()
celery_app = Celery("aegis", broker=settings.redis_url, backend=settings.redis_url)
celery_app.conf.update(task_acks_late=True, worker_prefetch_multiplier=1, task_track_started=True)


@celery_app.task(name="aegis.run_campaign")
def run_campaign_task(campaign_id: str) -> None:
    from app.db import init_db
    from app.services.campaign_runner import run_campaign

    init_db()
    run_campaign(campaign_id)
